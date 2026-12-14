import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, solidMat, radial, glow, poly } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  CHE COS'È UN UOMO? // HELLFIRE — Dracula (Castlevania: Symphony of the Night)   ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.90  «SALA DEL TRONO»  The vault goes dark and turns into the throne room: a tall gothic STAINED-GLASS
 *                WINDOW glows behind the pedestal with the full moon in its rose, shafts of moonlight slant onto
 *                the pedestal, a flight of bats crosses the moon. The Count, in the bottom bar: «Che cos'è un uomo?»
 *  S2 0.90–1.42  «IL CALICE»  Close-up: a golden goblet of red wine hangs in the moonlight, swirling… and is
 *                hurled out of frame.
 *  S3 1.42–1.86  Low dutch angle on the table: the goblet SHATTERS (ralenti) in a spray of gold shards and wine —
 *                «Un miserabile mucchietto di segreti!»
 *
 *  II · MANIFESTAZIONE
 *  S4 1.86–2.84  «HAVE AT YOU»  Low wide: DRACULA towers in front of the window (bone-white / crimson duotone),
 *                the moon a halo behind his head. CUT-IN on his eyes — «FATTI SOTTO!» — and the line:
 *                «Ma basta parlare… fatti sotto!» (But enough talk… Have at you!).
 *  S5 2.84–3.26  «TELETRASPORTO»  He wraps himself in the cape and is gone: a swirl of crimson cape-slashes and a
 *                column of shadow bursts into a cloud of bats.
 *  S6 3.26–4.08  «HELLFIRE»  Front low wide: the cape opens in the dark like a red crescent and THREE FIREBALLS
 *                fan out of it, trailing flame, and crash into the table (every slab jumps).
 *
 *  III · HERO FRAME
 *  S7 4.08–5.90  The bats wheel back and gather into the slab over the pedestal; low hero angle rising to the
 *                mythic pose under the moon; HERO FRAME + title at 4.50; the Count's eyes glint gold on the slab.
 *                settle 5.68 → 5.90.
 *
 *  Source nods: the SOTN prologue — «What is a man? A miserable little pile of secrets! But enough talk… Have at
 *  you!» · the wine glass thrown and shattered · the moonlit throne room and its stained glass · the cape
 *  teleport · Hellfire's three fireballs · bats.
 */

const WINE = '#7A0612';
const GOLD = '#FFD54F';
const GOLD_DEEP = '#B8862B';
const MOON = '#FFF3D6';
const MOONLIGHT = '#BFD2FF';
const CAPE = '#8A0A16';
const FIRE = '#FF7A1E';
const FIRE_HOT = '#FFE08A';

/** Timeline beats (s). */
const T_BATS = 0.1;
const T_GOBLET = 0.9;
const T_THROW = 1.24;
const T_IMPACT_CUT = 1.42;
const T_SHATTER = 1.5;
const T_COUNT = 1.86;
const T_CUTIN = 2.3;
const T_VANISH = 2.84;
const T_HELLFIRE = 3.26;
const T_FIRE = 3.36;
const T_BLAST = 3.72;
const T_GATHER = 4.08;
const T_FORM = 4.28;
const T_HERO = 4.5;
const T_EYES = 5.0;
const T_SETTLE = 5.68;

/** Portrait calibration (public/assets/portraits/dracula-castlevania.webp, 640 × 768): eyes ≈ (300,185), (355,185). */
const IMG_EYE_L: readonly [number, number] = [300 / 640, 185 / 768];
const IMG_EYE_R: readonly [number, number] = [355 / 640, 185 / 768];
const FACE_FOCUS: readonly [number, number] = [0.51, 0.255];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.028, 0.199];
const EYE_R: readonly [number, number] = [0.05, 0.199];

const WINDOW_AT = new THREE.Vector3(0, 3.55, -3.88);
const WINDOW_W = 3.3;
const GOBLET_AT = new THREE.Vector3(0.15, 1.18, 0.15);
const SHATTER_AT = new THREE.Vector3(-1.25, 0.12, 1.05);
const CAPE_AT = new THREE.Vector3(0, 1.9, -1.9);
const N_BATS = 42;

/** Pointed gothic window: lead tracery, deep coloured panes, the full moon inside its rose (canvas 512 × 768). */
function drawWindow(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const top = h * 0.03;
  const bottom = h * 0.98;
  const half = w * 0.42;
  const springY = h * 0.42;
  const arch = () => {
    c.beginPath();
    c.moveTo(cx - half, bottom);
    c.lineTo(cx - half, springY);
    c.quadraticCurveTo(cx - half, top + h * 0.06, cx, top);
    c.quadraticCurveTo(cx + half, top + h * 0.06, cx + half, springY);
    c.lineTo(cx + half, bottom);
    c.closePath();
  };
  // soft spill of moonlight around the frame
  radial(c, cx, h * 0.3, w * 0.62, [
    [0, 'rgba(200,215,255,0.35)'],
    [1, 'rgba(200,215,255,0)'],
  ]);
  c.save();
  arch();
  c.clip();
  // panes: a diamond lattice of deep, uneven glass (blue night, crimson, amber, violet), brighter near the moon
  const cols = ['#1C2C78', '#7A0C1C', '#A8701C', '#18505C', '#4A1458', '#26387E'];
  const d = w * 0.085;
  for (let j = -2; j < h / d + 2; j++) {
    for (let i = -2; i < w / d + 2; i++) {
      const x = i * d + (j % 2 ? d / 2 : 0);
      const y = j * (d / 2);
      const k = Math.abs(i * 5 + j * 3 + ((i * j) % 7)) % cols.length;
      const lift = Math.max(0, 1 - y / (h * 0.9));
      c.globalAlpha = 0.62 + 0.3 * lift;
      poly(c, [[x, y - d / 2], [x + d / 2, y], [x, y + d / 2], [x - d / 2, y]], { fill: cols[k]!, stroke: '#0C0808', lineWidth: w * 0.007 });
    }
  }
  c.globalAlpha = 1;
  // the rose with the moon
  const roseY = h * 0.27;
  const roseR = w * 0.3;
  c.fillStyle = 'rgba(14,18,40,0.95)';
  c.beginPath();
  c.arc(cx, roseY, roseR, 0, Math.PI * 2);
  c.fill();
  glow(c, MOON, w * 0.12, () => {
    radial(c, cx, roseY, roseR * 0.8, [
      [0, '#FFFBEE'],
      [0.75, MOON],
      [0.98, '#EBDCB8'],
      [1, 'rgba(235,220,184,0)'],
    ]);
  });
  // a few craters
  c.fillStyle = 'rgba(190,170,130,0.35)';
  for (const [dx, dy, r] of [[-0.25, -0.2, 0.14], [0.2, 0.1, 0.18], [-0.05, 0.3, 0.1], [0.3, -0.3, 0.08]] as const) {
    c.beginPath();
    c.arc(cx + dx * roseR, roseY + dy * roseR, r * roseR, 0, Math.PI * 2);
    c.fill();
  }
  // lead tracery
  c.strokeStyle = '#0C0808';
  c.lineWidth = w * 0.018;
  for (let x = cx - half; x <= cx + half + 1; x += half / 2) {
    c.beginPath();
    c.moveTo(x, roseY + roseR);
    c.lineTo(x, bottom);
    c.stroke();
  }
  for (let y = roseY + roseR + h * 0.08; y < bottom; y += h * 0.11) {
    c.beginPath();
    c.moveTo(cx - half, y);
    c.lineTo(cx + half, y);
    c.stroke();
  }
  c.lineWidth = w * 0.022;
  c.beginPath();
  c.arc(cx, roseY, roseR, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = w * 0.01;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * roseR * 0.82, roseY + Math.sin(a) * roseR * 0.82);
    c.lineTo(cx + Math.cos(a) * roseR, roseY + Math.sin(a) * roseR);
    c.stroke();
  }
  c.restore();
  c.strokeStyle = '#1A1210';
  c.lineWidth = w * 0.035;
  arch();
  c.stroke();
}

/** A bat, wings spread (black, alpha). */
function drawBat(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h * 0.5;
  c.fillStyle = '#060304';
  c.beginPath();
  c.moveTo(cx, cy - h * 0.12);
  // right wing with scalloped trailing edge
  c.quadraticCurveTo(cx + w * 0.2, cy - h * 0.4, cx + w * 0.48, cy - h * 0.2);
  c.quadraticCurveTo(cx + w * 0.4, cy + h * 0.02, cx + w * 0.36, cy + h * 0.2);
  c.quadraticCurveTo(cx + w * 0.3, cy + h * 0.02, cx + w * 0.22, cy + h * 0.2);
  c.quadraticCurveTo(cx + w * 0.16, cy + h * 0.02, cx + w * 0.08, cy + h * 0.24);
  c.lineTo(cx, cy + h * 0.3);
  c.lineTo(cx - w * 0.08, cy + h * 0.24);
  c.quadraticCurveTo(cx - w * 0.16, cy + h * 0.02, cx - w * 0.22, cy + h * 0.2);
  c.quadraticCurveTo(cx - w * 0.3, cy + h * 0.02, cx - w * 0.36, cy + h * 0.2);
  c.quadraticCurveTo(cx - w * 0.4, cy + h * 0.02, cx - w * 0.48, cy - h * 0.2);
  c.quadraticCurveTo(cx - w * 0.2, cy - h * 0.4, cx, cy - h * 0.12);
  c.fill();
  // ears
  c.beginPath();
  c.moveTo(cx - w * 0.04, cy - h * 0.1);
  c.lineTo(cx - w * 0.03, cy - h * 0.3);
  c.lineTo(cx, cy - h * 0.12);
  c.lineTo(cx + w * 0.03, cy - h * 0.3);
  c.lineTo(cx + w * 0.04, cy - h * 0.1);
  c.fill();
  c.fillStyle = '#FF3A2A';
  c.fillRect(cx - w * 0.025, cy - h * 0.06, w * 0.012, h * 0.03);
  c.fillRect(cx + w * 0.013, cy - h * 0.06, w * 0.012, h * 0.03);
}

/** Fireball billboard: white-gold core, orange body, ragged red rim. */
function drawFireball(c: CanvasRenderingContext2D, w: number): void {
  radial(c, w / 2, w / 2, w / 2, [
    [0, '#FFFFFF'],
    [0.18, FIRE_HOT],
    [0.42, FIRE],
    [0.7, 'rgba(220,40,10,0.55)'],
    [1, 'rgba(160,10,0,0)'],
  ]);
}

/** Golden goblet of red wine (lathe + a wine surface), lit; returned hidden. */
function makeGoblet(fx: FxScope): { group: THREE.Group; mats: THREE.MeshStandardNodeMaterial[] } {
  const prof = [
    [0.0, 0.0], [0.13, 0.0], [0.13, 0.02], [0.04, 0.05], [0.026, 0.1], [0.024, 0.2], [0.04, 0.23],
    [0.1, 0.27], [0.135, 0.34], [0.14, 0.42], [0.132, 0.43],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const gold = solidMat({ fx }, GOLD_DEEP, { metal: 0.9, rough: 0.28, emissive: '#3A2208', emissiveIntensity: 1 });
  const wine = solidMat({ fx }, WINE, { metal: 0.1, rough: 0.12, emissive: '#3A0006', emissiveIntensity: 1 });
  const group = fx.add(new THREE.Group());
  const cup = new THREE.Mesh(fx.track(new THREE.LatheGeometry(prof, 28)), gold);
  const surf = new THREE.Mesh(fx.track(new THREE.CircleGeometry(0.128, 28)), wine);
  surf.rotation.x = -Math.PI / 2;
  surf.position.y = 0.395;
  group.add(cup, surf);
  for (const m of [cup, surf]) m.frustumCulled = false;
  group.visible = false;
  return { group, mats: [gold, wine] };
}

const whatIsAMan: CinematicDef = {
  id: 'what-is-a-man',
  title: "CHE COS'È UN UOMO? // HELLFIRE",
  subtitle: "Dracula — basta parlare… fatti sotto!",
  owner: 'dracula-castlevania',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const cam = fx.camera;
    const disc = ctx.pedestalTop.clone();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const winTex = canvasTex({ fx }, (cc, w, h) => drawWindow(cc, w, h), 512, 1.5);
    const winMat = spriteMat({ fx }, winTex, { blend: 'alpha', opacity: 0 });
    const win = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(WINDOW_W, WINDOW_W * 1.5)), winMat));
    win.position.copy(WINDOW_AT);
    win.renderOrder = -3;
    win.frustumCulled = false;
    win.visible = false;

    const goblet = makeGoblet(fx);
    goblet.group.position.copy(GOBLET_AT);

    const fbTex = canvasTex({ fx }, (cc, w) => drawFireball(cc, w), 128, 1);
    const fireballs = [0, 1, 2].map(() => {
      const mat = spriteMat({ fx }, fbTex, { blend: 'add', opacity: 1 });
      const m = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(0.62, 0.62)), mat));
      m.renderOrder = 32;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    });

    // the bats: one instanced plane, flown analytically every frame (no allocations)
    const batTex = canvasTex({ fx }, (cc, w, h) => drawBat(cc, w, h), 256, 0.5);
    const batMat = spriteMat({ fx }, batTex, { blend: 'alpha', opacity: 1 });
    const bats = fx.track(fx.add(new THREE.InstancedMesh(fx.track(new THREE.PlaneGeometry(0.46, 0.23)), batMat, N_BATS)));
    bats.frustumCulled = false;
    bats.renderOrder = 29;
    bats.visible = false;
    const seedA = Array.from({ length: N_BATS }, () => Math.random());
    const seedB = Array.from({ length: N_BATS }, () => Math.random());
    const seedC = Array.from({ length: N_BATS }, () => Math.random());
    /** mode 0 = cross the moon, 1 = burst out of the cape, 2 = gather into the slab; k = progress 0..1. */
    const flock = { mode: 0, k: 0, time: 0 };
    const bp = new THREE.Vector3();
    const bs = new THREE.Vector3();
    const m4 = new THREE.Matrix4();
    fx.onUpdate((dt) => {
      for (const f of fireballs) f.quaternion.copy(cam.quaternion);
      if (!bats.visible) return;
      flock.time += dt;
      const k = flock.k;
      for (let i = 0; i < N_BATS; i++) {
        const a = seedA[i]!;
        const b = seedB[i]!;
        const cc = seedC[i]!;
        let show = 1;
        if (flock.mode === 0) {
          // a loose flight from left to right across the window, high up
          if (i >= 14) show = 0;
          const x = -4.6 + (k * 1.25 - a * 0.35) * 9.2;
          bp.set(x, 3.9 + (b - 0.5) * 1.8 + Math.sin(flock.time * 7 + i) * 0.12, -3.2 + cc * 1.4);
        } else if (flock.mode === 1) {
          // burst out of the cape in every direction, fluttering
          const th = a * Math.PI * 2;
          const ph = (b - 0.5) * 2.2;
          const r = k * (2.2 + cc * 3.2);
          bp.set(CAPE_AT.x + Math.cos(th) * Math.cos(ph) * r, CAPE_AT.y + Math.sin(ph) * r * 0.7 + Math.sin(flock.time * 9 + i) * 0.08, CAPE_AT.z + Math.sin(th) * Math.cos(ph) * r * 0.6);
        } else {
          // spiral inward onto the slab's hover point
          const th = a * Math.PI * 2 + (1 - k) * 4.5;
          const r = (1 - k) * (2.6 + cc * 2.4);
          bp.set(core.x + Math.cos(th) * r, core.y + (b - 0.5) * 2.4 * (1 - k), core.z + Math.sin(th) * r * 0.7);
          if (k >= 0.999) show = 0;
        }
        const flap = 0.35 + 0.65 * Math.abs(Math.sin(flock.time * (16 + a * 8) + i * 2.1));
        const s = show * (0.7 + cc * 0.7) * (flock.mode === 2 ? 0.4 + 0.6 * (1 - k) : 1);
        bs.set(Math.max(0.001, s * flap), Math.max(0.001, s), 1);
        m4.compose(bp, cam.quaternion, bs);
        bats.setMatrixAt(i, m4);
      }
      bats.instanceMatrix.needsUpdate = true;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.66, key: 0.16, duration: 0.35 });
    c.caption(0.14, { speaker: 'Dracula', line: "Che cos'è un uomo?", original: 'WHAT IS A MAN?', cps: 34, hold: 0.42 });

    // S1 — the throne room: the window, the moon, the bats
    c.shot(0, orbit({ target: [0, 3.0, -3.0], yaw: 8, pitch: -12, dist: 7.2, fov: 46 }), {
      to: orbit({ target: [0, 3.1, -3.0], yaw: 2, pitch: -9, dist: 6.4, fov: 45 }),
      hold: T_GOBLET,
      roll: 0.03,
      rollTo: 0,
    });
    tl.set(win, { visible: true }, 0);
    tl.to(winMat, { opacity: 1, duration: 0.45, ease: 'power2.out' }, 0.02);
    tl.set(bats, { visible: true }, T_BATS);
    tl.set(flock, { mode: 0, k: 0, time: 0 }, T_BATS);
    tl.to(flock, { k: 1, duration: 0.85, ease: 'none' }, T_BATS);
    tl.set(bats, { visible: false }, T_BATS + 0.86);
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.4, rate: 1.3 });
      fx.sfx('vfx_frost', { volume: 0.18, rate: 0.6 });
      fx.haze(MOONLIGHT, 0.9, 0.8);
      fx.key({ color: MOONLIGHT, intensity: 0.55, angle: 0.3, duration: 0.5 });
      // shafts of moonlight through the window onto the pedestal
      fx.beam([WINDOW_AT.x - 0.4, WINDOW_AT.y + 0.5, WINDOW_AT.z + 0.1], [disc.x - 0.3, disc.y, disc.z], { color: MOONLIGHT, width: 0.55, duration: 1.7, intensity: 0.45, attack: 0.4 });
      fx.beam([WINDOW_AT.x + 0.5, WINDOW_AT.y + 0.3, WINDOW_AT.z + 0.1], [disc.x + 0.4, disc.y, disc.z + 0.2], { color: MOONLIGHT, width: 0.4, duration: 1.6, intensity: 0.35, attack: 0.5 });
      fx.light([0, 3.6, -3.2], { color: MOONLIGHT, intensity: 7, distance: 9, duration: 1.8, attack: 0.4 });
      // dust in the moonbeams
      fx.burst({ count: 70, at: [0, 2.2, -2.0], spread: [1.6, 1.8, 1.2], velocity: { speed: [0.02, 0.08], cone: Math.PI }, life: [1.4, 1.8], size: [0.01, 0.022], color: [MOON, MOONLIGHT], shape: 'dot', intensity: 1.4 });
    }, [], 0);

    // S2 — the goblet in the moonlight
    const gT: [number, number, number] = [GOBLET_AT.x, GOBLET_AT.y + 0.22, GOBLET_AT.z];
    c.shot(T_GOBLET, orbit({ target: gT, yaw: 14, pitch: 6, dist: 1.25, fov: 30 }), {
      to: orbit({ target: gT, yaw: 6, pitch: 3, dist: 1.05, fov: 30 }),
      hold: T_IMPACT_CUT - T_GOBLET,
      roll: 0.05,
    });
    tl.set(goblet.group, { visible: true }, T_GOBLET - 0.02);
    tl.fromTo(goblet.group.rotation, { y: 0, z: 0 }, { y: 0.9, z: 0.05, duration: T_THROW - T_GOBLET, ease: 'sine.inOut', immediateRender: false }, T_GOBLET);
    tl.call(() => {
      fx.light([GOBLET_AT.x + 0.4, GOBLET_AT.y + 0.7, GOBLET_AT.z + 0.6], { color: '#FFE6C0', intensity: 5, distance: 3, duration: 0.6, attack: 0.08 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.7 });
    }, [], T_GOBLET);
    // hurled out of frame
    tl.to(goblet.group.position, { x: GOBLET_AT.x - 1.6, y: GOBLET_AT.y + 0.35, z: GOBLET_AT.z + 0.6, duration: T_IMPACT_CUT - T_THROW, ease: 'power2.in' }, T_THROW);
    tl.to(goblet.group.rotation, { z: 1.6, x: -0.6, duration: T_IMPACT_CUT - T_THROW, ease: 'power2.in' }, T_THROW);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.45, rate: 1.1 }), [], T_THROW);
    c.caption(T_IMPACT_CUT - 0.1, { speaker: 'Dracula', line: 'Un miserabile mucchietto di segreti!', original: 'A MISERABLE LITTLE PILE OF SECRETS!', cps: 52, hold: 0.12 });

    // S3 — the shatter, low on the table, in ralenti
    const sT: [number, number, number] = [SHATTER_AT.x, SHATTER_AT.y + 0.2, SHATTER_AT.z];
    c.shot(T_IMPACT_CUT, orbit({ target: sT, yaw: 30, pitch: 7, dist: 1.6, fov: 38 }), {
      to: orbit({ target: sT, yaw: 36, pitch: 6, dist: 1.4, fov: 38 }),
      hold: T_COUNT - T_IMPACT_CUT,
      roll: -0.12,
      rollTo: -0.08,
    });
    tl.set(goblet.group.position, { x: SHATTER_AT.x + 0.7, y: SHATTER_AT.y + 0.75, z: SHATTER_AT.z - 0.4 }, T_IMPACT_CUT);
    tl.to(goblet.group.position, { x: SHATTER_AT.x, y: SHATTER_AT.y, z: SHATTER_AT.z, duration: T_SHATTER - T_IMPACT_CUT, ease: 'power2.in' }, T_IMPACT_CUT);
    tl.set(goblet.group, { visible: false }, T_SHATTER);
    c.ramp(T_SHATTER, 0.22, { in: 0.02, hold: 0.18, out: 0.14 });
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.6, rate: 1.05 });
      fx.sfx('clash_crack', { volume: 0.35, rate: 1.3 });
      fx.burst({ count: 46, at: SHATTER_AT, spread: 0.05, velocity: { dir: [0.2, 1, 0.3], cone: 1.3, speed: [1.2, 3.4] }, life: [0.5, 0.8], size: [0.03, 0.07], endScale: 0.7, color: [GOLD, GOLD_DEEP, '#FFF0C0'], shape: 'shard', solid: 'metal', spin: [-14, 14], gravity: 7, drag: 0.6, blend: 'alpha', intensity: 1.4 });
      fx.burst({ count: 90, at: SHATTER_AT, spread: 0.05, velocity: { dir: [0, 1, 0.4], cone: 1.0, speed: [1, 3] }, life: [0.45, 0.75], size: [0.016, 0.04], color: [WINE, '#B0101E', '#4A0008'], shape: 'dot', gravity: 8, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 1, at: SHATTER_AT, life: 0.18, size: 0.5, endScale: 0.3, color: '#FFF0D0', shape: 'star', intensity: 4, spin: 2 });
      fx.light(SHATTER_AT, { color: GOLD, intensity: 10, distance: 3, duration: 0.3 });
      fx.shake(0.14);
    }, [], T_SHATTER);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S4 — HAVE AT YOU: the Count towers before the window
    c.shot(T_COUNT, orbit({ target: [0, 2.9, -2.4], yaw: -6, pitch: -9, dist: 7.6, fov: 46 }), {
      to: orbit({ target: [0, 3.0, -2.4], yaw: 0, pitch: -7, dist: 6.6, fov: 45 }),
      hold: T_VANISH - T_COUNT,
      roll: -0.03,
      rollTo: 0.01,
    });
    const app = c.apparition(T_COUNT, {
      look: 'duotone',
      colorA: '#1A0306',
      colorB: '#F6EAD0',
      at: [0, 3.2, -3.7],
      height: 5.6,
      from: 'down',
      in: 0.42,
      hold: 0.5,
      out: 0.14,
      intensity: 1.05,
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.7 });
      fx.edgeGlow(CAPE, 0.28, 0.4);
      fx.light([0, 2.6, -2.6], { color: '#FFE2C0', intensity: 8, distance: 8, duration: 1.0, attack: 0.3 });
    }, [], T_COUNT);
    tl.to(winMat, { opacity: 0.55, duration: 0.3 }, T_COUNT);
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.3,
      height: 0.22,
      window: 0.38,
      windowX: 0.6,
      label: 'FATTI SOTTO!',
      labelFont: 'syne',
      sublabel: 'have at you! · conte dracula',
      colorA: '#2A0408',
      colorB: GOLD,
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 3,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '48px',
          height: '20px',
          marginLeft: '-24px',
          marginTop: '-10px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,240,0.95) 0%, rgba(255,213,79,0.75) 30%, rgba(255,120,30,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.2, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.4, scale: 1, duration: 0.2 }, T_CUTIN + 0.22);
    }
    tl.call(() => fx.sfx('clash_standoff', { volume: 0.45, rate: 0.9 }), [], T_CUTIN + 0.08);
    c.caption(T_CUTIN + 0.04, { speaker: 'Dracula', line: 'Ma basta parlare… fatti sotto!', original: 'BUT ENOUGH TALK… HAVE AT YOU!', cps: 50, hold: 0.36 });

    // S5 — the cape teleport: crimson swirl, shadow column, a cloud of bats
    c.shot(T_VANISH, orbit({ target: [CAPE_AT.x, CAPE_AT.y + 0.3, CAPE_AT.z], yaw: 22, pitch: 2, dist: 5.2, fov: 44 }), {
      to: orbit({ target: [CAPE_AT.x, CAPE_AT.y + 0.3, CAPE_AT.z], yaw: 14, pitch: 4, dist: 6.2, fov: 46 }),
      hold: T_HELLFIRE - T_VANISH,
      roll: 0.06,
      rollTo: 0.02,
    });
    tl.to(app.glitch, { value: 0.6, duration: 0.06 }, T_VANISH);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.55, rate: 0.85 });
      fx.sfx('mythic_wings', { volume: 0.5, rate: 0.9, delay: 0.05 });
      for (let i = 0; i < 5; i++) {
        fx.slash([CAPE_AT.x, CAPE_AT.y + 0.1 + i * 0.12, CAPE_AT.z], { color: i % 2 ? CAPE : '#D21A2A', angle: -0.3 + i * 0.7, length: 2.4 - i * 0.2, width: 0.2, duration: 0.3, intensity: 2.2, facing: 'camera', delay: i * 0.03, curve: 0.5 });
      }
      fx.burst({ count: 40, at: [CAPE_AT.x, 1.4, CAPE_AT.z], spread: [0.35, 1.3, 0.35], velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.6] }, life: [0.45, 0.7], size: [0.4, 0.8], endScale: 1.4, color: ['#000000', '#0A0204'], shape: 'smoke', blend: 'alpha', intensity: 0.95 });
      fx.burst({ count: 50, at: CAPE_AT, spread: [0.5, 1.0, 0.4], velocity: { radial: [0.4, 1.4] }, life: [0.5, 0.8], size: [0.3, 0.7], endScale: 1.6, color: ['#0A0204', '#1C0408', '#000000'], shape: 'smoke', blend: 'alpha', intensity: 0.85 });
      fx.flash(CAPE, 0.18, 0.15);
    }, [], T_VANISH);
    tl.set(bats, { visible: true }, T_VANISH + 0.04);
    tl.set(flock, { mode: 1, k: 0 }, T_VANISH + 0.04);
    tl.to(flock, { k: 1, duration: 0.5, ease: 'power2.out' }, T_VANISH + 0.04);
    tl.set(bats, { visible: false }, T_HELLFIRE);
    tl.to(winMat, { opacity: 0.9, duration: 0.3 }, T_VANISH);

    // S6 — HELLFIRE: the cape opens in the dark, three fireballs fan out at the table
    c.shot(T_HELLFIRE, orbit({ target: [0, 1.0, -0.4], yaw: 0, pitch: 6, dist: 6.6, fov: 48 }), {
      to: orbit({ target: [0, 1.0, -0.4], yaw: 0, pitch: 5, dist: 6.0, fov: 48 }),
      hold: T_GATHER - T_HELLFIRE,
    });
    c.stamp(T_FIRE, { text: 'HELLFIRE', font: 'syne', x: 0.5, y: 0.2, size: 0.1, color: FIRE_HOT, enter: 'slam', hold: 0.34, out: 0.1 });
    tl.call(() => {
      // the cape opening: a wide crimson crescent in the dark
      fx.slash([CAPE_AT.x, CAPE_AT.y + 0.2, CAPE_AT.z], { color: '#C01020', angle: 0, length: 3.4, width: 0.5, duration: 0.4, intensity: 1.8, facing: 'camera', curve: -0.6 });
      fx.light(CAPE_AT, { color: FIRE, intensity: 14, distance: 7, duration: 0.5 });
      fx.sfx('vfx_flame', { volume: 0.55, rate: 0.8 });
    }, [], T_HELLFIRE + 0.02);
    const targets = [new THREE.Vector3(-3.4, 0.12, 1.2), new THREE.Vector3(0.9, 0.35, 1.6), new THREE.Vector3(3.6, 0.12, 0.9)];
    const trailStops: ((fade?: number) => void)[] = [];
    const streamStops: (() => void)[] = [];
    fireballs.forEach((fb, i) => {
      const t0 = T_FIRE + i * 0.06;
      const to = targets[i]!;
      tl.set(fb, { visible: true }, t0);
      tl.fromTo(fb.position, { x: CAPE_AT.x + (i - 1) * 0.3, y: CAPE_AT.y + 0.1, z: CAPE_AT.z + 0.2 }, { x: to.x, y: to.y + 0.25, z: to.z, duration: T_BLAST - t0, ease: 'power1.in', immediateRender: false }, t0);
      tl.fromTo(fb.scale, { x: 0.3, y: 0.3 }, { x: 1.1, y: 1.1, duration: 0.2, ease: 'power2.out', immediateRender: false }, t0);
      tl.call(() => {
        trailStops.push(fx.trail(fb, { color: FIRE, width: 0.2, length: 14, intensity: 3 }));
        streamStops.push(
          fx.stream({ rate: 120, duration: T_BLAST - t0, count: 0, at: fb.position, spread: 0.08, velocity: { speed: [0.1, 0.5], cone: Math.PI }, life: [0.18, 0.3], size: [0.04, 0.09], endScale: 0.3, color: [FIRE, FIRE_HOT, '#FF3A10'], shape: 'ember', gravity: -1, intensity: 2.6 }),
        );
        fx.sfx('vfx_flame', { volume: 0.32, rate: 1.2 + i * 0.12 });
      }, [], t0);
      tl.set(fb, { visible: false }, T_BLAST);
    });
    c.tableQuake(T_BLAST, { height: 0.24, tilt: 0.16, duration: 0.6, stagger: 0.02 });
    tl.call(() => {
      for (const s of trailStops) s(0.12);
      for (const s of streamStops) s();
      fx.sfx('mythic_explosion', { volume: 0.55, rate: 1.05 });
      fx.sfx('vfx_impact', { volume: 0.4, rate: 0.8 });
      for (const to of targets) {
        fx.shockwave([to.x, to.y + 0.02, to.z], { color: FIRE, radius: 2.2, duration: 0.5, facing: 'y', intensity: 2.6 });
        fx.burst({ count: 70, at: to, spread: 0.15, velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.5, 4.5] }, life: [0.35, 0.65], size: [0.05, 0.12], endScale: 0.4, color: [FIRE, FIRE_HOT, '#FF3A10'], shape: 'ember', gravity: 2, drag: 1.2, intensity: 3 });
        fx.burst({ count: 12, at: to, spread: 0.3, velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.2] }, life: [0.6, 0.9], size: [0.3, 0.6], endScale: 1.8, color: ['#2A0C06', '#120404'], shape: 'smoke', blend: 'alpha', intensity: 0.8 });
      }
      fx.light(targets[1]!, { color: FIRE, intensity: 30, distance: 10, duration: 0.5 });
      fx.flash(FIRE, 0.24, 0.2);
      fx.shake(0.45);
      fx.hitStop(0.05, 0.06);
    }, [], T_BLAST);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — the bats gather into the slab under the moon
    c.shot(T_GATHER, SHOT.hero({ dist: 4.4, pitch: -11, yaw: 12, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -6, yaw: 4, fov: 44 }),
      hold: T_HERO - T_GATHER + 0.14,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    tl.set(bats, { visible: true }, T_GATHER);
    tl.set(flock, { mode: 2, k: 0 }, T_GATHER);
    tl.to(flock, { k: 1, duration: T_FORM - T_GATHER + 0.06, ease: 'power2.in' }, T_GATHER);
    tl.set(bats, { visible: false }, T_FORM + 0.08);
    tl.call(() => fx.sfx('mythic_wings', { volume: 0.5, rate: 1.1 }), [], T_GATHER);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.3, rot: [0, -Math.PI * 1.2, 0], duration: 0.5, ease: 'back.out(1.5)', rotEase: 'expo.out' });
    c.lightsUp(T_FORM, { ambience: 0.26, exposure: 0.9, key: 1.0, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.8 });
      fx.burst({ count: 40, at: core, spread: [0.5, 0.8, 0.1], velocity: { radial: [0.6, 1.6] }, life: [0.4, 0.7], size: [0.25, 0.5], endScale: 1.6, color: ['#0A0204', '#1C0408'], shape: 'smoke', blend: 'alpha', intensity: 0.7 });
      fx.light(core, { color: '#FFE2B0', intensity: 10, duration: 0.45 });
      fx.shockwave([disc.x, disc.y + 0.02, disc.z], { color: GOLD, radius: 3.2, duration: 0.6, facing: 'y', intensity: 2.4 });
      fx.post('edgeGlow', 0, 0.5);
    }, [], T_FORM);
    c.heroFrame(T_HERO, { color: '#C9962E', flareColor: '#FFE9C0', flash: 0.05 });
    tl.call(() => fx.haze(MOONLIGHT, 0.3, 0.6), [], T_FORM);
    tl.to(winMat, { opacity: 0, duration: 0.5, ease: 'power1.in' }, T_SETTLE - 0.6);
    tl.set(win, { visible: false }, T_SETTLE - 0.08);

    // the Count's eyes glint gold on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.28, size: 0.13, endScale: 0.2, color: '#FFF0B0', shape: 'star', intensity: 5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.22, size: 0.05, endScale: 2.2, color: GOLD, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: GOLD, intensity: 5, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.2 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default whatIsAMan;
