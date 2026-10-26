import { Box } from "@chakra-ui/react";
import styles from "@/styles/grass-block.module.css";

export type BlockSkinId = "grass";

interface BlockSkin {
  /** greens for the grass top */
  top: string[];
  /** warm dirt browns for sides/bottom */
  dirt: string[];
  /** mossy greens scattered on the dirt sides */
  moss: string[];
}

/**
 * Built-in block skins. "grass" is the default look. The block is fully
 * skinnable: add a new entry here (and optionally a mascot overlay on top)
 * without touching the layout. The frog mascot is planned but not designed.
 */
const BLOCK_SKINS: Record<BlockSkinId, BlockSkin> = {
  grass: {
    top: ["#8fd94e", "#7ccb3f", "#86d246", "#78c53a", "#8ed855", "#72bf36"],
    dirt: ["#a9744a", "#9c6a42", "#b07d52", "#94613c", "#a5704a"],
    moss: ["#7ccb3f", "#6fbe35", "#8ad24a"],
  },
};

const TILES = 6; // 6x6 tiles per face

type FaceKind = "top" | "bottom" | "side";

/** deterministic pseudo-random in [0,1) so tiles are stable across renders */
const rand = (seed: number): number => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const pickColor = (palette: string[], i: number, j: number, salt: number) =>
  palette[Math.floor(rand(i * 31 + j * 17 + salt) * palette.length)];

const tileColor = (skin: BlockSkin, kind: FaceKind, i: number, j: number) => {
  if (kind === "top") return pickColor(skin.top, i, j, 1);
  if (kind === "bottom") return pickColor(skin.dirt, i, j, 2);
  // sides: grass overhang on the top row, occasional moss tiles below
  if (i === 0) return pickColor(skin.top, i, j, 3);
  return rand(i * 53 + j * 29) > 0.88
    ? pickColor(skin.moss, i, j, 4)
    : pickColor(skin.dirt, i, j, 5);
};

interface FaceProps {
  kind: FaceKind;
  className: string;
  skin: BlockSkin;
}

const Face = ({ kind, className, skin }: FaceProps) => (
  <Box className={`${styles.face} ${className}`}>
    {Array.from({ length: TILES * TILES }, (_, k) => {
      const i = Math.floor(k / TILES);
      const j = k % TILES;
      return (
        <Box
          key={k}
          className={styles.tile}
          style={{ backgroundColor: tileColor(skin, kind, i, j) }}
        />
      );
    })}
  </Box>
);

/**
 * A soft glossy 3D block (floating-island style) rendered with pure CSS.
 * Skinnable via the `skin` prop — default is the grass block. The mascot
 * (frog, WIP) will later sit on top as its own skin/overlay.
 */
const GrassBlock = ({ skin = "grass" }: { skin?: BlockSkinId }) => {
  const s = BLOCK_SKINS[skin];
  return (
    <Box className={styles.scene} aria-hidden>
      <Box className={styles.cube}>
        <Face kind="top" className={styles.top} skin={s} />
        <Face kind="bottom" className={styles.bottom} skin={s} />
        <Face kind="side" className={styles.front} skin={s} />
        <Face kind="side" className={styles.back} skin={s} />
        <Face kind="side" className={styles.right} skin={s} />
        <Face kind="side" className={styles.left} skin={s} />
      </Box>
    </Box>
  );
};

export default GrassBlock;
