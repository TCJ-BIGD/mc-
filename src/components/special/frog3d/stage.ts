// ---------------------------------------------------------------------------
// The WebGL stage the mascot lives on.
//
// Two things make this different from the old CSS renderer:
//
// 1. It is a real 3D scene — PBR materials, a key light with a shadow map, and
//    a contact-shadow plane. The frog gains volume that per-face brightness
//    hacks can never fake.
// 2. The canvas spans the whole viewport while the frog is pinned to a screen
//    anchor, so the tongue can leave the mascot's little corner entirely and
//    reach any control on the page.
//
// Screen → world conversion is a genuine ray/plane intersection, not an
// approximation, so it stays correct at any window size or zoom level.
// ---------------------------------------------------------------------------
import * as THREE from "three";
import {
  BLOCK_SIZE,
  EYE_PIVOT_Y,
  FROG_HEAD_Y,
  FROG_MOUTH,
  type FrogMood,
  type FrogRig,
  PUPIL_TRAVEL,
  VIEW_AZIMUTH,
  VIEW_ELEVATION,
  buildBlock,
  buildContactShadow,
  buildFrog,
} from "@/components/special/frog3d/geometry";
import { TONGUE_MS, TongueSystem } from "@/components/special/frog3d/tongue";
import type { BlockSkin, FrogPalette } from "@/components/special/mascot-skins";

/** screen pixels per world unit — keeps the block the same size on screen.
 *  Sized so the block fills the 184px navigation rail with a small margin. */
export const PIXELS_PER_UNIT = 9.0;

const DEG = Math.PI / 180;

/**
 * Camera rig: the classic Minecraft 3/4 view, taken from `geometry.ts` so the
 * settings thumbnails frame the model the same way.
 *
 * The camera itself is raised and swung to one side — the scene is *not* tilted
 * by the pivot. A camera sitting level with the block (which is what a pivot
 * pitch alone gives you) looks at the top face edge-on and hides the frog's
 * legs behind the block's front face, making the mascot look sunk into it.
 */
const CAM_ELEVATION = VIEW_ELEVATION;
const CAM_AZIMUTH = VIEW_AZIMUTH;

/** idle parallax only — the camera already carries the viewing angle */
const PIVOT_YAW = 0;
const PIVOT_PITCH = 0;

/** the model is asymmetric (head forward, haunches behind); under the 3/4
 *  yaw that pushes its visual centre right, so bias it back (world units) */
const FROG_X_BIAS = -1.2;

/** the block's silhouette lands a few px left of its top-face centre (the far
 *  left corner is the one furthest from the camera). The mascot is centred on
 *  the navigation rail by its silhouette, so that offset is cancelled here. */
const SILHOUETTE_X_PX = 0;

export interface ScreenPoint {
  x: number;
  y: number;
}

const STRIKE_TOTAL = TONGUE_MS.out + TONGUE_MS.hold + TONGUE_MS.in;
const OUT_END = TONGUE_MS.out / STRIKE_TOTAL;
const HOLD_END = (TONGUE_MS.out + TONGUE_MS.hold) / STRIKE_TOTAL;

/**
 * The body's part in a strike, as one curve over the tongue's whole animation.
 * Negative means "crouched back" (the wind-up), positive means "launched at
 * the target". Without the wind-up the frog just sits there while a tongue
 * leaves its mouth, which is what made the whole thing look ghoulish.
 */
const strikeCurve = (p: number): number => {
  if (p > HOLD_END) {
    // retract: ride the tongue back in and settle
    const q = Math.min(1, (p - HOLD_END) / (1 - HOLD_END));
    return 0.82 * (1 - (1 - Math.pow(1 - q, 3)));
  }
  if (p > OUT_END) {
    // contact: keep pressing, easing off slightly
    return 1 - 0.18 * ((p - OUT_END) / (HOLD_END - OUT_END));
  }
  const wind = OUT_END * 0.42;
  if (p < wind) return -0.55 * (p / wind);
  return -0.55 + 1.55 * ((p - wind) / (OUT_END - wind));
};

export class MascotStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;

  /** tilt pivot: rotates block + frog together around the block's centre */
  private pivot = new THREE.Group();
  private frog: FrogRig;
  private block: THREE.Group;
  private contact: THREE.Mesh;
  private tongue: TongueSystem;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private probe = new THREE.Vector3();

  private anchor: ScreenPoint = { x: 0, y: 0 };
  private offset = { x: 0, y: 0 }; // playground pixels
  /** 1 = PIXELS_PER_UNIT. The rail is 184px wide normally and 68px in its
   *  simplified layout, so the mascot scales itself down to stay on it. */
  private zoom = 1;
  private get ppu() {
    return PIXELS_PER_UNIT * this.zoom;
  }
  private squash = 0;
  private tilt = 0;

  private raf = 0;
  private prev = 0;
  private clockT = 0;
  private blinkAt = 2.4;
  private blinking = 0;
  private reduce = false;
  private pointer = { x: 0, y: 0 };
  private nod = 0;

  /* --- the part that makes it feel alive --------------------------------
     Everything below is a *smoothed target*: the mood sets where the face
     wants to be, and each frame eases towards it, so switching mood never
     snaps. `blend` holds the live values. */
  private mood: FrogMood = "idle";
  private moodT = 0; // seconds left before falling back to idle
  private blend = {
    lidUp: 0,
    lidDown: 0,
    widen: 0,
    pupil: 1,
    cheek: 0,
    mouth: 0,
    tilt: 0,
    pitch: 0,
    lift: 0,
  };
  /** where the irises are, and where they are heading */
  private look = { x: 0, y: 0 };
  /** idle croak: > 0 while the frog is mid "ribbit" */
  private croak = 0;
  private nextCroak = 5 + Math.random() * 6;
  /** idle hop: a tiny self-initiated bounce, unrelated to the drag physics */
  private hopT = 0;
  private nextHop = 7 + Math.random() * 8;

  /* --- the strike --------------------------------------------------------
     A tongue that shoots out of a statue reads as "gross". The whole animal
     has to commit: crouch back, launch at the target, press, recoil. It runs
     on the tongue's own clock (TONGUE_MS) so the body and the tongue land on
     the same frame. */
  private strike = {
    t: 0,
    active: false,
    /** unit direction towards the target, in *screen* space (y down) */
    dirX: 0,
    dirY: 0,
    /** longer reaches get a bigger leap */
    power: 1,
  };
  /** how wide the mouth is held open for the strike (0..1) */
  private strikeOpen = 0;

  /* --- wandering ---------------------------------------------------------
     The block's top face is the frog's whole world. Left alone it ambles to a
     new spot every few seconds, turning to face where it is going, so it never
     looks pinned in place. Kept small enough to stay inside the rail. */
  private wander = {
    x: 0,
    z: 0,
    tx: 0,
    tz: 0,
    yaw: 0,
    tYaw: 0,
    wait: 3 + Math.random() * 4,
    bob: 0,
  };
  /** the frog's own facing, kept when the wander adds its turn on top */
  private baseYaw = 0;

  private disposed = false;

  constructor(canvas: HTMLCanvasElement, frog: FrogPalette, block: BlockSkin) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // a long lens: the mascot sits far off the screen centre (bottom-left corner),
    // and a wide lens would squash it there. Near-orthographic keeps the block
    // upright and the scale even across the whole viewport.
    this.camera = new THREE.PerspectiveCamera(15, 1, 1, 4000);
    this.camera.position.set(0, 0, 200);
    this.camera.lookAt(0, 0, 0);

    // --- models ----------------------------------------------------------
    // pivot's origin IS the block's centre, so the whole assembly tilts about
    // the block's middle and the top face sits at local y = +8.
    this.frog = buildFrog(frog);
    this.baseYaw = this.frog.root.rotation.y;
    this.block = buildBlock(block);
    this.contact = buildContactShadow();

    this.pivot.rotation.set(PIVOT_PITCH, PIVOT_YAW, 0);
    this.pivot.add(this.block, this.frog.root, this.contact);

    this.tongue = new TongueSystem();

    this.scene.add(this.pivot, this.tongue.group);
    this.addLights();

    this.reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    this.resize();
    this.layout();
    this.start();

    // dev-only handle, used by the screenshot harness to assert placement
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __frogStage?: MascotStage }).__frogStage = this;
    }
  }

  /** debug: where the block's top centre actually lands, in viewport pixels */
  debugProjection() {
    const el = this.renderer.domElement;
    this.pivot.updateMatrixWorld(true);
    const toScreen = (v: THREE.Vector3) => {
      const p = v.clone().project(this.camera);
      return {
        x: Math.round(((p.x + 1) / 2) * el.clientWidth),
        y: Math.round(((1 - p.y) / 2) * el.clientHeight),
      };
    };
    const topWorld = new THREE.Vector3(0, BLOCK_SIZE / 2, 0).applyMatrix4(
      this.pivot.matrixWorld
    );
    const feet = new THREE.Vector3();
    this.frog.root.getWorldPosition(feet);
    return {
      anchor: this.anchor,
      projected: toScreen(topWorld),
      frogFeet: toScreen(feet),
      frogLocalY: +this.frog.root.position.y.toFixed(2),
      frogScale: +this.frog.root.scale.x.toFixed(3),
      pivot: {
        x: +this.pivot.position.x.toFixed(2),
        y: +this.pivot.position.y.toFixed(2),
        z: +this.pivot.position.z.toFixed(2),
      },
      canvas: { w: el.clientWidth, h: el.clientHeight },
    };
  }

  /** viewport-space bounding boxes: the mascot is centred on the navigation
   *  rail by its silhouette, and the rail reserves room for its height */
  bounds() {
    const el = this.renderer.domElement;
    this.pivot.updateMatrixWorld(true);

    const extents = (pts: THREE.Vector3[]) => {
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for (const v of pts) {
        const p = v.clone().project(this.camera);
        const sx = ((p.x + 1) / 2) * el.clientWidth;
        const sy = ((1 - p.y) / 2) * el.clientHeight;
        left = Math.min(left, sx);
        right = Math.max(right, sx);
        top = Math.min(top, sy);
        bottom = Math.max(bottom, sy);
      }
      return {
        left: Math.round(left),
        right: Math.round(right),
        top: Math.round(top),
        bottom: Math.round(bottom),
      };
    };

    // the block is an axis-aligned box in pivot space, so its eight real
    // corners give exact screen bounds (a world-space AABB would inflate them)
    const corners: THREE.Vector3[] = [];
    const h = BLOCK_SIZE / 2;
    for (const x of [-h, h]) {
      for (const y of [-h, h]) {
        for (const z of [-h, h]) {
          corners.push(
            new THREE.Vector3(x, y, z).applyMatrix4(this.block.matrixWorld)
          );
        }
      }
    }

    // the frog is a union of ellipsoids: its world AABB slightly over-reports,
    // which is exactly what we want as a safety margin for the chat bubble
    const fbox = new THREE.Box3().setFromObject(this.frog.root);
    const fpts: THREE.Vector3[] = [];
    for (const x of [fbox.min.x, fbox.max.x]) {
      for (const y of [fbox.min.y, fbox.max.y]) {
        for (const z of [fbox.min.z, fbox.max.z]) {
          fpts.push(new THREE.Vector3(x, y, z));
        }
      }
    }

    return {
      anchor: this.anchor,
      block: extents(corners),
      frog: extents(fpts),
      canvas: { w: el.clientWidth, h: el.clientHeight },
    };
  }

  // --- lighting -----------------------------------------------------------

  private addLights() {
    // sky / ground bounce: softest possible fill, no shadow.
    // Total light energy stays near 1.5 and the fill is deliberately dim — with
    // no tone mapping, a bright white hemi washes every mid-tone out to pastel
    // and the whole frog reads as "dirty plastic".
    const hemi = new THREE.HemisphereLight(0xf2fbff, 0xc2d0b0, 0.5);
    this.scene.add(hemi);

    // key light from the upper right, matching the CSS version's shading
    const key = new THREE.DirectionalLight(0xfff6e6, 1.62);
    key.position.set(16, 26, 20);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -22;
    key.shadow.camera.right = 22;
    key.shadow.camera.top = 22;
    key.shadow.camera.bottom = -22;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 90;
    key.shadow.bias = -0.0009;
    key.shadow.normalBias = 0.035;
    key.shadow.radius = 2.2;
    this.scene.add(key);

    // cool rim from behind-left, separates the frog from the page
    const rim = new THREE.DirectionalLight(0xe8f0ff, 0.35);
    rim.position.set(-18, 8, -16);
    this.scene.add(rim);

    const bounce = new THREE.DirectionalLight(0xffffff, 0.28);
    bounce.position.set(0, -10, 22);
    this.scene.add(bounce);
  }

  // --- geometry / layout --------------------------------------------------

  setSkins(frog: FrogPalette, block: BlockSkin) {
    // rebuilding is cheap (a few dozen boxes) and avoids mutating live materials
    this.pivot.remove(this.frog.root);
    this.frog = buildFrog(frog);
    this.baseYaw = this.frog.root.rotation.y;
    this.pivot.add(this.frog.root);
    this.layout();

    // the block is built entirely from shared, cached geometry + materials, so
    // swapping skins only means dropping the old group — nothing to dispose
    this.pivot.remove(this.block);
    this.block = buildBlock(block);
    this.pivot.add(this.block);
  }

  /** where the *top centre of the block* should sit, in screen pixels */
  setAnchor(p: ScreenPoint) {
    this.anchor = p;
    this.layout();
  }

  /** 1 = full size. Below 1 the whole rig (block included) shrinks on screen,
   *  which is what keeps the mascot inside the 68px simplified rail. */
  setZoom(z: number) {
    const next = Math.max(0.25, Math.min(1.5, z));
    if (Math.abs(next - this.zoom) < 0.01) return;
    this.zoom = next;
    this.resize();
  }

  /** the frog's playground offset from the block centre, in screen pixels */
  setPose(offsetX: number, offsetY: number, squash: number, tilt: number) {
    this.offset.x = offsetX;
    this.offset.y = offsetY;
    this.squash = squash;
    this.tilt = tilt;
  }

  private layout() {
    // place the pivot so that its local (0, +8, 0) — the block's top face
    // centre — lands exactly on the requested screen point
    const target = this.worldOnPlane(this.anchor, 0);
    target.x += SILHOUETTE_X_PX / this.ppu;
    this.probe.set(0, BLOCK_SIZE / 2, 0).applyEuler(this.pivot.rotation);
    this.pivot.position.copy(target).sub(this.probe);
  }

  private worldOnPlane(p: ScreenPoint, planeZ: number): THREE.Vector3 {
    const el = this.renderer.domElement;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    this.ndc.set((p.x / w) * 2 - 1, -(p.y / h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.planeZ0.constant = -planeZ;
    const hit = this.raycaster.ray.intersectPlane(
      this.planeZ0,
      new THREE.Vector3()
    );
    return hit ?? new THREE.Vector3();
  }

  /** screen rect of a DOM element → world point in front of the frog */
  aimAtElement(el: Element, planeZ = 6): THREE.Vector3 {
    const r = el.getBoundingClientRect();
    return this.worldOnPlane(
      { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      planeZ
    );
  }

  /** point the body at a screen position and start the strike clock */
  private beginStrike(cx: number, cy: number) {
    const dx = cx - this.anchor.x;
    const dy = cy - this.anchor.y;
    const len = Math.hypot(dx, dy) || 1;
    this.strike.dirX = dx / len;
    this.strike.dirY = dy / len;
    // a nearby button gets a flick; one across the window gets a real leap
    this.strike.power = Math.min(1.35, 0.6 + len / 380);
    this.strike.t = 0;
    this.strike.active = true;
  }

  shootTongueAt(el: Element, onHit?: () => void, color?: string) {
    if (color) this.tongue.setColor(color);
    const r = el.getBoundingClientRect();
    this.beginStrike(r.left + r.width / 2, r.top + r.height / 2);
    this.tongue.shoot({
      from: this.frog.mouth,
      to: this.aimAtElement(el),
      onHit,
    });
  }

  /** fire at an arbitrary screen point (used for a "miss" flourish) */
  shootTongueAtPoint(p: ScreenPoint, onHit?: () => void) {
    this.beginStrike(p.x, p.y);
    this.tongue.shoot({
      from: this.frog.mouth,
      to: this.worldOnPlane(p, 6),
      onHit,
    });
  }

  get tongueBusy() {
    return this.tongue.active;
  }

  /** a short "I heard you" nod — fired when the user sends a message */
  nudge() {
    this.nod = 1;
  }

  /**
   * How the frog feels. `hold` is how long it sticks before relaxing back to
   * idle — pass 0 (or omit it for idle) to keep the mood until told otherwise,
   * which is what the chat does while it is still thinking.
   */
  setMood(mood: FrogMood, hold = 0) {
    this.mood = mood;
    this.moodT = hold;
    if (mood === "happy") this.croak = 0.9; // a pleased little ribbit
  }

  // --- loop ---------------------------------------------------------------

  resize() {
    const el = this.renderer.domElement;
    const w = el.clientWidth || window.innerWidth;
    const h = el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);

    this.camera.aspect = w / h;
    // keep a constant pixels-per-unit: the mascot must not grow with the window
    const visibleH = h / this.ppu;
    const dist = visibleH / 2 / Math.tan((this.camera.fov * DEG) / 2);
    const ce = Math.cos(CAM_ELEVATION);
    this.camera.position.set(
      dist * Math.sin(CAM_AZIMUTH) * ce,
      dist * Math.sin(CAM_ELEVATION),
      dist * Math.cos(CAM_AZIMUTH) * ce
    );
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.layout();
  }

  private onPointerMove = (e: PointerEvent) => {
    this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  };

  private start() {
    window.addEventListener("pointermove", this.onPointerMove, {
      passive: true,
    });
    this.prev = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const dt = now - this.prev;
      this.prev = now;
      this.step(Math.min(dt, 64));
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /**
   * The face. Everything here is a smoothed target, so a mood change eases in
   * instead of snapping: lids, iris tracking, blinking, blush and mouth.
   */
  private animateFace(dt: number, t: number) {
    const b = this.blend;
    const ease = (cur: number, target: number) =>
      cur + (target - cur) * Math.min(1, dt * 9);

    // --- mood -------------------------------------------------------------
    if (this.moodT > 0) {
      this.moodT -= dt;
      if (this.moodT <= 0) this.mood = "idle";
    }
    const mood = this.mood;

    // --- idle life: an unprompted ribbit and an unprompted hop ------------
    // (infrequent on purpose: constant croaking/hopping reads as hyperactive)
    if (!this.reduce) {
      if (this.croak > 0) this.croak = Math.max(0, this.croak - dt * 1.9);
      else if ((this.nextCroak -= dt) <= 0) {
        this.croak = 1;
        this.nextCroak = 16 + Math.random() * 12;
      }
      if (this.hopT > 0) this.hopT = Math.max(0, this.hopT - dt * 2.1);
      else if ((this.nextHop -= dt) <= 0) {
        this.hopT = 1;
        this.nextHop = 20 + Math.random() * 16;
      }
    }
    // a ribbit is open-close-open, not a single swell
    const croak =
      this.croak > 0
        ? Math.abs(Math.sin((1 - this.croak) * Math.PI * 2.5)) * this.croak
        : 0;
    const hop = this.hopT > 0 ? Math.sin(this.hopT * Math.PI) : 0;

    const wide = mood === "surprised" ? 1 : 0;
    b.lidUp = ease(b.lidUp, mood === "thinking" ? 0.2 : wide ? 0 : 0);
    b.lidDown = ease(b.lidDown, mood === "happy" ? 0.38 : 0);
    b.widen = ease(b.widen, wide);
    b.pupil = ease(b.pupil, wide ? 0.8 : mood === "thinking" ? 0.9 : 1);
    b.cheek = ease(b.cheek, mood === "happy" ? 1 : 0);
    b.tilt = ease(b.tilt, mood === "thinking" ? 0.07 : 0);
    b.pitch = ease(
      b.pitch,
      (mood === "thinking" ? 0.05 : wide ? -0.09 : 0) + croak * 0.16
    );
    b.lift = hop * 1.0;
    b.mouth = Math.max(croak, wide * 0.55, this.strikeOpen);

    // --- blink: a lid closing over the eye --------------------------------
    let blink = 0;
    if (!this.reduce) {
      if (this.blinking > 0) {
        this.blinking -= dt * 1000;
        const p = 1 - Math.abs(this.blinking / 130 - 0.5) * 2; // 0→1→0
        blink = Math.max(0, Math.min(1, p));
        if (this.blinking <= 0) this.blinking = 0;
      } else if (t > this.blinkAt) {
        this.blinking = 130;
        this.blinkAt = t + (mood === "happy" ? 1.7 : 2.4) + Math.random() * 3.4;
      }
    }
    const shut = Math.max(blink * 1.02, b.lidUp);
    for (const lid of this.frog.lids) {
      lid.up.scale.y = Math.max(0.0001, shut);
      lid.down.scale.y = Math.max(0.0001, b.lidDown);
      // A fully-open lid is a 0.0001-thin shell lying right on the socket's top
      // / bottom face — at that separation the two surfaces z-fight and the
      // whole eye area shimmers. Hide the shells unless the lid is closing.
      lid.up.visible = shut > 0.03;
      lid.down.visible = b.lidDown > 0.03;
    }
    /* The lid is a wedge: past the half-way point its free edge is thin enough
       that the iris and the catchlight would poke through it. A closed eye
       shows neither anyway. */
    this.frog.pupils.forEach((p) => (p.visible = shut < 0.5));

    // --- eyes: widen on surprise, irises follow the pointer ---------------
    this.frog.eyes.forEach((e) =>
      e.scale.set(1 + b.widen * 0.12, 1 + b.widen * 0.15, 1)
    );

    /* Where it wants to look: the pointer, with only a whisper of idle drift
       so a mouse sitting still still reads as alive. Eyes snap to a new spot
       fast (saccade) and settle slow — that asymmetry is most of what reads
       as "attentive". */
    /* Mid-strike the frog is not watching the mouse — it is locked on the
       thing it is about to lick. Screen y grows downwards, so it is negated. */
    const locked = this.strike.active;
    const wantX =
      (locked
        ? this.strike.dirX
        : Math.max(
            -1,
            Math.min(1, this.pointer.x + Math.sin(t * 0.37) * 0.08)
          )) * PUPIL_TRAVEL.x;
    const wantY =
      (locked
        ? -this.strike.dirY
        : Math.max(
            -1,
            Math.min(
              1,
              -this.pointer.y * 0.85 + Math.sin(t * 0.29 + 0.7) * 0.05
            )
          )) * PUPIL_TRAVEL.y;
    const jump = Math.abs(wantX - this.look.x) > 0.22 ? 15 : 6;
    const k = Math.min(1, dt * jump);
    this.look.x += (wantX - this.look.x) * k;
    this.look.y += (wantY - this.look.y) * k;
    for (const g of this.frog.pupils) {
      g.position.set(this.look.x, EYE_PIVOT_Y + this.look.y, 0);
      g.scale.setScalar(b.pupil);
    }

    // --- mouth + blush ----------------------------------------------------
    // a strike opens the mouth for real: the bar stretches tall and drops a
    // little, so the frog visibly gapes instead of just looking surprised
    this.frog.mouthBar.scale.set(1 + b.mouth * 0.14, 1 + b.mouth * 4.4, 1);
    this.frog.mouthBar.position.y = FROG_MOUTH.y - b.mouth * 0.5;
    const cheek = this.frog.cheeks[0]
      ?.material as THREE.MeshStandardMaterial | null;
    if (cheek) cheek.opacity = b.cheek * 0.8;
    for (const c of this.frog.cheeks)
      c.scale.setScalar(Math.max(0.0001, b.cheek));
  }

  /**
   * Where the frog wanders on the block's top face. It picks a spot, ambles
   * over with a little bobbing gait, turns to face where it is going, then
   * idles there for a few seconds. Small on purpose: it must never reach the
   * edge of the rail.
   */
  private updateWander(dt: number) {
    const w = this.wander;
    // mid-strike the body already has somewhere to be — don't fight it
    if (this.strike.active) return;

    const dx = w.tx - w.x;
    const dz = w.tz - w.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.08) {
      const k = Math.min(1, dt * 1.5);
      w.x += dx * k;
      w.z += dz * k;
      w.tYaw = Math.max(-0.55, Math.min(0.55, Math.atan2(dx, dz) * 0.5));
      // a frog doesn't glide, it bobs along — gently, not pogo-stick
      w.bob = Math.abs(Math.sin(this.clockT * 7)) * 0.12;
      w.wait = 3.5 + Math.random() * 5;
    } else {
      w.bob += (0 - w.bob) * Math.min(1, dt * 6);
      w.tYaw += (0 - w.tYaw) * Math.min(1, dt * 1.6);
      w.wait -= dt;
      if (w.wait <= 0) {
        const r = BLOCK_SIZE / 2 - 3.6; // keep it well inside the top face
        w.tx = (Math.random() * 2 - 1) * r;
        w.tz = (Math.random() * 2 - 1) * r * 0.6;
      }
    }
    w.yaw += (w.tYaw - w.yaw) * Math.min(1, dt * 3);
  }

  private step(dtMs: number) {
    const dt = dtMs / 1000;
    this.clockT += dt;
    const t = this.clockT;

    // --- the strike: the whole animal commits to the shot -----------------
    let lunge = 0;
    let lx = 0;
    let ly = 0;
    if (this.strike.active) {
      this.strike.t += dtMs;
      if (this.strike.t >= STRIKE_TOTAL) {
        this.strike.active = false;
        this.strikeOpen = 0;
      } else {
        lunge = strikeCurve(this.strike.t / STRIKE_TOTAL) * this.strike.power;
        lx = this.strike.dirX;
        ly = this.strike.dirY;
        // the mouth opens for the shot and stays open while it presses
        this.strikeOpen = Math.min(1, Math.abs(lunge) * 0.85 + 0.3);
      }
    }

    if (!this.reduce) this.updateWander(dt);

    // --- frog pose -------------------------------------------------------
    const frog = this.frog.root;
    const px = this.offset.x / this.ppu;
    const py = -this.offset.y / this.ppu;
    // screen-space lunge: y grows downwards, so it is negated into world +y
    // sized to read across the rail: ~30px of travel at full power
    const leap = 2.4; // world units travelled at full power
    frog.position.x = px + FROG_X_BIAS + this.wander.x + lx * lunge * leap;
    // the frog stands on the block's top face (local y = +8); `blend.lift`
    // adds the little self-initiated hop
    frog.position.y =
      BLOCK_SIZE / 2 +
      py +
      this.blend.lift +
      this.wander.bob -
      ly * lunge * leap;
    frog.position.z = this.wander.z;
    frog.rotation.y = this.baseYaw + this.wander.yaw;
    frog.rotation.z = -this.tilt * DEG - lx * lunge * 0.15;
    frog.rotation.x = -ly * lunge * 0.18;

    // squash & stretch on landing, plus a slow idle breath
    const breath = this.reduce ? 0 : Math.sin(t * 2.1) * 0.008;
    const sq = this.squash;
    // ...and stretched along the leap, so the launch reads as a real push
    const stretch = Math.max(0, lunge) * 0.16;
    this.frog.body.scale.set(
      (1 + 0.2 * sq - breath * 0.5) * (1 - stretch * 0.45),
      (1 - 0.24 * sq + breath) * (1 + stretch),
      (1 + 0.16 * sq - breath * 0.4) * (1 - stretch * 0.35)
    );

    // --- head idle -------------------------------------------------------
    if (this.nod > 0) this.nod = Math.max(0, this.nod - dt * 2.6);
    const nodOffset = -Math.sin(this.nod * Math.PI) * 0.22;

    this.animateFace(dt, t);

    if (!this.reduce) {
      // gentle sway only — plus a real head-turn toward the pointer so the
      // frog visibly watches the mouse instead of glancing around
      this.frog.head.rotation.x =
        Math.sin(t * 0.9) * 0.014 -
        0.005 +
        nodOffset +
        this.blend.pitch +
        this.pointer.y * 0.3;
      this.frog.head.rotation.y =
        Math.sin(t * 0.5) * 0.028 + this.pointer.x * 0.48 + lx * lunge * 0.3;
      this.frog.head.position.y = FROG_HEAD_Y + Math.sin(t * 2.1 + 0.5) * 0.022;
      this.frog.head.rotation.z = this.blend.tilt;
      // the frog breathes with its whole body, not just its chest
      this.frog.body.rotation.y = Math.sin(t * 0.6) * 0.012;
    } else if (this.nod > 0) {
      this.frog.head.rotation.x = nodOffset;
    }

    // --- contact shadow follows the frog's horizontal offset ---------------
    const lift = Math.max(0, py);
    const k = 1 / (1 + lift * 0.06);
    this.contact.position.set(
      px + FROG_X_BIAS + this.wander.x,
      BLOCK_SIZE / 2 + 0.06,
      this.wander.z
    );
    this.contact.scale.set(k, k, 1);
    (this.contact.material as THREE.MeshBasicMaterial).opacity = 0.9 * k;

    // subtle parallax on the whole assembly — the "living object" feel
    if (!this.reduce) {
      this.pivot.rotation.y = PIVOT_YAW + this.pointer.x * 0.12;
      this.pivot.rotation.x = PIVOT_PITCH - this.pointer.y * 0.07;
      this.layout();
    }

    this.tongue.update(dtMs);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointermove", this.onPointerMove);
    this.tongue.dispose();
    this.renderer.dispose();
    // release the GL context immediately — browsers cap live contexts, and the
    // launch page is mounted/unmounted on every navigation
    this.renderer.forceContextLoss();
  }
}
