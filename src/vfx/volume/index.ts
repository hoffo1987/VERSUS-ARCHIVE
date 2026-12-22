import * as THREE from 'three/webgpu';
import {
  cos,
  exp,
  float,
  length,
  max,
  mix,
  modelWorldMatrixInverse,
  positionWorld,
  screenUV,
  sin,
  smoothstep,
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
import type { DuelFlow } from '../sim/flow';
import { shared, type Knob } from '../shared';
import { VolumeHandle, march, noCard, noiseAt, premultiplied, volumeBox, volumeNoise, type Card, type Float, type V3 } from './march';

export { turnVolumeDither, volumeNoise, volumeNoiseReady, VolumeHandle } from './march';

/**
 * Volumes for the entrances: fire that is a body of burning gas, smoke that has an inside, the domain's mist.
 * Every preset returns a handle with its values (tween them on the entrance timeline) and an `obj` to place;
 * the scope owns the mesh and material and disposes them with the entrance. Each preset is one program for all its
 * volumes (shared.ts), drawn once at boot by `warmVolumes`: a fire burns from the frame it is lit.
 */

type Hex = THREE.ColorRepresentation;
const col = (c: Hex): THREE.Color => new THREE.Color(c);

/** What stands inside a volume, among its values. */
type InCard = { [K in keyof Card]: Card[K]['value'] };

function addVolume(fx: FxScope, parent: THREE.Object3D, material: THREE.MeshBasicNodeMaterial, card: Card): VolumeHandle {
  fx.track(material);
  const mesh = new THREE.Mesh(volumeBox(), material);
  mesh.userData.sharedGeometry = true;
  parent.add(mesh);
  const h = new VolumeHandle(mesh, material, card);
  fx.onUpdate(() => h.update());
  return h;
}

/** Only live volumes stir the table. Prepared entrances are detached and the warm-up is parked below it. */
function airSource(fx: FxScope, mesh: THREE.Mesh, swirl: number, fire = false) {
  const air = fx.vfx.sim?.flow;
  if (!air) return;
  const center = new THREE.Vector3();
  return (level: number, radius: number): void => {
    if (level <= 0.01 || !mesh.layers.test(fx.camera.layers)) return;
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) {
      if (!p.visible) return;
      if (!(p as THREE.Scene).isScene) continue;
      mesh.updateWorldMatrix(true, false);
      const width = center.setFromMatrixColumn(mesh.matrixWorld, 0).length();
      center.set(0, fire ? -0.32 : 0, 0).applyMatrix4(mesh.matrixWorld);
      if (center.y < 0) return;
      const power = Math.min(1, level);
      air.source(center, radius * width, fire ? power : 0, swirl * power);
      return;
    }
  };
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
  fuel: Knob;
  /** overall amount, 0..1 */
  amp: Knob;
  /** 0 = solid column, 1 = hollow (flames lick round what stands in the middle) */
  hollow: Knob;
  /** brightness of the burning gas */
  glow: Knob;
  /** how dark and thick the cooler tips are */
  soot: Knob;
  /** the fire's clock (scaled time: it freezes with hit-stop) */
  flow: Knob;
}

type Fire = InCard & {
  fuel: number; amp: number; hollow: number; glow: number; soot: number; flow: number; taper: number;
  deep: THREE.Color; ember: THREE.Color; hot: THREE.Color; core: THREE.Color;
};

const burning = (air?: DuelFlow | null) => shared<Fire>(({ fuel, amp, hollow, glow, soot, flow, taper, deep, ember, hot, core, ...card }) => ({
  outputNode: march(
    {
      air,
      steps: 26,
      sample: (point, drift) => {
        // Anchor the burner. Only the gas above it bends with the draught.
        const p = drift ? point.sub(drift.xyz.mul(smoothstep(0, 0.35, point.y.add(0.5)))) : point;
        const h = p.y.add(0.5);
        const ang = flow.mul(0.9).add(h.mul(2.4));
        const c = cos(ang);
        const s = sin(ang);
        const qx = p.x.mul(c).sub(p.z.mul(s));
        const qz = p.x.mul(s).add(p.z.mul(c));
        // tongues: the noise is stretched upward and scrolls faster than the gas turns, so it tears into licks
        const n = noiseAt(vec3(qx.mul(1.7), h.mul(0.62).sub(flow.mul(0.85)), qz.mul(1.7)));
        const nd = noiseAt(vec3(qx.mul(3.4).add(0.37), h.mul(1.5).sub(flow.mul(1.7)), qz.mul(3.4).add(0.71)));
        const rad = mix(float(0.5), taper, h);
        const d = length(vec2(p.x, p.z)).div(rad);
        const edge = d.add(n.a.sub(0.5).mul(1.1)).add(nd.g.sub(0.5).mul(0.5));
        const hollowed = mix(float(1), smoothstep(0.1, 0.65, d), hollow);
        const body = float(1).sub(smoothstep(0.35, 0.9, edge)).mul(hollowed);
        // the billows carve the gas apart, more and more on the way up: a solid root, torn tips
        const torn = smoothstep(h.mul(0.35).add(0.05), h.mul(0.35).add(0.45), n.r.add(nd.g.mul(0.35)));
        const tipH = fuel.mul(0.8);
        const tips = smoothstep(tipH.add(0.02), tipH.sub(0.45), h.add(n.a.sub(0.5).mul(0.7)).add(nd.g.sub(0.5).mul(0.3)));
        const dens = body.mul(torn).mul(tips).mul(smoothstep(0.0, 0.05, h));
        const gas = dens.mul(1.2).sub(h.mul(0.6)).add(nd.g.sub(0.5).mul(0.4)).add(0.15);
        const heat = (drift ? gas.add(drift.w.mul(0.06)) : gas).clamp(0, 1);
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
    card,
  ),
  // the fire changes every frame where it is: its pixels keep little history
  renewed: float(0.6),
}));
let gas: ReturnType<typeof burning> | undefined;

/**
 * A column of fire: a tapering body of hot gas rising out of its base, twisted and torn into tongues by the
 * noise scrolling up through it. White-hot at the root, through the character's colour, to dark soot at the tips.
 * `radius` / `top` are the base and top radii, `height` the column's height (world units).
 */
export function fireVolume(fx: FxScope, o: { ramp: FireRamp; radius: number; top: number; height: number }): FireVolume {
  gas ??= burning(fx.vfx.sim?.flow);
  const material = premultiplied();
  material.name = 'vfx-volume-fire';
  const { fuel, amp, hollow, glow, soot, flow, ...rest } = gas(material, {
    ...noCard(), fuel: 1, amp: 0, hollow: 0.6, glow: 1, soot: 0.5, flow: 0, taper: (0.5 * o.top) / o.radius,
    deep: col(o.ramp.deep), ember: col(o.ramp.ember), hot: col(o.ramp.hot), core: col(o.ramp.core),
  });
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, rest);
  volume.mesh.scale.set(o.radius * 2, o.height, o.radius * 2);
  volume.mesh.position.y = o.height / 2;
  volume.mesh.renderOrder = 20;
  const source = airSource(fx, volume.mesh, 0.32, true);
  fx.onUpdate((dt) => {
    flow.value += dt;
    source?.(amp.value * Math.min(1, fuel.value), 0.7);
  });
  return { obj, volume, fuel, amp, hollow, glow, soot, flow };
}

/* ── smoke ──────────────────────────────────────────────────────────────── */

export interface SmokeVolume {
  /** place / scale this: the cloud fills a unit sphere (scale it to the cloud's size, per axis) */
  obj: THREE.Group;
  volume: VolumeHandle;
  amp: Knob;
  /** 0..1: the cloud's size inside its box (an expanding puff tweens it up) */
  grow: Knob;
  /** 0..1: the cloud thins into wisps (it dissolves from the inside of its noise outward) */
  thin: Knob;
  /** extinction per world unit at full density */
  thick: Knob;
  /** the cloud's clock */
  flow: Knob;
}

type Cloud = InCard & {
  amp: number; grow: number; thin: number; thick: number; flow: number; lump: number;
  lit: THREE.Color; shade: THREE.Color; drift: THREE.Vector3;
  /** Toward the lamp, in the cloud's box. */
  L: THREE.Vector3;
};

const billowing = (air?: DuelFlow | null) => shared<Cloud>(({ amp, grow, thin, thick, flow, lump, lit, shade, drift, L, ...card }) => {
  const body = (p: V3): Float => {
    const r = length(p).div(max(grow.mul(0.33), 0.02));
    const n = noiseAt(p.mul(1.6).sub(drift.mul(flow)).add(vec3(0.13, 0.41, 0.29)));
    // the billows push the surface out where the noise is high and bite into it where it is low (R averages 0.3)
    const surface = r.sub(n.r.sub(0.3).mul(lump));
    const shape = float(1).sub(smoothstep(0.55, 1.0, surface));
    // cauliflower: toward the edge only the billows' crowns survive, the core stays solid
    return shape.sub(float(1).sub(n.r).mul(0.55)).mul(2.2).clamp(0, 1) as Float;
  };
  const outputNode = march(
    {
      air,
      steps: 22,
      sample: (point, wind) => {
        // Move the density and both of its shadow probes together.
        const p = wind ? point.sub(wind.xyz.mul(grow)) : point;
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
    card,
  );
  return { outputNode, renewed: float(0.35) };
});
let smoke: ReturnType<typeof billowing> | undefined;

/**
 * A cloud of smoke with an inside: a lumpy ball of billows lit from above (the key lamp), shadowed underneath by
 * its own body, that thickens, rolls and thins into wisps. `lit` is the colour where the light reaches, `shade`
 * where the cloud shades itself.
 */
export function smokeVolume(
  fx: FxScope,
  o: { lit: Hex; shade: Hex; size: THREE.Vector3Like; light?: THREE.Vector3Like; drift?: THREE.Vector3Like; lump?: number },
): SmokeVolume {
  // the light comes from above (world) and is re-expressed in the cloud's box every frame
  const lightWorld = new THREE.Vector3(o.light?.x ?? 0.15, o.light?.y ?? 1, o.light?.z ?? 0.25).normalize();
  smoke ??= billowing(fx.vfx.sim?.flow);
  const material = premultiplied();
  material.name = 'vfx-volume-smoke';
  const { amp, grow, thin, thick, flow, L, ...rest } = smoke(material, {
    ...noCard(), amp: 0, grow: 1, thin: 0, thick: 7, flow: 0, lump: o.lump ?? 0.6, lit: col(o.lit), shade: col(o.shade),
    drift: new THREE.Vector3(o.drift?.x ?? 0, o.drift?.y ?? 0.25, o.drift?.z ?? 0), L: new THREE.Vector3(0, 1, 0),
  });
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, rest);
  volume.mesh.scale.set(o.size.x * 2, o.size.y * 2, o.size.z * 2);
  volume.mesh.renderOrder = 21;
  const inv = new THREE.Matrix4();
  const source = airSource(fx, volume.mesh, 0.2);
  fx.onUpdate((dt) => {
    flow.value += dt;
    volume.mesh.updateWorldMatrix(true, false);
    inv.copy(volume.mesh.matrixWorld).invert();
    L.value.copy(lightWorld).transformDirection(inv);
    source?.(amp.value * (1 - thin.value), 0.5 * grow.value);
  });
  return { obj, volume, amp, grow, thin, thick, flow };
}

/* ── the domain's mist ──────────────────────────────────────────────────── */

export interface MistVolume {
  /** place this; scale it to the mist's outer radius */
  obj: THREE.Group;
  volume: VolumeHandle;
  amp: Knob;
  /** inner radius as a fraction of the outer (an opaque sphere of this radius stops the rays) */
  inner: Knob;
  glow: Knob;
  flow: Knob;
}

type Mist = InCard & { amp: number; inner: number; glow: number; flow: number; deep: THREE.Color; bright: THREE.Color };

const swirling = (air?: DuelFlow | null) => shared<Mist>(({ amp, inner, glow, flow, deep, bright, ...card }) => ({
  outputNode: march(
    {
      air,
      steps: 24,
      sample: (p, wind) => {
        const r = length(p).mul(2);
        const ang = flow.mul(0.6).add(float(1.1).div(r.add(0.25)));
        const c = cos(ang);
        const s = sin(ang);
        // Advect only the wisps. The disc, the luminous rim and the ray stop share the fixed core.
        const w = wind ? p.sub(wind.xyz) : p;
        const q = vec3(w.x.mul(c).sub(w.z.mul(s)), w.y.mul(1.6), w.x.mul(s).add(w.z.mul(c)));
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
    card,
  ),
  renewed: float(0.5),
}));
let mist: ReturnType<typeof swirling> | undefined;

/**
 * A shell of glowing mist around a sphere: a vortex of light drawn round a dark core (the domain of the infinite,
 * an accretion cloud). Rays stop on the inner sphere, so the core stays a perfect black.
 */
export function mistVolume(fx: FxScope, o: { deep: Hex; bright: Hex }): MistVolume {
  mist ??= swirling(fx.vfx.sim?.flow);
  const material = premultiplied();
  material.name = 'vfx-volume-mist';
  const { amp, inner, glow, flow, ...rest } = mist(material, {
    ...noCard(), amp: 0, inner: 0.35, glow: 1, flow: 0, deep: col(o.deep), bright: col(o.bright),
  });
  const obj = fx.add(new THREE.Group());
  const volume = addVolume(fx, obj, material, rest);
  volume.mesh.renderOrder = 19;
  const source = airSource(fx, volume.mesh, 0.26);
  fx.onUpdate((dt) => {
    flow.value += dt;
    source?.(amp.value, 0.5);
  });
  return { obj, volume, amp, inner, glow, flow };
}

/* ── heat haze ──────────────────────────────────────────────────────────── */

export interface HeatHaze {
  /** place this (a plane `w` × `h`, its base at the origin); it turns about its vertical axis to the camera */
  obj: THREE.Group;
  amp: Knob;
  /** shimmer as a fraction of the screen */
  strength: Knob;
}

/** Where the haze can bend the drawn frame (a frame copy that is cheap and correct): WebGPU under TRAA. */
let hazeOn = false;
export function enableHeatHaze(on: boolean): void {
  hazeOn = on;
}
export function heatHazeEnabled(): boolean {
  return hazeOn;
}

const shimmering = (air?: DuelFlow | null) => shared<{ amp: number; strength: number; flow: number }>(({ amp, strength, flow }) => ({
  outputNode: hazeOutput(amp, strength, flow, air),
  renewed: float(0.3),
}));
let haze: ReturnType<typeof shimmering> | undefined;

/**
 * Hot air: what is behind it shimmers, rising. A plane that redraws the frame behind it through a scrolling
 * displacement; where it is calm it shows exactly what was there, so its edges never show. Null where the frame
 * copy is not available (WebGL2, phones): the fire keeps its chroma shimmer there.
 */
export function heatHaze(fx: FxScope, o: { w: number; h: number }): HeatHaze | null {
  if (!hazeOn) return null;
  haze ??= shimmering(fx.vfx.sim?.flow);
  const material = fx.track(premultiplied());
  material.name = 'vfx-heat-haze';
  const { amp, strength, flow } = haze(material, { amp: 0, strength: 0.012, flow: 0 });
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

function hazeOutput(amp: Float, strength: Float, flow: Float, air?: DuelFlow | null): THREE.Node<'vec4'> {
  const u = uv();
  const mask = smoothstep(0.0, 0.25, u.x)
    .mul(smoothstep(1.0, 0.75, u.x))
    .mul(smoothstep(0.0, 0.18, u.y))
    .mul(smoothstep(1.0, 0.5, u.y))
    .mul(amp);
  const wind = air?.sample(positionWorld);
  const local = wind ? modelWorldMatrixInverse.mul(vec4(wind.xyz, 0)).xy : null;
  const q = local ? u.sub(local.mul(0.025)) : u;
  const n = noiseAt(vec3(q.x.mul(1.4), q.y.mul(1.1).sub(flow.mul(0.9)), flow.mul(0.12)));
  const bend = wind ? strength.mul(wind.w.mul(0.35).add(1)) : strength;
  const offset = vec2(n.g.sub(0.5), n.a.sub(0.5)).mul(bend).mul(mask);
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
  const heat = heatHaze(fx, { w: 1, h: 1 });
  if (heat) park.add(heat.obj);
}
