import * as THREE from 'three/webgpu';
import { attribute, length, max, smoothstep, uniform, vec2 } from 'three/tsl';
import { isCalm } from '../hud/motion';
import { beam, blasted, brass, graphite, lens, nameplate, niche, pane, steel, type Beam, type Finishes, type Lens, type Niche, type Pane } from './finishes';
import { Pin, Spring } from './kit';
import { Assembly, arc, clipped, disc, finish, grow, loft, moulding, pierced, rounded, type Section } from './machining';
import type { RuleIcon } from './RuleIcon';
import type { Format } from '../../net/tableProtocol';
import type { Model } from './models';
import { DuelIcon } from './DuelIcon';
import { CpuIcon } from './CpuIcon';
import { OnlineIcon } from './OnlineIcon';
import { ArchiveIcon } from './ArchiveIcon';
import { ManualIcon } from './ManualIcon';
import { CASTS, TitleLights } from './TitleLights';

/** distance of the cabinet from the lens, world units (nothing of the vault ever comes this close to it) */
const DEPTH = 2.6;
/** the cabinet stands like a wall at the left of the room: its far end recedes */
const YAW = 0.15;
/** how far it turns after the pointer, side to side and up and down */
const SWAY = [0.055, 0.03] as const;

/* everything below is in units of a plaque's width: x = 0 at its left edge, y up, z = 0 its front */
/** the housing around the print, and the rail under it that holds the light guide */
const RIM = 0.014;
const RAIL = 0.018;
/** height of a name plate over the front: the print lies on it */
const FACE_Z = 0.0035;
/** the post the plaques hang on, and the case around them */
const POST = { x: -RIM - 0.0125, z: -0.004, r: 0.0082 };
const CASE = { left: POST.x - 0.018, right: 1 + RIM + 0.015, edge: 0.015, floor: -0.24, lip: -0.03 };
/** the finishes' grain is cut for parts measured in world units: these are machined this much bigger and shown smaller */
const FINE = 4;

/** one plaque after the other, and how long they take to open when the title leaves */
const STEP = 0.085;
const LEAVE = 0.42;
/** how far open a plaque is when it starts: swung out past the lens' left */
const OPEN = 1.72;
/** Maximum hover stroke, and the fraction a press takes back. */
const REACH = 0.15;
const PUSH = 2 / 3;

/** The elbow stays with the carriage. The steel fork swings from elbow to wrist, carrying the shade. */
const TRACK = { x: CASE.right + 0.08, z: -0.18, r: 0.0062, sleeve: 0.017 };
// Leave room for the back corner of a tilted drawer and the spring's overshoot.
const SLEEVE_EDGE = TRACK.x - TRACK.sleeve;
const SIDE_TRAVEL = SLEEVE_EDGE - (1 + RIM) - 0.03;
const ELBOW = new THREE.Vector3(0.153, -0.022, 0.085 - TRACK.z);
const WRIST = new THREE.Vector3(-0.027, 0.099, 0.2);
/** its light comes from further out along the same line, or the plates' near end would burn and their far end starve */
const THROW = 1.35;
/** and from a little more in front, or the pulls' shadows would run half way across the plates */
const LIFT = 0.2;
/** how long it stays on each plaque when nobody points at them, seconds */
const DWELL = [5.2, 4.2, 4.2, 4.6, 2.4] as const;

interface Kind {
  plate: 'brass' | 'dark';
  glow: string;
  backdrop: 'duel' | 'cpu' | 'online' | 'archive' | 'manual';
  /** Projected size once outside, and time to clear the window. */
  zoom: number;
  duration: number;
}
/** In the order of TitleMenu.items. */
const KINDS: readonly Kind[] = [
  { plate: 'brass', glow: '#FFAC43', backdrop: 'duel', zoom: 1.42, duration: 0.26 },
  { plate: 'dark', glow: '#37DFFF', backdrop: 'cpu', zoom: 1.56, duration: 0.32 },
  { plate: 'dark', glow: '#429CFF', backdrop: 'online', zoom: 1.65, duration: 0.35 },
  { plate: 'dark', glow: '#BE80FF', backdrop: 'archive', zoom: 1.49, duration: 0.31 },
  { plate: 'dark', glow: '#33E3B1', backdrop: 'manual', zoom: 1.79, duration: 0.34 },
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Plaque {
  kind: Kind;
  /** turns about the post; the plaque slides on it */
  hinge: THREE.Group;
  body: THREE.Group;
  /** the parts cut for a layout (the model stays) */
  cut: THREE.Group;
  arm: THREE.Group;
  plate: THREE.Material;
  guide: Lens;
  niche: Niche;
  glass: Pane;
  model: Model;
  original: Model;
  miniature?: RuleIcon;
  pocket: THREE.Mesh;
  /** height of its window, and where its middle is across the plaque */
  tall: number;
  wx: number;
  ratio: number;
  /** middle of the plaque in the cabinet */
  y: number;

  el: HTMLElement | null;
  print: HTMLElement | null;
  pin: Pin | null;
  /** what it was cut to: a layout that changes it is a new cut */
  sig: string;
  /** where the page has its button this frame, window px */
  left: number;
  top: number;

  /** 0 open, 1 home */
  home: Spring;
  hot: Spring;
  travel: number;
  age: number;
  press: Spring;
  /** how much another one's being under the pointer sets it back */
  back: Spring;
  tiltX: Spring;
  tiltY: Spring;
  /** how much of the lamp is on it */
  awake: number;
  /** it was held down last frame (the moment it is pressed, its neighbours are knocked) */
  held: boolean;
  /** seconds since it closed (its window lights up then) */
  shut: number;
  opacity: number;
  lit: number;
}

/**
 * The title's menu: a cabinet of the archive, standing at the left of the lens like a wall of the room.
 *
 * Five plaques hang on a steel post inside a graphite case. Each key has a miniature theatre
 * behind glass, a printed name plate and a pull. The first is solid brass, the others dark lacquer.
 *
 * It is lit by lamps of its own (`TitleLights`), and nothing on it glows but what is a lamp: the pool of light, the
 * shadows of the pulls and of a plaque that comes out, the brass that answers are what gives it its shape.
 *
 *  - the case comes down, the plaques swing shut one after the other with the lamp on their heels, then the
 *    windows flicker on;
 *  - left alone, the lamp goes from plaque to plaque, and what it shines on wakes up; the cabinet turns a little
 *    after the pointer, wherever that is;
 *  - under the pointer a plaque slides out of the case towards the lens and gives way where it is pointed at; the
 *    lamp goes there, the guide burns and lights its neighbours, its shadow falls on them;
 *  - pressed, it goes back in; when a match starts the others swing open and the chosen one follows.
 * A player who asked the system for less motion gets it closed and still: only the light moves.
 */
export class TitlePlaques {
  private readonly group = new THREE.Group();
  private readonly handheld = new THREE.Group();
  private compact = false;
  private shelf = '';
  private iconVersion = 0;
  private readonly plates: Record<Kind['plate'], THREE.Material>;
  /** the cabinet: its origin is at the left edge of the plaques, half way up, its unit a plaque's width */
  private readonly rack = new THREE.Group();
  private readonly case = new THREE.Group();
  private readonly fitCase: (high: number, centre: number) => void;
  private readonly plaques: Plaque[];
  private readonly lights: TitleLights;
  private readonly finishes: Finishes;
  private readonly shade = new Shade();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly look = new THREE.Vector2();
  private readonly eye = new THREE.Vector3();
  private drawerReach = REACH;
  private readonly turn = new THREE.Quaternion();
  private readonly inverse = new THREE.Matrix4();
  private readonly watched = new WeakSet<HTMLElement>();
  private boxes: (DOMRect | null)[] | null = null;
  private readonly layoutProjection = new THREE.Matrix4();
  private readonly invalidateLayout = (): void => {
    this.boxes = null;
  };
  private readonly resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(this.invalidateLayout);
  selected: HTMLElement | null = null;
  /** Actual pointer hover this frame, separate from focus and the roaming lamp. */
  hoveredIcon: Kind['backdrop'] | null = null;
  private readonly down = new Set<HTMLElement>();
  private stage: 'off' | 'in' | 'out' = 'off';
  /** seconds in this stage */
  private t = 0;
  private clock = 0;
  private chosen: HTMLElement | null = null;
  private caseSig = '';
  private top = 0.5;
  private foot = -0.5;

  /** the pointer, in window px, and where it meets the cabinet's front */
  private px = 0;
  private py = 0;
  private moved = false;
  private hoverArmed = false;
  private readonly aimed = new THREE.Vector3();
  private readonly yaw = new Spring(YAW, 1.1, 0.9);
  private readonly pitch = new Spring(0, 1.1, 0.9);

  /** where the lamp points now, and its round when nobody leads it */
  private readonly beam = new THREE.Vector3(0.4, 0.4, 0);
  private readonly from = new THREE.Vector3();
  private stop = 0;
  private stay = 0;
  private level = 0;
  /** the brass lamp: the carriage runs on the rail, the head turns to what it lights */
  private readonly lamp = new THREE.Group();
  private readonly fork = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly bulb: Lens;
  private readonly ray: Beam;
  /** the sign (the logo), where it is on the page, and where it was last told the lamp is */
  private sign: HTMLElement | null = null;
  private signBox: DOMRect | null = null;
  private signLamp = '';
  /** how hard a plaque is being pressed, the hardest of them (the lamp flares with it) */
  private push = 0;
  private readonly run = new Spring(0.4, 1.5, 0.72);
  private readonly sway = new Spring(0, 2.1, 0.58);
  private readonly reach = new Spring(0, 1.8, 0.78);

  constructor(camera: THREE.PerspectiveCamera, scene: THREE.Scene, soft: boolean) {
    if (!camera.parent) scene.add(camera);
    this.group.name = 'TitlePlaques';
    this.group.visible = false;
    this.lights = new TitleLights(5, soft);
    const { shell, inner } = this.lights;
    this.finishes = {
      graphite: graphite.under(shell),
      brass: brass.under(shell),
      steel: steel.under(shell),
      blasted: blasted.under(shell),
      inner,
    };
    // what stands in the windows is made of the same, lit from inside
    const inside: Finishes = { ...this.finishes, graphite: graphite.under(inner), brass: brass.under(inner), steel: steel.under(inner) };
    const [red, blue, cpu, net, index] = this.lights.lamps as [THREE.PointLight, THREE.PointLight, THREE.PointLight, THREE.PointLight, THREE.PointLight];
    cpu.color.set('#DCE7FF');
    const models = [
      new DuelIcon(inside, [red, blue]),
      new CpuIcon(inside, cpu),
      new OnlineIcon(inside, net),
      new ArchiveIcon(inside, index),
      new ManualIcon(inside),
    ];
    const plates = this.plates = { brass: nameplate('brass', shell), dark: nameplate('dark', shell) };
    this.plaques = KINDS.map((kind, i) => this.plaque(kind, plates[kind.plate], models[i]!));
    this.group.add(this.shade.mesh, this.rack);
    this.bulb = lens('#FFE2B0', 3);
    this.bulb.material.lightsNode = shell;
    this.ray = beam('#FFCF92');
    this.buildLamp();
    this.rack.add(this.case, this.lamp, ...this.plaques.map((p) => p.hinge));
    // cut to a likely size, so the boot compiles every one of its materials (`unveil`): the page's layout comes later
    this.plaques.forEach((p, i) => {
      const ratio = i ? 0.184 : 0.218;
      this.cut(p, ratio, { x: -0.338, y: 0, w: 0.3, h: ratio - 0.02 });
    });
    this.fitCase = this.prepareCase();
    this.fitCase(1, 0);
    this.handheld.name = 'TitleMiniatures';
    this.handheld.visible = false;
    camera.add(this.group, this.handheld);
    window.addEventListener('resize', this.invalidateLayout, { passive: true });
    document.fonts?.addEventListener('loadingdone', this.invalidateLayout);
    window.addEventListener(
      'pointermove',
      (e) => {
        this.px = e.clientX;
        this.py = e.clientY;
        this.moved = e.pointerType !== 'touch';
        this.hoverArmed = this.moved && e.buttons === 0;
      },
      { passive: true },
    );
    document.documentElement.addEventListener('pointerleave', () => (this.moved = false));
  }

  private plaque(kind: Kind, plate: THREE.Material, model: Model): Plaque {
    const { shell, inner } = this.lights;
    const hinge = new THREE.Group();
    const body = new THREE.Group();
    const cut = new THREE.Group();
    const arm = new THREE.Group();
    hinge.add(arm, body.add(cut));
    body.add(model.group);
    const light = (hex: string, level: number): Lens => {
      const l = lens(hex, level);
      l.material.lightsNode = shell;
      return l;
    };
    const lining = niche(kind.backdrop, inner);
    const pocket = new THREE.Mesh(finish(new THREE.PlaneGeometry(1, 1)), lining.material);
    this.handheld.add(pocket);
    return {
      kind,
      hinge,
      body,
      cut,
      arm,
      plate,
      guide: light(kind.glow, 0.4),
      niche: lining,
      pocket,
      glass: pane(),
      model,
      original: model,
      tall: 0.2,
      wx: 0,
      ratio: 0.16,
      y: 0,
      el: null,
      print: null,
      pin: null,
      sig: '',
      left: 0,
      top: 0,
      home: new Spring(0, 1.5, 0.62),
      hot: new Spring(0, 2.7, 0.7),
      travel: 0,
      age: 0,
      press: new Spring(0, 5.2, 0.5),
      back: new Spring(0, 2.2, 0.85),
      tiltX: new Spring(0, 2.4, 0.6),
      tiltY: new Spring(0, 2.4, 0.6),
      awake: 0,
      held: false,
      shut: 0,
      opacity: -1,
      lit: -1,
    };
  }

  /* ── cutting ───────────────────────────────────────────────────────── */

  /** Cut a plaque: the housing with its window, the name plate and its pull, the light guide, the knuckles. */
  private cut(p: Plaque, ratio: number, win: Rect): void {
    const f = this.finishes;
    clear(p.cut);
    clear(p.arm);
    p.ratio = ratio;
    const parts = new Assembly();
    const mid = -RAIL / 2;
    const deep = win.h * 1.055;
    const plan = clipped(1 + 2 * RIM, ratio + 2 * RIM + RAIL, 0.02, 0.004);

    /* the housing: its walls and bevelled rim, a line of brass inside the rim, the sunk deck, the back */
    parts.add(loft(plan, [[0, -deep - 0.012, 0.25], [0, -0.03, 0.7], [0, -0.0052, 0.95], ...arc(-0.0038, -0.0038, 0.0038, 15, 75, 3), [-0.0066, 0, 1], [-0.0072, -0.0065, 0.3]]), f.graphite, 0, mid);
    parts.add(moulding(grow(plan, -0.0068), 0.0056, 0.0042), f.brass, 0, mid, -0.0028);
    parts.add(pierced(grow(plan, -0.0062), [{ x: win.x, y: win.y - mid, w: win.w, h: win.h, r: 0.006 }]), f.blasted, 0, mid, -0.0062);
    parts.add(finish(new THREE.PlaneGeometry(1 + 2 * RIM, ratio + 2 * RIM + RAIL)).rotateY(Math.PI), f.blasted, 0, mid, -deep - 0.012);

    /* the window: a brass frame, the lit box behind it, the glass */
    parts.add(moulding(rounded(win.w + 0.0125, win.h + 0.0125, 0.0115), 0.0078, 0.0088), f.brass, win.x, win.y, -0.0062);
    parts.add(loft(rounded(win.w, win.h, 0.006), [
      [0.001, -0.0055, 0.9], [0, -0.0062, 0.9], [0, -deep * 0.45, 0.6], [0, -deep, 0.3],
    ], { cap: true }), p.niche.material, win.x, win.y);
    p.niche.box.value.set(win.x * FINE, win.y * FINE, win.w * FINE, win.h * FINE);
    p.glass.half.value = win.h / 2;
    p.model.group.position.set(win.x, win.y, -0.004);
    p.tall = Math.min(win.h, win.w / 1.64);
    p.model.group.scale.setScalar(p.tall);
    p.wx = win.x;
    const plateX = win.x + win.w / 2 + 0.0165;

    /* the name plate on its joint, an engraved line around it */
    const pw = 0.5 - plateX;
    const px = (0.5 + plateX) / 2;
    const top = FACE_Z;
    const sheet = clipped(pw, ratio, [0.004, 0.0125, 0.0125, 0.004], 0.003);
    parts.add(loft(grow(sheet, 0.0016), [[0, -0.006, 0.4], [0, -0.0035, 0.5], [-0.004, -0.003, 0.4]], { cap: true }), f.blasted, px, 0);
    const line = 0.0095;
    parts.add(
      loft(sheet, [[0, -0.004, 0.3], [0, top - 0.0022, 0.9], ...arc(-0.0022, top - 0.0022, 0.0022, 15, 75, 3), [-line, top, 1], [-line - 0.0013, top - 0.0016, 0.2], [-line - 0.0026, top, 1], [-line - 0.014, top, 1]], { cap: true, crease: 24 }),
      p.plate,
      px,
      0,
    );

    /* A turned grip on tapered bosses. The ferrules stand proud of the grip and catch the edge light. */
    {
      const metal = p.kind.plate === 'brass' ? f.graphite : f.brass;
      const trim = p.kind.plate === 'brass' ? f.brass : f.graphite;
      const hx = 0.5 - 0.043;
      const high = Math.min(ratio * 0.62, 0.12);
      const mount = high * 0.36;
      const grip = [
        [0.0092, 0], [0.0098, mount - 0.007], [0.0114, mount - 0.005], [0.0114, mount + 0.006],
        [0.009, mount + 0.008], [0.009, mount + 0.012], [0.011, mount + 0.014], [0.011, mount + 0.018],
        [0.009, mount + 0.020], [0, mount + 0.021],
      ];
      const profile = [...grip.slice(1).reverse().map(([r, y]) => [r, -y]), ...grip];
      parts.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 16), metal, hx, 0, 0.04);
      for (const s of [-1, 1]) {
        const y = s * mount;
        parts.add(new THREE.CylinderGeometry(0.0104, 0.0104, 0.004, 16), trim, hx, s * (mount + 0.010), 0.04);
        parts.add(loft(disc(0.015), [[0, top - 0.0005, 0.2], [0, top + 0.002, 0.8], [-0.002, top + 0.004, 1], [-0.005, top + 0.004, 0.4], [-0.007, top + 0.001, 0.15]], { cap: true, segs: 4, brush: 'along' }), metal, hx, y);
        parts.add(new THREE.CylinderGeometry(0.006, 0.009, 0.033, 12).rotateX(Math.PI / 2), trim, hx, y, 0.022);
      }
    }

    /* the light guide in the rail */
    const gy = -ratio / 2 - RIM / 2 - RAIL / 2 + 0.0035;
    const rod = rounded(0.965, 0.0068, 0.0033);
    parts.add(loft(grow(rod, 0.0028), [[0.0008, -0.0062, 0.8], [-0.0004, -0.005, 1], [-0.0024, -0.0062, 0.2], [-0.0034, -0.0062, 0.1]], { cap: true }), f.blasted, 0, gy);
    const dome = arc(-0.0033, -0.0056, 0.0033, 0, 88, 6, 1, 0.9).map(([d, z], i): Section[number] => [d, z, 0.35 + (0.65 * i) / 6]);
    parts.add(loft(rod, [[0, -0.0062, 0.25], ...dome], { cap: true }), p.guide.material, 0, gy);
    // Two short clips retain the acrylic, just clear of the mitres on the rim.
    for (const s of [-1, 1]) {
      parts.add(loft(rounded(0.014, 0.011, 0.002), [[0, -0.006, 0.3], [0, -0.002, 0.8], [-0.002, 0, 1]], { cap: true, segs: 2 }), f.brass, s * 0.482, gy);
    }

    parts.into(p.cut, CASTS, FINE);

    /* the knuckles round the post, each on a leaf that reaches into the housing */
    const arm = new Assembly();
    const knuckle = [[0.0084, -0.013], [0.0112, -0.013], [0.0122, -0.0118], [0.0122, -0.0011], [0.0115, -0.0005], [0.0115, 0.0005], [0.0122, 0.0011], [0.0122, 0.0118], [0.0112, 0.013], [0.0084, 0.013]];
    for (const y of [ratio * 0.5 - 0.014, -ratio * 0.5 + 0.014]) {
      arm.add(finish(new THREE.LatheGeometry(knuckle.map(([x, z]) => new THREE.Vector2(x, z)), 24)), f.brass, 0, y, 0);
      arm.add(loft(rounded(0.026, 0.018, 0.002), [[0, -0.004, 0.5], [0, 0.0005, 0.9], [-0.001, 0.0015, 1]], { cap: true }), f.brass, 0.012, y, -0.006);
    }
    arm.into(p.arm, CASTS, FINE);
    p.hinge.position.set(POST.x, p.y, POST.z);
    {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.w, win.h), p.glass.material);
      glass.position.set(win.x, win.y, -0.0015);
      glass.renderOrder = 4;
      p.cut.add(glass);
    }
  }

  /** The case and the post, from the first plaque to the last. */
  private cutCase(target: THREE.Group, top: number, foot: number): void {
    const f = this.finishes;
    const high = top - foot;
    const wide = CASE.right - CASE.left;
    const x = (CASE.right + CASE.left) / 2;
    const y = (top + foot) / 2;
    const plan = clipped(wide, high, 0.026, 0.005);
    const parts = new Assembly();
    const { edge, floor, lip } = CASE;
    // A stepped rebate around the carcass separates the heavy front casting from the recessed back shell.
    parts.add(loft(plan, [
      [-0.008, floor - 0.02, 0.22], [-0.003, floor - 0.014, 0.52], [-0.003, lip - 0.053, 0.5],
      [-0.006, lip - 0.049, 0.14], [-0.006, lip - 0.042, 0.14], [0, lip - 0.038, 0.92],
      [0, lip - 0.005, 0.9], ...arc(-0.005, lip - 0.005, 0.005, 10, 80, 3),
      [-edge + 0.002, lip, 1], [-edge, lip - 0.002, 0.8], [-edge, lip - 0.06, 0.3], [-edge, floor, 0.08],
    ]), f.graphite, x, y);
    parts.add(moulding(grow(plan, -0.0055), 0.0052, 0.004), f.brass, x, y, lip - 0.0006);
    parts.add(loft(grow(plan, -edge + 0.001), [[0, floor, 0.16], [-0.05, floor, 0.4]], { cap: true }), f.blasted, x, y);
    // socket screws hold the rim down: three down each flank, two along the top and the foot
    const held: [number, number][] = [];
    for (const u of [CASE.left + edge * 0.56, CASE.right - edge * 0.56]) for (const k of [0.2, 0.5, 0.8]) held.push([u, foot + high * k]);
    for (const v of [top - edge * 0.56, foot + edge * 0.56]) for (const k of [0.3, 0.7]) held.push([CASE.left + wide * k, v]);
    parts.screws(held, 0.004, f.graphite, f.steel, lip);
    // the post, and a turned finial at each end, outside the case
    parts.add(finish(new THREE.CylinderGeometry(POST.r, POST.r, high + 0.02, 24)), f.steel, POST.x, y, POST.z);
    const turned = [[0, 0], [0.0125, 0], [0.0132, 0.0012], [0.0132, 0.0078], [0.0122, 0.009], [0.0092, 0.0096], [0.0092, 0.0116], [0.011, 0.0134], [0.0114, 0.017], [0.0098, 0.0206], [0.0058, 0.0228], [0, 0.0234]];
    const finial = (): THREE.BufferGeometry => finish(new THREE.LatheGeometry(turned.map(([u, v]) => new THREE.Vector2(u, v)), 28));
    parts.add(finial(), f.brass, POST.x, top + 0.004, POST.z);
    parts.add(finial().rotateX(Math.PI), f.brass, POST.x, foot - 0.004, POST.z);
    for (const v of [top, foot]) parts.add(loft(rounded(0.034, 0.02, 0.004), [[0, lip - 0.01, 0.6], [0, 0.006, 1], [-0.0015, 0.0075, 1]], { cap: true }), f.graphite, POST.x, v - Math.sign(v - y) * 0.006, 0);
    // Mount the rail on the back shell, with its brackets above and below the moving drawers.
    const root = CASE.right - 0.027;
    const span = TRACK.x + 0.01 - root;
    parts.add(finish(new THREE.CylinderGeometry(TRACK.r, TRACK.r, high, 20)), f.steel, TRACK.x, y, TRACK.z);
    for (const s of [-1, 1]) {
      const v = y + s * (high / 2 - 0.013);
      parts.add(loft(clipped(span, 0.022, 0.006, 0.002), [[0, -0.01, 0.4], [0, 0.021, 0.7], [-0.003, 0.024, 1]], { cap: true, segs: 2 }), f.graphite, root + span / 2, v, TRACK.z);
      parts.add(new THREE.CylinderGeometry(0.012, 0.012, 0.031, 18), f.brass, TRACK.x, v, TRACK.z);
      parts.screws([[TRACK.x, v]], 0.006, f.brass, f.steel, TRACK.z + 0.024);
    }
    parts.into(target, CASTS, FINE);
  }

  /**
   * The lens moves during the title reveal. The height of the case follows it,
   * sometimes on every frame. All moving vertices slide along Y only. Two cuts
   * give their exact travel per unit height, including the screws and the shadow
   * silhouette. Keep the original buffers, bevels, normals and material bindings.
   */
  private prepareCase(): (high: number, centre: number) => void {
    this.cutCase(this.case, 0.5, -0.5);
    const tall = new THREE.Group();
    this.cutCase(tall, 1, -1);
    const parts = this.case.children.map((o, i) => {
      const mesh = o as THREE.Mesh;
      const position = mesh.geometry.getAttribute('position');
      const other = (tall.children[i] as THREE.Mesh).geometry.getAttribute('position');
      const origin = new Float32Array(position.count);
      const travel = new Float32Array(position.count);
      for (let j = 0; j < position.count; j++) {
        origin[j] = position.getY(j);
        travel[j] = other.getY(j) - origin[j]!;
      }
      return { mesh, position, origin, travel };
    });
    clear(tall);
    const width = CASE.right - CASE.left;
    const x = (CASE.right + CASE.left) / 2;
    return (high, centre) => {
      for (const { mesh, position, origin, travel } of parts) {
        const shift = centre / mesh.scale.y;
        for (let i = 0; i < position.count; i++) position.setY(i, origin[i]! + travel[i]! * (high - 1) + shift);
        position.needsUpdate = true;
        mesh.geometry.boundingSphere = null;
        mesh.geometry.boundingBox = null;
      }
      this.shade.size(width, high, x, centre);
    };
  }

  /** The lamp: a brass carriage on the rail, a jointed arm, a spun shade with its lens. Its origin is on the rail. */
  private buildLamp(): void {
    const { around } = this.lights;
    const f = { brass: brass.under(around), steel: steel.under(around), graphite: graphite.under(around) };
    const body = new Assembly();
    const rod = (end: THREE.Vector3, radius: number): THREE.BufferGeometry => {
      const length = end.length();
      const g = new THREE.CylinderGeometry(radius, radius, length, 12).translate(0, length / 2, 0);
      return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().normalize()));
    };
    // Two links terminate at a socket pivot. The slide itself stays square to the rail.
    body.add(new THREE.CylinderGeometry(0.015, 0.015, 0.049, 20), f.graphite);
    for (const s of [-1, 1]) {
      body.add(new THREE.CylinderGeometry(TRACK.sleeve, TRACK.sleeve, 0.008, 20), f.brass, 0, s * 0.019);
      body.add(rod(ELBOW, 0.0042), f.brass, 0, s * 0.009);
    }
    const { x, y, z } = ELBOW;
    body.add(new THREE.CylinderGeometry(0.018, 0.018, 0.026, 24).rotateX(Math.PI / 2), f.graphite, x, y, z);
    body.screws([[x, y]], 0.0118, f.brass, f.graphite, z + 0.013);
    body.into(this.lamp, false, FINE);

    // All the steel moves as one piece, keeping the arm at three draws including the fixed carriage.
    const fork = new Assembly();
    for (const s of [-1, 1]) fork.add(rod(WRIST, 0.0047), f.steel, s * 0.009);
    fork.add(new THREE.SphereGeometry(0.0175, 20, 12), f.steel, WRIST.x, WRIST.y, WRIST.z);
    fork.into(this.fork, false, FINE);
    this.fork.position.copy(ELBOW);
    this.lamp.add(this.fork);

    /* A flared shade with a rolled edge, an insulating socket and a convex opal diffuser, mouth towards +z. */
    const spun = (p: number[][]): THREE.BufferGeometry => new THREE.LatheGeometry(p.map(([r, z]) => new THREE.Vector2(r, z)), 32).rotateX(Math.PI / 2);
    const shade = new Assembly();
    shade.add(spun([
      [0, -0.043], [0.009, -0.043], [0.011, -0.041], [0.011, -0.034], [0.016, -0.033], [0.018, -0.03],
      [0.018, -0.004], [0.021, 0], [0.024, 0.003], [0.026, 0.009], [0.028, 0.024], [0.033, 0.038],
      [0.041, 0.049], [0.044, 0.051], [0.0445, 0.054], [0.043, 0.056], [0.040, 0.056], [0.038, 0.053], [0.032, 0.042],
    ]), f.brass);
    shade.add(spun([[0.017, -0.028], [0.020, -0.026], [0.020, -0.007], [0.017, -0.005]]), f.graphite);
    for (const z of [-0.024, -0.011, 0.009]) shade.add(new THREE.TorusGeometry(z > 0 ? 0.026 : 0.020, 0.002, 6, 28), f.brass, 0, 0, z);
    shade.add(new THREE.TorusGeometry(0.034, 0.0018, 6, 32), f.graphite, 0, 0, 0.04);
    shade.add(loft(disc(0.037), [[0, 0.045, 0.25], [-0.001, 0.054, 0.52], [-0.007, 0.061, 0.86], [-0.02, 0.065, 1]], { cap: true, segs: 7 }), this.bulb.material);
    shade.into(this.head, false, FINE);
    // the light in the dust
    const cone = new THREE.CylinderGeometry(0.2, 0.034, 0.62, 40, 1, true);
    cone.rotateX(Math.PI / 2).translate(0, 0, 0.366);
    const at = cone.getAttribute('uv');
    for (let i = 0; i < at.count; i++) at.setY(i, 1 - at.getY(i));
    const ray = new THREE.Mesh(cone, this.ray.material);
    ray.renderOrder = 5;
    const halo = new THREE.Sprite(this.ray.halo);
    halo.position.z = 0.067;
    halo.scale.setScalar(0.165);
    halo.renderOrder = 5;
    this.head.add(ray, halo);
    this.head.position.copy(ELBOW).add(WRIST);
    this.lamp.add(this.head);
    this.lamp.position.set(TRACK.x, 0, TRACK.z);
  }

  /* ── the page ──────────────────────────────────────────────────────── */

  private watch(el: HTMLElement): void {
    if (this.watched.has(el)) return;
    this.watched.add(el);
    this.resize?.observe(el);
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.moved = false;
      this.hoverArmed = false;
      this.down.add(el);
    });
    el.addEventListener('click', () => {
      // Dismissing a dialog can uncover this same button under a stationary mouse.
      this.hoverArmed = false;
      this.chosen = el;
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) el.addEventListener(ev, () => this.down.delete(el));
  }

  /** Camera-space point at `DEPTH` for a window position. */
  private at(camera: THREE.PerspectiveCamera, px: number, py: number, out: THREE.Vector3): THREE.Vector3 {
    out.set((px / window.innerWidth) * 2 - 1, 1 - (py / window.innerHeight) * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse);
    return out.multiplyScalar(-DEPTH / out.z);
  }

  /** Cut to the real button sizes while the menu is painted behind the curtain.
   * Otherwise the first layout discards the meshes just warmed by compileAsync. */
  prime(buttons: readonly HTMLElement[]): void {
    this.measure(buttons);
    this.invalidateLayout();
  }

  /** Read the page in one batch. The prints move every frame, but the buttons behind them stay put. */
  private measure(buttons: readonly HTMLElement[]): (DOMRect | null)[] | null {
    const reads = this.plaques.map((p, i) => {
      const el = buttons[i];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 4 || h < 4) return null;
      const print = el.querySelector<HTMLElement>('[data-print]') ?? el;
      const sig = `${w}×${h}`;
      if (p.sig === sig && p.el === el) return { el, print, r, w, h, sig, win: null };
      const spot = print.querySelector<HTMLElement>('[data-miniature]');
      if (!spot || !spot.offsetWidth || !spot.offsetHeight) return null;
      const win = {
        x: (spot.offsetLeft + spot.offsetWidth / 2) / w - 0.5,
        y: (h / 2 - spot.offsetTop - spot.offsetHeight / 2) / w,
        w: spot.offsetWidth / w, h: spot.offsetHeight / w,
      };
      return { el, print, r, w, h, sig, win };
    });
    if (!this.sign) {
      const title = buttons[0]?.closest('.va-title');
      this.sign = title?.querySelector<HTMLElement>('.va-title__logo') ?? null;
      if (title) this.resize?.observe(title);
      if (this.sign?.parentElement) this.resize?.observe(this.sign.parentElement);
    }
    this.signBox = this.sign?.getBoundingClientRect() ?? null;
    if (!reads[0] || !reads[reads.length - 1]) return null;
    // Transforms do not notify ResizeObserver. Follow the animated brand and any phone entrance
    // still in flight on rotation until their boxes have reached their final positions.
    const moving = this.sign?.parentElement?.getAnimations?.().length || buttons.some((b) => b.getAnimations?.().length);

    reads.forEach((r, i) => {
      const p = this.plaques[i]!;
      if (!r) {
        p.el = null;
        return;
      }
      p.left = r.r.left;
      p.top = r.r.top;
      if (r.win) {
        this.cut(p, r.h / r.w, r.win);
        p.el = r.el;
        p.print = r.print;
        p.sig = r.sig;
        p.opacity = p.lit = -1;
        p.pin = new Pin(r.print, p.body, 1, r.h / r.w, r.w, r.h, 'xy', FACE_Z + 0.0002);
        this.watch(r.el);
      }
    });
    const boxes = reads.map((r) => r?.r ?? null);
    if (!moving && this.resize) this.boxes = boxes;
    return boxes;
  }

  /** Reproject even with a stationary page when the lens or its shift changes. */
  private layout(camera: THREE.PerspectiveCamera, buttons: readonly HTMLElement[]): boolean {
    if (this.boxes && this.layoutProjection.equals(camera.projectionMatrixInverse)) return true;
    const boxes = this.boxes ?? this.measure(buttons);
    if (!boxes) return false;
    this.layoutProjection.copy(camera.projectionMatrixInverse);
    const first = boxes[0]!;
    const last = boxes[boxes.length - 1]!;
    const left = this.at(camera, first.left, (first.top + last.bottom) / 2, this.a);
    const right = this.at(camera, first.right, first.top, this.b);
    const s = (right.x - left.x) / (Math.cos(YAW) - (right.x * Math.sin(YAW)) / DEPTH);
    this.rack.position.set(left.x, left.y, -DEPTH);
    this.rack.scale.setScalar(s);
    for (let i = 0; i < boxes.length; i++) {
      const r = boxes[i];
      if (!r) continue;
      const p = this.plaques[i]!;
      p.y = (this.at(camera, first.left, r.top + r.height / 2, this.b).y - left.y) / s;
      p.hinge.position.set(POST.x, p.y, POST.z);
    }
    this.top = this.plaques[0]!.y + this.plaques[0]!.ratio / 2 + RIM + 0.02;
    const end = this.plaques[this.plaques.length - 1]!;
    this.foot = end.y - end.ratio / 2 - RIM - RAIL - 0.02;
    const sig = `${this.top.toFixed(4)}:${this.foot.toFixed(4)}`;
    if (sig !== this.caseSig) {
      this.caseSig = sig;
      this.fitCase(this.top - this.foot, (this.top + this.foot) / 2);
    }
    return true;
  }

  /* ── every frame ───────────────────────────────────────────────────── */

  /** Reuse the same five models and their lights when rotating between layouts. */
  private setCompact(compact: boolean): void {
    this.compact = compact;
    this.stage = 'off';
    this.group.visible = false;
    this.lights.cabinet(!compact);
    this.invalidateLayout();
    for (const p of this.plaques) {
      p.pin?.release();
      p.print?.style.removeProperty('opacity');
      p.sig = '';
      p.hot.set(0);
      p.press.set(0);
      (compact ? this.handheld : p.body).add(p.model.group);
      p.model.group.matrixAutoUpdate = !compact;
      if (compact) p.niche.box.value.set(0, 0, 1, 1);
    }
  }

  /** Mobile buttons have a clear opening where the flat seal normally sits. The
   * lining and the centre of the model lie on the same ray, at different depths. */
  private miniatures(camera: THREE.PerspectiveCamera, dt: number, buttons: readonly HTMLElement[], calm: boolean): void {
    const boxes = this.boxes ?? buttons.map((b) => {
      this.watch(b);
      return b.querySelector('[data-miniature]')?.getBoundingClientRect() ?? null;
    });
    if (!this.boxes && this.resize && !buttons.some((b) => b.getAnimations?.().length)) this.boxes = boxes;
    const unit = 2 * DEPTH / (window.innerHeight * camera.projectionMatrix.elements[5]);
    this.handheld.updateWorldMatrix(true, false);
    this.plaques.forEach((p, i) => {
      const box = boxes[i];
      const { group, lamps } = p.model;
      const wall = p.pocket;
      wall.visible = group.visible = !!box && box.width > 0 && box.height > 0;
      if (!box || !group.visible) return;
      const center = this.at(camera, box.left + box.width / 2, box.top + box.height / 2, this.a);
      const h = Math.min(box.height * 0.94, box.width / 1.72) * unit;
      const inset = 1 + h * 1.1 / DEPTH;
      wall.position.copy(center).multiplyScalar(inset);
      wall.scale.set((box.width + 3) * unit * inset, (box.height + 3) * unit * inset, 1);
      // Align the depth axis of each window with its own ray. At the bottom of a
      // tall phone the back cover would otherwise peek above the rim of the book.
      group.matrix.makeScale(h, h, h).setPosition(center);
      group.matrix.elements[8] = -center.x * h / DEPTH;
      group.matrix.elements[9] = -center.y * h / DEPTH;
      group.matrixWorldNeedsUpdate = true;
      const hot = p.hot.step(buttons[i] === this.selected ? 1 : 0, dt);
      if (this.hoverArmed && buttons[i] === this.selected && this.selected?.matches(':hover:enabled')) {
        this.hoveredIcon = p.kind.backdrop;
      }
      const press = p.press.step(this.down.has(buttons[i]!) ? 1 : 0, dt);
      p.niche.power.value = 1 + hot * 0.4;
      p.model.step({ dt: calm ? 0 : dt, awake: 0.62, hot: calm ? 0 : hot, press: calm ? 0 : press, look: null, pop: 0, age: 0 });
      group.updateWorldMatrix(false, false);
      this.lights.window(group, lamps, h, 1);
    });
  }

  /** Keep each hinge, moving glass, lamp, handle and printed face. Change only the exhibit behind the glass. */
  private async replaceMiniatures(buttons: readonly HTMLElement[]): Promise<void> {
    const version = ++this.iconVersion;
    const loaded = this.shelf ? await import('./RuleIcon') : null;
    if (version !== this.iconVersion) return;
    for (const [i, p] of this.plaques.entries()) {
      if (version !== this.iconVersion) return;
      const id = buttons[i]?.dataset.format;
      const rule = id && id !== 'classic' && id !== 'random' ? id as Format : undefined;
      if (p.miniature?.id === rule) continue;
      const model = loaded && rule ? new loaded.RuleIcon(rule, this.finishes.inner, p.original) : undefined;
      const old = p.model.group;
      const group = (model ?? p.original).group;
      group.matrixAutoUpdate = !this.compact;
      group.position.copy(old.position);
      group.scale.copy(old.scale);
      group.quaternion.copy(old.quaternion);
      old.parent?.add(group);
      old.removeFromParent();
      p.miniature?.dispose();
      p.miniature = model;
      p.model = model ?? p.original;
      // Stagger the machining across frames. Switching shelves cancels the pending work.
      if (model) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
  }

  /** Pose the cabinet over its buttons, light it, and pin the prints (for the camera given to `setView`). */
  frame(camera: THREE.PerspectiveCamera, dt: number, buttons: readonly HTMLElement[], on: boolean, compact: boolean): void {
    this.hoveredIcon = null;
    const shelf = on ? buttons[0]?.dataset.format ?? '' : '';
    if (this.shelf !== shelf) {
      this.shelf = shelf;
      void this.replaceMiniatures(buttons);
    }
    const calm = isCalm();
    if (compact !== this.compact) this.setCompact(compact);
    if (compact) {
      if (on && !this.handheld.visible) this.invalidateLayout();
      this.handheld.visible = on;
      if (on) this.miniatures(camera, dt, buttons, calm);
      return;
    }
    this.handheld.visible = false;
    this.clock += dt;
    this.t += dt;
    if (on && this.stage !== 'in') {
      this.invalidateLayout();
      this.stage = 'in';
      this.t = 0;
      this.chosen = null;
      this.down.clear();
      this.stop = 0;
      this.stay = -0.9;
      for (const p of this.plaques) {
        p.home.set(calm ? 1 : 0);
        p.hot.set(0);
        p.travel = p.age = 0;
        p.shut = 0;
      }
    } else if (!on && this.stage === 'in') {
      this.stage = 'out';
      this.t = 0;
      this.selected = null;
    }
    if (this.stage === 'out' && (calm || this.t > LEAVE + (this.chosen ? 0.12 : 0))) this.stage = 'off';
    this.group.visible = this.stage !== 'off';
    if (this.stage === 'off') return;
    const here = this.stage === 'in';
    if (here && !this.layout(camera, buttons)) {
      this.group.visible = false;
      return;
    }

    /* the cabinet: it comes down, and turns after the pointer */
    const nx = this.moved && !calm ? THREE.MathUtils.clamp((this.px / window.innerWidth) * 2 - 1, -1, 1) : 0;
    const ny = this.moved && !calm ? THREE.MathUtils.clamp((this.py / window.innerHeight) * 2 - 1, -1, 1) : 0;
    const drift = calm ? 0 : Math.sin(this.clock * 0.37) * 0.008;
    this.rack.rotation.set(this.pitch.step(ny * SWAY[1], dt), this.yaw.step(YAW + nx * SWAY[0] + drift, dt), 0);
    const drop = calm ? 1 : here ? 1 - (1 - THREE.MathUtils.clamp(this.t / 0.38, 0, 1)) ** 3 : 1 - THREE.MathUtils.smoothstep(this.t, 0.2, LEAVE + 0.1);
    this.case.position.y = (1 - drop) * 1.6;
    this.shade.set(this.rack, drop);
    this.rack.updateMatrix();
    this.inverse.copy(this.rack.matrix).invert();
    this.eye.set(0, 0, 0).applyMatrix4(this.inverse);
    // Keep the stroke on the left edge's sight line. On wide screens limit its
    // sideways travel. Up close, also keep the rim clear of the projected sleeve:
    // at a fraction k of the eye distance, the front spans (1 + RIM) / (1 - k).
    const { x, z } = this.eye;
    const limit = (SLEEVE_EDGE * z - x * TRACK.z) / (z - TRACK.z) - 0.022;
    const kMax = Math.min(SIDE_TRAVEL / Math.max(x, 0.01), 1 - (1 + RIM) / limit);
    this.drawerReach = THREE.MathUtils.clamp(kMax * z, 0, REACH);

    const chosen = shelf ? buttons.findIndex(b => b.getAttribute('aria-pressed') === 'true') : -1;
    const brassIndex = Math.max(0, chosen);
    for (let i = 0; i < this.plaques.length; ++i) {
      const p = this.plaques[i]!;
      const finish = i === brassIndex ? this.plates.brass : this.plates.dark;
      if (p.plate === finish) continue;
      for (const part of p.cut.children) if (part instanceof THREE.Mesh && part.material === p.plate) part.material = finish;
      p.plate = finish;
    }
    const active = here && this.selected ? buttons.indexOf(this.selected) : chosen;
    this.lead(camera, active, dt, calm, here);
    this.poseLamp(dt, calm, drop);
    this.plaques.forEach((p, i) => this.pose(p, i, active, dt, calm));
    this.push = this.plaques.reduce((most, p) => Math.max(most, p.press.x), 0);
    // The projected prints and window lights need only these transforms. The renderer visits
    // the whole cabinet next, including the moving parts inside each miniature.
    this.rack.updateWorldMatrix(true, false);
    for (const p of this.plaques) {
      p.hinge.updateWorldMatrix(false, false);
      if (p.pin && p.el) p.pin.place(p.left, p.top);
      else p.body.updateWorldMatrix(false, false);
      p.model.group.updateWorldMatrix(false, false);
    }
    this.shine(here);
    if (here) this.lightSign(camera);
  }

  /** The lamp: on the pointer when it is about the cabinet, otherwise on its round. */
  private lead(camera: THREE.PerspectiveCamera, active: number, dt: number, calm: boolean, here: boolean): void {
    let led = false;
    if (this.moved) {
      // where the line of sight through the pointer meets the cabinet's front
      const far = this.at(camera, this.px, this.py, this.a).applyMatrix4(this.inverse);
      const k = -this.eye.z / (far.z - this.eye.z);
      this.aimed.copy(this.eye).lerp(far, k);
      const target = this.plaques[active];
      led = this.aimed.x > -0.12 && this.aimed.x < 1.12 && this.aimed.y < this.top + 0.03 && this.aimed.y > this.foot - 0.03
        && (!target || Math.abs(this.aimed.y - target.y) < target.ratio * 0.6);
    }
    const to = this.b;
    let rate = 3;
    if (here && this.t < 0.75 && !calm) {
      // on the heels of the plaques as they shut
      const i = Math.min(this.plaques.length - 1, Math.floor(this.t / STEP));
      to.set(0.5, this.plaques[i]!.y, 0);
      rate = 7;
    } else if (led || active >= 0) {
      if (led) to.set(THREE.MathUtils.clamp(this.aimed.x, 0.12, 0.92), this.aimed.y, 0);
      else to.set(0.45, this.plaques[active]!.y, 0);
      rate = 9;
      if (active >= 0) {
        to.y = THREE.MathUtils.lerp(to.y, this.plaques[active]!.y, 0.6);
        // it takes up its round from here
        this.stop = active;
        this.stay = 0;
      }
    } else {
      if (!calm) this.stay += dt;
      if (this.stay > DWELL[this.stop]!) {
        this.stay = 0;
        this.stop = (this.stop + 1) % this.plaques.length;
      }
      const k = THREE.MathUtils.smoothstep(this.stay / DWELL[this.stop]!, 0.1, 1);
      to.set(calm ? 0.5 : 0.4 + 0.32 * k, this.plaques[this.stop]!.y, 0);
    }
    this.beam.lerp(to, calm ? 1 : 1 - Math.exp(-rate * dt));
    this.level = here ? THREE.MathUtils.smoothstep(this.t, 0.05, 0.5) : 1 - THREE.MathUtils.smoothstep(this.t, 0.15, LEAVE);
  }

  /** The carriage follows the pool. The fork leans over the print and trails the carriage as it changes speed. */
  private poseLamp(dt: number, calm: boolean, drop: number): void {
    const { lamp, fork, head, beam: to } = this;
    const lo = this.foot + 0.081;
    const hi = this.top - 0.081;
    const y = THREE.MathUtils.clamp(to.y + 0.029, lo, hi);
    if (calm) {
      this.run.set(y);
      this.sway.set(0);
      this.reach.set(0);
    } else {
      this.run.step(y, dt);
      this.sway.step(THREE.MathUtils.clamp(this.run.v * 0.24, -0.2, 0.2) + 0.06 * this.push, dt);
      this.reach.step((0.5 - to.x) * 0.62, dt);
    }
    lamp.position.y = THREE.MathUtils.clamp(this.run.x, lo, hi) + (1 - drop) * 1.6;
    fork.rotation.set(this.sway.x, 0, this.reach.x, 'ZXY');
    // Both the beam and its shadow camera follow the physical end of the fork.
    head.position.copy(WRIST).applyQuaternion(fork.quaternion).add(ELBOW);
    this.from.copy(to).sub(lamp.position).sub(head.position);
    head.rotation.set(-Math.atan2(this.from.y, Math.hypot(this.from.x, this.from.z)), Math.atan2(this.from.x, this.from.z), 0, 'YXZ');
    const on = this.level * (calm ? 1 : flicker(this.t - 0.1));
    // a plaque pressed home: the lamp flares
    this.bulb.intensity.value = 0.1 + 4.6 * on * (1 + 0.7 * this.push);
    this.ray.level.value = 0.3 * on * (1 + 0.9 * this.push);
  }

  /** The sign above the cabinet is print, not a part: it is told where the lamp is, and takes its light from there. */
  private lightSign(camera: THREE.PerspectiveCamera): void {
    const { sign: el, signBox: r } = this;
    if (!el || !r) return;
    this.head.getWorldPosition(this.a).project(camera);
    const x = Math.round((((this.a.x + 1) / 2) * window.innerWidth - r.left) / 6) * 6;
    const y = Math.round((((1 - this.a.y) / 2) * window.innerHeight - r.top) / 6) * 6;
    const at = `${x}px ${y}px`;
    if (at === this.signLamp) return;
    this.signLamp = at;
    el.style.setProperty('--lamp', at);
  }

  private pose(p: Plaque, i: number, active: number, dt: number, calm: boolean): void {
    const here = this.stage === 'in';
    const { hinge, body } = p;

    /* shut and open */
    let home: number;
    if (calm) home = here ? 1 : 0;
    else if (here) {
      home = this.t < 0.12 + i * STEP ? 0 : p.home.step(1, dt);
      // it meets the case, and knocks back a little
      if (home > 1) home = 2 - home;
    } else {
      const late = p.el === this.chosen ? 0.17 : i * 0.022;
      const k = THREE.MathUtils.clamp((this.t - late) / (LEAVE - 0.08), 0, 1);
      home = 1 - k * k * k;
      p.home.set(home);
    }
    hinge.visible = !!p.el && home > 0.02;
    p.shut = home > 0.93 ? p.shut + dt : 0;

    /* the light on it, the pointer on it */
    const hot = here && active === i;
    const chosen = !here && p.el === this.chosen;
    const h = p.hot.step(hot || chosen ? 1 : 0, dt);
    const held = !!(here && p.el && this.down.has(p.el));
    if (held && !p.held && !calm) {
      // it goes home with a knock: the plaques next to it are shaken on the post
      for (const [q, way] of [
        [this.plaques[i - 1], 1],
        [this.plaques[i + 1], -1],
      ] as const) {
        if (!q) continue;
        q.back.v += 7;
        q.tiltX.v += way * 0.9;
      }
    }
    p.held = held;
    const press = p.press.step(held ? 1 : 0, dt);
    const back = p.back.step(here && active >= 0 && !hot ? 1 : 0, dt);
    const off = (this.beam.y - p.y) / (p.ratio * 0.5 + 0.035);
    p.awake = Math.exp(-(off ** 4)) * (active >= 0 && !hot ? 0.35 : 1) * this.level;
    let u = 0;
    let v = 0;
    if (hot && this.moved) {
      u = THREE.MathUtils.clamp(this.aimed.x * 2 - 1, -1, 1);
      v = THREE.MathUtils.clamp((this.aimed.y - p.y) / (p.ratio / 2), -1, 1);
    }
    const tx = p.tiltX.step(-v * 0.075, dt);
    const ty = p.tiltY.step(u * 0.06, dt);

    /* the pose: the hinge turns about the post, the plaque slides out along the line of sight to its left end */
    hinge.rotation.y = calm ? 0 : -(1 - home) * OPEN;
    const d = calm ? 0 : this.drawerReach * (h - PUSH * press) + 0.016 * p.awake * (1 - h) - 0.014 * back;
    const k = d / (this.eye.z || 1);
    body.position.set(0.5 - POST.x + this.eye.x * k, (this.eye.y - p.y) * k, -POST.z + d);
    body.rotation.set(calm ? 0 : tx * h, calm ? 0 : ty * h, 0);

    /* its own lamps */
    const up = Math.max(p.awake, h, 0);
    p.guide.intensity.value = (0.16 + 0.9 * p.awake + 4.4 * Math.max(0, h) + 3.4 * Math.max(0, press)) * THREE.MathUtils.clamp(home * 1.4, 0, 1);
    const strike = calm ? 1 : flicker(p.shut - 0.04 * i);
    p.niche.power.value = (0.65 + 0.68 * up) * strike;
    p.glass.slide.value = (this.yaw.x - YAW) * 16 + ty * 14 + (calm ? 0 : 0.25 * Math.sin(this.clock * 0.31 + i));
    p.glass.level.value = 0.23 + 0.32 * up;
    const hover = hot && this.moved && home > 0.93 && p.el?.matches(':hover') === true;
    const pop = this.emerge(p, hover, calm ? 0 : dt);
    if (hover && this.hoverArmed && !held && p.el?.matches(':enabled')) {
      this.hoveredIcon = p.kind.backdrop;
    }
    const look = this.moved && !calm ? this.look.set((this.aimed.x - 0.5 - p.wx) / p.tall, (this.aimed.y - p.y) / p.tall) : null;
    p.model.step({ dt: calm ? 0 : dt, awake: p.awake * strike, hot: calm ? 0 : Math.max(0, h), press: calm ? 0 : Math.max(0, press), look, pop, age: p.age });
    p.model.group.visible = home > 0.3;

    /* the print: up once the plaque is nearly shut, gone before it opens; it takes the light of its plate */
    if (!p.print) return;
    const ink = here ? THREE.MathUtils.smoothstep(home, 0.55, 0.9) : THREE.MathUtils.clamp(1 - this.t / 0.07, 0, 1);
    const o = Math.round(ink * 50) / 50;
    if (o !== p.opacity) {
      p.opacity = o;
      p.print.style.opacity = o >= 1 ? '' : String(o);
    }
    const lit = Math.round(up * 20) / 20;
    if (lit !== p.lit) {
      p.lit = lit;
      p.print.style.setProperty('--lit', String(lit));
    }
  }

  /** Move the model itself out through the window. Reversing mid-flight follows
   * the same path, including when the pointer crosses several rows at once. */
  private emerge(p: Plaque, hover: boolean, dt: number): number {
    const { tall, wx, kind, model: { group } } = p;
    p.travel = dt ? THREE.MathUtils.clamp(p.travel + (hover ? dt / kind.duration : -dt / 0.19), 0, 1) : 0;
    p.age = p.travel ? p.age + dt : 0;
    const pop = THREE.MathUtils.smoothstep(p.travel, 0, 1);
    const depth = kind.backdrop === 'manual' ? 0.56 : 0.34;
    const offset = depth * tall / this.eye.z;
    const x = wx - (this.eye.x - 0.5 - wx) * offset;
    const y = (p.y - this.eye.y) * offset;
    if (!pop) {
      group.position.set(x, y, -0.004);
      group.scale.setScalar(tall);
      group.rotation.set(0, 0, 0);
      return 0;
    }

    // Sight line in the tilted key's space. Rise first, then open out once
    // clear of the rim. Bias slightly left so even the widest pose clears the type.
    const eye = this.a.copy(this.eye).sub(p.hinge.position).applyQuaternion(this.turn.copy(p.hinge.quaternion).invert())
      .sub(p.body.position).applyQuaternion(this.turn.copy(p.body.quaternion).invert());
    const open = THREE.MathUtils.smoothstep(p.travel, 0.27, 1);
    const lift = tall * (1.14 + 0.21 * Math.sin(pop * Math.PI) + 0.043 * Math.sin(3.6 * p.age));
    const z = THREE.MathUtils.lerp(-0.004 - depth * tall, lift, pop);
    // At very wide fields of view the lens stretches the left edge. Keep a
    // gap to the first letter even when the pointer tips the key towards us.
    const yaw = Math.atan2(eye.x - wx, eye.z);
    const fit = Math.min(1, Math.cos(yaw) / 0.96);
    const zoom = 1 + (kind.zoom * fit - 1) * open + 0.055 * Math.sin(open * Math.PI);
    const scale = tall * zoom * (1 - pop * z / eye.z);
    const cx = wx - 0.155 * tall * open;
    const cy = tall * (0.088 * open + 0.028 * pop * Math.sin(3.6 * p.age));
    const aimX = cx + (eye.x - cx) * z / eye.z;
    const aimY = cy + (eye.y - cy) * z / eye.z;
    group.rotation.set(-0.72 * pop * Math.atan2(eye.y, eye.z), 0.74 * pop * yaw, 0);
    group.scale.setScalar(scale);
    // Place the pivot inside the object, rather than at its frontmost vertex.
    group.position.set(0, 0, depth * scale).applyQuaternion(group.quaternion);
    group.position.x += THREE.MathUtils.lerp(x, aimX, Math.min(1, pop * 3));
    group.position.y += THREE.MathUtils.lerp(y, aimY, Math.min(1, pop * 3));
    group.position.z += z;
    return pop;
  }

  /** Put every light where the pose has taken its owner. */
  private shine(here: boolean): void {
    const s = this.rack.scale.x;
    const { lights, rack, beam } = this;
    this.from.copy(this.lamp.position).add(this.head.position).sub(beam);
    this.from.z += LIFT;
    this.from.setLength(THROW).add(beam);
    lights.aim(rack, s, this.from, beam, this.level);
    let best: Plaque | null = null;
    let most = 0;
    for (const p of this.plaques) {
      lights.window(p.model.group, p.model.lamps, p.model.group.scale.x * s, Math.min(1, p.niche.power.value * 2) * (here ? 1 : this.level));
      const k = Math.max(p.hot.x, p.awake * 0.3);
      if (k > most) {
        most = k;
        best = p;
      }
    }
    if (best) this.a.set(0.5, best.y - best.ratio / 2 - 0.03, 0.03 + this.drawerReach * 0.6 * Math.max(0, best.hot.x));
    lights.glow(rack, s, this.a, most * this.level);
  }
}

/** A tube that is switched on: two false starts, then light. */
function flicker(t: number): number {
  if (t <= 0) return 0;
  if (t < 0.05) return 0.7;
  if (t < 0.11) return 0.08;
  if (t < 0.16) return 0.85;
  if (t < 0.22) return 0.25;
  return THREE.MathUtils.lerp(0.6, 1, THREE.MathUtils.smoothstep(t, 0.22, 0.6));
}

function clear(g: THREE.Group): void {
  for (const o of [...g.children]) {
    o.dispose();
    if (o instanceof THREE.Mesh) o.geometry.dispose();
    g.remove(o);
  }
}

/** how far the dark behind the cabinet reaches past it */
const SPREAD = 0.14;

/** The dark the cabinet keeps behind it, so it stands off the table whatever the camera is looking at. */
class Shade {
  readonly mesh: THREE.Mesh;
  private readonly k = uniform(1);
  private readonly half = uniform(new THREE.Vector2(1, 1));
  private readonly middle = new THREE.Vector3();
  private w = 1;
  private h = 1;

  constructor() {
    const m = new THREE.MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, fog: false });
    const soft = SPREAD * 1.5;
    const p = attribute('position', 'vec3') as unknown as THREE.Node<'vec3'>;
    const out = max(vec2(p.x, p.y).mul(2).abs().mul(this.half.add(SPREAD)).sub(this.half).add(soft - SPREAD), vec2(0, 0));
    m.opacityNode = smoothstep(0, soft, length(out)).oneMinus().mul(0.8).mul(this.k);
    m.name = 'title-shade';
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    this.mesh.renderOrder = -1;
  }

  size(w: number, h: number, x: number, y: number): void {
    this.w = w;
    this.h = h;
    this.half.value.set(w / 2, h / 2);
    this.middle.set(x + 0.025, y - 0.03, CASE.floor - 0.05);
  }

  /** Behind the cabinet `rack`, `k` dark. */
  set(rack: THREE.Object3D, k: number): void {
    this.k.value = k;
    this.mesh.visible = k > 0.01;
    this.mesh.rotation.copy(rack.rotation);
    this.mesh.position.copy(this.middle).multiply(rack.scale).applyEuler(rack.rotation).add(rack.position);
    this.mesh.scale.set((this.w + 2 * SPREAD) * rack.scale.x, (this.h + 2 * SPREAD) * rack.scale.x, 1);
  }
}
