import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, mix, normalWorld, positionPrevious, positionWorld, smoothstep, uniform, uv, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { GROUND, type Reflect } from './puddles';

const { smoothstep: smooth } = THREE.MathUtils;
const tau = Math.PI * 2;

function liquid(fx: FxScope, sheet: boolean) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: false, forceSinglePass: true,
    side: sheet ? THREE.DoubleSide : THREE.FrontSide,
  }));
  const strength = uniform(1);
  const view = cameraPosition.sub(positionWorld).normalize();
  const grazing = abs(dot(view, normalWorld)).oneMinus().clamp(0, 1);
  const fresnel = grazing.pow(4).mul(0.98).add(0.02);
  const sun = dot(view.add(vec3(0.179, 0.091, -0.981)).normalize(), normalWorld).abs().min(1);
  const lid = dot(vec3(0.04, 0.91, -0.41), normalWorld).abs().min(1);
  const spec = sun.pow(51).mul(4.683).add(sun.pow(13).mul(0.923)).add(lid.pow(23).mul(1.379));
  const top = sheet ? smoothstep(0.891, 0.996, uv().y) : grazing.pow(2);
  const flash = fresnel.mul(0.51).add(spec.mul(0.73)).add(top.mul(0.13));
  const blue = vec3(0.071, 0.159, 0.338);
  const horizon = normalWorld.y.mul(dot(normalWorld, view)).mul(2).sub(view.y);
  const gold = vec3(0.406, 0.141, 0.034);
  const wash = smoothstep(-0.49, 0.263, horizon);
  const edge = mix(blue, gold, wash.mul(0.86).add(lid.pow(8).mul(0.57)).min(1));
  mat.colorNode = edge.add(vec3(1.246, 0.518, 0.128).mul(flash)).add(vec3(0.297, 0.294, 0.226).mul(spec.pow(4).min(2)));
  mat.opacityNode = flash.mul(0.872).add(sheet ? 0.297 : 0.739).min(1).mul(strength)
    .mul(sheet ? smoothstep(0, 0.158, uv().y) : 1);
  renews(mat, flash.mul(0.46).add(0.52).min(1));
  return { mat, strength };
}

/** A thin sheet follows each sole. Its edge gathers into beads. When a
 * neck breaks, its bead keeps the position and velocity of the tip while
 * the sheet contracts. All distances in metres, all times on the take. */
export function createCrowns(fx: FxScope, parent: THREE.Group, reflect: Reflect) {
  const lobes = 13, steps = 24, N = lobes * steps, H = 9;
  const { mat, strength } = liquid(fx, true);
  const setup = mat.setupPosition.bind(mat);
  mat.setupPosition = builder => {
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) {
      positionPrevious.assign(attribute('lastSheet', 'vec3'));
    }
    return setup(builder);
  };
  const beads = fx.track(new THREE.InstancedMesh(new THREE.SphereGeometry(1, 15, 11), liquid(fx, false).mat, lobes * 2));
  beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  beads.frustumCulled = false;
  parent.add(beads);
  const matrix = new THREE.Matrix4();
  const rand = mulberry32(70338);
  const crowns = [-1, 1].map(side => {
    const geo = new THREE.PlaneGeometry(1, 1, N, H);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const history = pos.clone();
    pos.setUsage(THREE.DynamicDrawUsage);
    history.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('lastSheet', history);
    const sheet = new THREE.Mesh(geo, mat);
    sheet.position.set(0.124 * side, GROUND, 0.029);
    sheet.frustumCulled = false;
    parent.add(sheet);
    reflect(sheet, 'water');
    const ribs = Array.from({ length: lobes }, () => ({
      speed: 0.809 + rand() * 0.598,
      release: 0.072 + rand() * 0.037,
      reach: 0.386 + rand() * 0.408,
      delay: 0.028 * rand(),
      size: 0.00277 + rand() * 0.002816,
    }));
    return { sheet, pos, history, side, ribs };
  });
  let prior = -1;
  return (age: number) => {
    const active = age > 0.079 && age < 1.168;
    for (const { sheet } of crowns) sheet.visible = active;
    beads.visible = active;
    if (!active) { prior = -1; return; }
    strength.value = smooth(age, 0.083, 0.263) * (1 - smooth(age, 0.782, 1.165));
    let bead = 0;
    for (const { pos, history, sheet, side, ribs } of crowns) {
      history.array.set(pos.array);
      // The leading foot leaves about two film frames ahead of the other.
      const clock = Math.max(0, age - 0.092 + 0.038 * side) * 0.217;
      const travel = 0.477 * clock;
      const push = Math.max(0, clock * (0.806 - 2.927 * clock));
      for (let i = 0; i <= N; i++) {
        const a = i * tau / N;
        const theta = a + 0.051 * Math.sin(4 * a + side) + 0.037 * Math.sin(7 * a + side * 0.629);
        const x = Math.sin(theta), z = Math.cos(theta);
        const ridge = Math.round(i / steps);
        const rib = ribs[ridge % lobes];
        const eccentricity = i / steps - ridge;
        const t = Math.max(0, clock - rib.delay);
        const peak = Math.max(0, t * (rib.speed - 4.905 * t));
        const cut = Math.max(0, t - rib.release);
        const retract = Math.exp(-34 * cut);
        const w = 0.5 + 0.5 * Math.cos(tau * eccentricity);
        const neck = w ** 5.283;
        const fine = Math.sin(a * 31 + 0.6 * Math.sin(a * 22 + side * 0.79) + 21 * clock);
        const skirt = push * (0.473 + 0.197 * Math.cos(a * 5 + side) + 0.119 * fine);
        const bulb = t * rib.reach;
        const lip = (peak * retract - skirt) * neck + skirt + 0.0037 * w * (1 - neck) * fine;
        for (let j = 0; j <= H; j++) {
          const v = 1 - j / H;
          const fold = 0.012 * Math.cos(a * 9 + side * 0.73) * v;
          const r = travel + 0.027 * (1 - v) ** 2 + fold * (1 - neck)
            + v ** 2 * (0.024 * w * (1 - neck) + (bulb - travel) * neck);
          const base = 0.00094 + 0.00169 * (1 - v);
          pos.setXYZ(j * (N + 1) + i, x * (0.061 + r), base + v * Math.max(0, lip), z * (0.136 + r));
        }
        if (eccentricity || i === N) continue;
        const size = Math.max(0.00001, rib.size * smooth(t, 0.008, 0.072) * smooth(peak, 0, 0.008));
        const egg = 1 + 0.26 * Math.sin(107 * cut) * Math.exp(-13 * cut);
        matrix.makeScale(size, size * egg, size).setPosition(
          sheet.position.x + x * (0.061 + bulb), GROUND + 0.00094 + peak, sheet.position.z + z * (0.136 + bulb));
        beads.setMatrixAt(bead++, matrix);
      }
      if (prior < 0 || age < prior || age - prior > 0.14) history.array.set(pos.array);
      history.needsUpdate = pos.needsUpdate = true;
      sheet.geometry.computeVertexNormals();
    }
    beads.instanceMatrix.needsUpdate = true;
    prior = age;
  };
}
