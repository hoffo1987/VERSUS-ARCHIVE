import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { float, max, min, mix, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { ensureFonts } from '../../engine/textures';
import { BOARD } from '../../engine/layout';
import { renews } from '../../engine/Temporal';
import { isReducedMotion } from '../../engine/preferences';
import { CAT_ICONS, drawIcon, type IconName } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { BoardWave, type WaveSpec } from './BoardWave';
import { blasted, brass, graphite, lens, rubber, steel, type Lens } from './finishes';
import { GOLD, PAPER, SEAT, SEAT_LIGHT, Screen, blend, displayMaterial, ensureFaces, face, fitFace } from './kit';
import { Assembly, arc, clipped, finish, grow, loft, moulding, pierced, rounded } from './machining';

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
const LAMP_ON = 3.4;
const LAMP_OFF = 0.4;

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
/** how deep the glass lies under the housing's face */
const RECESS = 0.04;
/** the axis of the hinges, in the board's own space */
const HINGE = { y: 0.03, z: -0.17 };

/**
 * What the glass does to the picture behind it: the bezel throws its shade on the edge of the display (deepest
 * along the top), and the room leaves a faint slanted sheen on it.
 */
function behindGlass(show: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const p = uv().mul(vec2(SW, SH));
  const side = min(p.x, float(SW).sub(p.x));
  const top = float(SH).sub(p.y);
  const shade = smoothstep(-0.02, 0.07, side).mul(smoothstep(-0.03, 0.11, top)).mul(smoothstep(-0.02, 0.05, p.y));
  const slant = uv().x.mul(SW / SH).add(uv().y.mul(0.55));
  const sheen = smoothstep(0.0, 0.5, slant.mul(0.31).fract()).mul(smoothstep(1.0, 0.62, slant.mul(0.31).fract())).mul(smoothstep(0.25, 1.0, uv().y));
  return max(show.mul(mix(float(0.35), float(1), shade)), vec3(0)).add(vec3(0.9, 0.95, 1).mul(sheen.mul(0.007))) as unknown as THREE.Node<'vec3'>;
}

/**
 * The backboard («tabellone»): a long display standing behind the table, its glass let into a graphite housing
 * behind a half-round brass bezel, hung on three hinges from a steel tube; a light guide burns at each end.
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
  private readonly reveal = uniform(0);
  private readonly frames = new WeakMap<Screen, string>();
  private readonly lamps: [Lens, Lens];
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

    const cy = BOARD.middle;
    const parts = new Assembly();
    const plan = clipped(W, H, 0.2, 0.05);
    const pw = SW + 0.07;
    const ph = SH + 0.07;
    const pocket = rounded(pw, ph, 0.07);

    // the housing: a body with eased edges and a turned step, then the land around the glass
    parts.add(loft(plan, [[-0.06, -0.36, 0.3], [0, -0.3, 0.6], [0, -0.07, 0.9], ...arc(-0.02, -0.066, 0.02, 0, 66, 4), [-0.034, -0.03, 0.5], [-0.037, -0.014, 0.7], ...arc(-0.049, -0.013, 0.013, 20, 90, 3)]), graphite(), 0, cy);
    parts.add(pierced(grow(plan, -0.049), [{ x: 0, y: 0, w: pw, h: ph, r: 0.07 }]), graphite(), 0, cy);
    // the step down to the glass, and the bezel over it
    parts.add(loft(pocket, [[0, 0.001, 0.4], [-0.006, -RECESS * 0.5, 0.25], [-0.008, -RECESS - 0.004, 0.08], [-0.05, -RECESS - 0.004, 0.06]]), rubber(), 0, cy);
    parts.add(moulding(grow(pocket, 0.026), 0.046, 0.034, 14), brass(), 0, cy);

    // the display: a sheet of glass at the bottom of the pocket
    this.face.position.set(0, cy, -RECESS);
    const glass = loft(rounded(SW, SH, 0.045), [[0, 0, 1], [-0.001, 0, 1]], { cap: true, segs: 8 });
    const at = glass.getAttribute('position');
    const map = glass.getAttribute('uv');
    for (let i = 0; i < at.count; i++) map.setXY(i, at.getX(i) / SW + 0.5, at.getY(i) / SH + 0.5);
    // Let the turn call step back while the pedestal is in front of it. The
    // two seats remain readable and the board keeps its live state and wave.
    const ends = smoothstep(0.23, 0.32, uv().x.sub(0.5).abs());
    const dim = this.reveal.mul(float(1).sub(ends.mul(0.49)));
    const face = mix(this.wave.content, vec3(0.008, 0.008, 0.014), dim);
    const display = displayMaterial(behindGlass(face), this.wave.light.mul(float(1).sub(dim)));
    renews(display, this.wave.renewed);
    this.face.add(new THREE.Mesh(glass, display));
    g.add(this.face);

    // a light guide at each end, in the seat's light, between two screws
    this.lamps = [lens(SEAT_LIGHT[0], LAMP_OFF), lens(SEAT_LIGHT[1], LAMP_OFF)];
    this.lamps.forEach((lamp, p) => {
      const x = (p === 0 ? -1 : 1) * (SW / 2 + 0.152);
      const rod = rounded(0.05, SH * 0.66, 0.024);
      parts.add(loft(grow(rod, 0.016), [[0.004, 0, 0.9], [-0.003, 0.005, 1], [-0.015, 0.001, 0.2], [-0.03, 0.001, 0.1]], { cap: true }), blasted(), x, cy, 0.0005);
      parts.add(loft(rod, [[0, 0, 0.25], ...arc(-0.024, 0, 0.024, 0, 88, 8, 1, 0.8).map(([d, z], i): [number, number, number] => [d, z, 0.3 + (0.7 * i) / 8])], { cap: true }), lamp.material, x, cy, 0.003);
      parts.screws([[x, cy + SH * 0.41], [x, cy - SH * 0.41]], 0.03, graphite(), steel());
    });

    // what carries it: a steel tube along the table's back edge, and three hinges clamped on it
    const barrel = (r: number, len: number, x: number, mat: THREE.Material): void => {
      parts.add(finish(new THREE.CylinderGeometry(r, r, len, 36)).rotateZ(Math.PI / 2), mat, x, HINGE.y, HINGE.z);
    };
    barrel(0.062, W - 1.7, 0, steel());
    for (const x of [-(W - 1.7) / 2, (W - 1.7) / 2]) barrel(0.085, 0.07, x, brass());
    for (const x of [-6.2, 0, 6.2]) {
      barrel(0.12, 0.3, x, brass());
      for (const s of [-1, 1]) {
        const cheek = loft(rounded(0.4, 0.66, 0.15), [[0, -0.07, 0.8], ...arc(-0.014, -0.014, 0.014, 0, 90, 4)], { cap: true });
        const other = loft(rounded(0.4, 0.66, 0.15), [[0, -0.07, 0.8], ...arc(-0.014, -0.014, 0.014, 0, 90, 4)], { cap: true }).rotateY(Math.PI);
        parts.add(cheek.rotateY(Math.PI / 2), graphite(), x + s * 0.2 + 0.035, HINGE.y - 0.06, HINGE.z);
        parts.add(other.rotateY(Math.PI / 2), graphite(), x + s * 0.2 - 0.035, HINGE.y - 0.06, HINGE.z);
      }
      // the foot it stands on, behind the table
      parts.add(loft(rounded(0.82, 0.3, 0.05), [[0, -0.34, 0.4], [0, -0.1, 0.8], ...arc(-0.02, -0.1, 0.02, 0, 90, 3)], { cap: true }), graphite(), x, -0.3, HINGE.z + 0.1);
    }
    parts.into(g);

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
    if (isReducedMotion()) return;
    const turn = this.group.rotation;
    gsap.killTweensOf(turn);
    gsap.fromTo(turn, { x: -LEAN - 0.03 }, { x: -LEAN, duration: 0.9, ease: 'elastic.out(1, 0.22)' });
    if (!this.shown || this.wave.running) return;
    const p = this.face.worldToLocal(at.clone());
    const origin = [THREE.MathUtils.clamp(p.x / SW + 0.5, 0, 1), THREE.MathUtils.clamp(p.y / SH + 0.5, 0, 1)] as const;
    // The impact moves light across the existing print. The other screen can keep its last frame.
    this.wave.play({ kind: 'radial', origin, tint, fill: 1, smear: 0.6, glow: 1.1, duration: 1, struck: true }, this.follow);
  }

  /** A wave has landed: a state asked for meanwhile comes next. */
  private readonly follow = (): void => {
    if (this.state && this.state !== this.shown) this.start(this.state);
  };

  private flush(): void {
    const st = this.state;
    if (!st || st === this.shown) return;
    if (!this.animate || isReducedMotion()) {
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
    const next = this.wave.next;
    // A temporary title or event often returns to the exact print still on the other screen.
    if (this.frames.get(next) !== this.sig) {
      this.draw(next.ctx, st);
      this.draw(this.wave.nextSketch, st);
      next.commit();
      this.frames.set(next, this.sig);
    }
    this.shown = st;
  }

  stepReveal(active: boolean, dt: number): void {
    const target = active ? 1 : 0;
    const delta = target - this.reveal.value;
    this.reveal.value = Math.abs(delta) < 0.001 ? target
      : target - delta * Math.exp(-dt * (active ? 22 : 9));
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
      this.cell(g, PAD + step * i + 8, PAD, step - 16, PX_H - PAD * 2, 30, i % 2 === 0 ? '#191B21' : '#121418', false);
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

  /**
   * A lens of the display: a moulded piece lit from behind. Its light is fuller in the middle, its upper edge
   * catches the room, its foot falls into shade.
   */
  private cell(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, lit: boolean): void {
    this.box(g, x, y, w, h, r, fill);
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.clip();
    const body = g.createLinearGradient(0, y, 0, y + h);
    body.addColorStop(0, lit ? 'rgb(255 255 255 / 0.2)' : 'rgb(255 255 255 / 0.05)');
    body.addColorStop(0.45, 'rgb(255 255 255 / 0)');
    body.addColorStop(1, lit ? 'rgb(0 0 0 / 0.22)' : 'rgb(0 0 0 / 0.3)');
    g.fillStyle = body;
    g.fillRect(x, y, w, h);
    g.lineWidth = 5;
    const edge = g.createLinearGradient(0, y, 0, y + h);
    edge.addColorStop(0, lit ? 'rgb(255 255 255 / 0.42)' : 'rgb(255 255 255 / 0.12)');
    edge.addColorStop(0.35, 'rgb(255 255 255 / 0.04)');
    edge.addColorStop(1, 'rgb(0 0 0 / 0.28)');
    g.strokeStyle = edge;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.stroke();
    g.restore();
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
      // a field lit from behind: fullest towards the seat's own end, where its lamp is
      const f = g.createRadialGradient(p === 0 ? x + w * 0.2 : x + w * 0.8, PAD + h * 0.3, 40, x + w / 2, PAD + h / 2, w * 0.66);
      f.addColorStop(0, blend(DEEP[p], p === 0 ? '#FF4A2E' : '#2E74FF', 0.4));
      f.addColorStop(0.5, DEEP[p]);
      f.addColorStop(1, blend(DEEP[p], '#000000', 0.34));
      this.box(g, x, PAD, w, h, 30, f);
    } else {
      const f = g.createLinearGradient(0, PAD, 0, PX_H - PAD);
      f.addColorStop(0, '#20232A');
      f.addColorStop(1, PANEL);
      this.box(g, x, PAD, w, h, 30, f);
      // the seat's colour, on the outer edge
      const ex = p === 0 ? x : x + w - 24;
      const e = g.createLinearGradient(0, PAD, 0, PX_H - PAD);
      e.addColorStop(0, blend(SEAT_LIGHT[p], '#FFFFFF', 0.16));
      e.addColorStop(1, blend(SEAT_LIGHT[p], '#000000', 0.3));
      this.box(g, ex, PAD, 24, h, (p === 0 ? [30, 0, 0, 30] : [0, 30, 30, 0]) as unknown as number, e);
    }
    // its edge: it stands a little out of the display
    g.lineWidth = 4;
    const edge = g.createLinearGradient(0, PAD, 0, PX_H - PAD);
    edge.addColorStop(0, lit ? 'rgb(255 255 255 / 0.4)' : 'rgb(255 255 255 / 0.13)');
    edge.addColorStop(0.3, 'rgb(255 255 255 / 0.05)');
    edge.addColorStop(1, 'rgb(0 0 0 / 0.35)');
    g.strokeStyle = edge;
    g.beginPath();
    g.roundRect(x + 2, PAD + 2, w - 4, h - 4, 28);
    g.stroke();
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
      this.cell(g, cx, y, c, c, 18, on ? (lit ? '#EDE7DA' : SEAT_LIGHT[p]) : lit ? 'rgb(0 0 0 / 0.24)' : '#2A2D35', !!on);
      drawIcon(g, CAT_ICONS[i] as IconName, cx + 12, y + 12, c - 24, on ? (lit ? SEAT[p] : '#FFFFFF') : lit ? 'rgb(255 255 255 / 0.62)' : '#80838C', 2.2);
    }
    // what is left to use: the change, the swap
    const chip = (ic: IconName, n: number, k: number): void => {
      const w = 132;
      const cx = at(SEAT_W - 48 - k * (w + 12)) - (p === 0 ? w : 0);
      const has = n > 0;
      this.cell(g, cx, y, w, c, c / 2, lit ? 'rgb(0 0 0 / 0.24)' : '#2A2D35', false);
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
      this.cell(g, x, 128 - 46, ruleW, 92, 46, rule.color, true);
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
      this.cell(g, x, y, cw, hh, 13, c === 'p1' ? SEAT_LIGHT[0] : c === 'p2' ? SEAT_LIGHT[1] : c === 'tie' ? '#CDAA68' : c === 'now' ? PAPER : FAINT, c !== '');
    });
  }

  /**
   * The showdown's low camera: the slabs stand in front of the board, so it speaks beside and between them, and
   * quietly. The round is named once, by the type in light above the duel: here only the match's tally, on two
   * dark panels with their seat's colour along the outer edge, and between them the seven rounds as a strip of
   * lenses (a word only for the spareggio and the end of the match).
   */
  private duel(g: CanvasRenderingContext2D, st: BoardState): void {
    const PW = 1340;
    const CX = 1010;
    for (const p of [0, 1] as const) {
      const s = st.seats[p];
      const x = p === 0 ? PAD : PX_W - PAD - PW;
      this.panel(g, p, x, PW, false);
      const cx = p === 0 ? CX : PX_W - CX;
      g.textAlign = 'center';
      const ms = 40;
      const size = fitFace(g, s.name, 800, 70, 40, 520, 'expanded');
      const nw = g.measureText(s.name).width;
      this.mark(g, p, cx - (nw + ms + 22) / 2, 72 - ms / 2, ms, SEAT_LIGHT[p]);
      g.fillStyle = DIM;
      g.fillText(s.name, cx + (ms + 22) / 2, 72 + size * 0.35);
      face(g, 900, 250, 'expanded', -0.02);
      g.fillStyle = PAPER;
      g.fillText(String(s.score), cx, 312);
    }
    const cx = PX_W / 2;
    const word = st.counter;
    g.textAlign = 'center';
    if (word) {
      fitFace(g, word, 800, 78, 48, 480, 'expanded');
      g.fillStyle = PAPER;
      g.fillText(word, cx, 142);
    }
    // narrow enough to read between the two slabs standing in front of it
    const c = word ? 64 : 72;
    const gap = word ? 8 : 10;
    const y = word ? 198 : Math.round((PX_H - c) / 2);
    const w = c * 7 + gap * 6;
    for (let i = 0; i < 7; i++) {
      const r = st.cells[i] ?? '';
      const x = cx - w / 2 + i * (c + gap);
      this.cell(g, x, y, c, c, c * 0.22, r === 'p1' ? SEAT[0] : r === 'p2' ? SEAT[1] : r === 'tie' ? '#CDAA68' : r === 'now' ? PAPER : FAINT, r !== '');
      const inset = Math.round(c * 0.17);
      drawIcon(g, CAT_ICONS[i] as IconName, x + inset, y + inset, c - 2 * inset, r === 'now' ? '#17181C' : r ? '#FFFFFF' : '#85888F', 2.3);
    }
  }
}
