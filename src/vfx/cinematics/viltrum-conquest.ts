import * as THREE from 'three/webgpu';
import { abs, color, dot, float, fract, length, luminance, mix, mx_noise_float, normalView, positionLocal, screenCoordinate, sin, smoothstep, step, texture, uniform, uv, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, glow, radial } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  CONQUISTA VILTRUMITA // GRAN REGGENTE — Thragg (Invincible)          ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Invincible is a comic: flat colours, hard ink, halftone dots, enormous sound effects — and violence that
 *  happens faster than the eye. Thragg is the coldest thing in it: the Grand Regent, bred to be the perfect
 *  Viltrumite, who speaks of conquest like an accountant.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.98  «VILTRUM»  Low, looking up into the dark: the planet Viltrum hangs over the vault, drawn like a
 *                comic panel (two flat tones, a hard terminator, halftone dots in the shadow, an ink outline). Its
 *                crust splits along red-hot fault lines and it SHATTERS in silence. Thragg, in the bottom bar:
 *                «Viltrum è caduto. La nostra stirpe rinascerà.»
 *  S2 0.98–1.66  «L'IMPERO»  Medium-wide on the back of the vault: two crimson imperial banners drop and unfurl
 *                either side of the pedestal, and the EMBLEM OF THE VILTRUMITE EMPIRE slams onto the back wall —
 *                the same mark he wears on his chest. Then his CAPE sweeps across the lens (red cloth, fur collar)
 *                and wipes to the next shot.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.66–2.50  «IL GRAN REGGENTE»  Wide, low: THRAGG stands in the haze before the emblem — inked comic
 *                apparition (crimson / paper). CUT-IN on the eyes, with the old SCAR catching the light.
 *                «Questo pianeta ora appartiene all'Impero.» — cold, slow, typed letter by letter.
 *  S4 2.50–3.40  «VELOCITÀ»  Down the length of the table: he is suddenly GONE — a crimson streak tears along P1's
 *                back row and back along P2's front row faster than the camera can pan; a SONIC BOOM ring at
 *                every turn, and in his wake the slabs are flung off their wells one after the other (the speed
 *                that breaks bodies — here only slabs). Speed ramp on the crossing. «BOOM».
 *  S5 3.40–4.10  «IL COLPO»  Low on the pedestal: the streak climbs out of frame and comes down like a meteor —
 *                ONE PUNCH into the pedestal (the character's SFX): the frame freezes into a HALFTONE COMIC PANEL
 *                for a heartbeat, «KRAKOOM», a red crater, the whole table jumps.
 *
 *  III · HERO FRAME
 *  S6 4.10–5.90  The slab rises out of the crater dust before the banners and the emblem; low hero angle rising
 *                to the mythic pose; HERO FRAME + title at 4.42; his eyes glint on the slab. settle 5.66 → 5.88.
 *
 *  Source nods: the destroyed planet Viltrum and the bloodline to be reborn · the emblem of the Viltrumite Empire
 *  (from his own chest) · the imperial cape with its fur collar · the scar · «This planet now belongs to the
 *  Empire» · the speed that turns bodies into a red smear (no gore: slabs only) · the comic's halftone and SFX.
 */

const CRIMSON = '#9B1B1B';
const CRIMSON_HOT = '#E8402A';
const EMBER = '#FF6A3A';
const PAPER = '#F2E6D8';
const INK = '#120606';
const STEEL = '#8C8A92';
const FUR = '#7A5E6A';

/** Timeline beats (s). */
const T_PLANET = 0.04;
const T_FAULTS = 0.42;
const T_SHATTER = 0.66;
const T_EMPIRE = 0.98;
const T_EMBLEM = 1.16;
const T_CAPE = 1.48;
const T_REGENT = 1.66;
const T_CUTIN = 1.98;
const T_BLITZ = 2.5;
const T_RUN1 = 2.58;
const T_RUN2 = 2.9;
const T_DIVE_CUT = 3.4;
const T_CLIMB = 3.42;
const T_DIVE = 3.66;
const T_PUNCH = 3.82;
const T_HERO_CUT = 4.1;
const T_RISE = 4.06;
const T_HERO = 4.42;
const T_EYES = 4.98;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/thragg.webp, 640 × 768). */
const IMG_W = 640;
const IMG_H = 768;
const IMG_EYE_L: readonly [number, number] = [347 / IMG_W, 125 / IMG_H];
const IMG_EYE_R: readonly [number, number] = [427 / IMG_W, 126 / IMG_H];
const FACE_FOCUS: readonly [number, number] = [0.6, 0.2];
/** The same eyes on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [(IMG_EYE_L[0] - 0.5) * 0.908, 0.462 - IMG_EYE_L[1] * 1.09];
const EYE_R: readonly [number, number] = [(IMG_EYE_R[0] - 0.5) * 0.908, 0.462 - IMG_EYE_R[1] * 1.09];

const PLANET_AT = new THREE.Vector3(0.6, 6.4, -6.5);
const PLANET_R = 2.0;
const EMBLEM_AT = new THREE.Vector3(0, 4.9, -3.95);
const BANNER_X = 3.3;
const BANNER_TOP = 6.6;
const RUN_Y = 0.85;

type FU = THREE.UniformNode<'float', number>;

/**
 * Viltrum as a comic panel: two flat tones with a hard terminator, a halftone dot screen (screen-space, so the dots
 * stay round and constant) in the half-shadow, a darker continent pattern, and molten fault lines (`fault`).
 */
function makePlanet(fx: FxScope): { group: THREE.Group; amp: FU; fault: FU } {
  const amp = uniform(0);
  const fault = uniform(0);
  const L = vec3(-0.55, 0.62, 0.56).normalize();
  const ndl = dot(normalView, L);
  const lit = smoothstep(0.02, 0.08, ndl);
  const p = positionLocal;
  const land = smoothstep(0.08, 0.16, mx_noise_float(p.mul(2.4)));
  const base = mix(color('#B54A2C'), color('#D98A52'), land);
  const shadow = mix(color('#4A1414'), color('#5E2018'), land);
  // halftone: dot radius grows into the shadow
  const cell = fract(screenCoordinate.xy.div(7.0)).sub(0.5);
  const dotR = smoothstep(0.35, -0.25, ndl).mul(0.5);
  const dots = smoothstep(dotR.add(0.04), dotR.sub(0.04), length(cell)).mul(smoothstep(-0.4, 0.3, ndl));
  const tone = mix(shadow, base, lit).mul(dots.mul(-0.45).add(1.0));
  // fault lines: thin bands of a noise field, glowing as `fault` rises
  const f = mx_noise_float(p.mul(3.1).add(vec3(2.3, 0.7, 1.1)));
  const crack = smoothstep(0.06, 0.0, f.abs()).mul(fault);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false }));
  mat.colorNode = mix(tone, mix(color(EMBER), color('#FFE2B0'), crack), crack.min(1.0)).add(color(EMBER).mul(crack.mul(1.6)));
  mat.opacityNode = amp;
  const group = fx.add(new THREE.Group());
  const ball = new THREE.Mesh(fx.track(new THREE.SphereGeometry(PLANET_R, 64, 40)), mat);
  ball.renderOrder = -4;
  // ink outline (inverted hull)
  const inkMat = fx.track(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(INK), side: THREE.BackSide, transparent: true, fog: false }));
  inkMat.opacityNode = amp;
  const hull = new THREE.Mesh(ball.geometry, inkMat);
  hull.userData.sharedGeometry = true;
  hull.scale.setScalar(1.035);
  hull.renderOrder = -5;
  group.add(hull, ball);
  group.position.copy(PLANET_AT);
  group.visible = false;
  return { group, amp, fault };
}

/**
 * Thragg as a comic figure: the portrait's own flat colours and ink (no duotone — the cartoon is already the look),
 * a halftone screen printed over its shadows, revealed top-down behind a paper-white edge like a panel being
 * inked. The cut-out alpha makes it a silhouette.
 */
function makeComicFigure(fx: FxScope, tex: THREE.Texture, height: number): { mesh: THREE.Mesh; reveal: FU; opacity: FU; bright: FU } {
  const reveal = uniform(0);
  const opacity = uniform(1);
  const bright = uniform(1.55);
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : IMG_W / IMG_H;
  const px = texture(tex, uv());
  const lum = luminance(px.rgb);
  const cell = fract(screenCoordinate.xy.div(6.0)).sub(0.5);
  const dots = smoothstep(0.2, 0.14, length(cell)).mul(smoothstep(0.06, 0.02, lum)).mul(0.35);
  const front = float(1.0).sub(reveal.mul(1.2));
  const vis = smoothstep(front, front.add(0.015), uv().y);
  const edge = smoothstep(0.018, 0.0, abs(uv().y.sub(front))).mul(step(reveal, 0.999));
  const foot = smoothstep(0.0, 0.14, uv().y);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  mat.colorNode = px.rgb.mul(bright).mul(dots.oneMinus()).add(color(PAPER).mul(edge.mul(2.5)));
  mat.opacityNode = px.a.mul(vis.add(edge).min(1.0)).mul(foot).mul(opacity);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(height * aspect, height)), mat));
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reveal, opacity, bright };
}


/** The emblem of the Viltrumite Empire, as Thragg wears it: steel ring, crimson disc, three steel strokes. */
function drawEmblem(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.44;
  radial(c, cx, cy, w * 0.5, [
    [0.75, 'rgba(232,64,42,0.0)'],
    [0.86, 'rgba(232,64,42,0.45)'],
    [1, 'rgba(232,64,42,0)'],
  ]);
  glow(c, 'rgba(255,90,60,0.9)', w * 0.03, () => {
    c.fillStyle = INK;
    c.beginPath();
    c.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
    c.fill();
  });
  c.fillStyle = STEEL;
  c.beginPath();
  c.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = INK;
  c.beginPath();
  c.arc(cx, cy, R * 0.8, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = CRIMSON;
  c.beginPath();
  c.arc(cx, cy, R * 0.76, 0, Math.PI * 2);
  c.fill();
  // three strokes: short left, long slanted centre, short right (inked)
  const stroke = (pts: [number, number][]) => {
    c.beginPath();
    c.moveTo(cx + pts[0]![0] * R, cy + pts[0]![1] * R);
    for (let i = 1; i < pts.length; i++) c.lineTo(cx + pts[i]![0] * R, cy + pts[i]![1] * R);
    c.closePath();
    c.fillStyle = STEEL;
    c.fill();
    c.lineWidth = w * 0.012;
    c.strokeStyle = INK;
    c.stroke();
  };
  stroke([
    [-0.46, -0.32],
    [-0.3, -0.32],
    [-0.3, 0.3],
    [-0.46, 0.3],
  ]);
  stroke([
    [-0.1, -0.62],
    [0.08, -0.62],
    [0.12, 0.56],
    [-0.06, 0.56],
  ]);
  stroke([
    [0.3, -0.1],
    [0.46, -0.1],
    [0.46, 0.46],
    [0.3, 0.46],
  ]);
  // flat comic highlight on the ring
  c.strokeStyle = 'rgba(242,230,216,0.8)';
  c.lineWidth = w * 0.012;
  c.beginPath();
  c.arc(cx, cy, R * 0.88, Math.PI * 1.1, Math.PI * 1.45);
  c.stroke();
}

/** Imperial banner: fur band on top, crimson cloth with the emblem, steel trim, swallow-tailed bottom. */
function drawBanner(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = CRIMSON;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  c.lineTo(w, h);
  c.lineTo(w / 2, h * 0.9);
  c.lineTo(0, h);
  c.closePath();
  c.fill();
  // flat comic shading: a darker fold down one side, hatching on it
  c.fillStyle = '#6A0E0E';
  c.fillRect(w * 0.7, 0, w * 0.3, h * 0.92);
  c.strokeStyle = 'rgba(18,6,6,0.5)';
  c.lineWidth = w * 0.012;
  for (let y = h * 0.1; y < h * 0.9; y += h * 0.03) {
    c.beginPath();
    c.moveTo(w * 0.72, y);
    c.lineTo(w * 0.98, y - h * 0.02);
    c.stroke();
  }
  // steel trim
  c.strokeStyle = STEEL;
  c.lineWidth = w * 0.05;
  c.beginPath();
  c.moveTo(w * 0.06, h * 0.06);
  c.lineTo(w * 0.06, h * 0.95);
  c.moveTo(w * 0.94, h * 0.06);
  c.lineTo(w * 0.94, h * 0.95);
  c.stroke();
  // the emblem
  c.save();
  c.translate(w * 0.1, h * 0.22);
  drawEmblem(c, w * 0.8, w * 0.8);
  c.restore();
  // fur band
  c.fillStyle = FUR;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  for (let i = 0; i <= 10; i++) c.lineTo(w * (1 - i / 10), h * (0.06 + (i % 2) * 0.03));
  c.closePath();
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = w * 0.02;
  c.strokeRect(0, 0, w, h * 0.04);
}

/** Thragg's cape as a wipe: a crimson panel with a halftone shadow and a ragged fur leading edge. */
function capeWipe(fx: FxScope, tl: gsap.core.Timeline, t: number, d: number, hold: number): number {
  const root = overlayRoot(fx);
  const p = el('div', { position: 'absolute', left: '-20vw', top: '-30vh', width: '160vw', height: '160vh', visibility: 'hidden' }, root);
  el(
    'div',
    {
      position: 'absolute',
      inset: '0',
      background: `radial-gradient(circle, rgba(18,6,6,0.55) 30%, rgba(0,0,0,0) 33%) 0 0 / 10px 10px, linear-gradient(100deg, #5E0C0C 0%, ${CRIMSON} 45%, #6A0E0E 100%)`,
    },
    p,
  );
  // the fur collar on the leading edge (left side: the cape sweeps right → left)
  el(
    'div',
    {
      position: 'absolute',
      left: '-7vw',
      top: '0',
      width: '12vw',
      height: '100%',
      background: `linear-gradient(90deg, #4E3A44 0%, ${FUR} 40%, #A88C98 70%, ${FUR} 100%)`,
      clipPath:
        'polygon(30% 0%, 100% 0%, 100% 100%, 30% 100%, 0% 94%, 40% 88%, 5% 81%, 35% 75%, 0% 68%, 45% 62%, 8% 55%, 38% 49%, 0% 42%, 42% 36%, 6% 29%, 36% 23%, 0% 16%, 40% 10%, 4% 4%)',
      borderRight: `3px solid ${INK}`,
    },
    p,
  );
  gsap_set(tl, p, t, d, hold);
  return t + d;
}

function gsap_set(tl: gsap.core.Timeline, p: HTMLDivElement, t: number, d: number, hold: number): void {
  tl.set(p, { visibility: 'visible', x: '170vw', rotation: -8 }, t);
  tl.to(p, { x: '0vw', duration: d, ease: 'power3.in' }, t);
  tl.to(p, { x: '-190vw', duration: d, ease: 'power3.out' }, t + d + hold);
  tl.set(p, { visibility: 'hidden' }, t + d * 2 + hold);
}

const viltrumConquest: CinematicDef = {
  id: 'viltrum-conquest',
  title: 'CONQUISTA VILTRUMITA // GRAN REGGENTE',
  subtitle: "Thragg — Questo pianeta ora appartiene all'Impero.",
  owner: 'thragg',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const cam = fx.camera;

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const planet = makePlanet(fx);

    const emblemTex = canvasTex({ fx }, drawEmblem, 512, 1);
    const emblemMat = spriteMat({ fx }, emblemTex, { blend: 'alpha', opacity: 0 });
    const emblem = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(3.4, 3.4)), emblemMat));
    emblem.position.copy(EMBLEM_AT);
    emblem.renderOrder = -4;
    emblem.frustumCulled = false;
    emblem.visible = false;

    // banners: pivot at the top edge, the cloth waves more towards its free end
    const bannerTex = canvasTex({ fx }, drawBanner, 256, 3.0);
    const bannerGeo = fx.track(new THREE.PlaneGeometry(1.9, 5.7, 1, 20));
    bannerGeo.translate(0, -2.85, 0);
    const banners = [-1, 1].map((s) => {
      const m = spriteMat({ fx }, bannerTex, { blend: 'alpha', opacity: 1 });
      const sway = positionLocal.y.mul(-1 / 5.7);
      m.positionNode = positionLocal.add(vec3(sin(positionLocal.y.mul(1.7).add(fx.vfx.simTime.mul(3.2)).add(s)).mul(0.05).mul(sway), 0, sin(positionLocal.y.mul(2.3).sub(fx.vfx.simTime.mul(4.0)).add(s * 2)).mul(0.16).mul(sway)));
      const b = fx.add(new THREE.Mesh(bannerGeo, m));
      b.userData.sharedGeometry = true;
      b.position.set(s * BANNER_X, BANNER_TOP, -3.75);
      b.renderOrder = -4;
      b.frustumCulled = false;
      b.visible = false;
      return b;
    });

    // the blitz: an invisible runner dragging two ribbons and a hot head
    const runner = fx.add(new THREE.Object3D());
    runner.position.set(-9.5, RUN_Y, -1.0);
    const headTex = canvasTex(
      { fx },
      (cc, w, h) => {
        radial(cc, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(255,245,230,1)'],
          [0.2, 'rgba(255,120,80,0.9)'],
          [0.5, 'rgba(155,27,27,0.4)'],
          [1, 'rgba(0,0,0,0)'],
        ]);
      },
      128,
      1,
    );
    const headMat = spriteMat({ fx }, headTex, { blend: 'add', opacity: 1 });
    const head = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.1, 1.1)), headMat));
    head.renderOrder = 28;
    head.frustumCulled = false;
    head.visible = false;
    fx.onUpdate(() => {
      head.position.copy(runner.position);
      head.quaternion.copy(cam.quaternion);
    });

    // halftone "comic panel" freeze for the punch
    const root = overlayRoot(fx);
    const panelTint = el('div', { position: 'absolute', inset: '0', background: 'rgba(155,27,27,0.42)', mixBlendMode: 'multiply', opacity: '0' }, root);
    const panelDots = el(
      'div',
      { position: 'absolute', inset: '0', background: 'radial-gradient(circle, rgba(18,6,6,0.9) 26%, rgba(0,0,0,0) 29%) 0 0 / 9px 9px', mixBlendMode: 'multiply', opacity: '0' },
      root,
    );
    const panelFrame = el('div', { position: 'absolute', inset: '3vh 2vw', border: `6px solid ${INK}`, boxShadow: `0 0 0 2px ${PAPER}`, opacity: '0' }, root);

    const figure = makeComicFigure(fx, c.portrait.texture, 5.9);
    figure.mesh.position.set(0, 3.05, -3.7);

    const adrift = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone() }));

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.62, key: 0.08, duration: 0.3 });
    c.caption(0.14, { speaker: 'Thragg', line: 'Viltrum è caduto. La nostra stirpe rinascerà.', cps: 40, hold: 0.36 });

    // S1 — VILTRUM: looking up at the planet; it splits along its faults and shatters
    const pT: [number, number, number] = [PLANET_AT.x, PLANET_AT.y - 0.4, PLANET_AT.z];
    c.shot(0, orbit({ target: pT, yaw: 8, pitch: -14, dist: 9.2, fov: 44 }), {
      to: orbit({ target: pT, yaw: 3, pitch: -12, dist: 8.0, fov: 42 }),
      hold: T_EMPIRE,
      roll: -0.05,
      rollTo: 0.01,
    });
    tl.set(planet.group, { visible: true }, T_PLANET);
    tl.fromTo(planet.amp, { value: 0 }, { value: 1, duration: 0.2, immediateRender: false }, T_PLANET);
    tl.fromTo(planet.group.rotation, { y: -0.4 }, { y: 0.1, duration: T_SHATTER - T_PLANET, ease: 'none', immediateRender: false }, T_PLANET);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.6 });
      fx.light([PLANET_AT.x - 2, PLANET_AT.y + 2, PLANET_AT.z + 3], { color: '#FFD8B8', intensity: 6, distance: 9, duration: 0.9, attack: 0.2 });
      fx.burst({ count: 60, at: [PLANET_AT.x, PLANET_AT.y, PLANET_AT.z - 2], spread: [8, 4, 0.5], velocity: { speed: [0, 0.02] }, life: [0.8, 1.0], size: [0.03, 0.07], endScale: 1, color: [PAPER, '#FFFFFF'], shape: 'star', intensity: 2 });
    }, [], T_PLANET);
    tl.to(planet.fault, { value: 1, duration: 0.2, ease: 'power2.in' }, T_FAULTS);
    tl.to(planet.group.scale, { x: 1.03, y: 1.03, z: 1.03, duration: 0.03, yoyo: true, repeat: 5, ease: 'none' }, T_FAULTS + 0.05);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.5, rate: 0.6 });
      fx.light(PLANET_AT, { color: EMBER, intensity: 10, distance: 10, duration: 0.3 });
    }, [], T_FAULTS);
    // the planet dies in silence (one dull boom far away)
    tl.set(planet.group, { visible: false }, T_SHATTER);
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.55 });
      fx.flash(EMBER, 0.24, 0.2);
      fx.shake(0.22);
      fx.shockwave(PLANET_AT, { color: CRIMSON_HOT, radius: 7, duration: 0.7, facing: 'camera', intensity: 2.4, thickness: 0.05 });
      fx.shock(PLANET_AT, { strength: 0.04, duration: 0.5, radius: 1.2 });
      fx.burst({ count: 160, at: PLANET_AT, spread: PLANET_R * 0.8, velocity: { radial: [1.0, 3.8] }, life: [0.9, 1.3], size: [0.14, 0.36], endScale: 0.8, color: ['#B54A2C', '#D98A52', '#4A1414', '#5E2018'], shape: 'shard', spin: [-4, 4], drag: 1.2, blend: 'alpha', intensity: 1.1 });
      fx.burst({ count: 220, at: PLANET_AT, spread: PLANET_R * 0.7, velocity: { radial: [2, 6] }, life: [0.4, 0.8], size: [0.03, 0.07], color: [EMBER, '#FFE2B0', CRIMSON_HOT], shape: 'spark', stretch: 0.06, drag: 1.5, intensity: 3.2 });
      fx.sphere(PLANET_AT, { mode: 'energy', radius: PLANET_R * 1.1, color: EMBER, intensity: 2.4, duration: 0.4, grow: 0.08 });
    }, [], T_SHATTER);
    c.stamp(T_SHATTER + 0.02, { text: 'VILTRUM', font: 'mono', x: 0.5, y: 0.8, size: 0.04, color: PAPER, enter: 'wipe', hold: 0.22, out: 0.08, letterSpacing: '0.8em' });

    // S2 — THE EMPIRE: banners drop either side of the pedestal, the emblem slams onto the back wall
    c.shot(T_EMPIRE, orbit({ target: [0, 3.3, -3.2], yaw: -6, pitch: -2, dist: 9.4, fov: 46 }), {
      to: orbit({ target: [0, 3.4, -3.2], yaw: -1, pitch: -1, dist: 8.6, fov: 46 }),
      hold: T_REGENT - T_EMPIRE,
      roll: 0.02,
      rollTo: 0,
    });
    c.lightsUp(T_EMPIRE, { ambience: 0.12, exposure: 0.8, key: 0.4, duration: 0.3 });
    banners.forEach((b, i) => {
      const t = T_EMPIRE + 0.02 + i * 0.07;
      tl.set(b, { visible: true }, t);
      tl.fromTo(b.scale, { y: 0.02 }, { y: 1, duration: 0.3, ease: 'bounce.out', immediateRender: false }, t);
      tl.call(() => fx.sfx('mythic_wings', { volume: 0.4, rate: 1.1 + i * 0.1, duration: 0.4 }), [], t);
    });
    tl.call(() => {
      fx.haze(CRIMSON, 0.6, 0.5);
      fx.key({ color: '#FFB8A0', intensity: 0.5, duration: 0.3 });
      fx.light([0, 3.6, -2.2], { color: CRIMSON_HOT, intensity: 10, distance: 10, duration: 1.4, attack: 0.3 });
    }, [], T_EMPIRE);
    tl.set(emblem, { visible: true }, T_EMBLEM);
    tl.fromTo(emblemMat, { opacity: 0 }, { opacity: 1, duration: 0.05, immediateRender: false }, T_EMBLEM);
    tl.fromTo(emblem.scale, { x: 2.4, y: 2.4 }, { x: 1, y: 1, duration: 0.14, ease: 'power4.in', immediateRender: false }, T_EMBLEM);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.6, rate: 0.6 });
      fx.sfx('vfx_mech', { volume: 0.4, rate: 0.7 });
      fx.shake(0.3);
      fx.shock(EMBLEM_AT, { strength: 0.03, duration: 0.4, radius: 1.0 });
      fx.burst({ count: 50, at: [EMBLEM_AT.x, EMBLEM_AT.y, EMBLEM_AT.z + 0.2], ring: { radius: [1.5, 1.7], axis: 'z' }, velocity: { radial: [1, 3] }, life: [0.5, 0.8], size: [0.25, 0.5], endScale: 1.6, color: ['#3A2A28', '#5A4440'], shape: 'smoke', blend: 'alpha', intensity: 0.6 });
      for (const a of adrift) fx.jolt(a.g, { height: 0.05, tilt: 0.06, duration: 0.4, delay: Math.random() * 0.08 });
    }, [], T_EMBLEM + 0.14);
    // the cape sweeps across the lens
    const capeCover = capeWipe(fx, tl, T_CAPE, T_REGENT - T_CAPE, 0.04);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.6, rate: 0.6 }), [], T_CAPE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE GRAND REGENT, before the emblem
    c.shot(capeCover, orbit({ target: [0, 4.0, -3.0], yaw: -10, pitch: -16, dist: 7.6, fov: 52 }), {
      to: orbit({ target: [0, 4.2, -3.0], yaw: -4, pitch: -13, dist: 6.6, fov: 50 }),
      hold: T_BLITZ - capeCover,
      roll: -0.03,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    tl.set(figure.mesh, { visible: true }, T_REGENT);
    tl.fromTo(figure.reveal, { value: 0 }, { value: 1, duration: 0.34, ease: 'power2.out', immediateRender: false }, T_REGENT);
    tl.fromTo(figure.mesh.position, { y: 3.05 }, { y: 3.3, duration: T_BLITZ - T_REGENT, ease: 'sine.out', immediateRender: false }, T_REGENT);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_punch', { volume: 0.35, rate: 0.55 });
      fx.sfx('sudden_death', { volume: 0.3, rate: 0.7 });
      fx.light([0, 4.6, -2.6], { color: PAPER, intensity: 8, distance: 9, duration: 1.0, attack: 0.3 });
    }, [], T_REGENT);
    c.caption(T_REGENT + 0.06, { speaker: 'Thragg', line: "Questo pianeta ora appartiene all'Impero.", cps: 34, hold: 0.42 });
    c.focusLines(T_REGENT + 0.1, { color: INK, inner: 0.42, density: 0.9, opacity: 0.55, in: 0.1, hold: 0.5, out: 0.15, blend: 'multiply' });
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.3,
      height: 0.24,
      window: 0.42,
      windowX: 0.58,
      look: 'color',
      label: 'THRAGG',
      labelFont: 'archivo',
      sublabel: "gran reggente dell'impero viltrumita",
      colorA: '#2A0606',
      colorB: CRIMSON_HOT,
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 9,
    });
    {
      // the old scar over his left brow, catching the light; a cold glint in both eyes
      const a = band.toWindow(IMG_EYE_R[0] + 0.012, IMG_EYE_R[1] - 0.06);
      const b = band.toWindow(IMG_EYE_R[0] + 0.05, IMG_EYE_R[1] + 0.07);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const scar = el(
        'div',
        {
          position: 'absolute',
          left: `${a.x}px`,
          top: `${a.y}px`,
          width: `${len}px`,
          height: '5px',
          marginTop: '-2.5px',
          transformOrigin: '0 50%',
          transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`,
          background: 'linear-gradient(90deg, rgba(232,190,170,0) 0%, #E8BEAA 20%, #F6DDD0 50%, #E8BEAA 80%, rgba(232,190,170,0) 100%)',
          borderTop: `1px solid ${INK}`,
          borderBottom: `1px solid ${INK}`,
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(scar, { opacity: 0 }, { opacity: 0.85, duration: 0.08, immediateRender: false }, T_CUTIN + 0.1);
      for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ix, iy);
        const g = el(
          'div',
          {
            position: 'absolute',
            left: `${p.x}px`,
            top: `${p.y}px`,
            width: '30px',
            height: '30px',
            marginLeft: '-15px',
            marginTop: '-15px',
            background: 'radial-gradient(circle, #FFFFFF 0%, rgba(255,230,220,0.8) 18%, rgba(255,255,255,0) 50%)',
            clipPath: 'polygon(50% 0%, 56% 44%, 100% 50%, 56% 56%, 50% 100%, 44% 56%, 0% 50%, 44% 44%)',
            mixBlendMode: 'screen',
            opacity: '0',
          },
          band.art,
        );
        tl.fromTo(g, { opacity: 0, scale: 0.2, rotation: 0 }, { opacity: 1, scale: 1.2, rotation: 45, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.16);
        tl.to(g, { opacity: 0, duration: 0.1 }, T_CUTIN + 0.32);
      }
    }
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.35, rate: 0.75 }), [], T_CUTIN + 0.16);

    // S4 — SPEED: down the length of the table, he is a crimson streak
    c.shot(T_BLITZ, orbit({ target: [0, 0.7, 0.0], yaw: 76, pitch: 9, dist: 10.5, fov: 46 }), {
      to: orbit({ target: [0, 0.7, 0.0], yaw: 82, pitch: 7, dist: 9.6, fov: 46 }),
      hold: T_DIVE_CUT - T_BLITZ,
      roll: 0.06,
      rollTo: -0.02,
    });
    tl.to(figure.opacity, { value: 0, duration: 0.1 }, T_BLITZ);
    tl.set(figure.mesh, { visible: false }, T_BLITZ + 0.12);
    let trailA: ((fade?: number) => void) | null = null;
    let trailB: ((fade?: number) => void) | null = null;
    let dust: (() => void) | null = null;
    tl.set(runner.position, { x: -9.5, y: RUN_Y, z: -0.95 }, T_BLITZ);
    tl.set(head, { visible: true }, T_RUN1);
    tl.call(() => {
      trailA = fx.trail(runner, { color: CRIMSON_HOT, width: 0.34, length: 26, intensity: 3.2 });
      trailB = fx.trail(runner, { color: '#FFE6D8', width: 0.08, length: 18, intensity: 3.6 });
      dust = fx.stream({ rate: 180, count: 0, at: runner.position, spread: [0.2, 0.3, 0.2], velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 1.2] }, life: [0.5, 0.8], size: [0.15, 0.32], endScale: 2, color: ['#5A4A44', '#3A302C'], shape: 'smoke', blend: 'alpha', intensity: 0.55 });
      fx.sfx('card_whoosh', { volume: 0.7, rate: 1.3 });
      fx.sfx(character.vfx.sfxKey || 'mythic_punch', { volume: 0.4, rate: 1.4, duration: 0.2 });
      fx.shockwave([-9.0, RUN_Y, -0.95], { color: PAPER, radius: 1.8, duration: 0.35, facing: 'x', intensity: 2.6, thickness: 0.06 });
    }, [], T_RUN1);
    // pass 1: along P1's back row to the far end of P2's side, then pass 2 back along the front row
    const RUN1_D = 0.26;
    const RUN2_D = 0.26;
    tl.to(runner.position, { x: 9.5, z: -0.95, duration: RUN1_D, ease: 'none' }, T_RUN1);
    tl.to(runner.position, { x: 9.5, z: 1.4, duration: 0.05, ease: 'none' }, T_RUN1 + RUN1_D);
    tl.to(runner.position, { x: -9.5, z: 1.4, duration: RUN2_D, ease: 'none' }, T_RUN2);
    c.ramp(T_RUN1 + 0.08, 0.22, { in: 0.03, hold: 0.12, out: 0.1 });
    // the wake: each slab is flung up as he passes (back row on pass 1, front row on pass 2)
    for (const a of adrift) {
      const back = a.p0.z < 0;
      const t = back ? T_RUN1 + ((a.p0.x + 9.5) / 19) * RUN1_D : T_RUN2 + ((9.5 - a.p0.x) / 19) * RUN2_D;
      tl.call(() => {
        fx.jolt(a.g, { height: 0.5, tilt: 0.7, duration: 0.75 });
        fx.burst({ count: 10, at: a.p0, spread: 0.3, velocity: { dir: [back ? 1 : -1, 0.6, 0], cone: 0.5, speed: [2, 4] }, life: [0.25, 0.4], size: [0.02, 0.04], color: [PAPER, CRIMSON_HOT], shape: 'spark', stretch: 0.05, intensity: 2.6 });
      }, [], t);
    }
    // the turn: a sonic boom
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.7 });
      fx.shockwave([9.0, RUN_Y, 0.2], { color: PAPER, radius: 2.6, duration: 0.4, facing: 'x', intensity: 2.8, thickness: 0.05 });
      fx.shake(0.32);
    }, [], T_RUN2 - 0.02);
    c.stamp(T_RUN2 - 0.02, { text: 'BOOM', font: 'archivo', x: 0.24, y: 0.3, size: 0.17, rotate: -10, color: PAPER, enter: 'slam', hold: 0.24, out: 0.08 });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.6, rate: 1.5 });
      fx.shockwave([-9.0, RUN_Y, 1.4], { color: PAPER, radius: 2.2, duration: 0.35, facing: 'x', intensity: 2.4, thickness: 0.05 });
    }, [], T_RUN2 + RUN2_D - 0.02);

    // S5 — THE PUNCH: low on the pedestal; he climbs out of frame and comes down like a meteor
    c.shot(T_DIVE_CUT, orbit({ target: [0, 1.5, -0.55], yaw: 32, pitch: -5, dist: 6.4, fov: 52 }), {
      to: orbit({ target: [0, 1.4, -0.55], yaw: 26, pitch: -3, dist: 5.6, fov: 50 }),
      hold: T_HERO_CUT - T_DIVE_CUT,
      roll: -0.07,
      rollTo: 0.03,
    });
    tl.set(runner.position, { x: -3.2, y: 1.2, z: 0.6 }, T_CLIMB);
    tl.to(runner.position, { x: -0.6, y: 9, z: -0.4, duration: T_DIVE - T_CLIMB, ease: 'power2.out' }, T_CLIMB);
    tl.to(runner.position, { x: disc.x, y: disc.y + 0.25, z: disc.z, duration: T_PUNCH - T_DIVE, ease: 'power3.in' }, T_DIVE);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.6, rate: 0.8 }), [], T_DIVE);
    tl.set(head, { visible: false }, T_PUNCH);
    tl.call(() => {
      trailA?.(0.2);
      trailB?.(0.15);
      dust?.();
      fx.sfx(character.vfx.sfxKey || 'mythic_punch', { volume: 1 });
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.75, delay: 0.03 });
      fx.flash(PAPER, 0.3, 0.14);
      fx.shake(0.7);
      fx.hitStop(0.1, 0.03);
      fx.fov(6);
      fx.light([disc.x, disc.y + 0.6, disc.z], { color: CRIMSON_HOT, intensity: 30, distance: 9, duration: 0.6 });
      fx.crack([disc.x, disc.y + 0.02, disc.z], { color: CRIMSON_HOT, radius: 1.2, duration: 1.0, intensity: 2.2, scale: 3.6 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: PAPER, radius: 5, duration: 0.6, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.shockwave([disc.x, disc.y + 0.6, disc.z], { color: CRIMSON_HOT, radius: 3, duration: 0.4, facing: 'camera', intensity: 2.6, thickness: 0.06 });
      fx.shock([disc.x, disc.y + 0.4, disc.z], { strength: 0.06, duration: 0.5, radius: 1.2 });
      fx.burst({ count: 120, at: [disc.x, disc.y + 0.2, disc.z], spread: 0.3, velocity: { dir: [0, 1, 0], cone: 1.3, speed: [2, 6] }, life: [0.4, 0.7], size: [0.02, 0.05], color: [PAPER, EMBER, CRIMSON_HOT], shape: 'spark', stretch: 0.05, gravity: 5, intensity: 3.4 });
      fx.burst({ count: 36, at: [disc.x, disc.y + 0.2, disc.z], spread: 0.5, velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.5, 1.5] }, life: [0.9, 1.3], size: [0.35, 0.7], endScale: 2, color: ['#5A4A44', '#3A302C', '#7A6460'], shape: 'smoke', blend: 'alpha', intensity: 0.6 });
    }, [], T_PUNCH);
    c.tableQuake(T_PUNCH + 0.02, { height: 0.22, tilt: 0.16, duration: 0.55, stagger: 0.02 });
    // the frame freezes into a halftone comic panel for a heartbeat
    tl.set([panelTint, panelDots, panelFrame], { opacity: 1 }, T_PUNCH);
    tl.to([panelTint, panelDots, panelFrame], { opacity: 0, duration: 0.16, ease: 'power1.in' }, T_PUNCH + 0.1);
    tl.call(() => fx.post('saturation', 1.4, 0.05), [], T_PUNCH);
    tl.call(() => fx.post('saturation', 1.0, 0.3), [], T_PUNCH + 0.14);
    c.stamp(T_PUNCH + 0.01, { text: 'KRAKOOM', font: 'archivo', x: 0.5, y: 0.34, size: 0.2, rotate: -6, color: CRIMSON_HOT, enter: 'slam', hold: 0.26, out: 0.08 });
    c.stamp(T_PUNCH + 0.01, { text: 'KRAKOOM', font: 'archivo', x: 0.505, y: 0.345, size: 0.2, rotate: -6, color: INK, hollow: true, enter: 'slam', hold: 0.26, out: 0.08 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    reveal(ctx, tl, T_RISE);
    enterFrom(ctx, tl, T_RISE, { offset: [0, -1.0, 0], scale: 0.85, rot: [0.25, 0, 0], duration: T_HERO - T_RISE, ease: 'power3.out' });
    c.lightsUp(T_RISE, { ambience: 0.28, exposure: 0.95, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.4, rate: 0.8 });
      fx.burst({ count: 30, at: [disc.x, disc.y + 0.3, disc.z], spread: 0.6, velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.8] }, life: [0.8, 1.1], size: [0.3, 0.55], endScale: 1.8, color: ['#5A4A44', '#7A6460'], shape: 'smoke', blend: 'alpha', intensity: 0.5 });
      fx.key({ color: '#FFE2D2', angle: 0.26, duration: 0.4 });
      fx.post('edgeGlow', 0, 0.4);
      fx.light(core, { color: CRIMSON_HOT, intensity: 12, duration: 0.6 });
    }, [], T_RISE);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.3, pitch: -12, yaw: 12, fov: 48 }), {
      to: SHOT.hero({ dist: 3.6, pitch: -8, yaw: 4, fov: 46 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#FFC8B0', flareColor: '#FFF0E6', flash: 0.06 });
    tl.call(() => {
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: CRIMSON_HOT, radius: 3.4, duration: 0.6, facing: 'y', intensity: 2.2 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.7 });
    }, [], T_HERO);
    // the banners and the emblem withdraw before the settle
    tl.to(emblemMat, { opacity: 0, duration: 0.5 }, T_SETTLE - 0.7);
    tl.to(banners.map((b) => b.scale), { y: 0.02, duration: 0.35, ease: 'power2.in' }, T_SETTLE - 0.55);
    tl.set([emblem, ...banners], { visible: false }, T_SETTLE - 0.18);

    // a cold glint in his eyes on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.26, size: 0.12, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.2, size: 0.05, endScale: 2.2, color: CRIMSON_HOT, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: CRIMSON_HOT, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.85 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default viltrumConquest;
