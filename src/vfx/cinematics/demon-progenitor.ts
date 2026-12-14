import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  MUGEN-JŌ // IL PROGENITORE — Muzan Kibutsuji (Demon Slayer)           ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «BEN»  Looking straight up from under the pedestal into the INFINITY CASTLE: three tiers of
 *                lamp-lit shoji doors form an endless shaft above the vault. Nakime's biwa twangs (べん) and the
 *                castle turns over: the tiers spin against each other, doors slide open and shut, the camera
 *                rolls with the architecture. A second twang flips everything the other way.
 *  S2 1.00–1.72  «L'OCCHIO»  Dead black. A giant plum-red eye opens in the dark behind the pedestal, the
 *                vertical cat-slit pupil contracts. The caption starts the line: «Sono il più vicino alla
 *                perfezione.» (限りなく完璧に近い).
 *
 *  II · MANIFESTAZIONE
 *  S3 1.72–2.72  «LE LUNE CRESCENTI»  Wide and low: Muzan himself, white fedora and black suit, towers in the
 *                haze (duotone plum / bone). In the foreground the six Upper Moons drop to their knees in an arc
 *                around the pedestal, their numerals (壱…陸) burning in magenta. Fighting-game cut-in on his
 *                eyes under the hat brim: 鬼舞辻無惨.
 *  S4 2.72–3.66  «LE FRUSTE»  Over P1's row: his arms become thorned flesh whips that lash out of the dark
 *                across BOTH rows of the table; speed ramp on the first crack, every slab jumps, magenta cuts on
 *                the basalt.
 *  S5 3.66–4.22  «IL SOLE»  Profile: a blade of dawn light slices in through the vault's light slit. The whips
 *                burn to ash, the giant figure scorches and Muzan does what Muzan does — he bursts into a
 *                swarm of flesh fragments and flees (FUGA.).
 *
 *  III · HERO FRAME
 *  S6 4.22–5.92  Low hero angle: the fragments come crawling back out of the shadow and knit into the slab,
 *                the light goes away. HERO FRAME + title at 4.78; the slit-pupil eyes glint on the slab.
 *                The camera rises to the mythic pose; settle 5.72 → 5.92.
 *
 *  Source nods: the Infinity Castle shifting to Nakime's biwa (べん) · the plum eyes with vertical pupils · the
 *  white fedora and Western suit · the Upper Moons kneeling (numerals in their eyes) · the flesh whips with
 *  thorns · «I am the closest to perfection» · his terror of the sun and the 1800-piece escape from Yoriichi.
 */

const PLUM = '#E0245E';
const MAGENTA = '#C2185B';
const NIGHT = '#1C0A12';
const BONE = '#F4E8EE';
const LAMP = '#FFB45E';
const DAWN = '#FFD27A';

/** Timeline beats (s). */
const T_BIWA1 = 0.14;
const T_BIWA2 = 0.64;
const T_EYE = 1.0;
const T_MOONS = 1.72;
const T_CUTIN = 2.2;
const T_WHIPS = 2.72;
const T_CRACK = 2.98;
const T_SUN = 3.66;
const T_FLEE = 3.86;
const T_HERO_CUT = 4.22;
const T_LAND = 4.44;
const T_HERO = 4.78;
const T_EYES = 5.16;
const T_SETTLE = 5.72;

/* Muzan's portrait (muzan-kibutsuji.webp, 640×768): eyes under the hat brim. */
const FACE_FOCUS: readonly [number, number] = [0.572, 0.188];
/* …and on the slab face (slab-local units, cover-fit: x ≈ (fx − 0.5)·0.877, y ≈ 0.45 − 1.05·fy). */
const EYES: readonly (readonly [number, number])[] = [
  [0.021, 0.266],
  [0.103, 0.266],
];

/** The castle shaft above the pedestal. */
const SHAFT_C = new THREE.Vector3(0, 0, -1.0);
const SHAFT_R = 2.35;
/** The giant eye in the dark behind the pedestal. */
const EYE_AT: [number, number, number] = [0, 2.3, -3.0];

/* whips: segments per whip and thorns per whip */
const SEG = 30;
const THORN_EVERY = 3;

function shojiTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      // warm paper lit from behind, a lamp glow low in the panel
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#7A4A22');
      g.addColorStop(0.55, '#E9C98E');
      g.addColorStop(1, '#F6DDA4');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      const r = c.createRadialGradient(w * 0.5, h * 0.72, 4, w * 0.5, h * 0.72, w * 0.7);
      r.addColorStop(0, 'rgba(255,214,150,0.9)');
      r.addColorStop(1, 'rgba(255,214,150,0)');
      c.fillStyle = r;
      c.fillRect(0, 0, w, h);
      // dark wooden lattice (kumiko) and a heavy frame
      c.strokeStyle = '#2A1408';
      c.lineWidth = 5;
      for (let i = 1; i < 4; i++) {
        c.beginPath();
        c.moveTo((w * i) / 4, 0);
        c.lineTo((w * i) / 4, h);
        c.stroke();
      }
      for (let j = 1; j < 7; j++) {
        c.beginPath();
        c.moveTo(0, (h * j) / 7);
        c.lineTo(w, (h * j) / 7);
        c.stroke();
      }
      c.lineWidth = 18;
      c.strokeRect(9, 9, w - 18, h - 18);
      // a black lacquer band at the bottom (koshi-ita)
      c.fillStyle = '#180A05';
      c.fillRect(0, h * 0.86, w, h * 0.14);
    },
    192,
    1.55,
  );
}

function eyeTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      c.save();
      // almond-shaped eye opening
      c.beginPath();
      c.moveTo(w * 0.03, cy);
      c.bezierCurveTo(w * 0.3, -h * 0.12, w * 0.7, -h * 0.12, w * 0.97, cy);
      c.bezierCurveTo(w * 0.7, h * 1.08, w * 0.3, h * 1.08, w * 0.03, cy);
      c.closePath();
      c.clip();
      // bloodshot sclera, almost black
      const sc = c.createRadialGradient(cx, cy, 4, cx, cy, w * 0.5);
      sc.addColorStop(0, '#3A0A1A');
      sc.addColorStop(1, '#0A0206');
      c.fillStyle = sc;
      c.fillRect(0, 0, w, h);
      // plum iris
      const R = h * 0.46;
      const ir = c.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
      ir.addColorStop(0, '#FF8FB4');
      ir.addColorStop(0.45, PLUM);
      ir.addColorStop(0.85, '#7A0E36');
      ir.addColorStop(1, '#2A0410');
      c.fillStyle = ir;
      c.beginPath();
      c.arc(cx, cy, R, 0, Math.PI * 2);
      c.fill();
      // iris fibres
      c.strokeStyle = 'rgba(255,190,215,0.35)';
      c.lineWidth = 1.5;
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3);
        c.lineTo(cx + Math.cos(a) * R * 0.95, cy + Math.sin(a) * R * 0.95);
        c.stroke();
      }
      // a highlight
      c.fillStyle = 'rgba(255,240,245,0.8)';
      c.beginPath();
      c.ellipse(cx - R * 0.42, cy - R * 0.4, R * 0.12, R * 0.08, -0.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
      // heavy lash line
      c.strokeStyle = '#050102';
      c.lineWidth = 10;
      c.beginPath();
      c.moveTo(w * 0.02, cy + 4);
      c.bezierCurveTo(w * 0.3, -h * 0.1, w * 0.7, -h * 0.1, w * 0.98, cy - 6);
      c.stroke();
    },
    512,
    0.5,
  );
}

function pupilTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      // the vertical cat slit
      c.fillStyle = '#030001';
      c.beginPath();
      c.ellipse(w / 2, h / 2, w * 0.42, h * 0.48, 0, 0, Math.PI * 2);
      c.fill();
    },
    64,
    4,
  );
}

const NUMERALS = ['壱', '弐', '参', '肆', '伍', '陸'];

/** One kneeling Upper Moon seen from behind (seiza, head bowed) with its numeral burning above it. */
function moonTexture(fx: FxScope, n: number): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      const base = h * 0.98;
      c.fillStyle = '#12050C';
      c.strokeStyle = '#FF5C8E';
      c.lineWidth = 3;
      c.shadowColor = PLUM;
      c.shadowBlur = 14;
      // folded legs / robe mound
      c.beginPath();
      c.moveTo(w * 0.1, base);
      c.bezierCurveTo(w * 0.08, h * 0.74, w * 0.22, h * 0.62, w * 0.3, h * 0.55);
      c.lineTo(w * 0.7, h * 0.55);
      c.bezierCurveTo(w * 0.78, h * 0.62, w * 0.92, h * 0.74, w * 0.9, base);
      c.closePath();
      c.stroke();
      c.fill();
      // bowed back and shoulders
      c.beginPath();
      c.moveTo(w * 0.26, h * 0.6);
      c.bezierCurveTo(w * 0.22, h * 0.44, w * 0.3, h * 0.36, w * 0.5, h * 0.35);
      c.bezierCurveTo(w * 0.7, h * 0.36, w * 0.78, h * 0.44, w * 0.74, h * 0.6);
      c.closePath();
      c.stroke();
      c.fill();
      // head, low between the shoulders (a variety of hair per moon)
      c.beginPath();
      c.ellipse(w * 0.5, h * 0.36, w * 0.12, h * 0.065, 0, 0, Math.PI * 2);
      c.stroke();
      c.fill();
      if (n === 0 || n === 2) {
        // long hair (Kokushibo's tail, Akaza's spikes)
        c.beginPath();
        c.moveTo(w * 0.44, h * 0.38);
        c.lineTo(w * (n === 0 ? 0.47 : 0.36), h * 0.56);
        c.lineTo(w * 0.56, h * 0.38);
        c.fill();
      }
      if (n === 1) {
        // Doma's hat brim
        c.fillRect(w * 0.32, h * 0.3, w * 0.36, h * 0.022);
      }
      c.shadowBlur = 0;
      // the numeral of the rank, burning above
      c.font = `700 ${Math.round(h * 0.2)}px "Noto Serif JP", "Yu Mincho", serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = PLUM;
      c.shadowBlur = 18;
      c.fillStyle = '#FF7AA6';
      c.fillText(NUMERALS[n] ?? '', w * 0.5, h * 0.13);
      c.shadowBlur = 0;
      c.fillStyle = '#FFE3EC';
      c.fillText(NUMERALS[n] ?? '', w * 0.5, h * 0.13);
    },
    160,
    1.6,
  );
}

interface Whip {
  o: THREE.Vector3;
  t: THREE.Vector3;
  side: THREE.Vector3;
  arch: number;
  phase: number;
  st: { ext: number };
}

const demonProgenitor: CinematicDef = {
  id: 'demon-progenitor',
  title: 'MUGEN-JŌ // IL PROGENITORE',
  subtitle: 'Muzan Kibutsuji — Sono il più vicino alla perfezione.',
  owner: 'muzan-kibutsuji',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const cam = fx.camera;

    /* ── build everything up-front ─────────────────────────────────────────────────────── */

    // THE INFINITY CASTLE: three tiers of shoji doors forming a shaft above the pedestal
    const shojiMat = spriteMat({ fx }, shojiTexture(fx), { blend: 'alpha', opacity: 0 });
    const shojiGeo = new THREE.PlaneGeometry(1.25, 1.94);
    const castle = fx.add(new THREE.Group());
    castle.position.copy(SHAFT_C);
    castle.visible = false;
    const tiers: THREE.Group[] = [];
    const doors: THREE.Mesh[] = [];
    for (let k = 0; k < 3; k++) {
      const tier = new THREE.Group();
      tier.position.y = 3.0 + k * 2.05;
      tier.rotation.y = k * 0.39;
      castle.add(tier);
      tiers.push(tier);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const door = new THREE.Mesh(shojiGeo, shojiMat);
        door.position.set(Math.sin(a) * SHAFT_R, 0, Math.cos(a) * SHAFT_R);
        door.rotation.y = a + Math.PI; // facing the shaft's axis
        door.renderOrder = 4;
        door.frustumCulled = false;
        tier.add(door);
        doors.push(door);
      }
    }

    // THE EYE in the dark
    const eyeMat = spriteMat({ fx }, eyeTexture(fx), { blend: 'alpha', opacity: 1 });
    const eye = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), eyeMat));
    eye.position.set(...EYE_AT);
    eye.scale.set(1, 0.02, 1);
    eye.visible = false;
    eye.renderOrder = 5;
    const pupilMat = spriteMat({ fx }, pupilTexture(fx), { blend: 'alpha', opacity: 1 });
    const pupil = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.68), pupilMat), eye);
    pupil.position.z = 0.01;
    pupil.renderOrder = 6;

    // THE UPPER MOONS, kneeling in an arc in front of the pedestal (backs to the camera, facing him)
    const moons: { obj: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial; p: THREE.Vector3 }[] = [];
    for (let i = 0; i < 6; i++) {
      const a = THREE.MathUtils.degToRad(-66 + (i * 132) / 5);
      const mat = spriteMat({ fx }, moonTexture(fx, i), { blend: 'alpha', opacity: 0 });
      const h = 1.3;
      const m = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(h / 1.6, h), mat));
      const p = new THREE.Vector3(Math.sin(a) * 2.3, h / 2 + 0.03, -0.55 + Math.cos(a) * 1.9);
      m.position.copy(p);
      m.visible = false;
      m.renderOrder = 8;
      m.frustumCulled = false;
      moons.push({ obj: m, mat, p });
    }

    // THE WHIPS: thorned flesh tendrils (instanced segments + thorns) that lash across the table
    const fleshMat = solidMat({ fx }, '#2B0B17', { metal: 0.15, rough: 0.42, emissive: '#7A0E36', emissiveIntensity: 0.75 });
    const whipDefs: [number[], number[], number, number][] = [
      [[-0.32, 1.25, -1.05], [-3.4, 0.14, 0.75], 1.3, 0.0],
      [[-0.28, 1.6, -1.1], [-5.7, 0.14, -0.9], 1.9, 1.7],
      [[-0.2, 1.0, -1.0], [-2.3, 0.14, -1.9], 0.9, 3.1],
      [[0.3, 1.3, -1.05], [3.7, 0.14, 0.4], 1.4, 0.8],
      [[0.26, 1.65, -1.1], [5.9, 0.14, -1.3], 2.0, 2.4],
    ];
    const UP = new THREE.Vector3(0, 1, 0);
    const whips: Whip[] = whipDefs.map(([o, t, arch, phase]) => {
      const ov = new THREE.Vector3(o[0], o[1], o[2]);
      const tv = new THREE.Vector3(t[0], t[1], t[2]);
      const side = new THREE.Vector3().subVectors(tv, ov).cross(UP).normalize();
      return { o: ov, t: tv, side, arch, phase, st: { ext: 0 } };
    });
    const nWhip = whips.length;
    const thornsPer = Math.floor(SEG / THORN_EVERY);
    const bodyGeo = new THREE.CylinderGeometry(1, 1.25, 1, 7, 1, false);
    const thornGeo = new THREE.ConeGeometry(1, 1, 5);
    thornGeo.translate(0, 0.5, 0);
    const body = fx.track(fx.add(new THREE.InstancedMesh(bodyGeo, fleshMat, nWhip * SEG)));
    const thorns = fx.track(fx.add(new THREE.InstancedMesh(thornGeo, fleshMat, nWhip * thornsPer)));
    body.frustumCulled = false;
    thorns.frustumCulled = false;
    body.castShadow = true;

    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const bin = new THREE.Vector3();
    const tdir = new THREE.Vector3();
    const tpos = new THREE.Vector3();
    const qq = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const mm = new THREE.Matrix4();
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    let wt = 0;
    const whipPoint = (w: Whip, s: number, out: THREE.Vector3) => {
      const e = w.st.ext;
      const u = s * e;
      out.lerpVectors(w.o, w.t, u);
      out.y += Math.sin(Math.PI * u) * w.arch * (1 - 0.35 * e);
      const wave = Math.sin(u * 9 - wt * 13 + w.phase) * 0.24 * u * (1 - 0.45 * u);
      out.addScaledVector(w.side, wave);
      out.y += Math.cos(u * 7 - wt * 11 + w.phase) * 0.12 * u * (1 - u);
      return out;
    };
    const layoutWhips = () => {
      for (let wi = 0; wi < nWhip; wi++) {
        const w = whips[wi]!;
        const on = w.st.ext > 0.01;
        for (let i = 0; i < SEG; i++) {
          const idx = wi * SEG + i;
          if (!on) {
            body.setMatrixAt(idx, ZERO);
            continue;
          }
          const s0 = i / SEG;
          const s1 = (i + 1) / SEG;
          whipPoint(w, s0, pA);
          whipPoint(w, s1, pB);
          tan.subVectors(pB, pA);
          const len = tan.length();
          if (len < 1e-5) {
            body.setMatrixAt(idx, ZERO);
            continue;
          }
          tan.divideScalar(len);
          qq.setFromUnitVectors(UP, tan);
          const r = 0.11 * (1 - 0.75 * s0) + 0.016;
          sc.set(r, len * 1.18, r);
          pA.addScaledVector(tan, len * 0.5);
          mm.compose(pA, qq, sc);
          body.setMatrixAt(idx, mm);
          if (i % THORN_EVERY === 1) {
            const ti = wi * thornsPer + Math.floor(i / THORN_EVERY);
            if (ti < (wi + 1) * thornsPer) {
              nrm.copy(w.side);
              bin.crossVectors(tan, nrm).normalize();
              const k = i * 2.1 + w.phase;
              tdir.copy(nrm).multiplyScalar(Math.cos(k)).addScaledVector(bin, Math.sin(k)).addScaledVector(tan, 0.35).normalize();
              tpos.copy(pA).addScaledVector(tdir, r * 0.7);
              qq.setFromUnitVectors(UP, tdir);
              const tl0 = 0.17 * (1 - 0.6 * s0);
              sc.set(r * 0.55, tl0, r * 0.55);
              mm.compose(tpos, qq, sc);
              thorns.setMatrixAt(ti, mm);
            }
          }
        }
        if (!on) for (let j = 0; j < thornsPer; j++) thorns.setMatrixAt(wi * thornsPer + j, ZERO);
      }
      body.instanceMatrix.needsUpdate = true;
      thorns.instanceMatrix.needsUpdate = true;
    };
    layoutWhips();

    const camPos = new THREE.Vector3();
    fx.onUpdate((dt) => {
      wt += dt;
      if (body.visible) layoutWhips();
      // the Upper Moons turn their backs to the camera (y-only billboards)
      camPos.setFromMatrixPosition(cam.matrixWorld);
      for (const m of moons) {
        if (!m.obj.visible) continue;
        m.obj.rotation.set(0, Math.atan2(camPos.x - m.obj.position.x, camPos.z - m.obj.position.z), 0);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.7, key: 0.08, duration: 0.3 });

    // S1 — looking up into the Infinity Castle
    c.shot(0, SHOT.sky({ yaw: 8, pitch: -46, dist: 3.2, fov: 62, target: [0, 4.4, -1.0] }), {
      to: SHOT.sky({ yaw: -6, pitch: -50, dist: 2.9, fov: 64, target: [0, 4.6, -1.0] }),
      hold: T_EYE,
      roll: 0.22,
      ease: 'sine.inOut',
    });
    tl.set(castle, { visible: true }, 0);
    tl.fromTo(shojiMat, { opacity: 0 }, { opacity: 0.95, duration: 0.25, ease: 'power2.out', immediateRender: false }, 0.02);
    tl.call(() => {
      fx.haze('#3A0A1E', 1.1, 0.5);
      fx.light([0, 4.2, -1.0], { color: LAMP, intensity: 10, distance: 9, duration: 1.0, attack: 0.2 });
      fx.sfx('mythic_rumble', { volume: 0.32, rate: 0.7 });
    }, [], 0);
    // first twang: the tiers spin against each other, doors slide
    const biwa = (t: number, dir: number, x: number) => {
      tl.call(() => {
        fx.sfx('mythic_sword_draw', { volume: 0.5, rate: 0.62 + (dir > 0 ? 0 : 0.12), duration: 0.6 });
        fx.sfx('stat_tick', { volume: 0.35, rate: 0.5 });
        fx.shake(0.12);
        fx.shock([0, 4.4, -1.0], { strength: 0.025, duration: 0.45, radius: 0.9 });
      }, [], t);
      c.stamp(t + 0.02, { text: 'べん', font: 'cjk', x, y: 0.4, size: 0.16, color: '#FFE0B0', enter: 'pop', hold: 0.26, out: 0.12, rotate: dir * -8 });
      tiers.forEach((tier, k) => {
        const turn = (k % 2 === 0 ? 1 : -1) * dir * (Math.PI / 4) * (1 + k * 0.5);
        tl.to(tier.rotation, { y: `+=${turn}`, duration: 0.32, ease: 'power4.inOut' }, t);
      });
      doors.forEach((d, i) => {
        if (i % 3 !== (dir > 0 ? 0 : 1)) return;
        const sx = d.position.x;
        const sz = d.position.z;
        const off = 0.55 * (i % 2 === 0 ? 1 : -1);
        const tx = Math.cos(d.rotation.y) * off;
        const tz = -Math.sin(d.rotation.y) * off;
        tl.to(d.position, { x: sx + tx, z: sz + tz, duration: 0.2, ease: 'power3.out' }, t + 0.04);
        tl.to(d.position, { x: sx, z: sz, duration: 0.22, ease: 'power3.in' }, t + 0.3);
      });
      c.roll(t, -dir * 0.3, 0.32, 'power4.inOut');
    };
    biwa(T_BIWA1, 1, 0.24);
    biwa(T_BIWA2, -1, 0.76);
    tl.to(shojiMat, { opacity: 0, duration: 0.12, ease: 'power1.in' }, T_EYE - 0.1);
    tl.set(castle, { visible: false }, T_EYE);

    // S2 — the eye opens in the dark
    c.shot(T_EYE, orbit({ target: EYE_AT, yaw: 0, pitch: 1, dist: 4.2, fov: 38 }), {
      to: orbit({ target: EYE_AT, yaw: 0, pitch: 0, dist: 3.3, fov: 36 }),
      hold: T_MOONS - T_EYE,
      roll: 0.04,
      rollTo: 0,
    });
    tl.set(eye, { visible: true }, T_EYE);
    tl.to(eye.scale, { y: 1, duration: 0.28, ease: 'power3.out' }, T_EYE + 0.12);
    tl.fromTo(pupil.scale, { x: 2.6 }, { x: 0.42, duration: 0.3, ease: 'expo.out', immediateRender: false }, T_EYE + 0.4);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 0.66 });
      fx.post('chroma', 0.004, 0.3);
      fx.light([EYE_AT[0], EYE_AT[1], EYE_AT[2] + 0.8], { color: PLUM, intensity: 9, distance: 5, duration: 0.9, attack: 0.2 });
    }, [], T_EYE + 0.1);
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.4, rate: 0.8 });
      fx.burst({ count: 1, at: [EYE_AT[0], EYE_AT[1], EYE_AT[2] + 0.05], life: 0.3, size: 1.6, endScale: 1.6, color: PLUM, shape: 'ring', intensity: 1.2 });
    }, [], T_EYE + 0.42);
    c.caption(T_EYE + 0.06, {
      speaker: 'Muzan Kibutsuji',
      line: 'Sono il più vicino alla perfezione.',
      original: '私は限りなく完璧に近い',
      cps: 38,
      hold: 1.0,
    });
    tl.to(eye.scale, { y: 0.02, duration: 0.08, ease: 'power2.in' }, T_MOONS - 0.08);
    tl.set(eye, { visible: false }, T_MOONS);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — wide and low: Muzan towers in the haze, the Upper Moons kneel
    c.shot(T_MOONS, orbit({ target: [0, 2.3, -1.2], yaw: -4, pitch: 3, dist: 8.6, fov: 46 }), {
      to: orbit({ target: [0, 2.4, -1.2], yaw: 3, pitch: 2, dist: 7.6, fov: 46 }),
      hold: T_WHIPS - T_MOONS,
      roll: -0.04,
      rollTo: 0.02,
    });
    const app = c.apparition(T_MOONS + 0.02, {
      look: 'duotone',
      colorA: '#16040C',
      colorB: BONE,
      at: [0, 3.0, -3.8],
      height: 5.1,
      from: 'up',
      in: 0.5,
      hold: 1.55,
      out: 0.3,
      intensity: 1.05,
    });
    tl.call(() => {
      fx.haze(MAGENTA, 0.6, 0.6);
      fx.sfx('mythic_charge', { volume: 0.3, rate: 0.6 });
      fx.light([0, 3.2, -3.0], { color: BONE, intensity: 8, distance: 9, duration: 1.1, attack: 0.35 });
    }, [], T_MOONS);
    moons.forEach((m, i) => {
      const t = T_MOONS + 0.16 + i * 0.07;
      tl.set(m.obj, { visible: true }, t);
      tl.fromTo(m.mat, { opacity: 0 }, { opacity: 1, duration: 0.08, immediateRender: false }, t);
      tl.fromTo(m.obj.position, { y: m.p.y + 0.55 }, { y: m.p.y, duration: 0.16, ease: 'power4.in', immediateRender: false }, t);
      tl.fromTo(m.obj.scale, { x: 0.9, y: 1.12 }, { x: 1, y: 1, duration: 0.2, ease: 'back.out(3)', immediateRender: false }, t + 0.14);
      tl.call(() => {
        fx.burst({
          count: 14,
          at: [m.p.x, 0.05, m.p.z],
          ring: { radius: [0.1, 0.3], axis: 'y' },
          velocity: { radial: [0.6, 1.6], dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.6] },
          life: [0.4, 0.7],
          size: [0.06, 0.12],
          color: ['#2A1620', '#3E2230'],
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.8,
        });
        if (i % 2 === 0) fx.sfx('card_place', { volume: 0.32, rate: 0.7 + i * 0.05 });
      }, [], t + 0.14);
    });
    c.stamp(T_MOONS + 0.34, { text: '上弦', font: 'cjk', x: 0.14, y: 0.3, size: 0.13, color: '#FF7AA6', enter: 'wipe', hold: 0.2, out: 0.1 });

    c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.12,
      from: 'right',
      y: 0.62,
      height: 0.22,
      window: 0.46,
      windowX: 0.6,
      label: '鬼舞辻無惨',
      labelFont: 'cjk',
      sublabel: 'kibutsuji muzan · il re dei demoni',
      colorA: NIGHT,
      colorB: PLUM,
      in: 0.12,
      hold: 0.3,
      out: 0.1,
      seed: 7,
    });
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.36, rate: 0.8 });
    }, [], T_CUTIN + 0.04);

    // S4 — the whips: over P1's row, the tendrils lash out across the table
    c.shot(T_WHIPS, SHOT.overTable(-1, { yaw: -54, pitch: 13, dist: 7.0, fov: 44, target: [0, 1.0, -0.7] }), {
      to: SHOT.overTable(-1, { yaw: -44, pitch: 10, dist: 6.1, fov: 46, target: [0, 1.0, -0.7] }),
      hold: T_SUN - T_WHIPS,
      roll: -0.08,
      rollTo: 0.03,
    });
    tl.to(moons.map((m) => m.mat), { opacity: 0, duration: 0.12 }, T_WHIPS - 0.02);
    tl.call(() => moons.forEach((m) => (m.obj.visible = false)), [], T_WHIPS + 0.12);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_shadow', { volume: 0.8, rate: 0.9 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.6 });
      fx.edgeGlow(MAGENTA, 0.18, 0.25);
      fx.haze('#2A0812', 0.8, 0.3);
    }, [], T_WHIPS);
    whips.forEach((w, i) => {
      const t0 = T_WHIPS + 0.04 + i * 0.05;
      tl.to(w.st, { ext: 1, duration: 0.26, ease: 'power3.in' }, t0);
      tl.call(() => {
        fx.slash([w.t.x, w.t.y + 0.05, w.t.z], {
          color: i % 2 ? PLUM : MAGENTA,
          angle: Math.atan2(w.t.z - w.o.z, w.t.x - w.o.x),
          length: 2.4,
          width: 0.14,
          duration: 0.4,
          intensity: 4,
          facing: 'y',
        });
        fx.burst({
          count: 30,
          at: w.t,
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [2, 5] },
          life: [0.2, 0.45],
          size: [0.02, 0.05],
          color: [PLUM, '#FFC2D6', '#FFFFFF'],
          gravity: 7,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          intensity: 3,
        });
        fx.burst({
          count: 10,
          at: w.t,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.8, 2.2] },
          life: [0.4, 0.7],
          size: [0.05, 0.1],
          color: ['#4A0A1E', '#7A0E36'],
          gravity: 6,
          shape: 'shard',
          blend: 'alpha',
          spin: [-8, 8],
          intensity: 0.8,
        });
        fx.sfx(i % 2 ? 'vfx_slash' : 'clash_hit', { volume: 0.4, rate: 0.85 + i * 0.07 });
      }, [], t0 + 0.26);
      // after the crack, the whips writhe a little shorter, then sway
      tl.to(w.st, { ext: 0.9, duration: 0.3, ease: 'sine.out' }, t0 + 0.3);
    });
    tl.set(body, { visible: true }, T_WHIPS);
    c.ramp(T_CRACK, 0.25, { in: 0.04, hold: 0.24, out: 0.2 });
    c.tableQuake(T_CRACK + 0.02, { height: 0.2, tilt: 0.16, duration: 0.6, stagger: 0.025 });
    tl.call(() => {
      fx.light([-2.5, 1.0, -0.6], { color: PLUM, intensity: 16, distance: 7, duration: 0.6 });
      fx.shake(0.3);
      fx.flash(PLUM, 0.06, 0.2);
    }, [], T_CRACK + 0.02);
    c.focusLines(T_CRACK + 0.02, { color: '#FFC2D6', inner: 0.42, density: 0.9, opacity: 0.4, in: 0.05, hold: 0.32, out: 0.15 });

    // S5 — the sun: dawn light through the light slit, everything burns, he flees in pieces
    c.shot(T_SUN, SHOT.profile(1, { yaw: 66, pitch: 6, dist: 5.2, fov: 42, target: [0, 1.5, -0.8] }), {
      to: SHOT.profile(1, { yaw: 74, pitch: 4, dist: 4.6, fov: 42, target: [0, 1.5, -0.8] }),
      hold: T_HERO_CUT - T_SUN,
      roll: 0.05,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.beam([-8.5, 6.4, -3.2], [0.1, 1.35, -0.9], { color: DAWN, width: 0.5, duration: 0.6, intensity: 4.5, attack: 0.06 });
      fx.beam([-8.5, 6.0, -2.6], [0.4, 0.9, -0.6], { color: '#FFF2C8', width: 0.16, duration: 0.5, intensity: 5, attack: 0.04, delay: 0.03 });
      fx.key({ color: DAWN, intensity: 1.6, angle: 0.4, duration: 0.08 });
      fx.flash(DAWN, 0.18, 0.3);
      fx.light([-0.6, 1.6, -0.8], { color: DAWN, intensity: 24, distance: 8, duration: 0.6 });
      fx.post('exposure', 0.95, 0.08);
      fx.sfx('mythic_laser', { volume: 0.42, rate: 0.7 });
      fx.sfx('vfx_flame', { volume: 0.5, rate: 1.15, delay: 0.04 });
      fleshMat.emissive.set('#FF8A2A');
      fleshMat.emissiveIntensity = 1.6;
    }, [], T_SUN);
    tl.to(app.colorB.value, { r: 1, g: 0.72, b: 0.32, duration: 0.12 }, T_SUN);
    tl.to(app.glitch, { value: 0.55, duration: 0.1 }, T_SUN + 0.04);
    whips.forEach((w, i) => {
      tl.to(w.st, { ext: 0, duration: 0.24, ease: 'power3.in' }, T_SUN + 0.06 + i * 0.02);
    });
    tl.call(() => {
      for (const w of whips) {
        const mid = whipPoint(w, 0.5, new THREE.Vector3());
        fx.burst({
          count: 40,
          at: mid,
          spread: [0.8, 0.3, 0.8],
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.4, 1.4] },
          life: [0.5, 0.9],
          size: [0.02, 0.05],
          color: ['#FF9A3A', '#FFD27A', '#FF5A1F'],
          gravity: -1.2,
          drag: 1,
          shape: 'ember',
          intensity: 3,
        });
      }
    }, [], T_SUN + 0.04);
    tl.set(body, { visible: false }, T_SUN + 0.34);
    tl.set(thorns, { visible: false }, T_SUN + 0.34);
    // 1800 pieces running from the sun
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.38, rate: 1.4 });
      fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.8 });
      fx.burst({
        count: 520,
        at: [0, 1.6, -1.0],
        spread: [0.6, 0.9, 0.4],
        velocity: { radial: [3, 9], dir: [1, 0.2, 0], cone: 1.4, speed: [2, 5] },
        life: [0.35, 0.6],
        size: [0.03, 0.08],
        color: ['#2B0B17', '#4A0A1E', '#7A0E36', '#120308'],
        drag: 1.4,
        gravity: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.burst({
        count: 90,
        at: [0, 1.6, -1.0],
        spread: 0.5,
        velocity: { radial: [4, 8] },
        life: [0.2, 0.35],
        size: [0.012, 0.03],
        color: [PLUM, '#FFC2D6'],
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.8,
      });
      fx.shake(0.22);
    }, [], T_FLEE);
    tl.to(app.reveal, { value: 0, duration: 0.18, ease: 'power2.in' }, T_FLEE);
    c.stamp(T_FLEE + 0.04, { text: 'FUGA.', font: 'syne', x: 0.74, y: 0.66, size: 0.1, color: '#FFE3C0', enter: 'pop', hold: 0.22, out: 0.1, rotate: -4 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — the fragments crawl back out of the shadow and knit into the slab
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.9, pitch: -9, yaw: 9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -6, yaw: 3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    tl.call(() => {
      fx.key({ color: '#B06080', intensity: 0.5, angle: 0.3, duration: 0.15 });
      fx.post('exposure', 0.72, 0.15);
      fx.haze(NIGHT, 1.0, 0.3);
      fx.burst({
        count: 260,
        at: core,
        ring: { radius: [1.6, 3.2], axis: 'z' },
        velocity: { radial: [-7, -4.5], swirl: [0.5, 1.5] },
        life: [0.26, 0.36],
        size: [0.03, 0.07],
        color: ['#2B0B17', '#4A0A1E', '#7A0E36'],
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.burst({
        count: 70,
        at: core,
        ring: { radius: [1.4, 2.6], axis: 'z' },
        velocity: { radial: [-7, -5] },
        life: [0.24, 0.32],
        size: [0.015, 0.03],
        color: [PLUM, MAGENTA],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.2 });
    }, [], T_HERO_CUT);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { scale: 0.35, rot: [0, -Math.PI * 0.5, 0.2], duration: 0.4, ease: 'back.out(1.5)', rotEase: 'expo.out' });
    c.lightsUp(T_LAND, { ambience: 0.26, exposure: 0.95, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.5, rate: 0.75 });
      fx.sfx('clash_hit', { volume: 0.3, rate: 0.7 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: MAGENTA, radius: 3.0, duration: 0.6, facing: 'y', intensity: 2.8 });
      fx.light(core, { color: PLUM, intensity: 16, duration: 0.45 });
      fx.shake(0.22);
      fx.post('chroma', 0, 0.3);
      ctx.slab.pulse(2.6, 0.6);
    }, [], T_LAND + 0.36);

    c.heroFrame(T_HERO, { color: MAGENTA, flash: 0.12, flareColor: '#FFC2D6' });

    // the slit-pupil eyes glint on the slab
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of EYES) {
        portraitPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.14, endScale: 0.3, color: '#FF8FB4', shape: 'star', intensity: 4.6, spin: 1.5 });
        fx.slash(eyeP, { color: PLUM, angle: Math.PI / 2, length: 0.2, width: 0.02, duration: 0.3, intensity: 3.4, facing: 'camera' });
      }
      fx.light(eyeP, { color: PLUM, intensity: 6, duration: 0.3, distance: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.32, rate: 0.75 });
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default demonProgenitor;
