import { Box } from "@chakra-ui/react";
import { useEffect, useRef } from "react";
import GrassBlock from "@/components/special/grass-block";
import MascotFrog from "@/components/special/mascot-frog";
import styles from "@/styles/grass-mascot.module.css";

/* lightweight 2.5D physics for the frog: it lives on the grass block's
   top surface (ground = y 0). Drag it around, toss it, and it falls back
   with a bounce; left alone it breathes and occasionally hops. */
const G = 2600; // gravity (px/s^2)
const REST = 0.45; // restitution (bounciness)
const FRICTION = 0.82; // horizontal friction on landing
const XW = 48; // horizontal wall (px from home)
const LIFT = 82; // max lift above the block (px)

interface PhysState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dragging: boolean;
  grabX: number;
  grabY: number;
  lastX: number;
  lastY: number;
  lastT: number;
  idle: number;
  squash: number;
  reduce: boolean;
}

const GrassMascot = () => {
  const frogRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const st = useRef<PhysState>({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    dragging: false,
    grabX: 0,
    grabY: 0,
    lastX: 0,
    lastY: 0,
    lastT: 0,
    idle: 0,
    squash: 0,
    reduce: false,
  });

  useEffect(() => {
    const frog = frogRef.current;
    const shadow = shadowRef.current;
    if (!frog) return;

    st.current.reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let raf = 0;
    let prev = performance.now();

    const onDown = (e: PointerEvent) => {
      e.stopPropagation();
      const s = st.current;
      s.dragging = true;
      s.idle = 0;
      s.grabX = e.clientX - s.x;
      s.grabY = e.clientY - s.y;
      s.lastX = e.clientX;
      s.lastY = e.clientY;
      s.lastT = performance.now();
      s.vx = 0;
      s.vy = 0;
      frog.setPointerCapture?.(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      const s = st.current;
      if (!s.dragging) return;
      const now = performance.now();
      const dt = Math.max(1, now - s.lastT) / 1000;
      let nx = e.clientX - s.grabX;
      let ny = e.clientY - s.grabY;
      nx = Math.max(-XW, Math.min(XW, nx));
      ny = Math.max(-LIFT, Math.min(0, ny));
      s.vx = (nx - s.x) / dt;
      s.vy = (ny - s.y) / dt;
      s.x = nx;
      s.y = ny;
      s.lastX = e.clientX;
      s.lastY = e.clientY;
      s.lastT = now;
    };

    const onUp = (e: PointerEvent) => {
      const s = st.current;
      if (!s.dragging) return;
      s.dragging = false;
      frog.releasePointerCapture?.(e.pointerId);
      s.vx = Math.max(-900, Math.min(900, s.vx));
      s.vy = Math.max(-1200, Math.min(1200, s.vy));
      s.idle = 0;
    };

    frog.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    const loop = (now: number) => {
      const s = st.current;
      let dt = (now - prev) / 1000;
      prev = now;
      if (dt > 0.05) dt = 0.05;

      if (!s.dragging) {
        s.vy += G * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;

        // ground = top of the grass block
        if (s.y > 0) {
          s.y = 0;
          if (s.vy > 60) {
            s.vy = -s.vy * (s.reduce ? 0 : REST);
            s.squash = 1;
          } else {
            s.vy = 0;
          }
          s.vx *= FRICTION;
          if (Math.abs(s.vx) < 6) s.vx = 0;
        }

        // walls
        if (s.x < -XW) {
          s.x = -XW;
          s.vx = -s.vx * (s.reduce ? 0 : REST);
        }
        if (s.x > XW) {
          s.x = XW;
          s.vx = -s.vx * (s.reduce ? 0 : REST);
        }
        s.vx *= 0.992;

        // occasional idle hop when settled
        if (!s.reduce && s.y === 0 && s.vx === 0) {
          s.idle += dt;
          if (s.idle > 2.6 && Math.random() < 0.012) {
            s.vy = -640 - Math.random() * 220;
            s.vx = (Math.random() - 0.5) * 360;
            s.idle = 0;
          }
        } else if (s.y !== 0 || s.vx !== 0) {
          s.idle = 0;
        }
      }

      // squash & stretch recovery (juice on landing)
      if (s.squash > 0) s.squash = Math.max(0, s.squash - dt * 6);
      const sq = s.squash;
      const sx = 1 + 0.22 * sq;
      const sy = 1 - 0.26 * sq;
      const tilt = Math.max(-16, Math.min(16, s.vx * 0.018));

      frog.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(
        2
      )}px, 0) rotate(${tilt.toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(
        3
      )})`;

      if (shadow) {
        const lift = Math.min(Math.abs(s.y), 200);
        const sc = 1 - lift / 230;
        const op = 0.42 * (1 - lift / 260);
        shadow.style.transform = `translateX(${(-s.x * 0.25).toFixed(1)}px) scale(${sc.toFixed(
          3
        )})`;
        shadow.style.opacity = op.toFixed(3);
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      frog.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <Box
      position="absolute"
      left="16px"
      bottom="40px"
      zIndex={50}
      pointerEvents="none"
      width="150px"
      height="250px"
    >
      <Box className={styles.blockSlot}>
        <GrassBlock />
      </Box>
      <Box ref={shadowRef} className={styles.shadow} />
      <Box ref={frogRef} className={styles.frogWrap}>
        <div className={styles.frog3d}>
          <div className={styles.frogBreath}>
            <MascotFrog />
          </div>
        </div>
      </Box>
    </Box>
  );
};

export default GrassMascot;
