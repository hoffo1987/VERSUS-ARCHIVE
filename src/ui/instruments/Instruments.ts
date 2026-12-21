import * as THREE from 'three/webgpu';
import { h, hudOffset } from '../hud/dom';
import { batchFits } from '../hud/fit';
import type { Duel } from '../hud/Duel';
import type { Gallery } from '../hud/Gallery';
import { ArchiveCabinet } from './ArchiveCabinet';
import type { ConsoleState, Scheda } from '../hud/Scheda';
import { Backboard, type BoardState } from './Backboard';
import { Caption } from './Caption';
import { DuelCounters } from './DuelCounters';
import { KeyDeck } from './KeyDeck';
import { TitlePlaques } from './TitlePlaques';
import type { BounceLight } from '../../engine/Bounce';
import type { NameDrum } from '../../engine/NameDrum';
import { isReducedMotion } from '../../engine/preferences';
import { ENV_INTENSITY } from '../../engine/studio';
import { setRoom } from './finishes';
import { Pin, SEAT, setView } from './kit';

export type Exhibit = 'desk' | 'keys' | 'board' | 'contacts';

export interface InstrumentParts {
  scene: THREE.Scene;
  nameDrum: NameDrum;
  camera: THREE.PerspectiveCamera;
  /** the renderer can draw shadows with a true penumbra (`softenShadow`) */
  soft: boolean;
  /** where the seats' panels give their light to the table (`SceneManager.bounce`) */
  bounce: BounceLight | null;
  /** the HUD's root: the prints live in it, and it carries the state the stylesheet reads */
  root: HTMLElement;
  scheda: Scheda;
  duel: Duel;
  gallery: Gallery;
  /** the masthead's seats (they open the team sheet) and its rule badge */
  seats: [HTMLElement, HTMLElement];
}

export interface InstrumentsFrame {
  /** the title's menu buttons */
  menu: readonly HTMLElement[];
  titleOn: boolean;
  /** The menu, lobby and archive keep the backdrop clear of match labels. */
  boardOn: boolean;
  /** the instruments are the interface in use (a computer screen); on a phone the flat HUD is */
  active: boolean;
  /** a slab is held up to the lens, a cutscene plays: the instruments step aside */
  aside: boolean;
}

/**
 * The vault's instruments: the HUD as hardware of the scene.
 *
 *  - `Backboard`    behind the table: the seats, the counter, the one big word of the moment;
 *  - `Caption`      a label that rises before the pedestal during an entrance: who this is;
 *  - `KeyDeck`      a drawer out of the front fascia: the dossier, seven key caps, the action key;
 *  - `DuelCounters` two counters that rise in front of the duelling slabs;
 *  - `TitlePlaques` the title's menu: a cabinet that travels with the lens, a working model in each window.
 *  - `ArchiveCabinet` the archive index and the current file, each a single baked surface.
 *
 * Their surfaces are lit 3D; what is printed on them is the page's own DOM pinned to them by projection (`Pin`),
 * so it is as sharp as any page and the controls are the flat HUD's: same handlers, same focus, same announcements.
 * Their prints use `css/instruments.css` and `css/gallery.css`.
 */
export class Instruments {
  readonly board: Backboard;
  readonly deck: KeyDeck;
  readonly counters: DuelCounters;
  readonly caption: Caption;
  readonly plaques: TitlePlaques;
  private readonly archive: ArchiveCabinet;
  private readonly seatPins: Pin[];
  private applied: ConsoleState | null = null;
  private last = 0;
  private model: Exhibit | null = null;
  private inspectedAt = -1;
  private sampleSeat: 0 | 1 | null = null;
  private liveBoard?: BoardState;

  constructor(private readonly p: InstrumentParts) {
    const { scene, root } = p;
    this.board = new Backboard(scene);
    this.deck = new KeyDeck(scene, root, p.scheda.controls, () => p.scheda.current);
    this.counters = new DuelCounters(scene, root);
    this.caption = new Caption(p.nameDrum, root);
    this.plaques = new TitlePlaques(p.camera, scene, p.soft);
    this.archive = new ArchiveCabinet(p.camera, p.gallery);
    if (p.bounce) for (const panel of this.counters.panels) p.bounce.register(panel);
    root.appendChild(h('div', 'va-prints', null, this.deck.ident, this.caption.el, ...this.counters.prints));

    // the seats' buttons lie over their panels on the board
    const f = Backboard.FACE;
    const sw = (f.seat / f.pw) * f.w;
    const sx = f.w / 2 - (f.pad / f.pw) * f.w - sw / 2;
    this.seatPins = p.seats.map((el, i) => {
      const spot = new THREE.Object3D();
      spot.position.set(i === 0 ? -sx : sx, 0, 0.004);
      this.board.face.add(spot);
      p.bounce?.register({ plane: spot, w: sw, h: f.h, color: new THREE.Color(SEAT[i as 0 | 1]), level: () => this.board.seatLight(i as 0 | 1) });
      return new Pin(el, spot, sw, f.h, f.seat / 2, f.ph / 2, 'xy');
    });
  }

  setBoard(state: BoardState, animate = true): void {
    this.liveBoard = state;
    if (!this.model) this.board.set(state, animate);
  }

  /** Display only the instrument being inspected. The sample never enters
   * the match HUD, and all hit targets stay out of service in the dialog. */
  exhibit(model: Exhibit | null, seconds = -1): void {
    const last = this.model;
    if (model === last && (!model || this.inspectedAt === seconds)) return;
    this.model = model;
    this.inspectedAt = seconds;
    if (!model) {
      this.deck.exhibit(null);
      this.board.group.visible = false;
      if (this.liveBoard) this.board.set(this.liveBoard, false);
      this.sampleSeat = null;
      return;
    }
    const p = seconds < 5.64 ? 0 : 1;
    this.board.group.visible = model !== 'keys';
    if (this.board.group.visible && p !== this.sampleSeat) {
      const first = this.sampleSeat === null;
      this.sampleSeat = p;
      const seats = ([0, 1] as const).map(i => ({
        name: 'P' + (i + 1), active: i === p, winner: false, score: 0, swaps: 1, rerolls: 1,
        slots: Array.from({ length: 7 }, (_, j) => i === 0 && p === 1 && j === 2),
      })) as BoardState['seats'];
      const cells: BoardState['cells'] = Array.from({ length: 14 }, (_, j) =>
        j === p ? 'now' : j < p ? 'p1' : '');
      this.board.inspect({
        mode: 'draft', counter: `Pesca ${p + 1} di 14`, rule: null, title: null, event: null, seats, cells,
      }, !first && p === 1);
    }
    if (model === 'board' || model === 'contacts') { this.deck.exhibit(null); return; }

    const t = seconds < 0 ? 2 : seconds;
    const ease = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
    const heat = ease(2.94, 3.32) - ease(4.64, 4.93) + ease(6.14, 6.46) - ease(7.11, 7.38);
    const down = ease(3.92, 4.05) - ease(4.24, 4.41) + ease(6.69, 6.81) - ease(6.9, 7.05);
    const recoil = Math.exp(-(((t - 4.45) * 26) ** 2));
    this.deck.exhibit({
      animated: seconds >= 0 && !isReducedMotion(),
      seat: p, key: p === 0 || model === 'keys' ? 2 : 3, heat, travel: heat * 0.08 - down * 0.14 + recoil * 0.013,
      out: ease(0.08, 0.94), front: p === 0 ? (t - 1.28) * 12 : (6.28 - t) * 13,
    });
  }

  /** Once a frame, after the rig has moved the camera: what is pinned now is drawn now. */
  frame(f: InstrumentsFrame): void {
    const { camera, root, scheda, duel } = this.p;
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    this.last = now;
    const off = hudOffset(root);
    const on = f.active && !f.aside;
    // the studio that lights the instruments dims with the room (the blackouts of a mythic, the showdown)
    setRoom(this.p.scene.environmentIntensity / ENV_INTENSITY);
    const s = scheda.snapshot();
    if (s !== this.applied) {
      batchFits(() => {
        this.deck.apply(s);
        this.caption.apply(s);
      });
      this.applied = s;
    }
    if (!this.model) this.deck.step(dt, on);
    this.caption.step(dt, on);
    this.counters.step(dt, duel, on);

    setView(camera);
    this.deck.place(f.active && !this.model, off.x, off.y);
    this.caption.place(f.active, off.x, off.y);
    this.counters.place(f.active, off.x, off.y);
    this.plaques.frame(camera, dt, f.menu, f.titleOn, !f.active);
    this.archive.frame(root, f.active, now, off.x, off.y);
    this.board.stepReveal(on && !!s.reveal && scheda.el.dataset.rarity !== 'mythic', dt);
    if (!this.model) this.board.group.visible = f.active && f.boardOn;
    if (!this.model && this.board.group.visible) {
      this.board.face.updateWorldMatrix(true, false);
      for (const pin of this.seatPins) pin.place(off.x, off.y);
    } else for (const pin of this.seatPins) pin.release();
  }
}
