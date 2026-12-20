import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, exp, float, length, mix, modelWorldMatrixInverse, positionLocal,
  sin, smoothstep, texture, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import { mulberry32 } from '../../../game/pool';
import type { FxScope } from '../../VFXManager';
import { corneaMap, irisMap, planetMap } from './atlas';
import { trackExpression } from './poseHistory';

const { lerp } = THREE.MathUtils;
type F = THREE.Node<'float'>;

// Locate a point on the eyelid in each expression from the same
// triangle and barycentric coordinates on the neutral face.
function sockets(skull: THREE.SphereGeometry) {
  const pitch = skull.parameters.widthSegments + 1;
  const st = skull.attributes.uv;
  const point = new THREE.Vector3();
  const maps = [skull.attributes.position, ...skull.morphAttributes.position!];
  const positions: number[][] = maps.map(() => []);
  const index: number[] = [], coord: number[] = [], edge: number[] = [];
  const random = mulberry32(9331);
  const q = new THREE.Vector3();

  function write(x: number, y: number, cap: number, blinkY: number, dx = 0, dy = 0, dz = 0) {
    const row = Math.floor(Math.acos((489.5 - y) / 654.5) * skull.parameters.heightSegments / Math.PI);
    const top = row * pitch;
    let a = top + 23;
    const u = x / 1254, v = 1 - y / 1254;
    while (a < top + 61 && st.getX(a + 1) < u) a++;
    const b = a + pitch;
    const h = (st.getY(a) - v) / (st.getY(a) - st.getY(b));
    const k = lerp(st.getX(a), st.getX(b + 1), h);
    const right = u > k;
    const w = right ? (u - k) / (st.getX(a + 1) - st.getX(a)) : (k - u) / (st.getX(b + 1) - st.getX(b));
    const i = right ? a + 1 : b, wa = right ? 1 - h - w : 1 - h, wb = right ? h : h - w;
    for (let m = 0; m < maps.length; m++) {
      const map = maps[m];
      point.fromBufferAttribute(map, i).multiplyScalar(w)
        .addScaledVector(q.fromBufferAttribute(map, a), wa)
        .addScaledVector(q.fromBufferAttribute(map, b + 1), wb);
      // The upper lid sweeps down over the dome. Tuck both surfaces
      // beneath the closed lid so no bright seam survives a blink.
      const close = m === 5;
      positions[m].push(point.x + dx, point.y + dy - (close ? blinkY : 0), point.z + dz + (close ? -0.0031 : cap));
    }
  }

  function corner(side: number, s: number, t: number, stroke: number, dx = 0, dy = 0, dz = 0) {
    const span = Math.max(0, 1 - s * s);
    const gap = span ** 0.764;
    const centre = 636.5 + 178.5 * side;
    const x = centre + side * (70 * s - 2);
    const y0 = 476 - s * 9.2 - (15.8 + 1.9 * s) * gap;
    const y1 = 476 - s * 9.2 + (18.9 + 3.27 * s) * gap;
    const y = lerp(y0, y1, t);
    const dome = 0.00029 + span * (0.00189 - 0.00111 * (2 * t - 1) ** 2);
    const blink = (0.59 - t) * (y1 - y0) * 0.00019;
    coord.push(x - centre, y - 473.8);
    edge.push(s, t, stroke, side);
    write(x, y, dome, blink, dx, dy, dz);
  }
  for (const side of [-1, 1]) {
    const n = 64, m = 20;
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
      const k = coord.length / 2;
      corner(side, (i / n * 2 - 1) * 0.9998, j / m, 0);
      if (j && i) index.push(k, k - 1, k - 1 - n, k - 1, k - 2 - n, k - 1 - n);
    }
    // Individual lashes with an outward curl, shorter on the lower lid.
    for (const lower of [false, true]) {
      const count = lower ? 42 : 71;
      for (let i = 0; i < count; i++) {
        const s = -0.83 + 1.77 * (i + random()) / count;
        const l = (lower ? 0.0026 : 0.0048) * (0.59 + random() * 0.56) * (1 - 0.44 * s * s);
        const sweep = side * (s * 0.44 + 0.23 + (random() - 0.5) * 0.23);
        const twist = (lower ? -1 : 1) * (0.73 + 0.28 * random());
        for (let j = 0; j <= 4; j++) {
          const t = j / 4, k = coord.length / 2;
          const radius = 0.000093 * (1 - 0.98 * t);
          for (const sign of [-1, 1]) {
            corner(side, s, lower ? 1 : 0, 1, t * l * sweep + sign * radius,
              l * twist * (0.26 * t + 0.47 * t * t), t * l * (1.11 - t * 0.39));
          }
          if (j) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions[0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(coord, 2));
  geo.setAttribute('margin', new THREE.Float32BufferAttribute(edge, 4));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.morphAttributes.position = positions.slice(1).map(ar => new THREE.Float32BufferAttribute(ar, 3));
  return geo;
}

/** A pair of convex corneal windows seated on the moving sockets.
 * Reflect the same horizon and sunlight as the macro lens. */
export function addEyes(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, glance: THREE.Node<'vec2'>,
  blink: F, power: F, stress: F, time: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: true, alphaTest: 0.031, forceSinglePass: true,
  }));
  const detail = attribute('margin', 'vec4'), along = detail.x, down = detail.y;
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const view = eye.sub(positionLocal).normalize();
  const p = uv();
  const cornea = vec2(p.x, p.y.negate());
  const iris = cornea.sub(glance.mul(vec2(1, -1))).add(view.xy.mul(4.1)).add(vec2(detail.w.mul(1.7), 0));
  const d = length(iris).max(0.001), r = d.div(32.4);
  const pupil = power.mul(-0.141).add(0.347).add(stress.mul(0.037));
  const radius = r.sub(pupil).div(pupil.oneMinus()).mul(0.72).add(0.28);
  const axis = iris.div(d);
  const scan = texture(corneaMap, axis.mul(radius.mul(0.495).clamp(0, 0.493)).add(0.5)).rgb;
  const disc = scan.mul(vec3(0.81, 0.869, 0.979)).mul(smoothstep(pupil.sub(0.018), pupil.add(0.036), r));
  // The blood vessels continue beneath the moving limbus.
  const whiteUV = vec2(abs(cornea.x).mul(-3).sub(170).add(888), cornea.y.mul(3.21).add(463)).div(vec2(1774, 887));
  const sclera = mix(vec3(0.189, 0.144, 0.112), texture(irisMap, whiteUV).rgb, float(0.239));
  const rim = smoothstep(0.938, 1.045, r);
  const blood = smoothstep(-0.58, -0.981, along);
  const base = mix(disc, mix(sclera, vec3(0.276, 0.084, 0.063), blood), rim);
  const lightFromAbove = smoothstep(0.021, 0.894, down).mul(0.298).add(0.12);
  const corners = smoothstep(1, 0.184, abs(along)).mul(0.87).add(0.13);
  const underLid = smoothstep(1, 0.79, down).mul(0.41).add(0.59);
  const shadow = lightFromAbove.mul(corners).mul(underLid).mul(stress.mul(-0.13).add(1));
  // Convex wet surface above the iris. The eye turns a fraction faster
  // than the head, so the two moving glints pass the pupil independently.
  const n = vec3(cornea.mul(0.0158).add(iris.mul(0.0032)), 1).normalize();
  const reflected = n.mul(dot(n, view).mul(2)).sub(view);
  const sky = reflected.xy;
  const horizon = sky.y.add(sky.x.mul(sky.x).mul(0.21)).sub(0.284).add(sky.x.mul(0.082));
  const atmosphere = texture(planetMap, vec2(sky.x.mul(0.091).add(time.mul(0.004)).add(0.28),
    abs(horizon).add(0.017).sqrt().mul(0.161).add(0.642)));
  const line = exp(abs(horizon).mul(-21)).mul(0.101);
  const arc = exp(length(vec2(sky.x.add(0.21), horizon)).mul(-15.9));
  const sun = vec3(1.62, 1.23, 0.69).mul(arc.mul(1.731).add(line));
  const light = vec3(0.078, 0.093, 0.113).mul(atmosphere.g.add(0.24)).mul(smoothstep(0, 0.39, horizon));
  const drop = smoothstep(0.877, 0.953, down).mul(smoothstep(1, 0.964, down))
    .mul(sin(p.x.mul(0.33)).mul(0.071).add(0.123));
  const wet = sun.add(light).mul(exp(r.mul(r).mul(-0.96))).mul(stress.mul(-0.47).add(1)).add(vec3(0.82, 0.64, 0.441).mul(drop));
  // Light comes through the fibres of the iris before it reaches the
  // whites. Leave a readable pupil even at the crest of the pulse.
  const hot = smoothstep(0.64, 1, power);
  const striae = dot(scan, vec3(0.22, 0.67, 0.11));
  const opening = smoothstep(pupil.mul(0.73), pupil.add(0.064), r);
  const ring = exp(abs(r.sub(pupil).sub(0.16)).mul(-3.276));
  const rays = striae.mul(3.21).add(0.329).mul(opening.mul(0.94).add(0.06));
  const radiance = rays.mul(0.944).add(ring.mul(2.121)).mul(rim.oneMinus());
  const through = mix(vec3(1.0, 0.472, 0.204), vec3(1.0, 0.786, 0.578), hot);
  const irisLight = through.mul(radiance.mul(1.29).add(exp(r.mul(-1.27)).mul(0.211)));
  const marble = sclera.mul(vec3(5.1, 3.424, 2.691)).mul(corners).mul(rim);
  const thread = exp(abs(down.sub(0.87)).mul(-43)).mul(corners).mul(1.13);
  const liquid = vec3(1.0, 0.74, 0.373).mul(thread);
  const ignition = irisLight.add(marble).add(liquid).mul(power).mul(underLid);
  const lit = base.mul(shadow).add(wet).add(ignition).mul(blink.mul(-0.67).add(1));
  const shadowLine = smoothstep(0, 0.084, down).mul(smoothstep(1, 0.937, down));
  const lash = vec3(0.012, 0.006, 0.003).add(vec3(0.235, 0.106, 0.037).mul(power).mul(corners));
  mat.colorNode = mix(lash, lit, shadowLine.mul(detail.z.oneMinus()));
  const seal = smoothstep(0.003, 0.112, down).mul(smoothstep(1, 0.863, down))
    .mul(smoothstep(0.985, 0.7, abs(along)));
  mat.opacityNode = mix(seal, 0.37, detail.z).mul(smoothstep(0.77, 0.12, blink));
  renews(mat, blink.add(power).add(0.4).min(1));
  const eyes = new THREE.Mesh(sockets(head.geometry), mat);
  eyes.morphTargetInfluences = head.morphTargetInfluences;
  trackExpression(fx, eyes, mat);
  eyes.frustumCulled = false;
  head.add(eyes);
  return eyes;
}
