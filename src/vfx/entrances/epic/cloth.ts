import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../../types';
import { canvasTex, solidMat, type Draw } from '../../signatures/kit';

/**
 * Pinned upper edge, a free hem. Integrate the bend down each warp thread,
 * keeping every segment the same length even as a gust lifts it. A narrower
 * top edge gives a flared cloak. The clock comes from the prop timeline.
 */
export function drape(ctx: EntranceContext, tl: gsap.core.Timeline, at: number, end: number,
  width: number, height: number, draw: Draw, wind: number, neck: number) {
  const cols = 28, rows = 22;
  const geometry = new THREE.PlaneGeometry(width, height, cols, rows);
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  const map = canvasTex(ctx, draw, 384, Math.min(3, height / width));
  const mat = solidMat(ctx, '#F7F1EC', { rough: 0.94, metal: 0, emissive: '#FFFFFF', emissiveIntensity: 0.34 });
  mat.map = mat.emissiveMap = map;
  mat.transparent = false;
  mat.alphaTest = 0.5;
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.frustumCulled = false;
  const span = (end - at) / 100;
  const clock = { t: 0 };
  const motion = ctx.sm.rig.calm ? 0.18 : 1;
  const ds = height / rows;
  const update = () => {
    const time = clock.t * motion;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols - 0.5;
      const pleat = Math.sin(24 * u);
      let x = width * u * neck, y = 0, z = pleat * width * 0.022;
      pos.setXYZ(i, x, y, z);
      for (let j = 1; j <= rows; j++) {
        const v = j / rows;
        const ripple = Math.sin(7 * v - 10 * time + u * 3);
        const sway = wind * v * (0.53 + 0.38 * ripple);
        const spread = (1 - neck) * width * u / height;
        const dx = THREE.MathUtils.clamp(spread + sway, -0.91, 0.91);
        const angle = 0.17 * pleat + v * (0.51 * Math.sin(8 * v - 13 * time + u * 7) + 0.4 * wind);
        const length = ds * Math.sqrt(1 - dx * dx);
        x += ds * dx;
        y -= length * Math.cos(angle);
        z += length * Math.sin(angle);
        pos.setXYZ(j * (cols + 1) + i, x, y, z);
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  };
  update();
  tl.to(clock, { t: span, ease: 'none', duration: span, onUpdate: update }, at / 100);
  return mesh;
}
