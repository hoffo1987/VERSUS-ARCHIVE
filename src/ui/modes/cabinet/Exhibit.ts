import type { DirectorDeps } from '../../../game/MatchDirector';
import type { Format } from '../../../net/tableProtocol';
import { getCharacter } from '../../../data/roster';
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
  private inspecting = false;
  private observer: ResizeObserver;
  private marker: HTMLButtonElement | null = null;
  private pocket: HTMLButtonElement | null = null;
  private format: Format = 'box';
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
  private wanted = '';
  private printed = '';
  private printJob = 0;
  private hidden = false;
  private moment = '';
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

  mount(body: HTMLElement, format: Format, turn?: string) {
    this.stop();
    this.observer.disconnect();
    this.format = format;
    const selected = body.dataset.opponent ?? null;
    if (selected !== null && selected !== this.cabinet.boss) this.gesture = true;
    this.cabinet.boss = selected;
    const phase = body.querySelector<HTMLElement>('.mx-decision')?.dataset.phase;
    if (turn !== undefined && phase && turn !== this.moment) {
      this.moment = turn;
      this.gesture = ['take', 'call', 'attack', 'reward', 'award', 'bet', 'formation', 'partner', 'return', 'vote', 'recruit'].includes(phase);
    } else if (turn !== undefined && !phase) {
      this.moment = '';
      if (selected === null) this.gesture = false;
    }
    const prop = body.querySelector<HTMLElement>('.mx-exhibit[data-piece]');
    this.piece = (prop?.dataset.piece as DisplayId | undefined) ?? format;
    this.frame = null;
    this.active = false;
    this.observer.observe(body);
    const podium = body.querySelector<HTMLElement>('.mx-podium');
    const lamps = podium?.dataset.lamps ?? prop?.dataset.lamps ??
      body.querySelector<HTMLElement>('.mx-specimen[data-price]')?.dataset.price;
    this.cabinet.podium(podium ? podium.classList.contains('is-lost') ? 'lost' : 'won' : null,
      lamps === undefined ? null : Number(lamps));
    const input = body.querySelector<HTMLInputElement>('input.mx-code');
    if (input && !this.wired.has(input)) {
      this.wired.add(input);
      input.addEventListener('input', () => this.cabinet.podium(null, input.value.length));
    }
    // Only public, single-card displays have a 3D counterpart. Sealed backs and
    // other people's selections never create a request in the portrait cache.
    const sheet = body.querySelector<HTMLElement>('.mx-specimen > div.mx-plate[data-specimen], .mx-inspect > div.mx-plate[data-specimen]');
    const id = sheet?.dataset.specimen;
    const card = id && this.d.factory && getCharacter(id);
    this.focus(!!card && !!sheet!.closest('.mx-inspect'));
    if (card && !sheet!.querySelector('.mx-exhibit')) {
      const view = exhibit(card.name);
      view.classList.add('mx-glass');
      view.setAttribute('aria-label', 'Gira la lastra di ' + card.name);
      view.title = 'Gira la lastra · trascina per ruotare';
      sheet!.append(view);
    }
    this.load(card ? card.id : '');
    this.marker = body.querySelector<HTMLButtonElement>('.mx-exhibit:not(.mx-pocket)');
    if (this.marker) this.wire(this.marker);
    this.pocket = null;
    if (!sheet && (body.matches('.mx-setup') || (body.matches('.mx-play') && body.querySelector('.mx-decision')))) {
      // Narrow hands cannot fit the object between the cards. Reuse that same
      // object in the headroom above the controls, only when it already fits.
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
      this.cabinet.rotate(this.printed ? Math.PI : isCalm() ? Math.PI / 2 : tau, false);
      this.frame = null;
      if (this.printed) this.d.audio.play('card_inspect_flip', { volume: .43, rate: .76 });
      else {
        const { key, volume, rate } = cabinetCue[this.piece];
        this.d.audio.play(key, { volume, rate });
      }
    });
  }

  private load(id: string) {
    if (this.wanted === id) return;
    this.wanted = id;
    const job = ++this.printJob;
    // Hide the previous framebuffer at once. The replacement texture might
    // arrive on a later frame, especially when passing a tablet to the next seat.
    if (this.printed) this.root.setAttribute('data-changing', '');
    this.cabinet.print(null);
    this.printed = '';
    this.root.removeAttribute('data-card-camera');
    const c = id && getCharacter(id);
    if (!c) return;
    this.d.factory.trim([c.imagePath]);
    void this.d.factory.createReady(c).then(slab => {
      if (job !== this.printJob || !this.root.isConnected) { slab.dispose(); return; }
      this.printed = id;
      this.cabinet.print(slab);
      this.frame = null;
    }).catch(() => {
      if (job === this.printJob) this.wanted = '';
    });
  }

  private focus(on: boolean) {
    if (this.inspecting === on) return;
    this.inspecting = on;
    this.d.rm.setFocus(on);
  }

  suspend() {
    this.hidden = true;
    this.focus(false);
    this.load('');
  }

  resume() {
    this.hidden = false;
    const target = this.root.querySelector<HTMLElement>('.mx-overlay:not([hidden]) .mx-dialog:is(.is-file,.is-pause)') ??
      this.root.querySelector<HTMLElement>('.mx-page > :first-child');
    if (target) this.mount(target, this.format);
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
    const setup = body.classList.contains('mx-setup');
    const narrow = setup ? width < 1190 : height > width && (width <= 740 || width <= height * .9);
    if (narrow && !this.marker?.offsetWidth) {
      // Neither relative positioning nor the absolute pocket affects offsetHeight.
      // Subtract both safe areas, leaving at least 16px around each side.
      const page = body.parentElement!;
      const style = getComputedStyle(page);
      const margin = Math.max(16, parseFloat(style.paddingTop), parseFloat(style.paddingBottom));
      room = Math.floor(Math.min(width * (setup ? .67 : .53), height * (setup ? .32 : .224),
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
    const rect = (!this.wanted || this.printed) ? marker?.getBoundingClientRect() : undefined;
    const show = !!(rect?.width && rect.height);
    this.visible = show && rect!.bottom > 0 && rect!.top < height;
    const side = !!rect && !!this.printed && !this.inspecting && width >= 965 && height >= 570 &&
      rect.left + rect.width / 2 >= rect.height * .93;
    this.root.toggleAttribute('data-tray', side);
    this.cabinet.display(this.visible, side);
    this.root.toggleAttribute('data-ambient', !show);
    if (rect && rect.width && rect.height) {
      const area = this.d.rm.canvas.getBoundingClientRect();
      const page = this.root.parentElement!.getBoundingClientRect();
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      const span = this.printed ? Math.min(rect.height, rect.width * 1.6) * 1.48 : Math.min(rect.width, rect.height);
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
    if (this.hidden) this.resume();
    const f = this.frame ??= this.measure();
    const dt = this.last ? (now - this.last) * .001 : .016;
    this.last = now;
    const scene = this.cabinet;
    scene.quality(this.d.rm.quality);
    scene.select(this.piece);
    if (this.gesture && this.visible && !this.inspecting) {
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
    this.root.toggleAttribute('data-card-camera', !!this.printed);
    this.root.removeAttribute('data-changing');
    if (!this.root.hasAttribute('data-lit')) this.root.setAttribute('data-lit', '');
  }

  dispose() {
    this.printJob++;
    this.focus(false);
    this.lens?.dispose();
    this.root.removeAttribute('data-depth');
    this.root.removeAttribute('data-tray');
    this.root.removeAttribute('data-card-camera');
    this.root.removeAttribute('data-changing');
    this.observer.disconnect();
    this.cabinet.dispose();
    this.root.removeAttribute('data-lit');
  }
}
