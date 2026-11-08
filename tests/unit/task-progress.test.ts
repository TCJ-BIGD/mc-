import assert from "node:assert/strict";
import { test } from "node:test";
import { TaskDesc, TaskDescStatusEnums } from "@/models/task";
import {
  SPEED_STALL_MS,
  SPEED_WINDOW_MS,
  computeGroupProgress,
  estimateRemainingSeconds,
  sampleGroupSpeed,
} from "@/utils/task-progress";

const desc = (
  taskId: number,
  status: TaskDescStatusEnums,
  total: number,
  current: number
): TaskDesc =>
  ({
    taskId,
    taskGroup: "game-client?test",
    payload: {},
    total,
    current,
    status,
  }) as unknown as TaskDesc;

// --- group progress ---------------------------------------------------------

test("a 4438-file group accounts for every queued file, not just the active one", () => {
  const completed = Array.from({ length: 70 }, (_, i) =>
    desc(i, TaskDescStatusEnums.Completed, 1000, 1000)
  );
  const waiting = Array.from({ length: 4368 }, (_, i) =>
    desc(70 + i, TaskDescStatusEnums.Waiting, 0, 0)
  );
  const metrics = computeGroupProgress([...completed, ...waiting]);

  assert.equal(metrics.finishedCount, 70);
  assert.equal(metrics.knownTotal, 70_000);
  assert.equal(metrics.knownCurrent, 70_000);
  assert.equal(metrics.estimatedTotal, 4_438_000);
  assert.equal(metrics.remainingBytes, 4_368_000);
  assert.ok(metrics.progress > 1 && metrics.progress < 2);
});

test("progress is clamped to 0..100 and empty groups stay at zero", () => {
  assert.equal(computeGroupProgress([]).progress, 0);
  assert.equal(computeGroupProgress([]).remainingBytes, 0);
  const over = computeGroupProgress([
    desc(1, TaskDescStatusEnums.InProgress, 100, 150),
  ]);
  assert.equal(over.progress, 100);
  assert.equal(over.remainingBytes, 0);
});

// --- throughput sampling ----------------------------------------------------

test("first observation has no speed, then measures real bytes per second", () => {
  const first = sampleGroupSpeed(undefined, 0, 0);
  assert.equal(first.speed, 0);

  const second = sampleGroupSpeed(first, 1000, 1000);
  assert.equal(second.speed, 1000);
  assert.equal(second.pending, 0);
});

test("rapid status events accumulate bytes instead of producing a fake spike", () => {
  const first = sampleGroupSpeed(undefined, 0, 0);
  const a = sampleGroupSpeed(first, 300, 100);
  const b = sampleGroupSpeed(a, 700, 150);
  assert.ok(b.at === 0, "window must not close before SPEED_WINDOW_MS");
  assert.equal(b.pending, 700);

  const closed = sampleGroupSpeed(b, 1000, 1000);
  assert.equal(closed.speed, 1000);
  assert.equal(closed.pending, 0);
});

test("throughput is smoothed but resets after a long stall", () => {
  const first = sampleGroupSpeed(undefined, 0, 0);
  const s1 = sampleGroupSpeed(first, 1000, 1000);
  const s2 = sampleGroupSpeed(s1, 3000, 2000);
  assert.equal(s2.speed, 1600); // 1000 * 0.4 + 2000 * 0.6

  const stalled = sampleGroupSpeed(s2, 3000, 2000 + SPEED_STALL_MS);
  assert.equal(stalled.speed, 0);
});

test("short pauses keep the last rate; a retry resets the window", () => {
  const first = sampleGroupSpeed(undefined, 0, 0);
  const s1 = sampleGroupSpeed(first, 1000, 1000);
  const brief = sampleGroupSpeed(s1, 1000, 1000 + SPEED_WINDOW_MS);
  assert.equal(brief.speed, 1000);

  const retry = sampleGroupSpeed(brief, 0, 2000);
  assert.equal(retry.speed, 0);
  assert.equal(retry.bytes, 0);
  assert.equal(retry.pending, 0);
});

// --- ETA --------------------------------------------------------------------

test("ETA is derived from remaining bytes and the displayed group speed", () => {
  assert.equal(estimateRemainingSeconds(4_368_000, 1000), 4368);
  assert.equal(estimateRemainingSeconds(100, 1000), 1);
  assert.equal(estimateRemainingSeconds(4_368_000, 0), undefined);
  assert.equal(estimateRemainingSeconds(0, 1000), undefined);
  assert.equal(
    estimateRemainingSeconds(Number.POSITIVE_INFINITY, 1),
    undefined
  );
  assert.equal(estimateRemainingSeconds(10 ** 12, 1), 99 * 3600);
});
