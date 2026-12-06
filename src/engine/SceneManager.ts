import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec3,
  uv,
  uniform,
  time,
  sin,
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
  mx_noise_float,
  max,
  clamp,
  color,
  texture,
} from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  basaltMaterial,
  travertineMaterial,
  brassMaterial,
  milledSteelMaterial,
  andoConcreteMaterial,
  floorMaterial,
  emissiveMaterial,
  slotGlowMaterial,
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
  PLAYER_NAMES,
  slotCenter,
  panelBounds,
  scoreLedPosition,
  type PlayerId,
} from './layout';
import {
  engravingTexture,
  pedestalEmblemTexture,
  sideDecalTexture,
  railLabel,
  ensureFonts,
  fitFont,
  toTexture,
  FONT_MONO,
} from './textures';
import { CATEGORIES } from '../config/categories';
import { CameraRig } from './CameraRig';
import { Atmosphere, PanelSweep, pedestalSpillMaterial } from './atmosphere';

export type SlotState = 'idle' | 'available' | 'hover' | 'filled' | 'locked' | 'win' | 'lose' | 'swapPick';

/* ──────────────────────────────────────────────────────────────────────────
   Slot
   ────────────────────────────────────────────────────────────────────────── */
/**
 * Well floor + glow height. The basalt top really sits at y = 0.03 (the table extrusion's 0.03 bevelSize
 * grows its profile), so anything lower is buried under it: slot glow and well engravings never showed.
 */
const WELL_FLOOR_Y = 0.033;

/** Live prefers-reduced-motion query: `matches` follows the OS setting, so every read is current. */
const REDUCED_MOTION: MediaQueryList | null =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const calm = (): boolean => REDUCED_MOTION?.matches === true;

/**
 * `?diegetic=wells`: the optional well echo (a short preview engraved on an empty well's floor). Pure redundancy
 * of the HUD numbers, off by default; without the flag `setEcho` is a no-op.
 */
const WELL_ECHO =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).getAll('diegetic').some((v) => v.split(',').includes('wells'));

/** Lit brass of a category engraving (showdown round): the #A68B5B inlay, brighter and emissive. */
const ENGRAVE_LIT = color('#E2C07C');
/** Emissive gain of the lit caption ink on the travertine (it has to read brighter than the lit stone). */
const CAPTION_LIT_GAIN = 1.8;
/** Emissive gain of the lit well-floor engraving (its brass is drawn at ≈ 0.4 alpha, in the shade of the well). */
const FLOOR_LIT_GAIN = 2.6;
const LUMA = vec3(0.2126, 0.7152, 0.0722);

/** Well-floor canvas (the floor plane's 1.08 × 1.68 aspect) and its layout: key digit, brass rule, category code. */
const WELL_TEX_W = 256;
const WELL_TEX_H = 400;
const WELL_DIGIT_Y = 166;
const WELL_DIGIT_SIZE = 200;
const WELL_RULE_Y = 260;
const WELL_CODE_Y = 296;
const WELL_CODE_SIZE = 40;
/** Echo fade (s) and its unlit gain: paper light from below the floor, kept under the bloom threshold. */
const ECHO_FADE = 0.16;
const ECHO_GAIN = 0.9;

/** Canvas, texture and plane of a well echo, built on first use and then only redrawn. */
interface WellEcho {
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly mesh: THREE.Mesh;
  /** Text currently drawn on the canvas (kept while faded out, so re-showing it costs no redraw). */
  drawn: string | null;
}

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
  /** Pulse speeds the current state asks for (held at 0 under prefers-reduced-motion). */
  private glowPulseBase = 0;
  private ledPulseBase = 0;
  /** Brass light in this slot's category engravings, 0..1 (the showdown round of its category). */
  private readonly engraveGlow = uniform(0);
  private readonly floorMat: THREE.MeshStandardNodeMaterial;
  private echo: WellEcho | null = null;
  private echoText: string | null = null;

  constructor(player: PlayerId, index: number, lipMaterial: THREE.Material) {
    this.player = player;
    this.index = index;
    this.center = slotCenter(player, index);
    const pc = PLAYER_COLORS[player];
    this.group.name = `slot-${player}-${index}`;

    const W = SLOT_WELL.W;
    const H = SLOT_WELL.H;

    // brass lip frame
    const lipShape = roundedRectShape(W + 0.07, H + 0.07, 0.05);
    lipShape.holes.push(roundedRectPath(W, H, 0.035));
    const lipGeo = new THREE.ExtrudeGeometry(lipShape, { depth: 0.014, bevelEnabled: false, curveSegments: 6 });
    lipGeo.rotateX(-Math.PI / 2);
    this.lip = new THREE.Mesh(lipGeo, lipMaterial);
    this.lip.position.set(this.center.x, PANEL_TOP, this.center.z);
    this.lip.receiveShadow = true;
    this.lip.castShadow = false;
    this.group.add(this.lip);

    // well-floor engraving: the key digit large ("3" = key [3]), the category code small
    const cat = CATEGORIES[index]!;
    const floorTex = wellFloorTexture(cat.code, String(index + 1));
    const floorMat = new THREE.MeshStandardNodeMaterial({
      map: floorTex,
      transparent: true,
      roughness: 0.6,
      metalness: 0.4,
      depthWrite: false,
    });
    // the brass inlay lights up for its showdown round (the alpha blend already masks it to the engraving)
    floorMat.emissiveNode = ENGRAVE_LIT.mul(this.engraveGlow).mul(FLOOR_LIT_GAIN);
    this.floorMat = floorMat;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.06, H - 0.06), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(this.center.x, WELL_FLOOR_Y, this.center.z);
    floor.receiveShadow = true;
    this.group.add(floor);

    // additive glow ring
    this.glow = slotGlowMaterial(pc);
    const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.02, H + 0.02), this.glow.material);
    glowMesh.rotation.x = -Math.PI / 2;
    glowMesh.position.set(this.center.x, WELL_FLOOR_Y + 0.003, this.center.z);
    glowMesh.renderOrder = 2;
    this.group.add(glowMesh);

    // engraved caption on the travertine, below the well (toward camera)
    const capTex = engravingTexture(String(index + 1).padStart(2, '0'), cat.code, cat.label);
    const capMat = new THREE.MeshStandardNodeMaterial({ map: capTex, transparent: true, roughness: 0.8, depthWrite: false });
    // lit for its showdown round: only the dark incision glows (the pale lip under it stays stone)
    const capTexel = texture(capTex);
    const ink = float(1).sub(dot(capTexel.rgb, LUMA));
    capMat.emissiveNode = ENGRAVE_LIT.mul(ink).mul(this.engraveGlow).mul(CAPTION_LIT_GAIN);
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.18), capMat);
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(this.center.x - 0.04, PANEL_TOP + 0.0015, this.center.z + H / 2 + 0.14);
    this.group.add(cap);

    // status LED (micro-light under the slot)
    this.led = emissiveMaterial('#3A2E22', 0.6);
    const ledMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 20), this.led.material);
    ledMesh.position.set(this.center.x + W / 2 - 0.06, PANEL_TOP + 0.01, this.center.z + H / 2 + 0.14);
    this.group.add(ledMesh);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 24), lipMaterial);
    bezel.rotation.x = -Math.PI / 2;
    bezel.position.copy(ledMesh.position).setY(PANEL_TOP + 0.012);
    this.group.add(bezel);

    // invisible pick volume
    this.hit = new THREE.Mesh(
      new THREE.BoxGeometry(W + 0.1, 0.5, H + 0.1),
      new THREE.MeshBasicNodeMaterial({ visible: false }),
    );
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
        glowTarget = 0.34;
        pulse = 3.2;
        ledColor = pc;
        ledIntensity = 2.2;
        ledPulse = 5;
        break;
      case 'hover':
        glowTarget = 1.4;
        ledColor = '#FFF1DC';
        ledIntensity = 4;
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
        glowTarget = 0.9;
        ledColor = '#FFE7A8';
        ledIntensity = 5;
        break;
      case 'lose':
        ledColor = '#2A1A14';
        ledIntensity = 0.3;
        break;
      case 'swapPick':
        glowTarget = 1.0;
        pulse = 6;
        ledColor = '#E6B84C';
        ledIntensity = 4;
        ledPulse = 8;
        break;
    }
    this.glow.color.value.set(state === 'swapPick' || state === 'win' ? '#E6B84C' : pc);
    this.glowPulseBase = pulse;
    this.ledPulseBase = ledPulse;
    this.applyMotionPreference();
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
    gsap.to(this.lip.position, { y: PANEL_TOP + 0.018 * lift, ...spring });
    gsap.to(this.lip.scale, { x: 1 + 0.04 * lift, z: 1 + 0.04 * lift, ...spring });
    gsap.killTweensOf(this.led.intensity);
    this.ledBase = ledIntensity;
    this.led.color.value.set(ledColor);
    this.led.intensity.value = ledIntensity;
  }

  /**
   * The free-slot LED and the pickable glow pulse; under prefers-reduced-motion they hold steady (a fixed outline).
   * Re-applied live when the OS setting changes.
   */
  applyMotionPreference(): void {
    const still = calm();
    this.glow.pulse.value = still ? 0 : this.glowPulseBase;
    this.led.pulse.value = still ? 0 : this.ledPulseBase;
  }

  /** Showdown: this slot's category engravings (caption + well floor) light up in brass, or go back out. */
  lightEngraving(on: boolean): void {
    gsap.to(this.engraveGlow, {
      value: on ? 1 : 0,
      duration: on ? 0.35 : 0.5,
      ease: on ? 'power2.out' : 'power2.inOut',
      overwrite: true,
    });
  }

  /**
   * Diegetic well echo (`?diegetic=wells` only, otherwise a no-op): a short preview such as "115" engraved and
   * backlit on the empty well's floor, in place of the key digit. `null` clears it. The canvas is redrawn only
   * when the text changes; the floor engraving fades out under it and back when it clears.
   */
  setEcho(text: string | null): void {
    if (!WELL_ECHO) return;
    const next = text === null ? null : text.trim() || null;
    if (next === this.echoText) return;
    this.echoText = next;
    const fade = { duration: ECHO_FADE, ease: 'power2.out', overwrite: true } as const;
    if (next === null) {
      const echo = this.echo;
      if (echo) {
        gsap.to(echo.material, {
          opacity: 0,
          ...fade,
          onComplete: () => {
            if (this.echoText === null) echo.mesh.visible = false;
          },
        });
      }
      gsap.to(this.floorMat, { opacity: 1, ...fade });
      return;
    }
    const echo = (this.echo ??= this.buildEcho());
    if (echo.drawn !== next) {
      drawWellEcho(echo.ctx, next, CATEGORIES[this.index]!.code);
      echo.texture.needsUpdate = true;
      echo.drawn = next;
    }
    echo.mesh.visible = true;
    gsap.to(echo.material, { opacity: 1, ...fade });
    gsap.to(this.floorMat, { opacity: 0, ...fade });
  }

  /** The echo plane lies on the well floor, under the glow ring; one canvas + texture per slot, reused. */
  private buildEcho(): WellEcho {
    const canvas = document.createElement('canvas');
    canvas.width = WELL_TEX_W;
    canvas.height = WELL_TEX_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    const tex = toTexture(canvas);
    const material = new THREE.MeshBasicNodeMaterial({
      map: tex,
      color: new THREE.Color().setScalar(ECHO_GAIN),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SLOT_WELL.W - 0.06, SLOT_WELL.H - 0.06), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(this.center.x, WELL_FLOOR_Y + 0.0015, this.center.z);
    mesh.renderOrder = 1;
    mesh.visible = false;
    this.group.add(mesh);
    return { ctx, texture: tex, material, mesh, drawn: null };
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
   Pedestal
   ────────────────────────────────────────────────────────────────────────── */
export class Pedestal {
  readonly group = new THREE.Group();
  readonly ring: THREE.Mesh;
  readonly channel: EmissiveHandle;
  readonly anchor = new THREE.Object3D();
  /** Rad/s of the milled ring. */
  spinSpeed = 0.12;
  private spinBoost = 0;

  constructor(mats: { basalt: THREE.Material; brass: THREE.Material; steel: THREE.Material; travertine: THREE.Material }) {
    this.group.position.set(PEDESTAL.x, 0, PEDESTAL.z);
    this.group.name = 'pedestal';

    const base = new THREE.Mesh(new THREE.CylinderGeometry(PEDESTAL.baseR, PEDESTAL.baseR + 0.06, 0.14, 96), mats.basalt);
    base.position.y = 0.07;
    base.castShadow = true;
    base.receiveShadow = true;
    this.group.add(base);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(PEDESTAL.baseR + 0.005, 0.02, 10, 160), mats.brass);
    collar.rotation.x = -Math.PI / 2;
    collar.position.y = 0.14;
    this.group.add(collar);

    // milled ring with gear notches
    const ringShape = gearShape(1.17, 1.115, 1.0, 72);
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

    // engraved ticks on the ring (brass inlays)
    const tickGeo = new THREE.BoxGeometry(0.012, 0.004, 0.07);
    const ticks = new THREE.InstancedMesh(tickGeo, mats.brass, 24);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = 1.06;
      m4.makeRotationY(-a);
      m4.setPosition(Math.cos(a) * r, 0.236, Math.sin(a) * r);
      ticks.setMatrixAt(i, m4);
    }
    this.ring.add(ticks);
    ticks.position.y = -0.142;

    // emissive channel
    this.channel = emissiveMaterial('#8C8F94', 1.2);
    const channel = new THREE.Mesh(new THREE.RingGeometry(0.93, 0.985, 160), this.channel.material);
    channel.rotation.x = -Math.PI / 2;
    channel.position.y = 0.222;
    this.group.add(channel);

    // the channel light spills on the basalt around the base
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 6.6), pedestalSpillMaterial(this.channel.color, this.channel.intensity));
    spill.rotation.x = -Math.PI / 2;
    spill.position.y = 0.036;
    spill.renderOrder = 1;
    this.group.add(spill);

    // inner travertine drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, PEDESTAL.discTopY, 96), mats.travertine);
    drum.position.y = PEDESTAL.discTopY / 2;
    drum.castShadow = true;
    drum.receiveShadow = true;
    this.group.add(drum);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.014, 10, 160), mats.brass);
    bezel.rotation.x = -Math.PI / 2;
    bezel.position.y = PEDESTAL.discTopY;
    this.group.add(bezel);

    const emblem = new THREE.Mesh(
      new THREE.CircleGeometry(0.89, 96),
      new THREE.MeshStandardNodeMaterial({ map: pedestalEmblemTexture(), transparent: true, roughness: 0.75, depthWrite: false }),
    );
    emblem.rotation.x = -Math.PI / 2;
    emblem.position.y = PEDESTAL.discTopY + 0.0015;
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
    this.ring.rotation.y += (this.spinSpeed + this.spinBoost) * dt;
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Key light (motorised spot + volumetric cone + lamp housing)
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

  constructor(brass: THREE.Material) {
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

    // volumetric cone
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
    const edge = pow(facing, float(2.2));
    const fallBottom = smoothstep(0.0, 0.3, along);
    const fallTop = smoothstep(1.0, 0.9, along);
    const drift = mx_noise_float(positionWorld.mul(1.4).add(vec3(0, time.mul(-0.12), time.mul(0.05))))
      .mul(0.3)
      .add(0.8);
    coneMat.colorNode = this.coneColor;
    coneMat.opacityNode = edge.mul(fallBottom).mul(fallTop).mul(drift).mul(this.coneOpacity);
    this.cone = new THREE.Mesh(coneGeo, coneMat);
    this.cone.renderOrder = 10;
    this.cone.frustumCulled = false;
    this.group.add(this.cone);

    // lamp housing
    const bodyMat = new THREE.MeshStandardNodeMaterial({ color: '#141518', metalness: 0.85, roughness: 0.38 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.75, 40, 1, false), bodyMat);
    body.rotation.x = Math.PI / 2;
    this.housing.add(body);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 10, 48), brass);
    ring.position.z = 0.38;
    this.housing.add(ring);
    this.lens = emissiveMaterial('#FFE9CF', 6);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.36, 40), this.lens.material);
    lens.position.z = 0.381;
    this.housing.add(lens);
    const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 8, 32, Math.PI), bodyMat);
    yoke.rotation.z = Math.PI;
    this.housing.add(yoke);
    this.housing.position.copy(this.origin).add(new THREE.Vector3(0, 0.25, 0));
    this.group.add(this.housing);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 14, 8), bodyMat);
    rod.position.set(this.origin.x, this.origin.y + 7.6, this.origin.z);
    this.group.add(rod);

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
/**
 * What the HUD drives on the table (`hud.attach({ rig, table: sm })`). Structural: `SceneManager` implements it.
 */
export interface DiegeticTable {
  /** Side decals "P1 · ALFA" / "P2 · BETA" (+ " · TU" on the local seat); `null` restores the defaults. */
  setSideLabels(names: readonly [string, string] | null, localSeat?: PlayerId | null): void;
  /** Light the engravings of showdown category `i` (0..6) on both sides; `null` puts them all out. */
  highlightCategory(i: number | null): void;
  /** Optional well echo (only with `?diegetic=wells`, otherwise a no-op); `null` clears it. */
  setEcho(player: PlayerId, slot: number, text: string | null): void;
  /** Exact duration (s) of `scoreWave(player, hex, laps)`. */
  scoreWaveDuration(laps: number): number;
}

/** Per-side decal in front of a panel: its material, the default texture and the current custom one. */
interface SideDecal {
  readonly material: THREE.MeshStandardNodeMaterial;
  readonly color: string;
  readonly seat: string;
  readonly defaultText: string;
  readonly defaultTex: THREE.CanvasTexture;
  /** Label currently shown (unclipped composition). */
  text: string;
  /** Texture drawn for a custom label (disposed when replaced); null while the default is shown. */
  custom: THREE.CanvasTexture | null;
}

/** Default side names (the player colours), as the decals read outside a named match. */
const SIDE_DEFAULT_NAMES: Record<PlayerId, string> = { 0: 'VERMIGLIO', 1: 'COBALTO' };

/** Front-chamfer turn bar length (world units): its half covers one player's half of the chamfer. */
const TURN_BAR_W = 4.2;
const TURN_SLIDE = 0.6;

/** scoreWave timing (s): a lap every WAVE_LAP, each flash decays over WAVE_FLASH, modules start WAVE_STAGGER apart. */
const SCORE_LED_COUNT = 7;
const WAVE_LAP = 0.62;
const WAVE_FLASH = 0.5;
const WAVE_STAGGER = 0.06;
const WAVE_SETTLE = 0.3;

export class SceneManager implements DiegeticTable {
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
  /** True with `?diegetic=wells`: `setEcho` draws on the well floors (otherwise it is a no-op). */
  readonly wellEchoEnabled: boolean = WELL_ECHO;
  private dust: THREE.Sprite | null = null;
  private ledIdleTl: gsap.core.Timeline | null = null;
  private readonly tmpColor = new THREE.Color();
  /** The turn bar mesh: scaled to a half and slid to the active side. */
  private readonly turnBarMesh: THREE.Mesh;
  private readonly sideDecals: SideDecal[] = [];
  /** Latest setSideLabels call: a stale async redraw (fonts) never overrides a newer label. */
  private sideLabelToken = 0;
  private litCategory: number | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly hitMeshes: THREE.Mesh[] = [];
  private ambienceLevel = 1;
  private readonly baseSide = 420;
  private readonly baseHemi = 0.32;
  private readonly baseFogDensity = 0.026;
  readonly fogBase = new THREE.Color('#0B0C0F');
  private readonly mats: SceneMaterials;

  constructor(renderer: THREE.WebGPURenderer, aspect: number) {
    this.rig = new CameraRig(aspect);
    const scene = this.scene;
    scene.background = new THREE.Color('#0B0C0F');
    this.fog = new THREE.FogExp2(this.fogBase.getHex(), this.baseFogDensity);
    scene.fog = this.fog;

    // PBR reflections from a procedural room
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.28;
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
    const turnBar = this.buildFrontChamfer();
    this.turnBar = turnBar.handle;
    this.turnBarMesh = turnBar.mesh;
    this.buildArchitecture();
    this.buildDust();
    this.atmosphere = new Atmosphere({ slitX: SLIT_X, wallZ: WALL_Z, floorY: TABLE.floorY });
    scene.add(this.atmosphere.group);
    scene.add(this.panelSweep.mesh);

    // ── lights
    this.hemi = new THREE.HemisphereLight('#C9C2B6', '#0A0A0C', this.baseHemi);
    scene.add(this.hemi);

    this.key = new KeyLight(this.mats.brass);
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

    const fill = new THREE.DirectionalLight('#FFF3E6', 0.22);
    fill.position.set(0, 6, 14);
    scene.add(fill);

    scene.add(this.slabRoot, this.fxRoot);
    this.slabRoot.name = 'slabs';
    this.fxRoot.name = 'fx';

    // the slot pulses follow the OS reduced-motion switch live
    REDUCED_MOTION?.addEventListener('change', () => {
      for (const row of this.slots) for (const s of row) s.applyMotionPreference();
    });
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

    // recessed plinth under the table (floating monolith effect)
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(len - 3.2, TABLE.bottomY - TABLE.floorY, 3.4),
      this.mats.concreteDark,
    );
    plinth.position.set(0, (TABLE.bottomY + TABLE.floorY) / 2, -0.2);
    plinth.receiveShadow = true;
    this.scene.add(plinth);

    // brass inlay running the full back edge + front edge of the top surface
    const backRail = new THREE.Mesh(new THREE.BoxGeometry(len - 0.4, 0.012, 0.035), this.mats.brass);
    backRail.position.set(0, 0.006, TABLE.minZ + 0.38);
    this.scene.add(backRail);
    const frontRail = new THREE.Mesh(new THREE.BoxGeometry(len - 0.2, 0.012, 0.035), this.mats.brass);
    frontRail.position.set(0, 0.006, TABLE.chamferZ - 0.05);
    this.scene.add(frontRail);

    // centre plaque (travertine) with engraved logotype
    const plaque = new THREE.Mesh(new RoundedBoxGeometry(2.7, 0.05, 1.05, 3, 0.02), this.mats.travertine);
    plaque.position.set(0, 0.012, 1.95);
    plaque.receiveShadow = true;
    this.scene.add(plaque);
    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 0.94),
      new THREE.MeshStandardNodeMaterial({ map: centerPlaqueTexture(), transparent: true, roughness: 0.8, depthWrite: false }),
    );
    logo.rotation.x = -Math.PI / 2;
    logo.position.set(0, 0.0385, 1.95);
    this.scene.add(logo);

    // radial engraved brass lines pedestal → panels (the "binari")
    for (const sign of [-1, 1]) {
      for (const dz of [-0.42, 0.42]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.01, 0.022), this.mats.brass);
        rail.position.set(sign * 1.5, 0.005, PEDESTAL.z + dz);
        this.scene.add(rail);
      }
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

      // brass border + player enamel line
      const border = roundedRectShape(w + 0.12, d + 0.12, 0.09, cx, -cz);
      border.holes.push(roundedRectPath(w + 0.03, d + 0.03, 0.065, cx, -cz));
      const bGeo = new THREE.ExtrudeGeometry(border, { depth: 0.02, bevelEnabled: false, curveSegments: 8 });
      bGeo.rotateX(-Math.PI / 2);
      const bMesh = new THREE.Mesh(bGeo, this.mats.brass);
      bMesh.receiveShadow = true;
      this.scene.add(bMesh);

      const enamel = emissiveMaterial(PLAYER_COLORS[player], 0.35);
      const outerX = player === 0 ? b.x0 - 0.16 : b.x1 + 0.16;
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, d - 0.2), enamel.material);
      line.position.set(outerX, 0.006, cz);
      this.scene.add(line);

      // player tag decal in front of the panel ("P1 · VERMIGLIO"; "P1 · ALFA · TU" in a named match)
      const seat = PLAYER_NAMES[player];
      const defaultTex = sideDecalTexture(seat, SIDE_DEFAULT_NAMES[player], '', PLAYER_COLORS[player]);
      const tagMat = new THREE.MeshStandardNodeMaterial({
        map: defaultTex,
        transparent: true,
        roughness: 0.5,
        depthWrite: false,
        emissive: new THREE.Color(PLAYER_COLORS[player]),
        emissiveIntensity: 0.05,
      });
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), tagMat);
      tag.rotation.x = -Math.PI / 2;
      tag.position.set(cx, 0.002, b.z1 + 0.34);
      this.scene.add(tag);
      const defaultText = railLabel(seat, SIDE_DEFAULT_NAMES[player]);
      this.sideDecals[player] = {
        material: tagMat,
        color: PLAYER_COLORS[player],
        seat,
        defaultText,
        defaultTex,
        text: defaultText,
        custom: null,
      };

      for (let i = 0; i < 7; i++) {
        const slot = new SlotAnchor(player, i, this.mats.brass);
        this.slots[player].push(slot);
        this.hitMeshes.push(slot.hit);
        this.scene.add(slot.group);
        slot.setState('idle');
      }
    }
  }

  /* ── front chamfer: score LEDs + turn bar ───────────────────── */
  private buildFrontChamfer(): { handle: EmissiveHandle; mesh: THREE.Mesh } {
    const angle = Math.atan2(TABLE.chamferDrop, TABLE.maxZ - TABLE.chamferZ); // slope
    const ledGeo = new RoundedBoxGeometry(0.44, 0.05, 0.13, 2, 0.02);
    const bezelGeo = new RoundedBoxGeometry(0.52, 0.04, 0.2, 2, 0.02);
    for (const player of [0, 1] as PlayerId[]) {
      for (let i = 0; i < SCORE_LED_COUNT; i++) {
        const p = scoreLedPosition(player, i);
        const led = emissiveMaterial('#2A2018', 0.5);
        const m = new THREE.Mesh(ledGeo, led.material);
        m.position.copy(p);
        m.rotation.x = angle;
        m.translateY(0.012);
        this.scene.add(m);
        const bez = new THREE.Mesh(bezelGeo, this.mats.brass);
        bez.position.copy(p);
        bez.rotation.x = angle;
        this.scene.add(bez);
        this.scoreLeds[player].push(led);
      }
    }
    const mid = scoreLedPosition(0, 0).setX(0);
    const bar = emissiveMaterial('#F2EDE4', 1.2);
    const barMesh = new THREE.Mesh(new RoundedBoxGeometry(TURN_BAR_W, 0.05, 0.08, 2, 0.02), bar.material);
    barMesh.position.copy(mid);
    barMesh.rotation.x = angle;
    barMesh.translateY(0.012);
    barMesh.name = 'turn-bar';
    this.scene.add(barMesh);
    const barBezel = new THREE.Mesh(new RoundedBoxGeometry(TURN_BAR_W + 0.16, 0.04, 0.17, 2, 0.02), this.mats.brass);
    barBezel.position.copy(mid);
    barBezel.rotation.x = angle;
    this.scene.add(barBezel);
    return { handle: bar, mesh: barMesh };
  }

  /* ── brutalist vault architecture ───────────────────────────── */
  private buildArchitecture(): void {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), this.mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = TABLE.floorY;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallZ = WALL_Z;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(70, 30, 1), this.mats.concrete);
    wall.position.set(0, TABLE.floorY + 15, wallZ - 0.5);
    this.scene.add(wall);

    // side walls
    for (const sign of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(1, 30, 50), this.mats.concrete);
      sw.position.set(sign * 26, TABLE.floorY + 15, 4);
      this.scene.add(sw);
    }

    // pillars
    const pillarGeo = new THREE.BoxGeometry(1.5, 30, 1.5);
    const pillarX = [-16, -8.5, 8.5, 16];
    for (const x of pillarX) {
      const p = new THREE.Mesh(pillarGeo, this.mats.concrete);
      p.position.set(x, TABLE.floorY + 15, -11.5);
      p.castShadow = false;
      p.receiveShadow = true;
      this.scene.add(p);
      // grazing uplight
      const up = new THREE.SpotLight('#FFE4C2', 90, 18, 0.32, 0.9, 2);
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

    // light slits in the back wall (raking light fissures)
    for (const x of SLIT_X) {
      const h = emissiveMaterial('#FFE7C6', x === 0 ? 3.2 : 2.2);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(x === 0 ? 0.12 : 0.08, 22, 0.2), h.material);
      slit.position.set(x, TABLE.floorY + 11 + 2, wallZ + 0.02);
      this.scene.add(slit);
      this.slits.push(h);
    }

    // massive lintel beam overhead
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(40, 1.6, 2.2), this.mats.concreteDark);
    lintel.position.set(0, 17.5, -2);
    this.scene.add(lintel);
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
   * then every module returns to what the score says. Lasts exactly `scoreWaveDuration(laps)`.
   */
  scoreWave(player: PlayerId, hex: string, laps = 1): void {
    const leds = this.scoreLeds[player];
    const tint = new THREE.Color(hex);
    leds.forEach((l, i) => {
      const rest = { color: l.color.value.clone(), level: l.color.value.equals(this.tmpColor.set('#2A2018')) ? 0.5 : 2.2 };
      gsap.killTweensOf(l.intensity);
      const tl = gsap.timeline({ delay: i * WAVE_STAGGER });
      for (let k = 0; k < laps; k++) {
        tl.call(() => l.color.value.copy(tint), [], k * WAVE_LAP);
        tl.fromTo(
          l.intensity,
          { value: 9 },
          { value: 1.2, duration: WAVE_FLASH, ease: 'power2.out', immediateRender: false },
          k * WAVE_LAP,
        );
      }
      tl.call(() => l.color.value.copy(rest.color));
      tl.to(l.intensity, { value: rest.level, duration: WAVE_SETTLE });
    });
  }

  /**
   * Exact duration (s) of `scoreWave(player, hex, laps)`, from the same constants: the last module starts
   * 6 × 0.06 s late, its last lap flashes at (laps − 1) × 0.62 s for 0.5 s, then it settles over 0.3 s
   * (3 laps → 2.4 s). Pure: the HUD reads it to land the victory footer as the wave ends.
   */
  scoreWaveDuration(laps: number): number {
    // scoreWave runs one lap per started unit (k < laps); a non-finite count runs none
    const n = Number.isFinite(laps) ? Math.max(0, Math.ceil(laps)) : 0;
    const flashes = n > 0 ? (n - 1) * WAVE_LAP + WAVE_FLASH : 0;
    return (SCORE_LED_COUNT - 1) * WAVE_STAGGER + flashes + WAVE_SETTLE;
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

  /**
   * Turn bar: a half bar in the player's colour that slides to the active side (a cue of position, readable without
   * colour); full, centred and paper-neutral with `null`. The slide is instant under prefers-reduced-motion.
   */
  setTurn(player: PlayerId | null): void {
    const target = new THREE.Color(player === null ? '#F2EDE4' : PLAYER_COLORS[player]);
    gsap.to(this.turnBar.color.value, { r: target.r, g: target.g, b: target.b, duration: 0.6, ease: 'power2.inOut' });
    gsap.to(this.turnBar.intensity, { value: player === null ? 1.0 : 2.4, duration: 0.6 });
    // the lit half covers exactly the active player's half of the chamfer slot (P1 left, P2 right)
    const bar = this.turnBarMesh;
    const scaleX = player === null ? 1 : 0.5;
    const x = player === null ? 0 : (player === 0 ? -1 : 1) * (TURN_BAR_W / 4);
    gsap.killTweensOf(bar.scale, 'x');
    gsap.killTweensOf(bar.position, 'x');
    if (calm()) {
      bar.scale.x = scaleX;
      bar.position.x = x;
    } else {
      gsap.to(bar.scale, { x: scaleX, duration: TURN_SLIDE, ease: 'power2.inOut' });
      gsap.to(bar.position, { x, duration: TURN_SLIDE, ease: 'power2.inOut' });
    }
    // side light emphasis
    const [l0, l1] = this.sideLights;
    const a = player === null ? 1 : player === 0 ? 1.18 : 0.82;
    const b = player === null ? 1 : player === 1 ? 1.18 : 0.82;
    gsap.to(l0, { intensity: this.baseSide * a * this.ambienceLevel, duration: 0.8 });
    gsap.to(l1, { intensity: this.baseSide * b * this.ambienceLevel, duration: 0.8 });
  }

  /**
   * Side decals in front of the panels: "P1 · <NAME>" / "P2 · <NAME>", plus " · TU" on `localSeat` (uppercase).
   * `null` restores "P1 · VERMIGLIO" / "P2 · COBALTO". A side is redrawn only when its label changes, after the
   * webfonts are in (`ensureFonts`); the replaced custom texture is disposed.
   */
  setSideLabels(names: readonly [string, string] | null, localSeat: PlayerId | null = null): void {
    const token = ++this.sideLabelToken;
    if (!names) {
      for (const d of this.sideDecals) this.applySideDecal(d, null, '');
      return;
    }
    const label = (p: PlayerId) => ({
      name: names[p].replace(/\s+/g, ' ').trim().toUpperCase() || SIDE_DEFAULT_NAMES[p],
      tail: localSeat === p ? 'TU' : '',
    });
    const wanted = [label(0), label(1)] as const;
    void ensureFonts()
      .catch(() => undefined)
      .then(() => {
        if (token !== this.sideLabelToken) return; // a newer call owns the decals
        wanted.forEach((l, p) => {
          const d = this.sideDecals[p];
          if (d) this.applySideDecal(d, l.name, l.tail);
        });
      });
  }

  private applySideDecal(d: SideDecal, name: string | null, tail: string): void {
    const text = name === null ? d.defaultText : railLabel(d.seat, name, tail);
    if (text === d.text) return;
    d.text = text;
    const old = d.custom;
    if (name === null || text === d.defaultText) {
      d.custom = null;
      d.material.map = d.defaultTex;
    } else {
      d.custom = sideDecalTexture(d.seat, name, tail, d.color);
      d.material.map = d.custom;
    }
    old?.dispose();
  }

  /**
   * Showdown: the engravings of category `i` (0..6) light up in brass on both sides (the caption under the well and
   * the well-floor engraving the lifted slab uncovers); `null` puts them all out. Uniform tweens only, no redraw.
   */
  highlightCategory(i: number | null): void {
    const lit = i !== null && Number.isInteger(i) && i >= 0 && i < CATEGORIES.length ? i : null;
    if (lit === this.litCategory) return;
    this.litCategory = lit;
    for (const row of this.slots) for (const s of row) s.lightEngraving(s.index === lit);
  }

  /**
   * Optional diegetic well echo, active only with `?diegetic=wells` (see `wellEchoEnabled`), otherwise a no-op:
   * a short text such as "115" engraved, backlit, on the floor of `player`'s empty well `slot`; `null` clears it.
   */
  setEcho(player: PlayerId, slot: number, text: string | null): void {
    if (!WELL_ECHO) return;
    this.slots[player][slot]?.setEcho(text);
  }

  /** Clear every well echo (a no-op without `?diegetic=wells`). */
  clearEchoes(): void {
    if (!WELL_ECHO) return;
    for (const row of this.slots) for (const s of row) s.setEcho(null);
  }

  /**
   * Room ambience 0..1 — dims hemi, side lights, slits and fog for OP drops.
   * The key light is controlled separately via `key`.
   */
  setAmbience(level: number, duration = 0.6): void {
    this.ambienceLevel = level;
    gsap.to(this.hemi, { intensity: this.baseHemi * level, duration, overwrite: true });
    for (const s of this.sideLights) gsap.to(s, { intensity: this.baseSide * level, duration, overwrite: true });
    for (const u of this.uplights) gsap.to(u, { intensity: 90 * level, duration, overwrite: true });
    gsap.to(this.atmosphere.level, { value: Math.max(0.1, level), duration, overwrite: true });
    this.slits.forEach((h, i) =>
      gsap.to(h.intensity, { value: (i === 1 ? 3.2 : 2.2) * Math.max(0.15, level), duration, overwrite: true }),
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

/** Dashed brass frame shared by the well floor and its echo (the echo replaces only the digit). */
function wellFrame(ctx: CanvasRenderingContext2D): void {
  const { width: W, height: H } = ctx.canvas;
  ctx.strokeStyle = 'rgba(166,139,91,0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.setLineDash([]);
}

/**
 * Faint brass engraving on the well floor (visible only when the slot is empty): the key digit large ("3" for
 * key [3], which also settles P2's mirrored order), a short rule, the category code small ("HAX").
 */
function wellFloorTexture(code: string, digit: string): THREE.CanvasTexture {
  const W = WELL_TEX_W;
  const H = WELL_TEX_H;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  wellFrame(ctx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(166,139,91,0.38)';
  ctx.font = `700 ${WELL_DIGIT_SIZE}px ${FONT_MONO}`;
  ctx.fillText(digit, W / 2, WELL_DIGIT_Y);
  ctx.fillStyle = 'rgba(166,139,91,0.46)';
  ctx.fillRect(W / 2 - 18, WELL_RULE_Y - 1, 36, 2);
  ctx.font = `700 ${WELL_CODE_SIZE}px ${FONT_MONO}`;
  ctx.fillText(code, W / 2, WELL_CODE_Y);
  return toTexture(c);
}

/**
 * Well echo, on the echo's own clear canvas: `text` as a backlit engraving where the key digit sits (paper light
 * inside a dark incision, never a neon sign), framed, ruled and coded like the floor it covers, in brass.
 */
function drawWellEcho(ctx: CanvasRenderingContext2D, text: string, code: string): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  wellFrame(ctx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitFont(ctx, text, '700', FONT_MONO, Math.round(WELL_DIGIT_SIZE * 0.72), 48, W - 52);
  ctx.fillStyle = 'rgba(8,7,6,0.6)';
  ctx.fillText(text, W / 2, WELL_DIGIT_Y + 3);
  ctx.fillStyle = 'rgba(242,237,228,0.95)';
  ctx.fillText(text, W / 2, WELL_DIGIT_Y);
  ctx.fillStyle = 'rgba(214,186,128,0.85)';
  ctx.fillRect(W / 2 - 18, WELL_RULE_Y - 1, 36, 2);
  ctx.font = `700 ${WELL_CODE_SIZE}px ${FONT_MONO}`;
  ctx.fillText(code, W / 2, WELL_CODE_Y);
}

function centerPlaqueTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  const ink = 'rgba(46,38,28,0.9)';
  const lip = 'rgba(255,250,240,0.5)';
  const draw = (dy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 120px 'Syne', sans-serif`;
    ctx.fillText('VERSUS', W / 2, 150 + dy);
    ctx.font = `700 34px ${FONT_MONO}`;
    ctx.fillText('//  A R C H I V E', W / 2, 250 + dy);
    ctx.font = `400 22px ${FONT_MONO}`;
    ctx.fillText('CAVEAU 07 · DRAFT COMPARATIVO MULTIVERSALE', W / 2, 320 + dy);
  };
  draw(2, lip);
  draw(0, ink);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, W - 40, H - 40);
  return toTexture(c);
}

export { PALETTE };
