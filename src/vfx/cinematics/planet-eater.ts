import * as THREE from 'three/webgpu';
import { abs, color, dot, float, fract, length, max, min, mix, mx_noise_float, normalView, positionLocal, smoothstep, step, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, slabPoint } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot } from '../cutscene';
import { canvasTex, spriteMat, glow, radial } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  DIVORAPIANETI // IL PORTATORE DEL CAOS — Unicron (Transformers)      ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Galactus (world-devourer) is a god who feeds. Unicron is a MACHINE that eats: a planet with a jaw, a ring of
 *  orange armour, a body that unfolds with the clank of a Transformer — and a single enemy, a blue light.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.98  «IL PIANETA»  Looking up into the dark: a planet of black armour plate drifts over the vault,
 *                girdled by its orange ring, two small moons in orbit (Cybertron's moons, 1986). Its face splits:
 *                a MECHANICAL MANDIBLE opens, and the moons are dragged towards it. Caption in the bottom bar, the
 *                cavernous voice: «Io sono Unicron. Divoro i mondi.»
 *  S2 0.98–1.66  «LA BOCCA»  Close on the maw: the moons tumble in, the JAWS SLAM SHUT — crunch, orange flash,
 *                debris spat out — and the seams of the armour light up orange all over the planet.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.66–2.60  «TRASFORMAZIONE»  Wide and low: the planet bursts open into flying armour plates in a rhythm of
 *                mechanical clanks (the Transformers' "chk-chk-chk") and UNICRON unfolds out of it — the robot, horns
 *                and fangs, gigantic in the haze. CUT-IN on the fanged face, eyes burning. «Ti offro un nuovo corpo,
 *                ed eserciti da comandare.» (his offer to the dying Megatron).
 *  S4 2.60–3.50  «GALVATRON · CAOS»  Across P1's row: violet light from his eyes lifts one slab off the table and
 *                re-forges it, crackling (GALVATRON, made by him); then the Chaos-Bringer inhales: every slab on the
 *                table leans towards him and a river of debris pours into his mouth. Speed ramp on the pull.
 *
 *  III · HERO FRAME
 *  S5 3.50–4.02  «LA MATRICE»  Close on the pedestal: the MATRIX OF LEADERSHIP glows blue — the only thing he
 *                fears. «Accendi la nostra ora più buia.» The blue swells… and his jaws close over the screen:
 *                CRUNCH. The light is gone.
 *  S6 4.02–5.90  The jaws open on a low hero angle: the slab rises out of the pedestal in orange sparks. HERO
 *                FRAME + title at 4.44; his eyes glint on the slab. settle 5.66 → 5.88.
 *
 *  Source nods: the planet mode with its jaw and orange ring · the moons of Cybertron eaten (1986) · the
 *  transformation from planet to robot · «I offer you a new body, and armies to command» · Galvatron, created by
 *  him · the Chaos-Bringer devouring everything · the Matrix of Leadership, «light our darkest hour».
 */

const ORANGE = '#F57C00';
const ORANGE_HOT = '#FFB24A';
const MOLTEN = '#FFE2A8';
const STEEL = '#9AA0A8';
const VIOLET = '#7A4CE0';
const VIOLET_HOT = '#C8A8FF';
const MATRIX_BLUE = '#3FA8FF';
const MATRIX_HOT = '#D8F0FF';

/** Timeline beats (s). */
const T_PLANET = 0.04;
const T_JAW_OPEN = 0.42;
const T_PULL = 0.56;
const T_MAW_CUT = 0.98;
const T_CHOMP = 1.16;
const T_SEAMS = 1.32;
const T_TRANSFORM_CUT = 1.66;
const T_BURST = 1.72;
const T_CUTIN = 2.16;
const T_ARMY_CUT = 2.6;
const T_GALVATRON = 2.68;
const T_INHALE = 3.02;
const T_MATRIX_CUT = 3.5;
const T_MATRIX = 3.54;
const T_JAWS = 3.84;
const T_SHUT = 3.96;
const T_HERO_CUT = 4.02;
const T_RISE = 4.02;
const T_HERO = 4.44;
const T_EYES = 5.0;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/unicron.webp, 640 × 768, white background: keyed out). */
const IMG_W = 640;
const IMG_H = 768;
const IMG_EYE_L: readonly [number, number] = [398 / IMG_W, 262 / IMG_H];
const IMG_EYE_R: readonly [number, number] = [432 / IMG_W, 258 / IMG_H];
const FACE_FOCUS: readonly [number, number] = [0.645, 0.365];
const EYE_L: readonly [number, number] = [(IMG_EYE_L[0] - 0.5) * 0.908, 0.462 - IMG_EYE_L[1] * 1.09];
const EYE_R: readonly [number, number] = [(IMG_EYE_R[0] - 0.5) * 0.908, 0.462 - IMG_EYE_R[1] * 1.09];

const PLANET_AT = new THREE.Vector3(0.4, 6.0, -8.0);
const PLANET_R = 2.6;
const MAW_AT = new THREE.Vector3(PLANET_AT.x, PLANET_AT.y - 0.35, PLANET_AT.z + PLANET_R + 0.05);
const FIG_AT = new THREE.Vector3(0.2, 3.7, -3.8);
const FIG_H = 6.6;
const MATRIX_AT = new THREE.Vector3(0, 1.45, -0.4);

type FU = THREE.UniformNode<'float', number>;

/**
 * The planet mode: a sphere of black armour plate (panel grid, plates of slightly different shades, lit from
 * the upper left) whose seams glow orange as `seams` rises.
 */
function makePlanet(fx: FxScope): { mesh: THREE.Mesh; amp: FU; seams: FU } {
  const amp = uniform(0);
  const seams = uniform(0.3);
  const g = uv().mul(vec2(28, 14));
  const cell = fract(g);
  const id = g.sub(cell);
  const plate = mx_noise_float(vec3(id.x.mul(0.37), id.y.mul(0.53), 1.7)).mul(0.5).add(0.5);
  const lineW = 0.06;
  const lines = max(smoothstep(lineW, 0.0, min(cell.x, cell.x.oneMinus())), smoothstep(lineW, 0.0, min(cell.y, cell.y.oneMinus())));
  const hot = smoothstep(0.35, 0.75, mx_noise_float(vec3(id.x.mul(0.21), id.y.mul(0.27), 4.2)).mul(0.5).add(0.5).add(seams.mul(0.8)).sub(0.4));
  const L = vec3(-0.5, 0.6, 0.62).normalize();
  const ndl = dot(normalView, L).max(0.0);
  const shade = ndl.mul(0.9).add(0.22);
  const base = mix(color('#34343C'), color('#6A6A76'), plate).mul(shade);
  const lit = mix(base, color('#0A0A0C'), lines.mul(0.8));
  const rim = float(1.0).sub(abs(normalView.z)).pow(3.0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false }));
  mat.colorNode = lit.add(color(ORANGE).mul(rim.mul(0.9))).add(mix(color(ORANGE), color(MOLTEN), seams.mul(0.4)).mul(lines.mul(hot).mul(seams).mul(3.0)));
  mat.opacityNode = amp;
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(PLANET_R, 64, 40)), mat));
  mesh.position.copy(PLANET_AT);
  mesh.renderOrder = -5;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, seams };
}

/** Grey cratered moon. */
function makeMoon(fx: FxScope, r: number): THREE.Mesh {
  const p = positionLocal;
  const n = mx_noise_float(p.mul(3.0 / r)).mul(0.5).add(0.5);
  const craters = smoothstep(0.62, 0.7, mx_noise_float(p.mul(5.0 / r).add(vec3(3.1, 0, 0))).mul(0.5).add(0.5));
  const L = vec3(-0.5, 0.6, 0.62).normalize();
  const shade = dot(normalView, L).max(0.0).mul(0.9).add(0.1);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = mix(color('#8C8C94'), color('#C4C2BE'), n).mul(craters.mul(-0.35).add(1.0)).mul(shade);
  const m = fx.add(new THREE.Mesh(fx.track(new THREE.SphereGeometry(r, 32, 20)), mat));
  m.renderOrder = -4;
  m.frustumCulled = false;
  m.visible = false;
  return m;
}

/** One jaw of the planet's mandible: a curved band of orange armour with a row of steel fangs. */
function drawJaw(c: CanvasRenderingContext2D, w: number, h: number, upper: boolean): void {
  c.save();
  if (!upper) {
    c.translate(0, h);
    c.scale(1, -1);
  }
  // armour band (top part of the canvas), fangs hanging down from it
  const band = h * 0.42;
  c.fillStyle = '#B8580A';
  c.beginPath();
  c.moveTo(0, band);
  c.quadraticCurveTo(w / 2, band * 1.35, w, band);
  c.lineTo(w, 0);
  c.lineTo(0, 0);
  c.closePath();
  c.fill();
  c.fillStyle = '#7A3A08';
  c.fillRect(0, 0, w, band * 0.3);
  c.strokeStyle = '#1A0E06';
  c.lineWidth = w * 0.006;
  for (let i = 1; i < 8; i++) {
    c.beginPath();
    c.moveTo((w * i) / 8, 0);
    c.lineTo((w * i) / 8, band * (1 + 0.3 * Math.sin((i / 8) * Math.PI)));
    c.stroke();
  }
  glow(c, 'rgba(255,170,60,0.8)', w * 0.01, () => {
    const n = 11;
    for (let i = 0; i < n; i++) {
      const x0 = (w * (i + 0.1)) / n;
      const x1 = (w * (i + 0.9)) / n;
      const xm = (x0 + x1) / 2;
      const y0 = band * (1 + 0.32 * Math.sin(((i + 0.5) / n) * Math.PI));
      const len = h * (i % 2 ? 0.32 : 0.48) * (0.7 + 0.3 * Math.sin(((i + 0.5) / n) * Math.PI));
      c.fillStyle = i % 2 ? '#C8CCD2' : '#E8ECF0';
      c.beginPath();
      c.moveTo(x0, y0 - 2);
      c.lineTo(xm, y0 + len);
      c.lineTo(x1, y0 - 2);
      c.closePath();
      c.fill();
    }
  });
  c.restore();
}

/** The Matrix of Leadership: a blue crystal core in a silver cage with two handles. */
function drawMatrix(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  radial(c, cx, cy, w * 0.5, [
    [0, 'rgba(216,240,255,1)'],
    [0.16, 'rgba(63,168,255,0.85)'],
    [0.45, 'rgba(63,168,255,0.25)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  c.strokeStyle = '#D6DCE4';
  c.lineWidth = w * 0.03;
  // the cage: a pointed oval with ribs
  c.beginPath();
  c.moveTo(cx, cy - h * 0.3);
  c.quadraticCurveTo(cx + w * 0.22, cy, cx, cy + h * 0.3);
  c.quadraticCurveTo(cx - w * 0.22, cy, cx, cy - h * 0.3);
  c.stroke();
  c.lineWidth = w * 0.018;
  for (const k of [-0.5, 0, 0.5]) {
    c.beginPath();
    c.moveTo(cx - w * 0.13, cy + k * h * 0.28);
    c.lineTo(cx + w * 0.13, cy + k * h * 0.28);
    c.stroke();
  }
  // handles
  c.lineWidth = w * 0.03;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(cx + s * w * 0.12, cy - h * 0.12);
    c.quadraticCurveTo(cx + s * w * 0.34, cy, cx + s * w * 0.12, cy + h * 0.12);
    c.stroke();
  }
  glow(c, MATRIX_BLUE, w * 0.05, () => {
    c.fillStyle = MATRIX_HOT;
    c.beginPath();
    c.ellipse(cx, cy, w * 0.07, h * 0.12, 0, 0, Math.PI * 2);
    c.fill();
  });
}

/**
 * Unicron himself: the portrait's own comic colours on a cut-out (its white background keyed away), revealed out
 * of the centre behind a molten orange edge.
 */
function makeFigure(fx: FxScope, tex: THREE.Texture, height: number): { mesh: THREE.Mesh; reveal: FU; opacity: FU; bright: FU } {
  const rev = uniform(0);
  const opacity = uniform(1);
  const bright = uniform(1.35);
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : IMG_W / IMG_H;
  const px = texture(tex, uv());
  const mn = min(px.r, min(px.g, px.b));
  const key = smoothstep(0.93, 0.78, mn);
  const q = uv().sub(0.5).mul(vec2(1.9, 1.9));
  const oval = smoothstep(1.0, 0.62, length(q));
  const foot = smoothstep(0.0, 0.16, uv().y);
  const n = mx_noise_float(vec3(uv().x.mul(7.0), uv().y.mul(9.0), 2.3)).mul(0.5).add(0.5);
  const field = length(uv().sub(0.5)).mul(1.3).mul(0.7).add(n.mul(0.3));
  const dv = rev.mul(1.2).sub(0.1).sub(field);
  const vis = smoothstep(0.0, 0.03, dv);
  const edge = smoothstep(0.06, 0.0, abs(dv.sub(0.02))).mul(step(rev, 0.999)).mul(step(0.001, rev));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  mat.colorNode = px.rgb.mul(bright).add(color(ORANGE_HOT).mul(edge.mul(3.0)));
  mat.opacityNode = key.mul(oval).mul(foot).mul(vis.add(edge).min(1.0)).mul(opacity);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(height * aspect, height)), mat));
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reveal: rev, opacity, bright };
}

/** His jaws close over the lens: two rows of steel fangs on orange armour, from the top and the bottom. */
function screenJaws(fx: FxScope, tl: gsap.core.Timeline, t: number, close: number, hold: number, open: number): number {
  const root = overlayRoot(fx);
  const teeth = (top: boolean) => {
    const pts: string[] = [];
    const n = 9;
    const off = top ? 0 : 50 / n;
    for (let i = -1; i <= n; i++) {
      const x = (i / n) * 100 + off;
      pts.push(`${x}% ${top ? 78 : 22}%`);
      pts.push(`${x + 50 / n}% ${top ? 100 : 0}%`);
    }
    pts.push(`${100 + off + 100 / n}% ${top ? 78 : 22}%`);
    return top ? `polygon(0% 0%, 100% 0%, ${pts.reverse().join(', ')})` : `polygon(${pts.join(', ')}, 100% 100%, 0% 100%)`;
  };
  const make = (top: boolean) => {
    const j = el(
      'div',
      {
        position: 'absolute',
        left: '-5vw',
        width: '110vw',
        height: '62vh',
        [top ? 'top' : 'bottom']: '0',
        background: top
          ? `linear-gradient(180deg, #3A1A04 0%, #B8580A 40%, #D07018 62%, #E8ECF0 64%, #9AA0A8 100%)`
          : `linear-gradient(0deg, #3A1A04 0%, #B8580A 40%, #D07018 62%, #E8ECF0 64%, #9AA0A8 100%)`,
        clipPath: teeth(top),
        filter: 'drop-shadow(0 0 12px rgba(255,140,40,0.8))',
        visibility: 'hidden',
      },
      root,
    );
    return j;
  };
  const up = make(true);
  const dn = make(false);
  tl.set([up, dn], { visibility: 'visible' }, t);
  tl.fromTo(up, { yPercent: -100 }, { yPercent: -18, duration: close, ease: 'power4.in', immediateRender: false }, t);
  tl.fromTo(dn, { yPercent: 100 }, { yPercent: 18, duration: close, ease: 'power4.in', immediateRender: false }, t);
  tl.to(up, { yPercent: -100, duration: open, ease: 'power2.in' }, t + close + hold);
  tl.to(dn, { yPercent: 100, duration: open, ease: 'power2.in' }, t + close + hold);
  tl.set([up, dn], { visibility: 'hidden' }, t + close + hold + open);
  return t + close;
}

const planetEater: CinematicDef = {
  id: 'planet-eater',
  title: 'DIVORAPIANETI // IL PORTATORE DEL CAOS',
  subtitle: 'Unicron — Ti offro un nuovo corpo, ed eserciti da comandare.',
  owner: 'unicron',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const cam = fx.camera;

    const adrift = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const planet = makePlanet(fx);
    const ringMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false }));
    {
      const L = vec3(-0.5, 0.6, 0.62).normalize();
      const sh = dot(normalView, L).max(0.0).mul(0.8).add(0.2);
      const bands = smoothstep(0.4, 0.6, fract(uv().x.mul(48.0)));
      ringMat.colorNode = mix(color('#8A4206'), color(ORANGE), bands.mul(0.6).add(0.2)).mul(sh).mul(1.3);
    }
    const ringAmp = uniform(0);
    ringMat.opacityNode = ringAmp;
    const ring = fx.add(new THREE.Mesh(fx.track(new THREE.TorusGeometry(PLANET_R * 1.45, 0.17, 12, 128)), ringMat));
    ring.position.copy(PLANET_AT);
    ring.rotation.set(Math.PI * 0.42, 0.18, -0.22);
    ring.renderOrder = -4;
    ring.frustumCulled = false;
    ring.visible = false;

    // the mandible: a black maw with an orange glow inside, and two jaws
    const mawTex = canvasTex(
      { fx },
      (cc, w, h) => {
        radial(cc, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(255,120,20,0.9)'],
          [0.35, 'rgba(90,20,0,1)'],
          [0.75, 'rgba(8,4,2,1)'],
          [1, 'rgba(8,4,2,0)'],
        ]);
      },
      256,
      0.55,
    );
    const mawMat = spriteMat({ fx }, mawTex, { blend: 'alpha', opacity: 1 });
    const maw = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(2.1, 2.1 * 0.55)), mawMat));
    maw.position.copy(MAW_AT);
    maw.renderOrder = -3;
    maw.frustumCulled = false;
    maw.visible = false;
    const jawGeo = fx.track(new THREE.PlaneGeometry(2.3, 0.77));
    const jawUp = fx.add(new THREE.Mesh(jawGeo, spriteMat({ fx }, canvasTex({ fx }, (cc, w, h) => drawJaw(cc, w, h, true), 512, 1 / 3), { blend: 'alpha' })));
    const jawDn = fx.add(new THREE.Mesh(jawGeo, spriteMat({ fx }, canvasTex({ fx }, (cc, w, h) => drawJaw(cc, w, h, false), 512, 1 / 3), { blend: 'alpha' })));
    jawDn.userData.sharedGeometry = true;
    for (const j of [jawUp, jawDn]) {
      j.position.set(MAW_AT.x, MAW_AT.y, MAW_AT.z + 0.04);
      j.renderOrder = -2;
      j.frustumCulled = false;
      j.visible = false;
    }
    const jaw = { open: 0 };
    const applyJaw = () => {
      jawUp.position.y = MAW_AT.y + 0.32 + jaw.open * 0.4;
      jawDn.position.y = MAW_AT.y - 0.32 - jaw.open * 0.4;
      maw.scale.y = 0.08 + jaw.open * 0.92;
    };
    applyJaw();

    const moons = [makeMoon(fx, 0.42), makeMoon(fx, 0.28)];
    const moonOrbit = { a: 0 };
    let moonsFree = true;

    const figure = makeFigure(fx, c.portrait.texture, FIG_H);
    figure.mesh.position.copy(FIG_AT);

    const matrixTex = canvasTex({ fx }, drawMatrix, 256, 1);
    const matrixMat = spriteMat({ fx }, matrixTex, { blend: 'add', opacity: 0 });
    const matrix = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.15, 1.15)), matrixMat));
    matrix.position.copy(MATRIX_AT);
    matrix.renderOrder = 20;
    matrix.frustumCulled = false;
    matrix.visible = false;

    fx.onUpdate((dt) => {
      planet.mesh.rotation.y += dt * 0.12;
      ring.rotation.z += dt * 0.25;
      if (moonsFree) {
        moonOrbit.a += dt * 1.1;
        const a = moonOrbit.a;
        moons[0]!.position.set(PLANET_AT.x + Math.cos(a) * 4.4, PLANET_AT.y + Math.sin(a * 0.7) * 0.8 + 0.6, PLANET_AT.z + Math.sin(a) * 2.2 + 1.4);
        moons[1]!.position.set(PLANET_AT.x + Math.cos(a + 2.6) * 3.6, PLANET_AT.y - 0.9 + Math.sin(a) * 0.4, PLANET_AT.z + Math.sin(a + 2.6) * 1.8 + 1.4);
      }
      for (const m of moons) m.rotation.y += dt * 0.6;
      matrix.quaternion.copy(cam.quaternion);
      applyJaw();
    });

    // the slab he turns into Galvatron: P1's front-row slab nearest the pedestal (any slab, failing that)
    const galv = adrift.filter((a) => a.p0.x < 0).sort((x, y) => (y.p0.z - x.p0.z) * 4 + (y.p0.x - x.p0.x))[0] ?? adrift[0];
    const eyeWorld = (p: readonly [number, number], out: THREE.Vector3) =>
      out.set(FIG_AT.x + (p[0] - 0.5) * FIG_H * (IMG_W / IMG_H), FIG_AT.y + (0.5 - p[1]) * FIG_H, FIG_AT.z + 0.08);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.66, key: 0.08, duration: 0.3 });
    c.caption(0.14, { speaker: 'Unicron', line: 'Io sono Unicron. Divoro i mondi.', cps: 30, hold: 0.4 });

    // S1 — THE PLANET: looking up at it; the mandible opens, the moons are dragged in
    const pT: [number, number, number] = [PLANET_AT.x, PLANET_AT.y - 0.6, PLANET_AT.z + 1.0];
    c.shot(0, orbit({ target: pT, yaw: -10, pitch: -12, dist: 11.5, fov: 50 }), {
      to: orbit({ target: pT, yaw: -4, pitch: -10, dist: 10.2, fov: 48 }),
      hold: T_MAW_CUT,
      roll: 0.05,
      rollTo: 0.0,
    });
    tl.set([planet.mesh, ring, maw, jawUp, jawDn, ...moons], { visible: true }, T_PLANET);
    tl.fromTo([planet.amp, ringAmp], { value: 0 }, { value: 1, duration: 0.25, immediateRender: false }, T_PLANET);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_rumble', { volume: 0.6, rate: 0.55 });
      fx.light([PLANET_AT.x - 3, PLANET_AT.y + 3, PLANET_AT.z + 5], { color: '#FFE2C8', intensity: 8, distance: 14, duration: 1.3, attack: 0.3 });
      fx.burst({ count: 80, at: [PLANET_AT.x, PLANET_AT.y, PLANET_AT.z - 2], spread: [11, 5, 0.5], velocity: { speed: [0, 0.02] }, life: [1.0, 1.2], size: [0.03, 0.07], endScale: 1, color: ['#FFFFFF', '#FFE9C8', '#CFD8FF'], shape: 'star', intensity: 2 });
    }, [], T_PLANET);
    tl.to(jaw, { open: 1, duration: 0.3, ease: 'power2.out' }, T_JAW_OPEN);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 0.55 });
      fx.light(MAW_AT, { color: ORANGE, intensity: 10, distance: 8, duration: 0.8, attack: 0.2 });
    }, [], T_JAW_OPEN);
    // the moons are pulled out of orbit, into the maw
    tl.call(() => {
      moonsFree = false;
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.6 });
      moons.forEach((m, i) => {
        fx.tween(m.position, { x: MAW_AT.x + (i ? 0.25 : -0.2), y: MAW_AT.y + (i ? -0.05 : 0.08), z: MAW_AT.z + 0.1, duration: T_CHOMP - T_PULL - 0.04 + i * 0.03, ease: 'power2.in' });
        fx.tween(m.scale, { x: 0.55, y: 0.55, z: 0.55, duration: T_CHOMP - T_PULL, ease: 'power2.in' });
        fx.stream({ rate: 90, duration: T_CHOMP - T_PULL, count: 0, at: m.position, spread: m.geometry.boundingSphere?.radius ?? 0.3, velocity: { speed: [0, 0.2] }, life: [0.25, 0.4], size: [0.03, 0.07], color: ['#8C8C94', '#C4C2BE'], shape: 'shard', spin: [-6, 6], blend: 'alpha', intensity: 1 });
      });
    }, [], T_PULL);

    // S2 — THE MAW: close; the jaws slam shut on the moons
    const mT: [number, number, number] = [MAW_AT.x, MAW_AT.y, MAW_AT.z];
    c.shot(T_MAW_CUT, orbit({ target: mT, yaw: 12, pitch: 4, dist: 5.2, fov: 44 }), {
      to: orbit({ target: mT, yaw: 6, pitch: 2, dist: 4.3, fov: 44 }),
      hold: T_TRANSFORM_CUT - T_MAW_CUT,
      roll: -0.06,
      rollTo: 0.02,
    });
    tl.to(jaw, { open: 0, duration: 0.06, ease: 'power4.in' }, T_CHOMP - 0.06);
    tl.set(moons, { visible: false }, T_CHOMP);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.7, rate: 0.5 });
      fx.sfx('clash_hit', { volume: 0.6, rate: 0.55 });
      fx.sfx('mythic_explosion', { volume: 0.35, rate: 0.6, delay: 0.05 });
      fx.flash(ORANGE_HOT, 0.25, 0.14);
      fx.shake(0.5);
      fx.hitStop(0.06, 0.05);
      fx.light(MAW_AT, { color: ORANGE_HOT, intensity: 24, distance: 9, duration: 0.5 });
      fx.burst({ count: 70, at: MAW_AT, spread: [1.0, 0.1, 0.1], velocity: { dir: [0, 0, 1], cone: 1.0, speed: [2, 5] }, life: [0.5, 0.9], size: [0.05, 0.12], color: ['#8C8C94', '#C4C2BE', '#5A5A62'], shape: 'shard', spin: [-10, 10], gravity: 3, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 90, at: MAW_AT, spread: [1.0, 0.1, 0.1], velocity: { dir: [0, 0, 1], cone: 1.1, speed: [2, 6] }, life: [0.3, 0.5], size: [0.02, 0.05], color: [ORANGE, ORANGE_HOT, MOLTEN], shape: 'spark', stretch: 0.05, intensity: 3.2 });
    }, [], T_CHOMP);
    c.stamp(T_CHOMP + 0.01, { text: 'CRUNCH', font: 'archivo', x: 0.7, y: 0.3, size: 0.13, rotate: 8, color: ORANGE_HOT, enter: 'slam', hold: 0.26, out: 0.08 });
    // the armour's seams light up all over the planet
    tl.to(planet.seams, { value: 1, duration: 0.3, ease: 'power2.in' }, T_SEAMS);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.4, rate: 0.6 });
      fx.haze('#3A2010', 0.5, 0.6);
    }, [], T_SEAMS);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — TRANSFORMATION: wide and low; the planet bursts into plates, the robot unfolds out of it
    c.shot(T_TRANSFORM_CUT, orbit({ target: [0.3, 4.2, -4.5], yaw: 6, pitch: -9, dist: 10.8, fov: 52 }), {
      to: orbit({ target: [0.3, 4.0, -4.5], yaw: 0, pitch: -6, dist: 9.4, fov: 50 }),
      hold: T_ARMY_CUT - T_TRANSFORM_CUT,
      roll: 0.04,
      rollTo: -0.01,
    });
    // the transformation clanks: chk · chk · chk · chk · CHUNK
    const clanks = [0, 0.08, 0.16, 0.24, 0.34];
    clanks.forEach((dt, i) => {
      tl.call(() => {
        fx.sfx('vfx_mech', { volume: 0.4 + i * 0.08, rate: 1.5 - i * 0.12, duration: i === 4 ? 0.5 : 0.12 });
        if (i === 4) fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.7 });
        fx.shake(0.12 + i * 0.05);
        for (const a of adrift) fx.jolt(a.g, { height: 0.03 + i * 0.01, tilt: 0.04, duration: 0.2, delay: Math.random() * 0.04 });
      }, [], T_BURST + dt);
    });
    tl.to(planet.mesh.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.06, ease: 'power2.out' }, T_BURST);
    tl.set([planet.mesh, ring, maw, jawUp, jawDn], { visible: false }, T_BURST + 0.08);
    tl.call(() => {
      fx.light([PLANET_AT.x, PLANET_AT.y, PLANET_AT.z + 3], { color: ORANGE, intensity: 5, distance: 8, duration: 0.5 });
      fx.shockwave(PLANET_AT, { color: ORANGE_HOT, radius: 8, duration: 0.6, facing: 'camera', intensity: 1.5, thickness: 0.03 });
      // armour plates flung out from the planet, and the ring snapping into orange pieces
      fx.burst({ count: 120, at: PLANET_AT, spread: PLANET_R * 0.85, velocity: { radial: [2.5, 6] }, life: [0.9, 1.3], size: [0.16, 0.42], endScale: 0.8, color: ['#2A2A30', '#4A4A54', '#1C1C22', STEEL], shape: 'shard', spin: [-6, 6], drag: 1.1, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 60, at: PLANET_AT, ring: { radius: [PLANET_R * 1.4, PLANET_R * 1.5], axis: 'y' }, velocity: { radial: [2, 4.5] }, life: [0.9, 1.2], size: [0.14, 0.3], color: ['#B8580A', ORANGE], shape: 'shard', spin: [-8, 8], drag: 1.2, blend: 'alpha', intensity: 1.1 });
      fx.burst({ count: 200, at: PLANET_AT, spread: PLANET_R * 0.6, velocity: { radial: [3, 8] }, life: [0.4, 0.7], size: [0.03, 0.06], color: [ORANGE, ORANGE_HOT, MOLTEN], shape: 'spark', stretch: 0.06, drag: 1.4, intensity: 3.2 });
    }, [], T_BURST + 0.08);
    tl.set(figure.mesh, { visible: true }, T_BURST + 0.1);
    tl.fromTo(figure.reveal, { value: 0 }, { value: 1, duration: 0.42, ease: 'power2.out', immediateRender: false }, T_BURST + 0.1);
    tl.fromTo(figure.mesh.scale, { x: 0.8, y: 0.8, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.6, ease: 'power3.out', immediateRender: false }, T_BURST + 0.1);
    c.stamp(T_BURST + 0.14, { text: 'TRASFORMAZIONE', font: 'mono', x: 0.5, y: 0.8, size: 0.038, color: ORANGE_HOT, enter: 'wipe', hold: 0.3, out: 0.1, letterSpacing: '0.6em' });
    c.caption(T_BURST + 0.24, { speaker: 'Unicron', line: 'Ti offro un nuovo corpo, ed eserciti da comandare.', cps: 38, hold: 0.36 });
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'right',
      y: 0.32,
      height: 0.24,
      window: 0.4,
      windowX: 0.44,
      look: 'color',
      label: 'UNICRON',
      labelFont: 'archivo',
      sublabel: 'il portatore del caos',
      colorA: '#2A1404',
      colorB: ORANGE_HOT,
      in: 0.1,
      hold: 0.26,
      out: 0.08,
      seed: 21,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '34px',
          height: '16px',
          marginLeft: '-17px',
          marginTop: '-8px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, #FFFFFF 0%, rgba(255,90,40,0.95) 30%, rgba(255,60,20,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.2, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(g, { opacity: 0.6, scale: 1, duration: 0.14 }, T_CUTIN + 0.2);
    }
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.35, rate: 0.7 }), [], T_CUTIN + 0.12);

    // S4 — GALVATRON · CHAOS: across P1's row; his eyes re-forge a slab, then he inhales the table
    c.shot(T_ARMY_CUT, SHOT.overTable(-1, { target: [0, 1.9, -1.6], yaw: -48, pitch: 6, dist: 9.0, fov: 46 }), {
      to: SHOT.overTable(-1, { target: [0, 2.0, -1.6], yaw: -42, pitch: 5, dist: 8.2, fov: 46 }),
      hold: T_MATRIX_CUT - T_ARMY_CUT,
      roll: -0.04,
      rollTo: 0.02,
    });
    const eL = eyeWorld(IMG_EYE_L, new THREE.Vector3());
    const eR = eyeWorld(IMG_EYE_R, new THREE.Vector3());
    const gTarget = galv ? galv.p0.clone().setY(galv.p0.y + 0.9) : new THREE.Vector3(-3.2, 1.0, 1.1);
    if (galv) {
      tl.to(galv.g.position, { y: galv.p0.y + 0.9, duration: 0.28, ease: 'power2.out' }, T_GALVATRON + 0.04);
      tl.to(galv.g.rotation, { x: galv.r0.x + Math.PI / 2, y: galv.r0.y + Math.PI * 2, duration: 0.5, ease: 'power2.inOut' }, T_GALVATRON + 0.04);
      tl.to(galv.g.position, { x: galv.p0.x, y: galv.p0.y, z: galv.p0.z, duration: 0.3, ease: 'bounce.out' }, T_MATRIX_CUT - 0.36);
      tl.to(galv.g.rotation, { x: galv.r0.x, y: galv.r0.y + Math.PI * 2, z: galv.r0.z, duration: 0.3, ease: 'power2.out' }, T_MATRIX_CUT - 0.36);
      tl.set(galv.g.rotation, { x: galv.r0.x, y: galv.r0.y, z: galv.r0.z }, T_MATRIX_CUT - 0.04);
    }
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.45, rate: 0.7 });
      fx.sfx('vfx_lightning', { volume: 0.35, rate: 0.8 });
      fx.beam(eL, gTarget, { color: VIOLET, width: 0.07, duration: 0.42, intensity: 4, attack: 0.05 });
      fx.beam(eR, gTarget, { color: VIOLET, width: 0.07, duration: 0.42, intensity: 4, attack: 0.05 });
      fx.light(gTarget, { color: VIOLET, intensity: 18, distance: 5, duration: 0.6 });
      fx.sphere(gTarget, { mode: 'shell', radius: 1.0, color: VIOLET_HOT, intensity: 2.4, duration: 0.5 });
      for (let i = 0; i < 3; i++) fx.bolt(gTarget, [gTarget.x + (Math.random() - 0.5) * 1.6, gTarget.y + (Math.random() - 0.2) * 1.2, gTarget.z + (Math.random() - 0.5) * 1.2], { color: VIOLET_HOT, jitter: 0.2, branches: 1, width: 0.015, duration: 0.25, intensity: 5, delay: 0.1 + i * 0.08 });
      fx.burst({ count: 60, at: gTarget, spread: 0.4, velocity: { radial: [0.5, 2] }, life: [0.4, 0.7], size: [0.02, 0.04], color: [VIOLET, VIOLET_HOT, '#FFFFFF'], shape: 'spark', stretch: 0.04, intensity: 3 });
    }, [], T_GALVATRON);
    c.stamp(T_GALVATRON + 0.12, { text: 'GALVATRON', font: 'archivo', x: 0.3, y: 0.24, size: 0.09, rotate: -6, color: VIOLET_HOT, enter: 'slam', hold: 0.26, out: 0.08 });
    // the Chaos-Bringer inhales: everything on the table leans towards him, debris pours into his mouth
    const mouth = eyeWorld([407 / IMG_W, 290 / IMG_H], new THREE.Vector3());
    c.ramp(T_INHALE + 0.06, 0.32, { in: 0.05, hold: 0.2, out: 0.14 });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.7, rate: 0.5 });
      fx.sfx('mythic_void', { volume: 0.35, rate: 0.6 });
      fx.shock(mouth, { strength: 0.04, duration: 0.6, radius: 1.0 });
      fx.edgeGlow(ORANGE, 0.35, 0.2);
      for (const a of adrift) {
        if (a === galv) continue;
        fx.tween(a.g.rotation, { x: a.r0.x - 0.22, duration: 0.3, ease: 'power2.out' });
        fx.tween(a.g.position, { y: a.p0.y + 0.1, z: a.p0.z - 0.12, duration: 0.3, ease: 'power2.out' });
      }
      fx.stream({ rate: 300, duration: 0.42, count: 0, at: [0, 0.8, 0.4], spread: [7, 0.6, 1.8], velocity: { dir: [mouth.x, mouth.y - 0.8, mouth.z - 0.4], cone: 0.25, speed: [5, 8] }, life: [0.5, 0.7], size: [0.04, 0.1], color: ['#5A5A62', '#8C8C94', '#3A3A40'], shape: 'shard', spin: [-8, 8], blend: 'alpha', intensity: 1 });
      fx.stream({ rate: 220, duration: 0.42, count: 0, at: [0, 0.8, 0.4], spread: [7, 0.6, 1.8], velocity: { dir: [mouth.x, mouth.y - 0.8, mouth.z - 0.4], cone: 0.2, speed: [6, 9] }, life: [0.4, 0.6], size: [0.015, 0.03], color: [ORANGE, ORANGE_HOT], shape: 'spark', stretch: 0.06, intensity: 2.6 });
    }, [], T_INHALE);
    tl.call(() => {
      for (const a of adrift) {
        if (a === galv) continue;
        fx.tween(a.g.rotation, { x: a.r0.x, duration: 0.25, ease: 'bounce.out' });
        fx.tween(a.g.position, { y: a.p0.y, z: a.p0.z, duration: 0.25, ease: 'bounce.out' });
      }
    }, [], T_MATRIX_CUT - 0.12);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S5 — THE MATRIX: close on the pedestal; the blue light… and his jaws close over it
    const xT: [number, number, number] = [MATRIX_AT.x, MATRIX_AT.y, MATRIX_AT.z];
    c.shot(T_MATRIX_CUT, orbit({ target: xT, yaw: -8, pitch: 4, dist: 2.6, fov: 38 }), {
      to: orbit({ target: xT, yaw: -3, pitch: 2, dist: 2.1, fov: 38 }),
      hold: T_HERO_CUT - T_MATRIX_CUT,
      roll: 0.03,
      rollTo: 0,
    });
    tl.to(figure.opacity, { value: 0.35, duration: 0.2 }, T_MATRIX_CUT);
    tl.set(matrix, { visible: true }, T_MATRIX);
    tl.fromTo(matrixMat, { opacity: 0 }, { opacity: 1, duration: 0.14, immediateRender: false }, T_MATRIX);
    tl.fromTo(matrix.scale, { x: 0.6, y: 0.6 }, { x: 1.15, y: 1.15, duration: T_SHUT - T_MATRIX, ease: 'sine.in', immediateRender: false }, T_MATRIX);
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.5, rate: 1.0 });
      fx.sfx('mythic_star', { volume: 0.35, rate: 0.8 });
      fx.light(MATRIX_AT, { color: MATRIX_BLUE, intensity: 18, distance: 5, duration: 0.5, attack: 0.15 });
      fx.sphere(MATRIX_AT, { mode: 'energy', radius: 0.22, color: MATRIX_BLUE, intensity: 2.6, duration: 0.42, grow: 0.25 });
      fx.edgeGlow(MATRIX_BLUE, 0.3, 0.2);
      fx.burst({ count: 40, at: MATRIX_AT, ring: { radius: [0.5, 0.8], axis: 'z' }, velocity: { radial: [0.4, 1], swirl: [1, 2] }, life: [0.4, 0.6], size: [0.012, 0.03], color: [MATRIX_BLUE, MATRIX_HOT], shape: 'dot', intensity: 3 });
    }, [], T_MATRIX);
    c.caption(T_MATRIX + 0.02, { speaker: 'Optimus Prime', line: 'Accendi la nostra ora più buia.', cps: 40, hold: 0.24 });
    const covered = screenJaws(fx, tl, T_JAWS, T_SHUT - T_JAWS, 0.06, 0.16);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.5, rate: 0.5 }), [], T_JAWS);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.7, rate: 0.6 });
      fx.sfx(character.vfx.sfxKey || 'mythic_rumble', { volume: 0.8, rate: 0.8 });
      fx.shake(0.6);
      fx.hitStop(0.06, 0.04);
    }, [], covered);
    c.stamp(covered + 0.005, { text: 'CRUNCH', font: 'archivo', x: 0.5, y: 0.5, size: 0.2, rotate: -4, color: '#1A0E06', enter: 'slam', hold: 0.1, out: 0.06 });
    tl.set(matrix, { visible: false }, covered);

    // S6 — the jaws open on the hero angle: the slab rises out of the pedestal in orange sparks
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.3, pitch: -12, yaw: -10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.6, pitch: -8, yaw: -3, fov: 46 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    tl.to(figure.opacity, { value: 0.7, duration: 0.3 }, T_HERO_CUT);
    reveal(ctx, tl, T_RISE);
    enterFrom(ctx, tl, T_RISE, { offset: [0, -0.9, 0], scale: 0.8, rot: [0, -Math.PI, 0], duration: T_HERO - T_RISE, ease: 'power3.out' });
    c.lightsUp(T_RISE, { ambience: 0.28, exposure: 0.95, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 0.8 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.7, delay: 0.3 });
      fx.key({ color: '#FFE0C0', angle: 0.26, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.4);
      fx.light(core, { color: ORANGE, intensity: 16, duration: 0.6 });
      fx.stream({ rate: 160, duration: 0.4, count: 0, at: [disc.x, disc.y + 0.1, disc.z], ring: { radius: [0.6, 0.9], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1.5, 3.5] }, life: [0.3, 0.5], size: [0.02, 0.04], color: [ORANGE, ORANGE_HOT, MOLTEN], shape: 'spark', stretch: 0.05, gravity: 3, intensity: 3 });
    }, [], T_RISE);
    c.heroFrame(T_HERO, { color: '#FFC890', flareColor: '#FFF0DC', flash: 0.06 });
    tl.call(() => {
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: ORANGE, radius: 3.4, duration: 0.6, facing: 'y', intensity: 2.4 });
    }, [], T_HERO);
    tl.to(figure.opacity, { value: 0, duration: 0.6 }, T_SETTLE - 0.8);
    tl.set(figure.mesh, { visible: false }, T_SETTLE - 0.18);

    // his eyes burn on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        slabPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.26, size: 0.12, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.2, size: 0.05, endScale: 2.2, color: ORANGE, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: ORANGE, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.7 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default planetEater;
