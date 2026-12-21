import * as T from 'three/webgpu';
import { studioMap } from '../../../engine/studio';
import { preferences } from '../../../engine/preferences';
import { DEVICE } from '../../../engine/device';
import type { QualityTier } from '../../../engine/RendererManager';
import type { Slab } from '../../../engine/SlabFactory';
import { displayStyle, type DisplayId } from '../catalog';
import { Workshop, tau } from './Workshop';
import { rotunda } from './Rotunda';
import { sideTray } from './hardware';
import { Laurels } from './Laurels';
import { lock } from './Lock';
import { mystery, scales, timepiece, venom, wager } from './versus';
import { broadcast, diadem, gavel, radios, throne } from './party';
import { cipher, odyssey, warden } from './quests';

const builders: Record<DisplayId, (k: Workshop) => void> = {
  access: lock,
  box: mystery, market: scales, gift: venom, allin: wager, comeback: timepiece,
  bank: broadcast, pairs: radios, auction: gavel, thrones: throne, king: diadem,
  raid: warden, puzzle: cipher, survival: odyssey,
};

const lamp = (scene: T.Scene, color: string, level: number, x: number, y: number, z: number) => {
  const d = new T.DirectionalLight(color, level);
  d.position.set(x, y, z);
  scene.add(d);
  return d;
};

export interface Framing {
  x: number;
  y: number;
  span: number;
  width: number;
  height: number;
}

/** One camera, using the game's own renderer, studio reflections and colour transform.
 * An off-axis frustum puts the centre of the pedestal in its window in the layout. There
 * is no second WebGL context, readback or rasterised copy of the interface. */
export class Cabinet {
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(23, 1, .1, 55);
  private readonly set = new Workshop('#244468', '#a2d9ff');
  private readonly tint = rotunda(this.set);
  private readonly tray = sideTray(this.set);
  private readonly light = lamp(this.scene, '#ffe5ba', 3.13, -3.85, 5.9, 4.2);
  private readonly back = lamp(this.scene, '#82cfff', 3.35, 2.4, 2.6, -4);
  private readonly low = new T.PointLight('#91ceff', 4.1, 5, 2);
  private readonly turntable = new T.Group();
  private specimen: Workshop | null = null;
  private laurels?: Laurels;
  private outcome: 'won' | 'lost' | null = null;
  private count: number | null = null;
  boss: string | null = null;
  private plate: Slab | null = null;
  private cardAge = 0;
  private format?: DisplayId;
  private time = 0;
  private arrive = 0;
  private action = 1;
  private pointerX = 0;
  private pointerY = 0;
  private hover = 0;
  private rotation = 0;
  private turn = 0;
  private target = 0;
  private dragging = false;

  constructor(private readonly shadows: boolean) {
    this.scene.background = new T.Color('#070a10');
    this.scene.environment = studioMap();
    this.scene.environmentIntensity = .74;
    this.scene.add(this.set.root, this.turntable);
    this.set.build();
    this.scene.add(new T.HemisphereLight('#fff0e2', '#87755d', .28));
    lamp(this.scene, '#c7ddff', .68, 4, 1.3, 1.3);
    this.low.position.set(-1.28, -.48, -1.23);
    this.scene.add(this.low);
    if (shadows) {
      this.quality('high');
      this.light.shadow.camera.left = this.light.shadow.camera.bottom = -2.54;
      this.light.shadow.camera.right = this.light.shadow.camera.top = 2.54;
      this.light.shadow.camera.far = 14;
      this.light.shadow.camera.updateProjectionMatrix();
      this.light.shadow.normalBias = .012;
      this.light.shadow.bias = -.00042;
      this.light.shadow.radius = 2.5;
      this.set.root.traverse(o => { if (o instanceof T.Mesh && !o.material.transparent) o.receiveShadow = true; });
    }
  }

  quality(tier: QualityTier) {
    if (!this.shadows) return;
    const level = preferences.graphics.shadows;
    const shadow = this.light.shadow;
    const use = level === 'auto' ? tier === 'ultra' ? 'high' :
      tier === 'low' || DEVICE.handheld ? 'low' : 'medium' : level;
    const side = use === 'high' ? 1536 : use === 'medium' ? 1024 : 512;
    this.light.castShadow = true;
    if (shadow.mapSize.x === side) return;
    shadow.mapSize.setScalar(side);
    shadow.radius = 2.5 * side / 1024;
    shadow.needsUpdate = true;
  }

  select(f: DisplayId) {
    if (f === this.format) return;
    const def = displayStyle(f);
    const next = new Workshop(def.ink, def.accent);
    builders[f](next);
    next.build();
    next.root.traverse(o => {
      if (o instanceof T.Mesh && !o.material.transparent) o.castShadow = o.receiveShadow = this.light.castShadow;
    });
    this.specimen?.dispose();
    this.specimen = next;
    this.turntable.add(next.root);
    this.tint(def.ink, def.accent);
    this.back.color.set(def.accent);
    this.low.color.set(def.accent);
    this.format = f;
    this.arrive = this.rotation = this.turn = this.target = 0;
    this.action = 1;
    this.dragging = false;
  }

  /** Eight detents around the plinth, two on a printed slab. A fast flick
   * coasts a little further, but a grip held still has no residual motion. */
  release(velocity: number) {
    this.dragging = false;
    this.turn = T.MathUtils.clamp(velocity, -8, 8);
    const step = this.plate ? Math.PI : Math.PI / 4;
    this.target = Math.round((this.rotation + this.turn * .13) / step) * step;
  }

  rotate(amount: number, hold: boolean) {
    this.dragging = hold;
    if (hold) {
      this.rotation += amount;
      this.target = this.rotation;
      this.turn = 0;
    } else {
      const snap = this.plate ? Math.PI : tau;
      if (amount === tau && this.action === 1) this.action = 0;
      // On a double tap the first turn might not yet be halfway through.
      // Keep at most one more turn queued, including on slow touchscreens.
      if (amount === Math.PI / 2) this.target += amount;
      else if (this.target - this.rotation <= snap * 1.03) {
        this.target = this.plate ? this.target + amount : Math.ceil(this.target / snap + .28) * snap;
      }
    }
  }

  podium(outcome: 'won' | 'lost' | null, count: number | null) {
    this.count = count;
    if (outcome === this.outcome) return;
    this.outcome = outcome;
    if (outcome === 'won') {
      this.laurels ??= new Laurels();
      this.laurels.reset();
      this.scene.add(this.laurels.root);
    } else {
      this.laurels?.root.removeFromParent();
    }
    if (outcome) this.arrive = 0;
  }

  display(show: boolean, companion = false) {
    if (this.plate) this.plate.group.visible = show;
    this.tray.visible = show && companion && !!this.plate;
    this.turntable.visible = show && (!this.plate || this.tray.visible);
  }

  gesture() {
    if (this.action === 1) this.action = 0;
  }

  print(slab: Slab | null) {
    this.plate?.dispose();
    this.plate = slab;
    this.rotation = this.turn = this.target = this.cardAge = 0;
    this.set.root.position.y = slab ? -.196 : 0;
    if (!slab) return;
    slab.setSealed(true);
    slab.group.scale.setScalar(1.6);
    slab.group.traverse(o => { if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = false; });
    this.scene.add(slab.group);
  }

  frame(f: Framing, delta: number, calm: boolean, x: number, y: number, active: boolean) {
    const dt = Math.min(.072, delta);
    const mix = 1 - Math.exp(-7 * dt);
    if (!calm) this.time += dt;
    this.arrive = calm ? 1 : Math.min(1, this.arrive + dt * 1.27);
    this.action = calm ? 1 : Math.min(1, this.action + dt * .514);
    this.hover += ((active && !calm ? 1 : 0) - this.hover) * mix;
    this.pointerX += ((calm ? 0 : x) - this.pointerX) * mix;
    this.pointerY += ((calm ? 0 : y) - this.pointerY) * mix;
    if (!this.dragging) {
      if (calm) { this.turn = 0; this.rotation = this.target; }
      // Critical damping over an arbitrary time step, including low frame rate devices.
      const k = 8.5, d = this.rotation - this.target, e = Math.exp(-k * dt);
      const h = (this.turn + k * d) * dt;
      const step = (d + h) * e - d;
      // The detents settle with a spring. The bearing limits the initial
      // angular speed so that a full turn remains readable at 30 Hz.
      const limit = this.plate ? 9 : 12;
      this.rotation += T.MathUtils.clamp(step, -limit * dt, limit * dt);
      this.turn = T.MathUtils.clamp((this.turn - k * h) * e, -limit, limit);
    }
    const t = calm ? 1.12 : this.time;
    const zoom = f.span * (1 + .032 * this.hover);
    this.camera.setViewOffset(zoom, zoom, zoom / 2 - f.x, zoom / 2 - f.y, f.width, f.height);
    this.camera.position.set(this.pointerX * .43, 1.96 - this.pointerY * .42, 9.82);
    this.camera.lookAt(0, -.076, 0);
    const a = 1 - this.arrive;
    if (this.tray.visible) {
      // The card has its own bearing. Turning it never swings the companion
      // through the card, and swapping cards keeps the tray in its seat.
      this.turntable.position.copy(this.tray.position);
      this.turntable.position.y += .259;
      this.turntable.rotation.y = .225 * Math.sin(t * .93) - .16 + .18 * this.pointerX;
      this.turntable.scale.setScalar(.375);
    } else {
      this.turntable.rotation.y = -.282 + .085 * Math.sin(t * .92) + .203 * this.pointerX - a * a * a * .95 + this.rotation;
      this.turntable.position.set(0, -.6 * a * a * a + .039 * Math.sin(a * 7) * a, 0);
      this.turntable.scale.setScalar(1 - .12 * a * a * a);
    }
    this.set.step(t, this.hover, this.arrive);
    if (this.turntable.visible && this.specimen) {
      this.specimen.result = this.count;
      this.specimen.boss = this.boss;
      this.specimen.step(t, this.hover, this.arrive, this.action);
      if (this.outcome === 'won') this.laurels?.frame(dt, calm);
    }
    if (this.laurels) this.laurels.root.visible = this.turntable.visible;
    const dim = this.outcome === 'lost' ? .61 : 1;
    this.light.intensity = 3.13 * dim;
    this.low.intensity = 4.1 * dim;
    if (this.plate) {
      const card = this.plate;
      this.cardAge = calm ? 1 : Math.min(1, this.cardAge + dt * 1.52);
      card.group.position.y = -.065 + .023 * Math.sin(t * 1.28);
      card.group.rotation.set(-.196 - .07 * this.pointerY,
        this.rotation + .16 * this.pointerX + .077 * Math.sin(t * 1.16) - .46 * (1 - this.cardAge) ** 3,
        .015 * this.pointerX, 'YXZ');
      card.sweepIntensity.value = calm ? 0 : .58 * Math.sin(Math.PI * this.cardAge) * preferences.graphics.flashes / 100;
      card.sweepPos.value = -1.24 + this.cardAge * 2.48;
      card.caseLight.value = .63 + .42 * this.hover;
      card.inspectionKey.value.set(-1.6 + this.pointerX * 3, 2.4 - this.pointerY * 2.37, 3, .54 + .2 * this.hover);
    }
  }

  dispose() {
    this.print(null);
    this.specimen?.dispose();
    this.laurels?.dispose();
    this.set.dispose();
    this.light.shadow.dispose();
    this.scene.clear();
  }
}
