import { TaskDesc, TaskDescStatusEnums } from "@/models/task";

/**
 * Derived counters for one download task group.
 *
 * `estimatedTotal` keeps the historical behaviour: files whose size is not
 * known yet (the backend only learns it once a request starts) are valued at
 * the average size of the files we already know.
 */
export interface GroupProgressMetrics {
  finishedCount: number;
  knownTotal: number;
  knownCurrent: number;
  estimatedTotal: number;
  progress: number;
  remainingBytes: number;
}

/** Minimum wall-clock window used to measure group throughput. */
export const SPEED_WINDOW_MS = 250;
/** No bytes for this long means the transfer is stalled, not just slow. */
export const SPEED_STALL_MS = 3000;
/** Weight of the newest sample in the exponential moving average. */
const SPEED_SMOOTHING = 0.6;
/** Never render an absurd ETA (also keeps the HH:MM:SS field bounded). */
const MAX_ETA_SECONDS = 99 * 3600;

export interface ThroughputSample {
  /** Sum of `current` over known-size files at the last observation. */
  bytes: number;
  /** Timestamp (ms) of the last completed measurement window. */
  at: number;
  /** Bytes observed since `at`, carried over when calls arrive too quickly. */
  pending: number;
  /** Smoothed group throughput in bytes per second. */
  speed: number;
}

export const computeGroupProgress = (
  taskDescs: TaskDesc[]
): GroupProgressMetrics => {
  const finishedCount = taskDescs.filter(
    (t) => t.status === TaskDescStatusEnums.Completed
  ).length;

  const knownTotalArr = taskDescs.filter((t) => t.total && t.total > 0);
  const knownTotal = knownTotalArr.reduce((acc, t) => acc + t.total, 0);
  const knownCurrent = knownTotalArr.reduce(
    (acc, t) => acc + Math.max(0, t.current || 0),
    0
  );

  const estimatedTotal =
    knownTotalArr.length > 0
      ? knownTotal +
        (taskDescs.length - knownTotalArr.length) *
          (knownTotal / knownTotalArr.length)
      : knownTotal;

  return {
    finishedCount,
    knownTotal,
    knownCurrent,
    estimatedTotal,
    progress: estimatedTotal
      ? Math.min(100, Math.max(0, (knownCurrent * 100) / estimatedTotal))
      : 0,
    remainingBytes: Math.max(0, estimatedTotal - knownCurrent),
  };
};

/**
 * Measure the *whole group's* byte rate over wall-clock time instead of
 * summing per-file speeds. This also counts files that finish faster than the
 * backend's 1 s progress interval, which is the common case for the thousands
 * of tiny asset files in a game client install.
 *
 * The function is pure and idempotent for the same `now`, so it is safe to
 * call from a React state updater (StrictMode may invoke those twice).
 */
export const sampleGroupSpeed = (
  prev: ThroughputSample | undefined,
  bytes: number,
  now: number
): ThroughputSample => {
  if (!prev) return { bytes, at: now, pending: 0, speed: 0 };

  // A retried task resets `current` to 0. Start a fresh window rather than
  // interpreting the drop as a negative transfer rate.
  const delta = bytes - prev.bytes;
  if (delta < 0) return { bytes, at: now, pending: 0, speed: 0 };

  const elapsed = now - prev.at;
  const pending = prev.pending + delta;
  if (elapsed < SPEED_WINDOW_MS) {
    return { ...prev, bytes, pending };
  }

  if (pending <= 0) {
    return {
      bytes,
      at: now,
      pending: 0,
      speed: elapsed >= SPEED_STALL_MS ? 0 : prev.speed,
    };
  }

  const instant = pending / (elapsed / 1000);
  // A long gap means the previous EMA describes a different transfer phase.
  const speed =
    elapsed >= SPEED_STALL_MS || prev.speed <= 0
      ? instant
      : prev.speed * (1 - SPEED_SMOOTHING) + instant * SPEED_SMOOTHING;

  return {
    bytes,
    at: now,
    pending: 0,
    speed: Number.isFinite(speed) ? Math.max(0, speed) : 0,
  };
};

/** Remaining seconds derived from the same throughput shown next to it. */
export const estimateRemainingSeconds = (
  remainingBytes: number,
  speed: number
): number | undefined => {
  if (
    !(remainingBytes > 0) ||
    !(speed > 0) ||
    !Number.isFinite(remainingBytes) ||
    !Number.isFinite(speed)
  ) {
    return undefined;
  }
  return Math.min(
    MAX_ETA_SECONDS,
    Math.max(1, Math.ceil(remainingBytes / speed))
  );
};
