import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash } from '../choreo';
import { canvasTex, spriteMat, solidMat } from '../signatures/kit';
import { cutscene, SHOT, orbit, el, overlayRoot, BAR, OVERLAY_FONTS, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  MANTRA DELL'IRA // SEI BRACCIA — Asura (Asura's Wrath)                ~5.95 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.5 s for the slow-motion barrage and the hit-stops)
 *
 *  Asura's Wrath is an anime you play: episodes with a title card and a «To be continued», a RAGE gauge that
 *  fills until the game flashes BURST at you, and the most absurd scale escalation in gaming — a god the size of
 *  a planet pressing one fingertip on you, and you punching it back. The cutscene is shaped like one episode.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.05  LOW, side, slow push over the pedestal · THE RAGE. The vault goes dark; the episode card slides
 *                in top-left («EPISODIO XI · IRA»). A blood-red Mantra heartbeat pulses out of the pedestal, embers
 *                creep up off the basalt, the table trembles. The RAGE GAUGE (bottom-left, the game's HUD) appears
 *                and starts to fill in jolts with every heartbeat. Caption: «Non perdonerò nessuno!».
 *  S2 1.05–2.00  LOOKING STRAIGHT UP · THE FINGER. Out of the dark above the vault a FINGERTIP as big as a
 *                mountain comes down (Wyzen's planet-sized finger: knuckle creases, a nail, glowing magma seams),
 *                grit raining off it, the rumble growing. The gauge hits MAX, turns gold and the QTE prompt slams
 *                in the middle of the screen: «BURST» inside a shrinking ring.
 *
 *  II · MANIFESTAZIONE
 *  S3 2.00–2.75  WIDE, LOW, frontal · SIX ARMS. Asura towers in the haze behind the pedestal (duotone, blood and
 *                gold) and FOUR MORE ARMS tear out of his back, fanning up towards the sky (sfxKey vfx_aura), the
 *                finger still coming down on top of him. CUT-IN on the white-hot eyes: «阿修羅» — mantra · sei
 *                braccia.
 *  S4 2.75–3.60  WORM'S EYE, dutch · THE BARRAGE. The tip touches — the BURST prompt is "pressed" (it pops and
 *                flashes), SPEED RAMP 0.3×: six fists hammer the fingertip in a machine-gun barrage (impact rings,
 *                sparks, focus lines), the finger is shoved back up, cracks race up its skin, «ZITTO!!!» slammed
 *                on screen. Last punch: the finger SHATTERS into boulders (hit-stop, flash, table quake).
 *
 *  III · HERO FRAME
 *  S5 3.60–4.35  WIDE from P1's side · THE LANDING. A red Mantra pillar erupts from the pedestal, rock rains down,
 *                the slab drops out of the dust like a meteor and slams onto the pedestal (shockwave on the
 *                basalt, every slab of the table jumps).
 *  S6 4.35–5.95  LOW HERO → mythic pose. HERO FRAME + title at 4.55, the Mantra embers drift; at the end the
 *                anime cliffhanger card: «CONTINUA…» with its arrow. settle 5.72 → 5.95.
 *
 *  Source nods: the RAGE gauge → BURST quick-time prompt · Wyzen's planet-sized finger stopped with fists · the
 *  six arms of Asura's Wrath mode · the red Mantra · the episode structure (title card, «continua…») ·
 *  «Non perdonerò nessuno!» and Asura's eternal «ZITTO!».
 */

const MANTRA = '#E0301E';
const BLOOD = '#7A0C08';
const GOLD = '#F5B638';
const HOT = '#FFF1D6';
const EMBER = '#FF6A2A';
const STONE = '#8A6A4C';
const STONE_DARK = '#4A3626';
const MAGMA = '#FF7A1E';

/** Timeline beats (s). */
const T_CARD = 0.1;
const T_FINGER = 1.05;
const T_MAX = 1.66;
const T_BURST = 1.74;
const T_ARMS_CUT = 2.0;
const T_SPROUT = 2.4;
const T_EYES = 2.04;
const T_CONTACT = 2.75;
const T_SHATTER = 3.34;
const T_LAND_CUT = 3.6;
const T_LAND = 3.92;
const T_HERO_CUT = 4.35;
const T_HERO = 4.55;
const T_CONT = 5.06;
const T_SETTLE = 5.72;

/** Portrait calibration (public/assets/portraits/asura.webp, 640 × 768, cut-out): the glowing eyes, the face. */
const FACE_FOCUS: readonly [number, number] = [0.42, 0.165];
const IMG_EYES: readonly (readonly [number, number])[] = [
  [247 / 640, 118 / 768],
  [287 / 640, 118 / 768],
];
/** The same eyes on the slab face (slab-local units). */
const SLAB_EYES: readonly (readonly [number, number])[] = [
  [-0.11, 0.29],
  [-0.07, 0.29],
];

/** The finger: world radius, length, where its tip hangs during the struggle. */
const FINGER_R = 1.15;
/** World scale of the whole finger (a god's fingertip dwarfs six fists). */
const FINGER_S = 2.1;
const FINGER_LEN = 9;
const TIP_X = 0.25;
const TIP_Z = -3.0;

/** The giant Asura behind the pedestal (centre, height) and his shoulders in image fractions. */
const APP_AT: readonly [number, number, number] = [0, 3.55, -3.8];
const APP_H = 5.7;
const SHOULDERS: readonly (readonly [number, number])[] = [
  [0.31, 0.24],
  [0.72, 0.25],
];

type V3 = [number, number, number];

/* ── the RAGE gauge, bottom-left above the letterbox (the game's HUD) ─────────────────────────────── */
interface Gauge {
  box: HTMLDivElement;
  fill: HTMLDivElement;
  label: HTMLDivElement;
  maxTag: HTMLDivElement;
}

function rageGauge(fx: FxScope): Gauge {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '5vw',
      bottom: `calc(${BAR * 100}vh + 3.2vh)`,
      width: '30vw',
      opacity: '0',
      fontFamily: OVERLAY_FONTS.display,
    },
    root,
  );
  const head = el('div', { display: 'flex', alignItems: 'baseline', gap: '0.8vw', marginBottom: '0.6vh' }, box);
  const label = el(
    'div',
    {
      color: '#F6E7D2',
      fontSize: 'clamp(10px, 1.35vw, 19px)',
      letterSpacing: '0.18em',
      fontWeight: '700',
      textShadow: '0 0 8px rgba(224,48,30,0.9), 0 1px 2px #000',
    },
    head,
  );
  label.textContent = 'IRA';
  const maxTag = el(
    'div',
    {
      color: GOLD,
      fontFamily: OVERLAY_FONTS.mono,
      fontSize: 'clamp(8px, 0.95vw, 13px)',
      letterSpacing: '0.2em',
      opacity: '0',
      textShadow: '0 0 10px rgba(245,182,56,0.95)',
    },
    head,
  );
  maxTag.textContent = 'MAX';
  const track = el(
    'div',
    {
      position: 'relative',
      height: '1.5vh',
      minHeight: '7px',
      background: 'rgba(14,6,5,0.72)',
      border: '1px solid rgba(246,231,210,0.45)',
      transform: 'skewX(-18deg)',
      overflow: 'hidden',
      boxShadow: '0 1px 6px rgba(0,0,0,0.8)',
    },
    box,
  );
  const fill = el(
    'div',
    {
      position: 'absolute',
      left: '0',
      top: '0',
      bottom: '0',
      width: '0%',
      background: `linear-gradient(180deg, #FF8A62 0%, ${MANTRA} 45%, ${BLOOD} 100%)`,
      boxShadow: '0 0 10px rgba(255,60,30,0.85)',
    },
    track,
  );
  // segment ticks over the fill
  for (let i = 1; i < 10; i++) {
    el('div', { position: 'absolute', top: '0', bottom: '0', left: `${i * 10}%`, width: '1px', background: 'rgba(10,4,4,0.7)' }, track);
  }
  return { box, fill, label, maxTag };
}

/* ── the BURST quick-time prompt (centre of the screen) ──────────────────────────────────────────── */
function burstPrompt(fx: FxScope): { box: HTMLDivElement; ring: HTMLDivElement; core: HTMLDivElement } {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '50%',
      top: '58%',
      width: '0',
      height: '0',
      opacity: '0',
    },
    root,
  );
  const ring = el(
    'div',
    {
      position: 'absolute',
      left: '-9vh',
      top: '-9vh',
      width: '18vh',
      height: '18vh',
      borderRadius: '50%',
      border: `0.45vh solid ${GOLD}`,
      boxShadow: `0 0 2vh rgba(245,182,56,0.85), inset 0 0 1.2vh rgba(245,182,56,0.6)`,
    },
    box,
  );
  const core = el(
    'div',
    {
      position: 'absolute',
      left: '-15vw',
      top: '-4.2vh',
      width: '30vw',
      textAlign: 'center',
      fontFamily: OVERLAY_FONTS.display,
      fontWeight: '700',
      fontSize: '7.4vh',
      lineHeight: '8.4vh',
      letterSpacing: '0.08em',
      color: '#FFF4E0',
      textShadow: `0 0 1.4vh ${MANTRA}, 0 0 3vh ${MANTRA}, 0 0.3vh 0 ${BLOOD}`,
    },
    box,
  );
  core.textContent = 'BURST';
  return { box, ring, core };
}

/* ── the anime cliffhanger card, bottom-right: «CONTINUA…» + arrow ───────────────────────────────── */
function continuaCard(fx: FxScope): HTMLDivElement {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      right: '4.5vw',
      bottom: `calc(${BAR * 100}vh + 2.6vh)`,
      display: 'flex',
      alignItems: 'center',
      gap: '1vw',
      opacity: '0',
      fontFamily: OVERLAY_FONTS.syne,
      fontWeight: '800',
      fontStyle: 'italic',
      fontSize: 'clamp(14px, 2.6vw, 38px)',
      color: '#F6E7D2',
      letterSpacing: '0.04em',
      textShadow: `0 0 10px rgba(224,48,30,0.9), 0.2vw 0.2vw 0 ${BLOOD}`,
    },
    root,
  );
  const t = el('div', {}, box);
  t.textContent = 'CONTINUA…';
  el(
    'div',
    {
      width: '6vw',
      height: '1.2vh',
      background: `linear-gradient(90deg, rgba(224,48,30,0) 0%, ${MANTRA} 60%, ${GOLD} 100%)`,
      clipPath: 'polygon(0 30%, 78% 30%, 78% 0, 100% 50%, 78% 100%, 78% 70%, 0 70%)',
    },
    box,
  );
  return box;
}

/* ── the episode card, top-left under the letterbox ──────────────────────────────────────────────── */
function episodeCard(fx: FxScope): { box: HTMLDivElement; rule: HTMLDivElement } {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '5vw',
      top: `calc(${BAR * 100}vh + 3vh)`,
      opacity: '0',
      color: '#F6E7D2',
    },
    root,
  );
  const ep = el(
    'div',
    {
      fontFamily: OVERLAY_FONTS.mono,
      fontSize: 'clamp(8px, 1vw, 14px)',
      letterSpacing: '0.32em',
      color: GOLD,
    },
    box,
  );
  ep.textContent = 'EPISODIO XI';
  const rule = el('div', { height: '1px', width: '22vw', background: `linear-gradient(90deg, ${MANTRA}, rgba(224,48,30,0))`, margin: '0.7vh 0', transformOrigin: '0 50%' }, box);
  const name = el(
    'div',
    {
      fontFamily: OVERLAY_FONTS.syne,
      fontWeight: '800',
      fontSize: 'clamp(16px, 3vw, 44px)',
      letterSpacing: '0.02em',
      lineHeight: '1',
      textShadow: `0 0 14px rgba(224,48,30,0.8)`,
    },
    box,
  );
  name.textContent = 'IRA';
  return { box, rule };
}

/** The planet-sized finger: rocky skin with glowing magma seams, knuckle creases, a nail. Tip at local origin. */
function makeFinger(fx: FxScope): { group: THREE.Group; skin: THREE.MeshStandardNodeMaterial; glow: { value: number } } {
  const s = { fx };
  const tex = canvasTex(
    s,
    (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#6E5238');
      g.addColorStop(0.5, '#9A7A58');
      g.addColorStop(1, '#5A4230');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      // stone mottling
      for (let i = 0; i < 260; i++) {
        c.fillStyle = `rgba(${40 + Math.random() * 60},${30 + Math.random() * 40},${20 + Math.random() * 30},${0.15 + Math.random() * 0.25})`;
        c.beginPath();
        c.arc(Math.random() * w, Math.random() * h, 2 + Math.random() * 10, 0, Math.PI * 2);
        c.fill();
      }
      // knuckle creases (horizontal wrinkles)
      c.strokeStyle = 'rgba(30,18,10,0.75)';
      for (const y0 of [0.34, 0.62]) {
        for (let k = 0; k < 5; k++) {
          c.lineWidth = 2 + Math.random() * 2;
          c.beginPath();
          const y = h * (y0 + (k - 2) * 0.018);
          c.moveTo(0, y);
          for (let x = 0; x <= w; x += w / 12) c.lineTo(x, y + (Math.random() - 0.5) * 8);
          c.stroke();
        }
      }
    },
    256,
    2,
  );
  const seams = canvasTex(
    s,
    (c, w, h) => {
      // a faint ember glow over the whole skin (the room is dark), the seams white-hot
      c.fillStyle = '#3A2414';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#FFFFFF';
      c.shadowColor = '#FFFFFF';
      c.shadowBlur = 6;
      for (let k = 0; k < 7; k++) {
        c.lineWidth = 1.5 + Math.random() * 2.5;
        c.beginPath();
        let x = Math.random() * w;
        let y = h;
        c.moveTo(x, y);
        while (y > h * 0.1) {
          y -= 12 + Math.random() * 30;
          x += (Math.random() - 0.5) * 40;
          c.lineTo(x, y);
        }
        c.stroke();
      }
    },
    256,
    2,
  );
  const skin = solidMat(s, '#FFFFFF', { metal: 0.05, rough: 0.92, emissive: MAGMA, emissiveIntensity: 0 });
  skin.map = tex;
  skin.emissiveMap = seams;
  skin.fog = false;
  const glow = { value: 0 };
  fx.onUpdate(() => {
    skin.emissiveIntensity = glow.value;
  });
  const group = fx.add(new THREE.Group());
  const shaft = new THREE.Mesh(new THREE.CapsuleGeometry(FINGER_R, FINGER_LEN, 8, 24), skin);
  shaft.position.y = FINGER_R + FINGER_LEN / 2;
  group.add(shaft);
  // the nail, on the back of the tip (towards the vault's back wall)
  const nailMat = solidMat(s, '#C9B49A', { metal: 0.1, rough: 0.35 });
  const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), nailMat);
  nail.scale.set(FINGER_R * 0.78, FINGER_R * 1.2, FINGER_R * 0.32);
  nail.position.set(0, FINGER_R * 1.25, -FINGER_R * 0.82);
  nail.rotation.x = 0.22;
  group.add(nail);
  group.traverse((o) => (o.frustumCulled = false));
  return { group, skin, glow };
}

/** One extra arm (canvas painted: bronze skin, gold bracer, a clenched fist at the top). Base at the pivot. */
function makeArm(fx: FxScope, tex: THREE.Texture, parent: THREE.Object3D, at: THREE.Vector3, len: number): { pivot: THREE.Group; mesh: THREE.Mesh } {
  const mat = spriteMat({ fx }, tex, { blend: 'alpha' });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.5, len), mat);
  mesh.position.y = len * 0.5;
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  const pivot = fx.add(new THREE.Group(), parent);
  pivot.position.copy(at);
  pivot.add(mesh);
  pivot.scale.setScalar(0.001);
  return { pivot, mesh };
}

function armTexture(fx: FxScope): THREE.Texture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      const cx = w / 2;
      c.save();
      c.shadowColor = 'rgba(245,140,40,0.95)';
      c.shadowBlur = 22;
      // forearm: tapered, slightly bent
      const skin = c.createLinearGradient(cx - 60, 0, cx + 60, 0);
      skin.addColorStop(0, '#5A2E1E');
      skin.addColorStop(0.45, '#B3654A');
      skin.addColorStop(1, '#4A2216');
      c.fillStyle = skin;
      c.beginPath();
      c.moveTo(cx - 44, h);
      c.bezierCurveTo(cx - 62, h * 0.7, cx - 58, h * 0.45, cx - 46, h * 0.3);
      c.lineTo(cx + 46, h * 0.3);
      c.bezierCurveTo(cx + 60, h * 0.5, cx + 56, h * 0.72, cx + 44, h);
      c.closePath();
      c.fill();
      // gold bracer
      const gold = c.createLinearGradient(cx - 56, 0, cx + 56, 0);
      gold.addColorStop(0, '#7A5214');
      gold.addColorStop(0.5, '#FFE08A');
      gold.addColorStop(1, '#8A5E18');
      c.fillStyle = gold;
      c.fillRect(cx - 54, h * 0.3, 108, h * 0.13);
      // the fist: knuckles up
      const fist = c.createRadialGradient(cx - 10, h * 0.14, 6, cx, h * 0.18, 80);
      fist.addColorStop(0, '#D98A66');
      fist.addColorStop(0.6, '#9A4A30');
      fist.addColorStop(1, '#4A2216');
      c.fillStyle = fist;
      c.beginPath();
      c.moveTo(cx - 58, h * 0.31);
      c.lineTo(cx - 64, h * 0.12);
      c.quadraticCurveTo(cx - 60, h * 0.035, cx - 30, h * 0.03);
      c.lineTo(cx + 34, h * 0.03);
      c.quadraticCurveTo(cx + 64, h * 0.04, cx + 64, h * 0.13);
      c.lineTo(cx + 58, h * 0.31);
      c.closePath();
      c.fill();
      c.restore();
      // knuckle ridges and finger creases
      c.strokeStyle = 'rgba(40,14,8,0.85)';
      c.lineWidth = 4;
      for (let i = 1; i < 4; i++) {
        const x = cx - 64 + i * 32;
        c.beginPath();
        c.moveTo(x, h * 0.035);
        c.lineTo(x, h * 0.17);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(cx - 60, h * 0.19);
      c.lineTo(cx + 60, h * 0.19);
      c.stroke();
      // tribal mantra line along the forearm
      c.strokeStyle = 'rgba(255,90,40,0.9)';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(cx - 10, h * 0.95);
      c.bezierCurveTo(cx + 24, h * 0.8, cx - 26, h * 0.62, cx + 6, h * 0.46);
      c.stroke();
    },
    256,
    2,
  );
}

const mantraWrath: CinematicDef = {
  id: 'mantra-wrath',
  title: "MANTRA DELL'IRA // SEI BRACCIA",
  subtitle: 'Asura — Non perdonerò nessuno!',
  owner: 'asura',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const tmp = new THREE.Vector3();

    /* ── build up-front (materials compile during the prelude) ─────────────────────────────────── */
    const gauge = rageGauge(fx);
    const prompt = burstPrompt(fx);
    const card = episodeCard(fx);
    const cont = continuaCard(fx);
    const finger = makeFinger(fx);
    // the finger leans in a little from the back of the vault, as if the hand were somewhere above the ceiling
    finger.group.rotation.set(-0.12, 0, 0.07);
    finger.group.scale.setScalar(FINGER_S);
    // parked far above the ceiling until it comes down (kept visible so its material compiles in the prelude)
    const tipPos = { y: 60 };
    fx.onUpdate(() => {
      finger.group.position.set(TIP_X, tipPos.y, TIP_Z);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.64, key: 0.14, duration: 0.35 });

    // the episode card
    tl.fromTo(card.box, { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_CARD);
    tl.fromTo(card.rule, { scaleX: 0 }, { scaleX: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, T_CARD + 0.05);
    tl.to(card.box, { opacity: 0, x: -10, duration: 0.2, ease: 'power1.in' }, T_FINGER - 0.12);

    c.caption(0.3, { speaker: 'Asura', line: 'Non perdonerò nessuno!', original: '誰一人、許しはしない！', cps: 30, hold: 0.55 });

    // S1 — low, from the side, pushing in on the pedestal: the Mantra heartbeat
    const ped: V3 = [pedestalTop.x, pedestalTop.y + 0.35, pedestalTop.z];
    c.shot(0, orbit({ target: ped, yaw: 38, pitch: 6, dist: 3.6, fov: 40 }), {
      to: orbit({ target: ped, yaw: 28, pitch: 4, dist: 2.7, fov: 38 }),
      hold: T_FINGER,
      roll: 0.04,
      rollTo: 0.01,
    });
    // the rage gauge appears and fills, one jolt per heartbeat
    tl.fromTo(gauge.box, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.18, ease: 'power2.out', immediateRender: false }, 0.18);
    const beats = [0.26, 0.58, 0.86, 1.18, 1.42];
    const fills = [16, 34, 52, 70, 86];
    beats.forEach((bt, i) => {
      tl.to(gauge.fill, { width: `${fills[i]}%`, duration: 0.12, ease: 'power3.out' }, bt);
      tl.call(
        () => {
          fx.pedestalGlow(MANTRA, 4 + i * 1.2, 0.08);
          fx.pedestalGlow(BLOOD, 1.2, 0.3 + 0.02 * i);
          fx.light([pedestalTop.x, pedestalTop.y + 0.3, pedestalTop.z], { color: MANTRA, intensity: 8 + i * 3, distance: 5, duration: 0.28 });
          fx.shockwave([pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z], { color: MANTRA, radius: 1.6 + i * 0.35, duration: 0.4, facing: 'y', intensity: 2, thickness: 0.05 });
          fx.sfx('clash_standoff', { volume: 0.22 + i * 0.04, rate: 0.55 + i * 0.05 });
          fx.burst({
            count: 24,
            at: [pedestalTop.x, pedestalTop.y + 0.05, pedestalTop.z],
            ring: { radius: [0.6, 1.4], axis: 'y' },
            velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.5, 1.4] },
            life: [0.5, 0.9],
            size: [0.02, 0.045],
            color: [EMBER, MANTRA, GOLD],
            gravity: -0.6,
            shape: 'ember',
            intensity: 2.6,
          });
          if (i >= 2) fx.shake(0.06 + i * 0.03);
        },
        [],
        bt,
      );
    });
    tl.call(() => fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.8 }), [], 0.5);
    // the table trembles under the first beats
    c.tableQuake(0.86, { height: 0.04, tilt: 0.04, duration: 0.3, stagger: 0.01 });

    // S2 — looking straight up: the fingertip of a god comes down out of the dark
    c.shot(T_FINGER, orbit({ yaw: -14, pitch: -30, dist: 12.5, fov: 50, target: [TIP_X, 9.8, TIP_Z] }), {
      to: orbit({ yaw: -8, pitch: -28, dist: 11.5, fov: 48, target: [TIP_X, 9.3, TIP_Z] }),
      hold: T_ARMS_CUT - T_FINGER,
      roll: -0.08,
      rollTo: -0.03,
    });
    tl.fromTo(tipPos, { y: 12.5 }, { y: 8.4, duration: T_ARMS_CUT - T_FINGER, ease: 'power1.in', immediateRender: false }, T_FINGER);
    tl.fromTo(finger.glow, { value: 0 }, { value: 1.4, duration: 0.8, ease: 'power1.in', immediateRender: false }, T_FINGER);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.6, rate: 0.62 });
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.45, delay: 0.1 });
      fx.ambience(0.16, 0.4);
      fx.haze(MAGMA, 0.9, 1.2);
      fx.light([TIP_X, 7.4, TIP_Z + 1.2], { color: MAGMA, intensity: 16, distance: 9, duration: 1.1, attack: 0.5 });
      fx.shake(0.18);
      // grit raining off the descending skin
      fx.stream({
        rate: 70,
        duration: 0.9,
        count: 0,
        at: [TIP_X, 9, TIP_Z],
        spread: [1.4, 0.6, 1.2],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [1.5, 3] },
        life: [0.6, 0.9],
        size: [0.04, 0.1],
        color: [STONE, STONE_DARK, '#B39272'],
        gravity: 4,
        shape: 'shard',
        spin: [-8, 8],
        blend: 'alpha',
        intensity: 0.9,
      });
    }, [], T_FINGER);

    // RAGE MAX → the BURST prompt
    tl.to(gauge.fill, { width: '100%', duration: 0.1, ease: 'power3.out' }, T_MAX);
    tl.set(gauge.fill, { background: `linear-gradient(180deg, #FFF1C2 0%, ${GOLD} 45%, #B86B12 100%)` }, T_MAX);
    tl.fromTo(gauge.maxTag, { opacity: 0 }, { opacity: 1, duration: 0.05, repeat: 3, yoyo: true, immediateRender: false }, T_MAX);
    tl.set(gauge.maxTag, { opacity: 1 }, T_MAX + 0.25);
    tl.to(gauge.label, { color: GOLD, duration: 0.06 }, T_MAX);
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.4, rate: 1.15 }), [], T_MAX);
    tl.fromTo(prompt.box, { opacity: 0, scale: 2.2 }, { opacity: 1, scale: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_BURST);
    tl.fromTo(prompt.ring, { scale: 1.9, opacity: 0.2 }, { scale: 0.62, opacity: 1, duration: 0.55, ease: 'none', immediateRender: false }, T_BURST);
    tl.to(prompt.core, { scale: 1.08, duration: 0.09, yoyo: true, repeat: 3, ease: 'sine.inOut' }, T_BURST + 0.12);
    tl.call(() => fx.sfx('ui_click', { volume: 0.5, rate: 0.7 }), [], T_BURST);
    // the prompt hangs on through the next cut (it is waiting for the press)
    tl.to(prompt.box, { opacity: 0, scale: 0.8, duration: 0.12 }, T_ARMS_CUT);
    tl.to(prompt.box, { opacity: 1, scale: 1, duration: 0.08 }, T_CONTACT - 0.12);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — wide, low, frontal: Asura in the haze, four more arms tear out of his back
    c.shot(T_ARMS_CUT, orbit({ target: [0, 4.4, -1.6], yaw: -4, pitch: 2, dist: 9.0, fov: 50 }), {
      to: orbit({ target: [0, 4.6, -1.6], yaw: 3, pitch: 0, dist: 8.2, fov: 50 }),
      hold: T_CONTACT - T_ARMS_CUT,
      roll: 0.03,
      rollTo: -0.02,
    });
    tl.to(tipPos, { y: 7.9, duration: T_CONTACT - T_ARMS_CUT, ease: 'none' }, T_ARMS_CUT);
    const app = c.apparition(T_ARMS_CUT + 0.02, {
      look: 'duotone',
      colorA: '#4A0A06',
      colorB: '#FFD9A0',
      at: [APP_AT[0], APP_AT[1], APP_AT[2]],
      height: APP_H,
      from: 'up',
      in: 0.3,
      hold: 0.95,
      out: 0.3,
      intensity: 1.3,
    });
    // four extra arms, children of the apparition plane (they face the camera with it), behind the body
    const appW = APP_H * (c.portrait.w / Math.max(1, c.portrait.h));
    const armTex = armTexture(fx);
    const arms: { pivot: THREE.Group; mesh: THREE.Mesh; to: number }[] = [];
    SHOULDERS.forEach(([sx, sy], side) => {
      const at = new THREE.Vector3((sx - 0.5) * appW, (0.5 - sy) * APP_H, -0.01);
      const sign = side === 0 ? 1 : -1; // positive z-rotation leans an arm to the left
      for (const [ang, len] of [
        [0.5, 2.9],
        [1.05, 2.6],
      ] as const) {
        const a = makeArm(fx, armTex, app.mesh, at, len);
        arms.push({ ...a, to: sign * ang });
      }
    });
    arms.forEach((a, i) => {
      const t0 = T_SPROUT + (i % 2) * 0.06 + Math.floor(i / 2) * 0.02;
      tl.fromTo(a.pivot.scale, { x: 0.2, y: 0.05, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(1.8)', immediateRender: false }, t0);
      tl.fromTo(a.pivot.rotation, { z: a.to * 0.25 }, { z: a.to, duration: 0.26, ease: 'back.out(2.2)', immediateRender: false }, t0);
      // the punch: every arm jabs up, again and again, during the barrage
      for (let k = 0; k < 5; k++) {
        const tp = T_CONTACT + 0.04 + k * 0.1 + (i % 3) * 0.03;
        tl.to(a.pivot.scale, { y: 1.18, duration: 0.03, ease: 'power3.out' }, tp);
        tl.to(a.pivot.scale, { y: 1, duration: 0.05, ease: 'power2.in' }, tp + 0.03);
      }
      tl.to(a.pivot.scale, { x: 0.001, y: 0.001, duration: 0.2, ease: 'power2.in' }, T_SHATTER + 0.08);
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_aura', { volume: 0.9, rate: 0.9 });
      fx.sfx('clash_hit', { volume: 0.3, rate: 0.6, delay: 0.04 });
      fx.edgeGlow(MANTRA, 0.45, 0.15);
      fx.haze(MANTRA, 1.1, 0.9);
      fx.light([0, 3.6, -3.2], { color: MANTRA, intensity: 18, distance: 10, duration: 0.7 });
      fx.shake(0.22);
      for (const [sx, sy] of SHOULDERS) {
        tmp.set((sx - 0.5) * appW, (0.5 - sy) * APP_H, 0.05).applyMatrix4(app.mesh.matrixWorld);
        fx.burst({
          count: 40,
          at: tmp,
          spread: 0.25,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1.5, 4] },
          life: [0.3, 0.6],
          size: [0.04, 0.09],
          color: [EMBER, GOLD, HOT],
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          intensity: 3,
        });
      }
    }, [], T_SPROUT);
    const eyesBand = c.cutIn(T_EYES, {
      focus: FACE_FOCUS,
      zoom: 0.16,
      from: 'right',
      y: 0.34,
      height: 0.24,
      window: 0.42,
      windowX: 0.6,
      label: '阿修羅',
      labelFont: 'cjk',
      sublabel: 'mantra · sei braccia · ira',
      colorA: '#3A0806',
      colorB: GOLD,
      in: 0.1,
      hold: 0.22,
      out: 0.1,
      seed: 7,
    });
    // the eyes burn white-hot on the art (glows composited on the exact eyes of the portrait)
    {
      const glows = IMG_EYES.map(([ex, ey]) => {
        const p = eyesBand.toWindow(ex, ey);
        const w = eyesBand.geom.imgW * 0.042;
        return el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - w / 2}px`,
            top: `${p.y - w * 0.3}px`,
            width: `${w}px`,
            height: `${w * 0.6}px`,
            borderRadius: '50%',
            background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #FFF1D6 30%, rgba(255,140,60,0.7) 55%, rgba(224,48,30,0) 75%)',
            mixBlendMode: 'screen',
            opacity: '0',
          },
          eyesBand.art,
        );
      });
      tl.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1.3, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_EYES + 0.1);
      tl.to(glows, { scale: 1, duration: 0.2, ease: 'sine.inOut' }, T_EYES + 0.18);
    }
    tl.call(() => fx.sfx('mythic_charge', { volume: 0.35, rate: 1.2 }), [], T_EYES);

    // S4 — worm's eye under the tip: THE BARRAGE
    c.shot(T_CONTACT, orbit({ target: [TIP_X, 6.6, TIP_Z], yaw: 20, pitch: -24, dist: 7.2, fov: 56 }), {
      to: orbit({ target: [TIP_X, 7.0, TIP_Z], yaw: 12, pitch: -27, dist: 6.6, fov: 54 }),
      hold: T_LAND_CUT - T_CONTACT,
      roll: -0.12,
      rollTo: 0.05,
    });
    // BURST pressed: the prompt pops, flashes and is gone
    tl.to(prompt.ring, { scale: 1.6, opacity: 0, duration: 0.14, ease: 'power2.out' }, T_CONTACT);
    tl.to(prompt.core, { scale: 1.5, color: '#FFFFFF', duration: 0.05, ease: 'power3.out' }, T_CONTACT);
    tl.to(prompt.box, { opacity: 0, duration: 0.14, ease: 'power1.in' }, T_CONTACT + 0.06);
    tl.to(gauge.fill, { width: '0%', duration: 0.5, ease: 'power2.in' }, T_CONTACT + 0.05);
    tl.to(gauge.box, { opacity: 0, duration: 0.2 }, T_CONTACT + 0.45);
    c.ramp(T_CONTACT + 0.02, 0.32, { in: 0.04, hold: 0.32, out: 0.16 });
    c.focusLines(T_CONTACT, { color: '#FFE2B8', inner: 0.32, density: 1.2, opacity: 0.55, in: 0.04, hold: 0.42, out: 0.14 });
    c.stamp(T_CONTACT + 0.14, { text: 'ZITTO!!!', font: 'display', x: 0.5, y: 0.44, size: 0.2, rotate: -6, color: '#FFF1D6', enter: 'slam', hold: 0.3, out: 0.12 });
    // the finger is driven back up by the fists, its cracks glowing hotter
    tl.to(tipPos, { y: 7.6, duration: 0.06, ease: 'power2.out' }, T_CONTACT - 0.04);
    tl.to(tipPos, { y: 8.8, duration: T_SHATTER - T_CONTACT, ease: 'power1.in' }, T_CONTACT + 0.04);
    tl.to(finger.glow, { value: 4.5, duration: T_SHATTER - T_CONTACT, ease: 'power2.in' }, T_CONTACT);
    tl.call(() => {
      fx.flash(GOLD, 0.3, 0.16);
      fx.edgeGlow(GOLD, 0.6, 0.08);
      fx.sfx('rarity_rare', { volume: 0.35, rate: 0.8 });
    }, [], T_CONTACT);
    // 14 blows in an accelerating machine-gun rhythm, all over the fingertip
    const N_HITS = 14;
    for (let i = 0; i < N_HITS; i++) {
      const th = T_CONTACT + 0.04 + 0.5 * Math.pow(i / N_HITS, 0.85);
      tl.call(() => {
        const ty = tipPos.y;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * FINGER_R * FINGER_S * 0.7;
        const at: V3 = [TIP_X + Math.cos(a) * r, ty - 0.15 + Math.random() * 0.35, TIP_Z + Math.sin(a) * r * 0.6 + 0.4];
        fx.shockwave(at, { color: i % 3 === 0 ? HOT : GOLD, radius: 1.5 + Math.random() * 0.9, duration: 0.24, facing: 'camera', intensity: 3.6, thickness: 0.1 });
        fx.burst({
          count: 18,
          at,
          spread: 0.08,
          velocity: { dir: [0, -1, 0], cone: 1.3, speed: [2.5, 6] },
          life: [0.15, 0.3],
          size: [0.025, 0.05],
          color: [HOT, GOLD, EMBER],
          drag: 3,
          shape: 'spark',
          stretch: 0.06,
          intensity: 3.4,
        });
        if (i % 2 === 0) fx.burst({ count: 4, at, spread: 0.2, velocity: { dir: [0, -1, 0], cone: 1, speed: [1, 3] }, life: [0.5, 0.8], size: [0.06, 0.12], color: [STONE, STONE_DARK], gravity: 6, shape: 'shard', spin: [-10, 10], blend: 'alpha', intensity: 1 });
        if (i % 3 === 0) fx.light(at, { color: GOLD, intensity: 16, distance: 6, duration: 0.14 });
        fx.sfx(i % 2 ? 'clash_hit' : 'mythic_punch', { volume: 0.22 + (i / N_HITS) * 0.2, rate: 0.9 + Math.random() * 0.35 });
        fx.shake(0.12);
      }, [], th);
    }
    // the cracks race up the finger
    tl.call(() => {
      fx.crack([TIP_X, tipPos.y + 0.05, TIP_Z + 0.3], { color: MAGMA, radius: 1.8, duration: 0.6, intensity: 5, scale: 3 });
      fx.sfx('clash_crack', { volume: 0.5, rate: 0.7 });
    }, [], T_CONTACT + 0.32);

    // last punch: the finger shatters
    tl.call(() => {
      const at: V3 = [TIP_X, tipPos.y + 2.2, TIP_Z];
      finger.group.visible = false;
      tipPos.y = 60;
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.85 });
      fx.sfx('mythic_thunder', { volume: 0.4, rate: 0.8, delay: 0.05 });
      fx.flash(HOT, 0.55, 0.22);
      fx.hitStop(0.09, 0.05);
      fx.shake(0.5);
      fx.fov(6);
      fx.shock(at, { strength: 0.05, duration: 0.6, radius: 1.2 });
      fx.shockwave(at, { color: GOLD, radius: 6.5, duration: 0.5, facing: 'camera', intensity: 3.4, thickness: 0.05 });
      fx.light(at, { color: MAGMA, intensity: 34, distance: 12, duration: 0.6 });
      // boulders: the fingertip breaks into rock, a red-hot core
      fx.burst({
        count: 90,
        at,
        spread: [FINGER_R * FINGER_S, 3, FINGER_R * FINGER_S],
        velocity: { radial: [3, 8], dir: [0, 1, 0], cone: Math.PI, speed: [1, 3] },
        life: [0.8, 1.3],
        size: [0.12, 0.34],
        color: [STONE, STONE_DARK, '#B39272'],
        gravity: 7,
        drag: 0.6,
        shape: 'shard',
        spin: [-9, 9],
        blend: 'alpha',
        intensity: 1.1,
      });
      fx.burst({
        count: 140,
        at,
        spread: [FINGER_R * FINGER_S, 2.5, FINGER_R * FINGER_S],
        velocity: { radial: [3, 9] },
        life: [0.4, 0.8],
        size: [0.03, 0.07],
        color: [MAGMA, GOLD, HOT],
        gravity: 3,
        drag: 1.5,
        shape: 'ember',
        intensity: 3.4,
      });
      fx.burst({
        count: 16,
        at,
        spread: [FINGER_R * FINGER_S, 2.8, FINGER_R * FINGER_S],
        velocity: { radial: [1, 3] },
        life: [0.8, 1.2],
        size: [0.9, 1.6],
        endScale: 2,
        color: ['#5A4A3E', '#3A2E26'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.55,
      });
    }, [], T_SHATTER);
    c.tableQuake(T_SHATTER + 0.02, { height: 0.2, tilt: 0.16, duration: 0.55, stagger: 0.015 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S5 — wide from P1's side: the Mantra pillar, the slab drops like a meteor
    c.shot(T_LAND_CUT, SHOT.overTable(-1, { dist: 7.6, pitch: 11, fov: 40, target: [0, 1.6, -0.6] }), {
      to: SHOT.overTable(-1, { dist: 6.6, pitch: 8, fov: 40, target: [0, 1.5, -0.6] }),
      hold: T_HERO_CUT - T_LAND_CUT,
      roll: 0.05,
      rollTo: 0,
    });
    c.lightsUp(T_LAND_CUT, { ambience: 0.22, exposure: 0.85, key: 0.6, duration: 0.3 });
    tl.call(() => {
      fx.pillar([pedestalTop.x, pedestalTop.y, pedestalTop.z], { color: MANTRA, radius: 0.85, height: 9, duration: 0.7, intensity: 2.2, swirl: 1.4 });
      fx.sfx('mythic_charge', { volume: 0.32, rate: 0.75 });
      fx.key({ color: MANTRA, intensity: 1.4, angle: 0.3, duration: 0.2 });
      // rubble rains down over the table
      fx.stream({
        rate: 90,
        duration: 0.6,
        count: 0,
        at: [0, 6.5, -0.8],
        spread: [5, 0.5, 2.2],
        velocity: { dir: [0, -1, 0], cone: 0.2, speed: [3, 5] },
        life: [0.6, 0.9],
        size: [0.05, 0.14],
        color: [STONE, STONE_DARK, '#B39272'],
        gravity: 9,
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 1,
      });
    }, [], T_LAND_CUT);
    reveal(ctx, tl, T_LAND - 0.22);
    enterFrom(ctx, tl, T_LAND - 0.22, { offset: [0, 4.2, 0], rot: [0.35, 0.6, -0.2], duration: 0.22, ease: 'power3.in', rotEase: 'power2.out' });
    squash(ctx, tl, T_LAND, 0.16, 0.36);
    tl.call(() => {
      const p = pedestalTop;
      fx.sfx('card_place', { volume: 0.7, rate: 0.7 });
      fx.sfx('mythic_punch', { volume: 0.55, rate: 0.75 });
      fx.shockwave([p.x, p.y + 0.02, p.z], { color: MANTRA, radius: 4.5, duration: 0.55, facing: 'y', intensity: 3.4, thickness: 0.05 });
      fx.shockwave([p.x, p.y + 0.03, p.z], { color: GOLD, radius: 7.5, duration: 0.8, facing: 'y', intensity: 1.4, thickness: 0.02, delay: 0.05 });
      fx.crack([p.x, p.y + 0.015, p.z], { color: MANTRA, radius: 1.6, duration: 1.2, intensity: 4 });
      fx.light(core, { color: MANTRA, intensity: 26, duration: 0.5 });
      fx.flash(MANTRA, 0.2, 0.2);
      fx.shake(0.42);
      fx.hitStop(0.06, 0.05);
      fx.burst({
        count: 70,
        at: [p.x, p.y + 0.06, p.z],
        ring: { radius: [0.4, 0.9], axis: 'y' },
        velocity: { radial: [2.5, 6], dir: [0, 1, 0], cone: 0.9, speed: [1, 3] },
        life: [0.4, 0.8],
        size: [0.03, 0.07],
        color: [EMBER, GOLD, HOT],
        gravity: 5,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.burst({
        count: 12,
        at: [p.x, p.y + 0.1, p.z],
        ring: { radius: [0.6, 1.2], axis: 'y' },
        velocity: { radial: [1.5, 3] },
        life: [0.6, 0.9],
        size: [0.45, 0.8],
        endScale: 2.2,
        color: ['#6A5A4E', '#4A3E36'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
    }, [], T_LAND);
    c.tableQuake(T_LAND + 0.02, { height: 0.24, tilt: 0.18, duration: 0.6, stagger: 0.02 });

    // S6 — low hero angle rising to the mythic pose
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -11, yaw: 12, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: 5, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_HERO_CUT, { ambience: 0.3, exposure: 0.98, key: 1.1, duration: 0.3 });
    c.heroFrame(T_HERO, { color: GOLD });
    // the eyes flare white on the slab, Mantra embers keep drifting up around it
    tl.call(() => {
      for (const [x, y] of SLAB_EYES) {
        portraitPoint(ctx, x, y, 0.1, tmp);
        fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.14, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.5, spin: 2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.9 });
      fx.stream({
        rate: 50,
        duration: 1.0,
        count: 0,
        at: [core.x, pedestalTop.y + 0.1, core.z],
        ring: { radius: [0.5, 1.1], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.6, 1.4] },
        life: [0.6, 1.0],
        size: [0.018, 0.04],
        color: [EMBER, MANTRA, GOLD],
        gravity: -0.4,
        shape: 'ember',
        intensity: 2.6,
      });
      ctx.slab.pulse(3.2, 0.6);
    }, [], T_HERO + 0.2);
    // «CONTINUA…» — the episode ends on a cliffhanger
    tl.fromTo(cont, { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.22, ease: 'power3.out', immediateRender: false }, T_CONT);
    tl.call(() => fx.sfx('ui_swap', { volume: 0.35, rate: 0.8 }), [], T_CONT);
    tl.to(cont, { opacity: 0, duration: 0.2, ease: 'power1.in' }, T_SETTLE + 0.02);

    // tidy the finger away for good once it is gone (the scope would anyway)
    tl.call(() => fx.remove(finger.group), [], T_SHATTER + 0.05);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default mantraWrath;
