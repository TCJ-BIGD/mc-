import { Box } from "@chakra-ui/react";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { LuMoveDiagonal2 } from "react-icons/lu";
import styles from "@/styles/draggable-panel.module.css";

/** half of the 26px handle, centred on the panel's bottom-left corner */
const HANDLE_OVERHANG = 13;
/** breathing room left between a panel and the hero's edge */
const EDGE_PAD = 10;
/** the frameless-window drag strip occupies the top 24px of the hero */
const TOP_SAFE = 24;
/** grid size (px) used by the optional "snap to grid" placement aid */
const GRID = 20;

/** storage prefixes shared with LaunchHero ("reset layout" clears both) */
export const PANEL_OFFSET_PREFIX = "sdcl.launch.offset.";
export const PANEL_SCALE_PREFIX = "sdcl.launch.scale.";

/** per-panel zoom limits — each block is sized on its own */
const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

/**
 * Wheel sensitivity, applied exponentially so a notch of the wheel changes the
 * size by a constant RATIO at any zoom level (2x → 2.2x feels like 1x → 1.1x).
 * One notch in Chrome reports deltaY = 100 → ~12% per notch.
 */
const WHEEL_ZOOM_RATE = 0.0012;
/** how long the "%" bubble lingers after a zoom gesture */
const HUD_MS = 900;
/** wheel gestures fire in bursts — write storage once the burst settles */
const SCALE_COMMIT_MS = 260;

const clampScale = (v: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(v * 100) / 100));

interface PanelLimits {
  minDx: number;
  maxDx: number;
  minDy: number;
  maxDy: number;
}

export interface PanelPosition {
  x: number;
  y: number;
}

const ZERO: PanelPosition = { x: 0, y: 0 };

interface DraggablePanelProps {
  /** stable key used to persist this panel's offset from its natural position */
  id: string;
  children: React.ReactNode;
  className?: string;
  /** when true the panel can be moved/resized (handles + shortcuts appear) */
  editable?: boolean;
  /** when true, dragging snaps the panel to a global grid for precise placement */
  gridSnap?: boolean;
  /** bump to re-read the saved offset/zoom (used by "reset layout") */
  resetKey?: number;
}

/**
 * Wraps a hero block WITHOUT changing its place in the normal flow layout.
 * The saved value is an offset applied through `transform`, which never
 * affects sibling layout — so toggling edit mode, or moving one block, leaves
 * every other block exactly where it was. "Customize layout" is therefore just
 * permission to drag, not a re-arrangement of the page.
 *
 * Three ways to manipulate a panel, all of them direct-manipulation:
 *
 *  - bottom-left hex handle  → drag to move (mouse only discovers it on hover)
 *  - middle mouse button     → drag the panel from ANY point on its surface
 *  - bottom-right corner     → drag to resize, following the cursor
 *  - Ctrl + wheel            → zoom in/out under the cursor
 *
 * Everything is clamped to the hero: it has `overflow: hidden`, so a panel
 * pushed past the edge would lose its handle and could never be grabbed again.
 * Offsets and zoom persist to localStorage so the layout survives reloads.
 */
const DraggablePanel: React.FC<DraggablePanelProps> = ({
  id,
  children,
  className,
  editable = true,
  gridSnap = false,
  resetKey = 0,
}) => {
  const { t } = useTranslation();
  // v2 stores a relative offset; legacy absolute positions live under the
  // `sdcl.launch.layout.*` prefix and are ignored/purged by LaunchHero.
  const storageKey = `${PANEL_OFFSET_PREFIX}${id}`;
  const scaleKey = `${PANEL_SCALE_PREFIX}${id}`;
  const [offset, setOffset] = useState<PanelPosition>(ZERO);
  /** this panel's own zoom factor (1 = natural size) */
  const [scale, setScale] = useState(1);
  /** what the pointer is currently doing — drives cursors and z-index */
  const [mode, setMode] = useState<"move" | "resize" | null>(null);
  /** transient "128%" bubble shown while resizing / wheeling */
  const [hud, setHud] = useState<number | null>(null);

  // latest live offset, so onUp can persist the final value (not stale state)
  const offsetRef = useRef<PanelPosition>(ZERO);
  /**
   * Where the user WANTS the panel (last drop position / saved value), as
   * opposed to `offset`, which is that intent clamped to the current bounds.
   * The two diverge when zooming up shoves a panel back inside the hero: the
   * intent stays put, so zooming back down returns the panel home instead of
   * leaving it stranded where the clamp parked it.
   */
  const intentRef = useRef<PanelPosition>(ZERO);
  const panelRef = useRef<HTMLDivElement>(null);
  const limitsRef = useRef<PanelLimits | null>(null);
  const moveStart = useRef<{
    px: number;
    py: number;
    ox: number;
    oy: number;
  } | null>(null);
  /**
   * Resize follows the cursor: the panel scales around its top-left corner
   * (`transform-origin: 0 0`), so the ratio between the cursor's distance from
   * that corner now and when the drag started IS the zoom ratio. No drift, and
   * the corner stays glued to the pointer.
   */
  const resizeStart = useRef<{
    cx: number;
    cy: number;
    dist: number;
    scale: number;
  } | null>(null);
  /** scale mirrored into a ref so native (non-React) listeners read it live */
  const scaleRef = useRef(1);
  const hudTimer = useRef<number | null>(null);
  const commitTimer = useRef<number | null>(null);

  const persist = useCallback(
    (pos: PanelPosition) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(pos));
      } catch {
        /* ignore storage failures */
      }
    },
    [storageKey]
  );

  /**
   * Zoom is a per-panel view preference. 100% is the default state, so it is
   * stored as an absent key — that keeps "has this layout been customized?"
   * honest (a panel someone only zoomed still counts, see LaunchHero).
   */
  const persistScale = useCallback(
    (value: number) => {
      try {
        if (Math.abs(value - 1) < 1e-6) localStorage.removeItem(scaleKey);
        else localStorage.setItem(scaleKey, String(value));
      } catch {
        /* ignore storage failures */
      }
    },
    [scaleKey]
  );

  /** apply a zoom without touching storage (used on every frame of a gesture) */
  const setScaleLive = useCallback((next: number) => {
    const clamped = clampScale(next);
    scaleRef.current = clamped;
    setScale(clamped);
    return clamped;
  }, []);

  const showHud = useCallback((value: number) => {
    setHud(value);
    if (hudTimer.current) window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHud(null), HUD_MS);
  }, []);

  /** wheel gestures arrive in bursts; flush the value once they stop */
  const scheduleScaleCommit = useCallback(() => {
    if (commitTimer.current) window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null;
      persistScale(scaleRef.current);
    }, SCALE_COMMIT_MS);
  }, [persistScale]);

  /**
   * Allowed offset range. `offsetLeft/Top` give the panel's natural position
   * inside its positioned flow container and are NOT affected by transforms,
   * which makes them a stable base for the delta.
   *
   * The range is REAL, not forced to contain 0. Zooming a panel up can push its
   * natural position outside the hero; keeping "0 is always legal" would then
   * pin the range to 0 and let the enlarged card hang off the screen. So a
   * grown panel is allowed (and forced) to move inwards — including negative
   * dx/dy. A panel at 100% still sits inside the flow layout, so nothing moves
   * on its own in the default state.
   */
  const getLimits = useCallback((): PanelLimits | null => {
    const el = panelRef.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return null;
    const pw = host.clientWidth;
    const ph = host.clientHeight;
    // visual size after zoom — clamp keeps the whole scaled card inside the
    // hero. The handle is counter-scaled, so its overhang stays constant.
    const w = el.offsetWidth * scale;
    const h = el.offsetHeight * scale;
    const minX = HANDLE_OVERHANG + 2; // handle sticks out to the left
    const minY = TOP_SAFE;
    const maxX = pw - w - EDGE_PAD;
    const maxY = ph - h - HANDLE_OVERHANG - EDGE_PAD; // handle below
    let minDx = minX - el.offsetLeft;
    let maxDx = maxX - el.offsetLeft;
    let minDy = minY - el.offsetTop;
    let maxDy = maxY - el.offsetTop;
    // Wider/taller than the hero (extreme zoom in a tiny window): the two
    // bounds cross. Pin to the top-left bound so the card's content start stays
    // visible and the drag stays stable instead of inverting the range.
    if (minDx > maxDx) maxDx = minDx;
    if (minDy > maxDy) maxDy = minDy;
    return { minDx, maxDx, minDy, maxDy };
  }, [scale]);

  const clamp = useCallback(
    (pos: PanelPosition, lim: PanelLimits | null = getLimits()) => {
      if (!lim) return { x: pos.x, y: pos.y };
      return {
        x: Math.min(Math.max(pos.x, lim.minDx), lim.maxDx),
        y: Math.min(Math.max(pos.y, lim.minDy), lim.maxDy),
      };
    },
    [getLimits]
  );

  // always-current clamp, so effects can use it without re-running on zoom
  const clampRef = useRef(clamp);
  clampRef.current = clamp;

  /**
   * Optional "snap to grid" placement aid. Snaps the panel's ABSOLUTE position
   * (relative to the hero's grid origin = the panel's offsetParent padding box,
   * the same reference the visible grid overlay uses) to the nearest grid cell,
   * then converts back to a relative offset so it stays a pure transform.
   * Only affects active dragging — a panel at its natural (zero) offset, or a
   * stored free offset, is never moved retroactively when the grid is toggled.
   */
  const snap = useCallback(
    (pos: PanelPosition): PanelPosition => {
      if (!gridSnap) return pos;
      const el = panelRef.current;
      const baseX = el ? el.offsetLeft : 0;
      const baseY = el ? el.offsetTop : 0;
      return {
        x: Math.round((baseX + pos.x) / GRID) * GRID - baseX,
        y: Math.round((baseY + pos.y) / GRID) * GRID - baseY,
      };
    },
    [gridSnap]
  );

  /**
   * Restore the saved offset on mount / after a reset. The stored value is the
   * user's intent; what gets rendered is that intent clamped to the current
   * bounds (a layout saved in a bigger window, or with a bigger zoom, may no
   * longer fit). The stored value is deliberately NOT rewritten here.
   *
   * Note: the latest `clamp` is read through a ref. It is rebuilt whenever the
   * panel is zoomed, and a plain dependency would make every zoom re-read
   * storage and overwrite the live offset.
   */
  useEffect(() => {
    let restored: PanelPosition = ZERO;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<PanelPosition>;
        if (typeof saved?.x === "number" && typeof saved?.y === "number") {
          restored = { x: saved.x, y: saved.y };
        }
      }
    } catch {
      /* corrupt/blocked storage — fall back to natural position */
    }
    intentRef.current = restored;
    const corrected = clampRef.current(restored);
    offsetRef.current = corrected;
    setOffset(corrected);
  }, [storageKey, resetKey]);

  // Restore this panel's saved zoom on mount / after a reset.
  useEffect(() => {
    let restored = 1;
    try {
      const raw = localStorage.getItem(scaleKey);
      const v = raw ? parseFloat(raw) : NaN;
      if (!Number.isNaN(v)) restored = clampScale(v);
    } catch {
      /* corrupt/blocked storage — fall back to natural size */
    }
    scaleRef.current = restored;
    setScale(restored);
  }, [scaleKey, resetKey]);

  // Keep the rendered offset legal when the window resizes (the flow layout may
  // move the natural position). The intent is untouched — window grows back and
  // the panel returns to where the user put it.
  useEffect(() => {
    const recheck = () => {
      const cur = offsetRef.current;
      const next = clampRef.current(intentRef.current);
      if (next.x === cur.x && next.y === cur.y) return;
      offsetRef.current = next;
      setOffset(next);
    };
    window.addEventListener("resize", recheck);
    return () => window.removeEventListener("resize", recheck);
  }, []);

  // Re-clamp when this panel's zoom changes: a larger scale grows its visual
  // footprint, so the legal range shrinks and an enlarged card must be pulled
  // back inside the hero. Only the rendered offset moves; the intent stays, so
  // zooming back out returns the panel to its own position.
  useEffect(() => {
    const cur = offsetRef.current;
    const next = clampRef.current(intentRef.current);
    if (next.x === cur.x && next.y === cur.y) return;
    offsetRef.current = next;
    setOffset(next);
  }, [scale]);

  /**
   * Ctrl (or ⌘) + wheel zooms the panel under the cursor.
   *
   * Bound natively with `passive: false`: React attaches wheel listeners
   * passively, so the built-in Ctrl+wheel page zoom could not be suppressed and
   * the whole launcher would scale up behind the card.
   */
  useEffect(() => {
    const el = panelRef.current;
    if (!el || !editable) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      // deltaMode 1 = lines, 2 = pages; normalise to pixels so a notch means
      // the same thing on every device
      const dy =
        e.deltaMode === 1
          ? e.deltaY * 16
          : e.deltaMode === 2
            ? e.deltaY * 400
            : e.deltaY;
      const next = setScaleLive(
        scaleRef.current * Math.exp(-dy * WHEEL_ZOOM_RATE)
      );
      showHud(next);
      scheduleScaleCommit();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [editable, setScaleLive, showHud, scheduleScaleCommit]);

  // gesture bookkeeping must not outlive the component
  useEffect(
    () => () => {
      if (hudTimer.current) window.clearTimeout(hudTimer.current);
      if (commitTimer.current) window.clearTimeout(commitTimer.current);
    },
    []
  );

  /** left-button drag from the bottom-left hex handle */
  const onHandleDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const cur = offsetRef.current;
    moveStart.current = { px: e.clientX, py: e.clientY, ox: cur.x, oy: cur.y };
    limitsRef.current = getLimits();
    setMode("move");
  };

  /**
   * Middle button starts a move from ANY point on the panel. Handled in the
   * capture phase so a child that swallows pointer events (a button, a link)
   * cannot make the middle button dead over part of the card.
   */
  const onPanelDownCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!editable || e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    panelRef.current?.setPointerCapture(e.pointerId);
    const cur = offsetRef.current;
    moveStart.current = { px: e.clientX, py: e.clientY, ox: cur.x, oy: cur.y };
    limitsRef.current = getLimits();
    setMode("move");
  };

  /** left-button drag on the bottom-right corner grip */
  const onResizeDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = panelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    resizeStart.current = {
      cx: r.left,
      cy: r.top,
      // a tiny panel would make the ratio explode on the first pixel
      dist: Math.max(24, Math.hypot(e.clientX - r.left, e.clientY - r.top)),
      scale: scaleRef.current,
    };
    setMode("resize");
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rs = resizeStart.current;
    if (rs) {
      const dist = Math.hypot(e.clientX - rs.cx, e.clientY - rs.cy);
      const next = setScaleLive((rs.scale * dist) / rs.dist);
      showHud(next);
      return;
    }
    const s = moveStart.current;
    if (!s) return;
    const next = clamp(
      snap({ x: s.ox + e.clientX - s.px, y: s.oy + e.clientY - s.py }),
      limitsRef.current ?? getLimits()
    );
    offsetRef.current = next;
    setOffset(next);
  };

  const onPointerUp = () => {
    if (resizeStart.current) {
      resizeStart.current = null;
      persistScale(scaleRef.current);
      setMode(null);
      return;
    }
    const s = moveStart.current;
    if (s) {
      const cur = offsetRef.current;
      // A drop is what defines "where the user wants this panel". Without a
      // real move (a click on the handle) the intent must stay untouched —
      // otherwise a panel that was only pushed back by a zoom would be
      // recorded at that temporary spot.
      const moved = cur.x !== s.ox || cur.y !== s.oy;
      if (moved) {
        intentRef.current = cur;
        if (cur.x === 0 && cur.y === 0) {
          // dragged back home: not a custom layout, don't keep a stored value
          // that would show the "reset" button
          try {
            localStorage.removeItem(storageKey);
          } catch {
            /* ignore storage failures */
          }
        } else {
          persist(cur);
        }
      }
    }
    moveStart.current = null;
    limitsRef.current = null;
    setMode(null);
  };

  /** double-click the grip to snap back to 100% without opening "reset" */
  const onResetScale = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const next = setScaleLive(1);
    persistScale(next);
    showHud(next);
  };

  return (
    <Box
      ref={panelRef}
      data-panel-id={id}
      data-panel-scale={scale}
      className={`${styles.panel}${mode === "move" ? ` ${styles.dragging}` : ""}${
        mode === "resize" ? ` ${styles.resizing}` : ""
      }${className ? ` ${className}` : ""}`}
      style={{
        transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
      }}
      onPointerDownCapture={onPanelDownCapture}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // a middle click that ends up not being a drag must not paste / autoscroll
      onAuxClick={(e) => {
        if (editable && e.button === 1) e.preventDefault();
      }}
    >
      {children}

      {editable && hud !== null && (
        /* zoom read-out. Counter-scaled so it keeps a constant on-screen size
           and stays glued to the panel's top-right corner. */
        <Box
          className={styles.scaleHud}
          style={{ transform: `scale(${1 / scale})` }}
          aria-live="polite"
        >
          {`${Math.round(hud * 100)}%`}
        </Box>
      )}

      {editable && (
        /* resize grip, bottom-right corner. Drag it and the panel follows the
           cursor: the panel scales around its top-left corner, so the pointer's
           distance from that corner maps 1:1 onto the zoom factor. */
        <Box
          className={styles.resizeHandle}
          style={{ transform: `scale(${1 / scale})` }}
          onPointerDown={onResizeDown}
          onDoubleClick={onResetScale}
          aria-label={t("LaunchPage.shortcuts.resize")}
          title={t("LaunchPage.shortcuts.resize")}
          role="button"
          tabIndex={-1}
          data-panel-resize
        >
          <LuMoveDiagonal2 />
        </Box>
      )}

      {editable && (
        <Box
          className={styles.handle}
          /* counter-scaled like the grip: the handle keeps a constant 26px size
             and stays centred on the panel's bottom-left corner (translate
             first moves the element centre there, then it scales around that
             centre), so a 200% panel does not grow a 52px blob. */
          style={{ transform: `translate(-50%, 50%) scale(${1 / scale})` }}
          onPointerDown={onHandleDown}
          aria-label={t("LaunchPage.shortcuts.move")}
          title={t("LaunchPage.shortcuts.move")}
          role="button"
          tabIndex={-1}
        >
          <svg
            viewBox="0 0 24 24"
            width="100%"
            height="100%"
            shapeRendering="crispEdges"
            aria-hidden
          >
            <path
              d="M12 2 L20.66 7 L20.66 17 L12 22 L3.34 17 L3.34 7 Z"
              fill="currentColor"
              opacity="0.5"
            />
          </svg>
        </Box>
      )}
    </Box>
  );
};

export default DraggablePanel;
