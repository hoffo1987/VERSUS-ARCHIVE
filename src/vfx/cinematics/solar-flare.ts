import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  dot,
  length,
  smoothstep,
  step,
  mx_noise_float,
  normalView,
  positionViewDirection,
  positionLocal,
  positionWorld,
  time,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB, TABLE } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import type { FxScope } from '../VFXManager';
import { reveal, settle, squash, slabPoint, mixHex } from '../choreo';

/**
 * BRILLAMENTO SOLARE — Superman (DC). ~2.58 s (+0.45 s director prelude).
 *
 * 0.00  The vault dims further and the camera snaps up from below, as if looking at the sky: a
 *       column of warm sunlight (bright leading edge, slow downward streaks, a hot inner core)
 *       falls from far above onto the pedestal, accelerating as it comes, to a sparkling chime.
 * 0.60  The sunbeam lands: the key light snaps to a narrow gold spot, a pool of sun burns on the
 *       travertine and spills onto the basalt, motes of dust glow and drift inside the shaft.
 * 0.62  The slab descends from high above INSIDE the beam (only the far wall of the shaft is drawn,
 *       so the light frames the hero instead of washing him out): calm, heroic, a long ease-out,
 *       slowly turning to face us with the glass tipped down towards the low camera (it mirrors the
 *       dark table, so the portrait reads all the way down); small sun-flares glint off the frame.
 *       THE CAPE: a real red cloth (lit, double-sided, simulated per frame) hangs from the back of
 *       the slab and streams straight up while he falls fast, rippling, rimmed by the sunlight; as
 *       he slows it sinks back into a slow heroic billow. The camera tilts back down with it.
 * 1.38  A breath: he hangs just above his rest point, cape floating behind him…
 * 1.58  …and plants it. TOUCH-DOWN (hit-stop, shake, short warm flash): a blue ring, then a red
 *       ring sweep the table top (masked to the table: the wave breaks on its back edge in a run of
 *       brass sparks) — every slab on it hops as the blue wave reaches it, dust and warm grit roll
 *       behind the front, an anamorphic gold flare streaks across the contact point, and the
 *       S-shield is branded in light on the disc: white-hot gold that cools to red. The blast
 *       blows the cape straight back, flapping hard.
 * 1.74  The sunbeam lingers, narrows and fades; embers rise around the card (behind it, never
 *       across the portrait). Gentle push-in to the hero framing (looking down on the glass).
 * 1.78  CAPE SNAP: a whip-crack travels from the shoulders to the hem (cloth crack, a flick of
 *       sun-dust off the tip), then the cape drops and furls out of sight behind the slab.
 * 1.96  Heat-vision wink: his eyes flare red, then two hairline beams fan out of the card and nick
 *       the front of the disc (tiny scorch, red glint, sizzle). Portrait clean from ~2.25; settle
 *       by 2.58.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette — sunlight gold, with Superman's blue & red reserved for the double shockwave */
const SUN = '#FFC65C';
const SUN_PALE = '#FFE7B0';
const SUN_HOT = '#FFF4DA';
const SUN_DEEP = '#E89A2C';
const BRASS_HOT = '#F2C77A';
const DUST = '#4A443C';
const DUST_DARK = '#2E2A25';
const EMBER = '#FF9A3C';

/* camera */
const LOOK_UP: CameraPose = { position: [0, 1.0, 4.4], target: [0, 2.1, -0.55], fov: 46 };
const FOLLOW: CameraPose = { position: [0, 2.45, 4.6], target: [0, 1.2, -0.55], fov: 40 };
const HERO: CameraPose = { position: [0, 2.55, 4.35], target: [0, 1.32, -0.55], fov: 38 };

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_BEAM_LAND = 0.6;
const T_ENTER = 0.62;
const T_FOLLOW = 0.72;
const T_HOVER = 1.38;
const T_DROP = 1.48;
const T_LAND = 1.58;
const T_RED = 1.7;
const T_FADE = 1.74;
const T_PUSH = 1.78;
const T_SNAP = 1.78;
const T_EYES = 2.04;
const T_SETTLE = 2.38;

/* the cape (slab-local): anchored across the back, below the top edge so the seam never peeks
   over it; ~ as long as the slab is tall, flaring wider than the slab at the hem */
const CAPE_ROWS = 26;
const CAPE_COLS = 12;
const CAPE_LEN = 1.7;
const CAPE_W0 = 0.56;
const CAPE_W1 = 1.5;
const CAPE_Y = 0.72;
const CAPE_Z = -(SLAB.D / 2 + 0.014);
const TAU = Math.PI * 2;

/* the double shockwave: expansion law shared by the rings, the dust and the table-slab jolts */
const BLUE_R = 9;
const BLUE_DUR = 0.85;
const RED_R = 10;
const RED_DUR = 1.0;
/** Seconds for a power2.out ring of radius R / duration D to reach distance d. */
const arrival = (d: number, R: number, D: number): number => D * (1 - Math.sqrt(Math.max(0, 1 - Math.min(0.98, d / R))));

/* the flat top of the table (the back edge is bevelled, the front one chamfered) */
const TOP_BACK_Z = TABLE.minZ + 0.12;
const TOP_FRONT_Z = TABLE.chamferZ;

/* Superman's portrait (slab-local). The data schema has no face metadata, so these follow the
   current superman.webp crop; the glint reads as a flare on the face even if it drifts a little. */
const EYES = [
  [-0.022, 0.19],
  [0.022, 0.19],
] as const;
const HEAT = '#FF3420';

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ── sunbeam shaft: open cylinder, dense through the middle, slow downward streaks.
   `reach` 0→1 drops the beam from the sky to the ground (bright leading edge).
   BackSide only: just the far wall is drawn, so the opaque slab occludes it — the hero is
   framed by the light instead of washed out by it. ──────────────────────────────────────── */
interface Shaft {
  mesh: THREE.Mesh;
  reach: FU;
  inten: FU;
  opac: FU;
}

function makeShaft(fx: FxScope, at: THREE.Vector3, o: { rTop: number; rBot: number; height: number; color: string; seed: number; streak: number }): Shaft {
  const reach = uniform(0);
  const inten = uniform(0);
  const opac = uniform(1);
  const col: CU = uniform(new THREE.Color(o.color));
  const mat = additiveMat(fx, THREE.BackSide);
  const v = uv().y; // 0 = ground, 1 = sky
  const edge = float(1).sub(reach);
  const front = smoothstep(edge.sub(0.015), edge.add(0.06), v);
  const head = smoothstep(0.08, 0.0, abs(v.sub(edge))).mul(step(0.001, reach)).mul(smoothstep(1.0, 0.9, reach));
  const top = smoothstep(1.0, 0.8, v);
  const ground = float(1).sub(v).pow(8.0);
  const f = abs(dot(normalView, positionViewDirection));
  const n = mx_noise_float(
    vec3(positionLocal.x.mul(o.streak), positionLocal.y.mul(0.24).add(time.mul(0.5)).add(o.seed), positionLocal.z.mul(o.streak)),
  );
  const streaks = smoothstep(-0.4, 0.6, n).mul(0.6).add(0.4);
  mat.colorNode = col
    .mul(inten)
    .mul(head.mul(2.2).add(1.0).add(ground.mul(0.8)))
    .add(vec3(1.0, 0.96, 0.86).mul(f.pow(7.0)).mul(inten).mul(0.3));
  mat.opacityNode = f.pow(1.5).mul(front).mul(top).mul(streaks).add(head.mul(f).mul(0.5)).mul(opac).min(1.0);
  const geo = new THREE.CylinderGeometry(o.rTop, o.rBot, o.height, 64, 1, true);
  geo.translate(0, o.height / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(at);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, reach, inten, opac };
}

/* ── sun pool: soft radial glow lying flat (pedestal disc, table spill) ───────────────────── */
interface Pool {
  mesh: THREE.Mesh;
  inten: FU;
}

function makePool(fx: FxScope, at: THREE.Vector3, radius: number, color: string, falloff: number): Pool {
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(color));
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(2.0);
  const fall = smoothstep(1.0, 0.0, r).pow(falloff);
  const core = smoothstep(0.5, 0.0, r);
  mat.colorNode = col.mul(inten).add(vec3(1.0, 0.95, 0.84).mul(core).mul(inten).mul(0.35));
  mat.opacityNode = fall;
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── anamorphic flare: a thin horizontal streak with a hot core, billboarded ──────────────── */
interface Flare {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeFlare(fx: FxScope, at: THREE.Vector3, color: string): Flare {
  const W = 7.5;
  const H = 0.32;
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(color));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const streak = float(1).sub(abs(p.x)).max(0.0).pow(2.4).mul(smoothstep(1.0, 0.0, abs(p.y)).pow(3.0));
  const core = smoothstep(0.9, 0.0, length(vec2(p.x.mul(W / H), p.y)));
  mat.colorNode = col.mul(inten).add(vec3(1.0, 0.97, 0.9).mul(core).mul(inten).mul(0.7));
  mat.opacityNode = streak.add(core).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.position.copy(at);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── table-wide shock ring: a crisp band of constant world width (thin at any radius) with a
   soft halo and a short wake — no full interior fill, so the table never floods with colour.
   Masked in world space to the flat top of the table: past the back edge there is only void,
   so the wave must stop there instead of drawing a floating horizon line behind the hero. ── */
interface Ring {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeRing(fx: FxScope, at: THREE.Vector3, radius: number, color: string): Ring {
  const prog = uniform(0);
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(color));
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(radius * 2);
  const front = prog.mul(radius);
  const d = abs(r.sub(front));
  const bandM = smoothstep(0.11, 0.0, d);
  const halo = smoothstep(0.55, 0.0, d).mul(0.22);
  const wake = smoothstep(front.sub(1.3), front, r).mul(step(r, front)).mul(0.1);
  const life = float(1).sub(prog).pow(1.2);
  const onTable = smoothstep(TABLE.maxX, TABLE.maxX - 0.2, abs(positionWorld.x))
    .mul(smoothstep(TOP_BACK_Z - 0.03, TOP_BACK_Z + 0.07, positionWorld.z))
    .mul(smoothstep(TOP_FRONT_Z + 0.03, TOP_FRONT_Z - 0.12, positionWorld.z));
  // the hot core is a pale tint of the ring's own colour (a warm white core would push blue to lavender)
  const coreTint = col.mul(0.4).add(0.6);
  mat.colorNode = col.mul(inten).add(coreTint.mul(bandM.pow(3.0)).mul(inten).mul(0.3));
  mat.opacityNode = bandM.add(halo).add(wake).mul(life).mul(step(r, radius)).mul(onTable).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, prog, inten };
}

/* ── the S-shield brand: a double pentagon outline with the S inside, lying on the disc ──── */
function shieldPts(s: number): THREE.Vector2[] {
  return [
    new THREE.Vector2(-0.46 * s, 0.4 * s),
    new THREE.Vector2(0.46 * s, 0.4 * s),
    new THREE.Vector2(0.66 * s, 0.16 * s),
    new THREE.Vector2(0, -0.52 * s),
    new THREE.Vector2(-0.66 * s, 0.16 * s),
  ];
}

function band(outer: number, inner: number): THREE.Shape {
  const shape = new THREE.Shape(shieldPts(outer));
  shape.holes.push(new THREE.Path(shieldPts(inner).reverse()));
  return shape;
}

/** The S as a thick ribbon swept along its centre line (shape space, same frame as the pentagon). */
function sGlyph(width: number): THREE.BufferGeometry {
  const path = new THREE.Path();
  path.moveTo(0.34, 0.215);
  path.lineTo(-0.13, 0.215);
  path.bezierCurveTo(-0.37, 0.215, -0.37, 0.03, -0.13, 0.03);
  path.lineTo(0.05, 0.03);
  path.bezierCurveTo(0.25, 0.03, 0.23, -0.155, 0.03, -0.155);
  path.lineTo(-0.15, -0.155);
  const pts = path.getSpacedPoints(96);
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const hw = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const p = pts[i]!;
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    pos.push(p.x - ty * hw, p.y + tx * hw, 0, p.x + ty * hw, p.y - tx * hw, 0);
    nrm.push(0, 0, 1, 0, 0, 1);
    if (i < pts.length - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  return geo;
}

function makeShield(fx: FxScope, at: THREE.Vector3): ReturnType<FxScope['glowMaterial']> & { mesh: THREE.Mesh } {
  const glow = fx.glowMaterial({ color: SUN_HOT, intensity: 0, opacity: 1 });
  const geo = new THREE.ShapeGeometry([band(1.0, 0.9), band(0.8, 0.76)]);
  const mesh = new THREE.Mesh(geo, glow.material);
  mesh.rotation.x = -Math.PI / 2; // shape +y → world −z: the point faces the camera, the S reads upright
  mesh.position.copy(at);
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  const s = new THREE.Mesh(sGlyph(0.078), glow.material);
  s.renderOrder = 18;
  s.frustumCulled = false;
  mesh.add(s); // disposed with its parent (fx.add / fx.remove traverse children)
  fx.add(mesh);
  return { ...glow, mesh };
}

/* ── the cape: a lit, double-sided cloth strip rebuilt on the CPU every frame (377 verts, no
   allocations). Its spine is integrated row by row from a heading (0 = hanging down, π/2 =
   streaming straight back, π = straight up; world-relative, so it streams up even while the slab
   is tipped), plus a travelling flutter wave, cross ripples, edge curl and a whip pulse (`whip`
   at `whipPos` along the length) for the crack. Headings are clamped in slab space so the cloth
   never folds through the slab. ──────────────────────────────────────────────────────────── */
interface CapeState {
  heading: number;
  bend: number;
  flutter: number;
  waves: number;
  freq: number;
  ripple: number;
  whip: number;
  whipPos: number;
  len: number;
  flare: number;
  curl: number;
}

interface Cape {
  mesh: THREE.Mesh;
  s: CapeState;
  em: FU;
  rim: FU;
  update: (dt: number) => void;
  /** World position of the centre of the hem. */
  hem: (out: THREE.Vector3) => THREE.Vector3;
}

function makeCape(fx: FxScope, slab: Slab, color: string): Cape {
  const C = CAPE_COLS + 1;
  const geo = new THREE.PlaneGeometry(1, 1, CAPE_COLS, CAPE_ROWS); // row 0 = shoulders (uv.y 1)
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  posAttr.setUsage(THREE.DynamicDrawUsage);
  nrmAttr.setUsage(THREE.DynamicDrawUsage);
  const P = posAttr.array as Float32Array;
  const N = nrmAttr.array as Float32Array;

  const col: CU = uniform(new THREE.Color(color));
  const sun: CU = uniform(new THREE.Color(SUN_PALE));
  const em = uniform(0.3);
  const rim = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }));
  // a faint weave, and the shoulders sitting in the slab's shadow
  const weave = mx_noise_float(vec3(uv().x.mul(9.0), uv().y.mul(3.0), 0.0)).mul(0.08).add(0.92);
  const shoulder = smoothstep(1.0, 0.86, uv().y).mul(0.35).add(0.65);
  mat.colorNode = col.mul(weave).mul(shoulder);
  // sunlight catching the folds edge-on
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  mat.emissiveNode = col.mul(em).add(sun.mul(fres).mul(rim));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const s: CapeState = {
    heading: 2.85,
    bend: -0.15,
    flutter: 0.2,
    waves: 1.7,
    freq: 17,
    ripple: 0.05,
    whip: 0,
    whipPos: -0.3,
    len: 1,
    flare: 1,
    curl: 0.1,
  };
  let phase = 0;

  const update = (dt: number): void => {
    phase += dt * s.freq;
    const tilt = slab.group.rotation.x;
    const step = (CAPE_LEN * s.len) / CAPE_ROWS;
    let y = CAPE_Y;
    let z = CAPE_Z;
    for (let i = 0; i <= CAPE_ROWS; i++) {
      const t = i / CAPE_ROWS;
      const sp = (t - s.whipPos) * 5.5;
      const ph = Math.min(
        2.95,
        Math.max(0.05, s.heading - tilt + s.bend * t + s.flutter * t * Math.sin(t * s.waves * TAU - phase) + s.whip * Math.exp(-sp * sp)),
      );
      const dy = -Math.cos(ph);
      const dz = -Math.sin(ph);
      // normal of the outer face, rotating with the cloth: (sin φ, −cos φ)
      const ny = -dz;
      const nz = dy;
      const half = 0.5 * (CAPE_W0 + (CAPE_W1 - CAPE_W0) * t * s.flare);
      const tw = Math.pow(t, 1.25);
      for (let j = 0; j <= CAPE_COLS; j++) {
        const u = (j / CAPE_COLS) * 2 - 1;
        // cross ripples, and the edges curling inwards (it wraps the shoulders, gains volume)
        const off = s.ripple * tw * Math.sin(u * 2.7 + t * 6.0 - phase * 1.3) - s.curl * u * u * t;
        const k = (i * C + j) * 3;
        P[k] = u * half;
        P[k + 1] = y + ny * off;
        P[k + 2] = z + nz * off;
      }
      y += dy * step;
      z += dz * step;
    }
    // grid normals (central differences; T × U matches the plane's front winding)
    for (let i = 0; i <= CAPE_ROWS; i++) {
      const i0 = (i > 0 ? i - 1 : i) * C;
      const i1 = (i < CAPE_ROWS ? i + 1 : i) * C;
      const r = i * C;
      for (let j = 0; j <= CAPE_COLS; j++) {
        const a0 = (i0 + j) * 3;
        const a1 = (i1 + j) * 3;
        const b0 = (r + (j > 0 ? j - 1 : j)) * 3;
        const b1 = (r + (j < CAPE_COLS ? j + 1 : j)) * 3;
        const tx = P[a1]! - P[a0]!;
        const ty = P[a1 + 1]! - P[a0 + 1]!;
        const tz = P[a1 + 2]! - P[a0 + 2]!;
        const ux = P[b1]! - P[b0]!;
        const uy = P[b1 + 1]! - P[b0 + 1]!;
        const uz = P[b1 + 2]! - P[b0 + 2]!;
        const nx = ty * uz - tz * uy;
        const nyy = tz * ux - tx * uz;
        const nzz = tx * uy - ty * ux;
        const l = Math.sqrt(nx * nx + nyy * nyy + nzz * nzz) || 1;
        const k = (r + j) * 3;
        N[k] = nx / l;
        N[k + 1] = nyy / l;
        N[k + 2] = nzz / l;
      }
    }
    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  };
  update(0);

  const hem = (out: THREE.Vector3): THREE.Vector3 => {
    const k = (CAPE_ROWS * C + CAPE_COLS / 2) * 3;
    mesh.updateWorldMatrix(true, false);
    return mesh.localToWorld(out.set(P[k]!, P[k + 1]!, P[k + 2]!));
  };

  return { mesh, s, em, rim, update, hem };
}

const solarFlare: CinematicDef = {
  id: 'solar-flare',
  title: 'BRILLAMENTO SOLARE',
  subtitle: "Superman — l'alba arriva dall'alto",
  owner: 'superman',
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character } = ctx;
    // cobalt and crimson, lifted towards a neutral cool white / warm red (never periwinkle)
    const BLUE = mixHex(colors.primary, '#E6EEFF', 0.12);
    const RED = mixHex(colors.secondary, '#FF5A4A', 0.15);
    const ground = ctx.pedestalTop.clone();
    const core = rest.position.clone();
    const expo0 = ctx.vfx.baseline.post['exposure'] ?? 1;

    /* everything custom is built up front (invisible) so its pipeline compiles during the
       director's prelude; the big planes are then hidden until needed and removed once spent */
    const shaft = makeShaft(fx, ground, { rTop: 1.0, rBot: 0.9, height: 7, color: SUN, seed: 0, streak: 3.2 });
    const shaftCore = makeShaft(fx, ground, { rTop: 0.42, rBot: 0.36, height: 7, color: SUN_PALE, seed: 7.3, streak: 6 });
    const pool = makePool(fx, new THREE.Vector3(ground.x, ground.y + 0.012, ground.z), 0.95, SUN, 1.4);
    const spill = makePool(fx, new THREE.Vector3(ground.x, 0.05, ground.z + 0.1), 3.4, SUN_DEEP, 2.4);
    // anamorphic flare at the point of contact (slab foot / sun pool), not across the portrait
    const flare = makeFlare(fx, new THREE.Vector3(core.x, 0.6, core.z + 0.45), SUN);
    const shield = makeShield(fx, new THREE.Vector3(ground.x, ground.y + 0.014, ground.z + 0.04));
    shield.mesh.scale.setScalar(0.92);
    const blueRing = makeRing(fx, new THREE.Vector3(ground.x, 0.07, ground.z), BLUE_R, BLUE);
    const redRing = makeRing(fx, new THREE.Vector3(ground.x, 0.075, ground.z), RED_R, RED);
    const flareStop = fx.onUpdate(() => flare.mesh.quaternion.copy(fx.camera.quaternion));
    // the cape is parked far below the vault during the prelude (drawn, so its pipeline compiles,
    // but never seen), then pinned to the slab body as he enters
    const CAPE = mixHex(colors.secondary, '#A30D1C', 0.3);
    const cape = makeCape(fx, slab, CAPE);
    const cs = cape.s;
    fx.add(cape.mesh).position.set(0, -40, 0);
    const capeStop = fx.onUpdate((dt) => cape.update(dt));
    tl.call(
      () => {
        blueRing.mesh.visible = false;
        redRing.mesh.visible = false;
        flare.mesh.visible = false;
        shield.mesh.visible = false;
        pool.mesh.visible = false;
        spill.mesh.visible = false;
      },
      [],
      0.02,
    );

    const tmp = new THREE.Vector3();
    let followStop: (() => void) | null = null;
    let motesStop: (() => void) | null = null;

    /* dust + warm grit rolling just behind the blue front — only where the table top is */
    const waveDust = (r: number): void => {
      const n = Math.round(r * 9);
      for (let i = 0; i < n; i++) {
        const a = ((i + Math.random() * 0.6) / n) * Math.PI * 2;
        const cx = Math.cos(a);
        const sz = Math.sin(a);
        const x = ground.x + cx * r;
        const z = ground.z + sz * r;
        if (z < TOP_BACK_Z + 0.1 || z > TOP_FRONT_Z - 0.1 || Math.abs(x) > TABLE.maxX - 0.2) continue;
        fx.burst({
          count: 1,
          at: [x, 0.05, z],
          spread: 0.07,
          velocity: { dir: [cx, 0.7, sz], cone: 0.5, speed: [0.5, 1.4] },
          life: [0.35, 0.6],
          size: [0.02, 0.04],
          color: [SUN_DEEP, SUN, BRASS_HOT],
          drag: 2,
          gravity: 1.2,
          shape: 'dot',
          intensity: 1.8,
        });
        if (i % 2 === 0)
          fx.burst({
            count: 1,
            at: [x, 0.1, z],
            spread: 0.08,
            velocity: { dir: [cx, 0.35, sz], cone: 0.4, speed: [0.4, 1.1] },
            life: [0.5, 0.9],
            size: [0.16, 0.3],
            endScale: 2.2,
            color: [DUST, DUST_DARK],
            drag: 2.4,
            gravity: -0.15,
            shape: 'smoke',
            spin: [-1, 1],
            blend: 'alpha',
            intensity: 0.85,
          });
      }
    };

    /* the front breaks on the back edge of the table: brass sparks at both crossing points */
    const edgeBreak = (x: number): void => {
      for (const sx of [-1, 1]) {
        const at: [number, number, number] = [ground.x + sx * x, 0.03, TOP_BACK_Z];
        fx.burst({ count: 1, at, life: 0.14, size: 0.16, endScale: 1.6, color: BLUE, shape: 'dot', intensity: 2.4 });
        fx.burst({
          count: 8,
          at,
          spread: [0.16, 0.01, 0.02],
          velocity: { dir: [sx * 0.45, 1, -0.6], cone: 0.55, speed: [1.4, 3.2] },
          life: [0.3, 0.55],
          size: [0.022, 0.045],
          color: [BRASS_HOT, SUN_HOT, BLUE],
          drag: 1.5,
          gravity: 6,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.7,
          intensity: 3.2,
        });
      }
    };

    /* ── 0.00 · the sky opens ─────────────────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(LOOK_UP, { duration: 0.45, ease: 'power2.out' });
      fx.sfx('mythic_star', { volume: 0.6, rate: 0.85 });
      fx.post('exposure', expo0 * 0.72, 0.3);
      fx.key({ color: SUN, intensity: 0.25, angle: 0.18, duration: 0.3 });
    }, [], 0);
    tl.set(shaft.inten, { value: 0.9 }, 0);
    tl.set(shaftCore.inten, { value: 1.4 }, 0);
    // accelerating fall from just above the top of the frame: the bright head crosses it for ~0.3 s
    tl.fromTo(shaft.reach, { value: 0.22 }, { value: 1, duration: T_BEAM_LAND, ease: 'power1.in', immediateRender: false }, 0);
    tl.fromTo(shaftCore.reach, { value: 0.2 }, { value: 1, duration: T_BEAM_LAND - 0.03, ease: 'power1.in', immediateRender: false }, 0.03);

    /* ── 0.60 · the sunbeam lands ─────────────────────────────────────────── */
    tl.call(() => {
      pool.mesh.visible = true;
      spill.mesh.visible = true;
      fx.post('exposure', expo0 * 1.02, 0.25);
      fx.key({ color: SUN, intensity: 1.6, angle: 0.19, duration: 0.18 });
      fx.pedestalGlow(SUN, 4, 0.2);
      fx.haze(SUN, 0.55, 1.8);
      fx.burst({
        count: 34,
        at: [ground.x, ground.y + 0.05, ground.z],
        ring: { radius: [0.3, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.6, 2.2] },
        life: [0.5, 0.9],
        size: [0.02, 0.045],
        color: [SUN_HOT, SUN, SUN_PALE],
        drag: 1.6,
        gravity: -0.3,
        shape: 'spark',
        stretch: 0.04,
        hot: 0.6,
        intensity: 2.6,
      });
      motesStop = fx.stream({
        rate: 75,
        count: 0,
        at: [ground.x, 2.6, ground.z],
        spread: [0.85, 2.2, 0.85],
        velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.04, 0.18] },
        life: [0.7, 1.2],
        size: [0.015, 0.035],
        color: [SUN_PALE, SUN_HOT, SUN],
        drag: 0.4,
        shape: 'dot',
        intensity: [1.6, 3],
      });
    }, [], T_BEAM_LAND);
    tl.fromTo(pool.inten, { value: 0 }, { value: 1.6, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_BEAM_LAND);
    tl.to(pool.inten, { value: 0.7, duration: 0.5, ease: 'sine.out' }, T_BEAM_LAND + 0.12);
    tl.fromTo(spill.inten, { value: 0 }, { value: 0.3, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_BEAM_LAND);

    /* ── 0.62 · the descent ───────────────────────────────────────────────── */
    reveal(ctx, tl, T_ENTER);
    const hoverY = rest.position.y + 0.3;
    tl.fromTo(
      slab.group.position,
      { x: rest.position.x, y: rest.position.y + 4.5, z: rest.position.z - 0.35 },
      { x: rest.position.x, y: hoverY, z: rest.position.z, duration: T_HOVER - T_ENTER, ease: 'power2.out', immediateRender: false },
      T_ENTER,
    );
    tl.fromTo(
      slab.group.rotation,
      { y: rest.rotation.y - 0.4, z: rest.rotation.z + 0.04 },
      { y: rest.rotation.y, z: rest.rotation.z, duration: T_HOVER - T_ENTER + 0.05, ease: 'power2.out', immediateRender: false },
      T_ENTER,
    );
    // the glass stays tipped down towards the (low) camera, so it mirrors the dark table rather than
    // the bright room: the portrait reads all the way down. It levels out only as he plants it.
    tl.fromTo(
      slab.group.rotation,
      { x: rest.rotation.x + 0.55 },
      { x: rest.rotation.x + 0.1, duration: T_HOVER - T_ENTER, ease: 'power1.out', immediateRender: false },
      T_ENTER,
    );
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.6 });
      // soft sun-bounce on the glass (kept far enough from it not to blow the portrait out)
      const l = fx.light(slab.group.position, { color: SUN_PALE, intensity: 2.5, attack: 0.3, duration: 1.15, distance: 5 });
      followStop = fx.onUpdate(() => {
        const p = slab.group.position;
        l.position.set(p.x, p.y + 0.9, p.z + 1.5);
      });
    }, [], T_ENTER);
    tl.call(() => void fx.cameraTo(FOLLOW, { duration: 0.82, ease: 'sine.inOut' }), [], T_FOLLOW);
    // small sun-flares glinting off the frame on the way down
    for (const [t, x, y] of [
      [T_ENTER + 0.24, 0.5, 0.8],
      [T_ENTER + 0.44, -0.5, 0.55],
      [T_ENTER + 0.64, 0.48, -0.78],
    ] as const) {
      tl.call(() => {
        const at = slabPoint(ctx, x, y, 0.08, tmp);
        fx.burst({ count: 1, at, life: 0.32, size: 0.34, endScale: 0.15, color: SUN_HOT, shape: 'star', spin: 2, intensity: 4 });
        fx.burst({
          count: 6,
          at,
          spread: 0.04,
          velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.3, 0.9] },
          life: [0.4, 0.7],
          size: [0.015, 0.03],
          color: [SUN_PALE, SUN],
          gravity: 1.2,
          shape: 'dot',
          intensity: 2.4,
        });
      }, [], t);
    }

    /* the cape streams straight up while he falls fast, sun on its folds (held high above the top
       edge until ~1.25 so it reads from the low camera), then sinks back into a slow billow as he
       decelerates */
    tl.call(() => {
      fx.add(cape.mesh, slab.body);
      cape.mesh.position.set(0, 0, 0);
    }, [], T_ENTER);
    tl.to(cape.rim, { value: 0.9, duration: 0.3, ease: 'power2.out' }, T_ENTER);
    const T_BILLOW = 1.25;
    tl.to(cs, { heading: 2.72, bend: -0.18, flutter: 0.26, waves: 1.4, freq: 13, ripple: 0.06, duration: T_BILLOW - T_ENTER, ease: 'sine.inOut' }, T_ENTER);
    tl.to(cs, { heading: 2.0, bend: -0.5, flutter: 0.3, waves: 1.15, freq: 7, ripple: 0.065, duration: T_DROP - T_BILLOW, ease: 'sine.inOut' }, T_BILLOW);
    tl.call(() => fx.sfx('mythic_wings', { volume: 0.22, rate: 0.8 }), [], T_HOVER - 0.1);

    /* ── 1.38 · a breath — then he plants it ──────────────────────────────── */
    tl.to(cs, { heading: 2.3, bend: -0.3, freq: 12, duration: T_LAND - T_DROP, ease: 'power2.in' }, T_DROP);
    tl.to(slab.group.position, { y: hoverY + 0.03, duration: T_DROP - T_HOVER, ease: 'sine.inOut' }, T_HOVER);
    tl.call(() => followStop?.(), [], T_DROP);
    tl.to(slab.group.position, { y: rest.position.y, duration: T_LAND - T_DROP, ease: 'power2.in' }, T_DROP);
    tl.to(slab.group.rotation, { x: rest.rotation.x, duration: T_LAND - T_DROP, ease: 'power2.in' }, T_DROP);

    /* ── 1.58 · TOUCH-DOWN ────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_explosion', { volume: 1 });
      fx.hitStop(0.08, 0.05);
      fx.shake(0.45);
      fx.fov(5);
      fx.flash(SUN_HOT, 0.075, 0.1);
      fx.post('saturation', 1.1, 0.2);
      fx.haze(SUN_HOT, 0.16, 1.0);
      fx.pedestalKick(10, 1.0);
      fx.key({ intensity: 1.7, duration: 0.06 });
      // off-axis and high enough to spread softly: lights the disc and the basalt, while its glint on
      // the clearcoat lands beside the slab instead of on the portrait
      fx.light([core.x - 1.4, 1.15, core.z + 1.6], { color: SUN_HOT, intensity: 3, duration: 0.5, distance: 6 });
      ctx.slab.pulse(2.4, 0.6);
      flare.mesh.visible = true;
      shield.mesh.visible = true;
      // hot ring on the disc, then the blue wave across the table
      fx.shockwave([ground.x, ground.y + 0.02, ground.z], { color: SUN_HOT, radius: 1.5, duration: 0.3, thickness: 0.1, intensity: 4 });
      // (ring progress runs on real time, like the jolts and the wave timeline below, so the
      //  hit-stop keeps them all in sync)
      blueRing.mesh.visible = true;
      blueRing.inten.value = 3.0;
      fx.tween(blueRing.prog, { value: 1, duration: BLUE_DUR, ease: 'power2.out', onComplete: () => fx.remove(blueRing.mesh) });
      // the slabs already on the table hop as the wave reaches them
      for (const s of ctx.tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - ground.x, p.z - ground.z);
        if (d > BLUE_R) continue;
        fx.jolt(s.group, { height: 0.06 + 0.07 * (1 - d / BLUE_R), tilt: 0.05, duration: 0.5, delay: arrival(d, BLUE_R, BLUE_DUR) });
      }
      const wave = fx.timeline();
      for (const r of [1.65, 2.25, 2.9, 3.6, 4.5, 5.6]) wave.call(waveDust, [r], arrival(r, BLUE_R, BLUE_DUR) + 0.02);
      const dEdge = ground.z - TOP_BACK_Z;
      for (const r of [3.0, 3.3, 3.7, 4.2, 4.9, 5.8, 6.9]) {
        const x = Math.sqrt(Math.max(0, r * r - dEdge * dEdge));
        wave.call(edgeBreak, [x], arrival(r, BLUE_R, BLUE_DUR));
      }
      // dust rolls off the pedestal, sparks spray from the rim
      fx.burst({
        count: 46,
        at: [ground.x, 0.1, ground.z],
        ring: { radius: [1.3, 1.45] },
        velocity: { radial: [1.8, 4.2], dir: [0, 1, 0], cone: 0.25, speed: [0.1, 0.5] },
        life: [0.6, 1.05],
        size: [0.22, 0.46],
        endScale: 2.4,
        color: [DUST, DUST_DARK, DUST],
        drag: 2.6,
        gravity: -0.15,
        shape: 'smoke',
        spin: [-1, 1],
        blend: 'alpha',
        intensity: 0.85,
      });
      fx.burst({
        count: 60,
        at: [ground.x, ground.y + 0.04, ground.z],
        ring: { radius: [0.85, 0.95] },
        velocity: { radial: [2, 5], dir: [0, 1, 0], cone: 0.5, speed: [1.5, 3.5] },
        life: [0.3, 0.6],
        size: [0.025, 0.05],
        color: [SUN_HOT, SUN, BLUE, RED],
        drag: 2.2,
        gravity: 5,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3.2,
      });
    }, [], T_LAND);
    squash(ctx, tl, T_LAND, 0.07, 0.36);
    tl.to(slab.body.position, { y: -0.06, duration: 0.06, ease: 'power2.out' }, T_LAND);
    tl.to(slab.body.position, { y: 0, duration: 0.42, ease: 'elastic.out(1, 0.5)' }, T_LAND + 0.06);
    // the blast blows the cape straight back, flapping hard
    tl.to(cs, { heading: 1.62, bend: -0.12, flutter: 0.26, waves: 1.9, freq: 26, ripple: 0.09, duration: 0.12, ease: 'power3.out' }, T_LAND);
    tl.to(cape.rim, { value: 1.3, duration: 0.05 }, T_LAND);
    tl.to(cape.rim, { value: 0.55, duration: 0.3, ease: 'power2.out' }, T_LAND + 0.05);
    // anamorphic sun-flare
    tl.fromTo(flare.mesh.scale, { x: 0.25 }, { x: 1, duration: 0.18, ease: 'expo.out', immediateRender: false }, T_LAND);
    tl.fromTo(flare.inten, { value: 3 }, { value: 0, duration: 0.42, ease: 'power2.in', immediateRender: false }, T_LAND);
    tl.call(() => {
      flareStop();
      fx.remove(flare.mesh);
    }, [], T_LAND + 0.44);
    // the S-shield branded on the pedestal: white-hot gold that cools to red
    tl.set(shield.intensity, { value: 4.5 }, T_LAND);
    tl.to(shield.color.value, { r: 1, g: 0.78, b: 0.36, duration: 0.25, ease: 'none' }, T_LAND + 0.04);
    tl.to(shield.color.value, { r: 0.82, g: 0.07, b: 0.18, duration: 0.45, ease: 'sine.inOut' }, T_LAND + 0.29);
    tl.to(shield.intensity, { value: 2, duration: 0.7, ease: 'power1.out' }, T_LAND + 0.04);
    tl.to(shield.opacity, { value: 0, duration: 0.35, ease: 'power2.in' }, T_LAND + 0.45);
    tl.call(() => fx.remove(shield.mesh), [], T_LAND + 0.82);
    // the sunbeam answers the impact — briefly, and without flaring the core behind the placard:
    // the core narrows instead of brightening, so the bloom halo above the slab drops quickly
    tl.to(shaft.inten, { value: 1.3, duration: 0.05 }, T_LAND);
    tl.to(shaftCore.inten, { value: 1.5, duration: 0.05 }, T_LAND);
    tl.to(shaftCore.mesh.scale, { x: 0.62, z: 0.62, duration: 0.3, ease: 'power2.out' }, T_LAND);
    tl.to(pool.inten, { value: 1.8, duration: 0.05 }, T_LAND);
    tl.to(pool.inten, { value: 0.8, duration: 0.4, ease: 'power2.out' }, T_LAND + 0.06);
    tl.call(() => fx.post('exposure', expo0 * 0.97, 0.4), [], T_LAND + 0.08);

    /* ── 1.70 · the red wave ──────────────────────────────────────────────── */
    tl.call(() => {
      redRing.mesh.visible = true;
      redRing.inten.value = 3.6;
      fx.tween(redRing.prog, { value: 1, duration: RED_DUR, ease: 'power2.out', onComplete: () => fx.remove(redRing.mesh) });
      fx.shake(0.15);
    }, [], T_RED);

    /* ── 1.74 · the sunbeam lingers, narrows and fades ────────────────────── */
    // the pale core (the bloom source right above the placard) bows out first; the gold shaft lingers
    tl.to(shaft.inten, { value: 0.75, duration: 0.25, ease: 'power2.out' }, T_LAND + 0.06);
    tl.to(shaftCore.inten, { value: 0.55, duration: 0.2, ease: 'power2.out' }, T_LAND + 0.06);
    tl.to(shaft.mesh.scale, { x: 0.5, z: 0.5, duration: 0.65, ease: 'power2.in' }, T_FADE);
    tl.to(shaftCore.mesh.scale, { x: 0.3, z: 0.3, duration: 0.5, ease: 'power2.in' }, T_LAND + 0.3);
    tl.to(shaftCore.opac, { value: 0, duration: 0.5, ease: 'power1.in' }, T_LAND + 0.12);
    tl.to(shaft.opac, { value: 0, duration: 0.6, ease: 'power2.in' }, T_FADE);
    tl.to([pool.inten, spill.inten], { value: 0, duration: 0.55, ease: 'power2.in' }, T_FADE + 0.05);
    tl.call(() => {
      for (const m of [shaft.mesh, shaftCore.mesh, pool.mesh, spill.mesh]) fx.remove(m);
    }, [], T_FADE + 0.62);
    tl.call(() => {
      fx.key({ color: mixHex(SUN, '#FFE9CF', 0.5), intensity: 0.95, angle: 0.24, duration: 0.6 });
      // embers rise around the card — from behind it, so they frame the slab instead of drifting
      // across the portrait in the closing frames
      fx.stream({
        rate: 40,
        duration: 0.4,
        count: 0,
        at: [ground.x, 0.5, ground.z - 0.28],
        spread: [0.85, 0.2, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.4, 1.0] },
        life: [0.6, 0.95],
        size: [0.02, 0.04],
        color: [EMBER, SUN, SUN_PALE],
        gravity: -0.5,
        drag: 0.8,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_FADE);
    tl.call(() => void fx.cameraTo(HERO, { duration: 0.8, ease: 'power2.out' }), [], T_PUSH);
    // the blast clears the dust out of the air (the motes already afloat drift out of their life)
    tl.call(() => motesStop?.(), [], T_LAND + 0.1);

    /* ── 1.78 · CAPE SNAP: a whip-crack runs shoulders → hem, then it drops and furls away ── */
    tl.set(cs, { whipPos: -0.2, whip: 0.95 }, T_SNAP);
    tl.to(cs, { whipPos: 1.25, duration: 0.2, ease: 'power1.in' }, T_SNAP);
    tl.to(cs, { whip: 0, duration: 0.1, ease: 'power1.in' }, T_SNAP + 0.14);
    tl.call(() => fx.sfx('mythic_wings', { volume: 0.55, rate: 1.3 }), [], T_SNAP + 0.08);
    tl.call(() => {
      // the crack at the tip flicks a puff of sun-dust off the hem
      const at = cape.hem(tmp);
      fx.burst({ count: 1, at, life: 0.12, size: 0.24, endScale: 1.8, color: SUN_PALE, shape: 'dot', intensity: 2 });
      fx.burst({
        count: 9,
        at,
        spread: 0.06,
        velocity: { dir: [0, 0.5, -1], cone: 0.8, speed: [0.8, 2.0] },
        life: [0.25, 0.45],
        size: [0.012, 0.024],
        color: [SUN_PALE, SUN, CAPE],
        drag: 2,
        gravity: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 0.5,
        intensity: 2.4,
      });
    }, [], T_SNAP + 0.17);
    // it drops and furls behind the slab (narrower than the slab once furled: fully hidden)
    tl.to(
      cs,
      { heading: 0.3, bend: 0, len: 0.3, flare: 0.08, curl: 0.02, flutter: 0.05, ripple: 0.012, freq: 4, duration: 0.3, ease: 'power2.inOut' },
      T_SNAP + 0.1,
    );
    tl.to(cape.rim, { value: 0, duration: 0.25, ease: 'power2.in' }, T_SNAP + 0.1);
    tl.to(cape.em, { value: 0.1, duration: 0.25, ease: 'power2.in' }, T_SNAP + 0.1);
    tl.call(() => {
      capeStop();
      fx.remove(cape.mesh);
    }, [], T_SNAP + 0.42);

    /* ── 1.96 · heat-vision wink: his eyes flare red first… (short-lived: the face is clean by
       ~2.25, inside the final readable window) ─────────────────────────────── */
    tl.call(() => {
      // additive red barely shows on a bright portrait: the glint has to bloom to read
      const mid = slabPoint(ctx, 0, EYES[0][1], 0.11, tmp);
      fx.burst({ count: 1, at: mid, life: 0.3, size: 0.22, endScale: 0.3, color: HEAT, shape: 'star', spin: 1.2, intensity: 4 });
      fx.burst({ count: 1, at: mid, life: 0.3, size: 0.16, endScale: 0.7, color: HEAT, shape: 'dot', intensity: 1.8 });
      for (const [x, y] of EYES) {
        const eye = slabPoint(ctx, x, y, 0.1, tmp);
        // the eyes themselves turn solid red (alpha), the additive flare blooms around them
        fx.burst({ count: 1, at: eye, life: 0.3, size: 0.036, endScale: 0.8, color: '#E4140A', shape: 'dot', blend: 'alpha', intensity: 1 });
        fx.burst({ count: 1, at: eye, life: 0.27, size: 0.03, endScale: 0.6, color: '#FF9A80', shape: 'dot', intensity: 4 });
      }
    }, [], T_EYES - 0.08);

    /* ── 2.04 · …then two hairline beams fan out of the card and nick the front of the disc ── */
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.22, rate: 1.5 });
      // the scorch throws a brief red glint across the disc
      fx.light([ground.x, ground.y + 0.25, ground.z + 0.85], { color: HEAT, intensity: 1.6, duration: 0.3, distance: 1.6, delay: 0.03 });
      for (const [x, y] of EYES) {
        const eye = slabPoint(ctx, x, y, 0.09, tmp).clone();
        const hit = new THREE.Vector3(ground.x + Math.sign(x) * 0.3, ground.y + 0.012, ground.z + 0.74);
        fx.beam(eye, hit, { color: HEAT, width: 0.011, duration: 0.17, intensity: 5, attack: 0.03 });
        fx.crack(hit, { color: '#FF5A1F', radius: 0.12, duration: 0.55, intensity: 4, scale: 5, delay: 0.04 });
        fx.burst({
          count: 10,
          at: hit,
          spread: 0.02,
          velocity: { dir: [0, 1, 0.3], cone: 0.7, speed: [0.6, 1.8] },
          life: [0.2, 0.4],
          size: [0.012, 0.025],
          color: [HEAT, '#FFB070'],
          gravity: 4,
          shape: 'spark',
          stretch: 0.04,
          hot: 1,
          intensity: 3,
          delay: 0.04,
        });
        fx.burst({
          count: 2,
          at: hit,
          velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.2, 0.4] },
          life: [0.5, 0.7],
          size: [0.06, 0.1],
          endScale: 2.5,
          color: [DUST, DUST_DARK],
          gravity: -0.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.6,
          delay: 0.08,
        });
      }
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default solarFlare;
