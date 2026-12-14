import * as THREE from 'three/webgpu';
import { abs, atan, color, exp, fract, length, log, mix, mx_noise_float, positionLocal, sin, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, glow, radial } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RAGGI GRAVITAZIONALI // MOSTRO ZERO — King Ghidorah (Godzilla)       ~5.8 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Godzilla's cutscene (atomic-breath) is a kaiju walking into a miniature city: blue, terrestrial, one beam.
 *  Ghidorah is the opposite — he comes FROM THE SKY, he is gold, he has three of everything, and he laughs.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.70  «LA METEORA»  Low, looking up into the dark over the vault: a burning golden meteorite streaks
 *                down out of the black (the 1964 film: Ghidorah arrives inside a meteor) and slams into the
 *                pedestal — flash, crater, every slab on the table jumps. Caption, the Venusian's prophecy:
 *                «Cinquemila anni fa ha distrutto Venere.»
 *  S2 0.70–1.42  «IL CRATERE»  Close on the pedestal: the black rock smokes in its crater, molten gold seams
 *                pulse — THREE heartbeats, louder each time — then it cracks open and a column of golden fire
 *                erupts, lightning crawling up it.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.42–2.26  «L'URAGANO»  Wide and low: a HURRICANE has opened behind the vault, lightning in its eye; inside,
 *                the silhouette of the three-headed dragon spreads its wings and the sky goes dark (King of the
 *                Monsters' "storm that follows him"). Out of a lightning flash GHIDORAH materialises, gold on black
 *                (duotone apparition). «Mostro Zero. Non è di questo pianeta.» Then THE LAUGH — the trilling,
 *                metallic cackle: KRA · KRA · KRA in rhythm, one per head, and a CUT-IN on the three heads.
 *  S4 2.26–3.26  «INRYOKU KŌSEN»  Three-quarter wide: the GRAVITY BEAMS — three golden ZIG-ZAG rays (one per
 *                mouth) rake the table (the character's SFX), blasts along their paths, and where they pass the
 *                slabs lose their weight and FLOAT (anti-gravity, the Showa beams' calling card). Speed ramp on the
 *                first impacts. 引力光線.
 *  S5 3.26–3.96  «RIGENERAZIONE»  Medium on the heads: a bolt from the storm SEVERS the middle neck — a white-hot
 *                cut, gold sparks, the head torn into black smoke — and the gold flows back and the head GROWS BACK
 *                (KOTM's regenerating head) with a flash. The three mouths light up again.
 *
 *  III · HERO FRAME
 *  S6 3.96–5.86  Low hero angle: the three beams converge from the heads into a gravity well over the pedestal
 *                and the slab spins down out of it; the floating slabs fall back into their wells. HERO FRAME +
 *                title at 4.36. The giant fades with the storm; the three heads on the slab glint one after the
 *                other with the last KRA-KRA-KRA. settle 5.62 → 5.84.
 *
 *  Source nods: the meteorite arrival (1964) · «destroyed Venus 5000 years ago» · the hurricane and lightning
 *  that follow him (2019) · «Monster Zero» · the three heads and the cackling metallic laugh · the zig-zag golden
 *  gravity beams that make everything float · the head that grows back.
 */

const GOLD = '#F2B92B';
const GOLD_HOT = '#FFE58A';
const GOLD_DEEP = '#8A5A0C';
const WHITE_HOT = '#FFFBEA';
const STORM = '#14161C';
const STORM_LIT = '#9FA8C4';

/** Timeline beats (s). */
const T_METEOR = 0.06;
const T_IMPACT = 0.6;
const T_CRATER = 0.7;
const T_BEAT = [0.86, 1.02, 1.16] as const;
const T_ERUPT = 1.26;
const T_STORM = 1.42;
const T_WINGS = 1.5;
const T_GHIDORAH = 1.72;
const T_LAUGH = 1.98;
const T_BEAMS_CUT = 2.26;
const T_FIRE = 2.34;
const T_REGEN_CUT = 3.26;
const T_SEVER = 3.36;
const T_REGROW = 3.62;
const T_HERO_CUT = 3.96;
const T_FORM = 3.98;
const T_LAND = 4.32;
const T_HERO = 4.36;
const T_GLINT = 4.86;
const T_SETTLE = 5.62;

/** Portrait calibration (public/assets/portraits/king-ghidorah.webp, 640 × 768, px from the top-left). */
const IMG_W = 640;
const IMG_H = 768;
/** The three mouths (top head, middle head reaching left, bottom head) and the three eyes. */
const MOUTHS: readonly (readonly [number, number])[] = [
  [84, 292],
  [14, 428],
  [86, 500],
];
const EYES: readonly (readonly [number, number])[] = [
  [82, 247],
  [37, 390],
  [107, 470],
];
/** Where the middle neck is cut, and where its head regrows. */
const NECK_CUT: readonly [number, number] = [132, 352];
const MID_HEAD: readonly [number, number] = [40, 405];
/** Cut-in: the three heads together. */
const HEADS_FOCUS: readonly [number, number] = [0.17, 0.5];

/** Apparition placement (facing +z, never re-oriented: the mouths stay where the beams start). */
const APP_AT: readonly [number, number, number] = [1.75, 3.55, -3.7];
const APP_H = 5.6;

const PEDESTAL_HIT = new THREE.Vector3(0, 0.62, -0.55);
const METEOR_FROM = new THREE.Vector3(6.2, 10.5, -7.5);
const STORM_AT = new THREE.Vector3(0.4, 5.6, -8.5);
const SIL_AT = new THREE.Vector3(0.4, 5.4, -7.2);

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));
}

/**
 * The hurricane: a vast spiral of storm cloud seen face-on behind the vault, arms winding into a calm eye that
 * glows gold. `flash` lights the cloud from inside (lightning), `dark` swallows the eye (the wings over the sky).
 */
function makeStorm(fx: FxScope): { mesh: THREE.Mesh; amp: FU; flash: FU; dark: FU } {
  const amp = uniform(0);
  const flash = uniform(0);
  const dark = uniform(0);
  const t = fx.vfx.simTime;
  const W = 34;
  const H = 20;
  const p = uv().sub(vec2(0.5, 0.52)).mul(vec2(W / H, 1)).mul(2.0);
  const r = length(p).max(1e-3);
  const ang = atan(p.y, p.x);
  // log-spiral arms turning slowly around the eye (two arms: seamless at ±π)
  const arm = ang.mul(2.0).add(log(r).mul(3.2)).sub(t.mul(0.9));
  const bands = sin(arm).mul(0.5).add(0.5);
  const turb = mx_noise_float(vec3(p.x.mul(1.6), p.y.mul(1.6), t.mul(0.25))).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(sin(arm).mul(1.4), r.mul(5.0).sub(t.mul(0.6)), 3.1)).mul(0.5).add(0.5);
  const cloud = bands.mul(0.55).add(turb.mul(0.45)).mul(fine.mul(0.6).add(0.55));
  const eye = smoothstep(0.42, 0.06, r);
  const wall = smoothstep(0.18, 0.5, r).mul(smoothstep(1.4, 0.5, r));
  const edge = smoothstep(0.0, 0.16, uv().x).mul(smoothstep(1.0, 0.84, uv().x)).mul(smoothstep(0.0, 0.2, uv().y)).mul(smoothstep(1.0, 0.82, uv().y));
  const lit = flash.mul(cloud.mul(1.4).add(0.2));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const rim = smoothstep(0.1, 0.0, abs(r.sub(0.34))).mul(dark.oneMinus());
  mat.colorNode = mix(color(STORM), color(STORM_LIT), cloud.pow(1.6).mul(0.7).add(lit.mul(0.7)).min(1.0))
    .add(color(GOLD).mul(eye.mul(dark.oneMinus()).mul(2.4)))
    .add(color(GOLD_HOT).mul(rim.mul(cloud).mul(1.6)))
    .add(color(GOLD_DEEP).mul(wall.mul(cloud).mul(0.6)));
  mat.opacityNode = cloud.mul(0.75).add(0.25).mul(edge).max(eye.mul(0.9).mul(edge)).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(W, H)), mat));
  mesh.position.copy(STORM_AT);
  mesh.renderOrder = -6;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, flash, dark };
}

/**
 * One gravity beam: a regular golden ZIG-ZAG (triangle wave) that races from the mouth to the target, with a
 * crackling wobble, a hot white core and a gold sheath. Drawn on a strip that turns about its own axis to face
 * the camera (`aim()` every frame).
 */
function makeZigzag(fx: FxScope, seed: number): { mesh: THREE.Mesh; amp: FU; head: FU; lenU: FU } {
  const amp = uniform(0);
  const head = uniform(0);
  const lenU = uniform(8);
  const t = fx.vfx.simTime;
  const u = uv().x.sub(0.5);
  const v = uv().y;
  const ph = v.mul(lenU).sub(t.mul(7.0)).add(seed);
  const tri = abs(fract(ph).sub(0.5)).mul(2.0).sub(0.5);
  const wob = mx_noise_float(vec3(v.mul(lenU.mul(0.7)), t.mul(16.0), seed)).mul(0.09);
  const xc = tri.mul(0.56).add(wob);
  const d = abs(u.sub(xc));
  const core = smoothstep(0.05, 0.008, d);
  const sheath = exp(d.mul(-15.0)).mul(0.6);
  const halo = exp(abs(u).mul(-6.0)).mul(0.16);
  const flick = mx_noise_float(vec3(t.mul(28.0), seed, 0.5)).mul(0.4).add(0.85);
  const grow = smoothstep(head, head.sub(0.05), v);
  const ends = smoothstep(0.0, 0.02, v);
  const mat = additiveMat(fx);
  mat.colorNode = mix(color(GOLD), color(WHITE_HOT), core).mul(core.mul(1.6).add(2.2)).mul(flick);
  mat.opacityNode = core.add(sheath).add(halo).mul(grow).mul(ends).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1, 1)), mat));
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, head, lenU };
}

/**
 * The meteorite: a lumpy black rock (displaced icosahedron) whose seams glow molten gold; `heat` drives the seams.
 */
function makeMeteor(fx: FxScope): { mesh: THREE.Mesh; heat: FU } {
  const heat = uniform(1);
  const geo = fx.track(new THREE.IcosahedronGeometry(0.3, 3));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const k = 1 + 0.16 * Math.sin(n.x * 5.1 + n.y * 2.3) * Math.cos(n.z * 4.4 - n.x * 1.7) + 0.07 * Math.sin(n.y * 11.0 + n.z * 7.0);
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y * 0.9, v.z);
  }
  geo.computeVertexNormals();
  const pl = positionLocal;
  const rock = mx_noise_float(pl.mul(7.0)).mul(0.5).add(0.5);
  const seams = abs(mx_noise_float(pl.mul(6.5).add(vec3(1.7, 0.3, 2.9))));
  const crack = smoothstep(0.09, 0.0, seams);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = mix(color('#120C08'), color('#3A2A1C'), rock).add(mix(color(GOLD), color(WHITE_HOT), crack.mul(heat.mul(0.5)).min(1.0)).mul(crack.mul(heat).mul(2.6)));
  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.renderOrder = 12;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, heat };
}

/**
 * The silhouette in the storm: the three-headed, two-tailed dragon with its wings spread over the sky — black,
 * rimmed in gold by the light of the eye behind it.
 */
function drawSilhouette(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const body = h * 0.6;
  glow(c, 'rgba(255,200,90,0.9)', w * 0.012, () => {
    c.fillStyle = '#07060A';
    c.strokeStyle = '#07060A';
    // wings: arm up and out to the wrist, four finger spars, scalloped membrane between them
    for (const s of [-1, 1]) {
      const wrist: [number, number] = [cx + s * w * 0.3, h * 0.14];
      c.beginPath();
      c.moveTo(cx + s * w * 0.04, body - h * 0.06);
      c.quadraticCurveTo(cx + s * w * 0.16, h * 0.16, wrist[0], wrist[1]);
      const tips: [number, number][] = [
        [cx + s * w * 0.49, h * 0.05],
        [cx + s * w * 0.47, h * 0.36],
        [cx + s * w * 0.38, h * 0.6],
        [cx + s * w * 0.24, h * 0.74],
      ];
      c.lineTo(tips[0]![0], tips[0]![1]);
      let prev = tips[0]!;
      for (let i = 1; i < tips.length; i++) {
        const tp = tips[i]!;
        const mx = (prev[0] + tp[0]) / 2 - s * w * 0.05;
        const my = (prev[1] + tp[1]) / 2;
        c.quadraticCurveTo(mx, my, tp[0], tp[1]);
        prev = tp;
      }
      c.quadraticCurveTo(cx + s * w * 0.12, h * 0.7, cx + s * w * 0.05, body + h * 0.06);
      c.closePath();
      c.fill();
      // the spars, thicker than the membrane
      c.lineWidth = w * 0.006;
      for (const tp of tips) {
        c.beginPath();
        c.moveTo(wrist[0], wrist[1]);
        c.lineTo(tp[0], tp[1]);
        c.stroke();
      }
    }
    // body and the two tails
    c.beginPath();
    c.ellipse(cx, body, w * 0.06, h * 0.16, 0, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = w * 0.018;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(cx + s * w * 0.02, body + h * 0.12);
      c.bezierCurveTo(cx + s * w * 0.03, h * 0.9, cx + s * w * 0.12, h * 0.94, cx + s * w * 0.2, h * 0.99);
      c.stroke();
    }
    // three long necks, each ending in a horned head
    const heads: [number, number, number][] = [
      [cx - w * 0.1, h * 0.2, -0.5],
      [cx, h * 0.08, 0],
      [cx + w * 0.1, h * 0.2, 0.5],
    ];
    for (const [hx, hy, tilt] of heads) {
      c.lineWidth = w * 0.016;
      c.beginPath();
      c.moveTo(cx + (hx - cx) * 0.25, body - h * 0.12);
      c.bezierCurveTo(cx + (hx - cx) * 0.6, body - h * 0.3, hx - tilt * w * 0.03, hy + h * 0.16, hx, hy + h * 0.03);
      c.stroke();
      c.save();
      c.translate(hx, hy);
      c.rotate(tilt * 0.6);
      c.beginPath();
      c.ellipse(0, 0, w * 0.014, h * 0.04, 0, 0, Math.PI * 2);
      c.fill();
      // crown of horns
      c.lineWidth = w * 0.004;
      for (const a of [-0.5, -0.2, 0.2, 0.5]) {
        c.beginPath();
        c.moveTo(Math.sin(a) * w * 0.01, -h * 0.02);
        c.lineTo(Math.sin(a) * w * 0.03, -h * 0.09);
        c.stroke();
      }
      c.restore();
    }
  });
  // the eyes catch the light (three pairs)
  c.fillStyle = '#FFD860';
  for (const [hx, hy] of [
    [cx - w * 0.1, h * 0.2],
    [cx, h * 0.08],
    [cx + w * 0.1, h * 0.2],
  ] as const) {
    c.fillRect(hx - w * 0.008, hy + h * 0.005, w * 0.004, h * 0.008);
    c.fillRect(hx + w * 0.004, hy + h * 0.005, w * 0.004, h * 0.008);
  }
}

const gravityBeam: CinematicDef = {
  id: 'gravity-beam',
  title: 'RAGGI GRAVITAZIONALI // MOSTRO ZERO',
  subtitle: 'King Ghidorah — Mostro Zero: non è di questo pianeta',
  owner: 'king-ghidorah',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const cam = fx.camera;
    const camPos = new THREE.Vector3();

    // slabs on the table, with the pose they must return to
    const adrift = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const storm = makeStorm(fx);
    const meteor = makeMeteor(fx);
    meteor.mesh.position.copy(METEOR_FROM);
    const fireballTex = canvasTex(
      { fx },
      (cc, w, h) => {
        radial(cc, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(255,250,225,1)'],
          [0.18, 'rgba(255,214,110,0.9)'],
          [0.45, 'rgba(242,150,30,0.35)'],
          [1, 'rgba(0,0,0,0)'],
        ]);
      },
      128,
      1,
    );
    const fireballMat = spriteMat({ fx }, fireballTex, { blend: 'add', opacity: 1 });
    const fireball = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(2.2, 2.2)), fireballMat));
    fireball.renderOrder = 13;
    fireball.frustumCulled = false;
    fireball.visible = false;

    const silTex = canvasTex({ fx }, drawSilhouette, 1024, 0.55);
    const silMat = spriteMat({ fx }, silTex, { blend: 'alpha', opacity: 0 });
    const sil = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(13, 13 * 0.55)), silMat));
    sil.position.copy(SIL_AT);
    sil.renderOrder = -5;
    sil.frustumCulled = false;
    sil.visible = false;

    // a ring of crater glow on the pedestal (alpha-free additive disc drawn on a canvas)
    const craterTex = canvasTex(
      { fx },
      (cc, w, h) => {
        radial(cc, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(255,240,180,1)'],
          [0.25, 'rgba(242,185,43,0.85)'],
          [0.6, 'rgba(160,80,10,0.35)'],
          [1, 'rgba(0,0,0,0)'],
        ]);
      },
      256,
      1,
    );
    const craterMat = spriteMat({ fx }, craterTex, { blend: 'add', opacity: 0 });
    const crater = fx.add(new THREE.Mesh(fx.track(new THREE.PlaneGeometry(1.1, 1.1)), craterMat));
    crater.position.set(disc.x, disc.y + 0.03, disc.z);
    crater.rotation.x = -Math.PI / 2;
    crater.renderOrder = 6;
    crater.visible = false;

    const beams = [makeZigzag(fx, 0.0), makeZigzag(fx, 0.37), makeZigzag(fx, 0.71)];
    const mouthW = MOUTHS.map(() => new THREE.Vector3());
    const targets = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const BEAM_W = 0.62;

    // zig-zag strips: placed from the live mouth positions to the live targets every frame
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const crs = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const qa = new THREE.Quaternion();
    let app: ReturnType<typeof c.apparition> | null = null;
    const mouthOf = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const [mx, my] = MOUTHS[i]!;
      if (!app) return out.set(APP_AT[0] + (mx / IMG_W - 0.5) * APP_H * (IMG_W / IMG_H), APP_AT[1] + (0.5 - my / IMG_H) * APP_H, APP_AT[2] + 0.05);
      const m = app.mesh;
      return out.set(m.position.x + (mx / IMG_W - 0.5) * app.width * m.scale.x, m.position.y + (0.5 - my / IMG_H) * app.height * m.scale.y, m.position.z + 0.05);
    };
    const imgPoint = (p: readonly [number, number], out: THREE.Vector3): THREE.Vector3 => {
      const w = app ? app.width : APP_H * (IMG_W / IMG_H);
      return out.set(APP_AT[0] + (p[0] / IMG_W - 0.5) * w, APP_AT[1] + (0.5 - p[1] / IMG_H) * APP_H, APP_AT[2] + 0.06);
    };
    fx.onUpdate(() => {
      camPos.setFromMatrixPosition(cam.matrixWorld);
      for (let i = 0; i < 3; i++) {
        const b = beams[i]!;
        if (!b.mesh.visible) continue;
        const a = mouthOf(i, mouthW[i]!);
        const tg = targets[i]!;
        dir.subVectors(tg, a);
        const len = dir.length();
        if (len < 1e-4) continue;
        dir.divideScalar(len);
        b.mesh.position.addVectors(a, tg).multiplyScalar(0.5);
        q.setFromUnitVectors(up, dir);
        nrm.set(0, 0, 1).applyQuaternion(q);
        toCam.subVectors(camPos, b.mesh.position);
        toCam.addScaledVector(dir, -toCam.dot(dir));
        if (toCam.lengthSq() > 1e-8) {
          toCam.normalize();
          crs.crossVectors(nrm, toCam);
          q.premultiply(qa.setFromAxisAngle(dir, Math.atan2(crs.dot(dir), nrm.dot(toCam))));
        }
        b.mesh.quaternion.copy(q);
        b.mesh.scale.set(BEAM_W, len, 1);
        b.lenU.value = len / 0.46;
      }
      meteor.mesh.rotation.x += 0.09;
      meteor.mesh.rotation.y += 0.05;
      fireball.position.copy(meteor.mesh.position);
      fireball.quaternion.copy(cam.quaternion);
    });

    // beam targets on the table: P2's row, P1's row, the front of the table (swept across while they fire)
    const tgtTop0 = new THREE.Vector3(2.6, 0.12, -0.4);
    const tgtTop1 = new THREE.Vector3(6.6, 0.12, 0.6);
    const tgtMid0 = new THREE.Vector3(-2.4, 0.12, -0.7);
    const tgtMid1 = new THREE.Vector3(-6.6, 0.12, 0.4);
    const tgtBot0 = new THREE.Vector3(1.4, 0.1, 1.5);
    const tgtBot1 = new THREE.Vector3(-1.6, 0.1, 1.7);
    targets[0]!.copy(tgtTop0);
    targets[1]!.copy(tgtMid0);
    targets[2]!.copy(tgtBot0);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.6, key: 0.08, duration: 0.3 });
    c.caption(0.14, { speaker: 'La Venusiana', line: 'Cinquemila anni fa ha distrutto Venere.', cps: 40, hold: 0.42 });

    // S1 — THE METEOR: from low, looking up into the dark; it streaks down onto the pedestal
    c.shot(0, orbit({ target: [2.2, 4.6, -3.6], yaw: -14, pitch: -16, dist: 7.4, fov: 52 }), {
      to: orbit({ target: [0.4, 1.6, -1.0], yaw: -8, pitch: -4, dist: 7.0, fov: 48 }),
      hold: T_CRATER,
      roll: -0.06,
      rollTo: 0.02,
      ease: 'power2.in',
    });
    let meteorTrail: ((fade?: number) => void) | null = null;
    let meteorFire: (() => void) | null = null;
    tl.set([meteor.mesh, fireball], { visible: true }, T_METEOR);
    tl.set(fireball, { visible: false }, T_IMPACT);
    tl.fromTo(
      meteor.mesh.position,
      { x: METEOR_FROM.x, y: METEOR_FROM.y, z: METEOR_FROM.z },
      { x: PEDESTAL_HIT.x, y: PEDESTAL_HIT.y, z: PEDESTAL_HIT.z, duration: T_IMPACT - T_METEOR, ease: 'power2.in', immediateRender: false },
      T_METEOR,
    );
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.6, rate: 0.55 });
      fx.sfx('vfx_flame', { volume: 0.35, rate: 0.7, delay: 0.1 });
      meteorTrail = fx.trail(meteor.mesh, { color: GOLD, width: 0.34, length: 26, intensity: 3.2 });
      meteorFire = fx.stream({
        rate: 220,
        count: 0,
        at: meteor.mesh.position,
        spread: 0.18,
        velocity: { dir: [0.5, 0.8, -0.3], cone: 0.5, speed: [0.4, 1.4] },
        life: [0.25, 0.5],
        size: [0.04, 0.11],
        endScale: 0.2,
        color: [GOLD, GOLD_HOT, '#FF8A1E'],
        shape: 'ember',
        intensity: 3,
      });
      fx.light(meteor.mesh.position, { color: GOLD, intensity: 18, distance: 7, duration: 0.6, attack: 0.3 });
      fx.burst({ count: 70, at: [2.5, 8.5, -9], spread: [9, 4, 1], velocity: { speed: [0, 0.02] }, life: [0.7, 0.9], size: [0.03, 0.07], endScale: 1, color: ['#FFFFFF', '#FFE9B8', '#CFD8FF'], shape: 'star', intensity: 2.2 });
    }, [], T_METEOR);
    // IMPACT
    c.tableQuake(T_IMPACT + 0.01, { height: 0.16, tilt: 0.12, duration: 0.5, stagger: 0.02 });
    tl.call(() => {
      meteorFire?.();
      meteorTrail?.(0.2);
      fx.sfx('mythic_explosion', { volume: 0.7, rate: 0.75 });
      fx.sfx('clash_hit', { volume: 0.5, rate: 0.6 });
      fx.flash(GOLD_HOT, 0.4, 0.22);
      fx.shake(0.55);
      fx.hitStop(0.06, 0.05);
      fx.light(PEDESTAL_HIT, { color: GOLD, intensity: 18, distance: 9, duration: 0.5 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: GOLD, radius: 4.5, duration: 0.6, facing: 'y', intensity: 3.4, thickness: 0.05 });
      fx.crack([disc.x, disc.y + 0.02, disc.z], { color: GOLD, radius: 0.8, duration: 0.9, intensity: 1.3, scale: 4.2 });
      fx.burst({ count: 120, at: PEDESTAL_HIT, spread: 0.2, velocity: { dir: [0, 1, 0], cone: 1.2, speed: [2, 6] }, life: [0.4, 0.8], size: [0.02, 0.05], color: [GOLD, GOLD_HOT, '#FF8A1E'], shape: 'spark', stretch: 0.05, gravity: 6, drag: 1.2, intensity: 3.4 });
      fx.burst({ count: 40, at: PEDESTAL_HIT, spread: 0.3, velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.5, 3.5] }, life: [0.6, 1.0], size: [0.05, 0.12], color: ['#2A2018', '#45362A', '#16100C'], shape: 'shard', spin: [-10, 10], gravity: 7, drag: 0.6, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 26, at: PEDESTAL_HIT, spread: 0.4, velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 0.9] }, life: [1.0, 1.4], size: [0.3, 0.6], endScale: 1.8, color: ['#3A322C', '#2A2420'], shape: 'smoke', blend: 'alpha', intensity: 0.7 });
    }, [], T_IMPACT);
    tl.set(crater, { visible: true }, T_IMPACT);
    tl.fromTo(craterMat, { opacity: 0 }, { opacity: 0.5, duration: 0.08, immediateRender: false }, T_IMPACT);
    tl.to(craterMat, { opacity: 0.14, duration: 0.3 }, T_IMPACT + 0.1);
    tl.to(meteor.heat, { value: 0.9, duration: 0.25 }, T_IMPACT + 0.05);

    // S2 — THE CRATER: close on the smoking rock; three heartbeats, then it cracks open
    const pT: [number, number, number] = [PEDESTAL_HIT.x, PEDESTAL_HIT.y + 0.05, PEDESTAL_HIT.z];
    c.shot(T_CRATER, orbit({ target: pT, yaw: 20, pitch: 17, dist: 3.1, fov: 40 }), {
      to: orbit({ target: pT, yaw: 12, pitch: 12, dist: 2.5, fov: 40 }),
      hold: T_STORM - T_CRATER,
      roll: 0.05,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.stream({ rate: 30, duration: 0.6, count: 0, at: PEDESTAL_HIT, spread: 0.25, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.25, 0.6] }, life: [0.8, 1.1], size: [0.18, 0.36], endScale: 2.2, color: ['#3A322C', '#4A4038'], shape: 'smoke', blend: 'alpha', intensity: 0.55 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.55 });
    }, [], T_CRATER);
    T_BEAT.forEach((tb, i) => {
      const k = 0.7 + i * 0.25;
      tl.to(meteor.heat, { value: 1.2 + i * 0.5, duration: 0.04, ease: 'power3.out' }, tb);
      tl.to(meteor.heat, { value: 0.6 + i * 0.15, duration: 0.12, ease: 'power2.in' }, tb + 0.04);
      tl.to(meteor.mesh.scale, { x: 1 + 0.05 * k, y: 1 + 0.05 * k, z: 1 + 0.05 * k, duration: 0.04, yoyo: true, repeat: 1, ease: 'power2.out' }, tb);
      tl.to(craterMat, { opacity: 0.22 + i * 0.1, duration: 0.04, yoyo: true, repeat: 1 }, tb);
      tl.call(() => {
        fx.sfx('clash_hit', { volume: 0.22 + i * 0.12, rate: 0.42 + i * 0.03 });
        fx.light(PEDESTAL_HIT, { color: GOLD, intensity: 4 + i * 3, distance: 3, duration: 0.18 });
        fx.shock(PEDESTAL_HIT, { strength: 0.012 + i * 0.008, duration: 0.3, radius: 0.4 });
      }, [], tb);
    });
    // ERUPTION
    tl.call(() => {
      meteor.mesh.visible = false;
      fx.sfx('vfx_flame', { volume: 0.6, rate: 0.85 });
      fx.sfx('vfx_lightning', { volume: 0.45, rate: 0.9 });
      fx.pillar([disc.x, disc.y, disc.z], { color: GOLD, radius: 0.4, height: 9, duration: 0.5, intensity: 2.8, swirl: 1.4 });
      fx.flash(GOLD_HOT, 0.18, 0.12);
      fx.shake(0.32);
      fx.light(PEDESTAL_HIT, { color: GOLD_HOT, intensity: 26, distance: 8, duration: 0.5 });
      fx.burst({ count: 30, at: PEDESTAL_HIT, spread: 0.1, velocity: { radial: [2, 5] }, life: [0.5, 0.8], size: [0.05, 0.12], color: ['#1A140E', '#3A2A1C'], shape: 'shard', spin: [-12, 12], gravity: 6, blend: 'alpha', intensity: 1 });
      fx.burst({ count: 140, at: PEDESTAL_HIT, spread: 0.2, velocity: { dir: [0, 1, 0], cone: 0.3, speed: [3, 8] }, life: [0.3, 0.6], size: [0.02, 0.05], color: [GOLD, GOLD_HOT, WHITE_HOT], shape: 'spark', stretch: 0.06, drag: 1, intensity: 3.6 });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        fx.bolt([disc.x, disc.y + 0.3, disc.z], [disc.x + Math.cos(a) * 0.5, disc.y + 3.6, disc.z + Math.sin(a) * 0.5], { color: GOLD_HOT, jitter: 0.12, branches: 1, width: 0.02, duration: 0.3, intensity: 5, delay: i * 0.05 });
      }
    }, [], T_ERUPT);
    tl.to(craterMat, { opacity: 0, duration: 0.5 }, T_ERUPT + 0.1);
    tl.set(crater, { visible: false }, T_ERUPT + 0.62);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE HURRICANE: wide and low, the storm behind the vault, the silhouette spreads its wings
    c.shot(T_STORM, orbit({ target: [0.6, 4.1, -4.0], yaw: 5, pitch: -8, dist: 9.4, fov: 50 }), {
      to: orbit({ target: [0.6, 3.8, -4.0], yaw: 1, pitch: -5, dist: 8.2, fov: 50 }),
      hold: T_BEAMS_CUT - T_STORM,
      roll: 0.03,
      rollTo: -0.01,
    });
    tl.set(storm.mesh, { visible: true }, T_STORM);
    tl.fromTo(storm.amp, { value: 0 }, { value: 1, duration: 0.2, immediateRender: false }, T_STORM);
    tl.call(() => {
      fx.haze('#3A3020', 1.1, 0.5);
      fx.ambience(0.06, 0.3);
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.7 });
      // the wind of the hurricane, swirling round the vault
      fx.stream({ rate: 140, duration: 2.2, count: 0, at: [0, 2.2, -1.4], ring: { radius: [2.5, 6.5], axis: 'y' }, velocity: { swirl: [3, 6], dir: [0, 1, 0], speed: [0.1, 0.4] }, life: [0.5, 0.9], size: [0.012, 0.03], color: ['#C9C2B0', '#8E8678', GOLD_HOT], shape: 'spark', stretch: 0.05, intensity: 1.6 });
    }, [], T_STORM);
    // lightning in the storm (each strike lights the clouds from inside)
    const strikes = [T_STORM + 0.04, T_STORM + 0.26, T_GHIDORAH - 0.02, T_LAUGH + 0.12];
    strikes.forEach((ts, i) => {
      tl.to(storm.flash, { value: 1, duration: 0.02 }, ts);
      tl.to(storm.flash, { value: 0.2, duration: 0.05 }, ts + 0.04);
      tl.to(storm.flash, { value: 0.8, duration: 0.02 }, ts + 0.1);
      tl.to(storm.flash, { value: 0, duration: 0.18 }, ts + 0.13);
      tl.call(() => {
        const x = (i % 2 ? 1 : -1) * (2.5 + i * 1.2);
        fx.bolt([x * 0.6, 10.5, -7.6], [x, 0.4 + (i === 2 ? 3.5 : 0), -3.2 - (i % 2) * 1.4], { color: '#FFF0C0', jitter: 0.1, branches: 3, width: 0.035, duration: 0.24, intensity: 6 });
        fx.sfx(i === 2 ? 'mythic_thunder' : 'vfx_lightning', { volume: i === 2 ? 0.45 : 0.4, rate: 0.85 + i * 0.05 });
        fx.light([x, 6, -4], { color: '#FFF2D0', intensity: 20, distance: 16, duration: 0.25 });
      }, [], ts);
    });
    // the wings spread over the sky — the eye of the storm goes dark
    tl.set(sil, { visible: true }, T_WINGS);
    tl.fromTo(silMat, { opacity: 0 }, { opacity: 1, duration: 0.16, immediateRender: false }, T_WINGS);
    tl.fromTo(sil.scale, { x: 0.22, y: 0.8 }, { x: 1, y: 1, duration: 0.34, ease: 'back.out(1.3)', immediateRender: false }, T_WINGS);
    tl.to(storm.dark, { value: 0.75, duration: 0.3 }, T_WINGS + 0.05);
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.75, rate: 0.6 });
      fx.burst({ count: 90, at: [0.4, 4.2, -6.4], spread: [4, 1, 0.5], velocity: { radial: [2, 5] }, life: [0.5, 0.8], size: [0.02, 0.05], color: ['#C9C2B0', GOLD_HOT], shape: 'spark', stretch: 0.06, intensity: 1.6 });
      for (const a of adrift) fx.jolt(a.g, { height: 0.04, tilt: 0.08, duration: 0.45, delay: Math.random() * 0.1 });
    }, [], T_WINGS);
    // a wingbeat
    tl.to(sil.scale, { y: 0.9, duration: 0.12, yoyo: true, repeat: 1, ease: 'sine.inOut' }, T_WINGS + 0.34);
    tl.to(silMat, { opacity: 0, duration: 0.3 }, T_GHIDORAH + 0.15);
    tl.set(sil, { visible: false }, T_GHIDORAH + 0.5);
    c.caption(T_WINGS + 0.06, { speaker: 'Monarch', line: 'Mostro Zero. Non è di questo pianeta.', cps: 42, hold: 0.36 });

    // GHIDORAH materialises out of the lightning
    app = c.apparition(T_GHIDORAH, {
      look: 'duotone',
      colorA: '#2A1806',
      colorB: '#FFE7A0',
      at: APP_AT,
      height: APP_H,
      facing: 'z',
      feather: 0,
      from: 'noise',
      in: 0.32,
      hold: 2.3,
      out: 0.5,
      intensity: 1.35,
    });
    tl.to(app.glitch, { value: 0.45, duration: 0.03 }, T_GHIDORAH);
    tl.to(app.glitch, { value: 0, duration: 0.2 }, T_GHIDORAH + 0.06);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_thunder', { volume: 0.5, rate: 0.8 });
      fx.flash('#FFF2D0', 0.22, 0.14);
      fx.light([0.4, 4, -3], { color: GOLD_HOT, intensity: 14, distance: 10, duration: 1.0, attack: 0.25 });
    }, [], T_GHIDORAH);

    // THE LAUGH: KRA · KRA · KRA — one per head, a metallic crack each
    const laughP = new THREE.Vector3();
    for (let i = 0; i < 3; i++) {
      const t = T_LAUGH + i * 0.09;
      c.stamp(t, { text: 'KRA', font: 'archivo', x: 0.28 + i * 0.13, y: 0.17 + (i % 2) * 0.07, size: 0.085, rotate: -8 + i * 8, color: GOLD_HOT, enter: 'pop', hold: 0.2 - i * 0.04, out: 0.08 });
      tl.call(() => {
        fx.sfx('clash_crack', { volume: 0.42, rate: 1.5 + i * 0.12, duration: 0.14 });
        fx.sfx('vfx_mech', { volume: 0.2, rate: 1.6 + i * 0.1, duration: 0.08 });
        imgPoint(EYES[i]!, laughP);
        fx.burst({ count: 1, at: laughP, life: 0.2, size: 0.4, endScale: 0.3, color: GOLD_HOT, shape: 'star', intensity: 4, spin: 2 });
      }, [], t);
    }
    const band = c.cutIn(T_LAUGH + 0.02, {
      focus: HEADS_FOCUS,
      zoom: 0.34,
      from: 'right',
      y: 0.7,
      height: 0.26,
      window: 0.42,
      windowX: 0.42,
      look: 'color',
      label: 'キングギドラ',
      labelFont: 'cjk',
      sublabel: 'king ghidorah · il drago a tre teste',
      colorA: '#1A1004',
      colorB: GOLD_HOT,
      in: 0.08,
      hold: 0.2,
      out: 0.08,
      seed: 3,
    });
    EYES.forEach(([ex, ey], i) => {
      const p = band.toWindow(ex / IMG_W, ey / IMG_H);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '26px',
          height: '14px',
          marginLeft: '-13px',
          marginTop: '-7px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, #FFFFFF 0%, rgba(255,226,120,0.95) 30%, rgba(242,185,43,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.3, duration: 0.05, ease: 'power3.out', immediateRender: false }, T_LAUGH + 0.06 + i * 0.09);
      tl.to(g, { opacity: 0.5, scale: 1, duration: 0.12 }, T_LAUGH + 0.12 + i * 0.09);
    });

    // S4 — THE GRAVITY BEAMS: three zig-zag rays from the three mouths rake the table
    c.shot(T_BEAMS_CUT, orbit({ target: [0.2, 1.9, -1.4], yaw: -30, pitch: 3, dist: 9.4, fov: 52 }), {
      to: orbit({ target: [0.0, 1.8, -1.2], yaw: -22, pitch: 2, dist: 8.4, fov: 52 }),
      hold: T_REGEN_CUT - T_BEAMS_CUT,
      roll: -0.05,
      rollTo: 0.02,
    });
    beams.forEach((b, i) => {
      const t = T_FIRE + i * 0.05;
      tl.set(b.mesh, { visible: true }, t);
      tl.fromTo(b.amp, { value: 0 }, { value: 1, duration: 0.03, immediateRender: false }, t);
      tl.fromTo(b.head, { value: 0 }, { value: 1.06, duration: 0.11, ease: 'power1.in', immediateRender: false }, t);
    });
    tl.to(targets[0]!, { x: tgtTop1.x, y: tgtTop1.y, z: tgtTop1.z, duration: 0.78, ease: 'sine.inOut' }, T_FIRE + 0.12);
    tl.to(targets[1]!, { x: tgtMid1.x, y: tgtMid1.y, z: tgtMid1.z, duration: 0.78, ease: 'sine.inOut' }, T_FIRE + 0.17);
    tl.to(targets[2]!, { x: tgtBot1.x, y: tgtBot1.y, z: tgtBot1.z, duration: 0.78, ease: 'sine.inOut' }, T_FIRE + 0.22);
    tl.to(beams.map((b) => b.amp), { value: 0, duration: 0.1 }, T_REGEN_CUT - 0.08);
    tl.set(beams.map((b) => b.mesh), { visible: false }, T_REGEN_CUT);
    c.stamp(T_FIRE + 0.12, { text: '引力光線', font: 'cjk', x: 0.72, y: 0.24, size: 0.1, color: GOLD_HOT, enter: 'slam', hold: 0.42, out: 0.12 });
    c.ramp(T_FIRE + 0.16, 0.3, { in: 0.05, hold: 0.22, out: 0.16 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_thunder', { volume: 1 });
      fx.sfx('mythic_laser', { volume: 0.4, rate: 0.7 });
      fx.post('chroma', 0.006, 0.2);
      fx.edgeGlow(GOLD, 0.4, 0.1);
      fx.shake(0.3);
      fx.fov(4);
      for (let i = 0; i < 3; i++) {
        const m = mouthOf(i, new THREE.Vector3());
        fx.burst({ count: 30, at: m, spread: 0.12, velocity: { radial: [1, 3] }, life: [0.2, 0.35], size: [0.02, 0.05], color: [GOLD_HOT, WHITE_HOT], shape: 'spark', stretch: 0.04, intensity: 3.4 });
      }
    }, [], T_FIRE);
    // blasts along the beams' paths; the slabs they pass lose their weight and float
    const floated = new Set<number>();
    for (let k = 0; k < 6; k++) {
      const t = T_FIRE + 0.12 + k * 0.13;
      tl.call(() => {
        for (let i = 0; i < 3; i++) {
          if (k % 2 !== i % 2 && k > 0) continue;
          const at = targets[i]!.clone();
          fx.burst({ count: 50, at, spread: 0.15, velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.5, 4.5] }, life: [0.3, 0.6], size: [0.02, 0.05], color: [GOLD, GOLD_HOT, '#FF9A2A'], shape: 'spark', stretch: 0.05, gravity: 4, intensity: 3.2 });
          fx.burst({ count: 8, at, spread: 0.2, velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.0] }, life: [0.7, 1.0], size: [0.3, 0.55], endScale: 1.8, color: ['#4A3E30', '#2E2620'], shape: 'smoke', blend: 'alpha', intensity: 0.6 });
          fx.shockwave([at.x, at.y + 0.03, at.z], { color: GOLD, radius: 1.3, duration: 0.4, facing: 'y', intensity: 2.6 });
          if (k === 0) fx.light(at, { color: GOLD, intensity: 16, distance: 5, duration: 0.4 });
          adrift.forEach((a, j) => {
            if (floated.has(j) || a.p0.distanceTo(at) > 1.9) return;
            floated.add(j);
            const lift = 0.35 + Math.random() * 0.35;
            fx.tween(a.g.position, { y: a.p0.y + lift, duration: 1.1, ease: 'sine.out' });
            fx.tween(a.g.rotation, { x: a.r0.x + (Math.random() - 0.5) * 0.6, y: a.r0.y + (Math.random() - 0.5) * 0.5, z: a.r0.z + (Math.random() - 0.5) * 0.6, duration: 1.1, ease: 'sine.out' });
          });
        }
        fx.sfx('mythic_explosion', { volume: k === 0 ? 0.55 : 0.25, rate: 0.9 + k * 0.06 });
        if (k === 0) fx.shake(0.42);
      }, [], t);
    }

    // S5 — REGENERATION: on the heads; a bolt severs the middle neck, the head is torn away… and grows back
    const headT = imgPoint([70, 400], new THREE.Vector3());
    c.shot(T_REGEN_CUT, orbit({ target: [headT.x + 0.3, headT.y - 0.1, headT.z], yaw: -16, pitch: -6, dist: 4.4, fov: 46 }), {
      to: orbit({ target: [headT.x + 0.25, headT.y - 0.05, headT.z], yaw: -10, pitch: -4, dist: 3.8, fov: 46 }),
      hold: T_HERO_CUT - T_REGEN_CUT,
      roll: 0.06,
      rollTo: 0.0,
    });
    const neck = imgPoint(NECK_CUT, new THREE.Vector3());
    const midHead = imgPoint(MID_HEAD, new THREE.Vector3());
    tl.call(() => {
      fx.bolt([neck.x - 1.6, 9.5, neck.z - 3], neck, { color: '#FFF4D0', jitter: 0.1, branches: 2, width: 0.04, duration: 0.24, intensity: 7 });
      fx.slash(neck, { color: WHITE_HOT, angle: 1.1, length: 1.4, width: 0.05, duration: 0.3, intensity: 5, facing: 'camera' });
      fx.sfx('vfx_slash', { volume: 0.6, rate: 0.8 });
      fx.sfx('vfx_lightning', { volume: 0.5, rate: 1.1 });
      fx.flash('#FFF4D0', 0.3, 0.12);
      fx.shake(0.4);
      fx.hitStop(0.05, 0.06);
      fx.light(neck, { color: '#FFF4D0', intensity: 22, distance: 6, duration: 0.35 });
      fx.burst({ count: 90, at: neck, spread: 0.08, velocity: { radial: [2, 5] }, life: [0.3, 0.6], size: [0.02, 0.05], color: [GOLD, GOLD_HOT, WHITE_HOT], shape: 'spark', stretch: 0.05, gravity: 3, intensity: 3.6 });
      // the head torn away into black smoke
      fx.burst({ count: 40, at: midHead, spread: 0.35, velocity: { radial: [0.3, 1.0], dir: [-1, -0.4, 0], speed: [0.5, 1.2] }, life: [0.5, 0.75], size: [0.35, 0.7], endScale: 1.4, color: ['#0C0A08', '#1C1610', '#2A2016'], shape: 'smoke', blend: 'alpha', intensity: 1 });
    }, [], T_SEVER);
    tl.to(app.glitch, { value: 0.55, duration: 0.03 }, T_SEVER);
    tl.to(app.glitch, { value: 0.12, duration: 0.2 }, T_SEVER + 0.05);
    tl.to(app.intensity, { value: 0.7, duration: 0.06 }, T_SEVER);
    // …the gold flows back up the neck and the head grows back
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.1, duration: 0.4 });
      fx.burst({ count: 70, at: midHead, ring: { radius: [0.6, 1.2], axis: 'z' }, velocity: { radial: [-3.2, -2.2], swirl: [1, 2] }, life: [0.25, 0.32], size: [0.02, 0.045], color: [GOLD, GOLD_HOT], shape: 'spark', stretch: 0.05, intensity: 3.4 });
      const flow = new THREE.Vector3().subVectors(midHead, neck);
      fx.stream({ rate: 260, duration: 0.24, count: 0, at: neck, spread: 0.06, velocity: { dir: [flow.x, flow.y, flow.z], cone: 0.15, speed: [2.2, 3.0] }, life: [0.2, 0.26], size: [0.025, 0.05], color: [GOLD_HOT, WHITE_HOT], shape: 'spark', stretch: 0.06, intensity: 3.4 });
    }, [], T_REGROW);
    c.stamp(T_REGROW + 0.04, { text: 'RIGENERAZIONE', font: 'mono', x: 0.5, y: 0.8, size: 0.04, color: GOLD_HOT, enter: 'wipe', hold: 0.3, out: 0.1, letterSpacing: '0.5em' });
    tl.to(app.glitch, { value: 0, duration: 0.12 }, T_REGROW + 0.2);
    tl.to(app.intensity, { value: 1.6, duration: 0.06 }, T_REGROW + 0.24);
    tl.to(app.intensity, { value: 1.35, duration: 0.3 }, T_REGROW + 0.3);
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.45, rate: 1.1 });
      fx.burst({ count: 1, at: midHead, life: 0.3, size: 1.2, endScale: 0.2, color: WHITE_HOT, shape: 'star', intensity: 5, spin: 2 });
      fx.burst({ count: 1, at: midHead, life: 0.3, size: 0.4, endScale: 3, color: GOLD, shape: 'ring', intensity: 2.6 });
      fx.light(midHead, { color: GOLD_HOT, intensity: 16, distance: 5, duration: 0.4 });
      // the three mouths light up again
      for (let i = 0; i < 3; i++) {
        const m = mouthOf(i, new THREE.Vector3());
        fx.burst({ count: 16, at: m, spread: 0.08, velocity: { radial: [0.4, 1.2] }, life: [0.3, 0.5], size: [0.02, 0.04], color: [GOLD_HOT, WHITE_HOT], shape: 'spark', intensity: 3, delay: i * 0.05 });
      }
    }, [], T_REGROW + 0.24);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.4, pitch: -13, yaw: -14, fov: 50 }), {
      to: SHOT.hero({ dist: 3.6, pitch: -8, yaw: -4, fov: 46 }),
      hold: T_HERO - T_HERO_CUT + 0.12,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    // the three beams converge into a gravity well over the pedestal…
    const well = new THREE.Vector3(core.x, core.y + 0.1, core.z + 0.05);
    tl.call(() => {
      for (const tg of targets) tg.copy(well);
    }, [], T_HERO_CUT);
    beams.forEach((b, i) => {
      tl.set(b.mesh, { visible: true }, T_HERO_CUT + i * 0.03);
      tl.fromTo(b.amp, { value: 0 }, { value: 0.85, duration: 0.04, immediateRender: false }, T_HERO_CUT + i * 0.03);
      tl.fromTo(b.head, { value: 0 }, { value: 1.06, duration: 0.1, ease: 'power1.in', immediateRender: false }, T_HERO_CUT + i * 0.03);
    });
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.45, rate: 1.1 });
      fx.sphere(well, { mode: 'energy', radius: 0.32, color: GOLD_HOT, intensity: 2.2, duration: 0.3, grow: 0.12 });
      fx.burst({ count: 80, at: well, ring: { radius: [0.9, 1.6], axis: 'z' }, velocity: { radial: [-3, -2], swirl: [2, 3] }, life: [0.3, 0.4], size: [0.02, 0.04], color: [GOLD, GOLD_HOT], shape: 'spark', stretch: 0.05, intensity: 3 });
      fx.light(well, { color: GOLD, intensity: 18, distance: 6, duration: 0.5, attack: 0.2 });
    }, [], T_HERO_CUT + 0.04);
    // …and the slab spins down out of it
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0, 1.4, 0], scale: 0.35, rot: [0, Math.PI * 1.5, 0], duration: T_LAND - T_FORM, ease: 'power3.in', rotEase: 'power2.out' });
    tl.to(beams.map((b) => b.amp), { value: 0, duration: 0.06 }, T_LAND);
    tl.set(beams.map((b) => b.mesh), { visible: false }, T_LAND + 0.08);
    c.lightsUp(T_LAND, { ambience: 0.3, exposure: 1, key: 1.1, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.6, rate: 0.7 });
      fx.sfx('clash_hit', { volume: 0.4, rate: 0.8 });
      fx.key({ color: '#FFE6B0', angle: 0.26, duration: 0.4 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: GOLD, radius: 3.6, duration: 0.6, facing: 'y', intensity: 3.2 });
      fx.shockwave([disc.x, disc.y + 0.03, disc.z], { color: GOLD_HOT, radius: 7, duration: 0.8, facing: 'y', intensity: 1.2, thickness: 0.02, delay: 0.06 });
      fx.light(core, { color: GOLD, intensity: 20, duration: 0.5 });
      fx.shake(0.34);
      fx.hitStop(0.05, 0.05);
      fx.post('chroma', 0, 0.3);
      fx.post('edgeGlow', 0, 0.4);
      // gravity returns: the floating slabs drop back into their wells
      for (const a of adrift) {
        const delay = Math.random() * 0.12;
        fx.tween(a.g.position, { x: a.p0.x, y: a.p0.y, z: a.p0.z, duration: 0.45, delay, ease: 'bounce.out' });
        fx.tween(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: 0.4, delay, ease: 'power2.out' });
      }
    }, [], T_LAND);
    c.heroFrame(T_HERO, { color: '#FFD98A', flareColor: '#FFF0C8', flash: 0.06 });
    // the giant and the storm withdraw
    tl.to(storm.amp, { value: 0, duration: 0.7 }, T_HERO + 0.2);
    tl.set(storm.mesh, { visible: false }, T_HERO + 0.95);

    // the last laugh: the three heads on the slab glint one after the other
    const ep = new THREE.Vector3();
    EYES.forEach(([ex, ey], i) => {
      tl.call(() => {
        portraitPoint(ctx, (ex / IMG_W - 0.5) * 0.908, 0.462 - (ey / IMG_H) * 1.09, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.26, size: 0.14, endScale: 0.2, color: WHITE_HOT, shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.2, size: 0.05, endScale: 2.2, color: GOLD, shape: 'ring', intensity: 2 });
        fx.sfx('clash_crack', { volume: 0.26, rate: 1.55 + i * 0.12, duration: 0.12 });
        if (i === 2) {
          fx.light(ep, { color: GOLD, intensity: 4, distance: 2.5, duration: 0.3 });
          ctx.slab.pulse(3, 0.6);
        }
      }, [], T_GLINT + i * 0.1);
    });

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default gravityBeam;
