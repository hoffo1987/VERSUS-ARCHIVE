import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, exp, float, length, mix, modelWorldMatrixInverse, normalLocal, positionLocal,
  sin, smoothstep, texture, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import { mulberry32 } from '../../../game/pool';
import type { FxScope } from '../../VFXManager';
import { corneaMap, irisMap, planetMap, skyline } from './atlas';
import { skinPoint } from './cranium';
import { SHOT_TIME } from './blocking';
import { trackExpression } from './poseHistory';

const { lerp } = THREE.MathUtils;
type F = THREE.Node<'float'>;

// Locate a point on the eyelid in each expression from the same
// triangle and barycentric coordinates on the neutral face.
function sockets(skull: THREE.SphereGeometry) {
  const point = new THREE.Vector3();
  const maps = [skull.attributes.position, ...skull.morphAttributes.position!];
  const positions: number[][] = maps.map(() => []);
  const index: number[] = [], coord: number[] = [], edge: number[] = [];
  const random = mulberry32(9331);
  const q = new THREE.Vector3();

  function write(x: number, y: number, cap: number, blinkY: number, dx = 0, dy = 0, dz = 0) {
    const { i0, i1, i2, w0, w1, w2 } = skinPoint(skull, x, y);
    for (let m = 0; m < maps.length; m++) {
      const map = maps[m];
      point.fromBufferAttribute(map, i2).multiplyScalar(w2)
        .addScaledVector(q.fromBufferAttribute(map, i0), w0)
        .addScaledVector(q.fromBufferAttribute(map, i1), w1);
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
    const y0 = 476 - s * 9.2 - (15.8 + 1.9 * s + 0.64 * side * (1 - s * s)) * gap;
    const y1 = 476 - s * 9.2 + (18.9 + 3.27 * s + 0.73 * side) * gap;
    const y = lerp(y0, y1, t);
    // The cap bows out over the iris. Feather the rise into the
    // limbus and let the lid margins close over the same arc.
    const dome = 0.00029 + span * (0.00194 - 0.00131 * (2 * t - 1) ** 2)
      + 0.000391 * Math.exp(-((s / 0.524) ** 2)) * (1 - 0.56 * (2 * t - 1) ** 2);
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
    // Roll the actual skin edge over each cornea. The first row sits
    // inside the wet line, the last tucks under the adjacent skin.
    // Negative stroke values encode distance from the lid margin.
    for (const lower of [false, true]) {
      const rows = 8, sign = lower ? -1 : 1;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= n; i++) {
        const s = 1.998 * i / n - 0.999;
        const t = j / rows;
        const k = coord.length / 2;
        const span = (1 - s * s) ** 0.57;
        const arch = Math.sin(t * Math.PI * 1.25);
        const overhang = (lower ? 0.00264 : 0.00339) * span;
        const roll = 0.00159 * arch - t * t * 0.00118;
        corner(side, s, lower ? 1 : 0, -1 - t, side * s * 0.00029 * t, sign * (t - 0.096) * overhang,
          roll * span - 0.00027 * t);
        if (j && i) index.push(k, k - 1, k - 1 - n, k - 1, k - 2 - n, k - 1 - n);
      }
    }
    // Wet lashes grow in small fans from the rolled margin. Give
    // them a tapered triangular section so a strand seen edge-on
    // still breaks the reflection. The upper set first bends down
    // under its own weight then turns back towards the brow.
    const delta = new THREE.Vector3(), radial = new THREE.Vector3(), tangent = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();
    for (const lower of [false, true]) {
      const count = lower ? 46 : 84;
      const stroke = lower ? 1 : 0, sign = lower ? -1 : 1;
      const steps = 7, sides = 3;
      for (let i = 0; i < count; i++) {
        // Moisture pulls neighbouring lashes into irregular fans.
        const cluster = Math.sin(i * 2.194 + 0.41 * side);
        const s = -0.833 + 1.763 * (i + 0.73 * random() + 0.116 + 0.236 * cluster) / count;
        const span = (1 - s * s) ** 0.57;
        const fan = Math.sin(i * 1.813 + 0.39);
        const length = (lower ? 0.00414 : 0.00654) * (0.57 + random() * 0.73) * (1 - 0.361 * s * s);
        const sweep = side * (0.374 * s + 0.189 - fan * 0.297 + (random() - 0.5) * 0.38 + 0.167 * cluster);
        const drop = lower ? 0.087 + random() * 0.259 : 0.417 + random() * 0.348;
        const lift = lower ? 0.422 + random() * 0.413 : 0.361 + random() * 0.686;
        const thickness = (0.000063 + 0.000057 * random()) * (lower ? 0.837 : 1);
        const base = (lower ? 0.00264 : 0.00339) * (0.157 + 0.074 * fan) * span;
        const bend = 0.129 + cluster * 0.127 + fan * 0.129;
        for (let j = 0; j <= steps; j++) {
          const t = j / steps, k = coord.length / 2;
          const radius = thickness * (1 - 0.93 * t ** 1.8);
          const turn = (lower ? -1 : 1) * lift;
          tangent.set(sweep + 2 * bend * side * t, -drop + 2 * t * turn, 1.264 - 1.039 * t).normalize();
          radial.crossVectors(up, tangent).normalize();
          normal.crossVectors(tangent, radial);
          for (let q = 0; q < sides; q++) {
            const a = q * Math.PI * 2 / sides;
            delta.copy(radial).multiplyScalar(radius * Math.cos(a)).addScaledVector(normal, radius * Math.sin(a));
            const dx = (sweep + side * t * bend) * length * t;
            const dy = sign * base + (-drop + t * turn) * length * t;
            const dz = 0.001064 * span + (1.264 - 0.5195 * t) * length * t;
            corner(side, s, stroke, 1 + t, dx + delta.x, dy + delta.y, dz + delta.z);
            if (j) {
              const u = k + q, v = k + (q + 1) % sides;
              index.push(u - sides, u, v - sides, v - sides, u, v);
            }
          }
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
  blink: F, power: F, stress: F, time: F, palm: THREE.Node<'vec3'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: true, alphaTest: 0.031, forceSinglePass: true,
  }));
  const detail = attribute('margin', 'vec4'), along = detail.x, down = detail.y;
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const view = eye.sub(positionLocal).normalize();
  const p = uv();
  const cornea = vec2(p.x, p.y.negate());
  const iris = cornea.sub(glance.mul(vec2(1, -1))).add(view.xy.mul(3.43)).add(vec2(detail.w.mul(1.17), 0));
  const d = length(iris).max(0.001), r = d.div(32.4);
  const pupil = power.mul(-0.172).add(0.379).add(stress.mul(0.083));
  const radius = r.sub(pupil).div(pupil.oneMinus()).mul(0.72).add(0.28);
  const axis = iris.div(d);
  const scan = texture(corneaMap, axis.mul(radius.mul(0.495).clamp(0, 0.493)).add(0.5)).rgb;
  const dawn = smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, time);
  const subdued = mix(scan, vec3(dot(scan, vec3(0.26, 0.66, 0.08))), dawn.mul(0.29).add(0.37));
  const disc = subdued.mul(vec3(0.948, 0.827, 0.735)).mul(smoothstep(pupil.sub(0.018), pupil.add(0.036), r));
  // The blood vessels continue beneath the moving limbus.
  const whiteUV = vec2(abs(cornea.x).mul(-3).sub(170).add(888), cornea.y.mul(3.21).add(463)).div(vec2(1774, 887));
  const whites = texture(irisMap, whiteUV).rgb;
  const sclera = mix(vec3(0.175, 0.119, 0.103), whites, float(0.351));
  const vascular = smoothstep(0.021, 0.149, whites.r.sub(whites.g.mul(1.13)));
  const vessels = mix(vec3(1), vec3(1.29, 0.734, 0.649), vascular.mul(0.556));
  const rim = smoothstep(0.938, 1.045, r);
  const blood = smoothstep(-0.58, -0.981, along);
  const base = mix(disc, mix(sclera.mul(vessels), vec3(0.276, 0.084, 0.063), blood), rim);
  const lightFromAbove = smoothstep(0.021, 0.894, down).mul(0.404).add(0.173);
  const corners = smoothstep(1, 0.184, abs(along)).mul(0.78).add(0.22);
  const underLid = smoothstep(1, 0.79, down).mul(0.41).add(0.59);
  const shadow = lightFromAbove.mul(corners).mul(underLid).mul(stress.mul(0.06).add(1).add(dawn.mul(0.42)));
  // Convex wet surface above the iris. The eye turns a fraction faster
  // than the head, so the two moving glints pass the pupil independently.
  const n = vec3(cornea.mul(0.0158).add(iris.mul(0.0032)), 1).normalize();
  const reflected = n.mul(dot(n, view).mul(2)).sub(view);
  const sky = reflected.xy;
  const reflectedSky = smoothstep(SHOT_TIME.EYES - 0.21, SHOT_TIME.EYES, time)
    .mul(smoothstep(SHOT_TIME.IGNITION + 0.298, SHOT_TIME.IGNITION - 0.142, time));
  const horizon = sky.y.add(sky.x.mul(sky.x).mul(0.21)).sub(0.284).add(sky.x.mul(0.082)).add(reflectedSky.mul(0.104));
  const atmosphere = texture(planetMap, vec2(sky.x.mul(0.091).add(time.mul(0.004)).add(0.28),
    abs(horizon).add(0.017).sqrt().mul(0.161).add(0.642)));
  // A single curved strip of sky travels across the lenses. Keep the
  // pupil dark before ignition, even on the first frame of the reply.
  const evening = smoothstep(SHOT_TIME.EYES - 0.17, SHOT_TIME.EYES, time)
    .mul(smoothstep(SHOT_TIME.IGNITION + 0.16, SHOT_TIME.IGNITION - 0.39, time));
  const limb = exp(abs(horizon).mul(-36)).mul(exp(abs(sky.x.sub(0.137)).mul(-1.981)));
  const line = exp(abs(horizon).mul(-22)).mul(0.057);
  const arc = exp(length(vec2(sky.x.add(0.21), horizon)).mul(-15.9));
  const pin = vec2(sky.x.sub(0.471), horizon);
  const gleaming = exp(length(pin).mul(-24.13)).mul(4.861)
    .add(exp(length(pin.mul(vec2(1, 5.29))).mul(-10.51)).mul(1.237));
  const orbitLight = vec3(1.38, 0.646, 0.191).mul(gleaming).mul(evening);
  const sun = vec3(1.62, 1.23, 0.69).mul(arc.mul(1.419).add(line))
    .mul(evening.mul(-0.784).add(1)).add(vec3(1.427, 0.566, 0.137).mul(evening).mul(limb).mul(0.191)).add(orbitLight);
  const light = vec3(0.078, 0.093, 0.113).mul(atmosphere.g.add(0.24)).mul(smoothstep(0, 0.39, horizon));
  const drop = smoothstep(0.877, 0.953, down).mul(smoothstep(1, 0.964, down))
    .mul(sin(p.x.mul(0.33)).mul(0.041).add(0.066));
  const window = exp(length(vec2(sky.x.sub(0.263), horizon.mul(2.17).add(0.31))).mul(-3.231));
  const catchlight = vec3(0.163, 0.187, 0.179).mul(window).mul(underLid);
  const diffuse = light.add(catchlight).mul(smoothstep(0.19, 0.441, r).mul(0.68).add(0.32));
  const aperture = smoothstep(pupil.mul(0.66), pupil.add(0.258), r);
  const glass = smoothstep(0.011, 0.287, down).mul(smoothstep(0.994, 0.824, down));
  const ocean = vec3(0.049, 0.084, 0.117).mul(atmosphere.g.mul(1.37).add(0.187))
    .mul(smoothstep(-0.027, 0.128, horizon)).mul(reflectedSky).mul(glass);
  const wet = sun.mul(dawn.mul(-0.962).add(1)).add(diffuse).add(ocean.mul(1.197))
    .mul(aperture.mul(0.813).add(0.218)).mul(exp(r.mul(r).mul(-0.793)))
    .mul(stress.mul(-0.858).add(1)).add(vec3(0.82, 0.64, 0.441).mul(drop));
  // Light comes through the fibres of the iris before it reaches the
  // whites. Leave a readable pupil even at the crest of the pulse.
  const hot = smoothstep(0.49, 1, power);
  const striae = dot(scan, vec3(0.22, 0.67, 0.11));
  const opening = smoothstep(pupil.mul(0.73), pupil.add(0.064), r);
  const ring = exp(abs(r.sub(pupil).sub(0.16)).mul(-3.276));
  const rays = striae.mul(6.11).add(0.053).mul(opening.mul(0.976).add(0.024));
  const rimFade = smoothstep(0.962, 0.557, r).mul(0.873).add(0.127);
  const radiance = rays.mul(0.818).add(ring.mul(1.413)).mul(rim.oneMinus()).mul(rimFade);
  const through = mix(vec3(1.0, 0.472, 0.204), vec3(1.0, 0.786, 0.578), hot);
  const irisLight = through.mul(radiance.mul(1.163).add(exp(r.mul(-1.27)).mul(0.146)))
    .mul(opening.mul(0.902).add(0.098));
  const marble = sclera.mul(vec3(1.264, 0.762, 0.613)).mul(corners).mul(rim);
  const thread = exp(abs(down.sub(0.87)).mul(-43)).mul(corners).mul(0.719);
  const liquid = vec3(1.0, 0.74, 0.373).mul(thread);
  // Transmission between the iris and the lower lid. Cut a warm
  // crescent into the light with the shadow of the upper lashes.
  const roll = exp(abs(r.sub(0.78)).mul(-11.4)).mul(smoothstep(-0.174, -0.88, axis.y));
  const edgeLight = vec3(1, 0.613, 0.361).mul(roll).mul(rays).mul(0.502);
  const scatter = smoothstep(0.094, 0.452, down).mul(0.523).add(0.477);
  const ignition = irisLight.add(edgeLight).add(marble).add(liquid).mul(power).mul(underLid).mul(scatter);
  // The emitter is fixed to his right palm. Reflect it independently on
  // both curved lenses and along the wet line at the base of each eye.
  const source = modelWorldMatrixInverse.mul(vec4(palm, 1)).xyz.sub(positionLocal);
  const gleam = dot(reflected, source.normalize()).clamp(0, 1);
  const late = smoothstep(SHOT_TIME.FAIL + 0.112, SHOT_TIME.RELEASE, time);
  const ray = gleam.pow(483).mul(late.mul(-0.541).add(1.088)).add(gleam.pow(16).mul(0.047));
  const shine = ray.mul(stress).mul(underLid).mul(corners).div(dot(source, source).mul(3.21).add(0.59));
  const spark = vec3(1.841, 1.137, 0.483).mul(shine);
  // The skyline turns in the tear film before the light comes
  // through the pupil. Keep the horizon on the convex outer surface,
  // independent of the iris texture refracted underneath it.
  const oblique = smoothstep(0.457, 0.978, abs(view.x)).mul(dawn);
  const gleamSide = exp(length(vec2(iris.x.mul(0.077).sub(detail.w.mul(1.34)), iris.y.mul(0.167).sub(0.45))).mul(-1.48));
  const windowSide = vec3(0.049, 0.054, 0.061).mul(gleamSide.mul(1.382).add(0.078))
    .mul(oblique).mul(corners).mul(underLid);
  const axes = cornea.add(vec2(view.x.mul(14), view.y.mul(-9)));
  const slope = axes.y.add(axes.x.mul(axes.x).mul(0.0017)).add(0.54);
  const landscape = texture(skyline, vec2(axes.x.mul(0.0061).add(sky.x.mul(0.32)).add(0.467),
    slope.mul(0.0157).add(0.368))).rgb;
  const limbus = exp(axes.x.mul(axes.x).mul(-0.00136)).mul(exp(abs(slope).mul(-0.218)));
  const city = landscape.mul(vec3(0.501, 0.345, 0.196)).mul(dawn).mul(limbus)
    .mul(corners).mul(underLid).mul(oblique.mul(0.431).add(0.248));
  // A thin grazing reflection at the leading edge of the wet dome.
  const incidence = abs(dot(normalLocal, view));
  const gleamEdge = exp(incidence.mul(incidence).mul(-115)).mul(oblique).mul(corners)
    .mul(exp(abs(cornea.y.sub(2.46)).mul(-0.0731)));
  const crescent = vec3(1.147, 0.893, 0.65).mul(gleamEdge);
  const orbitBlue = vec3(0.116, 0.089, 0.074).mul(reflectedSky).mul(corners).mul(glass)
    .mul(rim).mul(0.587).mul(down.pow(1.71));
  // A far window makes a tiny image of the sun on the tear film,
  // beside the pupil. The raised upper lid shields the opposite eye.
  const tower = iris.mul(vec2(0.049, 0.077)).sub(vec2(detail.w.mul(0.783), detail.w.mul(-0.174).add(0.039)))
    .add(vec2(view.x.sub(0.278), view.y).mul(1.37));
  const pane = tower.sub(vec2(0.081, 0.046));
  const rect = abs(pane.x).add(abs(pane.y).mul(0.714));
  const wall = exp(length(tower).mul(-17.8)).mul(1.19)
    .add(exp(length(tower.add(vec2(0.159, 0.137))).mul(-18.69)).mul(2.31))
    .add(exp(length(tower.sub(vec2(0.101, 0.329))).mul(-28.17)).mul(1.33))
    .add(exp(rect.mul(-13.61)).mul(detail.w.mul(1.51).add(2.911)));
  const west = detail.w.mul(-0.359).add(0.583);
  const gold = mix(vec3(0.68, 0.758, 0.887), vec3(1.96, 1.031, 0.355), west);
  const daylight = gold.mul(wall).mul(west)
    .mul(dawn).mul(glass).mul(0.478);
  const westSky = gold.mul(dawn).mul(west)
    .mul(length(tower.mul(vec2(1.13, 0.734))).mul(-1.673).exp())
    .mul(glass).mul(0.197);
  const occlude = smoothstep(0.406, 0.139, down).mul(0.649).add(0.158);
  const cloud = vec3(0.043, 0.065, 0.096).mul(occlude).mul(glass)
    .mul(atmosphere.g.mul(0.549).add(0.483)).mul(dawn).mul(0.548);
  const wetRim = exp(abs(down.sub(0.887)).mul(-11)).mul(corners).mul(dawn);
  const blush = vec3(0.13, 0.029, 0.017).mul(rim).mul(wetRim);
  const lidShade = smoothstep(0.028, 0.913, down).mul(0.57).add(0.527);
  const ball = base.mul(shadow).mul(mix(1, lidShade, dawn)).add(blush);
  const meniscusLight = dawn.add(reflectedSky).mul(rim).mul(corners).mul(smoothstep(0.97, 0.879, down))
    .mul(exp(abs(down.sub(0.788)).mul(-6.238))).mul(0.362);
  const moist = vec3(0.118, 0.065, 0.057).mul(meniscusLight);
  const lit = ball.add(moist).add(orbitBlue).add(daylight).add(westSky).add(cloud)
    .mul(stress.mul(-0.053).add(1)).add(wet).add(ignition)
    .add(spark).add(windowSide).add(crescent).add(city).mul(blink.mul(-0.67).add(1));
  const rake = smoothstep(0.036, 0.528, down).mul(0.612).add(0.388);
  const upperLid = mix(1, rake, stress);
  const shadowLine = smoothstep(0, 0.116, down).mul(smoothstep(1, 0.922, down)).mul(upperLid);
  const lash = vec3(0.012, 0.006, 0.003).add(vec3(0.331, 0.112, 0.047).mul(power).mul(corners).mul(down.add(0.21)));
  const distance = detail.z.negate().sub(1).clamp(0, 1);
  const margin = smoothstep(-0.34, -0.83, detail.z);
  const lashMask = detail.z.clamp(0, 1);
  const lashTip = detail.z.sub(1).clamp(0, 1);
  const top = vec3(0.039, 0.012, 0.007);
  const lower = vec3(0.118, 0.053, 0.038).mul(1.229);
  const pores = sin(along.mul(137)).mul(sin(along.mul(173))).mul(0.369).add(0.674);
  const bead = exp(abs(distance.sub(0.218)).mul(-11.82)).mul(pores).mul(corners);
  const flesh = mix(top, lower, down).mul(pores.mul(0.284).add(0.816));
  const subsurface = vec3(0.359, 0.102, 0.041).mul(power).mul(corners).mul(distance.oneMinus());
  const flush = vec3(0.15, 0.043, 0.027).mul(down).mul(corners).mul(distance.oneMinus())
    .mul(dawn.add(reflectedSky)).mul(0.451);
  const edge = vec3(1, 0.691, 0.473).mul(bead).mul(down.mul(0.8).add(0.26)).mul(power.mul(1.318).add(0.187).add(stress.mul(0.064)));
  const pearls = smoothstep(0.836, 0.978, pores).mul(smoothstep(0.75, 0.83, along).oneMinus());
  const meniscus = exp(abs(distance.sub(0.123)).mul(-11.2)).mul(down)
    .mul(pearls.mul(0.767).add(0.084)).mul(corners).mul(dawn.add(reflectedSky.mul(0.83)));
  const fibre = lash.add(vec3(0.137, 0.073, 0.031).mul(lashTip).mul(pores).mul(dawn));
  const rimLayer = flesh.add(flush).add(subsurface).add(edge).add(vec3(0.489, 0.327, 0.267).mul(meniscus));
  mat.colorNode = mix(mix(fibre, lit, shadowLine.mul(lashMask.oneMinus())), rimLayer, margin);
  const seal = smoothstep(0.003, 0.112, down).mul(smoothstep(1, 0.863, down))
    .mul(smoothstep(0.985, 0.7, abs(along)));
  const soft = smoothstep(0.96, 0.261, distance).mul(smoothstep(1, 0.859, abs(along)));
  mat.opacityNode = mix(mix(seal, lashTip.mul(-0.219).add(0.826), lashMask), soft, margin).mul(smoothstep(0.77, 0.12, blink));
  renews(mat, blink.add(power).add(0.4).min(1));
  const eyes = new THREE.Mesh(sockets(head.geometry), mat);
  eyes.morphTargetInfluences = head.morphTargetInfluences;
  trackExpression(fx, eyes, mat);
  eyes.frustumCulled = false;
  head.add(eyes);
  return eyes;
}
