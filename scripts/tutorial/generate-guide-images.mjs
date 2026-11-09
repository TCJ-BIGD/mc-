// 把「界面截图 + 红圈 + 编号」烘焙成一张纯截图图（不带书页装帧）。
// 源截图（裸界面）提交在 public/images/tutorial/sdcl-guide/<name>.src.jpg，
// 输出覆盖同目录 <name>.jpg（书页实际使用的图片）。
// 红圈坐标以百分比存储于 sdcl-guide.json（steps[].marks），与分辨率无关；
// 编号附注文字（steps[].notes）不烘焙进图，由教程页图册在图下方渲染。
// 改完圈注后，重跑本脚本即可重新生成三张图，无需手动作图。
//
//   node scripts/tutorial/generate-guide-images.mjs
//
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const IMG_DIR = join(ROOT, "public", "images", "tutorial", "sdcl-guide");
const BOOK = JSON.parse(
  readFileSync(join(ROOT, "public", "books", "sdcl-guide.json"), "utf8")
);

// 与源截图一致：1280x800（16:10），红圈按百分比铺满整张图
const W = 1280;
const H = 800;
const PORT = 9358;
const PROFILE = join(ROOT, ".workbuddy", "tmp", "edgeprof-guide-pure");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const SHOTS = ["home", "instances", "launch"];

const htmlFor = (step, dataUri) => {
  const marks = (step.marks ?? [])
    .map((m) => {
      // 编号牌压在红圈上缘中点；圈太靠上时往下压，保证不裁出画面
      const topPct = Math.max(m.y - m.h / 2, 2.6);
      const leftPct = Math.min(Math.max(m.x, 3.4), 96.6);
      return `<div class="mark" style="left:${m.x - m.w / 2}%;top:${m.y - m.h / 2}%;width:${m.w}%;height:${m.h}%"><span class="badge" style="top:${topPct}%;left:${leftPct}%">${m.n}</span></div>`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:${W}px;height:${H}px;overflow:hidden}
  body{font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Segoe UI",sans-serif}
  .shot{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#0b0f14}
  .shot img{display:block;width:100%;height:100%;object-fit:cover}
  .mark{position:absolute;border:5px solid #e0342b;
    border-radius:48% 52% 50% 47% / 52% 47% 53% 48%;
    transform:rotate(-1.5deg);
    box-shadow:0 0 0 3px rgba(255,255,255,.8),0 2px 10px rgba(0,0,0,.5),
      inset 0 0 0 2px rgba(255,255,255,.35)}
  .badge{position:absolute;transform:translate(-50%,-50%);
    width:44px;height:44px;
    border-radius:50%;background:#c62a20;color:#fff;font-size:26px;font-weight:800;
    line-height:44px;text-align:center;box-shadow:0 0 0 3px #fff,0 2px 5px rgba(0,0,0,.45)}
  </style></head><body><div class="shot"><img src="${dataUri}" alt="">${marks}</div></body></html>`;
};

async function main() {
  mkdirSync(PROFILE, { recursive: true });

  const edge = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((p) => existsSync(p));
  if (!edge) throw new Error("Edge not found");

  rmSync(PROFILE, { recursive: true, force: true });
  const child = spawn(
    edge,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      "--no-proxy-server",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--window-size=1280,800",
      "--allow-file-access-from-files",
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

    const list = await (
      await fetch(`http://127.0.0.1:${PORT}/json/list`)
    ).json();
    const target = list.find((t) => t.type === "page");
    if (!target) throw new Error("no page target");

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

    for (const [idx, name] of SHOTS.entries()) {
      const step = BOOK.steps[idx];
      const src = join(IMG_DIR, `${name}.src.jpg`);
      if (!existsSync(src)) throw new Error(`missing source ${src}`);
      const raw = readFileSync(src);
      const dataUri = `data:image/jpeg;base64,${raw.toString("base64")}`;
      const htmlPath = join(PROFILE, `compose-${name}.html`);
      writeFileSync(htmlPath, htmlFor(step, dataUri), "utf8");
      await send("Page.navigate", {
        url: pathToFileURL(resolve(htmlPath)).href,
      });
      await sleep(600);
      await send("Runtime.evaluate", {
        expression: "document.fonts.ready.then(() => true)",
        awaitPromise: true,
      });
      const shot = await send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 92,
        clip: { x: 0, y: 0, width: W, height: H, scale: 1 },
        captureBeyondViewport: false,
      });
      const out = join(IMG_DIR, `${name}.jpg`);
      writeFileSync(out, Buffer.from(shot.data, "base64"));
      console.log(
        `${name}: ${raw.length} -> ${readFileSync(out).length} bytes`
      );
    }
  } finally {
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
    rmSync(PROFILE, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error("FAILED", e);
  process.exitCode = 1;
});
