import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec3,
  uv,
  uniform,
  time,
  sin,
  atan,
  abs,
  dot,
  pow,
  fract,
  hash,
  length,
  smoothstep,
  instanceIndex,
  normalView,
  positionViewDirection,
  positionWorld,
  positionLocal,
  mx_noise_float,
  max,
  clamp,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  basaltMaterial,
  travertineMaterial,
  brassMaterial,
  milledSteelMaterial,
  andoConcreteMaterial,
  floorMaterial,
  emissiveMaterial,
  slotGlowMaterial,
  buildVaultEnvironment,
  PALETTE,
  type EmissiveHandle,
  type GlowHandle,
} from './materials';
import {
  TABLE,
  PANEL_TOP,
  PEDESTAL,
  SLOT_WELL,
  PLAYER_COLORS,
  slotCenter,
  panelBounds,
  scoreLedPosition,
  type PlayerId,
} from './layout';
import { engravingTexture, pedestalEmblemTexture, railNumeralTexture, toTexture, FONT_MONO } from './textures';
import { CATEGORIES } from '../config/categories';
import { CameraRig } from './CameraRig';
import { Atmosphere, PanelSweep, pedestalSpillMaterial } from './atmosphere';

export type SlotState = 'idle' | 'available' | 'hover' | 'filled' | 'locked' | 'win' | 'lose' | 'swapPick';

/**
 * True top height of the basalt table body (the extrusion's 0.03 bevelSize grows its profile by +0.03 in Y and ±0.03 in X/Z).
 * Every inlay, rail and well floor sits at or above BASALT_TOP so nothing is buried inside the stone bevel.
 */
const BASALT_TOP = 0.03;
const WELL_FLOOR_Y = 0.033;
/** Engraved floor decal of a well (canvas 256×400 ≈ 237 px per unit on both axes). */
const WELL_DECAL = { W: SLOT_WELL.W - 0.06, H: SLOT_WELL.H - 0.06, y: WELL_FLOOR_Y + 0.002 } as const;
/**
 * Brass induction coil on a well floor (radii in world units). It rings the engraved text block of the decal
 * (kept inside `r0`) and sits just above the basalt, well below the decal, so the two never cross or z-fight.
 */
const COIL = { r0: 0.358, r1: 0.378, tick0: 0.398, tick1: 0.44, y: BASALT_TOP + 0.0015 } as const;
/** Pedestal room ambience baseline for the PBR environment (scaled by `setAmbience`). */
const ENV_INTENSITY = 0.36;
/** Resting emissive levels of the table's ambient accents (all follow `setAmbience`). */
const ENAMEL_GLOW = 0.45;
const TAG_GLOW = 0.16;
const UPLENS_GLOW = 3.5;
const PLINTH_GLOW = 0.9;
const TAU = Math.PI * 2;

/* ──────────────────────────────────────────────────────────────────────────
   Static mesh baking (one draw call per material instead of one per part)
   ────────────────────────────────────────────────────────────────────────── */
function addMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/**
 * Collapses the static meshes built under `parts` (a detached group with an identity transform, holding meshes and
 * plain groups only) into one merged mesh per material, added to `into` in the same space. Every geometry used under
 * `parts` is disposed afterwards, so none may be shared with a mesh outside it.
 */
function bakeStatic(parts: THREE.Group, into: THREE.Object3D, castShadow = false, receiveShadow = true): void {
  parts.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const sources = new Set<THREE.BufferGeometry>();
  parts.traverse((o) => {
    if (o === parts || (o as THREE.Group).isGroup) return;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) {
      throw new Error(`bakeStatic: unsupported object "${o.type}" under a static group`);
    }
    sources.add(mesh.geometry);
    const g = new THREE.BufferGeometry().copy(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    g.clearGroups();
    let list = buckets.get(mesh.material);
    if (!list) buckets.set(mesh.material, (list = []));
    list.push(g);
  });
  for (const [mat, geos] of buckets) {
    // indexed and non-indexed parts (extrusions) only merge once they share a layout
    const flat = geos.some((g) => g.index === null);
    const list = flat
      ? geos.map((g) => {
          if (g.index === null) return g;
          const n = g.toNonIndexed();
          g.dispose();
          return n;
        })
      : geos;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) throw new Error(`bakeStatic: incompatible geometries for material "${mat.name}"`);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.matrixAutoUpdate = false;
    into.add(mesh);
  }
  for (const g of sources) g.dispose();
}

/* ──────────────────────────────────────────────────────────────────────────
   Slot geometries
   ────────────────────────────────────────────────────────────────────────── */
/** Per-well meshes (each well animates or textures its own): built once, shared by the 14 wells. */
let SLOT_GEO: {
  lip: THREE.BufferGeometry;
  floor: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  ledDome: THREE.BufferGeometry;
  hit: THREE.BufferGeometry;
} | null = null;

function getSlotGeometries(): NonNullable<typeof SLOT_GEO> {
  if (SLOT_GEO) return SLOT_GEO;
  const W = SLOT_WELL.W;
  const H = SLOT_WELL.H;

  // Beveled outer brass lip
  const lipShape = roundedRectShape(W + 0.076, H + 0.076, 0.052);
  lipShape.holes.push(roundedRectPath(W - 0.004, H - 0.004, 0.034));
  const lip = new THREE.ExtrudeGeometry(lipShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 8,
  });
  lip.rotateX(-Math.PI / 2);

  const floor = new THREE.PlaneGeometry(WELL_DECAL.W, WELL_DECAL.H);
  floor.rotateX(-Math.PI / 2);

  // the glow frame fits inside the steel throat, so its peak ring, hairline and corner accents all stay in view
  const glow = new THREE.PlaneGeometry(W - 0.044, H - 0.044);
  glow.rotateX(-Math.PI / 2);

  const cap = new THREE.PlaneGeometry(0.96, 0.18);
  cap.rotateX(-Math.PI / 2);

  const ledDome = new THREE.SphereGeometry(0.031, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const hit = new THREE.BoxGeometry(W + 0.1, 0.5, H + 0.1);

  SLOT_GEO = { lip, floor, glow, cap, ledDome, hit };
  return SLOT_GEO;
}

/** Static hardware of a well, identical in all 14: placed per well, then baked into two draws (brass, steel). */
interface SlotHardware {
  liner: THREE.BufferGeometry;
  lugs: THREE.BufferGeometry;
  coil: THREE.BufferGeometry;
  ledCup: THREE.BufferGeometry;
  ledBezel: THREE.BufferGeometry;
}

function slotHardwareGeometries(): SlotHardware {
  const W = SLOT_WELL.W;
  const H = SLOT_WELL.H;

  // Dark milled steel throat lining the well wall, from the basalt floor up to the brass lip
  const linerShape = roundedRectShape(W - 0.002, H - 0.002, 0.034);
  linerShape.holes.push(roundedRectPath(W - 0.038, H - 0.038, 0.024));
  const liner = new THREE.ExtrudeGeometry(linerShape, { depth: 0.021, bevelEnabled: false, curveSegments: 6 });
  liner.rotateX(-Math.PI / 2);

  // 4 corner brass alignment lugs on the throat (frame the rounded corners of docked slabs)
  const lugParts: THREE.BufferGeometry[] = [];
  const lx = W / 2 - 0.016;
  const lz = H / 2 - 0.016;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const a = new THREE.BoxGeometry(0.055, 0.012, 0.014);
      a.translate(sx * (lx - 0.02), 0, sz * lz);
      const b = new THREE.BoxGeometry(0.014, 0.012, 0.055);
      b.translate(sx * lx, 0, sz * (lz - 0.02));
      lugParts.push(a, b);
    }
  }
  const lugs = mergeGeometries(lugParts, false)!;
  for (const p of lugParts) p.dispose();

  // Magnetic induction coil + 4 cardinal ticks, ringing the engraved code (see COIL / wellFloorTexture)
  const coilParts: THREE.BufferGeometry[] = [new THREE.RingGeometry(COIL.r0, COIL.r1, 64)];
  const tickLen = COIL.tick1 - COIL.tick0;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const along = i % 2 === 0;
    const tick = new THREE.PlaneGeometry(along ? tickLen : 0.012, along ? 0.012 : tickLen);
    const r = (COIL.tick0 + COIL.tick1) / 2;
    tick.translate(Math.cos(a) * r, Math.sin(a) * r, 0);
    coilParts.push(tick);
  }
  const coil = mergeGeometries(coilParts, false)!;
  coil.rotateX(-Math.PI / 2);
  for (const p of coilParts) p.dispose();

  const ledCup = new THREE.CylinderGeometry(0.044, 0.044, 0.012, 24);
  const ledBezel = new THREE.TorusGeometry(0.04, 0.0085, 8, 28);
  ledBezel.rotateX(-Math.PI / 2);

  return { liner, lugs, coil, ledCup, ledBezel };
}

/* ──────────────────────────────────────────────────────────────────────────
   Slot
   ────────────────────────────────────────────────────────────────────────── */
export class SlotAnchor {
  readonly player: PlayerId;
  readonly index: number;
  readonly center: THREE.Vector3;
  readonly group = new THREE.Group();
  readonly hit: THREE.Mesh;
  readonly led: EmissiveHandle;
  readonly glow: GlowHandle;
  readonly lip: THREE.Mesh;
  state: SlotState = 'idle';
  occupied = false;
  private glowTween: gsap.core.Tween | null = null;
  /** Resting LED level of the current state (impact flashes decay back to it). */
  private ledBase = 0.6;
  /** Resting glow level of the current state (flares decay back to it). */
  private glowBase = 0;
  /** Status LED position (x, z), in front of the well's lower-right corner. */
  private readonly ledX: number;
  private readonly ledZ: number;

  constructor(player: PlayerId, index: number, lipMaterial: THREE.Material) {
    this.player = player;
    this.index = index;
    this.center = slotCenter(player, index);
    const pc = PLAYER_COLORS[player];
    this.group.name = `slot-${player}-${index}`;

    const W = SLOT_WELL.W;
    const H = SLOT_WELL.H;
    const g = getSlotGeometries();
    this.ledX = this.center.x + W / 2 - 0.06;
    this.ledZ = this.center.z + H / 2 + 0.14;

    // beveled brass lip frame (its own mesh: it springs under the cursor)
    this.lip = new THREE.Mesh(g.lip, lipMaterial);
    this.lip.position.set(this.center.x, PANEL_TOP + 0.002, this.center.z);
    this.lip.receiveShadow = true;
    this.lip.castShadow = false;
    this.group.add(this.lip);

    // well-floor engraving (category code inside the coil + technical crop marks)
    const cat = CATEGORIES[index]!;
    const floorTex = wellFloorTexture(cat.code, String(index + 1).padStart(2, '0'));
    const floorMat = new THREE.MeshStandardNodeMaterial({
      map: floorTex,
      transparent: true,
      roughness: 0.55,
      metalness: 0.45,
      depthWrite: false,
    });
    const floor = new THREE.Mesh(g.floor, floorMat);
    floor.position.set(this.center.x, WELL_DECAL.y, this.center.z);
    floor.receiveShadow = true;
    this.group.add(floor);

    // additive glow ring
    this.glow = slotGlowMaterial(pc);
    const glowMesh = new THREE.Mesh(g.glow, this.glow.material);
    glowMesh.position.set(this.center.x, WELL_FLOOR_Y + 0.003, this.center.z);
    glowMesh.renderOrder = 2;
    this.group.add(glowMesh);

    // engraved caption on the travertine, below the well (toward camera)
    const capTex = engravingTexture(String(index + 1).padStart(2, '0'), cat.code, cat.label);
    const capMat = new THREE.MeshStandardNodeMaterial({ map: capTex, transparent: true, roughness: 0.78, depthWrite: false });
    const cap = new THREE.Mesh(g.cap, capMat);
    cap.position.set(this.center.x - 0.04, PANEL_TOP + 0.002, this.center.z + H / 2 + 0.14);
    this.group.add(cap);

    // domed optical lens of the jewel status LED (its steel cup and brass bezel are baked with the well hardware)
    this.led = emissiveMaterial('#3A2E22', 0.6);
    const ledMesh = new THREE.Mesh(g.ledDome, this.led.material);
    ledMesh.scale.set(1, 0.52, 1);
    ledMesh.position.set(this.ledX, PANEL_TOP + 0.009, this.ledZ);
    this.group.add(ledMesh);

    // invisible pick volume
    this.hit = new THREE.Mesh(g.hit, new THREE.MeshBasicNodeMaterial({ visible: false }));
    this.hit.position.set(this.center.x, 0.25, this.center.z);
    this.hit.userData.slot = this;
    this.group.add(this.hit);
  }

  /** Places this well's static hardware (steel throat, corner lugs, induction coil, LED cup + bezel) under `parts`. */
  addHardware(parts: THREE.Group, hw: SlotHardware, brass: THREE.Material, steel: THREE.Material): void {
    const { x, z } = this.center;
    addMesh(parts, hw.liner, steel, x, BASALT_TOP, z);
    addMesh(parts, hw.lugs, brass, x, PANEL_TOP + 0.005, z);
    addMesh(parts, hw.coil, brass, x, COIL.y, z);
    addMesh(parts, hw.ledCup, steel, this.ledX, PANEL_TOP + 0.005, this.ledZ);
    addMesh(parts, hw.ledBezel, brass, this.ledX, PANEL_TOP + 0.013, this.ledZ);
  }

  setState(state: SlotState): void {
    const entering = state !== this.state;
    this.state = state;
    const pc = PLAYER_COLORS[this.player];
    let glowTarget = 0;
    let pulse = 0;
    let ledColor = '#3A2E22';
    let ledIntensity = 0.6;
    let ledPulse = 0;
    switch (state) {
      case 'idle':
        ledColor = this.occupied ? pc : '#3A2E22';
        ledIntensity = this.occupied ? 2.4 : 0.6;
        break;
      case 'available':
        glowTarget = 0.36;
        pulse = 3.2;
        ledColor = pc;
        ledIntensity = 2.2;
        ledPulse = 5;
        break;
      case 'hover':
        glowTarget = 1.45;
        ledColor = '#FFF1DC';
        ledIntensity = 4.2;
        break;
      case 'filled':
        ledColor = pc;
        ledIntensity = 2.6;
        break;
      case 'locked':
        ledColor = '#1A1612';
        ledIntensity = 0.2;
        break;
      case 'win':
        glowTarget = 0.92;
        ledColor = '#FFE7A8';
        ledIntensity = 5;
        break;
      case 'lose':
        ledColor = '#2A1A14';
        ledIntensity = 0.3;
        break;
      case 'swapPick':
        glowTarget = 1.05;
        pulse = 6;
        ledColor = '#E6B84C';
        ledIntensity = 4.2;
        ledPulse = 8;
        break;
    }
    this.glow.color.value.set(state === 'swapPick' || state === 'win' ? '#E6B84C' : pc);
    this.glow.pulse.value = pulse;
    this.glowBase = glowTarget;
    this.glowTween?.kill();
    if (entering && (state === 'hover' || state === 'swapPick')) {
      // tactile pop: the glow flares past its target and settles
      this.glow.opacity.value = Math.max(this.glow.opacity.value, glowTarget * 1.7);
      this.glowTween = gsap.to(this.glow.opacity, { value: glowTarget, duration: 0.4, ease: 'power3.out' });
    } else {
      this.glowTween = gsap.to(this.glow.opacity, { value: glowTarget, duration: 0.25, ease: 'power2.out' });
    }
    // the brass lip springs up a hair under the cursor (and for a swap pick)
    const lift = state === 'hover' ? 1 : state === 'swapPick' ? 0.6 : 0;
    const spring = { duration: lift ? 0.22 : 0.3, ease: lift ? 'back.out(4)' : 'power2.out', overwrite: true };
    gsap.to(this.lip.position, { y: PANEL_TOP + 0.002 + 0.018 * lift, ...spring });
    gsap.to(this.lip.scale, { x: 1 + 0.04 * lift, z: 1 + 0.04 * lift, ...spring });
    gsap.killTweensOf(this.led.intensity);
    this.ledBase = ledIntensity;
    this.led.color.value.set(ledColor);
    this.led.intensity.value = ledIntensity;
    this.led.pulse.value = ledPulse;
  }

  /** The brass-rimmed well flares (a slab lands, a winner is crowned) and decays back to the state's glow. */
  flare(peak = 1.8, duration = 0.6): void {
    this.glowTween?.kill();
    this.glow.opacity.value = Math.max(this.glow.opacity.value, peak);
    this.glowTween = gsap.to(this.glow.opacity, { value: this.glowBase, duration, ease: 'power2.out' });
  }

  /** Impact flash of the status LED, decaying back to the current state's level. */
  flashLed(peak = 9, duration = 0.7): void {
    gsap.killTweensOf(this.led.intensity);
    this.led.intensity.value = peak;
    gsap.to(this.led.intensity, { value: this.ledBase, duration, ease: 'power2.out' });
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Pedestal (Kinetic Horological Extraction Altar)
   ────────────────────────────────────────────────────────────────────────── */
/** Teeth of the inner vernier ring: its gaps leak the channel light, and the spill on the basalt follows them. */
const VERNIER_TEETH = 48;
const VERNIER_PITCH = TAU / VERNIER_TEETH;
/** Top radius of the stepped basalt foundation ring (its foot is 0.06 wider). */
const STEP_R = PEDESTAL.baseR + 0.1;

export class Pedestal {
  readonly group = new THREE.Group();
  readonly ring: THREE.Mesh;
  readonly innerRing: THREE.Mesh;
  readonly channel: EmissiveHandle;
  readonly anchor = new THREE.Object3D();
  /** Angle of the inner vernier ring modulo one tooth pitch (drives the light leaks in the basalt spill). */
  readonly vernierPhase = uniform(0);
  /** Rad/s of the milled ring. */
  spinSpeed = 0.12;
  private spinBoost = 0;

  constructor(mats: { basalt: THREE.Material; brass: THREE.Material; steel: THREE.Material; travertine: THREE.Material }) {
    this.group.position.set(PEDESTAL.x, 0, PEDESTAL.z);
    this.group.name = 'pedestal';
    // static parts, baked below into one draw per material: shadow casters (stone, drum, brass hardware) and flush trim
    const casters = new THREE.Group();
    const trim = new THREE.Group();

    // Wide stepped basalt foundation ring sitting proud of BASALT_TOP, a brass bead running along its top edge
    addMesh(casters, new THREE.CylinderGeometry(STEP_R, STEP_R + 0.06, 0.042, 96), mats.basalt, 0, BASALT_TOP + 0.021, 0);
    addMesh(trim, new THREE.TorusGeometry(STEP_R, 0.01, 8, 160), mats.brass, 0, BASALT_TOP + 0.04, 0).rotation.x = -Math.PI / 2;

    addMesh(casters, new THREE.CylinderGeometry(PEDESTAL.baseR, PEDESTAL.baseR + 0.06, 0.145, 96), mats.basalt, 0, 0.0725, 0);
    addMesh(trim, new THREE.TorusGeometry(PEDESTAL.baseR + 0.005, 0.022, 12, 160), mats.brass, 0, 0.144, 0).rotation.x = -Math.PI / 2;

    // 8 radial brass anchor lugs + milled hex bolts clamping the pedestal into the monolith table
    const lugGeo = new THREE.BoxGeometry(0.085, 0.075, 0.16);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.024, 6);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      const r = PEDESTAL.baseR + 0.055;
      const yaw = -a + Math.PI / 2;
      addMesh(casters, lugGeo, mats.brass, Math.cos(a) * r, 0.078, Math.sin(a) * r).rotation.y = yaw;
      addMesh(trim, boltGeo, mats.steel, Math.cos(a) * (r + 0.025), 0.122, Math.sin(a) * (r + 0.025)).rotation.y = yaw;
    }

    // 4 fixed cardinal caliper pointers: an arm overhanging the gear teeth just clear of them (teeth top 0.235,
    // tips at r 1.176), carried by a post standing on the basalt base outside the gear's sweep
    const armGeo = new THREE.BoxGeometry(0.05, 0.016, 0.13);
    const postGeo = new THREE.BoxGeometry(0.036, 0.104, 0.036);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const yaw = -a + Math.PI / 2;
      addMesh(casters, armGeo, mats.brass, Math.cos(a) * 1.205, 0.247, Math.sin(a) * 1.205).rotation.y = yaw;
      addMesh(casters, postGeo, mats.brass, Math.cos(a) * 1.245, 0.197, Math.sin(a) * 1.245).rotation.y = yaw;
    }

    // Outer CNC-milled steel ring with 72 gear notches (rotates CW)
    const ringShape = gearShape(1.17, 1.115, 1.002, 72);
    const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
      depth: 0.085,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 96,
    });
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, mats.steel);
    this.ring.position.y = 0.142;
    this.ring.castShadow = true;
    this.ring.receiveShadow = true;
    this.group.add(this.ring);

    // 24 engraved brass vernier ticks + 12 recessed cap screws on the outer steel ring (ring-local, turning with it)
    const ringBrass = new THREE.Group();
    const tickGeo = new THREE.BoxGeometry(0.013, 0.005, 0.072);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      addMesh(ringBrass, tickGeo, mats.brass, Math.cos(a) * 1.06, 0.094, Math.sin(a) * 1.06).rotation.y = -a + Math.PI / 2;
    }
    const screwGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.008, 12);
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * TAU;
      addMesh(ringBrass, screwGeo, mats.brass, Math.cos(a) * 1.045, 0.094, Math.sin(a) * 1.045);
    }
    bakeStatic(ringBrass, this.ring);

    // Inner counter-rotating brushed brass vernier ring hugging the drum (r 0.925–0.953): the outer half of the
    // channel stays open all round, so the rarity colour reads as a full ring, and light leaks between its teeth
    const innerShape = gearShape(0.95, 0.94, 0.928, VERNIER_TEETH);
    const innerGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 1,
      curveSegments: 72,
    });
    innerGeo.rotateX(-Math.PI / 2);
    this.innerRing = new THREE.Mesh(innerGeo, mats.brass);
    this.innerRing.position.y = 0.214;
    this.innerRing.receiveShadow = true;
    this.group.add(this.innerRing);

    // Luminous emissive channel between the drum and the steel ring (the rarity colour cue), raised close to the
    // steel ring's top so the near side is not swallowed by it from the low cameras
    this.channel = emissiveMaterial('#8C8F94', 1.35);
    const channel = new THREE.Mesh(new THREE.RingGeometry(0.922, 1.0, 160), this.channel.material);
    channel.rotation.x = -Math.PI / 2;
    channel.position.y = 0.222;
    this.group.add(channel);

    // the channel light spills on the basalt around the base, leaking through the vernier teeth
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(6.6, 6.6),
      pedestalSpillMaterial(this.channel.color, this.channel.intensity, this.vernierPhase, VERNIER_TEETH),
    );
    spill.rotation.x = -Math.PI / 2;
    spill.position.y = BASALT_TOP + 0.006;
    spill.renderOrder = 1;
    this.group.add(spill);

    // inner travertine altar drum + brass bezel
    addMesh(casters, new THREE.CylinderGeometry(0.92, 0.92, PEDESTAL.discTopY, 96), mats.travertine, 0, PEDESTAL.discTopY / 2, 0);
    addMesh(trim, new THREE.TorusGeometry(0.92, 0.015, 12, 160), mats.brass, 0, PEDESTAL.discTopY, 0).rotation.x = -Math.PI / 2;

    // Brass inlays on the travertine disc, laid on the emblem's own lines: the 372 px ring (r 0.647, inside the
    // circular legend), the 38 px hub ring and the 4 cardinal crosshair bars
    const inlayY = PEDESTAL.discTopY + 0.001;
    addMesh(trim, new THREE.TorusGeometry(0.647, 0.0045, 8, 128), mats.brass, 0, inlayY, 0).rotation.x = -Math.PI / 2;
    addMesh(trim, new THREE.TorusGeometry(0.066, 0.004, 8, 64), mats.brass, 0, inlayY, 0).rotation.x = -Math.PI / 2;
    const barGeo = new THREE.BoxGeometry(0.008, 0.004, 0.36);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      addMesh(trim, barGeo, mats.brass, Math.sin(a) * 0.36, PEDESTAL.discTopY + 0.0015, Math.cos(a) * 0.36).rotation.y = -a;
    }

    bakeStatic(casters, this.group, true, true);
    bakeStatic(trim, this.group);

    const emblem = new THREE.Mesh(
      new THREE.CircleGeometry(0.89, 96),
      new THREE.MeshStandardNodeMaterial({ map: pedestalEmblemTexture(), transparent: true, roughness: 0.72, depthWrite: false }),
    );
    emblem.rotation.x = -Math.PI / 2;
    emblem.position.y = PEDESTAL.discTopY + 0.0018;
    emblem.receiveShadow = true;
    this.group.add(emblem);

    this.anchor.position.set(0, PEDESTAL.slabY, 0);
    this.group.add(this.anchor);
  }

  /** Change the channel colour/intensity with a quick ramp. */
  setGlow(hex: string, intensity: number, duration = 0.35): void {
    const target = new THREE.Color(hex);
    gsap.to(this.channel.color.value, { r: target.r, g: target.g, b: target.b, duration, ease: 'power2.out' });
    gsap.to(this.channel.intensity, { value: intensity, duration, ease: 'power2.out' });
  }

  /** Mechanical spin-up burst. */
  kick(amount = 6, duration = 1.2): void {
    gsap.killTweensOf(this, 'spinBoost');
    this.spinBoost = amount;
    gsap.to(this, { spinBoost: 0, duration, ease: 'power3.out' });
  }

  update(dt: number): void {
    const w = this.spinSpeed + this.spinBoost;
    // both rings are rotationally periodic: wrapping keeps the angles (and the shader phase) small forever
    this.ring.rotation.y = (this.ring.rotation.y + w * dt) % TAU;
    this.innerRing.rotation.y = (this.innerRing.rotation.y - w * 0.62 * dt) % TAU;
    this.vernierPhase.value = this.innerRing.rotation.y % VERNIER_PITCH;
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Key light (motorised studio Fresnel spot + barn doors + volumetric cone)
   ────────────────────────────────────────────────────────────────────────── */
const _coneDir = new THREE.Vector3();
const _coneUp = new THREE.Vector3(0, 1, 0);
const _keyHome = new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);

export class KeyLight {
  readonly spot: THREE.SpotLight;
  readonly group = new THREE.Group();
  readonly coneColor = uniform(new THREE.Color('#FFE9CF'));
  readonly coneOpacity = uniform(0.16);
  readonly housing = new THREE.Group();
  private cone: THREE.Mesh;
  private lens: EmissiveHandle;
  private baseIntensity = 190;
  private readonly aimTarget = new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);
  private readonly aimSmooth = new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);
  readonly origin = new THREE.Vector3(0, 9.4, 0.4);
  private readonly homeLength: number;
  private intensityTween: gsap.core.Tween | null = null;
  private colorTween: gsap.core.Tween | null = null;

  constructor(brass: THREE.Material, steel: THREE.Material) {
    this.spot = new THREE.SpotLight('#FFE9CF', this.baseIntensity, 0, 0.3, 0.55, 2);
    this.spot.position.copy(this.origin);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(2048, 2048);
    this.spot.shadow.bias = -0.0003;
    this.spot.shadow.normalBias = 0.02;
    this.spot.shadow.radius = 4;
    this.spot.shadow.camera.near = 2;
    this.spot.shadow.camera.far = 20;
    this.group.add(this.spot);
    this.group.add(this.spot.target);
    this.spot.target.position.copy(this.aimTarget);

    // volumetric cone with subtle optical Fresnel beam flutes
    const h = this.origin.distanceTo(this.aimTarget);
    this.homeLength = this.origin.distanceTo(_keyHome);
    const radius = Math.tan(0.3) * h * 1.02;
    const coneGeo = new THREE.ConeGeometry(radius, h, 72, 1, true);
    const coneMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const along = uv().y; // 1 at apex (lamp), 0 at the pool of light
    const facing = abs(dot(normalView, positionViewDirection));
    const edge = pow(facing, float(2.15));
    const fallBottom = smoothstep(0.0, 0.3, along);
    const fallTop = smoothstep(1.0, 0.9, along);
    const drift = mx_noise_float(positionWorld.mul(1.4).add(vec3(0, time.mul(-0.12), time.mul(0.05))))
      .mul(0.28)
      .add(0.78);
    const lp = positionLocal;
    const az = atan(lp.x, lp.z);
    const flutes = sin(az.mul(8.0).add(time.mul(0.06))).mul(0.09).add(0.94);
    const hotAxis = pow(facing, float(5.0)).mul(smoothstep(0.25, 0.92, along)).mul(0.24);
    coneMat.colorNode = this.coneColor.mul(float(1.0).add(hotAxis));
    coneMat.opacityNode = edge.mul(fallBottom).mul(fallTop).mul(drift).mul(flutes).mul(this.coneOpacity);
    this.cone = new THREE.Mesh(coneGeo, coneMat);
    this.cone.renderOrder = 10;
    this.cone.frustumCulled = false;
    this.group.add(this.cone);

    // detailed studio Fresnel spotlight housing (barrel + cooling fins + stepped rings + 4 barn doors + gimbal yoke),
    // built part by part and baked into one draw per material (the lens keeps its own emissive material)
    const bodyMat = new THREE.MeshStandardNodeMaterial({ color: '#141518', metalness: 0.85, roughness: 0.36 });
    const parts = new THREE.Group();
    addMesh(parts, new THREE.CylinderGeometry(0.35, 0.43, 0.82, 40, 1, false), bodyMat).rotation.x = Math.PI / 2;
    const rearCap = addMesh(parts, new THREE.CylinderGeometry(0.31, 0.35, 0.16, 32), steel, 0, 0, -0.46);
    rearCap.rotation.x = Math.PI / 2;

    // 10 radial heatsink fins standing proud of the rear barrel (barrel r ≈ 0.39–0.43 along the fins): the 0.11 side
    // points outwards from r 0.395 to 0.505
    const finGeo = new THREE.BoxGeometry(0.018, 0.11, 0.34);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      addMesh(parts, finGeo, bodyMat, Math.sin(a) * 0.45, Math.cos(a) * 0.45, -0.2).rotation.z = -a;
    }

    addMesh(parts, new THREE.TorusGeometry(0.435, 0.032, 12, 48), brass, 0, 0, 0.41);

    // 4 studio barn-door shutters angled around the aperture
    const leafGeo = new THREE.BoxGeometry(0.44, 0.016, 0.28);
    leafGeo.translate(0, 0, 0.14);
    const hingeGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8);
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
      pivot.position.z = 0.42;
      addMesh(pivot, leafGeo, bodyMat, 0, 0.42, 0).rotation.x = -0.58;
      addMesh(pivot, hingeGeo, brass, 0, 0.42, 0).rotation.z = Math.PI / 2;
      parts.add(pivot);
    }

    // Concentric Fresnel lens rings
    for (const r of [0.14, 0.25]) addMesh(parts, new THREE.TorusGeometry(r, 0.006, 6, 36), brass, 0, 0, 0.416);

    addMesh(parts, new THREE.TorusGeometry(0.56, 0.036, 10, 32, Math.PI), steel).rotation.z = Math.PI;
    const boltGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.06, 16);
    for (const sx of [-1, 1]) addMesh(parts, boltGeo, brass, sx * 0.56, 0, 0).rotation.z = Math.PI / 2;
    bakeStatic(parts, this.housing, false, false);

    this.lens = emissiveMaterial('#FFE9CF', 6);
    addMesh(this.housing, new THREE.CircleGeometry(0.37, 40), this.lens.material, 0, 0, 0.412);
    this.housing.position.copy(this.origin).add(new THREE.Vector3(0, 0.25, 0));
    this.group.add(this.housing);

    addMesh(this.group, new THREE.CylinderGeometry(0.042, 0.042, 14, 12), bodyMat, this.origin.x, this.origin.y + 7.6, this.origin.z);
    addMesh(this.group, new THREE.CylinderGeometry(0.11, 0.08, 0.18, 16), brass, this.origin.x, this.origin.y + 0.85, this.origin.z);

    this.layoutCone();
  }

  private layoutCone(): void {
    const dir = _coneDir.subVectors(this.spot.position, this.aimSmooth);
    const h = dir.length();
    dir.normalize();
    this.cone.position.copy(this.aimSmooth).addScaledVector(dir, h / 2);
    this.cone.quaternion.setFromUnitVectors(_coneUp, dir);
    this.cone.scale.set(1, h / this.homeLength, 1);
  }

  setColor(hex: string, duration = 0.45): void {
    const c = new THREE.Color(hex);
    this.colorTween?.kill();
    const proxy = { t: 0 };
    const from = this.spot.color.clone();
    const coneFrom = this.coneColor.value.clone();
    const lensFrom = this.lens.color.value.clone();
    this.colorTween = gsap.to(proxy, {
      t: 1,
      duration,
      ease: 'power2.out',
      onUpdate: () => {
        this.spot.color.copy(from).lerp(c, proxy.t);
        this.coneColor.value.copy(coneFrom).lerp(c, proxy.t);
        this.lens.color.value.copy(lensFrom).lerp(c, proxy.t);
      },
    });
  }

  /** Multiplier on the base intensity (1 = default). */
  setIntensity(mult: number, duration = 0.45, ease = 'power2.out'): void {
    this.intensityTween?.kill();
    const proxy = { v: this.spot.intensity / this.baseIntensity };
    this.intensityTween = gsap.to(proxy, {
      v: mult,
      duration,
      ease,
      onUpdate: () => {
        this.spot.intensity = this.baseIntensity * proxy.v;
        this.coneOpacity.value = 0.16 * Math.min(2.6, proxy.v);
        this.lens.intensity.value = 6 * proxy.v;
      },
    });
  }

  /** Aperture in radians (narrow = dramatic). */
  setAngle(angle: number, duration = 0.5): void {
    gsap.to(this.spot, { angle, duration, ease: 'power2.inOut', overwrite: true });
    gsap.to(this.cone.scale, { x: angle / 0.3, z: angle / 0.3, duration, ease: 'power2.inOut', overwrite: true });
  }

  aimAt(p: THREE.Vector3): void {
    this.aimTarget.copy(p);
  }

  /** Aim back at the pedestal (the key light's home). */
  resetAim(): void {
    this.aimTarget.copy(_keyHome);
  }

  update(dt: number): void {
    this.aimSmooth.lerp(this.aimTarget, 1 - Math.exp(-dt * 4));
    this.spot.target.position.copy(this.aimSmooth);
    this.housing.lookAt(this.aimSmooth);
    const sx = this.cone.scale.x;
    const sz = this.cone.scale.z;
    this.layoutCone();
    this.cone.scale.x = sx;
    this.cone.scale.z = sz;
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Scene manager
   ────────────────────────────────────────────────────────────────────────── */
export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly slots: [SlotAnchor[], SlotAnchor[]] = [[], []];
  readonly pedestal: Pedestal;
  readonly key: KeyLight;
  readonly sideLights: [THREE.SpotLight, THREE.SpotLight];
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  readonly scoreLeds: [EmissiveHandle[], EmissiveHandle[]] = [[], []];
  readonly turnBar: EmissiveHandle;
  readonly slits: EmissiveHandle[] = [];
  readonly uplights: THREE.SpotLight[] = [];
  /** Group that VFX and slabs can be parented to (world space). */
  readonly fxRoot = new THREE.Group();
  readonly slabRoot = new THREE.Group();
  readonly dustColor = uniform(new THREE.Color('#FFE6C4'));
  /** Light shafts, floor pools and mist. */
  readonly atmosphere: Atmosphere;
  /** Pooled bar of light that sweeps a player's panel (victory). */
  readonly panelSweep = new PanelSweep();
  private dust: THREE.Sprite | null = null;
  /** Ambient accents that dim with the room (see `setAmbience`). */
  private plinthGlow!: EmissiveHandle;
  private upLens!: EmissiveHandle;
  private readonly enamels: EmissiveHandle[] = [];
  private readonly tagMats: THREE.MeshStandardNodeMaterial[] = [];
  private ledIdleTl: gsap.core.Timeline | null = null;
  private readonly tmpColor = new THREE.Color();

  private readonly raycaster = new THREE.Raycaster();
  private readonly hitMeshes: THREE.Mesh[] = [];
  private ambienceLevel = 1;
  private readonly baseSide = 420;
  private readonly baseHemi = 0.34;
  private readonly baseFogDensity = 0.025;
  readonly fogBase = new THREE.Color('#0B0C0F');
  private readonly mats: SceneMaterials;

  constructor(renderer: THREE.WebGPURenderer, aspect: number) {
    this.rig = new CameraRig(aspect);
    const scene = this.scene;
    scene.background = new THREE.Color('#0B0C0F');
    this.fog = new THREE.FogExp2(this.fogBase.getHex(), this.baseFogDensity);
    scene.fog = this.fog;

    // PBR reflections from a tailored vault light-box (buildVaultEnvironment) instead of three's RoomEnvironment:
    // warm louvers and brass rim strips give the metals crisp edges, and its dark zone along the overhead-front
    // mirror angle keeps the slab glass clear at PRESENT_TILT. Kept low and scaled with the room ambience, so
    // the warm env neither tints the grey concrete nor lifts the OP blackouts.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const vaultEnv = buildVaultEnvironment();
    const env = pmrem.fromScene(vaultEnv.scene, 0.035).texture;
    scene.environment = env;
    scene.environmentIntensity = ENV_INTENSITY;
    vaultEnv.dispose();
    pmrem.dispose();

    this.mats = createSceneMaterials();

    this.buildTable();
    this.buildPanels();
    this.pedestal = new Pedestal({
      basalt: this.mats.basalt,
      brass: this.mats.brassRadial,
      steel: this.mats.steel,
      travertine: this.mats.travertine,
    });
    scene.add(this.pedestal.group);
    this.turnBar = this.buildFrontChamfer();
    this.buildArchitecture();
    this.buildDust();
    this.atmosphere = new Atmosphere({ slitX: SLIT_X, wallZ: WALL_Z, floorY: TABLE.floorY });
    scene.add(this.atmosphere.group);
    scene.add(this.panelSweep.mesh);

    // ── lights
    this.hemi = new THREE.HemisphereLight('#CFC7B8', '#0A0A0C', this.baseHemi);
    scene.add(this.hemi);

    this.key = new KeyLight(this.mats.brass, this.mats.steel);
    scene.add(this.key.group);

    const mkSide = (player: PlayerId): THREE.SpotLight => {
      const sign = player === 0 ? -1 : 1;
      const col = player === 0 ? '#FFE2CC' : '#E1E8FF';
      const s = new THREE.SpotLight(col, this.baseSide, 0, 0.55, 0.85, 2);
      s.position.set(sign * 9.5, 10.5, 6.5);
      s.target.position.set(sign * 4.7, 0, -0.1);
      s.castShadow = true;
      s.shadow.mapSize.set(2048, 2048);
      s.shadow.bias = -0.0004;
      s.shadow.normalBias = 0.025;
      s.shadow.radius = 6;
      s.shadow.camera.near = 4;
      s.shadow.camera.far = 30;
      scene.add(s, s.target);
      return s;
    };
    this.sideLights = [mkSide(0), mkSide(1)];

    const fill = new THREE.DirectionalLight('#FFF3E6', 0.24);
    fill.position.set(0, 6, 14);
    scene.add(fill);

    scene.add(this.slabRoot, this.fxRoot);
    this.slabRoot.name = 'slabs';
    this.fxRoot.name = 'fx';
  }

  /* ── table body ─────────────────────────────────────────────── */
  private buildTable(): void {
    const s = new THREE.Shape();
    // profile in (−z, y); extruded along X (see rotation below)
    const pts: [number, number][] = [
      [TABLE.minZ + 0.1, TABLE.bottomY],
      [TABLE.maxZ - 0.15, TABLE.bottomY],
      [TABLE.maxZ, TABLE.bottomY + 0.15],
      [TABLE.maxZ, -TABLE.chamferDrop],
      [TABLE.chamferZ, 0],
      [TABLE.minZ + 0.12, 0],
      [TABLE.minZ, -0.12],
    ];
    s.moveTo(-pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(-pts[i]![0], pts[i]![1]);
    s.closePath();
    const len = TABLE.maxX - TABLE.minX;
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: len,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 1,
    });
    geo.rotateY(Math.PI / 2);
    geo.translate(TABLE.minX, 0, 0);
    geo.computeVertexNormals();
    const body = new THREE.Mesh(geo, this.mats.basalt);
    body.receiveShadow = true;
    body.castShadow = true;
    body.name = 'table-body';
    this.scene.add(body);

    // static trim (plinth, brass rails, mouldings, binari…), baked below into one draw per material
    const trim = new THREE.Group();
    const m = this.mats;

    // Stepped recessed brutalist plinth under the table (it never casts: it always sits in the table's shadow)
    const plinthH = TABLE.bottomY - TABLE.floorY;
    const plinthD = 3.4;
    const plinthW = len - 3.2;
    const plinthZ = -0.2;
    addMesh(trim, new THREE.BoxGeometry(plinthW, plinthH, plinthD), m.concreteDark, 0, (TABLE.bottomY + TABLE.floorY) / 2, plinthZ);
    addMesh(trim, new THREE.BoxGeometry(len - 2.4, 0.18, 4.1), m.basalt, 0, TABLE.floorY + 0.09, plinthZ);
    const footTop = TABLE.floorY + 0.185 + 0.012;
    addMesh(trim, new THREE.BoxGeometry(len - 2.36, 0.024, 4.14), m.brass, 0, footTop - 0.012, plinthZ);

    // Warm cove light along the foot of the plinth (front + both sides), under the floating monolith: seen from
    // the title pose, which looks under the table's overhang
    {
      const t = 0.024;
      const front = new THREE.BoxGeometry(plinthW + 2 * t, 0.018, t);
      front.translate(0, 0, plinthZ + plinthD / 2 + t / 2);
      const parts: THREE.BufferGeometry[] = [front];
      for (const sx of [-1, 1]) {
        const side = new THREE.BoxGeometry(t, 0.018, plinthD);
        side.translate(sx * (plinthW / 2 + t / 2), 0, plinthZ);
        parts.push(side);
      }
      const strip = mergeGeometries(parts, false)!;
      for (const p of parts) p.dispose();
      this.plinthGlow = emissiveMaterial('#FFE0B5', PLINTH_GLOW);
      addMesh(this.scene, strip, this.plinthGlow.material, 0, footTop + 0.009, 0);
    }

    // Architectural brass mouldings along the lower front & side skirts, meeting at the rounded corners: the front
    // one ends on the side ones' inner faces, the side ones run out to the front one's face
    const mouldY = -0.72;
    const mouldOut = 0.032;
    const half = 0.01;
    addMesh(trim, new THREE.BoxGeometry(len + 2 * (mouldOut - half), 0.022, 2 * half), m.brass, 0, mouldY, TABLE.maxZ + mouldOut);
    {
      const z0 = TABLE.minZ + 0.1;
      const z1 = TABLE.maxZ + mouldOut + half;
      const sideGeo = new THREE.BoxGeometry(2 * half, 0.022, z1 - z0);
      for (const sx of [-1, 1]) addMesh(trim, sideGeo, m.brassZ, sx * (TABLE.maxX + mouldOut), mouldY, (z0 + z1) / 2);
    }

    // Brass inlay rails running the full back edge + front chamfer ridge (proud of BASALT_TOP = 0.03)
    const zBack = TABLE.minZ + 0.36;
    const zFront = TABLE.chamferZ - 0.04;
    addMesh(trim, new RoundedBoxGeometry(len - 0.4, 0.012, 0.038, 2, 0.004), m.brass, 0, BASALT_TOP + 0.005, zBack);
    addMesh(trim, new RoundedBoxGeometry(len - 0.24, 0.012, 0.038, 2, 0.004), m.brass, 0, BASALT_TOP + 0.005, zFront);

    // side rails + 4 machined brass corner caps framing the monolith top
    const sideRailGeo = new RoundedBoxGeometry(0.036, 0.012, zFront - zBack + 0.038, 2, 0.004);
    const capGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.016, 16);
    for (const sx of [-1, 1]) {
      const xEdge = sx * (TABLE.maxX - 0.22);
      addMesh(trim, sideRailGeo, m.brassZ, xEdge, BASALT_TOP + 0.005, (zBack + zFront) / 2);
      for (const zc of [zBack, zFront]) addMesh(trim, capGeo, m.brass, xEdge, BASALT_TOP + 0.007, zc);
    }

    // Centre plaque (travertine framed in a stepped brass bezel + 4 corner pins) with engraved logotype
    addMesh(trim, new RoundedBoxGeometry(2.8, 0.022, 1.15, 3, 0.01), m.brass, 0, BASALT_TOP + 0.009, 1.95);

    const plaque = addMesh(this.scene, new RoundedBoxGeometry(2.68, 0.034, 1.03, 3, 0.014), m.travertine, 0, BASALT_TOP + 0.02, 1.95);
    plaque.receiveShadow = true;
    plaque.castShadow = true;

    const pinGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) addMesh(trim, pinGeo, m.brass, sx * 1.24, BASALT_TOP + 0.038, 1.95 + sz * 0.42);
    }

    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 0.94),
      new THREE.MeshStandardNodeMaterial({ map: centerPlaqueTexture(), transparent: true, roughness: 0.78, depthWrite: false }),
    );
    logo.rotation.x = -Math.PI / 2;
    logo.position.set(0, BASALT_TOP + 0.0385, 1.95);
    this.scene.add(logo);

    // Articulated brass "binari" conduits linking the pedestal base to both player inlay panels
    const mainRailGeo = new RoundedBoxGeometry(0.34, 0.01, 0.032, 2, 0.003);
    const sideRailLinkGeo = new RoundedBoxGeometry(0.4, 0.01, 0.02, 2, 0.003);
    const mainNodeGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.014, 12);
    const sideNodeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.014, 12);
    for (const sign of [-1, 1]) {
      for (const dz of [-0.46, 0, 0.46]) {
        const main = dz === 0;
        addMesh(trim, main ? mainRailGeo : sideRailLinkGeo, m.brass, sign * 1.54, BASALT_TOP + 0.004, PEDESTAL.z + dz);
        addMesh(trim, main ? mainNodeGeo : sideNodeGeo, m.brass, sign * 1.66, BASALT_TOP + 0.006, PEDESTAL.z + dz);
      }
    }
    // Brass conduit linking pedestal south to the centre VERSUS // ARCHIVE plaque
    const linkGeo = new RoundedBoxGeometry(0.02, 0.01, 0.56, 2, 0.003);
    for (const dx of [-0.18, 0.18]) addMesh(trim, linkGeo, m.brassZ, dx, BASALT_TOP + 0.004, 1.12);

    bakeStatic(trim, this.scene);
  }

  /* ── player inlay panels + slots ────────────────────────────── */
  private buildPanels(): void {
    const trim = new THREE.Group();
    const hardware = new THREE.Group();
    const hw = slotHardwareGeometries();
    for (const player of [0, 1] as PlayerId[]) {
      const b = panelBounds(player);
      const w = b.x1 - b.x0;
      const d = b.z1 - b.z0;
      const cx = (b.x0 + b.x1) / 2;
      const cz = (b.z0 + b.z1) / 2;

      // travertine slab with wells cut out
      const shape = roundedRectShape(w, d, 0.06, cx, -cz);
      for (let i = 0; i < 7; i++) {
        const c = slotCenter(player, i);
        shape.holes.push(roundedRectPath(SLOT_WELL.W, SLOT_WELL.H, 0.035, c.x, -c.z));
      }
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: PANEL_TOP,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2,
        curveSegments: 6,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -0.006, 0);
      const panel = new THREE.Mesh(geo, this.mats.travertine);
      panel.receiveShadow = true;
      panel.castShadow = true;
      panel.name = `panel-${player}`;
      this.scene.add(panel);

      // beveled brass border around the entire travertine inlay panel (proud of BASALT_TOP)
      const border = roundedRectShape(w + 0.13, d + 0.13, 0.092, cx, -cz);
      border.holes.push(roundedRectPath(w + 0.026, d + 0.026, 0.064, cx, -cz));
      const bGeo = new THREE.ExtrudeGeometry(border, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
        curveSegments: 8,
      });
      bGeo.rotateX(-Math.PI / 2);
      addMesh(trim, bGeo, this.mats.brass, 0, BASALT_TOP, 0);

      // Player colour enamel strip housed inside a brass bezel channel along the outer edge (a quiet inlay, not a tube)
      const outerX = player === 0 ? b.x0 - 0.17 : b.x1 + 0.17;
      addMesh(trim, new RoundedBoxGeometry(0.058, 0.012, d - 0.16, 2, 0.004), this.mats.brassZ, outerX, BASALT_TOP + 0.005, cz);

      const enamel = emissiveMaterial(PLAYER_COLORS[player], ENAMEL_GLOW);
      addMesh(this.scene, new RoundedBoxGeometry(0.028, 0.014, d - 0.22, 2, 0.004), enamel.material, outerX, BASALT_TOP + 0.007, cz);
      this.enamels.push(enamel);

      // Player tag decal in front of the panel (raised above BASALT_TOP so it reads clearly on the basalt)
      const tagMat = new THREE.MeshStandardNodeMaterial({
        map: railNumeralTexture(player === 0 ? 'P1 · VERMIGLIO' : 'P2 · COBALTO', PLAYER_COLORS[player]),
        transparent: true,
        roughness: 0.45,
        depthWrite: false,
        emissive: new THREE.Color(PLAYER_COLORS[player]),
        emissiveIntensity: TAG_GLOW,
      });
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.42), tagMat);
      tag.rotation.x = -Math.PI / 2;
      tag.position.set(cx, BASALT_TOP + 0.0025, b.z1 + 0.27);
      this.scene.add(tag);
      this.tagMats.push(tagMat);

      for (let i = 0; i < 7; i++) {
        const slot = new SlotAnchor(player, i, this.mats.brass);
        slot.addHardware(hardware, hw, this.mats.brass, this.mats.steel);
        this.slots[player].push(slot);
        this.hitMeshes.push(slot.hit);
        this.scene.add(slot.group);
        slot.setState('idle');
      }
    }
    bakeStatic(trim, this.scene);
    bakeStatic(hardware, this.scene);
  }

  /* ── front chamfer: Dieter Rams recessed console (score LEDs + turn bar) ── */
  private buildFrontChamfer(): EmissiveHandle {
    const angle = Math.atan2(TABLE.chamferDrop, TABLE.maxZ - TABLE.chamferZ); // slope
    // Account for the table extrusion's 0.03 bevel along the chamfer outward normal so bezels sit cleanly proud
    const BEVEL_OUT = 0.031;
    const placeOnChamfer = (obj: THREE.Object3D, basePos: THREE.Vector3, lift: number): void => {
      obj.position.copy(basePos);
      obj.rotation.x = angle;
      obj.translateY(BEVEL_OUT + lift);
    };
    // static console parts, baked below into one brass + one steel draw
    const parts = new THREE.Group();
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Vector3, lift: number): void => {
      placeOnChamfer(addMesh(parts, geo, mat), at, lift);
    };

    /*
     * Every module is a real recess: an open brass lunette (frame, top at lift + 0.022) seated on the backing plate,
     * a dark steel floor sunk 0.006 below the lunette's top with a hairline gap to its walls, and the LED lens
     * rising 0.007 above it.
     */
    const ledGeo = new RoundedBoxGeometry(0.43, 0.032, 0.115, 3, 0.012);
    const lunetteGeo = frameGeometry(0.51, 0.19, 0.03, 0.05);
    const insetGeo = new RoundedBoxGeometry(0.44, 0.012, 0.12, 2, 0.004);

    for (const player of [0, 1] as PlayerId[]) {
      // Milled dark console backing plate grouping the 7 score modules, framed in brass
      const pFirst = scoreLedPosition(player, 0);
      const pLast = scoreLedPosition(player, 6);
      const railCenter = pFirst.clone().add(pLast).multiplyScalar(0.5);
      const railSpan = Math.abs(pFirst.x - pLast.x) + 0.76;
      put(new RoundedBoxGeometry(railSpan + 0.06, 0.014, 0.26, 2, 0.006), this.mats.brass, railCenter, 0.002);
      put(new RoundedBoxGeometry(railSpan, 0.018, 0.22, 2, 0.006), this.mats.steel, railCenter, 0.005);

      for (let i = 0; i < 7; i++) {
        const p = scoreLedPosition(player, i);
        put(lunetteGeo, this.mats.brass, p, 0.003);
        put(insetGeo, this.mats.steel, p, 0.013);

        const led = emissiveMaterial('#2A2018', 0.5);
        const m = new THREE.Mesh(ledGeo, led.material);
        placeOnChamfer(m, p, 0.016);
        this.scene.add(m);
        this.scoreLeds[player].push(led);
      }
    }

    // turn bar: same recess, its lunette seated straight on the stone (no backing plate)
    const mid = scoreLedPosition(0, 0).setX(0);
    put(frameGeometry(4.42, 0.19, 0.03, 0.05), this.mats.brass, mid, 0);
    put(new RoundedBoxGeometry(4.35, 0.012, 0.12, 2, 0.004), this.mats.steel, mid, 0.01);

    const bar = emissiveMaterial('#F2EDE4', 1.2);
    const barMesh = new THREE.Mesh(new RoundedBoxGeometry(4.2, 0.032, 0.086, 3, 0.012), bar.material);
    placeOnChamfer(barMesh, mid, 0.016);
    this.scene.add(barMesh);

    // Center reference clasp dividing the turn bar into P1 / P2 halves
    put(new THREE.BoxGeometry(0.036, 0.04, 0.21), this.mats.brass, mid, 0.016);

    bakeStatic(parts, this.scene, false, false);
    return bar;
  }

  /* ── brutalist vault architecture ───────────────────────────── */
  private buildArchitecture(): void {
    const m = this.mats;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), m.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = TABLE.floorY;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // walls, pillars, beams and their brass details never move: baked below into one draw per material
    const parts = new THREE.Group();

    // Brass perimeter inlay framing the Monolith Table sanctuary on the vault floor
    const floorFrameW = 21.4;
    const floorFrameD = 10.8;
    const fShape = roundedRectShape(floorFrameW, floorFrameD, 0.18, 0, 0.2);
    fShape.holes.push(roundedRectPath(floorFrameW - 0.09, floorFrameD - 0.09, 0.14, 0, 0.2));
    const fGeo = new THREE.ShapeGeometry(fShape, 8);
    fGeo.rotateX(-Math.PI / 2);
    addMesh(parts, fGeo, m.brass, 0, TABLE.floorY + 0.004, 0);

    const wallZ = WALL_Z;
    addMesh(parts, new THREE.BoxGeometry(70, 30, 1), m.concrete, 0, TABLE.floorY + 15, wallZ - 0.5);

    // Architectural concrete base dado plinth along the back wall
    addMesh(parts, new THREE.BoxGeometry(70, 1.1, 0.36), m.concreteDark, 0, TABLE.floorY + 0.55, wallZ + 0.18);

    // side walls + dado plinths
    const sideWallGeo = new THREE.BoxGeometry(1, 30, 50);
    const sideDadoGeo = new THREE.BoxGeometry(0.36, 1.1, 50);
    for (const sign of [-1, 1]) {
      addMesh(parts, sideWallGeo, m.concrete, sign * 26, TABLE.floorY + 15, 4);
      addMesh(parts, sideDadoGeo, m.concreteDark, sign * 25.32, TABLE.floorY + 0.55, 4);
    }

    // Brutalist concrete pillars + brass floor uplight canisters
    const pillarGeo = new THREE.BoxGeometry(1.5, 30, 1.5);
    const pillarBaseGeo = new THREE.BoxGeometry(1.74, 0.45, 1.74);
    const canGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.08, 20);
    const lensGeo = new THREE.CircleGeometry(0.12, 20);
    lensGeo.rotateX(-Math.PI / 2);
    this.upLens = emissiveMaterial('#FFE4C2', UPLENS_GLOW);
    const pillarX = [-16, -8.5, 8.5, 16];
    for (const x of pillarX) {
      addMesh(parts, pillarGeo, m.concrete, x, TABLE.floorY + 15, -11.5);
      addMesh(parts, pillarBaseGeo, m.concreteDark, x, TABLE.floorY + 0.225, -11.5);

      // Physical recessed floor uplight fixture
      addMesh(parts, canGeo, m.brass, x, TABLE.floorY + 0.04, -10.2);
      addMesh(parts, lensGeo, this.upLens.material, x, TABLE.floorY + 0.082, -10.2);

      // grazing uplight
      const up = new THREE.SpotLight('#FFE4C2', 95, 18, 0.32, 0.9, 2);
      up.position.set(x, TABLE.floorY + 0.2, -10.2);
      up.target.position.set(x, TABLE.floorY + 12, -11.2);
      this.scene.add(up, up.target);
      this.uplights.push(up);
    }

    // side pillars closer to camera, deep in shadow
    for (const sign of [-1, 1]) addMesh(parts, pillarGeo, m.concreteDark, sign * 19, TABLE.floorY + 15, 1.5);

    // Light slits in the back wall (raking light fissures) framed by precision brass architectural reveals
    const jambGeo = new THREE.BoxGeometry(0.045, 22.2, 0.28);
    for (const x of SLIT_X) {
      const wSlit = x === 0 ? 0.13 : 0.085;
      const h = emissiveMaterial('#FFE7C6', x === 0 ? 3.4 : 2.3);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(wSlit, 22, 0.2), h.material);
      slit.position.set(x, TABLE.floorY + 13, wallZ + 0.02);
      this.scene.add(slit);
      this.slits.push(h);
      for (const sx of [-1, 1]) addMesh(parts, jambGeo, m.brass, x + sx * (wSlit / 2 + 0.025), TABLE.floorY + 13, wallZ + 0.06);
    }

    // Coffered Tadao Ando ceiling: 5 monumental beams across the room, and 2 purlins running from the back wall's
    // face to the front beam, set between the pillar lines and the side fissures (never across a slit)
    const beamGeo = new THREE.BoxGeometry(48, 1.5, 1.5);
    const beamZ = [-13.5, -7.8, -2.0, 3.8, 9.5];
    for (const bz of beamZ) addMesh(parts, beamGeo, m.concreteDark, 0, 17.4, bz);
    const purlinZ0 = wallZ;
    const purlinZ1 = beamZ[beamZ.length - 1]! + 0.75;
    const purlinGeo = new THREE.BoxGeometry(1.1, 1.1, purlinZ1 - purlinZ0);
    for (const bx of [-10.5, 10.5]) addMesh(parts, purlinGeo, m.concreteDark, bx, 18.1, (purlinZ0 + purlinZ1) / 2);

    bakeStatic(parts, this.scene);
  }

  /* ── atmospheric dust motes (lit by the key cone) ───────────── */
  private buildDust(): void {
    const count = 520;
    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const id = float(instanceIndex).mul(5.0);
    const r1 = hash(id.add(1));
    const r2 = hash(id.add(2));
    const r3 = hash(id.add(3));
    const r4 = hash(id.add(4));
    const height = 8.5;
    const y = fract(r2.add(time.mul(0.006).mul(r4.add(0.4)))).mul(height).add(0.15);
    const x = r1.sub(0.5).mul(15).add(sin(time.mul(0.09).add(r4.mul(6.28))).mul(0.45));
    const z = r3.sub(0.5).mul(9).add(sin(time.mul(0.07).add(r1.mul(6.28))).mul(0.35)).add(-0.4);
    mat.positionNode = vec3(x, y, z);
    // brightness inside the key cone
    const ky = 9.4;
    const coneR = max(float(0.05), float(ky).sub(y).div(ky - PEDESTAL.discTopY)).mul(2.9).add(0.05);
    const rr = length(vec3(x.sub(PEDESTAL.x), 0, z.sub(PEDESTAL.z)));
    const lit = smoothstep(coneR, coneR.mul(0.25), rr);
    const tw = sin(time.mul(r4.mul(3).add(1)).add(r1.mul(30))).mul(0.3).add(0.7);
    const d = length(uv().sub(0.5));
    const disc = smoothstep(0.5, 0.0, d);
    mat.colorNode = this.dustColor.mul(lit.mul(1.4).add(0.05)).mul(tw);
    mat.opacityNode = disc.mul(clamp(lit.add(0.12), 0, 1)).mul(0.9);
    mat.scaleNode = r1.mul(0.018).add(0.012);
    const dust = new THREE.Sprite(mat);
    dust.count = count;
    dust.frustumCulled = false;
    dust.renderOrder = 11;
    this.scene.add(dust);
    this.dust = dust;
  }

  /** Low tier: half the dust motes, single-sheet light shafts, one mist layer. */
  setQuality(low: boolean): void {
    this.atmosphere.setQuality(low);
    if (this.dust) this.dust.count = low ? 260 : 520;
  }

  /* ── public API ─────────────────────────────────────────────── */

  /** Pick a slot under normalized device coords. */
  pickSlot(ndc: THREE.Vector2): SlotAnchor | null {
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    const h = hits[0];
    return h ? (h.object.userData.slot as SlotAnchor) : null;
  }

  /** Light `count` score modules for a player. */
  setScore(player: PlayerId, count: number): void {
    const leds = this.scoreLeds[player];
    leds.forEach((l, i) => {
      const on = i < count;
      l.color.value.set(on ? PLAYER_COLORS[player] : '#2A2018');
      gsap.to(l.intensity, { value: on ? 2.2 : 0.5, duration: 0.3 });
    });
  }

  /** Flash one score module (showdown point). */
  flashScoreLed(player: PlayerId, index: number): void {
    const l = this.scoreLeds[player][index];
    if (!l) return;
    l.color.value.set('#FFF4E0');
    l.intensity.value = 14;
    gsap.to(l.intensity, { value: 2.2, duration: 0.9, ease: 'power2.out' });
    gsap.delayedCall(0.18, () => l.color.value.set(PLAYER_COLORS[player]));
  }

  /**
   * A point is scored: a chase of light runs up the player's rail to the module(s) just won, which flare.
   * `top` is the index of the last lit module, `points` how many were lit by this round.
   */
  scoreCascade(player: PlayerId, top: number, points = 1): void {
    const leds = this.scoreLeds[player];
    const last = Math.min(6, top);
    for (let i = 0; i <= last; i++) {
      const l = leds[i];
      if (!l) continue;
      const fresh = i > last - points;
      gsap.killTweensOf(l.intensity);
      gsap.fromTo(
        l.intensity,
        { value: fresh ? 16 : 7 },
        { value: 2.2, duration: fresh ? 1.0 : 0.45, delay: i * 0.05, ease: 'power2.out', immediateRender: false },
      );
      if (fresh) {
        gsap.delayedCall(i * 0.05, () => l.color.value.set('#FFF4E0'));
        gsap.delayedCall(i * 0.05 + 0.2, () => l.color.value.set(PLAYER_COLORS[player]));
      }
    }
  }

  /**
   * A wave of `hex` light runs along a player's whole score rail `laps` times (showdown armed, victory chase),
   * then every module returns to what the score says.
   */
  scoreWave(player: PlayerId, hex: string, laps = 1): void {
    const leds = this.scoreLeds[player];
    const tint = new THREE.Color(hex);
    leds.forEach((l, i) => {
      const rest = { color: l.color.value.clone(), level: l.color.value.equals(this.tmpColor.set('#2A2018')) ? 0.5 : 2.2 };
      gsap.killTweensOf(l.intensity);
      const tl = gsap.timeline({ delay: i * 0.06 });
      for (let k = 0; k < laps; k++) {
        tl.call(() => l.color.value.copy(tint), [], k * 0.62);
        tl.fromTo(l.intensity, { value: 9 }, { value: 1.2, duration: 0.5, ease: 'power2.out', immediateRender: false }, k * 0.62);
      }
      tl.call(() => l.color.value.copy(rest.color));
      tl.to(l.intensity, { value: rest.level, duration: 0.3 });
    });
  }

  /** Title-screen idle: a slow brass tide breathing along both score rails. */
  ledIdle(on: boolean): void {
    this.ledIdleTl?.kill();
    this.ledIdleTl = null;
    if (!on) return;
    const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.4 });
    for (const player of [0, 1] as PlayerId[]) {
      this.scoreLeds[player].forEach((l, i) => {
        tl.call(() => l.color.value.set('#A68B5B'), [], (6 - i) * 0.11);
        tl.fromTo(l.intensity, { value: 0.5 }, { value: 2.4, duration: 0.5, ease: 'sine.out', immediateRender: false }, (6 - i) * 0.11);
        tl.to(l.intensity, { value: 0.5, duration: 1.1, ease: 'sine.inOut' }, (6 - i) * 0.11 + 0.5);
      });
    }
    this.ledIdleTl = tl;
  }

  resetScore(): void {
    this.ledIdle(false);
    for (const row of this.scoreLeds) for (const l of row) gsap.killTweensOf(l.intensity);
    this.setScore(0, 0);
    this.setScore(1, 0);
  }

  /** Turn bar colour: player colour or neutral paper. */
  setTurn(player: PlayerId | null): void {
    const target = new THREE.Color(player === null ? '#F2EDE4' : PLAYER_COLORS[player]);
    gsap.to(this.turnBar.color.value, { r: target.r, g: target.g, b: target.b, duration: 0.6, ease: 'power2.inOut' });
    gsap.to(this.turnBar.intensity, { value: player === null ? 1.0 : 2.4, duration: 0.6 });
    // side light emphasis
    const [l0, l1] = this.sideLights;
    const a = player === null ? 1 : player === 0 ? 1.18 : 0.82;
    const b = player === null ? 1 : player === 1 ? 1.18 : 0.82;
    gsap.to(l0, { intensity: this.baseSide * a * this.ambienceLevel, duration: 0.8 });
    gsap.to(l1, { intensity: this.baseSide * b * this.ambienceLevel, duration: 0.8 });
  }

  /**
   * Room ambience 0..1 — dims hemi, side lights, uplights and their lenses, slits, fog, the PBR environment and the
   * table's ambient accents (enamel inlays, player tags, plinth cove light) for OP drops.
   * The key light is controlled separately via `key`.
   */
  setAmbience(level: number, duration = 0.6): void {
    this.ambienceLevel = level;
    const accent = Math.max(0.2, level);
    gsap.to(this.hemi, { intensity: this.baseHemi * level, duration, overwrite: true });
    for (const s of this.sideLights) gsap.to(s, { intensity: this.baseSide * level, duration, overwrite: true });
    for (const u of this.uplights) gsap.to(u, { intensity: 95 * level, duration, overwrite: true });
    gsap.to(this.upLens.intensity, { value: UPLENS_GLOW * Math.max(0.15, level), duration, overwrite: true });
    gsap.to(this.scene, { environmentIntensity: ENV_INTENSITY * (0.45 + 0.55 * level), duration, overwrite: true });
    gsap.to(this.atmosphere.level, { value: Math.max(0.1, level), duration, overwrite: true });
    gsap.to(this.plinthGlow.intensity, { value: PLINTH_GLOW * accent, duration, overwrite: true });
    for (const e of this.enamels) gsap.to(e.intensity, { value: ENAMEL_GLOW * accent, duration, overwrite: true });
    for (const t of this.tagMats) gsap.to(t, { emissiveIntensity: TAG_GLOW * accent, duration, overwrite: true });
    this.slits.forEach((h, i) =>
      gsap.to(h.intensity, { value: (i === 1 ? 3.4 : 2.3) * Math.max(0.15, level), duration, overwrite: true }),
    );
  }

  /** Atmospheric haze reaction (OP flashes): pulse fog colour + density. */
  hazePulse(hex: string, strength = 1, duration = 1.2): void {
    const c = new THREE.Color(hex).multiplyScalar(0.18 * strength).add(this.fogBase);
    this.fog.color.copy(c);
    this.fog.density = this.baseFogDensity * (1 + 0.8 * strength);
    gsap.to(this.fog.color, { r: this.fogBase.r, g: this.fogBase.g, b: this.fogBase.b, duration, ease: 'power2.out', overwrite: true });
    gsap.to(this.fog, { density: this.baseFogDensity, duration, ease: 'power2.out', overwrite: true });
    // shafts and mist catch the flash too
    const at = this.atmosphere;
    at.pulseColor.value.set(hex);
    at.pulse.value = Math.min(1.5, 0.55 * strength);
    gsap.to(at.pulse, { value: 0, duration, ease: 'power2.out', overwrite: true });
    const bg = this.scene.background as THREE.Color;
    bg.copy(c);
    gsap.to(bg, { r: this.fogBase.r, g: this.fogBase.g, b: this.fogBase.b, duration, ease: 'power2.out', overwrite: true });
  }

  update(dt: number, t: number): void {
    this.pedestal.update(dt);
    this.key.update(dt);
    this.rig.update(dt, t);
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   helpers
   ────────────────────────────────────────────────────────────────────────── */
/** Back wall plane and the light fissures cut into it. */
const WALL_Z = -17;
const SLIT_X = [-12.25, 0, 12.25] as const;

function createSceneMaterials() {
  return {
    basalt: basaltMaterial(),
    travertine: travertineMaterial(),
    brass: brassMaterial('x'),
    brassZ: brassMaterial('z'),
    brassRadial: brassMaterial('radial'),
    steel: milledSteelMaterial(),
    concrete: andoConcreteMaterial(),
    concreteDark: andoConcreteMaterial('#3E3C38'),
    floor: floorMaterial(),
  };
}
type SceneMaterials = ReturnType<typeof createSceneMaterials>;

/* ──────────────────────────────────────────────────────────────────────────
   geometry helpers
   ────────────────────────────────────────────────────────────────────────── */
function roundedRectShape(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  traceRoundedRect(s, w, h, r, cx, cy);
  return s;
}

function roundedRectPath(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Path {
  const p = new THREE.Path();
  traceRoundedRect(p, w, h, r, cx, cy);
  return p;
}

function traceRoundedRect(p: THREE.Path, w: number, h: number, r: number, cx: number, cy: number): void {
  const x = cx - w / 2;
  const y = cy - h / 2;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r);
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h);
  p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r);
  p.quadraticCurveTo(x, y, x + r, y);
}

/**
 * Open rounded-rect brass frame (lunette) lying in xz, extruded upwards: outer w × d, walls `rim` thick.
 * Spans y −0.002…0.022 (0.02 depth + 0.002 bevel each side).
 */
function frameGeometry(w: number, d: number, rim: number, r: number): THREE.ExtrudeGeometry {
  const s = roundedRectShape(w, d, r);
  s.holes.push(roundedRectPath(w - 2 * rim, d - 2 * rim, Math.max(0.006, r - rim)));
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.02,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 6,
  });
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Annulus with rectangular notches on the outer rim (milled gear ring). */
function gearShape(outer: number, notch: number, inner: number, teeth: number): THREE.Shape {
  const s = new THREE.Shape();
  const seg = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * seg;
    const a1 = a0 + seg * 0.62;
    const a2 = a0 + seg * 0.7;
    const a3 = a0 + seg * 0.92;
    const pts: [number, number][] = [
      [Math.cos(a0) * outer, Math.sin(a0) * outer],
      [Math.cos(a1) * outer, Math.sin(a1) * outer],
      [Math.cos(a2) * notch, Math.sin(a2) * notch],
      [Math.cos(a3) * notch, Math.sin(a3) * notch],
    ];
    pts.forEach(([x, y], k) => (i === 0 && k === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

/**
 * Technical Swiss brass engraving on the well floor (visible when the slot is empty). Laid out against the brass
 * induction coil (COIL) at the same scale: the code, number and caption stay inside the coil's inner radius, the
 * crosshair stubs start outside its ticks, the dashed frame stays outside both.
 */
function wellFloorTexture(code: string, num: string): THREE.CanvasTexture {
  const W = 256;
  const H = 400;
  const px = W / WELL_DECAL.W; // canvas px per world unit (H / WELL_DECAL.H is the same within 0.5%)
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2;
  const cy = H / 2;

  // Dashed outer technical frame
  ctx.strokeStyle = 'rgba(184,154,102,0.34)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 7]);
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.setLineDash([]);

  // Crisp corner registration crop-marks
  ctx.strokeStyle = 'rgba(214,182,124,0.62)';
  ctx.lineWidth = 2.5;
  const m = 10;
  const L = 20;
  for (const [x0, sx] of [[m, 1], [W - m, -1]] as const) {
    for (const [y0, sy] of [[m, 1], [H - m, -1]] as const) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + sy * L);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + sx * L, y0);
      ctx.stroke();
    }
  }

  // Centre crosshair stubs, from the frame to just outside the coil's ticks
  const stub = Math.round((COIL.tick1 + 0.025) * px);
  ctx.strokeStyle = 'rgba(184,154,102,0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 28);
  ctx.lineTo(cx, cy - stub);
  ctx.moveTo(cx, cy + stub);
  ctx.lineTo(cx, H - 28);
  ctx.stroke();

  // Text block inside the coil: each line is shrunk until its corners clear the coil's inner edge
  const inner = (COIL.r0 - 0.022) * px;
  const halfAt = (dy: number): number => Math.sqrt(Math.max(0, inner * inner - dy * dy));
  const line = (text: string, weight: string, maxSize: number, minSize: number, y: number): void => {
    let size = maxSize;
    for (;;) {
      ctx.font = `${weight} ${size}px ${FONT_MONO}`;
      const reach = Math.abs(y - cy) + size * 0.42;
      if (size <= minSize || ctx.measureText(text).width <= 2 * halfAt(reach)) break;
      size -= 1;
    }
    ctx.fillText(text, cx, y);
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(202,171,116,0.52)';
  line(num, '700', 24, 16, cy - 46);
  line(code, '700', 54, 36, cy + 2);
  ctx.fillStyle = 'rgba(184,154,102,0.4)';
  line('— SLOT LIBERO —', '400', 14, 10, cy + 46);
  return toTexture(c);
}

function centerPlaqueTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  const ink = 'rgba(42,34,24,0.92)';
  const lip = 'rgba(255,250,240,0.55)';
  const draw = (dy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 118px 'Syne', sans-serif`;
    ctx.fillText('VERSUS', W / 2, 146 + dy);
    ctx.font = `700 34px ${FONT_MONO}`;
    ctx.fillText('//  A R C H I V E', W / 2, 246 + dy);
    ctx.font = `400 21px ${FONT_MONO}`;
    ctx.fillText('CAVEAU 07 · DRAFT COMPARATIVO MULTIVERSALE', W / 2, 316 + dy);
  };
  draw(2, lip);
  draw(0, ink);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(42,34,24,0.45)';
  ctx.strokeRect(28, 28, W - 56, H - 56);
  return toTexture(c);
}

export { PALETTE };
