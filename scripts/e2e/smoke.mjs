#!/usr/bin/env node

/**
 * SDCL smoke E2E —— 一条最小但真实的端到端链路：
 *   启动器窗口渲染 → 一级导航 → 下载页 → 直接安装入口可见 → 无致命错误。
 *
 * 默认（真机）：连 Tauri WebView2 的 CDP，断言真实启动器窗口里的 DOM。
 *   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev
 *   node scripts/e2e/smoke.mjs
 *
 * 回退（--browser）：用本机 Edge 打开 dev server，供无 GUI / CI 使用。
 *   pnpm dev
 *   node scripts/e2e/smoke.mjs --browser
 *
 * 环境变量：SMOKE_CDP（默认 http://127.0.0.1:9222）、SMOKE_URL（默认 http://localhost:3000）
 * 退出码：任一硬断言失败为 1，全通过为 0。软检查只报告、不阻断（例如首次启动的欢迎弹窗）。
 */
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const MODE = process.argv.includes("--browser") ? "browser" : "cdp";
const CDP = process.env.SMOKE_CDP ?? "http://127.0.0.1:9222";
const BASE_URL = process.env.SMOKE_URL ?? "http://localhost:3000";
const EDGE = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);

const checks = [];
const fatalErrors = [];
const notes = [];

async function connect() {
  if (MODE === "cdp") {
    try {
      const res = await fetch(`${CDP}/json/version`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      throw new Error(
        `真机 CDP 不可用（${CDP}）：${e.message}\n` +
          `请先启动：WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev\n` +
          `或改用浏览器模式：node scripts/e2e/smoke.mjs --browser`
      );
    }
    const browser = await chromium.connectOverCDP(CDP);
    for (const ctx of browser.contexts()) {
      for (const page of ctx.pages()) {
        if (/localhost:3000|tauri\.localhost/.test(page.url())) {
          return { browser, page };
        }
      }
    }
    await browser.close();
    throw new Error("CDP 已连接，但没有找到启动器页面（检查窗口是否已打开）");
  }

  if (!EDGE) throw new Error("未找到本机 Edge，无法使用 --browser 模式");
  const browser = await chromium.launch({
    executablePath: EDGE,
    headless: true,
    args: ["--no-proxy-server", "--disable-gpu", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  try {
    const res = await page.goto(BASE_URL, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    if (!res || !res.ok()) throw new Error(`HTTP ${res?.status()}`);
  } catch (e) {
    await browser.close();
    throw new Error(
      `dev server 不可用（${BASE_URL}）：${e.message}\n请先运行 pnpm dev`
    );
  }
  return { browser, page };
}

/**
 * Chakra keeps hidden popovers (colour / skin pickers) in the DOM with
 * role="dialog", so only visible Modal containers count. A fresh install
 * also shows a first-run welcome/terms modal with closeOnEsc=false, and a
 * previous dev run can leave a "last run crashed" alert. Both overlay every
 * click, so dismiss them exactly like a real user would before asserting.
 */
async function dismissFirstRunModal(page) {
  const visibleModals = page.locator(
    ".chakra-modal__content-container:visible"
  );
  for (let i = 0; i < 3; i++) {
    if ((await visibleModals.count()) === 0) return 0;
    const modal = visibleModals.first();
    if ((await modal.locator('img[alt="banner"]').count()) > 0) {
      // "agree" is the last footer button; "exit" is the ghost one before it
      await modal
        .locator("button")
        .last()
        .click({ timeout: 8000 })
        .catch(() => {});
    } else {
      // A crash-recovery alert (or any other info dialog) has an explicit
      // Close button. Never guess at a generic footer button — it might be a
      // destructive confirmation.
      const close = modal.locator('button[aria-label="Close"]');
      if ((await close.count()) === 0) return await visibleModals.count();
      await close
        .first()
        .click({ timeout: 8000 })
        .catch(() => {});
    }
    await page.waitForTimeout(400);
  }
  return await visibleModals.count();
}

async function check(name, fn, { soft = false } = {}) {
  try {
    const detail = await fn();
    checks.push({ name, ok: true, soft, detail });
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (e) {
    checks.push({ name, ok: false, soft, detail: e.message });
    console.log(
      `  ${soft ? "!" : "✗"} ${name}${soft ? " (软检查)" : ""} — ${e.message}`
    );
  }
}

let browser;
try {
  const conn = await connect();
  browser = conn.browser;
  const { page } = conn;
  page.setDefaultTimeout(15000);

  page.on("pageerror", (e) => fatalErrors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    // Next dev / 第三方资源的已知噪声不算启动器致命错误
    if (
      /favicon|React DevTools|Download the React|hydration|Hydration/i.test(
        text
      )
    )
      return;
    fatalErrors.push(`console: ${text}`);
  });

  console.log(
    `\nSDCL smoke E2E [${MODE === "cdp" ? "真机 WebView2 CDP" : "Edge 浏览器"}]\n`
  );
  console.log(`  页面：${page.url()}\n`);

  const blocking = await dismissFirstRunModal(page);
  if (blocking > 0) {
    console.log(`  ! 仍有 ${blocking} 个可见 Modal，后续点击可能被遮挡\n`);
  }

  await check("启动器主窗口已渲染侧边栏", async () => {
    await page.waitForSelector("[data-sdcl-nav]", { timeout: 30000 });
    const box = await page.locator("[data-sdcl-nav]").boundingBox();
    if (!box || box.width < 100)
      throw new Error("侧边栏尺寸异常（布局可能坏了）");
    return `${Math.round(box.width)}×${Math.round(box.height)}`;
  });

  await check("一级导航项齐全", async () => {
    // Scope to the rail: page-level tab bars also use [data-frog-target].
    const n = await page.locator("[data-sdcl-nav] [data-frog-target]").count();
    if (n < 5) throw new Error(`侧边栏只找到 ${n} 个导航项，预期 >= 5`);
    return `${n} 项`;
  });

  await check("点击侧边栏进入下载页（真实用户路径）", async () => {
    // 重复运行时页面可能停在下载页，先回启动页，确保测的是「跳转」而非「恰好在此」
    if ((await page.evaluate(() => location.pathname)) === "/downloads") {
      // SPA navigation on purpose: a full reload would replay the first-run
      // welcome/terms flow and overlay the click we want to test.
      await page.locator('[data-frog-target="home"]').first().click();
      await page.waitForFunction(() => location.pathname === "/launch", null, {
        timeout: 20000,
      });
    }
    await page.locator('[data-frog-target="downloads"]').first().click();
    await page.waitForFunction(() => location.pathname === "/downloads", null, {
      timeout: 20000,
    });
    return await page.evaluate(() => location.pathname);
  });

  await check("下载页保留直接安装入口（去掉了创建实例向导）", async () => {
    await page.waitForSelector('[data-frog-target="game-install-latest"]', {
      timeout: 20000,
    });
    return "game-install-latest 可见";
  });

  await check(
    "下载页没有残留弹窗",
    async () => {
      // Hidden Chakra popovers also carry role="dialog"; only real visible
      // Modal containers matter here.
      const modals = await page
        .locator(".chakra-modal__content-container:visible")
        .count();
      if (modals > 0) {
        notes.push(`检测到 ${modals} 个可见 Modal（可能是首次启动欢迎/条款）`);
        throw new Error(`${modals} 个可见 Modal`);
      }
      return "0 个可见 Modal";
    },
    { soft: true }
  );

  await check("无致命前端错误", async () => {
    if (fatalErrors.length)
      throw new Error(fatalErrors.slice(0, 3).join(" | "));
    return "pageerror / console.error 均为 0";
  });
} catch (e) {
  console.error(`\n连接失败：${e.message}\n`);
  process.exit(1);
} finally {
  // connectOverCDP 的 close 只断开调试连接，不会关掉用户的启动器窗口
  if (browser) await browser.close().catch(() => {});
}

for (const n of notes) console.log(`  · ${n}`);
const hard = checks.filter((c) => !c.soft);
const failed = hard.filter((c) => !c.ok);
const softFailed = checks.filter((c) => c.soft && !c.ok);
console.log(
  `\n结果：${hard.length - failed.length}/${hard.length} 硬断言通过` +
    (softFailed.length ? `，${softFailed.length} 条软检查未过（不阻断）` : "") +
    `\n`
);
process.exit(failed.length ? 1 : 0);
