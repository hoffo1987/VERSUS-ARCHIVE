import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { emissiveMaterial, type EmissiveHandle } from '../../engine/materials';
import { TABLE, type PlayerId } from '../../engine/layout';
import { bioSeal, type BioTarget } from '../hud/Bio';
import { flag, h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { CAT_ICONS, inkIcon } from '../hud/glyphs';
import type { ConsoleKey, ConsoleState } from '../hud/Scheda';
import { CAT_WORDS } from '../hud/vocab';
import { BRASS, COAL, DARK, Enamel, IVORY, Pin, SEAT, SEAT_LIGHT, approach, frame, lieDown, metal, plate } from './kit';

/** What each category is about, in two or three words: printed on a key nobody faces yet. */
const CAT_HINT = ['Forza bruta', 'Scatto e riflessi', 'Poteri speciali', 'Incassa e rigenera', 'Tattica e genio', 'Tecnica e armi', 'Aura e spareggio'] as const;

/* ── the drawer, in world units (1 = 10 cm) ── */
const TRAY_W = 15.9;
const TRAY_D = 1.92;
const KEY_W = 1.36;
const KEY_D = 1.54;
const KEY_GAP = 0.085;
const KEYS_X0 = -4.15 + KEY_W / 2;
const ROW_Z = 0.93;
const ID_W = 3.42;
const ID_X = -6.02;
const ACT_W = 1.69;
const ACT_X = 6.885;
const HALF_D = 0.725;
/** height of a cap's top face over its group's origin */
const CAP_TOP = 0.2;
/** how far the drawer travels out of the fascia */
const TRAVEL = 2.1;

/* ── the artboards, in CSS px (170 px to the unit: about 1.5 × what a 1080p screen shows) ── */
const KEY_PX: [number, number] = [232, 262];
const ID_PX: [number, number] = [582, 262];
const ACT_PX: [number, number] = [288, 262];
const HALF_PX: [number, number] = [288, 124];

interface Cap {
  group: THREE.Group;
  face: Enamel;
  under: EmissiveHandle;
  /** the light's body, on the bed of the drawer */
  pool: THREE.Mesh;
  y: number;
  ty: number;
  pressed: boolean;
}

interface KeyPrint {
  el: HTMLElement;
  face: HTMLImageElement;
  who: HTMLSpanElement;
  syn: HTMLSpanElement;
  synText: HTMLElement;
  foot: HTMLSpanElement;
  av: HTMLImageElement;
  vs: HTMLSpanElement;
  pick: HTMLSpanElement;
  sig: string;
}

/** The controls of the console, which the deck lays on its caps. */
export interface DeckControls {
  keys: HTMLElement[];
  reroll: HTMLElement;
  confirm: HTMLElement;
  pass: HTMLElement;
}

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
  private state: ConsoleState | null = null;
  private idSig = '';
  private out = 0;
  private want = 0;
  private lit = false;
  private readonly restZ = TABLE.maxZ + 0.02;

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

    // satin metals: the side lamps look straight down on the drawer, a polished one would flare around the print
    const chassis = metal('#343A42', 0.62);
    const steel = metal('#15171B', 0.8);
    const brass = metal('#8F7443', 0.62);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = g): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // the drawer: a tray with cut front corners, a dark steel bed, a brass rail on its front edge
    add(lieDown(plate(TRAY_W, TRAY_D, 0.18, [0, 0, 0.26, 0.26], 0.022)), chassis, 0, 0, TRAY_D / 2);
    add(new THREE.BoxGeometry(TRAY_W - 0.4, 0.012, TRAY_D - 0.2), steel, 0, 0.004, TRAY_D / 2 - 0.01);
    add(new THREE.BoxGeometry(TRAY_W - 0.8, 0.026, 0.03), brass, 0, 0.012, TRAY_D - 0.06);

    const capOf = (x: number, z: number, w: number, d: number): Cap => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      g.add(group);
      const face = new Enamel(DARK, 0.2, 'y');
      add(new RoundedBoxGeometry(w, 0.3, d, 5, 0.062), face.material, 0, CAP_TOP - 0.15, 0, group);
      // the light under the cap, spilling around its foot
      const under = emissiveMaterial(SEAT_LIGHT[0], 0.1);
      const pool = new THREE.Mesh(lieDown(plate(w + 0.05, d + 0.05, 0.01, 0.05, 0.002)), under.material);
      pool.position.set(x, 0.014, z);
      g.add(pool);
      return { group, face, under, pool, y: 0, ty: 0, pressed: false };
    };

    /* ── the seven keys ── */
    for (let i = 0; i < 7; i++) {
      const cap = capOf(KEYS_X0 + i * (KEY_W + KEY_GAP), ROW_Z, KEY_W, KEY_D);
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
      el.appendChild(print);
      this.prints.push({ el, face, who, syn, synText, foot, av, vs, pick, sig: '' });
      this.pins.push(new Pin(el, cap.group, KEY_W, KEY_D, KEY_PX[0], KEY_PX[1], 'xz', CAP_TOP));
    }

    /* ── the action keys ── */
    this.act = capOf(ACT_X, ROW_Z, ACT_W, KEY_D);
    this.actA = capOf(ACT_X, ROW_Z - KEY_D / 2 + HALF_D / 2, ACT_W, HALF_D);
    this.actB = capOf(ACT_X, ROW_Z + KEY_D / 2 - HALF_D / 2, ACT_W, HALF_D);
    this.left = h('span', 'vk-act__left');
    controls.reroll.appendChild(h('span', 'vk-act', { 'aria-hidden': 'true' }, inkIcon('reroll'), h('span', 'vk-act__word', { text: 'Cambia' }), this.left, h('kbd', '', { text: 'R' })));
    controls.confirm.appendChild(h('span', 'vk-act is-row', { 'aria-hidden': 'true' }, inkIcon('swap'), h('span', 'vk-act__word', { text: 'Scambia' }), h('kbd', '', { text: '↵' })));
    controls.pass.appendChild(h('span', 'vk-act is-row', { 'aria-hidden': 'true' }, inkIcon('chevron'), h('span', 'vk-act__word', { text: 'Salta' }), h('kbd', '', { text: 'P' })));
    this.pins.push(
      new Pin(controls.reroll, this.act.group, ACT_W, KEY_D, ACT_PX[0], ACT_PX[1], 'xz', CAP_TOP),
      new Pin(controls.confirm, this.actA.group, ACT_W, HALF_D, HALF_PX[0], HALF_PX[1], 'xz', CAP_TOP),
      new Pin(controls.pass, this.actB.group, ACT_W, HALF_D, HALF_PX[0], HALF_PX[1], 'xz', CAP_TOP),
    );

    /* ── the dossier plate ── */
    const idBody = new THREE.Group();
    idBody.position.set(ID_X, 0, ROW_Z);
    g.add(idBody);
    add(lieDown(plate(ID_W, KEY_D, 0.05, 0.05, 0.01)), new Enamel('#14161B', 0.7, 'y').material, 0, 0.06, 0, idBody);
    add(lieDown(frame(ID_W + 0.09, KEY_D + 0.09, 0.045, 0.072, 0.07)), brass, 0, 0, 0, idBody);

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
    this.ident = h('div', 'va-print vid', null, h('div', 'vid__pic', null, idPhoto), column, seal);
    this.pins.push(new Pin(this.ident, idBody, ID_W, KEY_D, ID_PX[0], ID_PX[1], 'xz', 0.062));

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

    s.keys.forEach((k, i) => {
      const cap = this.caps[i]!;
      const filled = !!k.who;
      const picked = k.pick > 0;
      const sunk = k.taken && !swap;
      const hot = !sunk && (k.hover || (cap.pressed && k.enabled));
      cap.ty = cap.pressed && k.enabled ? -0.06 : picked ? 0.1 : hot ? 0.08 : sunk ? -0.1 : 0;
      if (picked) cap.face.paint(BRASS, 0.85);
      else if (hot) cap.face.paint(seat, 0.95);
      else if (filled) cap.face.paint(sunk ? COAL : DARK, 0.5);
      else cap.face.paint(k.enabled ? IVORY : DARK, k.enabled ? 0.84 : 0.7);
      cap.under.color.value.set(picked ? '#FFD58A' : light);
      cap.under.intensity.value = picked || hot ? 2.6 : k.enabled ? 0.85 : 0.05;
      this.print(i, k, hot, filled, picked, swap);
    });

    // «Cambia» stays through the whole draft (dark when it cannot be used), the pair only in the final swap
    const can = !swap && s.reroll;
    this.key(this.act, !swap, can, true, light);
    const mine = swap && s.actionsShown;
    this.key(this.actA, swap, mine && s.confirm, true, light);
    this.key(this.actB, swap, mine, false, light);
    setText(this.left, s.rerolls > 0 ? `${s.rerolls} disponibile` : 'già usato');
    flag(this.controls.reroll, 'is-idle', !can);
    flag(this.controls.confirm, 'is-idle', !mine || !s.confirm);
    flag(this.controls.pass, 'is-idle', !mine);
    this.controls.confirm.inert = this.controls.pass.inert = !mine;
    const mode = swap ? 'swap' : 'draft';
    if (this.root.dataset.deckMode !== mode) this.root.dataset.deckMode = mode;

    this.dossier(s, swap);
  }

  private key(cap: Cap, shown: boolean, enabled: boolean, brass: boolean, light: string): void {
    cap.group.visible = shown;
    cap.pool.visible = shown;
    cap.ty = cap.pressed && enabled ? -0.06 : enabled ? 0.02 : -0.08;
    if (enabled) cap.face.paint(brass ? BRASS : IVORY, brass ? 0.8 : 0.84);
    else cap.face.paint(DARK, 0.5);
    cap.under.color.value.set(brass ? '#FFD58A' : light);
    cap.under.intensity.value = shown && enabled ? 0.8 : 0.05;
  }

  private print(i: number, k: ConsoleKey, hot: boolean, filled: boolean, picked: boolean, swap: boolean): void {
    const p = this.prints[i]!;
    const sig = `${k.enabled}|${hot}|${filled}|${picked ? k.pick : 0}|${swap}|${k.vs}|${k.vsFace}|${k.chip}|${k.neg}|${k.who}|${k.face}`;
    if (sig === p.sig) return;
    p.sig = sig;
    const c = p.el.classList;
    c.toggle('vk-on', k.enabled);
    c.toggle('vk-hot', hot);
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

  private dossier(s: ConsoleState, swap: boolean): void {
    const c = s.character;
    const waiting = s.mode === 'watch' || s.mode === 'sending' || (swap && !s.actionsShown);
    const sig = `${s.seat}|${c?.id ?? ''}|${s.prompt}|${s.tags.map((t) => t.text).join()}|${swap}|${waiting}`;
    if (sig === this.idSig) return;
    this.idSig = sig;
    const { id, ident } = this;
    ident.style.setProperty('--pc', SEAT_LIGHT[s.seat as PlayerId]);
    flag(ident, 'is-swap', swap);
    flag(ident, 'is-waiting', waiting);
    if (c) {
      ident.style.setProperty('--rc', c.color);
      photo(id.photo, c.thumb);
      setText(id.rarity, c.rarity);
      setText(id.series, c.series);
      fitText(id.name, c.name, { lines: 2, min: 0.74, min2: 0.6, minPx: 22, short: c.short });
    }
    id.tags.replaceChildren(...s.tags.map((t) => h('span', 'vid__tag', { style: `--sc:${t.color}` }, inkIcon('link'), h('span', '', { text: t.text }))));
    setText(id.ask, s.prompt);
    flag(id.dots, 'va-hidden', !waiting);
  }

  /** Press feedback from the controls on the caps. */
  press(which: number | 'act' | 'a' | 'b', down: boolean): void {
    const cap = which === 'act' ? this.act : which === 'a' ? this.actA : which === 'b' ? this.actB : this.caps[which];
    if (!cap || cap.pressed === down) return;
    cap.pressed = down;
    if (this.state) this.apply(this.state);
  }

  /** Slide the drawer, move the caps. `on`: the deck is the console in use. */
  step(dt: number, on: boolean): void {
    const want = on ? this.want : 0;
    this.out = approach(this.out, want, want > this.out ? 9 : 14, dt);
    if (Math.abs(this.out - want) < 0.0006) this.out = want;
    const g = this.group;
    g.visible = this.out > 0.002;
    g.position.z = this.restZ - TRAVEL * (1 - this.out);
    for (const cap of [...this.caps, this.act, this.actA, this.actB]) {
      cap.y = approach(cap.y, cap.ty, 24, dt);
      cap.group.position.y = cap.y;
      cap.face.step(dt);
    }
    // the print comes up when the drawer is home, and goes out the moment it starts to leave
    const lit = on && this.want === 1 && this.out > 0.94;
    if (lit !== this.lit) {
      this.lit = lit;
      if (lit) this.root.dataset.deck = '1';
      else delete this.root.dataset.deck;
    }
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
