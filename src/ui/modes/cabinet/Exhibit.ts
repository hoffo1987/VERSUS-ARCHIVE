import type { DirectorDeps } from '../../../game/MatchDirector';
import type { Format } from '../../../net/tableProtocol';
import { exhibit } from '../kit';
import { displayStyle, type DisplayId } from '../catalog';
import { cabinetCue } from '../cues';
import { isCalm } from '../../hud/motion';
import { Cabinet, type Framing } from './Cabinet';
import { Lens } from './Lens';
import { tau } from './Workshop';

/** Projects the turntable into a reserved area of the live page. Layout is read only after
 * a resize, scroll or change of screen. Buttons and scroll remain native HTML. */
export class Exhibit {
  private cabinet: Cabinet;
  private lens?: Lens;
  private observer: ResizeObserver;
  private marker: HTMLButtonElement | null = null;
  private pocket: HTMLButtonElement | null = null;
  private piece: DisplayId = 'box';
  private visible = false;
  private frame: Framing | null = null;
  private active = false;
  private x = 0;
  private y = 0;
  private drag: { pointer: number; x: number; at: number; speed: number } | null = null;
  private dragged = false;
  private last = 0;
  private wired = new WeakSet<HTMLElement>();
  private gesture = false;

  constructor(private readonly d: DirectorDeps, private readonly root: HTMLElement, signal: AbortSignal) {
    this.cabinet = new Cabinet(d.rm.renderer.shadowMap.enabled);
    if (d.rm.grading && !d.rm.diag?.has('nopost')) this.lens = new Lens(d.rm, d.sm.scene);
    const reflow = () => { this.frame = null; };
    this.observer = new ResizeObserver(reflow);
    root.addEventListener('scroll', reflow, { capture: true, passive: true, signal });
    window.addEventListener('resize', reflow, { signal });
    root.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' || this.drag) {
        this.x = e.clientX / Math.max(1, innerWidth) * 2 - 1;
        this.y = e.clientY / Math.max(1, innerHeight) * 2 - 1;
      }
      const grip = this.drag;
      if (grip && e.pointerId === grip.pointer) {
        const dx = e.clientX - grip.x;
        if (!this.dragged && Math.abs(dx) <= 5) return;
        this.dragged = true;
        const angle = dx * 5.2 / Math.max(130, this.frame?.span ?? 300);
        const dt = Math.max(.008, (e.timeStamp - grip.at) * .001);
        grip.speed += (angle / dt - grip.speed) * (1 - Math.exp(-19 * dt));
        grip.at = e.timeStamp;
        grip.x = e.clientX;
        this.cabinet.rotate(angle, true);
      }
    }, { passive: true, signal });
    root.addEventListener('pointerleave', () => { this.x = this.y = 0; }, { signal });
  }

  mount(body: HTMLElement, format: Format) {
    this.stop();
    this.observer.disconnect();
    const selected = body.dataset.opponent ?? null;
    if (selected !== null && selected !== this.cabinet.boss) this.gesture = true;
    this.cabinet.boss = selected;
    if (!selected) this.gesture = false;
    const prop = body.querySelector<HTMLElement>('.mx-exhibit[data-piece]');
    this.piece = (prop?.dataset.piece as DisplayId | undefined) ?? format;
    this.frame = null;
    this.active = false;
    this.observer.observe(body);
    this.cabinet.count = prop?.dataset.lamps === undefined ? null : Number(prop.dataset.lamps);
    const input = body.querySelector<HTMLInputElement>('input.mx-code');
    if (input && !this.wired.has(input)) {
      this.wired.add(input);
      input.addEventListener('input', () => { this.cabinet.count = input.value.length; });
    }
    this.marker = body.querySelector<HTMLButtonElement>('.mx-exhibit:not(.mx-pocket)');
    if (this.marker) this.wire(this.marker);
    this.pocket = null;
    if (body.matches('.mx-setup')) {
      this.pocket = body.querySelector<HTMLButtonElement>('.mx-pocket');
      if (!this.pocket) {
        this.pocket = exhibit(displayStyle(this.piece).name);
        this.pocket.classList.add('mx-pocket');
        this.pocket.hidden = true;
        body.prepend(this.pocket);
      }
      this.wire(this.pocket);
      this.fitPocket();
    }
  }

  private wire(marker: HTMLButtonElement) {
    this.observer.observe(marker);
    if (this.wired.has(marker)) return;
    this.wired.add(marker);
    marker.addEventListener('pointerenter', () => { this.active = true; });
    marker.addEventListener('pointerleave', () => { if (!this.drag) this.active = false; });
    marker.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      this.dragged = false;
      this.drag = { pointer: e.pointerId, x: e.clientX, at: e.timeStamp, speed: 0 };
      marker.setPointerCapture(e.pointerId);
    });
    marker.addEventListener('lostpointercapture', e => {
      if (e.pointerId === this.drag?.pointer) this.stop(e.timeStamp);
    });
    marker.addEventListener('click', e => {
      if (this.dragged && e.detail > 0) return;
      this.cabinet.rotate(isCalm() ? Math.PI / 2 : tau, false);
      this.frame = null;
      const { key, volume, rate } = cabinetCue[this.piece];
      this.d.audio.play(key, { volume, rate });
    });
  }

  suspend() {
    this.stop();
    this.observer.disconnect();
    this.marker = this.pocket = null;
    this.frame = null;
    this.last = 0;
  }

  private stop(now?: number) {
    if (this.drag) {
      if (this.dragged) {
        const decay = now === undefined || isCalm() ? 0 : Math.exp(-Math.max(0, now - this.drag.at) / 58);
        this.cabinet.release(decay * this.drag.speed);
      }
      this.drag = null;
      this.active = false;
    }
  }

  private fitPocket() {
    const pocket = this.pocket;
    if (!pocket) return;
    const body = pocket.parentElement!;
    const { width, height } = this.d.rm.size;
    let room = 0;
    if (width < 1190 && !this.marker?.offsetWidth) {
      // Neither relative positioning nor the absolute pocket affects offsetHeight.
      // Subtract both safe areas, leaving at least 16px around each side.
      const page = body.parentElement!;
      const style = getComputedStyle(page);
      const margin = Math.max(16, parseFloat(style.paddingTop), parseFloat(style.paddingBottom));
      room = Math.floor(Math.min(width * .67, height * .32,
        height - body.offsetHeight - 2 * margin));
    }
    if (room < 102) {
      if (!pocket.hidden) {
        pocket.hidden = true;
        body.style.removeProperty('--niche');
      }
      return;
    }
    pocket.hidden = false;
    body.style.setProperty('--niche', room + 'px');
  }

  private measure(): Framing {
    const { width, height } = this.d.rm.size;
    this.fitPocket();
    const marker = this.pocket && !this.pocket.hidden ? this.pocket : this.marker;
    const rect = marker?.getBoundingClientRect();
    const show = !!(rect?.width && rect.height);
    this.visible = show && rect!.bottom > 0 && rect!.top < height;
    this.cabinet.display(this.visible);
    this.root.toggleAttribute('data-ambient', !show);
    if (rect && rect.width && rect.height) {
      const area = this.d.rm.canvas.getBoundingClientRect();
      const page = this.root.parentElement!.getBoundingClientRect();
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      const span = Math.min(rect.width, rect.height);
      this.root.style.setProperty('--ox', (cx - page.left) + 'px');
      this.root.style.setProperty('--oy', (cy - page.top) + 'px');
      this.root.style.setProperty('--span', span + 'px');
      return { width, height, x: cx - area.left, y: cy - area.top, span };
    }
    return { width, height, x: width / 2, y: height * .494, span: Math.max(height * 1.26, width * .69) };
  }

  get interval() {
    if (!this.frame) return 0;
    if (isCalm() && !this.drag) return 100;
    if (!this.visible) return 1000 / 18 - 1;
    return this.active || this.drag || this.d.rm.quality !== 'low' ? 1000 / 60 - 1.6 : 1000 / 30 - 1.6;
  }

  draw(now: number) {
    const f = this.frame ??= this.measure();
    const dt = this.last ? (now - this.last) * .001 : .016;
    this.last = now;
    const scene = this.cabinet;
    scene.quality(this.d.rm.quality);
    scene.select(this.piece);
    if (this.gesture && this.visible) {
      scene.gesture();
      this.gesture = false;
    }
    scene.frame(f, dt, isCalm(), this.x, this.y, this.active);
    if (this.lens) {
      try {
        this.lens.draw(scene.scene, scene.camera, f);
      } catch (e) {
        // A missing HDR target should only cost the post pass. Restore the
        // off-axis frustum before trying the direct path on the same frame.
        this.lens.dispose();
        this.lens = undefined;
        scene.frame(f, 0, isCalm(), this.x, this.y, this.active);
        console.warn('[Modalità] Correzione colore della vetrina non disponibile', e);
      }
    }
    if (!this.lens) this.d.rm.render(scene.scene, scene.camera);
    this.root.toggleAttribute('data-depth', !!this.lens && !!this.d.sm.scene);
    if (!this.root.hasAttribute('data-lit')) this.root.setAttribute('data-lit', '');
  }

  dispose() {
    this.lens?.dispose();
    this.root.removeAttribute('data-depth');
    this.observer.disconnect();
    this.cabinet.dispose();
    this.root.removeAttribute('data-lit');
  }
}
