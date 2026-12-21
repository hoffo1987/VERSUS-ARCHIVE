import * as THREE from 'three/webgpu';
import { spriteMat } from '../signatures/kit';
import type { EntranceContext } from '../types';
import { wireSteps, type Stroke } from './score';
import { palette } from './bake';

/**
 * A stroke is drawn in the room. One indexed strip, with a bright spine and soft penumbra
 * baked into the cross-section. The head and tail advance by distance, independent of FPS.
 * Same shader and sampling as the signature kit. The four small brushes live across draws.
 */
type Brush = Exclude<Stroke['style'], 'smoke'>;
const brushes = palette(brush);

export function* brushJobs() {
  for (const style of ['flame', 'blade', 'silk', 'wire'] as const) yield* brushes.prime(style);
}

function* brush(style: Brush) {
  const w = style === 'flame' ? 512 : 128, h = style === 'flame' ? 128 : 64;
  const rgba = new Uint8Array(w * h * 4);
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const curl = Math.sin(t * 15) * 0.19 + Math.sin(t * 37) * 0.09;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) * 2 / h - 1;
      const d = Math.abs(v);
      const edge = (1 - d) ** 2;
      let a: number;
      switch (style) {
        case 'wire':
          a = (d < 0.18 ? 0.92 : 0) + 0.32 * edge;
          break;
        case 'blade': {
          // A honed cutting edge with two secondary lines peeling away in its wake.
          const flare = Math.sin(t * Math.PI);
          const edgeA = Math.abs(v - (0.25 + 0.17 * flare));
          const edgeB = Math.abs(v - (0.79 - 0.31 * t));
          a = (v < 0 ? Math.exp(v * 9.5) : 0.85 * edge)
            + 0.52 * Math.exp(-edgeA * 28) + 0.35 * Math.exp(-edgeB * 38) * flare;
          break;
        }
        case 'silk':
          a = 0.82 * Math.exp(-d * 12) + 0.32 * edge + 0.32 * Math.exp(-Math.abs(v - curl - 0.28) * 22);
          break;
        case 'flame': {
          // A narrow hot core sheds tongues which curl back into the slipstream.
          // The two flanks break at different intervals, leaving little tongues
          // of negative space and fine, detached threads in the outer third.
          const off = v - 0.46 * curl;
          const r = Math.abs(off);
          const phase = t * (off < 0 ? 29 : 41) + r * 4.8 + 1.4 * Math.sin(14 * t - r * 5);
          const fold = Math.sin(phase) + 0.46 * Math.sin(phase * 2.61 + 9 * r);
          const body = 0.29 + fold * 0.146;
          const lick = Math.abs(r - body - 0.21 - 0.099 * Math.sin(phase * 0.64));
          const core = Math.exp(-r * 11);
          a = (1 - 0.86 * d ** 3) * (
            0.20 * edge + 0.91 * core + 0.59 * THREE.MathUtils.smoothstep(body - r, -0.035, 0.045)
            + Math.exp(-lick * 31) * Math.max(0, 0.35 + 0.23 * fold)
          );
          break;
        }
      }
      const i = (y * w + x) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
      rgba[i + 3] = 255 * Math.min(1, a);
    }
    if ((x + 1) % 8 === 0) yield;
  }
  const map = new THREE.DataTexture(rgba, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function vertices(s: Stroke): THREE.Vector3[] {
  const knots = s.path.map(([x, y, z = -32]) => new THREE.Vector3(x, y, z).multiplyScalar(0.01));
  if (s.style !== 'wire' && knots.length > 2) {
    return new THREE.CatmullRomCurve3(knots).getSpacedPoints(Math.max(80, knots.length * 8));
  }
  // Sample each straight section separately so we always hit the exact corner.
  const out = [knots[0]!];
  for (let i = 1; i < knots.length; i++) {
    const a = knots[i - 1]!, b = knots[i]!;
    const n = wireSteps(s.path[i - 1]!, s.path[i]!);
    for (let j = 1; j <= n; j++) out.push(a.clone().lerp(b, j / n));
  }
  return out;
}

export function paint(ctx: EntranceContext, tl: gsap.core.Timeline, s: Stroke, color: THREE.Color): void {
  // Reduced motion gets one continuous trace with no fork or re-illumination.
  if (ctx.sm.rig.calm && s.electric && s.electric !== 'leader') return;
  const points = vertices(s);
  const n = points.length - 1;
  const at = s.at / 100, span = s.span / 100;
  // Condensation needs a soft leading edge. Lay puffs into the air along the spline,
  // letting the particle simulator advect each one after the tip has passed.
  if (s.style === 'smoke') {
    const steps = ctx.sm.rig.calm ? 7 : 15;
    for (let i = 0; i <= steps; i++) {
      const p = points[Math.round(n * i / steps)]!.clone().add(ctx.rest.position);
      const w = s.width / 100;
      tl.call(() => ctx.fx.burst({
        at: p, count: 3, spread: w * 0.22, size: [w * 0.56, w], endScale: 1.65,
        velocity: { dir: [0, 1, 0], speed: [0.05, 0.37], cone: 0.75 },
        color, shape: 'smoke', blend: 'alpha', intensity: 0.31, life: [0.35, 0.68], spin: [-2, 2],
      }), [], at + span * i / steps);
    }
    return;
  }
  const pos = [], uv = [], indices = [];
  const normal = new THREE.Vector3(), tangent = new THREE.Vector3();
  // Choose the normal in the near-frontal view. Depth changes take the stroke in front of,
  // then behind the glass. A turn in depth mustn't accidentally twist the strip inside out.
  const eye = new THREE.Vector3(0, 0.27, 1).normalize();
  const previous = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const p = points[i]!, t = i / n;
    tangent.subVectors(points[Math.min(n, i + 1)]!, points[Math.max(0, i - 1)]!);
    normal.crossVectors(eye, tangent).normalize();
    if (normal.dot(previous) < 0) normal.negate();
    previous.copy(normal);
    const taper = s.style === 'wire' ? 1 : Math.sin(t * Math.PI) ** (s.style === 'blade' ? 0.56 : 0.4);
    normal.multiplyScalar(s.width * (s.style === 'flame' ? 0.009 : s.style === 'blade' ? 0.0069 : 0.005) * taper);
    for (const sign of [-1, 1]) {
      pos.push(p.x + sign * normal.x, p.y + sign * normal.y, p.z + sign * normal.z);
      uv.push(t, sign > 0 ? 1 : 0);
    }
    const j = i * 2;
    if (i < n) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.setDrawRange(0, 0);
  const mat = spriteMat(ctx, brushes.get(s.style), {
    color: color.clone().multiplyScalar(s.style === 'blade' ? 3.2 : 2.45),
  });
  mat.forceSinglePass = true;
  const mesh = ctx.fx.add(new THREE.Mesh(geo, mat));
  mesh.position.copy(ctx.rest.position);
  mesh.visible = false;
  mesh.renderOrder = 16;
  const time = { head: 0, tail: 0 };
  const trim = () => {
    const start = Math.floor(time.tail * n);
    const count = Math.max(0, Math.ceil(time.head * n) - start);
    mesh.visible = count > 0;
    geo.setDrawRange(start * 6, count * 6);
  };
  const fade = s.style === 'wire' ? 0.26 : s.style === 'blade' ? 0.29 : 0.22;
  const chase = s.style === 'wire' ? 1.12 : s.style === 'blade' ? 0.86 : 0.54;
  tl.to(time, { head: 1, ease: 'none', duration: span, onUpdate: trim }, at);
  tl.to(time, { tail: 1, ease: 'power1.in', duration: span * (1 - chase) + fade, onUpdate: trim }, at + span * chase);
  tl.to(mat, { opacity: 0, ease: 'power1.in', duration: fade }, at + span);
  tl.set(mesh, { visible: false }, at + span + fade);
}
