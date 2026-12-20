import * as THREE from 'three/webgpu';
import { TABLE } from '../../engine/layout';
import { hudOffset } from '../hud/dom';
import { isCalm } from '../hud/motion';

const SVG = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, cls: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  el.setAttribute('class', cls);
  return el;
}

/**
 * A tether: a drafting leader line from a control of the HUD to the thing it acts on in the scene (a key of the
 * console to its slot on the table). It rises from the control and lands on a ring at the projected
 * point, so the 2D control and the 3D object read as one.
 *
 * One SVG under the panels, two paths (a dark underlay for contrast on the cream deck, the line itself) and the
 * ring. While a tether is on, `frame()` projects its point and rewrites the path only when it moved: with the
 * camera at rest that is nothing at all.
 */
export class Tether {
  readonly el: SVGSVGElement;
  private readonly under: SVGPathElement;
  private readonly line: SVGPathElement;
  private readonly ring: SVGCircleElement;
  private readonly dot: SVGCircleElement;
  private from: HTMLElement | null = null;
  private readonly world = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private last = '';

  constructor(private readonly root: HTMLElement) {
    this.el = svg('svg', 'va-tether');
    this.el.setAttribute('aria-hidden', 'true');
    this.under = svg('path', 'va-tether__under');
    this.line = svg('path', 'va-tether__line');
    this.line.setAttribute('pathLength', '1');
    this.ring = svg('circle', 'va-tether__ring');
    this.ring.setAttribute('r', '7');
    this.dot = svg('circle', 'va-tether__dot');
    this.dot.setAttribute('r', '2');
    this.el.append(this.under, this.line, this.ring, this.dot);
  }

  get active(): boolean {
    return this.from !== null;
  }

  /** Tie `from` (its top edge) to the world point `to`; `color` tints the ring. */
  link(from: HTMLElement, to: THREE.Vector3, color: string): void {
    const fresh = this.from !== from;
    this.from = from;
    this.world.copy(to);
    this.el.style.setProperty('--tc', color);
    this.el.classList.add('is-on');
    this.last = '';
    if (fresh && !isCalm() && this.line.animate) {
      // the line is drawn from the control to the slot
      this.line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      this.ring.animate([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], {
        duration: 300,
        delay: 120,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'backwards',
      });
    }
  }

  clear(): void {
    if (!this.from) return;
    this.from = null;
    this.el.classList.remove('is-on');
  }

  frame(camera: THREE.PerspectiveCamera): void {
    const from = this.from;
    if (!from) return;
    if (!from.isConnected || from.offsetParent === null) {
      this.clear();
      return;
    }
    const off = hudOffset(this.root);
    const r = from.getBoundingClientRect();
    this.tmp.copy(this.world).project(camera);
    if (this.tmp.z < -1 || this.tmp.z > 1) {
      this.el.classList.remove('is-on');
      return;
    }
    const fx = Math.round(r.left + r.width / 2 - off.x);
    const fy = Math.round(r.top - off.y);
    const tx = Math.round((this.tmp.x * 0.5 + 0.5) * window.innerWidth - off.x);
    const ty = Math.round((0.5 - this.tmp.y * 0.5) * window.innerHeight - off.y);
    let bx = fx;
    let by = Math.min(fy - 14, Math.max(ty + 26, fy - Math.max(22, (fy - ty) * 0.28)));
    if (this.root.dataset.instruments === '1') {
      // Follow the front rail past the nameplate. Project a point in the target's column so
      // the line to a back slot threads the gap between the staggered slots in front of it.
      this.tmp.copy(this.world).setZ(TABLE.maxZ).project(camera);
      bx = Math.round((this.tmp.x * 0.5 + 0.5) * window.innerWidth - off.x);
      by = Math.min(fy - 14, Math.round((0.5 - this.tmp.y * 0.5) * window.innerHeight - off.y));
    }
    const dx = tx - bx;
    const dy = ty - by;
    const len = Math.hypot(dx, dy) || 1;
    const ex = tx - (dx / len) * 7;
    const ey = ty - (dy / len) * 7;
    const d = `M${fx} ${fy}V${by}H${bx}L${ex.toFixed(1)} ${ey.toFixed(1)}`;
    if (d === this.last) return;
    this.last = d;
    this.el.classList.add('is-on');
    this.under.setAttribute('d', d);
    this.line.setAttribute('d', d);
    this.ring.setAttribute('cx', String(tx));
    this.ring.setAttribute('cy', String(ty));
    this.ring.style.transformOrigin = `${tx}px ${ty}px`;
    this.dot.setAttribute('cx', String(tx));
    this.dot.setAttribute('cy', String(ty));
  }
}
