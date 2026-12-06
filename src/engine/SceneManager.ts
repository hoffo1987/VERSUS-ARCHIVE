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

/* ──────────────────────────────────────────────────────────────────────────
   Shared Slot Geometries (built once across all 14 wells)
   ────────────────────────────────────────────────────────────────────────── */
let SLOT_GEO: {
  lip: THREE.BufferGeometry;
  liner: THREE.BufferGeometry;
  lugs: THREE.BufferGeometry;
  coil: THREE.BufferGeometry;
  floor: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  ledCup: THREE.BufferGeometry;
  ledDome: THREE.BufferGeometry;
  ledBezel: THREE.BufferGeometry;
  hit: THREE.BufferGeometry;
} | null = null;

function getSlotGeometries() {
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

  // Dark milled steel inner throat liner stepping down into the well
  const linerShape = roundedRectShape(W - 0.002, H - 0.002, 0.034);
  linerShape.holes.push(roundedRectPath(W - 0.038, H - 0.038, 0.024));
  const liner = new THREE.ExtrudeGeometry(linerShape, {
    depth: 0.017,
    bevelEnabled: false,
    curveSegments: 6,
  });
  liner.rotateX(-Math.PI / 2);

  // 4 corner brass alignment lugs inside the well perimeter margin (frame the rounded corners of docked slabs)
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

  // Recessed central magnetic induction ring + 4 cardinal ticks on the empty well floor
  const coilParts: THREE.BufferGeometry[] = [];
  const ring = new THREE.RingGeometry(0.21, 0.242, 48);
  ring.rotateX(-Math.PI / 2);
  const innerRing = new THREE.RingGeometry(0.062, 0.078, 32);
  innerRing.rotateX(-Math.PI / 2);
  coilParts.push(ring, innerRing);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tick = new THREE.PlaneGeometry(i % 2 === 0 ? 0.016 : 0.08, i % 2 === 0 ? 0.08 : 0.016);
    tick.rotateX(-Math.PI / 2);
    tick.translate(Math.cos(a) * 0.275, 0, Math.sin(a) * 0.275);
    coilParts.push(tick);
  }
  const coil = mergeGeometries(coilParts, false)!;
  for (const p of coilParts) p.dispose();

  const floor = new THREE.PlaneGeometry(W - 0.06, H - 0.06);
  floor.rotateX(-Math.PI / 2);

  const glow = new THREE.PlaneGeometry(W + 0.02, H + 0.02);
  glow.rotateX(-Math.PI / 2);

  const cap = new THREE.PlaneGeometry(0.96, 0.18);
  cap.rotateX(-Math.PI / 2);

  const ledCup = new THREE.CylinderGeometry(0.044, 0.044, 0.012, 24);
  const ledDome = new THREE.SphereGeometry(0.031, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const ledBezel = new THREE.TorusGeometry(0.04, 0.0085, 8, 28);
  ledBezel.rotateX(-Math.PI / 2);

  const hit = new THREE.BoxGeometry(W + 0.1, 0.5, H + 0.1);

  SLOT_GEO = { lip, liner, lugs, coil, floor, glow, cap, ledCup, ledDome, ledBezel, hit };
  return SLOT_GEO;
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

  constructor(player: PlayerId, index: number, lipMaterial: THREE.Material, steelMaterial: THREE.Material) {
    this.player = player;
    this.index = index;
    this.center = slotCenter(player, index);
    const pc = PLAYER_COLORS[player];
    this.group.name = `slot-${player}-${index}`;

    const W = SLOT_WELL.W;
    const H = SLOT_WELL.H;
    const g = getSlotGeometries();

    // beveled brass lip frame
    this.lip = new THREE.Mesh(g.lip, lipMaterial);
    this.lip.position.set(this.center.x, PANEL_TOP + 0.002, this.center.z);
    this.lip.receiveShadow = true;
    this.lip.castShadow = false;
    this.group.add(this.lip);

    // dark milled inner throat liner + 4 corner brass docking lugs
    const liner = new THREE.Mesh(g.liner, steelMaterial);
    liner.position.set(this.center.x, WELL_FLOOR_Y + 0.001, this.center.z);
    liner.receiveShadow = true;
    this.group.add(liner);

    const lugs = new THREE.Mesh(g.lugs, lipMaterial);
    lugs.position.set(this.center.x, PANEL_TOP + 0.005, this.center.z);
    lugs.receiveShadow = true;
    this.group.add(lugs);

    // physical brass induction ring flush with well floor (covered when a slab rests in the slot)
    const coil = new THREE.Mesh(g.coil, lipMaterial);
    coil.position.set(this.center.x, WELL_FLOOR_Y + 0.0006, this.center.z);
    coil.receiveShadow = true;
    this.group.add(coil);

    // well-floor engraving (large faint category code + technical crosshairs)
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
    floor.position.set(this.center.x, WELL_FLOOR_Y + 0.0012, this.center.z);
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

    // hooded Dieter Rams jewel status LED (recessed dark cup + brass bezel + domed optical lens)
    const ledX = this.center.x + W / 2 - 0.06;
    const ledZ = this.center.z + H / 2 + 0.14;
    const cup = new THREE.Mesh(g.ledCup, steelMaterial);
    cup.position.set(ledX, PANEL_TOP + 0.005, ledZ);
    this.group.add(cup);

    this.led = emissiveMaterial('#3A2E22', 0.6);
    const ledMesh = new THREE.Mesh(g.ledDome, this.led.material);
    ledMesh.scale.set(1, 0.52, 1);
    ledMesh.position.set(ledX, PANEL_TOP + 0.009, ledZ);
    this.group.add(ledMesh);

    const bezel = new THREE.Mesh(g.ledBezel, lipMaterial);
    bezel.position.set(ledX, PANEL_TOP + 0.013, ledZ);
    this.group.add(bezel);

    // invisible pick volume
    this.hit = new THREE.Mesh(g.hit, new THREE.MeshBasicNodeMaterial({ visible: false }));
    this.hit.position.set(this.center.x, 0.25, this.center.z);
    this.hit.userData.slot = this;
    this.group.add(this.hit);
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
export class Pedestal {
  readonly group = new THREE.Group();
  readonly ring: THREE.Mesh;
  readonly innerRing: THREE.Mesh;
  readonly channel: EmissiveHandle;
  readonly anchor = new THREE.Object3D();
  /** Rad/s of the milled ring. */
  spinSpeed = 0.12;
  private spinBoost = 0;

  constructor(mats: { basalt: THREE.Material; brass: THREE.Material; steel: THREE.Material; travertine: THREE.Material }) {
    this.group.position.set(PEDESTAL.x, 0, PEDESTAL.z);
    this.group.name = 'pedestal';

    // Wide stepped basalt foundation ring sitting proud of BASALT_TOP
    const plinthStep = new THREE.Mesh(new THREE.CylinderGeometry(PEDESTAL.baseR + 0.1, PEDESTAL.baseR + 0.16, 0.042, 96), mats.basalt);
    plinthStep.position.y = BASALT_TOP + 0.021;
    plinthStep.castShadow = true;
    plinthStep.receiveShadow = true;
    this.group.add(plinthStep);

    const stepTrim = new THREE.Mesh(new THREE.TorusGeometry(PEDESTAL.baseR + 0.13, 0.01, 8, 160), mats.brass);
    stepTrim.rotation.x = -Math.PI / 2;
    stepTrim.position.y = BASALT_TOP + 0.036;
    this.group.add(stepTrim);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(PEDESTAL.baseR, PEDESTAL.baseR + 0.06, 0.145, 96), mats.basalt);
    base.position.y = 0.0725;
    base.castShadow = true;
    base.receiveShadow = true;
    this.group.add(base);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(PEDESTAL.baseR + 0.005, 0.022, 12, 160), mats.brass);
    collar.rotation.x = -Math.PI / 2;
    collar.position.y = 0.144;
    this.group.add(collar);

    // 8 radial brass anchor lugs + milled hex bolts clamping the pedestal into the monolith table
    const lugGeo = new THREE.BoxGeometry(0.085, 0.075, 0.16);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.024, 6);
    const lugs = new THREE.InstancedMesh(lugGeo, mats.brass, 8);
    const lugBolts = new THREE.InstancedMesh(boltGeo, mats.steel, 8);
    lugs.castShadow = true;
    lugs.receiveShadow = true;
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = PEDESTAL.baseR + 0.055;
      m4.makeRotationY(-a + Math.PI / 2);
      m4.setPosition(Math.cos(a) * r, 0.078, Math.sin(a) * r);
      lugs.setMatrixAt(i, m4);
      m4.setPosition(Math.cos(a) * (r + 0.025), 0.122, Math.sin(a) * (r + 0.025));
      lugBolts.setMatrixAt(i, m4);
    }
    this.group.add(lugs, lugBolts);

    // 4 fixed cardinal watchmaker caliper pointers (N / S / E / W) overhanging the gear ring
    const pointerGeo = new THREE.BoxGeometry(0.052, 0.026, 0.145);
    const pointers = new THREE.InstancedMesh(pointerGeo, mats.brass, 4);
    pointers.castShadow = true;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const r = 1.205;
      m4.makeRotationY(-a + Math.PI / 2);
      m4.setPosition(Math.cos(a) * r, 0.228, Math.sin(a) * r);
      pointers.setMatrixAt(i, m4);
    }
    this.group.add(pointers);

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

    // 24 engraved brass vernier ticks + 12 recessed cap screws on the outer steel ring
    const tickGeo = new THREE.BoxGeometry(0.013, 0.005, 0.072);
    const ticks = new THREE.InstancedMesh(tickGeo, mats.brass, 24);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = 1.06;
      m4.makeRotationY(-a + Math.PI / 2);
      m4.setPosition(Math.cos(a) * r, 0.236, Math.sin(a) * r);
      ticks.setMatrixAt(i, m4);
    }
    ticks.position.y = -0.142;
    this.ring.add(ticks);

    const screwGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.008, 12);
    const screws = new THREE.InstancedMesh(screwGeo, mats.brass, 12);
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      const r = 1.045;
      m4.identity();
      m4.setPosition(Math.cos(a) * r, 0.236, Math.sin(a) * r);
      screws.setMatrixAt(i, m4);
    }
    screws.position.y = -0.142;
    this.ring.add(screws);

    // Inner counter-rotating brushed brass astrolabe / vernier ring (48 aperture teeth shuttering the light channel)
    const innerShape = gearShape(0.996, 0.968, 0.932, 48);
    const innerGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
      curveSegments: 72,
    });
    innerGeo.rotateX(-Math.PI / 2);
    this.innerRing = new THREE.Mesh(innerGeo, mats.brass);
    this.innerRing.position.y = 0.214;
    this.innerRing.receiveShadow = true;
    this.group.add(this.innerRing);

    // Deep luminous emissive channel beneath the counter-rotating vernier teeth
    this.channel = emissiveMaterial('#8C8F94', 1.35);
    const channel = new THREE.Mesh(new THREE.RingGeometry(0.922, 1.0, 160), this.channel.material);
    channel.rotation.x = -Math.PI / 2;
    channel.position.y = 0.212;
    this.group.add(channel);

    // the channel light spills on the basalt around the base
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 6.6), pedestalSpillMaterial(this.channel.color, this.channel.intensity));
    spill.rotation.x = -Math.PI / 2;
    spill.position.y = BASALT_TOP + 0.006;
    spill.renderOrder = 1;
    this.group.add(spill);

    // inner travertine altar drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, PEDESTAL.discTopY, 96), mats.travertine);
    drum.position.y = PEDESTAL.discTopY / 2;
    drum.castShadow = true;
    drum.receiveShadow = true;
    this.group.add(drum);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.015, 12, 160), mats.brass);
    bezel.rotation.x = -Math.PI / 2;
    bezel.position.y = PEDESTAL.discTopY;
    this.group.add(bezel);

    // Physical 3D inlaid brass astrolabe rings & cardinal bars flush on the travertine disc
    const inlayOuter = new THREE.Mesh(new THREE.TorusGeometry(0.685, 0.0045, 8, 128), mats.brass);
    inlayOuter.rotation.x = -Math.PI / 2;
    inlayOuter.position.y = PEDESTAL.discTopY + 0.001;
    this.group.add(inlayOuter);

    const inlayCenter = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.004, 8, 64), mats.brass);
    inlayCenter.rotation.x = -Math.PI / 2;
    inlayCenter.position.y = PEDESTAL.discTopY + 0.001;
    this.group.add(inlayCenter);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.0025, 0.36), mats.brass);
      bar.rotation.y = -a;
      bar.position.set(Math.sin(a) * 0.36, PEDESTAL.discTopY + 0.001, Math.cos(a) * 0.36);
      this.group.add(bar);
    }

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
    this.ring.rotation.y += w * dt;
    this.innerRing.rotation.y -= w * 0.62 * dt;
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Key light (motorised studio Fresnel spot + barn doors + volumetric cone)
   ────────────────────────────────────────────────────────────────────────── */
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

    // detailed studio Fresnel spotlight housing (barrel + cooling fins + stepped rings + 4 barn doors + gimbal yoke)
    const bodyMat = new THREE.MeshStandardNodeMaterial({ color: '#141518', metalness: 0.85, roughness: 0.36 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.43, 0.82, 40, 1, false), bodyMat);
    body.rotation.x = Math.PI / 2;
    this.housing.add(body);

    const rearCap = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.35, 0.16, 32), steel);
    rearCap.rotation.x = Math.PI / 2;
    rearCap.position.z = -0.46;
    this.housing.add(rearCap);

    // 10 radial heatsink fins around rear barrel
    const finGeo = new THREE.BoxGeometry(0.018, 0.11, 0.34);
    const fins = new THREE.InstancedMesh(finGeo, bodyMat, 10);
    const fm = new THREE.Matrix4();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      fm.makeRotationZ(a);
      fm.setPosition(Math.sin(a) * 0.37, Math.cos(a) * 0.37, -0.2);
      fins.setMatrixAt(i, fm);
    }
    this.housing.add(fins);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.435, 0.032, 12, 48), brass);
    ring.position.z = 0.41;
    this.housing.add(ring);

    // 4 studio barn-door shutters angled around the aperture
    const leafGeo = new THREE.BoxGeometry(0.44, 0.016, 0.28);
    leafGeo.translate(0, 0, 0.14);
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
      pivot.position.z = 0.42;
      const leaf = new THREE.Mesh(leafGeo, bodyMat);
      leaf.position.y = 0.42;
      leaf.rotation.x = -0.58;
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), brass);
      hinge.rotation.z = Math.PI / 2;
      hinge.position.y = 0.42;
      pivot.add(leaf, hinge);
      this.housing.add(pivot);
    }

    this.lens = emissiveMaterial('#FFE9CF', 6);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.37, 40), this.lens.material);
    lens.position.z = 0.412;
    this.housing.add(lens);
    // Concentric Fresnel lens rings
    for (const r of [0.14, 0.25]) {
      const fresRing = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 6, 36), brass);
      fresRing.position.z = 0.416;
      this.housing.add(fresRing);
    }

    const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.036, 10, 32, Math.PI), steel);
    yoke.rotation.z = Math.PI;
    this.housing.add(yoke);
    for (const sx of [-1, 1]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.06, 16), brass);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(sx * 0.56, 0, 0);
      this.housing.add(bolt);
    }
    this.housing.position.copy(this.origin).add(new THREE.Vector3(0, 0.25, 0));
    this.group.add(this.housing);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 14, 12), bodyMat);
    rod.position.set(this.origin.x, this.origin.y + 7.6, this.origin.z);
    this.group.add(rod);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.18, 16), brass);
    collar.position.set(this.origin.x, this.origin.y + 0.85, this.origin.z);
    this.group.add(collar);

    this.layoutCone();
  }

  private layoutCone(): void {
    const dir = new THREE.Vector3().subVectors(this.spot.position, this.aimSmooth);
    const h = dir.length();
    dir.normalize();
    this.cone.position.copy(this.aimSmooth).addScaledVector(dir, h / 2);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.cone.scale.set(1, h / this.origin.distanceTo(new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z)), 1);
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
    this.aimTarget.set(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);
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
  private plinthGlow: EmissiveHandle | null = null;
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

    // PBR reflections from our tailored Archivio Cinetico vault light-box (rich metallic rims, zero glare veil)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const vaultEnv = buildVaultEnvironment();
    const env = pmrem.fromScene(vaultEnv.scene, 0.035).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.46;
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

    // Stepped recessed brutalist plinth under the table + subtle warm architectural under-glow
    const plinthH = TABLE.bottomY - TABLE.floorY;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(len - 3.2, plinthH, 3.4), this.mats.concreteDark);
    plinth.position.set(0, (TABLE.bottomY + TABLE.floorY) / 2, -0.2);
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.scene.add(plinth);

    const plinthFoot = new THREE.Mesh(new THREE.BoxGeometry(len - 2.4, 0.18, 4.1), this.mats.basalt);
    plinthFoot.position.set(0, TABLE.floorY + 0.09, -0.2);
    plinthFoot.receiveShadow = true;
    this.scene.add(plinthFoot);

    const footBrass = new THREE.Mesh(new THREE.BoxGeometry(len - 2.36, 0.024, 4.14), this.mats.brass);
    footBrass.position.set(0, TABLE.floorY + 0.185, -0.2);
    this.scene.add(footBrass);

    this.plinthGlow = emissiveMaterial('#FFE0B5', 0.9);
    const underStrip = new THREE.Mesh(new THREE.BoxGeometry(len - 3.0, 0.025, 0.06), this.plinthGlow.material);
    underStrip.position.set(0, TABLE.bottomY - 0.02, 1.56);
    this.scene.add(underStrip);

    // Architectural brass strake along the lower front & side skirts of the basalt monolith
    const frontStrake = new THREE.Mesh(new THREE.BoxGeometry(len + 0.07, 0.022, 0.02), this.mats.brass);
    frontStrake.position.set(0, -0.72, TABLE.maxZ + 0.032);
    this.scene.add(frontStrake);
    for (const sx of [-1, 1]) {
      const sideStrake = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, TABLE.maxZ - TABLE.minZ - 0.2), this.mats.brassZ);
      sideStrake.position.set(sx * (TABLE.maxX + 0.032), -0.72, (TABLE.maxZ + TABLE.minZ) / 2);
      this.scene.add(sideStrake);
    }

    // Brass inlay rails running the full back edge + front chamfer ridge (proud of BASALT_TOP = 0.03)
    const backRail = new THREE.Mesh(new RoundedBoxGeometry(len - 0.4, 0.012, 0.038, 2, 0.004), this.mats.brass);
    backRail.position.set(0, BASALT_TOP + 0.005, TABLE.minZ + 0.36);
    backRail.receiveShadow = true;
    this.scene.add(backRail);

    const frontRail = new THREE.Mesh(new RoundedBoxGeometry(len - 0.24, 0.012, 0.038, 2, 0.004), this.mats.brass);
    frontRail.position.set(0, BASALT_TOP + 0.005, TABLE.chamferZ - 0.04);
    frontRail.receiveShadow = true;
    this.scene.add(frontRail);

    // 4 machined brass corner brackets framing the monolith top
    for (const sx of [-1, 1]) {
      const zBack = TABLE.minZ + 0.36;
      const zFront = TABLE.chamferZ - 0.04;
      const xEdge = sx * (TABLE.maxX - 0.22);
      const sideRail = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.012, zFront - zBack + 0.038, 2, 0.004), this.mats.brassZ);
      sideRail.position.set(xEdge, BASALT_TOP + 0.005, (zBack + zFront) / 2);
      this.scene.add(sideRail);
      for (const zc of [zBack, zFront]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.016, 16), this.mats.brass);
        cap.position.set(xEdge, BASALT_TOP + 0.007, zc);
        this.scene.add(cap);
      }
    }

    // Centre plaque (travertine framed in a stepped brass bezel + 4 corner pins) with engraved logotype
    const plaqueBezel = new THREE.Mesh(new RoundedBoxGeometry(2.8, 0.022, 1.15, 3, 0.01), this.mats.brass);
    plaqueBezel.position.set(0, BASALT_TOP + 0.009, 1.95);
    plaqueBezel.receiveShadow = true;
    this.scene.add(plaqueBezel);

    const plaque = new THREE.Mesh(new RoundedBoxGeometry(2.68, 0.034, 1.03, 3, 0.014), this.mats.travertine);
    plaque.position.set(0, BASALT_TOP + 0.02, 1.95);
    plaque.receiveShadow = true;
    plaque.castShadow = true;
    this.scene.add(plaque);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), this.mats.brass);
        pin.position.set(sx * 1.24, BASALT_TOP + 0.038, 1.95 + sz * 0.42);
        this.scene.add(pin);
      }
    }

    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 0.94),
      new THREE.MeshStandardNodeMaterial({ map: centerPlaqueTexture(), transparent: true, roughness: 0.78, depthWrite: false }),
    );
    logo.rotation.x = -Math.PI / 2;
    logo.position.set(0, BASALT_TOP + 0.0385, 1.95);
    this.scene.add(logo);

    // Articulated brass "binari" conduits linking the pedestal base to both player inlay panels
    for (const sign of [-1, 1]) {
      for (const dz of [-0.46, 0, 0.46]) {
        const main = dz === 0;
        const rail = new THREE.Mesh(
          new RoundedBoxGeometry(main ? 0.34 : 0.4, 0.01, main ? 0.032 : 0.02, 2, 0.003),
          this.mats.brass,
        );
        rail.position.set(sign * 1.54, BASALT_TOP + 0.004, PEDESTAL.z + dz);
        rail.receiveShadow = true;
        this.scene.add(rail);
        const node = new THREE.Mesh(new THREE.CylinderGeometry(main ? 0.026 : 0.018, main ? 0.026 : 0.018, 0.014, 12), this.mats.brass);
        node.position.set(sign * 1.66, BASALT_TOP + 0.006, PEDESTAL.z + dz);
        this.scene.add(node);
      }
    }
    // Brass conduit linking pedestal south to the centre VERSUS // ARCHIVE plaque
    for (const dx of [-0.18, 0.18]) {
      const link = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.01, 0.56, 2, 0.003), this.mats.brassZ);
      link.position.set(dx, BASALT_TOP + 0.004, 1.12);
      this.scene.add(link);
    }
  }

  /* ── player inlay panels + slots ────────────────────────────── */
  private buildPanels(): void {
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
      const bMesh = new THREE.Mesh(bGeo, this.mats.brass);
      bMesh.position.y = BASALT_TOP;
      bMesh.receiveShadow = true;
      this.scene.add(bMesh);

      // Player colour enamel strip housed inside a brass bezel channel along the outer edge
      const outerX = player === 0 ? b.x0 - 0.17 : b.x1 + 0.17;
      const channelHousing = new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.012, d - 0.16, 2, 0.004), this.mats.brassZ);
      channelHousing.position.set(outerX, BASALT_TOP + 0.005, cz);
      this.scene.add(channelHousing);

      const enamel = emissiveMaterial(PLAYER_COLORS[player], 0.85);
      const line = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.014, d - 0.22, 2, 0.004), enamel.material);
      line.position.set(outerX, BASALT_TOP + 0.007, cz);
      this.scene.add(line);

      // Player tag decal in front of the panel (raised above BASALT_TOP so it reads clearly on the basalt)
      const tag = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 0.42),
        new THREE.MeshStandardNodeMaterial({
          map: railNumeralTexture(player === 0 ? 'P1 · VERMIGLIO' : 'P2 · COBALTO', PLAYER_COLORS[player]),
          transparent: true,
          roughness: 0.45,
          depthWrite: false,
          emissive: new THREE.Color(PLAYER_COLORS[player]),
          emissiveIntensity: 0.16,
        }),
      );
      tag.rotation.x = -Math.PI / 2;
      tag.position.set(cx, BASALT_TOP + 0.0025, b.z1 + 0.27);
      this.scene.add(tag);

      for (let i = 0; i < 7; i++) {
        const slot = new SlotAnchor(player, i, this.mats.brass, this.mats.steel);
        this.slots[player].push(slot);
        this.hitMeshes.push(slot.hit);
        this.scene.add(slot.group);
        slot.setState('idle');
      }
    }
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

    const ledGeo = new RoundedBoxGeometry(0.43, 0.032, 0.115, 3, 0.012);
    const bezelGeo = new RoundedBoxGeometry(0.51, 0.024, 0.19, 3, 0.01);
    const recessGeo = new RoundedBoxGeometry(0.46, 0.026, 0.145, 2, 0.008);

    for (const player of [0, 1] as PlayerId[]) {
      // Milled dark console backing plate grouping the 7 score modules
      const pFirst = scoreLedPosition(player, 0);
      const pLast = scoreLedPosition(player, 6);
      const railCenter = pFirst.clone().add(pLast).multiplyScalar(0.5);
      const railSpan = Math.abs(pFirst.x - pLast.x) + 0.76;
      const railFrame = new THREE.Mesh(new RoundedBoxGeometry(railSpan + 0.06, 0.014, 0.26, 2, 0.006), this.mats.brass);
      placeOnChamfer(railFrame, railCenter, 0.002);
      this.scene.add(railFrame);
      const railPlate = new THREE.Mesh(new RoundedBoxGeometry(railSpan, 0.018, 0.22, 2, 0.006), this.mats.steel);
      placeOnChamfer(railPlate, railCenter, 0.005);
      this.scene.add(railPlate);

      for (let i = 0; i < 7; i++) {
        const p = scoreLedPosition(player, i);
        const bez = new THREE.Mesh(bezelGeo, this.mats.brass);
        placeOnChamfer(bez, p, 0.009);
        this.scene.add(bez);

        const rec = new THREE.Mesh(recessGeo, this.mats.steel);
        placeOnChamfer(rec, p, 0.011);
        this.scene.add(rec);

        const led = emissiveMaterial('#2A2018', 0.5);
        const m = new THREE.Mesh(ledGeo, led.material);
        placeOnChamfer(m, p, 0.016);
        this.scene.add(m);
        this.scoreLeds[player].push(led);
      }
    }

    const mid = scoreLedPosition(0, 0).setX(0);
    const barBezel = new THREE.Mesh(new RoundedBoxGeometry(4.42, 0.024, 0.19, 3, 0.01), this.mats.brass);
    placeOnChamfer(barBezel, mid, 0.008);
    this.scene.add(barBezel);

    const barRecess = new THREE.Mesh(new RoundedBoxGeometry(4.3, 0.026, 0.13, 2, 0.008), this.mats.steel);
    placeOnChamfer(barRecess, mid, 0.011);
    this.scene.add(barRecess);

    const bar = emissiveMaterial('#F2EDE4', 1.2);
    const barMesh = new THREE.Mesh(new RoundedBoxGeometry(4.2, 0.032, 0.086, 3, 0.012), bar.material);
    placeOnChamfer(barMesh, mid, 0.016);
    this.scene.add(barMesh);

    // Center reference clasp dividing the turn bar into P1 / P2 halves
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.04, 0.21), this.mats.brass);
    placeOnChamfer(clasp, mid, 0.016);
    this.scene.add(clasp);

    return bar;
  }

  /* ── brutalist vault architecture ───────────────────────────── */
  private buildArchitecture(): void {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), this.mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = TABLE.floorY;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Brass perimeter inlay framing the Monolith Table sanctuary on the vault floor
    const floorFrameW = 21.4;
    const floorFrameD = 10.8;
    const fShape = roundedRectShape(floorFrameW, floorFrameD, 0.18, 0, 0.2);
    fShape.holes.push(roundedRectPath(floorFrameW - 0.09, floorFrameD - 0.09, 0.14, 0, 0.2));
    const fGeo = new THREE.ShapeGeometry(fShape, 8);
    fGeo.rotateX(-Math.PI / 2);
    const floorBrass = new THREE.Mesh(fGeo, this.mats.brass);
    floorBrass.position.y = TABLE.floorY + 0.004;
    floorBrass.receiveShadow = true;
    this.scene.add(floorBrass);

    const wallZ = WALL_Z;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(70, 30, 1), this.mats.concrete);
    wall.position.set(0, TABLE.floorY + 15, wallZ - 0.5);
    wall.receiveShadow = true;
    this.scene.add(wall);

    // Architectural concrete base dado plinth along the back wall
    const backDado = new THREE.Mesh(new THREE.BoxGeometry(70, 1.1, 0.36), this.mats.concreteDark);
    backDado.position.set(0, TABLE.floorY + 0.55, wallZ + 0.18);
    backDado.receiveShadow = true;
    this.scene.add(backDado);

    // side walls + dado plinths
    for (const sign of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(1, 30, 50), this.mats.concrete);
      sw.position.set(sign * 26, TABLE.floorY + 15, 4);
      this.scene.add(sw);
      const sd = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.1, 50), this.mats.concreteDark);
      sd.position.set(sign * 25.32, TABLE.floorY + 0.55, 4);
      this.scene.add(sd);
    }

    // Brutalist concrete pillars + brass-collared floor uplight canisters
    const pillarGeo = new THREE.BoxGeometry(1.5, 30, 1.5);
    const pillarBaseGeo = new THREE.BoxGeometry(1.74, 0.45, 1.74);
    const pillarX = [-16, -8.5, 8.5, 16];
    const upLens = emissiveMaterial('#FFE4C2', 3.5);
    for (const x of pillarX) {
      const p = new THREE.Mesh(pillarGeo, this.mats.concrete);
      p.position.set(x, TABLE.floorY + 15, -11.5);
      p.castShadow = false;
      p.receiveShadow = true;
      this.scene.add(p);

      const pBase = new THREE.Mesh(pillarBaseGeo, this.mats.concreteDark);
      pBase.position.set(x, TABLE.floorY + 0.225, -11.5);
      pBase.receiveShadow = true;
      this.scene.add(pBase);

      // Physical recessed floor uplight fixture
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 20), this.mats.brass);
      can.position.set(x, TABLE.floorY + 0.04, -10.2);
      this.scene.add(can);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), upLens.material);
      lens.rotation.x = -Math.PI / 2;
      lens.position.set(x, TABLE.floorY + 0.082, -10.2);
      this.scene.add(lens);

      // grazing uplight
      const up = new THREE.SpotLight('#FFE4C2', 95, 18, 0.32, 0.9, 2);
      up.position.set(x, TABLE.floorY + 0.2, -10.2);
      up.target.position.set(x, TABLE.floorY + 12, -11.2);
      this.scene.add(up, up.target);
      this.uplights.push(up);
    }

    // side pillars closer to camera, deep in shadow
    for (const sign of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, this.mats.concreteDark);
      p.position.set(sign * 19, TABLE.floorY + 15, 1.5);
      this.scene.add(p);
    }

    // Light slits in the back wall (raking light fissures) framed by precision brass architectural reveals
    for (const x of SLIT_X) {
      const wSlit = x === 0 ? 0.13 : 0.085;
      const h = emissiveMaterial('#FFE7C6', x === 0 ? 3.4 : 2.3);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(wSlit, 22, 0.2), h.material);
      slit.position.set(x, TABLE.floorY + 13, wallZ + 0.02);
      this.scene.add(slit);
      this.slits.push(h);

      for (const sx of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.045, 22.2, 0.28), this.mats.brass);
        jamb.position.set(x + sx * (wSlit / 2 + 0.025), TABLE.floorY + 13, wallZ + 0.06);
        this.scene.add(jamb);
      }
    }

    // Coffered Tadao Ando ceiling beams overhead (monumental architectural ribs visible in low/wide shots)
    const beamGeo = new THREE.BoxGeometry(48, 1.5, 1.5);
    for (const bz of [-13.5, -7.8, -2.0, 3.8, 9.5]) {
      const beam = new THREE.Mesh(beamGeo, this.mats.concreteDark);
      beam.position.set(0, 17.4, bz);
      this.scene.add(beam);
    }
    for (const bx of [-12.25, 12.25]) {
      const purlin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 32), this.mats.concreteDark);
      purlin.position.set(bx, 18.1, -2);
      this.scene.add(purlin);
    }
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
   * Room ambience 0..1 — dims hemi, side lights, slits and fog for OP drops.
   * The key light is controlled separately via `key`.
   */
  setAmbience(level: number, duration = 0.6): void {
    this.ambienceLevel = level;
    gsap.to(this.hemi, { intensity: this.baseHemi * level, duration, overwrite: true });
    for (const s of this.sideLights) gsap.to(s, { intensity: this.baseSide * level, duration, overwrite: true });
    for (const u of this.uplights) gsap.to(u, { intensity: 95 * level, duration, overwrite: true });
    gsap.to(this.atmosphere.level, { value: Math.max(0.1, level), duration, overwrite: true });
    if (this.plinthGlow) gsap.to(this.plinthGlow.intensity, { value: 0.9 * Math.max(0.2, level), duration, overwrite: true });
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

/** Technical Swiss brass engraving on the well floor (visible when the slot is empty). */
function wellFloorTexture(code: string, num: string): THREE.CanvasTexture {
  const W = 256;
  const H = 400;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Dashed outer technical frame
  ctx.strokeStyle = 'rgba(184,154,102,0.34)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 7]);
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.setLineDash([]);

  // Crisp corner registration crop-marks
  ctx.strokeStyle = 'rgba(214,182,124,0.62)';
  ctx.lineWidth = 2.5;
  const m = 12;
  const L = 20;
  for (const [cx, sx] of [[m, 1], [W - m, -1]] as const) {
    for (const [cy, sy] of [[m, 1], [H - m, -1]] as const) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * L);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * L, cy);
      ctx.stroke();
    }
  }

  // Subtle centre crosshairs
  ctx.strokeStyle = 'rgba(184,154,102,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W / 2, 34);
  ctx.lineTo(W / 2, H / 2 - 86);
  ctx.moveTo(W / 2, H / 2 + 94);
  ctx.lineTo(W / 2, H - 34);
  ctx.stroke();

  ctx.fillStyle = 'rgba(202,171,116,0.52)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 28px ${FONT_MONO}`;
  ctx.fillText(num, W / 2, H / 2 - 58);
  ctx.font = `700 62px ${FONT_MONO}`;
  ctx.fillText(code, W / 2, H / 2 + 4);
  ctx.fillStyle = 'rgba(184,154,102,0.38)';
  ctx.font = `400 15px ${FONT_MONO}`;
  ctx.fillText('— ALLOGGIAMENTO —', W / 2, H / 2 + 64);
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
