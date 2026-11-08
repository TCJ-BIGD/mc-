// 一次性：从本地 dev server 重新抓取 launch 页 1280x800 高清源截图，
// 覆盖 public/images/tutorial/sdcl-guide/launch.src.jpg。
// 红圈坐标以百分比存储于 sdcl-guide.json，与分辨率无关，复用即可。
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const OUT = join(
  ROOT,
  "public",
  "images",
  "tutorial",
  "sdcl-guide",
  "launch.src.jpg"
);
const PORT = 9361;
const PROFILE = join(ROOT, ".workbuddy", "tmp", "edgeprof-launch-src");
const W = 1280;
const H = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => {
  try {
    readFileSync(p);
    return true;
  } catch {
    return false;
  }
});
if (!edge) throw new Error("Edge not found");

async function main() {
  const child = spawn(
    edge,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      "--no-proxy-server",
      "--disable-gpu",
      "--hide-scrollbars",
      "--window-size=1280,800",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  let ws;
  try {
    let version = null;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        if (r.ok) {
          version = await r.json();
          break;
        }
      } catch {
        /* not up yet */
      }
      await sleep(250);
    }
    if (!version) throw new Error("headless Edge did not start");

    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const target = list.find((t) => t.type === "page");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id || !pending.has(m.id)) return;
      const { resolve: ok, reject: bad } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? bad(new Error(JSON.stringify(m.error))) : ok(m.result);
    };
    const send = (method, params = {}) =>
      new Promise((ok, bad) => {
        const id = ++seq;
        pending.set(id, { resolve: ok, reject: bad });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: W,
      height: H,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // 走 dev server：等开场动画播完（约 4.2s）+ 渲染
    await send("Page.navigate", { url: "http://localhost:3000/launch" });
    await sleep(6000);
    await send("Runtime.evaluate", {
      expression: "document.fonts.ready.then(() => true)",
      awaitPromise: true,
    });
    const shot = await send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 92,
      clip: { x: 0, y:0, width: W, height: H, scale: 1 },
      captureBeyondViewport: false,
    });
    writeFileSync(OUT, Buffer.from(shot.data, "base64"));
    console.log(`launch.src.jpg written: ${readFileSync(OUT).length} bytes`);
  } finally {
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  }
}

main().catch((e) => {
  console.error("FAILED", e);
  process.exitCode = 1;
});
