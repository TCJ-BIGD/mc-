import { Box } from "@chakra-ui/react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "@/styles/draggable-panel.module.css";

/** half of the 26px handle, centred on the panel's bottom-left corner */
const HANDLE_OVERHANG = 13;
/** breathing room left between a panel and the hero's edge */
const EDGE_PAD = 10;
/** the frameless-window drag strip occupies the top 24px of the hero */
const TOP_SAFE = 24;
/** grid size (px) used by the optional "snap to grid" placement aid */
const GRID = 20;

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
  /** global zoom factor applied to the panel (1 = natural size) */
  scale?: number;
  /** bump to re-read the saved offset (used by "reset layout") */
  resetKey?: number;
}

/**
 * Wraps a hero block WITHOUT changing its place in the normal flow layout.
 * The saved value is an offset applied through `transform`, which never
 * affects sibling layout — so toggling edit mode, or moving one block, leaves
 * every other block exactly where it was. "Customize layout" is therefore just
 * permission to drag, not a re-arrangement of the page.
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
  scale = 1,
  resetKey = 0,
}) => {
  // v2 stores a relative offset; legacy absolute positions live under the
  // `sdcl.launch.layout.*` prefix and are ignored/purged by LaunchHero.
  const storageKey = `sdcl.launch.offset.${id}`;
  const [offset, setOffset] = useState<PanelPosition>(ZERO);
  const [dragging, setDragging] = useState(false);
  // latest live offset, so onUp can persist the final value (not stale state)
  const offsetRef = useRef<PanelPosition>(ZERO);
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
   * Allowed offset range. `offsetLeft/Top` give the panel's natural position
   * inside its positioned flow container and are NOT affected by transforms,
   * which makes them a stable base for the delta.
   */
  const getLimits = useCallback((): PanelLimits | null => {
    const el = panelRef.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return null;
    const pw = host.clientWidth;
    const ph = host.clientHeight;
    // visual size after zoom — clamp keeps the whole (scaled) panel, including
    // its drag handle, inside the hero so it never gets clipped or unreachable.
    const w = el.offsetWidth * scale;
    const h = el.offsetHeight * scale;
    const minX = HANDLE_OVERHANG * scale + 2; // handle sticks out to the left
    const minY = TOP_SAFE;
    const maxX = pw - w - EDGE_PAD;
    const maxY = ph - h - HANDLE_OVERHANG * scale - EDGE_PAD; // handle below
    // The natural (zero-offset) position is always legal: opening the page or
    // toggling edit mode must never shift a panel on its own. Clamp the drag
    // range around 0 accordingly.
    return {
      minDx: Math.min(0, minX - el.offsetLeft),
      maxDx: Math.max(0, maxX - el.offsetLeft),
      minDy: Math.min(0, minY - el.offsetTop),
      maxDy: Math.max(0, maxY - el.offsetTop),
    };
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

  // Restore the saved offset on mount / after a reset. A layout saved in a
  // larger window may no longer fit — pull it back in and heal the value.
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
    const corrected = clamp(restored);
    offsetRef.current = corrected;
    setOffset(corrected);
    if (corrected.x !== restored.x || corrected.y !== restored.y) {
      try {
        if (localStorage.getItem(storageKey)) persist(corrected);
      } catch {
        /* ignore storage failures */
      }
    }
  }, [storageKey, resetKey, clamp, persist]);

  // Keep the offset legal when the window resizes (the flow layout may move
  // the natural position). Never create a stored value unless one exists —
  // otherwise merely opening the page would mark the layout as customized.
  useEffect(() => {
    const recheck = () => {
      const cur = offsetRef.current;
      const next = clamp(cur);
      if (next.x === cur.x && next.y === cur.y) return;
      offsetRef.current = next;
      setOffset(next);
      try {
        if (localStorage.getItem(storageKey)) persist(next);
      } catch {
        /* ignore storage failures */
      }
    };
    window.addEventListener("resize", recheck);
    return () => window.removeEventListener("resize", recheck);
  }, [clamp, persist, storageKey]);

  // Re-clamp when the global zoom changes: a larger scale grows the panel's
  // visual footprint, so its legal drag range shrinks. Pull it back in (and
  // heal storage) without ever inventing a stored value on its own.
  useEffect(() => {
    const cur = offsetRef.current;
    const next = clamp(cur);
    if (next.x === cur.x && next.y === cur.y) return;
    offsetRef.current = next;
    setOffset(next);
    try {
      if (localStorage.getItem(storageKey)) persist(next);
    } catch {
      /* ignore storage failures */
    }
  }, [scale, clamp, persist, storageKey]);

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
    if (start.current) {
      const cur = offsetRef.current;
      if (cur.x === 0 && cur.y === 0) {
        // a click without movement (or dragging the panel back home) is not a
        // custom layout — don't create a stored value that would show "reset"
        try {
          localStorage.removeItem(storageKey);
        } catch {
          /* ignore storage failures */
        }
      } else {
        persist(cur);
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
        <Box
          className={styles.handle}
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
