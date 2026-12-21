import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, dot, exp, float, fract, fwidth, mix, modelScale, normalWorld, positionLocal, positionPrevious,
  positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { fbm, n2 } from '../../../engine/noise';
import { DEVICE } from '../../../engine/device';
import { twill, velvet } from './atlas';
import { armContacts, cut, FLARE, LENGTH, span, type Limb, type SleeveContact } from './drape';
import type { Reflect } from './puddles';
import type { Motion } from './motion';
import { counterKey, SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

/**
 * The depth/normal pass uses a front-facing override material. Supply
 * both windings so the inside of a fold covers the same fragments in
 * that pass and in the colour pass. Share the heavy simulation buffers.
 */
function lining(mesh: THREE.Mesh<THREE.PlaneGeometry>) {
  const pattern = mesh.geometry;
  const inner = new THREE.BufferGeometry();
  const triangles = pattern.index!.clone();
  for (let k = 0; k < triangles.count; k += 3) {
    const b = triangles.array[k + 1];
    triangles.array[k + 1] = triangles.array[k + 2];
    triangles.array[k + 2] = b;
  }
  inner.setIndex(triangles);
  for (const name of ['position', 'uv', 'lastDrape']) inner.setAttribute(name, pattern.attributes[name]);
  const normal = pattern.attributes.normal as THREE.BufferAttribute;
  const fold = pattern.attributes.fold as THREE.BufferAttribute;
  const inward = normal.clone(), valley = fold.clone();
  inner.setAttribute('normal', inward);
  inner.setAttribute('fold', valley);
  const reverse = new THREE.Mesh(inner, mesh.material);
  reverse.frustumCulled = mesh.frustumCulled;
  mesh.add(reverse);
  return () => {
    for (let i = 0; i < normal.array.length; i++) inward.array[i] = -normal.array[i];
    for (let i = 0; i < fold.array.length; i += 2) {
      valley.array[i] = -fold.array[i];
      valley.array[i + 1] = fold.array[i + 1];
    }
    inward.needsUpdate = valley.needsUpdate = true;
  };
}

const W = DEVICE.handheld ? 24 : 32, H = DEVICE.handheld ? 20 : 26;
const ROW = (W + 1) * 3;

function cloth(fx: FxScope, sun: THREE.Node<'vec3'>) {
  const heat = uniform(0), light = uniform(0), reverse = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  // The temporal pass needs last frame's drape as well as the actor's old transform.
  const build = Fn as unknown as (fn: (b: { needsPreviousData(): boolean }) =>
    THREE.Node<'vec3'>) => () => THREE.Node<'vec3'>;
  mat.positionNode = build((builder) => {
    if (builder.needsPreviousData()) positionPrevious.assign(attribute('lastDrape', 'vec3'));
    return positionLocal;
  })();

  const u = uv().x, v = uv().y.oneMinus();
  // The shoulder facing uses negative warp coordinates. Continue the
  // braid through the join while keeping the cut width at the pins.
  const lateral = u.min(u.oneMinus()).mul(v.max(0).mul(FLARE).add(0.55));
  const hem = v.oneMinus().mul(LENGTH);
  const dist = lateral.min(hem);
  const aa = fwidth(dist).mul(0.65).max(0.0007);
  const selvedge = smoothstep(aa.negate().add(0.021), aa.add(0.021), dist).oneMinus();
  const bar = smoothstep(0, aa.add(0.003), abs(dist.sub(0.028))).oneMinus();
  const band = selvedge.mul(0.94).add(bar.mul(0.82));
  const stitch = smoothstep(0, aa.add(0.003), abs(dist.sub(0.034))).oneMinus()
    .mul(smoothstep(-0.2, 0.38, sin(u.add(v.mul(0.68)).mul(1318))));
  const nap = fbm(uv().mul(vec2(73, 91))).mul(0.27).add(0.92);
  const fibre = n2(uv().mul(vec2(580, 112))).mul(0.31).add(n2(uv().mul(vec2(108, 618))).mul(0.18));
  const twine = texture(twill, vec2(u.mul(7.6), v.mul(3.21))).r;
  // Two cuts of the same cloth. Reverse the nap in alternate repeats to
  // keep the jacquard continuous. Let the chevrons turn around the hem.
  const roll = abs(fract(u.mul(2.46)).sub(0.5)).mul(1.678).add(0.145);
  const jacquard = texture(velvet, vec2(roll, v.mul(3.41))).bias(float(-0.541)).rgb;
  const along = mix(v.mul(8.13), u.mul(23.86), smoothstep(-0.001, 0.001, lateral.sub(hem)));
  const filigree = texture(velvet, vec2(dist.mul(5.18).clamp(0, 0.112), along)).rgb;
  const pile = jacquard.b.mul(27.5).clamp(0.22, 1.94);
  const grain = nap.add(fibre).mul(twine.mul(0.63).add(0.769));
  const fold = attribute('fold', 'vec2');
  const direct = fold.y.mul(0.72).add(0.28);
  const trapped = fold.x.clamp(0, 1);
  const occlusion = trapped.mul(-0.53).add(1).mul(direct.mul(0.397).add(0.603)).mul(smoothstep(0, 0.44, v).mul(0.33).add(0.67));
  // Fine diagonal creases fan out from the pleats. Measure their slope
  // on the moving surface in metres, so they follow the stretched warp.
  const tuck = smoothstep(0.01, 0.076, v).mul(smoothstep(0.11, 0.81, v).oneMinus());
  const warp = n2(vec2(u.mul(13), v.mul(7))).mul(0.23);
  const slant = u.sub(0.456).mul(v).mul(8.7).add(warp);
  const gathered = n2(vec2(u.mul(44).add(slant), v.mul(7.46))).mul(tuck).mul(2.74);
  const pulled = n2(vec2(u.mul(8.1), v.mul(33).add(slant.mul(3.2)))).mul(2.13);
  const h = gathered.add(pulled).mul(0.001).add(fibre.mul(0.000317).mul(0.77))
    .mul(smoothstep(0.017, 0.053, dist));
  const px = positionWorld.dFdx().div(modelScale.y), py = positionWorld.dFdy().div(modelScale.y);
  const tx = py.cross(normalWorld), ty = normalWorld.cross(px);
  const det = dot(px, tx);
  const slope = tx.mul(h.dFdx()).add(ty.mul(h.dFdy())).mul(det.sign()).div(det.abs().max(0.00000069));
  const bend = slope.div(dot(slope, slope).mul(4.35).add(1).sqrt());
  const n = DEVICE.handheld ? normalWorld : normalWorld.sub(bend).normalize();
  const fresnel = abs(dot(n, cameraPosition.sub(positionWorld).normalize())).oneMinus().clamp(0, 1);
  const sky = dot(n, vec3(-0.49, 0.73, 0.47)).max(0);
  const silk = abs(dot(n, vec3(0.69, 0.69, -0.21))).min(1).pow(6);
  const sunset = dot(n, vec3(0.39, 0.74, -0.54)).max(0);
  const reflected = sky.pow(2).add(silk.mul(0.67)).add(fresnel.pow(3).mul(0.39)).mul(direct.mul(0.76).add(0.24));
  const soft = vec3(0.028, 0.041, 0.064).mul(jacquard.b.mul(19).add(0.52));
  const wool = vec3(0.005, 0.009, 0.017).add(jacquard.mul(vec3(1.89, 1.87, 1.26))).add(soft.mul(reflected).mul(1.93));
  const copper = vec3(0.68, 0.383, 0.197).mul(fresnel.pow(5)).mul(silk.mul(0.62).add(0.117))
    .mul(pile).mul(heat.add(light).mul(0.624).add(0.24));
  // Warm light comes through the thinner cloth by the selvedge. Use the
  // normal on either face so that a rolled hem can catch it from underneath.
  const facingSun = abs(dot(n, vec3(0.18, 0.41, -0.89)));
  const thread = grain.mul(grain);
  const sunEdge = exp(dist.mul(-9.7)).mul(light).mul(v.max(0).pow(3));
  const through = facingSun.pow(2).mul(exp(dist.mul(-15))).mul(thread).mul(heat.add(0.47))
    .add(sunEdge.mul(facingSun.pow(3)).mul(thread).mul(3.52));
  const rim = fresnel.pow(3).mul(sunset.mul(0.82).add(0.073)).mul(heat.add(0.44));
  const backlight = abs(dot(n, sun)).min(1);
  const scatter = backlight.pow(3).mul(fresnel.pow(2)).mul(light).mul(0.83);
  const glint = mix(sunset, backlight, light).pow(9).mul(pile).mul(1.74);
  const gold = filigree.mul(vec3(1.64, 1.54, 1.37)).add(vec3(0.076, 0.034, 0.013));
  const braid = mix(vec3(0.432, 0.232, 0.079), gold, selvedge).mul(band.add(stitch.mul(0.72)))
    .mul(sky.mul(0.47).add(sunset).add(0.415).add(glint)).mul(heat.add(0.79));
  const sheen = fresnel.pow(4).mul(pile).mul(light);
  const crest = vec3(0.74, 0.445, 0.239).mul(sheen).mul(normalWorld.y.abs().mul(0.41).add(0.235));
  const blueHalo = vec3(0.082, 0.154, 0.314).mul(reverse).mul(0.934).mul(pile.mul(0.746).add(0.541))
    .mul(sky.pow(2).add(fresnel.pow(4).mul(0.426)).add(0.094));
  const spark = vec3(1.06, 0.685, 0.342).mul(reverse).mul(4.217).mul(backlight.pow(2)).mul(fresnel.pow(3)).mul(pile);
  const key = copper.add(blueHalo).add(spark).add(crest).add(vec3(1, 0.632, 0.366).mul(rim.add(scatter)).mul(pile.mul(0.28).add(0.721)))
    .add(vec3(0.27, 0.104, 0.035).mul(through)).add(braid);
  // The underside picks up the blue roofs as the train turns over.
  // Keep the sun broken across the nap, strongest on a grazing crease.
  const wind = smoothstep(0.21, 0.694, heat.mul(light));
  const streak = abs(dot(n, vec3(-0.334, 0.846, 0.406))).min(1);
  const gleam = abs(dot(n, vec3(0.582, 0.763, 0.28))).min(1);
  const air = vec3(0.184, 0.232, 0.328).mul(streak.pow(9).mul(pile).mul(0.706))
    .add(vec3(0.544, 0.391, 0.249).mul(gleam.pow(23)).mul(thread).mul(0.644))
    .mul(fresnel.mul(0.537).add(0.481)).mul(wind).mul(direct);
  const brushed = mix(vec3(1), vec3(0.914, 0.894, 0.819), wind);
  // Wool absorbs most of the golden backlight. Clouds light the
  // broad side of each pleat, including the side facing the pavement.
  const anvil = vec3(0.039, 0.045, 0.067).mul(pile.mul(0.32).add(0.612))
    .mul(streak.pow(3).mul(0.481).add(sky.mul(0.77)).add(fresnel.mul(0.25)).add(0.77));
  const napLight = vec3(0.108, 0.134, 0.186).mul(fresnel.pow(3)).mul(jacquard.b.mul(17).add(0.53));
  const clouds = vec3(0.059, 0.052, 0.071).mul(streak.pow(2).mul(0.409).add(0.624)).mul(0.604);
  const body = mix(wool.mul(brushed), wool.mul(vec3(0.528, 0.43, 0.337))
    .add(anvil.mul(1.34)).add(napLight).add(clouds), reverse);
  const diff = mix(key, key.sub(braid).mul(vec3(0.497, 0.453, 0.318))
    .add(braid.mul(0.813)), reverse);
  // Fine, slightly irregular warp and weft, fixed to the garment.
  // Fade each axis according to its own projected frequency.
  const density = vec2(540, 440);
  const cords = uv().mul(density).add(vec2(fibre.mul(0.36), nap.mul(0.62)));
  const coverage = smoothstep(vec2(0.26), vec2(0.626), fwidth(uv()).mul(density)).oneMinus();
  const pattern = sin(cords.mul(6.283)).mul(coverage);
  const knot = n2(uv().mul(vec2(895, 653)));
  const boucle = pattern.x.mul(0.256).add(pattern.y.mul(0.237))
    .add(pattern.x.mul(pattern.y).mul(0.429)).add(knot.mul(0.76));
  const bead = smoothstep(0.33, 0.567, knot.add(fibre.mul(0.68))).pow(2).mul(0.729);
  const drops = vec3(1.3, 1.01, 0.743).mul(bead).mul(fresnel.add(0.322)).mul(light)
    .mul(backlight.pow(2).add(0.24)).mul(direct).mul(0.97);
  const weave = DEVICE.handheld ? grain : grain.mul(boucle.mul(0.947).max(-0.75).add(1));
  const fabric = body.add(air).add(diff.mul(direct)).mul(weave);
  mat.colorNode = (DEVICE.handheld ? fabric : fabric.add(drops)).mul(occlusion).mul(light.mul(0.47).add(1));
  return { mat, heat, light, reverse };
}

/**
 * Project the moving pleats into the light's frame. Each surface sample
 * covers four texels with a sloping depth footprint, so neighbouring crests
 * can shadow the lining without a second scene pass. Units are metres.
 */
function drapeLight(count: number) {
  const size = DEVICE.handheld ? 64 : 88;
  const density = (size - 3) / 4.1;
  const depth = new Float32Array(size * size);
  const projected = new Float32Array(3 * count);
  const sun = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const smooth = THREE.MathUtils.smoothstep;
  function covered(k: number, z: number) {
    return smooth(depth[k] - z, 0.029, 0.147);
  }
  return (parent: THREE.Group, p: THREE.BufferAttribute['array'], folds: THREE.BufferAttribute, back: boolean, t: number) => {
    if (back) counterKey(t, sun);
    else sun.set(0.41, 0.74, -0.54);
    sun.normalize().applyQuaternion(rotation.copy(parent.quaternion).invert());
    right.set(sun.z, 0, -sun.x).normalize();
    up.crossVectors(sun, right);
    depth.fill(-4);
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k], y = p[k + 1] + 0.19, z = p[k + 2] + 0.11;
      const s = (right.x * x + right.z * z) * density + size * 0.5;
      const t = (up.x * x + up.y * y + up.z * z) * density + size * 0.5;
      const d = sun.x * x + sun.y * y + sun.z * z;
      projected[k] = s; projected[k + 1] = t; projected[k + 2] = d;
      const a = Math.floor(s), b = Math.floor(t), j = a + b * size;
      const mixX = (2 * (s - a) - 1) * 0.041, mixY = (2 * (t - b) - 1) * 0.041;
      const base = d - 0.041 - (mixX + mixY) * 0.5;
      depth[j] = Math.max(depth[j], base);
      depth[j + 1] = Math.max(depth[j + 1], base + mixX);
      depth[j + size] = Math.max(depth[j + size], base + mixY);
      depth[j + size + 1] = Math.max(depth[j + size + 1], base + mixX + mixY);
    }
    for (let k = 0; k < p.length; k += 3) {
      const s = projected[k], t = projected[k + 1], d = projected[k + 2];
      const a = Math.floor(s), b = Math.floor(t), j = a + b * size;
      const u = s - a, v = t - b;
      const top = covered(j, d) * (1 - u) + covered(j + 1, d) * u;
      const bottom = covered(j + size, d) * (1 - u) + covered(j + size + 1, d) * u;
      let visibility = 1 - top * (1 - v) - bottom * v;
      // In the reverse angle the actor casts his own shadow on the train.
      if (back && p[k + 2] < 0 && sun.z > 0.02) {
        const shift = -p[k + 2] / sun.z;
        const x = p[k] + shift * sun.x, y = p[k + 1] + shift * sun.y;
        const head = smooth(x * x + (y - 0.45) ** 2, 0.003, 0.038);
        const torso = smooth(Math.abs(x), 0.124, 0.263) + smooth(y, 0.262, 0.391);
        visibility *= 0.15 + 0.85 * Math.min(head, torso);
      }
      folds.setY(k / 3, visibility);
    }
  };
}

// The pale sky above the wet avenue lights the back between billows.
// Splat the actual folded cloth onto a receiver tangent to the scapulae.
// Close pleats cast a small dark footprint, distant ones a soft penumbra.
// Only the reverse shot sees this side of the costume.
function occludeBack(p: THREE.BufferAttribute['array'], map: THREE.DataTexture) {
  const { width, height, data } = map.image;
  const pixels = data as Uint8Array;
  pixels.fill(0);
  for (let k = 0; k < p.length; k += 3) {
    const gap = Math.max(0, -p[k + 2] - 0.092);
    if (gap > 0.77) continue;
    const x = (p[k] + 0.5 + gap * 0.16) * width;
    const y = (p[k + 1] + 0.218 - gap * 0.506) * width;
    const radius = (0.046 + 0.14 * gap) * width;
    if (x + radius < 0 || x - radius > width || y + radius < 0 || y - radius > height) continue;
    const inv = 1 / (radius * radius);
    const opacity = 253 * (1 - THREE.MathUtils.smoothstep(gap, 0.028, 0.77));
    const x0 = Math.max(0, Math.floor(x - radius)), x1 = Math.min(width, Math.ceil(x + radius));
    const y0 = Math.max(0, Math.floor(y - radius)), y1 = Math.min(height, Math.ceil(y + radius));
    for (let j = y0; j < y1; j++) {
      const row = 1 - (j + 0.5 - y) ** 2 * inv;
      for (let i = x0; i < x1; i++) {
        const f = row - (i + 0.5 - x) ** 2 * inv;
        if (f <= 0) continue;
        const index = i + j * width;
        pixels[index] = Math.max(pixels[index], f * f * opacity);
      }
    }
  }
}

// The stationary row of the train is sewn under the facing. Continue
// its exact pleats up and over the shoulder, then turn the cloth back
// underneath. Reuse the same vertices at each gathering point.
function facing(parent: THREE.Group, mat: THREE.Material, pins: ArrayLike<number>) {
  const N = 2 * W, steps = 30;
  const band = new THREE.PlaneGeometry(1, 1, N, steps * 2);
  const { position, uv } = band.attributes;
  const bend = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  const { lerp } = THREE.MathUtils;
  for (let j = 0; j <= steps * 2; j++) {
    const t = 1 - Math.abs(1 - j / steps), side = j > steps ? -1 : 1;
    const curve = Math.sin(t * Math.PI);
    const rise = curve * (0.635 + 0.73 * t);
    for (let i = 0; i <= N; i++) {
      const k = j * (N + 1) + i, a = i * 3, u = i / W - 1;
      const arc = u * u;
      // Turn the selvedge through half a circle at each outer edge.
      // Both layers meet on the roll and disappear inside the shoulder.
      const turn = Math.max(0, 1 - (1 - Math.abs(u)) / 0.16) ** 1.55 * Math.PI / 2;
      const layer = side * Math.cos(turn);
      const lip = Math.sign(u) * Math.sin(turn) * 0.005 * curve;
      const x = lerp((0.189 - 0.015 * arc) * u, pins[a], t)
        + 0.0086 * u * curve - 0.01 * u * arc * rise + lip;
      const crest = Math.cos(12.37 * u) * curve;
      const crown = 0.00354 * crest + (0.01 + arc * 0.0113) * curve;
      const y = lerp(0.349 - 0.02 * arc, pins[a + 1], t) + layer * crown + 0.011 * arc * rise;
      const z = lerp(-0.056 + 0.037 * arc, pins[a + 2], t) + 0.011 * layer * curve - crest * 0.003 + 0.007 * arc * rise;
      position.setXYZ(k, x, y, z);
      uv.setXY(k, i / N, 1 + (1 - t) * 0.068);
      bend.setXY(k, 0.179 * crest, lerp(0.126, 0.584 + 0.227 * crest, 0.5 + 0.5 * layer));
    }
  }
  band.setAttribute('fold', bend);
  band.setAttribute('lastDrape', position);
  band.computeVertexNormals();
  const mesh = new THREE.Mesh(band, mat);
  lining(mesh)();
  parent.add(mesh);
}

// A rolled cord follows the two selvedges and the hem. Reuse the
// fabric shader and last-frame positions so it holds up in profile.
function piping(train: THREE.Mesh<THREE.PlaneGeometry>) {
  const panel = train.geometry;
  const { widthSegments: w, heightSegments: h } = panel.parameters;
  const path = new Uint16Array(h * 2 + w + 1);
  for (let i = 0; i <= h; i++) {
    path[i] = i * (w + 1);
    path[path.length - 1 - i] = i * (w + 1) + w;
  }
  for (let i = 1; i < w; i++) path[h + i] = h * (w + 1) + i;

  const steps = 8, count = path.length * steps;
  const edge = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const old = pos.clone(), normal = pos.clone();
  const fold = new THREE.BufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const indices: number[] = [];
  const c: number[] = [], s: number[] = [];
  for (let j = 0; j < steps; j++) {
    c.push(Math.cos(j * 2 * Math.PI / steps));
    s.push(Math.sin(j * 2 * Math.PI / steps));
  }
  for (let i = 0; i < path.length; i++) {
    const k = path[i];
    const x = panel.attributes.uv.getX(k), y = panel.attributes.uv.getY(k);
    for (let j = 0; j < steps; j++) {
      const a = i * steps + j, b = i * steps + (j + 1) % steps;
      const lip = 0.00257 - s[j] * 0.00183;
      const shift = lip / span(1 - y);
      uv.setXY(a, x === 0 ? shift : x === 1 ? 1 - shift : x, y === 0 ? lip / LENGTH : y);
      if (i + 1 < path.length) indices.push(a, b, a + steps, b, b + steps, a + steps);
    }
  }
  edge.setAttribute('position', pos);
  edge.setAttribute('normal', normal);
  edge.setAttribute('lastDrape', old);
  edge.setAttribute('uv', uv);
  edge.setAttribute('fold', fold);
  edge.setIndex(indices);
  const mesh = new THREE.Mesh(edge, train.material);
  mesh.frustumCulled = false;
  train.add(mesh);
  const along = new THREE.Vector3(), cross = new THREE.Vector3(), out = new THREE.Vector3();
  const p = panel.attributes.position, n = panel.attributes.normal;
  return (reset: boolean) => {
    old.array.set(pos.array);
    for (let i = 0; i < path.length; i++) {
      const k = path[i];
      along.fromBufferAttribute(p, path[Math.min(i + 1, path.length - 1)])
        .sub(out.fromBufferAttribute(p, path[Math.max(0, i - 1)])).normalize();
      out.crossVectors(along, cross.fromBufferAttribute(n, k)).normalize();
      cross.crossVectors(out, along);
      const visibility = panel.attributes.fold.getY(k);
      const radius = 0.00185 * Math.min(i, path.length - 1 - i, 1);
      for (let j = 0; j < steps; j++) {
        const a = i * steps + j;
        const x = cross.x * c[j] + out.x * s[j];
        const y = cross.y * c[j] + out.y * s[j];
        const z = cross.z * c[j] + out.z * s[j];
        pos.setXYZ(a, p.getX(k) + x * radius, p.getY(k) + y * radius, p.getZ(k) + z * radius);
        normal.setXYZ(a, x, y, z);
        fold.setXY(a, 0.19, visibility * 0.84);
      }
    }
    if (reset) old.array.set(pos.array);
    pos.needsUpdate = normal.needsUpdate = fold.needsUpdate = old.needsUpdate = true;
  };
}

// Smooth the silhouette only after contact and tension are settled.
// The first row is shared with the facing and must stay on the seam.
const DETAIL = DEVICE.handheld ? 1 : 2;
function finishPleats(p: THREE.BufferAttribute['array'], out: THREE.BufferAttribute['array']) {
  const pitch = (2 * W + 1) * 3, high = (4 * W + 1) * 3;
  for (let j = 0; j <= 2 * H; j++) {
    const lowRow = j * pitch, row = 2 * j * high;
    const cubic = 0.0625 * THREE.MathUtils.smoothstep(j, 0, 4);
    for (let i = 0; i < pitch; i++) {
      const k = lowRow + i, a = row + i + 3 * Math.floor(i / 3);
      out[a] = p[k];
      if (i >= pitch - 3) continue;
      const chord = p[k] + p[k + 3];
      out[a + 3] = 0.5 * chord + cubic * (chord - p[i < 3 ? k : k - 3] - p[i >= pitch - 6 ? k + 3 : k + 6]);
    }
  }
  for (let j = 0; j < H * 2; j++) {
    const a = 2 * j * high, b = a + 2 * high;
    const prev = Math.max(0, a - 2 * high), next = Math.min(4 * H * high, b + 2 * high);
    const cubic = 0.0625 * THREE.MathUtils.smoothstep(j, 0, 4);
    for (let i = 0; i < high; i++) {
      const chord = out[a + i] + out[b + i];
      out[a + i + high] = 0.5 * chord + cubic * (chord - out[prev + i] - out[next + i]);
    }
  }
}

/** Interpolate the simulation mesh at half cells with a separable cubic filter. */
function surface(parent: THREE.Group, mat: THREE.Material, contact: SleeveContact, shadow: THREE.DataTexture, reflect: Reflect) {
  const geo = new THREE.PlaneGeometry(1, 1, W * 2 * DETAIL, H * 2 * DETAIL);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const last = pos.clone();
  const shadows = drapeLight(pos.count);
  const crease = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('fold', crease);
  geo.setAttribute('lastDrape', last);
  for (const attr of [pos, norm, last]) attr.setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(geo, mat);
  reflect(mesh, 'velvet');
  mesh.frustumCulled = false;
  const reverse = lining(mesh);
  const cord = DEVICE.handheld ? undefined : piping(mesh);
  parent.add(mesh);
  const row = (2 * W + 1) * 3;
  const smoothRow = (W * 2 * DETAIL + 1) * 3;
  const out = DEVICE.handheld ? pos.array : new Float32Array(row * (2 * H + 1));
  let stitched = false;
  return (p: Float32Array, reset: boolean, t = 0) => {
    last.array.set(pos.array);
    // The pinned rows turn sharply at each pleat. Limit the cubic
    // overshoot there so the adjacent folds cannot thread through
    // one another when the shoulder rotates into the wind.
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i < ROW; i++) {
        const k = j * ROW + i;
        const m = 2 * j * row + i + 3 * Math.floor(i / 3);
        out[m] = p[k];
        if (i < ROW - 3) {
          const chord = p[k] + p[k + 3];
          const delta = chord - p[i < 3 ? k : k - 3] - p[i >= ROW - 6 ? k + 3 : k + 6];
          out[m + 3] = chord * 0.5 + delta * (j <= 2 ? 0.012 : 0.0625);
        }
      }
    }
    for (let j = 0; j < H; j++) {
      const a = 2 * j * row;
      const prev = Math.max(0, a - 2 * row), next = Math.min(2 * H * row, a + 4 * row);
      for (let i = 0; i < row; i++) {
        const chord = out[a + i] + out[a + 2 * row + i];
        out[a + row + i] = chord * 0.5 + (chord - out[prev + i] - out[next + i]) * (j < 2 ? 0.017 : 0.0625);
      }
    }
    // The overlapping knife pleats run into a tightly gathered band.
    // These few millimetres of material stay stitched even under tension.
    for (let j = 0; j < H * 0.49; j++) {
      const v = j / (2 * H), fade = 1 - THREE.MathUtils.smoothstep(v, 0.017, 0.242);
      for (let i = 0; i <= 2 * W; i++) {
        const k = j * row + i * 3, u = i / W - 1;
        const bound = 1 - THREE.MathUtils.smoothstep(v, 0, 0.081);
        const wave = Math.sin(21.3 * u + 1.072 * Math.sin(9.71 * u) + 2.76 * v);
        const ridge = THREE.MathUtils.lerp(Math.sin(61 * u + 2.14 * Math.sin(10.47 * u) + v * 7.12), wave, bound);
        // Roll over the gathered edge before the individual pleats open.
        out[k + 2] += bound * wave * 0.002;
        out[k + 1] += bound * 0.0031 * wave;
        out[k + 2] -= fade * (0.00245 * ridge + 0.0026);
        out[k + 1] += fade * 0.00187 * ridge;
      }
    }
    if (!stitched) {
      facing(parent, mat, out);
      stitched = true;
    }
    if (t > 0) {
      // Relax only overstretched fibres on the display mesh. Do not feed this
      // small-scale shading motion back into the fixed-step simulation.
      for (let pass = 0; pass < 6; pass++) {
        for (let j = 1; j <= 2 * H; j++) {
          const dx = span(j / (2 * H)) / (2 * W);
          for (let i = 0; i <= 2 * W; i++) {
            const k = j * row + i * 3;
            if (i && pass < 5) relax(k, k - 3, dx);
            // Settle contact and the length constraints together.
            if (pass > 1) out[k + 2] = contact.limit(out[k], out[k + 1], out[k + 2]);
            relax(k, k - row, LENGTH / (2 * H), pass === 5);
          }
          if (pass === 5) settleRow(j * row, dx);
        }
      }
    }
    // Resolve the remaining tension outward from each touching strip in
    // both directions, down to the hem and back up towards the pins.
    const epsilon = 0.00001;
    for (let k = row; k < out.length; k += 3) {
      const z = contact.limit(out[k], out[k + 1], out[k + 2] + 2 * epsilon);
      if (z > out[k + 2] + epsilon) continue;
      out[k + 2] = Math.min(out[k + 2], z);
      const length = LENGTH / (2 * H);
      for (let delta = -row; delta <= row; delta += 2 * row) {
        for (let n = k + delta; n >= row && n < out.length; n += delta) {
          if (!relax(n, n - delta, length, true)) break;
          out[n + 2] = contact.limit(out[n], out[n + 1], out[n + 2]);
        }
      }
    }
    const meshData = pos.array;
    if (!DEVICE.handheld) finishPleats(out, meshData);
    if (reset) last.array.set(meshData);
    // Centred tangents avoid a diagonal shading bias on the ridges of the folds.
    for (let k = 0; k < meshData.length; k += 3) {
      const l = k % smoothRow ? k - 3 : k, r = k % smoothRow < smoothRow - 3 ? k + 3 : k;
      const a = k < smoothRow ? k : k - smoothRow, b = k >= meshData.length - smoothRow ? k : k + smoothRow;
      const x = meshData[r] - meshData[l], y = meshData[r + 1] - meshData[l + 1], z = meshData[r + 2] - meshData[l + 2];
      const u = meshData[a] - meshData[b], v = meshData[a + 1] - meshData[b + 1], w = meshData[a + 2] - meshData[b + 2];
      const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
      const scale = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-18);
      norm.setXYZ(k / 3, nx * scale, ny * scale, nz * scale);
      // The signed second difference gives the valley on each side of the
      // material. Attenuate the ambient light between neighbouring crests.
      const bend = (meshData[r] + meshData[l] + meshData[a] + meshData[b] - 4 * meshData[k]) * nx
        + (meshData[r + 1] + meshData[l + 1] + meshData[a + 1] + meshData[b + 1] - 4 * meshData[k + 1]) * ny
        + (meshData[r + 2] + meshData[l + 2] + meshData[a + 2] + meshData[b + 2] - 4 * meshData[k + 2]) * nz;
      crease.setX(k / 3, bend * scale * 31 * DETAIL * DETAIL);
    }
    const rear = t >= SHOT_TIME.REVERSE && t < SHOT_TIME.IRIS;
    shadows(parent, meshData, crease, rear, t);
    if (rear) {
      occludeBack(out, shadow);
      shadow.needsUpdate = true;
    }
    reverse();
    cord?.(reset);
    crease.needsUpdate = pos.needsUpdate = norm.needsUpdate = last.needsUpdate = true;
  };
  // Work from the fixed yoke towards the hem. A taut lengthwise strip
  // can pull its neighbours apart across the bias. Keep the previous
  // row fixed while correcting the width of this one, then move on.
  function settleRow(start: number, pitch: number) {
    const length = LENGTH / (2 * H);
    for (let pass = 0; pass < 8; pass++) {
      let taut = false;
      for (let i = 3; i < row; i += 3) {
        const a = start + (pass & 1 ? row - i : i);
        const b = a - 3;
        if (relax(a, b, pitch * 1.012)) {
          taut = true;
          relax(a, a - row, length, true);
          relax(b, b - row, length, true);
        }
      }
      for (let k = start; k < start + row; k += 3) {
        const z = contact.limit(out[k], out[k + 1], out[k + 2]);
        if (z < out[k + 2] - 0.00001) {
          out[k + 2] = z;
          taut = true;
        }
      }
      if (!taut) break;
    }
  }

  function relax(k: number, b: number, length: number, pin = false) {
    const x = out[b] - out[k], y = out[b + 1] - out[k + 1], z = out[b + 2] - out[k + 2];
    const d = x * x + y * y + z * z;
    if (d <= length * length) return false;
    const s = (pin || b < row ? 1 : 0.574) * (1 - length / Math.sqrt(d));
    out[k] += s * x; out[k + 1] += s * y; out[k + 2] += s * z;
    if (pin || b < row) return true;
    out[b] -= s * x; out[b + 1] -= s * y; out[b + 2] -= s * z;
    return true;
  }
}

export function createCape(fx: FxScope, parent: THREE.Group, shadow: THREE.DataTexture, motion: Motion, reflect: Reflect, sun: THREE.Node<'vec3'>) {
  const { mat, heat, light, reverse } = cloth(fx, sun);
  const contact = armContacts();
  const draw = surface(parent, mat, contact, shadow, reflect);
  const sample = cut(W, H);
  const advance = motion({ kind: 'cloth', width: W, height: H }, sample);
  let displayed = false;
  draw(sample, true);
  return (time: number, fire: number, visible: boolean, limbs: Limb[]) => {
    heat.value = fire;
    reverse.value = time >= SHOT_TIME.REVERSE && time < SHOT_TIME.IRIS ? 1 : 0;
    light.value = THREE.MathUtils.smoothstep(time, SHOT_TIME.BOOTS - 0.48, SHOT_TIME.RISE + 0.48)
      * (1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.IRIS, SHOT_TIME.EYES))
      + 0.86 * THREE.MathUtils.smoothstep(time, SHOT_TIME.RELEASE - 0.17, SHOT_TIME.RELEASE + 0.92);
    const fresh = advance(time, visible);
    // Keep simulating through cutaways. Rebuild only the visible surface.
    if (visible) {
      contact.pose(limbs);
      draw(sample, fresh || !displayed, time);
    }
    displayed = visible;
  };
}
