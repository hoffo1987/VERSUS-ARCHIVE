import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { DRAWER, type PlayerId } from '../../engine/layout';
import { bioSeal, type BioTarget } from '../hud/Bio';
import { flag, h, setText, setVar } from '../hud/dom';
import { batchFits, fitText, prepareText } from '../hud/fit';
import { CAT_ICONS, inkIcon, type IconName } from '../hud/glyphs';
import type { ConsoleKey, ConsoleState } from '../hud/Scheda';
import { CAT_WORDS } from '../hud/vocab';
import { ARRIVE_MS, DeckLight, LEAVE_MS, PrintFlux, calmMotion, type FrontSpec, type Pass } from './DeckLight';
import { Enamel, EnamelState, blasted, brass, graphite, knurled, lens, rubber, steel, well, type Coat, type Lens } from './finishes';
import { BRASS, COAL, DARK, GOLD, IVORY, Pin, SEAT_LIGHT, Spring, approach } from './kit';
import { Assembly, arc, clipped, grow, lieDown, loft, moulding, pierced, rounded } from './machining';
import { KEY, KeyBank, keyCap, keySeat } from './keycaps';
import { mountDrawer } from './drawer';
import { DrawerSlide } from './drawerSlide';
import { KeySpecimen, type KeyPose } from './keySpecimen';

/** What each category is about, in two or three words: printed on a key nobody faces yet. */
const CAT_HINT = ['Forza bruta', 'Scatto e riflessi', 'Poteri speciali', 'Incassa e rigenera', 'Tattica e genio', 'Tecnica e armi', 'Aura e spareggio'] as const;

// Fired pigments under the print. The brighter seat lights still colour
// the rim, the underside, the jewel and the travelling reflections.
const GLAZE = ['#B01E10', '#103FC6'] as const;
const HOVER_LIFT = 0.08;

/* ── the drawer, in world units (1 = 10 cm) ── */
const { w: TRAY_W, d: TRAY_D } = DRAWER;
const { w: KEY_W, d: KEY_D, top: CAP_TOP, gap: GAP, well: WELL, chamfer: CHAMFER, radius: CAP_R } = KEY;
/** from one key to the next */
const PITCH = 1.446;
const KEYS_X0 = -3.47;
// Leave stock behind the last chamfer so all wells lie inside the pierced plate.
const ROW_Z = 0.924;
const ID_W = 3.3;
const ID_X = -6.0;
const ACT_W = 1.622;
const ACT_X = 6.88;
/** one of the two action keys of the final swap, and the space between their wells */
const HALF_D = 0.674;
/** the drawer's spring (critically damped, 1/s): out, home */
const SPRING_OUT = 12;
const SPRING_HOME = 16;
/** the drawer waits this long for its print to go back into light before it slides home (the far end's print
    finishes on the way) */
const LEAVE_HOLD = 0.24;
/** the light the deck's fronts start from, past each end */
const END_X = 8.2;
/** the inner deck lies this much under the drawer's lip */
const DECK_Y = -0.028;
/** the dossier's glass: the height of its face, and the width of its bezel */
const ID_TOP = -0.012;
const ID_RIM = 0.03;
/** a print changes at the height of its glare, this long after the light reaches it (PrintFlux) */
const GLARE = 0.17;

/* ── the artboards, in CSS px (170 px to the unit: about 1.5 × what a 1080p screen shows) ── */
const PX = 170;
const KEY_PX: [number, number] = [KEY.artW, KEY.artH];
const ID_PX: [number, number] = [582, 262];
const ACT_PX: [number, number] = [288, 262];
const HALF_PX: [number, number] = [288, 124];

/** How a cap looks: its height, its enamel, the light under it. */
interface CapLook {
  ty: number;
  coat: Coat;
  under: string;
  underI: number;
}

interface Cap {
  group: THREE.Group;
  face: EnamelState;
  under: Pick<Lens, 'color' | 'intensity'>;
  /** the walls of its well, lit from their foot */
  pool: THREE.Mesh;
  /** where it sits along the deck (the fronts of light reach it by this) */
  x: number;
  /** its travel: a stiff spring, so it clicks into place */
  y: Spring;
  ty: number;
  pressed: boolean;
  /** the light under it: what it is set to, where it is (eased), its colour */
  baseI: number;
  curI: number;
  baseColor: THREE.Color;
  /** a new look waits for the light until `at` (deck clock) */
  at: number;
  pending: CapLook | null;
}

interface KeyPrint {
  el: HTMLElement;
  flux: PrintFlux;
  /** what the print says (hover aside): a change of it waits for the light */
  csig: string;
  /** Text actually printed when the wave arrived, independent of pick and enable changes. */
  fittedWho?: string;
  fittedVs?: string;
  whiteInk?: boolean;
  face: HTMLImageElement;
  who: HTMLSpanElement;
  syn: HTMLSpanElement;
  synText: HTMLElement;
  foot: HTMLSpanElement;
  av: HTMLImageElement;
  vs: HTMLSpanElement;
  pick: HTMLSpanElement;
}

/** The controls of the console, which the deck lays on its caps. */
export interface DeckControls {
  keys: HTMLElement[];
  reroll: HTMLElement;
  confirm: HTMLElement;
  pass: HTMLElement;
}

/** A band of light that crosses a print (`PrintFlux`). */
const glint = (): HTMLElement => h('span', 'vk-glint', { 'aria-hidden': 'true' });

function photo(img: HTMLImageElement, src: string): void {
  if (!src) img.removeAttribute('src');
  else if (img.getAttribute('src') !== src) img.setAttribute('src', src);
}

/**
 * The key deck: a drawer that slides out of the table's front fascia when a seat has to choose.
 *
 *  - at the left, a glass plate with the dossier of who is on the pedestal, and the question;
 *  - seven key caps. A free one is ivory, with the category's mark, its word, the synergy it would give and who
 *    the opponent fields there; a filled one is sunk and carries the portrait of who stands in it;
 *  - at the right the action key, in brass («Cambia»; in the final swap «Scambia» and «Salta»).
 *
 * The caps light up when it is your turn (ivory) and stay dark while the other seat is choosing. Under the pointer
 * a cap takes the seat's colour and rises; pressed, it travels down.
 *
 * Changes travel as light along the deck (`DeckLight`): when the drawer comes home a front in the seat's colour
 * runs from the seat's end and each print condenses out of its glare as it passes; when it leaves, the print goes
 * back into light before the drawer slides in. While it is out, a part whose content changes takes it when the
 * light reaches it, cap and print together: the turn passing is a front from one seat's end to the other's, a
 * change of mode a ring from the middle, anything else a flash on that part alone. Hover and press never wait.
 *
 * Caps, plates and light are the scene's; everything printed on them is the page's, pinned to the surface
 * (`Pin`), and the printed element is the button itself.
 */
export class KeyDeck {
  readonly group = new THREE.Group();
  /** the dossier's print (the deck's only print that is not one of the console's controls) */
  readonly ident: HTMLElement;
  private readonly caps: Cap[] = [];
  private readonly bank: KeyBank;
  private readonly allCaps: readonly Cap[];
  private readonly prints: KeyPrint[] = [];
  private readonly act: Cap;
  private readonly actA: Cap;
  private readonly actB: Cap;
  private readonly pins: Pin[] = [];
  private readonly id: {
    photo: HTMLImageElement;
    name: HTMLElement;
    rarity: HTMLElement;
    series: HTMLElement;
    tags: HTMLElement;
    ask: HTMLElement;
    dots: HTMLElement;
  };
  private readonly left: HTMLElement;
  private readonly idFace: Enamel;
  /** the light guide down the dossier's side: the rarity */
  private readonly idBar: Lens;
  private readonly bridge: THREE.Mesh;
  private readonly idFlux: PrintFlux;
  private readonly actFlux: PrintFlux[] = [];
  private readonly light = new DeckLight();
  private state: ConsoleState | null = null;
  private idSig = '';
  private actSig = '';
  private out = 0;
  private vel = 0;
  private want = 0;
  /** the print is up (the drawer is home, or settling into it) */
  private lit = false;
  /** the print is going back into light (gone at `goneAt`); the drawer waits for it until `leaveAt` */
  private leaving = false;
  private leaveAt = 0;
  private goneAt = 0;
  private clock = 0;
  /** the seat and the mode the print shows (a change of either is a wave across the deck) */
  private shownSeat: PlayerId | null = null;
  private shownMode = '';
  private readonly slide: DrawerSlide;
  private engraving = '';
  private readonly tint = new THREE.Color();
  private readonly idTint = new THREE.Color('#B5B0A6');
  private idLit = false;
  private specimen?: KeySpecimen;
  private readonly seatTint = [new THREE.Color(GLAZE[0]), new THREE.Color(GLAZE[1])] as const;

  constructor(
    scene: THREE.Scene,
    private readonly root: HTMLElement,
    private readonly controls: DeckControls,
    character: () => BioTarget | null,
  ) {
    const g = this.group;
    g.name = 'KeyDeck';
    this.slide = new DrawerSlide(scene, g);

    /* ── the drawer ── */
    const parts = new Assembly(true);
    // the plan of the drawer, centred on the tray: `at` turns deck coordinates into it
    const at = (x: number, z: number): [number, number] => [x, TRAY_D / 2 - z];
    const tray = clipped(TRAY_W, TRAY_D, [0, 0, 0.24, 0.24], 0.04);
    const floor = grow(tray, -0.135);
    // a graphite body with a rolled lip all round, then the step down to the inner deck
    parts.add(
      loft(tray, [[-0.05, -0.34, 0.3], [0, -0.3, 0.6], [0, -0.06, 0.9], ...arc(-0.05, -0.052, 0.05, 0, 90, 7), [-0.084, -0.002, 1], [-0.09, -0.012, 0.5], [-0.097, -0.012, 0.5], [-0.102, -0.002, 1], [-0.128, -0.002, 0.9], [-0.135, -0.03, 0.3]]),
      graphite(),
    );
    // a hair of brass let into the lip
    parts.add(moulding(grow(tray, -0.0805), 0.026, 0.014), brass(), 0, 0, -0.01);

    const wells: { x: number; z: number; w: number; d: number }[] = [];
    const centres = CAT_WORDS.map((_, i) => KEYS_X0 + i * PITCH);
    this.bank = new KeyBank(g, centres, ROW_Z, DECK_Y);
    const capOf = (x: number, z: number, w: number, d: number, own = true): Cap => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      g.add(group);
      const coat = { color: DARK, glow: 0.2 };
      let face: EnamelState, under: Cap['under'], pool: THREE.Mesh;
      if (w === KEY_W) {
        face = new EnamelState(coat);
        under = { color: uniform(new THREE.Color(SEAT_LIGHT[0])), intensity: uniform(0.1) };
        pool = this.bank.sockets;
      } else {
        const finish = new Enamel(coat, 'y', d / 2);
        const cap = new THREE.Mesh(keyCap(w, d, finish.material), finish.material);
        cap.castShadow = cap.receiveShadow = true;
        group.add(cap);
        const light = well(SEAT_LIGHT[0], 0.1);
        pool = new THREE.Mesh(keySeat(w, d, light), light.material);
        pool.position.set(x, DECK_Y, z);
        pool.receiveShadow = true;
        g.add(pool);
        face = finish;
        under = light;
      }
      if (own) wells.push({ x, z, w, d });
      return { group, face, under, pool, x, y: new Spring(0, 9, 0.62), ty: 0, pressed: false, baseI: 0.1, curI: 0.1, baseColor: new THREE.Color(SEAT_LIGHT[0]), at: 0, pending: null };
    };

    /* ── the seven keys ── */
    for (let i = 0; i < 7; i++) {
      const cap = capOf(centres[i]!, ROW_Z, KEY_W, KEY_D);
      this.caps.push(cap);
      const el = controls.keys[i]!;
      const face = h('img', 'vk__face', { alt: '', decoding: 'async' });
      const who = h('span', 'vk__who');
      const synText = h('b', 'va-num');
      const syn = h('span', 'vk__syn', null, inkIcon('link'), synText);
      const av = h('img', 'vk__av', { alt: '', decoding: 'async' });
      const vs = h('span', 'vk__vs');
      const foot = h('span', 'vk__foot', null, av, vs);
      const pick = h('span', 'vk__pick va-num');
      const print = h('span', 'vk', { 'aria-hidden': 'true' }, face, h('span', 'vk__ico', null, inkIcon(CAT_ICONS[i]!)), h('span', 'vk__n va-num', { text: String(i + 1) }), h('span', 'vk__word', { text: CAT_WORDS[i]! }), syn, who, foot, pick);
      const shine = glint();
      el.append(print, shine);
      this.prints.push({ el, flux: new PrintFlux([print], shine, KEY_PX[0], PX), csig: '', face, who, syn, synText, foot, av, vs, pick });
      this.pins.push(new Pin(el, cap.group, KEY_W, KEY_D, KEY_PX[0], KEY_PX[1], 'xz', CAP_TOP));
    }

    /* ── the action keys ── */
    this.act = capOf(ACT_X, ROW_Z, ACT_W, KEY_D);
    this.actA = capOf(ACT_X, ROW_Z - KEY_D / 2 + HALF_D / 2, ACT_W, HALF_D, false);
    this.actB = capOf(ACT_X, ROW_Z + KEY_D / 2 - HALF_D / 2, ACT_W, HALF_D, false);
    this.allCaps = [...this.caps, this.act, this.actA, this.actB];
    this.bank.update(this.caps);
    // in the final swap the one brass key makes room for two: a bridge closes the well between them
    const bridge = new Assembly(true);
    bridge.add(loft(rounded(ACT_W + 2 * (GAP + CHAMFER), KEY_D - 2 * HALF_D - 2 * (GAP + CHAMFER), 0.004), [[0, -0.1, 0.3], [0, 0, 1]], { cap: true }), blasted());
    this.bridge = bridge.into(g)[0]!;
    this.bridge.position.set(ACT_X, DECK_Y, ROW_Z);
    this.left = h('span', 'vk-act__left');
    const acts: [HTMLElement, HTMLElement, number][] = [
      [controls.reroll, h('span', 'vk-act', { 'aria-hidden': 'true' }, inkIcon('reroll'), h('span', 'vk-act__word', { text: 'Cambia' }), this.left, h('kbd', '', { text: 'R' })), ACT_PX[0]],
      [controls.confirm, h('span', 'vk-act is-row', { 'aria-hidden': 'true' }, inkIcon('swap'), h('span', 'vk-act__word', { text: 'Scambia' }), h('kbd', '', { text: '↵' })), HALF_PX[0]],
      [controls.pass, h('span', 'vk-act is-row', { 'aria-hidden': 'true' }, inkIcon('chevron'), h('span', 'vk-act__word', { text: 'Salta' }), h('kbd', '', { text: 'P' })), HALF_PX[0]],
    ];
    for (const [btn, print, width] of acts) {
      const shine = glint();
      btn.append(print, shine);
      this.actFlux.push(new PrintFlux([print], shine, width, PX));
    }
    this.pins.push(
      new Pin(controls.reroll, this.act.group, ACT_W, KEY_D, ACT_PX[0], ACT_PX[1], 'xz', CAP_TOP),
      new Pin(controls.confirm, this.actA.group, ACT_W, HALF_D, HALF_PX[0], HALF_PX[1], 'xz', CAP_TOP),
      new Pin(controls.pass, this.actB.group, ACT_W, HALF_D, HALF_PX[0], HALF_PX[1], 'xz', CAP_TOP),
    );

    /* ── the dossier: a dark glass let into the deck, in a brass bezel, with the rarity's light down its side ── */
    const idBody = new THREE.Group();
    idBody.position.set(ID_X, 0, ROW_Z);
    g.add(idBody);
    this.idFace = new Enamel({ color: '#101216', glow: 0.7 }, 'y', KEY_D / 2);
    const rim = rounded(ID_W + 2 * ID_RIM, KEY_D + 2 * ID_RIM, 0.07);
    const glass = new THREE.Mesh(
      lieDown(loft(rounded(ID_W, KEY_D, 0.07 - ID_RIM * 0.6), [[0, -0.05, 0.2], [0, -0.008, 0.4], ...arc(-0.008, -0.008, 0.008, 20, 90, 3, 1), [-0.03, 0, 0.9], [-0.1, 0, 1]], { cap: true, segs: 6 })),
      this.idFace.material,
    );
    glass.position.y = ID_TOP;
    glass.receiveShadow = true;
    idBody.add(glass);
    const [ix, iy] = at(ID_X, ROW_Z);
    parts.add(moulding(rim, 0.036, 0.03), brass(), ix, iy, DECK_Y);
    parts.add(loft(grow(rim, -0.03), [[0, 0.002, 0.7], [-0.03, 0.002, 0.5]]), rubber(), ix, iy, DECK_Y);
    this.idBar = lens('#B5B0A6', 1.4);
    const bar = rounded(0.044, KEY_D - 0.06, 0.02);
    const barMesh = new THREE.Mesh(lieDown(loft(bar, [[0, -0.01, 0.2], ...arc(-0.021, 0, 0.021, 0, 88, 7, 1, 0.62).map(([d, z], i): [number, number, number] => [d, z, 0.3 + (0.7 * i) / 7])], { cap: true })), this.idBar.material);
    barMesh.position.set(-ID_W / 2 + 0.034, ID_TOP, 0);
    idBody.add(barMesh);

    /* ── the inner deck: one blasted plate, opened where the keys come through ── */
    wells.push({ x: ID_X, z: ROW_Z, w: ID_W - 0.1, d: KEY_D - 0.1 });
    parts.add(
      pierced(
        floor,
        wells.map((k, i) => {
          const [x, y] = at(k.x, k.z);
          const e = i < wells.length - 1 ? 2 * (GAP + CHAMFER) : 0;
          return { x, y, w: k.w + e, h: k.d + e, r: CAP_R + GAP + CHAMFER };
        }),
      ),
      blasted(),
      0,
      0,
      DECK_Y,
    );
    // what shows at the bottom of the wells
    parts.add(loft(grow(floor, -0.02), [[0, -0.078, 0.1], [-0.02, -0.074, 0.1]], { cap: true }), rubber(), 0, 0, DECK_Y - WELL);
    mountDrawer(parts, {
      outline: tray, depth: TRAY_D, floor: DECK_Y, row: ROW_Z + KEY.d / 2 + KEY.pilot,
      pitch: PITCH, first: KEYS_X0, dossier: ID_X, action: ACT_X,
    });
    // The top edge of the pull follows the lip.
    const [, py] = at(0, TRAY_D - 0.05);
    parts.add(loft(rounded(5.2, 0.052, 0.02), [[0, -0.02, 0.3], [0, 0.004, 0.8], [-0.008, 0.012, 1]], { cap: true }), knurled(), 0, py);
    for (const x of [-2.66, 2.66]) parts.add(loft(rounded(0.1, 0.056, 0.026), [[0, -0.02, 0.4], [0, 0.006, 0.9], [-0.008, 0.015, 1]], { cap: true }), brass(), x, py);
    // the screws that hold the inner deck down, in the land between the parts
    const back = 0.068;
    const front = TRAY_D - 0.07;
    parts.screws([at(-7.86, back), at(7.86, back), at(-4.28, back), at(5.97, back), at(-4.28, front), at(5.97, front), at(-7.74, front - 0.06), at(7.74, front - 0.06)], 0.026, graphite(), steel(), -0.001, 24);
    for (const m of parts.into(g)) m.position.z = TRAY_D / 2;

    const idPhoto = h('img', 'vid__photo', { alt: '', decoding: 'async' });
    const idName = h('div', 'vid__name');
    const idRarity = h('span', 'vid__rarity');
    const idSeries = h('span', 'vid__series');
    const idTags = h('div', 'vid__tags');
    const idAsk = h('span', 'vid__ask-text');
    const idDots = h('span', 'va-dots', null, h('i'), h('i'), h('i'));
    const seal = bioSeal('vid__file', character);
    seal.setAttribute('aria-label', 'Fascicolo del personaggio');
    seal.title = 'Fascicolo del personaggio (statistiche sigillate fino allo scontro)';
    seal.append(inkIcon('help'));
    this.id = { photo: idPhoto, name: idName, rarity: idRarity, series: idSeries, tags: idTags, ask: idAsk, dots: idDots };
    const column = h('div', 'vid__col', null, h('div', 'vid__meta', null, idRarity, idSeries), idName, h('div', 'vid__title', { text: 'Scambio finale' }), idTags, h('div', 'vid__ask', null, idAsk, idDots));
    const pic = h('div', 'vid__pic', null, idPhoto);
    const shine = glint();
    this.ident = h('div', 'va-print vid', null, pic, column, seal, shine);
    this.idFlux = new PrintFlux([pic, column], shine, ID_PX[0], PX);
    this.pins.push(new Pin(this.ident, idBody, ID_W, KEY_D, ID_PX[0], ID_PX[1], 'xz', ID_TOP + 0.0005));

    scene.add(g);
  }

  /**
   * Exercise the compositor's first projected blur, photo mask and rounded glint
   * while the scene compiles. One print of each kind suffices. Keep the actual
   * controls and their animation state out of the loading curtain.
   */
  warmPrints(curtain: HTMLElement, portrait: string): (() => void) | undefined {
    if (calmMotion() || !curtain.animate || !curtain.getAnimations || document.hidden) return;
    const print = this.prints[0]!.el.querySelector('.vk')!.cloneNode(true) as HTMLElement;
    print.querySelector('.vk__syn')!.classList.add('va-hidden');
    print.querySelector('.vk__pick')!.classList.add('va-hidden');
    print.querySelector('.vk__foot')!.classList.add('is-empty');
    print.querySelector('.vk__vs')!.textContent = CAT_HINT[0];
    const pic = this.ident.querySelector('.vid__pic')!.cloneNode(true) as HTMLElement;
    const column = this.ident.querySelector('.vid__col')!.cloneNode(true) as HTMLElement;
    pic.querySelector('img')!.src = portrait;
    column.querySelector('.vid__name')!.textContent = 'Dove lo metti?';
    column.querySelector('.vid__rarity')!.textContent = 'Archivio';
    column.querySelector('.va-dots')!.classList.add('va-hidden');
    const keyLight = glint();
    const idLight = glint();
    const key = h('div', 'va-tile vk-on', null, print, keyLight);
    print.querySelector<HTMLImageElement>('.vk__face')!.src = portrait;
    const id = h('div', 'va-print vid', null, pic, column, idLight);
    const sample = h('div', 'va-hud', { 'data-instruments': '1', 'data-deck': 'out' },
      h('div', 'va-dossier', null, key), id);
    if (curtain.classList.contains('is-layered')) {
      // One copy of the archive's rounded, printed backdrop, reusing the
      // portrait already being decoded above. No gallery entries are mounted.
      sample.append(h('div', 'va-thumb', null, h('img', 'va-thumb__img', { src: portrait, alt: '' })));
    }
    const stage = h('div', 'va-print-warm', { inert: true, 'aria-hidden': 'true' }, sample);
    const face = new PrintFlux([pic, column], idLight, ID_PX[0], PX);
    const cap = new PrintFlux([print], keyLight, KEY_PX[0], PX);
    curtain.append(stage);
    const tint = SEAT_LIGHT[0];
    const arriveDelay = 80;
    const leaveDelay = 40;
    face.arrive(0, { dir: 1, speed: 26, tint });
    cap.arrive(arriveDelay / 1000, { dir: 1, speed: 26, tint });
    // At boot a single shader compile can outlast the entire animation. Sample
    // successive filter radii on separate frames, never delaying the curtain.
    let frame = 0;
    let elapsed = 0;
    let leaving = false;
    let animations = stage.getAnimations({ subtree: true });
    const clear = (): void => {
      cancelAnimationFrame(frame);
      stage.remove();
      cap.settle();
      face.settle();
    };
    const step = (): void => {
      if (leaving && elapsed > LEAVE_MS + leaveDelay) return clear();
      if (!leaving && elapsed > ARRIVE_MS + arriveDelay) {
        // The next turn also composites a shaded portrait under the moving print.
        key.classList.replace('vk-on', 'vk-filled');
        cap.leave(0, { dir: -1, speed: 70, tint });
        face.leave(leaveDelay / 1000, { dir: -1, speed: 70, tint });
        animations = stage.getAnimations({ subtree: true });
        leaving = true;
        elapsed = 0;
      }
      for (const animation of animations) {
        if (elapsed === 0) animation.pause();
        animation.currentTime = elapsed;
      }
      elapsed += 20;
      frame = requestAnimationFrame(step);
    };
    step();
    return clear;
  }

  /** Follow the console's state: what each cap says, and whether the drawer is out. */
  apply(s: ConsoleState): void {
    this.state = s;
    const live = s.shown && (s.mode === 'place' || s.mode === 'watch' || s.mode === 'sending' || s.mode === 'swap');
    this.want = live ? 1 : 0;
    if (!live) return;
    const p = s.seat as PlayerId;
    const seat = GLAZE[p];
    const light = SEAT_LIGHT[p];
    const swap = s.mode === 'swap';
    setVar(this.root, '--rival', SEAT_LIGHT[p === 0 ? 1 : 0]);

    // what carries this frame's changes: the turn passing, the mode changing, or (null) each part on its own
    const split = s.desk ? s.desk.actions.length === 2 : swap;
    const mode = split ? 'swap' : 'draft';
    const wave = this.waveFor(p, mode);
    if (wave) this.light.launch(wave);

    s.keys.forEach((k, i) => {
      const cap = this.caps[i]!;
      const filled = !!k.who;
      const picked = k.pick > 0;
      const sunk = (k.taken && !swap) || (!!k.custom && !k.enabled);
      const hot = !sunk && (k.hover || (cap.pressed && k.enabled));
      const look: CapLook = {
        ty: cap.pressed && k.enabled ? -0.06 : picked ? 0.1 : hot ? HOVER_LIFT : sunk ? -0.1 : 0,
        coat: picked
          ? { color: BRASS, glow: 0.85, metal: 1 }
          : { color: hot ? seat : filled ? (sunk ? COAL : DARK) : k.enabled ? IVORY : DARK, glow: hot ? 0.95 : filled ? 0.5 : k.enabled ? 0.8 : 0.7 },
        under: picked ? '#FFD58A' : light,
        underI: picked || hot ? 5.2 : k.enabled ? 1.9 : 0.1,
      };
      const pr = this.prints[i]!;
      // the pointer never waits for the light
      pr.el.classList.toggle('vk-hot', hot);
      const csig = `${k.custom}|${k.legend?.shortcut}|${k.locked}|${k.legend?.label}|${k.legend?.icon}|${k.legend?.note}|${k.enabled}|${filled}|${picked ? k.pick : 0}|${swap}|${k.vs}|${k.vsFace}|${k.chip}|${k.neg}|${k.who}|${k.face}`;
      if (csig !== pr.csig) {
        const first = !pr.csig;
        pr.csig = csig;
        this.change(pr.flux, cap, first || !!s.desk?.sealed, wave, picked ? GOLD : light, () => this.print(i, k, filled, picked, swap));
      }
      this.look(cap, look);
    });

    const can = !split && s.reroll;
    const mine = split && s.actionsShown;
    const second = mine && !s.desk?.actions[1]?.disabled;
    const gold = !split && !!s.desk?.actions[0]?.primary;
    this.key(this.act, !split, can, gold, light);
    this.key(this.actA, split, mine && s.confirm, true, light);
    this.key(this.actB, split, second, false, light);
    const engraving = s.desk?.actions.map(k => [k.label, k.icon, k.id, k.note, k.primary].join('/')).join('|') ?? '';
    if (this.engraving !== engraving) {
      this.engraving = engraving;
      const label = (el: HTMLElement, i: number, word: string, icon: IconName, key: string) => {
        const a = s.desk?.actions[i];
        const print = el.querySelector<HTMLElement>('.vk-act')!;
        print.querySelector('.va-ico')!.replaceWith(inkIcon(a?.icon ?? icon));
        const text = a?.label ?? word;
        setText(print.querySelector('.vk-act__word')!, text);
        const shortcut = a ? ({ reroll: 'R', refresh: 'R', pass: 'P', book: 'L', 'watch-book': 'L', swap: '↵' } as Record<string, string>)[a.id] ?? '' : key;
        setText(print.querySelector('kbd')!, shortcut);
        print.classList.toggle('is-long', text.length > 9);
        print.classList.toggle('is-gold', !!a?.primary && !split);
      };
      label(this.controls.reroll, 0, 'Cambia', 'reroll', 'R');
      label(this.controls.confirm, 0, 'Scambia', 'swap', '↵');
      label(this.controls.pass, 1, 'Salta', 'chevron', 'P');
    }
    setText(this.left, s.desk ? s.desk.actions[0]?.note ?? '' : s.rerolls > 0 ? `${s.rerolls} disponibile` : 'già usato');
    flag(this.controls.reroll, 'is-idle', !can);
    flag(this.controls.confirm, 'is-idle', !mine || !s.confirm);
    flag(this.controls.pass, 'is-idle', !second);
    if (this.controls.confirm.inert !== !mine) this.controls.confirm.inert = !mine;
    if (this.controls.pass.inert !== !mine) this.controls.pass.inert = !mine;
    if (this.root.dataset.deckMode !== mode) this.root.dataset.deckMode = mode;
    // the action keys' state never waits (it is what a click does): the light only passes over them
    const actSig = `${engraving}|${split}|${can}|${mine}|${s.confirm}|${s.rerolls}`;
    if (actSig !== this.actSig) {
      const first = !this.actSig;
      this.actSig = actSig;
      if (!first && this.lit && !this.leaving) {
        const spec = wave ?? this.flashAt(ACT_X, light);
        const at = DeckLight.arrival(spec, ACT_X) ?? 0;
        this.actionFlux((f) => f.flash(at, this.passOf(spec, ACT_X)));
      }
    }

    if (s.attachments?.childElementCount && s.attachments.parentElement !== this.ident && this.root.dataset.instruments === '1') {
      this.ident.append(s.attachments);
    }
    this.dossier(s, swap, wave, light);
  }

  /**
   * The front of light a change of seat or of mode sends along the deck (null: none; each part then flashes on
   * its own). Only while the print is up: a change made with the drawer away arrives with the drawer.
   */
  private waveFor(p: PlayerId, mode: string): FrontSpec | null {
    const seatBefore = this.shownSeat;
    const modeBefore = this.shownMode;
    this.shownSeat = p;
    this.shownMode = mode;
    if (!this.lit || this.leaving || seatBefore === null) return null;
    if (seatBefore !== p) {
      // from the end of the seat that played to the end of the one that plays, in one's colour, then the other's
      const dir = p === 1 ? 1 : -1;
      return { x0: -dir * END_X, dir, speed: 22, from: SEAT_LIGHT[seatBefore], to: SEAT_LIGHT[p], span: 2 * END_X };
    }
    if (modeBefore !== mode) return { x0: 0, dir: 0, speed: 18, from: GOLD };
    return null;
  }

  /** A flash on the part at `x` alone. */
  private flashAt(x: number, color: string): FrontSpec {
    return { x0: x, dir: 0, speed: 30, reach: 0.5, from: color, strength: 0.9 };
  }

  /**
   * How the light of `spec` crosses the print at `x`: a front's own way (outward, for a ring) at its speed, in its
   * colour there; a part's own flash the seat's way.
   */
  private passOf(spec: FrontSpec, x: number): Pass {
    const flash = spec.reach !== undefined;
    const dir = spec.dir !== 0 ? spec.dir : flash ? (this.shownSeat === 1 ? -1 : 1) : Math.sign(x - spec.x0) || 1;
    return { dir, tint: DeckLight.tint(spec, x), speed: flash ? undefined : spec.speed };
  }

  /**
   * A part's print changes: at once with the print away, else when the light reaches it (`wave`, or a flash of its
   * own in `color`); its cap takes its new look at the same moment.
   */
  private change(flux: PrintFlux, cap: Cap | null, first: boolean, wave: FrontSpec | null, color: string, apply: () => void, x = cap?.x ?? ID_X): void {
    if (first || !this.lit) {
      flux.settle();
      apply();
      return;
    }
    if (this.leaving) {
      // going back into light: change under it, unseen
      apply();
      return;
    }
    const spec = wave ?? this.flashAt(x, color);
    if (!wave) this.light.launch(spec);
    const at = DeckLight.arrival(spec, x) ?? 0;
    // Animation callbacks run after the instrument frame's own layout batch.
    flux.change(() => batchFits(apply), at, this.passOf(spec, x));
    if (cap && !calmMotion()) cap.at = this.clock + at + GLARE;
  }

  /** Give a cap its look, or keep it for when the light reaches the cap. */
  private look(cap: Cap, l: CapLook): void {
    if (this.clock < cap.at) {
      cap.pending = l;
      return;
    }
    cap.pending = null;
    cap.ty = l.ty;
    cap.face.paint(l.coat);
    cap.baseColor.set(l.under);
    cap.baseI = l.underI;
  }

  private key(cap: Cap, shown: boolean, enabled: boolean, brass: boolean, light: string): void {
    cap.group.visible = shown;
    cap.pool.visible = shown;
    if (cap !== this.act) this.bridge.visible = shown;
    const reroll = cap === this.act;
    const coat = reroll && !brass ? { color: '#383A3E', glow: 0.68, metal: 0.25 }
      : brass ? { color: BRASS, glow: 0.95, metal: 1 } : { color: IVORY, glow: 0.8 };
    this.look(cap, {
      ty: cap.pressed && enabled ? -0.06 : enabled ? 0.02 : -0.08,
      coat: enabled ? coat : { color: DARK, glow: 0.5 },
      under: brass || reroll ? '#FFD58A' : light,
      underI: shown && enabled ? (reroll ? 0.55 : 1.7) : 0.1,
    });
  }

  /** What a key's print says (everything but the pointer over it). */
  private print(i: number, k: ConsoleKey, filled: boolean, picked: boolean, swap: boolean): void {
    const p = this.prints[i]!;
    const c = p.el.classList;
    c.toggle('vk-on', k.enabled);
    c.toggle('vk-filled', filled);
    c.toggle('vk-picked', picked);
    c.toggle('vk-swap', swap);
    c.toggle('vk-order', !!k.custom);
    c.toggle('vk-blank', !!k.custom && !k.legend);
    c.toggle('vk-locked', !!k.locked);
    const mark = k.locked || (k.custom && !k.legend) ? 'lock' : k.legend?.icon ?? CAT_ICONS[i]!;
    const icon = p.el.querySelector<HTMLElement>('.vk__ico')!;
    if (icon.dataset.ink !== mark) {
      icon.replaceChildren(inkIcon(mark));
      icon.dataset.ink = mark;
    }
    const word = p.el.querySelector<HTMLElement>('.vk__word')!;
    const title = k.custom ? k.legend?.label ?? '' : CAT_WORDS[i]!;
    setText(word, title);
    setText(p.el.querySelector('.vk__n')!, k.legend?.shortcut ?? String(i + 1));
    word.classList.toggle('is-long', !!k.custom && title.length > 7);
    photo(p.face, k.face);
    if (filled && p.fittedWho !== k.who) fitText(p.who, k.who, { lines: 2, min: 0.86, min2: 0.7, minPx: 15 });
    p.fittedWho = k.who;
    flag(p.syn, 'va-hidden', !k.chip);
    flag(p.syn, 'is-neg', k.neg);
    setText(p.synText, k.chip);
    photo(p.av, k.vsFace);
    flag(p.foot, 'is-empty', !k.vs);
    const vs = `${filled}|${swap}|${k.vs}|${k.custom}|${k.legend?.note}|${k.locked}`;
    if (p.fittedVs !== vs) {
      p.fittedVs = vs;
      const text = k.custom ? k.legend?.note ?? '' : k.locked ? 'Bloccata' : k.vs ? `vs ${k.vs}` : CAT_HINT[i]!;
      const spec = { lines: 2, min: 0.9, min2: 0.76, minPx: 15 } as const;
      // Filled keys hide the footer except when they show a rival in the final swap.
      if (filled && !(swap && k.vs)) prepareText(p.vs, text, spec, true);
      else fitText(p.vs, text, spec);
    }
    flag(p.pick, 'va-hidden', !picked);
    if (picked) setText(p.pick, k.custom ? k.legend?.shortcut ?? '✓' : String(k.pick));
  }

  private dossier(s: ConsoleState, swap: boolean, wave: FrontSpec | null, light: string): void {
    const c = s.character;
    const d = s.desk;
    const waiting = d ? d.waiting : s.mode === 'watch' || s.mode === 'sending' || (swap && !s.actionsShown);
    const sig = `${d?.title}|${d?.caption}|${d?.instruction}|${d?.fields.length}|${d?.extra.length}|${s.seat}|${c?.id ?? ''}|${s.prompt}|${s.tags.map((t) => t.text).join()}|${swap}|${waiting}`;
    if (sig === this.idSig) return;
    const first = !this.idSig;
    this.idSig = sig;
    const tags = s.tags.map((t) => ({ ...t }));
    // The name is on the pedestal during placement. Keep the decision and the remaining room by the keys.
    const choosing = s.mode === 'place';
    const free = s.keys.filter((k) => !k.taken).length;
    const prompt = choosing ? (free === 1 ? '1 posto libero' : `${free} posti liberi`) : s.prompt;
    const seat = s.seat as PlayerId;
    this.change(this.idFlux, null, first || !!d?.sealed, wave, light, () => {
      const { id, ident } = this;
      ident.style.setProperty('--pc', SEAT_LIGHT[seat]);
      flag(ident, 'is-swap', swap && !d);
      flag(ident, 'is-order', !!d);
      flag(ident, 'is-empty', !!d && !c);
      flag(ident, 'has-extras', !!d && !!(d.fields.length || d.extra.length));
      flag(ident, 'is-waiting', waiting);
      this.idLit = !!c && !swap;
      if (d) {
        this.idLit = true;
        this.idTint.set(c?.color ?? d.accent);
        ident.style.setProperty('--rc', c?.color ?? d.accent);
        photo(id.photo, c?.thumb ?? '');
        setText(id.rarity, d.caption);
        setText(id.series, d.premium ? '+' + d.premium : c?.rarity ?? '');
        fitText(id.name, d.title, { lines: 2, min: .75, min2: .63, minPx: 24 });
      } else if (c) {
        ident.style.setProperty('--rc', c.color);
        this.idTint.set(c.color);
        photo(id.photo, c.thumb);
        setText(id.rarity, c.rarity);
        setText(id.series, c.series);
        if (choosing) fitText(id.name, s.prompt, { lines: 1, min: 0.65, minPx: 28 });
        else fitText(id.name, c.name, { lines: 2, min: 0.74, min2: 0.6, minPx: 22, short: c.short });
      }
      id.tags.replaceChildren(...tags.map((t) => h('span', 'vid__tag', { style: `--sc:${t.color}` }, inkIcon('link'), h('span', '', { text: t.text }))));
      setText(id.ask, d?.instruction ?? prompt);
      if (d) id.ask.style.fontSize = (d.instruction.length > 73 ? '21px' : d.instruction.length > 42 ? '23px' : '26px');
      else id.ask.style.removeProperty('font-size');
      flag(id.dots, 'va-hidden', !waiting);
    });
  }

  /** Pose the same enamel, lamp and plunger from the visit's clock. This
   * path never calls apply() or changes the page's buttons or focus. */
  exhibit(pose: KeyPose | null): void {
    const g = this.group;
    if (!pose) {
      if (!this.specimen?.mesh.visible) return;
      this.specimen.mesh.visible = false;
      this.slide.set(0);
      this.out = this.vel = 0;
      this.idBar.color.value.copy(this.idTint);
      this.idBar.intensity.value = this.idLit ? 1.9 : 0.08;
      return;
    }
    if (!this.specimen) {
      this.specimen = new KeySpecimen([...this.caps, this.act], ROW_Z, CAT_HINT, ACT_W, ID_X, ID_W, ID_TOP);
      g.add(this.specimen.mesh);
    }
    this.specimen.mesh.visible = true;
    this.slide.set(pose.out);
    const p = pose.seat;
    const set = (cap: Cap, ty: number, coat: Coat, under: string, light: number, flare: number) => {
      cap.group.position.y = ty;
      cap.under.color.value.set(under);
      cap.under.intensity.value = light;
      cap.face.foot(cap.under.color.value, light * 0.32);
      cap.face.flare(cap.under.color.value, flare);
      cap.face.paint(coat);
      cap.face.snap(pose.animated);
    };
    this.caps.forEach((cap, i) => {
      const current = i === pose.key;
      const heat = current ? pose.heat : 0;
      const pass = Math.exp(-(((i - pose.front) * 1.14) ** 2));
      const ty = Math.min(this.slide.limit, current ? pose.travel : 0);
      const body = this.tint.set(IVORY).lerp(this.seatTint[p], heat);
      set(cap, ty, { color: '#' + body.getHexString(), glow: 0.8 + heat * 0.15 },
        SEAT_LIGHT[p], 1.9 + 3.3 * heat + pass * 3.4, pass * 0.43);
      this.specimen!.impress(i, ty, cap.face.whiteInk ? 1 : 0);
    });
    this.bank.update(this.caps);
    this.act.group.visible = this.act.pool.visible = true;
    this.actA.group.visible = this.actA.pool.visible = false;
    this.actB.group.visible = this.actB.pool.visible = this.bridge.visible = false;
    set(this.act, Math.min(this.slide.limit, 0.02), { color: '#383A3E', glow: 0.68, metal: 0.25 }, '#FFD58A', 0.55, 0);
    this.idBar.color.value.set(SEAT_LIGHT[p]);
    this.idBar.intensity.value = 1.27;
    this.idFace.flare(this.idBar.color.value, 0);
    this.idFace.snap(pose.animated);
  }

  /** Press feedback from the controls on the caps. */
  press(which: number | 'act' | 'a' | 'b', down: boolean): void {
    const cap = which === 'act' ? this.act : which === 'a' ? this.actA : which === 'b' ? this.actB : this.caps[which];
    if (!cap || cap.pressed === down) return;
    cap.pressed = down;
    if (this.state) this.apply(this.state);
  }

  /** Slide the drawer, move the caps, run the light. `on`: the deck is the console in use. */
  step(dt: number, on: boolean): void {
    this.clock += dt;
    this.light.step(dt);
    this.stage(on);

    // the drawer: a critically damped spring (it starts and lands softly), held home while its print leaves
    const want = on && (this.want === 1 || (this.leaving && this.clock < this.leaveAt)) ? 1 : 0;
    const w = want > this.out ? SPRING_OUT : SPRING_HOME;
    const e = this.out - want;
    const decay = Math.exp(-w * dt);
    const k = this.vel + w * e;
    this.out = want + (e + k * dt) * decay;
    this.vel = (this.vel - w * k * dt) * decay;
    if (Math.abs(this.out - want) < 0.0006 && Math.abs(this.vel) < 0.01) {
      this.out = want;
      this.vel = 0;
    }
    const g = this.group;
    this.slide.set(this.out);

    for (const cap of this.allCaps) {
      if (cap.pending && this.clock >= cap.at) this.look(cap, cap.pending);
      // pressed it stops dead, let go it springs back
      cap.group.position.y = Math.min(this.slide.limit, cap.y.step(cap.ty, dt));
      // Bring the glaze to its full colour while the plunger is rising.
      cap.face.step(dt, cap.pressed || cap.ty === HOVER_LIFT ? 24 : undefined);
      // the light under it eases to its level, and flares in the colour of a front passing over it
      cap.curI = approach(cap.curI, cap.baseI, 12, dt);
      const lit = this.light.at(cap.x, this.tint);
      cap.face.flare(this.tint, lit * 0.5);
      cap.under.color.value.copy(cap.baseColor).lerp(this.tint, Math.min(1, lit));
      cap.under.intensity.value = cap.curI + lit * 4.5;
      cap.face.foot(cap.under.color.value, cap.under.intensity.value * 0.32);
    }
    if (g.visible) {
      this.bank.update(this.caps);
      for (let i = 0; i < this.caps.length; i++) {
        const ink = this.caps[i]!.face.whiteInk;
        const print = this.prints[i]!;
        if (ink !== print.whiteInk) {
          print.el.classList.toggle('vk-reverse', ink);
          print.whiteInk = ink;
        }
      }
    }
    const plate = this.light.at(ID_X, this.tint);
    this.idFace.flare(this.tint, plate * 0.34);
    this.idBar.color.value.lerp(this.idTint, 1 - Math.exp(-10 * dt));
    this.idBar.intensity.value = approach(this.idBar.intensity.value, this.idLit ? 1.9 : 0.08, 8, dt) + plate * 0.4;
    this.idFace.step(dt);
  }

  /**
   * The print's state: up once the drawer is home (it condenses out of a front of light from the seat's end), into
   * light before the drawer leaves, gone at once when the deck steps aside.
   */
  private stage(on: boolean): void {
    if (!on) {
      if (this.lit || this.leaving) {
        this.lit = this.leaving = false;
        this.everyFlux((f) => f.settle());
        delete this.root.dataset.deck;
      }
      return;
    }
    const seat = this.shownSeat ?? 0;
    const light = SEAT_LIGHT[seat];
    // the light comes from the seat's end of the deck, and goes back there
    const dir = seat === 1 ? -1 : 1;
    if (this.want === 1) {
      // the light sets off as the drawer settles (it slows into its last centimetres)
      if (this.leaving || (!this.lit && this.out > 0.86)) {
        this.leaving = false;
        this.lit = true;
        this.root.dataset.deck = '1';
        const front: FrontSpec = { x0: -dir * END_X, dir: dir as 1 | -1, speed: 26, from: light, strength: 1.1 };
        this.light.launch(front);
        this.everyFlux((f, x) => f.arrive(DeckLight.arrival(front, x) ?? 0, this.passOf(front, x)));
      }
      return;
    }
    if (this.lit && !this.leaving) {
      this.leaving = true;
      const calm = calmMotion();
      this.leaveAt = this.clock + (calm ? 0 : LEAVE_HOLD);
      this.goneAt = this.clock;
      this.root.dataset.deck = 'out';
      // a quick wipe back towards the seat's end
      const front: FrontSpec = { x0: dir * END_X, dir: -dir as 1 | -1, speed: 70, from: light, strength: 0.35 };
      this.light.launch(front);
      this.everyFlux((f, x) => {
        const at = DeckLight.arrival(front, x) ?? 0;
        f.leave(at, this.passOf(front, x));
        if (!calm) this.goneAt = Math.max(this.goneAt, this.clock + at + LEAVE_MS / 1000);
      });
      for (const cap of this.allCaps) {
        cap.at = 0;
        if (cap.pending) this.look(cap, cap.pending);
      }
    } else if (this.leaving && this.clock >= this.goneAt) {
      this.leaving = false;
      this.lit = false;
      delete this.root.dataset.deck;
      // The parent now hides the print. Drop the forwards-filled filter animations
      // so their surfaces need not stay attached during the next cinematic.
      this.everyFlux((f) => f.settle());
    }
  }

  private everyFlux(fn: (f: PrintFlux, x: number) => void): void {
    fn(this.idFlux, ID_X);
    this.prints.forEach((p, i) => fn(p.flux, this.caps[i]!.x));
    this.actionFlux(fn);
  }

  /** One full key in draft, two half keys in swap. Clear the old face's held leave animation. */
  private actionFlux(fn: (f: PrintFlux, x: number) => void): void {
    const swap = this.shownMode === 'swap';
    this.actFlux.forEach((flux, i) => {
      if ((i > 0) === swap) fn(flux, ACT_X);
      else flux.settle();
    });
  }

  /** Pin the prints to the surfaces, for the camera given to `setView`. */
  place(on: boolean, ox: number, oy: number): void {
    if (!on) {
      for (const pin of this.pins) pin.release();
      return;
    }
    if (!this.group.visible) return;
    this.group.updateWorldMatrix(false, false);
    for (const pin of this.pins) pin.place(ox, oy);
  }
}
