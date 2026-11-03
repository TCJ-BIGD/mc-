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
 * bottom-left corner. The handle appears on hover, and dragging it repositions
 * the panel, snapping to the hero's 44px grid. Positions persist to
 * localStorage so the user's layout survives reloads.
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
  const start = useRef<{
    px: number;
    py: number;
    ox: number;
    oy: number;
  } | null>(null);

  // Restore the saved position once on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as PanelPosition;
        if (typeof saved.x === "number" && typeof saved.y === "number") {
          offsetRef.current = saved;
          setOffset(saved);
        }
      }
    } catch {
      /* corrupt/blocked storage — fall back to default */
    }
  }, [storageKey]);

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

  const snap = (value: number) => Math.round(value / GRID) * GRID;

  const clamp = useCallback(
    (pos: PanelPosition) => {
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
      // keep the panel inside the hero's top-left origin (no negative offsets)
      x = Math.max(x, 0);
      y = Math.max(y, 0);
      return { x, y };
    },
    [bounds, defaultPosition]
  );

  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const cur = offsetRef.current;
    start.current = { px: e.clientX, py: e.clientY, ox: cur.x, oy: cur.y };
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
    const next = clamp({ x: snap(s.ox + dx), y: snap(s.oy + dy) });
    offsetRef.current = next;
    setOffset(next);
  };

  const onUp = () => {
    if (start.current) {
      persist(offsetRef.current); // already grid-snapped by onMove
    }
    start.current = null;
    setDragging(false);
  };

  return (
    <Box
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
