import * as THREE from 'three/webgpu';
import type { BouncePanel } from '../../engine/Bounce';
import { duelAnchor } from '../../engine/layout';
import type { Duel } from '../hud/Duel';
import { flag, h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { inkIcon, playerGlyph, type IconName } from '../hud/glyphs';
import { isCalm } from '../hud/motion';
import { Enamel, blasted, brass, graphite, lens, rubber, steel, type Lens } from './finishes';
import { Pin, SEAT_LIGHT, Spring } from './kit';
import { Assembly, arc, clipped, finish, grow, loft, moulding, rounded } from './machining';

/** the enamelled plate */
const GW = 1.0;
const GH = 0.38;
/** from its edge to the outside of its bezel, and the housing beyond it */
const SEAT_GAP = 0.035;
const RAIL = 0.08;
const PX: [number, number] = [500, 190];
/** print pixels per world unit (the same on both axes) */
const PPU = PX[0] / GW;
/** The drums' window on the print (px): towards the centre of the table, so the two figures stand side by side. */
const WIN = { w: 242, h: 154, top: 18, edge: 18 } as const;
/** Brass bezel round the window: its width and how far it stands off the plate. */
const BEZEL = { w: 0.018, h: 0.009 } as const;
/** In front of its slab's duel anchor: it stands under the slab, its top just below the slab's foot in the lens. */
const AHEAD = 0.5;
const UP = 0.02;
const DOWN = -1.15;
/** Graphite enamel of the plate: by state (the seat's colour is the lamp's, the tab's and the light it gives). */
const PLATE = { live: '#2B2E34', win: '#332F28', lose: '#1A1C20' } as const;
const GOLD_LAMP = '#FFD27A';

interface Unit {
  group: THREE.Group;
  face: Enamel;
  lamp: Lens;
  el: HTMLElement;
  name: HTMLElement;
  /** the window the drums turn in */
  drums: HTMLElement;
  /** one figure per drum, integer drums first */
  digits: HTMLElement[];
  /** drums in the window: integer drums '.' tenths drums */
  layout: string;
  parts: HTMLElement;
  pin: Pin;
  body: THREE.Object3D;
  /** light its lamp gives the table, and its colour */
  shine: number;
  glow: THREE.Color;
  sig: string;
  shownNum: string;
  shownParts: string;
  lastChip: Element | null;
}

const PART_ICON: Record<string, IconName> = { 'is-synergy': 'link', 'is-captain': 'crown', 'is-modifier': 'flame' };

/**
 * The showdown's counters: two drum counters that rise out of the table under the duelling slabs, one per seat. A
 * plate of graphite enamel bedded in rubber inside a brass bezel and a graphite housing, a brass-framed window
 * towards the centre where the figure turns on black drums (the two figures side by side across the table), and on
 * the outer side the seat's tab, the slab's name and the bonuses as they land; a light guide along the foot in the
 * seat's colour. The slabs above them are the show: the counters are instruments, small and dark, and only their
 * figures are bright. The winner's figures and lamp turn gold, its tab takes the crown; the loser's go dim.
 *
 * The Duel (its flat readouts are hidden) keeps doing the counting, the sound and the announcements.
 */
export class DuelCounters {
  readonly prints: HTMLElement[];
  /** The enamelled plates, as lights for the table in front of them. */
  readonly panels: BouncePanel[];
  private readonly units: [Unit, Unit];
  private readonly rise = [new Spring(0, 1.8, 0.82), new Spring(0, 1.6, 0.82)] as const;
  private lit = false;

  constructor(scene: THREE.Scene, private readonly root: HTMLElement) {
    const make = (p: 0 | 1): Unit => {
      const group = new THREE.Group();
      group.name = `DuelCounter${p + 1}`;
      const sign = p === 0 ? -1 : 1;
      const anchor = duelAnchor(p);
      group.position.set(anchor.x, DOWN, anchor.z + AHEAD);
      // lean back and turn a little towards the centre: it faces the low camera of the showdown
      group.rotation.set(-0.3, -sign * 0.2, 0, 'YXZ');
      group.visible = false;
      const cy = GH / 2 + RAIL + 0.1;
      const metal = new Assembly();
      const pocket = clipped(GW + 2 * SEAT_GAP, GH + 2 * SEAT_GAP, 0.06, 0.02);
      const plan = clipped(GW + 2 * (SEAT_GAP + RAIL), GH + 2 * (SEAT_GAP + RAIL), 0.13, 0.03);
      metal.add(
        loft(plan, [[-0.04, -0.26, 0.4], [0, -0.22, 0.7], [0, -0.05, 0.9], ...arc(-0.02, -0.046, 0.02, 0, 70, 4), [-0.034, -0.024, 0.5], [-0.04, -0.012, 0.7], ...arc(-0.052, -0.012, 0.012, 20, 90, 3)], { cap: true }),
        graphite(),
        0,
        cy,
      );
      metal.add(moulding(pocket, 0.03, 0.022), brass(), 0, cy);
      metal.add(loft(grow(pocket, -0.018), [[0, 0.001, 0.6], [-0.02, 0.0025, 0.6]], { cap: true }), rubber(), 0, cy);
      const x = GW / 2 + SEAT_GAP + RAIL * 0.48;
      const z = GH / 2 + SEAT_GAP + RAIL * 0.48;
      metal.screws([[-x + 0.07, cy + z], [x - 0.07, cy + z], [-x + 0.07, cy - z], [x - 0.07, cy - z]], 0.02, graphite(), steel());
      // the foot: a column the housing turns on, in a collar at the table
      const turned = (r: number, len: number, at: number): void => {
        metal.add(finish(new THREE.CylinderGeometry(r, r, len, 32)), steel(), 0, at, -0.14);
      };
      turned(0.1, 0.7, -0.16);
      turned(0.17, 0.05, 0.05);
      metal.add(loft(rounded(GW * 0.62, 0.2, 0.04), [[0, -0.28, 0.4], [0, -0.07, 0.8], [-0.02, -0.05, 1]], { cap: true }), graphite(), 0, 0.12);

      // the drums' window: a brass bezel standing on the plate round the print's window (towards the centre)
      const winX = -sign * ((PX[0] - WIN.edge - WIN.w / 2 - PX[0] / 2) / PPU);
      const winY = (PX[1] / 2 - WIN.top - WIN.h / 2) / PPU;
      const bezel = rounded(WIN.w / PPU + 2 * BEZEL.w, WIN.h / PPU + 2 * BEZEL.w, 0.02);
      metal.add(moulding(bezel, BEZEL.w, BEZEL.h), brass(), winX, cy + winY, 0.011);

      const face = new Enamel({ color: PLATE.live, glow: 0.12 }, 'z', GH / 2);
      const body = new THREE.Group();
      body.position.set(0, cy, 0.01);
      group.add(body);
      const plate = new THREE.Mesh(
        loft(grow(pocket, -SEAT_GAP), [[0, -0.01, 0.3], ...arc(-0.009, -0.009, 0.009, 0, 90, 4, 0.92), [-0.03, 0, 0.95], [-0.1, 0, 1]], { cap: true }),
        face.material,
      );
      plate.receiveShadow = true;
      body.add(plate);

      // the light guide along the foot, let into the rail
      const lamp = lens(SEAT_LIGHT[p], 1.4);
      const guide = rounded(GW * 0.72, 0.034, 0.016);
      const ly = cy - GH / 2 - SEAT_GAP - RAIL * 0.46;
      metal.add(loft(grow(guide, 0.011), [[0.003, 0, 0.9], [-0.002, 0.003, 1], [-0.011, 0.001, 0.2], [-0.02, 0.001, 0.1]], { cap: true }), blasted(), 0, ly, 0.0005);
      metal.add(loft(guide, [[0, 0, 0.25], ...arc(-0.016, 0, 0.016, 0, 88, 7, 1, 0.7).map(([d, q], i): [number, number, number] => [d, q, 0.35 + (0.65 * i) / 7])], { cap: true }), lamp.material, 0, ly, 0.002);
      metal.into(group, true, 2.8);
      scene.add(group);

      const name = h('span', 'vd__name');
      const drums = h('div', 'vd__drums va-num');
      const parts = h('div', 'vd__parts');
      const crown = inkIcon('crown');
      crown.classList.add('vd__crown');
      const el = h(
        'div',
        `va-print vd is-p${p + 1}`,
        { 'aria-hidden': 'true' },
        h('div', 'vd__id', null, h('div', 'vd__head', null, h('span', 'vd__seat', null, playerGlyph(p), crown), name), parts),
        drums,
      );
      const glow = new THREE.Color(SEAT_LIGHT[p]);
      const pin = new Pin(el, body, GW, GH, PX[0], PX[1], 'xy', 0.002);
      return { group, face, lamp, el, name, drums, digits: [], layout: '', parts, pin, body, shine: 0.3, glow, sig: '', shownNum: '', shownParts: '', lastChip: null };
    };
    this.units = [make(0), make(1)];
    this.prints = this.units.map((u) => u.el);
    // the light the counters give the table is their lamp's, low: they are not screens
    this.panels = this.units.map((u) => ({ plane: u.body, w: GW, h: GH, color: u.glow, level: () => u.shine }));
  }

  step(dt: number, duel: Duel, on: boolean): void {
    const want = on && duel.live ? 1 : 0;
    const calm = isCalm();
    for (const p of [0, 1] as const) {
      const u = this.units[p];
      const k = this.rise[p].step(want, dt);
      const sign = p === 0 ? -1 : 1;
      u.group.visible = k > 0.002;
      u.group.position.y = DOWN + (UP - DOWN) * k;
      // they come up turned away and swing to face the lens
      u.group.rotation.set(-0.3, -sign * (0.2 - (calm ? 0 : 0.7 * (1 - k))), 0, 'YXZ');
      u.face.step(dt, 10);
      if (!want) continue;
      const card = duel.cards[p];
      const win = card.root.classList.contains('is-win');
      const lose = card.root.classList.contains('is-lose');
      const sig = `${duel.names[p]}|${win}|${lose}`;
      if (sig !== u.sig) {
        u.sig = sig;
        u.shine = lose ? 0 : win ? 0.55 : 0.3;
        u.glow.set(win ? GOLD_LAMP : SEAT_LIGHT[p]);
        u.face.paint({ color: lose ? PLATE.lose : win ? PLATE.win : PLATE.live, glow: win ? 0.2 : 0.12 });
        u.lamp.color.value.set(win ? GOLD_LAMP : SEAT_LIGHT[p]);
        u.lamp.intensity.value = win ? 5 : lose ? 0.1 : 2.2;
        flag(u.el, 'is-win', win);
        flag(u.el, 'is-lose', lose);
        fitText(u.name, duel.names[p], { lines: 2, min: 0.8, min2: 0.8, minPx: 21 });
      }
      const num = card.num.textContent ?? '';
      if (num !== u.shownNum) {
        u.shownNum = num;
        this.turn(u, num);
      }
      this.bonuses(u, card.parts);
    }
    const lit = want === 1 && this.rise[0].x > 0.9;
    if (lit !== this.lit) {
      this.lit = lit;
      if (lit) this.root.dataset.counters = '1';
      else delete this.root.dataset.counters;
    }
  }

  /** The bonus chips, as the Duel adds them. */
  private bonuses(u: Unit, from: HTMLElement): void {
    // Duel only appends immutable chips or replaces the entire set between rounds.
    const last = from.lastElementChild;
    if (last === u.lastChip) return;
    u.lastChip = last;
    const list = [...from.children];
    const sig = list.map((c) => c.textContent).join('|');
    if (sig === u.shownParts) return;
    const grew = sig.length > u.shownParts.length;
    u.shownParts = sig;
    u.parts.replaceChildren(
      ...list.map((c) => {
        const kind = Object.keys(PART_ICON).find((x) => c.classList.contains(x));
        const b = c.querySelector('b')?.textContent ?? '';
        const word = (c.textContent ?? '').replace(b, '').trim();
        return h('span', 'vd__chip', null, inkIcon(kind ? PART_ICON[kind]! : 'star'), b ? h('b', 'va-num', { text: b }) : null, h('span', '', { text: word }));
      }),
    );
    if (grew && !isCalm()) {
      u.drums.animate([{ transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.1)' });
      u.parts.lastElementChild?.animate([{ transform: 'translateY(16px) scale(0.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.1)' });
    }
  }

  /**
   * The figure on the drums: at least three integer drums (the empty ones blank, as on a meter that has not got
   * there), and after a brass point the tenths on an ivory drum (the spareggio counts in tenths). A drum whose figure
   * changes turns to it, the new figure coming up from below.
   */
  private turn(u: Unit, text: string): void {
    const [int = '', dec = ''] = text.split('.');
    const whole = int.replace(/\D/g, '');
    const n = Math.max(3, whole.length);
    const layout = `${n}.${dec.length}`;
    if (layout !== u.layout) {
      u.layout = layout;
      u.digits = [];
      const drum = (cls: string): HTMLElement => {
        const d = h('span', 'vd__digit');
        u.digits.push(d);
        return h('span', cls, null, d);
      };
      const cells: HTMLElement[] = [];
      for (let i = 0; i < n; i++) cells.push(drum('vd__drum'));
      if (dec) {
        cells.push(h('span', 'vd__point'));
        for (let i = 0; i < dec.length; i++) cells.push(drum('vd__drum is-tenths'));
      }
      flag(u.drums, 'has-point', dec.length > 0);
      u.drums.replaceChildren(...cells);
    }
    const figures = [...whole.padStart(n, ' '), ...dec];
    const roll = !isCalm();
    figures.forEach((ch, i) => {
      const d = u.digits[i];
      if (!d) return;
      const v = ch === ' ' ? '' : ch;
      if (d.textContent === v) return;
      setText(d, v);
      flag(d.parentElement!, 'is-blank', v === '');
      if (roll && v) d.animate([{ transform: 'translateY(58%)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 120, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
    });
  }

  place(on: boolean, ox: number, oy: number): void {
    for (const u of this.units) {
      if (!on || !u.group.visible) continue;
      u.group.updateWorldMatrix(false, false);
      u.pin.place(ox, oy);
    }
  }
}
