import { Box, HStack } from "@chakra-ui/react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { LuZoomIn, LuZoomOut } from "react-icons/lu";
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
const SCALE_STEP = 0.1;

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
  /** when true a drag handle appears and the panel can be moved */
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
 * Each panel also owns its own zoom factor: the "+ / −" control sits on the
 * panel's top-right corner and only resizes THAT block, so the news ticker and
 * the play button can be sized independently.
 *
 * Dragging is clamped to the hero: it has `overflow: hidden`, so a panel
 * pushed past the edge would lose its only handle and could never be grabbed
 * again. Offsets persist to localStorage so the layout survives reloads.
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
  const [dragging, setDragging] = useState(false);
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
  const start = useRef<{
    px: number;
    py: number;
    ox: number;
    oy: number;
  } | null>(null);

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
  const applyScale = useCallback(
    (next: number) => {
      const clamped = clampScale(next);
      setScale(clamped);
      try {
        if (Math.abs(clamped - 1) < 1e-6) localStorage.removeItem(scaleKey);
        else localStorage.setItem(scaleKey, String(clamped));
      } catch {
        /* ignore storage failures */
      }
    },
    [scaleKey]
  );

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
   * panel is zoomed, and a plain dependency would make every "+/-" click
   * re-read storage and overwrite the live offset.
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

  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const cur = offsetRef.current;
    start.current = { px: e.clientX, py: e.clientY, ox: cur.x, oy: cur.y };
    limitsRef.current = getLimits();
    setDragging(true);
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const s = start.current;
    if (!s) return;
    const next = clamp(
      snap({ x: s.ox + e.clientX - s.px, y: s.oy + e.clientY - s.py }),
      limitsRef.current ?? getLimits()
    );
    offsetRef.current = next;
    setOffset(next);
  };

  const onUp = () => {
    const s = start.current;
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
    start.current = null;
    limitsRef.current = null;
    setDragging(false);
  };

  return (
    <Box
      ref={panelRef}
      data-panel-id={id}
      className={`${styles.panel}${dragging ? ` ${styles.dragging}` : ""}${className ? ` ${className}` : ""}`}
      style={{
        transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
      }}
    >
      {children}
      {editable && (
        /* per-panel zoom, pinned to THIS panel's top-right corner. The panel is
           scaled as a whole, so the control is counter-scaled to keep a
           constant on-screen size (its origin is the same corner, so it stays
           glued to that corner). */
        <HStack
          className={styles.zoomCtl}
          spacing={0}
          align="center"
          data-panel-zoom
          style={{ transform: `scale(${1 / scale})` }}
        >
          <button
            type="button"
            className={styles.zoomBtn}
            aria-label={t("LaunchPage.button.zoomOut")}
            disabled={scale <= MIN_SCALE + 1e-6}
            onClick={() => applyScale(scale - SCALE_STEP)}
          >
            <LuZoomOut />
          </button>
          <button
            type="button"
            className={styles.zoomLabel}
            aria-label={t("LaunchPage.button.zoomReset")}
            title={`${Math.round(scale * 100)}%`}
            onClick={() => applyScale(1)}
          >
            {`${Math.round(scale * 100)}%`}
          </button>
          <button
            type="button"
            className={styles.zoomBtn}
            aria-label={t("LaunchPage.button.zoomIn")}
            disabled={scale >= MAX_SCALE - 1e-6}
            onClick={() => applyScale(scale + SCALE_STEP)}
          >
            <LuZoomIn />
          </button>
        </HStack>
      )}
      {editable && (
        <Box
          className={styles.handle}
          /* counter-scaled like the zoom control: the handle keeps a constant
             26px size and stays centred on the panel's bottom-left corner
             (translate first moves the element centre there, then it scales
             around that centre), so a 200% panel does not grow a 52px blob. */
          style={{ transform: `translate(-50%, 50%) scale(${1 / scale})` }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-label="拖动摆放"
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
