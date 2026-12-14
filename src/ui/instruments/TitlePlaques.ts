import * as THREE from 'three/webgpu';
import { attribute, length, max, smoothstep, uniform, vec2 } from 'three/tsl';
import { isCalm } from '../hud/motion';
import { beam, blasted, brass, graphite, lens, nameplate, niche, pane, steel, type Beam, type Finishes, type Lens, type Niche, type Pane } from './finishes';
import { Pin, Spring } from './kit';
import { Assembly, arc, clipped, disc, finish, grow, loft, moulding, pierced, rounded, type Section } from './machining';
import { Duel, Eye, Flaps, Globe, Portraits, type Model } from './models';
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
const CASE = { left: POST.x - 0.018, right: 1 + RIM + 0.015, edge: 0.015, floor: -0.2, lip: -0.03 };
/** the finishes' grain is cut for parts measured in world units: these are machined this much bigger and shown smaller */
const FINE = 4;

/** one plaque after the other, and how long they take to open when the title leaves */
const STEP = 0.085;
const LEAVE = 0.42;
/** how far open a plaque is when it starts: swung out past the lens' left */
const OPEN = 1.72;
/** how far it slides out of the case under the pointer, how much of that a press takes back */
const REACH = 0.15;
const PUSH = 0.1;

/** the lamp's rail, on the cabinet's right flank, and its head on the end of the arm (from the rail) */
const TRACK = { x: CASE.right + 0.02, z: -0.075, r: 0.0062 };
const HEAD = new THREE.Vector3(0.118, 0.062, 0.36);
/** its light comes from further out along the same line, or the plates' near end would burn and their far end starve */
const THROW = 1.35;
/** and from a little more in front, or the pulls' shadows would run half way across the plates */
const LIFT = 0.2;
/** how long it stays on each plaque when nobody points at them, seconds */
const DWELL = [5.2, 4.2, 4.2, 4.6, 2.4] as const;

interface Kind {
  plate: 'brass' | 'dark';
  /** its light guide, and the strip in its window */
  glow: string;
  strip?: string;
}
/** the four ways in, then «Come si gioca» (the order of `TitleMenu.items`) */
const KINDS: readonly Kind[] = [
  { plate: 'brass', glow: '#FFC36B', strip: '#FFD9A8' },
  { plate: 'dark', glow: '#FFB45C', strip: '#A9C4FF' },
  { plate: 'dark', glow: '#FFB45C', strip: '#FFD29A' },
  { plate: 'dark', glow: '#FFB45C', strip: '#FFDDB0' },
  { plate: 'dark', glow: '#FFB45C' },
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a plaque is cut to: its height, its window, the round seals of its print (x, y from its middle). */
interface Cut {
  ratio: number;
  window: Rect | null;
  seals: { x: number; y: number; r: number }[];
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
  niche: Niche | null;
  glass: Pane | null;
  model: Model | null;
  seals: Lens[];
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
 * Five plaques hang on a steel post inside a graphite case. The four ways into the game have a window each, and in
 * it a working model under its own lamps (`models.ts`): two slabs that fight, the CPU's eye, a globe with two
 * players, cards that leaf through the portraits. Beside it a name plate the buttons' print is pinned to, with a
 * pull that stands off it; under it a light guide. The first is solid brass, the others dark lacquer.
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
  /** the cabinet: its origin is at the left edge of the plaques, half way up, its unit a plaque's width */
  private readonly rack = new THREE.Group();
  private readonly case = new THREE.Group();
  private readonly plaques: Plaque[];
  private readonly lights: TitleLights;
  private readonly finishes: Finishes;
  private readonly portraits = new Portraits();
  private readonly shade = new Shade();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly look = new THREE.Vector2();
  private readonly eye = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private readonly watched = new WeakSet<HTMLElement>();
  private readonly hover = new Set<HTMLElement>();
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
  private readonly sway = new Spring(0, 1.7, 0.28);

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
    const models: (Model | null)[] = [new Duel(inside, this.portraits, [red, blue]), new Eye(inside, cpu), new Globe(inside, net), new Flaps(inside, this.portraits, index), null];
    const plates = { brass: nameplate('brass', shell), dark: nameplate('dark', shell) };
    this.plaques = KINDS.map((kind, i) => this.plaque(kind, plates[kind.plate], models[i]!));
    this.group.add(this.shade.mesh, this.rack);
    this.bulb = lens('#FFE2B0', 3);
    this.bulb.material.lightsNode = shell;
    this.ray = beam('#FFCF92');
    this.buildLamp();
    this.rack.add(this.case, this.lamp, ...this.plaques.map((p) => p.hinge));
    // cut to a likely size, so the boot compiles every one of its materials (`unveil`): the page's layout comes later
    this.plaques.forEach((p, i) => {
      const ratio = i ? 0.16 : 0.23;
      this.cut(p, { ratio, window: p.model ? { x: -0.38, y: 0, w: 0.22, h: ratio - 0.03 } : null, seals: p.model ? [] : [-0.4, -0.1, 0.2].map((x) => ({ x, y: 0, r: 0.03 })) });
    });
    this.build();
    camera.add(this.group);
    window.addEventListener(
      'pointermove',
      (e) => {
        this.px = e.clientX;
        this.py = e.clientY;
        this.moved = e.pointerType !== 'touch';
      },
      { passive: true },
    );
    document.documentElement.addEventListener('pointerleave', () => (this.moved = false));
  }

  private plaque(kind: Kind, plate: THREE.Material, model: Model | null): Plaque {
    const { shell, inner } = this.lights;
    const hinge = new THREE.Group();
    const body = new THREE.Group();
    const cut = new THREE.Group();
    const arm = new THREE.Group();
    hinge.add(arm, body.add(cut));
    if (model) body.add(model.group);
    const light = (hex: string, level: number): Lens => {
      const l = lens(hex, level);
      l.material.lightsNode = shell;
      return l;
    };
    return {
      kind,
      hinge,
      body,
      cut,
      arm,
      plate,
      guide: light(kind.glow, 0.4),
      niche: kind.strip ? niche(kind.strip, inner) : null,
      glass: kind.strip ? pane() : null,
      model,
      seals: model ? [] : [0, 1, 2].map(() => light('#F4E6CC', 0.5)),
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
  private cut(p: Plaque, { ratio, window: win, seals }: Cut): void {
    const f = this.finishes;
    clear(p.cut);
    clear(p.arm);
    p.ratio = ratio;
    const parts = new Assembly();
    const mid = -RAIL / 2;
    const deep = win ? win.h * 0.74 : 0.05;
    const plan = clipped(1 + 2 * RIM, ratio + 2 * RIM + RAIL, 0.02, 0.004);

    /* the housing: its walls and bevelled rim, a line of brass inside the rim, the sunk deck, the back */
    parts.add(loft(plan, [[0, -deep - 0.012, 0.25], [0, -0.03, 0.7], [0, -0.0052, 0.95], ...arc(-0.0038, -0.0038, 0.0038, 15, 75, 3), [-0.0066, 0, 1], [-0.0072, -0.0065, 0.3]]), f.graphite, 0, mid);
    parts.add(moulding(grow(plan, -0.0068), 0.0056, 0.0042), f.brass, 0, mid, -0.0028);
    parts.add(pierced(grow(plan, -0.0062), win ? [{ x: win.x, y: win.y - mid, w: win.w, h: win.h, r: 0.006 }] : []), f.blasted, 0, mid, -0.0062);
    parts.add(finish(new THREE.PlaneGeometry(1 + 2 * RIM, ratio + 2 * RIM + RAIL)).rotateY(Math.PI), f.blasted, 0, mid, -deep - 0.012);

    /* the window: a brass frame, the lit box behind it, the glass */
    let plateX = -0.5;
    if (win && p.niche && p.glass && p.model) {
      parts.add(moulding(rounded(win.w + 0.0125, win.h + 0.0125, 0.0115), 0.0078, 0.0088), f.brass, win.x, win.y, -0.0062);
      parts.add(loft(rounded(win.w, win.h, 0.006), [[0.001, -0.0055, 0.9], [0, -0.0062, 0.9], [0, -deep * 0.45, 0.6], [0, -deep, 0.3]], { cap: true, capAo: 1 }), p.niche.material, win.x, win.y);
      p.niche.half.value = (win.h / 2) * FINE;
      p.niche.deep.value = deep * FINE;
      p.glass.half.value = win.h / 2;
      p.model.group.position.set(win.x, win.y, -0.004);
      p.model.group.scale.setScalar(win.h);
      p.tall = win.h;
      p.wx = win.x;
      plateX = win.x + win.w / 2 + 0.0165;
    }

    /* the name plate on its joint, an engraved line around it */
    const pw = 0.5 - plateX;
    const px = (0.5 + plateX) / 2;
    const top = FACE_Z;
    const sheet = clipped(pw, ratio, [win ? 0.004 : 0.0125, 0.0125, 0.0125, win ? 0.004 : 0.0125], 0.003);
    parts.add(loft(grow(sheet, 0.0016), [[0, -0.006, 0.4], [0, -0.0035, 0.5], [-0.004, -0.003, 0.4]], { cap: true }), f.blasted, px, 0);
    const line = 0.0095;
    parts.add(
      loft(sheet, [[0, -0.004, 0.3], [0, top - 0.0022, 0.9], ...arc(-0.0022, top - 0.0022, 0.0022, 15, 75, 3), [-line, top, 1], [-line - 0.0013, top - 0.0016, 0.2], [-line - 0.0026, top, 1], [-line - 0.014, top, 1]], { cap: true, crease: 24 }),
      p.plate,
      px,
      0,
    );

    /* the pull: a bar on two stand-offs */
    if (win) {
      const metal = p.kind.plate === 'brass' ? f.graphite : f.brass;
      const hx = 0.5 - 0.043;
      const high = Math.min(ratio * 0.62, 0.12);
      parts.add(finish(new THREE.CapsuleGeometry(0.0078, high, 6, 20)), metal, hx, 0, 0.04);
      for (const s of [-1, 1]) {
        const y = s * high * 0.34;
        parts.add(finish(new THREE.CylinderGeometry(0.005, 0.005, 0.036, 16).rotateX(Math.PI / 2)), metal, hx, y, 0.02);
        parts.add(loft(disc(0.0118), [[0, top - 0.0005, 0.5], [0, top + 0.0012, 0.9], [-0.0014, top + 0.0026, 1], [-0.0056, top + 0.0032, 0.4]], { cap: true, segs: 7, brush: 'along' }), metal, hx, y);
      }
    }

    /* the light guide in the rail */
    const gy = -ratio / 2 - RIM / 2 - RAIL / 2 + 0.0035;
    const rod = rounded(0.965, 0.0068, 0.0033);
    parts.add(loft(grow(rod, 0.0028), [[0.0008, -0.0062, 0.8], [-0.0004, -0.005, 1], [-0.0024, -0.0062, 0.2], [-0.0034, -0.0062, 0.1]], { cap: true }), f.blasted, 0, gy);
    const dome = arc(-0.0033, -0.0056, 0.0033, 0, 88, 6, 1, 0.9).map(([d, z], i): Section[number] => [d, z, 0.35 + (0.65 * i) / 6]);
    parts.add(loft(rod, [[0, -0.0062, 0.25], ...dome], { cap: true }), p.guide.material, 0, gy);

    /* the seals of a print that has them: back-lit buttons in a turned ring */
    seals.forEach((s, i) => {
      const l = p.seals[i];
      if (!l) return;
      parts.add(loft(disc(s.r), [[0, top - 0.001, 0.2], ...arc(-0.0024, top - 0.0006, 0.0024, 0, 85, 5, 0.8), [-s.r * 0.6, top + 0.0022, 1]], { cap: true, segs: 10 }), l.material, s.x, s.y);
      parts.add(loft(disc(s.r + 0.0012), [[0.0046, top, 0.6], ...arc(0.0023, top, 0.0023, 0, 180, 8, 1, 1.3), [0, top - 0.0002, 0.3]], { segs: 12, brush: 'along' }), f.brass, s.x, s.y);
    });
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
    if (win && p.glass) {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.w, win.h), p.glass.material);
      glass.position.set(win.x, win.y, -0.0015);
      glass.renderOrder = 4;
      p.cut.add(glass);
    }
  }

  /** The case and the post, from the first plaque to the last. */
  private build(): void {
    const f = this.finishes;
    clear(this.case);
    const high = this.top - this.foot;
    const wide = CASE.right - CASE.left;
    const x = (CASE.right + CASE.left) / 2;
    const y = (this.top + this.foot) / 2;
    const plan = clipped(wide, high, 0.026, 0.005);
    const parts = new Assembly();
    const { edge, floor, lip } = CASE;
    parts.add(loft(plan, [[0, floor - 0.02, 0.3], [0, lip - 0.005, 0.9], ...arc(-0.005, lip - 0.005, 0.005, 10, 80, 3), [-edge + 0.002, lip, 1], [-edge, lip - 0.002, 0.8], [-edge, lip - 0.06, 0.3], [-edge, floor, 0.08]]), f.graphite, x, y);
    parts.add(moulding(grow(plan, -0.0055), 0.0052, 0.004), f.brass, x, y, lip - 0.0006);
    parts.add(loft(grow(plan, -edge + 0.001), [[0, floor, 0.16], [-0.05, floor, 0.4]], { cap: true }), f.blasted, x, y);
    // socket screws hold the rim down: three down each flank, two along the top and the foot
    const held: [number, number][] = [];
    for (const u of [CASE.left + edge * 0.56, CASE.right - edge * 0.56]) for (const k of [0.2, 0.5, 0.8]) held.push([u, this.foot + high * k]);
    for (const v of [this.top - edge * 0.56, this.foot + edge * 0.56]) for (const k of [0.3, 0.7]) held.push([CASE.left + wide * k, v]);
    parts.screws(held, 0.004, f.graphite, f.steel, lip);
    // the post, and a turned finial at each end, outside the case
    parts.add(finish(new THREE.CylinderGeometry(POST.r, POST.r, high + 0.02, 24)), f.steel, POST.x, y, POST.z);
    const turned = [[0, 0], [0.0125, 0], [0.0132, 0.0012], [0.0132, 0.0078], [0.0122, 0.009], [0.0092, 0.0096], [0.0092, 0.0116], [0.011, 0.0134], [0.0114, 0.017], [0.0098, 0.0206], [0.0058, 0.0228], [0, 0.0234]];
    const finial = (): THREE.BufferGeometry => finish(new THREE.LatheGeometry(turned.map(([u, v]) => new THREE.Vector2(u, v)), 28));
    parts.add(finial(), f.brass, POST.x, this.top + 0.004, POST.z);
    parts.add(finial().rotateX(Math.PI), f.brass, POST.x, this.foot - 0.004, POST.z);
    for (const v of [this.top, this.foot]) parts.add(loft(rounded(0.034, 0.02, 0.004), [[0, lip - 0.01, 0.6], [0, 0.006, 1], [-0.0015, 0.0075, 1]], { cap: true }), f.graphite, POST.x, v - Math.sign(v - y) * 0.006, 0);
    // the lamp's rail, held at both ends off the right flank
    parts.add(finish(new THREE.CylinderGeometry(TRACK.r, TRACK.r, high - 0.05, 20)), f.steel, TRACK.x, y, TRACK.z);
    for (const v of [this.top - 0.04, this.foot + 0.04]) {
      parts.add(finish(new THREE.CylinderGeometry(0.0055, 0.0055, 0.03, 14).rotateZ(Math.PI / 2)), f.brass, TRACK.x - 0.013, v, TRACK.z);
      parts.add(finish(new THREE.SphereGeometry(0.0098, 18, 12)), f.brass, TRACK.x, v, TRACK.z);
    }
    parts.into(this.case, CASTS, FINE);
    this.shade.size(wide, high, x, y);
  }

  /** The lamp: a brass carriage on the rail, a jointed arm, a spun shade with its lens. Its origin is on the rail. */
  private buildLamp(): void {
    const { around } = this.lights;
    const f = { brass: brass.under(around), steel: steel.under(around), graphite: graphite.under(around) };
    const body = new Assembly();
    const joint = new THREE.Vector3(HEAD.x * 0.92, 0.004, HEAD.z * 0.46);
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry => {
      const d = b.clone().sub(a);
      const g = new THREE.CylinderGeometry(r, r, d.length(), 16);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      return finish(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
    };
    body.add(finish(new THREE.CylinderGeometry(0.0125, 0.0125, 0.044, 28)), f.brass);
    for (const s of [-1, 1]) body.add(finish(new THREE.CylinderGeometry(0.0145, 0.0145, 0.006, 28)), f.graphite, 0, s * 0.017, 0);
    body.add(rod(new THREE.Vector3(0, 0, 0), joint, 0.0052), f.steel);
    body.add(finish(new THREE.SphereGeometry(0.0115, 24, 16)), f.brass, joint.x, joint.y, joint.z);
    body.add(rod(joint, HEAD, 0.0052), f.steel);
    body.add(finish(new THREE.SphereGeometry(0.012, 24, 16)), f.brass, HEAD.x, HEAD.y, HEAD.z);
    body.into(this.lamp, false, FINE);

    /* the shade, its mouth towards +z */
    const spun = (p: number[][]): THREE.BufferGeometry => finish(new THREE.LatheGeometry(p.map(([r, z]) => new THREE.Vector2(r, z)), 40).rotateX(Math.PI / 2));
    const shade = new Assembly();
    shade.add(spun([[0, -0.03], [0.009, -0.03], [0.0125, -0.0265], [0.0135, -0.006], [0.0185, 0.004], [0.0275, 0.036], [0.0282, 0.042], [0.0268, 0.0435], [0.0252, 0.042], [0.0235, 0.03]]), f.brass);
    for (const z of [-0.022, -0.016, -0.01]) shade.add(finish(new THREE.TorusGeometry(0.0136, 0.0018, 8, 36)), f.graphite, 0, 0, z);
    // the bulb looks out of the shade's mouth: it is seen burning from the side too
    shade.add(finish(new THREE.SphereGeometry(0.0205, 32, 20)), this.bulb.material, 0, 0, 0.036);
    shade.into(this.head, false, FINE);
    // the light in the dust
    const cone = new THREE.CylinderGeometry(0.2, 0.022, 0.62, 48, 1, true);
    cone.rotateX(Math.PI / 2).translate(0, 0, 0.35);
    const at = cone.getAttribute('uv');
    for (let i = 0; i < at.count; i++) at.setY(i, 1 - at.getY(i));
    const ray = new THREE.Mesh(cone, this.ray.material);
    ray.renderOrder = 5;
    const halo = new THREE.Sprite(this.ray.halo);
    halo.position.z = 0.056;
    halo.scale.setScalar(0.15);
    halo.renderOrder = 5;
    this.head.add(ray, halo);
    this.head.position.copy(HEAD);
    this.lamp.add(this.head);
    this.lamp.position.set(TRACK.x, 0, TRACK.z);
  }

  /* ── the page ──────────────────────────────────────────────────────── */

  private watch(el: HTMLElement): void {
    if (this.watched.has(el)) return;
    this.watched.add(el);
    const on = (set: Set<HTMLElement>, add: boolean) => () => {
      if (add) set.add(el);
      else set.delete(el);
    };
    el.addEventListener('pointerenter', on(this.hover, true));
    el.addEventListener('pointerleave', on(this.hover, false));
    el.addEventListener('focus', on(this.hover, true));
    el.addEventListener('blur', on(this.hover, false));
    el.addEventListener('pointerdown', on(this.down, true));
    el.addEventListener('click', () => (this.chosen = el));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) el.addEventListener(ev, on(this.down, false));
  }

  /** Camera-space point at `DEPTH` for a window position. */
  private at(camera: THREE.PerspectiveCamera, px: number, py: number, out: THREE.Vector3): THREE.Vector3 {
    out.set((px / window.innerWidth) * 2 - 1, 1 - (py / window.innerHeight) * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse);
    return out.multiplyScalar(-DEPTH / out.z);
  }

  /** Stand the cabinet where its buttons are laid out (the page is read before anything is written). */
  private layout(camera: THREE.PerspectiveCamera, buttons: readonly HTMLElement[]): boolean {
    const reads = this.plaques.map((p, i) => {
      const el = buttons[i];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w < 4 || h < 4) return null;
      const print = el.querySelector<HTMLElement>('[data-print]') ?? el;
      const sig = `${w}×${h}`;
      // the window and the seals are measured again only when the button's box changes
      const spots =
        p.sig === sig && p.el === el
          ? null
          : [...print.querySelectorAll<HTMLElement>('.va-plaque-btn__seal, .va-title__stepseal')].map((s) => {
              let x = s.offsetWidth / 2;
              let y = s.offsetHeight / 2;
              for (let n: HTMLElement | null = s; n && n !== print; n = n.offsetParent as HTMLElement | null) {
                x += n.offsetLeft;
                y += n.offsetTop;
              }
              return { x: x / w - 0.5, y: (h / 2 - y) / w, w: s.offsetWidth / w, h: s.offsetHeight / w };
            });
      return { el, print, r, w, h, sig, spots };
    });
    this.sign ??= buttons[0]?.closest('.va-title')?.querySelector<HTMLElement>('.va-title__logo') ?? null;
    this.signBox = this.sign?.getBoundingClientRect() ?? null;
    const first = reads[0];
    const last = reads[reads.length - 1];
    if (!first || !last) return false;

    // the cabinet turns about the left edge of the plaques, and is as big as makes its far end meet the right one
    const left = this.at(camera, first.r.left, (first.r.top + last.r.bottom) / 2, this.a);
    const right = this.at(camera, first.r.right, first.r.top, this.b);
    const s = (right.x - left.x) / (Math.cos(YAW) - (right.x * Math.sin(YAW)) / DEPTH);
    this.rack.position.set(left.x, left.y, -DEPTH);
    this.rack.scale.setScalar(s);
    const unit = (py: number): number => (this.at(camera, first.r.left, py, this.b).y - left.y) / s;

    reads.forEach((r, i) => {
      const p = this.plaques[i]!;
      if (!r) {
        p.el = null;
        return;
      }
      p.left = r.r.left;
      p.top = r.r.top;
      p.y = unit(r.r.top + r.r.height / 2);
      if (r.spots) {
        const win = p.model ? (r.spots[0] ?? null) : null;
        this.cut(p, { ratio: r.h / r.w, window: win, seals: p.model ? [] : r.spots.map((q) => ({ x: q.x, y: q.y, r: q.w / 2 })) });
        p.el = r.el;
        p.print = r.print;
        p.sig = r.sig;
        p.opacity = p.lit = -1;
        p.pin = new Pin(r.print, p.body, 1, r.h / r.w, r.w, r.h, 'xy', FACE_Z + 0.0002);
        this.watch(r.el);
      }
      p.hinge.position.set(POST.x, p.y, POST.z);
    });
    this.top = this.plaques[0]!.y + this.plaques[0]!.ratio / 2 + RIM + 0.02;
    const end = this.plaques[this.plaques.length - 1]!;
    this.foot = end.y - end.ratio / 2 - RIM - RAIL - 0.02;
    const sig = `${this.top.toFixed(4)}:${this.foot.toFixed(4)}`;
    if (sig !== this.caseSig) {
      this.caseSig = sig;
      this.build();
    }
    return true;
  }

  /* ── every frame ───────────────────────────────────────────────────── */

  /** Pose the cabinet over its buttons, light it, and pin the prints (for the camera given to `setView`). */
  frame(camera: THREE.PerspectiveCamera, dt: number, buttons: readonly HTMLElement[], on: boolean): void {
    const calm = isCalm();
    this.clock += dt;
    this.t += dt;
    if (on && this.stage !== 'in') {
      this.stage = 'in';
      this.t = 0;
      this.chosen = null;
      this.down.clear();
      this.stop = 0;
      this.stay = -0.9;
      for (const p of this.plaques) {
        p.home.set(calm ? 1 : 0);
        p.hot.set(0);
        p.shut = 0;
      }
    } else if (!on && this.stage === 'in') {
      this.stage = 'out';
      this.t = 0;
      this.hover.clear();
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

    const active = here ? this.plaques.findIndex((p) => p.el && this.hover.has(p.el)) : -1;
    this.lead(camera, active, dt, calm, here);
    this.poseLamp(dt, calm, drop);
    this.plaques.forEach((p, i) => this.pose(p, i, active, dt, calm));
    this.push = this.plaques.reduce((most, p) => Math.max(most, p.press.x), 0);
    this.rack.updateWorldMatrix(true, true);
    this.shine(here);
    if (here) this.lightSign(camera);
    for (const p of this.plaques) if (p.pin && p.el) p.pin.place(p.left, p.top);
  }

  /** The lamp: on the pointer when it is about the cabinet, otherwise on its round. */
  private lead(camera: THREE.PerspectiveCamera, active: number, dt: number, calm: boolean, here: boolean): void {
    let led = false;
    if (this.moved) {
      // where the line of sight through the pointer meets the cabinet's front
      const far = this.at(camera, this.px, this.py, this.a).applyMatrix4(this.inverse);
      const k = -this.eye.z / (far.z - this.eye.z);
      this.aimed.copy(this.eye).lerp(far, k);
      led = this.aimed.x > -0.12 && this.aimed.x < 1.12 && this.aimed.y < this.top + 0.03 && this.aimed.y > this.foot - 0.03;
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
      this.stay += dt;
      if (this.stay > DWELL[this.stop]!) {
        this.stay = 0;
        this.stop = (this.stop + 1) % this.plaques.length;
      }
      const k = THREE.MathUtils.smoothstep(this.stay / DWELL[this.stop]!, 0.1, 1);
      to.set(calm ? 0.5 : 0.4 + 0.32 * k, this.plaques[this.stop]!.y, 0);
    }
    this.beam.lerp(to, 1 - Math.exp(-rate * dt));
    this.level = here ? THREE.MathUtils.smoothstep(this.t, 0.05, 0.5) : 1 - THREE.MathUtils.smoothstep(this.t, 0.15, LEAVE);
  }

  /** The carriage follows the light along the rail, the head turns to it, the arm swings a little as it stops. */
  private poseLamp(dt: number, calm: boolean, drop: number): void {
    const { lamp, head, beam: to } = this;
    const y = THREE.MathUtils.clamp(to.y + 0.045, this.foot + 0.07, this.top - 0.075);
    const before = this.run.x;
    if (calm) this.run.set(y);
    else this.run.step(y, dt);
    const speed = dt > 0 ? (this.run.x - before) / dt : 0;
    const swing = calm ? 0 : this.sway.step(THREE.MathUtils.clamp(speed * 0.5, -0.5, 0.5), dt);
    lamp.position.y = this.run.x + (1 - drop) * 1.6;
    lamp.rotation.set(swing * 0.22, 0, 0);
    // +z of the head towards the pool
    this.a.copy(lamp.position).add(HEAD);
    this.from.copy(to).sub(this.a);
    head.rotation.set(-Math.atan2(this.from.y, Math.hypot(this.from.x, this.from.z)) - swing * 0.3, Math.atan2(this.from.x, this.from.z), 0, 'YXZ');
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
    const d = calm ? 0 : REACH * h + 0.016 * p.awake * (1 - h) - PUSH * press - 0.014 * back;
    const k = d / (this.eye.z || 1);
    body.position.set(0.5 - POST.x + this.eye.x * k, (this.eye.y - p.y) * k, -POST.z + d);
    body.rotation.set(calm ? 0 : tx * h, calm ? 0 : ty * h, 0);

    /* its own lamps */
    const up = Math.max(p.awake, h, 0);
    p.guide.intensity.value = (0.16 + 0.9 * p.awake + 4.4 * Math.max(0, h) + 3.4 * Math.max(0, press)) * THREE.MathUtils.clamp(home * 1.4, 0, 1);
    const strike = calm ? 1 : flicker(p.shut - 0.04 * i);
    if (p.niche) p.niche.power.value = (0.42 + 0.68 * up) * strike;
    if (p.glass) {
      p.glass.slide.value = (this.yaw.x - YAW) * 16 + ty * 14 + 0.25 * Math.sin(this.clock * 0.31 + i);
      p.glass.level.value = 0.5 + 0.7 * up;
    }
    if (p.model) {
      const look = this.moved && !calm ? this.look.set((this.aimed.x - 0.5 - p.wx) / p.tall, (this.aimed.y - p.y) / p.tall) : null;
      p.model.step({ dt: calm ? 0 : dt, awake: p.awake * strike, hot: Math.max(0, h), press: Math.max(0, press), look });
      p.model.group.visible = home > 0.3;
    }
    // «pesca, piazza, sfida»: the three light up in turn
    p.seals.forEach((l, j) => {
      const beat = calm ? 0.6 : Math.exp(-((((this.clock * 0.85 + 3 - j * 0.62) % 3) / 0.42 - 1) ** 2));
      l.intensity.value = (0.34 + 0.26 * up + 0.7 * beat) * THREE.MathUtils.clamp(home, 0, 1);
    });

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

  /** Put every light where the pose has taken its owner. */
  private shine(here: boolean): void {
    const s = this.rack.scale.x;
    const { lights, rack, beam } = this;
    this.from.copy(this.lamp.position).add(HEAD).sub(beam);
    this.from.z += LIFT;
    this.from.setLength(THROW).add(beam);
    lights.aim(rack, s, this.from, beam, this.level);
    let best: Plaque | null = null;
    let most = 0;
    for (const p of this.plaques) {
      if (p.model) lights.window(p.model.group, p.model.lamps, p.tall * s, Math.min(1, (p.niche?.power.value ?? 1) * 2) * (here ? 1 : this.level));
      const k = Math.max(p.hot.x, p.awake * 0.3);
      if (k > most) {
        most = k;
        best = p;
      }
    }
    if (best) this.a.set(0.5, best.y - best.ratio / 2 - 0.03, 0.03 + REACH * 0.6 * Math.max(0, best.hot.x));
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
