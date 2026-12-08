import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  atan,
  cos,
  sin,
  dot,
  exp,
  length,
  mix,
  sqrt,
  smoothstep,
  step,
  mx_noise_float,
  normalView,
  positionViewDirection,
  positionLocal,
  positionWorld,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB, TABLE } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import type { FxScope } from '../VFXManager';
import { reveal, settle, squash, rattle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  BRILLAMENTO SOLARE — Superman (DC)                     ~6.2 s (+0.45 s prelude)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The grammar of Superman is VERTICAL: the sky, the sun, the descent, the landing. No manga focus lines, no
 *  kanji — wide skies, golden light, slow-motion heroism and one blinding release of stored sunlight.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «LASSÙ, NEL CIELO»  Worm's-eye from beside P1's row, tilting up into the dark above the vault.
 *                A white-hot point streaks across the darkness trailing a RED-and-BLUE contrail; it banks with a
 *                sonic boom (vapour ring + thunder crack) and climbs straight up into the zenith, where it
 *                twinkles. Caption (the radio announcer of the 1940s serials):
 *                «Guardate, lassù nel cielo! È un uccello? È un aereo?» — "Look! Up in the sky! It's a bird!
 *                It's a plane!". SFX: low whoosh, mythic_thunder (boom), mythic_star (twinkle).
 *  S2 1.00–1.82  «IL SOLE GIALLO»  Looking straight up: a YELLOW SUN bursts open over the vault (TSL: limb-
 *                darkened disc, boiling granulation, streaming corona) and, in front of it, SUPERMAN himself —
 *                a giant ink-stencil silhouette against the sun (navy shadow / solar gold, the S reading on his
 *                chest), the All-Star / Man of Steel "recharging in the sun" image. SFX: vfx_aura + rarity_epic
 *                shimmer.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.82–2.62  «LA DISCESA»  Low frontal, tilting down with him: a sunbeam crashes onto the pedestal (gold pool,
 *                motes in the shaft) and the slab descends inside it, the real
 *                red CAPE (CPU cloth) streaming straight up. Ahead of him CLARK KENT'S GLASSES tumble down
 *                through the light, glinting, and land on the pedestal with a tiny click — the disguise is off.
 *                CUT-IN on the face, the eyes flaring heat-vision red: «È SUPERMAN!» — the payoff of the line.
 *  S4 2.62–3.32  «ATTERRAGGIO»  Low three-quarter from P2's side, the glasses in the foreground. He drops in from
 *                the top of the frame in SLOW MOTION (0.3)… the SUPERHERO LANDING (Man of Steel): hit-stop, a crater
 *                cracks the disc, the S-shield is branded into it in white-hot gold that cools to red, a blue
 *                shock ring sweeps the table and every slab on it hops; the blast flings the glasses away.
 *  S5 3.32–3.86  «CARICA»  Close on the slab, slightly low: the vault goes dark — he drinks the light. Sun motes
 *                and rays converge from everywhere into the S on his chest, which heats from gold to white; the
 *                slab lifts off the disc and trembles, the cape streams up in the updraft. SFX: mythic_charge.
 *  S6 3.86–4.46  «BRILLAMENTO SOLARE»  Hard cut to the wide shot of the whole vault: the SOLAR FLARE — all that
 *                stored sunlight released at once (character sfxKey, mythic_explosion): a small sun bursts out of
 *                the slab, a plasma shell races outwards, red and gold rings sweep the table in SLOW MOTION (0.3)
 *                and every slab on it is flung up and hangs in the air.
 *
 *  III · HERO FRAME
 *  S7 4.46–6.14  Low hero angle rising to the mythic pose: he floats above the disc, the cape billowing in the
 *                last of the wind, HERO FRAME + title at 4.56. Caption: «Non è una S. Sul mio pianeta significa
 *                speranza.» (Man of Steel). A heat-vision wink — his eyes flare red and two hairline beams nick the
 *                front of the disc — the cape whip-cracks and furls away, settle.
 *
 *  Source nods: «Look! Up in the sky!…» (radio serial, 1940) paid off by the cut-in · the yellow sun as the source
 *  of his power, the silhouette before the sun (All-Star Superman) · Clark Kent's glasses · the superhero landing
 *  crater (Man of Steel) · the S-shield "it means hope" · heat vision · the cape · the Solar Flare (New 52).
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette — sunlight gold, with Superman's blue & red for the contrail, the shock rings and the cut-in */
const SUN = '#FFC65C';
const SUN_PALE = '#FFE7B0';
const SUN_HOT = '#FFF4DA';
const SUN_DEEP = '#E89A2C';
const FLARE_RED = '#FF4A26';
const DUST = '#4A443C';
const DUST_DARK = '#2E2A25';
const EMBER = '#FF9A3C';
const HEAT = '#FF3420';
const S_BLUE = '#2F6BFF';
const S_RED = '#E8202E';

/* ── camera ─────────────────────────────────────────────────────────────────── */
const SKYWARD_A: CameraPose = { position: [-2.5, 0.95, 3.8], target: [1.4, 4.4, -2.6], fov: 54 };
const SKYWARD_B: CameraPose = { position: [-2.3, 0.9, 3.6], target: [-0.3, 6.0, -2.4], fov: 52 };
/* the sky sun hangs LEFT of the back wall's central fissure: its brass reveal (x = 0, baked architecture) would
   otherwise run straight up into the disc and read as a stick holding the sun */
const SKY_X = -4;
const SUN_A: CameraPose = { position: [0.4, 1.1, 3.6], target: [-3.73, 8.4, -12], fov: 54 };
const SUN_B: CameraPose = { position: [0.25, 1.0, 3.1], target: [-3.74, 8.9, -12], fov: 46 };
const DESCENT_A: CameraPose = { position: [0.25, 1.0, 4.4], target: [0, 2.6, -0.55], fov: 50 };
const DESCENT_B: CameraPose = { position: [0.4, 2.15, 4.6], target: [0, 1.72, -0.55], fov: 44 };
const LAND_A = orbit({ target: [0.08, 1.12, -0.45], yaw: 30, pitch: 8, dist: 3.9, fov: 46 });
const LAND_B = orbit({ target: [0.05, 1.15, -0.5], yaw: 27, pitch: 7, dist: 3.5, fov: 44 });
const CHARGE_A = SHOT.closeUp({ yaw: -9, pitch: 5, dist: 2.75, fov: 36 });
const CHARGE_B = SHOT.closeUp({ yaw: -4, pitch: 4, dist: 2.25, fov: 34, target: [0, 1.55, -0.55] });
const WIDE_A = SHOT.establishing({ dist: 10.2, pitch: 21, fov: 44 });
const WIDE_B = SHOT.establishing({ dist: 11.6, pitch: 24, fov: 46 });
const HERO_A = SHOT.hero({ dist: 3.9, pitch: -8, yaw: 20, fov: 46 });
const HERO_B = SHOT.hero({ dist: 3.5, pitch: -6, yaw: 12, fov: 44 });

/* ── beats (timeline seconds; the director adds its prelude before 0) ──────── */
const T_STREAK = 0.1;
const T_BOOM = 0.5;
const T_ZENITH = 0.94;
const T_S2 = 1.0;
const T_APP = 1.06;
const T_BEAM = 1.8;
const T_S3 = 1.82;
const T_ENTER = 1.84;
const T_BEAM_LAND = 1.96;
const T_CUTIN = 2.04;
const T_GLASSES = 2.4;
const T_HOVER = 2.56;
const T_S4 = 2.62;
const T_LAND = 2.86;
const T_S5 = 3.32;
const T_NOVA = 3.86;
const T_S7 = 4.46;
const T_HERO = 4.56;
const T_CAPTION2 = 4.5;
const T_EYES = 5.22;
const T_SNAP = 5.44;
const T_SETTLE = 5.92;

/* ── Superman's portrait (superman.webp, 640×768) ─────────────────────────────
   image fractions (x from left, y from top) and the same points in slab-local units (portrait window 0.88 × 1.03
   centred at y −0.085, full image width, crop biased to the top) */
const IMG_EYE_L = [0.482, 0.318] as const;
const IMG_EYE_R = [0.539, 0.318] as const;
const FACE_FOCUS = [0.51, 0.33] as const;
const EYES = [
  [-0.016, 0.097],
  [0.034, 0.097],
] as const;
/** The S-shield on his chest (slab-local), its width ≈ 0.31. */
const CHEST = [0.011, -0.11] as const;
const CHEST_SCALE = 0.235;

/* the cape (slab-local): anchored across the back, below the top edge so the seam never peeks over it */
const CAPE_ROWS = 26;
const CAPE_COLS = 12;
const CAPE_LEN = 1.7;
const CAPE_W0 = 0.56;
const CAPE_W1 = 1.5;
const CAPE_Y = 0.72;
const CAPE_Z = -(SLAB.D / 2 + 0.014);
const TAU = Math.PI * 2;

/* shock rings: expansion law shared by the rings, the dust and the table-slab jolts */
const BLUE_R = 9;
const BLUE_DUR = 0.7;
const NOVA_R = 11;
const NOVA_DUR = 1.0;
/** Seconds for a power2.out ring of radius R / duration D to reach distance d. */
const arrival = (d: number, R: number, D: number): number => D * (1 - Math.sqrt(Math.max(0, 1 - Math.min(0.98, d / R))));

/* the flat top of the table (the back edge is bevelled, the front one chamfered) */
const TOP_BACK_Z = TABLE.minZ + 0.12;
const TOP_FRONT_Z = TABLE.chamferZ;

/* the streak's flight: in from the far right, banking low over P1's side, then straight up into the zenith */
const STREAK_PATH = [
  new THREE.Vector3(11.5, 7.6, -9.5),
  new THREE.Vector3(4.2, 4.7, -3.2),
  new THREE.Vector3(-0.9, 3.9, -1.9),
  new THREE.Vector3(-2.6, 5.0, -3.4),
  new THREE.Vector3(-1.2, 7.6, -8.0),
  new THREE.Vector3(0, 9.8, -12.5),
];
/** The yellow sun rises in the depth of the vault, low over the back wall (clear of the key-light rig). */
const SKY_SUN_AT = new THREE.Vector3(SKY_X, 10, -13);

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

/* ── THE YELLOW SUN: a billboard star. Limb-darkened disc with boiling granulation, a streaming corona of slow
   rays and fine filaments. `open` 0→1 grows the disc out of a point (it bursts open), `inten` is brightness. ── */
interface Sun {
  mesh: THREE.Mesh;
  open: FU;
  inten: FU;
}

function makeSun(fx: FxScope, size: number, disc: number, seed: number): Sun {
  const open = uniform(0);
  const inten = uniform(0);
  const t = fx.vfx.simTime;
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const R = open.max(0.002).mul(disc);
  const rn = r.div(R);
  const inside = smoothstep(1.0, 0.975, rn);
  const mu = sqrt(float(1).sub(rn.mul(rn).min(1.0)));
  const q = p.div(R);
  const gran = mx_noise_float(vec3(q.x.mul(6.5), q.y.mul(6.5), t.mul(0.55).add(seed))).mul(0.5).add(0.5);
  const gran2 = mx_noise_float(vec3(q.x.mul(17.0), q.y.mul(17.0), t.mul(0.9).add(seed * 2.0))).mul(0.5).add(0.5);
  const body = mix(color(SUN_DEEP), color(SUN_HOT), mu.pow(0.55)).mul(gran.mul(0.22).add(gran2.mul(0.1)).add(0.82));
  const ang = atan(p.y, p.x);
  const ca = cos(ang);
  const sa = sin(ang);
  const rays = mx_noise_float(vec3(ca.mul(2.6), sa.mul(2.6), r.mul(1.4).sub(t.mul(0.32)).add(seed))).mul(0.5).add(0.5);
  const fils = mx_noise_float(vec3(ca.mul(13.0), sa.mul(13.0), t.mul(0.18).add(seed))).mul(0.5).add(0.5);
  const out = rn.sub(1.0).max(0.0);
  const corona = exp(out.mul(-3.4))
    .mul(rays.mul(0.65).add(0.35))
    .add(exp(out.mul(-1.1)).mul(fils.pow(5.0)).mul(0.9))
    .mul(step(0.995, rn));
  const edge = smoothstep(1.0, 0.7, r);
  // the corona burns red at its root (chromosphere) and gold further out
  const coronaCol = mix(color(FLARE_RED), color(SUN), smoothstep(0.0, 0.35, out));
  mat.colorNode = body.mul(inside).mul(1.15).add(coronaCol.mul(corona).mul(float(1).sub(inside))).mul(inten);
  mat.opacityNode = inside.add(corona.mul(edge)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, open, inten };
}

/* ── the flare's plasma shell: a sphere of boiling sunlight, bright at the rim, see-through in the middle ── */
interface Shell {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeShell(fx: FxScope): Shell {
  const inten = uniform(0);
  const t = fx.vfx.simTime;
  const mat = additiveMat(fx, THREE.FrontSide);
  const n = mx_noise_float(positionLocal.mul(3.2).add(vec3(0, t.mul(-1.4), t.mul(0.7)))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(positionLocal.mul(8.5).add(vec3(t.mul(0.9), 0, 0))).mul(0.5).add(0.5);
  const plasma = n.mul(0.7).add(n2.mul(0.3));
  const f = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(f).pow(2.0);
  const col = mix(color(SUN_DEEP), color(SUN_HOT), plasma.pow(1.4)).add(color(FLARE_RED).mul(rim.pow(3.0)).mul(0.8));
  mat.colorNode = col.mul(rim.mul(1.5).add(plasma.mul(0.25))).mul(inten);
  mat.opacityNode = rim.mul(0.85).add(plasma.pow(3.0).mul(0.3)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the streak's contrail: a camera-facing ribbon over a history of head positions. Red on one edge, blue on
   the other, a white-hot core, tapering to the tail. CPU-rebuilt each frame, zero allocations. ─────────── */
interface Contrail {
  mesh: THREE.Mesh;
  inten: FU;
  reset: (p: THREE.Vector3) => void;
  push: (p: THREE.Vector3, cam: THREE.Vector3) => void;
}

function makeContrail(fx: FxScope, n: number, width: number): Contrail {
  const hist = new Float32Array(n * 3);
  const pos = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = i / (n - 1);
    uvs.set([0, v, 1, v], i * 4);
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);

  const inten = uniform(0);
  const mat = additiveMat(fx);
  const across = uv().x;
  const along = uv().y; // 0 = head, 1 = tail
  const d = abs(across.sub(0.5));
  const edgeCol = mix(color(S_BLUE), color(S_RED), step(0.5, across));
  const core = smoothstep(0.2, 0.0, d);
  const fade = float(1).sub(along).pow(1.6);
  mat.colorNode = mix(edgeCol.mul(1.6), color(SUN_HOT).mul(2.2), core).mul(inten);
  mat.opacityNode = smoothstep(0.5, 0.32, d).mul(fade).mul(inten.min(1.0));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  fx.add(mesh);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const side = new THREE.Vector3();
  const reset = (p: THREE.Vector3): void => {
    for (let i = 0; i < n; i++) hist.set([p.x, p.y, p.z], i * 3);
  };
  const push = (p: THREE.Vector3, cam: THREE.Vector3): void => {
    hist.copyWithin(3, 0, (n - 1) * 3);
    hist[0] = p.x;
    hist[1] = p.y;
    hist[2] = p.z;
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1) * 3;
      const i1 = Math.min(n - 1, i + 1) * 3;
      a.set(hist[i0]!, hist[i0 + 1]!, hist[i0 + 2]!);
      b.set(hist[i1]!, hist[i1 + 1]!, hist[i1 + 2]!);
      tan.subVectors(a, b);
      const k = i * 3;
      toCam.set(cam.x - hist[k]!, cam.y - hist[k + 1]!, cam.z - hist[k + 2]!);
      side.crossVectors(tan, toCam);
      const l = side.length();
      const w = (width * (1 - 0.55 * (i / (n - 1)))) / (l > 1e-6 ? l : 1);
      if (l <= 1e-6) side.set(0, 0, 0);
      const o = i * 6;
      pos[o] = hist[k]! + side.x * w;
      pos[o + 1] = hist[k + 1]! + side.y * w;
      pos[o + 2] = hist[k + 2]! + side.z * w;
      pos[o + 3] = hist[k]! - side.x * w;
      pos[o + 4] = hist[k + 1]! - side.y * w;
      pos[o + 5] = hist[k + 2]! - side.z * w;
    }
    attr.needsUpdate = true;
  };
  return { mesh, inten, reset, push };
}

/* ── a star glint (billboard): hot core + a cross of thin streaks ───────────────────────────────────── */
interface Glint {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeGlint(fx: FxScope, size: number, tint: string): Glint {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const core = smoothstep(0.32, 0.0, r).pow(2.2);
  const h = exp(abs(p.y).mul(-55.0)).mul(float(1).sub(abs(p.x)).max(0.0).pow(2.0));
  const v = exp(abs(p.x).mul(-70.0)).mul(float(1).sub(abs(p.y)).max(0.0).pow(2.5)).mul(0.6);
  const g = core.add(h).add(v);
  mat.colorNode = mix(color(tint), color('#FFFFFF'), core).mul(inten).mul(2.0);
  mat.opacityNode = g.min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── CLARK KENT'S GLASSES: black rectangular frames, a bridge, two temples open, faint lenses ───────── */
function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function makeGlasses(fx: FxScope): THREE.Group {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const frameMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#0D0D10', roughness: 0.22, metalness: 0.25 }));
  const lensMat = fx.track(
    new THREE.MeshStandardNodeMaterial({ color: '#CFE0FF', roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  const W = 0.15;
  const H = 0.1;
  const rim = roundedRect(W, H, 0.028);
  rim.holes.push(roundedRect(W - 0.026, H - 0.024, 0.018));
  const rimGeo = new THREE.ExtrudeGeometry(rim, { depth: 0.014, bevelEnabled: false, curveSegments: 5 });
  rimGeo.translate(0, 0, -0.007);
  const lensGeo = new THREE.ShapeGeometry(roundedRect(W - 0.024, H - 0.022, 0.018), 5);
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(rimGeo, frameMat);
    f.position.x = sx * 0.088;
    group.add(f);
    const l = new THREE.Mesh(lensGeo, lensMat);
    l.position.x = sx * 0.088;
    group.add(l);
    // temple: hinged at the outer corner, swept back
    const hinge = new THREE.Group();
    hinge.position.set(sx * 0.16, 0.028, -0.004);
    hinge.rotation.y = sx * 0.1;
    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.012, 0.31), frameMat);
    temple.position.z = -0.155;
    hinge.add(temple);
    group.add(hinge);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.013, 0.013), frameMat);
  bridge.position.y = 0.022;
  group.add(bridge);
  group.scale.setScalar(1.6);
  for (const m of group.children) m.frustumCulled = false;
  fx.add(group);
  return group;
}

/* ── sunbeam shaft: open cylinder, dense through the middle, slow downward streaks. `reach` 0→1 drops the beam
   from the sky to the ground (bright leading edge). BackSide only: the opaque slab occludes its far wall, so the
   hero is framed by the light instead of washed out by it. ─────────────────────────────────────────────── */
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
  const t = fx.vfx.simTime;
  const mat = additiveMat(fx, THREE.BackSide);
  const v = uv().y; // 0 = ground, 1 = sky
  const edge = float(1).sub(reach);
  const front = smoothstep(edge.sub(0.015), edge.add(0.06), v);
  const head = smoothstep(0.08, 0.0, abs(v.sub(edge))).mul(step(0.001, reach)).mul(smoothstep(1.0, 0.9, reach));
  const top = smoothstep(1.0, 0.8, v);
  const ground = float(1).sub(v).pow(8.0);
  const f = abs(dot(normalView, positionViewDirection));
  const n = mx_noise_float(vec3(positionLocal.x.mul(o.streak), positionLocal.y.mul(0.24).add(t.mul(0.5)).add(o.seed), positionLocal.z.mul(o.streak)));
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

/* ── sun pool: soft radial glow lying flat (pedestal disc, table spill) ──────────────────────────────── */
interface Pool {
  mesh: THREE.Mesh;
  inten: FU;
}

function makePool(fx: FxScope, at: THREE.Vector3, radius: number, tint: string, falloff: number): Pool {
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(tint));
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

/* ── anamorphic flare: a thin horizontal streak with a hot core, billboarded ──────────────────────────── */
interface Streak {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeStreak(fx: FxScope, at: THREE.Vector3, tint: string): Streak {
  const W = 7.5;
  const H = 0.32;
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(tint));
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

/* ── table-wide shock ring: a crisp band of constant world width with a soft halo and a short wake, masked in
   world space to the flat top of the table (past the back edge there is only void). ────────────────────── */
interface Ring {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makeRing(fx: FxScope, at: THREE.Vector3, radius: number, tint: string, bandW = 0.11): Ring {
  const prog = uniform(0);
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(tint));
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(radius * 2);
  const front = prog.mul(radius);
  const d = abs(r.sub(front));
  const bandM = smoothstep(bandW, 0.0, d);
  const halo = smoothstep(bandW * 5, 0.0, d).mul(0.22);
  const wake = smoothstep(front.sub(1.3), front, r).mul(step(r, front)).mul(0.1);
  const life = float(1).sub(prog).pow(1.2);
  const onTable = smoothstep(TABLE.maxX, TABLE.maxX - 0.2, abs(positionWorld.x))
    .mul(smoothstep(TOP_BACK_Z - 0.03, TOP_BACK_Z + 0.07, positionWorld.z))
    .mul(smoothstep(TOP_FRONT_Z + 0.03, TOP_FRONT_Z - 0.12, positionWorld.z));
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

/* ── the S-shield: a double pentagon outline with the S inside ────────────────────────────────────────── */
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

function makeShield(fx: FxScope, parent?: THREE.Object3D): ReturnType<FxScope['glowMaterial']> & { mesh: THREE.Mesh } {
  const glow = fx.glowMaterial({ color: SUN_HOT, intensity: 0, opacity: 1 });
  const geo = new THREE.ShapeGeometry([band(1.0, 0.9), band(0.8, 0.76)]);
  const mesh = new THREE.Mesh(geo, glow.material);
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  const s = new THREE.Mesh(sGlyph(0.078), glow.material);
  s.renderOrder = 18;
  s.frustumCulled = false;
  mesh.add(s); // disposed with its parent (fx.add / fx.remove traverse children)
  fx.add(mesh, parent);
  return { ...glow, mesh };
}

/* ── the cape: a lit, double-sided cloth strip rebuilt on the CPU every frame (377 verts, no allocations). Its
   spine is integrated row by row from a heading (0 = hanging down, π/2 = streaming straight back, π = straight
   up; world-relative), plus a travelling flutter wave, cross ripples, edge curl and a whip pulse (`whip` at
   `whipPos` along the length) for the crack. Headings are clamped in slab space so the cloth never folds
   through the slab. ─────────────────────────────────────────────────────────────────────────────────────── */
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

function makeCape(fx: FxScope, slab: Slab, tint: string): Cape {
  const C = CAPE_COLS + 1;
  const geo = new THREE.PlaneGeometry(1, 1, CAPE_COLS, CAPE_ROWS); // row 0 = shoulders (uv.y 1)
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  posAttr.setUsage(THREE.DynamicDrawUsage);
  nrmAttr.setUsage(THREE.DynamicDrawUsage);
  const P = posAttr.array as Float32Array;
  const N = nrmAttr.array as Float32Array;

  const col: CU = uniform(new THREE.Color(tint));
  const sun: CU = uniform(new THREE.Color(SUN_PALE));
  const em = uniform(0.3);
  const rim = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }));
  const weave = mx_noise_float(vec3(uv().x.mul(9.0), uv().y.mul(3.0), 0.0)).mul(0.08).add(0.92);
  const shoulder = smoothstep(1.0, 0.86, uv().y).mul(0.35).add(0.65);
  mat.colorNode = col.mul(weave).mul(shoulder);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  mat.emissiveNode = col.mul(em).add(sun.mul(fres).mul(rim));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const s: CapeState = { heading: 2.85, bend: -0.15, flutter: 0.2, waves: 1.7, freq: 17, ripple: 0.05, whip: 0, whipPos: -0.3, len: 1, flare: 1, curl: 0.1 };
  let phase = 0;

  const update = (dt: number): void => {
    phase += dt * s.freq;
    const tilt = slab.group.rotation.x + slab.body.rotation.x;
    const stepL = (CAPE_LEN * s.len) / CAPE_ROWS;
    let y = CAPE_Y;
    let z = CAPE_Z;
    for (let i = 0; i <= CAPE_ROWS; i++) {
      const t = i / CAPE_ROWS;
      const sp = (t - s.whipPos) * 5.5;
      const ph = Math.min(2.95, Math.max(0.05, s.heading - tilt + s.bend * t + s.flutter * t * Math.sin(t * s.waves * TAU - phase) + s.whip * Math.exp(-sp * sp)));
      const dy = -Math.cos(ph);
      const dz = -Math.sin(ph);
      const ny = -dz;
      const nz = dy;
      const half = 0.5 * (CAPE_W0 + (CAPE_W1 - CAPE_W0) * t * s.flare);
      const tw = Math.pow(t, 1.25);
      for (let j = 0; j <= CAPE_COLS; j++) {
        const u = (j / CAPE_COLS) * 2 - 1;
        const off = s.ripple * tw * Math.sin(u * 2.7 + t * 6.0 - phase * 1.3) - s.curl * u * u * t;
        const k = (i * C + j) * 3;
        P[k] = u * half;
        P[k + 1] = y + ny * off;
        P[k + 2] = z + nz * off;
      }
      y += dy * stepL;
      z += dz * stepL;
    }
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

/**
 * Jolt a table slab ON THE CUTSCENE TIMELINE (so the speed ramp slows it with everything else): lift + tilt,
 * bounce down. The original transform is captured now and restored on dispose (skip).
 */
function tlJolt(fx: FxScope, tl: gsap.core.Timeline, obj: THREE.Object3D, t: number, o: { height: number; tilt: number; duration: number }): void {
  const p0 = obj.position.clone();
  const r0 = obj.rotation.clone();
  const d = o.duration;
  const rx = (Math.random() - 0.5) * o.tilt;
  const rz = (Math.random() - 0.5) * o.tilt;
  tl.to(obj.position, { y: p0.y + o.height, duration: d * 0.28, ease: 'power2.out' }, t);
  tl.to(obj.rotation, { x: r0.x + rx, z: r0.z + rz, duration: d * 0.28, ease: 'power2.out' }, t);
  tl.to(obj.position, { x: p0.x, y: p0.y, z: p0.z, duration: d * 0.5, ease: 'bounce.out' }, t + d * 0.28);
  tl.to(obj.rotation, { x: r0.x, y: r0.y, z: r0.z, duration: d * 0.5, ease: 'elastic.out(1, 0.4)' }, t + d * 0.28);
  fx.onDispose(() => {
    obj.position.copy(p0);
    obj.rotation.copy(r0);
  });
}

const solarFlare: CinematicDef = {
  id: 'solar-flare',
  title: 'BRILLAMENTO SOLARE',
  subtitle: "Superman — l'alba arriva dall'alto",
  owner: 'superman',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    // cobalt and crimson, lifted towards a neutral cool white / warm red (never periwinkle)
    const BLUE = mixHex(colors.primary, '#E6EEFF', 0.12);
    const RED = mixHex(colors.secondary, '#FF5A4A', 0.15);
    const ground = ctx.pedestalTop.clone();
    const core = rest.position.clone();
    const expo0 = ctx.vfx.baseline.post['exposure'] ?? 1;
    const tmp = new THREE.Vector3();
    const camPos = new THREE.Vector3();

    /* ── build: everything custom is created now (invisible) so its pipeline compiles during the prelude ── */
    const sky = makeSun(fx, 17, 0.4, 0);
    sky.mesh.position.copy(SKY_SUN_AT);
    const nova = makeSun(fx, 4.6, 0.34, 5.1);
    nova.mesh.position.set(core.x, core.y, core.z + 0.2);
    nova.mesh.renderOrder = 25;
    const shell = makeShell(fx);
    shell.mesh.position.copy(core);
    shell.mesh.scale.setScalar(0.01);
    const trail = makeContrail(fx, 46, 0.11);
    const head = makeGlint(fx, 1.1, SUN_PALE);
    const glasses = makeGlasses(fx);
    glasses.position.set(0, -40, 0);
    const shaft = makeShaft(fx, ground, { rTop: 1.0, rBot: 0.9, height: 7, color: SUN, seed: 0, streak: 3.2 });
    const shaftCore = makeShaft(fx, ground, { rTop: 0.42, rBot: 0.36, height: 7, color: SUN_PALE, seed: 7.3, streak: 6 });
    const pool = makePool(fx, new THREE.Vector3(ground.x, ground.y + 0.012, ground.z), 0.95, SUN, 1.4);
    const spill = makePool(fx, new THREE.Vector3(ground.x, 0.05, ground.z + 0.1), 3.4, SUN_DEEP, 2.4);
    const streak = makeStreak(fx, new THREE.Vector3(core.x, 0.6, core.z + 0.45), SUN);
    const brand = makeShield(fx);
    brand.mesh.rotation.x = -Math.PI / 2; // shape +y → world −z: the point faces the camera, the S reads upright
    brand.mesh.position.set(ground.x, ground.y + 0.014, ground.z + 0.04);
    brand.mesh.scale.setScalar(0.92);
    // the S on his chest, glowing on the glass (rides the slab body)
    const chest = makeShield(fx, slab.body);
    chest.mesh.position.set(CHEST[0], CHEST[1], SLAB.D / 2 + 0.022);
    chest.mesh.scale.setScalar(CHEST_SCALE);
    chest.mesh.renderOrder = 29;
    const blueRing = makeRing(fx, new THREE.Vector3(ground.x, 0.07, ground.z), BLUE_R, BLUE);
    const novaRing = makeRing(fx, new THREE.Vector3(ground.x, 0.075, ground.z), NOVA_R, RED, 0.14);
    const goldRing = makeRing(fx, new THREE.Vector3(ground.x, 0.08, ground.z), NOVA_R, SUN, 0.08);
    const CAPE = mixHex(colors.secondary, '#A30D1C', 0.3);
    const cape = makeCape(fx, slab, CAPE);
    const cs = cape.s;
    fx.add(cape.mesh).position.set(0, -40, 0);
    let capeOn = true;
    fx.onUpdate((dt) => {
      if (capeOn) cape.update(dt);
    });

    // billboards face the camera; the streak head flies its path and drags the contrail
    const flight = new THREE.CatmullRomCurve3(STREAK_PATH, false, 'centripetal');
    // cache the arc lengths now at the SAME division count getPointAt() asks for, so the per-frame lookup never
    // rebuilds (and reallocates) the table
    flight.arcLengthDivisions = 220;
    flight.getLengths();
    const fly = { u: 0, on: 0 };
    const billboards = [sky.mesh, nova.mesh, head.mesh, streak.mesh];
    fx.onUpdate(() => {
      const q = fx.camera.quaternion;
      for (const m of billboards) m.quaternion.copy(q);
      if (fly.on > 0) {
        flight.getPointAt(Math.min(1, Math.max(0, fly.u)), head.mesh.position);
        fx.camera.getWorldPosition(camPos);
        trail.push(head.mesh.position, camPos);
      }
    });

    // Clark's glasses: a tumbling fall through the beam onto the disc, then the landing blast flings them
    const G_FROM = new THREE.Vector3(core.x + 0.2, core.y + 3.9, core.z + 0.75);
    const G_LAND = new THREE.Vector3(ground.x + 0.46, ground.y + 0.083, ground.z + 0.66);
    const G_REST_RX = -0.25;
    const G_REST_RY = 0.55;
    const gfall = { p: 0, fling: 0 };
    let glassesOn = false;
    fx.onUpdate(() => {
      if (!glassesOn) return;
      const p = gfall.p;
      const k = 1 - p;
      const f = gfall.fling;
      glasses.position.set(
        G_FROM.x + (G_LAND.x - G_FROM.x) * p + 0.12 * Math.sin(p * 7.0) * k + f * 2.2,
        G_FROM.y + (G_LAND.y - G_FROM.y) * p + f * 1.6 - f * f * 2.2,
        G_FROM.z + (G_LAND.z - G_FROM.z) * p - f * 1.1,
      );
      glasses.rotation.set(G_REST_RX + k * k * 9.0 + f * 11, G_REST_RY + k * 5.5 + f * 6, k * k * 3.0 + f * 4);
    });

    tl.call(
      () => {
        for (const m of [blueRing.mesh, novaRing.mesh, goldRing.mesh, streak.mesh, brand.mesh, pool.mesh, spill.mesh, shell.mesh, nova.mesh]) m.visible = false;
      },
      [],
      0.02,
    );

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.7, key: 0.15, duration: 0.35 });
    tl.call(() => {
      rig.breathing = 0.25;
      fx.key({ color: '#8EA2C8', angle: 0.18, duration: 0.3 });
      fx.post('vignette', 0.95, 0.4);
      fx.post('edgeGlow', 0, 0.3);
    }, [], 0);

    /* S1 · look, up in the sky! */
    c.shot(0, SKYWARD_A, { to: SKYWARD_B, hold: T_S2, ease: 'sine.inOut', roll: 0.05, rollTo: -0.02 });
    c.caption(0.1, {
      line: 'Guardate, lassù nel cielo! È un uccello? È un aereo?',
      original: "Look! Up in the sky! It's a bird! It's a plane!",
      cps: 46,
      hold: 0.55,
    });
    tl.call(() => {
      flight.getPointAt(0, tmp);
      trail.reset(tmp);
      fly.on = 1;
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.55 });
    }, [], T_STREAK);
    tl.set(head.inten, { value: 1.6 }, T_STREAK);
    tl.set(trail.inten, { value: 1.2 }, T_STREAK);
    tl.fromTo(fly, { u: 0 }, { u: 0.5, duration: T_BOOM - T_STREAK, ease: 'none', immediateRender: false }, T_STREAK);
    tl.to(fly, { u: 1, duration: T_ZENITH - T_BOOM, ease: 'power2.out' }, T_BOOM);
    // the sonic boom as he banks: a vapour ring and a thunder crack
    tl.call(() => {
      flight.getPointAt(0.5, tmp);
      fx.shockwave(tmp, { color: '#E9EEF8', radius: 1.6, duration: 0.42, facing: 'camera', intensity: 1.6, thickness: 0.05 });
      fx.shockwave(tmp, { color: SUN_PALE, radius: 0.8, duration: 0.25, facing: 'camera', intensity: 2.4, thickness: 0.12 });
      fx.burst({
        count: 26,
        at: tmp,
        ring: { radius: [0.3, 0.6], axis: 'z' },
        velocity: { radial: [0.8, 1.8] },
        life: [0.45, 0.8],
        size: [0.16, 0.34],
        endScale: 2.2,
        color: ['#8A8F99', '#5E6168'],
        drag: 2.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
      fx.sfx('mythic_thunder', { volume: 0.32, rate: 1.45 });
      fx.shake(0.12);
    }, [], T_BOOM);
    tl.to(head.inten, { value: 2.6, duration: 0.1 }, T_BOOM);
    tl.to(head.inten, { value: 1.3, duration: 0.25 }, T_BOOM + 0.1);
    // …and climbs into the zenith, where he twinkles like a star
    tl.call(() => fx.sfx('mythic_star', { volume: 0.42, rate: 1.15 }), [], T_ZENITH - 0.08);
    tl.to(head.inten, { value: 3.2, duration: 0.06 }, T_ZENITH - 0.06);
    tl.fromTo(head.mesh.scale, { x: 1, y: 1 }, { x: 1.8, y: 1.8, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_ZENITH - 0.06);

    /* S2 · the yellow sun — and him, before it */
    c.shot(T_S2, SUN_A, { to: SUN_B, hold: T_S3 - T_S2, ease: 'sine.out', roll: -0.04, rollTo: 0.01 });
    tl.call(() => {
      fly.on = 0;
      head.mesh.visible = false;
      trail.mesh.visible = false;
      fx.sfx('vfx_aura', { volume: 0.5, rate: 0.8 });
      fx.sfx('rarity_epic', { volume: 0.32, rate: 1.05 });
      fx.post('exposure', expo0 * 0.86, 0.3);
      fx.haze(SUN, 0.35, 1.0);
      fx.edgeGlow(SUN_DEEP, 0.25, 0.3);
      fx.flash(SUN, 0.12, 0.25);
      // kill the key light's volumetric cone: looking up along it, it reads as a stick under the sun
      fx.key({ intensity: 0, duration: 0.06 });
    }, [], T_S2);
    tl.fromTo(sky.open, { value: 0.05 }, { value: 1, duration: 0.42, ease: 'expo.out', immediateRender: false }, T_S2);
    tl.fromTo(sky.inten, { value: 0 }, { value: 1.5, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_S2);
    tl.to(sky.inten, { value: 1.1, duration: 0.5, ease: 'sine.out' }, T_S2 + 0.12);
    const giant = c.apparition(T_APP, {
      look: 'ink',
      colorA: '#0A1A4A',
      colorB: '#FFD98A',
      at: [0.4 + (SKY_X - 0.4) * (14.1 / 16.6), 9.3, -10.5],
      height: 7.4,
      from: 'center',
      in: 0.42,
      hold: 0.34,
      out: 0.06,
      rise: 0.35,
      scaleFrom: 0.9,
      opacity: 0.96,
      intensity: 1.05,
    });
    tl.to(giant.warp, { value: 0.25, duration: 0.4, ease: 'sine.inOut' }, T_APP + 0.5);
    // the sunbeam falls on the cut to the descent (its head already on the way down)
    tl.set(shaft.inten, { value: 0.9 }, T_BEAM);
    tl.set(shaftCore.inten, { value: 1.3 }, T_BEAM);
    tl.fromTo(shaft.reach, { value: 0.3 }, { value: 1, duration: T_BEAM_LAND - T_BEAM, ease: 'power1.in', immediateRender: false }, T_BEAM);
    tl.fromTo(shaftCore.reach, { value: 0.26 }, { value: 1, duration: T_BEAM_LAND - T_BEAM - 0.02, ease: 'power1.in', immediateRender: false }, T_BEAM + 0.02);
    // hard cut: the sun and the giant belong to the sky shot only
    tl.set(giant.mesh, { visible: false }, T_S3);
    tl.set(sky.inten, { value: 0 }, T_S3);
    tl.call(() => fx.remove(sky.mesh), [], T_S3 + 0.05);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════════════ */

    /* S3 · the descent, the glasses, «È SUPERMAN!» */
    c.shot(T_S3, DESCENT_A, { to: DESCENT_B, hold: T_S4 - T_S3, ease: 'sine.inOut' });
    tl.call(() => {
      fx.edgeGlow(SUN_DEEP, 0.1, 0.3);
      fx.remove(head.mesh);
      fx.remove(trail.mesh);
    }, [], T_S3);
    // the sunbeam lands
    tl.call(() => {
      pool.mesh.visible = true;
      spill.mesh.visible = true;
      fx.post('exposure', expo0 * 1.0, 0.25);
      fx.key({ color: SUN, intensity: 1.6, angle: 0.19, duration: 0.18 });
      fx.pedestalGlow(SUN, 4, 0.2);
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
    }, [], T_BEAM_LAND);
    tl.fromTo(pool.inten, { value: 0 }, { value: 1.6, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_BEAM_LAND);
    tl.to(pool.inten, { value: 0.7, duration: 0.5, ease: 'sine.out' }, T_BEAM_LAND + 0.12);
    tl.fromTo(spill.inten, { value: 0 }, { value: 0.3, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_BEAM_LAND);
    const motesStop = { fn: null as (() => void) | null };
    tl.call(() => {
      motesStop.fn = fx.stream({
        rate: 70,
        count: 0,
        at: [ground.x, 2.6, ground.z],
        spread: [0.85, 2.2, 0.85],
        velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.04, 0.18] },
        life: [0.7, 1.1],
        size: [0.015, 0.035],
        color: [SUN_PALE, SUN_HOT, SUN],
        drag: 0.4,
        shape: 'dot',
        intensity: [1.6, 3],
      });
    }, [], T_BEAM_LAND);

    // the slab descends inside the beam, calm and heroic, turning to face us, glass tipped to the low camera
    reveal(ctx, tl, T_ENTER);
    const hoverY = rest.position.y + 0.3;
    tl.fromTo(
      slab.group.position,
      { x: rest.position.x, y: rest.position.y + 4.6, z: rest.position.z - 0.35 },
      { x: rest.position.x, y: hoverY, z: rest.position.z, duration: T_HOVER - T_ENTER, ease: 'power2.out', immediateRender: false },
      T_ENTER,
    );
    tl.fromTo(
      slab.group.rotation,
      { y: rest.rotation.y - 0.4, z: rest.rotation.z + 0.04 },
      { y: rest.rotation.y, z: rest.rotation.z, duration: T_HOVER - T_ENTER + 0.05, ease: 'power2.out', immediateRender: false },
      T_ENTER,
    );
    tl.fromTo(
      slab.group.rotation,
      { x: rest.rotation.x + 0.5 },
      { x: rest.rotation.x + 0.1, duration: T_HOVER - T_ENTER, ease: 'power1.out', immediateRender: false },
      T_ENTER,
    );
    let followStop: (() => void) | null = null;
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.6 });
      const l = fx.light(slab.group.position, { color: SUN_PALE, intensity: 2.5, attack: 0.3, duration: 1.0, distance: 5 });
      followStop = fx.onUpdate(() => {
        const p = slab.group.position;
        l.position.set(p.x, p.y + 0.9, p.z + 1.5);
      });
    }, [], T_ENTER);
    // small sun-flares glinting off the frame on the way down
    for (const [t, x, y] of [
      [T_ENTER + 0.2, 0.5, 0.8],
      [T_ENTER + 0.4, -0.5, 0.55],
    ] as const) {
      tl.call(() => {
        const at = slabPoint(ctx, x, y, 0.08, tmp);
        fx.burst({ count: 1, at, life: 0.32, size: 0.34, endScale: 0.15, color: SUN_HOT, shape: 'star', spin: 2, intensity: 4 });
      }, [], t);
    }
    // the cape streams straight up while he falls fast, then sinks back into a slow billow as he slows
    tl.call(() => {
      fx.add(cape.mesh, slab.body);
      cape.mesh.position.set(0, 0, 0);
    }, [], T_ENTER);
    tl.to(cape.rim, { value: 0.9, duration: 0.3, ease: 'power2.out' }, T_ENTER);
    tl.to(cs, { heading: 2.72, bend: -0.18, flutter: 0.26, waves: 1.4, freq: 13, ripple: 0.06, duration: 0.4, ease: 'sine.inOut' }, T_ENTER);
    tl.to(cs, { heading: 2.0, bend: -0.5, flutter: 0.3, waves: 1.15, freq: 7, ripple: 0.065, duration: T_S4 - T_ENTER - 0.4, ease: 'sine.inOut' }, T_ENTER + 0.4);

    // Clark Kent's glasses tumble down ahead of him and land on the disc with a tiny click
    tl.call(() => {
      glassesOn = true;
    }, [], T_ENTER);
    tl.fromTo(gfall, { p: 0 }, { p: 1, duration: T_GLASSES - T_ENTER, ease: 'power2.in', immediateRender: false }, T_ENTER);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.4, rate: 1.5 });
      fx.sfx('ui_click', { volume: 0.25, rate: 1.7, delay: 0.06 });
      glasses.getWorldPosition(tmp);
      tmp.y += 0.08;
      fx.burst({ count: 1, at: tmp, life: 0.26, size: 0.26, endScale: 0.2, color: SUN_HOT, shape: 'star', spin: 3, intensity: 3.6 });
      fx.burst({
        count: 5,
        at: [G_LAND.x, ground.y + 0.02, G_LAND.z],
        ring: { radius: [0.05, 0.15] },
        velocity: { radial: [0.2, 0.5], dir: [0, 1, 0], cone: 0.4, speed: [0.05, 0.15] },
        life: [0.5, 0.8],
        size: [0.06, 0.12],
        endScale: 2,
        color: [DUST, DUST_DARK],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
    }, [], T_GLASSES);
    // the glint of the sun on a lens mid-fall
    tl.call(() => {
      glasses.getWorldPosition(tmp);
      fx.burst({ count: 1, at: tmp, life: 0.22, size: 0.3, endScale: 0.2, color: SUN_PALE, shape: 'star', spin: 2, intensity: 4 });
    }, [], T_ENTER + 0.3);

    // the cut-in: the face, eyes kindling heat-vision red — «È SUPERMAN!»
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.7,
      height: 0.25,
      slant: -4,
      label: 'È SUPERMAN!',
      sublabel: "no, non è un aereo",
      labelFont: 'display',
      colorA: '#0B2A78',
      colorB: '#FFCF3A',
      in: 0.12,
      hold: 0.34,
      out: 0.12,
      seed: 7,
    });
    {
      const glows: HTMLDivElement[] = [];
      const w = band.geom.imgW * 0.085;
      const h = band.geom.imgH * 0.046;
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #FFE0D0 18%, rgba(255,60,30,1) 42%, rgba(255,20,10,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const tOn = T_CUTIN + 0.2;
      tl.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1.15, duration: 0.1, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.5, duration: 0.18, ease: 'sine.inOut' }, tOn + 0.1);
    }
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.4, rate: 0.95 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 });
    }, [], T_CUTIN);
    tl.call(() => fx.sfx('mythic_laser', { volume: 0.12, rate: 1.8 }), [], T_CUTIN + 0.2);

    /* S4 · the superhero landing */
    c.shot(T_S4, LAND_A, { to: LAND_B, hold: T_S5 - T_S4, ease: 'power2.out', roll: -0.06, rollTo: -0.01 });
    tl.call(() => motesStop.fn?.(), [], T_S4);
    // the beam steps back for the landing frame (the slab, not the light, is the subject)
    tl.to(shaft.inten, { value: 0.55, duration: 0.08 }, T_S4);
    tl.to(shaftCore.opac, { value: 0.35, duration: 0.08 }, T_S4);
    // the cut cheats him back up into the air: he drops in from the top of the frame and plants it — in slow
    // motion until the very instant of contact
    tl.call(() => followStop?.(), [], T_S4);
    tl.set(slab.group.position, { y: rest.position.y + 0.95 }, T_S4);
    tl.set(slab.group.rotation, { x: rest.rotation.x + 0.14 }, T_S4);
    c.ramp(T_S4 + 0.03, 0.3, { in: 0.05, hold: 0.2, out: 0.1 });
    tl.to(slab.group.position, { y: rest.position.y, duration: T_LAND - T_S4, ease: 'power2.in' }, T_S4);
    tl.to(slab.group.rotation, { x: rest.rotation.x, duration: T_LAND - T_S4, ease: 'power1.in' }, T_S4);
    tl.to(cs, { heading: 2.6, bend: -0.2, freq: 15, duration: 0.08, ease: 'power2.out' }, T_S4);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.5, rate: 0.75 }), [], T_S4 + 0.02);

    /* TOUCH-DOWN */
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.85, rate: 0.7 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 1.1 });
      fx.hitStop(0.09, 0.04);
      fx.shake(0.5);
      fx.fov(5);
      fx.flash(SUN_HOT, 0.08, 0.1);
      fx.post('saturation', 1.1, 0.2);
      fx.haze(SUN_HOT, 0.1, 0.8);
      fx.pedestalKick(12, 1.0);
      fx.key({ intensity: 1.7, duration: 0.06 });
      fx.light([core.x - 1.4, 1.15, core.z + 1.6], { color: SUN_HOT, intensity: 3, duration: 0.5, distance: 6 });
      slab.pulse(2.4, 0.6);
      streak.mesh.visible = true;
      brand.mesh.visible = true;
      // the crater: the disc cracks under him
      fx.crack([ground.x, ground.y + 0.008, ground.z + 0.1], { color: '#FF7A2A', radius: 0.95, duration: 1.0, intensity: 3.2, scale: 3.2 });
      fx.shockwave([ground.x, ground.y + 0.02, ground.z], { color: SUN_HOT, radius: 1.5, duration: 0.3, thickness: 0.1, intensity: 4 });
      blueRing.mesh.visible = true;
      blueRing.inten.value = 3.0;
      fx.tween(blueRing.prog, { value: 1, duration: BLUE_DUR, ease: 'power2.out', onComplete: () => fx.remove(blueRing.mesh) });
      for (const s of ctx.tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - ground.x, p.z - ground.z);
        if (d > BLUE_R) continue;
        fx.jolt(s.group, { height: 0.07 + 0.08 * (1 - d / BLUE_R), tilt: 0.06, duration: 0.38, delay: arrival(d, BLUE_R, BLUE_DUR) });
      }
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
      // debris kicked out of the crater
      fx.burst({
        count: 24,
        at: [ground.x, ground.y + 0.05, ground.z + 0.2],
        spread: [0.5, 0.02, 0.4],
        velocity: { dir: [0, 1, 0.4], cone: 0.8, speed: [1.2, 2.8] },
        life: [0.5, 0.8],
        size: [0.03, 0.07],
        color: ['#3A3833', '#6B655C', '#CFC7B8'],
        gravity: 7,
        drag: 0.6,
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 1,
      });
    }, [], T_LAND);
    squash(ctx, tl, T_LAND, 0.07, 0.36);
    tl.to(slab.body.position, { y: -0.06, duration: 0.06, ease: 'power2.out' }, T_LAND);
    tl.to(slab.body.position, { y: 0, duration: 0.42, ease: 'elastic.out(1, 0.5)' }, T_LAND + 0.06);
    // the blast blows the cape straight back, flapping hard
    tl.to(cs, { heading: 1.62, bend: -0.12, flutter: 0.26, waves: 1.9, freq: 26, ripple: 0.09, duration: 0.12, ease: 'power3.out' }, T_LAND);
    tl.to(cape.rim, { value: 1.3, duration: 0.05 }, T_LAND);
    tl.to(cape.rim, { value: 0.55, duration: 0.3, ease: 'power2.out' }, T_LAND + 0.05);
    tl.to(cs, { heading: 1.2, bend: -0.3, flutter: 0.22, freq: 10, duration: 0.3, ease: 'sine.out' }, T_LAND + 0.15);
    // the glasses are flung off the disc
    tl.fromTo(gfall, { fling: 0 }, { fling: 1, duration: 0.5, ease: 'power1.out', immediateRender: false }, T_LAND + 0.01);
    tl.call(() => {
      glassesOn = false;
      fx.remove(glasses);
    }, [], T_LAND + 0.52);
    // anamorphic sun-flare along the contact
    tl.fromTo(streak.mesh.scale, { x: 0.25 }, { x: 1, duration: 0.18, ease: 'expo.out', immediateRender: false }, T_LAND);
    tl.fromTo(streak.inten, { value: 3 }, { value: 0, duration: 0.42, ease: 'power2.in', immediateRender: false }, T_LAND);
    // the S-shield branded on the pedestal: white-hot gold that cools to red
    tl.set(brand.intensity, { value: 4.5 }, T_LAND);
    tl.to(brand.color.value, { r: 1, g: 0.78, b: 0.36, duration: 0.25, ease: 'none' }, T_LAND + 0.04);
    tl.to(brand.color.value, { r: 0.82, g: 0.07, b: 0.18, duration: 0.4, ease: 'sine.inOut' }, T_LAND + 0.29);
    tl.to(brand.intensity, { value: 2, duration: 0.5, ease: 'power1.out' }, T_LAND + 0.04);
    tl.to(brand.opacity, { value: 0, duration: 0.18, ease: 'power2.in' }, T_S5 - 0.12);
    // the sunbeam answers the impact, then bows out: the next shot is his
    tl.to(shaft.inten, { value: 0.9, duration: 0.05 }, T_LAND);
    tl.to(shaftCore.mesh.scale, { x: 0.62, z: 0.62, duration: 0.3, ease: 'power2.out' }, T_LAND);
    tl.to(pool.inten, { value: 1.8, duration: 0.05 }, T_LAND);
    tl.to(pool.inten, { value: 0.8, duration: 0.4, ease: 'power2.out' }, T_LAND + 0.06);
    tl.to(shaftCore.opac, { value: 0, duration: 0.3, ease: 'power1.in' }, T_LAND + 0.1);
    tl.to(shaft.opac, { value: 0, duration: 0.35, ease: 'power2.in' }, T_S5 - 0.3);
    tl.to([pool.inten, spill.inten], { value: 0, duration: 0.3, ease: 'power2.in' }, T_S5 - 0.25);
    tl.call(() => {
      for (const m of [shaft.mesh, shaftCore.mesh, pool.mesh, spill.mesh, streak.mesh, brand.mesh]) fx.remove(m);
    }, [], T_S5 + 0.02);

    /* S5 · he drinks the light: the vault goes dark, sunlight converges into the S on his chest */
    c.shot(T_S5, CHARGE_A, { to: CHARGE_B, hold: T_NOVA - T_S5, ease: 'power1.in', roll: 0.03, rollTo: 0 });
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.6, rate: 0.9 });
      fx.ambience(0.03, 0.3);
      fx.post('exposure', expo0 * 0.82, 0.3);
      fx.key({ color: SUN_PALE, intensity: 0.8, angle: 0.14, duration: 0.25 });
      fx.pedestalGlow(SUN_DEEP, 2, 0.3);
      fx.edgeGlow(SUN_DEEP, 0.3, 0.4);
    }, [], T_S5);
    // he lifts off the disc, chest out
    tl.to(slab.group.position, { y: rest.position.y + 0.16, duration: T_NOVA - T_S5, ease: 'sine.inOut' }, T_S5);
    tl.to(slab.body.rotation, { x: -0.05, duration: T_NOVA - T_S5, ease: 'sine.inOut' }, T_S5);
    rattle(ctx, tl, T_S5 + 0.3, 0.008, 0.22, 7);
    tl.to(cs, { heading: 2.45, bend: -0.2, flutter: 0.32, waves: 1.6, freq: 18, ripple: 0.07, duration: 0.3, ease: 'power2.out' }, T_S5);
    tl.to(cape.rim, { value: 1.1, duration: 0.4 }, T_S5);
    // the S kindles: gold → white-hot
    tl.fromTo(chest.intensity, { value: 0 }, { value: 1.2, duration: 0.25, ease: 'power2.in', immediateRender: false }, T_S5 + 0.04);
    tl.to(chest.intensity, { value: 6, duration: T_NOVA - T_S5 - 0.29, ease: 'power3.in' }, T_S5 + 0.29);
    tl.fromTo(chest.color.value, { r: 1, g: 0.62, b: 0.2 }, { r: 1, g: 0.97, b: 0.88, duration: T_NOVA - T_S5, ease: 'power2.in', immediateRender: false }, T_S5);
    // sunlight converging from everywhere into the shield
    for (const [t, r, n] of [
      [T_S5 + 0.02, 2.4, 44],
      [T_S5 + 0.16, 2.0, 56],
      [T_S5 + 0.3, 1.6, 64],
    ] as const) {
      tl.call(() => {
        const at = slabPoint(ctx, CHEST[0], CHEST[1], 0.1, tmp);
        const life = 0.3;
        fx.burst({
          count: n,
          at,
          ring: { radius: [r * 0.9, r * 1.1], axis: 'z' },
          velocity: { radial: [-(r / life) * 1.0, -(r / life) * 0.92] },
          life: [life * 0.95, life],
          size: [0.02, 0.04],
          color: [SUN_HOT, SUN, SUN_PALE],
          shape: 'spark',
          stretch: 0.06,
          hot: 0.8,
          intensity: 3.2,
        });
        fx.burst({
          count: Math.round(n * 0.5),
          at,
          spread: r,
          velocity: { radial: [-(r / 0.5) * 0.7, -(r / 0.5) * 0.5] },
          life: [0.4, 0.5],
          size: [0.012, 0.025],
          color: [SUN_PALE, '#FFFFFF'],
          shape: 'dot',
          intensity: 2.4,
        });
      }, [], t);
    }
    tl.call(() => {
      const at = slabPoint(ctx, CHEST[0], CHEST[1], 0.12, tmp);
      fx.light(at, { color: SUN, intensity: 4, attack: 0.4, duration: 0.6, distance: 3 });
    }, [], T_S5 + 0.05);

    tl.call(() => {
      const at = slabPoint(ctx, CHEST[0], CHEST[1], 0.13, tmp);
      fx.burst({ count: 1, at, life: 0.22, size: 0.5, endScale: 1.4, color: SUN_PALE, shape: 'star', spin: 1.5, intensity: 4 });
      fx.burst({ count: 1, at, life: 0.2, size: 0.12, endScale: 3, color: SUN, shape: 'ring', intensity: 2.5 });
    }, [], T_NOVA - 0.16);

    /* S6 · SOLAR FLARE — every ray of stored sunlight released at once */
    c.shot(T_NOVA, WIDE_A, { to: WIDE_B, hold: T_S7 - T_NOVA, ease: 'expo.out' });
    c.ramp(T_NOVA + 0.08, 0.3, { in: 0.06, hold: 0.38, out: 0.28 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_explosion', { volume: 1 });
      fx.sfx('card_place', { volume: 0.4, rate: 0.9, delay: 0.55 });
      fx.sfx('card_place', { volume: 0.35, rate: 1.1, delay: 0.75 });
      fx.hitStop(0.06, 0.05);
      fx.flash(SUN_PALE, 0.32, 0.22);
      fx.shake(0.75);
      fx.fov(8);
      fx.ambience(0.6, 0.05);
      fx.post('exposure', expo0 * 1.05, 0.1);
      fx.post('saturation', 1.15, 0.2);
      fx.post('chroma', 0.008, 0.05);
      fx.haze(SUN, 0.8, 0.8);
      fx.edgeGlow(SUN, 0.45, 0.06);
      fx.key({ color: SUN, intensity: 2.2, angle: 0.5, duration: 0.05 });
      fx.pedestalGlow(SUN, 7, 0.05);
      fx.pedestalKick(30, 1.6);
      fx.light(core, { color: SUN, intensity: 60, duration: 0.9, distance: 16 });
      fx.light([ground.x, 0.6, ground.z + 2.5], { color: FLARE_RED, intensity: 30, duration: 1.0, distance: 14 });
      fx.shock(core, { strength: 0.035, duration: 0.6, radius: 1.0 });
      slab.pulse(5, 0.8);
      shell.mesh.visible = true;
      nova.mesh.visible = true;
      novaRing.mesh.visible = true;
      goldRing.mesh.visible = true;
      // the sun's spray: sparks, embers
      fx.burst({
        count: 140,
        at: core,
        spread: 0.2,
        velocity: { radial: [5, 12] },
        life: [0.3, 0.6],
        size: [0.025, 0.055],
        color: [SUN_HOT, SUN, FLARE_RED],
        drag: 1.6,
        gravity: 2,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.6,
      });
      fx.burst({
        count: 50,
        at: core,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [2, 5] },
        life: [0.8, 1.3],
        size: [0.02, 0.04],
        color: [EMBER, SUN, SUN_PALE],
        gravity: 3,
        drag: 1.1,
        shape: 'ember',
        intensity: 3,
      });
      // solar prominence rays
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + 0.2;
        const len = 2.6 + Math.random() * 1.6;
        const to: [number, number, number] = [core.x + Math.cos(a) * len, core.y + Math.sin(a) * len * 0.75, core.z + 0.3];
        fx.beam(core, to, { color: i % 2 ? SUN : FLARE_RED, width: 0.05, duration: 0.42, intensity: 3.2, attack: 0.04 });
      }
    }, [], T_NOVA);
    tl.fromTo(shell.mesh.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 5, y: 5, z: 5, duration: 0.7, ease: 'expo.out', immediateRender: false }, T_NOVA);
    tl.fromTo(shell.inten, { value: 2.4 }, { value: 0, duration: 0.7, ease: 'power2.in', immediateRender: false }, T_NOVA);
    tl.fromTo(nova.open, { value: 0.1 }, { value: 1, duration: 0.3, ease: 'expo.out', immediateRender: false }, T_NOVA);
    tl.fromTo(nova.inten, { value: 2.4 }, { value: 0, duration: 0.42, ease: 'power2.in', immediateRender: false }, T_NOVA);
    tl.fromTo(nova.mesh.scale, { x: 1, y: 1 }, { x: 1.5, y: 1.5, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_NOVA);
    tl.to(chest.intensity, { value: 0, duration: 0.3, ease: 'power2.out' }, T_NOVA + 0.02);
    tl.set(novaRing.inten, { value: 3.4 }, T_NOVA);
    tl.set(goldRing.inten, { value: 3.0 }, T_NOVA);
    tl.fromTo(novaRing.prog, { value: 0 }, { value: 1, duration: NOVA_DUR, ease: 'power2.out', immediateRender: false }, T_NOVA);
    tl.fromTo(goldRing.prog, { value: 0 }, { value: 1, duration: NOVA_DUR * 0.85, ease: 'power2.out', immediateRender: false }, T_NOVA + 0.06);
    tl.call(() => {
      for (const m of [shell.mesh, nova.mesh, novaRing.mesh, goldRing.mesh]) fx.remove(m);
    }, [], T_NOVA + NOVA_DUR + 0.08);
    // every slab on the table is flung up and hangs in the slow motion
    for (const s of ctx.tableSlabs) {
      const p = s.group.position;
      const d = Math.hypot(p.x - ground.x, p.z - ground.z);
      tlJolt(fx, tl, s.group, T_NOVA + arrival(d, NOVA_R, NOVA_DUR), { height: 0.55 + Math.random() * 0.3, tilt: 0.5, duration: 0.62 });
    }
    // the blast blows the cape straight back
    tl.to(cs, { heading: 1.55, bend: -0.1, flutter: 0.28, waves: 2.0, freq: 30, ripple: 0.1, duration: 0.1, ease: 'power3.out' }, T_NOVA);
    tl.to(slab.body.rotation, { x: 0, duration: 0.3, ease: 'power2.out' }, T_NOVA);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════════════ */
    c.shot(T_S7, HERO_A, { to: HERO_B, hold: 0.5, ease: 'power2.out', roll: -0.04, rollTo: 0 });
    c.move(T_S7 + 0.5, SHOT.mythic(), T_SETTLE - T_S7 - 0.4, 'power2.inOut');
    c.lightsUp(T_S7, { ambience: 0.36, exposure: 0.98, key: 1.1, duration: 0.3 });
    tl.call(() => {
      fx.post('chroma', 0, 0.3);
      fx.post('vignette', 0.9, 0.3);
      fx.edgeGlow(SUN, 0.08, 0.4);
      fx.key({ color: mixHex(SUN, '#FFE9CF', 0.5), angle: 0.24, duration: 0.4 });
      fx.pedestalGlow(SUN, 1.4, 0.3);
      // embers rise around the card — from behind it, never across the portrait
      fx.stream({
        rate: 36,
        duration: 0.5,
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
      fx.sfx('mythic_wings', { volume: 0.26, rate: 0.85 });
    }, [], T_S7);
    // he floats down to his place
    tl.to(slab.group.position, { y: rest.position.y + 0.06, duration: T_SETTLE - T_S7, ease: 'sine.inOut' }, T_S7);
    // the cape billows in the last of the wind
    tl.to(cs, { heading: 1.05, bend: -0.3, flutter: 0.36, waves: 1.3, freq: 8, ripple: 0.08, duration: 0.4, ease: 'sine.out' }, T_S7);
    tl.to(cape.rim, { value: 0.7, duration: 0.4 }, T_S7);
    c.heroFrame(T_HERO, { color: '#E6B84C' });
    c.caption(T_CAPTION2, {
      speaker: 'Superman',
      line: 'Non è una S. Sul mio pianeta significa speranza.',
      original: "It's not an S. On my world, it means hope.",
      cps: 58,
      hold: 0.5,
    });

    /* heat-vision wink: his eyes flare red… */
    tl.call(() => {
      const mid = slabPoint(ctx, (EYES[0][0] + EYES[1][0]) / 2, EYES[0][1], 0.11, tmp);
      fx.burst({ count: 1, at: mid, life: 0.3, size: 0.22, endScale: 0.3, color: HEAT, shape: 'star', spin: 1.2, intensity: 4 });
      fx.burst({ count: 1, at: mid, life: 0.3, size: 0.16, endScale: 0.7, color: HEAT, shape: 'dot', intensity: 1.8 });
      for (const [x, y] of EYES) {
        const eye = slabPoint(ctx, x, y, 0.1, tmp);
        fx.burst({ count: 1, at: eye, life: 0.3, size: 0.036, endScale: 0.8, color: '#E4140A', shape: 'dot', blend: 'alpha', intensity: 1 });
        fx.burst({ count: 1, at: eye, life: 0.27, size: 0.03, endScale: 0.6, color: '#FF9A80', shape: 'dot', intensity: 4 });
      }
    }, [], T_EYES - 0.08);
    /* …then two hairline beams nick the front of the disc */
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.22, rate: 1.5 });
      fx.light([ground.x, ground.y + 0.25, ground.z + 0.85], { color: HEAT, intensity: 1.6, duration: 0.3, distance: 1.6, delay: 0.03 });
      for (const [x, y] of EYES) {
        const eye = slabPoint(ctx, x, y, 0.09, new THREE.Vector3());
        const hit = new THREE.Vector3(ground.x + (x > 0.01 ? 0.3 : -0.3), ground.y + 0.012, ground.z + 0.74);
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

    /* CAPE SNAP: a whip-crack runs shoulders → hem, then it drops and furls out of sight behind the slab */
    tl.set(cs, { whipPos: -0.2, whip: 0.95 }, T_SNAP);
    tl.to(cs, { whipPos: 1.25, duration: 0.2, ease: 'power1.in' }, T_SNAP);
    tl.to(cs, { whip: 0, duration: 0.1, ease: 'power1.in' }, T_SNAP + 0.14);
    tl.call(() => fx.sfx('mythic_wings', { volume: 0.5, rate: 1.3 }), [], T_SNAP + 0.08);
    tl.call(() => {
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
    tl.to(cs, { heading: 0.3, bend: 0, len: 0.3, flare: 0.08, curl: 0.02, flutter: 0.05, ripple: 0.012, freq: 4, duration: 0.3, ease: 'power2.inOut' }, T_SNAP + 0.1);
    tl.to(cape.rim, { value: 0, duration: 0.25, ease: 'power2.in' }, T_SNAP + 0.1);
    tl.to(cape.em, { value: 0.1, duration: 0.25, ease: 'power2.in' }, T_SNAP + 0.1);
    tl.call(() => {
      capeOn = false;
      fx.remove(cape.mesh);
    }, [], T_SNAP + 0.42);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default solarFlare;
