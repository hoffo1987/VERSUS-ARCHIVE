import * as THREE from 'three/webgpu';
import {
  cos,
  exp,
  float,
  length,
  max,
  mix,
  screenUV,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  viewportSharedTexture,
  dot,
  sqrt,
  select,
} from 'three/tsl';
import type { FxScope } from '../VFXManager';
import { renews } from '../../engine/Temporal';
import { VolumeHandle, marchMaterial, noiseAt, volumeBox, volumeNoise, type FU, type Float, type V3 } from './march';

export { turnVolumeDither, volumeNoise, volumeNoiseReady, VolumeHandle } from './march';

/**
 * Volumes for the entrances: fire that is a body of burning gas, smoke that has an inside, the domain's mist.
 * Every preset returns a handle with its uniforms (tween them on the entrance timeline) and an `obj` to place;
 * the scope owns the mesh and material and disposes them with the entrance. The few programs are built at boot
 * by `warmVolumes` (VFXManager.warmup), so the first fire of a match never stalls on a compile.
 */

type Hex = THREE.ColorRepresentation;
const col = (c: Hex): THREE.UniformNode<'color', THREE.Color> => uniform(new THREE.Color(c));

function addVolume(fx: FxScope, parent: THREE.Object3D, material: THREE.MeshBasicNodeMaterial, card: VolumeHandle['card']): VolumeHandle {
  fx.track(material);
  const mesh = new THREE.Mesh(volumeBox(), material);
  mesh.userData.sharedGeometry = true;
  parent.add(mesh);
  const h = new VolumeHandle(mesh, material, card);
  fx.onUpdate(() => h.update());
  return h;
}

/* ── fire ───────────────────────────────────────────────────────────────── */

export interface FireRamp {
  deep: Hex;
  ember: Hex;
  hot: Hex;
  core: Hex;
}

export interface FireVolume {
  /** place / scale this (its origin is the base of the column) */
  obj: THREE.Group;
  volume: VolumeHandle;
  /** 0..1.3: how high the fire burns (its tips retreat down as it drops) */
  fuel: FU;
  /** overall amount, 0..1 */
  amp: FU;
  /** 0 = solid column, 1 = hollow (flames lick round what stands in the middle) */
  hollow: FU;
  /** brightness of the burning gas */
  glow: FU;
  /** how dark and thick the cooler tips are */
  soot: FU;
  /** the fire's clock (scaled time: it freezes with hit-stop) */
  flow: FU;
}

/**
 * A column of fire: a tapering body of hot gas rising out of its base, twisted and torn into tongues by the
 * noise scrolling up through it. White-hot at the root, through the character's colour, to dark soot at the tips.
 * `radius` / `top` are the base and top radii, `height` the column's height (world units).
 */
export function fireVolume(fx: FxScope, o: { ramp: FireRamp; radius: number; top: number; height: number; steps?: number }): FireVolume {
  const fuel = uniform(1);
  const amp = uniform(0);
  const hollow = uniform(0.6);
  const glow = uniform(1);
  const soot = uniform(0.5);
  const flow = uniform(0);
  const deep = col(o.ramp.deep);
  const ember = col(o.ramp.ember);
  const hot = col(o.ramp.hot);
  const core = col(o.ramp.core);
  const taper = (0.5 * o.top) / o.radius;
  const { material, card } = marchMaterial(
    {
      steps: o.steps ?? 26,
      sample: (p) => {
        const h = p.y.add(0.5);
        const ang = flow.mul(0.9).add(h.mul(2.4));
        const c = cos(ang);
        const s = sin(ang);
        const qx = p.x.mul(c).sub(p.z.mul(s));
        const qz = p.x.mul(s).add(p.z.mul(c));
        // tongues: the noise is stretched upward and scrolls faster than the gas turns, so it tears into licks
        const n = noiseAt(vec3(qx.mul(1.7), h.mul(0.62).sub(flow.mul(0.85)), qz.mul(1.7)));
        const nd = noiseAt(vec3(qx.mul(3.4).add(0.37), h.mul(1.5).sub(flow.mul(1.7)), qz.mul(3.4).add(0.71)));
        const rad = mix(float(0.5), float(taper), h);
        const d = length(vec2(p.x, p.z)).div(rad);
        const edge = d.add(n.a.sub(0.5).mul(1.1)).add(nd.g.sub(0.5).mul(0.5));
        const hollowed = mix(float(1), smoothstep(0.1, 0.65, d), hollow);
        const body = float(1).sub(smoothstep(0.35, 0.9, edge)).mul(hollowed);
        // the billows carve the gas apart, more and more on the way up: a solid root, torn tips
        const torn = smoothstep(h.mul(0.35).add(0.05), h.mul(0.35).add(0.45), n.r.add(nd.g.mul(0.35)));
        const tipH = fuel.mul(0.8);
        const tips = smoothstep(tipH.add(0.02), tipH.sub(0.45), h.add(n.a.sub(0.5).mul(0.7)).add(nd.g.sub(0.5).mul(0.3)));
        const dens = body.mul(torn).mul(tips).mul(smoothstep(0.0, 0.05, h));
        const heat = dens.mul(1.2).sub(h.mul(0.6)).add(nd.g.sub(0.5).mul(0.4)).add(0.15).clamp(0, 1);
        const c1 = mix(deep, ember, smoothstep(0.0, 0.3, heat));
        const c2 = mix(c1, hot, smoothstep(0.3, 0.7, heat));
        const c3 = mix(c2, core, smoothstep(0.8, 1.0, heat));
        // burning gas glows and lets the room through; only the cooling soot blocks it
        const emit = c3.mul(dens).mul(heat.mul(heat).mul(7).add(0.35)).mul(glow) as V3;
        const sigma = dens.mul(soot.mul(float(1).sub(heat)).mul(3.5).add(0.3)) as Float;
        const light = deep.mul(0.12) as V3;
        return { sigma, light, emit };
      },
    },
    amp,
  );
  material.name = 'vfx-volume-fire';
  // the fire changes every frame where it is: its pixels keep little history
  renews(material, float(0.6));
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, card);
  volume.mesh.scale.set(o.radius * 2, o.height, o.radius * 2);
  volume.mesh.position.y = o.height / 2;
  volume.mesh.renderOrder = 20;
  fx.onUpdate((dt) => {
    flow.value += dt;
  });
  return { obj, volume, fuel, amp, hollow, glow, soot, flow };
}

/* ── smoke ──────────────────────────────────────────────────────────────── */

export interface SmokeVolume {
  /** place / scale this: the cloud fills a unit sphere (scale it to the cloud's size, per axis) */
  obj: THREE.Group;
  volume: VolumeHandle;
  amp: FU;
  /** 0..1: the cloud's size inside its box (an expanding puff tweens it up) */
  grow: FU;
  /** 0..1: the cloud thins into wisps (it dissolves from the inside of its noise outward) */
  thin: FU;
  /** extinction per world unit at full density */
  thick: FU;
  /** the cloud's clock */
  flow: FU;
}

/**
 * A cloud of smoke with an inside: a lumpy ball of billows lit from above (the key lamp), shadowed underneath by
 * its own body, that thickens, rolls and thins into wisps. `lit` is the colour where the light reaches, `shade`
 * where the cloud shades itself.
 */
export function smokeVolume(
  fx: FxScope,
  o: { lit: Hex; shade: Hex; size: THREE.Vector3Like; light?: THREE.Vector3Like; drift?: THREE.Vector3Like; lump?: number; steps?: number },
): SmokeVolume {
  const amp = uniform(0);
  const grow = uniform(1);
  const thin = uniform(0);
  const thick = uniform(7);
  const flow = uniform(0);
  const lit = col(o.lit);
  const shade = col(o.shade);
  const lump = o.lump ?? 0.6;
  const drift = vec3(o.drift?.x ?? 0, o.drift?.y ?? 0.25, o.drift?.z ?? 0);
  // the light comes from above (world) and is re-expressed in the cloud's box every frame
  const lightWorld = new THREE.Vector3(o.light?.x ?? 0.15, o.light?.y ?? 1, o.light?.z ?? 0.25).normalize();
  const L = uniform(new THREE.Vector3(0, 1, 0));
  const body = (p: V3): Float => {
    const r = length(p).div(max(grow.mul(0.33), 0.02));
    const n = noiseAt(p.mul(1.6).sub(drift.mul(flow)).add(vec3(0.13, 0.41, 0.29)));
    // the billows push the surface out where the noise is high and bite into it where it is low (R averages 0.3)
    const surface = r.sub(n.r.sub(0.3).mul(lump));
    const shape = float(1).sub(smoothstep(0.55, 1.0, surface));
    // cauliflower: toward the edge only the billows' crowns survive, the core stays solid
    return shape.sub(float(1).sub(n.r).mul(0.55)).mul(2.2).clamp(0, 1) as Float;
  };
  const { material, card } = marchMaterial(
    {
      steps: o.steps ?? 22,
      sample: (p) => {
        const nd = noiseAt(p.mul(3.1).add(vec3(0.31, flow.mul(-0.2), 0.77)));
        const dens = max(body(p).sub(thin.mul(nd.g.mul(0.8).add(0.6))), float(0));
        // light reaching this point: how much of the cloud lies between it and the lamp (two looks toward it)
        const near = body(p.add(L.mul(0.07)));
        const far = body(p.add(L.mul(0.18)));
        const lightT = exp(near.add(far).mul(-1.1).mul(float(1).sub(thin.mul(0.6))));
        // a little of the room's light reaches even the cloud's heart
        const shaded = mix(shade, lit, lightT.mul(0.8).add(nd.g.mul(0.08)).add(0.12));
        return { sigma: dens.mul(thick) as Float, light: shaded as V3 };
      },
    },
    amp,
  );
  material.name = 'vfx-volume-smoke';
  renews(material, float(0.35));
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, card);
  volume.mesh.scale.set(o.size.x * 2, o.size.y * 2, o.size.z * 2);
  volume.mesh.renderOrder = 21;
  const inv = new THREE.Matrix4();
  fx.onUpdate((dt) => {
    flow.value += dt;
    volume.mesh.updateWorldMatrix(true, false);
    inv.copy(volume.mesh.matrixWorld).invert();
    L.value.copy(lightWorld).transformDirection(inv);
  });
  return { obj, volume, amp, grow, thin, thick, flow };
}

/* ── the domain's mist ──────────────────────────────────────────────────── */

export interface MistVolume {
  /** place this; scale it to the mist's outer radius */
  obj: THREE.Group;
  volume: VolumeHandle;
  amp: FU;
  /** inner radius as a fraction of the outer (an opaque sphere of this radius stops the rays) */
  inner: FU;
  glow: FU;
  flow: FU;
}

/**
 * A shell of glowing mist around a sphere: a vortex of light drawn round a dark core (the domain of the infinite,
 * an accretion cloud). Rays stop on the inner sphere, so the core stays a perfect black.
 */
export function mistVolume(fx: FxScope, o: { deep: Hex; bright: Hex; steps?: number }): MistVolume {
  const amp = uniform(0);
  const inner = uniform(0.35);
  const glow = uniform(1);
  const flow = uniform(0);
  const deep = col(o.deep);
  const bright = col(o.bright);
  const { material, card } = marchMaterial(
    {
      steps: o.steps ?? 24,
      sample: (p) => {
        const r = length(p).mul(2);
        const ang = flow.mul(0.6).add(float(1.1).div(r.add(0.25)));
        const c = cos(ang);
        const s = sin(ang);
        const q = vec3(p.x.mul(c).sub(p.z.mul(s)), p.y.mul(1.6), p.x.mul(s).add(p.z.mul(c)));
        const n = noiseAt(q.mul(1.6).add(vec3(0, flow.mul(0.1), 0)));
        const nd = noiseAt(q.mul(3.5).add(vec3(0.2, flow.mul(-0.3), 0.6)));
        const shell = smoothstep(inner, inner.add(0.08), r).mul(float(1).sub(smoothstep(0.7, 1.0, r.add(n.r.sub(0.5).mul(0.3)))));
        // flattened toward the equator: a disc of mist more than a ball
        const disc = float(1).sub(smoothstep(0.05, 0.42, p.y.abs().mul(2).div(max(r, 0.05))));
        const dens = shell.mul(smoothstep(0.32, 0.78, n.r.mul(0.75).add(nd.b.mul(0.4)))).mul(disc.mul(0.75).add(0.25));
        const rim = smoothstep(inner.add(0.14), inner, r).mul(2.2);
        const light = mix(deep, bright, smoothstep(0.4, 1.0, nd.g)).mul(float(1).add(rim)).mul(glow) as V3;
        return { sigma: dens.mul(3.2) as Float, light };
      },
      // the opaque core: the ray ends where it meets the inner sphere
      stop: (eye, dir) => {
        const R = inner.mul(0.5);
        const b = dot(eye, dir);
        const cc = dot(eye, eye).sub(R.mul(R));
        const disc = b.mul(b).sub(cc);
        const tHit = b.negate().sub(sqrt(max(disc, 0)));
        return select(disc.greaterThan(0).and(tHit.greaterThan(0)), tHit, float(1e6)) as Float;
      },
    },
    amp,
  );
  material.name = 'vfx-volume-mist';
  renews(material, float(0.5));
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, card);
  volume.mesh.renderOrder = 19;
  fx.onUpdate((dt) => {
    flow.value += dt;
  });
  return { obj, volume, amp, inner, glow, flow };
}

/* ── heat haze ──────────────────────────────────────────────────────────── */

export interface HeatHaze {
  /** place this (a plane `w` × `h`, its base at the origin); it turns about its vertical axis to the camera */
  obj: THREE.Group;
  amp: FU;
  /** shimmer as a fraction of the screen */
  strength: FU;
}

/** Where the haze can bend the drawn frame (a frame copy that is cheap and correct): WebGPU under TRAA. */
let hazeOn = false;
export function enableHeatHaze(on: boolean): void {
  hazeOn = on;
}
export function heatHazeEnabled(): boolean {
  return hazeOn;
}

/**
 * Hot air: what is behind it shimmers, rising. A plane that redraws the frame behind it through a scrolling
 * displacement; where it is calm it shows exactly what was there, so its edges never show. Null where the frame
 * copy is not available (WebGL2, phones): the fire keeps its chroma shimmer there.
 */
export function heatHaze(fx: FxScope, o: { w: number; h: number }): HeatHaze | null {
  if (!hazeOn) return null;
  const amp = uniform(0);
  const strength = uniform(0.012);
  const flow = uniform(0);
  const material = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
    }),
  );
  material.name = 'vfx-heat-haze';
  material.outputNode = hazeOutput(amp, strength, flow);
  renews(material, float(0.3));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), material);
  fx.track(mesh.geometry);
  mesh.position.y = o.h / 2;
  // before the fire (20): it bends the table and the slab behind the flames, never the flames themselves
  mesh.renderOrder = 19;
  const obj = fx.add(new THREE.Group());
  obj.add(mesh);
  const cam = fx.camera;
  const to = new THREE.Vector3();
  fx.onUpdate((dt) => {
    flow.value += dt;
    obj.getWorldPosition(to);
    obj.rotation.y = Math.atan2(cam.position.x - to.x, cam.position.z - to.z);
  });
  return { obj, amp, strength };
}

function hazeOutput(amp: FU, strength: FU, flow: FU): THREE.Node<'vec4'> {
  const u = uv();
  const mask = smoothstep(0.0, 0.25, u.x)
    .mul(smoothstep(1.0, 0.75, u.x))
    .mul(smoothstep(0.0, 0.18, u.y))
    .mul(smoothstep(1.0, 0.5, u.y))
    .mul(amp);
  const n = noiseAt(vec3(u.x.mul(1.4), u.y.mul(1.1).sub(flow.mul(0.9)), flow.mul(0.12)));
  const offset = vec2(n.g.sub(0.5), n.a.sub(0.5)).mul(strength).mul(mask);
  const behind = viewportSharedTexture(screenUV.add(offset));
  return vec4(behind.rgb.mul(mask), mask) as THREE.Node<'vec4'>;
}

/* ── boot ───────────────────────────────────────────────────────────────── */

/** One of each volume program, parked by VFXManager.warmup(): the boot precompile builds them, the noise bakes. */
export function warmVolumes(fx: FxScope, park: THREE.Object3D): void {
  volumeNoise();
  const ramp = { deep: '#401008', ember: '#C04010', hot: '#FFA040', core: '#FFE9A6' };
  park.add(fireVolume(fx, { ramp, radius: 0.5, top: 0.2, height: 1 }).obj);
  park.add(smokeVolume(fx, { lit: '#AAAAAA', shade: '#444444', size: { x: 1, y: 1, z: 1 } }).obj);
  park.add(mistVolume(fx, { deep: '#200840', bright: '#C0A0FF' }).obj);
  const haze = heatHaze(fx, { w: 1, h: 1 });
  if (haze) park.add(haze.obj);
}
