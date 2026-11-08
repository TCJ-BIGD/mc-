use futures::stream::{FuturesUnordered, StreamExt};
use sdcl_types::error::{SJMCLError, SJMCLResult};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_http::reqwest;

use crate::instance::helpers::client_json::McClientInfo;
use crate::instance::helpers::misc::get_instance_subdir_path_by_id;
use crate::instance::models::misc::{InstanceSubdirType, ModLoaderType};
use crate::launcher_config::models::LauncherConfig;
use crate::resource::helpers::curseforge::{
  fetch_remote_resource_by_id_curseforge, fetch_remote_resource_by_local_curseforge,
  fetch_resource_list_by_name_curseforge, fetch_resource_version_packs_curseforge,
};
use crate::resource::helpers::loader_meta::cleanroom::get_cleanroom_meta_by_game_version;
use crate::resource::helpers::loader_meta::fabric::get_fabric_meta_by_game_version;
use crate::resource::helpers::loader_meta::forge::get_forge_meta_by_game_version;
use crate::resource::helpers::loader_meta::neoforge::get_neoforge_meta_by_game_version;
use crate::resource::helpers::loader_meta::optifine::get_optifine_meta_by_game_version;
use crate::resource::helpers::loader_meta::quilt::get_quilt_meta_by_game_version;
use crate::resource::helpers::misc::{get_source_priority_list, resolve_mod_update_paths};
use crate::resource::helpers::modrinth::{
  fetch_remote_resource_by_id_modrinth, fetch_remote_resource_by_local_modrinth,
  fetch_resource_list_by_name_modrinth, fetch_resource_version_packs_modrinth,
};
use crate::resource::helpers::version_manifest::get_game_version_manifest;
use crate::resource::models::{
  GameClientResourceInfo, ModLoaderResourceInfo, ModUpdateQuery, OptiFineResourceInfo,
  OtherResourceFileInfo, OtherResourceInfo, OtherResourceSearchQuery, OtherResourceSearchRes,
  OtherResourceSource, OtherResourceVersionPack, OtherResourceVersionPackQuery, ResourceError,
  SourceType,
};
use crate::tasks::PTaskParam;
use crate::tasks::commands::schedule_progressive_task_group;
use crate::tasks::download::DownloadParam;

#[tauri::command]
pub async fn fetch_game_version_list(app: AppHandle) -> SJMCLResult<Vec<GameClientResourceInfo>> {
  let priority_list = {
    let launcher_config_state = app.state::<Mutex<LauncherConfig>>();
    let launcher_config = launcher_config_state.lock()?;
    get_source_priority_list(&launcher_config)
  };
  get_game_version_manifest(&app, &priority_list).await
}

#[tauri::command]
pub async fn fetch_game_version_specific(
  app: AppHandle,
  game_version: String,
) -> SJMCLResult<GameClientResourceInfo> {
  let all_versions = fetch_game_version_list(app.clone()).await?;

  all_versions
    .into_iter()
    .find(|item| item.id == game_version)
    .ok_or_else(|| ResourceError::ClientVersionNotFound.into())
}

/// Hard deadline for one metadata source. These calls only fetch small JSON
/// documents (unlike file downloads, which must NOT have a total timeout), so
/// a stalled mirror can be dropped instead of leaving the UI spinning forever.
const META_SOURCE_TIMEOUT: Duration = Duration::from_secs(8);
/// Head start given to the higher-priority source before the fallback starts.
const META_FALLBACK_DELAY: Duration = Duration::from_millis(600);

async fn fetch_mod_loader_versions_from_source(
  app: &AppHandle,
  game_version: &str,
  mod_loader_type: ModLoaderType,
  source: SourceType,
) -> SJMCLResult<Vec<ModLoaderResourceInfo>> {
  let priority_list = [source];
  match mod_loader_type {
    ModLoaderType::Forge | ModLoaderType::LegacyForge => {
      get_forge_meta_by_game_version(app, &priority_list, game_version).await
    }
    // Cleanroom has a single official endpoint and ignores the priority list.
    ModLoaderType::Cleanroom => get_cleanroom_meta_by_game_version(app, game_version).await,
    ModLoaderType::Fabric => {
      get_fabric_meta_by_game_version(app, &priority_list, game_version).await
    }
    ModLoaderType::NeoForge => {
      get_neoforge_meta_by_game_version(app, &priority_list, game_version).await
    }
    ModLoaderType::Quilt => get_quilt_meta_by_game_version(app, &priority_list, game_version).await,
    _ => Err(ResourceError::NoDownloadApi.into()),
  }
}

#[tauri::command]
pub async fn fetch_mod_loader_version_list(
  app: AppHandle,
  game_version: String,
  mod_loader_type: ModLoaderType,
) -> SJMCLResult<Vec<ModLoaderResourceInfo>> {
  let priority_list = {
    let launcher_config_state = app.state::<Mutex<LauncherConfig>>();
    let launcher_config = launcher_config_state.lock()?;
    get_source_priority_list(&launcher_config)
  };
  // Cleanroom only has one endpoint; racing it twice would just duplicate the
  // same request. Every other loader has a genuine official/mirror pair.
  let sources: Vec<SourceType> = match mod_loader_type {
    ModLoaderType::Cleanroom => vec![SourceType::Official],
    _ => priority_list,
  };

  // Happy-eyeballs style fallback: the preferred source gets a short head
  // start, then the mirror joins the race. Previously the sources were tried
  // serially and the global client has no overall timeout, so an unreachable
  // official endpoint blocked the version list for 10-60 s (or forever).
  let mut pending = FuturesUnordered::new();
  for (index, source) in sources.into_iter().enumerate() {
    let app = app.clone();
    let game_version = game_version.clone();
    let delay = META_FALLBACK_DELAY * index as u32;
    pending.push(async move {
      if !delay.is_zero() {
        tokio::time::sleep(delay).await;
      }
      match tokio::time::timeout(
        META_SOURCE_TIMEOUT,
        fetch_mod_loader_versions_from_source(&app, &game_version, mod_loader_type, source),
      )
      .await
      {
        Ok(Ok(list)) => Ok(list),
        Ok(Err(err)) => Err(err.0),
        Err(_) => Err(ResourceError::NetworkError.to_string()),
      }
    });
  }

  let mut last_error = ResourceError::NetworkError.to_string();
  while let Some(result) = pending.next().await {
    match result {
      Ok(list) => return Ok(list),
      Err(err) => last_error = err,
    }
  }
  Err(SJMCLError(last_error))
}

#[tauri::command]
pub async fn fetch_optifine_version_list(
  app: AppHandle,
  game_version: String,
) -> SJMCLResult<Vec<OptiFineResourceInfo>> {
  let priority_list = {
    let launcher_config_state = app.state::<Mutex<LauncherConfig>>();
    let launcher_config = launcher_config_state.lock()?;
    get_source_priority_list(&launcher_config)
  };
  match tokio::time::timeout(
    META_SOURCE_TIMEOUT,
    get_optifine_meta_by_game_version(&app, &priority_list, &game_version),
  )
  .await
  {
    Ok(result) => result,
    Err(_) => Err(ResourceError::NetworkError.into()),
  }
}

#[tauri::command]
pub async fn fetch_resource_list_by_name(
  app: AppHandle,
  download_source: OtherResourceSource,
  query: OtherResourceSearchQuery,
) -> SJMCLResult<OtherResourceSearchRes> {
  match download_source {
    OtherResourceSource::CurseForge => {
      Ok(fetch_resource_list_by_name_curseforge(&app, &query).await?)
    }
    OtherResourceSource::Modrinth => Ok(fetch_resource_list_by_name_modrinth(&app, &query).await?),
    _ => Err(ResourceError::NoDownloadApi.into()),
  }
}

#[tauri::command]
pub async fn fetch_resource_version_packs(
  app: AppHandle,
  download_source: OtherResourceSource,
  query: OtherResourceVersionPackQuery,
) -> SJMCLResult<Vec<OtherResourceVersionPack>> {
  match download_source {
    OtherResourceSource::CurseForge => {
      Ok(fetch_resource_version_packs_curseforge(&app, &query).await?)
    }
    OtherResourceSource::Modrinth => Ok(fetch_resource_version_packs_modrinth(&app, &query).await?),
    _ => Err(ResourceError::NoDownloadApi.into()),
  }
}

#[tauri::command]
pub async fn download_game_server(
  app: AppHandle,
  client: State<'_, reqwest::Client>,
  resource_info: GameClientResourceInfo,
  dest: String,
) -> SJMCLResult<()> {
  let version_details = client
    .get(&resource_info.url)
    .send()
    .await
    .map_err(|_| ResourceError::NetworkError)?
    .json::<McClientInfo>()
    .await
    .map_err(|_| ResourceError::ParseError)?;

  let download_info = version_details
    .downloads
    .get("server")
    .ok_or(ResourceError::ParseError)?;

  schedule_progressive_task_group(
    app,
    format!("game-server?{}", resource_info.id),
    vec![PTaskParam::Download(DownloadParam {
      src: url::Url::parse(&download_info.url.clone()).map_err(|_| ResourceError::ParseError)?,
      dest: dest.clone().into(),
      filename: None,
      sha1: Some(download_info.sha1.clone()),
    })],
    true,
  )
  .await?;

  Ok(())
}

#[tauri::command]
pub async fn fetch_remote_resource_by_local(
  app: AppHandle,
  download_source: OtherResourceSource,
  file_path: String,
) -> SJMCLResult<OtherResourceFileInfo> {
  match download_source {
    OtherResourceSource::CurseForge => {
      Ok(fetch_remote_resource_by_local_curseforge(&app, &file_path).await?)
    }
    OtherResourceSource::Modrinth => {
      Ok(fetch_remote_resource_by_local_modrinth(&app, &file_path).await?)
    }
    _ => Err(ResourceError::NoDownloadApi.into()),
  }
}

#[tauri::command]
pub async fn update_mods(
  app: AppHandle,
  instance_id: String,
  queries: Vec<ModUpdateQuery>,
) -> SJMCLResult<()> {
  if queries.is_empty() {
    return Ok(());
  }

  let mods_dir = match get_instance_subdir_path_by_id(&app, &instance_id, &InstanceSubdirType::Mods)
  {
    Some(path) => path,
    None => return Ok(()),
  };

  let update_paths = resolve_mod_update_paths(&mods_dir, &queries)?;

  let mut download_tasks = Vec::new();
  for (query, (_, new_file_path)) in queries.iter().zip(&update_paths) {
    let download_param = DownloadParam {
      src: url::Url::parse(&query.url).map_err(|_| ResourceError::ParseError)?,
      dest: new_file_path.clone(),
      filename: None,
      sha1: Some(query.sha1.clone()),
    };
    download_tasks.push(PTaskParam::Download(download_param));
  }

  schedule_progressive_task_group(app, "mod-update".to_string(), download_tasks, true).await?;

  for (old_file_path, new_file_path) in update_paths {
    if old_file_path != new_file_path {
      let old_backup_path = format!("{}.old", old_file_path.display());
      if let Err(e) = std::fs::rename(&old_file_path, old_backup_path) {
        log::error!("Failed to rename old mod file: {}", e);
        return Err(ResourceError::FileOperationError.into());
      }
    }
  }

  Ok(())
}

#[tauri::command]
pub async fn fetch_remote_resource_by_id(
  app: AppHandle,
  download_source: OtherResourceSource,
  resource_id: String,
) -> SJMCLResult<OtherResourceInfo> {
  match download_source {
    OtherResourceSource::CurseForge => {
      Ok(fetch_remote_resource_by_id_curseforge(&app, &resource_id).await?)
    }
    OtherResourceSource::Modrinth => {
      Ok(fetch_remote_resource_by_id_modrinth(&app, &resource_id).await?)
    }
    _ => Err(ResourceError::NoDownloadApi.into()),
  }
}
