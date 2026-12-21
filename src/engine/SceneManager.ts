import { DEVICE } from './device';
import { isReducedMotion as calm, type GraphicsSettings } from './preferences';
import type { QualityTier } from './RendererManager';
import type { DuelFlow } from '../vfx/sim/flow';
import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  vec4,
  uv,
  uniform,
  uniformArray,
  varying,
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
  exp,
  max,
  clamp,
  color,
  texture,
  mix,
  Fn,
  cameraPosition,
  reference,
  renderGroup,
  select,
  min,
  fog as fogged,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  gunmetalMaterial,
  creamCompositeMaterial,
  knurlMaterial,
  dialDiscMaterial,
  circuitGlassMaterial,
  slotSpillMaterial,
  balanceMeterMaterial,
  darkSteelMaterial,
  brassMaterial,
  milledSteelMaterial,
  andoConcreteMaterial,
  floorMaterial,
  emissiveMaterial,
  Lamp,
  lampDrive,
  ledBankMaterial,
  slotGlowMaterial,
  buildVaultEnvironment,
  PALETTE,
  TABLE_LIGHT,
  TABLE_WAVE,
  TABLE_POINTER,
  FRONT_COVE_Y,
  scoreGlass,
  type EmissiveHandle,
  type MeterHandle,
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
  WORKS,
  PLINTH,
  DRAWER,
  type PlayerId,
} from './layout';
import {
  engravingSheet,
  CAPTION_FILL,
  dialLegendTexture,
  sideDecalTexture,
  railLabel,
  ensureFonts,
  fitFont,
  toTexture,
  FONT_MONO,
  FONT_COND,
  RAIL_ASPECT,
} from './textures';
import { CATEGORIES } from '../config/categories';
import { CAT_ICONS, drawIcon } from '../ui/hud/glyphs';
import { CameraRig } from './CameraRig';
import { formFactor, onFormFactor, type FormFactor } from './formFactor';
import { Atmosphere, PanelSweep, RAKE, pedestalSpillMaterial } from './atmosphere';
import type { ShaftLights } from './Shafts';
import { compactShadow, ImpactLight, softenShadow } from './shadows';
import { BounceLight } from './Bounce';
import { setPrintLights } from './slabFinish';
import { ENV_INTENSITY, bakeStudio } from './studio';
import { n1 } from './noise';
import { crisp } from './detail';
import { ArchiveWall, applyUplightWash } from './archive';
import { VAULT, lightDoors, vaultHardware } from './vault';
import { pierShoes } from './pierShoes';
import { VaultLock } from './VaultLock';
import { sideBays } from './sideBays';
import { aisleLamps } from './aisleLamps';
import { vestibule } from './vestibule';
import { roof, type Roof } from './roof';
import { projector } from './projector';
import { BORE } from './Iris';
import { COLLAR_Y, DialStage, WellHardware, dialMounts } from './tableParts';
import { TableWorks, deckFrame, deckVent, perimeterRail } from './tableWorks';
import { VacancyRegister } from './VacancyRegister';
import { NameDrum, cutNameplateSeat } from './NameDrum';
import { boundDraw, instanceBoxes } from './drawBounds';
import { FASCIA } from './casework';
import { setRoom, studio, blued, brass as turnedBrass } from '../ui/instruments/finishes';
import { Assembly, lieDown, loft, rounded, screw } from '../ui/instruments/machining';

export type SlotState = 'idle' | 'available' | 'hover' | 'filled' | 'locked' | 'win' | 'lose' | 'swapPick';

/**
 * True top height of the gunmetal table body (the extrusion's 0.03 bevelSize grows its profile by +0.03 in Y and ±0.03 in X/Z).
 * Every inlay, rail and well floor sits at or above CHASSIS_TOP so nothing is buried inside the chassis bevel.
 */
const CHASSIS_TOP = 0.03;
/**
 * Well floor + glow height. The chassis top really sits at y = 0.03 (see CHASSIS_TOP), so anything lower is buried
 * under it: slot glow and well engravings never showed.
 */
const WELL_FLOOR_Y = 0.033;
/**
 * Smoked circuit glass on a well's floor (MAT_04 / MAT_05): a pane just above the chassis, its edge tucked under
 * the steel throat. Stack inside a well, bottom up: chassis 0.030, glass, legend decal, echo, glow ring.
 */
const WELL_GLASS = { W: SLOT_WELL.W - 0.03, H: SLOT_WELL.H - 0.03, y: CHASSIS_TOP + 0.0012 } as const;
/** How far a well's circuit light spills on the cream deck around its brass lip. */
const SPILL_MARGIN = 0.3;
/** World z of the joint between a deck's upper plate (slots 1-4) and lower plate (slots 5-7). */
const DECK_SEAM_Z = WORKS.seamZ;
/**
 * Emissive level of a well's circuit by slot state. At rest the glass is dark and smoked, the traces a glint under
 * it (the pack's 1.6 made the fourteen empty wells the brightest thing on the table, brighter than the slabs): a well
 * lights up only when it can be used (free and yours, under the pointer, picked for the swap) or wins its round.
 */
const CIRCUIT = { idle: 0.2, docked: 0.35, available: 0.66, hover: 1.88, locked: 0.08, win: 3.6, lose: 0.2, swapPick: 2.7 } as const;
/**
 * How lit the legend is by slot state: 0 = a screen print on the glass, lit by the room like the deck around it;
 * 1 = lit from inside the glass in the deck's hue, with its halo.
 */
const LEGEND = { off: 0, available: 0.6, hover: 1, pick: 1 } as const;
/** Light of the lit legend (key digit + category code), under the bloom threshold. */
const LEGEND_GLOW = 0.62;
/** Screen-print inks of the legend at rest: ivory figures, the line work in the deck's colour, gone dark. */
const PRINT_INK: Record<PlayerId, string> = { 0: '#F4DAC1', 1: '#D5E4F0' };
const PRINT_LINE: Record<PlayerId, string> = { 0: '#E7B478', 1: '#D3B582' };
/**
 * Well-floor legend canvas (the floor plane's 1.08 × 1.68 aspect, ≈ 474 px per unit) and its layout, one clear
 * hierarchy: the key digit inside a dial ring, then the category code on its own plate. Nothing else is drawn on it.
 */
const WELL_TEX_W = 512;
const WELL_TEX_H = 800;
/** Centre and radius of the dial ring; the digit's ink is centred on it. */
const WELL_RING_Y = 318;
const WELL_RING_R = 188;
const WELL_DIGIT_Y = WELL_RING_Y;
const WELL_DIGIT_SIZE = 312;
/** Category code: a plate under the ring, the code centred in it. */
const WELL_CODE_Y = 622;
const WELL_CODE_SIZE = 85;
const WELL_PLATE = { w: 334, h: 112 } as const;
const PORTRAIT_PRINT = { dial: 197, radius: 151, code: 571, w: 374, h: 213 } as const;
/** Legend decal of a well (canvas WELL_TEX_W × WELL_TEX_H on both axes). */
const WELL_DECAL = { W: SLOT_WELL.W - 0.06, H: SLOT_WELL.H - 0.06, y: WELL_FLOOR_Y + 0.002 } as const;
/** Well echo plane: just above the legend decal, under the glow ring (all blended, drawn in renderOrder). */
const WELL_ECHO_Y = WELL_DECAL.y + 0.0005;
/**
 * The legend's "quiet zone" on the circuit glass, in the pane's world units from its centre (x, z; z < 0 is the
 * back): the dial ring and the code plate. The circuit traces are dimmed to a whisper inside it, so nothing runs
 * behind the figures (see circuitGlassMaterial).
 */
class WellField {
  readonly ring = uniform(new THREE.Vector2());
  readonly plate = uniform(new THREE.Vector3());

  align(form: FormFactor): void {
    const side = form === 'phone-portrait';
    const x = WELL_DECAL.W / WELL_TEX_W;
    const z = WELL_DECAL.H / WELL_TEX_H;
    const p = PORTRAIT_PRINT;
    this.ring.value.set(((side ? p.dial : WELL_RING_Y) - WELL_TEX_H / 2) * z, (side ? p.radius : WELL_RING_R) * x + 0.05);
    this.plate.value.set(
      ((side ? p.code : WELL_CODE_Y) - WELL_TEX_H / 2) * z,
      (side ? p.h : WELL_PLATE.w) * x / 2 + 0.04,
      (side ? p.w : WELL_PLATE.h) * z / 2 + 0.04,
    );
  }
}
/** Resting emissive levels of the table's ambient accents (all follow `setAmbience`). */
const ENAMEL_GLOW = 1.5;
const TAG_GLOW = 0.5;
const UPLENS_GLOW = 3.5;
const PLINTH_GLOW = 0.9;
const COVE_GLOW = 1.3;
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
    boundDraw(mesh);
    into.add(mesh);
  }
  for (const g of sources) g.dispose();
}

/* ──────────────────────────────────────────────────────────────────────────
   Slot geometries
   ────────────────────────────────────────────────────────────────────────── */
/** Per-well meshes (each well animates or textures its own): built once, shared by the 14 wells. */
let SLOT_GEO: {
  glass: THREE.BufferGeometry;
  spill: THREE.BufferGeometry;
  floor: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  ledDome: THREE.BufferGeometry;
} | null = null;

function getSlotGeometries(): NonNullable<typeof SLOT_GEO> {
  if (SLOT_GEO) return SLOT_GEO;
  const W = SLOT_WELL.W;
  const H = SLOT_WELL.H;

  const glass = new THREE.PlaneGeometry(WELL_GLASS.W, WELL_GLASS.H);
  glass.rotateX(-Math.PI / 2);

  // the halo of the circuit light on the deck, starting at the outer edge of the brass lip
  const spill = new THREE.PlaneGeometry(W + 0.08 + 2 * SPILL_MARGIN, H + 0.08 + 2 * SPILL_MARGIN);
  spill.rotateX(-Math.PI / 2);

  const floor = new THREE.PlaneGeometry(WELL_DECAL.W, WELL_DECAL.H);
  floor.rotateX(-Math.PI / 2);

  // the glow frame fits inside the steel throat, so its peak ring, hairline and corner accents all stay in view
  const glow = new THREE.PlaneGeometry(W - 0.044, H - 0.044);
  glow.rotateX(-Math.PI / 2);

  const cap = new THREE.PlaneGeometry(0.96, 0.18);
  cap.rotateX(-Math.PI / 2);

  const ledDome = new THREE.SphereGeometry(0.031, 18, 7, 0, Math.PI * 2, 0, Math.PI * 0.52);
  SLOT_GEO = { glass, spill, floor, glow, cap, ledDome };
  return SLOT_GEO;
}

/**
 * Static hardware of a well's status LED, identical in all 14: placed per well, then baked into two draws (brass,
 * steel). The dock itself (collar, light ring, throat, jaws) is `tableParts.WellHardware`.
 */
interface SlotHardware {
  ledCup: THREE.BufferGeometry;
  ledBezel: THREE.BufferGeometry;
}

function slotHardwareGeometries(): SlotHardware {
  const ledCup = new THREE.CylinderGeometry(0.044, 0.044, 0.012, 24);
  // Both ends of the arc land inside the steel cup. Its underside is solid.
  const ledBezel = new THREE.TorusGeometry(0.04, 0.0085, 6, 24, TAU, -3 * Math.PI / 8, 1.5 * Math.PI);
  ledBezel.rotateX(-Math.PI / 2);

  return { ledCup, ledBezel };
}

/* ──────────────────────────────────────────────────────────────────────────
   Slot
   ────────────────────────────────────────────────────────────────────────── */
/**
 * `?diegetic=wells`: the optional well echo (a short preview engraved on an empty well's floor). Pure redundancy
 * of the HUD numbers, off by default; without the flag `setEcho` is a no-op.
 */
const WELL_ECHO =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).getAll('diegetic').some((v) => v.split(',').includes('wells'));

/** Lit brass of a category engraving (showdown round): the #A68B5B inlay, brighter and emissive. */
const ENGRAVE_LIT = color('#E2C07C');
/** Emissive gain of the lit caption ink on the cream deck (it has to read brighter than the lit plate). */
const CAPTION_LIT_GAIN = 1.8;
/** Gain of the brass light added to the well-floor legend for its showdown round. */
const FLOOR_LIT_GAIN = 2.6;
const LUMA = vec3(0.2126, 0.7152, 0.0722);
/** Level of a dock's light ring by slot state (it frames a docked slab in its seat's colour, quietly). */
const RING = { off: 0.1, docked: 0.85, available: 0.9, hover: 1.86, locked: 0.05, win: 3.2, lose: 0.22, pick: 2.45 } as const;
/** The ring of a well nobody can use now: the dark amber of an unlit module. */
const RING_OFF = '#6B5A44';

/** Echo fade (s) and its unlit gain: paper light from below the floor, kept under the bloom threshold. */
const ECHO_FADE = 0.16;
const ECHO_GAIN = 0.9;
/**
 * Widest echo line (canvas px). Legibility comes first (UI-DESIGN §4: projected caps ≥ 14 px at 720p), so a 3-figure
 * total keeps ≈ 226 px type (≈ 16 px caps in idle) and its ends may run over the dial ring, which is a hairline
 * on screen.
 */
const ECHO_MAX_W = WELL_TEX_W - 104;

/** Canvas, texture and plane of a well echo, built on first use and then only redrawn. */
interface WellEcho {
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly mesh: THREE.Mesh;
  /** Text currently drawn on the canvas (kept while faded out, so re-showing it costs no redraw). */
  drawn: string | null;
}

// Four columns keep each atlas dimension below or equal to 2048 px, including on phones.
const PRINT_COLS = 4;
const PRINT_ROWS = Math.ceil(CATEGORIES.length / PRINT_COLS);

/** Both decks use the same two atlases. Only the legend changes when the phone rotates. */
class WellPrint {
  readonly floor: THREE.CanvasTexture;
  readonly caption = engravingSheet(CATEGORIES);
  side = false;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WELL_TEX_W * PRINT_COLS;
    canvas.height = WELL_TEX_H * PRINT_ROWS;
    this.floor = toTexture(canvas, false);
    this.redraw();
  }

  redraw(form = formFactor()): void {
    this.side = form === 'phone-portrait';
    const ctx = this.floor.image.getContext('2d')!;
    CATEGORIES.forEach(({ code }, i) => {
      ctx.save();
      const row = PRINT_ROWS - 1 - Math.floor(i / PRINT_COLS);
      ctx.translate((i % PRINT_COLS) * WELL_TEX_W, row * WELL_TEX_H);
      ctx.beginPath();
      ctx.rect(0, 0, WELL_TEX_W, WELL_TEX_H);
      ctx.clip();
      drawWellLegend(ctx, code, String(i + 1), this.side);
      ctx.restore();
    });
    this.floor.needsUpdate = true;
  }
}

export class SlotAnchor {
  readonly player: PlayerId;
  readonly index: number;
  readonly center: THREE.Vector3;
  readonly group = new THREE.Group();
  readonly hit: THREE.Box3;
  readonly led = new Lamp('#3A2E22', 0.6);
  readonly glow: Lamp;
  /** Circuit glass of the well floor: its level follows the slot state (see CIRCUIT). */
  readonly circuit: Lamp;
  readonly lip: THREE.Object3D;
  state: SlotState = 'idle';
  occupied = false;
  private glowTween: gsap.core.Tween | null = null;
  /** Resting LED level of the current state (impact flashes decay back to it). */
  private ledBase = 0.6;
  /** Resting glow level of the current state (flares decay back to it). */
  private glowBase = 0;
  /** Resting circuit level and pulse speed of the current state. */
  private circuitBase: number = CIRCUIT.idle;
  private circuitPulseBase = 0;
  /** Status LED position (x, z), in front of the well's lower-right corner. */
  readonly ledX: number;
  readonly ledZ: number;
  /** Pulse speeds the current state asks for (held at 0 under prefers-reduced-motion). */
  private glowPulseBase = 0;
  private ledPulseBase = 0;
  /** Three independent channels for the instanced prints: legend light, brass highlight, echo crossfade. */
  readonly ink = new THREE.Vector3(0, 0, 1);
  private echo: WellEcho | null = null;
  private echoText: string | null = null;
  /** Room accent level the echo's paper light follows (`setEchoLevel`, driven by `SceneManager.setAmbience`). */
  private echoLevel = 1;
  /** The docks' shared hardware, and this well's number in it. */
  private readonly hw: WellHardware;
  private readonly id: number;

  constructor(player: PlayerId, index: number, hw: WellHardware) {
    this.player = player;
    this.index = index;
    this.hw = hw;
    this.id = player * 7 + index;
    this.center = slotCenter(player, index);
    const pc = PLAYER_COLORS[player];
    this.group.name = `slot-${player}-${index}`;

    const W = SLOT_WELL.W;
    const H = SLOT_WELL.H;
    this.ledX = this.center.x + W / 2 - 0.06;
    this.ledZ = this.center.z + H / 2 + 0.14;

    // Per-well animation control for the instanced brass collars.
    this.lip = hw.lips[this.id]!;

    // The glass, spill, glow and LED are instanced by deck in buildPanels.
    this.circuit = new Lamp(pc, CIRCUIT.idle);
    this.glow = new Lamp(pc, 0);

    this.group.matrixAutoUpdate = false;

    // Fixed world-space pick volume: no invisible meshes to traverse or triangles to raycast.
    this.hit = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(this.center.x, 0.25, this.center.z),
      new THREE.Vector3(W + 0.1, 0.5, H + 0.1),
    );
  }

  /** Places this well's static hardware (the status LED's cup and bezel) under `parts`. */
  addHardware(parts: THREE.Group, hw: SlotHardware, brass: THREE.Material, steel: THREE.Material): void {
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
    let circuit: number = CIRCUIT.idle;
    let circuitPulse = 0;
    let legend: number = LEGEND.off;
    // the light ring round the mouth: its colour, its level, its breath
    let ring: [string, number, number] = [RING_OFF, RING.off, 0];
    switch (state) {
      case 'idle':
        ledColor = this.occupied ? pc : '#3A2E22';
        ledIntensity = this.occupied ? 2.4 : 0.6;
        circuit = this.occupied ? CIRCUIT.docked : CIRCUIT.idle;
        if (this.occupied) ring = [pc, RING.docked, 0];
        break;
      case 'available':
        glowTarget = 0.22;
        pulse = 3.2;
        ledColor = pc;
        ledIntensity = 1.45;
        ledPulse = 5;
        circuit = CIRCUIT.available;
        circuitPulse = 3.2;
        legend = LEGEND.available;
        ring = [pc, RING.available, 3.2];
        break;
      case 'hover':
        glowTarget = 0.52;
        ledColor = '#FFF1DC';
        ledIntensity = 4.2;
        circuit = CIRCUIT.hover;
        legend = LEGEND.hover;
        ring = ['#FFF1DC', RING.hover, 0];
        break;
      case 'filled':
        ledColor = pc;
        ledIntensity = 2.6;
        circuit = CIRCUIT.docked;
        ring = [pc, RING.docked, 0];
        break;
      case 'locked':
        ledColor = '#1A1612';
        ledIntensity = 0.2;
        circuit = CIRCUIT.locked;
        ring = [RING_OFF, RING.locked, 0];
        break;
      case 'win':
        glowTarget = 0.92;
        ledColor = '#FFE7A8';
        ledIntensity = 5;
        circuit = CIRCUIT.win;
        ring = ['#FFD98A', RING.win, 0];
        break;
      case 'lose':
        ledColor = '#2A1A14';
        ledIntensity = 0.3;
        circuit = CIRCUIT.lose;
        ring = [pc, RING.lose, 0];
        break;
      case 'swapPick':
        glowTarget = 0.64;
        pulse = 6;
        ledColor = '#E6B84C';
        ledIntensity = 4.2;
        ledPulse = 8;
        circuit = CIRCUIT.swapPick;
        circuitPulse = 6;
        legend = LEGEND.pick;
        ring = ['#E6B84C', RING.pick, 6];
        break;
    }
    this.hw.ring(this.id, ring[0], ring[1], ring[2]);
    // an empty well has nothing to hold: its jaws go down (a slab that lands asks for them with `dock`)
    if (!this.occupied) this.hw.grip(this.id, false);
    this.glow.color.set(state === 'swapPick' || state === 'win' ? '#E6B84C' : pc);
    this.glowPulseBase = pulse;
    this.ledPulseBase = ledPulse;
    this.circuitBase = circuit;
    this.circuitPulseBase = circuitPulse;
    this.applyMotionPreference();
    gsap.to(this.circuit, { level: circuit, duration: 0.25, ease: 'power2.out', overwrite: true });
    gsap.to(this.ink, { x: legend, duration: legend ? 0.2 : 0.35, ease: 'power2.out', overwrite: 'auto' });
    this.glowBase = glowTarget;
    this.glowTween?.kill();
    if (entering && (state === 'hover' || state === 'swapPick')) {
      // tactile pop: the glow flares past its target and settles
      this.glow.level = Math.max(this.glow.level, glowTarget * 1.7);
      this.glowTween = gsap.to(this.glow, { level: glowTarget, duration: 0.4, ease: 'power3.out' });
    } else {
      this.glowTween = gsap.to(this.glow, { level: glowTarget, duration: 0.25, ease: 'power2.out' });
    }
    // the brass lip springs up a hair under the cursor (and for a swap pick)
    const lift = state === 'hover' ? 1 : state === 'swapPick' ? 0.6 : 0;
    const spring = { duration: lift ? 0.22 : 0.3, ease: lift ? 'back.out(4)' : 'power2.out', overwrite: true };
    gsap.to(this.lip.position, { y: COLLAR_Y + 0.012 * lift, ...spring });
    gsap.to(this.lip.scale, { x: 1 + 0.022 * lift, z: 1 + 0.022 * lift, ...spring });
    gsap.killTweensOf(this.led);
    this.ledBase = ledIntensity;
    this.led.color.set(ledColor);
    this.led.level = ledIntensity;
  }

  /**
   * The free-slot LED and the pickable glow pulse; under reduced motion they hold steady (a fixed outline).
   * Re-applied live when the game or OS preference changes.
   */
  applyMotionPreference(): void {
    const still = calm();
    this.glow.pulse = still ? 0 : this.glowPulseBase;
    this.led.pulse = still ? 0 : this.ledPulseBase;
    this.circuit.pulse = still ? 0 : this.circuitPulseBase;
  }

  /** Showdown: this slot's category engravings (caption + well floor) light up in brass, or go back out. */
  lightEngraving(on: boolean): void {
    gsap.to(this.ink, {
      y: on ? 1 : 0,
      duration: on ? 0.35 : 0.5,
      ease: on ? 'power2.out' : 'power2.inOut',
      overwrite: 'auto',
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
      gsap.to(this.ink, { z: 1, ...fade, overwrite: 'auto' });
      return;
    }
    const echo = (this.echo ??= this.buildEcho());
    if (echo.drawn !== next) {
      drawWellEcho(echo.ctx, next, CATEGORIES[this.index]!.code, this.player);
      echo.texture.needsUpdate = true;
      echo.drawn = next;
    }
    echo.mesh.visible = true;
    gsap.to(echo.material, { opacity: 1, ...fade });
    gsap.to(this.ink, { z: 0, ...fade, overwrite: 'auto' });
  }

  /** The optional echo has an individual canvas per well. */
  redrawEcho(): void {
    if (this.echo?.drawn) {
      drawWellEcho(this.echo.ctx, this.echo.drawn, CATEGORIES[this.index]!.code, this.player);
      this.echo.texture.needsUpdate = true;
    }
  }

  /** The echo's unlit paper light dims with the room like the other ambient accents (OP dim-downs). */
  setEchoLevel(level: number, duration: number): void {
    this.echoLevel = level;
    const echo = this.echo;
    if (!echo) return;
    const v = ECHO_GAIN * level;
    gsap.to(echo.material.color, { r: v, g: v, b: v, duration, overwrite: true });
  }

  /** The echo plane lies just above the floor decal, under the glow ring; one canvas + texture per slot, reused. */
  private buildEcho(): WellEcho {
    const canvas = document.createElement('canvas');
    canvas.width = WELL_TEX_W;
    canvas.height = WELL_TEX_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    const tex = toTexture(canvas);
    const material = new THREE.MeshBasicNodeMaterial({
      map: tex,
      color: new THREE.Color().setScalar(ECHO_GAIN * this.echoLevel),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(getSlotGeometries().floor, material);
    mesh.position.set(this.center.x, WELL_ECHO_Y, this.center.z);
    mesh.renderOrder = 1;
    mesh.visible = false;
    this.group.add(mesh);
    return { ctx, texture: tex, material, mesh, drawn: null };
  }

  /** The brass-rimmed well and its circuit flare (a slab lands, a winner is crowned) and decay back to the state's levels. */
  flare(peak = 1.8, duration = 0.6): void {
    this.glowTween?.kill();
    this.glow.level = Math.max(this.glow.level, peak);
    this.glowTween = gsap.to(this.glow, { level: this.glowBase, duration, ease: 'power2.out' });
    // the circuit under the glass surges with it
    this.circuit.level = Math.max(this.circuit.level, CIRCUIT.hover + peak);
    gsap.to(this.circuit, { level: this.circuitBase, duration, ease: 'power2.out', overwrite: true });
    this.hw.flash(this.id, 2.2 + peak);
  }

  /**
   * A slab has come down in this well: the jaws rise round its corners one after the other, the ring flashes white
   * and falls back to the seat's colour, the collar takes the blow and springs back. `strength` 0 = set without a
   * show (a table restored as it was).
   */
  dock(strength = 1): void {
    this.hw.grip(this.id, true, strength > 0 ? 0.05 : 0);
    if (strength <= 0) return;
    this.hw.flash(this.id, 4 + 2.5 * strength, '#FFF4E2');
    if (calm()) return;
    const lip = this.lip;
    gsap.killTweensOf(lip.position, 'y');
    gsap
      .timeline()
      .to(lip.position, { y: COLLAR_Y - 0.007 * strength, duration: 0.05, ease: 'power2.out' })
      .to(lip.position, { y: COLLAR_Y, duration: 0.5, ease: 'elastic.out(1.1, 0.32)' });
  }

  /** The slab is leaving this well (a duel, a swap): the jaws let go of it. */
  release(): void {
    this.hw.grip(this.id, false);
  }

  /** Impact flash of the status LED, decaying back to the current state's level. */
  flashLed(peak = 9, duration = 0.7): void {
    gsap.killTweensOf(this.led);
    this.led.level = peak;
    gsap.to(this.led, { level: this.ledBase, duration, ease: 'power2.out' });
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Pedestal (Kinetic Horological Extraction Altar)
   ────────────────────────────────────────────────────────────────────────── */
/** Teeth of the inner vernier ring: its gaps leak the channel light, and the spill on the chassis follows them. */
const VERNIER_TEETH = 48;
const VERNIER_PITCH = TAU / VERNIER_TEETH;
/** Top radius of the stepped gunmetal foundation ring (its foot is 0.06 wider). */
const STEP_R = PEDESTAL.baseR + 0.1;

export class Pedestal {
  readonly group = new THREE.Group();
  readonly ring: THREE.Mesh;
  readonly innerRing: THREE.Mesh;
  readonly channel: EmissiveHandle;
  readonly anchor = new THREE.Object3D();
  /** Angle of the inner vernier ring modulo one tooth pitch (drives the light leaks in the spill around the base). */
  readonly vernierPhase = uniform(0);
  /** Rad/s of the milled ring. */
  spinSpeed = 0.12;
  /** The top of the drum: it rises under a slab that waits, and kicks when the slab is sent off. */
  readonly stage: DialStage;
  private spinBoost = 0;
  get driveSpeed(): number {
    return this.spinBoost;
  }
  private spinTween: ReturnType<typeof gsap.to> | null = null;

  constructor(mats: { chassis: THREE.Material; brass: THREE.Material; steel: THREE.Material }) {
    this.group.position.set(PEDESTAL.x, 0, PEDESTAL.z);
    this.group.name = 'pedestal';
    // static parts, baked below into one draw per material: shadow casters (base, drum, brass hardware) and flush trim
    const casters = new THREE.Group();
    const trim = new THREE.Group();

    // Wide stepped gunmetal foundation ring sitting proud of CHASSIS_TOP, a brass bead running along its top edge
    addMesh(casters, new THREE.CylinderGeometry(STEP_R, STEP_R + 0.06, 0.042, 96), mats.chassis, 0, CHASSIS_TOP + 0.021, 0);
    // Machine only the exposed arc of a bead pressed into stock. Keep the
    // sampling pitch and the full contour on the free-standing inner bezel.
    const bead = (radius: number, tube: number, cuts: number, steps: number, start: number, end: number) =>
      new THREE.TorusGeometry(radius, tube, end - start, steps, TAU, TAU * start / cuts, TAU * (end - start) / cuts);
    addMesh(trim, bead(STEP_R, 0.01, 8, 160, -1, 4), mats.brass, 0, CHASSIS_TOP + 0.04, 0).rotation.x = -Math.PI / 2;

    // the base, turned on the lathe (what shows of it above the foundation ring): a tapered body with two cooling
    // grooves and a chamfered shoulder; their arrises catch the lamps, the gunmetal wears its edges bright
    const R = PEDESTAL.baseR;
    const turned = [
      [R + 0.05, 0.066],
      [R + 0.046, 0.084],
      [R + 0.033, 0.088],
      [R + 0.033, 0.095],
      [R + 0.04, 0.099],
      [R + 0.036, 0.112],
      [R + 0.023, 0.116],
      [R + 0.023, 0.123],
      [R + 0.03, 0.127],
      [R + 0.026, 0.137],
      [R + 0.016, 0.145],
      [R - 0.14, 0.145],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    addMesh(casters, new THREE.LatheGeometry(turned, 128), mats.chassis);
    addMesh(trim, bead(PEDESTAL.baseR + 0.005, 0.022, 12, 160, -1, 6), mats.brass, 0, 0.144, 0).rotation.x = -Math.PI / 2;

    dialMounts(this.group);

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

    // The graduated face is cut in the steel (milledSteelMaterial). A rolled brass bead holds the lens.
    addMesh(this.ring, bead(1.012, 0.009, 8, 144, -1, 5), mats.brass, 0, 0.092, 0).rotation.x = -Math.PI / 2;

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
    // The light guide has a ground core between polished lips. Keep it continuous at every
    // angle: even when most of the channel is in shadow the rarity colour is still readable.
    const guide = this.channel.material;
    const radius = length(positionLocal.xy);
    // The small emitter tips use this same material, well inside the ring in local space.
    const tips = smoothstep(0.9, 0.8, radius);
    const core = smoothstep(0.934, 0.974, radius).mul(smoothstep(1, 0.978, radius)).add(tips);
    const filament = smoothstep(0.007, 0.001, abs(radius.sub(0.974)));
    guide.emissiveNode = (guide.emissiveNode as THREE.Node<'vec3'>).mul(core.mul(0.91).add(filament.mul(0.63)).add(0.21));
    guide.colorNode = (guide.colorNode as THREE.Node<'vec3'>).mul(core);
    const channel = new THREE.Mesh(new THREE.RingGeometry(0.922, 1.0, 160), this.channel.material);
    channel.rotation.x = -Math.PI / 2;
    channel.position.y = 0.222;
    this.group.add(channel);

    // the channel light spills on the chassis around the base, leaking through the vernier teeth
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(6.6, 6.6),
      pedestalSpillMaterial(this.channel.color, this.channel.intensity, this.vernierPhase, VERNIER_TEETH),
    );
    spill.rotation.x = -Math.PI / 2;
    spill.position.y = CHASSIS_TOP + 0.006;
    spill.renderOrder = 1;
    this.group.add(spill);

    // inner steel drum + brass bezel
    // Leave the central chamber clear below the diaphragm. The upper rim conceals the wall.
    addMesh(casters, new THREE.CylinderGeometry(0.92, 0.92, PEDESTAL.discTopY, 96, 1, true), mats.steel, 0, PEDESTAL.discTopY / 2, 0);
    addMesh(trim, new THREE.CircleGeometry(0.92, 96), mats.chassis, 0, PEDESTAL.discTopY - 0.063, 0).rotation.x = -Math.PI / 2;
    addMesh(trim, new THREE.TorusGeometry(0.92, 0.015, 12, 160), mats.brass, 0, PEDESTAL.discTopY, 0).rotation.x = -Math.PI / 2;

    bakeStatic(casters, this.group, true, true);
    bakeStatic(trim, this.group);

    // Dial face (MAT_06): lathe-turned steel with its crosshair, graduations and the stand's slot from the pack's
    // map, and the engine's engraved legend in the ring the map leaves blank
    const face = new THREE.Mesh(radialDiscGeometry(0.905, 128), studio(dialDiscMaterial(dialLegendTexture()), 0.67));
    face.receiveShadow = true;
    this.stage = new DialStage(face, this.channel.material);
    this.group.add(this.stage.group);

    this.anchor.position.set(0, PEDESTAL.slabY, 0);
    this.group.add(this.anchor);
  }

  /** Change the channel colour/intensity with a quick ramp. */
  setGlow(hex: string, intensity: number, duration = 0.35): void {
    const target = new THREE.Color(hex);
    gsap.to(this.channel.color.value, { r: target.r, g: target.g, b: target.b, duration, ease: 'power2.out' });
    gsap.to(this.channel.intensity, { value: intensity, duration, ease: 'power2.out' });
  }

  /**
   * Mechanical spin-up burst. One decay tween at a time, killed through its handle: a property-filtered
   * `killTweensOf` on a tween not yet initialised (two kicks in one frame) only marks the property as overwritten,
   * and the emptied tween then stayed on the global timeline for good (about +10 per match).
   */
  kick(amount = 6, duration = 1.2): void {
    this.spinTween?.kill();
    this.spinBoost = amount;
    this.spinTween = gsap.to(this, {
      spinBoost: 0,
      duration,
      ease: 'power3.out',
      onComplete: () => {
        this.spinTween = null;
      },
    });
  }

  /** A slab waits over the pedestal to be placed (the stage stands out of the drum), or the pedestal rests. */
  present(on: boolean): void {
    this.stage.present(on);
  }

  /** The slab is sent off (to its slot, or away): the stage kicks, the rings spin up. */
  launch(power = 1): void {
    this.stage.launch(power);
    this.kick(5 * power, 1.1);
  }

  update(dt: number): void {
    const still = calm();
    this.stage.update(dt, this.channel.color.value, this.channel.intensity.value, this.spinBoost, still);
    if (still) return;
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
  readonly fixture: THREE.Group;
  private readonly housing: THREE.Group;
  private cone: THREE.Mesh;
  private lens: EmissiveHandle;
  private baseIntensity = 190;
  private readonly aimTarget = new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);
  private readonly aimSmooth = new THREE.Vector3(PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z);
  readonly origin = new THREE.Vector3(0, 9.4, 0.4);
  private readonly homeLength: number;
  private intensityTween: gsap.core.Tween | null = null;
  private colorTween: gsap.core.Tween | null = null;

  constructor() {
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
    const drift = n1(vec2(positionWorld.x.add(positionWorld.z.mul(0.6)).mul(1.4).add(time.mul(0.05)), positionWorld.y.mul(1.4).sub(time.mul(-0.12).negate())))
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

    const light = projector(this.origin);
    this.fixture = light.hanger;
    this.housing = light.lamp;
    this.lens = light.lens;
    this.group.add(this.fixture);

    this.layoutCone();
  }

  /** The post chain draws the beam (`Shafts`): the cone leaves. */
  setVolumetric(on: boolean): void {
    this.cone.visible = !on;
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
  resetAim(immediate = false): void {
    this.aimTarget.copy(_keyHome);
    if (immediate) this.aimSmooth.copy(_keyHome);
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.aimSmooth.lerp(this.aimTarget, 1 - Math.exp(-dt * 4));
    this.spot.target.position.copy(this.aimSmooth);
    const x = this.aimSmooth.x - this.origin.x, z = this.aimSmooth.z - this.origin.z;
    this.fixture.rotation.y = Math.atan2(x, z);
    this.housing.rotation.x = Math.atan2(this.fixture.position.y - this.aimSmooth.y, Math.hypot(x, z));
    // Looking straight down the entire column of dust otherwise hides the steel face
    // even after the housing clears it. The shaft pass and the fallback cone share this
    // compensation. Leave the key on the cards and its cast shadows at full strength.
    const height = Math.max(0, eye.y - this.aimSmooth.y);
    const dx = eye.x - this.aimSmooth.x, dz = eye.z - this.aimSmooth.z;
    const slope2 = (dx * dx + dz * dz) / Math.max(height * height, 0.01);
    const visibility = 0.065 + 0.935 * THREE.MathUtils.smoothstep(slope2, 0.009, 0.16);
    this.coneOpacity.value = 0.16 * Math.min(2.6, this.spot.intensity / this.baseIntensity) * visibility;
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
  setSideLabels(names: readonly [string, string] | null, localSeat?: PlayerId | null, showSeats?: boolean): void;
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
/**
 * Side decal plane width; its depth follows the rail canvas (2.6 / RAIL_ASPECT ≈ 0.43), centred in the ≈ 0.40 band
 * between the panel border and the front rail (only its transparent margins run under the two).
 */
const SIDE_TAG_W = 2.6;

/** Front-chamfer turn bar length (world units): its half covers one player's half of the chamfer. */
const TURN_BAR_W = WORKS.turn.w;
/** Front fascia balance meter: length (world units), segments, and how many of them a point lights. */
const METER_W = WORKS.meter.w;
const METER_SEGMENTS = WORKS.meter.cells;
const METER_PER_POINT = METER_SEGMENTS / 8;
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
  private slotsStill = calm();
  readonly pedestal: Pedestal;
  readonly key: KeyLight;
  readonly sideLights: [THREE.SpotLight, THREE.SpotLight];
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  readonly scoreLeds: [Lamp[], Lamp[]] = [[], []];
  readonly turnBar: EmissiveHandle;
  readonly slits: EmissiveHandle[] = [];
  /** Pillar uplight wash level (follows the room ambience). */
  private readonly washLevel = uniform(1);
  /** Accent level of the wells' circuit glass and legends (follows the room ambience). */
  private readonly circuitAmbient = uniform(1);
  private readonly wellPrint = new WellPrint();
  private printOverride: FormFactor | null = null;
  private readonly wellField = new WellField();
  /** Segmented LED meter on the front fascia: each player's points race from their end towards the centre. */
  private meter!: MeterHandle;
  /** The docks' hardware: collars, light rings, throats, jaws (`tableParts`). */
  private wells!: WellHardware;
  private vacancies!: VacancyRegister;
  /** Double-sided brass mark and the rising title of the piece on show. */
  readonly nameDrum: NameDrum;
  /** The handles on the table's flanks. */
  private readonly works: TableWorks;
  /** How much the pointer counts on the table now (eased; `pointAt`). */
  private pointer = 0;
  private archive!: ArchiveWall;
  private roof!: Roof;
  private lock!: VaultLock;
  /** Group that VFX and slabs can be parented to (world space). */
  readonly fxRoot = new THREE.Group();
  readonly slabRoot = new THREE.Group();
  /**
   * Lights for what is held up to the lens: the inspected slab, the title's plaques (which borrow the key). Always in
   * the scene, at intensity 0 when nobody uses them: the number of lights is part of every lit shader, and one more
   * light turning up after the boot rebuilt them all (46 pipelines, the title frozen for 7 seconds).
   */
  readonly lensLights = {
    key: new THREE.PointLight('#FFE9CC', 0, 0, 2),
    rim: new THREE.PointLight('#9DB6FF', 0, 0, 2),
    fill: new THREE.PointLight('#FFF4E6', 0, 0, 2),
  };
  /** The flash of a blow, with shadows (null on phones and without WebGPU). */
  readonly impact: ImpactLight | null = null;
  /** The light that slabs, panels and decks give back to the table (null on phones and without WebGPU; `?bounce=0`). */
  readonly bounce: BounceLight | null = null;
  readonly dustColor = uniform(new THREE.Color('#FFE6C4'));
  /** Light shafts, floor pools and mist. */
  readonly atmosphere: Atmosphere;
  /** Pooled bar of light that sweeps a player's panel (victory). */
  readonly panelSweep = new PanelSweep();
  /** True with `?diegetic=wells`: `setEcho` draws on the well floors (otherwise it is a no-op). */
  readonly wellEchoEnabled: boolean = WELL_ECHO;
  private dust: THREE.Sprite | null = null;
  /** Ambient accents that dim with the room (see `setAmbience`). */
  private plinthGlow!: EmissiveHandle;
  /** Warm cove strip under the front lip (its wash on the fascia is `TABLE_LIGHT.frontFill`). */
  private coveGlow!: EmissiveHandle;
  private readonly upLens = uniform(UPLENS_GLOW);
  private readonly enamels: EmissiveHandle[] = [];
  private readonly tagMats: THREE.MeshStandardNodeMaterial[] = [];
  private ledIdleTl: gsap.core.Timeline | null = null;
  private readonly tmpColor = new THREE.Color();
  /** The turn bar mesh: scaled to a half and slid to the active side. */
  private readonly turnBarMesh: THREE.Mesh;
  /** Side the turn bar was last sent to (`setTurn`), `null` when full and neutral. */
  private turnSide: PlayerId | null = null;
  private readonly sideDecals: SideDecal[] = [];
  /** Latest setSideLabels call: a stale async redraw (fonts) never overrides a newer label. */
  private sideLabelToken = 0;
  private litCategory: number | null = null;
  private shadowTurn = 0;
  private shadowEveryFrame = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly tablePoint = new THREE.Vector3();
  private readonly pickPoint = new THREE.Vector3();
  private ambienceLevel = 1;
  private readonly baseSide = 430;
  /**
   * The flat fill is kept low: the room is dark and the light comes from fixtures (the key over the pedestal, the
   * side spots, the coves, the fissure), so a face turned from them sinks instead of holding a uniform grey.
   */
  private readonly baseHemi = 0.12;
  private readonly baseFill = 0.1;
  private readonly fill: THREE.DirectionalLight;
  private readonly baseFogDensity = 0.018;
  readonly fogBase = new THREE.Color('#090A0C');
  private readonly mats: SceneMaterials;

  constructor(renderer: THREE.WebGPURenderer, aspect: number) {
    this.rig = new CameraRig(aspect);
    const scene = this.scene;
    // The root stays at identity. Rebuilding it would mark every static descendant dirty every frame.
    scene.matrixAutoUpdate = false;
    scene.background = new THREE.Color('#090A0C');
    this.fog = new THREE.FogExp2(this.fogBase.getHex(), this.baseFogDensity);
    scene.fog = this.fog;
    // ...drawn as a height fog (it takes the place of the FogExp2's own node): the room's haze, whose colour and
    // density hazePulse still tweens on the FogExp2, plus a layer of still air on the floor, see floorMist
    (scene as unknown as { fogNode: THREE.Node }).fogNode = fogged(
      reference('color', 'color', this.fog).setGroup(renderGroup),
      floorMist(reference('density', 'float', this.fog).setGroup(renderGroup)),
    );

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
    // …and the studio the instruments of the HUD are lit in (their own materials only; see studio.ts)
    bakeStudio(pmrem);
    pmrem.dispose();

    this.mats = createSceneMaterials();

    this.wellField.align(formFactor());
    this.nameDrum = this.buildTable();
    this.buildPanels();
    this.pedestal = new Pedestal({ chassis: this.mats.chassis, brass: this.mats.brassRadial, steel: this.mats.steel });
    scene.add(this.pedestal.group);
    const turnBar = this.buildFrontChamfer();
    this.turnBar = turnBar.handle;
    this.turnBarMesh = turnBar.mesh;
    this.buildFascia();
    this.works = new TableWorks();
    scene.add(this.works.group);
    this.buildArchitecture();
    this.buildDust();
    this.atmosphere = new Atmosphere({ slitX: SLIT_X, wallZ: WALL_Z, floorY: TABLE.floorY });
    scene.add(this.atmosphere.group);
    scene.add(this.panelSweep.mesh);

    // ── lights
    // a cool sky against the warm fixtures: what the fill alone reaches reads as shade, not as a second key
    this.hemi = new THREE.HemisphereLight('#B4B9C2', '#060607', this.baseHemi);
    scene.add(this.hemi);

    this.key = new KeyLight();
    compactShadow(this.key.spot);
    scene.add(this.key.group);
    // The glass field and its print must rotate together, even during a camera cut.
    onFormFactor((form: FormFactor) => {
      this.alignPrint(this.printOverride ?? form);
      if (WELL_ECHO) for (const row of this.slots) for (const slot of row) slot.redrawEcho();
    });

    const mkSide = (player: PlayerId): THREE.SpotLight => {
      const sign = player === 0 ? -1 : 1;
      const col = player === 0 ? '#FFE2CC' : '#E1E8FF';
      // a firmer penumbra: a pool on each deck that falls off towards the table's ends and the floor
      const s = new THREE.SpotLight(col, this.baseSide, 0, 0.55, 0.72, 2);
      s.position.set(sign * 9.5, 10.5, 6.5);
      s.target.position.set(sign * 4.7, 0, -0.1);
      s.castShadow = true;
      // soft fill shadows: 1024² with the same world-space softness as the old 2048² / radius 6 (the PCF radius is
      // in texels), redrawn on alternate frames (see update): half the shadow passes of a frame
      s.shadow.mapSize.set(1024, 1024);
      s.shadow.bias = -0.0005;
      s.shadow.normalBias = 0.03;
      s.shadow.radius = 3;
      s.shadow.autoUpdate = false;
      s.shadow.needsUpdate = true;
      s.shadow.camera.near = 4;
      s.shadow.camera.far = 30;
      compactShadow(s);
      scene.add(s, s.target);
      return s;
    };
    this.sideLights = [mkSide(0), mkSide(1)];

    const webgpu = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    const params = new URLSearchParams(location.search);
    if (webgpu && !DEVICE.handheld && params.get('shadows') !== 'pcf') {
      softenShadow(this.key.spot, { lamp: 0.34, search: 6, taps: 8 });
      for (const s of this.sideLights) softenShadow(s, { lamp: 0.6, search: 5, taps: 6 });
      this.impact = new ImpactLight(scene);
    }
    if (webgpu && !DEVICE.handheld && params.get('bounce') !== '0') {
      const bounce = new BounceLight();
      this.bounce = bounce;
      scene.add(bounce);
      // the cream decks, lit by the side lights, send their light up
      for (const p of [0, 1] as PlayerId[]) {
        const b = panelBounds(p);
        const plane = new THREE.Object3D();
        plane.rotation.x = -Math.PI / 2;
        plane.position.set((b.x0 + b.x1) / 2, PANEL_TOP, (b.z0 + b.z1) / 2);
        scene.add(plane);
        const color = new THREE.Color('#E9DDC9').lerp(new THREE.Color(PLAYER_COLORS[p]), 0.22);
        bounce.register({ plane, w: b.x1 - b.x0, h: b.z1 - b.z0, color, level: () => (this.sideLights[p].intensity / this.baseSide) * 0.34 });
      }
    }

    // the front fill only lifts the faces the camera sees (the fascia, the slabs' fronts); it dims with the room
    const fill = new THREE.DirectionalLight('#FFF3E6', this.baseFill);
    fill.position.set(0, 6, 14);
    scene.add(fill);
    this.fill = fill;
    setPrintLights(this.key.spot, this.sideLights, fill);

    for (const l of Object.values(this.lensLights)) {
      l.name = 'lens-light';
      scene.add(l);
    }

    scene.add(this.slabRoot, this.fxRoot);
    this.slabRoot.name = 'slabs';
    this.fxRoot.name = 'fx';
  }

  /* ── table body ─────────────────────────────────────────────── */
  private buildTable(): NameDrum {
    const s = new THREE.Shape();
    // profile in (−z, y); extruded along X (see rotation below)
    const pts: [number, number][] = [
      [TABLE.minZ + 0.1, TABLE.bottomY],
      // Leave space for the keys all the way back to their parked position.
      // The short vertical pocket holds the two shutter leaves when raised.
      [DRAWER.recess, TABLE.bottomY],
      [DRAWER.recess, DRAWER.ceiling + 0.03],
      [DRAWER.gate - 0.066, DRAWER.ceiling + 0.03],
      [DRAWER.gate - 0.066, -0.529],
      [DRAWER.gate + 0.119, -0.529],
      [DRAWER.gate + 0.119, DRAWER.ceiling + 0.03],
      [TABLE.maxZ - 0.05, DRAWER.ceiling + 0.03],
      [TABLE.maxZ, DRAWER.ceiling + 0.08],
      [TABLE.maxZ, -TABLE.chamferDrop],
      [TABLE.chamferZ, 0],
      [TABLE.minZ + 0.12, 0],
      [TABLE.minZ, -0.12],
    ];
    s.moveTo(-pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(-pts[i]![0], pts[i]![1]);
    s.closePath();
    const len = TABLE.maxX - TABLE.minX;
    const casting = new THREE.ExtrudeGeometry(s, {
      depth: len,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 1,
    });
    casting.rotateY(Math.PI / 2);
    casting.translate(TABLE.minX, 0, 0);
    const geo = cutNameplateSeat(casting);
    geo.computeVertexNormals();
    // tangents along the brushing (x; z on the flanks): the gunmetal's anisotropic highlight stretches across them
    {
      const normals = geo.getAttribute('normal');
      const tangents = new Float32Array(normals.count * 4);
      const n = new THREE.Vector3();
      const t = new THREE.Vector3();
      for (let i = 0; i < normals.count; i++) {
        n.fromBufferAttribute(normals, i);
        const flank = Math.abs(n.x) > 0.7;
        t.set(flank ? 0 : 1, 0, flank ? 1 : 0);
        t.addScaledVector(n, -t.dot(n)).normalize();
        tangents.set([t.x, t.y, t.z, 1], i * 4);
      }
      geo.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
    }
    const body = new THREE.Mesh(geo, this.mats.chassis);
    body.receiveShadow = true;
    body.castShadow = true;
    body.name = 'table-body';
    this.scene.add(body);

    // static trim (plinth, brass rails, mouldings, binari…), baked below into one draw per material
    const trim = new THREE.Group();
    const m = this.mats;

    // Stepped recessed brutalist plinth under the table (it never casts: it always sits in the table's shadow)
    const plinthD = PLINTH.d;
    const plinthW = PLINTH.w;
    const plinthZ = PLINTH.z;
    // A continuous rebate in the concrete keeps the tray clear of the
    // plinth. The full width of its lower face still meets the metal foot.
    const plinth = new THREE.Shape();
    const back = plinthZ - plinthD / 2, front = plinthZ + plinthD / 2;
    plinth.moveTo(-back, TABLE.floorY);
    plinth.lineTo(-front, TABLE.floorY);
    plinth.lineTo(-front, DRAWER.sole);
    plinth.lineTo(-DRAWER.recess, DRAWER.sole);
    plinth.lineTo(-DRAWER.recess, TABLE.bottomY);
    plinth.lineTo(-back, TABLE.bottomY);
    plinth.closePath();
    const support = new THREE.ExtrudeGeometry(plinth, { depth: plinthW, bevelEnabled: false });
    support.rotateY(Math.PI / 2);
    addMesh(trim, support, m.concreteDark, -plinthW / 2, 0, 0);
    addMesh(trim, new RoundedBoxGeometry(PLINTH.footW - 0.045, PLINTH.footH, PLINTH.footD - 0.045, 2, 0.081), m.chassis, 0, TABLE.floorY + PLINTH.footH / 2, plinthZ);
    const footTop = TABLE.floorY + PLINTH.footH + 0.025;

    // Warm cove light along the foot of the plinth (front + both sides), under the floating monolith: seen from
    // the title pose, which looks under the table's overhang
    {
      const t = 0.024;
      const face = plinthZ + plinthD / 2;
      const front = new THREE.BoxGeometry(plinthW + 2 * t, 0.026, t);
      front.translate(0, 0, face + t / 2);
      // Recessed diffuser behind the brass flutes. Only the gaps between vanes transmit light.
      const height = DRAWER.sole - footTop - 0.05;
      const diffuser = new THREE.BoxGeometry(2.16, height, 0.016).translate(0, height / 2, face + 0.049);
      const parts: THREE.BufferGeometry[] = [front, diffuser];
      for (const sx of [-1, 1]) {
        const side = new THREE.BoxGeometry(t, 0.018, plinthD);
        side.translate(sx * (plinthW / 2 + t / 2), 0, plinthZ);
        parts.push(side);
      }
      const strip = mergeGeometries(parts, false)!;
      for (const p of parts) p.dispose();
      this.plinthGlow = emissiveMaterial('#FFBC73', PLINTH_GLOW);
      const lamp = this.plinthGlow.material;
      const h = positionLocal.y.max(0);
      const beam = exp(h.mul(-3.8)).mul(exp(positionLocal.x.div(h.mul(0.52).add(0.32)).pow2().negate()));
      const light = beam.mul(3.08).add(exp(h.mul(-14)).mul(1.34)).add(0.041);
      lamp.colorNode = color('#130C07');
      lamp.emissiveNode = (lamp.emissiveNode as THREE.Node<'vec3'>).mul(light);
      addMesh(this.scene, strip, lamp, 0, footTop + 0.013, 0);
    }

    // Architectural brass mouldings along the lower front & side skirts, meeting at the rounded corners: the front
    // one ends on the side ones' inner faces, the side ones run out to the front one's face
    const mouldY = -0.903;
    const mouldOut = 0.032;
    const half = 0.01;
    addMesh(trim, new THREE.BoxGeometry(len + 2 * (mouldOut - half), 0.022, 2 * half), m.brass, 0, mouldY, TABLE.maxZ + mouldOut);
    {
      const z0 = TABLE.minZ + 0.1;
      const z1 = TABLE.maxZ + mouldOut + half;
      const sideGeo = new THREE.BoxGeometry(2 * half, 0.022, z1 - z0);
      for (const sx of [-1, 1]) addMesh(trim, sideGeo, m.brassZ, sx * (TABLE.maxX + mouldOut), mouldY, (z0 + z1) / 2);
    }

    // Brass inlay rails running the full back edge + front chamfer ridge (proud of CHASSIS_TOP = 0.03)
    const zBack = TABLE.minZ + 0.36;
    const zFront = TABLE.chamferZ - 0.04;

    // Chassis hardware: hex cap bolts on brass washers inside the four corners of the perimeter rail, and two
    // slatted vent grilles behind the decks
    // (socket screws in turned cup washers: the fasteners are one assembly, cut like the instruments' own)
    const fasteners = new Assembly(true);
    perimeterRail(fasteners, zBack, zFront);
    const cornerScrews: [number, number][] = [];
    const VENT = WORKS.vent;
    // each vent: an open steel frame over a dark pit, crossed by tilted louvers that end flush with the frame
    const ventPitGeo = new THREE.PlaneGeometry(VENT.w + 0.02, VENT.d + 0.02);
    ventPitGeo.rotateX(-Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const zc of [zBack + 0.3, zFront - 0.3]) cornerScrews.push([sx * (TABLE.maxX - 0.52), -zc]);
      deckVent(fasteners, sx);
      addMesh(trim, ventPitGeo, m.pit, sx * VENT.x, CHASSIS_TOP + 0.002, VENT.z);
    }

    const marker = new NameDrum(this.scene, fasteners);
    fasteners.screws(cornerScrews, 0.05, turnedBrass(), blued(), CHASSIS_TOP);
    fasteners.into(this.scene, false);

    // Articulated brass "binari" conduits linking the pedestal base to both player inlay panels
    const mainRailGeo = new RoundedBoxGeometry(0.34, 0.01, 0.032, 2, 0.003);
    const sideRailLinkGeo = new RoundedBoxGeometry(0.4, 0.01, 0.02, 2, 0.003);
    const mainNodeGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.014, 12);
    const sideNodeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.014, 12);
    for (const sign of [-1, 1]) {
      for (const dz of [-0.46, 0, 0.46]) {
        const main = dz === 0;
        addMesh(trim, main ? mainRailGeo : sideRailLinkGeo, m.brass, sign * 1.54, CHASSIS_TOP + 0.004, PEDESTAL.z + dz);
        addMesh(trim, main ? mainNodeGeo : sideNodeGeo, m.brass, sign * 1.66, CHASSIS_TOP + 0.006, PEDESTAL.z + dz);
      }
    }
    // Brass conduit linking pedestal south to the centre VERSUS // ARCHIVE plaque
    const linkGeo = new RoundedBoxGeometry(0.02, 0.01, 0.244, 2, 0.003);
    for (const dx of [-0.18, 0.18]) addMesh(trim, linkGeo, m.brassZ, dx, CHASSIS_TOP + 0.004, 0.962);

    bakeStatic(trim, this.scene);
    return marker;
  }

  /* ── player inlay panels + slots ────────────────────────────── */
  private buildPanels(): void {
    const trim = new THREE.Group();
    const hardware = new THREE.Group();
    const hw = slotHardwareGeometries();
    // the docks of both decks: one set of hardware, a number for each well
    const centres: THREE.Vector3[] = [];
    for (const player of [0, 1] as PlayerId[]) for (let i = 0; i < 7; i++) centres.push(slotCenter(player, i));
    this.wells = new WellHardware(centres);
    this.scene.add(this.wells.group);
    // socket screws hold the plates down at their corners and at both ends of the joint between them
    const deckScrews: [number, number][] = [];
    const screws = new Assembly(true);
    for (const player of [0, 1] as PlayerId[]) {
      const b = panelBounds(player);
      const w = b.x1 - b.x0;
      const d = b.z1 - b.z0;
      const cx = (b.x0 + b.x1) / 2;
      const cz = (b.z0 + b.z1) / 2;

      // cream composite deck (MAT_02) with wells cut out
      const shape = roundedRectShape(w, d, 0.06, cx, -cz);
      for (let i = 0; i < 7; i++) {
        const c = slotCenter(player, i);
        shape.holes.push(roundedRectPath(SLOT_WELL.W, SLOT_WELL.H, SLOT_WELL.R, c.x, -c.z));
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
      const panel = new THREE.Mesh(geo, this.mats.cream);
      panel.receiveShadow = true;
      panel.castShadow = true;
      panel.name = `panel-${player}`;
      boundDraw(panel);
      this.scene.add(panel);

      deckFrame(screws, cx, cz, w, d);

      // countersunk brass rivets at the deck's corners and at both ends of the joint between its two plates
      for (const rx of [b.x0 + 0.16, b.x1 - 0.16]) {
        // (either side of the joint: one screw for each plate)
        for (const rz of [b.z0 + 0.16, DECK_SEAM_Z - 0.11, DECK_SEAM_Z + 0.11, b.z1 - 0.16]) deckScrews.push([rx, -rz]);
      }

      // Player colour light strip housed inside a brass bezel channel along the deck's outer edge
      const outerX = player === 0 ? b.x0 - 0.17 : b.x1 + 0.17;
      addMesh(trim, new RoundedBoxGeometry(0.058, 0.012, d - 0.16, 2, 0.004), this.mats.brassZ, outerX, CHASSIS_TOP + 0.005, cz);

      const enamel = emissiveMaterial(PLAYER_COLORS[player], ENAMEL_GLOW);
      addMesh(this.scene, new RoundedBoxGeometry(0.028, 0.014, d - 0.22, 2, 0.004), enamel.material, outerX, CHASSIS_TOP + 0.007, cz);
      this.enamels.push(enamel);

      // Player tag decal in front of the panel, raised above CHASSIS_TOP so it reads clearly on the gunmetal:
      // "P1 · VERMIGLIO", "P1 · ALFA · TU" in a named match (setSideLabels redraws it)
      const seat = PLAYER_NAMES[player];
      const defaultTex = sideDecalTexture(seat, SIDE_DEFAULT_NAMES[player], '', PLAYER_COLORS[player]);
      const tagMat = new THREE.MeshStandardNodeMaterial({
        map: defaultTex,
        transparent: true,
        roughness: 0.45,
        depthWrite: false,
        emissive: new THREE.Color(PLAYER_COLORS[player]),
        emissiveIntensity: TAG_GLOW,
      });
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(SIDE_TAG_W, SIDE_TAG_W / RAIL_ASPECT), tagMat);
      tag.rotation.x = -Math.PI / 2;
      tag.position.set(cx, CHASSIS_TOP + 0.0025, b.z1 + 0.27);
      this.scene.add(tag);
      this.tagMats.push(tagMat);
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
        const slot = new SlotAnchor(player, i, this.wells);
        slot.addHardware(hardware, hw, this.mats.brass, this.mats.hardware);
        this.slots[player].push(slot);
        this.scene.add(slot.group);
        slot.setState('idle');
      }
      this.buildWellLights(player);
    }
    bakeStatic(trim, this.scene);
    bakeStatic(hardware, this.scene);
    screws.screws(deckScrews, 0.027, turnedBrass(), blued(), PANEL_TOP, 24);
    this.vacancies = new VacancyRegister(this.scene, screws);
    for (const part of screws.into(this.scene, false)) boundDraw(part);
  }

  /** One draw per layer per deck, with per-well intensities, pulses and colours. Only the uniforms animate. */
  private buildWellLights(player: PlayerId): void {
    const row = this.slots[player];
    const geo = getSlotGeometries();
    const ambient = this.circuitAmbient;
    const drive = lampDrive(row.map((s) => s.circuit));
    const pane = { w: WELL_GLASS.W, h: WELL_GLASS.H };
    const half = { x: SLOT_WELL.W / 2 + 0.04, z: SLOT_WELL.H / 2 + 0.04 };
    const glass = new THREE.InstancedMesh(geo.glass, circuitGlassMaterial(player, pane, ambient, this.wellField, drive), row.length);
    const spill = new THREE.InstancedMesh(geo.spill, slotSpillMaterial(player, half, SPILL_MARGIN, drive.x, ambient), row.length);
    const glow = new THREE.InstancedMesh(geo.glow, slotGlowMaterial(row.map((s) => s.glow)), row.length);
    const leds = new THREE.InstancedMesh(geo.ledDome, ledBankMaterial(row.map((s) => s.led)), row.length);

    // Construct the atlas coordinates once per vertex. Both sets of UVs start at the bottom left.
    const id = float(instanceIndex);
    const line = id.div(PRINT_COLS).floor();
    const tile = vec2(id.sub(line.mul(PRINT_COLS)), line);
    const cellUV = varying(uv().add(tile).div(vec2(PRINT_COLS, PRINT_ROWS)));
    const captionY = uv().y.sub(0.5).mul(CAPTION_FILL).add(0.5).add(id).div(CATEGORIES.length);
    const capUV = varying(vec2(uv().x, captionY));
    const ink = varying(uniformArray<'vec3'>(row.map((s) => s.ink), 'vec3').element(instanceIndex));

    // The white figures, circuit halo and graduation lines occupy the three channels of each legend.
    const legend = crisp(texture(this.wellPrint.floor, cellUV));
    const halo = legend.g.mul(ink.x);
    const stroke = legend.b.mul(0.85);
    // The blurred undershadow keeps the intaglio out of the counters of the figures.
    const relief = legend.g.mul(0.86);
    const alpha = max(max(legend.r, stroke), max(halo, relief)).clamp(0, 1);
    const cover = alpha.max(0.0001);
    const inkShare = legend.r.div(cover).clamp(0, 1);
    const lineShare = stroke.div(cover).clamp(0, 1).mul(float(1).sub(inkShare));
    const floorMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.62, metalness: 0 });
    const print = color(PRINT_INK[player]).mul(inkShare).add(color(PRINT_LINE[player]).mul(lineShare));
    floorMat.colorNode = vec4(print, alpha.mul(ink.z));
    const shine = mix(color(LEGEND_HUE[player]).mul(0.55), color(LEGEND_INK[player]).mul(0.72), inkShare);
    floorMat.emissiveNode = shine
      .mul(ink.x.mul(ambient).mul(LEGEND_GLOW))
      .add(ENGRAVE_LIT.mul(ink.y).mul(FLOOR_LIT_GAIN).mul(max(inkShare, lineShare)));

    // During showdown only the dark incision lights up. The bright lower lip stays plain.
    const capMat = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: 0.78, depthWrite: false });
    const capTexel = crisp(texture(this.wellPrint.caption, capUV));
    capMat.colorNode = capTexel;
    capMat.emissiveNode = ENGRAVE_LIT.mul(float(1).sub(dot(capTexel.rgb, LUMA))).mul(ink.y).mul(CAPTION_LIT_GAIN);
    const floor = new THREE.InstancedMesh(geo.floor, floorMat, row.length);
    const cap = new THREE.InstancedMesh(geo.cap, capMat, row.length);
    floor.name = `well-legends-${player}`;
    cap.name = `well-captions-${player}`;
    floor.receiveShadow = true;
    glass.receiveShadow = true;
    spill.renderOrder = 1;
    glow.renderOrder = 2;
    const m = new THREE.Matrix4();
    for (const { index, center, ledX, ledZ } of row) {
      const { x, z } = center;
      glass.setMatrixAt(index, m.makeTranslation(x, WELL_GLASS.y, z));
      floor.setMatrixAt(index, m.makeTranslation(x, WELL_DECAL.y, z));
      cap.setMatrixAt(index, m.makeTranslation(x - 0.04, PANEL_TOP + 0.002, ledZ));
      spill.setMatrixAt(index, m.makeTranslation(x, PANEL_TOP + 0.0012, z));
      glow.setMatrixAt(index, m.makeTranslation(x, WELL_FLOOR_Y + 0.003, z));
      leds.setMatrixAt(index, m.makeScale(1, 0.52, 1).setPosition(ledX, PANEL_TOP + 0.009, ledZ));
    }
    for (const mesh of [glass, floor, cap, spill, glow, leds]) {
      mesh.matrixAutoUpdate = false;
      boundDraw(mesh, instanceBoxes(mesh, 4));
    }
    this.wells.group.add(glass, floor, cap, spill, glow, leds);
  }

  /* ── front chamfer: Dieter Rams recessed console (score LEDs + turn bar) ── */
  private buildFrontChamfer(): { handle: EmissiveHandle; mesh: THREE.Mesh } {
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
    const ledGeo = new RoundedBoxGeometry(WORKS.point.w, 0.032, WORKS.point.h, 2, 0.012);
    const lunetteGeo = frameGeometry(0.493, 0.175, 0.022, 0.042);
    const insetGeo = new RoundedBoxGeometry(0.44, 0.012, 0.12, 2, 0.004);

    // Retaining pins shared by the banks and the sliding indicator. Both metals use the
    // surrounding hardware's existing draw and world-space finish.
    const flat = (g: THREE.BufferGeometry) => lieDown(g.deleteAttribute('ao').deleteAttribute('tangent'));
    const pin = (at: THREE.Vector3, r: number, lift: number) => {
      const { seat, head } = screw(r, at.x * 2.45, 12);
      put(flat(seat), this.mats.brass, at, lift);
      put(flat(head), this.mats.hardware, at, lift);
    };
    for (const player of [0, 1] as PlayerId[]) {
      // Milled dark console backing plate grouping the score modules, framed in brass
      const pFirst = scoreLedPosition(player, 0);
      const pLast = scoreLedPosition(player, SCORE_LED_COUNT - 1);
      const railCenter = pFirst.clone().add(pLast).multiplyScalar(0.5);
      const railSpan = Math.abs(pFirst.x - pLast.x) + 0.76;
      put(frameGeometry(railSpan + 0.062, 0.256, 0.015, 0.066), this.mats.brass, railCenter, -0.009);
      const back = loft(rounded(railSpan + 0.036, 0.23, 0.052), [
        [0, -0.003], [0, 0.006], [-0.004, 0.011],
      ], { cap: true, segs: 4 });
      put(flat(back), this.mats.hardware, railCenter, 0);
      for (const end of [-1, 1]) pin(railCenter.clone().setX(railCenter.x + end * (railSpan / 2 - 0.063)), 0.026, 0.011);

      const lamps = this.scoreLeds[player];
      for (let i = 0; i < SCORE_LED_COUNT; i++) lamps.push(new Lamp('#2A2018', 0.5));
      // Satin diffusers on the slope, directly facing the two banks of spots. Mirror-polished covers
      // here would light up two unscored points in the low establishing shot.
      const cover = ledBankMaterial(lamps);
      scoreGlass(cover);
      const rail = new THREE.InstancedMesh(ledGeo, cover, SCORE_LED_COUNT);
      rail.name = 'score-lamps-' + player;
      rail.matrixAutoUpdate = false;
      const lensPose = new THREE.Object3D();
      for (let i = 0; i < SCORE_LED_COUNT; i++) {
        const p = scoreLedPosition(player, i);
        put(lunetteGeo, this.mats.brass, p, 0.003);
        put(insetGeo, this.mats.hardware, p, 0.013);

        placeOnChamfer(lensPose, p, 0.016);
        lensPose.updateMatrix();
        rail.setMatrixAt(i, lensPose.matrix);
      }
      this.scene.add(rail);
    }

    // turn bar: same recess, its lunette seated straight on the chassis (no backing plate)
    const mid = scoreLedPosition(0, 0).setX(0);
    put(frameGeometry(TURN_BAR_W + 0.2, 0.168, 0.021, 0.04), this.mats.brass, mid, 0);
    put(new RoundedBoxGeometry(TURN_BAR_W + 0.15, 0.012, 0.12, 2, 0.004), this.mats.hardware, mid, 0.01);
    // the bar's unlit lens, full length under the sliding half bar (the dark amber of an unlit score module): the
    // idle half reads dark, never as the bare steel floor of the recess catching the key light, so the side cue
    // holds without colour (UI-DESIGN §4 D2). Its top (0.028) and depth stay inside the lit bar, which hides it.
    const offLens = emissiveMaterial('#2A2018', 0.5).material;
    scoreGlass(offLens, true);
    put(new RoundedBoxGeometry(TURN_BAR_W - 0.01, 0.028, 0.084, 3, 0.01), offLens, mid, 0.014);

    const bar = emissiveMaterial('#F2EDE4', 0.55);
    scoreGlass(bar.material, true);
    const barMesh = new THREE.Mesh(new RoundedBoxGeometry(TURN_BAR_W, 0.032, 0.086, 3, 0.012), bar.material);
    // seated on the chamfer by rotation + lift along its normal only: position.x stays free for setTurn's slide
    placeOnChamfer(barMesh, mid, 0.016);
    barMesh.name = 'turn-bar';
    this.scene.add(barMesh);

    // Rolled clasp with a blued index. Its sides touch the first active lens on each side.
    put(flat(loft(rounded(0.049, 0.203, 0.012), [
      [0, 0], [0, 0.034], [-0.007, 0.041],
    ], { cap: true, segs: 2 })), this.mats.brass, mid, 0);
    put(new THREE.BoxGeometry(0.012, 0.003, 0.084), this.mats.hardware, mid, 0.041);
    for (const end of [-1, 1]) pin(mid.clone().setX(end * (TURN_BAR_W / 2 + 0.04)), 0.018, 0.016);

    bakeStatic(parts, this.scene, false, false);
    return { handle: bar, mesh: barMesh };
  }

  /* ── front fascia + flanks (MAT_07): knurled grips and the segmented balance meter ── */
  private buildFascia(): void {
    const m = this.mats;
    const parts = new THREE.Group();
    // vertical faces of the body, its extrusion bevel included
    const front = TABLE.maxZ + 0.03;
    const flank = TABLE.maxX + 0.03;
    const y = WORKS.meter.y;

    // warm cove strip tucked under the front lip: the fixture whose light the fascia materials paint (frontFill)
    this.coveGlow = emissiveMaterial('#FFE0B5', COVE_GLOW);
    addMesh(this.scene, new THREE.BoxGeometry(TABLE.maxX - TABLE.minX - 1.0, 0.014, 0.02), this.coveGlow.material, 0, FRONT_COVE_Y, front + 0.006);

    // meter: a smoked glass bar in a blackened steel bezel, centred under the turn bar
    addMesh(parts, new RoundedBoxGeometry(METER_W + 0.16, 0.2, 0.03, 2, 0.008), m.hardware, 0, y, front + 0.006);
    this.meter = balanceMeterMaterial(METER_SEGMENTS);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(METER_W, 0.13), this.meter.material);
    bar.position.set(0, y, front + 0.0225);
    bar.name = 'balance-meter';
    this.scene.add(bar);

    // knurled grip strips either side of the meter and along both flanks, each seated in a dark steel frame
    const { gripX, gripY, gripW, gripH } = FASCIA;
    const flankD = 4.2;
    for (const sx of [-1, 1]) {
      addMesh(parts, new RoundedBoxGeometry(gripW + 0.1, gripH + 0.06, 0.02, 2, 0.006), m.hardware, sx * gripX, gripY, front + 0.004);
      addMesh(parts, new RoundedBoxGeometry(gripW, gripH, 0.03, 2, 0.006), m.knurl, sx * gripX, gripY, front + 0.012);
      addMesh(parts, new RoundedBoxGeometry(0.02, 0.2, flankD + 0.1, 2, 0.006), m.hardware, sx * (flank + 0.004), y, -0.2);
      addMesh(parts, new RoundedBoxGeometry(0.03, 0.14, flankD, 2, 0.006), m.knurl, sx * (flank + 0.008), y, -0.2);
    }
    bakeStatic(parts, this.scene, false, true);
  }

  /** During the tour the same screen can look across or along the table. On exit
   * restore the live form factor, including a rotation made while the tour was open. */
  exhibitPrint(across: boolean | null): void {
    this.printOverride = across == null ? null : across ? 'phone-portrait' : 'desktop';
    this.alignPrint(this.printOverride ?? formFactor());
  }

  /** Test the free-place counter without setting the latches of an actual match. */
  exhibitVacancies(player: PlayerId, count: number | null): void {
    this.vacancies.exhibit(player, count);
  }

  /** Independent travel of the B02·10 file drawer and the lobby doors (tour only). */
  exhibitTravel(file: number, entry: number): void {
    this.archive.specimen?.set(file);
    TABLE_LIGHT.entry.value = THREE.MathUtils.clamp(entry, 0, 1);
  }

  private alignPrint(form: FormFactor): void {
    if (this.wellPrint.side === (form === 'phone-portrait')) return;
    this.wellField.align(form);
    this.wellPrint.redraw(form);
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

    lightDoors(m.concrete, this.washLevel);
    this.scene.add(vaultHardware(this.washLevel, TABLE_LIGHT.lock));
    this.scene.add(aisleLamps(this.washLevel), sideBays(this.washLevel));
    this.scene.add(vestibule(this.washLevel));
    this.lock = new VaultLock(this.washLevel);
    this.scene.add(this.lock.mesh);
    const wallZ = WALL_Z;
    addMesh(parts, new THREE.BoxGeometry(70, 30, 1), m.concrete, 0, TABLE.floorY + 15, wallZ - 0.5);

    // Architectural concrete base dado plinth along the back wall
    addMesh(parts, new THREE.BoxGeometry(70, 1.1, 0.36), m.concreteDark, 0, TABLE.floorY + 0.55, wallZ + 0.18);

    // side walls + dado plinths
    const span = VAULT.entry - VAULT.back;
    const mid = 0.5 * (VAULT.entry + VAULT.back);
    const sideWallGeo = new THREE.BoxGeometry(1, 30, span + 1);
    const sideDadoGeo = new THREE.BoxGeometry(0.36, 1.1, span);
    for (const sign of [-1, 1]) {
      addMesh(parts, sideWallGeo, m.concrete, sign * (VAULT.sideX + 0.5), TABLE.floorY + 15, mid);
      addMesh(parts, sideDadoGeo, m.concreteDark, sign * (VAULT.sideX - 0.18), TABLE.floorY + 0.55, mid);
    }

    // Brutalist concrete pillars + brass floor uplight canisters. The grazing uplight is painted into the pillars'
    // own concrete (applyUplightWash): four spot lights less in the per-pixel lighting of every surface.
    const pillarGeo = new THREE.BoxGeometry(1.5, 30, 1.5);
    this.scene.add(pierShoes(this.washLevel, this.upLens));
    const pillarX = VAULT.pierX.flatMap(x => [-x, x]);
    const pillarMat = andoConcreteMaterial();
    applyUplightWash(pillarMat, pillarX, TABLE.floorY, this.washLevel);
    for (const x of pillarX) {
      addMesh(parts, pillarGeo, pillarMat, x, TABLE.floorY + 15, VAULT.pierZ);
    }

    // the archive: two banks of steel drawers either side of the central fissure, washed by a cove light
    this.archive = new ArchiveWall({ wallZ, floorY: TABLE.floorY, x0: 5.6, x1: 24.9, y0: 1.25, y1: 9.3 });
    this.scene.add(this.archive.group);

    // side pillars closer to camera, deep in shadow
    for (const sign of [-1, 1]) addMesh(parts, pillarGeo, pillarMat, sign * VAULT.sidePierX, TABLE.floorY + 15, VAULT.sidePierZ);

    // The light fissure in the back wall: a cut through the concrete between two blackened steel reveals that stand
    // proud of the wall. Daylight leaks in low: brightest just above the dado and gone by the backboard's height, so
    // above it the cut is a dark seam in the shade of its reveals. Across, the light comes from deep inside the cut,
    // soft at its lips. (A lacquered thread that glowed all the way up between two brass jambs read as a 1 px neon
    // line splitting every frame of the duel in two.)
    const jambGeo = new THREE.BoxGeometry(0.07, 22.2, 0.42);
    for (const x of SLIT_X) {
      const wSlit = SLIT_W;
      const h = emissiveMaterial('#FFE7C6', SLIT_GLOW);
      // the depth of the cut: no albedo and no lacquer to catch the room in
      h.material.colorNode = color('#030303');
      h.material.clearcoat = 0;
      h.material.roughness = 1;
      const ly = positionLocal.y.add(11);
      const rise = smoothstep(0.0, 0.85, ly).mul(exp(ly.div(-1.5))).mul(smoothstep(4.6, 2.3, ly));
      const across = float(1).sub(smoothstep(0.08, 0.95, abs(positionLocal.x).div(wSlit / 2)));
      h.material.emissiveNode = (h.material.emissiveNode as THREE.Node<'vec3'>).mul(rise.mul(across));
      const slit = new THREE.Mesh(new THREE.BoxGeometry(wSlit, 22, 0.2), h.material);
      slit.position.set(x, TABLE.floorY + 13, wallZ + 0.02);
      this.scene.add(slit);
      this.slits.push(h);
      for (const sx of [-1, 1]) addMesh(parts, jambGeo, m.hardware, x + sx * (wSlit / 2 + 0.035), TABLE.floorY + 13, wallZ + 0.21);
    }

    this.roof = roof(this.washLevel);
    this.scene.add(this.roof);

    bakeStatic(parts, this.scene);
  }

  /* ── atmospheric dust motes (lit by the key cone) ───────────── */
  /** Wire the shared motion into the existing dust vertices before the first compile. */
  coupleDust(air: DuelFlow): void {
    if (!this.dust) return;
    const material = this.dust.material as unknown as THREE.SpriteNodeMaterial;
    const rest = material.positionNode as THREE.Node<'vec3'>;
    material.positionNode = rest.add(air.sample(rest).xyz.mul(0.16));
  }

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
  setQuality(tier: QualityTier, shadows: GraphicsSettings['shadows'] = 'auto'): void {
    const low = tier === 'low';
    this.atmosphere.setQuality(low);
    if (this.bounce) this.bounce.screenReflections = tier === 'ultra';
    if (this.dust) this.dust.count = low ? 260 : 520;
    this.setShadows(tier, shadows);
  }

  /** Automatic shadows stay small on handhelds unless the player opts into Ultra. */
  setShadows(tier: QualityTier, shadows: GraphicsSettings['shadows']): void {
    const automatic = tier === 'ultra' ? 'high' : tier === 'low' || DEVICE.handheld ? 'low' : 'medium';
    const level = shadows === 'auto' ? automatic : shadows;
    const size = level === 'high' ? 4096 : level === 'medium' ? 2048 : 1024;
    // PCF radii are in texels. Keep the penumbra soft as contact edges gain detail.
    const key = this.key.spot.shadow;
    key.mapSize.setScalar(size);
    key.radius = level === 'high' ? 7 : level === 'medium' ? 4 : 3;
    key.needsUpdate = true;
    for (const side of this.sideLights) {
      side.shadow.mapSize.setScalar(size / 2);
      side.shadow.radius = level === 'high' ? 5.5 : 3;
      side.shadow.needsUpdate = true;
    }
    this.shadowEveryFrame = level === 'high';
  }

  /* ── public API ─────────────────────────────────────────────── */

  /** The lights whose path through the air the post chain draws (`Shafts`). */
  get shaftLights(): ShaftLights {
    return {
      spot: this.key.spot,
      beam: { color: this.key.coneColor, gain: this.key.coneOpacity },
      fissure: { x: SLIT_X[0], z: WALL_Z, floorY: TABLE.floorY, rake: RAKE, light: this.atmosphere.light },
    };
  }

  /** The post chain draws the light in the air: the meshes that stood for it leave. */
  setVolumetric(on: boolean): void {
    this.key.setVolumetric(on);
    this.atmosphere.setVolumetric(on);
  }

  /** Pick a slot under normalized device coords. */
  pickSlot(ndc: THREE.Vector2): SlotAnchor | null {
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const ray = this.raycaster.ray;
    let best: SlotAnchor | null = null;
    let nearest = Infinity;
    for (const row of this.slots) for (const slot of row) {
      if (!ray.intersectBox(slot.hit, this.pickPoint)) continue;
      const d = ray.origin.distanceToSquared(this.pickPoint);
      if (d < nearest) {
        nearest = d;
        best = slot;
      }
    }
    return best;
  }

  /** Light `count` score modules for a player; the fascia meter advances from that player's end with them. */
  setScore(player: PlayerId, count: number): void {
    this.works.service.setScore(player, count);
    gsap.to(player === 0 ? this.meter.p1 : this.meter.p2, {
      value: Math.min(METER_SEGMENTS / 2, Math.max(0, count) * METER_PER_POINT),
      duration: 0.5,
      ease: 'power2.out',
      overwrite: true,
    });
    const leds = this.scoreLeds[player];
    leds.forEach((l, i) => {
      const on = i < count;
      l.color.set(on ? PLAYER_COLORS[player] : '#2A2018');
      gsap.to(l, { level: on ? 2.2 : 0.5, duration: 0.3 });
    });
  }

  /** Flash one score module (showdown point). */
  flashScoreLed(player: PlayerId, index: number): void {
    const l = this.scoreLeds[player][index];
    if (!l) return;
    l.color.set('#FFF4E0');
    l.level = 14;
    gsap.to(l, { level: 2.2, duration: 0.9, ease: 'power2.out' });
    gsap.delayedCall(0.18, () => l.color.set(PLAYER_COLORS[player]));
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
      gsap.killTweensOf(l);
      gsap.fromTo(
        l,
        { level: fresh ? 16 : 7 },
        { level: 2.2, duration: fresh ? 1.0 : 0.45, delay: i * 0.05, ease: 'power2.out', immediateRender: false },
      );
      if (fresh) {
        gsap.delayedCall(i * 0.05, () => l.color.set('#FFF4E0'));
        gsap.delayedCall(i * 0.05 + 0.2, () => l.color.set(PLAYER_COLORS[player]));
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
      const rest = { color: l.color.clone(), level: l.color.equals(this.tmpColor.set('#2A2018')) ? 0.5 : 2.2 };
      gsap.killTweensOf(l);
      const tl = gsap.timeline({ delay: i * WAVE_STAGGER });
      for (let k = 0; k < laps; k++) {
        tl.call(() => l.color.copy(tint), [], k * WAVE_LAP);
        tl.fromTo(
          l,
          { level: 9 },
          { level: 1.2, duration: WAVE_FLASH, ease: 'power2.out', immediateRender: false },
          k * WAVE_LAP,
        );
      }
      tl.call(() => l.color.copy(rest.color));
      tl.to(l, { level: rest.level, duration: WAVE_SETTLE });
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
        tl.call(() => l.color.set('#A68B5B'), [], (6 - i) * 0.11);
        tl.fromTo(l, { level: 0.5 }, { level: 2.4, duration: 0.5, ease: 'sine.out', immediateRender: false }, (6 - i) * 0.11);
        tl.to(l, { level: 0.5, duration: 1.1, ease: 'sine.inOut' }, (6 - i) * 0.11 + 0.5);
      });
    }
    this.ledIdleTl = tl;
  }

  resetScore(): void {
    this.ledIdle(false);
    for (const row of this.scoreLeds) for (const l of row) gsap.killTweensOf(l);
    this.setScore(0, 0);
    this.setScore(1, 0);
  }

  /**
   * Turn bar: a half bar in the player's colour that slides to the active side (a cue of position, readable without
   * colour); full, centred and paper-neutral with `null`. The slide is instant under prefers-reduced-motion.
   */
  setTurn(player: PlayerId | null): void {
    const target = new THREE.Color(player === null ? '#F2EDE4' : PLAYER_COLORS[player]);
    const col = this.turnBar.color.value;
    gsap.killTweensOf(col);
    if (player !== null && this.turnSide !== null && this.turnSide !== player) {
      // vermilion ↔ cobalt blended channel by channel passes through purple: the hand-over dips through paper
      const paper = this.tmpColor.set('#F2EDE4');
      gsap
        .timeline()
        .to(col, { r: paper.r, g: paper.g, b: paper.b, duration: 0.3, ease: 'power2.in' })
        .to(col, { r: target.r, g: target.g, b: target.b, duration: 0.3, ease: 'power2.out' });
    } else {
      gsap.to(col, { r: target.r, g: target.g, b: target.b, duration: 0.6, ease: 'power2.inOut' });
    }
    this.turnSide = player;
    // neutral (title, between turns) is a warm idle glow under the bloom threshold, not a white strip
    gsap.to(this.turnBar.intensity, { value: player === null ? 0.55 : 2.4, duration: 0.6 });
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
  setSideLabels(names: readonly [string, string] | null, localSeat: PlayerId | null = null, showSeats = true): void {
    const token = ++this.sideLabelToken;
    if (!names) {
      for (const d of this.sideDecals) this.applySideDecal(d, null, '');
      return;
    }
    const label = (p: PlayerId) => {
      const name = names[p].replace(/\s+/g, ' ').trim().toUpperCase();
      // The left and right panels may hold a hand, an opponent or a ballot
      // box for any seat in a multiplayer game.
      if (!showSeats) return { name, tail: '' };
      // a player still named after the seat («P1») keeps the default decal, never «P1 · P1»
      return { name: name && name !== PLAYER_NAMES[p] ? name : SIDE_DEFAULT_NAMES[p], tail: localSeat === p ? 'TU' : '' };
    };
    const wanted = [label(0), label(1)] as const;
    void ensureFonts()
      .catch(() => undefined)
      .then(() => {
        if (token !== this.sideLabelToken) return; // a newer call owns the decals
        wanted.forEach((l, p) => {
          const d = this.sideDecals[p];
          if (d) this.applySideDecal(d, l.name, l.tail, showSeats ? d.seat : '');
        });
      });
  }

  private applySideDecal(d: SideDecal, name: string | null, tail: string, seat = d.seat): void {
    const text = name === null ? d.defaultText : railLabel(seat, name, tail);
    if (text === d.text) return;
    d.text = text;
    const old = d.custom;
    if (name === null || text === d.defaultText) {
      d.custom = null;
      d.material.map = d.defaultTex;
    } else {
      d.custom = sideDecalTexture(seat, name, tail, d.color);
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
   * Room ambience 0..1 — dims hemi, side lights, uplights and their lenses, slits, fog, the PBR environment and the
   * table's ambient accents (deck light strips, player tags, plinth cove light, circuit glass, well echoes) for OP drops.
   * The key light is controlled separately via `key`.
   */
  get ambience(): number {
    return this.ambienceLevel;
  }

  setAmbience(level: number, duration = 0.6): void {
    this.ambienceLevel = level;
    const accent = Math.max(0.2, level);
    gsap.to(this.hemi, { intensity: this.baseHemi * level, duration, overwrite: true });
    gsap.to(this.fill, { intensity: this.baseFill * level, duration, overwrite: true });
    for (const s of this.sideLights) gsap.to(s, { intensity: this.baseSide * level, duration, overwrite: true });
    gsap.to(this.washLevel, { value: level, duration, overwrite: true });
    gsap.to(this.archive.level, { value: Math.max(0.12, level), duration, overwrite: true });
    gsap.to(this.archive.cove.intensity, { value: this.archive.coveIntensity * Math.max(0.15, level), duration, overwrite: true });
    gsap.to(this.upLens, { value: UPLENS_GLOW * Math.max(0.15, level), duration, overwrite: true });
    gsap.to(this.scene, { environmentIntensity: ENV_INTENSITY * (0.45 + 0.55 * level), duration, overwrite: true });
    gsap.to(this.atmosphere.level, { value: Math.max(0.1, level), duration, overwrite: true });
    gsap.to(this.plinthGlow.intensity, { value: PLINTH_GLOW * accent, duration, overwrite: true });
    gsap.to(this.coveGlow.intensity, { value: COVE_GLOW * accent, duration, overwrite: true });
    gsap.to(TABLE_LIGHT.frontFill, { value: accent, duration, overwrite: true });
    gsap.to(TABLE_LIGHT.foot, { value: accent, duration, overwrite: true });
    for (const e of this.enamels) gsap.to(e.intensity, { value: ENAMEL_GLOW * accent, duration, overwrite: true });
    gsap.to(this.circuitAmbient, { value: Math.max(0.25, level), duration, overwrite: true });
    gsap.to(this.wells, { ambient: Math.max(0.25, level), duration, overwrite: true });
    for (const t of this.tagMats) gsap.to(t, { emissiveIntensity: TAG_GLOW * accent, duration, overwrite: true });
    if (WELL_ECHO) for (const row of this.slots) for (const s of row) s.setEchoLevel(accent, duration);
    for (const h of this.slits) gsap.to(h.intensity, { value: SLIT_GLOW * Math.max(0.15, level), duration, overwrite: true });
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

  /**
   * A ring of light runs through the table from (x, z) of its top: the circuits surge as it passes, decks and
   * chassis carry a breath of `hex`. One at a time (a new one takes over).
   */
  wave(x: number, z: number, hex: string, strength = 1, reach = 7): void {
    const w = TABLE_WAVE;
    gsap.killTweensOf(w.radius);
    gsap.killTweensOf(w.strength);
    w.center.value.set(x, z);
    w.color.value.set(hex);
    if (calm()) {
      w.strength.value = 0;
      return;
    }
    const duration = 0.55 + reach * 0.075;
    w.radius.value = 0.55;
    w.strength.value = Math.min(1.4, strength);
    gsap.to(w.radius, { value: reach, duration, ease: 'power2.out' });
    gsap.to(w.strength, { value: 0, duration, ease: 'power1.in' });
  }

  /** A slab has docked in `player`'s well `slot`: its jaws and ring answer, the deck's light strip and the table's wave too. */
  dock(player: PlayerId, slot: number, hex: string, strength = 1): void {
    const anchor = this.slots[player][slot];
    if (!anchor) return;
    anchor.dock(strength);
    if (strength <= 0) return;
    this.wave(anchor.center.x, anchor.center.z, hex, 0.55 + 0.45 * strength, 5.5 + 2 * strength);
    const enamel = this.enamels[player];
    if (enamel) {
      const rest = ENAMEL_GLOW * Math.max(0.2, this.ambienceLevel);
      gsap.fromTo(enamel.intensity, { value: rest * (2.2 + strength) }, { value: rest, duration: 0.9, ease: 'power2.out', overwrite: true });
    }
  }

  /**
   * Where the pointer is over the table (`ndc`, or null when it is away): the circuit glass under it wakes.
   * Returns the point of the table's top it is on (null: none), in `out`.
   */
  pointAt(ndc: THREE.Vector2 | null, dt: number, out?: THREE.Vector3): THREE.Vector3 | null {
    let hit: THREE.Vector3 | null = null;
    if (ndc) {
      this.raycaster.setFromCamera(ndc, this.rig.camera);
      const { origin, direction } = this.raycaster.ray;
      if (direction.y < -1e-4) {
        const k = (PANEL_TOP - origin.y) / direction.y;
        const p = (out ?? this.tablePoint).copy(origin).addScaledVector(direction, k);
        if (k > 0 && p.x > TABLE.minX && p.x < TABLE.maxX && p.z > TABLE.minZ && p.z < TABLE.maxZ) hit = p;
      }
    }
    if (hit) TABLE_POINTER.at.value.set(hit.x, hit.z);
    this.pointer += ((hit ? 1 : 0) - this.pointer) * (1 - Math.exp(-(hit ? 9 : 4) * dt));
    TABLE_POINTER.level.value = this.pointer * Math.max(0.2, this.ambienceLevel);
    return hit;
  }

  update(dt: number, t: number): void {
    this.pedestal.update(dt);
    const still = calm();
    this.lock.update(dt, this.pedestal.driveSpeed, still);
    TABLE_LIGHT.lock.value = this.lock.lift.value;
    const tint = this.turnBar.color.value, level = this.turnBar.intensity.value;
    TABLE_LIGHT.turn.value.set(tint.r * level, tint.g * level, tint.b * level, this.turnBarMesh.position.x);
    TABLE_LIGHT.balance.value.set(this.meter.p1.value, this.meter.p2.value).multiplyScalar(2 / METER_SEGMENTS);
    if (still !== this.slotsStill) {
      this.slotsStill = still;
      for (const row of this.slots) for (const slot of row) slot.applyMotionPreference();
    }
    this.wells.update(dt, t, still);
    this.vacancies.update(this.slots, dt, still);
    // the studio the table's turned hardware is lit in dims with the room (the instruments tell it too, where they exist)
    setRoom(this.scene.environmentIntensity / ENV_INTENSITY);
    this.rig.update(dt, t, this.nameDrum.guard);
    this.nameDrum.track(this.rig.camera.position, dt, still);
    this.works.service.update(dt, this.rig.camera.position, still);
    this.key.update(dt, this.rig.camera.position);
    this.roof.update(this.rig.camera);
    // A view from above the suspension can put the housing in front of the dial. Project
    // its silhouette onto the table before rendering, keeping the beam and light in place.
    this.key.fixture.visible = (this.printOverride !== null || formFactor() !== 'phone-portrait') && !this.fixtureOverTable();
    this.impact?.update();
    // the side lights' soft shadows refresh in turn (30 Hz each at 60 fps): a slab in flight lags one frame
    this.shadowTurn ^= 1;
    this.sideLights[this.shadowTurn as PlayerId].shadow.needsUpdate = true;
    if (this.shadowEveryFrame) this.sideLights[(this.shadowTurn ^ 1) as PlayerId].shadow.needsUpdate = true;
  }

  private fixtureOverTable(): boolean {
    const eye = this.rig.camera.position;
    const lamp = this.key.origin;
    if (eye.y <= lamp.y) return false;
    const t = (lamp.y - CHASSIS_TOP) / (eye.y - lamp.y);
    const x = lamp.x + (lamp.x - eye.x) * t;
    const z = lamp.z + (lamp.z - eye.z) * t;
    const radius = 0.85 * (1 + t);
    return Math.abs(x) < TABLE.maxX + radius && z > TABLE.minZ - radius && z < TABLE.maxZ + radius;
  }

  /** Inspect places the held slab after the camera update. Reflect this frame's final pose. */
  updateBounce(dt: number): void {
    this.bounce?.update(dt, this.rig.camera, this.impact?.light ?? null, this.washLevel.value);
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   helpers
   ────────────────────────────────────────────────────────────────────────── */
/** Back wall plane and the light fissures cut into it. */
const WALL_Z = VAULT.back;
/** One fissure, behind the duel: the side bays hold the archive now. */
const SLIT_X = [0] as const;
/** Width of the cut (its light is soft across it: the lit core is about half of it). */
const SLIT_W = 0.3;
const SLIT_GLOW = 1.05;

/**
 * The layer of still air on the vault's floor: its density at the floor and how fast it thins with height. The
 * far floor and the walls' feet sink into the dark, the table and the air above it stay clear.
 */
const FLOOR_MIST = { density: 0.083, height: 1.05 };

/**
 * Fog factor of the vault (`scene.fogNode`): the room's haze (exponential squared, of `density`, along the line of
 * sight) and the floor's layer, whose density falls off as e^(−h / FLOOR_MIST.height) above the floor: its optical
 * depth along the line of sight has a closed form, so it costs a handful of instructions per fragment.
 */
function floorMist(density: THREE.Node<'float'>): THREE.Node<'float'> {
  return Fn(() => {
    const dist = length(positionWorld.sub(cameraPosition));
    const room = density.mul(dist);
    const haze = float(1).sub(exp(room.mul(room).negate()));
    const H = FLOOR_MIST.height;
    const yc = max(cameraPosition.y.sub(TABLE.floorY), 0.0);
    const yp = max(positionWorld.y.sub(TABLE.floorY), 0.0);
    const ec = exp(yc.div(-H));
    const ep = exp(yp.div(-H));
    const dy = yp.sub(yc);
    // ∫ e^(−y/H) ds over the line of sight, per unit of its length: (e(yc) − e(yp)) · H / Δy, or e(yp) when level
    const safe = select(dy.greaterThanEqual(0.0), max(dy, 0.001), min(dy, -0.001));
    const along = mix(ep, ec.sub(ep).mul(H).div(safe), smoothstep(0.002, 0.02, abs(dy)));
    const mist = float(1).sub(exp(along.mul(dist).mul(FLOOR_MIST.density).negate()));
    return float(1).sub(float(1).sub(haze).mul(float(1).sub(mist)));
  })() as THREE.Node<'float'>;
}

/**
 * What shows between the slats of a vent: the dark of the table's inside, and deep in it the glow of what runs
 * there, breathing slowly and never the same in both vents.
 */
function ventPitMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ color: '#050506', roughness: 0.92, metalness: 0 });
  const breath = sin(time.mul(0.55).add(positionWorld.x.mul(0.35))).mul(0.5).add(0.5);
  const hot = exp(abs(positionWorld.z.sub(WORKS.vent.z)).mul(-12.0));
  const heat = breath.mul(0.14).add(0.093).add(TABLE_LIGHT.lock.mul(0.88));
  m.emissiveNode = color('#FF9E47').mul(hot.mul(heat)).mul(TABLE_LIGHT.frontFill);
  m.name = 'vent-pit';
  return m;
}

function createSceneMaterials() {
  return {
    // The soft boxes reflected in the HUD continue down the chassis. Keep the wells on the darker room
    // environment so the box behind the table never runs through the figures on the glass.
    chassis: studio(gunmetalMaterial(), 0.51),
    cream: creamCompositeMaterial(DECK_SEAM_Z),
    knurl: studio(knurlMaterial(), 0.68),
    /** Unlit depth behind the vent slats. */
    pit: ventPitMaterial(),
    brass: studio(brassMaterial('x'), 0.85),
    brassZ: studio(brassMaterial('z'), 0.85),
    brassRadial: studio(brassMaterial('radial'), 0.82),
    /** Lathe-turned steel of the pedestal (its tool marks turn around the pedestal's axis). */
    steel: studio(milledSteelMaterial([PEDESTAL.x, PEDESTAL.z]), 0.39),
    /** Blackened steel of bolts, bezels, frames and well throats. */
    hardware: studio(darkSteelMaterial(), 0.64),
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
function frameGeometry(w: number, d: number, rim: number, r: number): THREE.BufferGeometry {
  const b = Math.min(0.008, rim * 0.35);
  const g = loft(rounded(w, d, r), [
    [0, -0.002], [0, 0.012], [-b, 0.022], [-rim + b, 0.022], [-rim, 0.016], [-rim, 0.001],
  ], { segs: 4 });
  // Static batches use the chassis' planar materials, alongside box geometry.
  return lieDown(g.deleteAttribute('ao').deleteAttribute('tangent'));
}

/**
 * Flat disc lying in xz, facing +y, with a planar uv (v towards −z, like a CircleGeometry laid down) and tangents
 * pointing outwards: the direction the dial face's anisotropic highlight stretches along (lathe marks are circles).
 * The inner ring is cut right through. The iris underneath meters the light of the projection lens.
 */
function radialDiscGeometry(radius: number, segments: number): THREE.BufferGeometry {
  const radii = [BORE, radius * 0.5, radius];
  const cols = segments + 1;
  const position = new Float32Array(radii.length * cols * 3);
  const normal = new Float32Array(radii.length * cols * 3);
  const tangent = new Float32Array(radii.length * cols * 4);
  const uvs = new Float32Array(radii.length * cols * 2);
  radii.forEach((r, k) => {
    for (let i = 0; i < cols; i++) {
      const a = (i / segments) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const v = k * cols + i;
      position.set([r * c, 0, r * sn], v * 3);
      normal.set([0, 1, 0], v * 3);
      tangent.set([c, 0, sn, 1], v * 4);
      uvs.set([0.5 + (0.5 * r * c) / radius, 0.5 - (0.5 * r * sn) / radius], v * 2);
    }
  });
  const index: number[] = [];
  for (let k = 0; k < radii.length - 1; k++) {
    for (let i = 0; i < segments; i++) {
      const in0 = k * cols + i;
      const out0 = (k + 1) * cols + i;
      // counter-clockwise seen from above (+y)
      index.push(out0, in0, out0 + 1, in0, in0 + 1, out0 + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('tangent', new THREE.BufferAttribute(tangent, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(index);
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

/** Lit legend ink on the circuit glass, per deck: the circuit's hue bleached towards white so the figures read. */
const LEGEND_INK: Record<PlayerId, string> = { 0: '#FFDED4', 1: '#D6EAFF' };
/** Halo and line work of the lit legend: the circuit's own hue, as of figures lit from inside the glass. */
const LEGEND_HUE: Record<PlayerId, string> = { 0: '#FF4832', 1: '#4092FF' };

/** The three inks of a dial frame, each as a function of its alpha: figures, line work, halo (`shadowColor`). */
interface LegendInks {
  ink(a: number): string;
  line(a: number): string;
  halo(a: number): string;
}

/** '#RRGGBB' → 'r,g,b' (for rgba() strings). */
function rgbOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/** The echo's inks: the lit legend's colours, painted as they are seen. */
function echoInks(player: PlayerId): LegendInks {
  const ink = rgbOf(LEGEND_INK[player]);
  const hue = rgbOf(LEGEND_HUE[player]);
  return { ink: (a) => `rgba(${ink},${a})`, line: (a) => `rgba(${hue},${a})`, halo: (a) => `rgba(${hue},${a})` };
}

/** The legend's packed masks, one per channel (drawn additively on black): r figures, g halo, b line work. */
const MASK_INKS: LegendInks = {
  ink: (a) => `rgba(255,0,0,${a})`,
  line: (a) => `rgba(0,0,255,${a})`,
  halo: (a) => `rgba(0,255,0,${a})`,
};

/**
 * Dial ring and code plate, shared by the well floor legend and its echo (the echo replaces only the digit, so the
 * rest never blinks when it fades in or out): a fine ring with four cardinal ticks and a faint inner graduation,
 * and under it the category code in a hairline plate with clipped corners.
 */
function wellFrame(ctx: CanvasRenderingContext2D, code: string, inks: LegendInks): void {
  const W = WELL_TEX_W;
  const cx = W / 2;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.shadowColor = inks.halo(0.9);
  // dial ring
  ctx.shadowBlur = 14;
  ctx.strokeStyle = inks.line(0.92);
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx, WELL_RING_Y, WELL_RING_R, 0, Math.PI * 2);
  ctx.stroke();
  // Applied markers over the turned scale under the glass.
  ctx.shadowBlur = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const major = i % 3 === 0;
    const r1 = WELL_RING_R - 4;
    const r0 = r1 - (major ? 12 : 7);
    ctx.strokeStyle = inks.line(major ? 0.99 : 0.72);
    ctx.lineWidth = major ? 6 : 3.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, WELL_RING_Y + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, WELL_RING_Y + Math.sin(a) * r1);
    ctx.stroke();
  }
  // Four cardinal pointers repeat the calipers of the moving steel scale at the centre.
  ctx.shadowBlur = 6;
  ctx.fillStyle = inks.ink(0.94);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(cx, WELL_RING_Y);
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(WELL_RING_R + 5, 0);
    ctx.lineTo(WELL_RING_R + 27, -8);
    ctx.lineTo(WELL_RING_R + 27, 8);
    ctx.fill();
    ctx.restore();
  }

  // code plate: clipped corners, a hairline in the deck's hue, the code in ink
  const { w, h } = WELL_PLATE;
  const x0 = cx - w / 2;
  const y0 = WELL_CODE_Y - h / 2;
  const c = 18;
  ctx.beginPath();
  ctx.moveTo(x0 + c, y0);
  ctx.lineTo(x0 + w - c, y0);
  ctx.lineTo(x0 + w, y0 + c);
  ctx.lineTo(x0 + w, y0 + h - c);
  ctx.lineTo(x0 + w - c, y0 + h);
  ctx.lineTo(x0 + c, y0 + h);
  ctx.lineTo(x0, y0 + h - c);
  ctx.lineTo(x0, y0 + c);
  ctx.closePath();
  ctx.shadowBlur = 0;
  ctx.fillStyle = inks.line(0.035);
  ctx.fill();
  ctx.shadowBlur = 10;
  ctx.strokeStyle = inks.line(0.95);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${WELL_CODE_SIZE}px ${FONT_MONO}`;
  const m = ctx.measureText(code);
  ctx.fillStyle = inks.ink(0.98);
  ctx.shadowBlur = 12;
  // A picked-up slab exposes the same symbol as its key, even before the number is read.
  const icon = CAT_ICONS[CATEGORIES.findIndex(category => category.code === code)];
  if (icon) drawIcon(ctx, icon, x0 + 24, WELL_CODE_Y - 44, 88, inks.ink(0.98), 2.35);
  ctx.fillText(code, cx + 50, WELL_CODE_Y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

/** In the rotated view the dial and code sit side by side, so both can use the full height of the well. */
function portraitLegend(ctx: CanvasRenderingContext2D, text: string, code: string, inks: LegendInks): void {
  const { dial, radius, code: plate, w, h } = PORTRAIT_PRINT;
  ctx.save();
  ctx.translate(WELL_TEX_W / 2, 0);
  ctx.rotate(Math.PI / 2);
  ctx.shadowColor = inks.halo(0.9);
  ctx.shadowBlur = 12;
  ctx.strokeStyle = inks.ink(0.9);
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(dial, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = inks.line(0.84);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(plate - w / 2, -h / 2, w, h, 22);
  ctx.stroke();
  ctx.fillStyle = inks.ink(0.95);
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dial, sign * (radius + 12));
    ctx.lineTo(dial - 18, sign * (radius + 42));
    ctx.lineTo(dial + 18, sign * (radius + 42));
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = inks.ink(1);
  const label = (value: string, x: number, font: string, width: number): void => {
    ctx.font = font;
    const m = ctx.measureText(value);
    ctx.fillText(value, x, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, width);
  };
  ctx.save();
  ctx.transform(1, 0, -0.115, 1, 0, 0);
  label(text, dial, `790 253px 'Archivo Variable', ${FONT_COND}`, 221);
  ctx.restore();
  label(code, plate, `700 188px ${FONT_COND}`, w - 35);
  ctx.restore();
}

/**
 * Legend on the glass floor of a well (visible only when the slot is empty): the key digit large ("3" for
 * key [3], which also settles P2's mirrored order) centred in its dial ring, the category code ("HAX") on its plate.
 * Drawn as masks, one per channel, added on black (a linear texture): r the figures, g their halo, b the line work.
 * The material inks them: a screen print at rest, the deck's light when the well can be used (see SlotAnchor).
 */
function drawWellLegend(ctx: CanvasRenderingContext2D, code: string, digit: string, side: boolean): void {
  const W = WELL_TEX_W;
  const H = WELL_TEX_H;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  if (side) return portraitLegend(ctx, digit, code, MASK_INKS);
  wellFrame(ctx, code, MASK_INKS);
  // the digit, centred on the ring by its own ink box (figures differ in width and overshoot)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // Broad figures match the player rail. In particular 1 has a foot, clearly distinct from 7.
  ctx.font = `790 ${WELL_DIGIT_SIZE}px 'Archivo Variable', ${FONT_COND}`;
  const m = ctx.measureText(digit);
  const x = W / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
  const y = WELL_DIGIT_Y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  ctx.shadowColor = MASK_INKS.halo(0.8);
  ctx.fillStyle = MASK_INKS.ink(0.99);
  ctx.save();
  ctx.transform(1, 0, -0.115, 1, 0.115 * WELL_DIGIT_Y, 0);
  // a soft halo, then a tight one that keeps the stroke's edge bright when lit (the figure saturates its channel)
  ctx.shadowBlur = 26;
  ctx.fillText(digit, x, y);
  ctx.shadowBlur = 10;
  ctx.fillText(digit, x, y);
  ctx.restore();
  ctx.shadowBlur = 0;
}

/**
 * Well echo, on the echo's own clear canvas: `text` where the key digit sits (paper light inside a dark incision,
 * never a neon sign), with the same dial ring and code plate as the legend it covers.
 */
function drawWellEcho(ctx: CanvasRenderingContext2D, text: string, code: string, player: PlayerId): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (formFactor() === 'phone-portrait') return portraitLegend(ctx, text, code, echoInks(player));
  wellFrame(ctx, code, echoInks(player));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitFont(ctx, text, '700', FONT_MONO, Math.round(WELL_DIGIT_SIZE * 0.6), 96, ECHO_MAX_W - 2 * 56);
  ctx.fillStyle = 'rgba(8,7,6,0.6)';
  ctx.fillText(text, W / 2, WELL_DIGIT_Y + 6);
  ctx.fillStyle = 'rgba(242,237,228,0.95)';
  ctx.fillText(text, W / 2, WELL_DIGIT_Y);
}

export { PALETTE };
