import * as THREE from 'three/webgpu';
import { uniform, uv, positionLocal, float, vec2, length, atan, fract, floor, abs, smoothstep, step, mix, max, hash } from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, settle, rattle, slabPoint, mixHex } from '../choreo';
import { DEVICE } from '../../engine/device';
import { plateMaterial } from '../plate';

/**
 * HALFTONE — "Splash Page": the slab bursts onto the pedestal like a comic-book panel.
 *
 *  0.00  Wind-up — manga focus lines slam in from the frame edges and start to "boil"
 *        (re-drawn on twos, 12 fps); the vault dims; a sticker-sized slab (scale 0.3) crouches
 *        low over the pedestal, squashing and twisting like a spring. Quick whoosh.
 *  0.15  POP! (character SFX) — the slab springs to 1.15 with stretch-then-squash and an
 *        elastic wobble; behind it a flat printed STARBURST (paper keyline / secondary outline /
 *        ink keyline / primary fill with sun-rays and Ben-Day dots that ink in toward the rim)
 *        pops with back.out + wobble; a halftone dot shockwave rings out; two regular rings of
 *        ink dots are thrown out; registration-offset "misprint" (chroma) + FOV punch-in.
 *  0.27  Freeze-frame (hit-stop) on the squash apex — one comic panel.
 *  0.36  Lettering — a character onomatopoeia (SMASH!, WAHOO!, THWIP!... or POW!/BAM!/WHAM!)
 *        pops at the top-right with a second, higher pop; extruded block letters with a paper
 *        halo and halftone shading; printed confetti flutters off; the starburst throbs.
 *  0.52  A "ting!" shine on the slab's top-left corner + a glass sweep.
 *  0.55  Exit — focus lines retract, the lettering zips off, the starburst drains its dots and
 *        spins shut behind the slab (gone by ~0.78); the slab settles at rest (~0.90).
 *  ~0.94 s. Every colour comes from ctx.colors (flat printed inks, never neon).
 */

type FU = THREE.UniformNode<'float', number>;
type CNode = THREE.Node<'vec3'>;

const PAPER = '#F2EDE4';
const WARM = '#FFE9CF';
const TAU = Math.PI * 2;

const T_POP = 0.15;
const T_APEX = 0.27;
const T_WORD = 0.36;
const T_SHINE = 0.52;
const T_EXIT = 0.55;
const T_SETTLE = 0.76;

/** Starburst outer radius (world units) and its layers (paper / outline / ink / fill). */
const BURST_R = 1.42;
const BURST_SPIKES = 13;
const LAYERS = [1.16, 1.115, 1.045, 1.0] as const;

/** Onomatopoeia for a few beloved cartoon/comic pickers; everyone else gets a classic. */
const WORDS: Record<string, string> = {
  'all-might': 'SMASH!',
  mario: 'WAHOO!',
  'monkey-d-luffy': 'GOMU!',
  'spider-man': 'THWIP!',
  cuphead: 'PARRY!',
  'plastic-man': 'BOING!',
  joker: 'HA HA!',
  waluigi: 'WAAH!',
  'phoenix-wright': 'OBJECTION!',
  'joseph-joestar': 'OH MY GOD!',
  buggy: 'BARA!',
  'peppino-spaghetti': 'PIZZA!',
  'captain-america': 'ASSEMBLE!',
  'harley-quinn': 'BONK!',
  'kite-man': 'HELL YEAH!',
  'squirrel-girl': 'NUTS!',
  'mumen-rider': 'JUSTICE!',
  'reigen-arataka': 'SALT!',
};
const CLASSICS = ['POW!', 'BAM!', 'WHAM!', 'KAPOW!', 'ZAP!', 'BOOM!'];

const FONT = (px: number): string => `600 ${px}px Oswald, "Arial Black", Impact, sans-serif`;
// Warm the display font so the lettering canvas can use it on the first entrance.
if (typeof document !== 'undefined' && document.fonts) void document.fonts.load(FONT(200), 'POW!').catch(() => undefined);

/* ── colour ─────────────────────────────────────────────────────────────── */

const WHITE = new THREE.Color(1, 1, 1);

function lum(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Push a colour toward white until it reaches a minimum (linear) luminance: ink that still reads in the dark vault. */
function lift(c: THREE.Color, minL: number): THREE.Color {
  const out = c.clone();
  for (let i = 0; i < 14 && lum(out) < minL; i++) out.lerp(WHITE, 0.1);
  return out;
}

const hex = (c: THREE.Color): string => `#${c.getHexString()}`;

interface Inks {
  fill: string;
  fillLight: string;
  dots: string;
  outline: string;
  /** The lighter of the two inks (lettering face, dot rings, light). */
  light: string;
  /** The darker ink (lettering extrusion). */
  dark: string;
  /** Near-black keyline tinted with the dark ink. */
  ink: string;
}

function inks(ctx: EntranceContext): Inks {
  const { primary, secondary } = ctx.colors;
  const lighterIsSecondary = lum(secondary) >= lum(primary);
  const lightSrc = lighterIsSecondary ? secondary : primary;
  const darkSrc = lighterIsSecondary ? primary : secondary;
  const fill = lift(primary, 0.05);
  return {
    fill: hex(fill),
    fillLight: mixHex(fill, '#FFFFFF', 0.13),
    dots: mixHex(fill, '#000000', 0.5),
    outline: hex(lift(secondary, 0.1)),
    light: hex(lift(lightSrc, 0.22)),
    dark: mixHex(darkSrc, '#000000', 0.35),
    ink: mixHex(darkSrc, '#050507', 0.82),
  };
}

const col = (h: string): CNode => uniform(new THREE.Color(h)) as unknown as CNode;

/* ── small deterministic helpers ────────────────────────────────────────── */

function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flatMaterial(ctx: EntranceContext, depthTest = true): THREE.MeshBasicNodeMaterial {
  return ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
}

/* ── camera-facing placement (runs in onBeforeRender: zero allocations, no 1-frame lag) ── */

const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _d = new THREE.Vector3();

/** Face the camera, anchored at `anchor` + camera-right/up offsets, pushed `depth` along the view ray. */
function placeBillboard(obj: THREE.Object3D, cam: THREE.Camera, anchor: THREE.Vector3, right: number, up: number, depth: number): void {
  _r.set(1, 0, 0).applyQuaternion(cam.quaternion);
  _u.set(0, 1, 0).applyQuaternion(cam.quaternion);
  _d.subVectors(anchor, cam.position).normalize();
  obj.position.copy(anchor).addScaledVector(_r, right).addScaledVector(_u, up).addScaledVector(_d, depth);
  obj.quaternion.copy(cam.quaternion);
  obj.updateMatrixWorld(true);
}

/* ── 1. manga focus lines (screen overlay) ─────────────────────────────── */

interface FocusLines {
  inner: FU;
  alpha: FU;
  seed: FU;
}

const FOCUS_D = 1.0;
const FOCUS_COVER = 1.35;
const FOCUS_N = 60;

function focusLines(ctx: EntranceContext, ink: Inks): FocusLines {
  const { fx, rest } = ctx;
  const inner = uniform(2.2);
  const alpha = uniform(0);
  const seed = uniform(0);
  const aspect = uniform(16 / 9);
  const mat = flatMaterial(ctx, false);
  // q: plane coords in units of half the screen height, centred on the slab
  const q = uv().mul(2.0).sub(1.0).mul(vec2(aspect.mul(FOCUS_COVER), FOCUS_COVER));
  const r = length(q);
  const s = atan(q.y, q.x).mul(FOCUS_N / TAU).add(FOCUS_N);
  const id = floor(s);
  const f = abs(fract(s).sub(0.5));
  const h1 = hash(id.add(seed));
  const h2 = hash(id.mul(1.37).add(seed).add(11.0));
  const h3 = hash(id.mul(2.11).add(seed).add(29.0));
  const start = inner.add(h1.mul(0.42));
  const taper = smoothstep(start, start.add(h2.mul(0.5).add(0.35)), r);
  const halfW = h2.mul(0.3).add(0.07).mul(taper);
  const line = smoothstep(halfW, halfW.sub(0.07), f).mul(step(0.36, h3)).mul(step(start, r));
  mat.colorNode = mix(col(PAPER), col(ink.light), step(0.72, h1));
  mat.opacityNode = line.mul(alpha).mul(0.88);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  mesh.renderOrder = 40;
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => {
    const cam = fx.camera;
    _d.subVectors(rest.position, cam.position).normalize();
    mesh.position.copy(cam.position).addScaledVector(_d, FOCUS_D);
    mesh.quaternion.copy(cam.quaternion);
    const halfH = FOCUS_D * Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);
    mesh.scale.set(halfH * cam.aspect * FOCUS_COVER, halfH * FOCUS_COVER, 1);
    aspect.value = cam.aspect;
    mesh.updateMatrixWorld(true);
  };
  return { inner, alpha, seed };
}

/* ── 2. the printed starburst (behind the slab, depth-tested) ───────────── */

interface Burst {
  pop: THREE.Group;
  dotGrow: FU;
  opacity: FU;
  rayPhase: FU;
}

function starPoints(rand: () => number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const n = BURST_SPIKES * 2;
  const a0 = rand() * TAU;
  for (let i = 0; i < n; i++) {
    const outer = i % 2 === 0;
    const a = a0 + (i / n) * TAU + (rand() - 0.5) * (TAU / n) * 0.55;
    const r = outer ? BURST_R * (0.78 + rand() * 0.24) : BURST_R * (0.56 + rand() * 0.1);
    pts.push(new THREE.Vector2(Math.cos(a) * r * 1.1, Math.sin(a) * r));
  }
  return pts;
}

function starburst(ctx: EntranceContext, ink: Inks): Burst {
  const { fx } = ctx;
  const dotGrow = uniform(0);
  const opacity = uniform(1);
  const rayPhase = uniform(0);
  const anchor = new THREE.Group();
  const pop = new THREE.Group();
  pop.scale.setScalar(0.001);
  anchor.add(pop);
  fx.add(anchor);

  const pts = starPoints(rng(strHash(ctx.character.id)));
  const colours = [PAPER, ink.outline, ink.ink];
  LAYERS.forEach((k, i) => {
    const shape = new THREE.Shape(pts.map((p) => p.clone().multiplyScalar(k)));
    const mat = flatMaterial(ctx);
    if (i < 3) {
      mat.colorNode = col(colours[i]!);
    } else {
      // primary fill: alternating sun-rays + Ben-Day dots (45° screen) that grow toward the rim
      const p = positionLocal.xy.div(BURST_R);
      const r = length(p);
      const rays = step(0.5, fract(atan(p.y, p.x).mul(16 / TAU).add(rayPhase)));
      const base = mix(col(ink.fill), col(ink.fillLight), rays);
      const g = vec2(p.x.add(p.y), p.y.sub(p.x)).mul(0.7071 / 0.05);
      const dd = length(fract(g).sub(0.5));
      const rad = smoothstep(0.28, 1.0, r).mul(0.6).mul(dotGrow);
      const dotM = smoothstep(rad, rad.sub(0.08), dd);
      mat.colorNode = mix(base, col(ink.dots), dotM);
    }
    mat.opacityNode = opacity;
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
    mesh.renderOrder = 14 + i;
    mesh.frustumCulled = false;
    pop.add(mesh);
    // the first-drawn layer keeps the whole burst facing the camera, right behind the slab
    // (anchored to the live slab position, so the wind-up "sticker" burst crouches with it)
    if (i === 0) mesh.onBeforeRender = () => placeBillboard(anchor, fx.camera, ctx.slab.group.position, 0, 0.08, 0.6);
  });
  fx.onUpdate((dt) => {
    rayPhase.value += dt * 0.35;
  });
  return { pop, dotGrow, opacity, rayPhase };
}

/* ── 3. halftone dot shockwave (overlay ring around the slab) ───────────── */

interface DotWave {
  prog: FU;
  opacity: FU;
}

const WAVE_R = 2.7;

function dotWave(ctx: EntranceContext, ink: Inks): DotWave {
  const { fx, rest } = ctx;
  const prog = uniform(0);
  const opacity = uniform(0);
  const CELL = 0.105;
  const mat = flatMaterial(ctx, false);
  const g = uv().sub(0.5).mul(2 * WAVE_R / CELL);
  const ci = floor(g).add(0.5);
  const rc = length(ci).mul(CELL);
  const front = prog.mul(WAVE_R * 0.96 - 1.12).add(1.12);
  const band = smoothstep(0.34, 0.0, abs(rc.sub(front)));
  const trail = smoothstep(front.sub(1.1), front, rc).mul(step(rc, front)).mul(0.5);
  const life = float(1).sub(prog.mul(prog));
  const rad = max(band, trail).mul(0.52).mul(life);
  const m = smoothstep(rad, rad.sub(0.08), length(g.sub(ci))).mul(step(1.12, rc));
  mat.colorNode = col(ink.light);
  mat.opacityNode = m.mul(opacity);
  const anchor = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WAVE_R * 2, WAVE_R * 2), mat);
  mesh.rotation.z = Math.PI / 4;
  mesh.renderOrder = 34;
  mesh.frustumCulled = false;
  anchor.add(mesh);
  fx.add(anchor);
  mesh.onBeforeRender = () => placeBillboard(anchor, fx.camera, rest.position, 0, 0, -0.2);
  return { prog, opacity };
}

/* ── 4. lettering card (procedural canvas, tracked) ─────────────────────── */

interface Lettering {
  pop: THREE.Group;
  material: THREE.Material;
}

/**
 * The block letters' thickness (world units). On computers the letters are a real card in the room (plate.ts):
 * the dark block behind the face is its side wall, seen as the camera looks at it from off-axis. Phones keep it
 * painted into the canvas.
 */
const LET_DEPTH = 0.11;

const LET_W = 1024;
const LET_H = 400;
const LET_WORLD_W = 1.5;

function drawLettering(canvas: HTMLCanvasElement, word: string, ink: Inks, painted: boolean): void {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, LET_W, LET_H);
  let size = 240;
  c.font = FONT(size);
  const maxW = LET_W * 0.74;
  const w = c.measureText(word).width;
  if (w > maxW) size = Math.floor((size * maxW) / w);
  c.font = FONT(size);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  const ext = Math.max(6, Math.round(size * 0.075));
  const cx = LET_W / 2 - ext * 0.5;
  const cy = LET_H / 2 - ext * 0.5 + size * 0.05;
  // italic shear for speed
  c.setTransform(1, 0, -0.2, 1, cx + cy * 0.2, cy);
  // paper halo around letters + extrusion (painted only where the card has no real depth)
  c.strokeStyle = PAPER;
  c.lineWidth = size * 0.25;
  for (let i = 0; i <= (painted ? ext : 0); i += 2) c.strokeText(word, i, i);
  // extruded block
  c.fillStyle = ink.dark;
  c.strokeStyle = ink.dark;
  c.lineWidth = size * 0.09;
  for (let i = painted ? ext : 0; i >= 1; i--) {
    c.strokeText(word, i, i);
    c.fillText(word, i, i);
  }
  // ink keyline
  c.strokeStyle = ink.ink;
  c.lineWidth = size * 0.1;
  c.strokeText(word, 0, 0);
  // face: flat light ink with halftone shading toward the bottom
  const face = document.createElement('canvas');
  face.width = LET_W;
  face.height = LET_H;
  const f = face.getContext('2d');
  if (!f) return;
  f.font = FONT(size);
  f.textAlign = 'center';
  f.textBaseline = 'middle';
  f.setTransform(1, 0, -0.2, 1, cx + cy * 0.2, cy);
  f.fillStyle = ink.light;
  f.fillText(word, 0, 0);
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.globalCompositeOperation = 'source-atop';
  f.fillStyle = mixHex(ink.light, ink.dark, 0.45);
  const step = 13;
  const top = cy - size * 0.05;
  for (let y = 0, row = 0; y < LET_H; y += step, row++) {
    const k = Math.min(1, Math.max(0, (y - top) / (size * 0.48)));
    const rad = k * step * 0.52;
    if (rad < 0.6) continue;
    for (let x = row % 2 ? step / 2 : 0; x < LET_W; x += step) {
      f.beginPath();
      f.arc(x, y, rad, 0, TAU);
      f.fill();
    }
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(face, 0, 0);
}

function lettering(ctx: EntranceContext, ink: Inks): Lettering {
  const { fx, rest, character } = ctx;
  const word = WORDS[character.id] ?? CLASSICS[strHash(character.id) % CLASSICS.length]!;
  const canvas = document.createElement('canvas');
  canvas.width = LET_W;
  canvas.height = LET_H;
  const solid = !DEVICE.handheld;
  drawLettering(canvas, word, ink, !solid);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(FONT(200), word)) {
    void document.fonts
      .load(FONT(200), word)
      .then(() => {
        if (fx.isDisposed) return;
        drawLettering(canvas, word, ink, !solid);
        tex.needsUpdate = true;
      })
      .catch(() => undefined);
  }
  const planeH = (LET_WORLD_W * LET_H) / LET_W;
  let material: THREE.Material;
  if (solid) {
    const plate = fx.track(plateMaterial(tex, { w: LET_WORLD_W, h: planeH, depth: LET_DEPTH, side: ink.dark, glow: 0.6 }));
    plate.depthTest = false;
    material = plate;
  } else {
    const flat = flatMaterial(ctx, false);
    flat.map = tex;
    flat.opacity = 1;
    material = flat;
  }
  const anchor = new THREE.Group();
  const pop = new THREE.Group();
  pop.scale.setScalar(0.001);
  pop.rotation.z = -0.14;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(LET_WORLD_W, planeH), material);
  mesh.renderOrder = 38;
  mesh.frustumCulled = false;
  pop.add(mesh);
  anchor.add(pop);
  fx.add(anchor);
  mesh.onBeforeRender = () => placeBillboard(anchor, fx.camera, rest.position, 1.12, 0.72, -0.4);
  return { pop, material };
}

/* ── particles: regular rings of ink dots, confetti, shine ──────────────── */

function dotRing(
  ctx: EntranceContext,
  o: { count: number; r0: number; speed: number; size: number; colors: readonly string[]; life: number; phase?: number; delay?: number },
): void {
  const { fx, rest } = ctx;
  const cam = fx.camera;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
  const toCam = new THREE.Vector3().subVectors(cam.position, rest.position).normalize();
  const centre = rest.position.clone().addScaledVector(toCam, 0.35);
  const dir = new THREE.Vector3();
  const at = new THREE.Vector3();
  for (let i = 0; i < o.count; i++) {
    const a = ((i + (o.phase ?? 0)) / o.count) * TAU;
    dir.copy(right).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a) * 0.92);
    at.copy(centre).addScaledVector(dir, o.r0);
    fx.burst({
      count: 1,
      at: at.clone(),
      velocity: { dir: dir.clone().normalize(), cone: 0, speed: o.speed },
      life: o.life,
      size: o.size,
      endScale: 0,
      color: o.colors[i % o.colors.length]!,
      drag: 6,
      shape: 'dot',
      blend: 'alpha',
      intensity: 1,
      delay: o.delay ?? 0,
    });
  }
}

/* ── the entrance ───────────────────────────────────────────────────────── */

const halftone: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, character } = ctx;
  const ink = inks(ctx);
  const lines = focusLines(ctx, ink);
  const burst = starburst(ctx, ink);
  const wave = dotWave(ctx, ink);
  const word = lettering(ctx, ink);
  // behind / below the slab: washes the pedestal and table in the ink colour, never the portrait
  const backlight = rest.position.clone().add(new THREE.Vector3(0, -0.55, -0.45));

  // anime "on twos": the focus lines are re-drawn 12 times a second (freezes with hit-stop)
  let boil = 0;
  fx.onUpdate((dt) => {
    boil += dt;
    if (boil >= 1 / 12) {
      boil = 0;
      lines.seed.value = (lines.seed.value + 7.31) % 997;
    }
  });

  /* 0.00 — wind-up */
  tl.call(() => {
    fx.sfx('card_whoosh', { volume: 0.45, rate: 1.3 });
    fx.ambience(0.45, 0.14);
    fx.key({ color: mixHex(WARM, ink.light, 0.2), intensity: 1.1, duration: 0.15 });
  }, [], 0);
  tl.fromTo(lines.alpha, { value: 0 }, { value: 1, duration: 0.05, ease: 'none', immediateRender: false }, 0);
  tl.fromTo(lines.inner, { value: 2.2 }, { value: 0.62, duration: 0.14, ease: 'power3.out', immediateRender: false }, 0);

  reveal(ctx, tl, 0.02);
  const g = slab.group;
  const b = slab.body;
  const lowY = rest.position.y - 0.45;
  tl.fromTo(g.position, { x: rest.position.x, y: lowY, z: rest.position.z }, { y: lowY - 0.04, duration: T_POP, ease: 'power2.in', immediateRender: false }, 0);
  tl.fromTo(g.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 0.26, y: 0.26, z: 0.26, duration: T_POP, ease: 'power2.in', immediateRender: false }, 0);
  tl.fromTo(g.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z }, { z: rest.rotation.z + 0.14, duration: T_POP, ease: 'power2.in', immediateRender: false }, 0);
  tl.fromTo(b.scale, { x: 1, y: 1, z: 1 }, { x: 1.2, y: 0.78, z: 1, duration: T_POP, ease: 'power2.in', immediateRender: false }, 0);
  rattle(ctx, tl, 0.03, 0.014, 0.1, 5);

  /* 0.15 — POP! */
  tl.to(g.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: 0.16, ease: 'back.out(2.2)' }, T_POP);
  tl.to(g.scale, { x: 1.15, y: 1.15, z: 1.15, duration: T_APEX - T_POP, ease: 'power4.out' }, T_POP);
  tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'elastic.out(1, 0.45)' }, T_APEX);
  tl.to(g.rotation, { z: rest.rotation.z, duration: 0.5, ease: 'elastic.out(1.1, 0.32)' }, T_POP);
  tl.to(b.scale, { x: 0.84, y: 1.2, z: 1, duration: 0.07, ease: 'power3.out' }, T_POP);
  tl.to(b.scale, { x: 1.07, y: 0.93, z: 1, duration: 0.07, ease: 'power2.out' }, T_POP + 0.07);
  tl.to(b.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'elastic.out(1.2, 0.4)' }, T_POP + 0.14);

  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_halftone', { volume: 1 });
    fx.light(backlight, { color: ink.light, intensity: 9, duration: 0.45 });
    fx.flash(mixHex(PAPER, ink.light, 0.4), 0.07, 0.09);
    fx.fov(-2.6);
    fx.shake(0.14);
    fx.post('chroma', 0.007, 0.03);
    fx.post('saturation', 1.15, 0.1);
    fx.pedestalGlow(ink.light, 2.0, 0.1);
    fx.pedestalKick(7, 0.9);
    dotRing(ctx, { count: 20, r0: 1.0, speed: 5.2, size: 0.12, colors: [ink.light, ink.fill], life: 0.5 });
    dotRing(ctx, { count: 30, r0: 0.9, speed: 8.4, size: 0.065, colors: [PAPER], life: 0.42, phase: 0.5, delay: 0.025 });
  }, [], T_POP);

  // starburst: a sticker-sized burst crouches with the slab during the wind-up, then POPS
  tl.fromTo(burst.pop.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 0.22, y: 0.22, z: 0.22, duration: 0.09, ease: 'back.out(3)', immediateRender: false }, 0.02);
  tl.fromTo(burst.pop.rotation, { z: 0.25 }, { z: -0.42, duration: T_POP - 0.02, ease: 'power2.in', immediateRender: false }, 0.02);
  tl.to(burst.pop.scale, { x: 1.12, y: 1.12, z: 1.12, duration: 0.16, ease: 'back.out(2.2)' }, T_POP);
  tl.to(burst.pop.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power2.inOut' }, T_POP + 0.16);
  tl.to(burst.pop.rotation, { z: 0, duration: 0.55, ease: 'elastic.out(1.1, 0.35)' }, T_POP);
  tl.fromTo(burst.dotGrow, { value: 0 }, { value: 1, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_POP + 0.04);
  // dot shockwave
  tl.set(wave.opacity, { value: 1 }, T_POP);
  tl.fromTo(wave.prog, { value: 0 }, { value: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_POP);
  tl.set(wave.opacity, { value: 0 }, T_POP + 0.5);
  // focus lines get shoved outward by the pop, then breathe back
  tl.to(lines.inner, { value: 0.8, duration: 0.08, ease: 'power2.out' }, T_POP);
  tl.to(lines.inner, { value: 0.66, duration: 0.22, ease: 'power2.inOut' }, T_POP + 0.08);

  /* 0.27 — freeze-frame */
  tl.call(() => fx.hitStop(0.06, 0.05), [], T_APEX);
  tl.call(() => fx.post('chroma', 0, 0.25), [], T_APEX + 0.05);

  /* 0.36 — lettering + throb */
  tl.fromTo(word.pop.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(3)', immediateRender: false }, T_WORD);
  tl.fromTo(word.pop.rotation, { z: -0.5 }, { z: -0.14, duration: 0.42, ease: 'elastic.out(1.1, 0.4)', immediateRender: false }, T_WORD);
  tl.to(burst.pop.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.05, ease: 'power2.out' }, T_WORD);
  tl.to(burst.pop.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power2.inOut' }, T_WORD + 0.05);
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_halftone', { volume: 0.6, rate: 1.3 });
    const at = slabPoint(ctx, 1.05, 0.72, 0.4, new THREE.Vector3());
    fx.burst({
      count: 18,
      at,
      spread: [0.4, 0.15, 0.05],
      velocity: { dir: [0.3, 1, 0.2], cone: 0.9, speed: [1.2, 2.8] },
      life: [0.45, 0.7],
      size: [0.04, 0.07],
      endScale: 0.6,
      color: [ink.light, ink.fill, PAPER],
      gravity: 5,
      drag: 1.6,
      shape: 'square',
      spin: [-10, 10],
      blend: 'alpha',
      intensity: 1,
    });
  }, [], T_WORD + 0.02);

  /* 0.55 — "ting!" */
  tl.call(() => {
    slab.sweep(0.4, 2.0);
  }, [], T_SHINE - 0.05);
  tl.call(() => {
    const corner = slabPoint(ctx, -0.45, 0.74, 0.1, new THREE.Vector3());
    fx.burst({ count: 1, at: corner, life: 0.32, size: 0.42, endScale: 0.15, color: PAPER, shape: 'star', intensity: 3, spin: 2.5 });
  }, [], T_SHINE);

  /* 0.58 — exit */
  tl.to(lines.inner, { value: 2.3, duration: 0.2, ease: 'power2.in' }, T_EXIT);
  tl.to(lines.alpha, { value: 0, duration: 0.12, ease: 'power1.in' }, T_EXIT + 0.1);
  tl.to(word.pop.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.06, ease: 'power2.out' }, T_EXIT + 0.02);
  tl.to(word.pop.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.14, ease: 'back.in(2)' }, T_EXIT + 0.08);
  tl.to(word.pop.rotation, { z: 0.2, duration: 0.2, ease: 'power2.in' }, T_EXIT + 0.02);
  tl.to(word.material, { opacity: 0, duration: 0.06 }, T_EXIT + 0.16);
  tl.to(burst.dotGrow, { value: 0, duration: 0.12, ease: 'power2.in' }, T_EXIT + 0.01);
  tl.to(burst.pop.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.18, ease: 'back.in(1.3)' }, T_EXIT + 0.05);
  tl.to(burst.pop.rotation, { z: 0.4, duration: 0.18, ease: 'power2.in' }, T_EXIT + 0.05);
  tl.to(burst.opacity, { value: 0, duration: 0.04 }, T_EXIT + 0.2);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.40);
  settle(ctx, tl, T_SETTLE, 0.14);
  tl.to({}, { duration: 0.04 }, '>');
};

export default halftone;
