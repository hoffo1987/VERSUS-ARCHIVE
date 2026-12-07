import * as THREE from 'three/webgpu';
import { uniform, float, vec3, abs, dot, smoothstep, step, attribute, normalView, positionViewDirection } from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, settle, squash, rattle, slabPoint, mixHex } from '../choreo';

/**
 * LIGHTNING — "Colpo di Fulmine": the vault holds its breath, a storm finds the pedestal.
 *
 *  0.00  Charge — room lights, key lamp and exposure dip; static crackles along the milled ring,
 *        motes lift off the disc as if the air were full of charge.
 *  0.025 Stepped leader — a thin, faint, branching channel descends from above the frame in jerky
 *        steps (glowing tip at each step); short upward streamers flick up from the disc to meet it.
 *  0.17  RETURN STROKE — the full channel (white-hot core + saturated halo, shared fractal path)
 *        blasts on BEHIND the pedestal: character SFX, a short crisp flash, hit-stop, shake + FOV
 *        punch, every slab on the table glints. The slab materialises ON this frame in front of the
 *        stroke — a dark silhouette cut out of the lightning, hovering above its rest pose.
 *        A Lichtenberg figure burns outward over the disc (fractal fern scorch, white-hot front
 *        cooling to char), ground rings + molten spark splash.
 *  0.23  The charge lets go: the slab drops onto its rest pose (0.33, squash + thud).
 *  0.245 Re-strike — the SAME channel flashes once more, then it is gone before the landing.
 *  0.37  Strike two — a forked bolt in the accent colour hits the disc beside the slab.
 *  0.45  Strike three — a forked bolt finds the slab's top edge. The charge splits into two crawling
 *        arcs that walk around the frame in opposite directions, sparking at every hop...
 *  0.58  The room lights come back up while the arcs are still crawling (slab readable early).
 *  0.70  ...and meet at the bottom edge, grounding into the scorch with a last soft glow + smoke.
 *  0.86  Timing joke: after a beat, the slab lets out one tiny residual "tic".
 *  ~0.9 s.
 */

type FU = THREE.UniformNode<'float', number>;

const T_LEAD = [0.025, 0.05, 0.074, 0.098, 0.12, 0.142] as const;
const F_LEAD = [0.22, 0.4, 0.55, 0.68, 0.8, 0.9] as const;
const T_STRIKE = 0.17;
const T_DROP = 0.23;
const T_RESTRIKE = 0.245;
const T_CH_GONE = 0.305;
const T_LAND = 0.33;
const T_BOLT2 = 0.37;
const T_BOLT3 = 0.45;
const T_ARC = 0.47;
const ARC_DT = 0.036;
const ARC_HOPS = 6;
const T_GROUND = T_ARC + ARC_HOPS * ARC_DT + 0.012;
const T_RESTORE = 0.58;
const T_SETTLE = 0.78;
const T_TIC = 0.86;

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const WARM_WHITE = '#FFF6EA';

/* ── palette helpers ─────────────────────────────────────────────────────── */

function hslOf(c: THREE.Color): { h: number; s: number; l: number } {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return hsl;
}

/**
 * Saturated version of a character colour for glows: lightness is clamped into [minL, maxL] so a
 * deep red stays vermilion (never lifted to pink) and a pale cyan becomes a real electric blue;
 * brightness comes from intensity, not from lightness. Near-greys stay grey (silver stays silver).
 */
function saturated(c: THREE.Color, minL: number, maxL: number, minS = 0.75): string {
  const hsl = hslOf(c);
  const out = new THREE.Color();
  if (hsl.s <= 0.2) out.setHSL(hsl.h, hsl.s, Math.min(0.86, Math.max(hsl.l, 0.62)), THREE.SRGBColorSpace);
  else {
    // pure crimson glows read pink once bloomed over a white core: nudge it towards vermilion
    const h = hsl.h > 0.96 || hsl.h < 0.015 ? 0.015 : hsl.h;
    out.setHSL(h, Math.max(hsl.s, minS), Math.min(maxL, Math.max(hsl.l, minL)), THREE.SRGBColorSpace);
  }
  return `#${out.getHexString()}`;
}

function isVivid(c: THREE.Color): boolean {
  const { s, l } = hslOf(c);
  return s >= 0.35 && l >= 0.3 && l <= 0.92;
}

function isDark(c: THREE.Color): boolean {
  return hslOf(c).l < 0.26;
}

/* ── lightning channel (shared fractal path: core + halo + thin leader + branches) ── */

/** Midpoint-displacement path from a to b (sharp kinks at every scale, mostly lateral). */
function fractalPath(a: THREE.Vector3, b: THREE.Vector3, levels: number, rough: number, depth = 0.3, decay = 0.52): THREE.Vector3[] {
  let pts = [a.clone(), b.clone()];
  const dir = new THREE.Vector3();
  const s1 = new THREE.Vector3();
  const s2 = new THREE.Vector3();
  let amp = a.distanceTo(b) * rough;
  for (let l = 0; l < levels; l++) {
    const next: THREE.Vector3[] = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      dir.subVectors(q, p).normalize();
      s1.crossVectors(dir, Z_AXIS);
      if (s1.lengthSq() < 1e-6) s1.set(1, 0, 0);
      s1.normalize();
      s2.crossVectors(dir, s1).normalize();
      const m = p
        .clone()
        .lerp(q, 0.4 + Math.random() * 0.2)
        .addScaledVector(s1, (Math.random() * 2 - 1) * amp)
        .addScaledVector(s2, (Math.random() * 2 - 1) * amp * depth);
      next.push(m, q);
    }
    pts = next;
    amp *= decay;
  }
  return pts;
}

const TUBE_RADIAL = 6;

function polyTube(pts: THREE.Vector3[], radius: number): THREE.TubeGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i]!, pts[i + 1]!));
  return new THREE.TubeGeometry(path, (pts.length - 1) * 2, radius, TUBE_RADIAL, false);
}

function additiveNodeMaterial(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
}

/** White-hot core of the return stroke (brightness I). */
function coreMaterial(fx: FxScope, color: string, I: FU, k: number): THREE.MeshBasicNodeMaterial {
  const m = additiveNodeMaterial(fx);
  m.colorNode = uniform(new THREE.Color(color)).mul(I).mul(k).add(vec3(1, 1, 1).mul(I).mul(k * 0.2));
  m.opacityNode = I.mul(k).min(1.0);
  return m;
}

/** Thin, faint core of the stepped leader (brightness L). */
function leaderMaterial(fx: FxScope, color: string, L: FU, k: number): THREE.MeshBasicNodeMaterial {
  const m = additiveNodeMaterial(fx);
  m.colorNode = uniform(new THREE.Color(color)).mul(L).mul(k).add(vec3(1, 1, 1).mul(L).mul(k * 0.25));
  m.opacityNode = L.mul(k).min(1.0);
  return m;
}

/** Saturated halo (visibility H): carries the character hue around the white core. */
function haloMaterial(fx: FxScope, color: string, I: FU, L: FU, H: FU, k: number): THREE.MeshBasicNodeMaterial {
  const m = additiveNodeMaterial(fx);
  const facing = abs(dot(normalView, positionViewDirection));
  m.colorNode = uniform(new THREE.Color(color)).mul(I.min(2.4).add(L.mul(0.7))).mul(k);
  m.opacityNode = facing.pow(1.6).mul(H);
  return m;
}

interface ChannelPart {
  mesh: THREE.Mesh;
  s0: number;
  span: number;
  segs: number;
}

interface Channel {
  group: THREE.Group;
  main: THREE.Vector3[];
  /** Return-stroke brightness (core + halo colour). */
  I: FU;
  /** Stepped-leader brightness (thin core). */
  L: FU;
  /** Halo visibility. */
  H: FU;
  /** Draw the channel down to fraction `f` of the main path (branches follow). */
  reveal(f: number): void;
}

interface ChannelOptions {
  coreR: number;
  /** Branch count: base + random extra (0..extra). */
  branches: number;
  extra?: number;
  /** Force all branches to one side (+1 / -1); default alternates. */
  side?: number;
  /** Add the thin stepped-leader layer. */
  leader?: boolean;
  rough?: number;
  levels?: number;
  /** Amplitude decay per fractal level (higher = more fine-scale crackle). */
  decay?: number;
}

function buildChannel(
  ctx: EntranceContext,
  from: THREE.Vector3,
  to: THREE.Vector3,
  coreCol: string,
  haloCol: string,
  o: ChannelOptions,
): Channel {
  const { fx } = ctx;
  const I = uniform(0) as FU;
  const L = uniform(0) as FU;
  const H = uniform(0) as FU;
  const mCore = coreMaterial(fx, coreCol, I, 1);
  const mHalo = haloMaterial(fx, haloCol, I, L, H, 1);
  const mBCore = coreMaterial(fx, coreCol, I, 0.55);
  const mBHalo = haloMaterial(fx, haloCol, I, L, H, 0.5);
  const mLead = o.leader ? leaderMaterial(fx, coreCol, L, 1) : null;
  const mBLead = o.leader ? leaderMaterial(fx, coreCol, L, 0.6) : null;
  const group = fx.add(new THREE.Group());
  group.name = 'lightning-channel';
  const parts: ChannelPart[] = [];

  const addPath = (pts: THREE.Vector3[], r: number, branch: boolean, s0: number, span: number): void => {
    const layers: [number, THREE.Material, number][] = [
      [r, branch ? mBCore : mCore, 27],
      [r * 6.5, branch ? mBHalo : mHalo, 26],
    ];
    const lead = branch ? mBLead : mLead;
    if (lead) layers.push([r * 0.42, lead, 28]);
    for (const [radius, mat, order] of layers) {
      const mesh = new THREE.Mesh(polyTube(pts, radius), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      group.add(mesh);
      parts.push({ mesh, s0, span, segs: (pts.length - 1) * 2 });
    }
  };

  const main = fractalPath(from, to, o.levels ?? 6, o.rough ?? 0.075, 0.25, o.decay ?? 0.52);
  addPath(main, o.coreR, false, 0, 1);

  const n = main.length;
  const nb = o.branches + Math.floor(Math.random() * ((o.extra ?? 1) + 1));
  for (let i = 0; i < nb; i++) {
    const k = Math.floor((n - 1) * (0.14 + (i / Math.max(1, nb)) * 0.6 + Math.random() * 0.05));
    const start = main[k]!;
    const remaining = Math.max(0.4, start.y - to.y);
    const side = o.side ?? (i % 2 === 0 ? 1 : -1);
    const len = remaining * (0.26 + Math.random() * 0.22);
    // branches fork sideways and BACK (never towards the camera, so they stay behind the slab)
    const end = start
      .clone()
      .add(new THREE.Vector3(side * len * (0.5 + Math.random() * 0.4), -len * (0.65 + Math.random() * 0.3), -Math.random() * len * 0.25));
    end.y = Math.max(end.y, to.y + 0.3);
    const bp = fractalPath(start, end, 4, 0.13, 0.3);
    const s0 = k / (n - 1);
    addPath(bp, o.coreR * 0.52, true, s0, 0.16);
    if (Math.random() < 0.65) {
      const j = Math.floor(bp.length * (0.35 + Math.random() * 0.3));
      const st = bp[j]!;
      const l2 = len * 0.45;
      const en = st.clone().add(new THREE.Vector3(side * l2 * (0.3 + Math.random() * 0.6), -l2 * 0.8, -Math.random() * l2 * 0.25));
      en.y = Math.max(en.y, to.y + 0.3);
      addPath(fractalPath(st, en, 3, 0.15, 0.3), o.coreR * 0.33, true, s0 + 0.06, 0.12);
    }
  }

  const perSeg = TUBE_RADIAL * 6;
  return {
    group,
    main,
    I,
    L,
    H,
    reveal(f: number) {
      for (const p of parts) {
        const g = Math.min(1, Math.max(0, (f - p.s0) / p.span));
        const segs = Math.ceil(g * p.segs);
        p.mesh.geometry.setDrawRange(0, segs * perSeg);
        p.mesh.visible = segs > 0;
      }
    },
  };
}

/* ── Lichtenberg scorch (fractal fern burnt into the disc) ───────────────── */

interface Scorch {
  glow: THREE.Mesh;
  char: THREE.Mesh;
  /** Burn front along the branches (0..1). */
  grow: FU;
  /** White-hot glow (cools to 0). */
  heat: FU;
  /** Char opacity (alpha layer). */
  charO: FU;
}

function buildScorch(ctx: EntranceContext, at: THREE.Vector3, hotCol: string, charCol: string): Scorch {
  const { fx, pedestalTop } = ctx;
  const pos: number[] = [];
  const dist: number[] = [];
  const across: number[] = [];
  const index: number[] = [];
  const cx = pedestalTop.x - at.x;
  const cz = pedestalTop.z - at.z;
  const maxR = 0.85;
  const STEP = 0.038;
  let vtx = 0;

  const quad = (ax: number, az: number, bx: number, bz: number, w0: number, w1: number, d0: number, d1: number): void => {
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    pos.push(ax + nx * w0, 0, az + nz * w0, ax - nx * w0, 0, az - nz * w0, bx + nx * w1, 0, bz + nz * w1, bx - nx * w1, 0, bz - nz * w1);
    dist.push(d0, d0, d1, d1);
    across.push(1, -1, 1, -1);
    index.push(vtx, vtx + 1, vtx + 2, vtx + 1, vtx + 3, vtx + 2);
    vtx += 4;
  };

  const branch = (x: number, z: number, ang: number, len: number, w: number, depth: number, d: number): void => {
    let t = 0;
    while (t < len) {
      ang += (Math.random() - 0.5) * 1.0;
      const nx = x + Math.cos(ang) * STEP;
      const nz = z + Math.sin(ang) * STEP;
      if (Math.hypot(nx - cx, nz - cz) > maxR) break;
      const wa = w * Math.max(0.3, 1 - t / len);
      const wb = w * Math.max(0.3, 1 - (t + STEP) / len);
      quad(x, z, nx, nz, wa, wb, d + t, d + t + STEP);
      if (depth < 3 && Math.random() < 0.2) {
        const turn = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.5);
        branch(nx, nz, ang + turn, (len - t) * (0.45 + Math.random() * 0.25), wb * 0.75, depth + 1, d + t + STEP);
      }
      x = nx;
      z = nz;
      t += STEP;
    }
  };

  // the strike lands behind the slab: most of the fern burns forward, over the visible disc
  const N = 10;
  for (let i = 0; i < N; i++) {
    const ang = Math.PI / 2 + (i / (N - 1) - 0.5) * Math.PI * 1.45 + (Math.random() - 0.5) * 0.3;
    branch(0, 0, ang, 0.5 + Math.random() * 0.5, 0.016, 0, 0);
  }

  let maxD = 0.001;
  for (const d of dist) maxD = Math.max(maxD, d);
  for (let i = 0; i < dist.length; i++) dist[i] = dist[i]! / maxD;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('ldist', new THREE.Float32BufferAttribute(dist, 1));
  geo.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
  geo.setIndex(index);

  const grow = uniform(0) as FU;
  const heat = uniform(0) as FU;
  const charO = uniform(0) as FU;
  const dA = attribute<'float'>('ldist', 'float');
  const aA = attribute<'float'>('across', 'float');
  const edge = smoothstep(1.0, 0.15, abs(aA));
  const lit = step(dA, grow);
  const front = smoothstep(grow.sub(0.16), grow, dA).mul(lit);
  const falloff = float(1).sub(dA.mul(0.55));

  const glowM = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  glowM.colorNode = uniform(new THREE.Color(hotCol)).mul(heat).mul(2.4).add(vec3(1, 1, 1).mul(front).mul(heat).mul(2.2));
  glowM.opacityNode = edge.mul(lit).mul(heat.min(1.0)).mul(falloff);

  const charM = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  charM.colorNode = uniform(new THREE.Color(charCol));
  charM.opacityNode = edge.mul(lit).mul(charO).mul(falloff.mul(0.5).add(0.5));

  const char = fx.add(new THREE.Mesh(geo, charM));
  char.position.set(at.x, at.y - 0.001, at.z);
  char.renderOrder = 16;
  char.frustumCulled = false;
  char.visible = false;
  // second mesh shares the geometry; only the first is tracked for disposal
  const glow = new THREE.Mesh(geo, glowM);
  glow.userData.sharedGeometry = true;
  glow.position.set(0, 0.001, 0);
  glow.renderOrder = 17;
  glow.frustumCulled = false;
  glow.visible = false;
  char.add(glow);
  return { glow, char, grow, heat, charO };
}

/* ── crawling arcs around the slab frame ─────────────────────────────────── */

const HX = 0.465;
const HY = 0.775;
const PERIM = HX + 2 * HY + HX;

/** Point on half the frame: from top-centre, along the top, down the side, to bottom-centre. */
function perimPoint(s: number, side: number): [number, number] {
  if (s <= HX) return [side * s, HY];
  if (s <= HX + 2 * HY) return [side * HX, HY - (s - HX)];
  return [side * (HX - (s - HX - 2 * HY)), -HY];
}

/* ── the entrance ────────────────────────────────────────────────────────── */

const lightning: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
  const sfxKey = character.vfx.sfxKey || 'vfx_lightning';

  // palette — everything derives from the character; hue stays saturated, the core is white-hot
  const glow = saturated(colors.primary, 0.42, 0.5);
  // white-hot core: warm white for warm hues (red + warm white reads vermilion, not pink)
  const hue = hslOf(new THREE.Color(glow)).h;
  const whiteHot = hue < 0.2 || hue > 0.88 ? '#FFEBD0' : '#F3F7FF';
  const core = mixHex(glow, whiteHot, 0.88);
  const flashCol = mixHex(glow, whiteHot, 0.75);
  const hot = mixHex(glow, '#FFE6C4', 0.5);
  const accent = isVivid(colors.secondary) ? saturated(colors.secondary, 0.45, 0.55) : mixHex(glow, '#FFFFFF', 0.35);
  const accentCore = mixHex(accent, WARM_WHITE, 0.8);
  const scorch = mixHex(isDark(colors.secondary) ? colors.secondary : colors.primary, '#050505', 0.82);
  const smoke = mixHex(scorch, '#55565C', 0.6);
  const keyWarm = mixHex('#FFE9CF', glow, 0.2);

  const disc = pedestalTop.clone();
  // the main strike lands BEHIND the slab: once the slab appears it is cut out of the stroke
  const S = new THREE.Vector3(disc.x + 0.03, disc.y + 0.0045, rest.position.z - 0.28);
  const sky = new THREE.Vector3(disc.x + 0.2, 4.4, rest.position.z - 0.46);
  const ch = buildChannel(ctx, sky, S, core, glow, { coreR: 0.021, branches: 4, extra: 1, leader: true, decay: 0.56 });
  const sc = buildScorch(ctx, S, hot, scorch);

  // strikes two and three: the same fractal language, built up front (shown instantly + flickered)
  const hit2 = new THREE.Vector3(disc.x - 0.66, disc.y + 0.004, disc.z + 0.12);
  const ch2 = buildChannel(ctx, new THREE.Vector3(disc.x - 2.5, 5.2, disc.z - 1.3), hit2, accentCore, accent, {
    coreR: 0.011,
    branches: 2,
    extra: 1,
    side: -1,
    rough: 0.085,
    levels: 7,
    decay: 0.62,
  });
  const top3 = slabPoint(ctx, 0.04, 0.8, 0.0, new THREE.Vector3());
  const ch3 = buildChannel(ctx, new THREE.Vector3(disc.x + 2.2, 5.4, disc.z - 1.1), top3, core, glow, {
    coreR: 0.011,
    branches: 2,
    extra: 1,
    side: 1,
    rough: 0.085,
    levels: 7,
    decay: 0.62,
  });

  // the silhouette dim must never leak (skip can happen before it is restored)
  let dimDone = false;
  fx.onDispose(() => {
    if (!dimDone) slab.dim.value = 0;
  });

  /** The room jumps with the strike and drops straight back into darkness (hard, contrasty). */
  const roomFlash = (t: number, peak: number, back: number, keyCol: string): void => {
    tl.call(() => {
      fx.ambience(peak, 0.01);
      fx.key({ color: keyCol, intensity: 0.3 + peak * 0.55, duration: 0.01 });
    }, [], t);
    tl.call(() => {
      fx.ambience(back, 0.04);
      fx.key({ intensity: 0.3, duration: 0.05 });
    }, [], t + 0.022);
  };

  /** Instant strike + flicker on a prebuilt channel, then gone. */
  const strike = (c: Channel, t: number, peak: number): void => {
    tl.call(() => c.reveal(1), [], t);
    tl.set(c.I, { value: peak }, t);
    tl.set(c.H, { value: 0.85 }, t);
    tl.to(c.I, { value: 0.8, duration: 0.03, ease: 'power2.out' }, t + 0.008);
    tl.set(c.I, { value: peak * 0.7 }, t + 0.05);
    tl.set(c.H, { value: 0.6 }, t + 0.05);
    tl.to(c.I, { value: 0, duration: 0.04, ease: 'power2.in' }, t + 0.058);
    tl.to(c.H, { value: 0, duration: 0.05, ease: 'power2.in' }, t + 0.054);
    tl.call(() => fx.remove(c.group), [], t + 0.11);
  };

  /* 0.00 — the vault holds its breath; the air fills with charge */
  tl.call(() => {
    fx.ambience(0.2, 0.14);
    fx.key({ intensity: 0.22, duration: 0.14 });
    fx.post('exposure', 0.84, 0.14);
    fx.pedestalGlow(glow, 1.1, 0.12);
    fx.stream({
      rate: 260,
      duration: 0.17,
      count: 0,
      at: [disc.x, 0.245, disc.z],
      ring: { radius: [1.0, 1.16], axis: 'y' },
      velocity: { swirl: [1.5, 3], dir: [0, 1, 0], cone: 0.3, speed: [0.1, 0.4] },
      life: [0.1, 0.2],
      size: [0.022, 0.04],
      color: [core, glow],
      shape: 'spark',
      stretch: 0.05,
      hot: 0.8,
      intensity: 3,
    });
    fx.burst({
      count: 18,
      at: [disc.x, disc.y + 0.04, disc.z + 0.05],
      spread: [0.65, 0.02, 0.5],
      velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.4, 1.0] },
      life: [0.2, 0.35],
      size: [0.014, 0.028],
      color: [core, accent],
      shape: 'dot',
      intensity: 2.2,
    });
  }, [], 0);
  // static crackle hopping along the front of the milled ring
  [0.012, 0.05, 0.088, 0.122].forEach((t, i) => {
    tl.call(() => {
      const a = Math.PI / 2 + (i % 2 === 0 ? -1 : 1) * (0.35 + Math.random() * 0.75);
      const r = 1.06 + Math.random() * 0.06;
      const b = a + (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.12);
      const p = new THREE.Vector3(disc.x + Math.cos(a) * r, 0.245, disc.z + Math.sin(a) * r);
      const q = new THREE.Vector3(disc.x + Math.cos(b) * r, 0.245, disc.z + Math.sin(b) * r);
      fx.bolt(p, q, { color: core, width: 0.006, jitter: 0.22, segments: 6, branches: 0, duration: 0.05, intensity: 2.4 });
      fx.burst({ count: 3, at: q, velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.4, 1.2] }, life: [0.06, 0.12], size: [0.01, 0.02], color: core, shape: 'spark', stretch: 0.03, intensity: 3 });
    }, [], t);
  });

  /* 0.025 — stepped leader: thin and faint, jerky descent, glowing tip at each step */
  const nMain = ch.main.length;
  tl.set(ch.H, { value: 0.06 }, T_LEAD[0]);
  T_LEAD.forEach((t, i) => {
    tl.call(() => {
      const f = F_LEAD[i]!;
      ch.reveal(f);
      ch.L.value = 0.6 + Math.random() * 0.35;
      const tip = ch.main[Math.round(f * (nMain - 1))]!;
      fx.burst({ count: 1, at: tip, life: 0.06, size: 0.13, endScale: 0.5, color: core, shape: 'dot', intensity: 2.6 });
      fx.burst({
        count: 3,
        at: tip,
        velocity: { dir: [0, -1, 0], cone: 1.2, speed: [0.5, 1.5] },
        life: [0.05, 0.1],
        size: [0.01, 0.018],
        color: core,
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.6,
      });
    }, [], t);
  });

  /* 0.11 — upward streamers reach for the leader */
  const streamer = (t: number, from: THREE.Vector3, to: THREE.Vector3, dur: number): void => {
    tl.call(() => fx.bolt(from, to, { color: core, width: 0.007, jitter: 0.2, segments: 6, branches: 0, duration: dur, intensity: 1.8 }), [], t);
  };
  streamer(0.108, new THREE.Vector3(S.x - 0.4, S.y, S.z + 0.1), new THREE.Vector3(S.x - 0.47, S.y + 0.4, S.z + 0.08), 0.06);
  streamer(0.132, new THREE.Vector3(S.x + 0.36, S.y, S.z + 0.16), new THREE.Vector3(S.x + 0.42, S.y + 0.34, S.z + 0.14), 0.05);
  streamer(0.158, S, ch.main[Math.round(F_LEAD[F_LEAD.length - 1] * (nMain - 1))]!, 0.03);

  /* 0.17 — RETURN STROKE */
  tl.call(() => {
    ch.reveal(1);
    ch.I.value = 8;
    ch.L.value = 0;
    ch.H.value = 1;
    fx.sfx(sfxKey, { volume: 1 });
    fx.flash(flashCol, 0.02, 0.04);
    // the light sits behind the slab: it rims the silhouette, it does not light the face
    fx.light([S.x, 2.3, S.z - 0.6], { color: core, intensity: 9, duration: 0.17, distance: 8 });
    fx.shake(0.42);
    fx.fov(-2.5);
    fx.hitStop(0.045, 0.06);
    fx.pedestalGlow(glow, 2.2, 0.02);
    fx.shockwave(S, { color: glow, radius: 1.05, duration: 0.3, thickness: 0.07, intensity: 3.2, facing: 'y' });
    fx.shockwave([disc.x, 0.045, disc.z], { color: accent, radius: 3.6, duration: 0.55, thickness: 0.025, intensity: 2.2, facing: 'y' });
    fx.sphere([S.x, S.y + 0.05, S.z], { mode: 'energy', radius: 0.22, color: glow, intensity: 2.2, duration: 0.18, grow: 0.04 });
    // molten splash: two side fans + a low spray skidding over the disc (keeps the face clear)
    for (const sx of [-1, 1]) {
      fx.burst({
        count: 26,
        at: S,
        spread: 0.04,
        velocity: { dir: [sx * 0.85, 1, 0.2], cone: 0.55, speed: [3, 7.5] },
        life: [0.22, 0.5],
        size: [0.022, 0.048],
        color: [core, hot, glow],
        gravity: 11,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.4,
      });
    }
    fx.burst({
      count: 22,
      at: S,
      spread: 0.04,
      velocity: { dir: [0, 0.3, 1], cone: 0.7, speed: [2, 5] },
      life: [0.18, 0.4],
      size: [0.018, 0.04],
      color: [core, hot, accent],
      gravity: 9,
      drag: 2.5,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3.2,
    });
    fx.burst({
      count: 14,
      at: S,
      spread: 0.05,
      velocity: { dir: [0, 1, 0.3], cone: 1.0, speed: [1.5, 3.5] },
      life: [0.45, 0.8],
      size: [0.025, 0.045],
      color: [hot, accent],
      gravity: 9,
      drag: 1,
      shape: 'ember',
      hot: 0.8,
      intensity: 2.6,
    });
    sc.char.visible = true;
    sc.glow.visible = true;
  }, [], T_STRIKE);
  roomFlash(T_STRIKE, 0.36, 0.2, core);
  tl.call(() => fx.pedestalGlow(glow, 1.2, 0.2), [], T_STRIKE + 0.05);

  // every slab on the table catches the flash in its glass (tweened in tl, restored on dispose)
  for (const s of tableSlabs) {
    const p0 = s.sweepPos.value;
    tl.fromTo(s.sweepPos, { value: -0.3 }, { value: 1.9, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_STRIKE);
    tl.fromTo(s.sweepIntensity, { value: 1.3 }, { value: 0, duration: 0.18, ease: 'power1.in', immediateRender: false }, T_STRIKE + 0.12);
    tl.set(s.sweepPos, { value: p0 }, T_STRIKE + 0.31);
    fx.onDispose(() => {
      s.sweepPos.value = p0;
      s.sweepIntensity.value = 0;
    });
  }

  // channel flicker → one re-strike along the same path → gone before the landing
  tl.to(ch.I, { value: 2.0, duration: 0.05, ease: 'power2.out' }, T_STRIKE + 0.012);
  tl.to(ch.H, { value: 0.45, duration: 0.05, ease: 'power2.out' }, T_STRIKE + 0.012);
  tl.set(ch.I, { value: 0.45 }, T_STRIKE + 0.066);
  tl.set(ch.H, { value: 0.12 }, T_STRIKE + 0.066);
  tl.set(ch.I, { value: 6 }, T_RESTRIKE);
  tl.set(ch.H, { value: 0.9 }, T_RESTRIKE);
  tl.to(ch.I, { value: 1.0, duration: 0.03, ease: 'power2.out' }, T_RESTRIKE + 0.01);
  tl.to(ch.H, { value: 0, duration: T_CH_GONE - T_RESTRIKE - 0.012, ease: 'power2.in' }, T_RESTRIKE + 0.012);
  tl.to(ch.I, { value: 0, duration: T_CH_GONE - T_RESTRIKE - 0.04, ease: 'power2.in' }, T_RESTRIKE + 0.04);
  tl.call(() => fx.remove(ch.group), [], T_CH_GONE + 0.012);
  tl.call(() => {
    fx.flash(flashCol, 0.015, 0.04);
    fx.light([S.x, 1.9, S.z - 0.6], { color: core, intensity: 9, duration: 0.12, distance: 8 });
    fx.shake(0.16);
    for (const sx of [-1, 1]) {
      fx.burst({
        count: 11,
        at: S,
        spread: 0.04,
        velocity: { dir: [sx * 0.85, 1, 0.2], cone: 0.6, speed: [2.5, 6] },
        life: [0.18, 0.4],
        size: [0.02, 0.04],
        color: [core, hot],
        gravity: 10,
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }
  }, [], T_RESTRIKE);
  roomFlash(T_RESTRIKE, 0.38, 0.24, core);

  // Lichtenberg scorch: burns outward with the stroke, cools to char
  tl.fromTo(sc.grow, { value: 0 }, { value: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_STRIKE);
  tl.set(sc.heat, { value: 1.1 }, T_STRIKE);
  tl.to(sc.heat, { value: 0, duration: 0.4, ease: 'power2.in' }, T_STRIKE + 0.08);
  tl.to(sc.charO, { value: 0.9, duration: 0.18, ease: 'power1.out' }, T_STRIKE + 0.03);
  tl.call(() => {
    fx.burst({
      count: 10,
      at: [S.x, S.y + 0.05, S.z + 0.1],
      spread: [0.18, 0.03, 0.14],
      velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.25, 0.6] },
      life: [0.7, 1.1],
      size: [0.1, 0.2],
      endScale: 2.4,
      color: [smoke, scorch],
      gravity: -0.4,
      drag: 1.2,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: 0.42,
    });
  }, [], T_STRIKE + 0.12);

  /* the slab: appears on the strike as a silhouette cut out of the stroke, hovering, then drops */
  reveal(ctx, tl, T_STRIKE);
  tl.set(slab.group.position, { y: rest.position.y + 0.42 }, T_STRIKE);
  tl.set(slab.group.rotation, { z: rest.rotation.z + 0.045 }, T_STRIKE);
  tl.set(slab.dim, { value: 1 }, T_STRIKE);
  tl.to(slab.dim, { value: 0.55, duration: 0.04, ease: 'power1.out' }, T_STRIKE + 0.03);
  tl.to(slab.dim, { value: 0, duration: 0.1, ease: 'power1.out', onComplete: () => (dimDone = true) }, T_RESTRIKE + 0.02);
  tl.to(slab.group.position, { y: rest.position.y, duration: T_LAND - T_DROP, ease: 'power2.in' }, T_DROP);
  tl.to(slab.group.rotation, { z: rest.rotation.z, duration: T_LAND - T_DROP, ease: 'power2.in' }, T_DROP);
  squash(ctx, tl, T_LAND, 0.09, 0.28);
  tl.call(() => {
    fx.sfx('card_place', { volume: 0.42 });
    fx.shake(0.12);
    fx.burst({
      count: 12,
      at: [rest.position.x, disc.y + 0.02, rest.position.z + 0.1],
      spread: [0.45, 0.01, 0.08],
      velocity: { dir: [0, 1, 0.4], cone: 0.6, speed: [0.3, 0.8] },
      life: [0.3, 0.5],
      size: [0.05, 0.09],
      endScale: 2,
      color: [smoke],
      gravity: -0.2,
      drag: 2,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: 0.3,
    });
  }, [], T_LAND);

  /* 0.37 — strike two (accent colour) beside the slab */
  strike(ch2, T_BOLT2, 4.5);
  tl.call(() => {
    fx.light([hit2.x - 0.1, 0.9, hit2.z + 0.3], { color: accent, intensity: 7, duration: 0.15 });
    fx.flash(accentCore, 0.015, 0.04);
    fx.shake(0.16);
    fx.shockwave(hit2, { color: accent, radius: 0.5, duration: 0.22, thickness: 0.1, intensity: 3, facing: 'y' });
    fx.burst({
      count: 26,
      at: hit2,
      spread: 0.03,
      velocity: { dir: [-0.4, 1, 0.25], cone: 1.0, speed: [2, 5] },
      life: [0.18, 0.4],
      size: [0.018, 0.035],
      color: [accentCore, accent],
      gravity: 10,
      drag: 2.5,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
  }, [], T_BOLT2);
  roomFlash(T_BOLT2, 0.34, 0.26, accentCore);

  /* 0.45 — strike three finds the slab; the charge splits and crawls round the frame */
  strike(ch3, T_BOLT3, 4.5);
  tl.call(() => {
    // lit from above/behind the top edge: catches the frame, never floods the portrait
    fx.light([top3.x + 0.2, top3.y + 0.5, top3.z - 0.35], { color: core, intensity: 4, duration: 0.15, distance: 4 });
    fx.flash(flashCol, 0.015, 0.04);
    fx.shake(0.14);
    slab.pulse(1.3, 0.35);
    fx.burst({
      count: 22,
      at: top3,
      spread: 0.04,
      velocity: { dir: [0.3, 1, 0.3], cone: 1.0, speed: [1.5, 4.5] },
      life: [0.15, 0.4],
      size: [0.016, 0.032],
      color: [core, hot],
      gravity: 8,
      drag: 2.5,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
    // one quieter, brighter layer of the character's sound (skipped for long rolls: no stacking)
    if (fx.vfx.audio.duration(sfxKey) <= 1.2) fx.sfx(sfxKey, { volume: 0.3, rate: 1.12 });
  }, [], T_BOLT3);
  roomFlash(T_BOLT3, 0.34, 0.3, core);
  rattle(ctx, tl, T_BOLT3 + 0.01, 0.013, 0.26, 9);

  // two crawlers, opposite directions, meeting at the bottom edge
  const stations: number[][] = [];
  for (let c = 0; c < 2; c++) {
    const st: number[] = [0];
    for (let i = 1; i < ARC_HOPS; i++) st.push((i / ARC_HOPS) * PERIM + (Math.random() - 0.5) * 0.12);
    st.push(PERIM);
    stations.push(st);
  }
  const arcCols = [mixHex(glow, WARM_WHITE, 0.55), accentCore];
  for (let i = 0; i < ARC_HOPS; i++) {
    for (let c = 0; c < 2; c++) {
      const side = c === 0 ? 1 : -1;
      tl.call(() => {
        const [ax, ay] = perimPoint(stations[c]![i]!, side);
        const [bx, by] = perimPoint(stations[c]![i + 1]!, side);
        const a = slabPoint(ctx, ax, ay, 0.075, new THREE.Vector3());
        const b = slabPoint(ctx, bx, by, 0.075, new THREE.Vector3());
        const col = arcCols[c]!;
        fx.bolt(a, b, { color: col, width: 0.014, jitter: 0.2, segments: 7, branches: 0, duration: 0.11, intensity: 4.2 });
        fx.burst({ count: 1, at: b, life: 0.09, size: 0.2, endScale: 0.4, color: col, shape: 'dot', intensity: 4 });
        const out = new THREE.Vector3(bx, by, 0.6).normalize();
        fx.burst({
          count: 4,
          at: b,
          velocity: { dir: [out.x, out.y, out.z], cone: 0.7, speed: [1, 2.6] },
          life: [0.1, 0.22],
          size: [0.012, 0.024],
          color: [col, core],
          gravity: 5,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          hot: 1,
          intensity: 3,
        });
      }, [], T_ARC + i * ARC_DT + c * 0.012);
    }
  }

  /* 0.70 — the crawlers meet and ground into the scorch (soft: we are in the readability window) */
  tl.call(() => {
    const a = slabPoint(ctx, 0, -0.79, 0.06, new THREE.Vector3());
    const g = new THREE.Vector3(S.x - 0.02, S.y, S.z + 0.3);
    fx.bolt(a, g, { color: core, width: 0.012, jitter: 0.16, segments: 8, branches: 0, duration: 0.1, intensity: 3.6 });
    fx.light([g.x, 0.7, g.z + 0.3], { color: glow, intensity: 1.2, duration: 0.14 });
    fx.shockwave(g, { color: hot, radius: 0.36, duration: 0.16, thickness: 0.1, intensity: 1.5, facing: 'y' });
    fx.burst({
      count: 12,
      at: g,
      spread: 0.02,
      velocity: { dir: [0, 1, 0.5], cone: 1.0, speed: [1.0, 2.6] },
      life: [0.12, 0.28],
      size: [0.012, 0.026],
      color: [core, hot],
      gravity: 9,
      drag: 2,
      shape: 'spark',
      stretch: 0.04,
      hot: 1,
      intensity: 2.6,
    });
    fx.burst({
      count: 6,
      at: [g.x, g.y + 0.04, g.z],
      spread: [0.06, 0.02, 0.06],
      velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.3, 0.55] },
      life: [0.6, 0.9],
      size: [0.06, 0.12],
      endScale: 2.6,
      color: [smoke],
      gravity: -0.3,
      drag: 1,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: 0.38,
    });
  }, [], T_GROUND);
  tl.to(sc.heat, { value: 0.3, duration: 0.02 }, T_GROUND);
  tl.to(sc.heat, { value: 0, duration: 0.16, ease: 'power2.in' }, T_GROUND + 0.025);

  /* 0.58 — the room comes back (slab readable for the last ~0.3 s) */
  tl.call(() => {
    fx.ambience(1, 0.3);
    fx.key({ color: keyWarm, intensity: 1.12, duration: 0.3 });
    fx.post('exposure', 1, 0.3);
    fx.pedestalGlow(glow, 1.4, 0.35);
    fx.tween(sc.charO, { value: 0, duration: 0.9, delay: 0.25, ease: 'power1.in' });
  }, [], T_RESTORE);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.46);
  settle(ctx, tl, T_SETTLE, 0.12);

  /* 0.86 — after a beat: one tiny residual tic */
  tl.call(() => {
    const a = slabPoint(ctx, -HX, 0.6, 0.075, new THREE.Vector3());
    const b = slabPoint(ctx, -0.3, HY, 0.075, new THREE.Vector3());
    fx.bolt(a, b, { color: accentCore, width: 0.008, jitter: 0.25, segments: 5, branches: 0, duration: 0.06, intensity: 3.2 });
    fx.burst({ count: 3, at: b, velocity: { dir: [0, 1, 0.4], cone: 0.8, speed: [0.8, 1.8] }, life: [0.08, 0.16], size: [0.01, 0.02], color: [accentCore, core], gravity: 5, shape: 'spark', stretch: 0.04, hot: 1, intensity: 3 });
    fx.sfx('ui_hover', { volume: 0.16, rate: 1.7 });
  }, [], T_TIC);
};

export default lightning;
