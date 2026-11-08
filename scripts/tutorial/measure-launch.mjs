// 用 Playwright 在 1280x800 的 live /launch 页面上，测量「尚未选择角色」卡
// 和「启动游戏」按钮的真实 bounding rect（百分比，与截图分辨率无关），
// 用于更新 sdcl-guide.json 的 launch 步骤 marks。
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

const W = 1280;
const H = 800;
const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => existsSync(p));
if (!edge) throw new Error("Edge not found");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await chromium.launch({
    executablePath: edge,
    headless: true,
    args: ["--no-proxy-server", "--disable-gpu", "--hide-scrollbars"],
  });
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
  });
  await page.goto("http://localhost:3000/launch", {
    waitUntil: "networkidle",
    timeout: 30000,
  });
  await sleep(4000);
  await page.evaluate(() => document.fonts && document.fonts.ready);

  const probe = await page.evaluate(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const r = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return {
        x: +(b.x / W * 100).toFixed(2),
        y: +(b.y / H * 100).toFixed(2),
        w: +(b.width / W * 100).toFixed(2),
        h: +(b.height / H * 100).toFixed(2),
      };
    };
    const card = document.querySelector('[class*="selected-user-card"]');
    const btn = document.getElementById("main-launch-button");
    return { card: r(card), btn: r(btn), innerW: W, innerH: H };
  });
  console.log(JSON.stringify(probe, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error("FAILED", e);
  process.exitCode = 1;
});
