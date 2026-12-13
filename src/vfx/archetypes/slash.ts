import * as THREE from 'three/webgpu';
import {
  attribute,
  abs,
  float,
  length,
  max,
  mix,
  mx_noise_float,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { SLAB } from '../../engine/layout';
import type { EntranceContext, EntranceFn } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, mixHex, slabPoint } from '../choreo';

/**
 * SLASH — "Iaijutsu d'Archivio".
 *
 *  0.00  IAI STANCE — the vault dims, a razor-thin scabbard horizon glints across the pedestal while
 *        tension motes pull inward along the draw line; character SFX fires.
 *  0.07  FIRST 3D CRESCENT ARC — a curved 3D blade-sweep ribbon carves upward-right around the pedestal
 *        (white-hot cutting outer rim, serrated plasma wake in the character palette).
 *  0.14  SECOND 3D CRESCENT ARC — a counter-tilted 3D arc completes the X; two split-plane slab
 *        silhouettes shear apart along the diagonal cut before snapping together as the real slab
 *        dashes through the dimensional wound trailing a feathered ribbon & afterimages.
 *  0.34  HORIZONTAL SEVER & MOLTEN PEDESTAL BRAND — a wide 3D horizontal crescent sweeps cleanly
 *        around the slab while a molten X-fissure brand is scored into the travertine disc, cooling
 *        from white-hot steel through character ember to dark ash.
 *  0.58  CHIBURI & TSUBA CLICK — a flick of steel-light sparks arcs off the frame, a sharp four-point
 *        star glint pings on the top corner, and the slab locks cleanly into rest (~1.05 s).
 */

type FU = THREE.UniformNode<'float', number>;

/**
 * Every colour / side switch below is a uniform, never a `color()` constant: the three crescents share one
 * program, the two split halves share one, and the brand one, for all ~34 slash characters and their
 * palettes (constants would compile a new pipeline per palette on the first frame of the reveal).
 */
const colorU = (hex: string) => uniform(new THREE.Color(hex));

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

interface CrescentArc {
  mesh: THREE.Mesh;
  head: FU;
  tail: FU;
  inten: FU;
}

/**
 * True 3D curved katana crescent ribbon in the XY plane (tilted freely in 3D by the caller):
 * `across = 1` is the razor-sharp outer cutting edge, `across = 0` is the trailing plasma wake.
 * Exported (like the two builders below) for VFXManager.warmup(), which compiles their programs at boot.
 */
export function makeCrescentArc(
  fx: FxScope,
  flow: FU,
  rInner: number,
  rOuter: number,
  spanRad: number,
  bladeHex: string,
  wakeHex: string,
): CrescentArc {
  const N = 56;
  const positions = new Float32Array((N + 1) * 2 * 3);
  const along = new Float32Array((N + 1) * 2);
  const across = new Float32Array((N + 1) * 2);
  const indices: number[] = [];

  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const a = -spanRad * 0.5 + spanRad * u;
    // Tapered crescent: widest at the middle of the swing, razor-pointed at entry & exit
    const profile = Math.pow(Math.sin(u * Math.PI), 0.65);
    const r0 = rOuter - (rOuter - rInner) * profile;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const o = i * 6;
    positions[o] = ca * r0;
    positions[o + 1] = sa * r0;
    positions[o + 2] = 0;
    positions[o + 3] = ca * rOuter;
    positions[o + 4] = sa * rOuter;
    positions[o + 5] = 0;
    along[i * 2] = along[i * 2 + 1] = u;
    across[i * 2] = 0;
    across[i * 2 + 1] = 1;
    if (i < N) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
  geo.setIndex(indices);

  const head = uniform(0);
  const tail = uniform(-0.08);
  const inten = uniform(0);
  const mat = additiveMat(fx);

  const al = attribute<'float'>('along', 'float');
  const ac = attribute<'float'>('across', 'float');
  const arcMask = smoothstep(tail, tail.add(0.28), al).mul(smoothstep(head.add(0.03), head.sub(0.03), al));
  const razorEdge = smoothstep(0.8, 0.99, ac);
  const serration = mx_noise_float(vec3(al.mul(18.0).sub(flow.mul(16.0)), ac.mul(5.0), 1.9)).mul(0.42).add(0.68);
  // a narrow serrated wake hugging the edge: a broad bright wake turned the three arcs into one glare disc
  const wake = ac.pow(2.6).mul(serration).mul(smoothstep(0.0, 0.2, ac));
  const tipHot = smoothstep(0.12, 0.0, abs(al.sub(head))).mul(ac.pow(2.0));

  const cWake = colorU(wakeHex);
  const cBlade = colorU(bladeHex);
  const col = mix(cWake, cBlade, ac.pow(1.4)).add(vec3(1.0, 0.98, 0.95).mul(razorEdge.mul(1.3).add(tipHot.mul(1.1))));
  mat.colorNode = col.mul(inten);
  mat.opacityNode = max(razorEdge, wake.mul(0.4)).mul(arcMask).min(1.0);

  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, head, tail, inten };
}

/** Split-slab silhouette half (`side` = +1 upper-left or -1 lower-right along diagonal cut). */
export function makeSplitHalf(fx: FxScope, side: 1 | -1, tint: string): { mesh: THREE.Mesh; opacity: FU } {
  const opacity = uniform(0);
  const sideU = uniform(side);
  const cTint = colorU(tint);
  const mat = additiveMat(fx);
  // the plane is 8% larger than the slab (room for the soft outline); q is in the plane's own world units
  const PW = SLAB.W * 1.08;
  const PH = SLAB.H * 1.08;
  const q = uv().sub(0.5).mul(vec2(PW, PH));
  const diag = q.y.sub(q.x.mul(0.95)).mul(sideU);
  const keep = smoothstep(-0.008, 0.012, diag);
  // box distance to the slab outline (0 on the silhouette, < 0 inside)
  const sd = max(abs(q.x).sub(SLAB.W * 0.5 - 0.012), abs(q.y).sub(SLAB.H * 0.5 - 0.012));
  const inBox = smoothstep(0.006, -0.006, sd);
  const rim = smoothstep(0.035, 0.0, abs(sd));
  const cutEdge = smoothstep(0.045, 0.0, abs(diag)).mul(keep).mul(smoothstep(0.03, 0.0, sd));
  // a thin outline and a faint body: the portrait under it must stay readable through the cut
  const bodyFill = float(0.05).mul(inBox).add(rim.mul(0.75));

  mat.colorNode = cTint.mul(1.4).add(vec3(1, 1, 1).mul(cutEdge.mul(2.6)));
  mat.opacityNode = bodyFill.mul(keep).add(cutEdge).mul(opacity).min(1.0);

  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), mat));
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, opacity };
}

/** Scored molten X-brand on the travertine pedestal disc that cools from white-hot to ember. */
export function makePedestalBrand(fx: FxScope, bladeHex: string, emberHex: string): { mesh: THREE.Mesh; open: FU; heat: FU; amp: FU } {
  const open = uniform(0);
  const heat = uniform(1);
  const amp = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  // Two crossed incisions at ±36°
  const d1 = abs(p.y.mul(0.81).sub(p.x.mul(0.59)));
  const d2 = abs(p.y.mul(0.81).add(p.x.mul(0.59)));
  const taper = smoothstep(open, open.sub(0.18), r);
  const wob = mx_noise_float(vec3(p.mul(8.0), 2.3)).mul(0.012);
  const cut1 = smoothstep(0.042, 0.0, d1.add(wob));
  const cut2 = smoothstep(0.042, 0.0, d2.sub(wob));
  const core1 = smoothstep(0.014, 0.0, d1);
  const core2 = smoothstep(0.014, 0.0, d2);
  const crossMark = max(cut1, cut2);
  const hotCore = max(core1, core2);
  const glowCol = mix(colorU(emberHex), colorU(bladeHex), heat).mul(2.6).add(vec3(1.0, 0.96, 0.88).mul(hotCore).mul(heat.mul(3.0)));
  mat.colorNode = glowCol;
  mat.opacityNode = crossMark.mul(taper).mul(smoothstep(1.0, 0.85, r)).mul(amp).min(1.0);

  const mesh = fx.add(new THREE.Mesh(new THREE.CircleGeometry(0.88, 64), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 18;
  return { mesh, open, heat, amp };
}

function sprayAlongCut(ctx: EntranceContext, at: THREE.Vector3, blade: string, angle: number, len: number): void {
  const { fx, colors } = ctx;
  const cam = fx.camera;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
  const along = right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
  const across = right.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(up, Math.cos(angle));
  for (const k of [-0.36, -0.12, 0.12, 0.36]) {
    const p = at.clone().addScaledVector(along, k * len);
    for (const s of [1, -1]) {
      fx.burst({
        count: 6,
        at: p,
        spread: 0.04,
        velocity: { dir: across.clone().multiplyScalar(s).addScaledVector(along, 0.6), cone: 0.26, speed: [2.8, 7.5] },
        life: [0.16, 0.42],
        size: [0.022, 0.048],
        color: [blade, '#FFF4E0', colors.primaryHex],
        drag: 2.8,
        gravity: 3.5,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.4,
      });
    }
  }
}

const slash: EntranceFn = (ctx, tl) => {
  const { fx, rest, colors, character, pedestalTop } = ctx;
  const blade = mixHex(colors.primary, '#FFFFFF', 0.48);
  const wake = mixHex(colors.primary, colors.secondary, 0.35);
  const edge = mixHex(colors.secondary, '#FFFFFF', 0.32);
  const at = rest.position.clone();
  at.z += 0.28;
  const disc = pedestalTop.clone();
  disc.y += 0.006;

  const flow = uniform(0);
  fx.onUpdate((dt) => {
    flow.value += dt;
  });

  // Build 3D curved crescent blade arcs + split-reality silhouettes + pedestal X-brand up front
  const arc1 = makeCrescentArc(fx, flow, 1.05, 1.58, Math.PI * 1.18, blade, wake);
  arc1.mesh.position.copy(rest.position);
  arc1.mesh.rotation.set(0.32, -0.28, 0.76);

  const arc2 = makeCrescentArc(fx, flow, 1.02, 1.54, Math.PI * 1.18, blade, edge);
  arc2.mesh.position.copy(rest.position);
  arc2.mesh.rotation.set(-0.34, 0.26, -0.74);

  const arc3 = makeCrescentArc(fx, flow, 1.18, 1.72, Math.PI * 1.28, '#FFFFFF', blade);
  arc3.mesh.position.copy(rest.position).setY(rest.position.y - 0.04);
  arc3.mesh.rotation.set(Math.PI * 0.44, 0.08, -0.18);

  const halfA = makeSplitHalf(fx, 1, blade);
  const halfB = makeSplitHalf(fx, -1, edge);
  for (const h of [halfA, halfB]) {
    h.mesh.position.copy(rest.position).add(new THREE.Vector3(0, 0, 0.14));
    h.mesh.rotation.copy(rest.rotation);
  }

  const brand = makePedestalBrand(fx, blade, colors.primaryHex);
  brand.mesh.position.copy(disc);

  let stopTrail: ((fade?: number) => void) | null = null;

  // 0.00 — IAI STANCE: room lights dip, scabbard glint, inward tension sparks
  tl.call(() => {
    fx.ambience(0.42, 0.1);
    fx.key({ color: blade, intensity: 0.72, angle: 0.26, duration: 0.12 });
    fx.sfx(character.vfx.sfxKey || 'vfx_slash', { volume: 0.96 });
    fx.slash(at, { angle: 0, length: 5.8, width: 0.015, color: '#FFFFFF', duration: 0.22, intensity: 5.2 });
    fx.burst({
      count: 1,
      at: [at.x - 0.55, at.y - 0.08, at.z + 0.15],
      life: 0.2,
      size: 0.42,
      endScale: 0.15,
      color: '#FFFFFF',
      shape: 'star',
      intensity: 4.5,
      spin: 3,
    });
    fx.burst({
      count: 28,
      at: rest.position,
      ring: { radius: [1.3, 1.9], axis: 'z' },
      velocity: { radial: [-6.5, -4.0] },
      life: [0.1, 0.16],
      size: [0.016, 0.032],
      color: [blade, '#FFFFFF'],
      shape: 'spark',
      stretch: 0.05,
      intensity: 2.5,
    });
    fx.light(at, { color: blade, intensity: 8, duration: 0.22 });
  }, [], 0);

  // 0.07 — FIRST 3D CRESCENT CUT
  tl.set(arc1.inten, { value: 2.6 }, 0.065);
  tl.to(arc1.head, { value: 1.05, duration: 0.13, ease: 'power3.out' }, 0.065);
  tl.to(arc1.tail, { value: 1.08, duration: 0.24, ease: 'power2.in' }, 0.14);
  tl.set(arc1.inten, { value: 0 }, 0.4);
  tl.call(() => {
    fx.slash(at, { angle: 0.78, length: 3.9, width: 0.022, color: edge, duration: 0.65, intensity: 2.4, curve: 0.12 });
    sprayAlongCut(ctx, at, blade, 0.78, 3.6);
  }, [], 0.07);

  // 0.14 — SECOND 3D CRESCENT CUT + DIMENSIONAL SPLIT SILHOUETTE
  tl.set(arc2.inten, { value: 2.7 }, 0.135);
  tl.to(arc2.head, { value: 1.05, duration: 0.13, ease: 'power3.out' }, 0.135);
  tl.to(arc2.tail, { value: 1.08, duration: 0.24, ease: 'power2.in' }, 0.21);
  tl.set(arc2.inten, { value: 0 }, 0.47);

  tl.set(halfA.opacity, { value: 0.7 }, 0.14);
  tl.set(halfB.opacity, { value: 0.7 }, 0.14);
  tl.to(halfA.mesh.position, { x: rest.position.x - 0.16, y: rest.position.y + 0.15, duration: 0.11, ease: 'expo.out' }, 0.14);
  tl.to(halfB.mesh.position, { x: rest.position.x + 0.16, y: rest.position.y - 0.15, duration: 0.11, ease: 'expo.out' }, 0.14);
  tl.to(halfA.mesh.position, { x: rest.position.x, y: rest.position.y, duration: 0.09, ease: 'power3.in' }, 0.25);
  tl.to(halfB.mesh.position, { x: rest.position.x, y: rest.position.y, duration: 0.09, ease: 'power3.in' }, 0.25);
  tl.to(halfA.opacity, { value: 0, duration: 0.09 }, 0.26);
  tl.to(halfB.opacity, { value: 0, duration: 0.09 }, 0.26);

  tl.call(() => {
    fx.slash(at, { angle: -0.74, length: 3.5, width: 0.022, color: blade, duration: 0.6, intensity: 2.4, curve: -0.1 });
    sprayAlongCut(ctx, at, blade, -0.74, 3.3);
    fx.light(at, { color: blade, intensity: 16, duration: 0.36 });
    fx.flash(blade, 0.15, 0.18);
    fx.shake(0.22);
    fx.hitStop(0.038, 0.08);
    fx.shock(at, { strength: 0.016, duration: 0.42, radius: 0.5 });
    fx.burst({
      count: 20,
      at,
      spread: 0.26,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.6] },
      life: [0.48, 0.9],
      size: [0.03, 0.065],
      color: ['#C6D2E4', '#757E8E', blade],
      gravity: 5.5,
      drag: 1.2,
      shape: 'shard',
      solid: 'metal',
      spin: [-14, 14],
      blend: 'alpha',
      intensity: 0.95,
    });
  }, [], 0.14);

  // 0.11 — THE DASH THROUGH THE WOUND
  reveal(ctx, tl, 0.11);
  enterFrom(ctx, tl, 0.11, { offset: [-2.0, 0.06, 0.32], rot: [0, 0.9, -0.22], scale: 0.88, duration: 0.42, ease: 'expo.out' });
  tl.call(() => {
    stopTrail = fx.trail(ctx.slab.body, { color: blade, width: 0.22, length: 20, intensity: 1.8 });
  }, [], 0.11);
  for (const t of [0.14, 0.19]) {
    tl.call(() => {
      const g = fx.ghost(ctx.slab, { color: blade, opacity: 0.52, intensity: 1.5, portrait: 0.55, duration: 0.28 });
      fx.tween(g.opacity, { value: 0, duration: 0.26, ease: 'power1.in' });
    }, [], t);
  }
  tl.call(() => stopTrail?.(0.22), [], 0.44);

  // 0.34 — HORIZONTAL 3D SEVER + SCORED MOLTEN X-BRAND ON PEDESTAL
  tl.set(arc3.inten, { value: 2.6 }, 0.335);
  tl.to(arc3.head, { value: 1.06, duration: 0.14, ease: 'power3.out' }, 0.335);
  tl.to(arc3.tail, { value: 1.1, duration: 0.22, ease: 'power2.in' }, 0.41);
  tl.set(arc3.inten, { value: 0 }, 0.65);

  tl.set(brand.amp, { value: 1 }, 0.34);
  tl.to(brand.open, { value: 1.05, duration: 0.12, ease: 'power3.out' }, 0.34);
  tl.to(brand.heat, { value: 0.15, duration: 0.42, ease: 'power2.out' }, 0.4);
  tl.to(brand.amp, { value: 0, duration: 0.28, ease: 'power2.in' }, 0.68);

  tl.call(() => {
    fx.slash(at, { angle: 0.05, length: 6.4, width: 0.048, color: '#FFFFFF', duration: 0.2, intensity: 4.2 });
    fx.shockwave(disc, { color: edge, radius: 2.05, duration: 0.5, facing: 'y', intensity: 2.0, thickness: 0.045 });
    fx.burst({
      count: 24,
      at: [disc.x, disc.y + 0.04, disc.z],
      ring: { radius: [0.25, 0.78] },
      velocity: { dir: [0, 1, 0], cone: 0.45, speed: [1.0, 2.8], radial: [1.2, 2.4] },
      life: [0.35, 0.7],
      size: [0.02, 0.042],
      color: [blade, '#FFF4E0', colors.primaryHex],
      gravity: 3.5,
      drag: 1.5,
      shape: 'ember',
      hot: 0.8,
      intensity: 2.8,
    });
    fx.light(disc, { color: blade, intensity: 12, duration: 0.45 });
    fx.shake(0.15);
    ctx.slab.sweep(0.45, 2.3);
  }, [], 0.34);

  // 0.56 — CHIBURI & CORNER STAR GLINT
  rattle(ctx, tl, 0.54, 0.02, 0.18, 6);
  tl.call(() => {
    fx.ambience(1, 0.34);
    fx.key({ intensity: 1.05, angle: 0.3, duration: 0.3 });
    const tip = slabPoint(ctx, 0.44, 0.74, 0.09);
    fx.burst({ count: 1, at: tip, life: 0.4, size: 0.4, endScale: 0.14, color: '#FFFFFF', shape: 'star', intensity: 5.5, spin: 2.4 });
    // Chiburi flick: arc of fine droplets/sparks cast off to the right
    fx.burst({
      count: 14,
      at: slabPoint(ctx, 0.35, -0.25, 0.08),
      spread: 0.04,
      velocity: { dir: [1, -0.35, 0.25], cone: 0.32, speed: [2.8, 5.8] },
      life: [0.2, 0.4],
      size: [0.018, 0.036],
      color: [blade, colors.primaryHex],
      gravity: 6,
      drag: 2,
      shape: 'spark',
      stretch: 0.09,
      hot: 0.9,
      intensity: 3.0,
    });
    fx.light(tip, { color: blade, intensity: 6, duration: 0.28, distance: 4 });
    ctx.slab.pulse(2.8, 0.6);
  }, [], 0.6);

  tl.call(() => {
    fx.remove(arc1.mesh);
    fx.remove(arc2.mesh);
    fx.remove(arc3.mesh);
    fx.remove(halfA.mesh);
    fx.remove(halfB.mesh);
    fx.remove(brand.mesh);
  }, [], 0.98);

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.40);
  settle(ctx, tl, 0.84, 0.15);
  tl.to({}, { duration: 0.06 }, '>');
};

export default slash;
