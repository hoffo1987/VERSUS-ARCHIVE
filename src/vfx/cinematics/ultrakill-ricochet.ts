import * as THREE from 'three/webgpu';
import { uniform, float, color, mix, abs, dot, floor, uv, vec2, normalView, positionViewDirection, texture } from 'three/tsl';
import type { CinematicDef, EntranceContext } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, rattle, mixHex } from '../choreo';

/**
 * RIMBALZO ULTRAKILL — V1 (ULTRAKILL). The coin shot, in 2.5 s.
 *
 *  0.00  The vault drops to a low, heroic angle. A gold coin (lathed mesh, raised rim, glowing
 *        edge) is thumb-flicked up from the right of the pedestal: "ching". It tumbles end over
 *        end on a true parabola, a thin gold streak behind it; the room holds its breath.
 *  0.62  Apex: the coin turns its face to the lens and GLINTS — the ricoshot window.
 *  0.78  BANG. A railgun beam (electric blue sheath, white core, crackling arc) fires from
 *        off-screen left and nails the coin dead-on: hit-stop freeze, white frame, gold sparks
 *        frozen mid-air, the coin rings white-hot and is kicked out of frame. "+RICOSHOT" pops on
 *        the style feed and, inside the freeze, the STYLE RANK letter rolls D → C → B → A.
 *  0.80  The beam RICOCHETS straight down onto the pedestal, amplified and blood-red: the camera
 *        whips down with it, red-blue spark explosion, ground shockwave, scorched fissures, fireball,
 *        table slabs jump, heavy shake. Rank: S — SUPREME.
 *  0.88  The slab is forged inside the beam column and SLAMS down to rest at 1.14 (afterimages, squash,
 *        second micro hit-stop) and the meter maxes out: ULTRAKILL. Blood is fuel: red sparks rain on
 *        it, then the spray is DRAWN INTO the slab (V1 heals on blood) and its kintsugi flares.
 *  1.62  Coda — "la moneta decide": the coin falls back from the sky, lands on its edge on the
 *        pedestal with a tink, wobbles like Euler's disk, lies flat, glints and pops like a
 *        collected pickup. The slab sits clean and readable for the final beat.
 */

type FU = THREE.UniformNode<'float', number>;

const GOLD = '#E6B84C';
const GOLD_HOT = '#FFE3A0';
const WHITE_HOT = '#FFF6E2';
const BEAM_WHITE = '#F2F7FF';

const COIN_R = 0.2;
const COIN_T = 0.026;

/* where things happen (world units; pedestal top is (0, 0.3, -0.55)) */
const FLICK = new THREE.Vector3(1.4, 0.55, -0.1);
const APEX = new THREE.Vector3(0.42, 2.2, -0.5);
const GUN = new THREE.Vector3(-6.6, 2.9, 1.0);
const LAND = new THREE.Vector3(0.6, 0.3, -0.2);
const TAG_AT = new THREE.Vector3(1.62, 1.72, -0.3);

/* camera: low heroic angle on the flip, whip-tilt down with the ricochet, then a hero pose a touch
   above the stock 'mythic' one (eye-level glass catches the room and washes the plate out) */
const CAM_FLIP: CameraPose = { position: [-0.4, 1.25, 4.7], target: [0.3, 1.85, -0.55], fov: 45 };
const CAM_TILT: CameraPose = { position: [-0.2, 1.95, 4.6], target: [0.05, 1.5, -0.55], fov: 45 };
const CAM_END: CameraPose = { position: [0, 2.6, 4.4], target: [0, 1.4, -0.55], fov: 42 };

/* coda: the wobble starts at tilt WOB_A; the fall spins into exactly that orientation */
const WOB_A = 1.25;
const X_LAND = -Math.PI / 2 + WOB_A - Math.PI * 4;

/* ── the coin: lathe profile with a raised rim, metallic gold + emissive edge ─────────────── */
interface Coin {
  root: THREE.Group;
  spin: THREE.Group;
  glow: FU;
  heat: FU;
  rim: FU;
}

function makeCoin(fx: FxScope): Coin {
  const R = COIN_R;
  const h = COIN_T / 2;
  const pts: [number, number][] = [
    [0, h * 0.7],
    [R * 0.72, h * 0.7],
    [R * 0.8, h],
    [R * 0.95, h],
    [R, h * 0.55],
    [R, -h * 0.55],
    [R * 0.95, -h],
    [R * 0.8, -h],
    [R * 0.72, -h * 0.7],
    [0, -h * 0.7],
  ];
  const prof = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(prof, 44);
  geo.rotateX(Math.PI / 2); // lathe axis y → z (face towards +z)

  const glow = uniform(0.35);
  const heat = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ color: GOLD, metalness: 1, roughness: 0.24, side: THREE.DoubleSide }));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
  mat.emissiveNode = mix(color(GOLD), color(WHITE_HOT), heat).mul(fres.mul(1.8).add(glow));

  const rimH = fx.glowMaterial({ color: GOLD_HOT, intensity: 1.4, opacity: 0.9 });
  const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(R * 1.01, 0.008, 6, 48), rimH.material);
  rimMesh.renderOrder = 24;

  const coinMesh = new THREE.Mesh(geo, mat);
  const spin = new THREE.Group();
  spin.add(coinMesh, rimMesh);
  const root = new THREE.Group();
  root.add(spin);
  root.frustumCulled = false;
  coinMesh.frustumCulled = false;
  rimMesh.frustumCulled = false;
  return { root, spin, glow, heat, rim: rimH.intensity };
}

/* ── "+RICOSHOT" style-feed tag (procedural canvas text) ─────────────────────────────────── */
interface Tag {
  mesh: THREE.Mesh;
  op: FU;
}

function makeTag(fx: FxScope, red: string, redHot: string): Tag {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 320;
  const g = c.getContext('2d')!;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  const word = 'RICOSHOT';
  g.font = 'italic 800 150px "Syne", "Oswald", sans-serif';
  const fit = Math.min(1, 960 / (g.measureText('+').width + g.measureText(word).width + 14));
  g.font = `italic 800 ${Math.floor(150 * fit)}px "Syne", "Oswald", sans-serif`;
  const plusW = g.measureText('+').width;
  const wordW = g.measureText(word).width;
  const x0 = Math.max(8, (1024 - plusW - wordW - 14) / 2);
  g.fillStyle = redHot;
  g.fillText('+', x0, 100);
  g.fillStyle = '#F2EDE4';
  g.fillText(word, x0 + plusW + 14, 100);
  // editorial rule + mono caption (sized to stay legible at 540p)
  g.fillStyle = red;
  g.fillRect(x0, 184, plusW + wordW + 14, 12);
  g.font = '800 62px "JetBrains Mono", ui-monospace, monospace';
  g.fillStyle = '#F2EDE4';
  g.fillText('V1 // STYLE +100', x0, 254);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  const op = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide }));
  const px = texture(tex);
  mat.colorNode = px.rgb.mul(1.25);
  mat.opacityNode = px.a.mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.40625), mat);
  mesh.renderOrder = 40;
  mesh.frustumCulled = false;
  return { mesh, op };
}

/* ── style meter: the rank climbs D → C → B → A → S → ULTRAKILL (one atlas, a row uniform) ──── */
const RANKS: readonly (readonly [string, string, string])[] = [
  ['D', 'ESTRUCTIVE', '#7FA8F2'],
  ['C', 'HAOTIC', '#6CCB72'],
  ['B', 'RUTAL', '#F2CE48'],
  ['A', 'NARCHIC', '#FF8D3A'],
  ['S', 'UPREME', '#FF3A2E'],
  ['ULTRAKILL', '', GOLD_HOT],
];
const RANK_S = 4;
const RANK_UK = 5;
const ROW_H = 240;

interface Rank {
  mesh: THREE.Mesh;
  op: FU;
  row: FU;
  flash: FU;
}

function makeRank(fx: FxScope, red: string): Rank {
  const N = RANKS.length;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = ROW_H * N;
  const g = c.getContext('2d')!;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const font = (px: number) => `italic 800 ${Math.floor(px)}px "Syne", "Oswald", sans-serif`;
  // the game's chunky hard drop shadow: legible over every flash
  g.shadowColor = 'rgba(8, 6, 6, 0.92)';
  g.shadowOffsetX = 7;
  g.shadowOffsetY = 7;
  g.shadowBlur = 0;
  RANKS.forEach(([head, tail, ink], i) => {
    const base = i * ROW_H + 182;
    const small = 0.46; // the rest of the word, set beside the big letter (D|ESTRUCTIVE)
    let big = tail ? 200 : 168;
    g.font = font(big);
    let hw = g.measureText(head).width;
    g.font = font(big * small);
    let tw = tail ? g.measureText(tail).width + 8 : 0;
    const fit = Math.min(1, 960 / (hw + tw));
    big *= fit;
    hw *= fit;
    tw *= fit;
    const x0 = (1024 - hw - tw) / 2;
    g.font = font(big);
    if (tail) g.fillStyle = ink;
    else {
      const grad = g.createLinearGradient(0, base - big * 0.78, 0, base);
      grad.addColorStop(0, '#FFF4CC');
      grad.addColorStop(0.5, GOLD_HOT);
      grad.addColorStop(1, GOLD);
      g.fillStyle = grad;
    }
    g.fillText(head, x0, base);
    if (tail) {
      g.font = font(big * small);
      g.fillStyle = '#F2EDE4';
      g.fillText(tail, x0 + hw + 8 * fit, base);
    }
    g.fillStyle = tail ? ink : red;
    g.fillRect(x0, base + 16, hw + tw, 8);
  });
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  const op = uniform(0);
  const row = uniform(0);
  const flash = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide }));
  // row 0 is the top of the canvas (= the top of the texture)
  const px = texture(tex, vec2(uv().x, uv().y.add(float(N - 1).sub(floor(row))).div(N)));
  mat.colorNode = px.rgb.mul(flash.mul(1.6).add(1.2));
  mat.opacityNode = px.a.mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.25, (1.25 * ROW_H) / 1024), mat);
  mesh.renderOrder = 41;
  mesh.frustumCulled = false;
  return { mesh, op, row, flash };
}

/* scratch vectors (no allocations in per-frame hooks / hot callbacks) */
const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();

function goldSparks(ctx: EntranceContext, at: THREE.Vector3, count: number, speed: readonly [number, number], delay: readonly [number, number] = [0, 0]): void {
  ctx.fx.burst({
    count,
    at,
    spread: 0.04,
    velocity: { dir: [0, 1, 0], cone: Math.PI, speed },
    life: [0.25, 0.6],
    size: [0.03, 0.065],
    color: [GOLD, GOLD_HOT, WHITE_HOT],
    gravity: 5,
    drag: 2.6,
    shape: 'spark',
    stretch: 0.06,
    hot: 1,
    intensity: 3.2,
    delay,
  });
}

const ultrakillRicochet: CinematicDef = {
  id: 'ultrakill-ricochet',
  title: 'RIMBALZO ULTRAKILL',
  subtitle: 'V1 — la moneta decide. Il sangue è carburante.',
  owner: 'v1',
  fn: (ctx, tl) => {
    const { fx, character, colors, slab } = ctx;
    const BLUE = colors.primaryHex; // #2A6BFF
    const RED = colors.secondaryHex; // #FF2B2B
    // a hair cooler than the slab blue: saturated #2A6BFF tone-maps towards violet at beam intensities
    const BEAM_BLUE = mixHex(BLUE, '#3FA0FF', 0.4);
    const BLUE_HOT = mixHex(BEAM_BLUE, '#FFFFFF', 0.5);
    const RED_HOT = mixHex(RED, '#FFE6D8', 0.45);
    const BLOOD = mixHex(RED, '#2A0004', 0.45);
    const DEEP_RED = '#B3121B';
    const ped = ctx.pedestalTop.clone();
    const pedHit = ped.clone().setY(ped.y + 0.03);
    const _hit = new THREE.Vector3().copy(APEX);

    // Built now (hidden at near-zero scale) so their shaders compile during the prelude.
    const coin = makeCoin(fx);
    coin.root.position.copy(FLICK);
    coin.root.scale.setScalar(0.0001);
    coin.spin.rotation.set(0, 0.45, 0.2);
    fx.add(coin.root);
    const tag = makeTag(fx, RED, mixHex(RED, '#FFFFFF', 0.25));
    tag.mesh.position.copy(TAG_AT);
    tag.mesh.scale.setScalar(0.0001);
    fx.add(tag.mesh);
    // the rank letter rides above the feed (hidden with it until the shot)
    const rank = makeRank(fx, RED);
    rank.mesh.position.set(0, 0.37, 0.001);
    tag.mesh.add(rank.mesh);
    const rankUp = (k: number, punch: number): void => {
      rank.row.value = k;
      rank.flash.value = 1;
      fx.fromTo(rank.mesh.scale, { x: 1 + punch, y: 1 + punch, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.12 + punch * 0.3, ease: 'back.out(2.6)', overwrite: true });
      fx.tween(rank.flash, { value: 0, duration: 0.1 + punch * 0.5, ease: 'power2.out', overwrite: true });
    };
    const face = ctx.rest.position.clone();
    face.z += 0.12;

    let coinTrail: ((fade?: number) => void) | null = null;

    // Euler's-disk wobble state for the coda (driven by tl tweens, applied per frame)
    const wob = { on: 0, a: 1.25, p: 0, hop: 0 };
    fx.onUpdate(() => {
      if (wob.on < 0.5) return;
      coin.spin.rotation.set(-Math.PI / 2 + wob.a, wob.p, 0, 'YXZ');
      coin.root.position.y = LAND.y + COIN_R * Math.sin(wob.a) + COIN_T * 0.5 * Math.cos(wob.a) + wob.hop;
    });

    /* ── BEAT 1 · the flip ─────────────────────────────────────────────── */
    tl.call(() => void fx.cameraTo(CAM_FLIP, { duration: 0.78, ease: 'power2.inOut' }), [], 0);

    tl.set(coin.root.scale, { x: 1, y: 1, z: 1 }, 0.06);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_coin', { volume: 1 });
      coinTrail = fx.trail(coin.root, { color: GOLD, width: 0.055, length: 18, intensity: 1.8 });
      fx.burst({
        count: 12,
        at: FLICK,
        spread: 0.03,
        velocity: { dir: [-0.4, 1, 0], cone: 0.7, speed: [1.5, 3.5] },
        life: [0.15, 0.3],
        size: [0.018, 0.035],
        color: [GOLD_HOT, WHITE_HOT],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      fx.burst({ count: 1, at: FLICK, life: 0.18, size: 0.32, endScale: 0.3, color: GOLD_HOT, shape: 'star', intensity: 4, spin: 3 });
    }, [], 0.06);
    // true projectile arc: linear in x/z, quadratic ease-out (= constant gravity) in y
    tl.fromTo(coin.root.position, { x: FLICK.x, z: FLICK.z }, { x: APEX.x, z: APEX.z, duration: 0.6, ease: 'none', immediateRender: false }, 0.06);
    tl.fromTo(coin.root.position, { y: FLICK.y }, { y: APEX.y, duration: 0.6, ease: 'power2.out', immediateRender: false }, 0.06);
    // end over end: exactly 4 turns, so the face meets the lens at the apex glint
    tl.fromTo(coin.spin.rotation, { x: 0 }, { x: -Math.PI * 8, duration: 0.6, ease: 'power1.out', immediateRender: false }, 0.06);
    tl.to(coin.spin.rotation, { z: -0.25, duration: 0.6, ease: 'sine.inOut' }, 0.06);
    // hang + the first centimetres of the fall
    tl.to(coin.root.position, { y: APEX.y - 0.08, x: APEX.x - 0.03, duration: 0.14, ease: 'power2.in' }, 0.66);
    tl.to(coin.spin.rotation, { x: `-=${1.1}`, duration: 0.14, ease: 'none' }, 0.66);

    // the room holds its breath
    tl.call(() => {
      fx.ambience(0.07, 0.25);
      fx.post('exposure', 0.82, 0.25);
      fx.key({ intensity: 0.3, duration: 0.25 });
    }, [], 0.46);

    // apex glint — the ricoshot window
    tl.call(() => {
      const p = coin.root.position;
      fx.burst({ count: 1, at: p, life: 0.3, size: 0.85, endScale: 0.25, color: GOLD_HOT, shape: 'star', intensity: 5, spin: 2.2 });
      fx.burst({ count: 1, at: p, life: 0.24, size: 0.5, endScale: 1.6, color: GOLD, shape: 'ring', intensity: 2.4 });
      fx.light(p, { color: GOLD_HOT, intensity: 9, duration: 0.3, distance: 5 });
    }, [], 0.62);
    tl.to(coin.glow, { value: 2.6, duration: 0.04, ease: 'power2.out' }, 0.62);
    tl.to(coin.glow, { value: 0.6, duration: 0.14, ease: 'power2.in' }, 0.66);
    tl.to(coin.rim, { value: 4, duration: 0.04 }, 0.62);
    tl.to(coin.rim, { value: 1.8, duration: 0.14 }, 0.66);

    /* ── BEAT 2 · the shot + the ricochet ──────────────────────────────── */
    tl.call(() => {
      const hit = _hit.copy(coin.root.position);
      coinTrail?.(0.12);
      // railgun: electric-blue sheath, white core, crackling arc
      fx.beam(GUN, hit, { color: BEAM_BLUE, width: 0.12, duration: 0.34, intensity: 2, attack: 0.015 });
      fx.beam(GUN, hit, { color: BEAM_WHITE, width: 0.018, duration: 0.26, intensity: 3.6, attack: 0.015 });
      fx.bolt(GUN, hit, { color: BLUE_HOT, segments: 24, jitter: 0.018, branches: 1, duration: 0.3, width: 0.011, intensity: 5 });
      fx.sfx('mythic_laser', { volume: 0.95 });
      fx.sfx(character.vfx.sfxKey || 'mythic_coin', { volume: 0.9, rate: 1.45 }); // the ricoshot "ding"
      fx.hitStop(0.15, 0.03);
      fx.flash('#FFFFFF', 0.3, 0.09);
      fx.fov(-4);
      fx.post('chroma', 0.012, 0.05);
      fx.light(hit, { color: BLUE_HOT, intensity: 32, duration: 0.35, distance: 7 });
      // the coin bursts into gold
      goldSparks(ctx, hit, 120, [3, 9], [-0.075, -0.03]);
      fx.burst({
        count: 22,
        at: hit,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 4] },
        life: [0.35, 0.7],
        size: [0.03, 0.06],
        color: [GOLD, GOLD_HOT],
        gravity: 7,
        drag: 1.5,
        shape: 'shard',
        spin: [-14, 14],
        intensity: 2.4,
        delay: [-0.06, -0.02],
      });
      fx.burst({ count: 1, at: hit, life: 0.22, size: 1.5, endScale: 0.4, color: WHITE_HOT, shape: 'star', intensity: 5, spin: 1.5 });
      fx.shockwave(hit, { color: GOLD, radius: 1.1, duration: 0.3, thickness: 0.05, facing: 'camera', intensity: 2.2 });
      // "+RICOSHOT" slides onto the style feed (real time: it pops during the freeze)
      tag.mesh.quaternion.copy(fx.camera.quaternion);
      tag.mesh.position.copy(TAG_AT).x += 0.35;
      const tt = fx.timeline();
      tt.to(tag.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'back.out(2.4)' }, 0);
      tt.to(tag.mesh.position, { x: TAG_AT.x, duration: 0.14, ease: 'power3.out' }, 0);
      tt.to(tag.op, { value: 1, duration: 0.05 }, 0);
      tt.to(tag.mesh.position, { y: TAG_AT.y + 0.16, duration: 0.34, ease: 'power1.in' }, 0.3);
      tt.to(tag.op, { value: 0, duration: 0.18, ease: 'power2.in' }, 0.44);
      // the style rank rolls up inside the freeze: D → C → B → A (S lands with the ricochet)
      tt.to(rank.op, { value: 1, duration: 0.04 }, 0);
      for (let k = 0; k < RANK_S; k++) tt.call(() => rankUp(k, 0.12 + k * 0.03), [], k * 0.035);
    }, [], 0.78);
    // chroma is a spike, not a filter: almost clean again when the slab arrives
    tl.call(() => void fx.post('chroma', 0.003, 0.15), [], 0.82);
    // the coin rings white-hot and is kicked out of frame
    tl.to(coin.heat, { value: 1, duration: 0.02 }, 0.78);
    tl.to(coin.glow, { value: 2.2, duration: 0.02 }, 0.78);
    tl.to(coin.root.position, { x: `+=${0.9}`, y: `+=${3.4}`, duration: 0.42, ease: 'power2.out' }, 0.785);
    tl.to(coin.spin.rotation, { x: `-=${26}`, y: `+=${5}`, duration: 0.5, ease: 'power1.out' }, 0.785);
    tl.to(coin.heat, { value: 0.1, duration: 0.8, ease: 'power1.out' }, 0.95);
    tl.to(coin.glow, { value: 0.3, duration: 0.8, ease: 'power1.out' }, 0.95);

    // RICOCHET — straight down onto the pedestal, amplified and blood-red
    tl.call(() => {
      const hit = _hit;
      rankUp(RANK_S, 0.24);
      fx.beam(hit, pedHit, { color: RED, width: 0.19, duration: 0.3, intensity: 3.2, attack: 0.02 });
      fx.beam(hit, pedHit, { color: RED_HOT, width: 0.04, duration: 0.24, intensity: 4, attack: 0.02 });
      fx.bolt(hit, pedHit, { color: BLUE_HOT, segments: 14, jitter: 0.05, branches: 2, duration: 0.3, width: 0.015, intensity: 4.5 });
      _dir.subVectors(pedHit, hit).normalize();
      fx.burst({
        count: 26,
        at: hit,
        spread: 0.03,
        velocity: { dir: _dir, cone: 0.05, speed: [11, 17] },
        life: [0.1, 0.17],
        size: [0.02, 0.04],
        color: [RED_HOT, '#FFFFFF'],
        drag: 0.2,
        shape: 'spark',
        stretch: 0.035,
        hot: 1,
        intensity: 3.5,
      });

      // impact on the pedestal
      fx.sfx('mythic_explosion', { volume: 0.9 });
      fx.shockwave(pedHit, { color: RED, radius: 3.4, duration: 0.6, facing: 'y', intensity: 4, thickness: 0.06 });
      fx.shockwave(_tmp.copy(ped).setY(ped.y + 0.012), { color: BLUE_HOT, radius: 2.5, duration: 0.5, facing: 'y', intensity: 3, thickness: 0.045, delay: 0.06 });
      fx.sphere(_tmp.copy(ped).setY(ped.y + 0.15), { mode: 'energy', radius: 0.7, color: RED, intensity: 3, duration: 0.34, grow: 0.07 });
      fx.crack(_tmp.copy(ped).setY(ped.y + 0.006), { color: RED, radius: 0.95, duration: 1.3, intensity: 4, scale: 3.6 });
      fx.burst({
        count: 90,
        at: _tmp.copy(ped).setY(ped.y + 0.06),
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.25, speed: [3, 9] },
        life: [0.3, 0.7],
        size: [0.024, 0.055],
        color: [RED, RED_HOT, '#FFF1E8'],
        gravity: 9,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.9,
        intensity: 3.2,
      });
      fx.burst({
        count: 50,
        at: _tmp.copy(ped).setY(ped.y + 0.05),
        ring: { radius: [0.1, 0.3], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.8], radial: [3, 7] },
        life: [0.25, 0.5],
        size: [0.02, 0.045],
        color: [BLUE, BLUE_HOT],
        gravity: 4,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      fx.burst({
        count: 18,
        at: _tmp.copy(ped).setY(ped.y + 0.1),
        ring: { radius: [0.3, 0.8], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.8], radial: [0.6, 1.4] },
        life: [0.8, 1.2],
        size: [0.35, 0.7],
        endScale: 2.2,
        color: ['#5A2A2A', '#6B3A34', '#4A2424'],
        gravity: -0.6,
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.8,
      });
      fx.light(_tmp.copy(ped).setY(ped.y + 0.45), { color: RED, intensity: 24, duration: 0.55, distance: 8 });
      fx.shake(0.6);
      fx.fov(8);
      fx.flash(RED_HOT, 0.1, 0.16);
      fx.haze(RED, 0.3, 0.9);
      fx.pedestalGlow(RED, 6, 0.08);
      fx.pedestalKick(22, 1.3);
      fx.post('saturation', 1.25, 0.15);
      fx.post('exposure', 1.08, 0.12);
      for (const s of ctx.tableSlabs) {
        const d = s.group.position.distanceTo(ped);
        fx.jolt(s.group, { height: 0.06 + 0.4 / (1 + d), tilt: 0.05, duration: 0.55, delay: d * 0.025 });
      }
      void fx.cameraTo(CAM_TILT, { duration: 0.38, ease: 'power3.out' });
    }, [], 0.8);

    /* ── BEAT 3 · the slab is forged in the beam and slams to rest ─────── */
    reveal(ctx, tl, 0.88);
    enterFrom(ctx, tl, 0.88, { offset: [0, 0.62, 0.05], rot: [-0.32, 0, 0.06], duration: 0.26, ease: 'power3.in', rotEase: 'power2.in' });
    tl.call(() => slab.pulse(3, 0.5), [], 0.88);
    for (const t of [1.01, 1.08]) {
      tl.call(() => {
        const g = fx.ghost(slab, { color: BLUE_HOT, opacity: 0.55, intensity: 1.8, portrait: 0.3, duration: 0.22 });
        fx.tween(g.opacity, { value: 0, duration: 0.2, ease: 'power2.in' });
      }, [], t);
    }

    // SLAM
    squash(ctx, tl, 1.14, 0.14, 0.34);
    rattle(ctx, tl, 1.15, 0.022, 0.24, 6);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.75 });
      fx.hitStop(0.05, 0.06);
      rankUp(RANK_UK, 0.5); // the meter maxes out
      fx.shake(0.32);
      fx.shockwave(pedHit, { color: RED_HOT, radius: 2.4, duration: 0.45, facing: 'y', intensity: 3.2, thickness: 0.07 });
      fx.light(_tmp.copy(ped).setY(ped.y + 0.12).add(_dir.set(0, 0, 0.7)), { color: RED_HOT, intensity: 10, duration: 0.35 });
      fx.post('chroma', 0, 0.35);
      fx.burst({
        count: 36,
        at: _tmp.copy(ped).setY(ped.y + 0.08),
        ring: { radius: [0.3, 0.6], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.5, 4.5], radial: [1, 3] },
        life: [0.25, 0.55],
        size: [0.02, 0.045],
        color: [RED, GOLD_HOT, '#FFF1E8'],
        gravity: 8,
        drag: 1.8,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      fx.burst({
        count: 12,
        at: _tmp.copy(ped).setY(ped.y + 0.12),
        ring: { radius: [0.5, 0.9], axis: 'y' },
        velocity: { radial: [0.8, 1.6] },
        life: [0.7, 1.0],
        size: [0.3, 0.55],
        endScale: 2,
        color: ['#5A2A2A', '#6B3A34'],
        gravity: -0.4,
        drag: 1.6,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.65,
      });
      // blood is fuel: a short, dense rain of blood-red streaks across the slab face
      fx.stream({
        rate: 200,
        duration: 0.35,
        count: 0,
        at: [0.05, 2.9, -0.25],
        spread: [1.5, 0.15, 0.14],
        velocity: { dir: [0, -1, 0], cone: 0.06, speed: [4, 6.5] },
        life: [0.4, 0.58],
        size: [0.035, 0.06],
        color: [RED, BLOOD, DEEP_RED],
        gravity: 9,
        drag: 0.2,
        shape: 'spark',
        stretch: 0.4,
        hot: 0,
        intensity: [1.4, 1.8],
      });
      fx.stream({
        rate: 34,
        duration: 0.3,
        count: 0,
        at: [0.05, 2.9, -0.2],
        spread: [1.4, 0.12, 0.12],
        velocity: { dir: [0, -1, 0], cone: 0.05, speed: [4, 6] },
        life: [0.4, 0.55],
        size: [0.035, 0.06],
        color: ['#5E0A10', '#7A0A10'],
        gravity: 9,
        drag: 0.2,
        shape: 'spark',
        stretch: 0.4,
        blend: 'alpha',
        intensity: 0.95,
      });
    }, [], 1.14);

    // camera eases into the end hero pose, then the room lights the hero back up
    tl.call(() => void fx.cameraTo(CAM_END, { duration: 0.85, ease: 'power2.inOut' }), [], 1.24);
    tl.call(() => {
      fx.ambience(0.4, 0.8);
      fx.post('exposure', 1, 0.5);
      fx.post('saturation', 1.05, 0.6);
      fx.key({ intensity: 0.85, color: mixHex('#FFE9CF', BLUE, 0.1), angle: 0.26, duration: 0.5 });
      fx.pedestalGlow(mixHex(RED, GOLD, 0.35), 2.4, 0.6);
    }, [], 1.3);
    tl.to(rank.op, { value: 0, duration: 0.2, ease: 'power2.in' }, 1.5);

    // blood is fuel: what's left of the spray is DRAWN INTO the slab — V1 heals on it
    tl.call(() => {
      fx.stream({
        rate: 200,
        duration: 0.18,
        count: 0,
        at: face,
        ring: { radius: [1.02, 1.18], axis: 'z' },
        velocity: { radial: [-3.5, -3.3] },
        life: [0.31, 0.33],
        size: [0.03, 0.05],
        color: [RED, RED_HOT, BLOOD],
        shape: 'spark',
        stretch: 0.06,
        hot: 0.25,
        intensity: [1.8, 2.4],
      });
      fx.burst({
        count: 24,
        at: face,
        ring: { radius: [0.8, 1.05], axis: 'z' },
        velocity: { radial: [-2.2, -1.9] },
        life: [0.42, 0.48],
        size: [0.1, 0.18],
        endScale: 0.3,
        color: [BLOOD, DEEP_RED],
        shape: 'dot',
        intensity: 0.9,
      });
    }, [], 1.26);
    // ...and drinks it: a red halo tightens onto the glass, the kintsugi flares
    tl.call(() => {
      slab.pulse(3.4, 0.5);
      fx.burst({ count: 1, at: face, life: 0.26, size: 2.7, endScale: 0.4, color: RED_HOT, shape: 'ring', intensity: 1.1 });
      fx.light(face, { color: RED_HOT, intensity: 7, duration: 0.4, distance: 4 });
    }, [], 1.6);
    tl.call(() => slab.sweep(0.5, 2.0), [], 1.66);

    /* ── CODA · la moneta decide ───────────────────────────────────────── */
    tl.set(coin.root.position, { x: LAND.x + 0.06, y: 4.5, z: LAND.z - 0.04 }, 1.62);
    tl.to(coin.root.position, { x: LAND.x, z: LAND.z, duration: 0.3, ease: 'none' }, 1.62);
    tl.to(coin.root.position, { y: LAND.y + COIN_R * Math.sin(WOB_A) + COIN_T * 0.5 * Math.cos(WOB_A), duration: 0.3, ease: 'power2.in' }, 1.62);
    // spin straight into the wobble's start orientation (y = z = 0 → XYZ ≡ YXZ, no pop at the tink)
    tl.call(() => coin.spin.rotation.set(X_LAND + 13.2, 0, 0.22, 'YXZ'), [], 1.62);
    tl.fromTo(coin.spin.rotation, { x: X_LAND + 13.2 }, { x: X_LAND, duration: 0.3, ease: 'power1.out', immediateRender: false }, 1.62);
    tl.fromTo(coin.spin.rotation, { z: 0.22 }, { z: 0, duration: 0.3, ease: 'power2.in', immediateRender: false }, 1.62);
    tl.set(wob, { on: 1, a: WOB_A, p: 0, hop: 0 }, 1.92);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_coin', { volume: 0.55, rate: 1.18 });
      fx.burst({
        count: 9,
        at: _tmp.copy(LAND).setY(LAND.y + 0.02),
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.8, 2] },
        life: [0.15, 0.3],
        size: [0.014, 0.028],
        color: [GOLD_HOT, WHITE_HOT],
        gravity: 6,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 2.6,
      });
    }, [], 1.92);
    tl.to(wob, { hop: 0.09, duration: 0.07, ease: 'power2.out' }, 1.92);
    tl.to(wob, { hop: 0, duration: 0.07, ease: 'power2.in' }, 1.99);
    tl.to(wob, { a: 0, duration: 0.36, ease: 'power2.in' }, 1.92);
    tl.to(wob, { p: Math.PI * 6, duration: 0.36, ease: 'power2.in' }, 1.92);
    tl.to(coin.heat, { value: 0, duration: 0.3 }, 1.92);
    // decided: it glints, then pops like a collected pickup
    tl.call(() => {
      fx.burst({ count: 1, at: _tmp.copy(LAND).setY(LAND.y + 0.06), life: 0.24, size: 0.42, endScale: 0.2, color: GOLD_HOT, shape: 'star', intensity: 4, spin: 2 });
    }, [], 2.28);
    tl.to(coin.glow, { value: 1.8, duration: 0.05 }, 2.28);
    tl.to(coin.root.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.1, ease: 'back.in(2.2)' }, 2.36);
    tl.call(() => {
      fx.burst({
        count: 10,
        at: _tmp.copy(LAND).setY(LAND.y + 0.08),
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.6, 1.6] },
        life: [0.25, 0.45],
        size: [0.025, 0.05],
        color: [GOLD_HOT, GOLD],
        gravity: -0.5,
        drag: 2,
        shape: 'star',
        spin: [-4, 4],
        intensity: 3,
      });
    }, [], 2.45);

    settle(ctx, tl, 2.22, 0.2);
    tl.to({}, { duration: 0.06 }, 2.45);
  },
};

export default ultrakillRicochet;
