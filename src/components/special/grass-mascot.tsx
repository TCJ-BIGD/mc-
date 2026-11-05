import { Box } from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MascotStage } from "@/components/special/frog3d/stage";
import {
  type AgentReply,
  resolveFrogTarget,
} from "@/components/special/frog-agent/agent";
import FrogChat from "@/components/special/frog-agent/frog-chat";
import { getBlockSkin, getFrogSkin } from "@/components/special/mascot-skins";
import { useLauncherConfig } from "@/contexts/config";
import styles from "@/styles/grass-mascot.module.css";

/* Lightweight 2.5D physics for the frog: it lives on the grass block's top
   surface (ground = y 0 in playground pixels). Drag it, toss it, and it falls
   back with a bounce. Left alone it hops now and then.
   The numbers stay in *pixels* — the 3D stage converts them to world units, so
   the feel is identical to before no matter the window size. */
const G = 2600; // gravity (px/s^2)
const REST = 0.45; // restitution (bounciness)
const FRICTION = 0.82; // horizontal friction on landing
const XW = 26; // horizontal wall (px from home) — keeps the frog on the block top
const LIFT = 108; // max lift above the block (px)
const GRAB_R = 75; // half the tap box in `grass-mascot.module.css`

/** the tongue's colour never changes with the skin — it is the one constant */
const TONGUE = "#e2536a";

/** visible = has a non-zero box and is at least partly on screen */
const isOnScreen = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.bottom > 0 &&
    r.top < window.innerHeight &&
    r.right > 0 &&
    r.left < window.innerWidth
  );
};

/** wait until a `data-frog-target` node exists, is on screen AND is actually
 *  pressable (not disabled — a version list still loading renders its button
 *  in a disabled state, and clicking that would be a no-op). Re-checked every
 *  frame so the frog never aims at a control that has not finished rendering
 *  after a route change. */
const waitForTarget = (id: string, timeoutMs = 4000): Promise<Element | null> =>
  new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      const el = resolveFrogTarget(id);
      const html = el as HTMLButtonElement | null;
      const enabled =
        !!html &&
        !html.disabled &&
        html.getAttribute("aria-disabled") !== "true" &&
        html.getAttribute("disabled") !== "" &&
        getComputedStyle(html).pointerEvents !== "none";
      if (el && enabled && isOnScreen(el)) return resolve(el);
      if (performance.now() - start > timeoutMs) return resolve(null);
      requestAnimationFrame(tick);
    };
    tick();
  });

/** The element that actually *does* something when pressed.
 *  Hooks are sometimes placed on a settings row (so a human can see which line
 *  the frog is on) while the real control — a switch, a select, a button — sits
 *  inside it. Press the innermost interactive descendant in that case, so one
 *  attribute on the row is enough to make the whole row operable. */
const pressable = (el: Element): HTMLElement => {
  const self = el as HTMLElement;
  const tag = el.tagName;
  if (
    tag === "BUTTON" ||
    tag === "A" ||
    tag === "INPUT" ||
    tag === "SELECT" ||
    tag === "TEXTAREA" ||
    el.getAttribute("role") === "button" ||
    el.getAttribute("role") === "switch" ||
    el.hasAttribute("data-frog-press")
  ) {
    return self;
  }
  const inner = el.querySelector<HTMLElement>(
    '[data-frog-press], [role="switch"], input[type="checkbox"], [role="checkbox"], select, button, a, input'
  );
  return inner ?? self;
};

/** Fill a text control the way a human typing would.
 *  React installs a *value tracker* on every controlled input, so assigning
 *  `el.value = x` directly is silently swallowed: onChange never fires and the
 *  next render puts the old value back. Calling the prototype's native setter
 *  bypasses that tracker, then a bubbling `input` event makes React commit the
 *  change. Search boxes, instance-name fields and API-key inputs all depend on
 *  this — without it the frog could click a field but never fill it. */
const fillControl = (el: HTMLElement, value: string): void => {
  el.focus?.();
  if (el.isContentEditable) {
    el.textContent = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const tag = el.tagName;
  const proto =
    tag === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : tag === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else (el as HTMLInputElement).value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

/** Press a single key on a focused control (Enter to search/submit, Escape to
 *  close a dialog, arrows to walk a list). React listens for keydown at its
 *  root, so a bubbling KeyboardEvent reaches every onKeyDown handler. */
const pressKey = (el: HTMLElement, key: string): void => {
  el.focus?.();
  const init: KeyboardEventInit = {
    key,
    code: key === " " ? "Space" : key,
    bubbles: true,
    cancelable: true,
  };
  el.dispatchEvent(new KeyboardEvent("keydown", init));
  el.dispatchEvent(new KeyboardEvent("keyup", init));
};

/** fly the tongue to an element and resolve once it makes contact.
 *  `shootTongueAt` reads the element's rect at fire time, so the aim is always
 *  live — shrinking the window mid-flight does not matter.
 *  The contact callback rides the render loop, so it never fires while the
 *  window is hidden or the stage was disposed mid-flight; the timeout keeps a
 *  plan from stalling forever in that case. */
const shootTongueTo = (stage: MascotStage, el: Element): Promise<void> =>
  new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    stage.shootTongueAt(el, finish, TONGUE);
    window.setTimeout(finish, 900);
  });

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
  const router = useRouter();
  const { config, update } = useLauncherConfig();
  const mascot = config.appearance.mascot ?? {
    blockSkin: "grass",
    frogSkin: "temperate",
    tongueEnabled: true,
  };

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const grabRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<MascotStage | null>(null);
  const skinsApplied = useRef("");

  /* Read inside callbacks, so toggling the setting takes effect on the next
     action instead of only after a restart (the reply callback is memoised). */
  const tongueRef = useRef(mascot.tongueEnabled ?? true);
  useEffect(() => {
    tongueRef.current = mascot.tongueEnabled ?? true;
  }, [mascot.tongueEnabled]);

  const [mounted, setMounted] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  /* The mascot lives on the navigation rail and must survive route changes, so
     it is pinned to the window rather than to a page. The rail is 184px wide,
     68px in its simplified layout, and animates between them — so its centre is
     measured instead of assumed. */
  const [railLeft, setRailLeft] = useState(16);
  /** the mascot is ~177px wide at full size; the rail shrinks to 68px in its
   *  simplified layout, so the model has to shrink with it */
  const [railZoom, setRailZoom] = useState(1);
  const railZoomRef = useRef(railZoom);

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

  // a tap (not a drag) opens the agent; the drag itself is unchanged
  const tap = useRef({ x: 0, y: 0, t: 0, moved: false });

  useEffect(() => setMounted(true), []);

  // --- keep the mascot centred on the navigation rail ----------------------
  useEffect(() => {
    if (!mounted) return;

    /* The rail element is replaced during hydration, so it is looked up afresh
       on every pass and re-observed when it changes — otherwise the observer
       stays attached to a detached node and the mascot keeps whatever zoom it
       measured on the first frame (which was ~0.73 instead of ~0.93). */
    let observed: Element | null = null;
    const measure = () => {
      const rail = document.querySelector("[data-sdcl-nav]");
      if (!rail) return;
      if (rail !== observed) {
        ro.disconnect();
        ro.observe(rail);
        observed = rail;
      }
      const r = rail.getBoundingClientRect();
      // the stage is 150px wide; centre it on the rail
      setRailLeft(Math.round(r.left + r.width / 2 - 75));
      /* Fit the mascot to the rail continuously instead of switching at a
         threshold: the rail's width jitters while it mounts, and one
         mid-flight reading used to pin the whole model at a bogus zoom.
         186 ≈ the widest the mascot may get before it touches the edges. */
      setRailZoom(Math.max(0.3, Math.min(1, (r.width - 10) / 186)));
    };
    const ro = new ResizeObserver(measure);

    measure();
    // belt and braces: re-measure for a few seconds until the layout settles
    const settle = window.setInterval(measure, 600);
    const stop = window.setTimeout(() => window.clearInterval(settle), 4000);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.clearInterval(settle);
      window.clearTimeout(stop);
      window.removeEventListener("resize", measure);
    };
  }, [mounted]);

  /* The frog survives navigation; its bubble should not. Once it has carried
     out the request (or the user simply moved on), the panel would only cover
     the new page's rail. */
  useEffect(() => {
    setChatOpen(false);
  }, [router.pathname]);

  // opening the bubble is the frog noticing you: it lights up for a moment
  useEffect(() => {
    if (chatOpen) stageRef.current?.setMood("happy", 1.6);
  }, [chatOpen]);

  /** the block's top-face centre, in viewport pixels */
  const syncAnchor = useCallback(() => {
    const el = anchorRef.current;
    const stage = stageRef.current;
    if (!el || !stage) return;
    const r = el.getBoundingClientRect();
    stage.setAnchor({ x: r.left, y: r.top });
  }, []);

  /** tell the rail how tall the mascot is, so the controls pinned to its bottom
   *  (the download progress ring) step over it instead of hiding behind it */
  const publishClearance = useCallback(() => {
    const stage = stageRef.current;
    const rail = document.querySelector<HTMLElement>("[data-sdcl-nav]");
    if (!stage || !rail) return;
    const top = stage.bounds().frog.top;
    rail.style.setProperty(
      "--sdcl-mascot-clear",
      `${Math.ceil(window.innerHeight - top + 14)}px`
    );
  }, []);

  // --- build the 3D stage (client only: it needs WebGL) --------------------
  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let stage: MascotStage | null = null;

    void import("@/components/special/frog3d/stage").then((mod) => {
      if (cancelled || !canvasRef.current) return;
      stage = new mod.MascotStage(
        canvasRef.current,
        getFrogSkin(mascot.frogSkin),
        getBlockSkin(mascot.blockSkin)
      );
      stageRef.current = stage;
      skinsApplied.current = `${mascot.frogSkin}/${mascot.blockSkin}`;
      stage.setZoom(railZoomRef.current);
      syncAnchor();
      stage.setPose(st.current.x, st.current.y, 0, 0);
      publishClearance();
    });

    return () => {
      cancelled = true;
      stage?.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, syncAnchor]);

  // --- reskin without rebuilding the whole scene ---------------------------
  useEffect(() => {
    const key = `${mascot.frogSkin}/${mascot.blockSkin}`;
    if (skinsApplied.current === key) return;
    skinsApplied.current = key;
    stageRef.current?.setSkins(
      getFrogSkin(mascot.frogSkin),
      getBlockSkin(mascot.blockSkin)
    );
  }, [mascot.frogSkin, mascot.blockSkin]);

  useEffect(() => {
    const onResize = () => {
      stageRef.current?.resize();
      syncAnchor();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncAnchor]);

  // the rail animates between 184px and 68px, so the model has to follow it
  useEffect(() => {
    railZoomRef.current = railZoom;
    const stage = stageRef.current;
    if (!stage) return;
    stage.setZoom(railZoom);
    syncAnchor();
    publishClearance();
  }, [railZoom, syncAnchor, publishClearance]);

  // --- actions: the tongue does the pressing ------------------------------
  /** a short pulse on the control the tongue just licked */
  const rippleAt = useCallback((target: Element) => {
    const r = target.getBoundingClientRect();
    const dot = document.createElement("div");
    dot.className = styles.ripple;
    dot.style.left = `${r.left + r.width / 2}px`;
    dot.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(dot);
    window.setTimeout(() => dot.remove(), 700);
  }, []);

  const performReply = useCallback(
    (reply: AgentReply, report?: (text: string | null) => void) => {
      // --- guided multi-step click sequence ---------------------------------
      // The frog flies to each control in turn, presses it, then waits for the
      // page to render the next one. Every coordinate is read live off the DOM
      // node, so a resized window never breaks the chain.
      if (reply.steps && reply.steps.length > 0) {
        const total = reply.steps.length;
        const settle = (ms: number) =>
          new Promise((r) => window.setTimeout(r, ms));

        /** The 3D stage comes from a dynamic import, so a request that lands in
         *  the first moments after launch used to find no stage at all and press
         *  the control with no tongue. Wait for the mascot to exist first. */
        const waitStage = async (): Promise<MascotStage | null> => {
          const t0 = performance.now();
          while (performance.now() - t0 < 1500) {
            const s = stageRef.current;
            if (s) return s;
            await settle(60);
          }
          return stageRef.current;
        };

        /** A visible "on it" flourish for steps that have no control to grab —
         *  `nav`, `set`, or a target that is not on this screen. Without it the
         *  app would move by itself and the frog would never reach out. */
        const flick = (s: MascotStage | null) =>
          new Promise<void>((resolve) => {
            const a = anchorRef.current?.getBoundingClientRect();
            if (!s || !a || !tongueRef.current) return resolve();
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              resolve();
            };
            s.shootTongueAtPoint({ x: a.left + 88, y: a.top - 36 }, finish);
            window.setTimeout(finish, 900);
          });

        void (async () => {
          // no tongue, no need to wait for the 3D stage at all
          const stage = tongueRef.current ? await waitStage() : null;
          stage?.setMood("happy", 3);
          let landed = 0; // click steps that actually found a control
          let lastNote = "";
          for (let i = 0; i < total; i++) {
            const step = reply.steps![i];
            const act = step.act ?? "click";
            const note = `(${i + 1}/${total}) ${step.say ?? ""}`;

            // --- nav: open a route (no on-screen button required) -----------
            if (act === "nav" && step.path) {
              report?.(note);
              await flick(stage);
              router.push(step.path);
              await settle(550);
              continue;
            }

            // --- set: write an enumerated configuration value ---------------
            if (act === "set" && step.key) {
              report?.(note);
              await flick(stage);
              // the action space carries strings, but some keys are booleans
              const value =
                step.value === "true"
                  ? true
                  : step.value === "false"
                    ? false
                    : step.value;
              update(step.key, value);
              await settle(350);
              continue;
            }

            // --- type / key: fill a text control or press a key on it --------
            // These are what make the remote agent able to search, name an
            // instance, paste a server URL or submit a form — everything a
            // player does with a keyboard that clicking alone cannot cover.
            if (act === "type" || act === "key") {
              const input = await waitForTarget(step.target ?? "");
              if (!input) {
                report?.(`⚠ 这一步没找到输入控件：${step.say || step.target}`);
                await flick(stage);
                continue;
              }
              report?.(note);
              const field = pressable(input);
              if (stage && tongueRef.current) {
                await shootTongueTo(stage, field);
              }
              rippleAt(field);
              if (act === "type") fillControl(field, step.value ?? "");
              else pressKey(field, step.value || "Enter");
              landed += 1;
              lastNote = step.say ?? "";
              await settle(430);
              continue;
            }

            // --- click: fly the tongue to the control and press it ----------
            // Polling works with or without the 3D stage, so a plan that spans a
            // route change still waits for the next control to render.
            const el = await waitForTarget(step.target ?? "");
            if (!el) {
              // This control is not on the screen we are on. Keep walking the
              // plan instead of aborting it: a later `nav` may lead somewhere
              // the remaining steps do exist, and dropping the whole chain used
              // to throw away the parts that would have worked.
              report?.(`⚠ 这一步没找到控件：${step.say || step.target}`);
              await flick(stage);
              continue;
            }
            report?.(note);
            const pressed = pressable(el);
            // The strike is decoration only: with it switched off the control is
            // pressed exactly the same way, just without the tongue crossing the
            // window. The ripple still marks what was pressed.
            if (stage && tongueRef.current) {
              await shootTongueTo(stage, pressed);
            }
            rippleAt(pressed);
            pressed.click();
            landed += 1;
            lastNote = step.say ?? "";
            // let navigation / re-render settle before the next hop
            await settle(430);
          }
          if (landed > 0) {
            report?.(`✓ ${lastNote || "完成"}`);
          } else {
            // nothing on screen matched the plan: run the reply's own action so
            // the request still lands (local replies always carry a fallback)
            await flick(stage);
            reply.run?.();
            report?.("⚠ 没找到对应按钮，已直接设置完成");
          }
        })();
        return;
      }

      // --- legacy single-target / direct action -----------------------------
      const stage = stageRef.current;
      if (!stage) {
        reply.run?.();
        return;
      }

      // it understood you and is about to do the thing: pleased face
      stage.setMood("happy", 2.4);

      if (!reply.quiet) {
        // prefer a real control on screen, so the frog visibly reaches out and
        // presses it instead of teleporting the user
        for (const id of reply.targets ?? []) {
          const el = resolveFrogTarget(id);
          if (!el) continue;
          const pressed = pressable(el);
          if (!tongueRef.current) {
            // tongue switched off: press it straight away, same result
            rippleAt(pressed);
            if (reply.run) reply.run();
            else pressed.click();
            return;
          }
          stage.shootTongueAt(
            pressed,
            () => {
              rippleAt(pressed);
              if (reply.run) reply.run();
              else pressed.click();
            },
            TONGUE
          );
          return;
        }

        // nothing to point at: a short flick in front of the frog, then act
        const a = anchorRef.current?.getBoundingClientRect();
        if (a && tongueRef.current) {
          stage.shootTongueAtPoint({ x: a.left + 88, y: a.top - 36 }, () =>
            reply.run?.()
          );
          return;
        }
      }

      reply.run?.();
    },
    [rippleAt, router, update]
  );

  // --- easter egg ---------------------------------------------------------
  const hop = useCallback(() => {
    const s = st.current;
    s.vy = -620;
    s.vx = (Math.random() - 0.5) * 110;
    s.idle = 0;
  }, []);

  /** user hit send: a quick "oh!" — eyes wide, then it settles */
  const speak = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.nudge();
    stage.setMood("surprised", 0.9);
  }, []);

  /** while the answer is being worked out, the frog visibly thinks about it */
  const think = useCallback((busy: boolean) => {
    stageRef.current?.setMood(busy ? "thinking" : "idle");
  }, []);

  // close the bubble on outside click / Escape
  useEffect(() => {
    if (!chatOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (chatRef.current?.contains(target)) return;
      if (grabRef.current?.contains(target)) return; // the frog toggles it
      setChatOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [chatOpen]);

  // --- physics loop -------------------------------------------------------
  useEffect(() => {
    const grab = grabRef.current;
    if (!grab) return;

    st.current.reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let raf = 0;
    let prev = performance.now();
    let tick = 0;
    /* Offset of the frog's real bounding box from the hit-box's resting place.
       Reading it from the renderer instead of hard-coding it keeps the tap area
       on the animal no matter how the block is scaled or where it is anchored —
       guessing the trim here is what made the agent un-clickable. */
    let trim = { x: 0, y: 48 };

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
      tap.current = { x: e.clientX, y: e.clientY, t: s.lastT, moved: false };
      grab.setPointerCapture?.(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      const s = st.current;
      if (!s.dragging) return;
      if (
        Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 6
      ) {
        tap.current.moved = true;
      }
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
      grab.releasePointerCapture?.(e.pointerId);
      s.vx = Math.max(-900, Math.min(900, s.vx));
      s.vy = Math.max(-1200, Math.min(1200, s.vy));
      s.idle = 0;

      // a short press that never moved = a tap → open/close the agent bubble
      const held = performance.now() - tap.current.t;
      if (!tap.current.moved && held < 420) {
        setChatOpen((open) => !open);
      }
    };

    grab.addEventListener("pointerdown", onDown);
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
            s.vx = (Math.random() - 0.5) * 200;
            s.idle = 0;
          }
        } else if (s.y !== 0 || s.vx !== 0) {
          s.idle = 0;
        }
      }

      // squash & stretch recovery (juice on landing)
      if (s.squash > 0) s.squash = Math.max(0, s.squash - dt * 6);
      const tilt = Math.max(-16, Math.min(16, s.vx * 0.018));

      // the DOM hit-box rides along with the frog so it stays grabbable;
      // re-measure every few frames, not every frame — the model barely moves
      if (++tick % 6 === 0) {
        const host = grab.parentElement?.getBoundingClientRect();
        const b = stageRef.current?.bounds();
        if (host && b) {
          // resting centre AFTER the CSS `translate(-50%,-50%)`: bottom-143
          // minus one full box height (the -50% shift eats another GRAB_R)
          trim = {
            x: (b.frog.left + b.frog.right) / 2 - (host.left + host.width / 2),
            y:
              (b.frog.top + b.frog.bottom) / 2 -
              (host.bottom - 143 - GRAB_R * 2),
          };
        }
      }
      grab.style.transform = `translate(-50%, -50%) translate3d(${(
        trim.x + s.x
      ).toFixed(2)}px, ${(trim.y + s.y).toFixed(2)}px, 0)`;

      stageRef.current?.setPose(s.x, s.y, s.squash, tilt);

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      grab.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <>
      {/* Full-viewport WebGL layer. It has to be this big: the tongue leaves
          the mascot's corner entirely to reach buttons on the other side of the
          window. It never eats clicks. */}
      {mounted &&
        createPortal(
          <canvas ref={canvasRef} aria-hidden className={styles.stageCanvas} />,
          document.body
        )}

      {/* Pinned to the window, not to a page: the mascot is mounted once by the
          main layout and simply never unmounts when the route changes. */}
      <Box
        position="fixed"
        left={`${railLeft}px`}
        bottom="26px"
        zIndex={70}
        pointerEvents="none"
        width="150px"
        height="250px"
      >
        {/* zero-size marker: its viewport position IS the block's top centre */}
        <div ref={anchorRef} className={styles.anchor} />
        <div ref={grabRef} className={styles.grab} />
        <Box ref={chatRef} pointerEvents="auto">
          {chatOpen && (
            <FrogChat
              onClose={() => setChatOpen(false)}
              onSpeak={speak}
              onBusy={think}
              onHop={hop}
              onPerform={performReply}
            />
          )}
        </Box>
      </Box>
    </>
  );
};

export default GrassMascot;
