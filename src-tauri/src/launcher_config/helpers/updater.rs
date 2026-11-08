use hex;
use sdcl_types::error::{SJMCLError, SJMCLResult};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager};
use tauri_plugin_http::reqwest;

use crate::launcher_config::models::{LauncherConfig, LauncherConfigError};
use crate::tasks::PTaskParam;
use crate::tasks::commands::schedule_progressive_task_group;
use crate::tasks::download::DownloadParam;

type SourceTuple = (&'static str, &'static str, fn(&str, &str) -> String);

// SDCL: 启动器自动更新检查已启用，指向 SDCL 自有 GitHub 仓库（TCJ-BIGD/mc-）。
// 此前该开关关闭，是因为上游发布源指向 SJMCL 官方渠道，SDCL 沿用会被提示更新
// 并被替换为 SJMCL。现 SDCL 已拥有独立发布源（GitHub Releases），开启检查并指向自有仓库。
//
// 注：SDCL 暂无境内的镜像下载源（上游的 mc.sjtu.cn SJTU 镜像属于 SJMCL，不复用）。
// 若日后在境内自建镜像，可在 SOURCES 中追加一项并按 IP 归属切换，与下方 reverse() 逻辑一致。
pub const UPDATE_CHECK_ENABLED: bool = true;

// SDCL 自有 GitHub 发布物的下载基址（releases/download）。下载链接与校验和清单
// 都基于此拼接，集中在此避免多处硬编码仓库地址导致漂移。
const RELEASE_BASE: &str = "https://github.com/TCJ-BIGD/mc-/releases/download";

const SOURCES: [SourceTuple; 1] = [(
  "https://api.github.com/repos/TCJ-BIGD/mc-/releases/latest",
  "tag_name",
  |ver, fname| format!("{}/v{}/{}", RELEASE_BASE, ver, fname),
)];

// Generate the new version filename on remote origin according to the current os, arch and is_portable
fn build_resource_filename(ver: &str, os: &str, arch: &str, is_portable: bool) -> String {
  let arch = if arch == "x86" { "i686" } else { arch };
  let suffix = match os {
    "windows" => {
      if is_portable {
        "_portable.exe"
      } else {
        "_setup.exe"
      }
    }
    "linux" => "_portable",
    "macos" => ".app.tar.gz",
    _ => "",
  };
  format!("SDCL_{}_{}_{}{}", ver, os, arch, suffix)
}

// Generate the new filename on the local disk.
// If old_name contains old_version, replace the first occurrence with new_version.
// Otherwise, keep the old_name unchanged.
fn build_local_new_filename(old_name: &str, old_version: &str, new_version: &str) -> String {
  if let Some(idx) = old_name.find(old_version) {
    let mut s = String::with_capacity(old_name.len() - old_version.len() + new_version.len());
    s.push_str(&old_name[..idx]);
    s.push_str(new_version);
    s.push_str(&old_name[idx + old_version.len()..]);
    s
  } else {
    old_name.to_string()
  }
}

pub async fn fetch_latest_version(
  app: &AppHandle,
) -> SJMCLResult<Option<(String, String, String, String)>> {
  if !UPDATE_CHECK_ENABLED {
    return Ok(None);
  }

  let config_binding = app.state::<Mutex<LauncherConfig>>();
  let (os, arch, is_portable, is_china_mainland_ip) = {
    let config_state = config_binding.lock()?;
    (
      config_state.basic_info.os_type.clone(),
      config_state.basic_info.arch.clone(),
      config_state.basic_info.is_portable,
      config_state.basic_info.is_china_mainland_ip,
    )
  };
  let client = app.state::<reqwest::Client>();

  let mut sources = SOURCES;
  // If not in China (mainland), firstly try GitHub.
  if !is_china_mainland_ip {
    sources.reverse();
  }

  for (endpoint, field, _) in sources {
    if let Ok(resp) = client.get(endpoint).send().await
      && let Ok(j) = resp.json::<Value>().await
      && let Some(mut ver) = j.get(field).and_then(|v| v.as_str()).map(|s| s.to_string())
    {
      if ver.starts_with('v') {
        ver.remove(0);
      }
      let fname = build_resource_filename(&ver, os.as_str(), arch.as_str(), is_portable);

      let release_notes = j
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
      let published_at = j
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();

      return Ok(Some((ver, fname, release_notes, published_at)));
    }
  }

  Err(LauncherConfigError::FetchError.into())
}

pub async fn download_target_version(
  app: &AppHandle,
  version: String,
  fname: String,
) -> SJMCLResult<()> {
  if !UPDATE_CHECK_ENABLED {
    return Ok(());
  }

  let config_binding = app.state::<Mutex<LauncherConfig>>();
  let (download_cache_dir, is_china_mainland_ip) = {
    let config_state = config_binding.lock()?;
    (
      config_state.download.cache.directory.clone(),
      config_state.basic_info.is_china_mainland_ip,
    )
  };

  let client = app.state::<reqwest::Client>();

  let mut sources = SOURCES;
  if !is_china_mainland_ip {
    sources.reverse();
  }

  for (endpoint, _, mk_url) in sources {
    if let Ok(resp) = client.get(endpoint).send().await
      && resp.status().is_success()
    {
      let url = mk_url(&version, &fname);

      schedule_progressive_task_group(
        app.clone(),
        format!("launcher-update?{}", fname),
        vec![PTaskParam::Download(DownloadParam {
          src: url::Url::parse(&url).map_err(|_| LauncherConfigError::FetchError)?,
          dest: download_cache_dir.join(&fname),
          filename: Some(fname),
          sha1: None,
        })],
        true,
      )
      .await?;

      return Ok(());
    }
  }

  Err(LauncherConfigError::FetchError.into())
}

// 计算本地文件的 SHA256（hex 字符串）。
fn compute_file_sha256(path: &PathBuf) -> SJMCLResult<String> {
  use std::io::Read;
  let mut file = std::fs::File::open(path)
    .map_err(|e| SJMCLError(format!("无法打开已下载的更新文件以校验：{}", e)))?;
  let mut hasher = Sha256::new();
  let mut buf = [0u8; 8192];
  loop {
    let n = file
      .read(&mut buf)
      .map_err(|e| SJMCLError(format!("读取更新文件失败：{}", e)))?;
    if n == 0 {
      break;
    }
    hasher.update(&buf[..n]);
  }
  Ok(hex::encode(hasher.finalize()))
}

// 安装前校验：把已下载文件与发布中的 SHA256SUMS_<version>.txt 比对。
// 只要本地产出的哈希出现在清单中即视为通过；清单缺失或哈希不匹配则报错，
// 阻止安装被篡改/损坏的安装包。
pub async fn verify_update_hash(app: &AppHandle, fname: &str) -> SJMCLResult<()> {
  let ver = fname
    .split('_')
    .nth(1)
    .ok_or_else(|| SJMCLError(format!("无法从文件名解析版本号：{}", fname)))?;

  let config_binding = app.state::<Mutex<LauncherConfig>>();
  let download_cache_dir = {
    let config_state = config_binding.lock()?;
    config_state.download.cache.directory.clone()
  };
  let local_path = download_cache_dir.join(fname);

  let local_hash = compute_file_sha256(&local_path)?;

  let url = format!("{}/v{}/SHA256SUMS_{}.txt", RELEASE_BASE, ver, ver);
  let client = app.state::<reqwest::Client>();
  let resp = client
    .get(&url)
    .send()
    .await
    .map_err(|_| SJMCLError("无法获取更新校验和清单".to_string()))?;
  if !resp.status().is_success() {
    return Err(SJMCLError(format!(
      "更新校验和清单不存在（HTTP {}），无法校验更新文件",
      resp.status()
    )));
  }
  let text = resp
    .text()
    .await
    .map_err(|_| SJMCLError("无法读取更新校验和清单".to_string()))?;

  let found = text
    .lines()
    .filter_map(|l| l.split_whitespace().next())
    .any(|h| h.eq_ignore_ascii_case(&local_hash));

  if found {
    Ok(())
  } else {
    Err(SJMCLError(
      "更新文件校验失败：SHA256 与发布清单不匹配，已中止安装".to_string(),
    ))
  }
}

#[cfg(target_os = "windows")]
pub async fn install_update_windows(
  app: &AppHandle,
  downloaded_filename: String,
  restart: bool,
) -> SJMCLResult<()> {
  use std::os::windows::process::CommandExt;

  let config_binding = app.state::<Mutex<LauncherConfig>>();
  let (old_version, downloaded_path, new_version, is_portable) = {
    let config_state = config_binding.lock()?;
    (
      config_state.basic_info.launcher_version.clone(),
      config_state
        .download
        .cache
        .directory
        .join(&downloaded_filename),
      downloaded_filename
        .split('_')
        .nth(1)
        .map(|s| s.to_string())
        .unwrap_or_else(|| config_state.basic_info.launcher_version.clone()),
      config_state.basic_info.is_portable,
    )
  };
  let cur_exe = std::env::current_exe()?;

  if is_portable {
    // Portable: replace current exe with the newly downloaded one via a temp cmd script.
    let cur_dir = cur_exe
      .parent()
      .ok_or_else(|| SJMCLError("No parent dir for exe".to_string()))?;
    let old_name = cur_exe
      .file_name()
      .and_then(|s| s.to_str())
      .ok_or_else(|| SJMCLError("Invalid exe name".to_string()))?
      .to_string();

    let target_name = build_local_new_filename(&old_name, &old_version, &new_version);
    let target = cur_dir.join(target_name);
    let pid = std::process::id().to_string();
    let restart_flag = if restart { "1" } else { "0" };

    // write and execute a PowerShell script to wait -> replace -> start -> cleanup
    let script_path = app
      .path()
      .resolve::<PathBuf>("update.ps1".into(), BaseDirectory::AppCache)?;
    let script_content = r#"param(
  [string]$ProcessId,
  [string]$Downloaded,
  [string]$Target,
  [string]$OldExe,
  [string]$Restart
)

try {
  while (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
    Start-Sleep -Milliseconds 200
  }

  if (Test-Path -LiteralPath $Target) { Remove-Item -LiteralPath $Target -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $OldExe) { Remove-Item -LiteralPath $OldExe -Force -ErrorAction SilentlyContinue }

  Move-Item -LiteralPath $Downloaded -Destination $Target -Force

  if ($Restart -eq '1') {
    Start-Process -FilePath $Target
  }
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
"#;

    fs::write(&script_path, script_content.as_bytes())?;
    let _ = Command::new("powershell.exe")
      .arg("-NoProfile")
      .arg("-ExecutionPolicy")
      .arg("Bypass")
      .arg("-File")
      .arg(&script_path)
      .arg(&pid)
      .arg(&downloaded_path)
      .arg(&target)
      .arg(&cur_exe)
      .arg(restart_flag)
      .creation_flags(0x08000000)
      .spawn()?;

    if restart {
      app.exit(0);
    }
    Ok(())
  } else {
    // Installed (NSIS): run the downloaded installer directly.
    if restart {
      let _ = Command::new(&downloaded_path)
        .args(["/UPDATE", "/P"])
        .creation_flags(0x08000000)
        .spawn()?;
      app.exit(0);
    }
    Ok(())
  }
}

#[cfg(target_os = "macos")]
pub async fn install_update_macos(
  app: &AppHandle,
  downloaded_filename: String,
  restart: bool,
) -> SJMCLResult<()> {
  use std::ffi::OsStr;

  let config_binding = app.state::<Mutex<LauncherConfig>>();
  let (old_version, downloaded_path, new_version) = {
    let config_state = config_binding.lock()?;
    (
      config_state.basic_info.launcher_version.clone(),
      config_state
        .download
        .cache
        .directory
        .join(&downloaded_filename),
      downloaded_filename
        .clone()
        .split('_')
        .nth(1)
        .map(|s| s.to_string())
        .unwrap_or_else(|| config_state.basic_info.launcher_version.clone()),
    )
  };
  let cur_exe = std::env::current_exe()?;

  // find app bundle folder by walking up from executable
  let app_bundle = cur_exe
    .ancestors()
    .find(|p| p.extension().and_then(OsStr::to_str) == Some("app"))
    .ok_or_else(|| SJMCLError("Not inside .app bundle".to_string()))?
    .to_path_buf();
  let app_dir = app_bundle
    .parent()
    .ok_or_else(|| SJMCLError("No parent dir for .app".to_string()))?
    .to_path_buf();
  let old_name = app_bundle
    .file_name()
    .and_then(|s| s.to_str())
    .ok_or_else(|| SJMCLError("Invalid .app name".to_string()))?
    .to_string();

  let target_name = build_local_new_filename(&old_name, &old_version, &new_version);
  let target_app = app_dir.join(target_name);
  let pid = std::process::id().to_string();
  let restart_flag = if restart { "1" } else { "0" };

  // write and execute a bash script to wait -> replace -> start -> cleanup
  let script_path = app
    .path()
    .resolve::<PathBuf>("update.sh".to_string().into(), BaseDirectory::AppCache)?;

  let script_content = r#"#!/bin/bash
set -e
PID="$1"
DOWNLOADED="$2"
TARGET_APP="$3"
OLD_APP="$4"
RESTART="$5"

# wait until current process exits
while kill -0 $PID 2>/dev/null; do sleep 0.2; done

TMPDIR="$(mktemp -d)"
tar -xzf "$DOWNLOADED" -C "$TMPDIR"
NEW_APP="$(find "$TMPDIR" -maxdepth 1 -name "*.app" | head -n 1)"
if [ -z "$NEW_APP" ]; then
  echo "No .app found in archive" >&2
  exit 1
fi

rm -rf "$TARGET_APP" || true
rm -rf "$OLD_APP" || true
mv "$NEW_APP" "$TARGET_APP"

if [ "$RESTART" = "1" ]; then
  open -a "$TARGET_APP"
fi

rm -rf "$TMPDIR" || true
"#;

  fs::write(&script_path, script_content.as_bytes())?;
  let _ = Command::new("chmod").arg("+x").arg(&script_path).status();
  let _ = Command::new("bash")
    .arg(&script_path)
    .arg(&pid)
    .arg(&downloaded_path)
    .arg(&target_app)
    .arg(&app_bundle)
    .arg(restart_flag)
    .spawn()?;

  if restart {
    app.exit(0);
  }
  Ok(())
}
