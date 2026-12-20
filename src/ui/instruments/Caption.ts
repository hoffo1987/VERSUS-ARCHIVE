import * as THREE from 'three/webgpu';
import { h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { isCalm } from '../hud/motion';
import type { ConsoleState } from '../hud/Scheda';
import { Enamel, blasted, brass, graphite, lens, rubber, steel, type Lens } from './finishes';
import { IVORY, Pin, Spring } from './kit';
import { Assembly, arc, clipped, finish, grow, loft, moulding, rounded } from './machining';

/** the ivory plate, and its artboard */
const W = 2.52;
const H = 0.733;
const PX: [number, number] = [980, 285];
/** what the housing adds around the plate: the cheeks at its sides, the rails above and below */
const CHEEK = 0.2;
const RAIL = 0.105;
/** from the plate's edge to the outside of its bezel: the moulding, and the line of rubber inside it */
const SEAT_GAP = 0.046;
const UP = 0.66;
const DOWN = -0.95;
const TILT = -0.62;

/**
 * The caption: the label of the piece on show, as in a museum. While a character makes its entrance an ivory plate
 * rises in front of the pedestal: rarity, name, where it comes from, its motto. During placement it folds
 * down over the table's plaque, keeping just the name and series next to the slab.
 *
 * The plate sits in a gasket inside a half-round brass bezel, in a graphite housing on two turned posts; in each
 * cheek of the housing a light guide burns in the colour of the rarity. It comes up leaning back and swings to face
 * the lens as it arrives.
 */
export class Caption {
  readonly el: HTMLElement;
  private readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly face = new Enamel({ color: IVORY, glow: 0.8 }, 'z', H / 2);
  private readonly bars: Lens;
  private readonly pin: Pin;
  private readonly name = h('div', 'vc__name');
  private readonly rarity = h('span', 'vc__rarity');
  private readonly series = h('span', 'vc__series');
  private readonly no = h('span', 'vc__no va-num');
  private readonly line = h('div', 'vc__line');
  private readonly rise = new Spring(0, 1.65, 1);
  private readonly swing = new Spring(1, 1.5, 0.62);
  private readonly fold = new Spring(0, 1.8, 1);
  private compact = false;
  private want = 0;
  private lit = false;
  private shown = '';

  constructor(scene: THREE.Scene, private readonly root: HTMLElement) {
    const g = this.group;
    g.name = 'Caption';
    g.position.set(0, DOWN, 2.05);
    g.rotation.x = TILT;
    g.visible = false;

    const parts = new Assembly();
    const plan = clipped(W + 2 * CHEEK, H + 2 * RAIL, 0.12, 0.03);
    const pocket = clipped(W + 2 * SEAT_GAP, H + 2 * SEAT_GAP, 0.055, 0.02);
    const y = H / 2;
    // the housing: eased edges, a turned-down step, then the land the bezel sits on
    parts.add(
      loft(plan, [[-0.03, -0.2, 0.4], [0, -0.17, 0.7], [0, -0.05, 0.9], ...arc(-0.016, -0.046, 0.016, 0, 70, 3), [-0.028, -0.026, 0.55], [-0.034, -0.012, 0.7], ...arc(-0.046, -0.012, 0.012, 20, 90, 3)], { cap: true }),
      graphite(),
      0,
      y,
    );
    // the bezel, the joint, the plate
    parts.add(moulding(pocket, 0.034, 0.024), brass(), 0, y);
    parts.add(loft(grow(pocket, -0.02), [[0, 0.001, 0.6], [-0.02, 0.0025, 0.6]], { cap: true }), rubber(), 0, y);
    // a light guide in each cheek, let into a groove, and the screws that hold the cheeks
    this.bars = lens('#B5B0A6', 1.6);
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 + CHEEK / 2 + 0.012);
      const rod = rounded(0.036, H * 0.5, 0.018);
      parts.add(loft(grow(rod, 0.014), [[0.004, 0, 0.9], [-0.002, 0.004, 1], [-0.012, 0.001, 0.2], [-0.02, 0.001, 0.1]], { cap: true }), blasted(), x, y, 0.0005);
      parts.add(loft(rod, [[0, 0, 0.25], ...arc(-0.017, 0, 0.017, 0, 88, 7, 1, 0.75).map(([d, z], i): [number, number, number] => [d, z, 0.35 + 0.65 * (i / 7)])], { cap: true }), this.bars.material, x, y, 0.003);
      parts.screws([[x, y + H * 0.39], [x, y - H * 0.39]], 0.026, graphite(), brass());
    }
    // two turned posts carry it
    for (const x of [-0.78, 0.78]) {
      const post = (r0: number, r1: number, len: number, at: number): void => {
        const c = finish(new THREE.CylinderGeometry(r0, r1, len, 28));
        parts.add(c, steel(), x, at, -0.12);
      };
      post(0.05, 0.05, 0.9, -0.5);
      post(0.078, 0.078, 0.05, -0.1);
      post(0.066, 0.066, 0.022, -0.15);
    }
    parts.into(g, true, 2.4);

    this.body.position.set(0, y, 0.011);
    this.body.updateMatrix();
    this.body.matrixAutoUpdate = false;
    g.add(this.body);
    const plate = new THREE.Mesh(
      loft(grow(pocket, -SEAT_GAP), [[0, -0.01, 0.3], ...arc(-0.009, -0.009, 0.009, 0, 90, 4, 0.92), [-0.03, 0, 0.97], [-0.09, 0, 1]], { cap: true }),
      this.face.material,
    );
    plate.receiveShadow = true;
    plate.matrixAutoUpdate = false;
    this.body.add(plate);
    scene.add(g);

    this.el = h('div', 'va-print vc', { 'aria-hidden': 'true' }, h('div', 'vc__top', null, this.rarity, this.series, this.no), this.name, this.line);
    this.pin = new Pin(this.el, this.body, W, H, PX[0], PX[1], 'xy', 0.0006);
  }

  apply(s: ConsoleState): void {
    const compact = s.mode === 'place' || s.mode === 'watch' || s.mode === 'sending';
    const r = compact ? s.character : s.reveal;
    this.want = r && s.shown ? 1 : 0;
    if (!r) {
      this.shown = '';
      return;
    }
    if (r.id === this.shown && compact === this.compact) return;
    this.compact = compact;
    this.el.classList.toggle('is-compact', compact);
    this.shown = r.id;
    this.el.style.setProperty('--rc', r.color);
    this.bars.color.value.set(r.color);
    setText(this.rarity, r.rarity);
    setText(this.series, r.series);
    if (s.reveal) {
      setText(this.no, `Nº ${s.reveal.no}`);
      setText(this.line, s.reveal.line);
    }
    fitText(this.name, r.name, { lines: 1, min: compact ? 0.62 : 0.5, minPx: 30, short: r.short });
  }

  step(dt: number, on: boolean): void {
    const want = on ? this.want : 0;
    const k = this.rise.step(want, dt);
    // it starts leaning back, and swings upright a moment behind the lift
    if (want === 0 && k < 0.02) this.swing.set(1);
    else this.swing.step(want && k > 0.25 ? 0 : want ? 1 : 0.6, dt);
    const g = this.group;
    g.visible = k > 0.002;
    if (!g.visible) return;
    const calm = isCalm();
    const fold = this.fold.step(this.compact ? 1 : 0, dt);
    g.position.y = DOWN + (UP - DOWN - 0.48 * fold) * k;
    g.position.z = 2.05 + 0.43 * fold;
    g.rotation.x = TILT - 0.44 * fold - (calm ? 0 : 0.5 * this.swing.x * (1 - fold));
    // the guides come on as the plate arrives
    this.bars.intensity.value = 0.15 + 2.1 * THREE.MathUtils.smoothstep(k, 0.55, 1);
    const lit = want === 1 && k > 0.9;
    if (lit !== this.lit) {
      this.lit = lit;
      if (lit) this.root.dataset.caption = '1';
      else delete this.root.dataset.caption;
    }
  }

  place(on: boolean, ox: number, oy: number): void {
    if (!on || !this.group.visible) return;
    this.group.updateWorldMatrix(false, false);
    this.pin.place(ox, oy);
  }
}
