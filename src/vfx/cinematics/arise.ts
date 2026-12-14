import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, OVERLAY_FONTS, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  ARISE // MONARCA DELLE OMBRE — Sung Jin-Woo (Solo Leveling)            ~5.8 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.96  «IL SISTEMA»  Dark vault, low over the table. The blue System windows open in the air:
 *                [MISSIONE GIORNALIERA] «Preparazione per diventare forti» — 100/100 · 10 km — COMPLETATA; then a
 *                status window whose RANK flips E → D → C → B → A → S → ??? and lands on «MONARCA DELLE OMBRE»,
 *                a tick per rank.
 *  S2 0.96–1.70  «GLI OCCHI»  Crane, looking down: violet-rimmed pools of shadow spread across the basalt from
 *                the pedestal, one under every slab row. Cut-in on his glowing violet eye. Caption: «Alzatevi.»
 *                (일어나라).
 *
 *  II · MANIFESTAZIONE
 *  S3 1.70–2.66  «ARISE»  Low and wide over the table: ARISE slammed on the screen and the SHADOW ARMY rises
 *                out of the basalt — rank after rank of black soldiers with burning violet eyes, and in front,
 *                named, IGRIS (red plume, longsword), BERU (the ant king's wings) and TUSK (the orc shaman).
 *  S4 2.66–3.30  «IL MONARCA»  Behind the army, Jin-Woo himself towers in the haze (duotone violet / black);
 *                the army raises its weapons, every slab on the table jumps with the roar.
 *  S5 3.30–3.86  «I PUGNALI»  Profile, close: his twin daggers cross the frame in an X with violet trails;
 *                speed ramp on the cross.
 *
 *  III · HERO FRAME
 *  S6 3.86–5.80  The army sinks back into the shadow and the shadow pours into the pedestal; the slab rises out
 *                of the pool. HERO FRAME + title at 4.4. System window: «[ALLARME] Il Monarca delle Ombre si è
 *                unito al tavolo.» His eye glints violet on the slab. Settle 5.58 → 5.80.
 *
 *  Source nods: the blue System windows ([MISSIONE] / [ALLARME], the daily quest) · from E-rank to Shadow
 *  Monarch · the glowing violet eyes · «ARISE» / «일어나라» · the shadow army (Igris, Beru, Tusk) rising from the
 *  ground · the twin daggers.
 */

const VIOLET = '#5B3BFF';
const VIOLET_HOT = '#B9A6FF';
const ABYSS = '#0D0B1A';
const SYS_BLUE = '#6FB4FF';
const SYS_TEXT = '#E4F1FF';
const IGRIS_RED = '#C0182E';

const T_QUEST = 0.08;
const T_RANK = 0.42;
const T_POOLS = 0.96;
const T_EYE_CUT = 1.12;
const T_ARISE = 1.7;
const T_MONARCH = 2.66;
const T_ROAR = 2.9;
const T_DAGGERS = 3.3;
const T_CROSS = 3.48;
const T_HERO_CUT = 3.86;
const T_LAND = 4.02;
const T_HERO = 4.4;
const T_SYS3 = 4.52;
const T_EYE = 4.92;
const T_SETTLE = 5.58;

/* Jin-Woo's portrait (sung-jin-woo.webp, 640×768): the glowing eye, and on the slab face (slab-local). */
const EYE_FOCUS: readonly [number, number] = [0.54, 0.16];
const SLAB_EYE: readonly [number, number] = [0.062, 0.288];

type Kind = 'soldier' | 'igris' | 'beru' | 'tusk';

/** A shadow soldier: black silhouette, violet rim and burning eyes, dissolving into smoke at the feet. */
function soldierTexture(fx: FxScope, kind: Kind, seed: number): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      const ink = '#07060E';
      c.fillStyle = ink;
      c.strokeStyle = '#8F7BFF';
      c.lineWidth = 3;
      c.shadowColor = VIOLET;
      c.shadowBlur = 16;
      const body = (pts: [number, number][]) => {
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)));
        c.closePath();
        c.stroke();
        c.fill();
      };
      let eyes: [number, number][] = [];
      if (kind === 'soldier') {
        const lean = (seed % 3) * 0.01 - 0.01;
        body([
          [0.34 + lean, 1], [0.36, 0.62], [0.28, 0.6], [0.3, 0.36], [0.4, 0.3], [0.42, 0.2], [0.5, 0.15],
          [0.58, 0.2], [0.6, 0.3], [0.7, 0.36], [0.72, 0.6], [0.64, 0.62], [0.66 + lean, 1],
        ]);
        // helmet crest and a spear
        body([[0.47, 0.16], [0.5, 0.08], [0.53, 0.16]]);
        c.lineWidth = 6;
        c.beginPath();
        c.moveTo(w * 0.78, h * 0.98);
        c.lineTo(w * 0.78, h * 0.06);
        c.stroke();
        body([[0.75, 0.08], [0.78, 0.0], [0.81, 0.08]]);
        eyes = [[0.46, 0.2], [0.54, 0.2]];
      } else if (kind === 'igris') {
        // cape
        body([[0.22, 1], [0.3, 0.34], [0.7, 0.34], [0.8, 1]]);
        // armoured body
        body([[0.36, 1], [0.37, 0.6], [0.3, 0.4], [0.38, 0.3], [0.44, 0.24], [0.44, 0.13], [0.5, 0.1], [0.56, 0.13], [0.56, 0.24], [0.62, 0.3], [0.7, 0.4], [0.63, 0.6], [0.64, 1]]);
        // the long sword, point down
        c.lineWidth = 7;
        c.beginPath();
        c.moveTo(w * 0.5, h * 0.96);
        c.lineTo(w * 0.5, h * 0.42);
        c.stroke();
        c.fillRect(w * 0.42, h * 0.41, w * 0.16, h * 0.015);
        // the red plume
        c.shadowColor = IGRIS_RED;
        c.fillStyle = IGRIS_RED;
        c.strokeStyle = '#FF6A7A';
        body([[0.5, 0.11], [0.56, 0.02], [0.66, 0.0], [0.72, 0.05], [0.62, 0.06], [0.55, 0.13]]);
        c.fillStyle = ink;
        eyes = [[0.47, 0.165], [0.53, 0.165]];
      } else if (kind === 'beru') {
        // wings
        c.globalAlpha = 0.85;
        body([[0.5, 0.36], [0.04, 0.1], [0.12, 0.42], [0.42, 0.48]]);
        body([[0.5, 0.36], [0.96, 0.1], [0.88, 0.42], [0.58, 0.48]]);
        c.globalAlpha = 1;
        // thin insect body with claws
        body([[0.42, 1], [0.44, 0.62], [0.36, 0.5], [0.24, 0.62], [0.3, 0.48], [0.4, 0.32], [0.44, 0.22], [0.5, 0.18], [0.56, 0.22], [0.6, 0.32], [0.7, 0.48], [0.76, 0.62], [0.64, 0.5], [0.56, 0.62], [0.58, 1]]);
        // antennae and mandibles
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(w * 0.47, h * 0.19);
        c.quadraticCurveTo(w * 0.36, h * 0.06, w * 0.28, h * 0.08);
        c.moveTo(w * 0.53, h * 0.19);
        c.quadraticCurveTo(w * 0.64, h * 0.06, w * 0.72, h * 0.08);
        c.stroke();
        body([[0.46, 0.25], [0.44, 0.3], [0.49, 0.27]]);
        body([[0.54, 0.25], [0.56, 0.3], [0.51, 0.27]]);
        eyes = [[0.465, 0.21], [0.535, 0.21]];
      } else {
        // Tusk: huge shoulders, tusks, a shaman's staff
        body([[0.26, 1], [0.24, 0.58], [0.12, 0.42], [0.22, 0.3], [0.38, 0.26], [0.42, 0.16], [0.5, 0.13], [0.58, 0.16], [0.62, 0.26], [0.78, 0.3], [0.88, 0.42], [0.76, 0.58], [0.74, 1]]);
        c.fillStyle = '#D8D2FF';
        body([[0.45, 0.22], [0.43, 0.16], [0.47, 0.2]]);
        body([[0.55, 0.22], [0.57, 0.16], [0.53, 0.2]]);
        c.fillStyle = ink;
        c.lineWidth = 6;
        c.beginPath();
        c.moveTo(w * 0.12, h * 0.98);
        c.lineTo(w * 0.1, h * 0.12);
        c.stroke();
        c.beginPath();
        c.arc(w * 0.1, h * 0.1, w * 0.04, 0, Math.PI * 2);
        c.stroke();
        eyes = [[0.465, 0.18], [0.535, 0.18]];
      }
      // burning eyes
      c.shadowColor = VIOLET_HOT;
      c.shadowBlur = 12;
      c.fillStyle = '#F0EBFF';
      for (const [x, y] of eyes) {
        c.beginPath();
        c.ellipse(x * w, y * h, w * 0.018, h * 0.007, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.shadowBlur = 0;
      // the feet dissolve into the shadow
      c.globalCompositeOperation = 'destination-out';
      const g = c.createLinearGradient(0, h * 0.82, 0, h);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,1)');
      c.fillStyle = g;
      c.fillRect(0, h * 0.82, w, h * 0.18);
      c.globalCompositeOperation = 'source-over';
      // named ones get their name above
      if (kind !== 'soldier') {
        c.font = `700 ${Math.round(h * 0.05)}px "JetBrains Mono", monospace`;
        c.textAlign = 'center';
        c.fillStyle = VIOLET_HOT;
        c.shadowColor = VIOLET;
        c.shadowBlur = 10;
        c.fillText(kind.toUpperCase(), w / 2, h * 0.045);
      }
    },
    256,
    1.5,
  );
}

function poolTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(4,3,10,0.95)');
      g.addColorStop(0.66, 'rgba(8,6,20,0.92)');
      g.addColorStop(0.84, 'rgba(150,120,255,1)');
      g.addColorStop(1, 'rgba(91,59,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    },
    128,
    1,
  );
}

/** A System window (DOM, timeline-driven): blue frame, bracketed header, lines. Returns the element for a line. */
function systemWindow(
  fx: FxScope,
  tl: gsap.core.Timeline,
  t: number,
  o: { head: string; lines: string[]; x: number; y: number; hold: number; width?: number; accent?: string },
): HTMLDivElement[] {
  const root = overlayRoot(fx);
  const accent = o.accent ?? SYS_BLUE;
  const box = el(
    'div',
    {
      position: 'absolute',
      left: `${o.x * 100}vw`,
      top: `${o.y * 100}vh`,
      width: `${(o.width ?? 0.34) * 100}vw`,
      padding: '1.2vh 1.4vw 1.4vh',
      background: 'linear-gradient(180deg, rgba(10,22,58,0.9), rgba(5,10,32,0.9))',
      border: `1px solid ${accent}`,
      boxShadow: `0 0 22px rgba(111,180,255,0.5), inset 0 0 14px rgba(111,180,255,0.2)`,
      color: SYS_TEXT,
      fontFamily: OVERLAY_FONTS.archivo,
      textAlign: 'center',
      opacity: '0',
    },
    root,
  );
  const head = el(
    'div',
    {
      fontFamily: OVERLAY_FONTS.mono,
      fontSize: '2.3vh',
      letterSpacing: '0.22em',
      color: accent,
      borderBottom: `1px solid ${accent}55`,
      paddingBottom: '0.6vh',
      marginBottom: '0.8vh',
      whiteSpace: 'nowrap',
    },
    box,
  );
  head.textContent = o.head;
  const out: HTMLDivElement[] = [];
  o.lines.forEach((l, i) => {
    const d = el('div', { fontSize: i === 0 ? '3.1vh' : '2.3vh', lineHeight: '1.35', whiteSpace: 'nowrap', opacity: i === 0 ? '1' : '0.85' }, box);
    d.textContent = l;
    out.push(d);
  });
  tl.fromTo(box, { opacity: 0, scaleX: 0.04, scaleY: 0.12 }, { opacity: 1, scaleX: 1, scaleY: 0.12, duration: 0.08, ease: 'power3.out', immediateRender: false }, t);
  tl.to(box, { scaleY: 1, duration: 0.1, ease: 'power3.out' }, t + 0.08);
  tl.to(box, { scaleY: 0.08, opacity: 0, duration: 0.1, ease: 'power2.in' }, t + o.hold);
  tl.call(() => fx.sfx('ui_click', { volume: 0.38, rate: 1.5 }), [], t);
  return out;
}

const arise: CinematicDef = {
  id: 'arise',
  title: 'ARISE // MONARCA DELLE OMBRE',
  subtitle: 'Sung Jin-Woo — Alzatevi.',
  owner: 'sung-jin-woo',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const ped = ctx.pedestalTop;
    const cam = fx.camera;

    /* ── build ─────────────────────────────────────────────────────────────────────────── */
    interface Soldier {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicNodeMaterial;
      pool: THREE.Mesh;
      p: THREE.Vector3;
      h: number;
      t: number;
    }
    const poolMat = spriteMat({ fx }, poolTexture(fx), { blend: 'alpha', opacity: 1 });
    const poolGeo = new THREE.PlaneGeometry(1, 1);
    const army: Soldier[] = [];
    const recruit = (kind: Kind, x: number, z: number, h: number, t: number, seed = 0) => {
      const mat = spriteMat({ fx }, soldierTexture(fx, kind, seed), { blend: 'alpha', opacity: 1 });
      const geo = new THREE.PlaneGeometry(h / 1.5, h);
      geo.translate(0, h / 2, 0);
      const mesh = fx.add(new THREE.Mesh(geo, mat));
      mesh.position.set(x, 0.05, z);
      mesh.scale.set(1, 0.001, 1);
      mesh.visible = false;
      mesh.renderOrder = 9;
      mesh.frustumCulled = false;
      const pool = fx.add(new THREE.Mesh(poolGeo, poolMat));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.056, z);
      pool.scale.setScalar(0.001);
      pool.visible = false;
      pool.renderOrder = 3;
      army.push({ mesh, mat, pool, p: new THREE.Vector3(x, 0.05, z), h, t });
    };
    // the named three in front of the pedestal
    recruit('igris', -1.45, 0.75, 1.75, 0.18);
    recruit('beru', 1.5, 0.7, 1.7, 0.22);
    recruit('tusk', -2.4, -1.5, 2.0, 0.28);
    // the ranks, over both rows of the table
    const ranks: [number, number][] = [
      [-3.4, 0.6], [-4.6, -0.6], [-5.8, 0.9], [-6.9, -1.2], [-3.2, -1.9], [-5.2, -2.1],
      [2.9, -1.6], [3.6, 0.9], [4.8, -0.4], [6.0, 1.1], [7.0, -1.4], [5.4, -2.2], [2.6, 1.9],
    ];
    ranks.forEach(([x, z], i) => recruit('soldier', x, z, 1.1 + (i % 3) * 0.12, 0.04 + i * 0.035, i));

    // the twin daggers
    const steel = solidMat({ fx }, '#2A2840', { metal: 0.9, rough: 0.25, emissive: '#3A22C8', emissiveIntensity: 0.8 });
    const daggerGeo = new THREE.ConeGeometry(0.05, 0.62, 4);
    daggerGeo.rotateX(Math.PI / 2);
    daggerGeo.scale(1, 0.35, 1);
    const hiltGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8);
    hiltGeo.rotateX(Math.PI / 2);
    hiltGeo.translate(0, 0, -0.4);
    const daggers = [0, 1].map(() => {
      const g = fx.add(new THREE.Group());
      g.add(new THREE.Mesh(daggerGeo, steel));
      g.add(new THREE.Mesh(hiltGeo, steel));
      g.visible = false;
      return g;
    });

    const camPos = new THREE.Vector3();
    fx.onUpdate(() => {
      camPos.setFromMatrixPosition(cam.matrixWorld);
      for (const s of army) {
        if (!s.mesh.visible) continue;
        s.mesh.rotation.set(0, Math.atan2(camPos.x - s.mesh.position.x, camPos.z - s.mesh.position.z), 0);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.06, exposure: 0.7, key: 0.1, duration: 0.3 });

    // S1 — the System
    c.shot(0, orbit({ target: [0, 1.2, -0.6], yaw: -8, pitch: 5, dist: 5.6, fov: 42 }), {
      to: orbit({ target: [0, 1.25, -0.6], yaw: 4, pitch: 4, dist: 4.8, fov: 42 }),
      hold: T_POOLS,
      roll: -0.02,
      rollTo: 0.02,
    });
    tl.call(() => {
      fx.haze('#141030', 0.9, 0.4);
      fx.sfx('rarity_rare', { volume: 0.32, rate: 0.9 });
    }, [], 0);
    const quest = systemWindow(fx, tl, T_QUEST, {
      head: '[ MISSIONE GIORNALIERA ]',
      lines: ['Preparazione per diventare forti', 'Flessioni 100/100 · Squat 100/100 · Corsa 10/10 km', ''],
      x: 0.04,
      y: 0.17,
      hold: 0.72,
      width: 0.5,
    });
    tl.call(() => (quest[2]!.textContent = '✓ COMPLETATA'), [], T_QUEST + 0.3);
    tl.call(() => fx.sfx('round_win', { volume: 0.28, rate: 1.3 }), [], T_QUEST + 0.3);
    const status = systemWindow(fx, tl, T_RANK, {
      head: '[ STATO ]',
      lines: ['SUNG JIN-WOO', 'RANGO: E'],
      x: 0.58,
      y: 0.42,
      hold: 0.5,
      width: 0.36,
    });
    const rankSeq = ['RANGO: E', 'RANGO: D', 'RANGO: C', 'RANGO: B', 'RANGO: A', 'RANGO: S', 'RANGO: ???', 'MONARCA DELLE OMBRE'];
    rankSeq.forEach((r, i) => {
      const t = T_RANK + 0.12 + i * 0.038;
      tl.call(() => {
        status[1]!.textContent = r;
        status[1]!.style.color = i === rankSeq.length - 1 ? VIOLET_HOT : SYS_TEXT;
        status[1]!.style.fontSize = i === rankSeq.length - 1 ? '3.1vh' : '2.6vh';
        fx.sfx('stat_tick', { volume: 0.3, rate: 0.9 + i * 0.08 });
      }, [], t);
    });
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.4, rate: 0.9 });
      fx.edgeGlow(VIOLET, 0.3, 0.2);
    }, [], T_RANK + 0.12 + 7 * 0.038);

    // S2 — the pools of shadow spread on the basalt; the eye
    c.shot(T_POOLS, SHOT.crane({ pitch: 66, dist: 9.6, yaw: 0, fov: 52, target: [0, 0.2, -0.4] }), {
      to: SHOT.crane({ pitch: 70, dist: 8.8, yaw: 8, fov: 52, target: [0, 0.2, -0.4] }),
      hold: T_ARISE - T_POOLS,
      roll: 0.04,
      rollTo: -0.02,
    });
    army.forEach((s) => {
      const d = Math.hypot(s.p.x - ped.x, s.p.z - ped.z);
      const t = T_POOLS + 0.05 + d * 0.045;
      const size = s.h * 1.05;
      tl.set(s.pool, { visible: true }, t);
      tl.fromTo(s.pool.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: size, y: size, z: size, duration: 0.3, ease: 'power3.out', immediateRender: false }, t);
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 0.7, rate: 0.8 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.75 });
      fx.shockwave([ped.x, 0.03, ped.z], { color: VIOLET, radius: 8, duration: 0.7, facing: 'y', intensity: 1.6, thickness: 0.03 });
      fx.burst({
        count: 140,
        at: [ped.x, 0.08, ped.z],
        ring: { radius: [0.5, 6.5], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.2, 0.7] },
        life: [0.5, 0.8],
        size: [0.08, 0.18],
        color: ['#120E26', '#1C1640', '#2A1F66'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.9,
      });
    }, [], T_POOLS + 0.04);
    c.cutIn(T_EYE_CUT, {
      focus: EYE_FOCUS,
      zoom: 0.12,
      from: 'right',
      y: 0.5,
      height: 0.22,
      window: 0.5,
      windowX: 0.6,
      colorA: ABYSS,
      colorB: VIOLET_HOT,
      label: '성진우',
      labelFont: 'cjk',
      sublabel: 'sung jin-woo · il cacciatore più debole',
      in: 0.1,
      hold: 0.32,
      out: 0.1,
      seed: 4,
    });
    tl.call(() => fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 }), [], T_EYE_CUT);
    c.caption(T_POOLS + 0.1, { speaker: 'Sung Jin-Woo', line: 'Alzatevi.', original: '일어나라', cps: 18, hold: 1.0 });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — ARISE: the army rises out of the basalt
    c.shot(T_ARISE, orbit({ target: [0, 0.9, -0.5], yaw: 0, pitch: 7, dist: 8.2, fov: 48 }), {
      to: orbit({ target: [0, 0.95, -0.5], yaw: 0, pitch: 5, dist: 7.0, fov: 48 }),
      hold: T_MONARCH - T_ARISE,
      roll: -0.03,
      rollTo: 0.01,
    });
    c.stamp(T_ARISE, { text: 'ARISE', font: 'syne', x: 0.5, y: 0.34, size: 0.24, color: '#EDE8FF', enter: 'slam', hold: 0.34, out: 0.14, letterSpacing: '0.04em' });
    c.stamp(T_ARISE + 0.12, { text: '일어나라', font: 'cjk', x: 0.5, y: 0.52, size: 0.07, color: VIOLET_HOT, enter: 'wipe', hold: 0.3, out: 0.12 });
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.5, rate: 0.85 });
      fx.sfx('vfx_shadow', { volume: 0.6, rate: 0.7, delay: 0.05 });
      fx.flash(VIOLET, 0.14, 0.25);
      fx.shake(0.22);
      fx.light([0, 1.2, 0.5], { color: VIOLET, intensity: 16, distance: 12, duration: 1.0, attack: 0.1 });
      fx.post('saturation', 1.1, 0.2);
    }, [], T_ARISE);
    army.forEach((s, i) => {
      const t = T_ARISE + 0.06 + s.t;
      tl.set(s.mesh, { visible: true }, t);
      tl.to(s.mesh.scale, { y: 1, duration: 0.34, ease: 'back.out(1.4)' }, t);
      tl.call(() => {
        fx.burst({
          count: 18,
          at: [s.p.x, 0.06, s.p.z],
          ring: { radius: [0.1, s.h * 0.3], axis: 'y' },
          velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 2.2] },
          life: [0.4, 0.7],
          size: [0.05, 0.12],
          endScale: 1.6,
          color: ['#0C0A1A', '#1C1640', '#2E2470'],
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.9,
        });
        fx.burst({
          count: 6,
          at: [s.p.x, 0.1, s.p.z],
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.3, speed: [1, 2.4] },
          life: [0.3, 0.5],
          size: [0.012, 0.024],
          color: [VIOLET_HOT, VIOLET],
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        if (i < 3) fx.sfx('clash_hit', { volume: 0.32, rate: 0.6 + i * 0.1 });
        else if (i % 4 === 0) fx.sfx('card_place', { volume: 0.2, rate: 0.7 });
      }, [], t);
    });

    // S4 — the Monarch towers behind his army; the roar
    c.shot(T_MONARCH, orbit({ target: [0, 2.2, -1.3], yaw: -10, pitch: 2, dist: 8.4, fov: 46 }), {
      to: orbit({ target: [0, 2.3, -1.3], yaw: -4, pitch: 1, dist: 7.6, fov: 46 }),
      hold: T_DAGGERS - T_MONARCH,
      roll: 0.05,
      rollTo: 0,
    });
    const app = c.apparition(T_MONARCH, {
      look: 'duotone',
      colorA: '#06050E',
      colorB: '#BDB0FF',
      at: [0, 3.1, -3.8],
      height: 5.4,
      from: 'up',
      in: 0.32,
      hold: 0.56,
      out: 0.26,
      intensity: 1.1,
    });
    tl.to(app.glitch, { value: 0.35, duration: 0.04 }, T_ROAR);
    tl.to(app.glitch, { value: 0, duration: 0.18 }, T_ROAR + 0.06);
    tl.call(() => {
      fx.haze(VIOLET, 0.8, 0.4);
      fx.light([0, 3.2, -3.0], { color: VIOLET_HOT, intensity: 10, distance: 10, duration: 0.8, attack: 0.2 });
    }, [], T_MONARCH);
    // the army raises its weapons (a hop) with the roar
    army.forEach((s) => {
      tl.to(s.mesh.position, { y: 0.17, duration: 0.08, ease: 'power2.out' }, T_ROAR);
      tl.to(s.mesh.position, { y: 0.05, duration: 0.16, ease: 'bounce.out' }, T_ROAR + 0.08);
    });
    c.tableQuake(T_ROAR, { height: 0.2, tilt: 0.14, duration: 0.55, stagger: 0.02 });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 1.1 });
      fx.sfx('clash_standoff', { volume: 0.4, rate: 0.7 });
      fx.shake(0.3);
      fx.shock([0, 1.4, -1.0], { strength: 0.04, duration: 0.5, radius: 1.4 });
    }, [], T_ROAR);
    c.focusLines(T_ROAR, { color: '#C9BCFF', inner: 0.4, density: 1.0, opacity: 0.4, in: 0.05, hold: 0.25, out: 0.12 });

    // S5 — the daggers cross the frame
    const X0: [number, number, number] = [core.x, core.y + 0.1, core.z + 0.2];
    c.shot(T_DAGGERS, orbit({ target: X0, yaw: 62, pitch: 2, dist: 2.6, fov: 44 }), {
      to: orbit({ target: X0, yaw: 52, pitch: 0, dist: 2.2, fov: 44 }),
      hold: T_HERO_CUT - T_DAGGERS,
      roll: -0.12,
      rollTo: 0.04,
    });
    const trails: ((fade?: number) => void)[] = [];
    daggers.forEach((d, i) => {
      const sgn = i === 0 ? 1 : -1;
      const from = { x: X0[0] - 1.8, y: X0[1] + 1.1 * sgn, z: X0[2] + 0.4 * sgn };
      const to = { x: X0[0] + 1.8, y: X0[1] - 1.1 * sgn, z: X0[2] - 0.4 * sgn };
      const t0 = T_DAGGERS + 0.06 + i * 0.04;
      tl.set(d, { visible: true }, t0);
      tl.fromTo(d.position, from, { ...to, duration: 0.42, ease: 'power2.inOut', immediateRender: false }, t0);
      tl.call(() => {
        d.lookAt(to.x, to.y, to.z);
        trails.push(fx.trail(d, { color: VIOLET_HOT, width: 0.08, length: 20, intensity: 3.6 }));
        fx.sfx('vfx_slash', { volume: 0.5, rate: 1.1 + i * 0.15 });
      }, [], t0);
      tl.fromTo(d.rotation, { z: 0 }, { z: Math.PI * 4 * sgn, duration: 0.42, ease: 'none', immediateRender: false }, t0);
      tl.set(d, { visible: false }, t0 + 0.44);
    });
    c.ramp(T_CROSS - 0.04, 0.28, { in: 0.04, hold: 0.14, out: 0.14 });
    tl.call(() => {
      fx.slash(X0, { color: VIOLET_HOT, angle: 0.58, length: 3.2, width: 0.12, duration: 0.42, intensity: 4.5, facing: 'camera' });
      fx.slash(X0, { color: VIOLET, angle: -0.58, length: 3.2, width: 0.12, duration: 0.42, intensity: 4.5, facing: 'camera', delay: 0.03 });
      fx.sfx('clash_hit', { volume: 0.45, rate: 1.0 });
      fx.flash(VIOLET_HOT, 0.12, 0.2);
      fx.light(X0, { color: VIOLET, intensity: 18, duration: 0.4 });
      fx.burst({
        count: 60,
        at: X0,
        spread: 0.05,
        velocity: { radial: [3, 7] },
        life: [0.18, 0.32],
        size: [0.015, 0.035],
        color: [VIOLET_HOT, '#FFFFFF', VIOLET],
        shape: 'spark',
        stretch: 0.05,
        drag: 2.4,
        intensity: 3.4,
      });
    }, [], T_CROSS);
    tl.call(() => trails.forEach((f) => f(0.15)), [], T_DAGGERS + 0.54);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -8, yaw: -9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -6, yaw: -3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.12,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.14, 'power2.inOut');
    // the army sinks back into the shadow; the shadow pours into the pedestal
    army.forEach((s) => {
      tl.to(s.mesh.scale, { y: 0.001, duration: 0.2, ease: 'power3.in' }, T_DAGGERS - 0.12);
      tl.set(s.mesh, { visible: false }, T_DAGGERS + 0.01);
      tl.to(s.pool.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.3, ease: 'power2.in' }, T_HERO_CUT + 0.1);
      tl.set(s.pool, { visible: false }, T_HERO_CUT + 0.42);
    });
    tl.call(() => {
      fx.burst({
        count: 160,
        at: [ped.x, 0.3, ped.z],
        ring: { radius: [1.6, 3.4], axis: 'y' },
        velocity: { radial: [-7, -4], dir: [0, 1, 0], cone: 0.2, speed: [0.2, 0.6] },
        life: [0.3, 0.42],
        size: [0.08, 0.16],
        endScale: 0.4,
        color: ['#0C0A1A', '#1C1640', '#2E2470'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.25 });
      fx.post('exposure', 0.78, 0.2);
    }, [], T_HERO_CUT);
    const pedPool = fx.add(new THREE.Mesh(poolGeo, poolMat));
    pedPool.rotation.x = -Math.PI / 2;
    pedPool.position.set(ped.x, ped.y + 0.012, ped.z);
    pedPool.scale.setScalar(0.001);
    pedPool.visible = false;
    pedPool.renderOrder = 3;
    tl.set(pedPool, { visible: true }, T_HERO_CUT + 0.04);
    tl.fromTo(pedPool.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 2.0, y: 2.0, z: 2.0, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_HERO_CUT + 0.04);
    tl.to(pedPool.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.4, ease: 'power2.in' }, T_LAND + 0.2);
    tl.set(pedPool, { visible: false }, T_LAND + 0.62);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { offset: [0, -1.1, 0], scale: 0.75, duration: 0.42, ease: 'power3.out' });
    c.lightsUp(T_LAND, { ambience: 0.28, exposure: 0.95, key: 1.1, duration: 0.45 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.45, rate: 0.8 });
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: VIOLET, radius: 3.0, duration: 0.6, facing: 'y', intensity: 2.8 });
      fx.light(core, { color: VIOLET, intensity: 14, duration: 0.45 });
      fx.haze(ABYSS, 0.8, 0.4);
      fx.burst({
        count: 40,
        at: [core.x, core.y - 0.6, core.z],
        spread: [0.5, 0.2, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.6, 1.6] },
        life: [0.5, 0.8],
        size: [0.06, 0.12],
        endScale: 1.6,
        color: ['#0C0A1A', '#1C1640'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.8,
      });
      ctx.slab.pulse(2.6, 0.6);
    }, [], T_LAND + 0.3);
    c.heroFrame(T_HERO, { color: VIOLET_HOT, flash: 0.1, flareColor: '#D8CCFF' });
    systemWindow(fx, tl, T_SYS3, {
      head: '[ ALLARME ]',
      lines: ['Il Monarca delle Ombre', 'si è unito al tavolo.'],
      x: 0.03,
      y: 0.56,
      hold: 0.72,
      width: 0.32,
      accent: VIOLET_HOT,
    });
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      portraitPoint(ctx, SLAB_EYE[0], SLAB_EYE[1], 0.1, eyeP);
      fx.burst({ count: 1, at: eyeP, life: 0.34, size: 0.14, endScale: 0.3, color: '#E6DEFF', shape: 'star', intensity: 4.6, spin: 1.6 });
      fx.burst({ count: 1, at: eyeP, life: 0.26, size: 0.06, endScale: 2.4, color: VIOLET_HOT, shape: 'ring', intensity: 2 });
      fx.slash(eyeP, { color: VIOLET_HOT, angle: -0.1, length: 0.5, width: 0.012, duration: 0.3, intensity: 3, facing: 'camera' });
      fx.light(eyeP, { color: VIOLET, intensity: 6, duration: 0.3, distance: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.32, rate: 0.85 });
    }, [], T_EYE);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default arise;
