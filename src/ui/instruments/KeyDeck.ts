import * as THREE from 'three/webgpu';
import { TABLE, type PlayerId } from '../../engine/layout';
import { bioSeal, type BioTarget } from '../hud/Bio';
import { flag, h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { CAT_ICONS, inkIcon } from '../hud/glyphs';
import type { ConsoleKey, ConsoleState } from '../hud/Scheda';
import { CAT_WORDS } from '../hud/vocab';
import { DeckLight, LEAVE_MS, PrintFlux, calmMotion, type FrontSpec, type Pass } from './DeckLight';
import { Enamel, blasted, brass, graphite, knurled, lens, rubber, steel, well, type Coat, type Lens } from './finishes';
import { BRASS, COAL, DARK, GOLD, IVORY, Pin, SEAT, SEAT_LIGHT, Spring, approach } from './kit';
import { Assembly, arc, clipped, grow, lieDown, loft, moulding, pierced, rounded, type Section } from './machining';

/** What each category is about, in two or three words: printed on a key nobody faces yet. */
const CAT_HINT = ['Forza bruta', 'Scatto e riflessi', 'Poteri speciali', 'Incassa e rigenera', 'Tattica e genio', 'Tecnica e armi', 'Aura e spareggio'] as const;

/* ── the drawer, in world units (1 = 10 cm) ── */
const TRAY_W = 16.1;
const TRAY_D = 1.98;
const KEY_W = 1.306;
const KEY_D = 1.475;
/** from one key to the next */
const PITCH = 1.446;
const KEYS_X0 = -3.47;
const ROW_Z = 0.91;
const ID_W = 3.3;
const ID_X = -6.0;
const ACT_W = 1.622;
const ACT_X = 6.88;
/** one of the two action keys of the final swap, and the space between their wells */
const HALF_D = 0.674;
/** height of a cap's top face over the deck it comes out of */
const CAP_TOP = 0.15;
/** the well around a cap: the gap all round it, how deep it goes, its lit chamfer */
const GAP = 0.026;
const WELL = 0.17;
const CHAMFER = 0.015;
/** the fillet of a cap's plan */
const CAP_R = 0.085;
/** how far the drawer travels out of the fascia */
const TRAVEL = 2.1;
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
const KEY_PX: [number, number] = [232, 262];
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
  face: Enamel;
  under: Lens;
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
  private readonly restZ = TABLE.maxZ + 0.02;
  private readonly tint = new THREE.Color();
  private readonly idTint = new THREE.Color('#B5B0A6');
  private idLit = false;

  constructor(
    scene: THREE.Scene,
    private readonly root: HTMLElement,
    private readonly controls: DeckControls,
    character: () => BioTarget | null,
  ) {
    const g = this.group;
    g.name = 'KeyDeck';
    g.position.set(0, -0.97, this.restZ - TRAVEL);
    g.rotation.x = 0.3;
    g.visible = false;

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
    const capOf = (x: number, z: number, w: number, d: number, own = true): Cap => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      g.add(group);
      const face = new Enamel({ color: DARK, glow: 0.2 }, 'y', d / 2);
      // a key cap: a tapered skirt, a rounded shoulder, a top dished by a hair
      const cap = new THREE.Mesh(
        lieDown(
          loft(
            rounded(w, d, CAP_R),
            [[0, -0.3, 0.1], [-0.004, -0.14, 0.42], [-0.013, -0.05, 0.88], ...arc(-0.052, -0.04, 0.04, 4, 90, 6), [-0.066, -0.0006, 1.04], [-0.095, -0.0042, 0.97], [-0.15, -0.0062, 1]],
            { cap: true, segs: 8 },
          ).translate(0, 0, CAP_TOP),
        ),
        face.material,
      );
      cap.castShadow = cap.receiveShadow = true;
      group.add(cap);
      // its well, lit from the foot: the light climbs the walls and dies on the chamfer
      const under = well(SEAT_LIGHT[0], 0.1);
      const section: Section = [[0, 0.0005, 0.2], [-CHAMFER, -CHAMFER, 0.62], [-CHAMFER, -WELL * 0.55, 0.86], [-CHAMFER, -WELL, 1], [-CHAMFER - 0.09, -WELL, 1]];
      const pool = new THREE.Mesh(lieDown(loft(rounded(w + 2 * (GAP + CHAMFER), d + 2 * (GAP + CHAMFER), CAP_R + GAP + CHAMFER), section, { segs: 8, crease: 20 })), under.material);
      pool.position.set(x, DECK_Y, z);
      pool.receiveShadow = true;
      g.add(pool);
      if (own) wells.push({ x, z, w, d });
      return { group, face, under, pool, x, y: new Spring(0, 9, 0.62), ty: 0, pressed: false, baseI: 0.1, curI: 0.1, baseColor: new THREE.Color(SEAT_LIGHT[0]), at: 0, pending: null };
    };

    /* ── the seven keys ── */
    for (let i = 0; i < 7; i++) {
      const cap = capOf(KEYS_X0 + i * PITCH, ROW_Z, KEY_W, KEY_D);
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
    parts.add(loft(grow(floor, -0.02), [[0, 0, 0.1], [-0.02, 0, 0.1]], { cap: true }), rubber(), 0, 0, DECK_Y - WELL - 0.002);
    // the pull: a knurled bar in the front lip, between two brass stops
    const [, py] = at(0, TRAY_D - 0.05);
    parts.add(loft(rounded(5.2, 0.052, 0.02), [[0, -0.02, 0.3], [0, 0.004, 0.8], [-0.008, 0.012, 1]], { cap: true }), knurled(), 0, py);
    for (const x of [-2.66, 2.66]) parts.add(loft(rounded(0.1, 0.056, 0.026), [[0, -0.02, 0.4], [0, 0.006, 0.9], [-0.008, 0.015, 1]], { cap: true }), brass(), x, py);
    // the screws that hold the inner deck down, in the land between the parts
    const back = 0.068;
    const front = TRAY_D - 0.07;
    parts.screws([at(-7.86, back), at(7.86, back), at(-4.28, back), at(5.97, back), at(-4.28, front), at(5.97, front), at(-7.74, front - 0.06), at(7.74, front - 0.06)], 0.026, graphite(), steel(), -0.001);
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

  /** Follow the console's state: what each cap says, and whether the drawer is out. */
  apply(s: ConsoleState): void {
    this.state = s;
    const live = s.shown && (s.mode === 'place' || s.mode === 'watch' || s.mode === 'sending' || s.mode === 'swap');
    this.want = live ? 1 : 0;
    if (!live) return;
    const p = s.seat as PlayerId;
    const seat = SEAT[p];
    const light = SEAT_LIGHT[p];
    const swap = s.mode === 'swap';
    this.root.style.setProperty('--rival', SEAT_LIGHT[p === 0 ? 1 : 0]);

    // what carries this frame's changes: the turn passing, the mode changing, or (null) each part on its own
    const mode = swap ? 'swap' : 'draft';
    const wave = this.waveFor(p, mode);
    if (wave) this.light.launch(wave);

    s.keys.forEach((k, i) => {
      const cap = this.caps[i]!;
      const filled = !!k.who;
      const picked = k.pick > 0;
      const sunk = k.taken && !swap;
      const hot = !sunk && (k.hover || (cap.pressed && k.enabled));
      const look: CapLook = {
        ty: cap.pressed && k.enabled ? -0.06 : picked ? 0.1 : hot ? 0.08 : sunk ? -0.1 : 0,
        coat: picked
          ? { color: BRASS, glow: 0.85, metal: 1 }
          : { color: hot ? seat : filled ? (sunk ? COAL : DARK) : k.enabled ? IVORY : DARK, glow: hot ? 0.95 : filled ? 0.5 : k.enabled ? 0.8 : 0.7 },
        under: picked ? '#FFD58A' : light,
        underI: picked || hot ? 5.2 : k.enabled ? 1.9 : 0.1,
      };
      const pr = this.prints[i]!;
      // the pointer never waits for the light
      pr.el.classList.toggle('vk-hot', hot);
      const csig = `${k.enabled}|${filled}|${picked ? k.pick : 0}|${swap}|${k.vs}|${k.vsFace}|${k.chip}|${k.neg}|${k.who}|${k.face}`;
      if (csig !== pr.csig) {
        const first = !pr.csig;
        pr.csig = csig;
        this.change(pr.flux, cap, first, wave, picked ? GOLD : light, () => this.print(i, k, filled, picked, swap));
      }
      this.look(cap, look);
    });

    // «Cambia» stays through the whole draft (dark when it cannot be used), the pair only in the final swap
    const can = !swap && s.reroll;
    const mine = swap && s.actionsShown;
    this.key(this.act, !swap, can, true, light);
    this.key(this.actA, swap, mine && s.confirm, true, light);
    this.key(this.actB, swap, mine, false, light);
    setText(this.left, s.rerolls > 0 ? `${s.rerolls} disponibile` : 'già usato');
    flag(this.controls.reroll, 'is-idle', !can);
    flag(this.controls.confirm, 'is-idle', !mine || !s.confirm);
    flag(this.controls.pass, 'is-idle', !mine);
    this.controls.confirm.inert = this.controls.pass.inert = !mine;
    if (this.root.dataset.deckMode !== mode) this.root.dataset.deckMode = mode;
    // the action keys' state never waits (it is what a click does): the light only passes over them
    const actSig = `${swap}|${can}|${mine}|${s.confirm}|${s.rerolls}`;
    if (actSig !== this.actSig) {
      const first = !this.actSig;
      this.actSig = actSig;
      if (!first && this.lit && !this.leaving) {
        const spec = wave ?? this.flashAt(ACT_X, light);
        const at = DeckLight.arrival(spec, ACT_X) ?? 0;
        for (const f of this.actFlux) f.flash(at, this.passOf(spec, ACT_X));
      }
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
    flux.change(apply, at, this.passOf(spec, x));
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
    this.look(cap, {
      ty: cap.pressed && enabled ? -0.06 : enabled ? 0.02 : -0.08,
      coat: enabled ? (brass ? { color: BRASS, glow: 0.95, metal: 1 } : { color: IVORY, glow: 0.8 }) : { color: DARK, glow: 0.5 },
      under: brass ? '#FFD58A' : light,
      underI: shown && enabled ? 1.7 : 0.1,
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
    photo(p.face, k.face);
    if (filled) fitText(p.who, k.who, { lines: 2, min: 0.86, min2: 0.7, minPx: 15 });
    flag(p.syn, 'va-hidden', !k.chip);
    flag(p.syn, 'is-neg', k.neg);
    setText(p.synText, k.chip);
    photo(p.av, k.vsFace);
    flag(p.foot, 'is-empty', !k.vs);
    fitText(p.vs, k.vs ? `vs ${k.vs}` : CAT_HINT[i]!, { lines: 2, min: 0.9, min2: 0.76, minPx: 15 });
    flag(p.pick, 'va-hidden', !picked);
    if (picked) setText(p.pick, String(k.pick));
  }

  private dossier(s: ConsoleState, swap: boolean, wave: FrontSpec | null, light: string): void {
    const c = s.character;
    const waiting = s.mode === 'watch' || s.mode === 'sending' || (swap && !s.actionsShown);
    const sig = `${s.seat}|${c?.id ?? ''}|${s.prompt}|${s.tags.map((t) => t.text).join()}|${swap}|${waiting}`;
    if (sig === this.idSig) return;
    const first = !this.idSig;
    this.idSig = sig;
    const tags = s.tags.map((t) => ({ ...t }));
    const prompt = s.prompt;
    const seat = s.seat as PlayerId;
    this.change(this.idFlux, null, first, wave, light, () => {
      const { id, ident } = this;
      ident.style.setProperty('--pc', SEAT_LIGHT[seat]);
      flag(ident, 'is-swap', swap);
      flag(ident, 'is-waiting', waiting);
      this.idLit = !!c && !swap;
      if (c) {
        ident.style.setProperty('--rc', c.color);
        this.idTint.set(c.color);
        photo(id.photo, c.thumb);
        setText(id.rarity, c.rarity);
        setText(id.series, c.series);
        fitText(id.name, c.name, { lines: 2, min: 0.74, min2: 0.6, minPx: 22, short: c.short });
      }
      id.tags.replaceChildren(...tags.map((t) => h('span', 'vid__tag', { style: `--sc:${t.color}` }, inkIcon('link'), h('span', '', { text: t.text }))));
      setText(id.ask, prompt);
      flag(id.dots, 'va-hidden', !waiting);
    });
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
    g.visible = this.out > 0.002;
    g.position.z = this.restZ - TRAVEL * (1 - Math.min(1.02, this.out));

    for (const cap of [...this.caps, this.act, this.actA, this.actB]) {
      if (cap.pending && this.clock >= cap.at) this.look(cap, cap.pending);
      // pressed it stops dead, let go it springs back
      cap.group.position.y = cap.y.step(cap.ty, dt);
      cap.face.step(dt);
      // the light under it eases to its level, and flares in the colour of a front passing over it
      cap.curI = approach(cap.curI, cap.baseI, 12, dt);
      const lit = this.light.at(cap.x, this.tint);
      cap.face.flare(this.tint, lit * 0.5);
      cap.under.color.value.copy(cap.baseColor).lerp(this.tint, Math.min(1, lit));
      cap.under.intensity.value = cap.curI + lit * 4.5;
      cap.face.foot(cap.under.color.value, cap.under.intensity.value * 0.5);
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
      for (const cap of [...this.caps, this.act, this.actA, this.actB]) {
        cap.at = 0;
        if (cap.pending) this.look(cap, cap.pending);
      }
    } else if (this.leaving && this.clock >= this.goneAt) {
      this.leaving = false;
      this.lit = false;
      delete this.root.dataset.deck;
    }
  }

  private everyFlux(fn: (f: PrintFlux, x: number) => void): void {
    fn(this.idFlux, ID_X);
    this.prints.forEach((p, i) => fn(p.flux, this.caps[i]!.x));
    for (const f of this.actFlux) fn(f, ACT_X);
  }

  /** Pin the prints to the surfaces, for the camera given to `setView`. */
  place(on: boolean, ox: number, oy: number): void {
    if (!on) {
      for (const pin of this.pins) pin.release();
      return;
    }
    if (!this.group.visible) return;
    this.group.updateMatrixWorld(true);
    for (const pin of this.pins) pin.place(ox, oy);
  }
}
