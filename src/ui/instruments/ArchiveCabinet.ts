import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Gallery } from '../hud/Gallery';
import { isCalm } from '../hud/motion';
import { Pin } from './kit';
import { clipped, disc, grow, loft, rounded, type Outline, type Section } from './machining';

/**
 * Two shallow drawers facing the lens. With a fixed viewing angle the light on the
 * bevels can be baked into the vertices when the drawer is cut. One opaque draw
 * per drawer, no light, shadow pass, texture or object per result.
 */
const finish = new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false });
finish.name = 'archive-cabinet';
const DEPTH = 2.4;

/** Dimensions in CSS pixels. z = 0 is the plane of the print. */
function drawer(w: number, h: number, header: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (outline: Outline, section: Section, tint: string, cap = false, x = 0, y = 0) => {
    const g = loft(outline, section, { cap, segs: 2 });
    g.translate(x, y, 0);
    const pos = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const ao = g.getAttribute('ao');
    const color = new THREE.Color(tint);
    const rgb = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // Warm window above the desk, a thin reflection along the lower lip.
      const ny = normal.getY(i);
      const nx = normal.getX(i);
      const wash = 1.15 + pos.getY(i) / h * 0.8 - pos.getX(i) / w * 0.4;
      const glint = Math.max(0, ny - nx * 0.45) ** 3 * 2.6 + Math.max(0, -ny) ** 5 * 0.7;
      const k = ao.getX(i) * (wash * (0.32 + normal.getZ(i) * 0.68) + glint);
      rgb[i * 3] = color.r * k;
      rgb[i * 3 + 1] = color.g * k;
      rgb[i * 3 + 2] = color.b * k;
    }
    // Keep the normals for the ultra quality graph, drop the machining attributes.
    parts.push(new THREE.BufferGeometry().setIndex(g.index).setAttribute('position', pos)
      .setAttribute('normal', normal).setAttribute('color', new THREE.BufferAttribute(rgb, 3)));
  };
  const body = clipped(w, h, 11, 3);
  const gold = '#E5B26A';
  const dark = '#28272A';
  const lip: Section = [[0, -2, 0.3], [0, 0], [-1, 1.1], [-2, 1.1], [-3, 0], [-3, -2, 0.25]];
  // The deep side is visible along the left edge, the paper sits in a dark recess.
  add(body, [[0, -35, 0.24], [0, -5], [-2, -1], [-4, 0], [-8, 0], [-10, -3, 0.35]], '#4A4D55');
  add(grow(body, -4), lip, gold);
  add(grow(body, -9), [[0, -3, 0.3], [-2, -1]], header ? '#21232A' : dark, true);
  if (header) {
    const y = (h - header) / 2 - 5;
    const fascia = clipped(w - 23, header - 13, [6, 6, 2, 2], 2);
    add(fascia, [[0, -1, 0.45], [-2, 2], [-3, 2]], '#323036', true, 0, y);
    add(grow(fascia, -1), [[0, 0], [-0.5, 2.8], [-1.6, 2.8]], '#AD8652', false, 0, y);
    // The brass setting and violet stone echo the clasp on the menu's album.
    const seam = h / 2 - header - 5;
    const clasp: Outline = [
      { x: -10, y: 0, r: 0.6 }, { x: 0, y: -6, r: 0.6 },
      { x: 10, y: 0, r: 0.6 }, { x: 0, y: 6, r: 0.6 },
    ];
    add(rounded(w - 49, 1.5, 0.7), [[0, -1], [-0.45, 0.7]], '#956E44', true, 0, seam);
    add(clasp, [[0, 0, 0.3], [-1, 2.2], [-2, 2.2], [-2.4, 1.5, 0.3]], gold, true, 0, seam);
    add(grow(clasp, -2.3), [[0, 1.6], [-1.6, 3.8]], '#A776EC', true, 0, seam);
    // Two short brass ferrules on the steel spine.
    const rail = -w / 2 + 1.5;
    add(rounded(7, h - 36, 3), [[0, -10], [0, 0], [-2, 3], [-3, 3.2]], '#707681', true, rail);
    for (const sign of [-1, 1]) {
      add(rounded(10, 23, 2), [[0, -6], [0, 2], [-1.5, 4], [-3, 4.5]], gold, true, rail, sign * (h / 2 - 44));
    }
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = sx * (w / 2 - 12);
    const y = sy * (h / 2 - 12);
    add(disc(3.2), [[0, -2, 0.2], [-0.6, 2], [-1.5, 2], [-2, 1, 0.1]], gold, true, x, y);
  }
  return mergeGeometries(parts);
}

class Drawer {
  // Boot precompiles hidden instruments. Supply the actual vertex layout before first use.
  readonly mesh = new THREE.Mesh(drawer(96, 48, 0), finish);
  private pin: Pin | null = null;
  private left = 0;
  private top = 0;
  private width = 0;
  private height = 0;
  private header = 0;
  private entered = 0;
  private fromMenu = false;
  private settled = false;
  private dirty = true;
  private readonly projection = new THREE.Matrix4();

  constructor(camera: THREE.Camera, private readonly el: HTMLElement, private readonly head?: HTMLElement) {
    this.mesh.name = head ? 'archive-index' : 'archive-file';
    // Let depth testing reject the vault behind the drawers before shading it.
    this.mesh.renderOrder = -10;
    this.mesh.visible = false;
    camera.add(this.mesh);
    const invalidate = () => { this.dirty = true; };
    const resize = new ResizeObserver(invalidate);
    resize.observe(el);
    if (head) resize.observe(head);
    window.addEventListener('resize', invalidate, { passive: true });
  }

  private measure(): void {
    this.dirty = false;
    // These are layout coordinates. The projection on the element never feeds back into them.
    this.left = this.el.offsetLeft;
    this.top = this.el.offsetTop;
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight;
    const header = this.head ? this.head.offsetTop + this.head.offsetHeight + 8 : 0;
    if (!w || !h || (this.width === w && this.height === h && this.header === header)) return;
    this.width = w;
    this.height = h;
    this.header = header;
    this.mesh.geometry.dispose();
    this.mesh.geometry = drawer(w, h, header);
    this.pin = new Pin(this.el, this.mesh, w, h, w, h, 'xy');
  }

  frame(camera: THREE.PerspectiveCamera, on: boolean, compact: boolean, opening: boolean, now: number, ox: number, oy: number): void {
    if (!on) {
      if (this.mesh.visible) {
        this.mesh.visible = false;
        this.pin?.release();
      }
      return;
    }
    if (opening || !this.mesh.visible) {
      this.entered = now;
      this.fromMenu = opening;
      this.settled = false;
      this.dirty = true;
      this.mesh.visible = true;
    }
    const p = camera.projectionMatrix;
    if (!this.dirty && this.settled && this.projection.equals(p)) return;
    if (this.dirty) this.measure();
    if (!this.pin) return;
    this.projection.copy(p);
    const { width: w, height: h, mesh } = this;
    // Let the menu fold away, slide the index in behind the moving slab, then
    // lift the file from the table. Returning from a close-up needs only a short settle.
    const age = now - this.entered;
    const delay = compact ? 0 : this.head ? 110 : 330;
    const duration = compact ? 390 : this.head ? 560 : 480;
    const travel = this.settled || isCalm() ? 0
      : this.fromMenu ? 1 - THREE.MathUtils.smootherstep(age, delay, delay + duration)
      : Math.max(0, 1 - age / 290) ** 3;
    this.settled = travel === 0;
    const dxPx = this.head ? (this.fromMenu ? w + 48 : 56) * travel : 0;
    const dyPx = this.head ? 0 : (this.fromMenu ? h + 40 : 44) * travel;
    const px = ox + this.left + w / 2 + dxPx;
    const py = oy + this.top + h / 2 + dyPx;
    const m = p.elements;
    const unit = 2 * DEPTH / (innerHeight * m[5]);
    const x = (2 * px / innerWidth - 1 + m[8]) * DEPTH / m[0];
    const y = (1 - 2 * py / innerHeight + m[9]) * DEPTH / m[5];
    // Pivot on the near (right) edge. Compensate for the shifted lens so the
    // projected width stays constant even when an entrance punches the FOV.
    const yaw = this.head && !compact ? -0.115 - 0.21 * travel : 0;
    const pitch = this.head || compact ? 0 : -0.11 - 0.15 * travel;
    const dx = (w * unit / 2) / (Math.cos(yaw) - (x - w * unit / 2) * Math.sin(yaw) / DEPTH);
    mesh.rotation.set(pitch, yaw, 0);
    mesh.scale.set(dx * 2 / w, unit, unit);
    mesh.position.set(x + w * unit / 2 - dx * Math.cos(yaw), y, -DEPTH + dx * Math.sin(yaw));
    this.pin.place(ox + this.left, oy + this.top);
  }
}

/** The page owns scrolling, filtering, focus and hit areas on the two prints. */
export class ArchiveCabinet {
  private readonly index: Drawer;
  private readonly file: Drawer;
  private open = false;

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly gallery: Gallery) {
    this.index = new Drawer(camera, gallery.index, gallery.index.firstElementChild as HTMLElement);
    this.file = new Drawer(camera, gallery.detail);
  }

  frame(root: HTMLElement, desktop: boolean, now: number, ox: number, oy: number): void {
    const active = root.dataset.gallery === '1';
    const opening = active && !this.open;
    this.open = active;
    if (!active && !this.index.mesh.visible && !this.file.mesh.visible) return;
    const { el } = this.gallery;
    const on = (active || el.classList.contains('is-exiting'))
      && !root.dataset.inspect && !root.dataset.cinema;
    const browse = el.dataset.view === 'browse';
    this.index.frame(this.camera, on && (desktop || browse), !desktop, opening, now, ox, oy);
    this.file.frame(this.camera, on && (desktop || !browse), !desktop, opening, now, ox, oy);
  }
}
