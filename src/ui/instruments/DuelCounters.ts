import * as THREE from 'three/webgpu';
import type { BouncePanel } from '../../engine/Bounce';
import type { Duel } from '../hud/Duel';
import { flag, h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { inkIcon, playerGlyph, type IconName } from '../hud/glyphs';
import { isCalm } from '../hud/motion';
import { Enamel, blasted, brass, graphite, lens, rubber, steel, type Lens } from './finishes';
import { COAL, Pin, SEAT, SEAT_LIGHT, Spring } from './kit';
import { Assembly, arc, clipped, finish, grow, loft, moulding, rounded } from './machining';

/** the enamelled plate */
const GW = 1.32;
const GH = 0.76;
/** from its edge to the outside of its bezel, and the housing beyond it */
const SEAT_GAP = 0.04;
const RAIL = 0.1;
const PX: [number, number] = [528, 304];
const UP = 0.02;
const DOWN = -1.15;

interface Unit {
  group: THREE.Group;
  face: Enamel;
  lamp: Lens;
  el: HTMLElement;
  name: HTMLElement;
  num: HTMLElement;
  parts: HTMLElement;
  pin: Pin;
  body: THREE.Object3D;
  /** light its plate gives */
  shine: number;
  sig: string;
  shownNum: string;
  shownParts: string;
}

const PART_ICON: Record<string, IconName> = { 'is-synergy': 'link', 'is-captain': 'crown', 'is-modifier': 'flame' };

/**
 * The showdown's counters: two instruments that rise out of the table in front of the duelling slabs, one per
 * seat, each a plate enamelled in its seat's colour, bedded in rubber inside a brass bezel and a graphite housing,
 * with a light guide along its foot. On it the slab's name, the figure
 * that counts up, the bonuses as they land. The winner's plate burns brighter and takes a gold lamp; the loser's
 * goes dark.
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
      group.position.set(sign * 2.0, DOWN, 1.5);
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

      const face = new Enamel({ color: SEAT[p], glow: 0.8 }, 'z', GH / 2);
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
      const num = h('div', 'vd__num va-num');
      const parts = h('div', 'vd__parts');
      const el = h(
        'div',
        `va-print vd is-p${p + 1}`,
        { 'aria-hidden': 'true' },
        h('div', 'vd__head', null, playerGlyph(p), name),
        num,
        parts,
        h('div', 'vd__win', null, inkIcon('crown')),
      );
      return { group, face, lamp, el, name, num, parts, pin: new Pin(el, body, GW, GH, PX[0], PX[1], 'xy', 0.002), body, shine: 1.2, sig: '', shownNum: '', shownParts: '' };
    };
    this.units = [make(0), make(1)];
    this.prints = this.units.map((u) => u.el);
    this.panels = this.units.map((u, p) => ({ plane: u.body, w: GW, h: GH, color: new THREE.Color(SEAT[p as 0 | 1]), level: () => u.shine }));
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
      u.shine = lose ? 0 : win ? 1.6 : 1.2;
      if (lose) u.face.paint({ color: COAL, glow: 0.3 });
      else u.face.paint({ color: SEAT[p], glow: win ? 1.0 : 0.8 });
      u.lamp.color.value.set(win ? '#FFD27A' : SEAT_LIGHT[p]);
      u.lamp.intensity.value = win ? 6 : lose ? 0.1 : 2.2;
      const sig = `${duel.names[p]}|${win}|${lose}`;
      if (sig !== u.sig) {
        u.sig = sig;
        flag(u.el, 'is-win', win);
        flag(u.el, 'is-lose', lose);
        fitText(u.name, duel.names[p], { lines: 1, min: 0.6, minPx: 18 });
      }
      const num = card.num.textContent ?? '';
      if (num !== u.shownNum) {
        u.shownNum = num;
        setText(u.num, num);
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
      u.num.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.1)' });
      u.parts.lastElementChild?.animate([{ transform: 'translateY(16px) scale(0.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.1)' });
    }
  }

  place(on: boolean, ox: number, oy: number): void {
    for (const u of this.units) {
      if (!on || !u.group.visible) continue;
      u.group.updateMatrixWorld(true);
      u.pin.place(ox, oy);
    }
  }
}
