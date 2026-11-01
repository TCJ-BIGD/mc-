// ---------------------------------------------------------------------------
// The tongue.
//
// It is a real tapered tube swept along a Catmull-Rom curve, rebuilt every
// frame while it is out. That is what makes "reach out and press the button"
// possible: the tip is driven to a world position that was computed by
// un-projecting the target element's screen rectangle, so the tongue can land
// on *any* DOM control, at any window size, in any language.
//
// Timing is deliberately snappy — a frog strike is ~180ms out, a short hold on
// contact, then a slower retract. The contact callback fires on the exact frame
// the tip arrives, so the click happens while the tongue is touching the button.
// ---------------------------------------------------------------------------
import * as THREE from "three";

const SEGMENTS = 32;
const RADIAL = 10;

/** the strike's three beats, in ms. Exported so the frog's body can move on
 *  exactly the same clock as the tongue instead of guessing at it. */
export const TONGUE_MS = { out: 200, hold: 120, in: 300 };

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

type Phase = "idle" | "out" | "hold" | "in";

interface Shot {
  from: THREE.Object3D;
  to: THREE.Vector3;
  onHit?: () => void;
  onLand?: (world: THREE.Vector3) => void;
}

/** sweep a flat-ish ribbon along `curve`; the cross-section can vary with u */
const sweepRibbon = (
  curve: THREE.CatmullRomCurve3,
  widthAt: (u: number) => number,
  thickAt: (u: number) => number
): THREE.BufferGeometry => {
  const count = (SEGMENTS + 1) * (RADIAL + 1);
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const index: number[] = [];

  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const n = new THREE.Vector3();

  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i / SEGMENTS;
    curve.getPointAt(u, P);
    curve.getTangentAt(u, T);

    right.crossVectors(worldUp, T);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(T, right).normalize();

    const rw = widthAt(u);
    const rh = thickAt(u);

    for (let j = 0; j <= RADIAL; j++) {
      const a = (j / RADIAL) * Math.PI * 2;
      const cx = Math.cos(a) * rw;
      const cy = Math.sin(a) * rh;
      const o = (i * (RADIAL + 1) + j) * 3;
      pos[o] = P.x + right.x * cx + up.x * cy;
      pos[o + 1] = P.y + right.y * cx + up.y * cy;
      pos[o + 2] = P.z + right.z * cx + up.z * cy;

      const o2 = (i * (RADIAL + 1) + j) * 2;
      uv[o2] = j / RADIAL;
      uv[o2 + 1] = u;
    }
  }

  for (let i = 0; i < SEGMENTS; i++) {
    for (let j = 0; j < RADIAL; j++) {
      const a = i * (RADIAL + 1) + j;
      const b = a + RADIAL + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
};

export class TongueSystem {
  readonly group: THREE.Group;
  private ribbon: THREE.Mesh;
  private tip: THREE.Mesh;
  private ribbonMat: THREE.MeshStandardMaterial;
  private tipMat: THREE.MeshStandardMaterial;

  private phase: Phase = "idle";
  private elapsed = 0;
  private shot: Shot | null = null;
  private outMs = TONGUE_MS.out;
  private holdMs = TONGUE_MS.hold;
  private inMs = TONGUE_MS.in;

  private scratchFrom = new THREE.Vector3();
  private scratchP = new THREE.Vector3();
  private scratchT = new THREE.Vector3();
  private curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ],
    false,
    "catmullrom",
    0.4
  );

  constructor(color = "#e2536a") {
    this.group = new THREE.Group();
    this.group.visible = false;

    this.ribbonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.3,
      metalness: 0.05,
      emissive: new THREE.Color(color).multiplyScalar(0.14),
    });
    this.tipMat = this.ribbonMat.clone();
    this.tipMat.roughness = 0.22;

    this.ribbon = new THREE.Mesh(new THREE.BufferGeometry(), this.ribbonMat);
    this.ribbon.castShadow = true;
    this.ribbon.frustumCulled = false;

    this.tip = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 16, 12),
      this.tipMat
    );
    this.tip.scale.set(1.15, 0.72, 0.95);
    this.tip.castShadow = true;

    this.group.add(this.ribbon, this.tip);
  }

  /** recolour for the active skin (the tongue matches the flavour of the frog) */
  setColor(color: string) {
    this.ribbonMat.color.set(color);
    this.ribbonMat.emissive.set(color).multiplyScalar(0.14);
    this.tipMat.color.set(color);
    this.tipMat.emissive.set(color).multiplyScalar(0.14);
  }

  get active(): boolean {
    return this.phase !== "idle";
  }

  /**
   * Fire the tongue at a world position.
   * `from` is the mouth anchor object — sampled every frame, so the tongue
   * still tracks the mouth while the frog breathes or nods.
   */
  shoot(shot: Shot) {
    this.shot = shot;
    this.phase = "out";
    this.elapsed = 0;
    this.group.visible = true;
  }

  /** abort immediately (e.g. the bubble was closed mid-strike) */
  cancel() {
    this.phase = "idle";
    this.shot = null;
    this.group.visible = false;
  }

  update(dtMs: number) {
    if (this.phase === "idle" || !this.shot) return;

    this.elapsed += dtMs;
    const { from, to } = this.shot;

    let reach: number; // 0..1 how far along the mouth→target line the tip is
    if (this.phase === "out") {
      const p = Math.min(1, this.elapsed / this.outMs);
      reach = easeOutCubic(p);
      if (p >= 1) {
        this.phase = "hold";
        this.elapsed = 0;
        const world = to.clone();
        this.shot.onHit?.();
        this.shot.onLand?.(world);
      }
    } else if (this.phase === "hold") {
      reach = 1;
      // a tiny recoil wobble while it presses the button
      if (this.elapsed >= this.holdMs) {
        this.phase = "in";
        this.elapsed = 0;
      }
    } else {
      const p = Math.min(1, this.elapsed / this.inMs);
      reach = 1 - easeInOutCubic(p);
      if (p >= 1) {
        this.phase = "idle";
        this.shot = null;
        this.group.visible = false;
        return;
      }
    }

    from.getWorldPosition(this.scratchFrom);

    // the tip follows a straight line from mouth to target, but the body of the
    // tongue sags/arcs so it reads as flesh instead of a stick
    const dir = this.scratchP.copy(to).sub(this.scratchFrom);
    const len = dir.length();
    const tip = this.scratchT
      .copy(this.scratchFrom)
      .addScaledVector(dir, reach);

    const sag = Math.min(14, len * 0.18) * (0.3 + 0.7 * reach);
    const side = Math.min(2.6, len * 0.05);

    // Both control points dip *below* the mouth→target line, so the tongue
    // leaves the mouth, sags under its own weight and whips back up to the
    // target — much livelier than a straight stick.
    const c1 = new THREE.Vector3()
      .copy(this.scratchFrom)
      .addScaledVector(dir, 0.3 * reach);
    c1.y -= sag;
    c1.x += side * 0.5;

    const c2 = new THREE.Vector3()
      .copy(this.scratchFrom)
      .addScaledVector(dir, 0.68 * reach);
    c2.y -= sag * 0.34;
    c2.x -= side * 0.35;

    // keep the mid-tongue proud of the frog's chest, or the first stretch of
    // the flight gets swallowed by the head box and reads as a skull-tongue
    c1.z = Math.max(c1.z, this.scratchFrom.z + 0.5);
    c2.z = Math.max(c2.z, this.scratchFrom.z + 0.25);

    const pts = this.curve.points;
    pts[0].copy(this.scratchFrom);
    pts[1].copy(c1);
    pts[2].copy(c2);
    pts[3].copy(tip);
    this.curve.updateArcLengths();

    const geo = sweepRibbon(
      this.curve,
      // wide and flat like a real frog tongue, tapering toward the tip
      (u) => THREE.MathUtils.lerp(1.75, 0.95, u) + Math.sin(u * Math.PI) * 0.38,
      (u) => THREE.MathUtils.lerp(0.62, 0.4, u)
    );
    this.ribbon.geometry.dispose();
    this.ribbon.geometry = geo;

    // the tip ball stretches a little while the tongue is flying
    const stretch = this.phase === "out" ? 1 + (1 - reach) * 0.5 : 1;
    this.tip.position.copy(tip);
    this.tip.scale.set(1.15 * stretch, 0.72, 0.95 * stretch);
  }

  dispose() {
    this.ribbon.geometry.dispose();
    this.ribbonMat.dispose();
    this.tipMat.dispose();
    (this.tip.geometry as THREE.BufferGeometry).dispose();
  }
}
