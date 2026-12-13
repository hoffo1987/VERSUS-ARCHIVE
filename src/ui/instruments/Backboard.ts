import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { darkSteelMaterial, emissiveMaterial, gunmetalMaterial, type EmissiveHandle } from '../../engine/materials';
import { ensureFonts } from '../../engine/textures';
import { BOARD } from '../../engine/layout';
import { renews } from '../../engine/Temporal';
import { CAT_ICONS, drawIcon, type IconName } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { BoardWave, type WaveSpec } from './BoardWave';
import { GOLD, PAPER, SEAT, SEAT_LIGHT, Screen, blend, displayMaterial, ensureFaces, face, fitFace, frame, metal, plate } from './kit';

export interface BoardSeat {
  name: string;
  /** whose turn it is: the seat's panel fills with its colour */
  active: boolean;
  winner: boolean;
  /** the 7 categories, filled or not */
  slots: boolean[];
  rerolls: number;
  swaps: number;
  score: number;
}

export interface BoardTitle {
  text: string;
  kicker?: string;
  /** the colour of the kicker's mark (a rarity, a seat) */
  color?: string;
}

/** A cell of the counter: who it belongs to, the one being played, or nothing yet. */
export type BoardCell = 'p1' | 'p2' | 'tie' | 'now' | '';

export interface BoardState {
  /** `attract` (no match), `draft` (seats, counter), `duel` (low camera: scores between the slabs), `final` */
  mode: 'attract' | 'draft' | 'duel' | 'final';
  seats: [BoardSeat, BoardSeat];
  /** «Pesca 4 di 14» */
  counter: string;
  cells: BoardCell[];
  /** the match's special rule */
  rule: { text: string; color: string } | null;
  /** the one big word of the moment (a turn call, the name on the pedestal, a phase) */
  title: BoardTitle | null;
  /** the latest event (a synergy, a discard, a swap): it takes the counter's place for a moment */
  event: { text: string; color: string } | null;
}

const { W, H } = BOARD;
const SW = 16.1;
const SH = 1.46;
const PX_W = 4096;
const PX_H = Math.round((PX_W * SH) / SW);
/** how far the board leans back, so that it faces the tactical camera without turning its back to the low ones */
const LEAN = BOARD.lean;
/** the light a wave carries when no colour is its own: warm, like the display's white */
const WARM = '#FFE3B8';
/** the end lamps: lit for the seat whose turn it is (or that won), low otherwise */
const LAMP_ON = 2.6;
const LAMP_OFF = 0.45;

/** the seats' colours as large lit fields: deeper than in print, or the light they give washes them out */
const DEEP = ['#DB2410', '#0F45E6'] as const;
const BG = '#0B0C0F';
const PANEL = '#1A1C22';
const DIM = '#A9A397';
const FAINT = '#33363E';
const PAD = 16;
const probe = new THREE.Color();
/** Dark or light ink, whichever reads on `bg`. */
const inkOn = (bg: string): string => {
  probe.set(bg);
  return 0.2126 * probe.r + 0.7152 * probe.g + 0.0722 * probe.b > 0.26 ? '#14110A' : '#FFFFFF';
};
const SEAT_W = 1060;

/**
 * The backboard («tabellone»): a long display standing behind the table in a gunmetal housing with a brass bezel.
 * The two seats are panels at its ends (name, the seven categories as marks that light up when filled, what the
 * seat can still use); between them the counter of the draws, or the one big word of the moment.
 *
 * It is a texture, not page: slabs, sparks and smoke pass in front of it. `displayMaterial` keeps its colours
 * true through the renderer's grade. Redrawn only when the state changes, and the new frame arrives as a wave of
 * light through what changed (`BoardWave`): a ring opening from the middle when the mode changes, a slanted front
 * in the new seat's colour crossing the board when the turn passes, a ripple where a mark lights up. Changes made
 * in the same moment arrive as one wave; one that comes while a wave runs hurries it to its end, then follows.
 */
export class Backboard {
  readonly group = new THREE.Group();
  /** the display's rectangle (the page pins the seats' buttons to it) */
  readonly face = new THREE.Group();
  static readonly FACE = { w: SW, h: SH, pw: PX_W, ph: PX_H, seat: SEAT_W, pad: PAD } as const;

  private readonly wave = new BoardWave(new Screen(PX_W, PX_H, BG), new Screen(PX_W, PX_H, BG), SW / SH);
  private readonly lamps: [EmissiveHandle, EmissiveHandle];
  /** the latest state asked for, and the one the display shows (or is turning into) */
  private state: BoardState | null = null;
  private shown: BoardState | null = null;
  private sig = '';
  private ready = false;
  private queued = false;
  private animate = true;

  constructor(scene: THREE.Scene) {
    const g = this.group;
    g.name = 'Backboard';
    g.position.set(0, BOARD.y, BOARD.z);
    g.rotation.x = -LEAN;

    const chassis = gunmetalMaterial();
    const steel = darkSteelMaterial();
    // satin: a polished bezel would flare along the display under the key light
    const brass = metal('#8F7443', 0.66);
    const cy = BOARD.middle;

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    // housing: a long plate with cut ends, a hood over the glass, a sill under it
    add(plate(W, H, 0.34, 0.2, 0.03), chassis, 0, cy, 0);
    add(new THREE.BoxGeometry(W - 0.5, 0.05, 0.2), chassis, 0, cy + H / 2 - 0.03, 0.08);
    add(new THREE.BoxGeometry(W - 0.9, 0.04, 0.08), steel, 0, cy - H / 2 + 0.05, 0.035);
    // the base: a rail on the table's back edge and three struts
    add(new THREE.BoxGeometry(W - 1.2, 0.16, 0.46), steel, 0, 0.06, -0.16);
    for (const x of [-6.2, 0, 6.2]) add(new THREE.BoxGeometry(0.52, 0.62, 0.36), chassis, x, -0.12, -0.2);
    add(frame(SW + 0.1, SH + 0.1, 0.05, 0.022), brass, 0, cy, 0, false);

    // the display
    this.face.position.set(0, cy, 0.012);
    const display = displayMaterial(this.wave.content, this.wave.light);
    renews(display, this.wave.renewed);
    this.face.add(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), display));
    g.add(this.face);

    // a lamp at each end, in the seat's light
    this.lamps = [emissiveMaterial(SEAT_LIGHT[0], LAMP_OFF), emissiveMaterial(SEAT_LIGHT[1], LAMP_OFF)];
    const lamp = new THREE.BoxGeometry(0.05, SH * 0.72, 0.03);
    add(lamp, this.lamps[0].material, -(SW / 2 + 0.15), cy, 0.014, false);
    add(lamp, this.lamps[1].material, SW / 2 + 0.15, cy, 0.014, false);

    scene.add(g);
    void Promise.all([ensureFonts(), ensureFaces()]).then(() => {
      this.ready = true;
      if (this.state) {
        this.animate = false;
        this.flush();
      }
    });
  }

  /** Show `state`; unchanged states cost nothing. Several calls in the same moment make one change. */
  set(state: BoardState, animate = true): void {
    const sig = JSON.stringify(state);
    if (sig === this.sig) return;
    this.sig = sig;
    this.state = state;
    // in a batch, one change asked for at once makes the whole batch land at once
    this.animate = this.queued ? this.animate && animate : animate;
    if (!this.ready || this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.flush();
    });
  }

  /** Something ran into the board at `at` (world): it rocks on its struts, and the display rings from that point. */
  hit(at: THREE.Vector3, tint: string): void {
    if (Backboard.calm()) return;
    const turn = this.group.rotation;
    gsap.killTweensOf(turn);
    gsap.fromTo(turn, { x: -LEAN - 0.03 }, { x: -LEAN, duration: 0.9, ease: 'elastic.out(1, 0.22)' });
    if (!this.shown || this.wave.running) return;
    const p = this.face.worldToLocal(at.clone());
    const origin = [THREE.MathUtils.clamp(p.x / SW + 0.5, 0, 1), THREE.MathUtils.clamp(p.y / SH + 0.5, 0, 1)] as const;
    this.paint(this.shown);
    this.wave.play({ kind: 'radial', origin, tint, fill: 1, smear: 0.6, glow: 1.1, duration: 1, struck: true }, this.follow);
  }

  private static calm(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** A wave has landed: a state asked for meanwhile comes next. */
  private readonly follow = (): void => {
    if (this.state && this.state !== this.shown) this.start(this.state);
  };

  private flush(): void {
    const st = this.state;
    if (!st || st === this.shown) return;
    if (!this.animate || Backboard.calm()) {
      this.wave.cut();
      this.paint(st);
      this.wave.land();
      this.lampsTo(st, null, 0);
      return;
    }
    // a wave is running: it hurries to its end, then this state follows (see `start`)
    if (this.wave.running) {
      this.wave.rush();
      return;
    }
    this.start(st);
  }

  private start(st: BoardState): void {
    const spec = this.waveFor(this.shown, st);
    this.paint(st);
    this.lampsTo(st, spec, spec.duration);
    this.wave.play(spec, this.follow);
  }

  /** Draw `st` as the next frame. */
  private paint(st: BoardState): void {
    this.draw(this.wave.next.ctx, st);
    this.draw(this.wave.nextSketch, st);
    this.wave.next.commit();
    this.shown = st;
  }

  /** How much light a seat's panel gives to the table in front of it. */
  seatLight(p: 0 | 1): number {
    const st = this.shown;
    return st && (st.mode === 'duel' || Backboard.lead(st) === p) ? 0.75 : 0;
  }

  /** Who the board is lit for: the seat whose turn it is, or the winner. */
  private static lead(st: BoardState): 0 | 1 | null {
    const [a, b] = st.seats;
    return a.active || a.winner ? 0 : b.active || b.winner ? 1 : null;
  }

  /** How the change from `prev` to `st` travels across the board. */
  private waveFor(prev: BoardState | null, st: BoardState): WaveSpec {
    const lead = Backboard.lead(st);
    if (!prev || prev.mode !== st.mode) {
      const tint = st.mode === 'final' && lead !== null ? SEAT_LIGHT[lead] : st.mode === 'duel' ? GOLD : WARM;
      return { kind: 'radial', origin: [0.5, 0.5], tint, fill: 1, glow: 1.15, duration: 1.05 };
    }
    // the turn passes: a front leaves the seat that played in its colour and reaches the other in the other's
    const before = Backboard.lead(prev);
    if (lead !== null && before !== lead) {
      const from = before !== null ? SEAT_LIGHT[before] : WARM;
      return { kind: 'sweep', dir: lead === 1 ? 1 : -1, tint: from, tintTo: SEAT_LIGHT[lead], fill: 1, glow: 1, duration: 1.05 };
    }
    const said = (t: BoardTitle | null): string => (t ? `${t.text}\u0000${t.kicker ?? ''}` : '');
    if (said(prev.title) !== said(st.title)) {
      return { kind: 'radial', origin: [0.5, 0.55], tint: st.title?.color ?? prev.title?.color ?? WARM, fill: 0, glow: 0.95, duration: 0.9 };
    }
    if ((prev.event?.text ?? '') !== (st.event?.text ?? '')) {
      return { kind: 'radial', origin: [0.5, 0.6], tint: st.event?.color || WARM, fill: 0, glow: 0.85, duration: 0.85 };
    }
    return { kind: 'local', tint: WARM, fill: 0, glow: 0.8, duration: 0.62 };
  }

  /**
   * The end lamps follow the wave: the seat that hands over dims as the front leaves it, the one that takes over
   * flares as the front reaches it, then settles.
   */
  private lampsTo(st: BoardState, spec: WaveSpec | null, duration: number): void {
    for (const p of [0, 1] as const) {
      const lamp = this.lamps[p].intensity;
      const s = st.seats[p];
      const to = s.active || s.winner ? LAMP_ON : LAMP_OFF;
      gsap.killTweensOf(lamp);
      if (!spec) {
        lamp.value = to;
        continue;
      }
      if (Math.abs(lamp.value - to) < 0.01) continue;
      // when the front gets to this end of the board
      const at = spec.kind === 'sweep' ? ((spec.dir === 1) === (p === 1) ? 0.68 : 0.06) : spec.kind === 'radial' && spec.fill > 0 ? 0.5 : 0.2;
      const delay = duration * at;
      if (to > lamp.value) {
        gsap
          .timeline()
          .to(lamp, { value: to * 1.7, duration: 0.16, delay, ease: 'power2.out' })
          .to(lamp, { value: to, duration: 0.55, ease: 'sine.inOut' });
      } else gsap.to(lamp, { value: to, duration: 0.4, delay, ease: 'sine.inOut' });
    }
  }

  /* ── drawing ─────────────────────────────────────────────────────────── */

  private draw(g: CanvasRenderingContext2D, st: BoardState): void {
    g.globalAlpha = 1;
    g.textBaseline = 'alphabetic';
    g.fillStyle = BG;
    g.fillRect(0, 0, PX_W, PX_H);
    if (st.mode === 'attract') this.attract(g, st.title);
    else if (st.mode === 'duel') this.duel(g, st);
    else {
      this.seat(g, st.seats[0], 0, st.mode === 'final');
      this.seat(g, st.seats[1], 1, st.mode === 'final');
      if (st.title) this.title(g, st.title);
      else this.counter(g, st);
    }
    g.textAlign = 'left';
    g.letterSpacing = '0px';
  }

  /** No match: the seven categories, or whatever is on show in the archive. */
  private attract(g: CanvasRenderingContext2D, t: BoardTitle | null): void {
    if (t) {
      this.title(g, t, PX_W - 400);
      return;
    }
    // at rest: the seven categories the match is played on
    const step = (PX_W - 2 * PAD) / 7;
    g.textAlign = 'center';
    for (let i = 0; i < 7; i++) {
      const cx = PAD + step * (i + 0.5);
      if (i % 2 === 0) this.box(g, PAD + step * i + 8, PAD, step - 16, PX_H - PAD * 2, 30, '#15171C');
      drawIcon(g, CAT_ICONS[i] as IconName, cx - 74, 54, 148, PAPER, 1.7);
      face(g, 780, 66, 'semi-expanded', -0.01);
      g.fillStyle = '#C9C3B7';
      g.fillText(CAT_WORDS[i]!, cx, 292);
    }
  }

  private box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient): void {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  }

  private mark(g: CanvasRenderingContext2D, p: 0 | 1, x: number, y: number, s: number, color: string): void {
    g.fillStyle = color;
    g.beginPath();
    if (p === 0) g.roundRect(x, y, s, s, s * 0.16);
    else g.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
    g.fill();
  }

  private panel(g: CanvasRenderingContext2D, p: 0 | 1, x: number, w: number, lit: boolean): void {
    const h = PX_H - PAD * 2;
    if (lit) {
      const f = g.createLinearGradient(0, PAD, 0, PX_H - PAD);
      f.addColorStop(0, DEEP[p]);
      f.addColorStop(1, blend(DEEP[p], '#000000', 0.22));
      this.box(g, x, PAD, w, h, 30, f);
    } else {
      this.box(g, x, PAD, w, h, 30, PANEL);
      // the seat's colour, on the outer edge
      this.box(g, p === 0 ? x : x + w - 24, PAD, 24, h, [30, 0, 0, 30] as unknown as number, SEAT_LIGHT[p]);
    }
  }

  private seat(g: CanvasRenderingContext2D, s: BoardSeat, p: 0 | 1, final: boolean): void {
    const x = p === 0 ? PAD : PX_W - PAD - SEAT_W;
    const lit = s.active || s.winner;
    /** `d` px in from the seat's outer edge */
    const at = (d: number): number => (p === 0 ? x + d : x + SEAT_W - d);
    this.panel(g, p, x, SEAT_W, lit);

    const ink = PAPER;
    const scoreW = final ? 250 : 0;
    // name, with the seat's shape (square, disc) before it
    const ms = 58;
    const cy = final ? PX_H / 2 : 113;
    this.mark(g, p, p === 0 ? at(64) : at(64) - ms, cy - ms / 2, ms, lit ? ink : SEAT_LIGHT[p]);
    g.textAlign = p === 0 ? 'left' : 'right';
    const size = fitFace(g, s.name, 850, 132, 60, SEAT_W - 64 - ms - 30 - 56 - scoreW, 'expanded', -0.01);
    g.fillStyle = lit ? ink : PAPER;
    g.fillText(s.name, at(64 + ms + 30), cy + size * 0.35);

    if (final) {
      face(g, 900, 270, 'semi-expanded', -0.02);
      g.textAlign = 'center';
      g.fillStyle = lit ? ink : PAPER;
      g.fillText(String(s.score), at(SEAT_W - 160), PX_H / 2 + 95);
      return;
    }

    // the seven categories: a mark lights up when its slot is filled
    const c = 76;
    const gap = 10;
    const y = PX_H - PAD - 40 - c;
    for (let i = 0; i < 7; i++) {
      const cx = p === 0 ? at(64) + i * (c + gap) : at(64) - c - i * (c + gap);
      const on = s.slots[i];
      this.box(g, cx, y, c, c, 18, on ? (lit ? '#EDE7DA' : SEAT_LIGHT[p]) : lit ? 'rgb(0 0 0 / 0.24)' : '#2A2D35');
      drawIcon(g, CAT_ICONS[i] as IconName, cx + 12, y + 12, c - 24, on ? (lit ? SEAT[p] : '#FFFFFF') : lit ? 'rgb(255 255 255 / 0.62)' : '#80838C', 2.2);
    }
    // what is left to use: the change, the swap
    const chip = (ic: IconName, n: number, k: number): void => {
      const w = 132;
      const cx = at(SEAT_W - 48 - k * (w + 12)) - (p === 0 ? w : 0);
      const has = n > 0;
      this.box(g, cx, y, w, c, c / 2, lit ? 'rgb(0 0 0 / 0.24)' : '#2A2D35');
      const tone = has ? '#FFFFFF' : lit ? 'rgb(255 255 255 / 0.45)' : '#6C6F78';
      drawIcon(g, ic, cx + 20, y + 15, 46, tone, 2.4);
      face(g, 850, 54, 'semi-expanded');
      g.textAlign = 'center';
      g.fillStyle = tone;
      g.fillText(String(Math.max(0, n)), cx + 94, y + c / 2 + 19);
    };
    chip('swap', s.swaps, 0);
    chip('reroll', s.rerolls, 1);
  }

  private title(g: CanvasRenderingContext2D, t: BoardTitle, room = PX_W - 2 * (PAD + SEAT_W) - 110): void {
    const cx = PX_W / 2;
    g.textAlign = 'center';
    if (t.kicker) {
      face(g, 700, 60, 'semi-expanded', 0.005);
      const kw = g.measureText(t.kicker).width;
      const mark = t.color ? 44 : 0;
      g.fillStyle = DIM;
      g.fillText(t.kicker, cx + mark / 2, 96);
      if (t.color) this.box(g, cx - kw / 2 - mark / 2 - 8, 60, 34, 34, 9, t.color);
      const size = fitFace(g, t.text, 880, 196, 84, room, 'expanded', -0.015);
      g.fillStyle = PAPER;
      g.fillText(t.text, cx, 226 + size * 0.35);
    } else {
      const size = fitFace(g, t.text, 880, 226, 90, room, 'expanded', -0.015);
      g.fillStyle = t.color ?? PAPER;
      g.fillText(t.text, cx, PX_H / 2 + size * 0.35);
    }
  }

  private counter(g: CanvasRenderingContext2D, st: BoardState): void {
    const cx = PX_W / 2;
    const room = PX_W - 2 * (PAD + SEAT_W) - 130;
    g.textAlign = 'left';
    const line = st.event ?? { text: st.counter, color: '' };
    // the line, with its mark (an event) or the rule of the match beside it
    const rule = !st.event && st.rule ? st.rule : null;
    let ruleW = 0;
    if (rule) {
      face(g, 750, 58, 'semi-expanded');
      ruleW = g.measureText(rule.text).width + 72;
    }
    const mark = st.event ? 78 : 0;
    const size = fitFace(g, line.text, 850, 124, 44, room - mark - (ruleW ? ruleW + 44 : 0), 'expanded', -0.01);
    const tw = g.measureText(line.text).width;
    const total = mark + tw + (ruleW ? ruleW + 44 : 0);
    let x = cx - total / 2;
    const base = 128 + size * 0.35;
    if (mark) {
      this.box(g, x, 128 - 26, 52, 52, 14, line.color);
      x += mark;
    }
    g.fillStyle = PAPER;
    g.fillText(line.text, x, base);
    if (rule) {
      x += tw + 44;
      this.box(g, x, 128 - 46, ruleW, 92, 46, rule.color);
      face(g, 750, 58, 'semi-expanded');
      g.fillStyle = inkOn(rule.color);
      g.fillText(rule.text, x + 36, 128 + 21);
    }
    // the draft, draw by draw: each cell keeps the colour of who drew
    this.cells(g, st.cells, cx, 244, Math.min(room, 1720), 44, 12);
  }

  private cells(g: CanvasRenderingContext2D, list: BoardCell[], cx: number, y: number, w: number, hh: number, gap: number): void {
    const n = list.length;
    if (!n) return;
    const cw = (w - gap * (n - 1)) / n;
    list.forEach((c, i) => {
      const x = cx - w / 2 + i * (cw + gap);
      this.box(g, x, y, cw, hh, 13, c === 'p1' ? SEAT_LIGHT[0] : c === 'p2' ? SEAT_LIGHT[1] : c === 'tie' ? '#CDAA68' : c === 'now' ? PAPER : FAINT);
    });
  }

  /** The showdown's low camera: the slabs stand in front of the board, so it speaks beside and between them. */
  private duel(g: CanvasRenderingContext2D, st: BoardState): void {
    const PW = 1340;
    const CX = 1010;
    for (const p of [0, 1] as const) {
      const s = st.seats[p];
      const x = p === 0 ? PAD : PX_W - PAD - PW;
      this.panel(g, p, x, PW, true);
      const cx = p === 0 ? CX : PX_W - CX;
      g.textAlign = 'center';
      const size = fitFace(g, s.name, 800, 70, 40, 520, 'expanded');
      g.fillStyle = 'rgb(255 255 255 / 0.92)';
      g.fillText(s.name, cx, 72 + size * 0.35);
      face(g, 900, 250, 'expanded', -0.02);
      g.fillStyle = PAPER;
      g.fillText(String(s.score), cx, 312);
    }
    const cx = PX_W / 2;
    g.textAlign = 'center';
    fitFace(g, st.counter, 800, 78, 48, 480, 'expanded');
    g.fillStyle = PAPER;
    g.fillText(st.counter, cx, 142);
    const c = 64;
    const gap = 8;
    const w = c * 7 + gap * 6;
    for (let i = 0; i < 7; i++) {
      const r = st.cells[i] ?? '';
      const x = cx - w / 2 + i * (c + gap);
      this.box(g, x, 198, c, c, 14, r === 'p1' ? SEAT[0] : r === 'p2' ? SEAT[1] : r === 'tie' ? '#CDAA68' : r === 'now' ? PAPER : FAINT);
      drawIcon(g, CAT_ICONS[i] as IconName, x + 11, 209, c - 22, r === 'now' ? '#17181C' : r ? '#FFFFFF' : '#85888F', 2.3);
    }
  }
}
