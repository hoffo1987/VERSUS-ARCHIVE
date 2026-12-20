import * as THREE from 'three/webgpu';
import { attribute, cos, dot, mix, normalGeometry, normalView, positionGeometry, positionViewDirection, pow, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { studio, type Finishes } from './finishes';
import { Assembly, clipped, loft } from './machining';
import type { Lamp, Model, ModelFrame } from './models';
import { CASTS } from './TitleLights';

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const SEA = 0.348;
const LAND_RADIUS = 0.364;
const CLOUDS = 0.378;
type Point = [number, number];

/** Coastlines in degrees, east and north positive. Small islands are exaggerated at this scale. */
const LAND: [number, number][][] = [
  [[-168, 66], [-156, 71], [-125, 70], [-95, 73], [-82, 68], [-94, 59], [-80, 52], [-78, 62], [-64, 60], [-56, 52], [-66, 45], [-76, 37], [-81, 26], [-84, 30], [-97, 26], [-97, 19], [-88, 21], [-83, 10], [-79, 8], [-92, 14], [-105, 20], [-113, 31], [-124, 42], [-131, 55], [-152, 60], [-164, 55]],
  [[-79, 8], [-62, 11], [-50, 1], [-35, -7], [-39, -17], [-48, -27], [-57, -37], [-66, -47], [-68, -55], [-75, -50], [-72, -32], [-70, -18], [-81, -5]],
  [[-17, 15], [-16, 28], [-6, 36], [10, 37], [20, 32], [33, 31], [43, 12], [51, 12], [40, -4], [40, -16], [32, -29], [19, -35], [12, -18], [9, 3], [-8, 5]],
  [[-9, 37], [-9, 44], [-1, 47], [5, 53], [9, 57], [6, 62], [20, 70], [40, 67], [68, 73], [104, 78], [140, 73], [180, 69], [162, 60], [156, 52], [140, 54], [135, 44], [127, 36], [121, 30], [110, 20], [106, 10], [103, 2], [98, 15], [88, 22], [80, 8], [72, 21], [60, 25], [56, 17], [44, 12], [35, 29], [36, 36], [27, 37], [22, 37], [14, 45], [16, 39], [8, 44]],
  [[114, -22], [122, -18], [131, -11], [137, -16], [142, -11], [153, -26], [150, -38], [140, -38], [130, -32], [115, -35]],
  [[-54, 60], [-44, 60], [-20, 70], [-22, 81], [-50, 82], [-70, 77]],
  [[95, 5], [106, -6], [120, -9], [118, 4], [109, 2]],
  [[131, 31], [141, 36], [144, 44], [140, 41], [136, 35]],
  [[-6, 50], [1, 52], [-3, 59], [-6, 56]],
  [[44, -16], [50, -15], [47, -25]],
  [[131, -2], [150, -9], [143, -8], [135, -5]],
  [[-24, 64], [-20, 67], [-13, 65], [-19, 63]],
  [[166, -35], [178, -39], [169, -47]],
];

function globePoint(lon: number, lat: number, radius: number): THREE.Vector3 {
  const d = Math.cos(lat * RAD) * radius;
  return new THREE.Vector3(Math.sin(lon * RAD) * d, Math.sin(lat * RAD) * radius, Math.cos(lon * RAD) * d);
}

/**
 * Cut the continents out of a second sphere. Bisecting the longest edge also splits the
 * neighbour's edge at the same place. Keep each chord above the sea, even across Eurasia.
 */
function continents(): THREE.BufferGeometry {
  const positions: number[] = [];
  const tones: number[] = [];
  const edge = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function vertex([x, y]: Point, side = false, radius = LAND_RADIUS): void {
    // Broad folds in the raised enamel catch moving highlights. The walls share the
    // heights of the faces at the coast, so the relief remains watertight in profile.
    const h = Math.sin((x + y) * RAD * 5) * Math.cos((y - x) * RAD * 3);
    const ridge = (1 - Math.abs(h)) ** 3;
    const p = globePoint(x, y, radius + (radius === LAND_RADIUS ? 0.008 * ridge : 0));
    positions.push(p.x, p.y, p.z);
    const green = 0.5 + 0.5 * Math.sin((x - 3 * y) * RAD);
    if (side) tones.push(0.004, 0.19, 0.2);
    else if (y < -62 || y > 70) tones.push(0.56, 0.82, 0.89);
    else tones.push(0.016 + 0.14 * green + 0.06 * ridge, 0.5 + 0.22 * ridge, 0.36 - 0.31 * green);
  }

  const maxEdge = 14 ** 2;
  function face(a: Point, b: Point, c: Point): void {
    const ab = edge(a, b), bc = edge(b, c), ca = edge(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= maxEdge) {
      vertex(a);
      vertex(b);
      vertex(c);
      return;
    }
    const [p, q, r] = longest === ab ? [a, b, c] : longest === bc ? [b, c, a] : [c, a, b];
    const m = mid(p, q);
    face(p, m, r);
    face(m, q, r);
  }
  function cliff(a: Point, b: Point): void {
    if (edge(a, b) > maxEdge) {
      const m = mid(a, b);
      cliff(a, m);
      cliff(m, b);
      return;
    }
    vertex(a, true);
    vertex(a, true, SEA - 0.006);
    vertex(b, true);
    vertex(b, true);
    vertex(a, true, SEA - 0.006);
    vertex(b, true, SEA - 0.006);
  }
  for (const shape of LAND) {
    const flat = shape.map(([x, y]) => new THREE.Vector2(x, y));
    const reverse = THREE.ShapeUtils.isClockWise(flat);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) face(shape[a]!, shape[b]!, shape[c]!);
    shape.forEach((p, i) => {
      const next = shape[(i + 1) % shape.length]!;
      if (reverse) cliff(next, p);
      else cliff(p, next);
    });
  }
  // The southern ice cap crosses the date line. Join its pieces directly to the pole.
  const coast = (x: number): Point => [x, -72 + Math.sin(x * RAD * 3) * 4];
  for (let x = -180; x < 180; x += 10) {
    const a = coast(x);
    const b = coast(x + 10);
    vertex(b);
    vertex(a);
    vertex([x, -90]);
    cliff(b, a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('tint', new THREE.Float32BufferAttribute(tones, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The lit crests of the cloud banks rise above two curling, scalloped edges. */
function cloudBanks(): THREE.BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  const banks = [
    [-173, 47, 43, 9], [-136, 19, 31, 6], [-162, -29, 63, 8], [-95, 56, 38, 7],
    [-87, -5, 35, 6], [-55, -34, 49, 8], [-47, 34, 56, 9], [-42, 26, 22, 4],
    [-26, -6, 28, 6], [12, 49, 52, 7], [25, -34, 58, 8], [48, 21, 28, 5],
    [73, -8, 41, 7], [96, 39, 49, 8], [127, -44, 44, 6], [145, 12, 32, 5],
  ];
  for (const [x, y, length, width] of banks) {
    const start = points.length / 3;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const lat = y + 4 * Math.sin(5 * t + x * RAD) + 6 * (t - 0.5);
      const h = Math.sin(t * Math.PI) ** 0.72 * width;
      const lon = x + t * length;
      points.push(...globePoint(lon, lat - h * 0.34, CLOUDS).toArray());
      points.push(...globePoint(lon, lat, CLOUDS + h * 0.00094).toArray());
      points.push(...globePoint(lon, lat + h * (0.48 + 0.23 * Math.sin(21 * t + y)), CLOUDS).toArray());
      if (i) for (let a = start + i * 3; a < start + i * 3 + 2; a++) {
        index.push(a - 3, a, a - 2, a - 2, a, a + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

interface Satellite {
  body: THREE.Group;
  dish: THREE.Group;
  feed: THREE.Vector3;
}

/** Hinged solar wings, an octagonal bus and a ceramic parabola with a coloured feed. */
function satellite(f: Finishes, tint: THREE.Color, flash: THREE.UniformNode<'float', number>): Satellite {
  const panel = new THREE.MeshStandardNodeMaterial({ color: tint, metalness: 0.44, roughness: 0.28 });
  panel.lightsNode = f.inner;
  panel.emissiveNode = uniform(tint).mul(flash);
  panel.name = 'online-solar-cells';
  const white = new THREE.MeshStandardNodeMaterial({ color: '#FBF7EC', emissive: '#515865', metalness: 0.29, roughness: 0.32 });
  white.lightsNode = f.inner;
  white.name = 'online-ceramic';
  const group = new THREE.Group();
  const parts = new Assembly();
  // Broad bevels and two inlaid dividers stay legible on a wing only six pixels across.
  parts.add(new THREE.CylinderGeometry(0.014, 0.014, 0.224, 8).rotateZ(Math.PI / 2), f.brass);
  for (const sign of [-1, 1]) {
    const x = sign * 0.133;
    const frame = clipped(0.126, 0.102, 0.012, 0.003);
    parts.add(loft(frame, [[-0.004, -0.015], [0, -0.009], [0, 0.009], [-0.006, 0.014]], { cap: true, segs: 1 }), f.brass, x);
    for (const dx of [-0.037, 0, 0.037]) {
      parts.add(new THREE.BoxGeometry(0.033, 0.084, 0.009), panel, x + dx, 0, 0.018);
    }
    parts.add(new THREE.BoxGeometry(0.109, 0.005, 0.003), white, x, 0, 0.023);
  }
  parts.add(new THREE.CylinderGeometry(0.061, 0.054, 0.127, 8), f.brass, 0, -0.006);
  parts.add(new THREE.CylinderGeometry(0.055, 0.042, 0.03, 8), panel, 0, -0.067);
  parts.add(new THREE.CylinderGeometry(0.042, 0.051, 0.015, 8), white, 0, -0.085);

  parts.into(group, CASTS, 2.4);

  // The antenna swivels as one machined piece. Bake each finish into its vertices so
  // the extra moving joint costs just one draw per satellite, even with its feed lit.
  const head = new THREE.Group();
  head.position.set(0, 0.049, 0.059);
  group.add(head);
  const bowl = new Assembly();
  const paint = new THREE.MeshStandardNodeMaterial({ roughness: 0.32 });
  paint.lightsNode = f.inner;
  paint.name = 'online-antenna';
  const coat = attribute<'vec3'>('coat', 'vec3');
  const beacon = attribute<'float'>('beacon', 'float');
  paint.colorNode = coat;
  paint.emissiveNode = coat.mul(beacon.mul(flash).add(0.13));
  paint.metalnessNode = attribute<'float'>('polish', 'float');
  const piece = (g: THREE.BufferGeometry, color: THREE.Color, h: number, polish: number, lamp = 0): void => {
    const n = g.getAttribute('position').count;
    const colors = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) colors.setXYZ(i, color.r, color.g, color.b);
    g.setAttribute('coat', colors);
    g.setAttribute('beacon', new THREE.BufferAttribute(new Float32Array(n).fill(lamp), 1));
    g.setAttribute('polish', new THREE.BufferAttribute(new Float32Array(n).fill(polish), 1));
    bowl.add(g, paint, 0, h);
  };
  const brass = new THREE.Color('#F5BD53');
  const dish = [[0, -0.045], [0.033, -0.041], [0.061, -0.025], [0.081, 0], [0.077, 0.012], [0.055, -0.003], [0, -0.016]];
  piece(new THREE.LatheGeometry(dish.map(([r, h]) => new THREE.Vector2(r, h)), 20), new THREE.Color('#FFF6DF'), 0, 0.23);
  piece(new THREE.TorusGeometry(0.078, 0.007, 5, 20).rotateX(-Math.PI / 2), brass, 0.009, 0.76);
  piece(new THREE.CylinderGeometry(0.008, 0.017, 0.08, 8), brass, 0.027, 0.66);
  piece(new THREE.SphereGeometry(0.027, 10, 7), tint, 0.068, 0.14, 1.4);
  const [mesh] = bowl.into(head, false);
  mesh!.layers.enable(CASTS);
  mesh!.castShadow = true;
  return { body: group, dish: head, feed: new THREE.Vector3() };
}

// The same orbit drives the radio link and both spacecraft, half a turn apart.
const RX = 0.611;
const RY = 0.34;
const RZ = 0.174;
const DEPTH = -0.313;

export class OnlineIcon implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly axis = new THREE.Group();
  private readonly globe = new THREE.Group();
  private readonly clouds: THREE.Mesh;
  private readonly ships: Satellite[];
  private readonly flashes = [uniform(1), uniform(1)];
  private readonly glow = uniform(1);
  private readonly pulse = uniform(0);
  private readonly direction = uniform(0);
  private readonly lift = uniform(0);
  private readonly phase = uniform(0);
  private readonly relay = uniform(0);
  private readonly reply = uniform(0);
  private readonly carrier = new THREE.Group();
  private readonly link: THREE.Mesh;
  private readonly arc = new THREE.CubicBezierCurve3(
    new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-0.7, 0.38, 0.55),
    new THREE.Vector3(0.7, 0.38, 0.55), new THREE.Vector3(1, 0, 0),
  );
  private readonly signal: THREE.Mesh;
  private readonly echo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicNodeMaterial>;
  private orbit = -0.16;
  private flight = 0.28;

  constructor(f: Finishes, lamp: THREE.PointLight) {
    lamp.color.set('#B8E9FF');
    this.lamps = [{ light: lamp, at: new THREE.Vector3(-0.4, 0.36, -0.03), power: 0.34 }];
    this.axis.position.z = -0.443;
    this.axis.rotation.set(0.17, 0, -0.31);
    this.axis.add(this.globe);
    this.group.add(this.axis);
    this.globe.rotation.y = 0.38;

    const edge = dot(normalView, positionViewDirection).clamp(0, 1).oneMinus();
    // Keep an unlit hemisphere even under the cabinet lamp. A narrow, polished
    // highlight runs across the cobalt water as the window tips towards the lens.
    const daylight = smoothstep(-0.45, 0.9, dot(normalView, vec3(-0.61, 0.64, 0.47)));
    const ocean = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.13, roughness: 0.29, specularIntensity: 0.36, clearcoat: 0.23, clearcoatRoughness: 0.18 });
    ocean.name = 'online-ocean';
    ocean.lightsNode = f.inner;
    ocean.colorNode = mix(vec3(0.001, 0.011, 0.095), vec3(0.002, 0.105, 0.46), daylight);
    ocean.emissiveNode = mix(vec3(0.001, 0.011, 0.087), vec3(0.002, 0.081, 0.35), daylight)
      .add(vec3(0.001, 0.26, 0.74).mul(pow(edge, 2.4))).mul(this.glow);
    const sea = new THREE.Mesh(new THREE.SphereGeometry(SEA, 40, 24), studio(ocean, 0.32));
    sea.layers.enable(CASTS);
    sea.castShadow = sea.receiveShadow = true;
    this.globe.add(sea);

    const ground = new THREE.MeshStandardNodeMaterial({ roughness: 0.51, metalness: 0.06 });
    ground.name = 'online-relief';
    const tint = attribute<'vec3'>('tint', 'vec3');
    ground.colorNode = tint.mul(daylight.mul(0.45).add(0.48));
    ground.emissiveNode = tint.mul(this.glow).mul(daylight.mul(0.28).add(0.17));
    ground.lightsNode = f.inner;
    const land = new THREE.Mesh(continents(), studio(ground, 0.45));
    land.receiveShadow = true;
    this.globe.add(land);

    const vapour = new THREE.MeshStandardNodeMaterial({ color: '#CCDFF2', emissive: '#6488A9', roughness: 0.8 });
    vapour.lightsNode = f.inner;
    vapour.name = 'online-weather';
    this.clouds = new THREE.Mesh(cloudBanks(), vapour);
    this.axis.add(this.clouds);

    // Back faces only. The solid planet hides the middle, leaving an optically thin blue limb.
    const air = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    air.name = 'online-atmosphere';
    air.colorNode = vec3(0.009, 0.34, 1.13).mul(smoothstep(0, 0.49, dot(normalView, positionViewDirection).abs())).mul(this.glow);
    this.axis.add(new THREE.Mesh(new THREE.SphereGeometry(0.39, 36, 20), air));

    const track = new THREE.Group();
    // Pivot through the centre of the orbit so banking never moves the whole icon.
    track.position.z = -DEPTH;
    this.carrier.add(track);
    this.group.add(this.carrier);
    this.ships = ['#FA1708', '#0062FF'].map((hex, i) => satellite(f, new THREE.Color(hex), this.flashes[i]!));
    for (const ship of this.ships) track.add(ship.body);

    const path = new THREE.TorusGeometry(1, 0.009, 5, 96);
    const p = path.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const t = path.getAttribute('uv').getX(i) * TAU;
      const a = Math.cos(t);
      const b = Math.sin(t);
      p.setXYZ(i, p.getX(i) + (RX - 1) * a, p.getY(i) + (RY - 1) * b, p.getZ(i) + DEPTH - b * RZ);
    }
    const radio = new THREE.MeshBasicNodeMaterial({ fog: false });
    const angle = uv().x.mul(TAU).sub(this.pulse);
    // Hand the signal off to the crosslink as the icon clears the frame.
    const packet = smoothstep(0.989, 1, cos(angle)).mul(this.lift.oneMinus());
    const trail = smoothstep(0.88, 1, cos(angle.add(0.17))).mul(this.lift.oneMinus());
    const red = vec3(1, 0.065, 0.028);
    const blue = vec3(0.014, 0.39, 1);
    const colour = mix(red, blue, this.direction);
    // Match the two tapered wakes to the red and blue panels.
    const gap = uv().x.mul(TAU).sub(this.phase);
    const wake = smoothstep(0.04, 0.96, cos(gap).abs()).mul(this.lift).mul(smoothstep(0, 0.23, sin(gap.mul(2)).negate()));
    const warm = wake.mul(smoothstep(0, 0.24, cos(gap)));
    const cold = wake.mul(smoothstep(0, 0.24, cos(gap).negate()));
    radio.positionNode = positionGeometry.add(normalGeometry.mul(packet.mul(0.027).add(cold.add(warm).mul(0.009))));
    radio.colorNode = vec3(0.045, 0.29, 0.68).add(colour.mul(trail.mul(1.9))).add(vec3(2.2, 2.75, 3.1).mul(packet))
      .add(blue.mul(cold.mul(1.7))).add(red.mul(warm.mul(1.7))).mul(this.glow);
    radio.name = 'online-transmission';
    track.add(new THREE.Mesh(path, radio));
    // On hover a shuttle of light travels from one feed to the other. The wake is
    // measured along the actual curve, so it remains attached as the dishes swivel.
    const beam = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    beam.name = 'online-crosslink';
    const u = uv().x;
    const hue = mix(red, blue, this.reply);
    const travel = mix(u, u.oneMinus(), this.reply);
    const behind = this.relay.sub(travel);
    const streak = smoothstep(-0.05, 0.02, behind).mul(smoothstep(0, 0.29, behind).oneMinus());
    beam.positionNode = positionGeometry.add(normalGeometry.mul(streak.mul(0.012)));
    beam.colorNode = mix(red, blue, u).mul(0.38).add(hue.mul(streak.mul(2.3))).mul(this.lift);
    this.link = new THREE.Mesh(new THREE.TubeGeometry(this.arc, 64, 0.008, 5), beam);
    this.link.matrixAutoUpdate = false;

    // A four-point cut crystal. Polished facets keep a coloured silhouette outside
    // its hot core even at the scale of a menu button.
    const jewel = new THREE.MeshBasicNodeMaterial({ fog: false });
    jewel.name = 'online-signal';
    jewel.colorNode = hue.mul(1.65).add(vec3(1.18, 1.09, 0.93).mul(smoothstep(0.13, 0.7, dot(normalView, positionViewDirection))));
    const cut = new THREE.OctahedronGeometry(1);
    const vertices = cut.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) vertices.setZ(i, vertices.getZ(i) * 0.72);
    cut.computeVertexNormals();
    this.signal = new THREE.Mesh(cut, jewel);
    const ring = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    ring.name = 'online-reception';
    ring.colorNode = mix(blue, red, this.reply).mul(2.1).add(vec3(0.45, 0.52, 0.45));
    this.echo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.071, 5, 28), ring);
    this.group.add(this.link, this.signal, this.echo);
    this.step({ dt: 0, awake: 0, hot: 0, press: 0, look: null, pop: 0, age: 0 });
  }

  step({ dt, hot, awake, press, pop, age }: ModelFrame): void {
    const focus = Math.min(1, Math.max(hot, awake));
    const launch = pop * Math.exp(-(((age - 0.24) / 0.18) ** 2));
    // Cock the dish, fire, let the receiving ship yield and then send a reply.
    const leg = age / 1.36;
    const reply = Math.floor(leg) % 2;
    const t = leg % 1;
    const travel = THREE.MathUtils.smoothstep(t, 0.18, 0.72);
    const send = pop * Math.exp(-(((t - 0.18) / 0.07) ** 2));
    const catchPulse = pop * Math.exp(-(((t - 0.72) / 0.075) ** 2));
    const recoil = pop * Math.exp(-(((t - 0.8) / 0.08) ** 2));
    this.orbit = (this.orbit + dt * (0.32 + focus * 0.42 + hot * 0.8 + 4.1 * launch) * (1 - 0.62 * pop)) % TAU;
    this.globe.rotation.y = (this.globe.rotation.y + dt * (0.26 + focus * 0.34 + hot * 0.72)) % TAU;
    this.clouds.rotation.y = (this.clouds.rotation.y + dt * (0.39 + 0.49 * focus + hot * 0.82)) % TAU;
    this.flight = (this.flight + dt * (0.65 + 0.46 * focus + 0.84 * hot)) % 2;
    this.glow.value = 0.9 + 0.14 * focus + 0.11 * hot + 0.17 * press;
    this.axis.scale.setScalar(1 + 0.045 * hot - 0.055 * press);
    this.axis.rotation.set(0.17 + pop * (0.29 + 0.18 * Math.sin(age * 2.4)), 0, -0.31 + 0.89 * pop + 0.34 * launch);
    this.carrier.rotation.set(pop * (0.04 + 0.21 * Math.sin(age * 2.2)), 0, -0.2 + 0.48 * pop + 0.16 * launch, 'ZXY');
    this.carrier.scale.set(1 - pop * 0.046, 1 - pop * 0.04, 1 + pop * 0.65);
    this.carrier.position.z = DEPTH - 0.103 * pop;
    this.phase.value = this.orbit;
    this.lift.value = pop;
    this.relay.value = travel + 0.32 * THREE.MathUtils.smoothstep(t, 0.72, 0.93);
    this.reply.value = reply;
    this.lamps[0]!.power = 0.13 + 0.036 * focus + 0.018 * hot;
    this.pulse.value = this.orbit + Math.PI * this.flight;
    this.direction.value = this.flight < 1 ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const angle = this.orbit + i * Math.PI;
      const x = RX * Math.cos(angle);
      const y = RY * Math.sin(angle);
      const { body: ship, dish } = this.ships[i]!;
      const sending = i === reply;
      const kick = sending ? send : catchPulse;
      const bounce = sending ? 0 : recoil;
      ship.position.set(x, y, DEPTH - RZ * Math.sin(angle));
      ship.rotation.set(0.11 + 0.24 * bounce, 0.2 * Math.cos(angle), Math.atan2(RY * Math.cos(angle), -RX * Math.sin(angle)) + 0.14 * bounce, 'ZXY');
      dish.rotation.x = 0.93 - 0.38 * pop - 0.34 * kick + 0.55 * bounce;
      dish.position.y = 0.049 + 0.025 * kick - 0.017 * bounce;
      const d = Math.abs(this.flight - i);
      const flash = Math.exp(-95 * Math.min(d, 2 - d) ** 2);
      this.flashes[i]!.value = 0.51 + 0.15 * focus + 0.91 * flash * (1 - pop) + 0.12 * hot + 1.68 * kick;
      ship.scale.setScalar(1 + 0.05 * flash * (1 - pop) + 0.05 * hot + 0.1 * kick - 0.08 * bounce);
    }
    this.link.visible = pop > 0;
    this.signal.visible = pop > 0 && t > 0.13 && t < 0.77;
    this.echo.visible = pop > 0 && t > 0.68 && t < 0.97;
    if (this.link.visible) {
      // The link follows the two moving antenna tips, in icon space. Keep the
      // forward bulge even when the orbital plane tilts away from the viewer.
      this.carrier.updateMatrix();
      for (const { body, dish, feed } of this.ships) {
        dish.updateMatrix();
        body.updateMatrix();
        feed.set(0, 0.068, 0).applyMatrix4(dish.matrix).applyMatrix4(body.matrix);
        feed.z -= DEPTH;
        feed.applyMatrix4(this.carrier.matrix);
      }
      const a = this.ships[0]!.feed;
      const b = this.ships[1]!.feed;
      const x = (b.x - a.x) * 0.5;
      const y = (b.y - a.y) * 0.5;
      const r = Math.max(0.001, Math.hypot(x, y));
      this.link.matrix.set(
        x, -y / r, 0, a.x + x,
        y, x / r, 0, a.y + y,
        (b.z - a.z) * 0.5, 0, 1, (a.z + b.z) * 0.5,
        0, 0, 0, 1,
      );
      this.link.matrixWorldNeedsUpdate = true;
      if (this.signal.visible) {
        this.arc.getPointAt(reply ? 1 - travel : travel, this.signal.position).applyMatrix4(this.link.matrix);
        const envelope = THREE.MathUtils.smoothstep(t, 0.13, 0.24) * (1 - THREE.MathUtils.smoothstep(t, 0.66, 0.77));
        this.signal.scale.setScalar(pop * envelope * (0.063 + 0.026 * Math.sin(travel * Math.PI)));
        this.signal.rotation.set(0.27, travel * TAU, 0.22 + travel * Math.PI);
      }
      if (this.echo.visible) {
        const wave = THREE.MathUtils.smoothstep(t, 0.68, 0.97);
        this.echo.position.copy(reply ? a : b);
        this.echo.position.z += 0.014;
        this.echo.scale.setScalar(0.042 + 0.128 * wave);
        this.echo.material.opacity = pop * Math.sin(Math.PI * Math.sqrt(wave));
      }
    }
  }
}
