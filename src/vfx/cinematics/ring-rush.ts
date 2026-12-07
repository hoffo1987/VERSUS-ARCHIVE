import * as THREE from 'three/webgpu';
import { float, vec3, uv, uniform, abs, dot, length, smoothstep, step, atan, fract, mix, normalView, positionViewDirection } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { BurstOptions } from '../particles';
import { reveal, settle, slabPoint, mixHex } from '../choreo';

/**
 * CORSA AGLI ANELLI — Sonic the Hedgehog. 2.62 s timeline (+0.45 s director prelude, + ~0.08 s hit-stop).
 *
 * A whole Green Hill "act" played on the Monolith Table, in one breath:
 * 0.00  The camera whips out to a low 3/4 course shot. The course assembles itself: a faint dashed racing
 *       line draws across the front lane, around a vertical LOOP-DE-LOOP in front of the pedestal and up to a
 *       red SPRING; 14 spinning gold rings pop in along it (shimmer), and a GIANT RING (the special-stage ring)
 *       spins above the pedestal: the finish line.
 * 0.10  Pop! A blue spin-ball materialises on the left end of the front lane and SPIN-DASHES in place: rev
 *       whine, quills smearing into a circular-saw blur, travertine dust blasted backwards.
 * 0.40  RELEASE. Shockwave puff, whoosh — it tears along the front lane (the racing line lights up behind it,
 *       placed slabs hop as it blows past), collecting every ring: each one pops into a four-point sparkle and
 *       a "ching" whose pitch climbs a semitone per ring, alternating left/right like the Mega Drive did.
 * 0.76  LOOP-DE-LOOP around the pedestal (a little corkscrew, slower at the top), five more rings, Dutch tilt.
 * 1.22  Hop off the loop, one ring in mid-air, and down onto the spring: it squashes (1.37)...
 * 1.45  BOING. The spring fires it skywards, it arcs over the giant ring collecting the last three rings, while
 *       the camera cranes in to the pedestal close-up and the giant ring turns to face it, glowing hotter.
 * 1.89  It dives back through the GIANT RING — warp flash — and UNCURLS: blue burst (quill shards, shockwaves,
 *       light, hit-stop, the whole table hops), the giant ring collapses into gold sparkles and the slab
 *       unrolls out of the ball in a fast flip, overshooting towards the lens.
 * 1.94  The SEVEN CHAOS EMERALDS burst out of the warp and whirl around the slab in a tilted halo...
 * 2.20  ...and flash GOLD together (Super transformation pulse); at 2.27 they wink out one by one in a ripple
 *       of twinkles, well clear of the portrait.
 * 2.38  A cocky glint on the corner ("ting" — one last ring). Settle 2.42 → 2.58, end 2.62.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

const TAU = Math.PI * 2;

/* ── palette (blue / gold come from the roster, the rest is Sonic-specific) ── */
const SKY = '#4FA8FF';
const HOT = '#FFF6DA';
const RING_GOLD = '#FFC21A';
const SPRING_RED = '#E5242B';
const STEEL = '#A9B0BA';
const STEEL_DARK = '#4A5058';
const DUST = ['#CFC7B8', '#E8DCCB', '#B8AD9C'] as const;
/** The seven Chaos Emeralds. */
const GEM_COLS = ['#22D660', '#2F7BFF', '#E8333A', '#FFD23F', '#3FE6F2', '#B24DFF', '#EEF2F6'] as const;

/* ── spin-ball ── */
const BALL_R = 0.3;
/** Ball centre while rolling on the table (front lane runs on the travertine inlay). */
const Y0 = 0.34;
const N_TEETH = 6;
/** Visual spin cap (rev/s): beyond it the quills smear instead of strobing. */
const MAX_REV = 3.0;
const DISC_R = BALL_R * 1.95;
const AURA_R = BALL_R * 3.2;
const RB = BALL_R / DISC_R;
const QUILL_L = 0.44;
const LIGHT = new THREE.Vector3(-0.35, 0.62, 0.7).normalize();
const HALF = LIGHT.clone().add(new THREE.Vector3(0, 0, 1)).normalize();

/* ── course clock τ (seconds after the spin-dash release) ── */
const DA = 0.36; // front-lane run
const DB = 0.46; // loop-de-loop
const DC = 0.15; // hop onto the spring
const DH = 0.08; // spring squash
const DD = 0.44; // launch arc into the giant ring
const TA = DA;
const TB = TA + DB;
const TC = TB + DC;
const TH = TC + DH;
const TD = TH + DD;
/** The racing line ends where the hop leaves the table. */
const TRACK_END = TB + DC * 0.2;

/* ── front lane (cubic bézier) ── */
const A0 = new THREE.Vector3(-4.9, Y0, 2.35);
const A1 = new THREE.Vector3(-3.1, Y0, 2.4);
const A2 = new THREE.Vector3(-2.6, Y0, 1.6);
const A3 = new THREE.Vector3(-0.25, Y0, 1.6);
/* ── loop: θ(s) = 2πs + K·sin 2πs (slower over the top), with a small corkscrew drift ── */
const LOOP_R = 1.2;
const LOOP_K = 0.12;
const LOOP_DX = 0.5;
const LOOP_DZ = -0.3;
const E = new THREE.Vector3(A3.x + LOOP_DX, Y0, A3.z + LOOP_DZ);
/* ── spring ── */
const SPRING_AT = new THREE.Vector3(1.95, 0.045, 1.45);
const BASE_H = 0.07;
const COIL_H = 0.2;
const CAP_H = 0.08;
const SP = new THREE.Vector3(SPRING_AT.x, SPRING_AT.y + BASE_H + COIL_H + CAP_H + BALL_R, SPRING_AT.z);
const SQ = 0.14;
const C1 = new THREE.Vector3(1.25, Y0, 1.3);
const C2 = new THREE.Vector3(1.6, 1.15, 1.45);
const D1 = new THREE.Vector3(SP.x, 3.7, SP.z - 0.55);
/** Floor height of the racing line (contact line under the ball). */
const TRACK_Y = 0.055;
const NS = 180;

/** Ring pick-ups along the course (course clock). */
const RING_TAUS = [
  0.06, 0.12, 0.18, 0.24, 0.3,
  TA + DB / 6, TA + (2 * DB) / 6, TA + (3 * DB) / 6, TA + (4 * DB) / 6, TA + (5 * DB) / 6,
  TB + DC * 0.62,
  TH + DD * 0.24, TH + DD * 0.46, TH + DD * 0.68,
] as const;
const RING_SPIN = 7;
const GIANT_R = 1.12;

/* ── timeline ── */
const T_BALL = 0.1;
const T_REL = 0.4;
const T_SPRING = T_REL + TC;
const T_LAUNCH = T_REL + TH;
const T_UNC = T_REL + TD;
const T_GEMS = T_UNC + 0.05;
const T_GOLD = 2.2;
const T_WINK = 2.27;
const T_GLINT = 2.38;
const T_SETTLE = 2.42;

/* ── emerald halo ── */
const ORB_R = 1.34;
const ORB_TILT = 0.3;

/* camera: course shots look across the front lane at 3/4; the end shot looks down ≥ 15° on the slab so the
   tilted glass mirrors the dark table, not the bright room. */
const COURSE: CameraPose = { position: [-2.4, 4.4, 8.8], target: [-0.4, 0.95, 0.4], fov: 46 };
const TRACK: CameraPose = { position: [-0.6, 4.2, 8.6], target: [0.2, 1.05, 0.2], fov: 44 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function bez(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - s;
  const b0 = u * u * u;
  const b1 = 3 * u * u * s;
  const b2 = 3 * u * s * s;
  const b3 = s * s * s;
  return out.set(
    b0 * a.x + b1 * b.x + b2 * c.x + b3 * d.x,
    b0 * a.y + b1 * b.y + b2 * c.y + b3 * d.y,
    b0 * a.z + b1 * b.z + b2 * c.z + b3 * d.z,
  );
}

/** Spring compression at course time τ (negative = extended): squash under the ball, then a damped twang. */
function springC(t: number): number {
  if (t < TC) return 0;
  if (t <= TH) return SQ * Math.sin((Math.PI * (t - TC)) / DH);
  const u = t - TH;
  return -0.11 * Math.exp(-u * 7) * Math.sin(u * 26);
}

const fresnel = (p: number) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

/* ── the spin-ball: opaque core (view-space shading, quill swirl rotating in screen space) + a camera-facing
   circular-saw of swept-back quills + an additive speed aura. Spin lives in uniforms, never in the mesh. ── */
interface Ball {
  group: THREE.Group;
  bill: THREE.Group;
  phase: FU;
  blur: FU;
  flash: FU;
  aura: FU;
}

function makeBall(fx: FxScope, c: { blue: string; navy: string; lite: string }): Ball {
  const phase = uniform(0);
  const blur = uniform(0);
  const rim = uniform(1.3);
  const flash = uniform(0);
  const aura = uniform(0);
  const uBlue: CU = uniform(new THREE.Color(c.blue));
  const uNavy: CU = uniform(new THREE.Color(c.navy));
  const uLite: CU = uniform(new THREE.Color(c.lite));
  const uSky: CU = uniform(new THREE.Color(SKY));

  const coreMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const nV = normalView;
  const lamb = dot(nV, vec3(LIGHT.x, LIGHT.y, LIGHT.z)).max(0.0);
  const spec = dot(nV, vec3(HALF.x, HALF.y, HALF.z)).max(0.0).pow(26.0);
  const ca = fract(atan(nV.y, nV.x).mul(N_TEETH / TAU).add(phase));
  const cLead = float(1).sub(ca);
  const band = mix(cLead.pow(1.6), float(0.55), blur.mul(0.7));
  const edge = smoothstep(0.1, 0.8, float(1).sub(nV.z));
  const stripes = mix(float(1), band.mul(0.6).add(0.52), edge);
  coreMat.colorNode = mix(uNavy, uBlue, lamb.mul(0.78).add(0.22))
    .mul(stripes)
    .add(uLite.mul(fresnel(2.4).mul(rim)))
    .add(vec3(1, 1, 1).mul(spec.mul(0.85).add(flash)));
  const core = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), coreMat);
  core.frustumCulled = false;

  const discMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const da = fract(atan(q.y, q.x).mul(N_TEETH / TAU).add(phase));
  const dLead = float(1).sub(da);
  const rmax = dLead.pow(1.7).mul(QUILL_L).add(RB);
  const w = blur.mul(0.07).add(0.014);
  const quill = smoothstep(rmax.add(w), rmax.sub(w), r);
  const tail = mix(float(1), dLead.pow(0.6), blur.mul(0.75));
  const tip = smoothstep(w.mul(2.6), 0.0, abs(r.sub(rmax))).mul(dLead.pow(0.5));
  const tone = smoothstep(RB, RB + QUILL_L, r);
  discMat.colorNode = mix(uBlue, uNavy, tone.mul(0.55))
    .add(uLite.mul(tip.mul(1.5)))
    .add(vec3(1, 1, 1).mul(flash));
  discMat.opacityNode = quill.mul(tail).min(1.0);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(DISC_R * 2, DISC_R * 2), discMat);
  disc.position.z = -0.05;
  disc.renderOrder = 22;
  disc.frustumCulled = false;

  const auraMat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const qa = uv().sub(0.5).mul(2.0);
  const ra = length(qa);
  const RA = BALL_R / AURA_R;
  const halo = smoothstep(1.0, RA, ra).pow(2.2);
  const shell = smoothstep(0.1, 0.0, abs(ra.sub(RA * 1.18)));
  auraMat.colorNode = uSky.mul(aura);
  auraMat.opacityNode = halo.mul(0.4).add(shell.mul(0.55)).min(1.0);
  const auraMesh = new THREE.Mesh(new THREE.PlaneGeometry(AURA_R * 2, AURA_R * 2), auraMat);
  auraMesh.position.z = -0.09;
  auraMesh.renderOrder = 21;
  auraMesh.frustumCulled = false;

  const bill = new THREE.Group();
  bill.add(auraMesh, disc);
  const group = new THREE.Group();
  group.add(core, bill);
  fx.add(group);
  return { group, bill, phase, blur, flash, aura };
}

/* ── gold rings (small ones + the giant special-stage ring share one lit material; glow per object) ── */
function ringMaterial(fx: FxScope): THREE.MeshStandardNodeMaterial {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.22 }));
  const gold: CU = uniform(new THREE.Color(RING_GOLD));
  const glow = uniform(1).onObjectUpdate((frame) => frame.object?.userData.glow as number | undefined);
  mat.colorNode = gold;
  mat.emissiveNode = gold.mul(fresnel(2.0).mul(0.9).add(0.32)).mul(glow);
  return mat;
}

/* ── lit props (Chaos Emeralds, spring parts): one faceted material, colour / finish / glow per object ── */
interface PropMat {
  material: THREE.MeshStandardNodeMaterial;
  goldFlash: FU;
}

function propMaterial(fx: FxScope, gold: string): PropMat {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ flatShading: true }));
  const col = uniform(new THREE.Color('#FFFFFF')).onObjectUpdate((frame) => frame.object?.userData.col as THREE.Color | undefined);
  const emis = uniform(0).onObjectUpdate((frame) => frame.object?.userData.emis as number | undefined);
  const metal = uniform(0).onObjectUpdate((frame) => frame.object?.userData.metal as number | undefined);
  const rough = uniform(0.3).onObjectUpdate((frame) => frame.object?.userData.rough as number | undefined);
  const goldShare = uniform(0).onObjectUpdate((frame) => frame.object?.userData.gold as number | undefined);
  const goldCol: CU = uniform(new THREE.Color(gold));
  const goldFlash = uniform(0);
  const f = fresnel(1.8);
  mat.colorNode = col;
  mat.metalnessNode = metal;
  mat.roughnessNode = rough;
  mat.emissiveNode = col
    .mul(f.mul(1.3).add(0.45))
    .mul(emis)
    .add(goldCol.mul(goldFlash.mul(goldShare)).mul(f.mul(2.2).add(0.7)));
  return { material: mat, goldFlash };
}

function propData(col: string, emis: number, metal: number, rough: number, gold: number): Record<string, unknown> {
  return { col: new THREE.Color(col), emis, metal, rough, gold };
}

/** Brilliant-ish cut gem: table, crown, girdle, pavilion (8 facets around, flat shaded). */
function gemGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.18),
    new THREE.Vector2(0.15, -0.01),
    new THREE.Vector2(0.15, 0.02),
    new THREE.Vector2(0.09, 0.09),
    new THREE.Vector2(0.0, 0.09),
  ];
  return new THREE.LatheGeometry(pts, 8);
}

function coilGeometry(): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const turns = 4.5;
  const n = 96;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * TAU;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.17, t * COIL_H, Math.sin(a) * 0.17));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.022, 6, false);
}

/* ── racing line: a tube along the contact line; dashed preview drawn in, lit behind the ball ── */
interface Track {
  mesh: THREE.Mesh;
  head: FU;
  draw: FU;
  preview: FU;
  inten: FU;
}

function makeTrack(fx: FxScope, curve: THREE.Curve<THREE.Vector3>, lite: string): Track {
  const head = uniform(0);
  const draw = uniform(0);
  const preview = uniform(0);
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(lite));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const u = uv().x;
  const behind = step(u, head);
  const lit = smoothstep(head.sub(0.3), head, u).pow(2.0).mul(behind);
  const hot = smoothstep(head.sub(0.025), head, u).mul(behind);
  const dash = step(0.45, fract(u.mul(70.0))).mul(step(u, draw)).mul(preview);
  mat.colorNode = col.mul(1.7).add(vec3(1, 1, 1).mul(hot.mul(2.2)));
  mat.opacityNode = lit.add(hot).mul(inten).add(dash.mul(0.32)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 420, 0.026, 6, false), mat);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, head, draw, preview, inten };
}

const ringRush: CinematicDef = {
  id: 'ring-rush',
  title: 'CORSA AGLI ANELLI',
  subtitle: 'Sonic the Hedgehog — Sei troppo lento!',
  owner: 'sonic',
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const cam = fx.camera;
    const R = rest.position.clone();
    const BLUE = colors.primaryHex;
    const GOLD = colors.secondaryHex;
    const LITE = mixHex(BLUE, '#FFFFFF', 0.5);
    const NAVY = mixHex(BLUE, '#020718', 0.66);
    const WARM_BLUE = mixHex('#FFE9CF', BLUE, 0.28);
    const sigKey = character.vfx.sfxKey || 'mythic_thunder';

    /* the dive: the arc comes over the top and back, then swoops forward through the giant ring onto R */
    const D2 = new THREE.Vector3(R.x, R.y + 0.9, R.z - 3.0);
    const arrive = new THREE.Vector3().subVectors(R, D2).normalize();
    const RING_TILT = Math.asin(clamp01(-arrive.y));
    const END: CameraPose = { position: [R.x, R.y + 1.43, R.z + 5.4], target: [R.x, R.y - 0.04, R.z], fov: 41 };

    const pathAt = (Tin: number, out: THREE.Vector3): THREE.Vector3 => {
      const T = Tin < 0 ? 0 : Tin > TD ? TD : Tin;
      if (T <= TA) return bez(A0, A1, A2, A3, T / DA, out);
      if (T <= TB) {
        const s = (T - TA) / DB;
        const th = TAU * s + LOOP_K * Math.sin(TAU * s);
        return out.set(A3.x + LOOP_R * Math.sin(th) + LOOP_DX * s, Y0 + LOOP_R * (1 - Math.cos(th)), A3.z + LOOP_DZ * s);
      }
      if (T <= TC) return bez(E, C1, C2, SP, (T - TB) / DC, out);
      if (T <= TH) return out.set(SP.x, SP.y - SQ * Math.sin((Math.PI * (T - TC)) / DH), SP.z);
      return bez(SP, D1, D2, R, (T - TH) / DD, out);
    };

    /** Contact line under the ball: on the floor, or on the outer rim of the loop. */
    const contactAt = (T: number, out: THREE.Vector3): THREE.Vector3 => {
      pathAt(T, out);
      if (T > TA && T < TB) {
        const s = (T - TA) / DB;
        const cx = A3.x + LOOP_DX * s;
        const cy = Y0 + LOOP_R;
        const k = (LOOP_R + Y0 - TRACK_Y) / LOOP_R;
        out.set(cx + (out.x - cx) * k, cy + (out.y - cy) * k, out.z);
      } else out.y = TRACK_Y;
      return out;
    };

    /* ── build: racing line (+ arc-length lookup for its lit head) ── */
    const trackPts: THREE.Vector3[] = [];
    const cum = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const p = contactAt((TRACK_END * i) / (NS - 1), new THREE.Vector3());
      cum[i] = i === 0 ? 0 : cum[i - 1]! + p.distanceTo(trackPts[i - 1]!);
      trackPts.push(p);
    }
    const trackLen = Math.max(1e-4, cum[NS - 1]!);
    const headAt = (T: number): number => {
      const f = clamp01(T / TRACK_END) * (NS - 1);
      const i = Math.min(NS - 2, Math.floor(f));
      return (cum[i]! + (cum[i + 1]! - cum[i]!) * (f - i)) / trackLen;
    };
    const track = makeTrack(fx, new THREE.CatmullRomCurve3(trackPts), LITE);

    /* ── build: rings ── */
    const ringMat = ringMaterial(fx);
    const ringGeo = new THREE.TorusGeometry(0.24, 0.05, 12, 40);
    const ringRoot = fx.add(new THREE.Group());
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < RING_TAUS.length; i++) {
      const m = new THREE.Mesh(ringGeo, ringMat);
      pathAt(RING_TAUS[i]!, m.position);
      m.rotation.y = i * 0.45;
      m.scale.setScalar(0.0001);
      m.userData.glow = 1;
      m.frustumCulled = false;
      ringRoot.add(m);
      rings.push(m);
    }
    const giantPivot = fx.add(new THREE.Group());
    giantPivot.position.copy(R);
    giantPivot.rotation.x = RING_TILT;
    const giant = new THREE.Mesh(new THREE.TorusGeometry(GIANT_R, 0.1, 16, 72), ringMat);
    giant.userData.glow = 1;
    giant.scale.setScalar(0.0001);
    giant.frustumCulled = false;
    giantPivot.add(giant);

    /* ── build: spring + emeralds (one faceted prop material) ── */
    const props = propMaterial(fx, GOLD);
    const spring = fx.add(new THREE.Group());
    spring.position.copy(SPRING_AT);
    spring.scale.setScalar(0.0001);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, BASE_H, 28), props.material);
    base.position.y = BASE_H / 2;
    base.userData = propData(STEEL_DARK, 0.06, 0.9, 0.4, 0);
    const coil = new THREE.Mesh(coilGeometry(), props.material);
    coil.position.y = BASE_H;
    coil.userData = propData(STEEL, 0.1, 1, 0.28, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, CAP_H, 28), props.material);
    cap.position.y = BASE_H + COIL_H + CAP_H / 2;
    cap.userData = propData(SPRING_RED, 0.35, 0.3, 0.35, 0);
    for (const m of [base, coil, cap]) m.frustumCulled = false;
    spring.add(base, coil, cap);

    const gemGeo = gemGeometry();
    const gemRoot = fx.add(new THREE.Group());
    const gems: THREE.Mesh[] = GEM_COLS.map((c, i) => {
      const m = new THREE.Mesh(gemGeo, props.material);
      m.userData = propData(c, 1.1, 0.15, 0.1, 1);
      m.position.copy(R);
      m.rotation.set(0, i * 0.9, 0.28);
      m.scale.setScalar(0.0001);
      m.frustumCulled = false;
      gemRoot.add(m);
      return m;
    });

    /* ── build: the ball ── */
    const ball = makeBall(fx, { blue: BLUE, navy: NAVY, lite: LITE });
    ball.group.position.copy(A0);
    ball.group.scale.setScalar(0.0001);

    /* ── per-frame state (zero allocation in the hooks) ── */
    const prog = { T: 0 };
    const rev = { k: 0 };
    const orb = { a: 0, r: 0 };
    const P = new THREE.Vector3();
    const lastP = new THREE.Vector3().copy(A0);
    const S = new THREE.Vector3();
    const keyAim = new THREE.Vector3();
    const sparkAt = new THREE.Vector3();
    const dustAt = new THREE.Vector3();
    const gemAt = new THREE.Vector3();
    const cosT = Math.cos(ORB_TILT);
    const sinT = Math.sin(ORB_TILT);
    let lastT = 0;
    let phase = 0;
    let clock = 0;
    let released = false;
    let ballLive = true;
    let orbLive = false;
    let followLight: THREE.PointLight | null = null;

    const sparkleO: BurstOptions = {
      count: 1,
      at: sparkAt,
      spread: 0.16,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
      life: [0.2, 0.42],
      size: [0.02, 0.05],
      color: [SKY, HOT, LITE],
      shape: 'dot',
      intensity: 3,
    };
    const streakO: BurstOptions = {
      count: 1,
      at: sparkAt,
      spread: 0.14,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.6] },
      life: [0.14, 0.3],
      size: [0.02, 0.04],
      color: [SKY, '#FFFFFF', BLUE],
      shape: 'spark',
      stretch: 0.05,
      drag: 2,
      intensity: 3.2,
    };
    const dustO: BurstOptions = {
      count: 1,
      at: dustAt,
      spread: [0.12, 0.02, 0.12],
      velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.3, 1.0] },
      life: [0.4, 0.75],
      size: [0.18, 0.34],
      endScale: 2.2,
      color: DUST,
      gravity: -0.3,
      drag: 2.4,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1, 1],
      intensity: [0.2, 0.34],
    };
    const gemO: BurstOptions = {
      count: 1,
      at: gemAt,
      spread: 0.05,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3] },
      life: [0.18, 0.34],
      size: [0.02, 0.04],
      color: GEM_COLS[0],
      shape: 'dot',
      intensity: 3,
    };

    /** The course driver (tween onUpdate on the course clock — slowed by hit-stop, killed on skip). */
    const apply = (): void => {
      const T = prog.T;
      pathAt(T, P);
      const dT = T - lastT;
      if (dT > 1e-5) {
        const d = lastP.distanceTo(P);
        const speed = d / dT;
        phase += dT * Math.min(speed / (TAU * BALL_R), MAX_REV) * N_TEETH;
        ball.blur.value = clamp01(speed / 18) * 0.95;
        ball.aura.value = 0.6 + clamp01(speed / 20) * 1.2;
        const K = Math.min(8, Math.max(1, Math.ceil(d / 0.32)));
        for (let k = 1; k <= K; k++) {
          S.lerpVectors(lastP, P, k / K);
          sparkAt.copy(S);
          fx.burst(sparkleO);
          if (k & 1) fx.burst(streakO);
          else if (T < TC && S.y < Y0 + 0.2) {
            dustAt.set(S.x, 0.08, S.z);
            fx.burst(dustO);
          }
        }
      }
      ball.phase.value = phase;
      ball.group.position.copy(P);
      if (T > TC && T <= TH) {
        const q = 0.22 * Math.sin((Math.PI * (T - TC)) / DH);
        ball.group.scale.set(1 + q * 0.55, 1 - q, 1 + q * 0.55);
      } else ball.group.scale.set(1, 1, 1);
      const c = springC(T);
      coil.scale.y = (COIL_H - c) / COIL_H;
      cap.position.y = BASE_H + COIL_H - c + CAP_H / 2;
      track.head.value = T >= TRACK_END ? 1 : headAt(T);
      if (followLight && T < TD) followLight.position.set(P.x, P.y + 0.45, P.z + 0.35);
      if (T < TH) {
        keyAim.set(P.x, Math.max(0.2, P.y - 0.3), P.z);
        ctx.sm.key.aimAt(keyAim);
      }
      lastP.copy(P);
      lastT = T;
    };

    fx.onUpdate((dt) => {
      for (let i = 0; i < rings.length; i++) rings[i]!.rotation.y += dt * RING_SPIN;
      if (ballLive) {
        ball.bill.quaternion.copy(cam.quaternion);
        if (!released) {
          // spin dash: revving in place
          clock += dt;
          phase += dt * rev.k * MAX_REV * N_TEETH;
          ball.phase.value = phase;
          ball.blur.value = rev.k * 0.85;
          ball.aura.value = 0.35 + rev.k * 1.3;
          ball.group.position.set(A0.x + Math.sin(clock * 97) * 0.018 * rev.k, A0.y, A0.z + Math.sin(clock * 71) * 0.012 * rev.k);
        }
      }
      if (orbLive) {
        for (let i = 0; i < gems.length; i++) {
          const g = gems[i]!;
          const psi = orb.a + (i * TAU) / gems.length;
          const cx = Math.cos(psi) * orb.r;
          const cy = Math.sin(psi) * orb.r;
          g.position.set(R.x + cx, R.y + cy * cosT, R.z + cy * sinT + 0.05);
          g.rotation.y += dt * 5;
          if (g.scale.x > 0.3) {
            gemAt.copy(g.position);
            gemO.color = GEM_COLS[i]!;
            fx.burst(gemO);
          }
        }
      }
    });

    fx.onDispose(() => {
      ctx.sm.key.resetAim();
      slab.portraitGlow.value = 1;
    });

    /* ═════════ BEAT 1 — the course assembles, spin dash ═════════ */
    tl.call(
      () => {
        void fx.cameraTo(COURSE, { duration: 0.42, ease: 'power3.out' });
        fx.ambience(0.42, 0.35);
        fx.post('vignette', 0.62, 0.35);
        fx.post('saturation', 1.12, 0.35);
        fx.edgeGlow(RING_GOLD, 0.2, 0.3);
        fx.key({ color: WARM_BLUE, intensity: 0.9, angle: 0.5, duration: 0.3 });
        fx.pedestalGlow(BLUE, 2.4, 0.3);
        fx.sfx('rarity_rare', { volume: 0.32, rate: 1.35 });
      },
      [],
      0,
    );
    tl.fromTo(track.draw, { value: 0 }, { value: 1, duration: 0.33, ease: 'power1.inOut', immediateRender: false }, 0.05);
    tl.set(track.preview, { value: 1 }, 0.05);
    rings.forEach((r, i) => {
      const t = 0.03 + i * 0.02;
      tl.to(r.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(2.4)' }, t);
      tl.fromTo(r.userData, { glow: 4 }, { glow: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, t);
      tl.call(
        () => fx.burst({ count: 2, at: r.position, spread: 0.06, life: [0.2, 0.3], size: [0.08, 0.12], endScale: 0.3, color: [RING_GOLD, HOT], shape: 'star', spin: [-3, 3], intensity: 2.6 }),
        [],
        t + 0.05,
      );
    });
    tl.to(spring.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'elastic.out(1, 0.5)' }, 0.2);
    // the giant ring: the finish line, spinning above the pedestal
    tl.to(giant.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'back.out(1.6)' }, 0.3);
    tl.fromTo(giant.rotation, { y: 0 }, { y: 4 * Math.PI, duration: T_LAUNCH - 0.3, ease: 'none', immediateRender: false }, 0.3);
    tl.to(giant.rotation, { y: 5 * Math.PI, duration: T_UNC - 0.06 - T_LAUNCH, ease: 'power2.out' }, T_LAUNCH);
    tl.call(
      () => {
        fx.sfx('mythic_portal', { volume: 0.22, rate: 1.6, duration: 0.45 });
        fx.light([R.x, R.y, R.z + 0.6], { color: RING_GOLD, intensity: 8, duration: 0.5, distance: 5 });
        fx.burst({ count: 1, at: [R.x + GIANT_R * 0.7, R.y + GIANT_R * 0.7, R.z], life: 0.35, size: 0.4, endScale: 0.2, color: HOT, shape: 'star', intensity: 3.6, spin: 2 });
      },
      [],
      0.34,
    );

    // the ball pops in at the start of the lane...
    tl.to(ball.group.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.6)' }, T_BALL);
    tl.call(
      () => {
        fx.sfx('vfx_halftone', { volume: 0.35, rate: 1.6 });
        fx.burst({ count: 1, at: A0, life: 0.25, size: 0.5, endScale: 2.4, color: SKY, shape: 'ring', intensity: 2.6 });
        fx.burst({
          count: 14,
          at: A0,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1, 2.5] },
          life: [0.2, 0.4],
          size: [0.025, 0.05],
          color: [SKY, HOT, LITE],
          shape: 'spark',
          stretch: 0.04,
          drag: 3,
          intensity: 3,
        });
        fx.light([A0.x, A0.y + 0.5, A0.z + 0.4], { color: SKY, intensity: 10, duration: 0.4, distance: 4 });
        keyAim.copy(A0);
        ctx.sm.key.aimAt(keyAim);
      },
      [],
      T_BALL,
    );
    // ...and spin-dashes: rev up, dust blasted backwards
    tl.to(rev, { k: 1, duration: T_REL - T_BALL - 0.06, ease: 'power2.in' }, T_BALL + 0.06);
    tl.call(() => void fx.sfx('mythic_charge', { volume: 0.45, rate: 1.9, duration: 0.3 }), [], T_BALL + 0.05);
    for (const [t, k] of [
      [0.17, 0.4],
      [0.23, 0.6],
      [0.29, 0.8],
      [0.34, 1],
      [0.38, 1],
    ] as const) {
      tl.call(
        () => {
          fx.burst({
            count: Math.round(5 * k) + 2,
            at: [A0.x - 0.2, 0.09, A0.z],
            spread: [0.08, 0.02, 0.1],
            velocity: { dir: [-1, 0.45, 0.1], cone: 0.45, speed: [1.5 * k + 1, 4 * k + 1] },
            life: [0.35, 0.65],
            size: [0.15, 0.3],
            endScale: 2.2,
            color: DUST,
            gravity: -0.2,
            drag: 2.4,
            shape: 'smoke',
            blend: 'alpha',
            intensity: [0.22, 0.36],
          });
          fx.burst({
            count: Math.round(6 * k) + 2,
            at: [A0.x - 0.15, 0.08, A0.z],
            spread: 0.05,
            velocity: { dir: [-1, 0.6, 0], cone: 0.5, speed: [2, 5] },
            life: [0.15, 0.3],
            size: [0.02, 0.04],
            color: [SKY, HOT],
            gravity: 6,
            drag: 2,
            shape: 'spark',
            stretch: 0.05,
            hot: 0.8,
            intensity: 3,
          });
        },
        [],
        t,
      );
    }

    /* ═════════ BEAT 2 — release, front lane, loop-de-loop ═════════ */
    let stopTrail: ((fade?: number) => void) | null = null;
    let stopCore: ((fade?: number) => void) | null = null;
    tl.call(
      () => {
        released = true;
        lastP.copy(A0);
        lastT = 0;
        fx.sfx('card_whoosh', { volume: 0.85, rate: 1.2 });
        fx.sfx('ui_reroll', { volume: 0.45, rate: 1.35 });
        fx.shockwave(A0, { color: SKY, radius: 1.3, duration: 0.3, facing: 'camera', intensity: 2.2, thickness: 0.07 });
        fx.burst({
          count: 16,
          at: [A0.x, 0.1, A0.z],
          ring: { radius: [0.2, 0.4] },
          velocity: { radial: [1.5, 3.5], dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.6] },
          life: [0.45, 0.8],
          size: [0.2, 0.38],
          endScale: 2.3,
          color: DUST,
          gravity: -0.2,
          drag: 2.5,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.22, 0.38],
        });
        fx.shake(0.16);
        fx.fov(3);
        rig.dutch(-0.035, 0.25);
        void fx.cameraTo(TRACK, { duration: 0.95, ease: 'sine.inOut' });
        followLight = fx.light(A0, { color: SKY, intensity: 9, duration: TD + 0.1, ease: 'power1.in', distance: 5 });
        stopTrail = fx.trail(ball.group, { color: SKY, width: 0.26, length: 12, intensity: 2.4 });
        stopCore = fx.trail(ball.group, { color: '#FFFFFF', width: 0.07, length: 8, intensity: 2.2 });
      },
      [],
      T_REL,
    );
    tl.set(track.inten, { value: 1.3 }, T_REL);
    tl.to(prog, { T: TD, duration: TD, ease: 'none', onUpdate: apply }, T_REL);

    // every ring: four-point sparkle + a "ching" one semitone higher, alternating left / right
    RING_TAUS.forEach((tau, i) => {
      tl.call(
        () => {
          const r = rings[i]!;
          r.visible = false;
          const p = r.position;
          fx.burst({
            count: 4,
            at: p,
            spread: 0.04,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 1.6] },
            life: [0.22, 0.32],
            size: [0.09, 0.14],
            endScale: 0.3,
            color: [RING_GOLD, HOT],
            shape: 'star',
            drag: 4,
            spin: [-3, 3],
            intensity: 3.2,
          });
          fx.burst({ count: 1, at: p, life: 0.2, size: 0.3, endScale: 2.2, color: GOLD, shape: 'ring', intensity: 2.4 });
          fx.burst({
            count: 6,
            at: p,
            spread: 0.1,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3] },
            life: [0.15, 0.3],
            size: [0.02, 0.035],
            color: [GOLD, HOT],
            shape: 'spark',
            stretch: 0.03,
            drag: 3,
            intensity: 3,
          });
          fx.sfx('mythic_coin', { volume: 0.42, rate: 1.32 * Math.pow(2, i / 12), pitchJitter: 0, pan: i % 2 ? 0.45 : -0.45, duration: 0.24 });
        },
        [],
        T_REL + tau,
      );
    });

    // placed slabs hop as it blows past (closest approach along the ground part of the course)
    const PASS_R = 1.5;
    tableSlabs.forEach((s) => {
      const sp = s.group.position;
      let best = Infinity;
      let bestT = 0;
      for (let k = 0; k <= 120; k++) {
        const t = (TC * k) / 120;
        pathAt(t, S);
        const d = Math.hypot(S.x - sp.x, (S.y - sp.y) * 0.6, S.z - sp.z);
        if (d < best) {
          best = d;
          bestT = t;
        }
      }
      if (best < PASS_R) {
        const f = 1 - best / PASS_R;
        tl.call(() => fx.jolt(s.group, { height: 0.03 + 0.11 * f, tilt: 0.04 + 0.08 * f, duration: 0.3 }), [], T_REL + bestT);
      }
    });

    // loop-de-loop: camera leans in, Dutch tilt, doppler over the top
    tl.call(() => rig.push(0.07, 0.3), [], T_REL + TA - 0.05);
    tl.call(() => rig.dutch(0.03, 0.3), [], T_REL + TA + DB * 0.3);
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.42, rate: 0.85 }), [], T_REL + TA + DB * 0.4);
    tl.call(() => rig.push(0, 0.35), [], T_REL + TB);
    tl.to(track.inten, { value: 0, duration: 0.35, ease: 'power1.in' }, T_REL + TRACK_END + 0.2);
    tl.to(track.preview, { value: 0, duration: 0.3, ease: 'power1.in' }, T_REL + TRACK_END + 0.1);

    /* ═════════ BEAT 3 — spring, launch, the dive through the giant ring ═════════ */
    tl.call(
      () => {
        fx.sfx('card_place', { volume: 0.32, rate: 1.5 });
        rig.dutch(0, 0.3);
        fx.burst({
          count: 10,
          at: [SPRING_AT.x, 0.1, SPRING_AT.z],
          ring: { radius: [0.25, 0.4] },
          velocity: { radial: [1, 2.2], dir: [0, 1, 0], cone: 0.4, speed: [0.1, 0.4] },
          life: [0.4, 0.7],
          size: [0.15, 0.28],
          endScale: 2.2,
          color: DUST,
          drag: 2.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.22, 0.34],
        });
      },
      [],
      T_SPRING,
    );
    tl.to(cap.userData, { emis: 2.6, duration: 0.04, ease: 'power2.out' }, T_SPRING + 0.02);
    tl.to(cap.userData, { emis: 0.35, duration: 0.45, ease: 'power2.out' }, T_LAUNCH + 0.02);
    tl.call(
      () => {
        fx.sfx('vfx_halftone', { volume: 0.75, rate: 0.7 });
        fx.sfx('card_whoosh', { volume: 0.5, rate: 1.4 });
        fx.shockwave([SPRING_AT.x, SPRING_AT.y + 0.03, SPRING_AT.z], { color: SPRING_RED, radius: 1.1, duration: 0.35, facing: 'y', intensity: 2.2, thickness: 0.08 });
        fx.burst({
          count: 18,
          at: SP,
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [3, 7] },
          life: [0.2, 0.4],
          size: [0.025, 0.05],
          color: [GOLD, HOT, SPRING_RED],
          gravity: 6,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.8,
          intensity: 3,
        });
        fx.light([SP.x, SP.y + 0.3, SP.z + 0.4], { color: SPRING_RED, intensity: 10, duration: 0.35, distance: 4 });
        fx.shake(0.14);
        ctx.sm.key.aimAt(pedestalTop);
        fx.key({ color: mixHex(WARM_BLUE, RING_GOLD, 0.3), intensity: 1.0, angle: 0.36, duration: 0.4 });
        void fx.cameraTo(END, { duration: 0.52, ease: 'power2.inOut' });
      },
      [],
      T_LAUNCH,
    );
    // the giant ring heats up as it lines up with the incoming ball: warp
    tl.to(giant.userData, { glow: 3.5, duration: 0.2, ease: 'power2.in' }, T_UNC - 0.22);
    tl.to(giant.userData, { glow: 8, duration: 0.03 }, T_UNC - 0.02);
    tl.call(() => void fx.sfx('mythic_portal', { volume: 0.5, rate: 1.3 }), [], T_UNC - 0.14);
    tl.to(ball.flash, { value: 1.6, duration: 0.06, ease: 'power2.in' }, T_UNC - 0.06);

    /* ═════════ BEAT 4 — UNCURL: blue burst, the slab unrolls out of the ball ═════════ */
    tl.call(
      () => {
        ballLive = false;
        ball.group.visible = false;
        stopTrail?.(0.15);
        stopCore?.(0.12);
        fx.sfx(sigKey, { volume: 1 });
        fx.sfx('vfx_impact', { volume: 0.45, rate: 1.2 });
        fx.hitStop(0.08, 0.04);
        fx.shake(0.45);
        fx.fov(5);
        rig.dutch(-0.04, 0.06);
        fx.flash(LITE, 0.32, 0.25);
        fx.shock(R, { strength: 0.03, duration: 0.5, radius: 0.75 });
        fx.light([R.x, R.y, R.z + 0.8], { color: SKY, intensity: 40, duration: 0.55, distance: 9 });
        fx.ambience(0.75, 0.04);
        fx.key({ color: LITE, intensity: 2.0, angle: 0.4, duration: 0.05 });
        fx.edgeGlow(BLUE, 0.5, 0.05);
        fx.pedestalGlow(SKY, 5.5, 0.04);
        fx.pedestalKick(30, 1.6);
        fx.haze(SKY, 1.0, 1.0);
        fx.sphere(R, { mode: 'energy', radius: 0.9, duration: 0.3, color: SKY, intensity: 2.6 });
        fx.sphere(R, { mode: 'shell', radius: 1.6, duration: 0.4, color: LITE, intensity: 1 });
        fx.shockwave(R, { color: SKY, radius: 3.0, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.06 });
        fx.shockwave(R, { color: GOLD, radius: 2.3, duration: 0.42, facing: 'camera', intensity: 2.2, thickness: 0.05, delay: 0.05 });
        fx.shockwave([R.x, pedestalTop.y + 0.02, R.z], { color: BLUE, radius: 3.6, duration: 0.6, facing: 'y', intensity: 2.4 });
        const toCam = new THREE.Vector3().subVectors(cam.position, R).normalize();
        // quill shards spat out by the uncurl
        fx.burst({
          count: 34,
          at: R,
          spread: 0.12,
          velocity: { dir: toCam, cone: Math.PI * 0.5, speed: [4, 9] },
          life: [0.3, 0.55],
          size: [0.06, 0.12],
          color: [BLUE, LITE, NAVY],
          gravity: 2,
          drag: 3,
          shape: 'shard',
          spin: [-10, 10],
          intensity: 2.6,
        });
        fx.burst({
          count: 50,
          at: R,
          spread: 0.1,
          velocity: { dir: toCam, cone: Math.PI * 0.6, speed: [5, 12] },
          life: [0.18, 0.4],
          size: [0.02, 0.045],
          color: [SKY, '#FFFFFF', LITE],
          drag: 2.2,
          gravity: 3,
          shape: 'spark',
          stretch: 0.07,
          hot: 1,
          intensity: 3.4,
        });
        // the giant ring collapses into gold sparkles
        for (let k = 0; k < 22; k++) {
          const a = (k / 22) * TAU;
          const lx = Math.cos(a) * GIANT_R;
          const ly = Math.sin(a) * GIANT_R;
          fx.burst({
            count: 2,
            at: [R.x + lx, R.y + ly * Math.cos(RING_TILT), R.z + ly * Math.sin(RING_TILT)],
            spread: 0.05,
            velocity: { radial: [0.8, 1.8], dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 0.9] },
            life: [0.25, 0.45],
            size: [0.06, 0.11],
            endScale: 0.3,
            color: [RING_GOLD, HOT, GOLD],
            drag: 3,
            shape: 'star',
            spin: [-4, 4],
            intensity: 3,
          });
        }
        // the whole table hops in a wave
        for (const s of tableSlabs) {
          const sp = s.group.position;
          const d = Math.hypot(sp.x - R.x, sp.z - R.z);
          const f = clamp01(1 - d / 9);
          fx.jolt(s.group, { height: 0.04 + 0.12 * f, tilt: 0.06 + 0.08 * f, duration: 0.42, delay: d / 16 });
        }
        slab.pulse(4, 0.8);
        slab.sweep(0.5, 2);
        fx.tween(slab.portraitGlow, { value: 1.35, duration: 0.15 });
      },
      [],
      T_UNC,
    );
    tl.to(giant.scale, { x: 0.0001, y: 1.25, duration: 0.14, ease: 'power3.in' }, T_UNC + 0.02);
    tl.set(giant, { visible: false }, T_UNC + 0.17);
    tl.call(() => rig.dutch(0, 0.4), [], T_UNC + 0.1);
    tl.call(
      () => {
        fx.ambience(0.32, 0.5);
        fx.key({ color: WARM_BLUE, intensity: 1.0, angle: 0.3, duration: 0.5 });
        fx.edgeGlow(BLUE, 0.16, 0.5);
        fx.pedestalGlow(BLUE, 3, 0.5);
      },
      [],
      T_UNC + 0.15,
    );
    tl.to(spring.scale, { x: 0.6, y: 0.0001, z: 0.6, duration: 0.25, ease: 'power2.in' }, T_UNC + 0.25);

    // the slab unrolls out of the ball: tiny and spinning → a fast decelerating flip, overshooting at the lens
    reveal(ctx, tl, T_UNC);
    tl.fromTo(slab.body.scale, { x: 0.22, y: 0.22, z: 0.22 }, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'back.out(2.2)', immediateRender: false }, T_UNC);
    tl.fromTo(slab.body.rotation, { x: 3 * Math.PI, y: -0.35, z: 0.3 }, { x: 0, y: 0, z: 0, duration: 0.45, ease: 'expo.out', immediateRender: false }, T_UNC);
    tl.fromTo(slab.body.position, { y: -0.1, z: 0.3 }, { y: 0, z: 0, duration: 0.42, ease: 'back.out(2.4)', immediateRender: false }, T_UNC);

    /* ═════════ BEAT 5 — the seven Chaos Emeralds, Super flash ═════════ */
    tl.call(
      () => {
        orbLive = true;
        fx.sfx('mythic_star', { volume: 0.45, rate: 1.15 });
      },
      [],
      T_GEMS,
    );
    tl.fromTo(orb, { r: 0 }, { r: ORB_R, duration: 0.26, ease: 'back.out(1.7)', immediateRender: false }, T_GEMS);
    tl.fromTo(orb, { a: -1.2 }, { a: 2.4, duration: 0.55, ease: 'power2.out', immediateRender: false }, T_GEMS);
    gems.forEach((g, i) => tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(2)' }, T_GEMS + i * 0.015));

    tl.call(
      () => {
        fx.sfx('vfx_aura', { volume: 0.6, rate: 1.25 });
        fx.flash(GOLD, 0.14, 0.22);
        fx.shockwave(R, { color: GOLD, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.05 });
        fx.light([R.x, R.y, R.z + 0.9], { color: GOLD, intensity: 22, duration: 0.45, distance: 7 });
        fx.key({ color: mixHex('#FFE9CF', GOLD, 0.5), intensity: 1.4, duration: 0.05 });
        fx.edgeGlow(GOLD, 0.45, 0.05);
        fx.pedestalGlow(GOLD, 4.5, 0.05);
        slab.pulse(3.6, 0.7);
        for (const g of gems)
          fx.burst({ count: 3, at: g.position, spread: 0.05, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.2] }, life: [0.2, 0.32], size: [0.08, 0.13], endScale: 0.3, color: [GOLD, HOT], shape: 'star', drag: 3, spin: [-3, 3], intensity: 3.2 });
      },
      [],
      T_GOLD,
    );
    tl.fromTo(props.goldFlash, { value: 0 }, { value: 1.4, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_GOLD);
    tl.to(props.goldFlash, { value: 0.5, duration: 0.12, ease: 'power1.out' }, T_GOLD + 0.05);
    tl.call(
      () => {
        fx.key({ color: WARM_BLUE, intensity: 1.0, angle: 0.3, duration: 0.35 });
        fx.edgeGlow(GOLD, 0.14, 0.35);
        fx.pedestalGlow(GOLD, 2.6, 0.35);
      },
      [],
      T_GOLD + 0.12,
    );
    // they wink out one by one, a ripple of twinkles around the halo
    gems.forEach((g, i) => {
      const t = T_WINK + i * 0.012;
      tl.to(g.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.09, ease: 'back.in(2)' }, t);
      tl.call(
        () => {
          fx.burst({ count: 1, at: g.position, life: 0.26, size: 0.26, endScale: 0.2, color: GEM_COLS[i]!, shape: 'star', intensity: 3.6, spin: 3 });
          fx.burst({ count: 3, at: g.position, spread: 0.04, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 1] }, life: [0.15, 0.28], size: [0.03, 0.05], color: [GEM_COLS[i]!, HOT], shape: 'dot', drag: 3, intensity: 3 });
        },
        [],
        t + 0.08,
      );
    });
    tl.call(
      () => {
        orbLive = false;
        gemRoot.visible = false;
      },
      [],
      T_WINK + 0.2,
    );

    /* ═════════ aftermath — cocky glint, settle ═════════ */
    tl.call(
      () => {
        const at = slabPoint(ctx, 0.36, 0.66, 0.1, new THREE.Vector3());
        fx.burst({ count: 1, at, life: 0.4, size: 0.42, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.4, spin: 2 });
        fx.burst({ count: 1, at, life: 0.22, size: 0.16, endScale: 2, color: GOLD, shape: 'ring', intensity: 2 });
        fx.sfx('mythic_coin', { volume: 0.3, rate: 2.6, pitchJitter: 0, duration: 0.3 });
      },
      [],
      T_GLINT,
    );
    tl.to(slab.portraitGlow, { value: 1, duration: 0.3, ease: 'power1.out' }, T_GLINT - 0.1);

    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default ringRush;
