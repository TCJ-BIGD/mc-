// ---------------------------------------------------------------------------
// Real 3D models for the launcher mascot.
//
// Units are Minecraft voxels: one block = 16 units, ground plane = y 0 (the
// frog's feet). +z is the frog's front, +y is up.
//
// The frog is *voxelised* — exactly like the entity model in the game: hard
// cubes, no rounded corners, no sculpted volumes. Every face carries a tiny
// 8×8 pixel-noise texture (NearestFilter) so the surfaces read as Minecraft
// textures instead of flat vector colour. The face that points up is a shade
// lighter than the sides, which is how the game's own textures are painted.
//
// Part layout follows the vanilla frog: one wide flat body/head box, two eye
// cubes sitting on the top-front corners with a dark pupil patch on their
// front face, a pale belly plate across the lower front, two front legs with
// webbed hands, and two folded hind legs with webbed feet at the back.
//
// The geometry never references a colour directly: it takes the palettes from
// `mascot-skins.ts`, so reskinning stays a pure palette swap.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { BlockSkin, FrogPalette } from "@/components/special/mascot-skins";

export const BLOCK_SIZE = 16; // one block, in voxels

const DEG = Math.PI / 180;

/**
 * The camera rig, shared by the live stage and the settings thumbnails so the
 * card is always the same picture you get on the rail.
 *
 * These are the numbers a Minecraft block is iconified at: swing well around
 * to one side so two side faces show, and look down from above so the top face
 * reads as a diamond rather than an edge.
 */
export const VIEW_AZIMUTH = 40 * DEG;
export const VIEW_ELEVATION = 30 * DEG;

type Vec3 = [number, number, number];

// --- shared caches ----------------------------------------------------------

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.MeshStandardMaterial>();
const texCache = new Map<string, THREE.CanvasTexture>();

/** deterministic PRNG so pixel textures never flicker between renders */
const prng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * An 8×8 pixel texture around one base colour. Minecraft surfaces are never a
 * flat fill — they are speckled — and plain materials read as plastic toy.
 */
const voxTexture = (color: string, seed: number): THREE.CanvasTexture => {
  const key = `t|${color}|${seed}`;
  const hit = texCache.get(key);
  if (hit) return hit;

  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(color).getHSL(hsl);

  const size = 8;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rnd = prng(seed);
  const c = new THREE.Color();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const jitter = (rnd() - 0.5) * 0.075;
      const speck = rnd() < 0.12 ? -0.07 : 0;
      c.setHSL(hsl.h, hsl.s, clamp01(hsl.l + jitter + speck));
      ctx.fillStyle = `#${c.getHexString()}`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.set(key, tex);
  return tex;
};

const voxMaterial = (
  color: string,
  seed = 1,
  roughness = 0.92
): THREE.MeshStandardMaterial => {
  const key = `v|${color}|${seed}|${roughness}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const mat = new THREE.MeshStandardMaterial({
    map: voxTexture(color, seed),
    roughness,
    metalness: 0,
  });
  matCache.set(key, mat);
  return mat;
};

/** soft matte material: a flat colour, shaded by the geometry's bevels */
const tileMaterial = (color: string): THREE.MeshStandardMaterial => {
  const key = `m|${color}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0,
  });
  matCache.set(key, mat);
  return mat;
};

const boxGeo = (s: Vec3): THREE.BufferGeometry => {
  const key = `b|${s[0]}|${s[1]}|${s[2]}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const geo = new THREE.BoxGeometry(s[0], s[1], s[2]);
  geoCache.set(key, geo);
  return geo;
};

/**
 * One voxel part. Faces can be recoloured individually — that is what makes a
 * cube read as "top of the head" versus "side of the body" without any shading
 * tricks. BoxGeometry material order is: +x, -x, +y, -y, +z, -z.
 */
interface VoxOpts {
  /** centre */
  c: Vec3;
  /** size (w, h, d) */
  s: Vec3;
  /** default colour for every face */
  color: string;
  /** per-face overrides */
  top?: string;
  sides?: string;
  bottom?: string;
  front?: string;
  back?: string;
  /** texture seed: two parts sharing a colour still look different */
  seed?: number;
  /** thin decals skip the shadow pass */
  decal?: boolean;
}

const vox = (o: VoxOpts): THREE.Mesh => {
  const sd = o.seed ?? 1;
  const side = voxMaterial(o.sides ?? o.color, sd);
  const mesh = new THREE.Mesh(boxGeo(o.s), [
    side,
    side,
    voxMaterial(o.top ?? o.color, sd + 1),
    voxMaterial(o.bottom ?? o.color, sd + 2),
    o.front ? voxMaterial(o.front, sd + 3) : side,
    o.back ? voxMaterial(o.back ?? o.color, sd + 4) : side,
  ]);
  mesh.position.set(o.c[0], o.c[1], o.c[2]);
  mesh.castShadow = !o.decal;
  mesh.receiveShadow = true;
  return mesh;
};

// --- frog -------------------------------------------------------------------

/** what the frog is currently feeling — drives eyes, lids and mouth */
export type FrogMood = "idle" | "happy" | "thinking" | "surprised";

export interface FrogRig {
  /** whole frog; origin sits between the feet, on the ground plane */
  root: THREE.Group;
  /** breathing group (squash & stretch) — holds legs and body alike */
  body: THREE.Group;
  /** nodding group (eyes + face decals, pivoting on the body's centre) */
  head: THREE.Group;
  /** one group per eye — scales for the "wide-eyed" beat */
  eyes: THREE.Group[];
  /** upper/lower lid per eye: `scale.y` 0 = open, 1 = shut */
  lids: { up: THREE.Group; down: THREE.Group }[];
  /** iris + pupil + catchlight, moved as a unit to track the pointer */
  pupils: THREE.Group[];
  /** the dark mouth line; scales open when the frog croaks or talks */
  mouth: THREE.Object3D;
  mouthBar: THREE.Mesh;
  /** blush plates — hidden at rest, faded in when the frog is pleased */
  cheeks: THREE.Mesh[];
  palette: FrogPalette;
}

/**
 * Vanilla frog proportions, in voxels (the game's own model is ~15 wide and
 * barely half that tall — a wide flat box with the eyes on top).
 *
 *   y 0        ground
 *   y 0…1.2    webbed feet
 *   y 2.9…9.5  body/head box
 *   y 9.5…13.1 eye cubes
 */
const BODY_W = 13.2;
const BODY_H = 6.6;
const BODY_D = 12.4;
const BODY_BOT = 2.9;
const BODY_TOP = BODY_BOT + BODY_H; // 9.5
const BODY_FRONT = BODY_D / 2; // +z face, 6.2
const BODY_CY = BODY_BOT + BODY_H / 2; // 6.2

const EYE_W = 4.7;
const EYE_H = 4.0;
const EYE_D = 3.4;
const EYE_X = 4.1;
const EYE_Z = 3.4;
/** how far the iris may drift inside the sclera (voxels) */
export const PUPIL_TRAVEL = { x: 0.62, y: 0.42 };
/** rest height of the iris stack inside an eye group */
export const EYE_PIVOT_Y = EYE_H / 2;

/* Eyelids are wedges, not slabs: full depth where they hinge into the socket,
   paper thin at the edge that sweeps across the eye. See `lidGeo`. */
const LID_FRONT = 4.15; // just past the catchlight (front ≈ 4.0)
const LID_BACK = 2.5; // buried inside the sclera, so no seam shows
const LID_DEPTH = LID_FRONT - LID_BACK;
const LID_EDGE = 0.3; // depth left at the free edge
const LID_H = EYE_H + 0.8;

/**
 * Tapered eyelid shell. `freeTop` puts the thin edge at +Y (lower lid) and
 * `false` at -Y (upper lid), because each lid is hinged on the opposite edge.
 * The geometry is baked at its final z, so a lid group only has to place the
 * hinge.
 */
const lidGeo = (freeTop: boolean): THREE.BufferGeometry => {
  const key = `l|${freeTop ? 1 : 0}`;
  const hit = geoCache.get(key);
  if (hit) return hit;

  const geo = new THREE.BoxGeometry(EYE_W + 0.3, LID_H, LID_DEPTH);
  geo.translate(0, 0, (LID_FRONT + LID_BACK) / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const atEdge = freeTop ? y > LID_H / 2 - 1e-3 : y < -LID_H / 2 + 1e-3;
    if (atEdge) pos.setZ(i, pos.getZ(i) - (LID_DEPTH - LID_EDGE));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geoCache.set(key, geo);
  return geo;
};

const BELLY_W = 11.0;
const BELLY_H = 3.8;
const BELLY_TOP = BODY_BOT + BELLY_H; // 6.7

const FRONT_LEG_H = 2.9;
const FRONT_LEG_X = 4.7;
const FRONT_LEG_Z = 4.9;

const THIGH_W = 4.8;
const THIGH_H = 5.4;
const THIGH_D = 5.8;
const THIGH_X = 5.6;

/** pivot of the nodding group: the middle of the body box */
export const FROG_HEAD_Y = BODY_CY;
export const FROG_HEAD_Z = 0;
/** tongue launch point, head-local — on the mouth line, well proud of the
 *  chin: any closer and the head box hides the first few pixels of the tongue,
 *  which reads as the tongue growing out of the frog's skull */
export const FROG_MOUTH = { x: 0, y: BELLY_TOP - BODY_CY, z: BODY_FRONT + 1.7 };

/** three webbed toes: a row of small cubes in front of / behind a foot */
const buildToes = (
  p: FrogPalette,
  cx: number,
  cz: number,
  dir: 1 | -1,
  spread: number,
  y: number
): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  for (const dx of [-spread, 0, spread]) {
    out.push(
      vox({
        c: [cx + dx, y, cz + dir * 0.05],
        s: [0.9, 0.85, 1.25],
        color: p.toe,
        seed: 61,
      })
    );
  }
  return out;
};

/** always-bright catchlight — one unlit white voxel per eye */
let glowMat: THREE.MeshBasicMaterial | null = null;
const catchlightMaterial = (): THREE.MeshBasicMaterial => {
  if (!glowMat) glowMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  return glowMat;
};

/**
 * A readable, *alive* eye — still pure voxels, but built in layers like a
 * cartoon eye instead of one dark plate:
 *
 *   socket (skin) → sclera → iris → pupil → catchlight
 *
 * The iris stack lives in its own group so the stage can slide it around and
 * the frog can look at things, and the lids are separate groups hinged on the
 * eye's top / bottom edge so blinking is a lid *closing* rather than the eye
 * shrinking (which is what made it look like a dead model).
 */
const buildEye = (
  side: -1 | 1,
  p: FrogPalette
): {
  eye: THREE.Group;
  lids: { up: THREE.Group; down: THREE.Group };
  pupil: THREE.Group;
} => {
  /* Origin sits on the eye's *bottom* face, so lids hinged at local y = 0 and
     y = EYE_H close the way real lids do. */
  const eye = new THREE.Group();
  eye.position.set(side * EYE_X, BODY_TOP - BODY_CY, EYE_Z);
  // converge both eyes a touch toward the camera's 3/4 azimuth: a perfectly
  // parallel gaze reads as wall-eyed from the corner view
  eye.rotation.y = -side * 0.1;

  // socket: the eye bulge itself
  eye.add(
    vox({
      c: [0, EYE_H / 2, 0],
      s: [EYE_W, EYE_H, EYE_D],
      color: p.skin,
      sides: p.skinDk,
      top: p.skin,
      seed: 71,
    })
  );

  /* sclera: a white bulge wrapped around the whole front of the socket, not a
     flat plate — from the 3/4 camera a flat plate only shows its thin edge,
     which is what made the eyes read as dead dots. As a bulge, every viewing
     angle sees white around the iris, like a real eyeball. */
  const bulgeZ = EYE_D / 2 + 1.3; // how far the white ball protrudes
  const sclera = new THREE.Mesh(
    boxGeo([EYE_W - 0.3, EYE_H - 0.25, EYE_D + 1.3]),
    tileMaterial(p.eye)
  );
  sclera.position.set(0, EYE_H / 2, 0.5);
  sclera.receiveShadow = true;
  eye.add(sclera);

  // iris + pupil + catchlight: the part that moves
  const pupil = new THREE.Group();
  pupil.position.set(0, EYE_H / 2, 0);
  eye.add(pupil);

  const iris = new THREE.Mesh(
    boxGeo([EYE_W * 0.54, EYE_H * 0.56, 0.5]),
    tileMaterial(p.iris)
  );
  // 0.2 clear of the sclera's front face (z 2.85): anything closer than ~0.1
  // voxel z-fights at glancing angles and the eye area shimmers
  iris.position.set(0, 0, bulgeZ + 0.25);
  pupil.add(iris);

  const dot = new THREE.Mesh(
    boxGeo([EYE_W * 0.3, EYE_H * 0.36, 0.5]),
    tileMaterial(p.pupil)
  );
  dot.position.set(0, 0, bulgeZ + 0.5);
  pupil.add(dot);

  // catchlight: the single brightest voxel in the model, and the thing that
  // makes an eye read as wet and alive rather than painted on
  const light = new THREE.Mesh(boxGeo([0.72, 0.72, 0.3]), catchlightMaterial());
  light.position.set(-0.3, 0.34, bulgeZ + 0.85);
  pupil.add(light);

  // --- lids --------------------------------------------------------------
  // One voxel shell, skinned with the socket colour, hinged on the socket's
  // top / bottom edge.
  //
  // Its depth *tapers* from the hinge to the free edge. A slab of constant
  // depth put its lit top face straight in front of the eye, so a half-closed
  // lid — which is exactly what the "happy" mood does — read as a stepped
  // plinth jutting out under the eye. Tapered, the flap thickens into the
  // socket at the hinge and crosses the eye with a thin edge, so no shelf ever
  // faces the camera.
  const lidMat = voxMaterial(p.skinDk, 79);
  const buildLid = (hingeY: number) => {
    const lid = new THREE.Group();
    lid.position.set(0, hingeY, 0); // the geometry already sits at their z
    const plate = new THREE.Mesh(lidGeo(hingeY === 0), lidMat);
    plate.position.y = hingeY > 0 ? -LID_H / 2 : LID_H / 2;
    plate.castShadow = false;
    plate.receiveShadow = true;
    lid.add(plate);
    lid.scale.y = 0.0001; // open
    return lid;
  };
  const lids = { up: buildLid(EYE_H), down: buildLid(0) };
  eye.add(lids.up, lids.down);

  return { eye, lids, pupil };
};

export const buildFrog = (p: FrogPalette): FrogRig => {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  head.position.set(0, FROG_HEAD_Y, FROG_HEAD_Z);
  body.add(head);
  root.add(body);

  /* ---- body / head: one wide flat box ------------------------------------
     Top face lighter than the sides — the game paints it that way, and it is
     also what sells the "block" read under a 3/4 camera. */
  head.add(
    vox({
      c: [0, 0, 0],
      s: [BODY_W, BODY_H, BODY_D],
      color: p.skinDk,
      top: p.skin,
      front: p.skin,
      bottom: p.skinDk,
      seed: 13,
    })
  );

  // ---- pale belly plate across the lower front --------------------------
  head.add(
    vox({
      c: [0, BELLY_H / 2 - BODY_H / 2, BODY_FRONT + 0.06],
      s: [BELLY_W, BELLY_H, 0.4],
      color: p.belly,
      seed: 17,
    })
  );

  /* ---- mouth: the seam where the belly plate meets the body -------------
     A single voxel-tall dark line. The vanilla frog has no drawn mouth, but
     the mascot needs one to shoot its tongue from — and to talk with: the
     stage scales it open when the frog croaks. */
  const mouthBar = vox({
    c: [0, FROG_MOUTH.y, BODY_FRONT + 0.3],
    s: [BELLY_W - 2.4, 0.42, 0.42],
    color: p.mouth,
    seed: 19,
    decal: true,
  });
  head.add(mouthBar);

  // ---- eyes -------------------------------------------------------------
  const eyes: THREE.Group[] = [];
  const lids: { up: THREE.Group; down: THREE.Group }[] = [];
  const pupils: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const built = buildEye(side, p);
    head.add(built.eye);
    eyes.push(built.eye);
    lids.push(built.lids);
    pupils.push(built.pupil);
  }

  /* ---- blush ------------------------------------------------------------
     Two soft plates under the eyes; invisible at rest and faded in when the
     frog is pleased, which is what turns a stare into an expression. */
  const blushMat = new THREE.MeshStandardMaterial({
    color: p.blush,
    transparent: true,
    opacity: 0,
    roughness: 0.7,
    depthWrite: false,
  });
  const cheeks: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(boxGeo([2.1, 1.15, 0.35]), blushMat);
    cheek.position.set(s * 5.0, 2.3, BODY_FRONT + 0.16);
    cheek.scale.setScalar(0.0001);
    cheek.renderOrder = 2;
    head.add(cheek);
    cheeks.push(cheek);
  }

  // ---- front legs: short columns under the body, hands pointing forward --
  for (const s of [-1, 1]) {
    body.add(
      vox({
        c: [s * FRONT_LEG_X, FRONT_LEG_H / 2, FRONT_LEG_Z],
        s: [2.3, FRONT_LEG_H, 2.3],
        color: p.skinDk,
        front: p.skin,
        seed: 23,
      })
    );
    body.add(
      vox({
        c: [s * FRONT_LEG_X, 0.5, FRONT_LEG_Z + 1.5],
        s: [3.5, 1.0, 2.6],
        color: p.foot,
        top: p.foot,
        seed: 29,
      })
    );
    buildToes(p, s * FRONT_LEG_X, FRONT_LEG_Z + 2.9, 1, 1.15, 0.45).forEach(
      (m) => body.add(m)
    );
  }

  // ---- folded hind legs: chunky thighs, webbed feet at the back ---------
  for (const s of [-1, 1]) {
    body.add(
      vox({
        c: [s * THIGH_X, 1.3 + THIGH_H / 2, -1.6],
        s: [THIGH_W, THIGH_H, THIGH_D],
        color: p.skinDk,
        top: p.skin,
        seed: 31,
      })
    );
    body.add(
      vox({
        c: [s * THIGH_X + s * 0.4, 0.6, -4.7],
        s: [4.8, 1.2, 3.2],
        color: p.foot,
        top: p.foot,
        seed: 37,
      })
    );
    buildToes(p, s * THIGH_X + s * 0.4, -6.4, -1, 1.3, 0.55).forEach((m) =>
      body.add(m)
    );
  }

  // tongue launch point, in head-local space
  const mouth = new THREE.Object3D();
  mouth.position.set(FROG_MOUTH.x, FROG_MOUTH.y, FROG_MOUTH.z);
  head.add(mouth);

  /* The vanilla frog is about three quarters of a block wide, which is what
     makes it read as a *mob* standing on the block rather than a second block
     stacked on top of it. */
  root.scale.setScalar(0.84);
  /* The camera sits at VIEW_AZIMUTH, so a front-facing frog shows the camera
     its cheek. Turn it a third of the way toward the lens — it reads as the
     frog lazily watching you instead of staring off-frame. */
  root.rotation.y = VIEW_AZIMUTH * 0.45;

  return {
    root,
    body,
    head,
    eyes,
    lids,
    pupils,
    mouth,
    mouthBar,
    cheeks,
    palette: p,
  };
};

// --- grass block ------------------------------------------------------------

const pickFrom = (palette: string[], rnd: () => number): string =>
  palette[Math.floor(rnd() * palette.length) % palette.length];

/** multiply a hex colour's value — deterministic per-tile tint jitter */
const shadeColor = (hex: string, f: number): string => {
  const c = new THREE.Color(hex).multiplyScalar(f);
  return `#${c.getHexString()}`;
};

/** one bevelled tile, shared by every tile of every skin */
const tileGeo = (): THREE.BufferGeometry => {
  const key = "blk|tile";
  const hit = geoCache.get(key);
  if (hit) return hit;
  const geo = new RoundedBoxGeometry(3.84, 3.84, 3.84, 3, 0.42);
  geoCache.set(key, geo);
  return geo;
};

/** dark filler behind the tiles, so the seams read as crevices, not holes */
const coreGeo = (): THREE.BufferGeometry => {
  const key = "blk|core";
  const hit = geoCache.get(key);
  if (hit) return hit;
  const geo = new RoundedBoxGeometry(15.2, 15.2, 15.2, 2, 0.9);
  geoCache.set(key, geo);
  return geo;
};

/**
 * The block as a 4×4×4 lattice of bevelled tiles (16-unit block, 4-unit
 * slots, tiles a touch smaller so every seam shows a dark crevice).
 *
 * One construction covers every skin — variants are pure palettes:
 *   · the top tile layer takes `top`, the body `sides`, the underside `bottom`
 *   · `topOverhang` grows the top layer into a thicker cap that hangs out
 *     over the body with a ragged edge — the classic grassy lip
 *   · `moss` pops a few mid-body rim tiles outward in the cover colour, the
 *     stuck-on cubes the reference art is full of
 * Everything is driven by a fixed seed, so a skin always renders identically.
 */
export const buildBlock = (skin: BlockSkin): THREE.Group => {
  const rnd = prng(101);
  const group = new THREE.Group();
  const SLOT = [-6, -2, 2, 6];

  const core = new THREE.Mesh(
    coreGeo(),
    tileMaterial(shadeColor(skin.sides[0], 0.4))
  );
  core.receiveShadow = true;
  group.add(core);

  for (let xi = 0; xi < 4; xi++) {
    for (let yi = 0; yi < 4; yi++) {
      for (let zi = 0; zi < 4; zi++) {
        // fully hidden interior tiles do zero visual work — skip them
        if (xi > 0 && xi < 3 && yi > 0 && yi < 3 && zi > 0 && zi < 3) continue;

        const topLayer = yi === 3;
        const bottomLayer = yi === 0;
        const xRim = xi === 0 || xi === 3;
        const zRim = zi === 0 || zi === 3;

        let palette = skin.sides;
        if (topLayer) palette = skin.top;
        else if (bottomLayer) palette = skin.bottom;

        // moss accent: a mid-body rim tile pops out in the cover colour
        let push = 0;
        let boost = 1;
        const pushAxis: "x" | "z" = xRim && !zRim ? "x" : zRim ? "z" : "x";
        if (
          !topLayer &&
          !bottomLayer &&
          xRim !== zRim &&
          skin.moss &&
          rnd() < 0.17
        ) {
          palette = skin.moss;
          boost = 1.14;
          push = 0.55;
        }

        // per-tile value jitter sells hand-placed variation
        const color = shadeColor(
          pickFrom(palette, rnd),
          1 + (rnd() - 0.5) * 0.12
        );
        const tile = new THREE.Mesh(tileGeo(), tileMaterial(color));
        tile.castShadow = true;
        tile.receiveShadow = true;

        let x = SLOT[xi];
        let y = SLOT[yi];
        let z = SLOT[zi];

        if (topLayer && skin.topOverhang) {
          // thicker cap with a ragged hanging edge
          const h = 3.84 * (1.3 + rnd() * 0.24);
          tile.scale.y = h / 3.84;
          y = BLOCK_SIZE / 2 - h / 2;
          if (xRim) {
            x += (xi === 0 ? -1 : 1) * (0.2 + rnd() * 0.22);
            tile.scale.x = 1.06;
          }
          if (zRim) {
            z += (zi === 0 ? -1 : 1) * (0.2 + rnd() * 0.22);
            tile.scale.z = 1.06;
          }
        } else if (push > 0) {
          if (pushAxis === "x") {
            x += (xi === 0 ? -1 : 1) * push;
            tile.scale.x = boost;
          } else {
            z += (zi === 0 ? -1 : 1) * push;
            tile.scale.z = boost;
          }
        }

        tile.position.set(x, y, z);
        group.add(tile);
      }
    }
  }

  return group;
};

/** soft contact shadow that sits on the block's top face */
export const buildContactShadow = (): THREE.Mesh => {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  g.addColorStop(0, "rgba(12,22,8,0.62)");
  g.addColorStop(0.45, "rgba(12,22,8,0.34)");
  g.addColorStop(1, "rgba(12,22,8,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 13), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.06;
  mesh.renderOrder = 1;
  return mesh;
};

/** free everything this module cached — used when the whole stage unmounts */
export const disposeGeometryCache = () => {
  geoCache.forEach((g) => g.dispose());
  geoCache.clear();
  matCache.forEach((m) => m.dispose());
  matCache.clear();
  texCache.forEach((t) => t.dispose());
  texCache.clear();
};
