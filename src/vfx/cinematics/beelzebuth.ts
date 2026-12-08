import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, OVERLAY_FONTS } from '../cutscene';
import { canvasTex, spriteMat, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  BEELZEBUTH // MEGIDDO — Rimuru Tempest (That Time I Got Reincarnated as a Slime)   ~5.6 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «PURUN»  Low along P1's row: a little blue slime comes bouncing over the table — three hops,
 *                squash and stretch, ぷるん — and plops onto the pedestal. The Great Sage pops a window: «Avviso:
 *                individuo sconosciuto sul tavolo.»
 *  S2 1.00–1.75  «PREDATORE»  Close on the slime: it opens wide and EATS THE LIGHTS OF THE VAULT — every glow in
 *                the room streams into it and the room goes dark; gulp. The caption is the Sage: «Avviso:
 *                Predatore si evolve in Beelzebuth.» 暴食之王 stamped across the frame.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.75–2.60  «FORMA UMANA»  Wide: the slime stretches up into a column of light and Rimuru's human form —
 *                sky-blue hair, golden eyes — towers in the haze. Cut-in on the golden eyes.
 *  S4 2.60–3.06  «LENTI D'ACQUA»  Looking up: two dozen floating water lenses bloom in a dome over the table
 *                under a hard sun. Sage window: «Megiddo: allineamento lenti completato.»
 *  S5 3.06–3.60  «MEGIDDO»  Over P2's row: sunlight focused through the lenses rains down in needle-thin golden
 *                beams, a precise strike after another; speed ramp on the first. 神之怒.
 *
 *  III · HERO FRAME
 *  S6 3.60–5.64  Every lens bends its light onto the pedestal at once: the slab forms in the focus. HERO FRAME +
 *                title at 4.12; the Sage reports «Rapporto: nazione di Tempest al sicuro.»; the little slime
 *                hops back onto the slab's top edge… and pops into bubbles. Settle 5.42 → 5.64.
 *
 *  Source nods: Rimuru as a slime (bouncing, squishy, the ^ ^ face) · the Great Sage / Raphael windows («Avviso»,
 *  告) · Predator → Beelzebuth eating everything · the human form with blue hair and golden eyes · Megiddo
 *  (sunlight through water lenses) · Tempest.
 */

const SKY = '#5CC8FF';
const DEEP = '#0B2A4A';
const GOLD = '#F2C14E';
const SUN = '#FFF1C2';
const ICE = '#E8F7FF';

const T_HOP = 0.06;
const HOP_DUR = 0.27;
const T_SAGE1 = 0.42;
const T_PRED = 1.0;
const T_GULP = 1.58;
const T_HUMAN = 1.75;
const T_CUTIN = 2.16;
const T_LENS = 2.6;
const T_RAIN = 3.06;
const T_FOCUS = 3.6;
const T_LAND = 3.74;
const T_HERO = 4.12;
const T_SAGE3 = 4.28;
const T_SLIME_BACK = 4.6;
const T_POP = 5.14;
const T_SETTLE = 5.42;

/* Rimuru's portrait (rimuru-tempest.webp, 640×768): the golden eyes. */
const EYES_FOCUS: readonly [number, number] = [0.49, 0.55];

const SLIME_R = 0.36;
const N_LENS = 22;

function faceTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      c.strokeStyle = '#123A5A';
      c.lineWidth = w * 0.05;
      c.lineCap = 'round';
      // the ^ ^ eyes
      for (const x of [0.34, 0.66]) {
        c.beginPath();
        c.moveTo(w * (x - 0.08), h * 0.5);
        c.lineTo(w * x, h * 0.38);
        c.lineTo(w * (x + 0.08), h * 0.5);
        c.stroke();
      }
      // a tiny smile
      c.lineWidth = w * 0.035;
      c.beginPath();
      c.arc(w * 0.5, h * 0.6, w * 0.07, 0.15 * Math.PI, 0.85 * Math.PI);
      c.stroke();
    },
    128,
    1,
  );
}

/** A Great Sage / Raphael notice window (DOM, on the cutscene overlay, driven by the timeline). */
function sageWindow(fx: FxScope, tl: gsap.core.Timeline, t: number, o: { head: string; line: string; x: number; y: number; hold: number }): void {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: `${o.x * 100}vw`,
      top: `${o.y * 100}vh`,
      minWidth: '28vw',
      maxWidth: '40vw',
      padding: '1.1vh 1.4vw 1.3vh',
      background: 'linear-gradient(180deg, rgba(10,34,58,0.88), rgba(6,20,36,0.88))',
      border: `1px solid ${SKY}`,
      boxShadow: `0 0 18px rgba(92,200,255,0.45), inset 0 0 12px rgba(92,200,255,0.18)`,
      color: ICE,
      fontFamily: OVERLAY_FONTS.mono,
      opacity: '0',
      transformOrigin: '50% 50%',
    },
    root,
  );
  const head = el('div', { fontSize: '1.7vh', letterSpacing: '0.18em', color: SKY, marginBottom: '0.6vh', whiteSpace: 'nowrap' }, box);
  head.textContent = `《告》 ${o.head}`;
  const line = el('div', { fontSize: '2.3vh', lineHeight: '1.3', whiteSpace: 'nowrap' }, box);
  line.textContent = o.line;
  tl.fromTo(box, { opacity: 0, scaleY: 0.05, scaleX: 1.08 }, { opacity: 1, scaleY: 1, scaleX: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, t);
  tl.fromTo(line, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.26, ease: 'none', immediateRender: false }, t + 0.08);
  tl.to(box, { opacity: 0, scaleY: 0.05, duration: 0.1, ease: 'power2.in' }, t + o.hold);
  tl.call(() => fx.sfx('ui_click', { volume: 0.35, rate: 1.35 }), [], t);
}

const beelzebuth: CinematicDef = {
  id: 'beelzebuth',
  title: 'BEELZEBUTH // MEGIDDO',
  subtitle: 'Rimuru Tempest — Avviso: Predatore si evolve in Beelzebuth.',
  owner: 'rimuru-tempest',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const ped = ctx.pedestalTop;
    const cam = fx.camera;

    /* ── build ─────────────────────────────────────────────────────────────────────────── */
    // THE SLIME: a glossy dome with a soft point on top and the ^ ^ face
    const slimeGeo = new THREE.SphereGeometry(SLIME_R, 40, 24);
    {
      const pos = slimeGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) / SLIME_R;
        const pinch = y > 0 ? 1 - 0.32 * Math.pow(y, 2.2) : 1 + 0.12 * (1 - Math.pow(1 + y, 2));
        if (y < -0.55) y = -0.55 - (y + 0.55) * 0.25; // flat underside
        pos.setX(i, pos.getX(i) * pinch);
        pos.setZ(i, pos.getZ(i) * pinch);
        pos.setY(i, (y + (y > 0 ? 0.14 * Math.pow(y, 3) : 0)) * SLIME_R * 0.82);
      }
      slimeGeo.computeVertexNormals();
    }
    const slimeMat = solidMat({ fx }, '#62CBFF', { metal: 0.05, rough: 0.06, emissive: '#1E78B8', emissiveIntensity: 0.55, opacity: 0.9 });
    const slime = fx.add(new THREE.Group());
    const slimeBody = new THREE.Mesh(slimeGeo, slimeMat);
    slimeBody.position.y = SLIME_R * 0.45;
    slime.add(slimeBody);
    const faceMat = spriteMat({ fx }, faceTexture(fx), { blend: 'alpha', opacity: 1 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SLIME_R * 1.1, SLIME_R * 1.1), faceMat);
    face.position.set(0, -SLIME_R * 0.02, SLIME_R * 1.04);
    face.renderOrder = 15;
    slimeBody.add(face);
    // a glint on the jelly
    const glintMat = spriteMat({ fx }, null, { blend: 'add', color: '#FFFFFF', opacity: 0.7 });
    const glint = new THREE.Mesh(new THREE.CircleGeometry(SLIME_R * 0.12, 16), glintMat);
    glint.position.set(-SLIME_R * 0.36, SLIME_R * 0.38, SLIME_R * 0.6);
    glint.scale.set(1, 0.6, 1);
    glint.renderOrder = 16;
    slimeBody.add(glint);
    slime.visible = false;
    const squish = slimeBody.scale;

    // THE LENSES: water droplets in a dome over the table
    const lensMat = solidMat({ fx }, '#EAFBFF', { metal: 0.3, rough: 0.0, emissive: '#7FD6FF', emissiveIntensity: 0.9, opacity: 0.42 });
    const lenses = fx.track(fx.add(new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 12), lensMat, N_LENS)));
    lenses.frustumCulled = false;
    lenses.visible = false;
    const lensPos: THREE.Vector3[] = [];
    for (let i = 0; i < N_LENS; i++) {
      const u = (i + 0.5) / N_LENS;
      const a = i * 2.39996;
      const rr = Math.sqrt(u) * 6.2;
      lensPos.push(new THREE.Vector3(Math.cos(a) * rr, 4.6 + (1 - u) * 1.2, -0.7 + Math.sin(a) * rr * 0.42));
    }
    const lensState = { s: 0 };
    const mm = new THREE.Matrix4();
    const qi = new THREE.Quaternion();
    const sv = new THREE.Vector3();
    const layoutLenses = () => {
      for (let i = 0; i < N_LENS; i++) {
        const k = THREE.MathUtils.clamp(lensState.s * 1.6 - (i / N_LENS) * 0.6, 0, 1);
        const wob = 1 + Math.sin(tsec * 5 + i) * 0.05;
        const r = 0.22 * k * (1 + (i % 3) * 0.12);
        sv.set(r * wob, r * 0.55 / wob, r * wob);
        mm.compose(lensPos[i]!, qi, sv);
        lenses.setMatrixAt(i, mm);
      }
      lenses.instanceMatrix.needsUpdate = true;
    };

    let tsec = 0;
    const camPos = new THREE.Vector3();
    fx.onUpdate((dt) => {
      tsec += dt;
      if (slime.visible) {
        camPos.setFromMatrixPosition(cam.matrixWorld);
        slime.rotation.y = Math.atan2(camPos.x - slime.position.x, camPos.z - slime.position.z);
      }
      if (lenses.visible) layoutLenses();
    });
    layoutLenses();

    // a hop of the slime from where it is to (x, y, z): arc + squash on landing
    const hop = (t: number, x: number, y: number, z: number, h: number, dur = HOP_DUR, sound = true) => {
      tl.to(slime.position, { x, z, duration: dur, ease: 'none' }, t);
      tl.to(slime.position, { y: `+=${h}`, duration: dur * 0.5, ease: 'power2.out' }, t);
      tl.to(slime.position, { y, duration: dur * 0.5, ease: 'power2.in' }, t + dur * 0.5);
      tl.to(squish, { x: 0.82, y: 1.22, z: 0.82, duration: dur * 0.3, ease: 'power2.out' }, t);
      tl.to(squish, { x: 1, y: 1, z: 1, duration: dur * 0.4, ease: 'sine.inOut' }, t + dur * 0.3);
      tl.to(squish, { x: 1.32, y: 0.66, z: 1.32, duration: 0.06, ease: 'power2.out' }, t + dur);
      tl.to(squish, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'elastic.out(1.2, 0.4)' }, t + dur + 0.06);
      if (sound)
        tl.call(() => {
          fx.sfx('card_place', { volume: 0.22, rate: 1.7 });
          fx.sfx('ui_hover', { volume: 0.35, rate: 0.7 });
          fx.burst({ count: 8, at: [x, y + 0.02, z], ring: { radius: [0.2, 0.32], axis: 'y' }, velocity: { radial: [0.4, 1] }, life: [0.25, 0.4], size: [0.02, 0.04], color: [SKY, ICE], shape: 'dot', intensity: 2 });
        }, [], t + dur);
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.3, exposure: 0.86, key: 0.5, duration: 0.3 });

    // S1 — the slime bounces in along P1's row
    c.shot(0, orbit({ target: [-2.2, 0.45, -0.2], yaw: -18, pitch: 9, dist: 4.4, fov: 42 }), {
      to: orbit({ target: [-0.7, 0.55, -0.45], yaw: -10, pitch: 8, dist: 3.4, fov: 42 }),
      hold: T_PRED,
      ease: 'sine.inOut',
    });
    tl.set(slime.position, { x: -4.9, y: 0.06, z: 0.1 }, 0);
    tl.set(slime, { visible: true }, 0);
    hop(T_HOP, -3.2, 0.06, 0.25, 0.65);
    hop(T_HOP + HOP_DUR + 0.06, -1.5, 0.06, -0.05, 0.75);
    hop(T_HOP + (HOP_DUR + 0.06) * 2, ped.x, ped.y + 0.01, ped.z, 0.9);
    c.stamp(T_HOP + (HOP_DUR + 0.06) * 2 + HOP_DUR, { text: 'ぷるん', font: 'cjk', x: 0.62, y: 0.38, size: 0.12, color: '#BFEFFF', enter: 'pop', hold: 0.2, out: 0.1, rotate: 6 });
    sageWindow(fx, tl, T_SAGE1, { head: 'GRAN SAGGIO', line: 'Avviso: individuo sconosciuto sul tavolo.', x: 0.05, y: 0.17, hold: 0.52 });

    // S2 — Predator: it eats the lights of the vault
    const slimeTop: [number, number, number] = [ped.x, ped.y + 0.35, ped.z];
    c.shot(T_PRED, orbit({ target: slimeTop, yaw: 12, pitch: 8, dist: 2.1, fov: 40 }), {
      to: orbit({ target: slimeTop, yaw: 4, pitch: 5, dist: 1.6, fov: 42 }),
      hold: T_HUMAN - T_PRED,
      roll: 0.04,
      rollTo: -0.03,
    });
    c.caption(T_PRED + 0.04, {
      speaker: 'Gran Saggio',
      line: 'Avviso: Predatore si evolve in Beelzebuth.',
      original: '告。『捕食者』が『暴食之王』へ進化',
      cps: 44,
      hold: 0.7,
    });
    tl.to(squish, { x: 1.7, y: 0.55, z: 1.7, duration: 0.14, ease: 'power2.out' }, T_PRED + 0.08);
    tl.to(face.scale, { x: 1.5, y: 0.6, duration: 0.14, ease: 'power2.out' }, T_PRED + 0.08);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_lightning', { volume: 0.35, rate: 0.7 });
      fx.sfx('mythic_void', { volume: 0.45, rate: 1.3 });
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.1 });
      fx.ambience(0.02, 0.5);
      fx.post('exposure', 0.6, 0.5);
      fx.key({ intensity: 0.05, duration: 0.5 });
      fx.post('chroma', 0.006, 0.3);
      fx.shock(slimeTop, { strength: 0.04, duration: 0.6, radius: 1.0 });
      // every light in the room is sucked in
      fx.stream({
        rate: 320,
        duration: 0.5,
        count: 0,
        at: slimeTop,
        ring: { radius: [1.2, 3.2], axis: 'z' },
        velocity: { radial: [-6, -3.5], swirl: [0.6, 1.6] },
        life: [0.32, 0.5],
        size: [0.015, 0.04],
        endScale: 0.2,
        color: ['#FFE9B0', '#FFD27A', SKY, ICE],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.4,
      });
      fx.stream({
        rate: 90,
        duration: 0.45,
        count: 0,
        at: slimeTop,
        ring: { radius: [1.0, 2.4], axis: 'y' },
        velocity: { radial: [-4, -2.5] },
        life: [0.35, 0.5],
        size: [0.05, 0.1],
        endScale: 0.2,
        color: ['#3A4452', '#5D6674'],
        shape: 'shard',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.9,
      });
      for (const s of ctx.tableSlabs) {
        const dx = s.group.position.x - ped.x;
        fx.jolt(s.group, { height: 0.08, tilt: 0.1, duration: 0.5, delay: Math.abs(dx) * 0.03 });
      }
    }, [], T_PRED + 0.08);
    c.stamp(T_PRED + 0.3, { text: '暴食之王', font: 'cjk', x: 0.5, y: 0.3, size: 0.17, color: '#BFEFFF', enter: 'slam', hold: 0.26, out: 0.12 });
    tl.to(slimeMat, { emissiveIntensity: 2.6, duration: 0.5, ease: 'power2.in' }, T_PRED + 0.1);
    // gulp
    tl.to(squish, { x: 0.75, y: 1.4, z: 0.75, duration: 0.08, ease: 'power3.in' }, T_GULP);
    tl.to(face.scale, { x: 1, y: 1, duration: 0.08 }, T_GULP);
    tl.to(squish, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'elastic.out(1.2, 0.35)' }, T_GULP + 0.08);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.3, rate: 1.3 });
      fx.light(slimeTop, { color: SKY, intensity: 10, distance: 4, duration: 0.4 });
    }, [], T_GULP);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the human form: the slime stretches into a column of light
    c.shot(T_HUMAN, orbit({ target: [0, 2.3, -1.3], yaw: 6, pitch: 3, dist: 7.6, fov: 46 }), {
      to: orbit({ target: [0, 2.4, -1.3], yaw: -2, pitch: 2, dist: 6.6, fov: 46 }),
      hold: T_LENS - T_HUMAN,
      roll: 0.03,
      rollTo: -0.01,
    });
    tl.to(squish, { x: 0.35, y: 4.5, z: 0.35, duration: 0.18, ease: 'power3.in' }, T_HUMAN + 0.02);
    tl.to(slimeMat, { opacity: 0, duration: 0.12 }, T_HUMAN + 0.14);
    tl.to([faceMat, glintMat], { opacity: 0, duration: 0.06 }, T_HUMAN + 0.02);
    tl.set(slime, { visible: false }, T_HUMAN + 0.26);
    tl.call(() => {
      fx.pillar([ped.x, ped.y, ped.z], { color: SKY, radius: 0.5, height: 7, duration: 0.7, intensity: 3.2 });
      fx.sfx('vfx_aura', { volume: 0.5, rate: 1.0 });
      fx.ambience(0.16, 0.4);
      fx.post('exposure', 0.85, 0.4);
      fx.haze(SKY, 0.7, 0.5);
      fx.light([0, 2.8, -2.6], { color: ICE, intensity: 12, distance: 9, duration: 0.9, attack: 0.25 });
    }, [], T_HUMAN + 0.14);
    c.apparition(T_HUMAN + 0.16, {
      look: 'duotone',
      colorA: DEEP,
      colorB: ICE,
      at: [0, 3.05, -3.75],
      height: 5.2,
      from: 'down',
      in: 0.42,
      hold: 1.05,
      out: 0.3,
      rise: 0.3,
      intensity: 1.05,
    });
    c.cutIn(T_CUTIN, {
      focus: EYES_FOCUS,
      zoom: 0.22,
      from: 'left',
      y: 0.7,
      height: 0.22,
      window: 0.48,
      windowX: 0.4,
      colorA: DEEP,
      colorB: GOLD,
      label: 'リムル',
      labelFont: 'cjk',
      sublabel: 'rimuru tempest · signore dei demoni',
      in: 0.1,
      hold: 0.28,
      out: 0.1,
      seed: 21,
    });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.35, rate: 1.15 }), [], T_CUTIN + 0.04);

    // S4 — the lenses bloom over the table under a hard sun
    c.shot(T_LENS, SHOT.sky({ yaw: 10, pitch: -48, dist: 4.0, fov: 62, target: [0, 4.9, -0.8] }), {
      to: SHOT.sky({ yaw: -4, pitch: -52, dist: 3.6, fov: 64, target: [0, 5.0, -0.8] }),
      hold: T_RAIN - T_LENS,
      roll: -0.06,
      rollTo: 0.04,
    });
    tl.set(lenses, { visible: true }, T_LENS);
    tl.fromTo(lensState, { s: 0 }, { s: 1, duration: 0.36, ease: 'power2.out', immediateRender: false }, T_LENS + 0.02);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.32, rate: 1.5 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.2, delay: 0.1 });
      fx.light([0, 7, -1.5], { color: SUN, intensity: 22, distance: 14, duration: 1.0, attack: 0.25 });
      fx.post('exposure', 0.95, 0.3);
      for (let i = 0; i < N_LENS; i += 2) {
        const p = lensPos[i]!;
        fx.burst({ count: 6, at: p, spread: 0.1, velocity: { radial: [0.2, 0.6] }, life: [0.3, 0.5], size: [0.015, 0.03], color: [ICE, SKY], shape: 'dot', intensity: 2.2, delay: (i / N_LENS) * 0.3 });
      }
    }, [], T_LENS + 0.02);
    c.flare(T_LENS + 0.08, [0, 7.6, -1.6], { color: SUN, width: 9, height: 0.8, in: 0.1, out: 0.32, peak: 0.9 });
    sageWindow(fx, tl, T_LENS + 0.02, { head: 'RAPHAEL', line: 'Megiddo: lenti allineate.', x: 0.6, y: 0.2, hold: 0.42 });

    // S5 — MEGIDDO: needle beams of focused sunlight rain on the table
    c.shot(T_RAIN, SHOT.overTable(1, { yaw: 50, pitch: 16, dist: 8.0, fov: 46, target: [0, 1.2, -0.7] }), {
      to: SHOT.overTable(1, { yaw: 42, pitch: 13, dist: 7.0, fov: 46, target: [0, 1.2, -0.7] }),
      hold: T_FOCUS - T_RAIN,
      roll: 0.05,
      rollTo: -0.02,
    });
    c.stamp(T_RAIN + 0.04, { text: '神之怒', font: 'cjk', x: 0.22, y: 0.32, size: 0.15, color: '#FFE7A0', enter: 'slam', hold: 0.18, out: 0.1 });
    c.stamp(T_RAIN + 0.08, { text: 'MEGIDDO', font: 'syne', x: 0.24, y: 0.45, size: 0.06, color: '#FFE7A0', enter: 'wipe', hold: 0.16, out: 0.1, letterSpacing: '0.2em' });
    const strikes: [number, number][] = [
      [-4.6, 0.9], [3.4, -1.6], [-2.1, -2.0], [5.8, 0.6], [-6.4, -1.0], [1.9, 1.5], [-3.3, 1.8], [4.6, 1.9], [-1.4, 1.2], [6.6, -2.0], [-5.4, 2.1], [2.6, -2.3],
    ];
    strikes.forEach(([sx, sz], i) => {
      const t = T_RAIN + 0.03 + i * 0.038;
      tl.call(() => {
        const from = lensPos[(i * 5) % N_LENS]!;
        const at: [number, number, number] = [sx, 0.06, sz];
        fx.beam(from, at, { color: i % 3 ? GOLD : SUN, width: 0.028, duration: 0.22, intensity: 6, attack: 0.02 });
        fx.burst({
          count: 16,
          at,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.5, 4] },
          life: [0.18, 0.34],
          size: [0.012, 0.03],
          color: [SUN, GOLD, '#FFFFFF'],
          gravity: 6,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3.4,
        });
        fx.shockwave([sx, 0.04, sz], { color: GOLD, radius: 0.6, duration: 0.3, facing: 'y', intensity: 2.6 });
        if (i % 3 === 0) fx.sfx('mythic_laser', { volume: 0.32, rate: 1.4 + i * 0.03 });
        if (i === 0) {
          fx.sfx(character.vfx.sfxKey || 'vfx_lightning', { volume: 0.6, rate: 1.2 });
          fx.light([0, 1.2, -0.5], { color: GOLD, intensity: 14, distance: 12, duration: 0.6 });
          fx.shake(0.16);
        }
      }, [], t);
    });
    c.ramp(T_RAIN + 0.05, 0.35, { in: 0.04, hold: 0.16, out: 0.14 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — every lens focuses on the pedestal: the slab forms in the focus
    c.shot(T_FOCUS, SHOT.hero({ dist: 3.9, pitch: -9, yaw: 8, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -6, yaw: 3, fov: 44 }),
      hold: T_HERO - T_FOCUS + 0.12,
      roll: 0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.2, SHOT.mythic(), T_SETTLE - T_HERO - 0.18, 'power2.inOut');
    tl.call(() => {
      for (let i = 0; i < N_LENS; i += 3) {
        fx.beam(lensPos[i]!, [core.x, core.y + 0.2, core.z], { color: i % 2 ? GOLD : SUN, width: 0.022, duration: 0.3, intensity: 5, attack: 0.03, delay: i * 0.004 });
      }
      fx.sphere(core, { mode: 'energy', radius: 0.55, color: SUN, intensity: 5, duration: 0.3, grow: 0.08 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 1.5 });
    }, [], T_FOCUS);
    tl.to(lensState, { s: 0, duration: 0.3, ease: 'power2.in' }, T_FOCUS + 0.16);
    tl.set(lenses, { visible: false }, T_FOCUS + 0.48);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { scale: 0.3, rot: [0, Math.PI, 0], duration: 0.46, ease: 'back.out(1.6)', rotEase: 'expo.out' });
    c.lightsUp(T_LAND, { ambience: 0.26, exposure: 0.9, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.45, rate: 0.95 });
      fx.flash(SUN, 0.08, 0.25);
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: SKY, radius: 3.0, duration: 0.6, facing: 'y', intensity: 2.8 });
      fx.light(core, { color: SKY, intensity: 14, duration: 0.45 });
      fx.post('chroma', 0, 0.3);
      fx.haze(DEEP, 0.7, 0.4);
      ctx.slab.pulse(2.4, 0.6);
    }, [], T_LAND + 0.1);
    c.heroFrame(T_HERO, { color: SKY, flash: 0.08, flareColor: '#DFF4FF' });
    sageWindow(fx, tl, T_SAGE3, { head: 'RAPHAEL', line: 'Rapporto: nazione di Tempest al sicuro.', x: 0.04, y: 0.62, hold: 0.62 });

    // the little slime comes back… sits on the slab… pops into bubbles
    const topY = core.y + 0.8 + 0.02;
    tl.set(slimeMat, { opacity: 0.9, emissiveIntensity: 0.55 }, T_SLIME_BACK - 0.01);
    tl.set([faceMat, glintMat], { opacity: 1 }, T_SLIME_BACK - 0.01);
    tl.set(face.scale, { x: 1, y: 1 }, T_SLIME_BACK - 0.01);
    tl.set(squish, { x: 1, y: 1, z: 1 }, T_SLIME_BACK - 0.01);
    tl.set(slime.scale, { x: 0.5, y: 0.5, z: 0.5 }, T_SLIME_BACK - 0.01);
    tl.set(slime.position, { x: core.x + 0.9, y: core.y - 0.2, z: core.z + 0.25 }, T_SLIME_BACK - 0.01);
    tl.set(slime, { visible: true }, T_SLIME_BACK);
    hop(T_SLIME_BACK, core.x + 0.18, topY, core.z, 0.55, 0.3);
    tl.call(() => {
      fx.burst({
        count: 34,
        at: [core.x + 0.18, topY + 0.12, core.z],
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [0.5, 1.6] },
        life: [0.35, 0.6],
        size: [0.02, 0.05],
        color: [SKY, ICE, '#FFFFFF'],
        gravity: -0.6,
        shape: 'ring',
        intensity: 2,
      });
      fx.sfx('ui_swap', { volume: 0.35, rate: 1.5 });
    }, [], T_POP);
    tl.to(slime.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.1, ease: 'back.in(2)' }, T_POP - 0.04);
    tl.set(slime, { visible: false }, T_POP + 0.07);
    c.stamp(T_POP, { text: 'ぽん', font: 'cjk', x: 0.6, y: 0.24, size: 0.08, color: '#BFEFFF', enter: 'pop', hold: 0.16, out: 0.1 });

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default beelzebuth;
