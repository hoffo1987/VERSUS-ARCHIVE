import * as THREE from 'three/webgpu';
import { BRASS, Enamel, IVORY, Pin, approach, metal, plate } from './kit';

/** distance of the plaques from the lens, world units (nothing of the vault ever comes this close to it) */
const DEPTH = 2.6;
/** the lamp that travels with the plaques (the vault's lights are far away from the lens), in camera space */
const LAMP = { at: new THREE.Vector3(0.3, 1.1, -1.2), color: '#FFF0DC', intensity: 7, distance: 7, decay: 1.6 };

interface Plaque {
  root: THREE.Group;
  body: THREE.Group;
  face: Enamel;
  pin: Pin;
  el: HTMLElement;
  hot: number;
  press: number;
  ratio: number;
}

/**
 * The title's menu as objects: four plaques, an enamelled panel in a bevelled steel body, that travel with the
 * lens. Each sits where its button is laid out in the page (so the page's layout and its entrance are the
 * plaque's), and the button's print (seal, title, sub-line) is pinned to the panel: it turns and comes forward
 * with it. The first is brass, the others ivory.
 */
export class TitlePlaques {
  private readonly group = new THREE.Group();
  private readonly plaques: Plaque[] = [];
  private readonly steel = metal('#30353C', 0.32, 0.3);
  private readonly brass = metal('#B7985F', 0.3, 0.2);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly watched = new WeakSet<HTMLElement>();
  private readonly hover = new Set<HTMLElement>();
  private readonly down = new Set<HTMLElement>();

  /** the lamp as it was lent, given back when the plaques leave */
  private lent: { color: THREE.Color; distance: number; decay: number } | null = null;

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    private readonly lamp: THREE.PointLight,
  ) {
    if (!camera.parent) scene.add(camera);
    this.group.name = 'TitlePlaques';
    this.group.visible = false;
    // the plaques are built over their buttons when the title is laid out: a sample of their materials, never
    // drawn, is there for the boot to compile (`unveil`)
    const sample = new THREE.Group();
    sample.visible = false;
    for (const m of [this.steel, this.brass, new Enamel(IVORY, 0.74, 'z').material]) sample.add(new THREE.Mesh(plate(1, 0.2, 0.05, 0.018, 0.006), m));
    this.group.add(sample);
    camera.add(this.group);
  }

  /** Takes the lamp while the plaques are up, gives it back as it was when they leave. */
  private light(camera: THREE.PerspectiveCamera, on: boolean): void {
    const l = this.lamp;
    if (on) {
      if (!this.lent) {
        this.lent = { color: l.color.clone(), distance: l.distance, decay: l.decay };
        l.color.set(LAMP.color);
        l.intensity = LAMP.intensity;
        l.distance = LAMP.distance;
        l.decay = LAMP.decay;
      }
      camera.updateWorldMatrix(true, false);
      l.position.copy(LAMP.at).applyMatrix4(camera.matrixWorld);
    } else if (this.lent) {
      l.color.copy(this.lent.color);
      l.intensity = 0;
      l.distance = this.lent.distance;
      l.decay = this.lent.decay;
      this.lent = null;
    }
  }

  private watch(el: HTMLElement): void {
    if (this.watched.has(el)) return;
    this.watched.add(el);
    const on = (set: Set<HTMLElement>, add: boolean) => () => {
      if (add) set.add(el);
      else set.delete(el);
    };
    el.addEventListener('pointerenter', on(this.hover, true));
    el.addEventListener('pointerleave', on(this.hover, false));
    el.addEventListener('focus', on(this.hover, true));
    el.addEventListener('blur', on(this.hover, false));
    el.addEventListener('pointerdown', on(this.down, true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) el.addEventListener(ev, on(this.down, false));
  }

  private build(el: HTMLElement, ratio: number): Plaque {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    body.add(new THREE.Mesh(plate(1.022, ratio + 0.022, 0.07, 0.026, 0.01), this.steel));
    const rim = new THREE.Mesh(plate(1.006, ratio + 0.006, 0.05, 0.02, 0.004), this.brass);
    rim.position.z = 0.002;
    body.add(rim);
    const face = new Enamel(el.classList.contains('is-primary') ? BRASS : IVORY, 0.74, 'z');
    const panel = new THREE.Mesh(plate(1, ratio, 0.05, 0.018, 0.006), face.material);
    panel.position.z = 0.007;
    body.add(panel);
    this.group.add(root);
    this.watch(el);
    const print = el.querySelector<HTMLElement>('.va-plaque-btn__face') ?? el;
    return { root, body, face, pin: new Pin(print, body, 1, ratio, 1, 1, 'xy', 0.0075), el, hot: 0, press: 0, ratio };
  }

  /** Camera-space point at `DEPTH` for a window position. */
  private at(camera: THREE.PerspectiveCamera, px: number, py: number, out: THREE.Vector3): THREE.Vector3 {
    out.set((px / window.innerWidth) * 2 - 1, 1 - (py / window.innerHeight) * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse);
    return out.multiplyScalar(-DEPTH / out.z);
  }

  /** Place the plaques over their buttons and pin the prints (for the camera given to `setView`). */
  frame(camera: THREE.PerspectiveCamera, dt: number, buttons: readonly HTMLElement[], on: boolean): void {
    this.group.visible = on;
    this.light(camera, on);
    if (!on) return;
    // every read of the layout first, then the writes
    const rects = buttons.map((el) => ({ r: el.getBoundingClientRect(), w: el.offsetWidth, h: el.offsetHeight }));
    buttons.forEach((el, i) => {
      const { r, w, h } = rects[i]!;
      let p = this.plaques[i];
      if (w < 4 || h < 4) {
        if (p) p.root.visible = false;
        return;
      }
      const ratio = h / w;
      if (!p || p.el !== el || Math.abs(p.ratio - ratio) > 0.004) {
        if (p) this.group.remove(p.root);
        p = this.build(el, ratio);
        this.plaques[i] = p;
      }
      p.root.visible = true;
      const left = this.at(camera, r.left, r.top + r.height / 2, this.a);
      const right = this.at(camera, r.right, r.top + r.height / 2, this.b);
      p.root.position.set((left.x + right.x) / 2, left.y, -DEPTH);
      p.root.scale.setScalar(right.x - left.x);
      p.hot = approach(p.hot, this.hover.has(el) ? 1 : 0, 14, dt);
      p.press = approach(p.press, this.down.has(el) ? 1 : 0, 30, dt);
      // at rest the plaque is turned a little away (its far edge recedes, the bevel shows); under the pointer it
      // swings to face the lens and comes forward
      p.body.position.set(0.012 * p.hot, 0, 0.075 * p.hot - 0.04 * p.press);
      p.body.rotation.set(0, 0.13 - 0.2 * p.hot, 0);
      const primary = el.classList.contains('is-primary');
      p.face.paint(primary ? BRASS : IVORY, 0.74 + 0.16 * p.hot);
      p.face.step(dt);
      p.root.updateWorldMatrix(true, true);
      p.pin.size(w, h);
      p.pin.place(r.left, r.top);
    });
  }
}
