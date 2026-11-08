use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::task::Waker;
use std::time::{Duration, Instant};

use crate::tasks::streams::desc::{PDesc, PStatus};
use crate::tasks::streams::reporter::{Reporter, Sink};

/// How often an in-flight descriptor is flushed to disk. The descriptor is only
/// needed so a restart can resume the task, so flushing it on every progress
/// report (once per second, per task) just multiplied synchronous disk writes by
/// the number of concurrent downloads.
const SAVE_INTERVAL: Duration = Duration::from_secs(5);

pub struct PHandle<S, P>
where
  S: Sink,
  P: Clone + Serialize + for<'de> Deserialize<'de>,
{
  pub desc: PDesc<P>,
  pub path: PathBuf,
  pub reporter: Reporter<S>,
  pub waker: Option<Waker>,
  report_interval: Duration,
  last_report: Instant,
  last_save: Instant,
}

impl<S, P> PHandle<S, P>
where
  S: Sink,
  P: Clone + Serialize + for<'de> Deserialize<'de>,
{
  pub fn new(desc: PDesc<P>, duration: Duration, path: PathBuf, reporter: Reporter<S>) -> Self {
    let now = Instant::now();
    Self {
      desc,
      path,
      reporter,
      waker: None,
      report_interval: duration,
      last_report: now,
      last_save: now,
    }
  }

  /// Flush the descriptor to disk. A failed write must not take the task down:
  /// losing resume information is recoverable, panicking mid-download is not.
  fn persist(&mut self) {
    self.last_save = Instant::now();
    let _ = self.desc.save(&self.path);
  }

  fn persist_if_due(&mut self) {
    if self.last_save.elapsed() >= SAVE_INTERVAL {
      self.persist();
    }
  }

  pub fn mark_stopped(&mut self) {
    self.desc.stop();
    self.persist();
    self
      .reporter
      .report_stopped(self.desc.task_id, self.desc.task_group.as_deref());
  }

  pub fn mark_resumed(&mut self) {
    self.desc.resume();
    self.persist();
    self.reporter.report_started(
      self.desc.task_id,
      self.desc.task_group.as_deref(),
      self.desc.total,
    );

    // Wake up any waiting poll_next calls
    if let Some(waker) = self.waker.take() {
      waker.wake();
    }
  }

  pub fn mark_cancelled(&mut self) {
    self.mark_cancelled_silent();
    self
      .reporter
      .report_cancelled(self.desc.task_id, self.desc.task_group.as_deref());
  }

  /// Cancel without emitting a per-task event.
  ///
  /// Cancelling a whole group used to emit one IPC event per task. A game
  /// client install has thousands of tasks (libraries + assets), so the group
  /// `Cancelled` event was queued behind thousands of progress events and the
  /// WebView froze while draining them — the cancel looked like it had failed.
  /// Group cancellation now emits a single group event instead and uses this
  /// silent variant for every child task.
  ///
  /// Deliberately not persisted: a cancelled task is never resumed, so flushing
  /// its descriptor only buys one synchronous disk write per task.
  pub fn mark_cancelled_silent(&mut self) {
    self.desc.cancel();
    // Wake a download that is parked on `ProgressStream` (e.g. a paused task),
    // otherwise it would never observe the new state.
    if let Some(waker) = self.waker.take() {
      waker.wake();
    }
  }

  pub fn mark_completed(&mut self) {
    self.desc.complete();
    self.persist();
    self
      .reporter
      .report_completion(self.desc.task_id, self.desc.task_group.as_deref());
  }

  pub fn mark_started(&mut self) {
    self.desc.start();
    self.persist();
    self.reporter.report_started(
      self.desc.task_id,
      self.desc.task_group.as_deref(),
      self.desc.total,
    );
  }

  pub fn mark_failed(&mut self, reason: String) {
    self.desc.fail();
    self.persist();
    self
      .reporter
      .report_failed(self.desc.task_id, self.desc.task_group.as_deref(), reason);
  }

  pub fn status(&self) -> &PStatus {
    &self.desc.status
  }

  pub fn store_waker(&mut self, waker: Waker) {
    self.waker = Some(waker);
  }

  pub fn set_total(&mut self, total: i64) {
    if total > self.desc.total {
      self.desc.total = total;
      self.persist();
      self.reporter.set_total(total);
    }
  }

  /// Account for `incr` transferred bytes and, at most once per report
  /// interval, forward the aggregate to the UI.
  pub fn report_progress(&mut self, incr: i64) {
    // A cancelled (or already completed) task must not emit InProgress ticks.
    // Those late ticks used to flip the row back to "downloading" in the UI
    // after a cancel, making the cancellation look like it had been ignored.
    if !self.desc.status.is_in_progress() {
      return;
    }
    self.desc.increment_progress(incr);
    if self.last_report.elapsed() < self.report_interval {
      return;
    }
    self.last_report = Instant::now();
    self.persist_if_due();
    self.reporter.report_progress(
      self.desc.task_id,
      self.desc.task_group.as_deref(),
      self.desc.current,
    );
  }
}
