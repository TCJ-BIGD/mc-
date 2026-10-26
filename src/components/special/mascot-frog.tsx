import styles from "@/styles/grass-mascot.module.css";

/** lighten (amt>0) or darken (amt<0) a hex color, for voxel face shading */
const shade = (hex: string, amt: number): string => {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  } else {
    const k = 1 + amt;
    r *= k;
    g *= k;
    b *= k;
  }
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
};

interface VoxelProps {
  w: number;
  h: number;
  d: number;
  color: string;
  x?: number;
  y?: number;
  z?: number;
  r?: number;
}

/** A blocky voxel (top / front / right faces) in the frog's local space.
 *  Local origin = frog center; y grows downward (CSS). */
const Voxel = ({ w, h, d, color, x = 0, y = 0, z = 0, r = 4 }: VoxelProps) => (
  <div
    className={styles.voxel}
    style={{ transform: `translate3d(${x}px, ${y}px, ${z}px)` }}
  >
    <div
      className={`${styles.vFace} ${styles.vTop}`}
      style={{
        width: w,
        height: d,
        background: shade(color, 0.22),
        borderRadius: r,
        transform: `translate(-50%, -50%) rotateX(90deg) translateZ(${h / 2}px)`,
      }}
    />
    <div
      className={`${styles.vFace} ${styles.vFront}`}
      style={{
        width: w,
        height: h,
        background: color,
        borderRadius: r,
        transform: `translate(-50%, -50%) translateZ(${d / 2}px)`,
      }}
    />
    <div
      className={`${styles.vFace} ${styles.vRight}`}
      style={{
        width: d,
        height: h,
        background: shade(color, -0.22),
        borderRadius: r,
        transform: `translate(-50%, -50%) rotateY(90deg) translateZ(${w / 2}px)`,
      }}
    />
  </div>
);

const GREEN = "#5fae43";
const GREEN_D = "#4f9a37";
const BELLY = "#d7eca6";
const WHITE = "#f4f7ee";
const PUPIL = "#1f241c";
const ORANGE = "#e0913a";
const DARK = "#3c7a2a";

/** The Minecraft-style blocky frog mascot, built from voxels. */
const MascotFrog = () => (
  <>
    {/* body */}
    <Voxel w={42} h={26} d={32} color={GREEN} x={0} y={-13} z={0} />
    {/* belly patch */}
    <Voxel w={28} h={15} d={4} color={BELLY} x={0} y={-8} z={16} r={3} />
    {/* eyes */}
    <Voxel w={13} h={13} d={13} color={WHITE} x={-11} y={-30} z={9} r={3} />
    <Voxel w={13} h={13} d={13} color={WHITE} x={11} y={-30} z={9} r={3} />
    {/* pupils */}
    <Voxel w={6} h={7} d={3} color={PUPIL} x={-11} y={-30} z={16} r={2} />
    <Voxel w={6} h={7} d={3} color={PUPIL} x={11} y={-30} z={16} r={2} />
    {/* front legs */}
    <Voxel w={8} h={17} d={10} color={GREEN_D} x={-15} y={-9} z={13} r={3} />
    <Voxel w={8} h={17} d={10} color={GREEN_D} x={15} y={-9} z={13} r={3} />
    {/* front feet */}
    <Voxel w={18} h={7} d={16} color={ORANGE} x={-15} y={-3} z={15} r={3} />
    <Voxel w={18} h={7} d={16} color={ORANGE} x={15} y={-3} z={15} r={3} />
    {/* back legs */}
    <Voxel w={9} h={15} d={11} color={GREEN_D} x={-15} y={-8} z={-14} r={3} />
    <Voxel w={9} h={15} d={11} color={GREEN_D} x={15} y={-8} z={-14} r={3} />
    {/* back feet */}
    <Voxel w={18} h={7} d={17} color={ORANGE} x={-15} y={-3} z={-15} r={3} />
    <Voxel w={18} h={7} d={17} color={ORANGE} x={15} y={-3} z={-15} r={3} />
    {/* mouth line */}
    <Voxel w={22} h={2} d={3} color={DARK} x={0} y={-17} z={17} r={1} />
  </>
);

export default MascotFrog;
