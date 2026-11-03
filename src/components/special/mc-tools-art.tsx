import { Box } from "@chakra-ui/react";
import {
  type PointerEvent as ReactPointerEvent,
  useRef,
  useState,
} from "react";
import {
  MC_TOOL_SPRITES,
  TOOL_GRID_SIZE,
  type ToolSpriteKey,
} from "@/components/special/mc-tool-sprites";
import styles from "@/styles/launch-hero.module.css";

// Pixel-perfect vanilla Minecraft item sprites (16x16, decoded from the actual
// game textures) remapped to the hand-drawn reference palette, with a 1px black
// outline baked into an 18x18 grid.
type ToolDef = { key: ToolSpriteKey; angle: number };
const TOOLS: ToolDef[] = [
  { key: "pickaxe", angle: -8 },
  { key: "axe", angle: 7 },
  { key: "shovel", angle: -9 },
  { key: "sword", angle: 10 },
  { key: "crossbow", angle: 6 },
];

const McToolSvg = ({ sprite }: { sprite: ToolSpriteKey }) => (
  <svg
    viewBox={`0 0 ${TOOL_GRID_SIZE} ${TOOL_GRID_SIZE}`}
    shapeRendering="crispEdges"
    width="100%"
    height="100%"
    aria-hidden
  >
    {MC_TOOL_SPRITES[sprite].flatMap((row, y) =>
      row.map((color, x) =>
        color ? (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={1.02}
            height={1.02}
            fill={color}
          />
        ) : null
      )
    )}
  </svg>
);

// Pixel-art Minecraft tools floating over the hero grid. Each one is draggable
// (mouse / touch) — grab to reposition; the float animation pauses while held.
const McToolsArt = () => {
  const [offsets, setOffsets] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [dragging, setDragging] = useState<string | null>(null);
  const start = useRef<{
    px: number;
    py: number;
    ox: number;
    oy: number;
  } | null>(null);

  const onDown = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const cur = offsets[key] ?? { x: 0, y: 0 };
    start.current = { px: e.clientX, py: e.clientY, ox: cur.x, oy: cur.y };
    setDragging(key);
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    if (dragging !== key || !start.current) return;
    // Snapshot the drag origin into locals: the setOffsets updater runs
    // later (possibly after onUp has already nulled start.current on a fast
    // drag-release), so reading start.current inside it would crash.
    const s = start.current;
    const dx = e.clientX - s.px;
    const dy = e.clientY - s.py;
    const next = { x: s.ox + dx, y: s.oy + dy };
    setOffsets((p) => ({ ...p, [key]: next }));
  };

  const onUp = () => {
    setDragging(null);
    start.current = null;
  };

  return (
    <Box className={styles.tools} aria-hidden>
      {TOOLS.map(({ key, angle }) => {
        const off = offsets[key] ?? { x: 0, y: 0 };
        const isDrag = dragging === key;
        return (
          <Box
            key={key}
            className={`${styles.tool} ${styles[`tool_${key}`]}${isDrag ? ` ${styles.dragging}` : ""}`}
          >
            <Box
              className={`${styles.toolGrab}${isDrag ? ` ${styles.dragging}` : ""}`}
              onPointerDown={(e) => onDown(e, key)}
              onPointerMove={(e) => onMove(e, key)}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              style={{
                transform: `translate(${off.x}px, ${off.y}px) rotate(${angle}deg)`,
              }}
            >
              <McToolSvg sprite={key} />
            </Box>
          </Box>
        );
      })}
    </Box>
  );
};

export default McToolsArt;
