import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, cameraProjectionMatrix, cos, cross, dot, exp, float, fract, fwidth, length, mix,
  modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, positionLocal, positionPrevious, positionWorld,
  screenSize, sin, smoothstep, texture, texture3D, uniform, uv, vec2, vec3, vec4, vertexStage,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import { n2 } from '../../../engine/noise';
import { SHOT_TIME } from './blocking';
import { hairGeometry } from './haircut';
import { addHairline } from './hairline';
import { addUndercoat } from './undercoat';
import { lockMap } from './atlas';
import { fibres, GUIDE_WIDTH, makeGroomSolver, type ForeheadLight } from './groom';
import type { Motion as Simulation } from './motion';
import type { FxScope } from '../../VFXManager';

type Motion = THREE.Node<'vec4'>;
type V3 = THREE.Node<'vec3'>;
const smooth = THREE.MathUtils.smoothstep;

/** Wind follows the length of the lock. The portion still against the scalp
 * is pinned. Longer lengths stretch down the back, then swing to his left. */
export function createHair(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, forehead: ForeheadLight,
  jacket: THREE.SkinnedMesh, simulate: Simulation, sun: V3, arcLight: THREE.Node<'vec4'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, fog: false, alphaTest: 0.349,
  }));
  const motion = uniform(new THREE.Vector4());
  const last = uniform(new THREE.Vector4());
  const heat = uniform(0);
  // A strand can cover only one MSAA sample. Interpolate inside the
  // triangle so the fringe never samples a neighbouring bundle.
  const centre = vertexStage(uv()).setInterpolation('perspective', 'centroid');
  const s = centre.x;
  const lock = attribute('lock', 'vec4');
  const seed = fract(lock.w);
  const fineHair = smoothstep(1.71, 2, lock.w);
  const strand = attribute('hairTangent', 'vec4');
  const { geometry, guides } = hairGeometry();
  const solver = makeGroomSolver(fx, guides, forehead, simulate);
  solver.prepare(head);
  const control = attribute('lattice', 'vec2');
  const free = smoothstep(0.23, 0.99, s).mul(lock.y);
  // Transport the original cross-section on the deformed tangent. Without
  // this turn, a strand hanging vertically collapses to a triangle when it
  // swings through ninety degrees. Use the same frame on both edges.
  const side = attribute('offset', 'vec3');
  // A true subpixel fibre vanishes intermittently as the lens orbits. A
  // camera-facing strip covers the nearest samples and attenuates opacity
  // by the ratio of physical to projected width, including at the tip.
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const toEye = eye.sub(positionGeometry.sub(side));
  const scale = cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y);
  const radius = length(side);
  // Wider reconstruction support for isolated hairs against sky.
  const skyFibres = smoothstep(0.047, 0.139, positionGeometry.y)
    .mul(smoothstep(0.017, -0.084, positionGeometry.x)).mul(smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, motion.x));
  const footprint = length(toEye).mul(mix(1.306, 2.127, skyFibres)).div(scale);
  const thickness = footprint.max(radius);
  const coverage = vertexStage(radius.div(thickness.max(0.000001)));
  const spread = vec2(0.5 / GUIDE_WIDTH, 0);
  const localDirection = (table: THREE.DataTexture) => {
    const a = texture(table, control.sub(spread)).level(float(0)).xyz;
    const b = texture(table, control.add(spread)).level(float(0)).xyz;
    return strand.xyz.add(b.sub(a).mul(strand.w)).normalize();
  };
  const bend = localDirection(solver.map);
  const flow = (state: Motion, table: THREE.DataTexture, direction: V3) => {
    const phase = s.mul(11).sub(state.x.mul(5.1)).add(lock.x);
    const curl = sin(phase).add(sin(phase.mul(1.487).add(seed)).mul(0.4));
    const flutter = state.y.mul(0.00393).add(0.001482).mul(free).mul(fineHair.mul(0.83).add(0.24));
    const deflection = texture(table, control).level(float(0)).xyz;
    const k = cross(strand.xyz, direction);
    const delta = cross(k, side);
    const turn = delta.add(cross(k, delta).div(dot(strand.xyz, direction).add(1).max(0.09)));
    const across = cross(toEye, direction);
    const faceEye = across.div(length(across).max(0.0001)).mul(thickness.mul(uv().y)).sub(side);
    const offset = deflection.add(mix(turn, faceEye, smoothstep(1.977, 2, lock.w)))
      .add(vec3(curl, cos(phase), sin(phase.mul(0.78))).mul(flutter));
    // The guide clears the helix, but an individual strand may turn
    // inward after fanning out. Project *after* twist and flutter in
    // both poses so contact also travels with the motion vectors.
    // Ease toward both contacts. A hard max here puts a right angle
    // in otherwise smooth hair as a strand crosses the ear's boundary.
    const tip = positionGeometry.add(offset);
    const radial = tip.sub(vec3(0, 0.026, -0.003));
    const gap = length(radial.div(vec3(0.0975, 0.139, 0.129))).max(0.001);
    const inner = gap.oneMinus();
    const stretch = inner.add(inner.mul(inner).add(0.0018).sqrt()).mul(0.5).div(gap)
      .mul(smoothstep(0.061, 0.21, s)).mul(smoothstep(-0.113, -0.052, tip.y))
      .mul(smoothstep(0.042, 0.073, abs(tip.x)));
    const temple = radial.mul(stretch);
    const contact = tip.add(temple);
    const y = contact.y.add(0.01).div(0.043);
    const z = contact.z.sub(0.006).add(y.mul(0.0039)).div(0.031);
    const inside = y.mul(y).add(z.mul(z)).oneMinus();
    const bound = smoothstep(-0.73, 0.19, inside).mul(0.014)
      .add(smoothstep(-0.1, 0.635, inside).mul(0.01)).add(0.087);
    const bank = smoothstep(-0.81, -0.19, inside).mul(smoothstep(0.057, 0.079, abs(contact.x)));
    const margin = bound.sub(abs(contact.x));
    const shift = margin.add(margin.mul(margin).add(0.000031).sqrt()).mul(0.5)
      .mul(bank).mul(smoothstep(0.023, 0.125, s));
    return offset.add(temple).add(vec3(shift.mul(contact.x.sign()), 0, 0));
  };
  // Supply the previous deformation to the velocity buffer, including the
  // movement relative to the head. This also keeps thin flyaways in focus.
  const deform = Fn as unknown as (fn: (builder: { needsPreviousData(): boolean }) => V3) => () => V3;
  mat.positionNode = deform((builder) => {
    if (builder.needsPreviousData()) positionPrevious.assign(positionLocal.add(flow(last, solver.previous, localDirection(solver.previous))));
    return positionLocal.add(flow(motion, solver.map, bend));
  })();

  // Multiple fibre scales sampled along each ribbon. Mip filtering keeps
  // the threads stable when they fall below a pixel in the wide shot.
  const v = centre.y;
  // On multisampled targets, integrate a small amount of scattered light
  // over the pixel footprint when fewer than two pixels cover the lock.
  const temporal = fx.vfx.rm.temporal;
  const tiny = temporal ? float(0) : smoothstep(0.126, 1.261, fwidth(v));
  const aa = tiny.mul(-0.319).add(1);
  const parting = sin(s.mul(15.7).add(seed.mul(7.21)).add(v.mul(4.7))).mul(0.047);
  const line = v.add(s.mul(13).add(lock.x).sin().mul(0.049)).add(sin(s.mul(21).add(seed.mul(6))).mul(0.039))
    .add(parting);
  const lane = seed.mul(4).floor();
  const combUV = vec2(line.mul(0.472).add(0.5).clamp(0, 1).add(lane).mul(0.25), s);
  const away = smoothstep(0.45, -0.77, eye.z.div(eye.length()));
  const rearSide = smoothstep(0.034, -0.133, positionLocal.z);
  const near = rearSide.mul(0.487).add(away.mul(0.634)).min(1);
  const sampleBias = near.mul(0.54);
  const comb = texture(fibres, combUV).bias(sampleBias.add(temporal ? -0.88 : -0.48));
  // Vary the strip of fibres assigned to each lock. The fine strands
  // have their own coverage, so only broad ribbons use the optical map.
  const part = seed.mul(0.318).add(0.341);
  const strip = line.mul(seed.mul(0.047).add(0.126)).add(part);
  const grain = texture(lockMap, vec2(strip, s.mul(0.86).oneMinus())).bias(sampleBias.add(temporal ? -0.74 : -0.34));
  const streak = mix(grain.r.mul(2.28).add(0.371).clamp(0.31, 1.86), 0.946, near.mul(0.56));
  const bundle = n2(vec2(line.mul(4).add(lock.x), s.mul(2.8)));
  const fibre = mix(mix(comb.r.mul(1.37).add(grain.r.mul(1.33)).sub(0.802), -0.167, near.mul(0.83)), bundle.mul(0.79), fineHair);
  // On MSAA the fragment centre may be outside a sub-pixel triangle.
  // Never extrapolate the high powers in the edge lobe or the blend
  // weight beyond the two sides of the physical strand.
  const edge = abs(v).min(1);
  const middle = smoothstep(1, 1.01, lock.w).mul(fineHair.oneMinus());
  const density = smoothstep(0.98, 0.449, edge).mul(0.77).add(0.23);
  const body = edge.pow(3).oneMinus().mul(0.29).add(comb.a.mul(0.889)).add(bundle.mul(0.14)).mul(density);
  const emergence = s.sub(seed.mul(0.084));
  // Keep the dense centre to the end of its index range. Translucent
  // strands overlay both the opaque centre and the freer tips.
  const core = smoothstep(0.177, 0.239, emergence);
  mat.opacityNode = body.mul(streak.mul(0.52).add(0.61)).mul(core).mul(aa);
  const scatter = fibre.mul(1.24).add(0.875).max(0.238).mul(lock.z).mul(bundle.mul(0.49).add(0.91));
  const roots = smoothstep(0.031, 0.286, s).mul(0.446).add(0.554);
  const height = positionLocal.y;
  const split = smoothstep(-0.095, 0.064, positionLocal.x);
  const reverse = motion.z;
  const open = smoothstep(0.075, 0.157, abs(positionLocal.x).add(height.max(0).mul(0.48)))
    .max(smoothstep(0.098, 0.153, height))
    .max(smoothstep(-0.109, -0.164, positionLocal.z).mul(reverse).mul(0.496));
  const light = mix(vec3(0.24, 0.34, 0.53), vec3(1.38, 0.61, 0.22), split);
  const rim = mix(light, vec3(1.57, 0.74, 0.292), heat.max(reverse));

  // Anisotropic reflection from the fibre tangent, with separate cuticle
  // and scattered lobes. Back-illumination peaks at the free tips.
  const tangent = vertexStage(modelWorldMatrix.mul(vec4(bend, 0)).xyz.normalize()).setInterpolation('perspective', 'centroid');
  const view = cameraPosition.sub(positionWorld).normalize();
  const half = view.add(vec3(0.81, 0.57, -0.22)).normalize();
  const angle = dot(tangent, half).add(bundle.mul(0.137)).add(comb.g.sub(0.5).mul(0.41))
    .add(seed.sub(0.5).mul(0.16)).add(parting.mul(1.13));
  const gloss = exp(angle.mul(angle).mul(-66));
  const reflected = exp(angle.add(0.19).mul(angle.add(0.19)).mul(-11));
  const diffuse = vec3(0.107, 0.059, 0.027).mul(reflected.add(0.87)).mul(heat.mul(0.26).add(1));
  const halo = open.mul(heat.mul(0.47).add(reverse.mul(0.34)).add(0.24))
    .mul(fineHair.mul(0.362).add(reflected.mul(0.18)).add(edge.pow(4).mul(0.36)).add(0.047));
  const sheen = gloss.mul(0.213).add(reflected.mul(0.052)).mul(open.add(0.36));
  const sunward = positionLocal.x.mul(reverse.mul(2).sub(1));
  const sunset = smoothstep(0.098, 0.193, sunward).mul(smoothstep(-0.186, 0.067, height));
  const reflection = dot(tangent, view.add(vec3(-0.69, 0.43, -0.42)).normalize());
  const glint = exp(reflection.mul(reflection).mul(-30));
  const transmission = vec3(1.42, 0.702, 0.305).mul(sunset)
    .mul(glint.mul(0.32).add(fineHair.mul(0.41)).add(edge.pow(6).mul(0.106)).add(0.041));
  // Forward scatter at the feathered edges. A warm floor behind the
  // ear keeps individual fibres legible against a sunlit background.
  const dawn = open.mul(smoothstep(0.28, 0.79, s)).mul(sunward.mul(3).add(0.52).clamp(0, 1));
  const bleed = vec3(0.268, 0.117, 0.039).mul(dawn).mul(fineHair.add(0.75)).mul(edge.add(0.45));
  // A secondary, narrower lobe travels across fibres within the lock.
  // Leave the spaces between the lit threads dark in the counterlight.
  const skew = angle.add(comb.b.sub(0.682).mul(0.68)).sub(0.062);
  const lobe = exp(skew.mul(skew).mul(-133)).mul(smoothstep(0.29, 0.76, comb.r));
  const shine = vec3(1.232, 0.858, 0.463).mul(lobe).mul(open.mul(0.56).add(0.14))
    .mul(fineHair.mul(-0.51).add(1)).mul(heat.mul(0.65).add(0.74));
  const plume = mix(comb.a.mul(0.57).add(0.583).mul(comb.r.mul(1.04).add(0.68)), 0.873, near.mul(0.83));
  // The displaced fibre samples the beam at its own position. Interpolate
  // optical depth along it before converting to transmitted light.
  const project = uniform(solver.project);
  const address = project.mul(vec4(positionLocal, 1)).xyz;
  const depth = vertexStage(texture3D(solver.volume, address, float(0)).r)
    .setInterpolation('perspective', 'centroid').clamp(0, 1);
  const lightPath = exp(depth.mul(-5.796));
  const tinted = vec3(0.53, 0.546, 0.535).add(vec3(0.54, 0.523, 0.47).mul(lightPath));
  const shafts = transmission.mul(1.027).add(rim.mul(halo.mul(0.81).add(sheen)));
  // Soft daylight reflected by the blue planet on the camera side of
  // the head. This lobe catches the waves below the crown in silhouette.
  const roll = exp(dot(tangent, view.add(vec3(-0.49, 0.79, 0.46)).normalize()).abs().pow(2).mul(-8.1));
  const daylight = vec3(0.226, 0.156, 0.109).mul(roll).mul(reverse).mul(roots)
    .mul(comb.r.add(0.212)).mul(smoothstep(-0.155, 0.091, height));
  // The vault of sky above the avenue is a broad, cooler source. Let it
  // reflect in the turns of the waves even when the sun is behind them.
  const top = smoothstep(-0.027, 0.121, height).mul(smoothstep(0.237, 0.088, abs(positionLocal.x)));
  const bronze = exp(angle.add(0.39).abs().pow(2).mul(-5.71));
  const pigment = comb.r.mul(0.88).add(grain.r.mul(0.82)).add(0.094);
  const glaze = roll.mul(0.164).add(bronze.mul(0.084)).add(0.048).mul(pigment)
    .mul(top).mul(roots).mul(fineHair.mul(-0.71).add(1));
  const sky = vec3(0.988, 0.648, 0.382).mul(glaze).mul(lock.z);
  // Soft return from the street behind the neck. As the wave rolls
  // over, the facing fibres pass through its reflection together.
  const rear = smoothstep(-0.077, -0.162, positionLocal.z);
  const twist = dot(tangent, view.add(vec3(-0.39, 0.18, -0.811)).normalize());
  const silk = exp(twist.add(0.126).abs().pow(2).mul(-18))
    .mul(comb.g.mul(0.637).add(0.523)).mul(0.214).add(0.139);
  const mantle = vec3(0.958, 0.496, 0.247).mul(silk).mul(rear).mul(lightPath.mul(0.522).add(0.599)).mul(roots)
    .mul(pigment).mul(fineHair.mul(-0.714).add(0.936)).mul(lock.z).mul(smoothstep(0.183, 0.038, height));
  // In the countershot the hot horizon is on the other side of the
  // skull. The dark occiput reads through the curls below the crown.
  const contour = smoothstep(0.072, 0.151, abs(positionLocal.x).add(height.mul(0.248)))
    .max(smoothstep(0.061, 0.142, height));
  const occluded = smoothstep(-0.175, 0.079, height).mul(0.365).add(0.336);
  const gold = vec3(1.71, 0.902, 0.481).mul(contour).mul(reverse).mul(scatter.mul(0.189).add(0.055))
    .mul(fineHair.add(0.641)).mul(split.mul(0.819).add(0.253)).mul(glint.mul(0.591).add(0.398));
  // Backlit locks in the opening dolly. Test a ray towards the sun in
  // skull space. Its closest approach to an ellipsoid gives both the
  // moving penumbra of the head and the light escaping over the temple.
  const street = smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, motion.x);
  const crisis = smoothstep(SHOT_TIME.WEIGHT - 0.136, SHOT_TIME.WEIGHT, motion.x)
    .mul(smoothstep(SHOT_TIME.RELEASE, SHOT_TIME.RELEASE - 0.056, motion.x));
  const lowSun = mix(vec3(-0.108, 0.154, -0.982), vec3(0.103, 0.171, -0.979), crisis);
  const inverse = vec3(9.78, 8.19, 7.61);
  const origin = positionLocal.sub(vec3(0, 0.031, -0.011)).mul(inverse);
  const towardSun = modelWorldMatrixInverse.mul(vec4(lowSun, 0)).xyz.mul(inverse).normalize();
  const gap = vertexStage(length(origin.sub(towardSun.mul(dot(origin, towardSun).min(0)))));
  // As he looks over his shoulder the light passes behind his head.
  // Limit it to the windward half of the silhouette in world space.
  const windward = vertexStage(modelWorldMatrix.mul(vec4(positionLocal, 0)).x);
  const frost = smoothstep(-0.003, -0.057, windward).mul(smoothstep(-0.154, -0.014, height));
  const launch = smoothstep(SHOT_TIME.RELEASE - 0.095, SHOT_TIME.RELEASE + 1.14, motion.x);
  const windLight = frost.mul(crisis.add(launch.mul(0.313)));
  const storm = smoothstep(SHOT_TIME.FAIL - 0.391, SHOT_TIME.FAIL + 0.904, motion.x)
    .mul(crisis.add(launch.mul(0.86)));
  const direct = smoothstep(-0.027, -0.137, positionLocal.x).mul(smoothstep(-0.171, 0.013, height));
  const expose = smoothstep(0.87, 1.252, gap).mul(direct.mul(street).add(windLight.mul(1.641)));
  const beam = dot(tangent, lowSun).add(bundle.mul(0.067)).add(seed.sub(0.5).mul(0.192));
  const white = exp(beam.add(0.094).abs().pow(2).mul(-117.8));
  const flare = exp(beam.abs().pow(2).mul(-7.93));
  const straw = mix(comb.r.mul(0.81).add(0.019).mul(streak), seed.mul(0.39).add(0.61), fineHair);
  const broad = vec3(1.37, 0.589, 0.177).mul(flare.mul(0.711).add(0.047));
  const hot = vec3(5.831, 3.191, 1.846).mul(white).mul(fineHair.mul(0.611).add(0.399));
  // Select a few continuous fibres that catch the source through
  // the full turn of a lock. Keep other lengths darker behind them.
  const glimmer = smoothstep(0.636, 0.953, seed).mul(fineHair.mul(0.438).add(0.467));
  const occlusion = lightPath.pow(1.517).mul(0.99).add(0.023);
  const flash = vec3(6.96, 4.01, 1.946).mul(flare.pow(1.33)).mul(glimmer);
  const accent = flash.mul(lightPath.mul(0.957).add(0.176));
  const scatterAngle = smoothstep(0.54, -0.74, dot(view, lowSun)).mul(0.77).add(0.23);
  const sunlit = broad.add(hot).mul(occlusion).add(accent).mul(expose).mul(straw).mul(roots)
    .mul(scatterAngle).mul(seed.mul(0.97).add(0.548)).mul(mix(vec3(1), vec3(1.525, 1.041, 0.781), crisis));
  // During the reply the face is the source. Narrow the lobes along
  // the thick locks, letting only the outer threads catch the sky.
  const reply = smoothstep(SHOT_TIME.EYES - 0.26, SHOT_TIME.EYES, motion.x)
    .mul(smoothstep(SHOT_TIME.OPEN + 0.39, SHOT_TIME.OPEN, motion.x));
  const skyGap = smoothstep(0.137, 0.277, abs(positionLocal.x)).mul(0.524);
  const wetDye = lightPath.pow(1.14).mul(0.221).add(0.194).add(skyGap).add(gloss.mul(0.472));
  const glimmering = vec3(0.834, 0.584, 0.335).mul(white).mul(pigment).mul(roll)
    .mul(fineHair.mul(-0.683).add(0.781)).mul(open).mul(reply);
  // Backlit wet hair groups into dark clumps. Direct reflection still
  // catches along a few fibres on each bend and across the tips.
  const rain = mix(vec3(0.354, 0.324, 0.416), vec3(0.83, 0.776, 0.873),
    seed.pow(2.856).mul(0.576).add(fineHair.mul(0.281)).add(white.mul(0.491)).min(1));
  const crownLight = smoothstep(0.052, 0.173, height).mul(expose.add(frost.mul(0.611)).add(0.146));
  const brushed = vec3(1.724, 0.774, 0.242).mul(glimmer.pow(1.58)).mul(crownLight)
    .mul(launch).mul(smoothstep(0.13, 0.48, s)).mul(roll.add(0.4)).mul(straw);
  const rimlet = glimmer.mul(lightPath.mul(0.721).add(0.384)).mul(storm)
    .mul(flare.pow(4.6)).mul(frost.oneMinus().mul(0.857).add(0.716)).mul(straw);
  // A cool, narrow sky reflection on the turn of each curl. Keep
  // the recesses between clumps dark where the wet ends overlap.
  const bank = smoothstep(-0.038, -0.143, positionLocal.z);
  const ends = smoothstep(0.122, -0.084, height);
  const mass = bank.mul(ends.mul(0.457).add(0.541)).mul(reverse.mul(-0.163).add(1));
  const tint = vec3(0.374, 0.427, 0.542).add(vec3(0.407, 0.421, 0.476).mul(lightPath))
    .mul(seed.mul(0.336).add(0.748));
  const specular = vec3(0.479, 0.381, 0.288).mul(roll.pow(3)).mul(streak).mul(comb.r)
    .mul(bank).mul(top.mul(-0.49).add(1)).mul(lightPath.mul(0.821).add(0.164)).mul(fineHair.mul(-0.76).add(1));
  // The key just clears the high point of the parting. Catch only the
  // exposed fibres before it slides below the crown in the next shot.
  const partShadow = smoothstep(0.027, -0.07, positionLocal.x);
  const crown = top.mul(street).mul(smoothstep(-0.08, 0.071, positionLocal.z))
    .mul(partShadow.mul(0.767).add(0.208)).mul(lightPath.mul(0.787).add(0.261));
  const filaments = fineHair.mul(0.784).add(pigment.mul(0.747)).mul(seed.mul(0.774).add(0.48));
  const crest = vec3(4.41, 2.657, 1.68).mul(glint.mul(1.11).add(roll.mul(0.142)).add(0.036))
    .mul(filaments).mul(crown).mul(smoothstep(0.047, 0.278, s));
  const softLight = vec3(0.389, 0.315, 0.267).mul(roll.pow(3.21).add(0.089)).mul(streak).mul(comb.r)
    .mul(street).mul(smoothstep(-0.026, 0.079, positionLocal.x)).mul(roots)
    .mul(smoothstep(-0.162, 0.053, positionLocal.z)).mul(1.453);
  // A damp lock has a dark body. The narrow, secondary reflection
  // follows individual cuticles along its turn, with a different tilt
  // on either side of the parting.
  const exposed = smoothstep(0.135, 0.188, positionLocal.mul(vec3(1.13, 1.18, 1)).length());
  const wet = bank.mul(street).mul(fineHair.mul(-0.74).add(1));
  const tilt = dot(tangent, view.add(vec3(0.294, 0.659, -0.626)).normalize())
    .add(seed.mul(0.169)).sub(0.13).add(comb.g.sub(0.5).mul(0.356));
  const silkRay = exp(tilt.mul(tilt).mul(-43)).mul(exposed).mul(wet).mul(roots)
    .mul(lightPath.mul(0.774).add(0.154)).mul(streak).mul(comb.r);
  const low = mix(vec3(1), vec3(0.799, 0.782, 0.882).mul(exposed.mul(0.524).add(0.588)), wet);
  // Light returns from the sky towards the shaded temple. Let a few
  // filaments glint while retaining the dark gap between the locks.
  const frame = smoothstep(0.029, 0.079, positionLocal.x)
    .mul(smoothstep(-0.109, 0.016, positionLocal.z)).mul(smoothstep(-0.103, 0.024, height));
  const returnLight = vec3(0.294, 0.219, 0.193).mul(frame).mul(street).mul(roots)
    .mul(roll.add(0.416)).mul(pigment).mul(streak).mul(fineHair.mul(-0.62).add(1));
  // A cool reflection along the temple loses most of its energy in
  // the wet bundle. Only individual fibres facing the sky flash white.
  const catchlight = smoothstep(0.623, 0.984, comb.r.mul(0.74).add(seed.mul(0.29)).add(grain.r.mul(0.452)));
  const film = catchlight.mul(roll.mul(0.48).add(0.166)).add(0.266);
  const gleam = vec3(0.811, 0.654, 0.569).mul(film);
  const shaded = smoothstep(0.016, 0.065, positionLocal.x)
    .mul(smoothstep(-0.109, 0.013, positionLocal.z)).mul(smoothstep(-0.14, 0.005, height)).mul(street)
    .mul(fineHair.mul(-0.44).add(1));
  const damp = mix(vec3(1), vec3(0.648, 0.618, 0.57), shaded);
  // On the shaded side the window catches the turns of the large
  // waves. A second highlight skims the damp individual strands.
  const templeWave = smoothstep(0.103, 0.162, positionLocal.x)
    .mul(smoothstep(-0.177, -0.08, positionLocal.z)).mul(smoothstep(-0.115, 0.021, height));
  const streaks = templeWave.max(smoothstep(0.097, 0.159, height)
    .mul(smoothstep(0.012, 0.074, positionLocal.x)));
  const slope = dot(tangent, view.add(vec3(0.551, 0.894, -0.362)).normalize())
    .add(comb.g.sub(0.5).mul(0.281)).add(seed.sub(0.5).mul(0.22));
  const skim = exp(slope.mul(slope).mul(-14)).add(0.083)
    .add(exp(slope.add(0.123).abs().pow(2).mul(-142)).mul(1.462));
  const amber = vec3(0.478, 0.237, 0.124).mul(streaks).mul(street)
    .mul(skim).mul(pigment).mul(streak).mul(fineHair.mul(-0.632).add(0.813));
  // Broad illumination across the outer layer of a wet wave. The dark
  // gaps below it still receive skylight, but not the full street key.
  const ocean = smoothstep(0.022, -0.144, positionLocal.z).max(away.mul(0.729))
    .mul(street.mul(0.99).add(reverse.mul(0.74)));
  const trough = smoothstep(0.197, 0.079, abs(positionLocal.x));
  const field = smoothstep(0.68, 0.967, lightPath);
  const energy = ocean.mul(trough.mul(0.576).add(0.391)).mul(fineHair.mul(-0.233).add(1));
  const cut = energy.mul(0.437).mul(field.mul(-0.38).add(0.856)).oneMinus().clamp(0.123, 1);
  const skyward = smoothstep(0.006, 0.125, height).mul(smoothstep(-0.139, 0.008, positionLocal.x));
  const west = smoothstep(0.028, 0.159, positionLocal.x);
  const diffuseSky = skyward.add(west.mul(0.47));
  const rimAngle = dot(tangent, view.add(vec3(0.316, 0.814, 0.38)).normalize())
    .add(seed.sub(0.5).mul(0.153)).add(comb.g.sub(0.5).mul(0.13));
  const cool = rimAngle.abs().pow(2).mul(-51).exp().mul(0.623).add(roll.mul(0.069).add(0.117));
  const bounce = vec3(0.186, 0.279, 0.448).mul(ocean).mul(diffuseSky)
    .mul(roots).mul(cool).mul(field.mul(0.719).add(0.377)).mul(pigment.mul(0.56).add(0.43));
  const breeze = smoothstep(-0.019, -0.156, positionLocal.x);
  const signal = dot(tangent, view.add(vec3(-0.782, 0.314, 0.368)).normalize())
    .add(seed.mul(0.207).sub(0.087)).add(bundle.mul(0.079));
  const flicker = exp(signal.abs().pow(2).mul(-99)).add(0.134);
  const through = breeze.mul(roots).mul(ocean).mul(roll.mul(0.419).add(field.mul(0.51)).add(0.331));
  const margin = vec3(0.967, 0.419, 0.152).mul(through)
    .mul(flicker.mul(0.637).add(0.167)).mul(fineHair.mul(0.613).add(pigment.mul(0.467)).add(0.418));
  const emberGlow = vec3(0.044, 0.019, 0.009).mul(ocean).mul(roots).mul(lightPath.mul(0.418).add(0.529))
    .mul(trough).mul(smoothstep(0.121, -0.027, height).mul(0.734).add(0.62));
  const frontRidge = smoothstep(0.031, 0.11, positionLocal.z).mul(smoothstep(-0.027, 0.089, height)).mul(street);
  const wisp = exp(dot(tangent, lowSun).add(seed.sub(0.5).mul(0.196)).abs().pow(2).mul(-89));
  const accentWisp = vec3(1.37, 0.712, 0.312).mul(fineHair).mul(frontRidge).mul(roots)
    .mul(smoothstep(-0.014, -0.076, positionLocal.x)).mul(wisp.mul(1.28).add(0.226)).mul(0.769);
  const flareWisp = smoothstep(0.036, 0.137, height).mul(fineHair).mul(street)
    .mul(smoothstep(-0.126, 0.017, positionLocal.z));
  const hairsheen = mix(1, wisp.mul(2.16).add(seed.mul(0.326)).add(0.093), flareWisp.mul(0.829));
  // The thinner flyaways clear the forehead by a few millimetres. Light
  // from the far side grazes only the ones high above the brow.
  const overBrow = smoothstep(0.103, 0.121, positionLocal.z).mul(fineHair)
    .mul(smoothstep(0.116, 0.065, height)).mul(smoothstep(-0.104, -0.051, height));
  const high = smoothstep(0.124, 0.144, positionLocal.z);
  const lowFibre = smoothstep(0.014, -0.047, positionLocal.x);
  const amberThread = smoothstep(0.104, 0.142, positionLocal.z).mul(high)
    .mul(fineHair).mul(smoothstep(0.012, -0.003, positionLocal.x)).mul(street);
  const warm = vec3(3.43, 1.916, 0.878).mul(high).mul(roll.mul(0.478).add(0.558))
    .mul(overBrow).mul(lowFibre).mul(street).mul(seed.mul(0.66).add(0.36));
  const border = smoothstep(-0.031, -0.112, positionLocal.x).mul(street).mul(roots);
  const hotTip = vec3(2.71, 1.682, 1.083).mul(border).mul(lightPath).mul(fineHair)
    .mul(wisp.mul(1.27).add(0.264)).mul(glimmer.add(0.418));
  // Light from the sky reaches the parting over the brow. Two sources
  // spread across the visible hemisphere. The warm reflection from
  // the ground is softer than the glints in the curls above the ear.
  const day = smoothstep(SHOT_TIME.STREET - 0.6, SHOT_TIME.STREET, motion.x).mul(street);
  const shadedSide = smoothstep(-0.027, 0.049, positionLocal.x);
  const arc = dot(tangent, view.add(vec3(0.65, 0.735, -0.216)).normalize())
    .add(seed.mul(0.118).sub(0.042)).add(comb.g.sub(0.5).mul(0.178));
  const spec = arc.mul(arc).mul(-68).exp().mul(0.532).add(0.124);
  const grey = vec3(0.083, 0.129, 0.214).mul(day)
    .mul(shadedSide.mul(0.782).add(0.363)).mul(roots.mul(0.672).add(0.396))
    .mul(spec.mul(0.391).add(0.258)).mul(smoothstep(-0.1, 0.06, height).mul(0.618).add(0.382));
  const window = vec3(0.518, 0.389, 0.26).mul(day).mul(shadedSide)
    .mul(pigment).mul(spec).mul(seed.mul(0.697).add(0.396)).mul(streak).mul(roots);
  const scattered = vec3(0.193, 0.12, 0.086).mul(day).mul(shadedSide)
    .mul(ends).mul(smoothstep(0.117, 0.174, positionLocal.x).mul(0.793).add(0.207))
    .mul(pigment).mul(lightPath.mul(0.651).add(0.38));
  const shadeReturn = smoothstep(0.064, 0.156, positionLocal.y);
  const canopy = shadeReturn.mul(0.491).add(0.509);
  const under = smoothstep(0.028, -0.082, positionLocal.z);
  const lee = grey.mul(0.374).add(window.mul(0.173)).add(scattered.mul(0.618))
    .mul(under.mul(-0.49).add(1)).mul(lightPath.mul(0.47).add(0.653));
  // The key just grazes the crest. Away from the edge the undercoat sees
  // a broader area of blue sky as the head lifts out of shadow.
  const rollEdge = smoothstep(0.036, 0.134, positionLocal.z).max(shadeReturn);
  const lowBlue = vec3(0.017, 0.068, 0.142).mul(rollEdge).mul(day)
    .mul(smoothstep(-0.066, 0.018, positionLocal.x)).mul(roots.mul(0.72).add(0.36));
  const crestSheen = vec3(1.42, 0.941, 0.576).mul(shadeReturn).mul(day)
    .mul(smoothstep(0.096, -0.021, positionLocal.x)).mul(smoothstep(-0.126, 0.031, positionLocal.z))
    .mul(roots).mul(lightPath.mul(0.737).add(0.314)).mul(pigment)
    .mul(spec.add(glint.mul(1.416)).add(roll.mul(0.278)));
  const counterRim = vec3(0.478, 0.674, 0.841).mul(day).mul(shadeReturn)
    .mul(under).mul(glint.mul(0.331).add(roll.pow(5).mul(0.814))).mul(lightPath).mul(pigment);
  const lightLeak = lowBlue.mul(0.172).add(crestSheen.mul(1.214)).add(counterRim.mul(0.38));
  const slip = vec3(0.618, 0.548, 0.436).mul(under)
    .mul(day).mul(fineHair).mul(smoothstep(0.045, 0.163, positionLocal.x))
    .mul(canopy).mul(glint.mul(0.294).add(0.191)).mul(1.374).mul(roots);
  const opened = overBrow.oneMinus().mul(density.mul(0.425).add(0.576));
  // The low sun skims the profile through gaps between the curls. Only
  // transmit the bright rim where the fibre clears both ellipsoids.
  const sight = eye.sub(positionLocal).mul(inverse).normalize();
  const clearance = vertexStage(length(origin.sub(sight.mul(dot(origin, sight)))));
  const sideView = vertexStage(smoothstep(0.31, 0.913, abs(eye.x.div(length(eye)))));
  const outer = smoothstep(0.804, 1.232, clearance);
  const borderLight = outer.mul(smoothstep(0.831, 1.112, gap)).mul(day)
    .mul(sideView.mul(1.09).add(0.017)).mul(lightPath.mul(0.86).add(0.151));
  const horizon = smoothstep(0.054, -0.137, positionLocal.z);
  const pearl = smoothstep(0.021, 0.121, height).mul(smoothstep(-0.109, -0.02, positionLocal.z));
  const chinLift = smoothstep(-0.032, 0.097, height);
  const tipTone = chinLift.mul(1.7359).add(0.4287);
  const solar = vec3(1.717, 0.797, 0.317).mul(glint.mul(2.94).add(white.mul(1.887)).add(roll.mul(0.463)).add(0.232))
    .mul(straw.mul(0.731).add(0.361)).mul(roots).mul(borderLight)
    .mul(fineHair.mul(1.419).add(0.298)).mul(mix(2.526, tipTone, horizon)).mul(pearl.mul(0.801).add(1));
  const looseArc = dot(tangent, view.add(vec3(0.176, 0.621, -0.738)).normalize())
    .add(seed.mul(0.26).sub(0.111));
  const fibresRim = exp(looseArc.mul(looseArc).mul(-43));
  const bankDay = day.mul(smoothstep(-0.174, -0.023, positionLocal.z)).mul(roots);
  const scatterGold = vec3(0.784, 0.418, 0.177).mul(bankDay).mul(fineHair)
    .mul(flare.mul(0.621).add(0.137)).mul(lightPath.mul(0.73).add(0.23))
    .mul(fibresRim.mul(1.531).add(0.461)).mul(1.378)
    .mul(smoothstep(-0.15, 0.051, positionLocal.x).mul(0.587).add(0.47));
  const haloLine = smoothstep(0.021, 0.121, height).mul(smoothstep(-0.122, -0.048, positionLocal.z))
    .mul(outer).mul(day).mul(roots).mul(fineHair).mul(lightPath.mul(0.872).add(0.125));
  const fringeLight = vec3(2.94, 1.357, 0.559).mul(haloLine)
    .mul(fibresRim.mul(2.751).add(0.167)).mul(0.746)
    .mul(smoothstep(-0.119, 0.034, positionLocal.x).mul(0.846).add(0.19));
  const hiding = smoothstep(0.072, 0.128, height).mul(smoothstep(-0.083, 0.077, positionLocal.z))
    .add(smoothstep(0.034, 0.11, abs(positionLocal.x)).mul(smoothstep(0.018, 0.039, height)).mul(0.691)).min(1);
  const innerLoss = mix(vec3(1), vec3(0.242, 0.322, 0.411),
    hiding.mul(outer.oneMinus()).mul(day).mul(0.464).mul(roots.mul(-0.443).add(1.19)));
  function lightCrown() {
    // Damp hair darkens below the crest. Separate the light carried by
    // a clear filament from the reflection of a whole clump of wet hair.
    const behind = under.mul(day.mul(away.pow(1.47)).add(reverse.mul(0.493))).mul(roots.mul(0.52).add(0.478));
    const penumbra = smoothstep(0.002, -0.121, positionLocal.x);
    const goldTint = vec3(1.034, 0.948, 0.914);
    const darkEdge = smoothstep(0.031, 0.128, positionLocal.x);
    const dye = mix(vec3(0.984, 1.004, 0.923), goldTint, penumbra);
    const shadowed = mix(1, lightPath.pow(1.84), 0.257);
    const absorb = mix(1.125, 0.436, penumbra).mul(mix(shadowed, 1, penumbra.mul(0.21)));
    const highlight = fineHair.mul(outer).mul(0.249).add(1);
    const dampLock = smoothstep(0.045, 0.14, height).mul(fineHair.oneMinus()).mul(penumbra.oneMinus());
    const wetGold = mix(vec3(1), vec3(0.793, 0.533, 0.34), dampLock.mul(0.714));
    const shadeGain = mix(1, 0.611, darkEdge);
    const pigmentGain = mix(vec3(1), dye.mul(absorb).mul(highlight).mul(wetGold).mul(shadeGain), behind);
    const fill = vec3(0.009, 0.012, 0.017).mul(behind).mul(penumbra.mul(-0.74).add(1))
      .mul(outer.mul(0.881).add(0.551)).mul(roots).mul(roll.mul(0.634).add(0.373));
    const centreWave = smoothstep(0.114, 0.058, abs(positionLocal.x)).mul(smoothstep(-0.122, -0.184, positionLocal.z))
      .mul(smoothstep(0.117, 0.057, height)).mul(smoothstep(-0.064, 0.028, height));
    const narrowBeam = centreWave.mul(behind).mul(0.812).mul(streak).mul(smoothstep(0.016, 0.329, lightPath));
    const sunStripe = vec3(0.11, 0.078, 0.056).mul(narrowBeam).mul(roll.mul(0.687).add(0.25));
    const separation = mix(1, comb.r.mul(1.38).add(grain.r.mul(0.752)).add(0.414).clamp(0.42, 1.856), behind.mul(0.627));
    // The compressed inner locks absorb the blue return. The narrow,
    // longer strands above them can carry it to their tips.
    const crestHeight = smoothstep(-0.141, -0.216, positionLocal.z);
    const heightGain = smoothstep(0.047, 0.142, height).mul(0.27).add(0.73);
    const shell = mix(0.409, 1, crestHeight).mul(heightGain);
    const trace = mix(seed.mul(0.76).add(0.541), 1, fineHair);
    const tintLock = mix(1, shell.mul(trace).mul(1.476), behind.mul(fineHair.oneMinus()));
    const fineLight = vec3(0.49, 0.273, 0.143).mul(fineHair).mul(behind).mul(roots).mul(0.228)
      .mul(roll.mul(0.594).add(glint.mul(2.346)).add(0.216)).mul(lightPath.mul(0.741).add(0.393));
    const fringeGain = mix(1, 1.104, behind.mul(fineHair));
    const ridge = smoothstep(-0.174, -0.216, positionLocal.z).mul(smoothstep(-0.061, 0.022, height));
    const upperBank = smoothstep(0.051, 0.125, height).mul(smoothstep(-0.131, -0.182, positionLocal.z));
    const caught = ridge.mul(0.941).add(upperBank.mul(0.721)).mul(behind).mul(penumbra.oneMinus());
    const beamAngle = dot(tangent, view.add(vec3(0.221, 0.937, -0.137)).normalize())
      .add(comb.g.sub(0.5).mul(0.37)).add(seed.sub(0.59).mul(0.221));
    const vertical = beamAngle.mul(beamAngle).mul(-18).exp();
    const spark = vec3(0.328, 0.205, 0.114).mul(caught).mul(vertical.mul(0.892).add(0.173))
      .mul(streak).mul(fineHair.mul(0.34).add(0.891)).mul(pigment).mul(0.391);
    const frostCrown = smoothstep(0.076, 0.157, height).mul(smoothstep(-0.092, -0.153, positionLocal.z));
    const frostHue = vec3(0.094, 0.155, 0.231).mul(frostCrown).mul(behind).mul(1.256).mul(roots)
      .mul(seed.mul(0.71).add(0.21)).mul(glint.mul(0.784).add(roll.mul(0.251))).mul(streak);
    const lowCurls = smoothstep(0.044, -0.091, height).mul(penumbra.mul(-0.631).add(1));
    const falloff = mix(1, 0.771, lowCurls.mul(behind));

    // Close to a transmitted rim the bright filaments share light with
    // their neighbours. A damp clump keeps most of it on the outside.
    const scatteredRim = smoothstep(0.009, -0.162, positionLocal.x).mul(behind);
    const scatterRatio = scatteredRim.mul(0.657);
    const honey = vec3(0.521, 0.278, 0.179).mul(roots)
      .mul(upperBank.mul(0.538).add(0.823)).mul(streak.mul(0.307).add(0.668));
    const blueHour = smoothstep(0.038, 0.142, positionLocal.x).mul(behind);
    const silver = vec3(0.038, 0.032, 0.029).mul(blueHour).mul(roots)
      .mul(outer.mul(0.721).add(0.217)).mul(streak.mul(0.689).add(0.271));
    const coldSun = vec3(0.059, 0.101, 0.155).mul(smoothstep(0.089, 0.151, height))
      .mul(behind).mul(roll.pow(3.4)).mul(0.522).mul(streak).mul(roots).mul(lightPath);
    // The countershot sees the sun through the outermost fibres.
    // Clear the projected skull before spreading it along the tips.
    const sunAngle = dot(tangent, sun.add(view).normalize()).add(seed.sub(0.53).mul(0.215));
    const corona = smoothstep(0.831, 1.32, clearance).mul(smoothstep(0.011, 0.134, positionLocal.x))
      .add(smoothstep(0.072, 0.169, positionLocal.y).mul(0.229))
      .mul(lightPath.mul(0.749).add(0.264)).mul(reverse).mul(roots);
    const copper = vec3(1.62, 0.819, 0.321)
      .mul(sunAngle.mul(sunAngle).mul(-19).exp().mul(1.684).add(0.327))
      .mul(fineHair.mul(1.29).add(0.436)).mul(streak).mul(corona).mul(4.281);
    const horizonBeam = dot(tangent, sun).abs();
    const scatterTop = smoothstep(0.048, 0.173, height).mul(smoothstep(-0.141, 0.109, positionLocal.x))
      .mul(smoothstep(0.774, 1.048, clearance).mul(0.614).add(0.399)).mul(reverse).mul(roots);
    const gleaming = vec3(1.13, 0.614, 0.253).mul(scatterTop).mul(lightPath.mul(0.571).add(0.462))
      .mul(exp(horizonBeam.mul(horizonBeam).mul(-17)).mul(1.173).add(0.267))
      .mul(fineHair.mul(1.24).add(0.542)).mul(pigment).mul(streak).mul(4.13);
    const farRay = smoothstep(-0.027, 0.164, positionLocal.x).mul(reverse).mul(roots);
    const goldEdge = vec3(1.121, 0.688, 0.328).mul(farRay).mul(fineHair.mul(1.03).add(0.37))
      .mul(lightPath.mul(0.74).add(0.293)).mul(glint.mul(2.93).add(0.189)).mul(1.528);
    const steel = vec3(0.103, 0.163, 0.284).mul(reverse).mul(shadeReturn).mul(streak).mul(0.826)
      .mul(roll.mul(0.371).add(0.187)).mul(roots).mul(lightPath.mul(0.481).add(0.52));
    const wrap = honey.mul(scatterRatio).add(silver).add(coldSun).add(goldEdge).add(steel).add(copper).add(gleaming);
    const attenuation = scatterRatio.oneMinus().mul(mix(1, 0.955, reverse));
    const transmission = falloff.mul(attenuation);
    const scatter = spark.add(frostHue).mul(transmission).add(wrap).add(fill);
    // Sunlight skims a few raised hairs while the brushed layer below
    // stays in shade. The thinner ends keep a narrower specular peak.
    const facing = day.mul(smoothstep(-0.174, 0.036, positionLocal.z)).mul(away.oneMinus());
    const lifted = smoothstep(0.074, 0.156, height);
    const crest = smoothstep(-0.027, -0.084, positionLocal.x).mul(lifted.mul(0.878).add(0.122));
    const coolTemple = smoothstep(0.043, 0.102, positionLocal.x).mul(smoothstep(-0.084, 0.028, height));
    const combed = mix(0.982, 1, fineHair);
    const cuticle = mix(streak.mul(0.75).add(0.157), wisp.mul(2.56).add(seed.mul(0.56)), fineHair);
    const combLight = mix(1, lightPath.mul(0.548).add(0.414).mul(cuticle).clamp(0, 1.64), 0.472);
    const dampTop = mix(vec3(1), vec3(0.658, 0.841, 1.096), coolTemple.mul(1.017))
      .mul(mix(1, combLight.mul(combed), lifted.mul(0.73).add(0.27))).mul(crest.mul(0.641).oneMinus());
    const swept = mix(vec3(1), dampTop, facing);
    const returnSky = vec3(0.013, 0.011, 0.011)
      .mul(smoothstep(0.079, 0.023, abs(positionLocal.x))).mul(smoothstep(0.043, 0.098, positionLocal.z))
      .mul(smoothstep(0.058, 0.085, height)).mul(smoothstep(0.128, 0.087, height)).mul(facing).mul(roots);
    const shadowSky = vec3(0.025, 0.028, 0.042).mul(roots.mul(0.47).add(0.531))
      .mul(facing).mul(0.557).mul(lightPath.mul(-0.643).add(1)).mul(smoothstep(0.051, 0.117, height)).add(returnSky);
    // The second shock runs across the cuticle as a tight lobe.
    // The shaded masses stay legible in front of the bright arch.
    const strike = arcLight.xyz.sub(positionWorld).normalize();
    const arcLobe = dot(tangent, view.add(strike).normalize()).add(0.063);
    const arcStripe = exp(arcLobe.mul(arcLobe).mul(-88.16));
    const keyLine = vec3(1.16, 0.647, 0.271).mul(arcStripe).mul(arcLight.w).mul(cuticle).mul(lightPath)
      .mul(roots).mul(fineHair.mul(0.932).add(0.413)).mul(0.773);
    const contrast = arcLight.w.min(1).mul(fineHair.mul(-0.219).add(0.328)).mul(1.197).oneMinus();
    function shade(base: V3, translucent: boolean) {
      const damp = base.mul(pigmentGain).add(sunStripe);
      const spectral = translucent ? damp.mul(separation).mul(tintLock).add(fineLight) : damp.mul(tintLock);
      return spectral.mul(transmission).add(scatter).mul(swept).add(shadowSky).mul(contrast).add(keyLine);
    }
    return { shade, fringeGain, behind };
  }
  const { shade, fringeGain, behind } = lightCrown();
  const strandLight = diffuse.add(shafts).mul(scatter.mul(roots)).mul(mix(plume.mul(streak.mul(0.58).add(0.544)), 1, fineHair))
    .add(shine).add(mantle).add(sky).add(bleed.mul(0.619)).add(daylight).mul(tinted)
    .mul(mix(1, occluded.add(contour.mul(0.548)), reverse)).add(gold)
    .mul(street.mul(split).mul(-0.182).add(1)).add(sunlit)
    .mul(mix(vec3(1), vec3(0.887, 0.936, 1.073).mul(wetDye), reply)).add(glimmering)
    .mul(mix(vec3(1), vec3(0.597, 0.536, 0.633), crisis.mul(frost.oneMinus())))
    .mul(mix(vec3(1), rain, storm)).add(vec3(1.303, 0.61, 0.252).mul(rimlet)).add(brushed)
    .mul(mix(vec3(1), tint, mass)).add(specular).add(crest).add(softLight.mul(gleam))
    .mul(low).add(vec3(0.817, 0.485, 0.286).mul(silkRay)).add(returnLight.mul(gleam)).mul(damp).add(amber)
    .mul(fineHair.mul(0.208).add(middle.mul(0.106)).mul(near).oneMinus())
    .add(vec3(0.136, 0.062, 0.032).mul(tiny).mul(expose.add(0.388))).mul(cut)
    .add(bounce.mul(0.641).mul(mix(1, 0.748, behind))).add(margin.mul(1.596)).add(emberGlow.mul(0.839)).mul(hairsheen).add(accentWisp)
    .mul(mix(1, 0.169, overBrow)).add(warm.mul(amberThread.mul(1.19).add(0.617))).add(hotTip.mul(2.47))
    .add(lee.mul(opened).mul(fineHair.mul(-0.49).add(1))).add(lightLeak.mul(overBrow.oneMinus())).add(slip)
    .mul(innerLoss).add(solar).add(scatterGold).add(fringeLight);
  mat.colorNode = shade(strandLight, true);

  // Subpixel flyaways use continuous coverage instead of a binary cutout.
  // The root fades from the photographed hairline to an opaque length, so
  // intersection with the round forehead cannot leave a row of dark wedges.
  // Keep the surviving tips on the same focus plane as their roots.
  // Below the coverage threshold, leave the background depth untouched.
  const thin = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, fog: false, transparent: true, alphaTest: 0.027, depthWrite: true, forceSinglePass: true,
  }));
  thin.positionNode = mat.positionNode;
  const contact = smoothstep(0.046, 0.236, s.add(fibre.mul(0.078)));
  const strandAlpha = edge.mul(edge).oneMinus().mul(seed.mul(0.38).add(0.43))
    .mul(smoothstep(0.02, 0.23, s)).mul(smoothstep(1, 0.77, s));
  const taper = smoothstep(0.997, 0.51, s).mul(0.79).add(0.21);
  const clump = mix(smoothstep(0.195, 0.937, body), comb.a.mul(0.987).mul(density), middle)
    .mul(taper.add(rear.mul(smoothstep(0.34, 0.68, s)).mul(0.26))).mul(grain.a).mul(streak.mul(0.28).add(0.69));
  const give = bankDay.mul(shadedSide.mul(0.681).add(0.317)).mul(outer.mul(0.3).add(0.642)).mul(0.628).add(1);
  // A damp curl descends over the brow. The shorter strands stay in
  // its shade as the breeze lifts the dry ends into the sun.
  const coil = fineHair.mul(smoothstep(0.096, 0.118, positionLocal.z))
    .mul(smoothstep(0.027, 0.047, height)).mul(smoothstep(0.023, 0.036, positionLocal.x))
    .mul(smoothstep(0.174, 0.124, lock.y));
  const coilLight = vec3(0.043, 0.027, 0.013).mul(roll.add(0.12)).mul(seed.mul(0.53).add(0.378));
  thin.colorNode = mix(mat.colorNode.clamp(0, 7.6), coilLight, coil.mul(0.824));
  const fray = smoothstep(-0.017, -0.106, positionLocal.x)
    .mul(smoothstep(-0.003, 0.101, height)).mul(fineHair).mul(street);
  const loose = strandAlpha.mul(mix(1, seed.mul(1.83).add(0.074), fray.mul(0.516)))
    .mul(fringeGain).mul(give).mul(expose.mul(0.619).add(1.138)).mul(coverage.clamp(0, 1).pow(0.791))
    .mul(mix(1, 1.18, overBrow)).mul(coil.mul(0.849).add(1)).mul(amberThread.mul(0.146).add(1));
  const wetlock = smoothstep(0.179, 0.358, s).mul(smoothstep(0.999, 0.74, s)).mul(street.add(windLight.mul(0.699)));
  const coat = clump.mul(contact).mul(wetlock.mul(0.523).add(1))
    .mul(launch.mul(0.383).add(bank.mul(0.147)).add(1));
  const layer = mix(0.797, 0.724, fineHair).add(reverse.mul(0.096));
  const opacity = mix(coat.mul(aa).mul(bankDay.mul(0.214).add(1)), loose.mul(launch.mul(-0.188).add(1)), fineHair).mul(layer).clamp(0, 1);
  thin.opacityNode = opacity.mul(reply.mul(fineHair).mul(-0.428).add(1));
  // Blended filaments retain the velocity of the background in the
  // scene pass. Replace their history proportionally to actual coverage.
  renews(thin, opacity.mul(free.mul(0.496).add(0.313)));

  // The compressed oval under a damp lock provides continuous depth
  // as the camera passes edge-on to its translucent outer ribbons.
  const inner = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  inner.positionNode = mat.positionNode;
  // Rotate the broad face and the rounded edges with their tangent.
  const axis = cross(strand.xyz, bend);
  const delta = cross(axis, side);
  const face = side.add(delta).add(cross(axis, delta).div(dot(strand.xyz, bend).add(1).max(0.09)));
  const radial = vertexStage(modelWorldMatrix.mul(vec4(face, 0)).xyz).normalize();
  const windowLight = dot(radial, vec3(-0.49, 0.79, 0.36)).mul(0.385).add(0.555);
  const coord = v.add(s.mul(13).add(lock.x).sin().mul(0.028)).add(seed.mul(0.071));
  const stria = texture(lockMap, vec2(coord.mul(0.437).add(0.264), s.oneMinus())).bias(float(-0.739)).r;
  const weave = texture(fibres, vec2(coord.mul(0.212).add(0.017).add(lane.mul(0.25)), s)).bias(float(-0.817));
  const relief = stria.mul(1.81).add(weave.r.mul(0.81)).add(0.217).clamp(0.28, 1.75);
  const backlight = smoothstep(0.029, -0.149, positionLocal.x).mul(street).mul(lightPath.mul(0.61).add(0.39));
  const shadeSide = smoothstep(-0.12, 0.132, positionLocal.x);
  const diffuseLock = mix(vec3(0.069, 0.036, 0.018), vec3(0.057, 0.034, 0.02), shadeSide)
    .mul(windowLight.mul(0.53).add(0.461)).mul(lock.z.mul(0.435).add(0.627))
    .mul(roots).mul(lightPath.mul(0.72).add(0.469));
  const satin = vec3(0.048, 0.049, 0.052).mul(roll.pow(3.21)).mul(windowLight).mul(roots)
    .add(vec3(0.078, 0.042, 0.021).mul(glint.mul(windowLight)).mul(lightPath));
  const bright = vec3(0.197, 0.093, 0.039).mul(backlight.mul(windowLight.mul(0.46).add(0.335)));
  const coreLight = diffuseLock.mul(2.26).add(satin.mul(2.47)).add(bright.mul(2.51))
    .mul(relief).mul(heat.mul(0.31).add(reverse.mul(0.263)).add(1))
    .mul(mix(1, cut, 0.496)).add(bounce.mul(0.286)).add(emberGlow.mul(0.571))
    .add(margin.mul(0.559)).add(lee.mul(0.639)).mul(innerLoss).add(solar.mul(0.159));
  inner.colorNode = shade(coreLight, false);
  const hair = new THREE.Mesh(geometry, [mat, thin, inner]);
  hair.frustumCulled = false;
  head.add(hair);
  addUndercoat(fx, head, heat);
  const { mesh: rootsMesh, nape } = addHairline(fx, head, jacket, heat);

  return (time: number, fire: number, wind: number, visible: boolean) => {
    last.value.copy(motion.value);
    const reverse = smooth(time, SHOT_TIME.REVERSE - 0.75, SHOT_TIME.REVERSE + 0.42)
      * (1 - smooth(time, SHOT_TIME.IRIS, SHOT_TIME.EYES));
    const reset = solver.update(time, head, reverse, fire, visible);
    motion.value.set(time, wind, reverse, head.rotation.x);
    if (reset) last.value.copy(motion.value);
    heat.value = fire;
    nape.visible = time < SHOT_TIME.FIST || (time >= SHOT_TIME.REVERSE && time < SHOT_TIME.IRIS)
      || (time >= SHOT_TIME.WEIGHT && time < SHOT_TIME.PUSH);
    rootsMesh.visible = time < SHOT_TIME.FIST || (time >= SHOT_TIME.EYES && time < SHOT_TIME.OPEN + 0.62)
      || (time >= SHOT_TIME.WEIGHT && time < SHOT_TIME.PUSH);
  };
}
