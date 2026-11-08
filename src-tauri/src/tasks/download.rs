use async_speed_limit::Limiter;
use futures::StreamExt;
use futures::stream::TryStreamExt;
use sdcl_types::error::{SJMCLError, SJMCLResult};
use serde::{Deserialize, Serialize};
use std::error::Error;
use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_http::reqwest;
use tauri_plugin_http::reqwest::header::RANGE;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio_util::bytes;
use tokio_util::compat::FuturesAsyncReadCompatExt;

use crate::launcher_config::commands::retrieve_launcher_config;
use crate::resource::helpers::curseforge::misc::{
  CURSEFORGE_API_KEY, is_curseforge_authenticated_url,
};
use crate::tasks::streams::ProgressStream;
use crate::tasks::streams::desc::{PDesc, PStatus};
use crate::tasks::streams::reporter::Reporter;
use crate::tasks::*;
use crate::utils::fs::validate_sha1;
use crate::utils::web::with_retry;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DownloadParam {
  pub src: Url,
  pub dest: PathBuf,
  pub filename: Option<String>,
  pub sha1: Option<String>,
}

/// Bytes buffered before hitting the file. `tokio::io::copy` uses an 8 KiB
/// internal buffer, which turns a 20 MB/s transfer into thousands of tiny
/// `write` syscalls; batching up to 256 KiB keeps the disk side cheap.
const COPY_BUF_SIZE: usize = 256 * 1024;

/// A body chunk that has not arrived within this window means the connection
/// is dead even though the socket still looks established. reqwest's own
/// `read_timeout` covers the whole client, so it cannot be shortened without
/// killing large downloads; this per-chunk guard only applies to one stream.
const CHUNK_IDLE_TIMEOUT: Duration = Duration::from_secs(30);
/// How many times a broken transfer is resumed before the task is failed.
const MAX_DOWNLOAD_ATTEMPTS: usize = 5;
/// Backoff between resume attempts (linear: 1s, 2s, 3s, 4s).
const RETRY_DELAY: Duration = Duration::from_secs(1);

/// Drain the response stream into `file`, batching writes. Progress accounting
/// (and stop/cancel gating) stays in `ProgressStream`, so this only moves bytes.
async fn write_stream<S, W>(stream: S, file: &mut W) -> SJMCLResult<()>
where
  S: Stream<Item = Result<bytes::Bytes, std::io::Error>>,
  W: tokio::io::AsyncWrite + Unpin,
{
  tokio::pin!(stream);
  let mut buf: Vec<u8> = Vec::with_capacity(COPY_BUF_SIZE);
  while let Some(chunk) = stream.next().await {
    buf.extend_from_slice(&chunk?);
    if buf.len() >= COPY_BUF_SIZE {
      file.write_all(&buf).await?;
      buf.clear();
    }
  }
  if !buf.is_empty() {
    file.write_all(&buf).await?;
  }
  file.flush().await?;
  Ok(())
}

pub struct DownloadTask {
  p_handle: PTaskHandle,
  param: DownloadParam,
  dest_path: PathBuf,
  report_interval: Duration,
}

impl DownloadTask {
  pub fn new(
    app_handle: AppHandle,
    task_id: u32,
    task_group: Option<String>,
    param: DownloadParam,
    report_interval: Duration,
  ) -> Self {
    let cache_dir = retrieve_launcher_config(app_handle.clone())
      .unwrap()
      .download
      .cache
      .directory;
    DownloadTask {
      p_handle: PTaskHandle::new(
        PDesc::<PTaskParam>::new(
          task_id,
          task_group.clone(),
          0,
          PTaskParam::Download(param.clone()),
          PStatus::InProgress,
        ),
        Duration::from_secs(1),
        cache_dir.clone().join(format!("task-{task_id}.json")),
        Reporter::new(
          0,
          Duration::from_secs(1),
          TauriEventSink::new(app_handle.clone()),
        ),
      ),
      param: param.clone(),
      dest_path: cache_dir.clone().join(param.dest.clone()),
      report_interval,
    }
  }

  pub fn from_descriptor(
    app_handle: AppHandle,
    desc: PTaskDesc,
    report_interval: Duration,
    reset: bool,
  ) -> Self {
    let param = match &desc.payload {
      PTaskParam::Download(param) => param.clone(),
    };

    let cache_dir = retrieve_launcher_config(app_handle.clone())
      .unwrap()
      .download
      .cache
      .directory;
    let task_id = desc.task_id;
    let path = cache_dir.join(format!("task-{task_id}.json"));
    DownloadTask {
      p_handle: PTaskHandle::new(
        if reset {
          PTaskDesc {
            status: PStatus::Waiting,
            current: 0,
            ..desc
          }
        } else {
          PTaskDesc {
            status: PStatus::Waiting,
            ..desc
          }
        },
        Duration::from_secs(1),
        path,
        Reporter::new(
          desc.total,
          Duration::from_secs(1),
          TauriEventSink::new(app_handle.clone()),
        ),
      ),
      param: param.clone(),
      dest_path: cache_dir.clone().join(param.dest.clone()),
      report_interval,
    }
  }

  async fn send_request(
    app_handle: &AppHandle,
    current: i64,
    param: &DownloadParam,
  ) -> SJMCLResult<reqwest::Response> {
    let state = app_handle.state::<reqwest::Client>();
    let client = with_retry(state.inner().clone());
    let mut request = if current == 0 {
      client.get(param.src.clone())
    } else {
      client
        .get(param.src.clone())
        .header(RANGE, format!("bytes={current}-"))
    };

    // add api key header for CurseForge download urls (#1679)
    // ref: https://blog.curseforge.com/introducing-api-key-authentication-for-curseforge-file-downloads
    if is_curseforge_authenticated_url(&param.src) {
      request = request.header("x-api-key", CURSEFORGE_API_KEY.as_str());
    }

    let response = request
      .send()
      .await
      .map_err(|e| SJMCLError(format!("{:?}", e.source())))?;

    let response = response
      .error_for_status()
      .map_err(|e| SJMCLError(format!("{:?}", e.source())))?;

    Ok(response)
  }

  /// Returns the body stream, the full content length when the server starts
  /// at byte 0 (-1 for a resumed range), and the offset the response actually
  /// starts at.
  async fn create_resp_stream(
    app_handle: &AppHandle,
    current: i64,
    param: &DownloadParam,
  ) -> SJMCLResult<(
    impl Stream<Item = Result<bytes::Bytes, std::io::Error>> + Send + Unpin + use<>,
    i64,
    i64,
  )> {
    let resp = Self::send_request(app_handle, current, param).await?;
    // A server that ignores `Range` answers 200 with the whole file; writing
    // that onto an existing partial file would corrupt it, so restart at 0.
    let start_at = if current > 0 && resp.status() == reqwest::StatusCode::PARTIAL_CONTENT {
      current
    } else {
      0
    };
    let total_progress = if start_at == 0 {
      resp.content_length().map_or(-1, |length| length as i64)
    } else {
      -1
    };

    // Transport errors must surface as errors. They used to be mapped to
    // `Ok(empty bytes)`, which made the write loop spin forever on a broken
    // connection: progress froze, the task stayed `InProgress` and the CPU
    // burned while the descriptor was rewritten every few seconds.
    let body = Box::pin(resp.bytes_stream());
    let stream = futures::stream::unfold(body, |mut body| async move {
      match tokio::time::timeout(CHUNK_IDLE_TIMEOUT, body.next()).await {
        Ok(Some(Ok(chunk))) => Some((Ok(chunk), body)),
        Ok(Some(Err(error))) => Some((
          Err(std::io::Error::new(
            std::io::ErrorKind::Other,
            error.to_string(),
          )),
          body,
        )),
        Ok(None) => None,
        Err(_) => Some((
          Err(std::io::Error::new(
            std::io::ErrorKind::TimedOut,
            "download stream stalled",
          )),
          body,
        )),
      }
    });
    // `unfold` itself is !Unpin; boxing keeps the rate-limited `into_async_read`
    // path (which requires Unpin) working.
    Ok((Box::pin(stream), total_progress, start_at))
  }

  async fn future_impl(
    self,
    app_handle: AppHandle,
    limiter: Option<Limiter>,
  ) -> SJMCLResult<(
    impl Future<Output = SJMCLResult<()>> + Send,
    Arc<RwLock<PTaskHandle>>,
  )> {
    let handle = Arc::new(RwLock::new(self.p_handle));
    let task_handle = handle.clone();
    let param = self.param.clone();
    let dest_path = self.dest_path.clone();
    Ok((
      async move {
        if let Some(parent) = dest_path.parent() {
          tokio::fs::create_dir_all(parent).await?;
        }

        let mut attempt = 0usize;
        let mut started = false;
        loop {
          // Only bytes actually on disk are a safe resume point: the 256 KiB
          // write buffer may hold more than the OS has flushed.
          let on_disk = tokio::fs::metadata(&dest_path)
            .await
            .map(|meta| meta.len() as i64)
            .unwrap_or(0);

          let (resp, total_progress, start_at) =
            match Self::create_resp_stream(&app_handle, on_disk, &param).await {
              Ok(value) => value,
              Err(error) => {
                attempt += 1;
                if attempt >= MAX_DOWNLOAD_ATTEMPTS {
                  return Err(error);
                }
                tokio::time::sleep(RETRY_DELAY * attempt as u32).await;
                continue;
              }
            };

          let mut file = if start_at == 0 {
            tokio::fs::File::create(&dest_path).await?
          } else {
            // Resuming: the file already exists, so it must be opened for
            // writing — `OpenOptions::new().open()` yields a read-only handle
            // and every resumed download failed on the first write.
            let mut f = tokio::fs::OpenOptions::new()
              .write(true)
              .open(&dest_path)
              .await?;
            f.seek(std::io::SeekFrom::Start(start_at as u64)).await?;
            f
          };

          // Keep the !Send lock guard inside this block: it must be gone
          // before any await below.
          let cancelled = {
            let mut h = task_handle.write().unwrap();
            if h.status().is_cancelled() {
              true
            } else {
              h.desc.current = start_at;
              h.set_total(total_progress);
              if !started {
                h.mark_started();
                started = true;
              }
              false
            }
          };
          if cancelled {
            drop(file);
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Ok(());
          }

          let stream = ProgressStream::new(resp, task_handle.clone());
          let written: SJMCLResult<()> = if let Some(lim) = limiter.clone() {
            // The limiter hands out an AsyncRead, not a Stream, so it keeps
            // the plain copy. Throughput is capped here anyway.
            tokio::io::copy(&mut lim.limit(stream.into_async_read()).compat(), &mut file)
              .await
              .map(|_| ())
              .map_err(|e| SJMCLError(e.to_string()))
          } else {
            write_stream(stream, &mut file).await
          };
          let flushed: SJMCLResult<()> = file.flush().await.map_err(|e| SJMCLError(e.to_string()));
          drop(file);

          let cancelled = task_handle.read().unwrap().status().is_cancelled();
          if cancelled {
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Ok(());
          }

          // A peer that closes the socket early can end the body stream
          // without an error item. Checking the byte count catches that case:
          // otherwise a truncated file would be marked Completed.
          let failure = match written.and(flushed) {
            Err(error) => Some(error.0),
            Ok(()) => {
              let (current, total) = {
                let h = task_handle.read().unwrap();
                (h.desc.current, h.desc.total)
              };
              if total > 0 && current < total {
                Some(format!("incomplete body: {current} of {total} bytes"))
              } else {
                None
              }
            }
          };
          if let Some(reason) = failure {
            attempt += 1;
            if attempt >= MAX_DOWNLOAD_ATTEMPTS {
              return Err(SJMCLError(reason));
            }
            log::warn!(
              "Download {} interrupted ({}), resuming from disk",
              param.src,
              reason
            );
            tokio::time::sleep(RETRY_DELAY * attempt as u32).await;
            continue;
          }

          if let Some(truth) = &param.sha1 {
            // Validate the file that was actually written (an absolute path),
            // not the relative path carried in the task payload.
            validate_sha1(dest_path.clone(), truth.to_string())?;
          }
          task_handle.write().unwrap().mark_completed();
          return Ok(());
        }
      },
      handle,
    ))
  }

  pub async fn future(
    self,
    app_handle: AppHandle,
    limiter: Option<Limiter>,
  ) -> SJMCLResult<(
    impl Future<Output = SJMCLResult<()>> + Send,
    Arc<RwLock<PTaskHandle>>,
  )> {
    Self::future_impl(self, app_handle, limiter).await
  }
}
