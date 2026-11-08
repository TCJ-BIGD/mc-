import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AgentContext,
  type FrogLang,
  collectPageContext,
  runQuery,
  runQueryAsync,
  uiText,
} from "@/components/special/frog-agent/agent";

/** A context that records every side effect instead of performing it. */
const makeCtx = (lang: FrogLang = "zh-Hans") => {
  const calls: { kind: string; path?: string; value?: unknown }[] = [];
  const ctx: AgentContext = {
    lang,
    push: (p) => calls.push({ kind: "push", path: p }),
    update: (p, v) => calls.push({ kind: "update", path: p, value: v }),
    hop: () => calls.push({ kind: "hop" }),
  };
  return { ctx, calls };
};

// --- input normalisation & the "not understood" path ------------------------

test("empty and punctuation-only input is a miss", () => {
  const { ctx, calls } = makeCtx();
  for (const raw of ["", "   ", "！？~、"]) {
    const reply = runQuery(raw, ctx);
    assert.equal(
      reply.miss,
      true,
      `expected a miss for ${JSON.stringify(raw)}`
    );
    assert.equal(reply.run, undefined);
    assert.equal(reply.targets, undefined);
  }
  assert.equal(calls.length, 0, "a miss must not touch the launcher");
});

test("unrecognised sentence is a miss and does not navigate", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("今天天气真不错啊", ctx);
  assert.equal(reply.miss, true);
  assert.equal(calls.length, 0);
});

test("spaces and punctuation are normalised away", () => {
  const { ctx: a } = makeCtx();
  const { ctx: b } = makeCtx();
  assert.deepEqual(
    runQuery("帮我 打开设置！", a).targets,
    runQuery("打开设置", b).targets
  );
});

// --- precedence: chit-chat must win over keyword rules ---------------------

test("greeting wins even when the sentence also contains an action keyword", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("你好，帮我打开设置", ctx);
  assert.match(reply.say, /我在的/);
  assert.equal(reply.run, undefined);
  assert.equal(reply.targets, undefined);
  assert.equal(calls.length, 0);
});

test("identity question answers in zh-Hant when asked in that language", () => {
  const { ctx } = makeCtx("zh-Hant");
  assert.match(runQuery("你是谁", ctx).say, /會跑腿/);
});

test("English phrases route to the same action with English copy", () => {
  const { ctx, calls } = makeCtx("en");
  const reply = runQuery("open settings", ctx);
  assert.match(reply.say, /Ribbit! Opening settings/);
  assert.deepEqual(reply.targets, ["settings"]);
  reply.run?.();
  assert.deepEqual(calls, [{ kind: "push", path: "/settings" }]);
});

test("uiText picks zh-Hans / zh-Hant / en correctly", () => {
  assert.match(uiText("zh-Hans", "greeting"), /想让我做什么/);
  assert.match(uiText("zh-Hant", "greeting"), /想讓我做什麼/);
  assert.match(uiText("en", "greeting"), /Tell me what to do/);
});

// --- navigation & settings sub-pages ---------------------------------------

test("settings sub-page resolves to the specific route, not bare /settings", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("帮我打开外观设置", ctx);
  assert.equal(reply.done, "/settings/appearance");
  assert.deepEqual(reply.targets, ["settings"]);
  reply.run?.();
  assert.equal(calls[0]?.path, "/settings/appearance");
});

test("mascot settings route is /settings/mascot", () => {
  const { ctx } = makeCtx();
  assert.equal(runQuery("打开吉祥物设置", ctx).done, "/settings/mascot");
});

test("instance management uses the migrated /accounts/instances path", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("启动游戏", ctx);
  assert.equal(reply.done, "/accounts/instances");
  assert.deepEqual(reply.targets, ["accounts", "instances"]);
  reply.run?.();
  assert.equal(calls[0]?.path, "/accounts/instances");
});

test("generic 'open' without a target asks instead of guessing", () => {
  const { ctx } = makeCtx();
  const reply = runQuery("帮我打开", ctx);
  assert.ok(reply.ask?.options.length);
  assert.equal(reply.run, undefined);
});

// --- direct install: regression guard for the no-popup downloads change -----

test("installing Minecraft is a 2-step direct action, no wizard", () => {
  const { ctx } = makeCtx();
  const reply = runQuery("帮我下载安装 Minecraft", ctx);
  assert.equal(reply.done, "/downloads");
  assert.deepEqual(
    (reply.steps ?? []).map((s) => [s.act, s.path ?? s.target]),
    [
      ["nav", "/downloads"],
      ["click", "game-install-latest"],
    ]
  );
  assert.equal(
    reply.steps?.length,
    2,
    "the five-step wizard must stay removed"
  );
});

// --- guided appearance actions ---------------------------------------------

test("dark mode produces the guided click chain and a config fallback", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("切换到深色模式", ctx);
  assert.deepEqual(
    (reply.steps ?? []).map((s) => s.target),
    ["settings", "appearance", "dark"]
  );
  assert.equal(
    typeof reply.run,
    "function",
    "a config fallback must still exist"
  );
  reply.run?.();
  assert.deepEqual(calls, [
    {
      kind: "update",
      path: "appearance.theme.colorMode",
      value: "dark",
    },
  ]);
});

test("light mode and follow-system set the right terminal target", () => {
  const { ctx: light } = makeCtx();
  assert.equal(runQuery("浅色模式", light).steps?.at(-1)?.target, "light");
  const { ctx: system } = makeCtx();
  assert.equal(runQuery("跟随系统", system).steps?.at(-1)?.target, "system");
});

test("frog skin writes appearance.mascot.frogSkin", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("换成绿色的我", ctx);
  assert.match(reply.done ?? "", /frogSkin = green/);
  reply.run?.();
  assert.equal(calls[0]?.path, "appearance.mascot.frogSkin");
  assert.equal(calls[0]?.value, "green");
});

test("block skin writes appearance.mascot.blockSkin", () => {
  const { ctx, calls } = makeCtx();
  const reply = runQuery("把方块换成泥土", ctx);
  reply.run?.();
  assert.equal(calls[0]?.path, "appearance.mascot.blockSkin");
  assert.equal(calls[0]?.value, "dirt");
});

test("accent colour without a colour asks, with a colour writes", () => {
  const { ctx: vague, calls: vagueCalls } = makeCtx();
  const ask = runQuery("换个主题色", vague);
  assert.ok(ask.ask?.options.includes("红"));
  assert.equal(vagueCalls.length, 0);

  const { ctx: precise, calls: preciseCalls } = makeCtx();
  // "紫" is not a frog-skin keyword, so this reaches the accent-colour rule.
  runQuery("把主题色换成紫色", precise).run?.();
  assert.equal(preciseCalls[0]?.path, "appearance.theme.primaryColor");
  assert.equal(preciseCalls[0]?.value, "purple");
});

/**
 * CHARACTERIZATION of a real precedence defect, not a desired behaviour.
 * "红" is in FROG_SKIN_WORDS and the skin branch runs before the accent
 * branch, so "把主题色换成红色" reskins the frog instead of changing the
 * accent colour. Flip these two assertions when the precedence is fixed.
 */
test("KNOWN ISSUE: colour words in an accent request are captured by the skin rule", () => {
  const { ctx, calls } = makeCtx();
  runQuery("把主题色换成红色", ctx).run?.();
  assert.equal(calls[0]?.path, "appearance.mascot.frogSkin");
  assert.equal(calls[0]?.value, "lava");
});

test("tongue toggle and hop only touch their own effect", () => {
  const { ctx: tongue, calls: tongueCalls } = makeCtx();
  runQuery("把舌头效果关掉", tongue).run?.();
  assert.equal(tongueCalls[0]?.path, "appearance.mascot.tongueEnabled");
  assert.equal(tongueCalls[0]?.value, false);

  const { ctx: hop, calls: hopCalls } = makeCtx();
  const reply = runQuery("跳一下", hop);
  assert.equal(reply.quiet, true);
  reply.run?.();
  assert.deepEqual(hopCalls, [{ kind: "hop" }]);
});

// --- live screen snapshot & remote degradation ------------------------------

test("collectPageContext degrades to an empty control list without a DOM", () => {
  const page = collectPageContext("/downloads", { colorMode: "light" });
  assert.equal(page.route, "/downloads");
  assert.deepEqual(page.controls, []);
  assert.deepEqual(page.state, { colorMode: "light" });
});

test("runQueryAsync falls back to the local router with no API configured", async () => {
  const { ctx } = makeCtx();
  const reply = await runQueryAsync("打开设置", ctx);
  assert.deepEqual(reply.targets, ["settings"]);
});

test("runQueryAsync falls back outside the Tauri webview even when API is on", async () => {
  const { ctx } = makeCtx();
  const reply = await runQueryAsync("打开设置", ctx, {
    enabled: true,
    baseUrl: "https://example.invalid/v1",
    apiKey: "unused",
    model: "stub-model",
  });
  assert.deepEqual(
    reply.targets,
    ["settings"],
    "no IPC must mean no remote call"
  );
});
