import * as THREE from 'three/webgpu';
import { uniform, uv, length, smoothstep, step, abs, float, vec3, attribute, positionWorld, mix } from 'three/tsl';
import type { EntranceFn, EntranceContext } from '../types';
import { reveal, settle, mixHex } from '../choreo';
import { TABLE, PEDESTAL, panelBounds } from '../../engine/layout';

/**
 * IMPACT — "Caduta Grave": the slab is hurled down onto the pedestal like a meteorite.
 *
 *  0.00  Telegraph — a soft landing shadow blooms on the pedestal disc and tightens as the
 *        slab approaches; grit trickles from the vault ceiling; low whoosh; the key lamp dims
 *        hard so the falling glass never blows out.
 *  0.02  The slab drops from high and slightly behind (off-frame) with a brutal power-in fall
 *        (0.26 s), top tilted towards the camera; broken, velocity-stretched motion streaks peel
 *        off its side edges (speed lines, never continuous ribbons).
 *  0.22  Air pressure: a faint skim of dust is pushed off the disc just before contact.
 *  0.28  CONTACT — character SFX + a heavy stone thud, hit-stop, short flash, camera shake +
 *        FOV kick, pedestal ring kick. The slab squashes against the disc (bottom edge anchored).
 *        A hot ring on the disc, glowing fissures in the disc (fx.crack) and jagged fault lines
 *        emerging from under the pedestal base over the basalt / travertine (white-hot core that
 *        cools to a dark ember over a wide, ragged dark scar that outlives it), a seismic ring
 *        clipped to the table top, a thick warm-grey dust ring rolling out at table level (plus a
 *        slow billow that lingers through the settle), travertine / grey stone chips arcing
 *        towards the camera and hot sparks. The overhead key lamp flickers from the shock, and
 *        every slab already on the table hops exactly when the seismic ring passes under it.
 *  0.34  Short heavy rebound (a hand's breadth), embers rise from the cooling cracks.
 *  0.52  Second, real touchdown on the disc (small squash, soft thud, small ring + dust), then
 *        the pedestal's levitation catches the slab and lifts it to its hover rest (~0.88).
 *  0.64  Timing joke: one last pebble falls from the ceiling, "tocks" off the slab's top edge
 *        and tumbles away behind it (occluded by the slab before it is removed).
 *  ~1.05 s.
 */

const T_FALL = 0.02;
const T_HIT = 0.28;
const T_HIT2 = 0.52;
const T_LIFT = T_HIT2 + 0.06;
const T_PEBBLE = 0.64;
const T_TINK = 0.81;
const T_END = 1.05;

/** Seismic ring over the table (radius / duration drive the table-slab hop timing). */
const WAVE_R = 8.5;
const WAVE_D = 0.72;

/** Half height of the slab (local units) — used to anchor squashes at the bottom edge. */
const HALF_H = 0.8;

type FUniform = { value: number };

/** Brighten / saturate a colour so glows read even for very dark or desaturated palettes. */
function vivid(c: THREE.Color, minL: number, minS = 0.55): string {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const s = hsl.s > 0.12 ? Math.max(hsl.s, minS) : hsl.s;
  const out = new THREE.Color().setHSL(hsl.h, s, Math.max(hsl.l, minL), THREE.SRGBColorSpace);
  return `#${out.getHexString()}`;
}

/**
 * Height of the table surface under (x, z): the bevelled basalt top sits at ~0.03, the
 * travertine panels and the centre plaque are raised above it.
 */
function surfaceY(x: number, z: number): number {
  if (Math.abs(x) <= 1.34 && Math.abs(z - 1.95) <= 0.51) return 0.045;
  for (const p of [0, 1] as const) {
    const b = panelBounds(p);
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return 0.054;
  }
  return 0.037;
}

/** Soft dark ellipse on the pedestal disc that tightens while the slab falls. */
function landingShadow(ctx: EntranceContext): { mesh: THREE.Mesh; opacity: FUniform } {
  const { fx, pedestalTop } = ctx;
  const opacity = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const r = length(uv().sub(0.5)).mul(2.0);
  mat.colorNode = vec3(0.0, 0.0, 0.0);
  mat.opacityNode = smoothstep(1.0, 0.1, r).mul(opacity);
  const mesh = fx.add(new THREE.Mesh(new THREE.CircleGeometry(1, 40), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pedestalTop.x, pedestalTop.y + 0.008, pedestalTop.z);
  mesh.renderOrder = 16;
  mesh.visible = false;
  return { mesh, opacity };
}

/**
 * Seismic ring lying on the table top, clipped to the table footprint (a plain shockwave would
 * float in mid-air past the table edge). `prog` 0→1 drives radius and fade.
 */
function seismicRing(ctx: EntranceContext, color: string): { mesh: THREE.Mesh; prog: FUniform } {
  const { fx, pedestalTop } = ctx;
  const prog = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  const r = length(uv().sub(0.5)).mul(2.0);
  const band = smoothstep(0.022, 0.0, abs(r.sub(prog)));
  const wake = smoothstep(prog.sub(0.12), prog, r).mul(step(r, prog)).mul(0.1);
  const life = float(1).sub(prog).pow(1.25);
  const onTable = step(abs(positionWorld.x), TABLE.maxX - 0.05)
    .mul(step(positionWorld.z, TABLE.chamferZ))
    .mul(step(TABLE.minZ + 0.05, positionWorld.z));
  mat.colorNode = uniform(new THREE.Color(color)).mul(2.8);
  mat.opacityNode = band.add(wake).mul(life).mul(onTable).mul(step(r, 1.0));
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(WAVE_R * 2, WAVE_R * 2), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pedestalTop.x, 0.06, pedestalTop.z);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, prog };
}

/**
 * Jagged fault lines emerging from under the pedestal base over the basalt / travertine.
 * Two merged ribbon meshes built from the same random paths (with shared per-point width noise,
 * so the edges are ragged): a thin glowing core (additive; white-hot, then the primary colour,
 * then a dark ember as `heat` drops) over a much wider dark scar (alpha, dark gap + slightly
 * lighter broken lips) that outlives the glow and reads as split stone.
 * `grow` is the normalised distance reached by the crack front.
 */
interface Faults {
  glow: THREE.Mesh;
  scar: THREE.Mesh;
  grow: FUniform;
  heat: FUniform;
  scarOpacity: FUniform;
}

function faultLines(ctx: EntranceContext, color: string, count = 7): Faults {
  const { fx, pedestalTop } = ctx;
  // start under the base so every line visibly emerges from the pedestal
  const r0 = PEDESTAL.baseR - 0.15;
  const maxR = r0 + 2.6;
  const zMax = TABLE.chamferZ - 0.1;
  const zMin = TABLE.minZ + 0.1;
  const xMax = TABLE.maxX - 0.1;
  const paths: { pts: [number, number][]; jit: number[]; w0: number; w1: number }[] = [];

  const walk = (x: number, z: number, ang: number, len: number, segs: number, wobble: number): [number, number][] => {
    const pts: [number, number][] = [[x, z]];
    const stepLen = len / segs;
    let a = ang;
    for (let k = 0; k < segs; k++) {
      a += (Math.random() * 2 - 1) * wobble;
      x += Math.cos(a) * stepLen * (0.7 + Math.random() * 0.6);
      z += Math.sin(a) * stepLen * (0.7 + Math.random() * 0.6);
      // stay on the flat top: never run onto the front chamfer or off the table
      if (z > zMax || z < zMin || Math.abs(x) > xMax) break;
      pts.push([x, z]);
    }
    return pts;
  };
  const push = (pts: [number, number][], w0: number, w1: number): void => {
    if (pts.length < 2) return;
    paths.push({ pts, jit: pts.map(() => 0.5 + Math.random() * 1.0), w0, w1 });
  };

  const phase = Math.random() * Math.PI * 2;
  for (let i = 0; i < count + 2; i++) {
    // `count` all around + 2 extra in the camera-facing arc (+z), where they are seen best
    const ang =
      i < count
        ? phase + (i / count) * Math.PI * 2 + (Math.random() * 2 - 1) * 0.22
        : Math.PI * (0.3 + (i - count) * 0.36) + Math.random() * 0.2;
    const len = 1.15 + Math.random() * 1.4;
    const main = walk(pedestalTop.x + Math.cos(ang) * r0, pedestalTop.z + Math.sin(ang) * r0, ang, len, 6, 0.36);
    push(main, 0.04, 0.006);
    if (main.length < 4) continue;
    const branches = Math.random() < 0.5 ? 1 : 0;
    for (let b = 0; b < branches; b++) {
      const [bx, bz] = main[Math.min(main.length - 1, 2 + Math.floor(Math.random() * 3))]!;
      const side = Math.random() < 0.5 ? -1 : 1;
      push(walk(bx, bz, ang + side * (0.5 + Math.random() * 0.4), 0.3 + Math.random() * 0.45, 2, 0.3), 0.024, 0.004);
    }
  }

  const build = (widthMul: number, jitAmt: number, lift: number): THREE.BufferGeometry => {
    const pos: number[] = [];
    const along: number[] = [];
    const across: number[] = [];
    const idx: number[] = [];
    for (const { pts, jit, w0, w1 } of paths) {
      const base = pos.length / 3;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[Math.max(0, k - 1)]!;
        const b = pts[Math.min(pts.length - 1, k + 1)]!;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const dx = (b[0] - a[0]) / l;
        const dz = (b[1] - a[1]) / l;
        const j = 1 + (jit[k]! - 1) * jitAmt;
        const w = (w0 + (w1 - w0) * (k / (pts.length - 1))) * widthMul * j;
        const [x, z] = pts[k]!;
        const d = Math.hypot(x - pedestalTop.x, z - pedestalTop.z) / maxR;
        for (const sd of [-1, 1]) {
          const vx = x - dz * w * sd;
          const vz = z + dx * w * sd;
          pos.push(vx, surfaceY(vx, vz) + lift, vz);
          along.push(d);
          across.push(sd);
        }
        if (k < pts.length - 1) {
          const i = base + k * 2;
          idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    geo.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
    geo.setIndex(idx);
    return geo;
  };

  const grow = uniform(0);
  const heat = uniform(1);
  const scarOpacity = uniform(0.88);
  const a = attribute<'float'>('along', 'float');
  const c = attribute<'float'>('across', 'float');
  const front = smoothstep(grow, grow.sub(0.06), a);

  // thin core: white-hot → primary → dark ember, fading out as it cools
  const glowMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  const prim = uniform(new THREE.Color(color));
  const ember = mix(prim.mul(0.3), prim.mul(2.0), smoothstep(0.12, 0.6, heat));
  glowMat.colorNode = ember.add(vec3(1.0, 0.93, 0.8).mul(smoothstep(0.7, 1.0, heat)).mul(1.4));
  glowMat.opacityNode = smoothstep(1.0, 0.1, abs(c))
    .mul(front)
    .mul(smoothstep(0.0, 0.3, heat))
    .mul(float(1).sub(a.mul(0.55)))
    .min(1.0);
  const glow = fx.add(new THREE.Mesh(build(0.6, 0.6, 0.003), glowMat));
  glow.renderOrder = 17;

  // wide ragged scar: dark gap + slightly lighter broken lips (reads on basalt and travertine)
  const scarMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const ac = abs(c);
  scarMat.colorNode = mix(
    uniform(new THREE.Color(mixHex('#070708', color, 0.06))),
    uniform(new THREE.Color(mixHex('#6B655C', color, 0.05))),
    smoothstep(0.42, 0.85, ac),
  );
  scarMat.opacityNode = smoothstep(1.0, 0.8, ac)
    .mul(float(1).sub(smoothstep(0.45, 0.85, ac).mul(0.55)))
    .mul(front)
    .mul(scarOpacity)
    .mul(float(1).sub(a.mul(0.35)));
  const scar = fx.add(new THREE.Mesh(build(3.3, 1.0, 0.0015), scarMat));
  scar.renderOrder = 16;

  for (const m of [glow, scar]) {
    m.frustumCulled = false;
    m.visible = false;
  }
  return { glow, scar, grow, heat, scarOpacity };
}

const impact: EntranceFn = (ctx, tl) => {
  const { fx, rest, colors, character, slab, pedestalTop } = ctx;

  /* ── palette (everything derived from the character) ── */
  const glow = vivid(colors.primary, 0.56);
  const hot = mixHex(glow, '#FFF4E0', 0.55);
  const white = mixHex(glow, '#FFFFFF', 0.82);
  const accent = vivid(colors.secondary, 0.55);
  // warm greys light enough to read on the dark basalt
  const dust = [
    mixHex('#ACA293', colors.primaryHex, 0.06),
    mixHex('#8E877B', colors.primaryHex, 0.05),
    mixHex('#B8AE9E', colors.secondaryHex, 0.05),
  ];
  // travertine + mid greys (near-black basalt chips vanish on the dark table)
  const stone = ['#CFC7B8', '#BDB4A4', '#9C958A', '#8E867A', mixHex('#867E72', colors.primaryHex, 0.15)];

  /* ── anchors ── */
  const disc = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z);
  // dust anchors: camera-facing smoke sprites must sit high enough above the stone that the
  // surface never slices through their dense core (that shows as hard horizontal edges)
  const floor = new THREE.Vector3(pedestalTop.x, 0.3, pedestalTop.z);
  const discAir = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.17, pedestalTop.z);
  const hitPt = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.32, pedestalTop.z + 0.12);
  const front = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.7, pedestalTop.z + 1.0);
  // group height at which the slab's bottom edge meets the disc
  const contactY = rest.position.y - 0.31;
  const sp = new THREE.Vector3();

  const shadow = landingShadow(ctx);
  const ring = seismicRing(ctx, glow);
  const faults = faultLines(ctx, glow);

  /** Landing squash anchored at the bottom edge (the slab compresses against the disc). */
  const groundSquash = (t: number, amount: number, duration: number): void => {
    const b = slab.body;
    tl.to(b.scale, { x: 1 + amount * 0.6, y: 1 - amount, z: 1, duration: duration * 0.25, ease: 'power2.out' }, t);
    tl.to(b.position, { y: -HALF_H * amount, duration: duration * 0.25, ease: 'power2.out' }, t);
    tl.to(b.scale, { x: 1, y: 1, z: 1, duration: duration * 0.75, ease: 'elastic.out(1.1, 0.45)' }, t + duration * 0.25);
    tl.to(b.position, { y: 0, duration: duration * 0.75, ease: 'elastic.out(1.1, 0.45)' }, t + duration * 0.25);
  };

  /* ── 0.00 telegraph ── */
  tl.call(() => {
    fx.sfx('card_whoosh', { volume: 0.7, rate: 0.72 });
    fx.ambience(0.72, 0.2);
    fx.key({ color: mixHex('#FFE9CF', glow, 0.3), intensity: 0.3, duration: 0.1 });
    // grit trickling from the ceiling
    fx.burst({
      count: 14,
      at: [rest.position.x, rest.position.y + 2.4, rest.position.z - 0.4],
      spread: [1.1, 0.5, 0.5],
      velocity: { dir: [0, -1, 0], cone: 0.15, speed: [1.5, 3] },
      life: [0.5, 0.8],
      size: [0.02, 0.045],
      color: stone,
      gravity: 10,
      shape: 'shard',
      spin: [-10, 10],
      blend: 'alpha',
      intensity: 0.9,
      delay: [0, 0.12],
    });
  }, [], 0);
  tl.set(shadow.mesh, { visible: true }, 0);
  tl.fromTo(shadow.opacity, { value: 0 }, { value: 0.62, duration: T_HIT, ease: 'power2.in', immediateRender: false }, 0);
  tl.fromTo(shadow.mesh.scale, { x: 2.3, y: 1.35, z: 1 }, { x: 0.78, y: 0.34, z: 1, duration: T_HIT, ease: 'power2.in', immediateRender: false }, 0);
  tl.to(shadow.opacity, { value: 0, duration: 0.1, ease: 'power1.out' }, T_HIT);
  tl.set(shadow.mesh, { visible: false }, T_HIT + 0.12);

  /* ── 0.02 the fall ── */
  tl.set(slab.group.position, { x: rest.position.x, y: rest.position.y + 3.5, z: rest.position.z - 1.3 }, 0);
  tl.set(slab.group.rotation, { x: rest.rotation.x + 0.36, y: rest.rotation.y + 0.05, z: rest.rotation.z + 0.16 }, 0);
  reveal(ctx, tl, T_FALL);
  const fallD = T_HIT - T_FALL;
  tl.to(slab.group.position, { y: contactY, duration: fallD, ease: 'power2.in' }, T_FALL);
  tl.to(slab.group.position, { z: rest.position.z, duration: fallD, ease: 'power1.in' }, T_FALL);
  tl.to(slab.group.rotation, { x: rest.rotation.x + 0.2, y: rest.rotation.y, z: rest.rotation.z + 0.05, duration: fallD, ease: 'power2.in' }, T_FALL);

  // speed lines: short, broken, velocity-stretched streaks left behind along the side edges
  // and in the air column above the slab (each lives ~0.1 s, so they never form cables)
  const streak = (lx: number, ly: number, size: number): void => {
    sp.set(lx, ly, 0).applyMatrix4(slab.group.matrixWorld);
    fx.burst({
      count: 1,
      at: sp,
      velocity: { dir: [0, 1, 0], cone: 0.02, speed: [2.4, 3.4] },
      life: [0.07, 0.12],
      size,
      endScale: 0.45,
      color: [glow, hot],
      shape: 'dot',
      stretch: 10,
      intensity: [2.2, 3.0],
    });
  };
  for (let t = T_FALL + 0.12; t < T_HIT - 0.005; t += 0.02) {
    tl.call(() => {
      slab.group.updateWorldMatrix(true, false);
      for (const sx of [-1, 1]) {
        streak(sx * (0.55 + Math.random() * 0.08), -0.3 + Math.random() * 0.7, 0.026 + Math.random() * 0.014);
        streak(sx * (0.56 + Math.random() * 0.1), 0.4 + Math.random() * 0.9, 0.022 + Math.random() * 0.012);
      }
      streak((Math.random() * 2 - 1) * 0.38, 0.95 + Math.random() * 0.6, 0.02 + Math.random() * 0.01);
    }, [], t);
  }

  /* ── 0.22 air pressure skims the disc ── */
  tl.call(() => {
    fx.burst({
      count: 14,
      at: discAir,
      ring: { radius: [0.85, 1.15] },
      velocity: { radial: [1.6, 2.8] },
      life: [0.35, 0.5],
      size: [0.16, 0.26],
      endScale: 1.8,
      color: dust,
      drag: 3,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.25, 0.4],
    });
  }, [], T_HIT - 0.06);

  /* ── 0.28 CONTACT ── */
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_impact', { volume: 1 });
    fx.sfx('card_place', { volume: 0.6, rate: 0.8 });
    fx.hitStop(0.09, 0.035);
    fx.shake(0.52);
    fx.fov(3.5);
    fx.flash(hot, 0.07, 0.09);
    fx.post('chroma', 0.004, 0.03);
    fx.pedestalKick(18, 1.1);
    fx.pedestalGlow(glow, 5, 0.04);
    fx.key({ intensity: 0.25, duration: 0.03 });
    fx.light(front, { color: hot, intensity: 16, duration: 0.42 });
    fx.light(disc, { color: glow, intensity: 6, duration: 0.75, distance: 4.5 });
    slab.pulse(2.8, 0.6);

    // shockwaves: hot ring on the disc, air blast at the contact point
    fx.shockwave(disc, { color: hot, radius: 2.3, duration: 0.3, thickness: 0.09, intensity: 2.8, facing: 'y' });
    fx.shockwave(hitPt, { color: white, radius: 1.3, duration: 0.18, thickness: 0.12, intensity: 1.5, facing: 'camera' });

    // seismic ring over the table (unscaled time, like the table-slab hops)
    ring.mesh.visible = true;
    fx.tween(ring.prog, {
      value: 1,
      duration: WAVE_D,
      ease: 'power1.out',
      onComplete: () => {
        ring.mesh.visible = false;
      },
    });

    // fissures: dense network in the disc + fault lines running out over the table
    fx.crack(disc, { color: glow, radius: 1.22, duration: 0.72, intensity: 2.8, scale: 2.6 });
    faults.glow.visible = true;
    faults.scar.visible = true;
    fx.tween(faults.grow, { value: 1.05, duration: 0.16, ease: 'power2.out' });
    fx.tween(faults.heat, {
      value: 0,
      duration: 0.46,
      delay: 0.06,
      ease: 'power1.in',
      onComplete: () => {
        faults.glow.visible = false;
      },
    });
    // the split stone stays ~0.3 s longer than the glow, then closes up
    fx.tween(faults.scarOpacity, {
      value: 0,
      duration: 0.26,
      delay: 0.56,
      ease: 'power1.in',
      onComplete: () => {
        faults.scar.visible = false;
      },
    });

    // the dust ring: rolls out at table level just outside the pedestal base (where the crack
    // and pedestal glow cannot wash it out) + a slow billow that lingers through the settle
    fx.burst({
      count: 48,
      at: floor,
      ring: { radius: [1.3, 1.5] },
      velocity: { radial: [2.5, 4.5] },
      life: [0.75, 1.0],
      size: [0.38, 0.58],
      endScale: 1.9,
      color: dust,
      gravity: -0.5,
      drag: 3,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: [0.8, 0.95],
    });
    fx.burst({
      count: 26,
      at: floor,
      ring: { radius: [1.25, 1.45] },
      velocity: { radial: [0.8, 1.7], dir: [0, 1, 0], cone: 0.4, speed: [0.1, 0.35] },
      life: [1.0, 1.3],
      size: [0.34, 0.5],
      endScale: 2.0,
      color: dust,
      gravity: -0.35,
      drag: 2,
      shape: 'smoke',
      spin: [-0.6, 0.6],
      blend: 'alpha',
      intensity: [0.55, 0.75],
    });
    // a lighter puff kicked off the disc itself
    fx.burst({
      count: 14,
      at: discAir,
      ring: { radius: [0.95, 1.15] },
      velocity: { radial: [2.2, 4.0], dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.6] },
      life: [0.6, 0.85],
      size: [0.24, 0.36],
      endScale: 1.9,
      color: dust,
      gravity: -0.25,
      drag: 3.2,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: [0.45, 0.65],
    });

    // stone chips thrown up and out, biased towards the camera so they arc in front of the pedestal
    fx.burst({
      count: 34,
      at: disc,
      ring: { radius: [0.5, 1.1] },
      velocity: { dir: [0, 1, 0.5], cone: 0.6, speed: [2.5, 5.5], radial: [0.8, 2.0] },
      life: [0.55, 0.8],
      size: [0.08, 0.18],
      endScale: 0.9,
      color: stone,
      gravity: 13,
      drag: 0.5,
      shape: 'shard',
      spin: [-14, 14],
      blend: 'alpha',
      intensity: 1,
    });
    // a few heavy chunks
    fx.burst({
      count: 6,
      at: disc,
      ring: { radius: [0.7, 1.0] },
      velocity: { dir: [0, 1, 0.6], cone: 0.5, speed: [2.2, 3.6], radial: [1.0, 1.8] },
      life: [0.6, 0.75],
      size: [0.18, 0.26],
      endScale: 0.95,
      color: stone,
      gravity: 12,
      drag: 0.3,
      shape: 'shard',
      spin: [-7, 7],
      blend: 'alpha',
      intensity: 1,
    });

    // hot sparks skidding off the rim
    fx.burst({
      count: 56,
      at: disc,
      ring: { radius: [0.3, 0.9] },
      velocity: { dir: [0, 1, 0], cone: 1.1, speed: [2, 5], radial: [2, 6] },
      life: [0.25, 0.6],
      size: [0.025, 0.055],
      color: [hot, '#FFF4E0', accent],
      gravity: 9,
      drag: 2.2,
      shape: 'spark',
      stretch: 0.055,
      hot: 0.9,
      intensity: 3.2,
    });

    // seismic wave: each table slab hops when the ring reaches it
    for (const s of ctx.tableSlabs) {
      const p = s.group.position;
      const d = Math.hypot(p.x - pedestalTop.x, p.z - pedestalTop.z);
      const k = Math.min(0.97, d / WAVE_R);
      // power1.out: r(t) = R·(1 − (1 − t/D)²)  →  t = D·(1 − √(1 − r/R))
      const delay = WAVE_D * (1 - Math.sqrt(1 - k)) + 0.015;
      const fall = Math.max(0.4, 1 - d / 12);
      fx.jolt(s.group, { height: 0.16 * fall, tilt: 0.08 * fall, duration: 0.44, delay });
      fx.burst({
        count: 5,
        at: [p.x, 0.2, p.z],
        spread: [0.45, 0.02, 0.7],
        velocity: { radial: [0.5, 1.1] },
        life: [0.4, 0.6],
        size: [0.16, 0.26],
        endScale: 2,
        color: dust,
        drag: 2.5,
        gravity: -0.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.35, 0.5],
        // particle clock is frozen by the hit-stop: compensate so the puff lands with the hop
        delay: [Math.max(0, delay + 0.1 - 0.085), delay + 0.14 - 0.085],
      });
    }
  }, [], T_HIT);

  // the lamp overhead flickers from the shock
  tl.call(() => fx.key({ intensity: 1.3, duration: 0.04 }), [], T_HIT + 0.07);
  tl.call(() => fx.key({ intensity: 0.55, duration: 0.04 }), [], T_HIT + 0.12);
  tl.call(() => {
    fx.key({ intensity: 1.0, duration: 0.25 });
    fx.post('chroma', 0, 0.2);
  }, [], T_HIT + 0.15);

  /* ── slab: squash, short heavy rebound, second touchdown, levitation lift ── */
  groundSquash(T_HIT, 0.17, 0.22);
  tl.to(slab.group.rotation, { x: rest.rotation.x - 0.07, z: rest.rotation.z - 0.025, duration: 0.06, ease: 'power2.out' }, T_HIT);
  tl.to(slab.group.rotation, { x: rest.rotation.x + 0.02, z: rest.rotation.z + 0.01, duration: T_HIT2 - T_HIT - 0.06, ease: 'sine.inOut' }, T_HIT + 0.06);
  const upAt = T_HIT + 0.055;
  const upD = 0.09;
  tl.to(slab.group.position, { y: contactY + 0.2, duration: upD, ease: 'power2.out' }, upAt);
  tl.to(slab.group.position, { y: contactY, duration: T_HIT2 - upAt - upD, ease: 'power2.in' }, upAt + upD);

  // embers rising from the cooling cracks
  tl.call(() => {
    fx.stream({
      rate: 46,
      duration: 0.5,
      count: 0,
      at: disc,
      ring: { radius: [0.2, 1.1] },
      velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
      life: [0.5, 0.85],
      size: [0.02, 0.04],
      color: [hot, glow, accent],
      gravity: -0.6,
      drag: 0.8,
      shape: 'ember',
      intensity: 2.6,
    });
    fx.ambience(1, 0.5);
  }, [], T_HIT + 0.1);

  // second, real touchdown: the bottom edge meets the disc again
  tl.call(() => {
    fx.sfx('card_place', { volume: 0.26, rate: 1.18 });
    fx.shake(0.12);
    fx.shockwave(disc, { color: glow, radius: 1.7, duration: 0.32, thickness: 0.06, intensity: 1.6, facing: 'y' });
    fx.burst({
      count: 14,
      at: floor,
      ring: { radius: [1.3, 1.45] },
      velocity: { radial: [1.2, 2.2] },
      life: [0.5, 0.7],
      size: [0.26, 0.38],
      endScale: 1.8,
      color: dust,
      drag: 3,
      gravity: -0.2,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.45, 0.6],
    });
    fx.burst({
      count: 8,
      at: disc,
      ring: { radius: [0.5, 0.9] },
      velocity: { dir: [0, 1, 0.4], cone: 0.6, speed: [1.2, 2.2], radial: [0.4, 1] },
      life: [0.35, 0.5],
      size: [0.05, 0.1],
      color: stone,
      gravity: 12,
      shape: 'shard',
      spin: [-12, 12],
      blend: 'alpha',
      intensity: 1,
    });
  }, [], T_HIT2);
  groundSquash(T_HIT2, 0.05, 0.2);
  // the pedestal's levitation catches the slab and lifts it to its hover rest
  tl.call(() => fx.pedestalGlow(glow, 2.6, 0.35), [], T_LIFT);
  tl.to(slab.group.position, { y: rest.position.y, duration: 0.3, ease: 'power3.out' }, T_LIFT);
  tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: 0.3, ease: 'power2.out' }, T_LIFT);
  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.55);
  settle(ctx, tl, T_LIFT + 0.3, 0.06);

  /* ── 0.64 one last pebble (timing joke) ── */
  const pebbleMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#BDB4A4', roughness: 0.8, metalness: 0.05 }));
  const pebble = fx.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), pebbleMat));
  pebble.visible = false;
  // top edge of the slab at rest (local (0.16, 0.8), tilted about x)
  const topX = rest.position.x + 0.16;
  const topY = rest.position.y + HALF_H * Math.cos(rest.rotation.x) + 0.07;
  const topZ = rest.position.z + HALF_H * Math.sin(rest.rotation.x);
  tl.set(pebble.position, { x: topX, y: topY + 1.7, z: topZ }, T_PEBBLE);
  tl.set(pebble.scale, { x: 1, y: 1, z: 1 }, T_PEBBLE);
  tl.set(pebble, { visible: true }, T_PEBBLE);
  tl.to(pebble.position, { y: topY, duration: T_TINK - T_PEBBLE, ease: 'power2.in' }, T_PEBBLE);
  tl.to(pebble.rotation, { x: 4, z: 2, duration: T_END - T_PEBBLE, ease: 'none' }, T_PEBBLE);
  tl.call(() => {
    // a tiny stone "tock" (in-world sound, not a UI cue)
    fx.sfx('card_place', { volume: 0.16, rate: 2.3 });
    fx.burst({
      count: 4,
      at: [topX, topY - 0.03, topZ],
      spread: 0.03,
      velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 0.8] },
      life: [0.25, 0.4],
      size: [0.05, 0.09],
      endScale: 1.8,
      color: dust,
      shape: 'smoke',
      blend: 'alpha',
      intensity: 0.5,
    });
    fx.burst({
      count: 4,
      at: [topX, topY - 0.05, topZ],
      velocity: { dir: [0, 1, 0.3], cone: 1.0, speed: [0.8, 1.6] },
      life: [0.12, 0.22],
      size: [0.012, 0.022],
      color: ['#FFF4E0', hot],
      gravity: 6,
      shape: 'spark',
      stretch: 0.05,
      hot: 1,
      intensity: 3,
    });
  }, [], T_TINK);
  // bounces off backwards and drops BEHIND the slab (x inside its width), so the slab hides it
  tl.to(pebble.position, { x: rest.position.x + 0.24, z: topZ - 0.42, duration: T_END - T_TINK, ease: 'none' }, T_TINK);
  tl.to(pebble.position, { y: topY + 0.12, duration: 0.07, ease: 'power2.out' }, T_TINK);
  tl.to(pebble.position, { y: topY - 1.15, duration: T_END - T_TINK - 0.07, ease: 'power2.in' }, T_TINK + 0.07);
  tl.to(pebble.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.05, ease: 'power1.in' }, T_END - 0.05);
  tl.set(pebble, { visible: false }, T_END);
};

export default impact;
