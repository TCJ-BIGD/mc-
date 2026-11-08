// 把「界面截图 + 红圈 + 编号 + 附注」烘焙成一张竖版纯图片手册页。
// 源截图（裸界面）提交在 public/images/tutorial/sdcl-guide/<name>.src.jpg，
// 输出覆盖同目录 <name>.jpg（书页实际使用的图片）。
// 红圈坐标 / 附注文字来自 public/books/sdcl-guide.json（steps[].marks / notes）。
// 改完文案或圈注后，重跑本脚本即可重新生成三张图，无需手动作图。
//
//   node scripts/tutorial/generate-guide-images.mjs
//
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const IMG_DIR = join(ROOT, "public", "images", "tutorial", "sdcl-guide");
const BOOK = JSON.parse(
  readFileSync(join(ROOT, "public", "books", "sdcl-guide.json"), "utf8")
);

const W = 900;
const H = 1200;
const PORT = 9358;
const PROFILE = join(ROOT, ".workbuddy", "tmp", "edgeprof-guide-pure");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const SHOTS = ["home", "instances", "launch"];

const htmlFor = (step, chapter, dataUri) => {
  const marks = (step.marks ?? [])
    .map(
      (m) =>
        `<div class="mark" style="left:${m.x - m.w / 2}%;top:${m.y - m.h / 2}%;width:${m.w}%;height:${m.h}%"><span class="badge">${m.n}</span></div>`
    )
    .join("");
  const notes = (step.notes ?? [])
    .map(
      (n) =>
        `<div class="note"><span class="num">${n.n}</span><span class="txt">${esc(n.text)}</span></div>`
    )
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:${W}px;height:${H}px;overflow:hidden}
  body{font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Segoe UI",sans-serif;color:#3d2b18;
    background:linear-gradient(100deg,#efe3c4 0%,#f8f0da 30%,#f2e7cb 100%)}
  .sheet{width:${W}px;height:${H}px;display:flex;flex-direction:column;
    padding:32px 40px 26px;position:relative}
  .sheet:before{content:"";position:absolute;inset:14px;border:2px solid rgba(120,88,48,.28);
    border-radius:10px;pointer-events:none}
  .kicker{font-size:18px;letter-spacing:.16em;color:#8d6236;font-weight:700;
    display:flex;align-items:center;gap:12px}
  .kicker:after{content:"";flex:1;height:2px;background:rgba(140,98,54,.35)}
  .head{padding-top:10px}
  .title{font-size:46px;font-weight:800;line-height:1.2;color:#3a2515;
    border-left:9px solid #c62a20;padding-left:18px;margin-top:10px}
  .sub{font-size:21px;line-height:1.5;color:#6a4c2c;padding-left:27px;margin-top:8px}
  .shot{position:relative;width:820px;height:512px;margin:6px auto 0;
    border:4px solid #4a3520;border-radius:6px;overflow:hidden;
    box-shadow:0 8px 20px rgba(60,38,20,.35),inset 0 0 0 2px rgba(255,255,255,.25)}
  .shot img{display:block;width:100%;height:100%;object-fit:cover}
  .mark{position:absolute;border:4px solid #e0342b;
    border-radius:48% 52% 50% 47% / 52% 47% 53% 48%;
    transform:rotate(-1.5deg);
    box-shadow:0 0 0 3px rgba(255,255,255,.8),0 2px 10px rgba(0,0,0,.5),
      inset 0 0 0 2px rgba(255,255,255,.35)}
  .badge{position:absolute;top:-19px;left:50%;transform:translateX(-50%);
    width:36px;height:36px;
    border-radius:50%;background:#c62a20;color:#fff;font-size:21px;font-weight:800;
    line-height:36px;text-align:center;box-shadow:0 0 0 3px #fff,0 2px 5px rgba(0,0,0,.45)}
  .notes{flex:1;display:flex;flex-direction:column;justify-content:space-evenly;
    margin:22px 0 0;gap:12px}
  .note{display:flex;gap:16px;align-items:flex-start;
    background:rgba(255,252,242,.78);border:1px solid rgba(120,80,40,.32);
    border-left:7px solid #c62a20;border-radius:9px;padding:12px 16px;
    box-shadow:0 2px 6px rgba(80,52,24,.12)}
  .num{flex:0 0 auto;width:38px;height:38px;border-radius:50%;background:#b8342a;
    color:#fff;font-size:21px;font-weight:800;line-height:38px;text-align:center}
  .txt{font-size:25px;line-height:1.45;font-weight:600;color:#3a2a18}
  .foot{text-align:center;font-size:18px;color:#8b6a41;letter-spacing:.04em;
    padding-top:14px}
  </style></head><body><div class="sheet">
    <div class="head">
      <div class="kicker">SDCL 使用手册 &nbsp;·&nbsp; 第 ${chapter} 章</div>
      <div class="title">${esc(step.h)}</div>
      <div class="sub">${esc(step.p)}</div>
    </div>
    <div class="shot"><img src="${dataUri}" alt="">${marks}</div>
    <div class="notes">${notes}</div>
    <div class="foot">红圈编号与下方说明一一对应 &nbsp;·&nbsp; 点击图片可放大查看</div>
  </div></body></html>`;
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
      "--window-size=900,1200",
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

    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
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
      writeFileSync(htmlPath, htmlFor(step, idx + 1, dataUri), "utf8");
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
      console.log(`${name}: ${raw.length} -> ${readFileSync(out).length} bytes`);
    }
  } finally {
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    rmSync(PROFILE, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error("FAILED", e);
  process.exitCode = 1;
});
