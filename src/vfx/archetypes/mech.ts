import * as THREE from 'three/webgpu';
import { uniform, uv, abs, smoothstep, step, fract, vec3, length, attribute } from 'three/tsl';
import type { EntranceFn } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, settle, slabPoint, mixHex } from '../choreo';

/**
 * MECH — "Assemblaggio Servo": the vault's archive gantry retrieves the slab like a robot
 * fetching a cassette from storage, then clamps, welds and calibrates it into place.
 *
 *  0.00  BOOT — character SFX (a servo locking mechanism) on the first servo move. The room dims a
 *        touch, the key lamp narrows. A segmented gunmetal docking ring (12 machined sectors with
 *        emissive index notches, an inner light track and a fixed ratchet pawl at 12 o'clock)
 *        assembles itself around the rest pose sector by sector and starts spinning.
 *  0.00  SERVO X — the slab is thrown out of the gantry's hatch (a shutter-in from a lit slit, rail
 *        shoes grinding sparks) far off to the right and rides an invisible rail in three
 *        axis-separated servo steps of shrinking length, each with a tiny overshoot. It hangs from
 *        its top edge: the body pendulums about the top shoes (lag, overshoot, recentre) and the
 *        shoes throw braking sparks at every stop.
 *  0.305 SERVO Y — the X axis is homed; the slab lowers in two short steps (with a little body
 *        squash) and docks inside the ring (0.425): its light track flares and shakes a ring of
 *        light specks off.
 *  0.365 CLAMPS — two C-bracket clamps (steel spine, front/back jaws, bolts, a lit hinge knuckle and
 *        a faint emissive strip in the character hue), folded flat outwards at the slab's foot,
 *        telescope out, then (0.425) swing up in the slab plane like gates, each spine sweeping a
 *        lit fan (TSL smear, smooth at any frame rate) that snaps shut into the spine on the lock.
 *  0.51  CLANK — lock, on the SFX's lock transient: mechanical click + heavy thud, short hit-stop,
 *        shake, a spray of contact sparks at the four jaws, two small clank rings, the strips
 *        flare, the body is pinched horizontally, the pedestal ring kicks and every slab on the
 *        table ticks in its well. The docking ring starts winding down.
 *  0.52  WELD — the four jaws become welding points: dense jets of white-hot streaks (tinted with
 *        the hot colour) arc outwards and rain down past the pedestal rim, molten drips fall from
 *        the lower jaws, big flickering weld glints and local light flicker at the jaws.
 *  0.60  SCAN — a raster scan bar, emitted between the two clamp spines, runs down the glass (only
 *        ever on the glass) with a glass glint (slab.sweep).
 *  0.79  CALIBRATED — the winding ring ratchets onto its last notch under the pawl (every notch and
 *        the pawl flare, a soft tick) while four Swiss registration corner marks snap in.
 *  0.90  RELEASE — pneumatic puffs at the hinges, the clamps unlatch, swing back down and retract,
 *        the ring irises open sector by sector and vanishes; freed from the clamps the slab dips a
 *        hair before its magnetic hover catches it and it settles at rest (1.12).
 *
 * Every colour comes from the character palette (accent = primary, or the secondary when the
 * primary is grey and the secondary is not, lifted for readability; hot = the other one, used for
 * sparks and welding).
 */

const SRGB = THREE.SRGBColorSpace;
const _hsl = { h: 0, s: 0, l: 0 };

function satOf(c: THREE.Color): number {
  c.getHSL(_hsl, SRGB);
  return _hsl.s;
}

/** Clamp the perceptual lightness of a colour so glows read for very dark / very pale palettes. */
function tone(c: THREE.Color, lMin: number, lMax: number): string {
  c.getHSL(_hsl, SRGB);
  const out = new THREE.Color().setHSL(_hsl.h, _hsl.s, THREE.MathUtils.clamp(_hsl.l, lMin, lMax), SRGB);
  return `#${out.getHexString()}`;
}

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/**
 * Raster scan bar: bright leading line at v = LINE_V, striped fading tail above it. `lineY` is the
 * rig-space height of the leading line (tweened alongside the mesh) so the tail is clipped to the
 * glass: nothing ever hangs above the slab top or washes over the nameplate.
 */
const LINE_V = 0.14;
function scanMaterial(fx: FxScope, color: string, intensity: number, height: number, yTop: number) {
  const col = uniform(new THREE.Color(color));
  const inten = uniform(intensity);
  const opacity = uniform(0);
  const lineY = uniform(0);
  const m = additiveMat(fx);
  const v = uv().y;
  const line = smoothstep(0.06, 0.0, abs(v.sub(LINE_V)));
  const tail = smoothstep(1.0, LINE_V, v).mul(step(LINE_V, v)).pow(2.0).mul(step(0.45, fract(v.mul(16.0))).mul(0.5).add(0.5)).mul(0.6);
  const ends = smoothstep(0.0, 0.035, uv().x).mul(smoothstep(1.0, 0.965, uv().x));
  const rigY = lineY.add(v.sub(LINE_V).mul(height));
  const clip = smoothstep(yTop, yTop - 0.06, rigY);
  m.colorNode = col.mul(inten).add(vec3(1, 1, 1).mul(line).mul(inten.mul(0.45)));
  m.opacityNode = line.add(tail).mul(ends).mul(clip).mul(opacity).min(1.0);
  return { material: m, opacity, lineY };
}

/** Soft round glint (emitter heads). */
function dotMaterial(fx: FxScope, color: string, intensity: number) {
  const opacity = uniform(0);
  const m = additiveMat(fx);
  const d = length(uv().sub(0.5)).mul(2.0);
  m.colorNode = uniform(new THREE.Color(color)).mul(intensity);
  m.opacityNode = smoothstep(1.0, 0.0, d).pow(2.2).mul(opacity);
  return { material: m, opacity };
}

/**
 * Swing smear: a flat fan in the clamp's swing plane, from the folded angle to the closed one.
 * `head` (0..1) is the swing progress and `tail` the start of the lit wedge behind it (0..1 along
 * the swing); the wedge fades in from tail to head, brightest along the spine tip's arc. Pulling
 * `tail` up to `head` collapses the smear into the spine. Smooth at any frame rate.
 */
function swingArc(fx: FxScope, color: string, r0: number, r1: number, aOpen: number, aClosed: number) {
  const N = 40;
  const pos = new Float32Array((N + 1) * 2 * 3);
  const along = new Float32Array((N + 1) * 2);
  const across = new Float32Array((N + 1) * 2);
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    const a = aOpen + (aClosed - aOpen) * k;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    pos.set([c * r0, sn * r0, 0, c * r1, sn * r1, 0], i * 6);
    along[i * 2] = along[i * 2 + 1] = k;
    across[i * 2] = 0;
    across[i * 2 + 1] = 1;
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
  geo.setIndex(idx);
  const head = uniform(0);
  const tail = uniform(-0.45);
  const opacity = uniform(0);
  const m = additiveMat(fx);
  const al = attribute<'float'>('along', 'float');
  const ac = attribute<'float'>('across', 'float');
  const wedge = smoothstep(tail, head, al).mul(step(al, head.add(0.002)));
  const edge = smoothstep(0.86, 0.985, ac);
  const fan = ac.pow(2.5).mul(0.11);
  m.colorNode = uniform(new THREE.Color(color)).mul(2.4).add(vec3(1, 1, 1).mul(edge.mul(wedge.pow(3.0)).mul(1.2)));
  m.opacityNode = wedge.mul(fan.add(edge.mul(0.85))).mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  return { mesh, head, tail, opacity };
}

/* ── timing (seconds from the start of this timeline) ─────────────────────── */
/** Hatch position (offset from rest): outside the reveal framing, at the edge of the in-flight one. */
const START = { x: 5.6, y: 0.72 };
/** [start, end, target offset] — axis-separated servo steps of shrinking length. */
const X_STEPS: readonly (readonly [number, number, number])[] = [
  [0.0, 0.105, 1.42],
  [0.14, 0.2, 0.4],
  [0.235, 0.275, 0],
];
const Y_STEPS: readonly (readonly [number, number, number])[] = [
  [0.305, 0.355, 0.24],
  [0.385, 0.425, 0],
];
const T_DOCK = 0.425;
const T_EXT = 0.365;
const T_CLAMP = 0.425;
/** Lock: lands on the lock transient of vfx_mech (~0.49 s into the file, which starts at 0). */
const T_LOCK = 0.51;
const T_WELD = 0.52;
const WELD_D = 0.24;
const WELD_N = 9;
const T_SCAN = 0.6;
const SCAN_D = 0.18;
const T_CLICK = 0.79;
const T_MARKS = 0.79;
/** Release: the CLANK hit-stop stalls the master by ~0.042 s, so 0.90 lands on the release transient (~0.94 s). */
const T_REL = 0.9;
const T_SETTLE = 0.98;

/* ── geometry (rig space = rest pose; slab spans x ±0.5, y ±0.8, z ±0.06) ── */
const SEG = 12;
const STEP = (Math.PI * 2) / SEG;
const R0 = 0.965;
const R1 = 1.065;
const RM = (R0 + R1) / 2;
const DEPTH = 0.05;
const RING_Z = -0.13;
const HINGE_LEN = 1.26;
const JAW_Y = 0.48;
/** Pendulum pivot: the slab hangs from its top edge (body-local y). */
const PIVOT_Y = 0.8;
const SCAN_TOP = 0.68;
const SCAN_BOTTOM = -0.7;
const SCAN_H = 0.26;

const mech: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, colors, character } = ctx;
  const body = slab.body;

  /* ── palette ─────────────────────────────────────────────────────────── */
  const pS = satOf(colors.primary);
  const sS = satOf(colors.secondary);
  const swap = pS < 0.15 && sS > pS + 0.2;
  const accent = tone(swap ? colors.secondary : colors.primary, 0.5, 0.7);
  const hot = tone(swap ? colors.primary : colors.secondary, 0.58, 0.78);
  const core = mixHex(accent, '#FFFFFF', 0.55);
  const weldWhite = mixHex(hot, '#FFFFFF', 0.7);
  const gun = mixHex('#383B41', colors.primary, 0.06);
  const steel = mixHex('#53565D', colors.primary, 0.05);
  const boltCol = mixHex('#7A7E86', colors.primary, 0.04);

  const toWorld = (x: number, y: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(x, y, z).applyEuler(rest.rotation).add(rest.position);

  /* ── rig: everything mechanical lives in the rest-pose frame ─────────── */
  const rig = fx.add(new THREE.Group());
  rig.position.copy(rest.position);
  rig.rotation.copy(rest.rotation);

  const ringMetal = fx.track(new THREE.MeshStandardNodeMaterial({ color: gun, metalness: 0.9, roughness: 0.32 }));
  const clampMetal = fx.track(new THREE.MeshStandardNodeMaterial({ color: steel, metalness: 0.86, roughness: 0.3 }));
  const boltMetal = fx.track(new THREE.MeshStandardNodeMaterial({ color: boltCol, metalness: 0.95, roughness: 0.25 }));
  const notchGlow = fx.glowMaterial({ color: accent, intensity: 2.2, opacity: 0 });
  const trackGlow = fx.glowMaterial({ color: accent, intensity: 1.5, opacity: 0 });
  const clampGlow = fx.glowMaterial({ color: accent, intensity: 2.3, opacity: 1 });
  const pawlGlow = fx.glowMaterial({ color: core, intensity: 2.6, opacity: 1 });

  /* docking ring */
  const segShape = new THREE.Shape();
  const half = STEP / 2 - 0.045;
  segShape.absarc(0, 0, R1, -half, half, false);
  segShape.absarc(0, 0, R0, half, -half, true);
  segShape.closePath();
  const segGeo = new THREE.ExtrudeGeometry(segShape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 10,
  });
  segGeo.translate(-RM, 0, -DEPTH / 2);
  const notchGeo = new THREE.PlaneGeometry(0.075, 0.022);
  const ring = new THREE.Group();
  ring.position.z = RING_Z;
  rig.add(ring);
  const spin = new THREE.Group();
  ring.add(spin);
  const segs: THREE.Mesh[] = [];
  for (let i = 0; i < SEG; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = Math.PI / 2 + i * STEP;
    const seg = new THREE.Mesh(segGeo, ringMetal);
    seg.position.x = RM + 0.4;
    seg.scale.setScalar(0.001);
    const n = new THREE.Mesh(notchGeo, notchGlow.material);
    n.position.z = DEPTH / 2 + 0.009;
    seg.add(n);
    pivot.add(seg);
    spin.add(pivot);
    segs.push(seg);
  }
  const track = new THREE.Mesh(new THREE.RingGeometry(R0 - 0.026, R0 - 0.012, 128), trackGlow.material);
  track.position.z = DEPTH / 2 + 0.002;
  ring.add(track);
  const pawl = new THREE.Group();
  pawl.position.set(0, R1 + 0.05, 0);
  pawl.scale.setScalar(0.001);
  ring.add(pawl);
  pawl.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.075, 0.09), clampMetal));
  const pawlTip = new THREE.Mesh(new THREE.PlaneGeometry(0.016, 0.05), pawlGlow.material);
  pawlTip.position.set(0, -0.012, 0.047);
  pawl.add(pawlTip);

  /* clamps: C brackets hinged at their lower end; they lie folded outwards, telescope out and
     swing up in the slab plane like gates (a big readable arc), jaws closing on the frame.
     They exist (at ~zero scale) from the first frame so their pipelines compile in the prelude. */
  const spineGeo = new THREE.BoxGeometry(0.075, 1.26, 0.12);
  const jawGeo = new THREE.BoxGeometry(0.165, 0.1, 0.033);
  const jawTipGeo = new THREE.PlaneGeometry(0.016, 0.1);
  const stripGeo = new THREE.PlaneGeometry(0.022, 1.12);
  const barrelGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.16, 18);
  barrelGeo.rotateX(Math.PI / 2);
  const capGeo = new THREE.RingGeometry(0.024, 0.04, 24);
  const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.014, 12);
  boltGeo.rotateX(Math.PI / 2);
  const OPEN = Math.PI / 2 + 0.12;
  const buildClamp = (s: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(s * x, y, z);
      pivot.add(m);
    };
    put(spineGeo, clampMetal, 0, HINGE_LEN / 2, 0);
    for (const y of [HINGE_LEN / 2 + JAW_Y, HINGE_LEN / 2 - JAW_Y]) {
      put(jawGeo, clampMetal, -0.0475, y, 0.0785);
      put(jawGeo, clampMetal, -0.0475, y, -0.0785);
      put(jawTipGeo, clampGlow.material, -0.124, y, 0.0962);
    }
    for (const y of [HINGE_LEN / 2 + 0.27, HINGE_LEN / 2 - 0.27]) put(boltGeo, boltMetal, 0.008, y, 0.067);
    put(stripGeo, clampGlow.material, -0.025, HINGE_LEN / 2, 0.0612);
    // hinge knuckle (what the bracket swings around) with a lit cap
    put(barrelGeo, clampMetal, 0, 0, 0);
    put(capGeo, clampGlow.material, 0, 0, 0.0815);
    pivot.position.set(s * 0.585, -HINGE_LEN / 2, 0);
    pivot.rotation.z = -s * OPEN;
    pivot.scale.setScalar(0.001);
    rig.add(pivot);
    return pivot;
  };
  const clamps = [buildClamp(1), buildClamp(-1)] as const;

  /* scan bar between the clamp spines (present from the start at zero opacity: early compile) */
  const scan = new THREE.Group();
  scan.position.set(0, SCAN_TOP, 0.09);
  rig.add(scan);
  const scanMat = scanMaterial(fx, core, 2.0, SCAN_H, SCAN_TOP + 0.02);
  scanMat.lineY.value = SCAN_TOP;
  const scanMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.24, SCAN_H), scanMat.material);
  scanMesh.position.y = SCAN_H / 2 - LINE_V * SCAN_H;
  scan.add(scanMesh);
  const emit = dotMaterial(fx, weldWhite, 3);
  for (const s of [1, -1]) {
    const e = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), emit.material);
    e.position.set(s * 0.6, 0, 0.004);
    scan.add(e);
  }

  /* registration corner marks (zero opacity until they snap in) */
  const marks = new THREE.Group();
  marks.position.z = 0.09;
  rig.add(marks);
  const markGlow = fx.glowMaterial({ color: core, intensity: 2.2, opacity: 0 });
  const armH = new THREE.PlaneGeometry(0.12, 0.013);
  const armV = new THREE.PlaneGeometry(0.013, 0.12);
  for (const sx of [1, -1])
    for (const sy of [1, -1]) {
      const h = new THREE.Mesh(armH, markGlow.material);
      h.position.set(sx * (0.57 - 0.0535), sy * 0.87, 0);
      const v = new THREE.Mesh(armV, markGlow.material);
      v.position.set(sx * 0.57, sy * (0.87 - 0.0535), 0);
      marks.add(h, v);
    }

  const jawPts = [
    toWorld(0.455, JAW_Y, 0.1),
    toWorld(-0.455, JAW_Y, 0.1),
    toWorld(0.455, -JAW_Y, 0.1),
    toWorld(-0.455, -JAW_Y, 0.1),
  ];
  const lowerJaws = jawPts.slice(2);
  const sideOf = (p: THREE.Vector3): number => (p.x >= rest.position.x ? 1 : -1);

  /* ── 0.00 boot ─────────────────────────────────────────────────────────── */
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_mech', { volume: 1 });
    fx.ambience(0.72, 0.25);
    fx.key({ intensity: 0.85, angle: 0.25, duration: 0.25 });
  }, [], 0);
  segs.forEach((seg, i) => {
    const t = 0.01 * i;
    tl.to(seg.position, { x: RM, duration: 0.15, ease: 'back.out(1.5)' }, t);
    tl.to(seg.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power3.out' }, t);
  });
  tl.to(notchGlow.opacity, { value: 1, duration: 0.18, ease: 'power1.in' }, 0.04);
  tl.to(trackGlow.opacity, { value: 0.7, duration: 0.2, ease: 'power2.out' }, 0.06);
  tl.to(pawl.scale, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'back.out(2)' }, 0.12);

  // ring: constant spin (10 rad/s, under the 15°/frame wagon-wheel limit at 60 fps) until the
  // lock, then winds down (power3.out from the same angular speed) to half a notch short of home,
  // and the pawl ratchets it onto the last notch at T_CLICK
  const home = -STEP * 12;
  const windEnd = home + STEP * 0.5;
  const windD = (3 * (10 * T_LOCK + windEnd)) / -10; // power3.out starts at 3·Δ/d = 10 rad/s
  tl.to(spin.rotation, { z: -10 * T_LOCK, duration: T_LOCK, ease: 'none' }, 0);
  tl.to(spin.rotation, { z: windEnd, duration: windD, ease: 'power3.out' }, T_LOCK);
  tl.to(spin.rotation, { z: home, duration: 0.05, ease: 'back.out(2.6)' }, T_CLICK);
  tl.fromTo(pawl.scale, { x: 1.7, y: 1.7, z: 1.7 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_CLICK);
  tl.to(pawl.position, { y: R1 + 0.085, duration: 0.02, ease: 'power2.out' }, T_CLICK);
  tl.to(pawl.position, { y: R1 + 0.05, duration: 0.06, ease: 'power2.in' }, T_CLICK + 0.02);
  tl.fromTo(pawlGlow.intensity, { value: 7 }, { value: 2.6, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_CLICK);
  tl.fromTo(notchGlow.intensity, { value: 5.5 }, { value: 2.2, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_CLICK);
  tl.call(() => fx.sfx('stat_tick', { volume: 0.75, rate: 0.78 }), [], T_CLICK);

  /* ── servo steps ───────────────────────────────────────────────────────── */
  reveal(ctx, tl, 0);
  tl.set(slab.group.position, { x: rest.position.x + START.x, y: rest.position.y + START.y, z: rest.position.z }, 0);
  // shutter-in: the cassette drops out of the gantry hatch as a lit slit opening to full height
  tl.fromTo(body.scale, { x: 1.1, y: 0.04, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.06, ease: 'power3.out', immediateRender: false }, 0);
  // rail shoes grinding while the first, long step races in
  for (const t of [0, 0.03, 0.06])
    tl.call(() => {
      for (const sx of [-0.4, 0.4]) {
        fx.burst({
          count: 9,
          at: slabPoint(ctx, sx, PIVOT_Y, 0),
          spread: 0.015,
          velocity: { dir: [1, 0.55, 0.25], cone: 0.5, speed: [2, 5] },
          life: [0.14, 0.3],
          size: [0.03, 0.05],
          color: [weldWhite, hot],
          gravity: 7,
          drag: 2,
          shape: 'spark',
          stretch: 0.26,
          hot: 1,
          intensity: 3,
        });
      }
    }, [], t);
  X_STEPS.forEach(([s, e, x], i) => {
    const d = e - s;
    tl.to(slab.group.position, { x: rest.position.x + x, duration: d, ease: i === 0 ? 'back.out(1.3)' : 'back.out(2)' }, s);
    // pendulum about the top shoes: lags behind the move, swings past on the stop, recentres.
    // body.position.x = PIVOT_Y·sin(z) keeps the top edge on the rail while the foot swings.
    const z1 = 0.045 - i * 0.01;
    const z2 = -0.03 + i * 0.006;
    tl.to(
      body.rotation,
      {
        keyframes: [
          { z: z1, duration: d * 0.5, ease: 'power2.out' },
          { z: z2, duration: d * 0.5, ease: 'power2.inOut' },
          { z: 0, duration: 0.035, ease: 'power2.out' },
        ],
      },
      s,
    );
    tl.to(
      body.position,
      {
        keyframes: [
          { x: PIVOT_Y * Math.sin(z1), duration: d * 0.5, ease: 'power2.out' },
          { x: PIVOT_Y * Math.sin(z2), duration: d * 0.5, ease: 'power2.inOut' },
          { x: 0, duration: 0.035, ease: 'power2.out' },
        ],
      },
      s,
    );
    // braking sparks at the two top shoes on the rail
    tl.call(() => {
      for (const sx of [-0.4, 0.4]) {
        fx.burst({
          count: 8 - i,
          at: slabPoint(ctx, sx, PIVOT_Y, 0),
          spread: 0.01,
          velocity: { dir: [-1, 0.35, 0.2], cone: 0.55, speed: [1.8, 4.5] },
          life: [0.12, 0.3],
          size: [0.026, 0.046],
          color: [weldWhite, hot],
          gravity: 7,
          drag: 2.2,
          shape: 'spark',
          stretch: 0.24,
          hot: 1,
          intensity: 3,
        });
      }
    }, [], e);
  });
  Y_STEPS.forEach(([s, e, y]) => {
    const d = e - s;
    tl.to(slab.group.position, { y: rest.position.y + y, duration: d, ease: 'back.out(1.8)' }, s);
    tl.to(
      body.scale,
      {
        keyframes: [
          { x: 0.99, y: 1.02, duration: d * 0.6, ease: 'power2.out' },
          { x: 1.012, y: 0.978, duration: d * 0.4, ease: 'power2.inOut' },
          { x: 1, y: 1, duration: 0.03, ease: 'power2.out' },
        ],
      },
      s,
    );
  });

  /* ── 0.425 dock ────────────────────────────────────────────────────────── */
  tl.call(() => {
    // the mechanism shakes a little dust of light off the ring as the slab docks
    fx.burst({
      count: 26,
      at: toWorld(0, 0, RING_Z + 0.03),
      ring: { radius: [R0, R1], axis: 'z' },
      velocity: { radial: [0.5, 1.3] },
      life: [0.22, 0.4],
      size: [0.014, 0.026],
      color: [accent, core],
      drag: 2,
      shape: 'square',
      spin: [-6, 6],
      intensity: 2.2,
    });
  }, [], T_DOCK);
  tl.fromTo(trackGlow.intensity, { value: 4.2 }, { value: 1.5, duration: 0.32, ease: 'power2.out', immediateRender: false }, T_DOCK);

  /* ── 0.365 clamps telescope out, 0.425 swing up → 0.51 CLANK ─────────── */
  // swing smear length (fraction of the swing): collapses into the spine on the lock
  const smear = { len: 0.45 };
  clamps.forEach((c, k) => {
    const s = k === 0 ? 1 : -1;
    tl.set(c.scale, { x: 1, y: 0.12, z: 1 }, T_EXT);
    tl.to(c.scale, { y: 1, duration: 0.07, ease: 'power3.out' }, T_EXT);
    tl.to(c.rotation, { z: 0, duration: T_LOCK - T_CLAMP, ease: 'power2.in' }, T_CLAMP);
    // swing smear: the spine sweeps a lit fan whose bright rim is the tip's arc
    const arc = swingArc(fx, accent, 0.22, HINGE_LEN + 0.025, Math.PI / 2 - s * OPEN, Math.PI / 2);
    arc.mesh.position.copy(c.position).setZ(0.064);
    rig.add(arc.mesh);
    let unArc: (() => void) | null = null;
    tl.call(() => {
      arc.opacity.value = 1;
      unArc = fx.onUpdate(() => {
        const h = 1 - c.rotation.z / (-s * OPEN);
        arc.head.value = h;
        arc.tail.value = h - smear.len;
      });
    }, [], T_CLAMP);
    tl.to(arc.opacity, { value: 0, duration: 0.04, ease: 'power1.in' }, T_LOCK);
    tl.call(() => {
      unArc?.();
      arc.mesh.visible = false;
    }, [], T_LOCK + 0.08);
    // recoil off the frame, then seat
    tl.to(c.rotation, { z: -s * 0.035, duration: 0.03, ease: 'power2.out' }, T_LOCK);
    tl.to(c.rotation, { z: 0, duration: 0.07, ease: 'power2.in' }, T_LOCK + 0.03);
  });
  tl.call(() => {
    // the swing stops dead on the frame: its smear snaps into the spine on the impact frame
    smear.len = 0.04;
    fx.sfx('ui_click', { volume: 0.95, rate: 0.72 });
    fx.sfx('card_place', { volume: 0.42, rate: 1.3 });
    fx.shake(0.16);
    fx.hitStop(0.045, 0.06);
    fx.light(toWorld(0, 0.3, 1.4), { color: mixHex(accent, '#FFFFFF', 0.35), intensity: 5, duration: 0.22, distance: 5 });
    fx.pedestalKick(4, 0.7);
    // the whole vault's machinery engages: the slabs on the table tick in their wells
    ctx.tableSlabs.forEach((t, i) => fx.jolt(t.group, { height: 0.022, tilt: 0.012, duration: 0.24, delay: 0.012 * i }));
    for (const p of jawPts) {
      const sd = sideOf(p);
      fx.burst({
        count: 20,
        at: p,
        spread: 0.012,
        velocity: { dir: [sd * 0.8, 0.45, 0.5], cone: 0.9, speed: [3, 7] },
        life: [0.18, 0.42],
        size: [0.028, 0.05],
        color: [weldWhite, hot, accent],
        gravity: 10,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.22,
        hot: 1,
        intensity: 3.2,
      });
    }
    for (const s of [1, -1])
      fx.shockwave(toWorld(s * 0.62, 0, 0.1), { color: accent, radius: 0.42, duration: 0.2, facing: 'camera', intensity: 2, thickness: 0.1 });
  }, [], T_LOCK);
  tl.fromTo(clampGlow.intensity, { value: 4.5 }, { value: 2.3, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_LOCK);
  // clamped: a horizontal pinch on the body
  tl.to(body.scale, { x: 0.972, y: 1.012, duration: 0.025, ease: 'power2.out' }, T_LOCK);
  tl.to(body.scale, { x: 1, y: 1, duration: 0.18, ease: 'elastic.out(1, 0.35)' }, T_LOCK + 0.025);

  /* ── 0.52 welding: dense jets arcing out and raining past the pedestal rim ── */
  const dt = WELD_D / WELD_N;
  for (let k = 0; k < WELD_N; k++) {
    const taper = 1 - (k / WELD_N) * 0.55;
    tl.call(() => {
      for (const p of jawPts) {
        const sd = sideOf(p);
        // white-hot streaks (birth spread across the interval: reads as a continuous jet)
        fx.burst({
          count: Math.round(9 * taper),
          at: p,
          spread: 0.012,
          velocity: { dir: [sd * 0.75, 0.2, 0.55], cone: 0.6, speed: [2.5, 6] },
          life: [0.3, 0.65],
          size: [0.03, 0.055],
          color: [weldWhite, weldWhite, hot],
          gravity: 13,
          drag: 0.8,
          shape: 'spark',
          stretch: 0.34,
          hot: 1,
          intensity: 2.8,
          delay: [0, dt],
        });
        // the arc itself: a big flickering weld glint
        fx.burst({
          count: 1,
          at: p,
          spread: 0.012,
          life: [0.035, 0.06],
          size: [0.1, 0.15],
          endScale: 0.6,
          color: weldWhite,
          shape: 'dot',
          intensity: 2.4,
          delay: [0, dt * 0.5],
        });
      }
      // molten drips falling from the lower jaws
      if (k % 2 === 0)
        for (const p of lowerJaws) {
          fx.burst({
            count: 2,
            at: p,
            spread: 0.02,
            velocity: { dir: [sideOf(p) * 0.45, -0.1, 0.6], cone: 0.5, speed: [0.4, 1.3] },
            life: [0.55, 0.85],
            size: [0.03, 0.05],
            endScale: 0.5,
            color: [hot, weldWhite],
            gravity: 10,
            drag: 0.4,
            shape: 'ember',
            hot: 0.6,
            intensity: 2.6,
            delay: [0, dt],
          });
        }
    }, [], T_WELD + k * dt);
  }
  const weldLights = jawPts.map((p) => p.clone().addScaledVector(toWorld(0, 0, 1).sub(rest.position), 1.1));
  for (let k = 0; k < 5; k++)
    tl.call(() => fx.light(weldLights[(k * 3) % 4]!, { color: hot, intensity: 2.5 + Math.random() * 1.5, duration: 0.07, distance: 3.5 }), [], T_WELD + k * 0.05);

  /* ── 0.60 scan ────────────────────────────────────────────────────────── */
  tl.to(scan.position, { y: SCAN_BOTTOM, duration: SCAN_D, ease: 'power1.inOut' }, T_SCAN);
  tl.to(scanMat.lineY, { value: SCAN_BOTTOM, duration: SCAN_D, ease: 'power1.inOut' }, T_SCAN);
  tl.to(scanMat.opacity, { value: 1, duration: 0.05, ease: 'power1.out' }, T_SCAN);
  tl.to(emit.opacity, { value: 1, duration: 0.04 }, T_SCAN);
  tl.to(scanMat.opacity, { value: 0, duration: 0.05 }, T_SCAN + SCAN_D - 0.04);
  tl.to(emit.opacity, { value: 0, duration: 0.05 }, T_SCAN + SCAN_D - 0.04);
  tl.set(scan, { visible: false }, T_SCAN + SCAN_D + 0.02);
  tl.call(() => slab.sweep(0.36, 1.4), [], T_SCAN);

  /* ── 0.79 calibrated: registration marks snap in with the ratchet click ── */
  tl.fromTo(marks.scale, { x: 1.22, y: 1.22, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'power3.out', immediateRender: false }, T_MARKS);
  tl.to(markGlow.opacity, { value: 1, duration: 0.03 }, T_MARKS);
  tl.to(markGlow.opacity, { value: 0, duration: 0.12, ease: 'power2.in' }, T_MARKS + 0.13);
  tl.set(marks, { visible: false }, T_MARKS + 0.26);

  /* ── 0.90 release ─────────────────────────────────────────────────────── */
  tl.call(() => {
    for (const s of [1, -1])
      fx.burst({
        count: 6,
        at: toWorld(s * 0.6, -HINGE_LEN / 2, 0.06),
        spread: [0.03, 0.04, 0.03],
        velocity: { dir: [s, -0.2, 0.5], cone: 0.7, speed: [0.5, 1.3] },
        life: [0.35, 0.6],
        size: [0.08, 0.16],
        endScale: 2.2,
        color: ['#A8A49C', '#8A8780'],
        drag: 2.5,
        gravity: -0.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.32,
      });
  }, [], T_REL);
  clamps.forEach((c, k) => {
    const s = k === 0 ? 1 : -1;
    tl.to(c.rotation, { z: -s * 0.07, duration: 0.035, ease: 'power2.out' }, T_REL);
    tl.to(c.rotation, { z: -s * OPEN, duration: 0.12, ease: 'power2.in' }, T_REL + 0.035);
    tl.to(c.scale, { y: 0.1, duration: 0.06, ease: 'power2.in' }, T_REL + 0.13);
    tl.to(c.scale, { x: 0.001, z: 0.001, duration: 0.03, ease: 'power2.in' }, T_REL + 0.17);
    tl.set(c, { visible: false }, T_REL + 0.2);
  });
  tl.to(clampGlow.intensity, { value: 0, duration: 0.1 }, T_REL + 0.04);
  segs.forEach((seg, i) => {
    const t = T_REL + 0.02 + 0.006 * i;
    tl.to(seg.position, { x: RM + 0.45, duration: 0.12, ease: 'power2.in' }, t);
    tl.to(seg.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'power2.in' }, t);
  });
  tl.to(trackGlow.opacity, { value: 0, duration: 0.08 }, T_REL + 0.02);
  tl.to(notchGlow.opacity, { value: 0, duration: 0.12 }, T_REL + 0.04);
  tl.to(pawl.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.08, ease: 'power2.in' }, T_REL + 0.02);
  tl.set(ring, { visible: false }, T_REL + 0.2);
  // freed from the clamps, the slab dips a hair before the magnetic hover catches it
  tl.to(body.position, { y: -0.024, duration: 0.07, ease: 'power2.out' }, T_REL + 0.01);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.53);
  settle(ctx, tl, T_SETTLE, 0.14);
};

export default mech;
