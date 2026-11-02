import { useEffect, useRef } from "react";

/**
 * 加载失败趣味页的小青蛙跑酷（仿 Chrome 断网小恐龙）。
 * 纯 Canvas + 手绘像素精灵，Minecraft 方块风、彩色。
 * - 空格 / ↑ / W / 点击 / 触摸：开始、跳跃、重来
 * - 障碍：仙人掌、史莱姆、彩色方块（随机色）
 * - 计分 + 本地最高分
 */

// ---- 基础分辨率（CSS 放大 + 像素化，保证方块感） ----
const BASE_W = 480;
const BASE_H = 160;
const GROUND_Y = 132; // 地面顶部 y
const FROG_X = 54;
const CELL = 2; // 像素块边长
const FROG_W = 14 * CELL; // 28
const FROG_H = 12 * CELL; // 24
const FROG_REST = GROUND_Y - FROG_H;

const GRAVITY = 1700; // px/s^2
const JUMP_V = -560; // px/s
const BASE_SPEED = 175; // px/s
const MAX_SPEED = 470;

type ObstacleType = "cactus" | "slime" | "block";
interface Obstacle {
  x: number;
  w: number;
  h: number;
  type: ObstacleType;
  color?: string;
  counted: boolean;
}

const PALETTE: Record<string, string> = {
  g: "#4caf50",
  d: "#2e7d32",
  l: "#a5d6a7",
  w: "#ffffff",
  k: "#1b1b1b",
  p: "#ffb3c8",
  b: "#81c784",
  s: "#66bb6a",
  t: "#43a047",
};

// 14×12，朝右。RUN1 / RUN2 仅腿部不同；JUMP 收腿；DEAD 用同样的精灵竖向翻转（肚皮朝上=晕了）
const FROG_RUN1 = [
  ".....ww...ww..",
  ".....wk...wk..",
  "....dddddddd..",
  "...dggggggggd.",
  "..dgglllggggd.",
  "..dggggppgggd.",
  "..dgggpppgggd.",
  "..dgggggggggd.",
  "...dgggggggd..",
  "...dg.dd.dg...",
  "...d..dd..d...",
  "..............",
];
const FROG_RUN2 = [
  ".....ww...ww..",
  ".....wk...wk..",
  "....dddddddd..",
  "...dggggggggd.",
  "..dgglllggggd.",
  "..dggggppgggd.",
  "..dgggpppgggd.",
  "..dgggggggggd.",
  "...dgggggggd..",
  "...d.dd.ddg...",
  "....d..d.d....",
  "..............",
];
const FROG_JUMP = [
  ".....ww...ww..",
  ".....wk...wk..",
  "....dddddddd..",
  "...dggggggggd.",
  "..dgglllggggd.",
  "..dggggppgggd.",
  "..dgggpppgggd.",
  "..dgggggggggd.",
  "...dgggggggd..",
  "...dggggggd...",
  "....dggdd.....",
  "..............",
];

const CACTUS = [
  ".gg..",
  ".gg..",
  "dggd.",
  "dggd.",
  "ggggg",
  "ggggg",
  "ggggg",
  "ggggg",
  "ggggg",
  ".ggg.",
  ".ggg.",
  ".ggg.",
];

const SLIME = [
  "..gggg..",
  ".gggggg.",
  "gggggggg",
  "gkggkggg",
  "gggggggg",
  "gggggggg",
  ".gggggg.",
  "..gggg..",
];

const BLOCK_COLORS = [
  "#ef5350",
  "#42a5f5",
  "#ffee58",
  "#ab47bc",
  "#ffa726",
  "#26c6da",
];

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: string[],
  ox: number,
  oy: number,
  cell: number,
  flipY = false
) {
  const h = sprite.length;
  for (let r = 0; r < h; r++) {
    const row = sprite[flipY ? h - 1 - r : r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      const color = PALETTE[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    }
  }
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, size, size);
  // 顶部高光
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fillRect(x, y, size, Math.max(2, size * 0.18));
  // 底部阴影
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(
    x,
    y + size - Math.max(2, size * 0.18),
    size,
    Math.max(2, size * 0.18)
  );
}

export interface FrogRunnerProps {
  /** 自定义画布最大显示宽度（CSS px），默认 640 */
  maxWidth?: number;
}

const FrogRunner: React.FC<FrogRunnerProps> = ({ maxWidth = 640 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    let raf = 0;
    let last = performance.now();

    const state = { mode: "ready" as "ready" | "playing" | "over" };
    let y = FROG_REST;
    let vy = 0;
    let grounded = true;
    let speed = BASE_SPEED;
    let score = 0;
    let high = Number(localStorage.getItem("sdcl-frog-highscore") || 0);
    let obstacles: Obstacle[] = [];
    let spawnTimer = 0.8;
    let frame = 0;
    let cloudOff = 0;

    const reset = () => {
      obstacles = [];
      score = 0;
      speed = BASE_SPEED;
      y = FROG_REST;
      vy = 0;
      grounded = true;
      spawnTimer = 0.8;
      state.mode = "playing";
    };

    const jump = () => {
      if (state.mode === "ready") {
        reset();
        vy = JUMP_V;
        grounded = false;
        return;
      }
      if (state.mode === "over") {
        reset();
        vy = JUMP_V;
        grounded = false;
        return;
      }
      if (grounded) {
        vy = JUMP_V;
        grounded = false;
      }
    };

    const spawnObstacle = () => {
      const roll = Math.random();
      if (roll < 0.45) {
        const w = 5 * CELL;
        const h = 12 * CELL;
        obstacles.push({
          x: BASE_W + 10,
          w,
          h,
          type: "cactus",
          counted: false,
        });
      } else if (roll < 0.75) {
        const w = 8 * CELL;
        const h = 8 * CELL;
        obstacles.push({ x: BASE_W + 10, w, h, type: "slime", counted: false });
      } else {
        const size = (Math.random() < 0.5 ? 8 : 10) * CELL;
        const color =
          BLOCK_COLORS[Math.floor(Math.random() * BLOCK_COLORS.length)];
        obstacles.push({
          x: BASE_W + 10,
          w: size,
          h: size,
          type: "block",
          color,
          counted: false,
        });
      }
    };

    const update = (dt: number) => {
      frame += dt;
      if (state.mode !== "playing") return;

      // 物理
      vy += GRAVITY * dt;
      y += vy * dt;
      if (y >= FROG_REST) {
        y = FROG_REST;
        vy = 0;
        grounded = true;
      } else {
        grounded = false;
      }

      // 提速
      speed = Math.min(MAX_SPEED, BASE_SPEED + score * 1.4);

      // 移动 + 计分 + 碰撞
      const frogBox = {
        x: FROG_X + 4,
        y: y + 3,
        w: FROG_W - 8,
        h: FROG_H - 4,
      };
      for (const o of obstacles) {
        o.x -= speed * dt;
        const oBox = {
          x: o.x + 2,
          y: GROUND_Y - o.h + 2,
          w: o.w - 4,
          h: o.h - 3,
        };
        if (
          frogBox.x < oBox.x + oBox.w &&
          frogBox.x + frogBox.w > oBox.x &&
          frogBox.y < oBox.y + oBox.h &&
          frogBox.y + frogBox.h > oBox.y
        ) {
          state.mode = "over";
          if (score > high) {
            high = score;
            localStorage.setItem("sdcl-frog-highscore", String(high));
          }
        }
        if (!o.counted && o.x + o.w < FROG_X) {
          o.counted = true;
          score += 1;
        }
      }
      obstacles = obstacles.filter((o) => o.x + o.w > -10);

      // 生成
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnObstacle();
        const gap = 150 + Math.random() * 150 + Math.min(160, score * 0.6);
        spawnTimer = gap / speed;
      }

      cloudOff = (cloudOff + speed * dt * 0.25) % BASE_W;
    };

    const drawBackground = () => {
      // 天空（overworld 白天）
      const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      sky.addColorStop(0, "#aee9ff");
      sky.addColorStop(1, "#e9f8ff");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, BASE_W, GROUND_Y);
      // 太阳
      ctx.fillStyle = "#ffe082";
      ctx.fillRect(BASE_W - 52, 16, 22, 22);
      ctx.fillStyle = "rgba(255,224,130,0.4)";
      ctx.fillRect(BASE_W - 56, 12, 30, 30);
      // 云（视差）
      ctx.fillStyle = "#ffffff";
      const cloud = (cx: number, cy: number, s: number) => {
        ctx.fillRect(cx, cy, s * 3, s);
        ctx.fillRect(cx + s, cy - s, s * 2, s);
        ctx.fillRect(cx + s * 2, cy + s * 0.5, s * 2, s * 0.5);
      };
      const cx1 = ((BASE_W - cloudOff * 1.2) % (BASE_W + 80)) - 40;
      const cx2 = ((BASE_W - cloudOff * 0.8 + 240) % (BASE_W + 80)) - 40;
      cloud(cx1, 30, 5);
      cloud(cx2, 54, 4);
      // 远山
      ctx.fillStyle = "#bfe6a8";
      ctx.fillRect(0, GROUND_Y - 22, BASE_W, 22);
      ctx.fillStyle = "#a8db8c";
      for (let i = 0; i < BASE_W; i += 40) {
        ctx.fillRect(i, GROUND_Y - 30, 22, 30);
      }
    };

    const drawGround = () => {
      // 草地
      ctx.fillStyle = "#5cb85c";
      ctx.fillRect(0, GROUND_Y, BASE_W, 6);
      ctx.fillStyle = "#7ed957";
      ctx.fillRect(0, GROUND_Y, BASE_W, 2);
      // 泥土
      ctx.fillStyle = "#9c6b3f";
      ctx.fillRect(0, GROUND_Y + 6, BASE_W, BASE_H - GROUND_Y - 6);
      // 泥土纹理
      ctx.fillStyle = "#85592f";
      for (let i = 0; i < BASE_W; i += 16) {
        ctx.fillRect(i + 4, GROUND_Y + 12, 4, 4);
        ctx.fillRect(i + 10, GROUND_Y + 22, 4, 4);
      }
    };

    const drawObstacles = () => {
      for (const o of obstacles) {
        const oy = GROUND_Y - o.h;
        if (o.type === "cactus") {
          drawSprite(ctx, CACTUS, o.x, oy, CELL);
        } else if (o.type === "slime") {
          drawSprite(ctx, SLIME, o.x, oy, CELL);
        } else {
          drawBlock(ctx, o.x, oy, o.w, o.color || "#ef5350");
        }
      }
    };

    const drawFrog = () => {
      let sprite = FROG_RUN1;
      if (state.mode === "over") {
        sprite = FROG_RUN1;
      } else if (!grounded) {
        sprite = FROG_JUMP;
      } else {
        sprite = Math.floor(frame * 9) % 2 === 0 ? FROG_RUN1 : FROG_RUN2;
      }
      drawSprite(ctx, sprite, FROG_X, y, CELL, state.mode === "over");
    };

    const drawHud = () => {
      ctx.fillStyle = "#1b1b1b";
      ctx.font = "bold 13px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.fillText(`分数 ${score}`, BASE_W - 10, 18);
      ctx.font = "bold 9px ui-monospace, monospace";
      ctx.fillStyle = "#444";
      ctx.fillText(`最高 ${high}`, BASE_W - 10, 32);
      ctx.textAlign = "left";
    };

    const drawOverlay = () => {
      ctx.textAlign = "center";
      if (state.mode === "ready") {
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(0, 58, BASE_W, 40);
        ctx.fillStyle = "#fff";
        ctx.font = "bold 14px ui-monospace, monospace";
        ctx.fillText("小青蛙跳跳", BASE_W / 2, 74);
        ctx.font = "bold 10px ui-monospace, monospace";
        ctx.fillText("空格 / 点击 开始", BASE_W / 2, 90);
      } else if (state.mode === "over") {
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.fillRect(0, 50, BASE_W, 56);
        ctx.fillStyle = "#fff";
        ctx.font = "bold 16px ui-monospace, monospace";
        ctx.fillText("游戏结束", BASE_W / 2, 72);
        ctx.font = "bold 11px ui-monospace, monospace";
        ctx.fillText(`分数 ${score}   最高 ${high}`, BASE_W / 2, 90);
        ctx.font = "bold 10px ui-monospace, monospace";
        ctx.fillText("空格 / 点击 重来", BASE_W / 2, 100);
      }
      ctx.textAlign = "left";
    };

    const draw = () => {
      ctx.clearRect(0, 0, BASE_W, BASE_H);
      drawBackground();
      drawGround();
      drawObstacles();
      drawFrog();
      drawHud();
      drawOverlay();
    };

    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      update(dt);
      draw();
      raf = requestAnimationFrame(loop);
    };

    // 输入
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        jump();
      }
    };
    const onPointer = () => jump();
    const onVisibility = () => {
      last = performance.now();
    };
    window.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", onPointer);
    document.addEventListener("visibilitychange", onVisibility);

    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={BASE_W}
      height={BASE_H}
      style={{
        width: "100%",
        maxWidth,
        height: "auto",
        imageRendering: "pixelated",
        display: "block",
        borderRadius: 10,
        boxShadow: "0 8px 30px rgba(0,0,0,0.35)",
        background: "#aee9ff",
        touchAction: "manipulation",
        cursor: "pointer",
      }}
    />
  );
};

export default FrogRunner;
