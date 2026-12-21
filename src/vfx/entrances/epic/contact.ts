import * as THREE from 'three/webgpu';
import { spriteMat } from '../../signatures/kit';
import type { EntranceContext } from '../../types';

export interface Foot {
  object: THREE.Object3D;
  mount: THREE.Object3D;
  offset: THREE.Vector3;
  x: number;
  z: number;
  density: number;
  end: number;
}

// Two texels turn the signature kit's standard alpha material into a smooth
// opacity ramp. This keeps all moving feet and wheels in a single draw.
const ramp = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0, 255, 255, 255, 255]), 2, 1);
ramp.magFilter = ramp.minFilter = THREE.LinearFilter;
ramp.needsUpdate = true;

const RADIUS = 0.896;
const RINGS = 5, STEPS = 16;
const profile = [{ x: 0, z: 0, opacity: 1 }];
for (let r = 1; r <= RINGS; r++) {
  const u = r / RINGS;
  for (let i = 0; i < STEPS; i++) {
    const a = i * 2 * Math.PI / STEPS;
    profile.push({ x: Math.cos(a) * u, z: Math.sin(a) * u, opacity: (1 - u * u) ** 3 });
  }
}

/** Project only onto the dial. Height softens the penumbra, so a hoof
 * leaves a tight print on landing and loses it as the leg folds. */
export function contacts(ctx: EntranceContext, tl: gsap.core.Timeline, feet: Foot[]) {
  if (!feet.length) return;
  const n = feet.length * profile.length;
  const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const faces: number[] = [];
  for (let start = 0; start < n; start += profile.length) {
    for (let j = 0; j < STEPS; j++) {
      let a = start + 1 + j, b = start + 1 + (j + 1) % STEPS;
      faces.push(start, b, a);
      for (let r = 1; r < RINGS; r++) {
        faces.push(a, b, b + STEPS, a, b + STEPS, a + STEPS);
        a += STEPS; b += STEPS;
      }
    }
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', pos).setAttribute('uv', uv);
  geo.setIndex(faces);
  const mat = spriteMat(ctx, ramp, { blend: 'alpha', color: '#080714' });
  mat.forceSinglePass = true;
  const shade = ctx.fx.add(new THREE.Mesh(geo, mat));
  shade.position.copy(ctx.pedestalTop);
  shade.frustumCulled = shade.visible = false;
  shade.renderOrder = 1;
  const p = new THREE.Vector3();
  const stop = ctx.fx.onUpdate(() => {
    const floor = ctx.sm.pedestal.stage.group.position.y;
    shade.position.y = floor + 0.009;
    let count = 0;
    for (const f of feet) {
      if (!f.mount.visible || !f.object.visible) continue;
      f.object.localToWorld(p.copy(f.offset));
      const gap = Math.max(0, p.y - floor);
      const e = f.object.matrixWorld.elements;
      const scale = 100 * Math.hypot(e[0], e[1], e[2]);
      const density = f.density * Math.min(scale, 1) * THREE.MathUtils.smoothstep(p.y - floor, -0.18, -0.065)
        / (1 + 44 * gap * gap);
      if (density < 0.025) continue;
      const angle = Math.atan2(e[2], e[0]);
      const c = Math.cos(angle), s = Math.sin(angle);
      const rx = f.x * scale * 0.01 + gap * 0.84, rz = f.z * scale * 0.01 + gap * 0.84;
      const x = p.x - shade.position.x, z = p.z - shade.position.z;
      if (Math.hypot(x, z) > RADIUS + Math.max(rx, rz)) continue;
      for (const k of profile) {
        const u = x + c * rx * k.x - s * rz * k.z, v = z + s * rx * k.x + c * rz * k.z;
        const d = Math.sqrt(u * u + v * v);
        const clip = d > RADIUS ? RADIUS / d : 1;
        const alpha = density * k.opacity * (1 - THREE.MathUtils.smoothstep(d, 0.8, RADIUS));
        pos.setXYZ(count, u * clip, 0, v * clip);
        uv.setXY(count++, 0.25 + 0.5 * alpha, 0.5);
      }
    }
    shade.visible = count > 0;
    if (count) {
      geo.setDrawRange(0, faces.length * count / n);
      pos.needsUpdate = uv.needsUpdate = true;
    }
  });
  tl.call(() => { shade.visible = false; stop(); }, [], Math.max(...feet.map(f => f.end)) / 100);
}
