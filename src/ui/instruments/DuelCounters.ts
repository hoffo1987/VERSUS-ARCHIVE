import * as THREE from 'three/webgpu';
import { darkSteelMaterial, emissiveMaterial, gunmetalMaterial, type EmissiveHandle } from '../../engine/materials';
import type { BouncePanel } from '../../engine/Bounce';
import type { Duel } from '../hud/Duel';
import { flag, h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { inkIcon, playerGlyph, type IconName } from '../hud/glyphs';
import { isCalm } from '../hud/motion';
import { COAL, Enamel, Pin, SEAT, SEAT_LIGHT, approach, frame, metal, plate } from './kit';

const PW = 1.46;
const PH = 0.9;
const GW = 1.32;
const GH = 0.76;
const PX: [number, number] = [528, 304];
const UP = 0.02;
const DOWN = -1.15;

interface Unit {
  group: THREE.Group;
  face: Enamel;
  lamp: EmissiveHandle;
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
 * seat, each a plate enamelled in its seat's colour inside a gunmetal housing. On it the slab's name, the figure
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
  private rise = 0;
  private lit = false;

  constructor(scene: THREE.Scene, private readonly root: HTMLElement) {
    const chassis = gunmetalMaterial();
    const steel = darkSteelMaterial();
    const brass = metal('#9C7E49', 0.5);
    const make = (p: 0 | 1): Unit => {
      const group = new THREE.Group();
      group.name = `DuelCounter${p + 1}`;
      const sign = p === 0 ? -1 : 1;
      group.position.set(sign * 2.0, DOWN, 1.5);
      // lean back and turn a little towards the centre: it faces the low camera of the showdown
      group.rotation.set(-0.3, -sign * 0.2, 0, 'YXZ');
      group.visible = false;
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): void => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      };
      const cy = PH / 2 + 0.08;
      add(plate(PW, PH, 0.2, 0.1, 0.022), chassis, 0, cy, 0);
      add(new THREE.BoxGeometry(PW - 0.3, 0.5, 0.3), steel, 0, -0.1, -0.16);
      add(frame(GW + 0.05, GH + 0.05, 0.025, 0.016, 0.03), brass, 0, cy, 0);
      const face = new Enamel(SEAT[p], 0.8, 'z');
      const body = new THREE.Group();
      body.position.set(0, cy, 0.01);
      group.add(body);
      body.add(new THREE.Mesh(plate(GW, GH, 0.02, 0.035, 0.006), face.material));
      const lamp = emissiveMaterial(SEAT_LIGHT[p], 1.4);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(PW - 0.3, 0.02, 0.03), lamp.material);
      strip.position.set(0, cy - PH / 2 + 0.032, 0.012);
      group.add(strip);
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
    this.rise = approach(this.rise, want, want ? 8 : 13, dt);
    if (Math.abs(this.rise - want) < 0.0006) this.rise = want;
    const k = this.rise;
    for (const p of [0, 1] as const) {
      const u = this.units[p];
      u.group.visible = k > 0.002;
      u.group.position.y = DOWN + (UP - DOWN) * (k * k * (3 - 2 * k));
      u.face.step(dt, 10);
      if (!want) continue;
      const card = duel.cards[p];
      const win = card.root.classList.contains('is-win');
      const lose = card.root.classList.contains('is-lose');
      u.shine = lose ? 0 : win ? 1.6 : 1.2;
      if (lose) u.face.paint(COAL, 0.2);
      else u.face.paint(SEAT[p], win ? 1.0 : 0.8);
      u.lamp.color.value.set(win ? '#FFD27A' : SEAT_LIGHT[p]);
      u.lamp.intensity.value = win ? 5 : lose ? 0.2 : 1.4;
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
    const lit = want === 1 && k > 0.9;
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
