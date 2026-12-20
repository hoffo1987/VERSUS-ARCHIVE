import * as THREE from 'three/webgpu';
import { abs, color, dot, float, length, mix, mx_noise_float, normalView, positionLocal, positionViewDirection, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cinematicProps, cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, radial, glow } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  MAGIA NERA DI ANKHSERAM — Zeref Dragneel (Fairy Tail)                                   ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.08  «IL FIORE»  Close on the pedestal in the dark: one white flower stands in a thin warm light. Then
 *                it dies — the stem blackens from the root up, the head bows, the petals fall and turn to ash in a
 *                breath of ralenti. «Più amo la vita… più la vita muore.»
 *  S2 1.08–1.86  «L'ONDA DI MORTE»  Low and wide across the table, the room's light briefly back: a ring of black
 *                death rolls out from the pedestal (the curse of contradiction), killing the light as it passes; the
 *                slabs on the table bow under it, birds' black feathers fall out of the dark.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.70  «IL LIBRO DI E.N.D.»  Close on a black book hanging in the air, «E.N.D.» in gold on its cover:
 *                it swings open, the pages blaze, golden script pours out — ETHERIOUS · NATSU · DRAGNEEL.
 *  S4 2.70–3.50  «L'IMPERATORE»  Zeref in the haze (black / pale gold duotone), sad and still; CUT-IN on his eyes,
 *                which turn RED as the black magic wakes: 黒魔導士. Ralenti.
 *  S5 3.50–4.12  «LA MORTE NERA»  Worm's-eye on the pedestal: a sphere of black death swells over it, rimmed in gold,
 *                drinking the light and the smoke of the room; every slab on the table keels over. It collapses —
 *
 *  III · HERO FRAME
 *  S6 4.12–5.90  — and the slab is left in its place; low hero angle rising to the mythic pose; HERO FRAME + title
 *                at 4.42; dead petals drift down slowly through the key light; his eyes glint red. settle 5.66 → 5.88.
 *
 *  Source nods: Ankhseram's curse of contradiction (the more he loves life, the more it dies — the flowers and the
 *  birds of Tenrou dying around him) · the black wave of death magic · the Book of E.N.D. (Etherious Natsu Dragneel)
 *  · the Black Wizard, Emperor Spriggan of Alvarez, in his black and gold robe · his eyes turning red · the black
 *  death orbs. Melancholic and terrible: the gold is the only warm thing left.
 */

const GOLD = '#D4B45C';
const GOLD_HOT = '#FFE9A8';
const PALE = '#EDE3C8';
const NIGHT = '#0A090E';
const RED_EYE = '#FF2A2A';
const ASH = '#3A3530';

/** Timeline beats (s). */
const T_FLOWER = 0.04;
const T_WILT = 0.36;
const T_FALL = 0.78;
const T_WAVE = 1.08;
const T_WAVE_GO = 1.16;
const T_BOOK = 1.86;
const T_OPEN = 2.1;
const T_ZEREF = 2.7;
const T_CUTIN = 2.92;
const T_ORB = 3.5;
const T_COLLAPSE = 3.98;
const T_FORM = 4.04;
const T_HERO_CUT = 4.12;
const T_HERO = 4.42;
const T_EYES = 5.0;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/zeref-dragneel.webp, 640 × 768): eyes ≈ (290,177) and (417,117). */
const IMG_EYE_L: readonly [number, number] = [290 / 640, 177 / 768];
const IMG_EYE_R: readonly [number, number] = [417 / 640, 117 / 768];
const FACE_FOCUS: readonly [number, number] = [0.56, 0.22];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.043, 0.211];
const EYE_R: readonly [number, number] = [0.138, 0.296];

const BOOK_AT = new THREE.Vector3(0, 1.5, 0.12);

type FU = THREE.UniformNode<'float', number>;

function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, aspect: number, blend: 'add' | 'alpha', px = 256): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, aspect);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w * aspect)), mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/* ── drawings ─────────────────────────────────────────────────────────────────────────── */

/** A white flower on a slender stem (a lily: six pointed petals, gold stamens), two leaves. */
function drawFlower(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const headY = h * 0.2;
  // stem
  c.strokeStyle = '#4E7A3A';
  c.lineWidth = w * 0.035;
  c.beginPath();
  c.moveTo(cx, h);
  c.bezierCurveTo(cx - w * 0.06, h * 0.7, cx + w * 0.06, h * 0.45, cx, headY + h * 0.06);
  c.stroke();
  // leaves
  c.fillStyle = '#5E8C44';
  for (const s of [-1, 1]) {
    const y0 = h * (s < 0 ? 0.72 : 0.6);
    c.beginPath();
    c.moveTo(cx, y0);
    c.quadraticCurveTo(cx + s * w * 0.32, y0 - h * 0.12, cx + s * w * 0.4, y0 - h * 0.2);
    c.quadraticCurveTo(cx + s * w * 0.18, y0 - h * 0.02, cx, y0 + h * 0.03);
    c.fill();
  }
  // petals: six, back ones darker
  const petal = (a: number, len: number, wid: number, col: string): void => {
    c.save();
    c.translate(cx, headY);
    c.rotate(a);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(wid, -len * 0.45, 0, -len);
    c.quadraticCurveTo(-wid, -len * 0.45, 0, 0);
    c.fill();
    c.strokeStyle = 'rgba(180,170,150,0.6)';
    c.lineWidth = w * 0.006;
    c.beginPath();
    c.moveTo(0, -len * 0.1);
    c.lineTo(0, -len * 0.85);
    c.stroke();
    c.restore();
  };
  for (let i = 0; i < 3; i++) petal(-1.2 + i * 1.2 + 0.6, w * 0.36, w * 0.11, '#D9D4C8');
  for (let i = 0; i < 3; i++) petal(-1.2 + i * 1.2, w * 0.42, w * 0.13, '#FAF7EF');
  // stamens
  c.strokeStyle = '#C8A040';
  c.lineWidth = w * 0.008;
  c.fillStyle = GOLD;
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i - 2.5) * 0.22;
    const x = cx + Math.cos(a) * w * 0.16;
    const y = headY + Math.sin(a) * w * 0.16;
    c.beginPath();
    c.moveTo(cx, headY);
    c.lineTo(x, y);
    c.stroke();
    c.beginPath();
    c.ellipse(x, y, w * 0.018, w * 0.01, a, 0, Math.PI * 2);
    c.fill();
  }
}

/** The Book of E.N.D. — closed: black leather, gold rules and corners, «E.N.D.» in gold, a horned seal. */
function drawCover(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#121014';
  c.fillRect(0, 0, w, h);
  radial(c, w * 0.35, h * 0.3, w * 0.9, [
    [0, 'rgba(70,60,80,0.5)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  c.strokeStyle = GOLD;
  c.lineWidth = w * 0.02;
  c.strokeRect(w * 0.07, h * 0.05, w * 0.86, h * 0.9);
  c.lineWidth = w * 0.008;
  c.strokeRect(w * 0.11, h * 0.08, w * 0.78, h * 0.84);
  // the spine edge
  c.fillStyle = '#2A2228';
  c.fillRect(0, 0, w * 0.05, h);
  // corner pieces
  c.fillStyle = GOLD;
  for (const [x, y] of [[0.07, 0.05], [0.93, 0.05], [0.07, 0.95], [0.93, 0.95]] as const) {
    c.beginPath();
    c.arc(w * x, h * y, w * 0.045, 0, Math.PI * 2);
    c.fill();
  }
  // the horned seal: a ring with two horns
  const sy = h * 0.36;
  c.lineWidth = w * 0.02;
  c.strokeStyle = GOLD;
  c.beginPath();
  c.arc(w / 2, sy, w * 0.14, 0, Math.PI * 2);
  c.stroke();
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(w / 2 + s * w * 0.08, sy - w * 0.1);
    c.quadraticCurveTo(w / 2 + s * w * 0.2, sy - w * 0.26, w / 2 + s * w * 0.1, sy - w * 0.34);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(w / 2, sy - w * 0.08);
  c.lineTo(w / 2 + w * 0.06, sy);
  c.lineTo(w / 2, sy + w * 0.08);
  c.lineTo(w / 2 - w * 0.06, sy);
  c.closePath();
  c.fillStyle = GOLD;
  c.fill();
  // the title
  glow(c, 'rgba(255,220,140,0.8)', w * 0.03, () => {
    c.fillStyle = GOLD_HOT;
    c.font = `800 ${Math.round(w * 0.2)}px "Syne", "Archivo", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('E.N.D.', w / 2, h * 0.68);
  });
  c.fillStyle = GOLD;
  c.fillRect(w * 0.25, h * 0.78, w * 0.5, h * 0.006);
}

/** The open spread: two pages of pale vellum covered with golden script and a circle of runes. */
function drawPages(c: CanvasRenderingContext2D, w: number, h: number): void {
  for (const s of [0, 1]) {
    const x0 = s * w * 0.5;
    const g = c.createLinearGradient(x0, 0, x0 + w * 0.5, 0);
    g.addColorStop(0, s ? '#8A7A58' : '#E8DCC0');
    g.addColorStop(0.15, '#E8DCC0');
    g.addColorStop(0.85, '#E8DCC0');
    g.addColorStop(1, s ? '#E8DCC0' : '#8A7A58');
    c.fillStyle = g;
    c.fillRect(x0 + w * 0.01, h * 0.02, w * 0.48, h * 0.96);
  }
  c.strokeStyle = '#B0882A';
  c.lineWidth = w * 0.003;
  // lines of script
  for (const s of [0, 1]) {
    const x0 = s * w * 0.5 + w * 0.06;
    for (let i = 0; i < 14; i++) {
      if (s === 1 && i > 3 && i < 10) continue;
      const y = h * (0.1 + i * 0.06);
      c.beginPath();
      let x = x0;
      c.moveTo(x, y);
      while (x < x0 + w * 0.36) {
        const step = w * (0.006 + ((i * 7 + Math.floor(x)) % 5) * 0.002);
        x += step;
        c.lineTo(x, y + (((Math.floor(x) + i) % 3) - 1) * h * 0.008);
      }
      c.stroke();
    }
  }
  // a rune circle on the right page
  const cx = w * 0.75;
  const cy = h * 0.5;
  c.lineWidth = w * 0.004;
  c.beginPath();
  c.arc(cx, cy, h * 0.17, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI * 2) / 5;
    const x = cx + Math.cos(a) * h * 0.15;
    const y = cy + Math.sin(a) * h * 0.15;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();
}

/** The death wave: a floor disc of black (`prog` = radius 0 → 1) with a boiling front and a faint gold rim. */
function makeWave(fx: FxScope, size: number): { mesh: THREE.Mesh; prog: FU; amp: FU } {
  const prog = uniform(0);
  const amp = uniform(0);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const n = mx_noise_float(vec3(q.mul(5.0), fx.vfx.simTime.mul(1.2))).mul(0.5).add(0.5);
  const front = prog.add(n.mul(0.06));
  const inside = smoothstep(front, front.sub(0.12), r);
  const edge = smoothstep(0.08, 0.0, abs(r.sub(front))).mul(n.mul(0.7).add(0.3));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = mix(color(NIGHT), color(GOLD_HOT).mul(2.2), smoothstep(0.022, 0.0, abs(r.sub(front.add(0.012)))).mul(n.mul(0.6).add(0.4)));
  mat.opacityNode = inside.mul(0.82).add(edge).min(1.0).mul(smoothstep(1.0, 0.92, r)).mul(amp);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(size, size)), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, prog, amp };
}

/** The flower's material: it withers from the root up (`wither`) behind an ember front, then crumbles (`crumble`). */
function flowerMat(fx: FxScope, tex: THREE.Texture): { mat: THREE.MeshBasicNodeMaterial; wither: FU; crumble: FU; amp: FU } {
  const wither = uniform(0);
  const crumble = uniform(0);
  const amp = uniform(0);
  const t = texture(tex);
  const y = uv().y;
  const front = wither.mul(1.25).sub(0.12);
  const dead = smoothstep(front.add(0.05), front.sub(0.05), y);
  const ember = smoothstep(0.045, 0.0, abs(y.sub(front))).mul(wither.greaterThan(0.01).select(1.0, 0.0)).mul(wither.lessThan(0.99).select(1.0, 0.0));
  const grain = mx_noise_float(vec3(uv().mul(22.0), 0.3)).mul(0.5).add(0.5);
  const ashCol = color(ASH).mul(t.rgb.dot(vec3(0.3, 0.5, 0.2)).mul(0.4).add(0.15));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  mat.colorNode = mix(t.rgb, ashCol, dead).add(color(GOLD_HOT).mul(ember).mul(2.4));
  // crumbles from the top down: grains vanish behind a falling threshold
  const gone = smoothstep(crumble.oneMinus().sub(0.08), crumble.oneMinus(), y.mul(0.7).add(grain.mul(0.3)));
  mat.opacityNode = t.a.mul(gone.oneMinus()).mul(amp);
  return { mat, wither, crumble, amp };
}

/** A sphere of black death: opaque black, a boiling gold rim (fresnel). */
function makeOrb(fx: FxScope): { mesh: THREE.Mesh; amp: FU; inten: FU } {
  const amp = uniform(0);
  const inten = uniform(2.5);
  const rim = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.6);
  const fine = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(8.0);
  const n = mx_noise_float(positionLocal.mul(3.0).add(vec3(fx.vfx.simTime.mul(0.7), 0, fx.vfx.simTime.mul(-0.5)))).mul(0.5).add(0.5);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = color(GOLD).mul(rim.mul(n.mul(0.8).add(0.4))).mul(inten).add(color(GOLD_HOT).mul(fine).mul(inten.mul(0.6)));
  mat.opacityNode = amp;
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(1, 48, 32)), mat));
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, inten };
}

const props = cinematicProps((fx) => ({
  wave: makeWave(fx, 18),
  orb: makeOrb(fx),
}));

const ankhseramCurse: CinematicDef = {
  id: 'ankhseram-curse',
  title: 'MAGIA NERA DI ANKHSERAM',
  subtitle: 'Zeref — più amo la vita, più la vita muore.',
  owner: 'zeref-dragneel',
  titleAt: T_HERO,
  prepare: props,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const orbAt = new THREE.Vector3(core.x, core.y - 0.05, core.z);

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    // S1: the flower on the pedestal (its geometry hinges at the root)
    const flowerTex = canvasTex({ fx }, (cc, w, h) => drawFlower(cc, w, h), 256, 2);
    const fm = flowerMat(fx, flowerTex);
    const flowerGeo = fx.track(new THREE.PlaneGeometry(0.42, 0.84));
    flowerGeo.translate(0, 0.42, 0);
    const flower = fx.add(new THREE.Mesh(flowerGeo, fm.mat));
    flower.position.set(disc.x, disc.y + 0.005, disc.z + 0.18);
    flower.renderOrder = 30;
    flower.frustumCulled = false;
    flower.visible = false;
    const headAt = new THREE.Vector3(disc.x, disc.y + 0.68, disc.z + 0.18);

    // S2: the death wave across the table
    const { wave, orb } = props(fx);
    wave.mesh.position.set(disc.x, 0.08, disc.z);

    // S3: the Book of E.N.D. (the cover hinges on its spine)
    const book = fx.add(new THREE.Group());
    book.position.copy(BOOK_AT);
    book.rotation.x = -0.18;
    book.visible = false;
    const BW = 0.4;
    const BH = 0.56;
    const coverTex = canvasTex({ fx }, (cc, w, h) => drawCover(cc, w, h), 256, BH / BW);
    const coverMat = spriteMat({ fx }, coverTex, { blend: 'alpha', opacity: 1 });
    coverMat.side = THREE.FrontSide; // flipped open, its back would show the title mirrored
    const coverGeo = fx.track(new THREE.PlaneGeometry(BW, BH));
    coverGeo.translate(BW / 2, 0, 0);
    const cover = new THREE.Mesh(coverGeo, coverMat);
    cover.position.set(-BW / 2, 0, 0.01);
    cover.renderOrder = 31;
    cover.frustumCulled = false;
    book.add(cover);
    const pages = plate(fx, (cc, w, h) => drawPages(cc, w, h), BW * 2, BH / (BW * 2), 'alpha', 512);
    pages.mat.opacity = 0;
    book.add(pages.mesh);
    const pageGlow = plate(
      fx,
      (cc, w, h) =>
        radial(cc, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(255,230,160,0.9)'],
          [0.5, 'rgba(212,180,92,0.35)'],
          [1, 'rgba(212,180,92,0)'],
        ]),
      1.05,
      0.7,
      'add',
      128,
    );
    pageGlow.mesh.position.z = 0.02;
    pageGlow.mat.opacity = 0;
    pageGlow.mesh.renderOrder = 32;
    book.add(pageGlow.mesh);

    // S5: the black death orb
    orb.mesh.position.copy(orbAt);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.6, key: 0.1, duration: 0.3 });
    tl.call(() => {
      fx.post('saturation', 0.45, 0.6);
    }, [], 0);
    c.caption(0.16, { speaker: 'Zeref', line: 'Più amo la vita… più la vita muore.', cps: 30, hold: 0.5 });

    // S1 — the flower in a thin warm light; it dies from the root up
    const fT: [number, number, number] = [disc.x, disc.y + 0.5, disc.z + 0.18];
    c.shot(0, orbit({ target: fT, yaw: 14, pitch: 4, dist: 1.75, fov: 36 }), {
      to: orbit({ target: fT, yaw: 6, pitch: 2, dist: 1.48, fov: 36 }),
      hold: T_WAVE,
      roll: 0.03,
      rollTo: 0,
    });
    tl.set(flower, { visible: true }, T_FLOWER);
    tl.fromTo(fm.amp, { value: 0 }, { value: 1, duration: 0.28, immediateRender: false }, T_FLOWER);
    tl.call(() => {
      fx.light([disc.x + 0.4, disc.y + 1.3, disc.z + 0.9], { color: '#FFE6C0', intensity: 4.5, distance: 3, duration: 1.0, attack: 0.25 });
      fx.burst({ count: 14, at: headAt, spread: 0.3, velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.03, 0.08] }, life: [0.8, 1.1], size: [0.008, 0.014], color: [GOLD_HOT, '#FFFFFF'], shape: 'dot', intensity: 1.6 });
    }, [], T_FLOWER);
    // the curse: it blackens from the root, an ember line climbing the stem; the head bows
    tl.fromTo(fm.wither, { value: 0 }, { value: 1, duration: 0.5, ease: 'power1.in', immediateRender: false }, T_WILT);
    tl.to(flower.rotation, { z: -0.38, duration: 0.5, ease: 'power2.in' }, T_WILT + 0.1);
    tl.to(flower.scale, { y: 0.86, duration: 0.5, ease: 'power2.in' }, T_WILT + 0.1);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.4, rate: 0.55 });
      fx.sfx('vfx_frost', { volume: 0.15, rate: 0.5 });
    }, [], T_WILT);
    // the petals fall and turn to ash (a breath of ralenti)
    tl.fromTo(fm.crumble, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_FALL);
    c.ramp(T_FALL, 0.45, { in: 0.04, hold: 0.12, out: 0.1 });
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.6 });
      fx.burst({ count: 16, at: [headAt.x - 0.12, headAt.y - 0.04, headAt.z], spread: 0.1, velocity: { dir: [-0.3, -1, 0.2], cone: 0.6, speed: [0.1, 0.3] }, life: [0.9, 1.2], size: [0.05, 0.08], endScale: 0.6, color: ['#D9D4C8', '#8A8478', '#3A3530'], shape: 'feather', spin: [-4, 4], gravity: 0.5, drag: 2, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 60, at: [headAt.x - 0.12, headAt.y - 0.04, headAt.z], spread: 0.14, velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.1, 0.35] }, life: [0.6, 1.0], size: [0.006, 0.014], color: [ASH, '#7A7064', GOLD], shape: 'dot', gravity: -0.15, drag: 1, intensity: 1.2 });
    }, [], T_FALL);

    // S2 — THE DEATH WAVE: across the table, killing the light as it passes
    c.shot(T_WAVE, orbit({ target: [0, 0.3, -0.2], yaw: -30, pitch: 24, dist: 8.6, fov: 46 }), {
      to: orbit({ target: [0, 0.3, -0.2], yaw: -22, pitch: 28, dist: 9.6, fov: 46 }),
      hold: T_BOOK - T_WAVE,
      roll: -0.03,
      rollTo: 0,
    });
    tl.set(flower, { visible: false }, T_WAVE);
    c.lightsUp(T_WAVE, { ambience: 0.32, exposure: 0.95, key: 0.7, duration: 0.06 });
    tl.set(wave.mesh, { visible: true }, T_WAVE_GO);
    tl.set(wave.amp, { value: 1 }, T_WAVE_GO);
    tl.fromTo(wave.prog, { value: 0.02 }, { value: 1.02, duration: 0.62, ease: 'power1.out', immediateRender: false }, T_WAVE_GO);
    c.blackout(T_WAVE_GO + 0.3, { ambience: 0.04, exposure: 0.62, key: 0.12, duration: 0.4 });
    c.stamp(T_WAVE_GO + 0.12, { text: 'ANKHSERAM', font: 'mono', x: 0.5, y: 0.83, size: 0.034, color: PALE, enter: 'wipe', hold: 0.44, out: 0.1, letterSpacing: '0.7em' });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_void', { volume: 0.6, rate: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.5 });
      fx.shockwave([disc.x, 0.12, disc.z], { color: GOLD, radius: 8.5, duration: 0.62, facing: 'y', intensity: 0.8, thickness: 0.03 });
      fx.burst({ count: 180, at: [disc.x, 0.3, disc.z], ring: { radius: [0.6, 0.9], axis: 'y' }, velocity: { radial: [5, 8] }, life: [0.6, 0.9], size: [0.45, 0.8], endScale: 2.2, color: ['#08070A', '#15121A'], shape: 'smoke', blend: 'alpha', drag: 1.8, intensity: 1 });
      // the slabs on the table bow as the wave reaches them
      for (const s of ctx.tableSlabs) {
        const d = Math.hypot(s.group.position.x - disc.x, s.group.position.z - disc.z);
        fx.jolt(s.group, { height: -0.02, tilt: 0.14, duration: 0.5, delay: Math.min(0.5, d * 0.07) });
      }
      // birds' feathers falling out of the dark
      fx.burst({ count: 40, at: [0, 4.2, -0.6], spread: [6, 0.6, 2], velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.6, 1.2] }, life: [1.2, 1.6], size: [0.06, 0.1], endScale: 1, color: ['#08070A', '#1A1820'], shape: 'feather', spin: [-4, 4], gravity: 0.8, drag: 1.4, blend: 'alpha', intensity: 1 });
    }, [], T_WAVE_GO);
    tl.to(wave.amp, { value: 0, duration: 0.3 }, T_BOOK - 0.1);
    tl.set(wave.mesh, { visible: false }, T_BOOK + 0.22);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE BOOK OF E.N.D.: it opens, the pages blaze, golden script pours out
    const bT: [number, number, number] = [BOOK_AT.x, BOOK_AT.y, BOOK_AT.z];
    c.shot(T_BOOK, orbit({ target: bT, yaw: 10, pitch: 6, dist: 1.42, fov: 38 }), {
      to: orbit({ target: bT, yaw: 2, pitch: 4, dist: 1.6, fov: 40 }),
      hold: T_ZEREF - T_BOOK,
      roll: 0.05,
      rollTo: 0,
    });
    tl.set(book, { visible: true }, T_BOOK);
    tl.fromTo(coverMat, { opacity: 0 }, { opacity: 1, duration: 0.16, immediateRender: false }, T_BOOK);
    tl.fromTo(book.position, { y: BOOK_AT.y - 0.06 }, { y: BOOK_AT.y + 0.02, duration: T_ZEREF - T_BOOK, ease: 'sine.inOut', immediateRender: false }, T_BOOK);
    tl.call(() => {
      fx.light([BOOK_AT.x + 0.3, BOOK_AT.y + 0.6, BOOK_AT.z + 0.8], { color: '#E8DCC0', intensity: 4, distance: 3, duration: 0.8, attack: 0.15 });
      fx.sfx('mythic_portal', { volume: 0.25, rate: 0.6 });
    }, [], T_BOOK);
    // a heartbeat in the closed book
    tl.to(book.scale, { x: 1.04, y: 1.04, duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, T_OPEN - 0.14);
    tl.to(cover.rotation, { y: -2.7, duration: 0.24, ease: 'power2.out' }, T_OPEN);
    tl.to(coverMat, { opacity: 0, duration: 0.1 }, T_OPEN + 0.16);
    tl.to(pages.mat, { opacity: 1, duration: 0.1 }, T_OPEN + 0.02);
    tl.fromTo(pageGlow.mat, { opacity: 0 }, { opacity: 0.55, duration: 0.12, immediateRender: false }, T_OPEN + 0.06);
    tl.to(pageGlow.mat, { opacity: 0.35, duration: 0.4 }, T_OPEN + 0.2);
    c.stamp(T_OPEN + 0.12, { text: 'ETHERIOUS · NATSU · DRAGNEEL', font: 'mono', x: 0.5, y: 0.82, size: 0.03, color: GOLD_HOT, enter: 'wipe', hold: 0.26, out: 0.08, letterSpacing: '0.4em' });
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.35, rate: 1.3 });
      fx.sfx('rarity_epic', { volume: 0.35, rate: 0.7 });
      fx.light([BOOK_AT.x, BOOK_AT.y + 0.1, BOOK_AT.z + 0.4], { color: GOLD, intensity: 10, distance: 4, duration: 0.6 });
      fx.flash(GOLD_HOT, 0.06, 0.14);
      // golden script pouring out of the pages
      fx.stream({ rate: 70, duration: 0.5, count: 0, at: [BOOK_AT.x, BOOK_AT.y + 0.05, BOOK_AT.z + 0.04], spread: [0.36, 0.08, 0.05], velocity: { dir: [0, 1, 0.3], cone: 0.5, speed: [0.4, 1.0], swirl: [0.5, 1.2] }, life: [0.5, 0.8], size: [0.012, 0.024], color: [GOLD_HOT, GOLD], shape: 'square', spin: [-3, 3], intensity: 2.6 });
      fx.burst({ count: 30, at: [BOOK_AT.x, BOOK_AT.y, BOOK_AT.z + 0.05], spread: 0.15, velocity: { radial: [0.6, 1.4] }, life: [0.3, 0.5], size: [0.01, 0.02], color: GOLD_HOT, shape: 'spark', stretch: 2, intensity: 3 });
    }, [], T_OPEN);

    // S4 — THE EMPEROR: Zeref in the haze; cut-in on his eyes, which turn red
    c.shot(T_ZEREF, orbit({ target: [0.2, 3.2, -2.6], yaw: 6, pitch: -6, dist: 7.4, fov: 46 }), {
      to: orbit({ target: [0.2, 3.3, -2.6], yaw: 1, pitch: -4, dist: 6.6, fov: 44 }),
      hold: T_ORB - T_ZEREF,
      roll: -0.03,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    tl.set(book, { visible: false }, T_ZEREF);
    const app = c.apparition(T_ZEREF, {
      look: 'duotone',
      colorA: '#07060B',
      colorB: '#E6D6A8',
      at: [0.35, 2.5, -3.62],
      height: 5.0,
      from: 'down',
      in: 0.32,
      hold: 0.55,
      out: 0.14,
      intensity: 0.85,
    });
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.45, rate: 0.5 });
      fx.light([0, 3.2, -2.8], { color: GOLD, intensity: 7, distance: 9, duration: 1.0, attack: 0.3 });
      fx.haze('#120E16', 1.1, 0.5);
      // black smoke curling at his feet
      fx.stream({ rate: 40, duration: 0.7, count: 0, at: [0, 0.8, -3.2], spread: [4, 0.3, 0.4], velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.7] }, life: [0.8, 1.1], size: [0.4, 0.7], endScale: 1.6, color: ['#06050A', '#120F18'], shape: 'smoke', blend: 'alpha', intensity: 1 });
    }, [], T_ZEREF);
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.66,
      height: 0.22,
      window: 0.4,
      windowX: 0.42,
      label: '黒魔導士',
      labelFont: 'cjk',
      sublabel: 'il mago nero · imperatore spriggan',
      colorA: '#0A090E',
      colorB: GOLD,
      in: 0.1,
      hold: 0.36,
      out: 0.1,
      seed: 400,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '40px',
          height: '24px',
          marginLeft: '-20px',
          marginTop: '-12px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,230,220,0.9) 0%, rgba(255,30,30,0.85) 30%, rgba(180,0,0,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.15, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.16);
      tl.to(g, { opacity: 0.6, scale: 1, duration: 0.22 }, T_CUTIN + 0.28);
    }
    c.ramp(T_CUTIN + 0.18, 0.35, { in: 0.05, hold: 0.2, out: 0.12 });
    tl.call(() => {
      fx.sfx('sudden_death', { volume: 0.35, rate: 0.7 });
      fx.edgeGlow(RED_EYE, 0.35, 0.08);
      fx.post('saturation', 0.3, 0.3);
    }, [], T_CUTIN + 0.16);

    // S5 — BLACK DEATH: an orb of death swells over the pedestal, drinking the light; the table keels over
    c.shot(T_ORB, SHOT.worm({ yaw: -14, pitch: -20, dist: 2.9, fov: 58, target: [orbAt.x, orbAt.y + 0.2, orbAt.z] }), {
      to: SHOT.worm({ yaw: -6, pitch: -16, dist: 3.3, fov: 56, target: [orbAt.x, orbAt.y + 0.25, orbAt.z] }),
      hold: T_HERO_CUT - T_ORB,
      roll: 0.05,
      rollTo: 0,
    });
    tl.to(app.reveal, { value: 0, duration: 0.12, ease: 'power2.in' }, T_ORB);
    tl.set(orb.mesh, { visible: true }, T_ORB + 0.04);
    tl.fromTo(orb.amp, { value: 0 }, { value: 1, duration: 0.1, immediateRender: false }, T_ORB + 0.04);
    tl.fromTo(orb.mesh.scale, { x: 0.05, y: 0.05, z: 0.05 }, { x: 0.82, y: 0.82, z: 0.82, duration: 0.38, ease: 'expo.out', immediateRender: false }, T_ORB + 0.04);
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.6, rate: 0.75 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 0.6 });
      fx.shock(orbAt, { strength: 0.05, duration: 0.5, radius: 1.1 });
      fx.ambience(0.02, 0.3);
      fx.key({ intensity: 0.05, duration: 0.3 });
      // the light and the smoke of the vault sucked in
      fx.burst({ count: 160, at: orbAt, ring: { radius: [1.8, 2.6], axis: 'z' }, velocity: { radial: [-4.4, -3.2], swirl: [1, 2] }, life: [0.45, 0.6], size: [0.012, 0.03], color: [GOLD_HOT, GOLD, PALE], shape: 'spark', stretch: 2.2, intensity: 2.6, drag: 0.3 });
      fx.burst({ count: 50, at: orbAt, ring: { radius: [1.6, 2.2], axis: 'y' }, velocity: { radial: [-3.4, -2.4] }, life: [0.5, 0.65], size: [0.3, 0.5], endScale: 0.3, color: ['#08070A', '#14111A'], shape: 'smoke', blend: 'alpha', intensity: 1 });
    }, [], T_ORB + 0.04);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.6 });
      fx.shake(0.25);
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.06, tilt: 0.22, duration: 0.55, delay: Math.random() * 0.1 });
    }, [], T_ORB + 0.2);
    tl.to(orb.inten, { value: 5, duration: 0.2 }, T_COLLAPSE - 0.2);
    // it collapses —
    tl.to(orb.mesh.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.08, ease: 'power3.in' }, T_COLLAPSE - 0.04);
    tl.set(orb.mesh, { visible: false }, T_COLLAPSE + 0.06);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // — and the slab is left in its place
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 0, 0], scale: 0.35, rot: [0, 0, 0.2], duration: 0.4, ease: 'back.out(1.5)' });
    c.lightsUp(T_FORM, { ambience: 0.2, exposure: 0.9, key: 1.05, duration: 0.45 });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.6 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.7, delay: 0.08 });
      fx.hitStop(0.05, 0.06);
      fx.shake(0.32);
      fx.flash(PALE, 0.18, 0.2);
      fx.shockwave([disc.x, disc.y + 0.02, disc.z], { color: GOLD, radius: 3.4, duration: 0.6, facing: 'y', intensity: 1.8 });
      fx.shockwave(core, { color: '#100E14', radius: 2.6, duration: 0.5, facing: 'camera', intensity: 1.2, thickness: 0.06 });
      fx.light(core, { color: GOLD_HOT, intensity: 12, duration: 0.5 });
      fx.burst({ count: 90, at: core, spread: 0.3, velocity: { radial: [1.5, 3.2] }, life: [0.5, 0.8], size: [0.25, 0.45], endScale: 1.8, color: ['#08070A', '#16131C'], shape: 'smoke', blend: 'alpha', drag: 2.2, intensity: 1 });
      fx.key({ color: '#F4EAD0', angle: 0.24, duration: 0.4 });
      fx.haze('#0C0A10', 0.8, 0.5);
      fx.post('saturation', 0.75, 0.6);
    }, [], T_FORM);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -12, yaw: 12, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: 4, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: 0.04,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#D8C08A', flareColor: '#FFF2D0', flash: 0.06 });
    // dead petals drift down slowly through the key light
    tl.call(() => {
      fx.stream({ rate: 18, duration: 1.0, count: 0, at: [0, 3.2, -0.5], spread: [2.4, 0.3, 1.2], velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.15, 0.4] }, life: [1.1, 1.4], size: [0.04, 0.07], endScale: 1, color: ['#D9D4C8', '#8A8478', '#4A443E'], shape: 'feather', spin: [-3, 3], gravity: 0.12, drag: 1.2, blend: 'alpha', intensity: 1 });
    }, [], T_HERO);

    // his eyes glint red on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.3, size: 0.075, endScale: 0.2, color: '#FFD0D0', shape: 'star', intensity: 4.2, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.24, size: 0.05, endScale: 2.2, color: RED_EYE, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: RED_EYE, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.28, rate: 0.7 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default ankhseramCurse;
