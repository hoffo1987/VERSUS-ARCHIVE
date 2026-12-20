import * as THREE from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import { studio, type Finishes } from './finishes';
import { CpuGlove, gloveMaterials } from './CpuGlove';
import { Spring } from './kit';
import { Assembly, arc, disc, loft, rounded, slab } from './machining';
import type { Lamp, Model, ModelFrame } from './models';
import { CASTS } from './TitleLights';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** A little sparring partner. The eyes acquire the target before the heavier headset catches up. */
export class CpuIcon implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly head = new THREE.Group();
  private readonly hands: [CpuGlove, CpuGlove];
  private readonly eyes: THREE.Mesh[] = [];
  private readonly brows: THREE.Mesh[] = [];
  private readonly grin: THREE.Mesh;
  private readonly light = uniform(1);
  private readonly beacon = uniform(1);
  private readonly yaw = new Spring(0, 2.4, 0.73);
  private readonly pitch = new Spring(0, 2.8, 0.72);
  private readonly gaze = new THREE.Vector2();
  private time = 0;
  private greeting = 1;
  private focused = false;

  constructor(f: Finishes, lamp: THREE.PointLight) {
    lamp.color.set('#AADFFF');
    this.lamps = [{ light: lamp, at: new THREE.Vector3(-0.49, 0.44, -0.035), power: 0.085 }];
    const enamel = (name: string, color: string, emission: number): THREE.MeshPhysicalNodeMaterial => {
      const m = new THREE.MeshPhysicalNodeMaterial({
        color, emissive: color, emissiveIntensity: emission,
        metalness: 0.12, roughness: 0.31, clearcoat: 0.52, clearcoatRoughness: 0.17,
      });
      m.lightsNode = f.inner;
      m.name = 'title-cpu-' + name;
      return studio(m, 0.64);
    };
    const ivory = enamel('ivory', '#FFF1CF', 0.23);
    const blue = enamel('blue', '#15459F', 0.38);
    const visor = new THREE.MeshPhysicalNodeMaterial({
      color: '#020719', metalness: 0.5, roughness: 0.2, clearcoat: 0.34, clearcoatRoughness: 0.08,
    });
    visor.name = 'title-cpu-visor';
    visor.lightsNode = f.inner;
    studio(visor, 0.36);
    const led = new THREE.MeshBasicNodeMaterial({ fog: false });
    led.name = 'title-cpu-display';
    led.colorNode = vec3(0.018, 2.25, 4.2).mul(this.light);
    const beacon = new THREE.MeshBasicNodeMaterial({ fog: false });
    beacon.name = 'title-cpu-beacon';
    beacon.colorNode = vec3(3.8, 0.28, 0.045).mul(this.beacon);

    const gloves = gloveMaterials();
    const rubber = new THREE.MeshStandardNodeMaterial({ color: '#061733', roughness: 0.64, emissive: '#03112B' });
    rubber.lightsNode = f.inner;
    this.hands = [new CpuGlove(-1, gloves, blue, rubber, led), new CpuGlove(1, gloves, blue, rubber, led)];
    for (const hand of this.hands) this.group.add(hand.group);

    // Two rounded shells meet at a blue seam. The visor bulges above its inset rim.
    const parts = new Assembly();
    const shell = rounded(1.122, 0.736, 0.266);
    parts.add(slab(shell, 0.12, 0.092, { segs: 7 }).rotateY(Math.PI), blue, 0, 0, -0.154);
    parts.add(loft(shell, [
      [-0.018, -0.037], [0, -0.023], [0, 0.046], ...arc(-0.112, 0.046, 0.112, 0, 90, 6),
      [-0.13, 0.15], [-0.16, 0.12],
    ], { segs: 7, cap: true }), ivory);
    parts.add(slab(rounded(0.972, 0.562, 0.224), 0.059, 0.022, { segs: 7 }), blue, 0, -0.005, 0.177);
    parts.add(loft(rounded(0.918, 0.512, 0.207), [
      [0, 0.171], [-0.006, 0.189], [-0.022, 0.205], [-0.053, 0.218],
      [-0.092, 0.226], [-0.14, 0.231], [-0.19, 0.233],
    ], { cap: true, segs: 8, crease: 65 }), visor, 0, -0.005);

    // Twin receivers with ivory caps and illuminated tuning rings, splayed to show both from the front.
    for (const s of [-1, 1]) {
      const turn = s * 1.03;
      const cup = (geometry: THREE.BufferGeometry, material: THREE.Material): void => {
        parts.add(geometry.rotateY(turn), material, s * 0.525, -0.018, 0);
      };
      cup(loft(disc(0.179), [
        [-0.045, -0.078], [-0.006, -0.046], [0, 0.057], [-0.01, 0.091], [-0.041, 0.119],
      ], { cap: true, segs: 5 }), blue);
      cup(new THREE.TorusGeometry(0.13, 0.014, 6, 24).translate(0, 0, 0.12), led);
      cup(slab(disc(0.113), 0.045, 0.023).translate(0, 0, 0.149), ivory);
      cup(slab(disc(0.067), 0.025, 0.01).translate(0, 0, 0.161), f.brass);
      cup(new THREE.BoxGeometry(0.021, 0.082, 0.012).rotateZ(-0.4).translate(0, 0, 0.164), visor);
    }

    // The pilot light sits off to one side so the head can tilt without hitting the top of the case.
    parts.add(new THREE.CylinderGeometry(0.018, 0.024, 0.266, 12), f.brass, -0.588, 0.239, 0, 0.34);
    parts.add(new THREE.CylinderGeometry(0.046, 0.055, 0.08, 16), blue, -0.555, 0.149, 0, 0.34);
    parts.add(new THREE.SphereGeometry(0.064, 16, 10), beacon, -0.632, 0.366, 0);
    parts.into(this.head, CASTS, 2);

    // Separate raised LED segments. A wink can close one eye without shrinking its brow.
    const eye = slab(rounded(0.125, 0.183, 0.061), 0.02, 0.009);
    const brow = slab(rounded(0.138, 0.032, 0.016), 0.017, 0.006, { segs: 3 });
    for (let i = 0; i < 2; i++) {
      const pupil = new THREE.Mesh(eye, led);
      const arch = new THREE.Mesh(brow, led);
      this.eyes.push(pupil);
      this.brows.push(arch);
      this.head.add(pupil, arch);
    }
    const smile = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.084, 0.023, 0), new THREE.Vector3(0, -0.078, 0), new THREE.Vector3(0.084, 0.023, 0),
    );
    this.grin = new THREE.Mesh(new THREE.TubeGeometry(smile, 12, 0.017, 8), led);
    this.head.add(this.grin);
    this.group.add(this.head);
    this.step({ dt: 0, awake: 0, hot: 0, press: 0, look: null, pop: 0, age: 0 });
  }

  step({ dt, awake, hot, press, look, pop, age }: ModelFrame): void {
    const calm = dt === 0;
    this.time += dt;
    if (hot > 0.16 && !this.focused) {
      this.focused = true;
      this.greeting = 0;
    } else if (hot < 0.05) this.focused = false;
    this.greeting += dt;
    const t = calm ? 0 : this.time;
    const focus = calm ? 0 : clamp(hot, 0, 1);
    const tap = calm ? 0 : clamp(press, 0, 1);
    // Catch the sill with both hands, peek over it, then give a double wave and a wink.
    const peek = calm ? 0 : smoothstep(pop, 0, 1);
    const beat = age % 4.35;
    const wave = peek * smoothstep(beat, 0.17, 0.48) * (1 - smoothstep(beat, 1.72, 2.06));
    // Two strokes while raised. Let the wrist lead in and follow through on the descent.
    const phase = wave ? (beat - 0.455) * 10.1 : 0;
    const swing = wave * Math.sin(phase);
    const nod = peek * Math.sin(beat * 14) * Math.exp(-beat * 3);
    this.hands[0].pose(peek, 0, 0, nod);
    this.hands[1].pose(peek, wave, phase, nod);
    const greeting = focus * smoothstep(this.greeting, 0.03, 0.115) * (1 - smoothstep(this.greeting, 0.24, 0.39));
    const wink = lerp(greeting, 1 - smoothstep(Math.abs(beat - 0.63), 0.052, 0.15), peek);
    const blink = 1 - smoothstep(Math.abs((t % 4.1) - 2.85), 0.012, 0.105);
    const track = look && this.focused && !calm;
    const x = track ? Math.tanh(look.x * 0.85) : 0.61 * Math.sin(t * 1.61);
    const y = track ? Math.tanh(look.y * 1.55) : 0.46 * Math.sin(t * 2.45);
    const catchUp = calm ? 1 : 1 - Math.exp(-23 * dt);
    this.gaze.x += (x - this.gaze.x) * catchUp;
    this.gaze.y += (y - this.gaze.y) * catchUp;
    const yaw = calm ? 0 : this.yaw.step(x, dt);
    const pitch = calm ? 0 : this.pitch.step(y, dt);
    const tilt = 0.035 + 0.046 * Math.sin(t * 1.65) + 0.095 * wink - 0.035 * focus;
    const lift = 0.054 * peek + 0.018 * wave - 0.063 * nod;
    this.head.scale.setScalar(1 - 0.075 * wave);
    this.head.position.set(0.019 * yaw - 0.115 * wave, -0.049 + 0.018 * Math.sin(2.6 * t) + 0.035 * focus - 0.034 * tap + lift, -0.381);
    const roll = lerp(tilt, 0.008 + 0.042 * wave - 0.026 * swing, peek);
    this.head.rotation.set(0.05 - 0.1 * pitch + 0.074 * tap + 0.28 * nod, 0.105 + 0.21 * yaw, roll, 'YXZ');

    const dx = 0.069 * this.gaze.x;
    const dy = 0.026 * this.gaze.y;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const eye = this.eyes[i]!;
      const brow = this.brows[i]!;
      const shut = Math.max(i ? wink : 0, blink * (1 - wink));
      eye.position.set(s * 0.196 + dx, 0.014 + dy, 0.242);
      eye.scale.set(1 + 0.21 * shut, (1 - 0.84 * shut) * (1 - 0.3 * tap), 1);
      eye.rotation.z = s * 0.22 * shut;
      brow.position.set(s * 0.198 + dx * 0.68, 0.151 + dy * 0.64 + (i ? -0.026 : 0.025) * wink, 0.238);
      brow.rotation.z = s * (-0.12 + 0.49 * focus + 0.18 * tap - 0.68 * wave);
    }
    this.grin.position.set(dx * 0.63, -0.119 + dy * 0.43, 0.238);
    this.grin.rotation.z = 0.065 + wink * 0.25;
    this.grin.scale.set(1 + 0.23 * focus + 0.28 * wave, 1 - 0.46 * focus + 0.51 * wink + 0.61 * wave, 1);
    this.light.value = 0.95 + 0.27 * awake + 0.43 * hot + 0.52 * press - 0.48 * peek;
    this.beacon.value = 0.75 + 0.22 * Math.sin(t * 3.2) + 0.5 * hot + wink + 0.66 * swing;
    this.lamps[0]!.power = 0.065 + 0.05 * Math.max(awake, hot);
  }
}
