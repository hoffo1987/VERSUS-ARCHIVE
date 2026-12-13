import * as THREE from 'three/webgpu';
import { darkSteelMaterial, gunmetalMaterial } from '../../engine/materials';
import { h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import type { ConsoleState } from '../hud/Scheda';
import { Enamel, IVORY, Pin, approach, frame, metal, plate } from './kit';

const W = 2.52;
const H = 0.733;
const PX: [number, number] = [980, 285];
const UP = 0.66;
const DOWN = -0.95;

/**
 * The caption: the label of the piece on show, as in a museum. While a character makes its entrance an ivory plate
 * rises in front of the pedestal: rarity, name, where it comes from, its motto. It sinks back when the camera
 * returns to the table (a mythic has its own cutscene and title card instead).
 */
export class Caption {
  readonly el: HTMLElement;
  private readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly face = new Enamel(IVORY, 0.82, 'z');
  private readonly pin: Pin;
  private readonly name = h('div', 'vc__name');
  private readonly rarity = h('span', 'vc__rarity');
  private readonly series = h('span', 'vc__series');
  private readonly no = h('span', 'vc__no va-num');
  private readonly line = h('div', 'vc__line');
  private rise = 0;
  private want = 0;
  private lit = false;
  private shown = '';

  constructor(scene: THREE.Scene, private readonly root: HTMLElement) {
    const g = this.group;
    g.name = 'Caption';
    g.position.set(0, DOWN, 2.05);
    g.rotation.x = -0.62;
    g.visible = false;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0, z = 0): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    };
    add(plate(W + 0.14, H + 0.14, 0.12, 0.09, 0.02), gunmetalMaterial(), H / 2);
    add(frame(W + 0.05, H + 0.05, 0.025, 0.014, 0.03), metal('#8F7443', 0.6), H / 2);
    add(new THREE.BoxGeometry(W - 0.6, 0.5, 0.14), darkSteelMaterial(), -0.2, -0.12);
    this.body.position.set(0, H / 2, 0.01);
    g.add(this.body);
    this.body.add(new THREE.Mesh(plate(W, H, 0.02, 0.035, 0.006), this.face.material));
    scene.add(g);

    this.el = h('div', 'va-print vc', { 'aria-hidden': 'true' }, h('div', 'vc__top', null, this.rarity, this.series, this.no), this.name, this.line);
    this.pin = new Pin(this.el, this.body, W, H, PX[0], PX[1], 'xy', 0.002);
  }

  apply(s: ConsoleState): void {
    const r = s.reveal;
    this.want = r && s.shown ? 1 : 0;
    if (!r) {
      this.shown = '';
      return;
    }
    if (r.id === this.shown) return;
    this.shown = r.id;
    this.el.style.setProperty('--rc', r.color);
    setText(this.rarity, r.rarity);
    setText(this.series, r.series);
    setText(this.no, `Nº ${r.no}`);
    setText(this.line, r.line);
    fitText(this.name, r.name, { lines: 1, min: 0.5, minPx: 30, short: r.short });
  }

  step(dt: number, on: boolean): void {
    const want = on ? this.want : 0;
    this.rise = approach(this.rise, want, want ? 7 : 13, dt);
    if (Math.abs(this.rise - want) < 0.0006) this.rise = want;
    const k = this.rise;
    this.group.visible = k > 0.002;
    this.group.position.y = DOWN + (UP - DOWN) * (k * k * (3 - 2 * k));
    const lit = want === 1 && k > 0.9;
    if (lit !== this.lit) {
      this.lit = lit;
      if (lit) this.root.dataset.caption = '1';
      else delete this.root.dataset.caption;
    }
  }

  place(on: boolean, ox: number, oy: number): void {
    if (!on || !this.group.visible) return;
    this.group.updateMatrixWorld(true);
    this.pin.place(ox, oy);
  }
}
