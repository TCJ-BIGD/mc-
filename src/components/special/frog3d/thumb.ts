// ---------------------------------------------------------------------------
// Thumbnail renderer for the skin picker.
//
// Twelve live canvases would blow past the browser's WebGL context limit, so
// the settings page renders each variant once through a single shared
// off-screen renderer and caches the result as a data URL. The picked preview
// is then the *real* 3D model, not a hand-drawn approximation of it.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import {
  BLOCK_SIZE,
  VIEW_AZIMUTH,
  VIEW_ELEVATION,
  buildBlock,
  buildFrog,
} from "@/components/special/frog3d/geometry";
import { getBlockSkin, getFrogSkin } from "@/components/special/mascot-skins";

const PX = 168; // CSS size of the card
const SCALE = 2; // render at 2x for crisp edges
const DEG = Math.PI / 180;

/** same viewing angle as the live stage, so the card matches what you see */
const CAM_ELEVATION = VIEW_ELEVATION;
const CAM_AZIMUTH = VIEW_AZIMUTH;
const CAM_FOV = 24;

/**
 * Distance at which the whole rig fits the square frame.
 *
 * The camera direction carries the viewing angle, so a corner's lateral offset
 * from the view axis does not depend on the distance — only its depth does.
 * That makes the fit a closed form: for every corner require
 * `depth >= |lateral| / tan(fov/2)` and solve for the one distance that
 * satisfies all eight at once. Grow it by a hair so nothing touches the edge.
 */
const fitDistance = (
  corners: THREE.Vector3[],
  center: THREE.Vector3,
  fov: number
): number => {
  const ce = Math.cos(CAM_ELEVATION);
  const eye = new THREE.Vector3(
    Math.sin(CAM_AZIMUTH) * ce,
    Math.sin(CAM_ELEVATION),
    Math.cos(CAM_AZIMUTH) * ce
  ); // unit vector: centre → camera
  const fwd = eye.clone().negate();
  const right = new THREE.Vector3().crossVectors(
    fwd,
    new THREE.Vector3(0, 1, 0)
  );
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

  const tan = Math.tan((fov * DEG) / 2);
  const p = new THREE.Vector3();
  let dist = 0;
  for (const c of corners) {
    p.copy(c).sub(center);
    const need = Math.max(
      Math.abs(p.dot(right)) / tan,
      Math.abs(p.dot(up)) / tan
    );
    dist = Math.max(dist, need + p.dot(eye));
  }
  return dist * 1.06;
};

/** eight corners of a box, in world space */
const boxCorners = (box: THREE.Box3): THREE.Vector3[] => {
  const out: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        out.push(new THREE.Vector3(x, y, z));
      }
    }
  }
  return out;
};

export type ThumbKind = "frog" | "block";

const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;

const ensureRenderer = () => {
  if (renderer) return renderer;
  const canvas = document.createElement("canvas");
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(SCALE);
  renderer.setSize(PX, PX, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
};

/** renders one variant and returns a PNG data URL ("" on the server) */
export const mascotThumb = (
  kind: ThumbKind,
  skinId: string,
  blockId = "grass"
): string => {
  const key = `${kind}:${skinId}:${blockId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === "undefined") return "";

  const r = ensureRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 1, 400);

  // exactly the live stage's rig, so the card is the *same* model under the
  // same light — swapping skins in settings previews the real thing
  scene.add(new THREE.HemisphereLight(0xf2fbff, 0xc2d0b0, 0.5));
  const key_ = new THREE.DirectionalLight(0xfff6e6, 1.62);
  key_.position.set(16, 26, 20);
  key_.castShadow = true;
  key_.shadow.mapSize.set(512, 512);
  key_.shadow.camera.left = -22;
  key_.shadow.camera.right = 22;
  key_.shadow.camera.top = 22;
  key_.shadow.camera.bottom = -22;
  key_.shadow.camera.near = 1;
  key_.shadow.camera.far = 140;
  key_.shadow.bias = -0.0009;
  key_.shadow.normalBias = 0.035;
  scene.add(key_);
  const rim = new THREE.DirectionalLight(0xe8f0ff, 0.35);
  rim.position.set(-18, 8, -16);
  scene.add(rim);
  const bounce = new THREE.DirectionalLight(0xffffff, 0.28);
  bounce.position.set(0, -10, 22);
  scene.add(bounce);

  // the camera carries the viewing angle, so the rig itself stays upright —
  // that is what keeps the block's top face a clean diamond
  const pivot = new THREE.Group();
  scene.add(pivot);

  // for a block thumbnail the *skin* is the block id; for a frog it is the
  // frog's palette while the block underneath stays whatever was passed in
  const blockSkinId = kind === "block" ? skinId : blockId;
  const block = buildBlock(getBlockSkin(blockSkinId));
  pivot.add(block);

  if (kind === "frog") {
    const rig = buildFrog(getFrogSkin(skinId));
    rig.root.position.y = BLOCK_SIZE / 2;
    pivot.add(rig.root);
  }

  // frame whatever ended up in the pivot — block alone, or block + frog
  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pivot);
  const center = box.getCenter(new THREE.Vector3());
  const dist = fitDistance(boxCorners(box), center, CAM_FOV);
  const ce = Math.cos(CAM_ELEVATION);
  camera.position.set(
    center.x + dist * Math.sin(CAM_AZIMUTH) * ce,
    center.y + dist * Math.sin(CAM_ELEVATION),
    center.z + dist * Math.cos(CAM_AZIMUTH) * ce
  );
  camera.lookAt(center);
  camera.updateProjectionMatrix();

  r.render(scene, camera);
  const url = r.domElement.toDataURL("image/png");

  // nothing to free: both models are built from `geometry.ts`'s shared,
  // cached geometry and materials, so the scene itself can just be dropped
  cache.set(key, url);
  return url;
};

/** drop every cached thumbnail (keeps the shared geometry cache intact) */
export const clearThumbCache = () => {
  cache.clear();
};
