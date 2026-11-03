use futures::StreamExt;
use sdcl_types::error::SJMCLResult;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_http::reqwest;

use crate::resource::helpers::misc::get_download_api;
use crate::resource::models::{GameClientResourceInfo, ResourceError, ResourceType, SourceType};

/// Concurrent in-flight requests when resolving client sizes, plus a per-request
/// timeout so a slow mirror can't stall the whole list.
const SIZE_CONCURRENCY: usize = 16;
const SIZE_TIMEOUT: Duration = Duration::from_secs(8);

/// Minimal view of a version's `client.json` — we only care about the client
/// jar size so the whole manifest isn't deserialized.
#[derive(Deserialize)]
struct ClientJsonSize {
  pub downloads: HashMap<String, ClientDownload>,
}

#[derive(Deserialize)]
struct ClientDownload {
  #[serde(default)]
  pub size: i64,
}

#[derive(Serialize, Deserialize, Default)]
struct VersionManifest {
  pub latest: LatestVersion,
  pub versions: Vec<GameResource>,
}

#[derive(Debug, PartialEq, Eq, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GameResource {
  pub id: String,
  #[serde(rename = "type")]
  pub game_type: String,
  pub release_time: String,
  pub time: String,
  pub url: String,
}

#[derive(Serialize, Deserialize, Default)]
struct LatestVersion {
  pub release: String,
  pub snapshot: String,
}

pub async fn get_game_version_manifest(
  app: &AppHandle,
  priority_list: &[SourceType],
) -> SJMCLResult<Vec<GameClientResourceInfo>> {
  let client = app.state::<reqwest::Client>();

  for source_type in priority_list.iter() {
    let url = get_download_api(*source_type, ResourceType::VersionManifest)?;
    let response = match client.get(url).send().await {
      Ok(resp) if resp.status().is_success() => resp,
      _ => continue,
    };

    let manifest = match response.json::<VersionManifest>().await {
      Ok(m) => m,
      Err(_) => return Err(ResourceError::ParseError.into()),
    };

    save_version_list_to_cache(app, &manifest.versions);
    // update list saved in cache dir, may be used in version compare.

    let game_info_list = manifest
      .versions
      .into_iter()
      .map(|info| {
        let april_fool =
          info.release_time.contains("04-01") && semver::Version::parse(&info.id).is_err();
        GameClientResourceInfo {
          id: info.id,
          game_type: if april_fool {
            "april_fools".to_string()
          } else {
            info.game_type
          },
          release_time: info.release_time,
          url: info.url,
          size: None,
        }
      })
      .collect::<Vec<_>>();

    // Resolve each version's client jar size in the background. This is best
    // effort: versions that can't be resolved simply keep `size == None`, and
    // the frontend leaves the field blank.
    let with_sizes = fetch_version_sizes(app, game_info_list).await;

    return Ok(with_sizes);
  }

  Err(ResourceError::NetworkError.into())
}

/// Cache file storing `version id -> client jar size` so we don't re-request
/// every `client.json` on each list refresh.
fn size_cache_path(app: &AppHandle) -> Option<std::path::PathBuf> {
  let dir = app.path().app_cache_dir().ok()?;
  Some(dir.join("version_sizes.json"))
}

fn load_size_cache(app: &AppHandle) -> HashMap<String, i64> {
  let Some(path) = size_cache_path(app) else {
    return HashMap::new();
  };
  fs::read_to_string(path)
    .ok()
    .and_then(|s| serde_json::from_str::<HashMap<String, i64>>(&s).ok())
    .unwrap_or_default()
}

fn save_size_cache(app: &AppHandle, cache: &HashMap<String, i64>) {
  let Some(path) = size_cache_path(app) else {
    return;
  };
  if let Ok(json) = serde_json::to_string(cache) {
    let _ = fs::write(path, json);
  }
}

/// Fetch the client jar size for every version concurrently, consulting the
/// local cache first so already-resolved sizes are instant. Fails silently per
/// version (network error / parse error / non-official URL all yield `None`).
async fn fetch_version_sizes(
  app: &AppHandle,
  versions: Vec<GameClientResourceInfo>,
) -> Vec<GameClientResourceInfo> {
  let mut cache = load_size_cache(app);
  let client = app.state::<reqwest::Client>().inner().clone();
  let mut cache_changed = false;

  // Each task resolves its own size and reports back `(id, size_or_none)`; the
  // shared cache is only touched here, after the concurrent stream has drained.
  let sized = futures::stream::iter(versions.into_iter().map(|v| {
    let client = client.clone();
    let cached = cache.get(&v.id).copied();
    async move {
      if let Some(size) = cached {
        return (v, Some(size), false);
      }
      match resolve_version_size(&client, &v.url).await {
        Some(size) => (v, Some(size), true),
        None => (v, None, false),
      }
    }
  }))
  .buffer_unordered(SIZE_CONCURRENCY)
  .collect::<Vec<_>>()
  .await;

  let mut result = Vec::with_capacity(sized.len());
  for (mut v, size, newly_resolved) in sized {
    if let Some(size) = size {
      v.size = Some(size);
      if newly_resolved {
        cache.insert(v.id.clone(), size);
        cache_changed = true;
      }
    }
    result.push(v);
  }

  if cache_changed {
    save_size_cache(app, &cache);
  }

  result
}

async fn resolve_version_size(client: &reqwest::Client, url: &str) -> Option<i64> {
  let resp = client
    .get(url)
    .timeout(SIZE_TIMEOUT)
    .send()
    .await
    .ok()?
    .error_for_status()
    .ok()?;
  let json: ClientJsonSize = resp.json().await.ok()?;
  json.downloads.get("client").map(|d| d.size)
}

fn save_version_list_to_cache(app: &AppHandle, versions: &[GameResource]) {
  let cache_dir = match app.path().app_cache_dir().ok() {
    Some(dir) => dir,
    None => return,
  };

  if !cache_dir.exists() && fs::create_dir_all(&cache_dir).is_err() {
    return;
  }

  let file_path = cache_dir.join("game_versions.txt");
  let mut ids: Vec<String> = versions.iter().map(|v| v.id.clone()).collect();
  ids.reverse(); // reverse order

  let content = ids.join("\n");
  let _ = fs::write(file_path, content);
}
