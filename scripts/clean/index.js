#!/usr/bin/env node
/**
 * 清理开发过程中留下的残留文件。
 *
 * 背景：截图 / E2E 脚本会用 `--user-data-dir` 起一个独立的 Edge 实例，
 * 每个 profile 约 85 MB。早期脚本把目录名写成 `edgeprof-xxx-${Date.now()}`，
 * 每次运行都生成新目录且从不回收，几天就能累积到十几个 GB。
 * 现在脚本已统一使用固定目录 `.workbuddy/tmp/edgeprof-shared`，由本命令负责回收。
 *
 * 用法：
 *   pnpm clean              清理 Edge 测试 profile + .next 缓存
 *   pnpm clean --all        额外清理 Rust 增量编译缓存与 cli 编译产物
 *   pnpm clean --dry-run    只统计，不删除
 *
 * 安全：检测到 dev server / cargo 正在运行时，会跳过对应目录而不是强行删除。
 */

const { execSync } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");
const chalk = require("chalk");

const ROOT = path.resolve(__dirname, "../..");
const DRY_RUN = process.argv.includes("--dry-run");
const ALL = process.argv.includes("--all");

const DEV_PORTS = [3000, 3001];

function humanSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function sizeOf(target) {
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    total += sizeOf(path.join(target, entry.name));
  }
  return total;
}

function removeDir(target) {
  // 某些环境下删除会走系统回收站，首次调用可能因冷启动超时，重试一次即可
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      fs.rmSync(target, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      });
      return true;
    } catch (error) {
      if (attempt === 2) {
        console.error(
          chalk.red(
            `  删除失败：${path.relative(ROOT, target)} — ${error.message}`
          )
        );
        return false;
      }
    }
  }
  return false;
}

function isPortListening(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(300);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function isDevServerRunning() {
  for (const port of DEV_PORTS) {
    if (await isPortListening(port)) return true;
  }
  return false;
}

function isCargoRunning() {
  try {
    if (process.platform === "win32") {
      const out = execSync('tasklist /FI "IMAGENAME eq cargo.exe" /NH', {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      return /cargo\.exe/i.test(out);
    }
    execSync("pgrep -x cargo", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** 收集 .workbuddy/tmp 下所有 Edge 测试 profile 目录 */
function collectEdgeProfiles() {
  const tmp = path.join(ROOT, ".workbuddy/tmp");
  if (!fs.existsSync(tmp)) return [];
  return fs
    .readdirSync(tmp, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("edgeprof"))
    .map((entry) => path.join(tmp, entry.name));
}

async function main() {
  const plan = [];
  const devRunning = await isDevServerRunning();
  const cargoRunning = isCargoRunning();

  for (const dir of collectEdgeProfiles()) {
    plan.push({ target: dir, skip: null, hint: "Edge 测试 profile 残留" });
  }

  plan.push({
    target: path.join(ROOT, ".next"),
    skip: devRunning
      ? "dev server 正在运行（先停掉 tauri dev / next dev）"
      : null,
    hint: "Next.js 编译缓存",
  });

  if (ALL) {
    plan.push({
      target: path.join(ROOT, "src-tauri/target/debug/incremental"),
      skip: cargoRunning ? "cargo 正在编译（先停掉）" : null,
      hint: "Rust 增量编译缓存，下次构建会重建",
    });
    plan.push({
      target: path.join(ROOT, "cli/target"),
      skip: null,
      hint: "CLI 编译产物",
    });
  }

  console.log(
    chalk.bold(`\nSDCL clean${DRY_RUN ? chalk.yellow("  [dry-run]") : ""}\n`)
  );
  console.log(chalk.gray("─".repeat(52)));

  let freed = 0;
  let removed = 0;

  for (const item of plan) {
    const label = path.relative(ROOT, item.target).replace(/\\/g, "/");
    if (!fs.existsSync(item.target)) continue;

    if (item.skip) {
      console.log(
        `${chalk.yellow("跳过")}  ${label}  ${chalk.gray(`— ${item.skip}`)}`
      );
      continue;
    }

    const size = sizeOf(item.target);
    if (DRY_RUN) {
      console.log(
        `${chalk.cyan("可清")}  ${label}  ${chalk.gray(humanSize(size))}`
      );
      freed += size;
      continue;
    }
    if (removeDir(item.target)) {
      console.log(
        `${chalk.green("已删")}  ${label.padEnd(44)} ${chalk.gray(humanSize(size))}`
      );
      freed += size;
      removed++;
    }
  }

  console.log(chalk.gray("─".repeat(52)));
  if (plan.length === 0) {
    console.log(chalk.green("没有需要清理的内容。\n"));
    return;
  }
  const verb = DRY_RUN ? "预计可释放" : `已释放（${removed} 项）`;
  console.log(chalk.bold(`${verb}：${humanSize(freed)}\n`));
}

main().catch((error) => {
  console.error(chalk.red(error.stack || error.message));
  process.exit(1);
});
