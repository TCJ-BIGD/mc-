use sdcl_types::error::SJMCLResult;
use std::pin::Pin;
use std::time::Duration;
use tauri::{AppHandle, Manager};

use crate::tasks::download::DownloadTask;
use crate::tasks::events::GEventStatus;
use crate::tasks::monitor::TaskMonitor;
use crate::tasks::{PTaskGroupDesc, PTaskParam, SJMCLFutureDesc, THandle};
use crate::utils::fs::extract_filename;

#[tauri::command]
pub async fn schedule_progressive_task_group(
  app: AppHandle,
  task_group: String,
  params: Vec<PTaskParam>,
  with_timestamp: bool,
) -> SJMCLResult<PTaskGroupDesc> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  let mut task_descs = Vec::new();
  let mut future_descs = Vec::new();
  let task_group = if with_timestamp {
    // If with_timestamp is true, append a timestamp to the task group name
    // to ensure uniqueness and avoid conflicts.
    let timestamp = chrono::Utc::now().timestamp_millis();
    format!("{task_group}@{timestamp}")
  } else {
    task_group.clone()
  };

  for param in params {
    let task_id = monitor.get_new_id();
    match param {
      PTaskParam::Download(mut param) => {
        if param.filename.is_none() {
          param.filename = Some(extract_filename(
            param.dest.to_str().unwrap_or_default(),
            true,
          ));
        }
        let task = DownloadTask::new(
          app.clone(),
          task_id,
          Some(task_group.clone()),
          param,
          Duration::from_secs(1),
        );
        let (f, h) = task
          .future(app.clone(), monitor.download_rate_limiter.clone())
          .await?;
        let task_desc = h.read().unwrap().desc.clone();
        let future_desc = SJMCLFutureDesc {
          task_id,
          f: Box::pin(f),
          h: h.clone(),
        };
        task_descs.push(task_desc);
        future_descs.push(future_desc);
      }
    }
  }
  monitor
    .enqueue_task_group(task_group.clone(), future_descs)
    .await;
  Ok(PTaskGroupDesc {
    task_group,
    task_descs,
    status: GEventStatus::Started,
  })
}

// NOTE: everything below that touches task handles must stay `async`.
// Tauri runs synchronous commands on the main thread, and cancelling a group
// walks every task to mark it cancelled and flush its descriptor to disk — with
// a few hundred files in flight that freezes the whole window.

#[tauri::command]
pub async fn create_transient_task(app: AppHandle, desc: THandle) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.create_transient_task(app.clone(), desc);
  Ok(())
}

#[tauri::command]
pub async fn set_transient_task_state(
  app: AppHandle,
  task_id: u32,
  state: String,
) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.set_transient_task(app.clone(), task_id, state);
  Ok(())
}

#[tauri::command]
pub async fn cancel_transient_task(app: AppHandle, task_id: u32) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.cancel_transient_task(task_id);
  Ok(())
}

#[tauri::command]
pub async fn get_transient_task(app: AppHandle, task_id: u32) -> SJMCLResult<Option<THandle>> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  Ok(monitor.get_transient_task(task_id))
}

#[tauri::command]
pub async fn cancel_progressive_task(app: AppHandle, task_id: u32) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.cancel_progress(task_id);
  Ok(())
}

#[tauri::command]
pub async fn resume_progressive_task(app: AppHandle, task_id: u32) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.resume_progress(task_id);
  Ok(())
}

#[tauri::command]
pub async fn restart_progressive_task(app: AppHandle, task_id: u32) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.restart_progress(task_id).await;
  Ok(())
}

#[tauri::command]
pub async fn stop_progressive_task(app: AppHandle, task_id: u32) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.stop_progress(task_id);
  Ok(())
}

#[tauri::command]
pub async fn cancel_progressive_task_group(app: AppHandle, task_group: String) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.cancel_progressive_task_group(task_group);
  Ok(())
}

#[tauri::command]
pub async fn stop_progressive_task_group(app: AppHandle, task_group: String) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.stop_progressive_task_group(task_group);
  Ok(())
}

#[tauri::command]
pub async fn resume_progressive_task_group(app: AppHandle, task_group: String) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.resume_progressive_task_group(task_group).await;
  Ok(())
}

#[tauri::command]
pub async fn delete_progressive_task_group(app: AppHandle, task_group: String) -> SJMCLResult<()> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.delete_progressive_task_group(task_group);
  Ok(())
}

/// Outcome of deleting the on-disk files produced by a download task group.
#[derive(serde::Serialize)]
pub struct DeletedDownloadFiles {
  deleted: usize,
  failed: Vec<String>,
}

/// Delete every file downloaded by a task group, in ONE IPC call.
///
/// A game client install has thousands of assets, so doing this from the web
/// view one `delete_file` invoke at a time would flood the bridge. Paths come
/// from the task descriptors but are still validated: only absolute, regular
/// files are removed — never a directory, and never through a symlink.
/// A just-cancelled writer may still hold the handle on Windows, so each
/// removal is retried briefly before being reported as failed.
#[tauri::command]
pub async fn delete_download_task_files(paths: Vec<String>) -> SJMCLResult<DeletedDownloadFiles> {
  let mut result = DeletedDownloadFiles {
    deleted: 0,
    failed: Vec::new(),
  };
  for path in paths {
    let file = std::path::PathBuf::from(&path);
    if !file.is_absolute() {
      continue;
    }
    let Ok(meta) = tokio::fs::symlink_metadata(&file).await else {
      // Already gone — the cancelled writer may have cleaned it up itself.
      continue;
    };
    if !meta.is_file() {
      continue;
    }

    let mut removed = false;
    for attempt in 0..5 {
      match tokio::fs::remove_file(&file).await {
        Ok(_) => {
          removed = true;
          break;
        }
        Err(_) if attempt < 4 => {
          tokio::time::sleep(Duration::from_millis(40)).await;
        }
        Err(e) => log::error!("Failed to remove downloaded file {path}: {e}"),
      }
    }
    if removed {
      result.deleted += 1;
    } else {
      result.failed.push(path);
    }
  }
  Ok(result)
}

#[tauri::command]
pub async fn retrieve_progressive_task_list(app: AppHandle) -> Vec<PTaskGroupDesc> {
  let monitor = app.state::<Pin<Box<TaskMonitor>>>();
  monitor.state_list()
}
