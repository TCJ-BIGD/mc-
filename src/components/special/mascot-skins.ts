// ---------------------------------------------------------------------------
// Homepage mascot skin registry.
//
// Both the grass block and the frog are real 3D models that live on the
// launch page. They are fully skinnable: every visual variant is just a palette
// here, so adding a new look never touches the layout or the render logic.
// The selected ids are persisted in `LauncherConfig.appearance.mascot` and the
// launch page reads them back through `useLauncherConfig`.
// ---------------------------------------------------------------------------

// --- Grass block skins ------------------------------------------------------
//
// `top`    — palette for the top (cover) face
// `sides`  — palette for the four side faces (the "body")
// `bottom` — palette for the bottom face
// `topOverhang` — when true, the top row of every side face is tinted with the
//                top colour, giving the classic grassy lip. Off for stone/sand.
// `moss`   — optional speckle palette scattered on the side faces (grass only).
export interface BlockSkin {
  top: string[];
  sides: string[];
  bottom: string[];
  topOverhang: boolean;
  moss?: string[] | null;
}

export const BLOCK_SKINS: Record<string, BlockSkin> = {
  grass: {
    top: ["#8fd94e", "#7ccb3f", "#86d246", "#78c53a", "#8ed855", "#72bf36"],
    sides: ["#a9744a", "#9c6a42", "#b07d52", "#94613c", "#a5704a"],
    bottom: ["#9c6a42", "#8f5e3a", "#a5704a", "#8a5d39", "#94613c"],
    topOverhang: true,
    moss: ["#7ccb3f", "#6fbe35", "#8ad24a"],
  },
  dirt: {
    top: ["#a9744a", "#9c6a42", "#b07d52", "#94613c", "#a5704a", "#8f5e3a"],
    sides: ["#a9744a", "#9c6a42", "#b07d52", "#94613c", "#a5704a", "#8f5e3a"],
    bottom: ["#9c6a42", "#8f5e3a", "#a5704a", "#8a5d39", "#94613c"],
    topOverhang: false,
    moss: null,
  },
  stone: {
    top: ["#9aa0a6", "#8b9197", "#a7adb3", "#7f858b", "#9499a0", "#8e949a"],
    sides: ["#9aa0a6", "#8b9197", "#a7adb3", "#7f858b", "#9499a0", "#8e949a"],
    bottom: ["#878d93", "#7c8288", "#90969c", "#767c82"],
    topOverhang: false,
    moss: null,
  },
  sand: {
    top: ["#e3d6a8", "#dccb94", "#e8dcb2", "#d4c088", "#ddcb98", "#e0d3a0"],
    sides: ["#e3d6a8", "#dccb94", "#e8dcb2", "#d4c088", "#ddcb98", "#e0d3a0"],
    bottom: ["#d8c98e", "#cebd84", "#dccb94", "#cbb781"],
    topOverhang: false,
    moss: null,
  },
  netherrack: {
    top: ["#8a4636", "#7a3b2e", "#94493a", "#6e3428", "#82402f", "#7e3c2c"],
    sides: ["#8a4636", "#7a3b2e", "#94493a", "#6e3428", "#82402f", "#7e3c2c"],
    bottom: ["#6e3428", "#5f2c22", "#7a3b2e", "#5a2a20"],
    topOverhang: false,
    moss: null,
  },
  // SDCL brand variant: neon-mint cap on a deep-teal body.
  mint: {
    top: ["#5FFFBF", "#4BF2AD", "#7BFFCB", "#3fe0a0", "#6ffbc4", "#46e8b2"],
    sides: ["#0E4242", "#134D4D", "#0B3A3A", "#102f2f", "#164f4f", "#0c3636"],
    bottom: ["#0B3A3A", "#0c3636", "#102f2f", "#0a3030"],
    topOverhang: false,
    moss: null,
  },
};

export type BlockSkinId = keyof typeof BLOCK_SKINS;
export const BLOCK_SKIN_IDS = Object.keys(BLOCK_SKINS) as BlockSkinId[];

export const getBlockSkin = (id?: string): BlockSkin =>
  (id && BLOCK_SKINS[id]) || BLOCK_SKINS.grass;

// --- Frog skins ------------------------------------------------------------
//
// Each role maps to one palette slot. The 3D model in `frog3d/geometry.ts` only
// ever references a role, so recolouring a frog is purely a palette swap.
// Colours are authored for a PBR renderer: they are fed straight into
// `MeshStandardMaterial`, so real lights (not per-face brightness hints) decide
// how each side reads.
export interface FrogPalette {
  skin: string; // main body
  skinDk: string; // shaded body (folded hind legs)
  belly: string; // pale chin / belly / hands — the big white mass of the art
  foot: string; // webbed feet
  toe: string; // toe pads
  eye: string; // sclera: near white, only a touch tinted
  iris: string; // reserved (the toon eye has no visible iris ring)
  pupil: string; // near-black pupil
  blush: string; // Q-style cheek dot beside the chin
  mouth: string; // mouth line + eyeliner + nostrils
  eyeHi: string; // specular dot that makes the eye read as glassy
}

// The frog is the vanilla Minecraft frog, so the palettes follow the game's own
// three variants: temperate (dusty orange), cold (green) and warm (bone grey).
// `skin` is the upward face, `skinDk` the four sides — the game paints them
// differently, and that difference is what makes a cube read as a cube.
export const FROG_SKINS: Record<string, FrogPalette> = {
  // Temperate frog — the default, and the one on the reference art.
  temperate: {
    skin: "#cc7c50",
    skinDk: "#a35c34",
    belly: "#f0dcae",
    foot: "#b4683c",
    toe: "#dc9350",
    eye: "#ffffff",
    iris: "#5d8c33",
    pupil: "#24160d",
    blush: "#f4a2bb",
    mouth: "#7c3a1c",
    eyeHi: "#ffffff",
  },
  // Cold frog — the green variant.
  green: {
    skin: "#78b74a",
    skinDk: "#558f34",
    belly: "#e6edca",
    foot: "#64a63e",
    toe: "#90cc5d",
    eye: "#ffffff",
    iris: "#3f7a26",
    pupil: "#1a2410",
    blush: "#f09a93",
    mouth: "#3d5a22",
    eyeHi: "#ffffff",
  },
  // Blue poison-dart style.
  blue: {
    skin: "#5fb6ea",
    skinDk: "#3f95cb",
    belly: "#f2fbff",
    foot: "#54aade",
    toe: "#8fd0f4",
    eye: "#fbfdff",
    iris: "#2f7196",
    pupil: "#0d1a24",
    blush: "#f6a4c0",
    mouth: "#1c4a63",
    eyeHi: "#ffffff",
  },
  // SDCL mint brand.
  mint: {
    skin: "#4fd6b1",
    skinDk: "#33b593",
    belly: "#f0fdfa",
    foot: "#46c7a5",
    toe: "#84e8cd",
    eye: "#fafffd",
    iris: "#1f8a74",
    pupil: "#0b1c19",
    blush: "#f5a3c0",
    mouth: "#12574b",
    eyeHi: "#ffffff",
  },
  // Sandy desert toad.
  desert: {
    skin: "#e8c47c",
    skinDk: "#c9a154",
    belly: "#fffdf2",
    foot: "#d8ae63",
    toe: "#f6dea6",
    eye: "#fffdf6",
    iris: "#a98a44",
    pupil: "#241e12",
    blush: "#f2a99c",
    mouth: "#6b4c26",
    eyeHi: "#ffffff",
  },
  // Nether lava frog.
  lava: {
    skin: "#d9693f",
    skinDk: "#ae4a26",
    belly: "#fff4e6",
    foot: "#c55a2f",
    toe: "#eb8b5a",
    eye: "#fffaf2",
    iris: "#8c5c2c",
    pupil: "#1a0f0b",
    blush: "#f4847a",
    mouth: "#5a1e10",
    eyeHi: "#fff3d6",
  },
};

export type FrogSkinId = keyof typeof FROG_SKINS;
export const FROG_SKIN_IDS = Object.keys(FROG_SKINS) as FrogSkinId[];

export const getFrogSkin = (id?: string): FrogPalette =>
  (id && FROG_SKINS[id]) || FROG_SKINS.temperate;
