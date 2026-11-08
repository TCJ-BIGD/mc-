#!/usr/bin/env node

/**
 * SDCL 单测运行器 —— 零新增依赖。
 *
 * 纯逻辑（意图路由、下载目的地决策）都是 TypeScript 且带 `@/` 别名，Node 不能直接
 * 执行。这里用项目已有的 esbuild 把 tests/unit/*.test.ts 打包成 ESM，再交给
 * Node 22 内置的 `node --test` 运行。esbuild 顺带读 tsconfig.json 的 paths，
 * 并把只有 Tauri webview 里才存在的模块换成下面的 stub，让单测不必起窗口。
 *
 *   node scripts/test/run.mjs            # 跑全部
 *   node scripts/test/run.mjs frog       # 只跑文件名含 frog 的用例
 */
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const TESTS = path.join(ROOT, "tests/unit");
const OUT = path.join(ROOT, ".workbuddy/tmp/test-build");
const TS_CONFIG = path.join(ROOT, "tsconfig.json");
const STUB_TAURI = path.join(TESTS, "../stubs/tauri-core.mjs");
const STUB_ENV = path.join(TESTS, "../stubs/env.mjs");

const filter = process.argv[2] ?? "";
const entries = readdirSync(TESTS)
  .filter((f) => f.endsWith(".test.ts") && f.includes(filter))
  .map((f) => path.join(TESTS, f));

if (entries.length === 0) {
  console.error(`没有匹配的测试文件（filter: "${filter}"）`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

/** Only the two modules that need a live Tauri window are replaced. */
const stubs = {
  name: "sdcl-test-stubs",
  setup(b) {
    b.onResolve({ filter: /^@tauri-apps\/api\/core$/ }, () => ({
      path: STUB_TAURI,
    }));
    b.onResolve({ filter: /^@\/utils\/env$/ }, () => ({ path: STUB_ENV }));
  },
};

await build({
  entryPoints: entries,
  outdir: OUT,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  tsconfig: TS_CONFIG,
  plugins: [stubs],
  outExtension: { ".js": ".mjs" },
  logLevel: "warning",
});

const built = readdirSync(OUT)
  .filter((f) => f.endsWith(".test.mjs"))
  .map((f) => path.join(OUT, f));

const result = spawnSync(process.execPath, ["--test", ...built], {
  stdio: "inherit",
  cwd: ROOT,
});
process.exit(result.status ?? 1);
