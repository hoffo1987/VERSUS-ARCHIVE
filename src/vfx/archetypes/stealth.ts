import * as THREE from 'three/webgpu';
import { uniform, uv, abs, smoothstep, mix, float, vec3 } from 'three/tsl';
import type { EntranceContext, EntranceFn } from '../types';
import { reveal, settle, squash, slabPoint, mixHex } from '../choreo';
import { DEVICE } from '../../engine/device';
import { W as SLAB_W, H as SLAB_H } from '../../engine/slabParts';
import { smokeVolume } from '../volume';

/**
 * STEALTH — "Shunshin" (body flicker). Quick, understated, cool: the vault barely notices.
 *
 *  0.00  HUSH — the room lights dip (ambience only: the key lamp is left alone).
 *  0.04  POOF — character SFX. A muted smoke bomb pops at the pedestal (warm grey with a hint of
 *        the primary) and bursts OUTWARD, not up: a top-lit dense core, an elliptical crown of
 *        small lobes (the cartoon "poof" silhouette, wider than tall), thin jets braking into
 *        tendrils, a ground billow rolling off the disc, a faint pressure ring on the travertine
 *        and a handful of leaves in the secondary colour flicked out of the cloud.
 *  0.10  The cloud thickens right in front of the slab's whole outline (peak density).
 *  0.15  REVEAL — only now is the slab there, already a dark silhouette from its first frame
 *        (slab.dim set with the reveal), flickering in (on / off / on) with a tiny 0.96 → 1 scale
 *        pop, dropping out of a short jump and turning to face the room.
 *  0.20  KUNAI — three hair-thin, very fast steel streaks zip across the frame at different
 *        depths and heights (low-front L→R, behind-the-slab R→L, close-to-camera over the plaque
 *        L→R), each tearing a wake of smoke wisps; two airy whooshes. A 45 ms freeze-frame
 *        holds the first needle right at the slab's foot.
 *  0.22  The silhouette lights up as the cloud thins (fully lit by 0.40).
 *  0.36  LANDING — tiny crouch squash and a thin downdraft of smoke from under the slab.
 *  0.42  The room lights come back up; leaves drift down, wisps dissolve. Stillness.
 *  0.60  GLINT — one sharp four-point star pings off the top-right corner of the frame (a dry tick).
 *  0.68  Settle. ~0.88 s (+0.14 s director prelude). No pool lights: the elegance is restraint.
 *
 * Every colour comes from ctx.colors via HSL clamps, so dark palettes (Batman's near-black navy)
 * still give a readable blue-grey smoke and pale steel streaks, and loud palettes stay muted.
 */

const T_PUFF = 0.04;
const T_PEAK = 0.1;
const T_REVEAL = 0.15;
const T_LIGHT = 0.22;
const LIGHT_D = 0.18;
const T_LAND = 0.36;
const T_RETURN = 0.42;
const T_GLINT = 0.6;
const T_SETTLE = 0.68;
const SETTLE_D = 0.16;
const SILHOUETTE = 0.92;

interface StreakDef {
  /** Head start / end (world). */
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  t: number;
  dur: number;
  len: number;
  width: number;
}

/** Hair-thin kunai streaks: alternate sides, depths and heights; none crosses at the slab. */
const STREAKS: readonly StreakDef[] = [
  { from: [-5.6, 1.32, 0.3], to: [7.6, 0.98, 0.18], t: 0.2, dur: 0.11, len: 2.6, width: 0.05 },
  { from: [5.8, 1.55, -1.35], to: [-7.4, 1.82, -1.45], t: 0.27, dur: 0.1, len: 2.4, width: 0.045 },
  { from: [-5.4, 3.22, 1.7], to: [8.2, 2.78, 1.9], t: 0.335, dur: 0.085, len: 3.0, width: 0.05 },
];

/* ── colour helpers ─────────────────────────────────────────────────────── */

const _hsl = { h: 0, s: 0, l: 0 };

/** Re-tone a colour to lightness `l`, clamping its saturation (achromatic colours stay grey). */
function tone(c: THREE.Color, l: number, sMax = 1, sMin = 0): string {
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.08 ? Math.min(sMax, Math.max(sMin, _hsl.s)) : _hsl.s;
  return `#${new THREE.Color().setHSL(_hsl.h, s, l, THREE.SRGBColorSpace).getHexString()}`;
}

interface StealthPalette {
  smokeHi: string;
  smokeMid: string;
  smokeLo: string;
  smokeDeep: string;
  steel: string;
  leaf: string;
  leafDark: string;
  glint: string;
}

function palette(ctx: EntranceContext): StealthPalette {
  const { primary, secondary } = ctx.colors;
  secondary.getHSL(_hsl, THREE.SRGBColorSpace);
  const leafL = Math.min(0.6, Math.max(0.46, _hsl.l));
  return {
    // a wide lightness gap between the lit lobes and the shadowed underside keeps the "poof"
    // outline readable on light palettes; warm grey bases stop pastel hints drifting to lavender
    smokeHi: mixHex(tone(primary, 0.7, 0.22), '#AEA9A1', 0.74),
    smokeMid: mixHex(tone(primary, 0.5, 0.2), '#7E7A74', 0.74),
    smokeLo: mixHex(tone(primary, 0.32, 0.18), '#504E4A', 0.72),
    smokeDeep: mixHex(tone(primary, 0.22, 0.18), '#363532', 0.72),
    // blade steel: a hint of the character over cold metal, never a coloured laser
    steel: mixHex(tone(primary, 0.78, 0.25), '#E6EAEE', 0.55),
    leaf: tone(secondary, leafL, 0.62, 0.3),
    leafDark: tone(secondary, leafL * 0.72, 0.62, 0.3),
    glint: mixHex(tone(secondary, 0.72, 0.9), '#FFFFFF', 0.55),
  };
}

/* ── kunai streak ───────────────────────────────────────────────────────── */

/** Additive streak: tapered tail (u = 0) → white-hot needle tip (u = 1). */
function streakMaterial(ctx: EntranceContext, color: string): THREE.MeshBasicNodeMaterial {
  const m = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const col = uniform(new THREE.Color(color));
  const u = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const halfW = mix(float(0.12), float(1.0), u.pow(0.8));
  const core = smoothstep(halfW, halfW.mul(0.2), across);
  const tail = u.pow(2.6);
  const tip = smoothstep(1.0, 0.975, u);
  const hot = smoothstep(0.86, 1.0, u).mul(smoothstep(0.6, 0.0, across));
  m.colorNode = col.mul(2.6).add(vec3(1, 1, 1).mul(hot).mul(2.6));
  m.opacityNode = core.mul(tail).mul(tip).add(hot.mul(0.5)).min(1.0);
  return m;
}

const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _bm = new THREE.Matrix4();

/** Align local +x with the travel direction and billboard the plane around it towards `eye`. */
function orientStreak(mesh: THREE.Mesh, dir: THREE.Vector3, mid: THREE.Vector3, eye: THREE.Vector3): void {
  _bx.copy(dir);
  _bz.subVectors(eye, mid);
  _bz.addScaledVector(_bx, -_bz.dot(_bx)).normalize();
  _by.crossVectors(_bz, _bx);
  _bm.makeBasis(_bx, _by, _bz);
  mesh.quaternion.setFromRotationMatrix(_bm);
}

/** Smoke wisps torn off along the streak path, appearing as the head passes. */
function wake(ctx: EntranceContext, pal: StealthPalette, from: THREE.Vector3, to: THREE.Vector3, dir: THREE.Vector3, dur: number): void {
  const { fx, rest } = ctx;
  const dist = from.distanceTo(to);
  const speed = dist / dur;
  const p = new THREE.Vector3();
  const n = 16;
  for (let i = 0; i <= n; i++) {
    p.lerpVectors(from, to, i / n);
    if (Math.abs(p.x) > 4.8) continue;
    const near = Math.abs(p.x - rest.position.x) < 1.1;
    fx.burst({
      count: near ? 3 : 1,
      at: p,
      spread: 0.05,
      velocity: { dir, cone: 0.5, speed: near ? [1.4, 2.6] : [0.3, 0.9] },
      life: [0.4, 0.7],
      size: [0.08, 0.16],
      endScale: 3.2,
      color: [pal.smokeHi, pal.smokeMid],
      drag: 3.2,
      gravity: -0.25,
      shape: 'smoke',
      spin: [-2, 2],
      blend: 'alpha',
      intensity: [0.28, 0.42],
      delay: from.distanceTo(p) / speed,
    });
  }
}

/* ── choreography ───────────────────────────────────────────────────────── */

const stealth: EntranceFn = (ctx, tl) => {
  const { fx, slab, rest, character } = ctx;
  const pal = palette(ctx);

  const puffAt = rest.position.clone();
  puffAt.y += 0.1;
  puffAt.z += 0.26;
  const disc = ctx.pedestalTop.clone();
  disc.y += 0.02;
  // smoke sprites are camera-facing quads: keep them clear of the disc so they never clip into it
  const lowSmoke = ctx.pedestalTop.clone();
  lowSmoke.y += 0.24;

  // the body of the cloud (computers): a ball of smoke with an inside, lit from above and shading its own
  // underside, wrapped round the slab (the ray stops on it: the smoke in front veils it, the smoke behind is
  // hidden). The sprites keep the lobed "poof" outline, the jets and the skirt around it.
  const cloud = DEVICE.handheld
    ? null
    : smokeVolume(fx, {
        lit: pal.smokeHi,
        shade: pal.smokeDeep,
        size: { x: 1.15, y: 0.95, z: 0.7 },
        drift: { x: 0, y: 0.3, z: 0.12 },
        lump: 0.75,
      });
  if (cloud) {
    cloud.obj.position.set(puffAt.x, puffAt.y + 0.28, puffAt.z - 0.12);
    cloud.volume.occludeWith(slab.body, SLAB_W / 2, SLAB_H / 2, slab.group);
    cloud.grow.value = 0.18;
    tl.to(cloud.amp, { value: 1, duration: 0.04, ease: 'power2.out' }, T_PUFF);
    tl.to(cloud.grow, { value: 1, duration: 0.14, ease: 'expo.out' }, T_PUFF);
    tl.to(cloud.obj.scale, { x: 1.3, y: 1.22, z: 1.2, duration: 0.55, ease: 'power1.out' }, T_PEAK);
    // it thins into wisps as the silhouette lights up, and is gone when the room comes back
    tl.to(cloud.thin, { value: 0.3, duration: 0.1, ease: 'power1.in' }, T_LIGHT - 0.04);
    tl.to(cloud.thin, { value: 1.15, duration: 0.3, ease: 'power1.out' }, T_LIGHT + 0.06);
    tl.to(cloud.amp, { value: 0, duration: 0.16, ease: 'power1.in' }, T_RETURN);
    tl.call(() => fx.remove(cloud.obj), [], T_RETURN + 0.18);
  }

  // 0.00 — hush: the room dips (the key lamp stays put — the smoke carries the moment)
  tl.call(() => fx.ambience(0.55, 0.1), [], 0);

  // 0.04 — the smoke bomb: bursts outward at the pedestal
  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_stealth', { volume: 1 });
    fx.fov(1.2);
    // dense core — lit from above (lighter upper lobes, shadowed underside); barely any lift.
    // The lower half sits on the disc (kept just high enough that the camera-facing sprites never
    // clip into it) so the cloud is rooted at the pedestal and hides the slab's foot.
    fx.burst({
      count: 12,
      at: [puffAt.x, puffAt.y + 0.26, puffAt.z],
      spread: [0.46, 0.24, 0.12],
      velocity: { radial: [1.0, 2.2] },
      life: [0.36, 0.52],
      size: [0.88, 1.2],
      endScale: 1.5,
      color: [pal.smokeHi, pal.smokeHi, pal.smokeMid],
      drag: 5.5,
      gravity: -0.1,
      shape: 'smoke',
      spin: [-1.2, 1.2],
      blend: 'alpha',
      intensity: [0.86, 0.96],
    });
    fx.burst({
      count: 12,
      at: [puffAt.x, ctx.pedestalTop.y + 0.74, puffAt.z + 0.08],
      spread: [0.5, 0.14, 0.12],
      velocity: { dir: [0, 0.15, 0.2], cone: Math.PI * 0.45, speed: [1.0, 2.2] },
      life: [0.36, 0.52],
      size: [0.8, 1.04],
      endScale: 1.45,
      color: [pal.smokeMid, pal.smokeLo, pal.smokeDeep],
      drag: 5.5,
      gravity: -0.1,
      shape: 'smoke',
      spin: [-1.2, 1.2],
      blend: 'alpha',
      intensity: [0.86, 0.96],
    });
    // an elliptical crown of small lobes (wider than tall): the cartoon "poof" silhouette.
    // Upper lobes catch the light, lower ones sit in shadow.
    const lobe = new THREE.Vector3();
    const lobeDir = new THREE.Vector3();
    const LOBES = 15;
    for (let i = 0; i < LOBES; i++) {
      const a = ((i + 0.5) / LOBES) * Math.PI * 2 + fx.rnd([-0.1, 0.1]);
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const r = fx.rnd([0.92, 1.06]);
      lobe.set(puffAt.x + cx * 1.12 * r, puffAt.y - 0.1 + cy * 0.78 * r, puffAt.z + 0.06);
      // lower lobes spread sideways along the disc, never down into it
      lobeDir.set(cx, Math.max(cy, -0.05) * 0.75, 0.12);
      const lit = cy > -0.2;
      fx.burst({
        count: 1,
        at: lobe,
        velocity: { dir: lobeDir, cone: 0.2, speed: [1.6, 2.6] },
        life: [0.36, 0.5],
        size: lit ? [0.46, 0.6] : [0.4, 0.5],
        endScale: 1.6,
        color: lit ? [pal.smokeHi] : [pal.smokeMid, pal.smokeLo],
        drag: 4.8,
        gravity: -0.1,
        shape: 'smoke',
        spin: [-2, 2],
        blend: 'alpha',
        intensity: [0.8, 0.92],
      });
    }
    // lighter billow — a soft halo rolling outward (kept thin so the lobed outline still reads)
    fx.burst({
      count: 14,
      at: puffAt,
      spread: [0.3, 0.18, 0.2],
      velocity: { radial: [2.6, 4.6] },
      life: [0.42, 0.62],
      size: [0.45, 0.72],
      endScale: 1.9,
      color: [pal.smokeHi, pal.smokeMid],
      drag: 4.5,
      gravity: -0.12,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: [0.32, 0.5],
    });
    // smoke-bomb jets: thin streamers shot sideways out of the pop, braking hard into tendrils
    for (const sx of [-1, 1]) {
      fx.burst({
        count: 6,
        at: puffAt,
        spread: 0.12,
        velocity: { dir: [sx, 0.35, 0.45], cone: 0.55, speed: [6.5, 10] },
        life: [0.28, 0.44],
        size: [0.16, 0.24],
        endScale: 2.8,
        color: [pal.smokeHi, pal.smokeMid],
        drag: 7,
        gravity: -0.3,
        shape: 'smoke',
        stretch: 0.07,
        blend: 'alpha',
        intensity: [0.55, 0.75],
      });
    }
    // ground skirt rolling off the disc rim (mid-greys: dark blotches would read as stains)
    fx.burst({
      count: 22,
      at: lowSmoke,
      ring: { radius: [0.3, 0.7] },
      velocity: { radial: [2.6, 4.4] },
      life: [0.45, 0.7],
      size: [0.26, 0.42],
      endScale: 2.3,
      color: [pal.smokeHi, pal.smokeMid, pal.smokeMid],
      drag: 3,
      gravity: 0.3,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: [0.42, 0.6],
    });
    // faint pressure ring on the travertine
    fx.shockwave(disc, { color: pal.smokeHi, radius: 1.6, duration: 0.3, facing: 'y', intensity: 0.9, thickness: 0.05 });
    // shunshin leaves
    fx.burst({
      count: 7,
      at: puffAt,
      spread: 0.3,
      velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.5, 3.2] },
      life: [0.7, 1.0],
      size: [0.12, 0.17],
      endScale: 0.8,
      color: [pal.leaf, pal.leafDark],
      gravity: 2.2,
      drag: 2.2,
      shape: 'feather',
      spin: [-9, 9],
      blend: 'alpha',
      intensity: 0.95,
      delay: [0, 0.05],
    });
  }, [], T_PUFF);

  // 0.10 — the cloud thickens over the slab's whole outline: peak density at the reveal
  tl.call(() => {
    fx.burst({
      count: 16,
      at: [rest.position.x, rest.position.y + 0.14, rest.position.z + 0.44],
      spread: [0.44, 0.64, 0.06],
      velocity: { radial: [0.3, 0.9] },
      life: [0.3, 0.42],
      size: [0.9, 1.2],
      endScale: 1.35,
      color: [pal.smokeHi, pal.smokeMid, pal.smokeMid],
      drag: 4,
      gravity: -0.15,
      shape: 'smoke',
      spin: [-1, 1],
      blend: 'alpha',
      intensity: [0.9, 1],
    });
    // the top edge (plaque) is where the slab would otherwise peek out of the cloud
    fx.burst({
      count: 6,
      at: [rest.position.x, rest.position.y + 0.94, rest.position.z + 0.5],
      spread: [0.5, 0.08, 0.04],
      velocity: { dir: [0, 1, 0.2], cone: 0.9, speed: [0.3, 0.8] },
      life: [0.3, 0.4],
      size: [0.62, 0.84],
      endScale: 1.5,
      color: [pal.smokeHi],
      drag: 4,
      gravity: -0.1,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: [0.86, 0.95],
    });
    // ...and the foot, where the high draft camera would see the slab's bottom edge poke out
    fx.burst({
      count: 9,
      at: [rest.position.x, ctx.pedestalTop.y + 0.8, rest.position.z + 0.42],
      spread: [0.55, 0.06, 0.05],
      velocity: { radial: [0.6, 1.4] },
      life: [0.3, 0.42],
      size: [0.6, 0.8],
      endScale: 1.6,
      color: [pal.smokeHi, pal.smokeMid],
      drag: 4,
      gravity: -0.1,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: [0.88, 0.98],
    });
  }, [], T_PEAK);

  // 0.15 — the slab flickers in inside the smoke, a dark silhouette from its very first frame
  tl.set(slab.dim, { value: SILHOUETTE }, T_REVEAL);
  reveal(ctx, tl, T_REVEAL);
  tl.set(slab.group, { visible: false }, T_REVEAL + 0.02);
  tl.set(slab.group, { visible: true }, T_REVEAL + 0.04);
  tl.fromTo(
    slab.group.scale,
    { x: 0.96, y: 0.96, z: 0.96 },
    { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power2.out', immediateRender: false },
    T_REVEAL,
  );
  const { position: rp, rotation: rr } = rest;
  tl.fromTo(
    slab.group.position,
    { x: rp.x, y: rp.y + 0.08, z: rp.z + 0.03 },
    { x: rp.x, y: rp.y, z: rp.z, duration: T_LAND - T_REVEAL, ease: 'power2.in', immediateRender: false },
    T_REVEAL,
  );
  tl.fromTo(
    slab.group.rotation,
    { x: rr.x + 0.06, y: rr.y + 0.42, z: rr.z - 0.03 },
    { x: rr.x, y: rr.y, z: rr.z, duration: 0.42, ease: 'expo.out', immediateRender: false },
    T_REVEAL,
  );
  // the silhouette lights up as the cloud thins; reset only if interrupted, so a dim applied by
  // gameplay between the natural end and the scope's delayed disposal is never undone
  let dimDone = false;
  tl.to(slab.dim, { value: 0, duration: LIGHT_D, ease: 'power2.inOut', onComplete: () => void (dimDone = true) }, T_LIGHT);
  fx.onDispose(() => {
    if (!dimDone) slab.dim.value = 0;
  });
  squash(ctx, tl, T_LAND, 0.05, 0.26);
  // the landing pushes a thin downdraft of smoke out from under the slab
  tl.call(() => {
    const under = rest.position.clone();
    under.y = ctx.pedestalTop.y + 0.26;
    under.z += 0.1;
    fx.burst({
      count: 12,
      at: under,
      ring: { radius: [0.1, 0.3] },
      velocity: { radial: [2.4, 3.8] },
      life: [0.36, 0.55],
      size: [0.16, 0.26],
      endScale: 2.2,
      color: [pal.smokeHi, pal.smokeMid],
      drag: 3.5,
      gravity: -0.2,
      shape: 'smoke',
      spin: [-1.5, 1.5],
      blend: 'alpha',
      intensity: [0.35, 0.5],
    });
  }, [], T_LAND);

  // 0.20 — kunai streaks
  const mat = streakMaterial(ctx, pal.steel);
  STREAKS.forEach((s, i) => {
    const from = new THREE.Vector3(...s.from);
    const to = new THREE.Vector3(...s.to);
    const dir = to.clone().sub(from).normalize();
    // the mesh is centred: keep its head on the path
    const c0 = from.clone().addScaledVector(dir, -s.len / 2);
    const c1 = to.clone().addScaledVector(dir, -s.len / 2);
    const mid = from.clone().lerp(to, 0.5);
    const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(s.len, s.width), mat));
    // drawn (sub-pixel) from the start so its pipeline compiles during the prelude, not mid-beat
    mesh.scale.setScalar(1e-4);
    mesh.frustumCulled = false;
    mesh.renderOrder = 25;
    mesh.position.copy(c0);
    tl.call(() => {
      orientStreak(mesh, dir, mid, fx.camera.position);
      wake(ctx, pal, from, to, dir, s.dur);
      if (i !== 1) fx.sfx('card_whoosh', { volume: i === 0 ? 0.3 : 0.22, rate: i === 0 ? 1.7 : 2.05, pan: dir.x > 0 ? 0.35 : -0.35 });
    }, [], s.t);
    tl.set(mesh.scale, { x: 1, y: 1, z: 1 }, s.t);
    tl.fromTo(mesh.position, { x: c0.x, y: c0.y, z: c0.z }, { x: c1.x, y: c1.y, z: c1.z, duration: s.dur, ease: 'none', immediateRender: false }, s.t);
    tl.set(mesh, { visible: false }, s.t + s.dur);
  });
  // a freeze-frame as the first kunai crosses the slab
  tl.call(() => fx.hitStop(0.045, 0.05), [], STREAKS[0]!.t + STREAKS[0]!.dur * 0.42);

  // 0.42 — the room comes back
  tl.call(() => fx.ambience(1, 0.35), [], T_RETURN);

  // 0.60 — one sharp glint on the top-right corner, with a dry high tick (no rarity chime)
  tl.call(() => {
    const corner = slabPoint(ctx, 0.45, 0.75, 0.09, new THREE.Vector3());
    fx.burst({ count: 1, at: corner, life: 0.3, size: 0.5, endScale: 0.06, color: pal.glint, shape: 'star', spin: 2.6, intensity: 3.6, hot: 1 });
    fx.burst({ count: 1, at: corner, life: 0.18, size: 0.12, endScale: 0.3, color: '#FFFFFF', shape: 'dot', intensity: 2.6 });
    fx.sfx('ui_hover', { volume: 0.32, rate: 1.7 });
  }, [], T_GLINT);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.38);
  settle(ctx, tl, T_SETTLE, SETTLE_D);
  tl.to({}, { duration: 0.04 }, '>');
};

export default stealth;
