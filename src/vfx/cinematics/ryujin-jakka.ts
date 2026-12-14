import * as THREE from 'three/webgpu';
import { abs, color, cos, float, mix, mx_noise_float, positionLocal, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, glow, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RYŪJIN JAKKA // ZANKA NO TACHI — Genryūsai Shigekuni Yamamoto (Bleach)  ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.92  «IL BASTONE»  Low close-up in the dark: the old man's gnarled walking stick stands alone on the
 *                pedestal. Heat shimmer; hairline cracks of fire crawl up the wood. In the bar, the release
 *                command: «Ogni cosa del creato, riduciti in cenere…» (万象一切灰燼と為せ).
 *  S2 0.92–1.62  «IL CAPITANO COMANDANTE»  Low wide: Yamamoto towers in the haze (soot / ivory duotone), eyes
 *                shut, the white haori of the First Division — 一番隊 on the corner. CUT-IN on the closed eyes:
 *                they open, two slits of fire — 流刃若火.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.62–2.24  «RYŪJIN JAKKA»  Over P1's row: the wood bursts in splinters, the katana inside ignites, and a
 *                wall of fire rises all around the vault — the whole room is burning. Every slab jumps.
 *  S4 2.24–2.78  «LA SALA BRUCIA»  Straight down from the dark: the ring of fire closing on the table, embers
 *                pouring over both rows, the burning blade at the centre.
 *  S5 2.78–3.56  «BANKAI · ZANKA NO TACHI»  Worm's eye on the blade, in ralenti: every flame in the room is
 *                SUCKED INTO THE BLADE. The fire wall sinks, the air dries out (colour drains, the floor cracks
 *                like parched earth, «UMIDITÀ 0%»), the sword is a charred black blade with one incandescent edge.
 *  S6 3.56–4.08  «EST · KYOKUJITSUJIN»  Profile: one horizontal cut — a thin line of white heat across the whole
 *                vault, and what it touches is ash.
 *
 *  III · HERO FRAME
 *  S7 4.08–5.90  The blade crumbles into embers that form the slab; low hero angle rising to the mythic pose.
 *                HERO FRAME + title at 4.40 with «OVEST · ZANJITSU GOKUI»: a corona of fifteen million degrees
 *                wraps the slab for a breath, then ash falls. settle 5.68 → 5.90.
 *
 *  Source nods: the walking stick that hides the Zanpakutō · the release command «Banshō issai kaijin to nase»
 *  · the closed eyes that open · the First Division haori (一番隊) · Ryūjin Jakka setting everything ablaze ·
 *  the Bankai Zanka no Tachi drawing every flame into the blade and drying the air (Soul Society would wither)
 *  · Higashi: Kyokujitsujin (the edge that erases) · Nishi: Zanjitsu Gokui (the armour of fifteen million
 *  degrees).
 */

const EMBER = '#FF5A1F';
const FLAME_HOT = '#FFC46A';
const WHITE_HEAT = '#FFF1D6';
const IVORY = '#EFE9DC';
const SOOT = '#160A05';
const CHAR = '#0B0706';
const DRY = '#B88C5A';
const WOOD = '#6E4426';

/** Timeline beats (s). */
const T_CANE = 0.04;
const T_CRACKS = 0.3;
const T_OLDMAN = 0.92;
const T_CUTIN = 1.18;
const T_EYES_OPEN = 1.36;
const T_IGNITE = 1.62;
const T_RING_UP = 1.68;
const T_WIDE = 2.24;
const T_BANKAI = 2.78;
const T_DRAIN = 2.9;
const T_DRY = 3.24;
const T_EAST = 3.56;
const T_FORM = 3.98;
const T_HERO_CUT = 4.08;
const T_HERO = 4.4;
const T_WEST = 4.46;
const T_SETTLE = 5.68;

/** Portrait calibration (public/assets/portraits/yamamoto.webp, 640 × 768): closed eyes ≈ (270,107) and (333,107). */
const IMG_EYE_L: readonly [number, number] = [270 / 640, 104 / 768];
const IMG_EYE_R: readonly [number, number] = [333 / 640, 104 / 768];
const FACE_FOCUS: readonly [number, number] = [0.472, 0.16];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.071, 0.31];
const EYE_R: readonly [number, number] = [0.018, 0.31];

/** Where the stick / sword stands: on the pedestal disc, under the slab's hover point. */
const ROOT = new THREE.Vector3(0, 0.31, -0.55);
/** Centre of the fire wall (around the table). */
const RING_C = new THREE.Vector3(0, 0, -0.5);
const RING_R = 8.3;
const RING_H = 4.2;
const INNER_R = 2.6;
const INNER_H = 1.0;

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));
}

/**
 * A wall of fire on an open cylinder: tongues of flame rising (noise sampled on a circle, so the seam is
 * invisible), from deep red at the tips through orange to yellow-white at the roots. `level` 0 → 1 raises the
 * flames, `amp` fades the whole wall.
 */
function makeFireWall(fx: FxScope, radius: number, height: number, density: number): { mesh: THREE.Mesh; level: FU; amp: FU } {
  const level = uniform(0);
  const amp = uniform(0);
  const t = fx.vfx.simTime;
  const a = uv().x.mul(Math.PI * 2);
  const v = uv().y;
  const k1 = density;
  const k2 = density * 2.4;
  const n1 = mx_noise_float(vec3(cos(a).mul(k1), v.mul(2.6).sub(t.mul(2.1)), sin(a).mul(k1)));
  const n2 = mx_noise_float(vec3(cos(a).mul(k2), v.mul(6.5).sub(t.mul(4.2)), sin(a).mul(k2)));
  const f = n1.mul(0.65).add(n2.mul(0.35)).mul(0.5).add(0.5);
  const h = v.div(level.max(0.001));
  const body = smoothstep(1.02, 0.15, h.add(f.sub(0.5).mul(1.1))).mul(smoothstep(0.0, 0.04, v));
  const mat = additiveMat(fx);
  mat.colorNode = mix(color('#6A0C02'), color(EMBER), smoothstep(0.08, 0.55, body))
    .add(color(FLAME_HOT).mul(smoothstep(0.55, 0.85, body)))
    .add(color(WHITE_HEAT).mul(smoothstep(0.88, 1.0, body).mul(0.7)))
    .mul(1.25);
  mat.opacityNode = body.mul(body).mul(amp).mul(0.8).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.CylinderGeometry(radius, radius, height, 96, 1, true)), mat));
  mesh.position.set(RING_C.x, height / 2, RING_C.z);
  mesh.renderOrder = 12;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, level, amp };
}

/**
 * The walking stick: a gnarled shaft and the big rounded knob his hands rest on. Lit wood; `burn` crawls
 * hairline fissures of fire up it and chars it.
 */
function makeCane(fx: FxScope): { group: THREE.Group; burn: FU; mat: THREE.MeshStandardNodeMaterial } {
  const burn = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.0, transparent: true }));
  const p = positionLocal;
  const grain = mx_noise_float(vec3(p.x.mul(40.0), p.y.mul(2.2), p.z.mul(40.0))).mul(0.5).add(0.5);
  const fis = mx_noise_float(vec3(p.x.mul(26.0), p.y.mul(4.0), p.z.mul(26.0)));
  const cracks = smoothstep(burn.mul(0.09).add(0.003), 0.0, abs(fis)).mul(burn.mul(1.5).min(1.0));
  mat.colorNode = mix(mix(color('#3F2412'), color(WOOD), grain), color(CHAR), burn.mul(0.7));
  mat.emissiveNode = mix(color(EMBER), color(FLAME_HOT), cracks).mul(cracks.mul(4.5));
  const group = fx.add(new THREE.Group());
  group.position.copy(ROOT);
  group.visible = false;
  const shaftGeo = fx.track(new THREE.CylinderGeometry(0.044, 0.052, 1.52, 14, 6));
  // a slight crook, so it reads as wood and not as a pole
  const pos = shaftGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) + Math.sin(y * 3.1) * 0.012);
  }
  shaftGeo.computeVertexNormals();
  const shaft = new THREE.Mesh(shaftGeo, mat);
  shaft.position.y = 0.76;
  const knobGeo = fx.track(new THREE.SphereGeometry(0.12, 18, 14));
  const knob = new THREE.Mesh(knobGeo, mat);
  knob.scale.set(0.95, 1.45, 0.9);
  knob.position.set(0.012, 1.6, 0);
  group.add(shaft, knob);
  return { group, burn, mat };
}

/**
 * Ryūjin Jakka in hand: a katana pointing up (dark grip, round tsuba, a slightly curved blade). The blade is a
 * flat shape that turns to the camera around its axis. `heat` sets it ablaze (orange flicker running up the
 * steel); `char` is the Bankai: a black, burnt blade with one incandescent cutting edge.
 */
function makeSword(fx: FxScope): { group: THREE.Group; spin: THREE.Group; heat: FU; char: FU; sheath: FU; mats: THREE.Material[] } {
  const heat = uniform(0);
  const char = uniform(0);
  const sheath = uniform(0);
  const t = fx.vfx.simTime;
  const group = fx.add(new THREE.Group());
  group.position.copy(ROOT);
  group.visible = false;
  const spin = new THREE.Group();
  group.add(spin);

  // blade: back straight-ish, edge on +x, a gentle curve and a kissaki
  const L = 1.4;
  const W = 0.09;
  const shape = new THREE.Shape();
  const curve = (y: number) => Math.pow(y / L, 2) * 0.05;
  shape.moveTo(-W / 2, 0);
  for (let i = 1; i <= 10; i++) {
    const y = (i / 10) * (L - 0.12);
    shape.lineTo(-W / 2 - curve(y), y);
  }
  shape.lineTo(-W / 2 - curve(L) + 0.006, L);
  shape.quadraticCurveTo(W / 2 - curve(L - 0.12), L - 0.04, W / 2 - curve(L - 0.12), L - 0.12);
  for (let i = 9; i >= 0; i--) {
    const y = (i / 10) * (L - 0.12);
    shape.lineTo(W / 2 - curve(y), y);
  }
  shape.closePath();
  const bladeGeo = fx.track(new THREE.ShapeGeometry(shape, 6));
  const bladeMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, fog: false }));
  const p = positionLocal;
  const across = p.x.add(p.y.div(L).pow(2).mul(0.05)).div(W).add(0.5); // 0 = back, 1 = edge
  const along = p.y.div(L);
  const steel = mix(color('#3B4048'), color('#DDE3EA'), smoothstep(0.35, 0.75, across)).add(color('#FFFFFF').mul(smoothstep(0.9, 1.0, across).mul(0.6)));
  const flick = mx_noise_float(vec3(across.mul(3.0), along.mul(9.0).sub(t.mul(6.0)), 0.5)).mul(0.5).add(0.5);
  const fire = mix(color(EMBER), color(FLAME_HOT), flick).mul(flick.mul(1.4).add(0.6)).mul(2.0);
  const burnt = mix(color(CHAR), color('#2A1A12'), mx_noise_float(vec3(across.mul(8.0), along.mul(30.0), 2.0)).mul(0.5).add(0.5));
  const edge = smoothstep(0.62, 0.98, across).mul(flick.mul(0.5).add(0.75));
  const charred = burnt.add(mix(color(EMBER), color(WHITE_HEAT), edge).mul(edge.mul(4.0)));
  bladeMat.colorNode = mix(mix(steel, fire, heat.mul(0.55)), charred, char);
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.y = 0.3;
  blade.renderOrder = 14;
  spin.add(blade);

  // the flames wrapping the blade (additive sheath, wider than the steel)
  const sheathMat = additiveMat(fx);
  const su = uv().x.sub(0.5).mul(2.0);
  const sv = uv().y;
  const sn = mx_noise_float(vec3(su.mul(2.5), sv.mul(5.0).sub(t.mul(3.6)), 1.0)).mul(0.5).add(0.5);
  const width = float(0.35).add(sn.mul(0.55)).mul(smoothstep(1.0, 0.55, sv)).mul(smoothstep(0.0, 0.08, sv));
  const tongue = smoothstep(width, width.mul(0.2), abs(su));
  sheathMat.colorNode = mix(color(EMBER), color(FLAME_HOT), tongue.mul(sn)).mul(2.2);
  sheathMat.opacityNode = tongue.mul(sheath).mul(0.9).min(1.0);
  const sheathMesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(0.34, 1.8)), sheathMat);
  sheathMesh.position.y = 1.08;
  sheathMesh.renderOrder = 15;
  spin.add(sheathMesh);

  // tsuba and grip (lit, dark lacquer and dark iron)
  const ironMat = solidMat({ fx }, '#2B2622', { metal: 0.8, rough: 0.45 });
  const gripMat = solidMat({ fx }, '#17110D', { metal: 0.1, rough: 0.8 });
  const tsuba = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.085, 0.085, 0.018, 20)), ironMat);
  tsuba.position.y = 0.29;
  const grip = new THREE.Mesh(fx.track(new THREE.CylinderGeometry(0.024, 0.026, 0.28, 10)), gripMat);
  grip.position.y = 0.14;
  group.add(tsuba, grip);
  return { group, spin, heat, char, sheath, mats: [bladeMat, ironMat, gripMat] };
}

/** The corner tag of the captain's haori: 一番隊 under a lozenge with 一 (the First Division's crest). */
function drawCrest(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h * 0.42;
  const r = w * 0.32;
  c.fillStyle = IVORY;
  c.beginPath();
  c.moveTo(cx, cy - r);
  c.lineTo(cx + r, cy);
  c.lineTo(cx, cy + r);
  c.lineTo(cx - r, cy);
  c.closePath();
  c.fill();
  c.strokeStyle = SOOT;
  c.lineWidth = w * 0.02;
  c.stroke();
  // the brush stroke of 一
  glow(c, 'rgba(0,0,0,0.4)', w * 0.01, () => {
    c.fillStyle = SOOT;
    c.beginPath();
    c.moveTo(cx - r * 0.62, cy + r * 0.04);
    c.quadraticCurveTo(cx - r * 0.1, cy - r * 0.16, cx + r * 0.58, cy - r * 0.08);
    c.quadraticCurveTo(cx + r * 0.68, cy + r * 0.02, cx + r * 0.5, cy + r * 0.08);
    c.quadraticCurveTo(cx - r * 0.1, cy + r * 0.02, cx - r * 0.6, cy + r * 0.16);
    c.closePath();
    c.fill();
  });
}

const ryujinJakka: CinematicDef = {
  id: 'ryujin-jakka',
  title: 'RYŪJIN JAKKA // ZANKA NO TACHI',
  subtitle: 'Yamamoto — ogni cosa del creato, riduciti in cenere.',
  owner: 'yamamoto',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const cane = makeCane(fx);
    const sword = makeSword(fx);
    const wall = makeFireWall(fx, RING_R, RING_H, 7.0);
    const inner = makeFireWall(fx, INNER_R, INNER_H, 4.0);

    // the haori corner crest, floating in the haze beside the giant
    const crestTex = canvasTex({ fx }, (cc, w, h) => drawCrest(cc, w, h), 256, 1);
    const crestMat = spriteMat({ fx }, crestTex, { blend: 'alpha', opacity: 0 });
    const crest = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.2, 1.2)), crestMat));
    crest.position.set(2.65, 2.0, -3.4);
    crest.rotation.z = 0.06;
    crest.renderOrder = -1;
    crest.visible = false;

    // Nishi: Zanjitsu Gokui — the corona of heat around the slab
    const corona = uniform(0);
    const coronaMat = additiveMat(fx);
    {
      const q = uv().sub(0.5).mul(2.0);
      const r = q.length();
      const a = q.y.atan(q.x);
      const n = mx_noise_float(vec3(cos(a).mul(3.0), sin(a).mul(3.0), r.mul(3.0).sub(fx.vfx.simTime.mul(2.4)))).mul(0.5).add(0.5);
      const shell = smoothstep(0.98, 0.78, r.add(n.mul(0.12))).mul(smoothstep(0.6, 0.82, r.add(n.mul(0.12))));
      coronaMat.colorNode = mix(color(EMBER), color(WHITE_HEAT), shell.mul(n)).mul(2.4);
      coronaMat.opacityNode = shell.mul(n.mul(0.6).add(0.4)).mul(corona).min(1.0);
    }
    const coronaMesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(2.3, 2.7)), coronaMat));
    coronaMesh.position.copy(core).setZ(core.z - 0.06);
    coronaMesh.renderOrder = 4;
    coronaMesh.frustumCulled = false;
    coronaMesh.visible = false;

    // the sword (and the stick) turn their flat faces to the camera around their vertical axis; during the cut
    // the blade is laid flat and swung by the timeline instead
    const aim = { free: 1 };
    fx.onUpdate(() => {
      if (aim.free < 0.5) return;
      const cam = fx.camera.position;
      sword.spin.rotation.y = Math.atan2(cam.x - ROOT.x, cam.z - ROOT.z);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.6, key: 0.06, duration: 0.3 });
    c.caption(0.1, { speaker: 'Yamamoto', line: 'Ogni cosa del creato, riduciti in cenere…', original: '万象一切灰燼と為せ', cps: 34, hold: 0.32 });

    // S1 — the walking stick alone on the pedestal, the wood starting to crack with fire
    const cT: [number, number, number] = [ROOT.x, ROOT.y + 1.3, ROOT.z];
    c.shot(0, orbit({ target: cT, yaw: 28, pitch: -16, dist: 1.5, fov: 36 }), {
      to: orbit({ target: [cT[0], cT[1] + 0.14, cT[2]], yaw: 16, pitch: -10, dist: 1.15, fov: 34 }),
      hold: T_OLDMAN,
      roll: 0.05,
      rollTo: 0.0,
    });
    tl.set(cane.group, { visible: true }, T_CANE);
    tl.fromTo(cane.mat, { opacity: 0 }, { opacity: 1, duration: 0.2, immediateRender: false }, T_CANE);
    tl.call(() => {
      fx.light([ROOT.x + 0.5, ROOT.y + 1.2, ROOT.z + 0.8], { color: '#FFB27A', intensity: 6, distance: 4, duration: 1.0, attack: 0.25 });
      fx.sfx('mythic_rumble', { volume: 0.28, rate: 0.55 });
      fx.stream({ rate: 30, duration: 0.8, count: 0, at: [ROOT.x, ROOT.y + 0.9, ROOT.z], spread: [0.25, 0.6, 0.25], velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.6] }, life: [0.6, 1.0], size: [0.012, 0.024], color: [EMBER, FLAME_HOT], shape: 'ember', gravity: -0.3, intensity: 2.2 });
    }, [], T_CANE);
    tl.fromTo(cane.burn, { value: 0 }, { value: 0.55, duration: 0.6, ease: 'power1.in', immediateRender: false }, T_CRACKS);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.25, rate: 0.6 });
      fx.shock([ROOT.x, ROOT.y + 1.2, ROOT.z], { strength: 0.02, duration: 0.6, radius: 0.5 });
    }, [], T_CRACKS);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.3, rate: 0.7 }), [], T_CRACKS + 0.34);

    // S2 — the Captain-Commander in the haze, eyes shut; then they open
    c.shot(T_OLDMAN, orbit({ target: [0, 2.6, -2.2], yaw: -6, pitch: -9, dist: 7.6, fov: 48 }), {
      to: orbit({ target: [0, 2.75, -2.2], yaw: -2, pitch: -7, dist: 6.7, fov: 46 }),
      hold: T_IGNITE - T_OLDMAN,
      roll: -0.03,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    const app = c.apparition(T_OLDMAN, {
      look: 'duotone',
      colorA: SOOT,
      colorB: IVORY,
      at: [0, 3.0, -3.7],
      height: 5.2,
      from: 'down',
      in: 0.4,
      hold: 0.62,
      out: 0.16,
      intensity: 0.85,
    });
    tl.set(crest, { visible: true }, T_OLDMAN + 0.16);
    tl.fromTo(crestMat, { opacity: 0 }, { opacity: 0.92, duration: 0.25, immediateRender: false }, T_OLDMAN + 0.16);
    tl.fromTo(crest.position, { y: 1.7 }, { y: 2.0, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_OLDMAN + 0.16);
    c.stamp(T_OLDMAN + 0.12, { text: 'CAPITANO COMANDANTE · 一番隊', font: 'mono', x: 0.5, y: 0.18, size: 0.026, color: IVORY, enter: 'wipe', hold: 0.32, out: 0.1, letterSpacing: '0.45em' });
    tl.call(() => {
      fx.light([0, 3.2, -2.6], { color: '#FFD9B0', intensity: 7, distance: 9, duration: 0.8, attack: 0.3 });
      fx.haze('#3A1408', 1.0, 0.6);
      fx.sfx('clash_standoff', { volume: 0.32, rate: 0.7 });
    }, [], T_OLDMAN);
    // the cut-in: the old man's closed eyes… open
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.66,
      height: 0.22,
      window: 0.4,
      windowX: 0.58,
      label: '流刃若火',
      labelFont: 'cjk',
      labelSide: 'left',
      sublabel: 'ryūjin jakka',
      colorA: SOOT,
      colorB: EMBER,
      in: 0.1,
      hold: 0.26,
      out: 0.07,
      seed: 31,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '74px',
          height: '14px',
          marginLeft: '-37px',
          marginTop: '-7px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,240,1) 0%, rgba(255,200,90,1) 30%, rgba(255,90,20,0.6) 55%, rgba(255,80,20,0) 78%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scaleY: 0.1 }, { opacity: 1, scaleY: 1.3, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_EYES_OPEN);
      tl.to(g, { opacity: 0.85, scaleY: 1, duration: 0.14 }, T_EYES_OPEN + 0.08);
    }
    tl.call(() => {
      fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.75 });
      fx.edgeGlow(EMBER, 0.35, 0.08);
    }, [], T_EYES_OPEN);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — RYŪJIN JAKKA: the wood bursts, the blade ignites, the whole vault catches fire
    c.shot(T_IGNITE, SHOT.overTable(-1, { yaw: -52, pitch: 8, dist: 6.6, fov: 40, target: [0, 1.2, -0.6] }), {
      to: SHOT.overTable(-1, { yaw: -44, pitch: 11, dist: 6.0, fov: 42, target: [0, 1.3, -0.6] }),
      hold: T_WIDE - T_IGNITE,
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.to(app.reveal, { value: 0, duration: 0.08 }, T_IGNITE - 0.06);
    tl.set(crest, { visible: false }, T_IGNITE);
    tl.set(cane.group, { visible: false }, T_IGNITE);
    tl.set(sword.group, { visible: true }, T_IGNITE);
    tl.fromTo(sword.heat, { value: 0.4 }, { value: 1, duration: 0.25, immediateRender: false }, T_IGNITE);
    tl.fromTo(sword.sheath, { value: 0 }, { value: 0.6, duration: 0.18, immediateRender: false }, T_IGNITE + 0.02);
    tl.set([wall.mesh, inner.mesh], { visible: true }, T_RING_UP);
    tl.fromTo(wall.amp, { value: 0 }, { value: 0.85, duration: 0.12, immediateRender: false }, T_RING_UP);
    tl.fromTo(wall.level, { value: 0.05 }, { value: 1, duration: 0.42, ease: 'power3.out', immediateRender: false }, T_RING_UP);
    tl.fromTo(inner.amp, { value: 0 }, { value: 0.55, duration: 0.12, immediateRender: false }, T_RING_UP + 0.06);
    tl.fromTo(inner.level, { value: 0.05 }, { value: 1, duration: 0.36, ease: 'power3.out', immediateRender: false }, T_RING_UP + 0.06);
    c.stamp(T_IGNITE + 0.1, { text: 'RYŪJIN JAKKA', font: 'syne', x: 0.5, y: 0.26, size: 0.1, color: FLAME_HOT, enter: 'slam', hold: 0.34, out: 0.1, letterSpacing: '0.06em' });
    c.tableQuake(T_RING_UP + 0.04, { height: 0.18, tilt: 0.12, duration: 0.75, stagger: 0.03 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_explosion', { volume: 0.7, rate: 0.85 });
      fx.sfx('vfx_flame', { volume: 0.8, rate: 0.75 });
      fx.flash(FLAME_HOT, 0.18, 0.2);
      fx.shake(0.35);
      fx.hitStop(0.04, 0.06);
      // the stick's wood torn off in burning splinters
      const at: [number, number, number] = [ROOT.x, ROOT.y + 1.0, ROOT.z];
      fx.burst({ count: 70, at, spread: [0.04, 0.7, 0.04], velocity: { radial: [2.5, 5.5], dir: [0, 1, 0], cone: 1.2, speed: [0.5, 1.5] }, life: [0.5, 0.9], size: [0.03, 0.07], color: [WOOD, '#3A2010', CHAR], shape: 'shard', spin: [-12, 12], gravity: 5, drag: 1.2, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 160, at, spread: [0.05, 0.75, 0.05], velocity: { radial: [2, 6] }, life: [0.4, 0.8], size: [0.02, 0.05], color: [EMBER, FLAME_HOT, WHITE_HEAT], shape: 'spark', stretch: 0.05, gravity: 1.5, drag: 2, intensity: 3 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: EMBER, radius: 7.5, duration: 0.5, facing: 'y', intensity: 2.6, thickness: 0.05 });
      fx.light([ROOT.x, ROOT.y + 1.2, ROOT.z + 0.3], { color: EMBER, intensity: 18, distance: 14, duration: 1.3 });
      fx.ambience(0.16, 0.3);
      fx.post('exposure', 0.82, 0.25);
      fx.key({ color: EMBER, intensity: 0.7, duration: 0.25 });
      fx.haze('#7A2008', 0.9, 0.4);
      fx.pedestalGlow(EMBER, 4, 0.2);
    }, [], T_IGNITE);
    // fire everywhere: embers pouring from the walls over both rows
    tl.call(() => {
      for (const side of [-1, 1]) {
        fx.stream({ rate: 90, duration: 1.0, count: 0, at: [side * 4.6, 0.25, -0.5], spread: [3.2, 0.1, 2.2], velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.6, 1.8] }, life: [0.6, 1.1], size: [0.02, 0.05], color: [EMBER, FLAME_HOT], shape: 'ember', gravity: -0.6, intensity: 2.4 });
      }
      fx.light([-4.5, 1.2, 1.2], { color: EMBER, intensity: 18, distance: 10, duration: 1.0, attack: 0.15 });
    }, [], T_RING_UP + 0.1);

    // S4 — THE ROOM BURNS: straight down from the dark onto the ring of fire
    c.shot(T_WIDE, orbit({ target: [0, 0.3, -0.5], yaw: 18, pitch: 66, dist: 9.0, fov: 54 }), {
      to: orbit({ target: [0, 0.3, -0.5], yaw: 6, pitch: 70, dist: 8.2, fov: 54 }),
      hold: T_BANKAI - T_WIDE,
      roll: 0.05,
      rollTo: 0.0,
    });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.7 });
      fx.sfx('vfx_flame', { volume: 0.5, rate: 0.55, delay: 0.1 });
      fx.burst({ count: 220, at: [RING_C.x, 0.6, RING_C.z], ring: { radius: [RING_R - 0.6, RING_R - 0.1] }, velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1.5, 3.5] }, life: [0.5, 0.9], size: [0.05, 0.1], color: [EMBER, FLAME_HOT], shape: 'ember', gravity: -0.5, intensity: 2.6 });
    }, [], T_WIDE);
    c.stamp(T_WIDE + 0.08, { text: 'LA SALA BRUCIA', font: 'mono', x: 0.5, y: 0.82, size: 0.03, color: FLAME_HOT, enter: 'wipe', hold: 0.3, out: 0.1, letterSpacing: '0.6em' });

    // S5 — BANKAI: ZANKA NO TACHI. Every flame is drawn into the blade; the air dries out.
    c.shot(T_BANKAI, orbit({ target: [ROOT.x, ROOT.y + 0.88, ROOT.z], yaw: -22, pitch: -5, dist: 2.1, fov: 50 }), {
      to: orbit({ target: [ROOT.x, ROOT.y + 0.9, ROOT.z], yaw: -10, pitch: -3, dist: 1.85, fov: 48 }),
      hold: T_EAST - T_BANKAI,
      roll: 0.07,
      rollTo: 0.02,
    });
    c.caption(T_BANKAI + 0.02, { speaker: 'Yamamoto', line: 'Bankai. Zanka no Tachi.', original: '卍解　残火の太刀', cps: 30, hold: 0.36 });
    c.ramp(T_DRAIN, 0.38, { in: 0.06, hold: 0.34, out: 0.16 });
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.45, rate: 0.55 });
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.7 });
      // the flames of the whole room pour into the sword
      const to: [number, number, number] = [ROOT.x, ROOT.y + 1.0, ROOT.z];
      fx.burst({ count: 320, at: to, ring: { radius: [5.5, 8.0] }, spread: [0, 1.2, 0], velocity: { radial: [-10, -6] }, life: [0.6, 0.85], size: [0.025, 0.05], endScale: 0.1, color: [EMBER, FLAME_HOT, '#FF8A3A'], shape: 'spark', stretch: 0.08, drag: 0.2, intensity: 1.8 });
      fx.burst({ count: 160, at: to, ring: { radius: [1.4, 2.6] }, spread: [0, 0.7, 0], velocity: { radial: [-4.5, -3], swirl: [1.5, 3] }, life: [0.45, 0.6], size: [0.02, 0.04], endScale: 0.1, color: [FLAME_HOT, WHITE_HEAT], shape: 'spark', stretch: 0.04, intensity: 2.2 });
      fx.light(to, { color: FLAME_HOT, intensity: 9, distance: 6, duration: 0.8, attack: 0.3 });
    }, [], T_DRAIN);
    // the near ring would fill the low angle: it is the first to be swallowed
    tl.set(inner.amp, { value: 0 }, T_BANKAI);
    tl.set(wall.amp, { value: 0.6 }, T_BANKAI);
    tl.to(wall.level, { value: 0.0, duration: 0.42, ease: 'power2.in' }, T_DRAIN + 0.04);
    tl.to(inner.level, { value: 0.0, duration: 0.3, ease: 'power2.in' }, T_DRAIN);
    tl.to([wall.amp, inner.amp], { value: 0, duration: 0.16 }, T_DRAIN + 0.4);
    tl.set([wall.mesh, inner.mesh], { visible: false }, T_DRAIN + 0.58);
    tl.to(sword.sheath, { value: 1.3, duration: 0.2 }, T_DRAIN);
    tl.to(sword.sheath, { value: 0, duration: 0.18, ease: 'power2.in' }, T_DRY - 0.04);
    tl.to(sword.char, { value: 1, duration: 0.22, ease: 'power2.in' }, T_DRY - 0.08);
    // the air dries out: colour drains, the floor cracks like parched earth
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.5, rate: 0.55 });
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.6 });
      fx.post('saturation', 0.32, 0.3);
      fx.post('grain', 0.12, 0.3);
      fx.post('exposure', 0.72, 0.3);
      fx.ambience(0.1, 0.3);
      fx.haze(DRY, 0.8, 0.5);
      fx.key({ color: '#E8D2B0', intensity: 0.35, duration: 0.3 });
      fx.crack([disc.x, 0.06, disc.z + 0.4], { color: DRY, radius: 3.4, duration: 1.4, intensity: 1.4, scale: 4.2 });
      fx.edgeGlow(EMBER, 0.3, 0.1);
      fx.shock([ROOT.x, ROOT.y + 1.1, ROOT.z], { strength: 0.03, duration: 0.7, radius: 0.8 });
      // the last moisture flashing off as steam
      fx.burst({ count: 40, at: [ROOT.x, ROOT.y + 0.9, ROOT.z], spread: [0.4, 0.8, 0.4], velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.0] }, life: [0.8, 1.2], size: [0.25, 0.5], endScale: 1.8, color: ['#D8C8B0', '#A89880'], shape: 'smoke', drag: 1.5, blend: 'alpha', intensity: 0.5 });
    }, [], T_DRY);
    c.stamp(T_DRY + 0.02, { text: '残火の太刀', font: 'cjk', x: 0.22, y: 0.5, size: 0.11, color: WHITE_HEAT, enter: 'slam', hold: 0.3, out: 0.08 });
    c.stamp(T_DRY + 0.08, { text: 'UMIDITÀ 0%', font: 'mono', x: 0.8, y: 0.8, size: 0.026, color: DRY, enter: 'wipe', hold: 0.24, out: 0.08, letterSpacing: '0.3em' });

    // S6 — HIGASHI: KYOKUJITSUJIN. One horizontal cut across the vault; what it touches is ash.
    c.shot(T_EAST, orbit({ target: [0, 1.6, -0.55], yaw: 78, pitch: 4, dist: 5.4, fov: 46 }), {
      to: orbit({ target: [0, 1.6, -0.55], yaw: 70, pitch: 3, dist: 4.9, fov: 46 }),
      hold: T_HERO_CUT - T_EAST,
      roll: -0.04,
      rollTo: 0,
    });
    tl.set(aim, { free: 0 }, T_EAST);
    // the sword swings from upright to a level cut, sweeping across the camera's view
    tl.set(sword.spin.rotation, { y: Math.PI / 2 - 0.15 }, T_EAST);
    tl.fromTo(sword.group.rotation, { z: 0.35 }, { z: -Math.PI / 2 - 0.5, duration: 0.16, ease: 'power4.in', immediateRender: false }, T_EAST + 0.04);
    tl.fromTo(sword.group.position, { y: ROOT.y }, { y: ROOT.y + 1.0, duration: 0.16, ease: 'power2.out', immediateRender: false }, T_EAST + 0.04);
    c.stamp(T_EAST + 0.08, { text: '東 · EST — KYOKUJITSUJIN', font: 'mono', x: 0.5, y: 0.8, size: 0.028, color: WHITE_HEAT, enter: 'wipe', hold: 0.3, out: 0.08, letterSpacing: '0.3em' });
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.75, rate: 0.7 });
      fx.sfx('mythic_sword_draw', { volume: 0.45, rate: 1.2 });
      fx.slash([0, 1.75, -0.55], { color: WHITE_HEAT, length: 16, width: 0.05, duration: 0.42, intensity: 6, facing: 'x', angle: 0.02, curve: 0.04 });
      fx.slash([0, 1.75, -0.55], { color: EMBER, length: 15, width: 0.16, duration: 0.5, intensity: 2.4, facing: 'x', angle: 0.02, curve: 0.04 });
      fx.flash(WHITE_HEAT, 0.25, 0.2);
      fx.hitStop(0.06, 0.05);
      fx.shake(0.3);
      fx.light([0, 1.8, -0.4], { color: WHITE_HEAT, intensity: 24, distance: 12, duration: 0.5 });
    }, [], T_EAST + 0.2);
    // what the edge touched turns to ash and drifts away
    tl.call(() => {
      fx.burst({ count: 220, at: [0, 1.75, -0.55], spread: [0.06, 0.05, 6.5], velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.2, 0.7] }, life: [0.8, 1.3], size: [0.03, 0.07], color: ['#3A3330', '#6A5E56', '#1E1A18'], shape: 'square', spin: [-4, 4], gravity: -0.2, drag: 1.2, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 80, at: [0, 1.75, -0.55], spread: [0.06, 0.03, 6.5], velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.2, 0.9] }, life: [0.4, 0.8], size: [0.015, 0.03], color: [EMBER, FLAME_HOT], shape: 'ember', gravity: -0.4, intensity: 2.4 });
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.06, tilt: 0.1, duration: 0.4, delay: Math.abs(s.group.position.x) * 0.02 });
    }, [], T_EAST + 0.26);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // the blade crumbles into embers that form the slab
    tl.call(() => {
      fx.burst({ count: 140, at: [0, 1.7, -0.55], spread: [0.7, 0.3, 0.1], velocity: { radial: [-1.6, -0.8] }, life: [0.35, 0.5], size: [0.03, 0.06], endScale: 0.2, color: [EMBER, FLAME_HOT], shape: 'ember', intensity: 3 });
    }, [], T_FORM - 0.06);
    tl.set(sword.group, { visible: false }, T_FORM);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 0.25, 0.1], scale: 0.35, rot: [0, 0, -0.25], duration: 0.4, ease: 'power3.out' });
    c.lightsUp(T_FORM, { ambience: 0.26, exposure: 0.92, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.7 });
      fx.post('saturation', 0.85, 0.5);
      fx.post('grain', 0, 0.6);
      fx.key({ color: '#FFE2C2', angle: 0.24, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.5);
    }, [], T_FORM);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.0, pitch: -12, yaw: -10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -8, yaw: -3, fov: 45 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: FLAME_HOT, flareColor: '#FFE6C8', flash: 0.08 });

    // NISHI: ZANJITSU GOKUI — fifteen million degrees wrapped around the slab, for a breath
    tl.set(coronaMesh, { visible: true }, T_WEST);
    tl.fromTo(corona, { value: 0 }, { value: 0.6, duration: 0.14, immediateRender: false }, T_WEST);
    tl.fromTo(coronaMesh.scale, { x: 0.8, y: 0.8 }, { x: 1.06, y: 1.06, duration: 0.7, ease: 'power2.out', immediateRender: false }, T_WEST);
    tl.to(corona, { value: 0, duration: 0.5, ease: 'power2.in' }, T_WEST + 0.5);
    tl.set(coronaMesh, { visible: false }, T_WEST + 1.02);
    c.stamp(T_WEST + 0.06, { text: '西 · OVEST — ZANJITSU GOKUI', font: 'mono', x: 0.5, y: 0.2, size: 0.024, color: FLAME_HOT, enter: 'wipe', hold: 0.46, out: 0.12, letterSpacing: '0.3em' });
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.4, rate: 0.9 });
      fx.light(core, { color: EMBER, intensity: 12, distance: 6, duration: 0.9, attack: 0.1 });
      fx.shock(core, { strength: 0.025, duration: 0.8, radius: 0.9 });
    }, [], T_WEST);
    // ash and a few last embers drift down through the light
    tl.call(() => {
      fx.stream({ rate: 30, duration: 1.0, count: 0, at: [0, 3.4, -0.6], spread: [2.4, 0.3, 1.4], velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.15, 0.4] }, life: [1.0, 1.3], size: [0.025, 0.05], color: ['#5A5048', '#8A7C70', '#2A2420'], shape: 'square', spin: [-3, 3], drag: 1.2, blend: 'alpha', intensity: 1 });
      fx.stream({ rate: 12, duration: 0.9, count: 0, at: [0, 3.0, -0.6], spread: [2.0, 0.3, 1.0], velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.1, 0.3] }, life: [0.8, 1.2], size: [0.015, 0.03], color: [EMBER, FLAME_HOT], shape: 'ember', intensity: 2.2 });
    }, [], T_HERO + 0.1);

    // his eyes, open, catch the fire on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.3, size: 0.12, endScale: 0.2, color: WHITE_HEAT, shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.24, size: 0.05, endScale: 2.2, color: EMBER, shape: 'ring', intensity: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.8 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_HERO + 0.7);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default ryujinJakka;
