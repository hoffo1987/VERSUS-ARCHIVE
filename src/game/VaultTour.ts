import gsap from 'gsap';
import type { CameraPose } from '../engine/CameraRig';
import type { DirectorDeps } from './MatchDirector';
import { PLAYER_COLORS, TABLE, type PlayerId } from '../engine/layout';
import type { Exhibit } from '../ui/instruments/Instruments';
import { h } from '../ui/hud/dom';
import { icon, type IconName } from '../ui/hud/glyphs';
import { VaultFoley, type VaultSound } from './VaultFoley';
import { TOUR_SECONDS, VaultSequence, type VaultPose } from './VaultSequence';
import '../ui/hud/css/vault.css';

interface View {
  name: string;
  wide: VaultPose;
  tall: VaultPose;
  orbit: number | 'full';
  tilt: number;
  /** The portrait camera looks down the long axis of the table, from player one. */
  across?: boolean;
  floor?: number;
  /** A long portrait orbit can clear the table yet run into a side pier. */
  portraitFloor?: number;
  sound?: VaultSound;
  exhibit?: Exhibit;
  /** Which bank to test first on a close-up. */
  lead?: PlayerId;
}

// The manual station starts with the drawer open. Park it first, then
// run the same outward stroke as the film. Macro views start on the keys.
const STATION_OPEN = 1.17;
const FIRST_KEY = 2.45;

/** Each view has a home position. A close-up has a much smaller safe arc than the room.
 * Portrait is staged independently: the camera can be on the other side of a detail. */
const VIEWS: readonly View[] = [
  { name: 'Sala del caveau', orbit: 0.79, tilt: 0.24, floor: 1.15,
    wide: [0, 5.55, 18.3, 0, 0.66, -2.2, 39, 0.63],
    tall: [0, 10.1, 26.4, 0, 0.18, -1.67, 78, 0.61] },
  { name: 'Consolle a 360°', orbit: 'full', tilt: 0.57, across: true, floor: 1.86,
    wide: [-6.3, 6.28, 17.71, 0, -0.5, -0.31, 39, 0.75],
    tall: [-17.62, 14.22, -0.14, 0, -0.25, -0.14, 55, 0.68] },
  { name: 'Vermiglio', orbit: 0.71, tilt: 0.43, across: true,
    wide: [-6.05, 4.86, 3.85, -4.78, 0, 0.02, 46, 0.75],
    tall: [-10.38, 7.24, 0.55, -4.48, 0, -0.07, 68, 0.63] },
  { name: 'Intarsi', orbit: 1.04, tilt: 0.37,
    wide: [-5.62, 1.47, 2.44, -4.59, 0.068, 1.28, 43, 0.48],
    tall: [-4.47, 2.25, 2.48, -4.60, 0.07, 1.1, 66, 0.45] },
  { name: 'Il quadrante', orbit: 1.32, tilt: 0.42, sound: 'iris',
    wide: [1.29, 3.61, 2.26, 0, 0.09, -0.47, 42, 0.73],
    tall: [1.69, 4.12, 3.29, 0, 0.14, -0.47, 57, 0.65] },
  { name: 'Diaframma', orbit: 1.38, tilt: 0.42, sound: 'iris',
    wide: [0.28, 1.39, 0.22, 0, 0.32, -0.55, 41, 0.28],
    tall: [0.38, 1.53, 0.42, 0, 0.33, -0.55, 57, 0.32] },
  { name: 'Cobalto', orbit: 0.69, tilt: 0.45, across: true, lead: 1,
    wide: [6.25, 4.91, 3.79, 4.74, 0, 0.01, 46, 0.78],
    tall: [-1.12, 7.21, -0.37, 5.08, 0, 0.02, 66, 0.63] },
  { name: 'Posti liberi', orbit: 0.77, tilt: 0.41, sound: 'drum', lead: 1,
    wide: [4.25, 2.03, -1.32, 3.74, 0.044, -2.77, 45, 0.47],
    tall: [4.07, 4.46, 0.61, 3.64, 0.04, -2.16, 75, 0.52] },
  { name: 'Targa in ottone', orbit: 0.49, tilt: 0.34, sound: 'flip',
    wide: [-0.41, 3.46, 3.58, 0, 0.13, 2.1, 46, 0.7],
    tall: [0, 5.06, 4.17, 0, 0.15, 1.59, 66, 0.73] },
  { name: 'Segnapunti', orbit: 0.64, tilt: 0.31,
    wide: [-4.37, 1.12, 8.86, -2.58, -0.32, 2.97, 49, 0.85],
    tall: [-6.27, 1.29, 6.47, -5.41, -0.28, 2.89, 63, 0.64] },
  { name: 'Il telaio', orbit: 0.71, tilt: 0.35,
    wide: [-13.84, -0.19, 2.54, -6.68, -1.03, -0.11, 42, 0.79],
    tall: [-15.91, 0.6, 3.92, -7.46, -1.12, 0.02, 66, 0.71] },
  { name: 'Lato di servizio', orbit: 0.69, tilt: 0.37, sound: 'counter',
    wide: [-3.34, 1.08, -8.51, 0.44, -0.74, -2.63, 42, 0.54],
    tall: [-4.26, 1.48, -8.66, -0.15, -0.63, -3.32, 63, 0.55] },
  { name: 'Contatori', orbit: 0.57, tilt: 0.28, sound: 'counter',
    wide: [-0.38, -0.26, -6.86, 0.02, -0.63, -3.72, 35, 0.49],
    tall: [-0.49, -0.27, -6.67, -0.771, -0.59, -3.71, 58, 0.48] },
  { name: 'Serratura', orbit: 0.64, tilt: 0.32, sound: 'bolt',
    wide: [-2.85, 3.24, -5.22, 0.3, 1.9, -16.55, 55, 0.48],
    tall: [1.25, 2.21, -7.68, 0, 2.15, -16.21, 64, 0.47] },
  { name: 'Schedario', orbit: 0.51, tilt: 0.28, sound: 'paper',
    wide: [5.8, 2.68, -13.89, 7.15, 1.065, -16.13, 38, 0.34],
    tall: [6.44, 2.44, -13.67, 7.06, 1.08, -16.17, 54, 0.35] },
  { name: 'Galleria ovest', orbit: 0.24, tilt: 0.16,
    wide: [-13.84, 2.1, 3.8, -19.6, 2, -14, 50, 0.66],
    tall: [-13.48, 2.88, 2.44, -22.68, 1.91, -11.88, 52, 0.62] },
  { name: 'Luci a pavimento', orbit: 0.87, tilt: 0.35,
    wide: [13.81, -2.08, 7.72, 12.62, -3.27, 6, 51, 0.48],
    tall: [12.74, -1.47, 8.26, 12.63, -3.22, 6.11, 64, 0.49] },
  { name: 'Vestibolo', orbit: 0.3, tilt: 0.16, sound: 'lift',
    wide: [-7.87, 2.63, 6.42, -2.06, 1.65, 24.7, 45, 0.64],
    tall: [-3.83, 2.71, 7.69, -0.67, 1.38, 26.98, 54, 0.61] },
  { name: 'Proiettore', orbit: 1.41, tilt: 0.76, sound: 'lamp',
    wide: [-1.52, 8.53, 3.46, 0, 9.51, 0.4, 39, 0.46],
    tall: [-0.88, 8.68, 3.04, 0, 9.49, 0.4, 69, 0.41] },
  { name: 'Postazione', orbit: 0.63, tilt: 0.65, floor: -2.63, portraitFloor: 9.42, exhibit: 'desk',
    wide: [-5, 7.35, 15.46, -0.25, 0.08, 0.68, 50.4, 0.78],
    tall: [-11.74, 14.69, -1.62, -1.7, -0.45, 0.2, 85, 0.74] },
  { name: 'Pulsantiera', orbit: 0.39, tilt: 0.27, floor: -0.46, exhibit: 'keys',
    wide: [-1.85, 0.58, 5.74, -0.63, -1.135, 4.34, 43, 0.32],
    tall: [-1.28, 1.15, 5.84, -0.58, -1.1, 4.38, 75, 0.4] },
  { name: 'Tabellone', orbit: 0.41, tilt: 0.21, floor: 0.7, exhibit: 'board',
    wide: [-10.67, 1.58, -0.35, -4.84, 1.04, -4.51, 37, 0.44],
    tall: [-8.66, 2.45, -0.08, -6.25, 0.91, -4.38, 74, 0.42] },
  { name: 'Contatti', orbit: 0.44, tilt: 0.26, floor: 0.36, exhibit: 'contacts',
    wide: [-8.79, 1.44, -8.67, -5.73, 0.48, -4.55, 42, 0.46],
    tall: [8.03, 1.18, -7.77, 7.28, 0.19, -4.23, 63, 0.44] },
  { name: 'Sala in asse', orbit: 0.85, tilt: 0.32, floor: 0.49, sound: 'lamp',
    wide: [0, 1.77, 20.94, 0, 2.5, -1.7, 54, 0.58],
    tall: [0, 2.33, 26.77, 0, 3.27, -2.07, 79, 0.57] },
];

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const folio = (i: number) => String(i).padStart(2, '0');
const GUIDE_LABEL = `Visita guidata, ${TOUR_SECONDS} secondi (G)`;

/** Project the eight corners of the casting onto the orbiting portrait lens.
 * The front, the end and a three-quarter view need very different widths.
 * Include a little free space on the sides and leave room for the bottom keys. */
function portraitLens(bearing: number, radius: number, height: number, aspect: number, fov: number): number {
  const c = Math.cos(bearing), s = Math.sin(bearing);
  const distance = Math.hypot(radius, height);
  const rise = height / distance, run = radius / distance;
  let span = 0;
  for (const x of [-8.87, 8.87]) for (const z of [-3.61, 3.61]) {
    const along = x * s + z * c;
    const width = Math.abs(x * c - z * s);
    for (const y of [0.39, -0.94]) {
      const depth = distance - along * run - y * rise;
      const up = Math.abs(y * run - along * rise);
      span = Math.max(span, width / (depth * aspect * 0.935), up / (depth * 0.76));
    }
  }
  return Math.tan(fov * Math.PI / 360) / Math.min(span, 1.72);
}

function key(id: string, label: string, symbol: IconName, text = ''): HTMLButtonElement {
  return h('button', 'va-vault__key is-' + id, { type: 'button', title: label, 'aria-label': label, 'data-tool': id },
    icon(symbol), text ? h('span', '', { text }) : null);
}

/** A visitor to the real, empty table. Input is confined to the modal so neither the
 * camera drag nor the demonstration can change a game, an inspected card or a seat. */
export class VaultTour {
  private readonly dialog = h('dialog', 'va-vault', { 'aria-label': 'Visita del caveau', 'data-interactive': '' });
  private readonly field = h('div', 'va-vault__field', {
    tabindex: '0', role: 'group', 'aria-label': 'Vista 3D. Frecce per cambiare vista, più e meno per lo zoom, spazio per azionare, H per nascondere i comandi.',
  });
  private readonly list = h('dialog', 'va-vault__index', { 'aria-label': 'Indice delle viste', 'data-interactive': '' });
  private readonly name = h('span', 'va-vault__name');
  private readonly number = h('span', 'va-vault__number');
  private readonly veil = h('div', 'va-vault__veil');
  private readonly controls = h('div', 'va-vault__controls');
  private readonly progress = h('span', 'va-vault__progress');
  private readonly chapter = h('span', 'va-vault__chapter');
  private readonly player = h('div', 'va-vault__player');
  private readonly run = key('drive', 'Aziona il tavolo', 'bolt', 'Aziona');
  private readonly fingers = new Map<number, [number, number]>();
  private index = 0;
  private aspect = 0;
  private yaw = 0;
  private pitch = 0;
  private minPitch = 0;
  private maxPitch = 0;
  private bearing = 0;
  private elevation = 0;
  private distance = 1;
  private zoom = 1;
  private dragged = false;
  private readonly original;
  private readonly travel = { file: 0, lift: 0, plate: 0 };
  private readonly foley: VaultFoley;
  private quiet = false;
  private demo: gsap.core.Timeline | null = null;
  private guide: VaultSequence | null = null;
  private motion: Animation | null = null;
  private disposed = false;

  constructor(private readonly d: DirectorDeps, close: () => void) {
    const { sm, hud, audio } = d;
    const rig = sm.rig;
    this.dialog.toggleAttribute('data-quiet', rig.calm);
    this.foley = new VaultFoley(audio, () => VIEWS[this.index]!.sound ?? 'table');
    this.original = { breathing: rig.breathing, parallax: rig.parallax, handheld: rig.handheld, sway: rig.sway };
    rig.breathing = rig.parallax = rig.handheld = rig.sway = rig.lensShift = 0;
    sm.pedestal.setGlow('#F2BF76', 0.85, 0.19);
    sm.setTurn(null);
    const previous = key('prev', 'Vista precedente', 'chevron');
    const next = key('next', 'Vista successiva', 'chevron');
    const back = key('back', 'Torna al menu', 'back', 'Menu');
    const hide = key('hide', 'Nascondi i comandi (H)', 'eye');
    const reset = key('reset', 'Ripristina la vista (0)', 'reroll');
    const watch = key('watch', GUIDE_LABEL, 'play', 'Visita guidata');
    const explore = key('explore', 'Interrompi e osserva da vicino (Esc)', 'orbit', 'Esplora qui');
    watch.onclick = () => this.playGuide();
    explore.onclick = () => this.stop();
    this.player.hidden = true;
    this.player.append(this.chapter, explore, this.progress);
    const face = h('button', 'va-vault__caption', {
      type: 'button', title: 'Indice delle viste (I)', 'aria-haspopup': 'dialog', 'data-tool': 'index',
      'aria-live': 'polite', 'aria-atomic': 'true',
    }, h('span', 'va-vault__folio', null, icon('grid'), this.number), this.name);
    const openIndex = this.bindIndex();
    face.onclick = openIndex;
    const nav = h('div', 'va-vault__nav', { role: 'group', 'aria-label': 'Viste del caveau' }, previous, face, next, this.run);
    const hint = h('div', 'va-vault__hint', null, icon('orbit'),
      h('span', '', { text: 'Trascina per ruotare' }),
      h('span', 'va-vault__wheel', { text: 'Rotella per lo zoom' }),
      h('span', 'va-vault__pinch', { text: 'Due dita per lo zoom' }));
    this.controls.append(back, h('div', 'va-vault__tools', null, watch, reset, hide), hint, nav);
    this.dialog.append(this.field, this.veil, this.controls, this.player, this.list);
    previous.onclick = () => this.step(-1);
    next.onclick = () => this.step(1);
    back.onclick = close;
    hide.onclick = () => this.toggleControls();
    reset.onclick = () => this.home();
    this.run.onclick = () => this.activate();
    this.run.setAttribute('aria-pressed', 'false');
    this.dialog.oncancel = e => {
      e.preventDefault();
      if (this.guide) this.stop();
      else close();
    };
    this.dialog.onkeydown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (this.guide) {
        const k = e.key.toLowerCase();
        if (k === 'h') {
          if (!e.repeat) this.toggleControls();
        } else if (k === 'escape' || k === ' ' || k === 'g') {
          if (!e.repeat) this.stop();
        } else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const sign = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
      switch (e.key.toLowerCase()) {
        case 'arrowleft':
        case 'arrowright':
          if (e.shiftKey) this.orbit(sign * 0.074, 0);
          else if (!e.repeat) this.step(sign);
          break;
        case 'arrowup':
        case 'arrowdown':
          if (e.shiftKey) this.orbit(0, sign * 0.052);
          else this.zoomBy(Math.pow(1.13, sign));
          break;
        case '0': this.home(); break;
        case '-': this.zoomBy(1 / 1.14); break;
        case '+':
        case '=': this.zoomBy(1.14); break;
        case 'i': if (!e.repeat) openIndex(); break;
        case 'g': if (!e.repeat) this.playGuide(); break;
        case 'h': if (!e.repeat) this.toggleControls(); break;
        case ' ':
          if (e.target !== this.field && e.target !== this.dialog) return;
          if (!e.repeat) this.activate();
          break;
        case 'escape': if (!e.repeat) close(); break;
        default: return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    this.bindGestures();
    this.home();
    hud.showVault(this.dialog);
    this.field.focus({ preventScroll: true });
    audio.play('ui_panel_open', { volume: 0.56 });
  }

  /** A second native modal keeps the inspection camera inert while browsing.
   * Entries follow the same order as the arrow keys, even after a screen rotation. */
  private bindIndex(): () => void {
    const list = this.list;
    const dismiss = key('dismiss', 'Chiudi indice', 'close');
    const guide = key('guide', GUIDE_LABEL, 'play', `${TOUR_SECONDS} s`);
    guide.onclick = () => this.playGuide();
    const entries = VIEWS.map((view, i) => {
      const row = h('button', 'va-vault__entry', { type: 'button', 'data-page': i + 1 },
        h('span', '', { text: folio(i + 1) }), view.name);
      row.onclick = () => {
        list.close();
        if (i !== this.index) this.step(i - this.index);
        this.field.focus({ preventScroll: true });
      };
      return row;
    });
    const grid = h('div', 'va-vault__entries', null, ...entries);
    list.append(h('div', 'va-vault__index-head', null,
      h('div', '', null, h('span', 'va-vault__number', { text: 'CAVEAU 07' }), h('h2', '', { text: 'Indice delle viste' })),
      guide, dismiss), grid);
    dismiss.onclick = () => list.close();
    list.onclick = e => { if (e.target === list) list.close(); };
    list.onkeydown = e => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (e.key.toLowerCase() === 'g') {
        if (!e.repeat) this.playGuide();
        return;
      }
      if (e.key.toLowerCase() === 'i') {
        if (!e.repeat) list.close();
        return;
      }
      const i = entries.indexOf(e.target as HTMLButtonElement);
      if (i < 0) return;
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      let next = i;
      switch (e.key) {
        case 'ArrowRight': next++; break;
        case 'ArrowLeft': next--; break;
        case 'ArrowDown': next += cols; break;
        case 'ArrowUp': next -= cols; break;
        case 'Home': next = 0; break;
        case 'End': next = entries.length - 1; break;
        default: return;
      }
      e.preventDefault();
      entries[clamp(next, 0, entries.length - 1)]!.focus();
    };
    return () => {
      entries.forEach((entry, i) => entry.setAttribute('aria-current', String(this.index === i)));
      list.showModal();
      entries[this.index]!.focus();
    };
  }

  private toggleControls(): void {
    const panel = this.guide ? this.player : this.controls;
    panel.hidden = !panel.hidden;
    this.field.focus({ preventScroll: true });
  }

  private home(): void {
    const view = VIEWS[this.index]!;
    this.aspect = this.d.sm.rig.camera.aspect;
    const tall = this.aspect < 0.91;
    const [x, y, z, tx, ty, tz, fov, aperture] = tall ? view.tall : view.wide;
    this.d.sm.exhibitPrint(tall && !!view.across);
    this.d.hud.exhibitControls(view.exhibit ?? null);
    // Clip the pitch in angle space so dragging away from a stop always responds
    // immediately. Keep the eye between the pier shoes and the first ceiling beam.
    const reach = Math.hypot(x - tx, y - ty, z - tz);
    this.bearing = Math.atan2(x - tx, z - tz);
    this.distance = reach;
    const angle = (h: number) => Math.asin(clamp((h - ty) / reach, -1, 1));
    const elevation = angle(y);
    this.elevation = elevation;
    const floor = tall ? view.portraitFloor ?? view.floor : view.floor;
    this.minPitch = Math.max(-view.tilt, Math.max(-0.3, angle(floor ?? TABLE.floorY + 0.51)) - elevation);
    this.maxPitch = Math.min(view.tilt, Math.min(1.5, angle(15.85)) - elevation);
    const framing: CameraPose = {
      position: [x, y, z], target: [tx, ty, tz], fov, aperture, fit: tall ? 0 : 1,
    };
    this.yaw = this.pitch = 0;
    this.zoom = 1;
    this.d.sm.rig.cut(framing);
    if (view.orbit === 'full') this.orbit(0, 0);
    this.name.textContent = view.name;
    this.number.textContent = 'CAVEAU 07   /   ' + folio(this.index + 1) + ' — ' + folio(VIEWS.length);
    this.dialog.dataset.view = String(this.index + 1);
  }

  private step(by: number): void {
    const next = (this.index + by + VIEWS.length) % VIEWS.length;
    if (this.demo && (VIEWS[this.index]!.exhibit || VIEWS[next]!.exhibit)) this.stop();
    this.foley.stop();
    this.d.sm.key.resetAim();
    this.index = next;
    this.home();
    this.motion?.cancel();
    if (!this.d.sm.rig.calm) {
      this.motion = this.veil.animate([{ opacity: 0.91 }, { opacity: 0 }], { duration: 318, easing: 'ease-out' });
    }
    this.d.audio.play('stat_tick', { rate: 0.81, pan: Math.sign(by) * 0.32, volume: 0.29 });
  }

  private orbit(dx: number, dy: number): void {
    const v = VIEWS[this.index]!;
    this.pitch = clamp(this.pitch + dy, this.minPitch, this.maxPitch);
    if (v.orbit === 'full') {
      // The vault-side aisle follows an ellipse inside the row of piers. It meets
      // the front semicircle tangentially. Widen the lens at the same time.
      this.yaw = (this.yaw + dx) % (2 * Math.PI);
      const bearing = this.bearing + this.yaw;
      const back = Math.max(0, -Math.cos(bearing));
      const side = Math.abs(Math.sin(bearing));
      const tall = this.aspect < 0.91;
      const angle = this.elevation + this.pitch;
      const horizon = this.distance * Math.cos(angle);
      // The short piers stand at ±19 on the ends, and the archive piers at
      // z = −11.5. Stay inside both rows, even at the lowest tilt.
      const radius = tall ? horizon : this.distance;
      const reach = 1 / Math.sqrt(1 + Math.max(0, (radius / 17.68) ** 2 - 1) * side * side
        + Math.max(0, (radius / 10.24) ** 2 - 1) * back * back);
      if (tall) {
        const height = this.distance * Math.sin(angle);
        const rise = height + Math.max(0, 12.5 - height) * back * back;
        const lens = portraitLens(bearing, horizon * reach, rise, this.aspect, v.tall[6]);
        this.d.sm.rig.inspectView(this.yaw, this.pitch, this.zoom * lens, reach, rise - height * reach);
        return;
      }
      // A three-quarter view puts a foot of the plinth much closer to the lens.
      // Lower the aim to include it and soften perspective as the eye rises.
      const base = 1 - 0.21 * back - (0.15 + 0.32 * back) * side * side;
      const high = 1 - 0.67 * side * Math.max(0, this.pitch);
      const offset = -0.67 * side * side;
      this.d.sm.rig.inspectView(this.yaw, this.pitch, this.zoom * reach * base * high, reach, offset);
    } else {
      this.yaw = clamp(this.yaw + dx, -v.orbit, v.orbit);
      this.d.sm.rig.inspectView(this.yaw, this.pitch, this.zoom);
    }
  }

  private zoomBy(ratio: number): void {
    this.zoom = clamp(this.zoom * ratio, 0.88, 2.62);
    this.orbit(0, 0);
  }

  private bindGestures(): void {
    const field = this.field;
    const span = () => {
      const [a, b] = this.fingers.values();
      return a && b ? Math.max(12, Math.hypot(a[0] - b[0], a[1] - b[1])) : 0;
    };
    field.onpointerdown = e => {
      if (this.guide) return;
      if (e.button !== 0 || this.fingers.size >= 2) return;
      if (!this.fingers.size) this.dragged = false;
      field.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    };
    field.onpointermove = e => {
      const from = this.fingers.get(e.pointerId);
      if (!from) return;
      const dx = e.clientX - from[0], dy = e.clientY - from[1];
      if (!this.dragged && Math.abs(dx) + Math.abs(dy) < 3) return;
      this.dragged = true;
      const start = span();
      from[0] = e.clientX;
      from[1] = e.clientY;
      if (start) this.zoomBy(span() / start);
      else {
        const sweep = VIEWS[this.index]!.orbit === 'full' ? 4.68 : 2.27;
        this.orbit(-dx * sweep / field.clientWidth, dy * 1.42 / field.clientHeight);
      }
    };
    field.onpointerup = e => {
      if (this.guide) { this.toggleControls(); return; }
      if (this.fingers.delete(e.pointerId) && !this.dragged && this.controls.hidden) this.toggleControls();
    };
    field.onlostpointercapture = field.onpointercancel = e => { this.fingers.delete(e.pointerId); };
    field.ondblclick = () => { if (!this.guide) this.home(); };
    field.onwheel = e => {
      if (this.guide || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      this.zoomBy(Math.exp(clamp(-e.deltaY * (e.deltaMode ? 0.052 : 0.0014), -0.36, 0.36)));
    };
  }

  private playGuide(): void {
    if (this.d.sm.rig.calm || this.guide) return;
    if (this.list.open) this.list.close();
    if (this.demo) this.stop();
    this.fingers.clear();
    this.motion?.cancel();
    this.guide = new VaultSequence(this.d.sm, VIEWS, this.foley);
    this.dialog.toggleAttribute('data-guided', true);
    this.controls.hidden = true;
    this.player.hidden = false;
    this.field.focus({ preventScroll: true });
    this.update(0);
  }

  /** Run one cycle of the actual motor, dock lighting and score rails. No game state,
   * score or card allocation is ever made by this demonstration. */
  private activate(): void {
    if (this.demo) { this.stop(); return; }
    const { sm, audio } = this.d;
    const quiet = sm.rig.calm;
    this.quiet = quiet;
    const start: PlayerId = VIEWS[this.index]!.lead ?? 0;
    const other: PlayerId = start ? 0 : 1;
    const sequence = gsap.timeline({ onComplete: () => this.stop() });
    this.demo = sequence;
    this.run.setAttribute('aria-pressed', 'true');
    this.run.title = 'Ferma il tavolo';
    this.run.querySelector('span')!.textContent = 'Ferma';
    audio.play('ui_select_pick', { volume: 0.41, rate: 0.69 });
    if (VIEWS[this.index]!.exhibit) {
      const station = VIEWS[this.index]!.exhibit === 'desk' && !quiet;
      const lead = station ? STATION_OPEN + FIRST_KEY : 0;
      if (station) {
        sequence.call(() => this.foley.cue('rail', 0.21, 1.21, -0.07), [], 0.05);
        sequence.call(() => this.foley.cue('steel', 0.23, 0.81), [], 0.82);
        sequence.call(() => this.foley.cue('rail', 0.29, 1 / 0.86, -0.23), [], STATION_OPEN + 0.1);
        sequence.call(() => this.foley.cue('knock', 0.24, 1.05), [], STATION_OPEN + 0.89);
      }
      sm.setTurn(quiet ? 1 : 0);
      if (VIEWS[this.index]!.exhibit === 'contacts') {
        // The socket shares its lamp with the front panel. Check both
        // pointing instruments below it on the two switch closures.
        const test = (p: PlayerId) => sm.setScore(p, p ? 3 : 5);
        if (quiet) { test(0); test(1); }
        else {
          sequence.call(() => test(0), [], 1.57);
          sequence.call(() => test(1), [], 4.34);
        }
      }
      if (!quiet) {
        sequence.call(() => this.foley.cue('spring', 0.26, 0.83), [], lead + 0.58);
        sequence.call(() => this.foley.cue('latch', 0.46, 1.11), [], lead + 1.57);
        sequence.call(() => this.foley.cue('latch', 0.24, 1.49), [], lead + 1.85);
        sequence.call(() => { sm.setTurn(1); this.foley.cue('glass', 0.15, 0.88, -0.54, 0.54); }, [], lead + 3.19);
        sequence.call(() => this.foley.cue('latch', 0.34, 1.04), [], lead + 4.34);
      }
      sequence.to({}, { duration: lead + 4.95 }, 0);
      return;
    }
    if (!quiet) {
      this.foley.measure(sequence);
      if (VIEWS[this.index]!.sound === 'lamp') sm.key.aimAt(sm.slots[start][4]!.center);
      sm.pedestal.present(true);
      sm.pedestal.kick(4.2, 2.54);
      sm.wave(0, -0.55, '#F1B968', 0.83, 8.3);
    }
    sm.pedestal.setGlow('#FFC371', 2.34, 0.31);
    sm.setTurn(start);
    sm.exhibitVacancies(start, 0);
    sm.exhibitVacancies(other, 0);
    const bank = (p: PlayerId, count: number) => {
      sm.setScore(p, count);
      sm.exhibitVacancies(p, count);
      if (!quiet) this.foley.point(p, count);
      sm.slots[p].forEach((slot, i) => slot.setState(i < count ? 'available' : 'idle'));
    };
    if (quiet) {
      this.travel.file = this.travel.lift = this.travel.plate = 1;
      bank(start, 5);
      bank(other, 3);
    } else {
      sequence.to(this.travel, { file: 1, duration: 0.81, ease: 'power2.inOut' }, 0.24);
      sequence.to(this.travel, { file: 0, duration: 0.9, ease: 'power2.inOut' }, 3.64);
      sequence.to(this.travel, { lift: 1, duration: 1.27, ease: 'sine.inOut' }, 0.31);
      sequence.to(this.travel, { lift: 0, duration: 1.39, ease: 'sine.inOut' }, 3.28);
      // Dwell on edge so the counter-rotating lead screws can be inspected.
      sequence.to(this.travel, { plate: 0.47, duration: 0.7, ease: 'sine.inOut' }, 0.24);
      sequence.to(this.travel, { plate: 1, duration: 0.84, ease: 'sine.inOut' }, 1.47);
      sequence.to(this.travel, { plate: 0, duration: 1.21, ease: 'sine.inOut' }, 3.33);
      for (let i = 1; i <= 7; i++) {
        sequence.call(() => bank(start, i), [], i * 0.16);
        sequence.call(() => bank(other, i), [], 1.54 + i * 0.16);
      }
      sequence.call(() => {
        sm.setTurn(other);
        if (VIEWS[this.index]!.sound === 'lamp') sm.key.aimAt(sm.slots[other][4]!.center);
        sm.pedestal.setGlow(PLAYER_COLORS[other], 2.5, 0.36);
        sm.wave(0, -0.55, PLAYER_COLORS[other], 0.86, 7.64);
        audio.play('stat_tick', { volume: 0.37, rate: 0.72 });
      }, [], 1.47);
      sequence.call(() => {
        sm.key.resetAim();
        sm.pedestal.launch(0.9);
        sm.wave(0, -0.55, '#FFDA92', 0.92, 8.96);
        sm.pedestal.setGlow('#FFCE8B', 1.83, 0.36);
        audio.play('ui_select_pick', { volume: 0.41, rate: 0.62 });
      }, [], 3.15);
    }
    sequence.to({}, { duration: 0.1 }, 4.85);
  }

  private stop(): void {
    const guide = this.guide;
    if (guide) {
      guide.destroy();
      this.guide = null;
      this.dialog.removeAttribute('data-guided');
      this.player.hidden = true;
      this.controls.hidden = false;
      if (!this.disposed) {
        this.index = guide.view - 1;
        this.home();
        this.field.focus({ preventScroll: true });
      }
    }
    this.demo?.kill();
    this.foley.stop();
    this.demo = null;
    const { sm } = this.d;
    this.travel.file = this.travel.lift = this.travel.plate = 0;
    sm.exhibitTravel(0, 0);
    sm.nameDrum.exhibit(null);
    sm.exhibitVacancies(0, null);
    sm.exhibitVacancies(1, null);
    sm.key.resetAim(sm.rig.calm || this.disposed);
    sm.pedestal.present(false);
    sm.pedestal.kick(0, 0.06);
    sm.pedestal.setGlow('#F2BF76', 0.85, 0.35);
    sm.resetScore();
    sm.setTurn(null);
    for (const row of sm.slots) for (const slot of row) slot.setState('idle');
    this.run.setAttribute('aria-pressed', 'false');
    this.run.title = 'Aziona il tavolo';
    if (!this.disposed) this.d.hud.exhibitControls(VIEWS[this.index]!.exhibit ?? null);
    this.run.querySelector('span')!.textContent = 'Aziona';
  }

  update(dt: number): void {
    const calm = this.d.sm.rig.calm;
    this.dialog.toggleAttribute('data-quiet', calm);
    if (this.guide) {
      const guide = this.guide;
      if (calm) { this.stop(); return; }
      guide.update(dt);
      this.d.hud.exhibitControls(VIEWS[guide.view - 1]!.exhibit ?? null, guide.instrumentTime);
      if (guide.progress >= 1) { this.stop(); return; }
      if (this.dialog.dataset.view !== String(guide.view) || guide.progress === 0) {
        this.dialog.dataset.view = String(guide.view);
        this.chapter.textContent = VIEWS[guide.view - 1]!.name;
      }
      this.progress.style.transform = `scaleX(${guide.progress})`;
      return;
    }
    if (this.demo && this.quiet !== calm) this.stop();
    if (this.demo) {
      const show = VIEWS[this.index]!.exhibit;
      if (show) {
        const t = this.demo.time();
        const sample = show === 'desk' ? Math.max(0, 0.94 - t, t - STATION_OPEN) : FIRST_KEY + t;
        this.d.hud.exhibitControls(show, calm ? 6.51 : sample);
      }
      const sm = this.d.sm;
      sm.exhibitTravel(this.travel.file, this.travel.lift);
      sm.nameDrum.exhibit(VIEWS[this.index]!.sound === 'flip' ? this.travel.plate : null);
    }
    if (Math.abs(this.aspect - this.d.sm.rig.camera.aspect) > 0.006) this.home();
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.demo || this.guide) this.stop();
    this.motion?.cancel();
    const { sm, hud } = this.d;
    sm.exhibitPrint(null);
    if (this.list.open) this.list.close();
    hud.closeVault(this.dialog);
    Object.assign(sm.rig, this.original);
    sm.rig.cut('title');
  }
}
