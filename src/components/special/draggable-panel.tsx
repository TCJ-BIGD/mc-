import { Box } from "@chakra-ui/react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "@/styles/draggable-panel.module.css";

// Grid cell size — matches the engineering grid painted on the hero backdrop
// (`.art::before` uses `background-size: 44px 44px`). Panels snap to this.
const GRID = 44;
/** half of the 26px handle, centred on the panel's bottom-left corner */
const HANDLE_OVERHANG = 13;
/** breathing room left between a panel and the hero's edge */
const EDGE_PAD = 10;
/** the frameless-window drag strip occupies the top 24px of the hero */
const TOP_SAFE = 24;

interface PanelLimits {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PanelPosition {
  x: number;
  y: number;
}

interface DraggablePanelProps {
  /** stable key used to persist this panel's position */
  id: string;
  /** default top-left position (px), used before any saved position exists */
  defaultPosition: PanelPosition;
  /** max drag offset from the default position, per axis (px); null = unbounded */
  bounds?: { x: number; y: number } | null;
  children: React.ReactNode;
  className?: string;
  /** explicit panel width (px); gives children a `100%` sizing reference */
  width?: number;
  height?: number;
  /**
   * When false the panel still renders at its saved position but shows no
   * handle and cannot be moved. This is the state the finished layout is shown
   * in, so what the user arranged is exactly what they see afterwards.
   */
  editable?: boolean;
}

/**
 * A free-floating panel with a semi-transparent hexagon drag handle at its
 * bottom-left corner. Dragging it repositions the panel, snapping to the hero's
 * 44px grid. The position is always clamped to the drag layer: the hero has
 * `overflow: hidden`, so a panel dragged past the right/bottom edge would have
 * its only handle clipped away and could never be grabbed again. Positions
 * persist to localStorage so the user's layout survives reloads.
 */
const DraggablePanel: React.FC<DraggablePanelProps> = ({
  id,
  defaultPosition,
  bounds = null,
  children,
  className,
  width,
  height,
  editable = true,
}) => {
  const storageKey = `sdcl.launch.layout.${id}`;
  const [offset, setOffset] = useState<PanelPosition>(defaultPosition);
  const [dragging, setDragging] = useState(false);
  // latest live position, so onUp can snap from the final value (not stale state)
  const offsetRef = useRef<PanelPosition>(defaultPosition);
  const panelRef = useRef<HTMLDivElement>(null);
  // limits measured once at pointer-down; avoids a layout read per pointermove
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

  /** Usable area inside the drag layer, derived from real DOM sizes. */
  const getLimits = useCallback((): PanelLimits | null => {
    const el = panelRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return null;
    const pw = parent.clientWidth;
    const ph = parent.clientHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // the handle sticks out to the left / below the panel box
    const minX = HANDLE_OVERHANG + 2;
    const minY = TOP_SAFE;
    // park the far edge on a grid line so resting positions stay snapped
    const gridMaxX = Math.floor((pw - w - EDGE_PAD) / GRID) * GRID;
    const gridMaxY =
      Math.floor((ph - h - HANDLE_OVERHANG - EDGE_PAD) / GRID) * GRID;
    return {
      minX,
      minY,
      maxX: Math.max(minX, gridMaxX),
      maxY: Math.max(minY, gridMaxY),
    };
  }, []);

  const snap = (value: number) => Math.round(value / GRID) * GRID;

  const clamp = useCallback(
    (pos: PanelPosition, lim: PanelLimits | null = getLimits()) => {
      let { x, y } = pos;
      if (bounds) {
        x = Math.min(
          Math.max(x, defaultPosition.x - bounds.x),
          defaultPosition.x + bounds.x
        );
        y = Math.min(
          Math.max(y, defaultPosition.y - bounds.y),
          defaultPosition.y + bounds.y
        );
      }
      // The drag layer is a hard limit — the hero clips anything outside it.
      if (lim) {
        x = Math.min(Math.max(x, lim.minX), lim.maxX);
        y = Math.min(Math.max(y, lim.minY), lim.maxY);
      } else {
        x = Math.max(x, 0);
        y = Math.max(y, 0);
      }
      return { x, y };
    },
    [bounds, defaultPosition, getLimits]
  );

  // Restore the saved position once on mount. A layout saved before bounds were
  // introduced (or from a larger window) may be out of range — pull it back in
  // and heal the stored value so the panel is grabbable again.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as PanelPosition;
        if (typeof saved.x === "number" && typeof saved.y === "number") {
          const corrected = clamp(saved, getLimits());
          offsetRef.current = corrected;
          setOffset(corrected);
          if (corrected.x !== saved.x || corrected.y !== saved.y) {
            persist(corrected);
          }
        }
      }
    } catch {
      /* corrupt/blocked storage — fall back to default */
    }
  }, [storageKey, clamp, getLimits, persist]);

  // Keep the current position legal when the window is resized (a smaller
  // window can otherwise push an already placed panel out of view). Only
  // rewrite storage if a layout was actually saved — otherwise merely opening
  // the page would mark it as customized without any user action.
  useEffect(() => {
    const recheck = () => {
      const lim = getLimits();
      if (!lim) return;
      const cur = offsetRef.current;
      const next = clamp(cur, lim);
      if (next.x === cur.x && next.y === cur.y) return;
      offsetRef.current = next;
      setOffset(next);
      try {
        if (localStorage.getItem(storageKey)) persist(next);
      } catch {
        /* ignore storage failures */
      }
    };
    recheck();
    window.addEventListener("resize", recheck);
    return () => window.removeEventListener("resize", recheck);
  }, [clamp, getLimits, persist, storageKey]);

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
    if (!start.current) return;
    const s = start.current;
    const dx = e.clientX - s.px;
    const dy = e.clientY - s.py;
    /* Snap live instead of only on release: the panel has to sit where it is
       going to be saved, otherwise the finished layout never lines up with
       what the user was looking at while dragging. */
    const next = clamp(
      { x: snap(s.ox + dx), y: snap(s.oy + dy) },
      limitsRef.current ?? getLimits()
    );
    offsetRef.current = next;
    setOffset(next);
  };

  const onUp = () => {
    if (start.current) {
      persist(offsetRef.current); // already grid-snapped by onMove
    }
    start.current = null;
    limitsRef.current = null;
    setDragging(false);
  };

  return (
    <Box
      ref={panelRef}
      className={`${styles.panel}${dragging ? ` ${styles.dragging}` : ""}${className ? ` ${className}` : ""}`}
      style={{
        transform: `translate(${offset.x}px, ${offset.y}px)`,
        width: width ?? undefined,
        height: height ?? undefined,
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
