import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import { hand } from './hand';
import { baseball } from './baseball';
import { parts, miniature } from './miniature';
import {
  type Draw,
  type Rng,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  embers,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  motes,
  orbit,
  path,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  shards,
  smoke,
  solidMat,
  sparks,
  sprite,
  spriteMat,
  starShape,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "glitch-cosmic" (see ../kit.ts for the contract).
 *
 * GLITCH fires `sig` at its LOCK (0.66: the channels register, registration brackets snap in, the slab sheds pixels,
 * a scan line steps down the face). COSMIC fires `sig` right after its ARRIVAL (0.76: a star is born under the slab,
 * a nebula blooms behind it, then a star chart and a shooting star). So none of these add brackets, scan lines,
 * star charts or shooting stars: each brings the character's own object, power, gesture or gag around the slab.
 */

const TAU = Math.PI * 2;
type P2 = readonly [number, number];

/* ── local helpers ──────────────────────────────────────────────────────── */

/** Camera-facing group at `at` (local x = screen right, y = screen up, z = toward the camera). */
function rig(s: Sig, at: Vec3In, parent?: THREE.Object3D): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  g.updateMatrixWorld(true);
  return g;
}

/** Upright group standing at `at` (world up), its local +z turned toward the camera on the horizontal plane. */
function upright(s: Sig, at: Vec3In): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  toVec3(at, g.position);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  g.updateMatrixWorld(true);
  return g;
}

/** Point on the pedestal top: x along the screen's right, z toward the camera (both flattened), lifted by `lift`. */
function floorAt(s: Sig, x: number, z: number, lift = 0.01): THREE.Vector3 {
  const r = s.right.clone().setY(0).normalize();
  const f = s.toCam.clone().setY(0).normalize();
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** One extra (quiet) SFX at `t` on the signature timeline. */
function sfx(s: Sig, t: number, key: string, volume: number, rate = 1): void {
  s.at(t, () => s.fx.sfx(key, { volume, rate }));
}

/** Canvas-textured plane mounted under `parent` (shares an existing texture). */
function plate(
  s: Sig,
  parent: THREE.Object3D,
  tex: THREE.Texture,
  w: number,
  aspect = 1,
  blend: 'add' | 'alpha' = 'add',
  opacity = 1,
): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const mat = spriteMat(s, tex, { blend, opacity });
  const mesh = prop(s, new THREE.PlaneGeometry(w, w * aspect), mat, undefined, parent);
  mesh.renderOrder = 31;
  return { mesh, mat };
}

/** Repaint a canvas texture in place (counters, crack stages). */
function repaint(tex: THREE.Texture, draw: Draw): void {
  const cv = tex.image as HTMLCanvasElement | undefined;
  const c = cv?.getContext('2d');
  if (!cv || !c) return;
  c.clearRect(0, 0, cv.width, cv.height);
  draw(c, cv.width, cv.height);
  tex.needsUpdate = true;
}

/** Outline of a thick polyline (width per point or constant) — blades, bars, horns for shapeGeo. */
function band(pts: readonly P2[], w: number | readonly number[]): [number, number][] {
  const L: [number, number][] = [];
  const R: [number, number][] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(n - 1, i + 1)]!;
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const hw = Math.max(0.0008, typeof w === 'number' ? w : (w[i] ?? w[w.length - 1] ?? 0.01)) / 2;
    const p = pts[i]!;
    L.push([p[0] - ty * hw, p[1] + tx * hw]);
    R.push([p[0] + ty * hw, p[1] - tx * hw]);
  }
  return [...L, ...R.reverse()];
}

/** Linear width ramp for `band`. */
function taper(n: number, w0: number, w1: number): number[] {
  return Array.from({ length: n }, (_, i) => w0 + ((w1 - w0) * i) / Math.max(1, n - 1));
}

/** Rounded-rectangle path (canvas px). */
function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** Annular sector path (canvas px). */
function sector(c: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): void {
  c.beginPath();
  c.arc(cx, cy, r1, a0, a1);
  c.arc(cx, cy, r0, a1, a0, true);
  c.closePath();
}


/** Rocky icosahedron (shared corners displaced together, flat-shaded). */
function rock(r: number, detail: number, rng: Rng, amt = 0.3): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1e3)}|${Math.round(y * 1e3)}|${Math.round(z * 1e3)}`;
    let f = seen.get(key);
    if (f === undefined) {
      f = 1 - amt / 2 + rng() * amt;
      seen.set(key, f);
    }
    pos.setXYZ(i, x * f, y * f, z * f);
  }
  g.computeVertexNormals();
  return g;
}

/** Heart outline (world units, ~2·r wide). */
function heartPts(r: number): [number, number][] {
  const pts: [number, number][] = [];
  const k = r / 16;
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * TAU;
    pts.push([k * 16 * Math.sin(t) ** 3, k * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
  }
  return pts;
}

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ════════════════════════════ GLITCH ════════════════════════════ */

  // Accelerator — vector reflection: three bullets hit an invisible shell and fly straight back the way they came,
  // a field of outward arrows spins behind him, then his black jet wings rip open.
  accelerator: (s) => {
    const C = s.center;
    const Y = new THREE.Vector3(0, 1, 0);
    const starts: readonly (readonly [number, number, number])[] = [
      [-3.0, 0.9, 0.8],
      [3.1, -0.1, 0.6],
      [-2.4, -1.25, 1.0],
    ];
    starts.forEach(([x, y, z], i) => {
      const a = s.p(x, y, z);
      const dir = a.clone().sub(C).normalize();
      const hit = C.clone().addScaledVector(dir, 0.8);
      const b = s.fx.add(new THREE.Group());
      const slug = parts(s, b);
      slug.rod('*#B66934', [0, -0.066, 0], [0, 0.063, 0], 0.039);
      slug.rod('*#DB9751', [0, -0.066, 0], [0, -0.126, 0], 0.039, 0.016);
      slug.ball('*#D99454', [0, -0.123, 0], [0.017, 0.021, 0.017]);
      slug.rod('+#DA8E45', [0, 0.039, 0], [0, 0.054, 0], 0.04);
      b.quaternion.setFromUnitVectors(Y, dir);
      const t0 = [0.001, 0.12, 0.27][i]!;
      fly(s, b, { from: a, to: hit, t: t0, dur: 0.1, ease: 'power1.out' });
      fly(s, b, {
        from: hit,
        to: a,
        t: t0 + 0.129,
        dur: 0.15,
        ease: 'power2.in',
        trail: { color: s.c.secondary, width: 0.035, length: 10, intensity: 2.2 },
        onArrive: () => {
          b.visible = false;
        },
      });
      s.at(t0 + 0.1, () => {
        s.fx.shockwave(hit, { color: '#FFFFFF', radius: 0.24, duration: 0.2, thickness: 0.14, intensity: 2.6, facing: dir });
        sparks(s, hit, { count: 9, dir, cone: 0.6, color: ['#FFFFFF', s.c.secondary], speed: [2, 4.5] });
      });
      s.drop(b, t0 + 0.27, 0.041);
    });
    sfx(s, 0.11, 'clash_hit', 0.3, 2.1);

    // every vector turned outward
    const red = s.c.secondary;
    const arrows: Draw = (c, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, w * 0.2, 0, TAU);
      c.stroke();
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * TAU + (i % 2) * 0.08;
        const r0 = w * (0.23 + (i % 3) * 0.02);
        const r1 = w * (0.38 + (i % 2) * 0.05);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        c.strokeStyle = 'rgba(255,255,255,0.9)';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(cx + ca * r0, cy + sa * r0);
        c.lineTo(cx + ca * r1, cy + sa * r1);
        c.stroke();
        poly(
          c,
          [
            [cx + ca * (r1 + 16), cy + sa * (r1 + 16)],
            [cx + ca * r1 - sa * 9, cy + sa * r1 + ca * 9],
            [cx + ca * r1 + sa * 9, cy + sa * r1 - ca * 9],
          ],
          { fill: red },
        );
      }
    };
    emblem(s, arrows, { t: 0.072, w: 2.63, px: 512, where: 'behind', blend: 'add', hold: 0.3, spin: -0.9, drift: 1.18, opacity: 0.85 });

    // Each discharge cracks a separate hinged black vane out of the
    // red seam. The tips are fast, then overshoot on their own hinge.
    const wings = rig(s, s.p(0, -0.274, -0.454));
    const ink = parts(s, wings);
    for (const sign of [-1, 1]) {
      const bank = new THREE.Group();
      bank.scale.x = sign * s.fit(1, 0.856);
      wings.add(bank);
      for (let i = 0; i < 7; i++) {
        const hinge = new THREE.Group();
        bank.add(hinge);
        hinge.position.set(0.13, 0.031 - 0.024 * i, i * 0.033);
        const length = 1.917 - i * 0.087;
        const path: [number, number][] = [[0, 0], [-0.102, 0.4], [-0.049, 0.574], [-0.117, 0.681],
          [-0.045, 0.735], [-0.063, 0.938], [0, length], [0.098, 0.784], [0.062, 0.594], [0.117, 0.41]];
        ink.cut('*#18121A', [0, length / 2, 0], path, 0.072, hinge);
        ink.rod('+#CC1635', [-0.118, 0.677, 0.033], [0, length, 0.014], 0.017, 0.001, hinge);
        ink.rod('+#901F39', [0.116, 0.405, 0.037], [0.025, length * 0.813, 0.028], 0.012, 0.002, hinge);
        ink.rod('#3C283A', [0, 0.21, 0.041], [0, length * 0.796, 0.035], 0.032, 0.001, hinge);
        const t = 0.331 + i * 0.023 + (sign < 0 ? 0.021 : 0);
        const z = -0.515 - i * 0.209;
        hinge.rotation.z = -1.664;
        popIn(s, hinge, t, 0.195, 1, 'power3.out');
        s.tl.to(hinge.rotation, { z: z + 0.19, x: -0.11 + 0.056 * (i % 3), duration: 0.171, ease: 'power2.out' }, t);
        s.tl.to(hinge.rotation, { z, duration: 0.158, ease: 'sine.inOut' }, t + 0.171);
        s.tl.to(hinge.rotation, { z: z - 0.267, duration: 0.151, ease: 'power1.in' }, t + 0.427);
      }
    }
    s.drop(wings, 0.927, 0.23);
    s.at(0.36, () => {
      smoke(s, s.p(0, -0.3, -0.45), { color: ['#0B0B0E', '#2A0A0E'], count: 10, spread: 0.3, opacity: [0.35, 0.55] });
      s.fx.light(s.p(0, 0.3, -0.3), { color: '#C2202E', intensity: 14, duration: 0.5 });
      s.fx.shake(0.12);
    });
    sfx(s, 0.36, 'mythic_wings', 0.4, 0.75);
  },

  // Aoi Todo — Boogie Woogie: a clap over the slab and the two pebbles beside it swap places; a second clap swaps
  // them back. 不義遊戯.
  'aoi-todo': (s) => {
    const g = rig(s, s.p(0, 1.163, 0.121));
    for (const k of [-1, 1]) {
      const h = hand(s, g, '#BC764D', '#F3B787');
      const cuff = parts(s, h.root);
      cuff.rod('#1E253D', [0, -0.264, 0], [0, -0.143, 0], 0.117, 0.103).scale.z = 0.806;
      cuff.ring('*#DCA542', [0, -0.156, 0], 0.104, 0.014).rotation.x = Math.PI / 2;
      h.root.scale.set(-k * 1.061, 1.07, 1.07);
      const closing = { v: 0 };
      const bend = () => h.pose(0.135 - closing.v * 0.109, 0.071 - closing.v * 0.061, 0.273 + closing.v * 0.146);
      bend();
      h.root.position.x = k * 0.702;
      h.root.rotation.set(0.056, -k * 0.667, k * 0.174, 'ZXY');
      for (const [t, duration, apart] of [[0, 0.11, 0.421], [0.25, 0.09, 0.628]] as const) {
        const back = t + duration + 0.026;
        s.tl.to(h.root.position, { x: k * 0.079, duration, ease: 'power2.in' }, t);
        s.tl.to(h.root.rotation, { y: -k * 1.564, z: k * 0.071, duration, ease: 'power1.in' }, t);
        s.tl.to(closing, { v: 1, duration, ease: 'sine.in', onUpdate: bend }, t);
        s.tl.to(h.root.position, { x: k * apart, duration: 0.127, ease: 'power2.out' }, back);
        s.tl.to(h.root.rotation, { y: -k * 0.724, z: k * 0.28, duration: 0.132, ease: 'power2.out' }, back);
        s.tl.to(closing, { v: 0, duration: 0.175, ease: 'sine.out', onUpdate: bend }, back);
      }
    }
    s.drop(g, 0.54, 0.152);

    // the pebbles that trade places on every clap
    // One dark stone with an amber seam, one chalk-white with a blue inclusion.
    const warm = solidMat(s, '#543836', { metal: 0.2, rough: 0.7, emissive: '#5D3310' });
    const chalk = solidMat(s, '#D6EBF9', { metal: 0.12, rough: 0.55, emissive: '#487293' });
    const p1 = prop(s, new THREE.DodecahedronGeometry(0.148), warm, s.p(-0.95, -0.58, 0.2));
    const p2 = prop(s, new THREE.OctahedronGeometry(0.142, 1), chalk, s.p(0.95, 0.3, 0.15));
    parts(s, p1).ring('+#FFA429', [0, 0, 0], 0.136, 0.014).rotation.x = 1.01;
    parts(s, p2).ring('#3569B4', [0, 0, 0], 0.138, 0.012).rotation.y = -0.481;
    popIn(s, p1, 0, 0.12);
    popIn(s, p2, 0.02, 0.12);
    s.tl.to([p1.rotation, p2.rotation], { x: '+=4', y: '+=3', duration: 0.7, ease: 'none' }, 0);
    const clap = (t: number, k: number) =>
      s.at(t, () => {
        const at = g.position;
        s.fx.shockwave(at, { color: '#F2A900', radius: 0.6 * k, duration: 0.22, thickness: 0.14, facing: 'camera', intensity: 2.6 });
        sparks(s, at, { count: 10, color: ['#FFE08A', '#FFFFFF'] });
        s.fx.sfx('mythic_snap', { volume: 0.5 * k, rate: 0.72 });
        s.fx.shake(0.1 * k);
        const a = p1.position.clone();
        p1.position.copy(p2.position);
        p2.position.copy(a);
        glint(s, p1.position, { color: '#FFE08A', size: 0.3 });
        glint(s, p2.position, { color: '#FFE08A', size: 0.3 });
        const d = p1.position.clone().sub(p2.position).normalize();
        streaks(s, p2.position.clone().lerp(p1.position, 0.5), d, { count: 8, spread: 0.12, color: ['#F2A900', '#FFFFFF'] });
      });
    clap(0.11, 1);
    clap(0.34, 0.8);
    s.drop(p1, 0.72, 0.15);
    s.drop(p2, 0.72, 0.15);
    word(s, '不義遊戯', { t: 0.14, at: s.p(0, -1.05, 0.3), w: 1.0, font: 'cjk', fill: '#F2A900', stroke: '#2B2B33', weight: 900, hold: 0.42 });
  },

  // Lelouch — the Geass: the red bird sigil flies out of his eye toward you and hangs behind him, then a black king
  // drops onto the pedestal beside the slab. Checkmate.
  'lelouch-vi-britannia': (s) => {
    const geass: Draw = (c, w) => {
      const sc = w / 100;
      glow(c, '#FF2A3D', 16, () => {
        path(c, 'M50 54 C40 42 24 34 4 36 C18 42 28 50 36 62 Z', { scale: sc, fill: '#E3132B' });
        path(c, 'M50 54 C60 42 76 34 96 36 C82 42 72 50 64 62 Z', { scale: sc, fill: '#E3132B' });
        path(c, 'M50 24 L57 50 L50 76 L43 50 Z', { scale: sc, fill: '#FF3048' });
        path(c, 'M50 72 L56 94 L50 87 L44 94 Z', { scale: sc, fill: '#E3132B' });
      });
    };
    const eye = s.onSlab(0.11, 0.243, 0.135);
    const out = sprite(s, { draw: geass, w: 0.34, at: eye, blend: 'add', opacity: 0 });
    const far = s.p(0.1, 0.36, 1.35);
    s.tl.set(out.mat, { opacity: 1 }, 0);
    s.tl.to(out.obj.position, { x: far.x, y: far.y, z: far.z, duration: 0.14, ease: 'power2.in' }, 0);
    s.tl.to(out.obj.scale, { x: 3, y: 3, z: 3, duration: 0.14, ease: 'power2.in' }, 0);
    s.tl.to(out.mat, { opacity: 0, duration: 0.06 }, 0.08);
    s.drop(out.obj, 0.14, 0.02);
    emblem(s, geass, { t: 0.06, w: 2.2, where: 'behind', blend: 'add', hold: 0.42, opacity: 0.9, drift: 1.1 });
    s.at(0, () => {
      s.fx.light(s.p(0, 0.3, 0.4), { color: '#FF2A3D', intensity: 10, duration: 0.4 });
      s.fx.flash('#FF2A3D', 0.12, 0.2);
    });
    sfx(s, 0, 'mythic_wings', 0.25, 1.6);

    // the black king
    const prof: P2[] = [
      [0, 0],
      [0.085, 0],
      [0.085, 0.018],
      [0.07, 0.03],
      [0.06, 0.045],
      [0.038, 0.07],
      [0.028, 0.17],
      [0.05, 0.182],
      [0.05, 0.192],
      [0.034, 0.198],
      [0.05, 0.255],
      [0.056, 0.262],
      [0.0001, 0.272],
    ];
    const ebony = solidMat(s, '#17121D', { metal: 0.35, rough: 0.22, emissive: '#4A1F66', emissiveIntensity: 0.45 });
    const king = s.fx.add(new THREE.Group());
    king.rotation.y = -1.358;
    prop(s, new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 28), ebony, undefined, king);
    prop(s, new THREE.BoxGeometry(0.016, 0.07, 0.016), ebony, [0, 0.3, 0], king);
    prop(s, new THREE.BoxGeometry(0.05, 0.016, 0.016), ebony, [0, 0.31, 0], king);
    prop(s, new THREE.TorusGeometry(0.05, 0.005, 8, 32), glowMat(s, '#FF2A3D', { intensity: 2.6 }).material, [0, 0.188, 0], king).rotation.x = Math.PI / 2;
    const x = s.fit(0.934, 0.879), height = s.fit(2.917, 2.446);
    king.scale.setScalar(height);
    const piece = parts(s, king);
    for (const [y, r] of [[0.018, 0.084], [0.063, 0.045], [0.263, 0.056]] as const) {
      piece.ring('*#C49B68', [0, y, 0], r, 0.005).rotation.x = Math.PI / 2;
    }
    const F = floorAt(s, x, 0.135, 0.003);
    const rival = s.fx.add(new THREE.Group());
    rival.position.copy(floorAt(s, s.fit(-0.818, -0.738), -0.031, 0.003));
    rival.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
    const fallen = new THREE.Group();
    fallen.position.x = -0.081;
    rival.add(fallen);
    const marble = parts(s, fallen);
    marble.part(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24), '#ECE4CD', [0.081, 0, 0]);
    marble.box('*#CD9C65', [0.081, 0.301, 0], [0.02, 0.072, 0.017]);
    marble.box('*#CD9C65', [0.081, 0.309, 0], [0.062, 0.018, 0.017]);
    marble.ring('*#AB874C', [0.081, 0.184, 0], 0.046, 0.009).rotation.x = Math.PI / 2;
    popIn(s, rival, 0.053, 0.216, height * 0.919);
    // The white king tips about its lower rim, rocks once, then rests
    // diagonally on the disc. Leaning toward camera preserves the cross.
    s.tl.to(fallen.rotation, { z: -0.073, duration: 0.068 }, 0.381);
    s.tl.to(fallen.rotation, { z: 1.476, duration: 0.266, ease: 'power2.in' }, 0.449);
    s.tl.to(fallen.rotation, { z: 1.355, duration: 0.079, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.715);
    s.tl.to(rival.rotation, { y: rival.rotation.y + 1.327, duration: 0.305 }, 0.298);
    s.at(0.714, () => {
      const touch = fallen.localToWorld(new THREE.Vector3(0.09, 0.271, 0));
      sparks(s, touch, { color: ['#C79368', '#FFF1B6'], speed: [0.23, 1.27], count: 6 });
    });
    s.drop(rival, 0.941, 0.176);
    fly(s, king, {
      from: F.clone().setY(F.y + 1.346),
      to: F,
      t: 0.22,
      dur: 0.16,
      ease: 'power2.in',
      spin: [0, 9, 0],
      onArrive: () => {
        s.fx.sfx('card_place', { volume: 0.35, rate: 1.7 });
        sparks(s, F, { count: 8, color: ['#FF4A5A', '#FFFFFF'], speed: [1, 2.5] });
        s.fx.shockwave(F.clone().setY(F.y + 0.01), { color: '#E3132B', radius: 0.45, duration: 0.35, thickness: 0.1, facing: 'y', intensity: 2.4 });
        glint(s, F.clone().setY(F.y + 0.311 * height), { color: '#FFB3BC', size: 0.28 });
      },
    });
    s.tl.to(king.rotation, { z: 0.12, duration: 0.06, yoyo: true, repeat: 1, ease: 'sine.out' }, 0.38);
    s.drop(king, 0.9, 0.2);
  },

  // Motoko Kusanagi — cyberbrain dive: data cables snap into the jack at the back of her neck with packets racing in,
  // then her thermoptic-camouflaged silhouette shimmers beside the slab and refracts away.
  'motoko-kusanagi': (s) => {
    const neck = s.p(0, 0.5, -0.1);
    const ends = [s.p(-2.0, 1.35, -0.6), s.p(-2.2, 0.15, -0.4), s.p(2.0, 1.45, -0.7)];
    ends.forEach((e, i) => {
      const t = i * 0.04;
      const d = neck.clone().sub(e);
      const dist = d.length();
      d.normalize();
      s.at(t, () => s.fx.beam(e, neck, { color: '#26C6DA', width: 0.012, duration: 0.55, attack: 0.05, intensity: 3 }));
      s.at(t + 0.04, () =>
        s.fx.burst({
          count: 7,
          at: e,
          velocity: { dir: d, cone: 0.01, speed: dist / 0.28 },
          life: 0.28,
          size: 0.028,
          color: ['#26C6DA', '#E8FDFF', '#B98AE0'],
          shape: 'square',
          gravity: 0,
          drag: 0,
          delay: [0, 0.22],
          intensity: 3,
        }),
      );
    });
    s.at(0.08, () => glint(s, neck, { color: '#9FF3FF', size: 0.22 }));
    sfx(s, 0.06, 'synergy_link', 0.25, 1.6);

    // thermoptic camouflage: a refracted outline that flickers and folds away
    const fig: Draw = (c, w) => {
      const k = w / 128;
      const pts: [number, number][] = (
        [
          [58, 44], [70, 44], [86, 54], [95, 128], [86, 131], [80, 76], [76, 118], [81, 142], [85, 240], [70, 240],
          [64, 152], [58, 240], [43, 240], [47, 142], [52, 118], [48, 76], [42, 131], [33, 128], [42, 54],
        ] as const
      ).map(([x, y]) => [x * k, y * k] as [number, number]);
      glow(c, '#26C6DA', 10, () => {
        poly(c, pts, { fill: 'rgba(38,198,218,0.10)', stroke: 'rgba(170,245,255,0.95)', lineWidth: 3 });
        c.beginPath();
        c.arc(64 * k, 30 * k, 13 * k, 0, TAU);
        c.fillStyle = 'rgba(38,198,218,0.10)';
        c.fill();
        c.stroke();
      });
      c.fillStyle = 'rgba(200,250,255,0.22)';
      for (let i = 0; i < 7; i++) c.fillRect(0, (30 + i * 31) * k, w, 2 * k);
    };
    const at = s.p(1.0, -0.12, -0.05);
    const sil = sprite(s, { draw: fig, w: 0.55, aspect: 2, px: 128, at, blend: 'add', opacity: 0 });
    s.tl.set(sil.mat, { opacity: 0.7 }, 0.2);
    s.tl.set(sil.mat, { opacity: 0.2 }, 0.25);
    s.tl.set(sil.mat, { opacity: 0.85 }, 0.29);
    s.tl.set(sil.mat, { opacity: 0.35 }, 0.42);
    s.tl.set(sil.mat, { opacity: 0.8 }, 0.45);
    s.tl.to(sil.mat, { opacity: 0, duration: 0.25, ease: 'power1.in' }, 0.5);
    s.tl.to(sil.obj.scale, { x: 1.08, y: 1.02, duration: 0.25, ease: 'power1.out' }, 0.5);
    s.at(0.5, () => {
      s.fx.shock(at, { strength: 0.02, duration: 0.35, radius: 0.14 });
      motes(s, at, { color: ['#26C6DA', '#E8FDFF'], count: 18, spread: [0.2, 0.5, 0.05], shape: 'square', speed: [0.2, 0.7] });
    });
    s.drop(sil.obj, 0.78, 0.05);
  },

  // Okabe Rintaro — the divergence meter: eight nixie tubes above the slab scramble through world lines and lock on
  // 1.048596.
  'okabe-rintaro': (s) => {
    const meter =
      (str: string): Draw =>
      (c, w, h) => {
        const n = 8;
        const cw = w / n;
        for (let i = 0; i < n; i++) {
          const x = i * cw + cw / 2;
          rrect(c, x - cw * 0.38, h * 0.08, cw * 0.76, h * 0.84, cw * 0.3);
          c.fillStyle = 'rgba(44,23,17,0.92)';
          c.fill();
          c.strokeStyle = 'rgba(200,210,220,0.75)';
          c.lineWidth = 4;
          c.stroke();
          c.strokeStyle = 'rgba(255,140,60,0.12)';
          c.lineWidth = 1;
          for (let k = 1; k < 4; k++) {
            c.beginPath();
            c.moveTo(x - cw * 0.3, h * (0.15 + k * 0.18));
            c.lineTo(x + cw * 0.3, h * (0.15 + k * 0.18));
            c.stroke();
          }
          const ch = str[i] ?? ' ';
          glow(c, '#FF7A1A', 14, () => text(c, ch, { x, y: h * 0.54, size: h * 0.62, font: 'serif', weight: 400, fill: '#FFB070' }));
        }
      };
    const rand = () => `${s.rng() < 0.5 ? 0 : 1}.${String(Math.floor(s.rng() * 1e6)).padStart(6, '0')}`;
    const g = rig(s, s.p(0, 1.14, 0.05));
    prop(s, new THREE.BoxGeometry(0.98, 0.05, 0.14), solidMat(s, '#4A3F36', { metal: 0.3, rough: 0.45 }), [0, -0.14, 0], g);
    prop(s, new THREE.BoxGeometry(1.0, 0.012, 0.15), solidMat(s, '#A68B5B', { metal: 0.85, rough: 0.3, emissive: '#A68B5B', emissiveIntensity: 0.25 }), [0, -0.112, 0], g);
    const tex = canvasTex(s, meter(rand()), 512, 0.25);
    plate(s, g, tex, 0.94, 0.25, 'alpha');
    popIn(s, g, 0, 0.16, 1.36, 'back.out(2)');
    for (const t of [0.05, 0.1, 0.15, 0.2]) {
      const str = rand();
      s.at(t, () => repaint(tex, meter(str)));
    }
    s.at(0.27, () => {
      repaint(tex, meter('1.048596'));
      glint(s, g.position.clone().addScaledVector(s.right, 0.52), { color: '#FFB070', size: 0.23 });
      s.fx.light(g.position, { color: '#FF8A2A', intensity: 6, duration: 0.4 });
    });
    sfx(s, 0.02, 'stat_tick', 0.3, 1.2);
    sfx(s, 0.27, 'ui_click', 0.5, 0.8);
    s.drop(g, 0.68, 0.2);
  },

  // GLaDOS — a test chamber in miniature: blue and orange portals open on either side, a Companion Cube drops through
  // one and shoots out of the other; the graffiti says the rest.
  glados: (s) => {
    const g = rig(s, s.center);
    // A test chamber camera follows the cube, snapping from the intake
    // to the exit as soon as the cube vanishes through the blue aperture.
    const overhead = new THREE.Group();
    overhead.position.set(s.fit(-1.133, -0.923), 0.936, -0.049);
    g.add(overhead);
    const kit = parts(s, overhead);
    kit.rod('*#74858B', [0, 0.119, 0], [0, 0.812, 0], 0.034);
    kit.rod('#263141', [0, 0.072, 0], [0, 0.296, 0], 0.084);
    kit.box('#EBEEDE', [0, 0.832, 0], [0.382, 0.091, 0.147]);
    const head = new THREE.Group();
    overhead.add(head);
    kit.ball('#DAE0DF', [0, 0, 0], [0.286, 0.175, 0.186], head);
    kit.rod('*#17212D', [0, 0, 0.122], [0, 0, 0.202], 0.152, 0.122, head);
    kit.ring('*#868D96', [0, 0, 0.204], 0.111, 0.012, head);
    kit.ball('+#FF9922', [0, 0, 0.218], [0.072, 0.074, 0.024], head);
    kit.ball('+#EAF1F4', [-0.025, 0.015, 0.239], [0.016, 0.016, 0.008], head);
    for (let k = -1; k < 2; k++) kit.box('#454954', [0.188, 0.036 * k, 0.133], [0.066, 0.016, 0.024], head);
    popIn(s, overhead, 0, 0.103, 1, 'power3.out');
    head.rotation.set(0.134, -0.397, -0.139);
    s.tl.to(head.rotation, { x: 0.66, y: 0.034, z: 0, duration: 0.166 }, 0.08);
    s.tl.to(head.rotation, { x: 0.397, y: 0.835, z: 0.071, duration: 0.102, ease: 'back.out(1.7)' }, 0.25);
    s.tl.to(head.rotation, { x: 0.67, y: 0.718, duration: 0.131 }, 0.373);
    s.tl.to(overhead.position, { y: 2.633, duration: 0.221, ease: 'power2.in' }, 0.577);
    s.drop(overhead, 0.657, 0.18);
    const portal = (col: string, x: number, y: number, t: number) => {
      const pg = s.fx.add(new THREE.Group(), g);
      pg.position.set(x, y, 0);
      pg.rotation.y = x < 0 ? 1.05 : -1.05;
      prop(s, new THREE.TorusGeometry(0.26, 0.022, 10, 48), glowMat(s, col, { intensity: 3.2 }).material, undefined, pg);
      prop(s, new THREE.CircleGeometry(0.25, 40), glowMat(s, col, { intensity: 1.2, opacity: 0.32 }).material, undefined, pg);
      pg.scale.setScalar(0.001);
      s.tl.to(pg.scale, { x: 1, y: 1.4, z: 1, duration: 0.16, ease: 'back.out(2)' }, t);
      s.tl.to(pg.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.14, ease: 'power2.in' }, 0.72);
      s.drop(pg, 0.86, 0.02);
      s.at(t, () => motes(s, g.localToWorld(new THREE.Vector3(x, y, 0)), { color: [col, '#FFFFFF'], count: 12, spread: 0.25 }));
    };
    portal('#2E8BFF', -1.05, 0.15, 0);
    portal('#FF7A1A', 1.05, -0.25, 0.06);
    sfx(s, 0, 'mythic_portal', 0.3, 1.5);

    const cube = s.fx.add(new THREE.Group(), g);
    prop(s, new THREE.BoxGeometry(0.24, 0.24, 0.24), solidMat(s, '#C4C8CE', { metal: 0.55, rough: 0.35 }), undefined, cube);
    const pink = glowMat(s, '#FF7BC0', { intensity: 2 }).material;
    prop(s, shapeGeo(heartPts(0.065), 0.004), pink, [0, 0, 0.122], cube);
    prop(s, shapeGeo(heartPts(0.065), 0.004), pink, [0, 0, -0.122], cube);
    prop(s, shapeGeo(heartPts(0.065), 0.004), pink, [0.122, 0, 0], cube).rotation.y = Math.PI / 2;
    const shell = parts(s, cube);
    for (const x of [-0.098, 0.098]) for (const y of [-0.098, 0.098]) for (const z of [-0.098, 0.098])
      shell.box('#F1F4F4', [x, y, z], [0.081, 0.081, 0.081]);
    for (let i = 0; i < 4; i++) {
      const t = Math.PI / 2 * i;
      shell.ring('#67687C', [Math.sin(t) * 0.12, 0, 0.12 * Math.cos(t)], 0.082, 0.01).rotation.y = t;
    }
    const land = g.worldToLocal(floorAt(s, s.fit(1.057, 0.918), 0.278, 0.169));
    fly(s, cube, {
      from: [s.fit(-1.82, -1.19), 0.655, 0.12],
      to: [-1.05, 0.15, 0],
      t: 0.1,
      dur: 0.15,
      ease: 'power1.in',
      spin: [6, 8, 0],
      onArrive: () => {
        cube.visible = false;
        glint(s, g.localToWorld(new THREE.Vector3(-1.05, 0.15, 0)), { color: '#8CC4FF', size: 0.3 });
      },
    });
    fly(s, cube, {
      from: [1.05, -0.25, 0],
      to: land,
      t: 0.27,
      dur: 0.24,
      arc: 0.12,
      ease: 'power1.out',
      spin: [s.ctx.sm.rig.calm ? 0.19 : 6.5625, 1.49, 0],
      onArrive: () => {
        s.fx.sfx('card_place', { volume: 0.35, rate: 1.3 });
        sparks(s, g.localToWorld(land.clone()), { count: 8, color: ['#FFB21C', '#FFFFFF'], speed: [1, 2.5] });
      },
    });
    s.tl.to(cube.position, { y: land.y + 0.122, duration: 0.07, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.51);
    s.drop(cube, 0.92, 0.18);
    word(s, 'THE CAKE IS A LIE', { t: 0.42, at: s.p(0, 1.14, 0.15), w: 1.92, fill: '#FFA071', stroke: '#1A0F0C', font: 'mono', weight: 700, skew: -0.12, hold: 0.42 });
  },

  // Gordon Freeman — the crowbar: it cartwheels in from off-frame and bites into the pedestal beside him with a
  // clang, a faint lambda glowing under it.
  'gordon-freeman': (s) => {
    const line: P2[] = [
      [0.05, -0.33],
      [0.0, -0.28],
      [0, 0.26],
    ];
    for (let i = 1; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      line.push([0.065 - 0.065 * Math.cos(a), 0.26 + 0.065 * Math.sin(a)]);
    }
    line.push([0.13, 0.215]);
    const F = floorAt(s, 0.78, 0.25, 0);
    const g = upright(s, F);
    g.scale.setScalar(1.5);
    const bar = prop(s, shapeGeo(band(line, 0.026), 0.022, 0.004), solidMat(s, '#B3261E', { metal: 0.55, rough: 0.35 }), undefined, g);
    const to = new THREE.Vector3(0.1, 0.33, 0);
    const dur = 0.3;
    bar.rotation.set(0, -0.5, -0.3 + 24 * dur);
    fly(s, bar, {
      from: [-2.6, 1.9, -0.3],
      to,
      t: 0,
      dur,
      arc: 0.25,
      ease: 'power1.in',
      spin: [0, 3, -24],
      onArrive: () => {
        s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.5 });
        sparks(s, F, { count: 14, color: ['#FFB067', '#FFF4E0'], speed: [1.5, 4] });
        s.fx.shake(0.08);
      },
    });
    s.tl.to(bar.rotation, { z: -0.22, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, dur);
    s.drop(g, 0.66, 0.2);
    const lambda: Draw = (c, w, h) => {
      glow(c, '#F07D1A', 12, () => {
        c.strokeStyle = '#F2780F';
        c.lineWidth = w * 0.06;
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.4, 0, TAU);
        c.stroke();
        text(c, 'λ', { x: w / 2, y: h * 0.52, size: w * 0.6, font: 'serif', fill: '#F2780F', stroke: '#4A2208', lineWidth: w * 0.02, weight: 700 });
      });
    };
    emblem(s, lambda, { t: dur, at: floorAt(s, 0.6, 0.32, 0.012), where: 'floor', w: 0.62, blend: 'alpha', hold: 0.45, opacity: 0.95 });
  },

  // Goro Majima — Majima Everywhere: a traffic cone beside the slab hops twice, flies off, and out comes his dosu with
  // a "KIRYU-CHAAAN!".
  'goro-majima': (s) => {
    const F = floorAt(s, -0.84, 0.3, 0);
    const g = upright(s, F);
    const cone = s.fx.add(new THREE.Group(), g);
    g.scale.setScalar(s.fit(1.721, 1.604));
    const orange = solidMat(s, '#FF5A1F', { metal: 0.05, rough: 0.55 });
    prop(s, new THREE.BoxGeometry(0.24, 0.025, 0.24), solidMat(s, '#C8401A', { metal: 0.05, rough: 0.6 }), [0, 0.0125, 0], cone);
    prop(s, new THREE.CylinderGeometry(0.012, 0.103, 0.3, 24, 1, true), orange, [0, 0.175, 0], cone);
    prop(s, new THREE.CylinderGeometry(0.0463, 0.063, 0.05, 24, 1, true), solidMat(s, '#F2F2F2', { metal: 0, rough: 0.4 }), [0, 0.17, 0], cone);
    const trim = parts(s, cone);
    trim.ring('#DB3811', [0, 0.323, 0], 0.012, 0.006).rotation.x = Math.PI / 2;
    trim.rod('#FFC285', [0, 0.082, 0], [0, 0.095, 0], 0.087, 0.084);
    for (const k of [-1, 1]) for (const q of [-1, 1]) trim.rod('*#474041', [k * 0.097, 0.023, q * 0.097], [k * 0.097, 0.028, q * 0.097], 0.011);
    cone.scale.set(1, 0.001, 1);
    s.tl.to(cone.scale, { y: 1, duration: 0.12, ease: 'back.out(2.5)' }, 0);
    const hop = (t: number, hgt: number, tilt: number) => {
      s.tl.to(cone.position, { y: hgt, duration: 0.07, ease: 'power2.out' }, t);
      s.tl.to(cone.position, { y: 0, duration: 0.07, ease: 'power2.in' }, t + 0.07);
      s.tl.to(cone.rotation, { z: tilt, duration: 0.07, yoyo: true, repeat: 1, ease: 'sine.inOut' }, t);
      s.at(t + 0.14, () => smoke(s, F, { count: 4, spread: 0.1, size: [0.1, 0.18], opacity: [0.15, 0.25] }));
    };
    hop(0.12, 0.08, 0.22);
    hop(0.28, 0.12, -0.28);
    sfx(s, 0.26, 'card_place', 0.25, 1.8);
    s.tl.to(cone.position, { y: 0.92, duration: 0.4, ease: 'power2.out' }, 0.42);
    s.tl.to(cone.rotation, { x: s.ctx.sm.rig.calm ? 0.41 : 7, duration: 0.4, ease: 'power1.out' }, 0.42);
    s.drop(cone, 0.74, 0.12);
    s.at(0.42, () => {
      s.fx.shake(0.1);
      smoke(s, F, { count: 6, spread: 0.15, opacity: [0.2, 0.3] });
    });
    word(s, 'KIRYU-CHAAAN!', { t: 0.42, at: s.p(0.31, 1.21, 0.2), w: 1.86, fill: '#FFDF5A', stroke: '#151515', italic: true, skew: -0.2, hold: 0.45 });

    // the dosu
    const knife = s.fx.add(new THREE.Group(), g);
    const blade = shapeGeo(
      [
        [-0.012, 0],
        [0.012, 0],
        [0.012, 0.155],
        [-0.012, 0.19],
      ],
      0.006,
      0.002,
    );
    prop(s, blade, solidMat(s, '#DDE2E8', { metal: 1, rough: 0.15 }), [0, 0, 0], knife);
    prop(s, new THREE.BoxGeometry(0.03, 0.1, 0.022), solidMat(s, '#3B2A1E', { metal: 0.1, rough: 0.6 }), [0, -0.145, 0], knife);
    const knot = parts(s, knife);
    knot.rod('*#B78739', [-0.035, -0.091, 0], [0.035, -0.091, 0], 0.009);
    for (let i = 0; i < 4; i++) knot.box('#CB8C45', [0, -0.116 - i * 0.02, 0.012], [0.012, 0.012, 0.004]).rotation.z = 0.785;
    const kdur = 0.28, speed = s.ctx.sm.rig.calm ? 1.38 : 30;
    knife.rotation.z = Math.PI + 0.2 - speed * kdur;
    fly(s, knife, {
      from: [0, 0.3, 0],
      to: [0.081, 0.096, 0.1],
      t: 0.44,
      dur: kdur,
      arc: 0.35,
      spin: [0, 0, speed],
      onArrive: () => {
        const tip = g.localToWorld(new THREE.Vector3(0.101, 0.01, 0.1));
        sparks(s, tip, { count: 10, color: ['#FFE6A0', '#FFFFFF'] });
        glint(s, g.localToWorld(new THREE.Vector3(0.093, 0.12, 0.1)), { color: '#FFFFFF', size: 0.24 });
        s.fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 1.6 });
      },
    });
    s.drop(knife, 0.95, 0.2);
  },

  // Steve — mining: a grass block appears beside him, cracks through the break stages under three punches, bursts
  // into pixels and leaves a tiny spinning item that bobs, then zips into the slab with a pop.
  steve: (s) => {
    const GR = ['#5FA83A', '#6DBB45', '#4E8F2E', '#7BC653'];
    const DI = ['#7A5232', '#8B6040', '#694528', '#5B3A1E', '#94694A'];
    const side: string[] = [];
    const top: string[] = [];
    for (let i = 0; i < 256; i++) {
      const x = i % 16;
      const y = Math.floor(i / 16);
      const depth = 3 + ((x * 5 + 2) % 4 === 0 ? 1 : 0);
      side.push(y < depth ? GR[Math.floor(s.rng() * GR.length)]! : DI[Math.floor(s.rng() * DI.length)]!);
      top.push(GR[Math.floor(s.rng() * GR.length)]!);
    }
    const crack: [number, number, number][] = [];
    for (let b = 0; b < 5; b++) {
      let x = 7 + Math.round(s.rng());
      let y = 7 + Math.round(s.rng());
      const a = (b / 5) * TAU + s.rng() * 0.6;
      for (let k = 0; k < 8; k++) {
        x += Math.round(Math.cos(a) + (s.rng() - 0.5) * 0.8);
        y += Math.round(Math.sin(a) + (s.rng() - 0.5) * 0.8);
        if (x < 0 || y < 0 || x > 15 || y > 15) break;
        crack.push([x, y, k < 3 ? 1 : k < 5 ? 2 : 3]);
      }
    }
    const paint =
      (cols: readonly string[], stage: number): Draw =>
      (c) => {
        for (let i = 0; i < 256; i++) {
          c.fillStyle = cols[i]!;
          c.fillRect(i % 16, Math.floor(i / 16), 1, 1);
        }
        c.fillStyle = 'rgba(18,10,4,0.9)';
        for (const [x, y, st] of crack) if (st <= stage) c.fillRect(x, y, 1, 1);
      };
    const mk = (cols: readonly string[]) => {
      const t = canvasTex(s, paint(cols, 0), 16);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      return t;
    };
    const sideTex = mk(side);
    const topTex = mk(top);
    const sideMat = spriteMat(s, sideTex, { blend: 'alpha' });
    const topMat = spriteMat(s, topTex, { blend: 'alpha' });
    const A = s.fit(0.511, 0.455);
    const g = upright(s, floorAt(s, s.fit(0.9, 0.836), 0.292));
    const cube = s.fx.add(new THREE.Group(), g);
    cube.position.y = A / 2;
    cube.rotation.y = 0.6;
    const faces: readonly (readonly [number, number, number, number, number, THREE.Material])[] = [
      [0, 0, A / 2, 0, 0, sideMat],
      [0, 0, -A / 2, 0, Math.PI, sideMat],
      [A / 2, 0, 0, 0, Math.PI / 2, sideMat],
      [-A / 2, 0, 0, 0, -Math.PI / 2, sideMat],
      [0, A / 2, 0, -Math.PI / 2, 0, topMat],
      [0, -A / 2, 0, Math.PI / 2, 0, sideMat],
    ];
    for (const [x, y, z, rx, ry, m] of faces) prop(s, new THREE.PlaneGeometry(A, A), m, [x, y, z], cube).rotation.set(rx, ry, 0);
    popIn(s, cube, 0, 0.12);
    const mid = g.localToWorld(new THREE.Vector3(0, A / 2, 0));
    // The wedge bites the same corner on the three fracture frames.
    const pick = new THREE.Group();
    pick.position.set(s.fit(0.182, -0.084), A + s.fit(0.438, 0.405), 0.147);
    g.add(pick);
    const tool = parts(s, pick);
    for (let k = 0; k < 7; k++) tool.box(k % 2 ? '#794D27' : '#A97036', [0, -0.06 * k, 0], [0.059, 0.062, 0.062]);
    for (let k = -4; k <= 4; k++) {
      const x = k * 0.051;
      const h = Math.abs(k) < 3 ? 0 : k * k * 0.009 - 0.023;
      tool.box('#19453F', [x, -0.351 - h, 0], [0.062, k % 3 ? 0.094 : 0.123, 0.069]);
      tool.box(k % 2 ? '#1CB4AC' : '#7AFFDC', [x, -0.38 - h, 0.036], [0.052, 0.053, 0.018]);
    }
    pick.rotation.z = s.fit(0.691, 1.191);
    popIn(s, pick, 0.012, 0.074, s.fit(1, 0.929), 'power2.out');
    s.drop(pick, 0.426, 0.107);
    const pix = ['#5FA83A', '#7A5232', '#5B3A1E', '#6DBB45'];
    [0.12, 0.22, 0.32].forEach((t, i) => {
      s.tl.to(pick.rotation, { z: s.fit(-0.124, 0.169), duration: 0.049, yoyo: true, repeat: 1, ease: 'power1.in' }, t - 0.049);
      s.at(t, () => {
        repaint(sideTex, paint(side, i + 1));
        repaint(topTex, paint(top, i + 1));
        s.fx.burst({ count: 4, at: mid, spread: 0.12, velocity: { dir: s.toCam, cone: 0.8, speed: [0.6, 1.4] }, life: [0.3, 0.5], size: [0.025, 0.035], color: pix, gravity: 4, drag: 1, shape: 'square', blend: 'alpha', intensity: 1 });
      });
      s.tl.fromTo(cube.scale, { x: 0.93, y: 0.93, z: 0.93 }, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'back.out(3)', immediateRender: false }, t);
    });
    // break → item drop
    s.at(0.42, () => {
      repaint(sideTex, paint(side, 0));
      repaint(topTex, paint(top, 0));
      s.fx.burst({ count: 26, at: mid, spread: 0.15, velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1, 2.6] }, life: [0.4, 0.7], size: [0.03, 0.05], color: pix, gravity: 6, drag: 0.8, shape: 'square', blend: 'alpha', spin: [-6, 6], intensity: 1 });
    });
    sfx(s, 0.42, 'clash_crack', 0.3, 1.4);
    s.tl.fromTo(cube.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 0.32, y: 0.32, z: 0.32, duration: 0.14, ease: 'back.out(2.5)', immediateRender: false }, 0.42);
    s.tl.to(cube.position, { y: 0.26, duration: 0.14, ease: 'power2.out' }, 0.42);
    s.tl.to(cube.position, { y: 0.327, duration: 0.14, yoyo: true, repeat: 2, ease: 'sine.inOut' }, 0.56);
    s.tl.to(cube.rotation, { y: s.ctx.sm.rig.calm ? '+=0.417' : '+=5', duration: 0.5, ease: 'none' }, 0.42);
    // pickup
    const into = g.worldToLocal(s.p(0.1, -0.2, 0.1));
    s.tl.to(cube.position, { x: into.x, y: into.y, z: into.z, duration: 0.14, ease: 'power2.in' }, 0.9);
    s.tl.to(cube.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.14, ease: 'power2.in' }, 0.9);
    s.at(1.04, () => glint(s, s.p(0.1, -0.2, 0.15), { color: '#BFFFF6', size: 0.24 }));
    sfx(s, 1.04, 'ui_click', 0.45, 1.7);
    s.drop(g, 1.05, 0.02);
  },

  // Deadpool — two katanas slide home crossed behind his shoulders with a shing, then a yellow narration box turns to
  // the players: "EHI, TU! SÌ, PROPRIO TU."
  deadpool: (s) => {
    const g = rig(s, s.center);
    const steel = solidMat(s, '#D9DEE4', { metal: 1, rough: 0.15, emissive: '#FFFFFF', emissiveIntensity: 0.2 });
    const gold = solidMat(s, '#B08D3C', { metal: 0.9, rough: 0.3, emissive: '#B08D3C', emissiveIntensity: 0.2 });
    const grip = solidMat(s, '#B5121B', { metal: 0.1, rough: 0.6, emissive: '#B5121B', emissiveIntensity: 0.35 });
    const wrap = solidMat(s, '#111111', { metal: 0.1, rough: 0.7 });
    const bladeLine: P2[] = [
      [0, 0],
      [0.004, 0.15],
      [0.01, 0.3],
      [0.018, 0.45],
      [0.03, 0.6],
      [0.05, 0.68],
    ];
    const katana = (x: number, rot: number, t: number) => {
      const k = s.fx.add(new THREE.Group(), g);
      prop(s, shapeGeo(band(bladeLine, [0.038, 0.037, 0.036, 0.034, 0.03, 0.002]), 0.008, 0.002), steel, [0, 0.346, 0], k);
      prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 20), gold, [0, 0, 0], k);
      prop(s, new THREE.BoxGeometry(0.034, 0.2, 0.03), grip, [0, -0.106, 0], k);
      for (const y of [-0.05, -0.1, -0.15]) prop(s, new THREE.BoxGeometry(0.04, 0.016, 0.036), wrap, [0, y, 0], k);
      k.rotation.z = rot;
      k.scale.setScalar(1.4);
      const rest = new THREE.Vector3(x, 1.1, -0.15);
      const along = new THREE.Vector3(-Math.sin(rot), Math.cos(rot), 0);
      fly(s, k, { from: rest.clone().addScaledVector(along, -1.4), to: rest, t, dur: 0.14, ease: 'power3.out' });
      s.at(t + 0.14, () => glint(s, g.localToWorld(rest.clone().addScaledVector(along, -0.28)), { color: '#FFFFFF', size: 0.26 }));
      s.drop(k, 0.95, 0.2);
    };
    katana(-0.58, Math.PI + 0.52, 0.02);
    katana(0.58, Math.PI - 0.52, 0.08);
    sfx(s, 0.1, 'mythic_sword_draw', 0.35, 1.2);
    s.at(0.16, () => sparks(s, s.p(0, 0.86, -0.12), { count: 8, color: ['#FFFFFF', '#FF6B6B'], speed: [1, 2.5] }));

    const caption: Draw = (c, w, h) => {
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate(-0.03);
      c.fillStyle = '#F7D51D';
      c.strokeStyle = '#111111';
      c.lineWidth = 8;
      c.fillRect(-w * 0.46, -h * 0.4, w * 0.92, h * 0.8);
      c.strokeRect(-w * 0.46, -h * 0.4, w * 0.92, h * 0.8);
      c.restore();
      text(c, 'EHI, TU!', { x: w * 0.5, y: h * 0.37, size: h * 0.24, font: 'display', fill: '#111111', skew: -0.08 });
      text(c, 'SÌ, PROPRIO TU.', { x: w * 0.5, y: h * 0.66, size: h * 0.2, font: 'display', fill: '#111111', skew: -0.08, maxWidth: w * 0.8 });
      path(c, 'M0 3 C0 0 4 0 4 3 C4 0 8 0 8 3 C8 6 4 8 4 10 C4 8 0 6 0 3 Z', { x: w * 0.85, y: h * 0.16, scale: 4.5, fill: '#B5121B' });
    };
    const cap = emblem(s, caption, { t: 0.3, w: 1.4, aspect: 0.42, px: 512,
      at: s.fx.camera.aspect < 0.81 ? s.p(0.25, 1.32, 0.12) : s.p(1.29, 0.54, 0.12),
      blend: 'alpha', hold: 0.5, pop: 0.14 });
    cap.mesh.rotation.z = -0.06;
    // The glove points first at the speech balloon, then at the viewer.
    const glove = miniature(s, s.p(s.fit(-1.033, -0.884), -0.133, 0.156));
    const point = hand(s, glove.pivot, '#AD2633');
    const leather = parts(s, point.root);
    leather.rod('#202029', [0, -0.239, 0], [0, -0.148, 0], 0.133, 0.122);
    leather.rod('*#BBA678', [0, -0.159, 0], [0, -0.137, 0], 0.128);
    for (const [i, finger] of point.fingers.entries()) {
      leather.ball('#272732', [0, 0.046, -0.034], [0.031, 0.042, 0.014], finger.base);
      if (i !== 0) leather.ring('#232635', [0, 0.045, 0], 0.034, 0.008, finger.base).rotation.x = Math.PI / 2;
    }
    point.pose([0.041, 0.984, 0.962, 0.935], 0.016, 0.874);
    point.root.scale.setScalar(s.fit(1.84, 1.608));
    point.root.rotation.set(0.319, 0.417, -0.838, 'YXZ');
    glove.show(0.214, 0.83, 0.156);
    s.tl.to(point.root.rotation, { x: 1.117, y: 0.297, z: 0.254, duration: 0.204, ease: 'back.out(1.82)' }, 0.398);
    s.tl.to(point.root.position, { z: 0.383, y: 0.075, duration: 0.084, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.511);
    s.at(0.586, () => glint(s, point.fingers[0]!.end.getWorldPosition(new THREE.Vector3()), { size: 0.153, color: '#FFD4B4' }));
    sfx(s, 0.3, 'ui_hover', 0.4, 0.9);
  },

  // Kang the Conqueror — he conquers time: a Roman-numeral dial and its hand spin backwards behind him and stop dead,
  // then the branching multiverse sprouts from the slab and is pruned back to a single line.
  kang: (s) => {
    const g = rig(s, s.p(0, 0.05, -0.5));
    const dial: Draw = (c, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const R = w * 0.47;
      c.strokeStyle = 'rgba(38,224,200,0.85)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(cx, cy, R, 0, TAU);
      c.stroke();
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(cx, cy, R * 0.78, 0, TAU);
      c.stroke();
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * TAU;
        const r0 = R * (i % 5 ? 0.95 : 0.9);
        c.lineWidth = i % 5 ? 1.5 : 3;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        c.stroke();
      }
      const NUM = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
      glow(c, '#B388FF', 8, () =>
        NUM.forEach((t, i) => {
          const a = -Math.PI / 2 + (i * TAU) / 12;
          c.save();
          c.translate(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84);
          c.rotate(a + Math.PI / 2);
          text(c, t, { x: 0, y: 0, size: w * 0.042, font: 'serif', fill: '#D7C6FF' });
          c.restore();
        }),
      );
    };
    const ring = plate(s, g, canvasTex(s, dial, 512), 2.7, 1, 'add', 0.9);
    const t1 = prop(s, new THREE.TorusGeometry(1.0, 0.012, 8, 96), glowMat(s, '#9C6BFF', { intensity: 2.6 }).material, undefined, g);
    t1.rotation.x = 0.35;
    const escapement = parts(s, g);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      const marker = escapement.box(i % 3 ? '*#97A9B7' : '*#A978D2', [Math.cos(a) * 1.307, Math.sin(a) * 1.307, 0], [0.103, 0.186, 0.039]);
      marker.rotation.z = a;
      const seal = escapement.box('+#4DFEDD', [0, 0, 0.023], [0.036, 0.093, 0.012], marker);
      popIn(s, seal, 0.013 + i * 0.034, 0.083);
    }
    const hg = s.fx.add(new THREE.Group(), g);
    prop(s, new THREE.BoxGeometry(0.025, 1.02, 0.01), glowMat(s, '#E6FFF9', { intensity: 2.5 }).material, [0, 0.51, 0.02], hg);
    popIn(s, g, 0, 0.16, 1, 'back.out(1.8)');
    s.tl.to(ring.mesh.rotation, { z: 5.5, duration: 0.42, ease: 'power3.out' }, 0);
    s.tl.to(hg.rotation, { z: 14 + TAU * 0.25, duration: 0.42, ease: 'power3.out' }, 0);
    s.tl.to(t1.rotation, { z: -4, duration: 0.42, ease: 'power3.out' }, 0);
    sfx(s, 0, 'stat_tick', 0.35, 0.7);
    s.at(0.42, () => {
      s.fx.hitStop(0.05);
      s.fx.sfx('mythic_timestop', { volume: 0.3, rate: 1.2 });
      glint(s, hg.localToWorld(new THREE.Vector3(0, 1.0, 0)), { color: '#E6FFF9', size: 0.36 });
      s.fx.burst({ count: 22, at: g.position, ring: { radius: [1.0, 1.25], axis: 'z' }, velocity: { radial: [0.3, 1], swirl: [-1.5, -0.5] }, life: [0.3, 0.6], size: [0.02, 0.04], color: ['#26E0C8', '#B388FF', '#FFFFFF'], shape: 'dot', intensity: [2, 3] });
    });
    s.drop(g, 0.78, 0.2);

    // A branch ends at a tiny possible world. Grow to the junction before
    // splitting, then prune the ends in reverse order when the dial stops.
    const tree = rig(s, s.p(0, 0.083, -0.256));
    const kit = parts(s, tree);
    const reach = s.fit(1.34, 1.064);
    const history = (a: [number, number, number], b: [number, number, number], t: number, collapse: number, tone: string) => {
      const start = new THREE.Vector3(...a);
      const delta = new THREE.Vector3(...b).sub(start);
      const pivot = new THREE.Group();
      pivot.position.copy(start);
      pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
      tree.add(pivot);
      kit.rod(tone, [0, 0, 0], [0, delta.length(), 0], 0.013, 0.007, pivot);
      const point = kit.ball('+#CEFFFA', [0, 0, 0], [0.031, 0.031, 0.031], pivot);
      pivot.scale.y = 0.001;
      s.tl.to(pivot.scale, { y: 1, duration: 0.112, ease: 'power1.inOut' }, t);
      s.tl.to(pivot.scale, { y: 0.001, duration: 0.098, ease: 'power2.in' }, collapse);
      s.tl.to(point.position, { y: delta.length(), duration: 0.124, ease: 'power1.inOut' }, t + 0.014);
    };
    for (const sign of [-1, 1]) {
      const nodeX = sign * 0.727;
      const branchX = sign * reach;
      history([0, -0.886, 0], [nodeX, -0.548, 0], 0.212, 0.913, '+#22DCA0');
      history([nodeX, -0.548, 0], [nodeX, 0.461, 0], 0.321, 0.816, '+#53E2DD');
      for (let k = 0; k < 3; k++) {
        const y = (k - 1) * 0.693;
        const x = branchX * (k === 1 ? 1 : 0.888);
        const t = 0.287 + k * 0.073 + sign * 0.013;
        const end = 0.858 - k * 0.054 + sign * 0.012;
        const color = ['#7A8CFE', '#32E0A3', '#E17FEE'][k]!;
        history([nodeX, y * 0.723, 0], [x, y, 0.075], t, end, '+' + color);
        const world = new THREE.Group();
        world.position.set(x, y, 0.079);
        tree.add(world);
        kit.ring('*#7467A0', [0, 0, 0], 0.211, 0.024, world);
        kit.ring('+' + color, [0, 0, 0.016], 0.19, 0.007, world);
        kit.rod('#1A214B', [0, 0, -0.06], [0, 0, -0.047], 0.188, 0.189, world);
        if (k === 0) {
          kit.ball(color, [-0.037, 0.052, 0], [0.067, 0.067, 0.031], world);
          for (let j = 0; j < 5; j++) {
            const h = 0.062 + 0.038 * ((2 * j + sign + 5) % 4);
            kit.box(j % 2 ? '#915CDC' : '#4C4094', [(j - 2) * 0.058, h / 2 - 0.121, 0.036], [0.049, h, 0.04], world);
            kit.box('+#FFA94C', [(j - 2) * 0.058, h - 0.149, 0.057], [0.018, 0.022, 0.003], world);
          }
        } else if (k === 1) {
          kit.ball('#1C577D', [0, 0, 0.028], [0.123, 0.123, 0.123], world);
          for (let j = -1; j <= 1; j++) {
            const axis = kit.ring('+#25C58D', [0, 0, 0.032], 0.121, 0.006, world);
            axis.rotation.y = j * 0.816;
            s.tl.to(axis.rotation, { y: j * 0.816 - sign * 2.71, duration: 0.42, ease: 'none' }, t + 0.104);
          }
        } else {
          kit.ball('#BE52D2', [0, 0, 0.011], [0.092, 0.092, 0.092], world);
          const axis = kit.ring('+#FFBD66', [0, 0, 0.011], 0.147, 0.009, world);
          axis.rotation.set(1.199, 0.311 * sign, -0.271);
          kit.ball('#ECDDF9', [0.121 * sign, 0.097, 0.064], [0.03, 0.03, 0.03], world);
        }
        popIn(s, world, t + 0.073, 0.101);
        s.tl.to(world.rotation, { y: sign * Math.PI * 0.5, duration: 0.076 }, end - 0.074);
        s.tl.to(world.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.074 }, end - 0.047);
        s.at(end, () => glint(s, world.getWorldPosition(new THREE.Vector3()), { size: 0.247, color, life: 0.18 }));
      }
    }
    const spark = kit.part(new THREE.OctahedronGeometry(0.157), '+#72FEE6', [0, 1.083, 0]);
    popIn(s, spark, 0.757, 0.199);
    s.drop(tree, 0.997, 0.151);
  },

  // Loki — the god of mischief: two illusory doubles of the slab slide out to either side and shatter into green-gold
  // glass, while his golden horns rise from behind the card.
  loki: (s) => {
    const slab = s.ctx.slab;
    for (const side of [-1, 1]) {
      const gh = s.fx.ghost(slab, { color: '#7CFF8A', opacity: 0.72, intensity: 1.36, portrait: 0.96, duration: 0.62 });
      const to = gh.object.position.clone().addScaledVector(s.right, side * s.fit(1.114, 0.904)).addScaledVector(s.toCam, -0.2);
      s.tl.to(gh.object.position, { x: to.x, y: to.y, z: to.z, duration: 0.2, ease: 'power3.out' }, 0);
      // A blade passes through each decoy. Behind it the green slivers
      // fan out like broken mirror glass, catching a different reflection.
      const blade = miniature(s, s.p(side * 0.23, -0.879, -0.517));
      blade.cut('*#BCDDDA', [0, 0.29, 0], [[0, 0.621], [-0.086, 0.116], [-0.054, 0], [0.054, 0], [0.086, 0.116]], 0.038);
      blade.cut('*#27574B', [0.023, 0.242, 0.023], [[0, 0.482], [0.059, 0.117], [0, 0.021]], 0.011);
      blade.rod('*#FFCE57', [0, 0, 0], [0, 0.413, 0.04], 0.013, 0.002);
      blade.box('*#C69543', [0, -0.027, 0], [0.243, 0.029, 0.098]);
      blade.rod('#113C29', [0, -0.239, 0], [0, -0.037, 0], 0.031, 0.028);
      for (let j = 0; j < 5; j++)
        blade.ring('*#FFD271', [0, -0.236 + j * 0.042, 0], 0.033, 0.007).rotation.x = 1.571;
      blade.ball('+#5FF3B0', [0, -0.247, 0], [0.029, 0.029, 0.029]);
      const location = s.p(side * s.fit(1.097, 0.873), -0.304, 0.134);
      const flip = s.ctx.sm.rig.calm ? 0 : TAU;
      blade.pivot.rotation.z = side * (flip - 0.613);
      blade.show(0.177, 0.903, 0.113);
      s.tl.to(blade.carrier.position, { x: location.x, y: location.y, z: location.z, duration: 0.228, ease: 'power2.inOut' }, 0.207);
      s.tl.to(blade.pivot.rotation, { z: -side * 0.147, y: 0.495, duration: 0.287, ease: 'power1.inOut' }, 0.207);
      s.tl.to(blade.pivot.rotation, { z: side * 0.26, y: -0.318, duration: 0.433, ease: 'sine.inOut' }, 0.487);
      const mirror = miniature(s, to);
      for (let j = 0; j < 8; j++) {
        const slice = mirror.cut(j % 2 ? '*#389F75' : '*#BAE5C7', [0, 0, 0], [[0, -0.253], [0.061, 0.165], [-0.064, 0.067]], 0.018);
        const a = j * TAU / 8;
        s.tl.to(slice.position, { x: Math.cos(a) * 0.473, y: Math.sin(a) * 0.676, z: 0.287 + 0.158 * Math.sin(j), duration: 0.236, ease: 'power2.out' }, 0.404);
        s.tl.to(slice.rotation, { z: -2.487 * Math.cos(a), y: j - 4, duration: 0.348 }, 0.406);
      }
      mirror.show(0.395, 0.561, 0.053);
      s.tl.to(gh.opacity, { value: 0, duration: 0.08, ease: 'power1.in' }, 0.4);
      s.at(0.4, () => {
        shards(s, to, { color: ['#7CFF8A', '#FBC02D', '#E8FFE8'], count: 16, speed: [1, 2.6] });
        s.fx.burst({ count: 18, at: to, spread: [0.45, 0.75, 0.05], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.8] }, life: [0.3, 0.6], size: [0.015, 0.03], color: ['#7CFF8A', '#FBC02D'], shape: 'dot', intensity: [2, 3] });
      });
    }
    sfx(s, 0.4, 'mythic_glass', 0.25, 1.5);

    const crown = miniature(s, s.p(0, 0.428, -0.216));
    const crest = crown.pivot;
    crown.cut('*#C59932', [0, -0.003, 0], [[-0.447, 0.113], [0, 0.006], [0.447, 0.113], [0.445, -0.033], [0, -0.133], [-0.445, -0.033]], 0.073);
    crown.cut('*#FFDB69', [0, 0.043, 0.059], [[0, 0.244], [-0.09, 0.033], [0, -0.139], [0.09, 0.033]], 0.043);
    crown.part(new THREE.OctahedronGeometry(0.055), '+#28E877', [0, 0.045, 0.103]).scale.y = 1.689;
    const final = s.p(0, 0.932, -0.064);
    for (const sign of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sign * 0.282, 0.027, 0);
      crest.add(pivot);
      const path = new THREE.CubicBezierCurve3(
        new THREE.Vector3(), new THREE.Vector3(sign * 0.474, 0.419, -0.21),
        new THREE.Vector3(sign * 0.464, 0.746, 0.048), new THREE.Vector3(sign * 0.219, 0.899, 0.292),
      );
      const n = 16;
      const radii = taper(n + 1, 0.093, 0.002);
      let old = path.getPoint(0);
      for (let i = 1; i <= n; i++) {
        const p = path.getPoint(i / n);
        crown.rod(i <= 4 && i % 2 ? '*#956027' : '*#EBBB46', [old.x, old.y, old.z], [p.x, p.y, p.z], radii[i - 1]!, radii[i]!, pivot);
        old = p;
      }
      crown.ball('*#D49830', [0, 0, 0], [0.121, 0.13, 0.117], pivot);
      crown.ring('*#FFE683', [0, -0.018, 0.109], 0.074, 0.009, pivot);
      s.tl.fromTo(pivot.rotation, { z: sign * 0.808, y: -0.846 * sign }, { z: 0, y: 0, duration: 0.188, ease: 'back.out(1.692)' }, 0.387);
      s.at(0.584, () => glint(s, pivot.localToWorld(path.getPoint(1)), { color: '#FFE9A8', size: 0.207 }));
    }
    crown.show(0.284, 0.95, 0.168);
    s.tl.to(crown.carrier.position, { x: final.x, y: final.y, z: final.z, duration: 0.306, ease: 'power2.out' }, 0.247);
    s.tl.fromTo(crest.rotation, { y: -0.662, z: -0.151 }, { y: 0.148, z: 0.017, duration: 0.43, ease: 'power2.inOut' }, 0.251);
    s.at(0.54, () => {
      s.fx.light(s.p(0, 0.9, 0.1), { color: '#FBC02D', intensity: 8, duration: 0.4 });
      motes(s, s.p(0, 0.9, 0), { color: ['#7CFF8A', '#FBC02D'], count: 16, spread: 0.5 });
    });
    sfx(s, 0.3, 'rarity_rare', 0.35, 0.75);
  },

  // Mysterio — the fishbowl: his glass dome hovers above the slab, swirling with green smoke, then pops like a soap
  // bubble and the mist rolls across the pedestal. None of it was real.
  mysterio: (s) => {
    const g = rig(s, s.p(0, 1.15, 0));
    const bowl = prop(s, new THREE.SphereGeometry(0.3, 32, 20), glowMat(s, '#C8FFE6', { fresnel: true, intensity: 1.4, opacity: 0.85 }).material, undefined, g);
    const collar = prop(s, new THREE.TorusGeometry(0.19, 0.025, 10, 32), solidMat(s, '#B9A24A', { metal: 0.9, rough: 0.3 }), [0, -0.27, 0], g);
    collar.rotation.x = Math.PI / 2;
    popIn(s, g, 0, 0.18);
    s.tl.to(g.rotation, { y: 1.2, duration: 0.45, ease: 'none' }, 0);
    s.at(0.03, () => {
      smoke(s, g.position, { color: ['#3CB371', '#2E8B57', '#8E44AD'], count: 14, spread: 0.1, size: [0.1, 0.18], rise: [0.05, 0.2], life: [0.4, 0.7], opacity: [0.35, 0.55] });
      s.fx.light(g.position, { color: '#3CB371', intensity: 6, duration: 0.45 });
    });
    s.tl.to(bowl.scale, { x: 1.18, y: 1.18, z: 1.18, duration: 0.07, ease: 'power2.out' }, 0.42);
    s.at(0.42, () => {
      shards(s, g.position, { color: ['#E8FFF4', '#9FFFD0'], count: 14, speed: [1.2, 2.8], size: [0.02, 0.05] });
      glint(s, g.position, { color: '#E8FFF4', size: 0.34 });
      smoke(s, floorAt(s, 0, 0.25, 0.05), { color: ['#3CB371', '#8E44AD'], count: 16, spread: 0.6, size: [0.3, 0.5], rise: [0.05, 0.2], opacity: [0.2, 0.35] });
    });
    sfx(s, 0.42, 'mythic_glass', 0.3, 1.5);
    s.drop(g, 0.44, 0.08);
  },

  /* ════════════════════════════ COSMIC ════════════════════════════ */

  // Frieza — the emperor's manners: a little green planet drifts beside him, a hair-thin Death Beam from his
  // fingertip pierces it, it swells red and bursts. "OHOHOHO~".
  frieza: (s) => {
    const P = s.p(s.fit(-1.11, -0.934), 0.514, -0.25);
    const pg = rig(s, P);
    const radius = s.fit(0.338, 0.27);
    const planetMat = solidMat(s, '#FFFFFF', { metal: 0.04, rough: 0.7, emissive: '#0E362B', emissiveIntensity: 1 });
    planetMat.map = canvasTex(s, (c, w, h) => {
      c.fillStyle = '#206668';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        const x = s.rng() * w, y = 0.16 * h + s.rng() * 0.68 * h;
        for (let j = 0; j < 20; j++) {
          const cx = x + w * (s.rng() - 0.5) * 0.188, cy = y + h * (s.rng() - 0.5) * 0.316;
          c.fillStyle = ['#357B54', '#69A64F', '#A3BD65'][j % 3]!;
          const r = (0.008 + s.rng() * 0.066) * h;
          for (const tile of [-w, 0, w]) {
            c.beginPath(); c.ellipse(cx + tile, cy, r * 1.8, r, 0.316, 0, TAU); c.fill();
          }
        }
      }
      c.fillStyle = 'rgba(217,255,255,0.65)';
      for (let j = 0; j < 22; j++) {
        c.beginPath(); c.ellipse(w * s.rng(), h * s.rng(), 19 + s.rng() * 51, 2 + s.rng() * 4, -0.071, 0, TAU); c.fill();
      }
    }, 512, 0.5);
    planetMat.map.wrapS = THREE.RepeatWrapping;
    // Share a continuous equirectangular map on all the pieces. When the
    // mantle swells the actual terrain pulls apart, uncovering the fire.
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 6; i++) {
        const angle = TAU * (i + row * 0.5) / 6, theta = Math.PI * row / 3;
        const piece = new THREE.SphereGeometry(radius, 8, 8, angle, TAU / 6, theta, Math.PI / 3);
        const uv = piece.getAttribute('uv');
        for (let j = 0; j < uv.count; j++) uv.setXY(j, (uv.getX(j) + i + row * 0.5) / 6, (uv.getY(j) + 2 - row) / 3);
        const tile = prop(s, piece, planetMat, undefined, pg);
        const path = new THREE.Vector3().setFromSphericalCoords(1, theta + Math.PI / 6, angle - Math.PI / 3);
        const flight = (at: number, dist: number, span: number) => {
          s.tl.to(tile.position, { x: path.x * dist, y: path.y * dist, z: path.z * dist, ease: 'power2.in', duration: span }, at);
        };
        flight(0.348, 0.064, 0.152);
        flight(0.50, 0.474 + s.rng() * 0.789, 0.28);
        s.tl.to(tile.rotation, { z: s.rng() * 3 - 1.5, x: (row - 1) * 1.08, duration: 0.317, ease: 'power1.in' }, 0.5);
        s.tl.to(tile.scale, { x: 0.03, y: 0.03, z: 0.03, duration: 0.246 }, 0.57);
      }
    }
    const atmosphere = prop(s, new THREE.SphereGeometry(radius * 1.06, 32, 16),
      glowMat(s, '#91E3FF', { fresnel: true, intensity: 1.23, opacity: 0.63 }).material, undefined, pg);
    const core = prop(s, new THREE.SphereGeometry(radius * 0.933, 32, 16),
      glowMat(s, '#FF651D', { intensity: 2.3 }).material, undefined, pg);
    popIn(s, pg, 0, 0.18);
    popIn(s, core, 0.321, 0.143, 1, 'sine.in');
    s.tl.to(pg.rotation, { y: 1.483, duration: 0.52, ease: 'none' }, 0);
    s.tl.set(atmosphere, { visible: false }, 0.423);
    s.tl.set(core, { visible: false }, 0.549);

    const aim = miniature(s, s.p(s.fit(1.116, 0.963), 0.155, 0.021));
    const arm = hand(s, aim.pivot, '#E2D9E7', '#302237');
    arm.pose([0.04, 0.894, 0.977, 0.92], 0.068, 0.81);
    aim.ball('*#752896', [0, -0.04, -0.051], [0.09, 0.118, 0.027]);
    aim.rod('#E4D9EA', [0, -0.405, 0], [0, -0.177, 0], 0.104, 0.087);
    const finger = arm.fingers[0]!.end;
    const bead = aim.ball('+#F86CFA', [0, 0, 0], [0.011, 0.011, 0.011], finger);
    aim.pivot.rotation.set(0.06, -2.74, 0.821, 'ZYX');
    const scale = s.fit(1.446, 1.193);
    popIn(s, aim.pivot, 0, 0.185, scale, 'power2.out');
    s.tl.to(aim.pivot.rotation, { z: 0.402, duration: 0.194 }, 0);
    s.tl.to(bead.scale, { x: 0.057, y: 0.057, z: 0.057, duration: 0.153, ease: 'sine.in' }, 0.131);
    s.tl.to(bead.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.182 }, 0.318);
    s.tl.to(aim.pivot.rotation, { z: 1.225, duration: 0.287 }, 0.505);
    s.drop(aim.carrier, 0.832, 0.185);
    s.at(0.204, () => glint(s, finger.getWorldPosition(new THREE.Vector3()), { color: '#E28CFF', size: 0.22 }));
    s.at(0.3, () => {
      const F = finger.getWorldPosition(new THREE.Vector3());
      s.fx.beam(F, P, { color: '#E28CFF', width: 0.024, duration: 0.16, attack: 0.02, intensity: 5 });
      sparks(s, P, { count: 10, color: ['#F3C6FF', '#FFFFFF'], speed: [1.5, 3.5] });
    });
    sfx(s, 0.3, 'mythic_laser', 0.25, 1.9);
    s.tl.to(planetMat.emissive, { r: 1, g: 0.22, b: 0.08, duration: 0.18, ease: 'power2.in' }, 0.32);
    s.tl.to(pg.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 0.18, ease: 'power2.in' }, 0.32);
    s.at(0.5, () => {
      s.fx.shockwave(P, { color: '#E9B6FF', radius: 1.0, duration: 0.4, thickness: 0.1, facing: 'camera', intensity: 3 });
      shards(s, P, { color: ['#3F8F5F', '#6B4E3A', '#FF7A3C'], count: 18, speed: [1.5, 3.5] });
      sparks(s, P, { count: 18, color: ['#FFD2A0', '#FFFFFF', '#E28CFF'], speed: [2, 5] });
      embers(s, P, { color: ['#FF7A3C', '#FFD2A0'], count: 10, spread: 0.15 });
      s.fx.light(P, { color: '#FF9A5C', intensity: 18, duration: 0.45 });
      s.fx.shake(0.18);
    });
    sfx(s, 0.5, 'mythic_explosion', 0.35, 1.3);
    s.drop(pg, 0.682, 0.149);
    word(s, 'OHOHOHO~', { t: 0.56, at: s.p(0.95, 1.0, 0.1), w: 1.0, font: 'serif', italic: true, fill: '#F0EDF5', stroke: '#6A2A86', hold: 0.4 });
  },

  // Madara Uchiha — Infinite Tsukuyomi and Tengai Shinsei: the red moon with the Rinne-Sharingan rises behind him
  // while a burning meteor falls behind the pedestal and shakes the vault.
  'madara-uchiha': (s) => {
    const tomoe = (c: CanvasRenderingContext2D, x: number, y: number, r: number, a: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.fillStyle = '#12020A';
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.fill();
      c.beginPath();
      c.moveTo(r, 0);
      c.quadraticCurveTo(r * 1.2, r * 2.2, -r * 1.4, r * 2.6);
      c.quadraticCurveTo(r * 0.2, r * 1.6, -r, 0);
      c.closePath();
      c.fill();
      c.restore();
    };
    const moon: Draw = (c, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const R = w * 0.4;
      radial(c, cx, cy, w * 0.5, [
        [0.7, 'rgba(255,40,50,0.45)'],
        [1, 'rgba(255,40,50,0)'],
      ]);
      const gr = c.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
      gr.addColorStop(0, '#E0303C');
      gr.addColorStop(1, '#8E0E18');
      c.fillStyle = gr;
      c.beginPath();
      c.arc(cx, cy, R, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(30,4,8,0.85)';
      c.lineWidth = w * 0.008;
      for (const k of [0.32, 0.54, 0.76]) {
        c.beginPath();
        c.arc(cx, cy, R * k, 0, TAU);
        c.stroke();
      }
      c.fillStyle = '#12020A';
      c.beginPath();
      c.arc(cx, cy, R * 0.14, 0, TAU);
      c.fill();
      [0.32, 0.54, 0.76].forEach((k, ri) => {
        for (let j = 0; j < 3; j++) {
          const a = (j * TAU) / 3 + ri * 0.5;
          tomoe(c, cx + Math.cos(a) * R * k, cy + Math.sin(a) * R * k, R * 0.05, a + Math.PI / 2);
        }
      });
    };
    const M0 = s.p(s.fit(1.116, 0.958), 0.24, -0.917);
    const M1 = s.p(s.fit(0.884, 0.794), 0.844, -0.917);
    const mn = sprite(s, { draw: moon, w: 1.5, px: 512, at: M0, blend: 'alpha', opacity: 0 });
    s.tl.to(mn.mat, { opacity: 0.95, duration: 0.2, ease: 'power1.out' }, 0);
    s.tl.to(mn.obj.position, { x: M1.x, y: M1.y, z: M1.z, duration: 0.45, ease: 'power2.out' }, 0);
    s.tl.to(mn.mesh.rotation, { z: -0.8, duration: 0.9, ease: 'none' }, 0);
    s.drop(mn.obj, 0.88, 0.25);

    // Tengai Shinsei
    const impact = floorAt(s, s.fit(-0.867, -0.721), -0.348, 0.023);
    const start = impact.clone().addScaledVector(s.right, -s.fit(0.809, 0.529)).addScaledVector(s.toCam, -0.414);
    start.y += 2.71;
    const r = s.fit(0.486, 0.361);
    const crust = solidMat(s, '#352C3A', { metal: 0.095, rough: 0.862, emissive: '#882818', emissiveIntensity: 0.487 });
    const magma = glowMat(s, '#FF6729', { intensity: 1.64, opacity: 0.857 });
    const met = s.fx.add(new THREE.Group());
    const stone = parts(s, met);
    stone.part(rock(r, 1, s.rng, 0.268), crust, [0, 0, 0]);
    stone.part(rock(0.973 * r, 1, s.rng, 0.149), magma.material, [0, 0, 0]);
    for (let j = 0; j < 17; j++) {
      const a = j * 2.39996, z = (j - 8) / 8.5, d = Math.sqrt(1 - z * z);
      const h = r * (0.117 + s.rng() * 0.141);
      const boulder = stone.part(rock(h, 0, s.rng), crust, [r * d * Math.cos(a), r * z, r * d * Math.sin(a)]);
      s.tl.to(boulder.position, { x: 1.391 * d * Math.cos(a), y: 1.306 * z, z: 1.391 * d * Math.sin(a),
        duration: 0.183, ease: 'power1.in' }, 0.449);
    }
    fly(s, met, { from: start, to: impact, t: 0.052, dur: 0.448, ease: 'power1.in', spin: [3, 4, 2],
      trail: { color: '#FB451A', width: 0.361, length: 14, intensity: 1.81 } });
    // The second mass enters the first smoke column while it is still
    // expanding and drives a second, tighter pressure wave through it.
    const follow = prop(s, rock(r * 0.732, 1, s.rng), solidMat(s, '#504052', { rough: 0.76, emissive: '#962719' }));
    const end = impact.clone().addScaledVector(s.toCam, -0.182);
    const high = end.clone().addScaledVector(s.right, -0.281);
    high.y += 3.076;
    fly(s, follow, { from: high, to: end, t: 0.449, dur: 0.305, ease: 'power1.in', spin: [2, -7, 4],
      trail: { color: '#E13811', width: 0.246, length: 13, intensity: 1.714 } });
    s.at(0.754, () => {
      s.fx.shockwave(end, { color: '#FFE497', radius: 0.914, duration: 0.37, facing: 'y', thickness: 0.112 });
      shards(s, end, { color: ['#44313A', '#C07746', '#D86945'], count: 15, speed: [1.124, 3.218] });
      embers(s, end, { color: ['#FF6524', '#FFC271'], count: 23, spread: 0.368 });
      s.fx.shake(0.098);
    });
    s.drop(follow, 0.754, 0.051);
    s.at(0.12, () =>
      s.fx.stream({
        count: 1,
        rate: 60,
        duration: 0.36,
        at: met.position,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.6] },
        life: [0.25, 0.45],
        size: [0.02, 0.04],
        color: ['#FF6A2B', '#FFD08A'],
        gravity: -0.5,
        drag: 1,
        shape: 'ember',
        hot: 0.7,
        intensity: [2, 3],
      }),
    );
    sfx(s, 0.12, 'mythic_rumble', 0.3, 1.25);
    s.at(0.5, () => {
      s.fx.flash('#FF6A2B', 0.18, 0.25);
      s.fx.shake(0.22);
      s.fx.shockwave(impact, { color: '#FF5A2B', radius: 1.3, duration: 0.45, thickness: 0.1, facing: 'y', intensity: 2.6 });
      shards(s, impact, { color: ['#3A2D27', '#5A463B', '#FF6A2B'], count: 18, speed: [1.5, 3.8] });
      embers(s, impact, { color: ['#FF6A2B', '#FFD08A'], count: 16, spread: 0.3 });
      smoke(s, impact, { color: ['#2A2220', '#4A3A33'], count: 10, spread: 0.3, opacity: [0.3, 0.45] });
      s.fx.light(impact.clone().setY(impact.y + 0.4), { color: '#FF6A2B', intensity: 12, duration: 0.457 });
    });
    sfx(s, 0.5, 'mythic_explosion', 0.3, 0.75);
    s.drop(met, 0.5, 0.119);
  },

  // Commander Shepard — the dialogue wheel opens beside him, hovers on Paragon... and the red Renegade option
  // lights up: interrupt taken.
  'commander-shepard': (s) => {
    const seg = (i: number) => -Math.PI / 2 + (i * TAU) / 6;
    const wheel: Draw = (c, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const r0 = w * 0.17;
      const r1 = w * 0.46;
      const cols = ['rgba(60,140,255,0.55)', 'rgba(230,230,235,0.22)', 'rgba(200,16,46,0.55)', 'rgba(230,230,235,0.14)', 'rgba(230,230,235,0.22)', 'rgba(230,230,235,0.14)'];
      for (let i = 0; i < 6; i++) {
        sector(c, cx, cy, r0, r1, seg(i) + 0.035, seg(i + 1) - 0.035);
        c.fillStyle = cols[i]!;
        c.fill();
        c.strokeStyle = 'rgba(240,240,245,0.75)';
        c.lineWidth = 2;
        c.stroke();
      }
      const lab = (i: number, str: string, fill: string) => {
        const a = (seg(i) + seg(i + 1)) / 2;
        const r = (r0 + r1) / 2;
        text(c, str, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, size: w * 0.066, font: 'display', fill, weight: 700, stroke: '#0E0F12', lineWidth: w * 0.012, maxWidth: (r1 - r0) * 0.95 });
      };
      lab(0, 'PARAGON', '#CFE3FF');
      lab(2, 'RENEGADE', '#FFD0D6');
      lab(4, 'INDAGA', '#E8E8EE');
      c.beginPath();
      c.arc(cx, cy, r0 * 0.78, 0, TAU);
      c.fillStyle = '#1F1F24';
      c.fill();
      c.strokeStyle = 'rgba(240,240,245,0.85)';
      c.stroke();
    };
    const hot: Draw = (c, w, h) => {
      glow(c, '#FF2A3D', 26, () => {
        sector(c, w / 2, h / 2, w * 0.17, w * 0.46, seg(2) + 0.035, seg(3) - 0.035);
        c.fillStyle = 'rgba(255,60,70,0.85)';
        c.fill();
      });
    };
    const g = rig(s, s.p(s.fx.camera.aspect < 0.78 ? 0.89 : 1.15, -0.3, 0.12));
    plate(s, g, canvasTex(s, wheel, 512), 1.1, 1, 'alpha', 0.95);
    const ov = plate(s, g, canvasTex(s, hot, 512), 1.1, 1, 'add', 0);
    ov.mesh.position.z = 0.005;
    ov.mesh.renderOrder = 32;
    popIn(s, g, 0, 0.16, 1, 'back.out(2)');
    s.tl.to(ov.mat, { opacity: 0.45, duration: 0.05 }, 0.14);
    s.tl.set(ov.mat, { opacity: 1 }, 0.28);
    s.tl.fromTo(ov.mesh.scale, { x: 1.06, y: 1.06, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, 0.28);
    sfx(s, 0.14, 'ui_hover', 0.35);
    sfx(s, 0.28, 'ui_click', 0.5, 0.9);
    s.at(0.28, () => {
      const p = g.localToWorld(new THREE.Vector3(Math.cos(Math.PI / 3) * 0.34, -Math.sin(Math.PI / 3) * 0.34, 0.02));
      sparks(s, p, { count: 12, color: ['#FF4A5A', '#FFFFFF'] });
      s.fx.light(p, { color: '#C8102E', intensity: 8, duration: 0.3 });
    });
    s.drop(g, 0.68, 0.2);
  },

  // Ness — a pitch from the right, his baseball bat swings from the left and "SMAAAAASH!!" sends it into the sky,
  // then PK Rockin' scatters a spiral of rainbow stars around the slab.
  ness: (s) => {
    const g = rig(s, s.center);
    const ball = baseball(s, g, 0.099);
    ball.scale.setScalar(1.798);
    s.tl.to(ball.scale, { x: 1, y: 1, z: 1, duration: 0.139, ease: 'power1.in' }, 0.011);
    const bp = s.fx.add(new THREE.Group(), g);
    const contact = new THREE.Vector3(-0.664, -0.296, 0.232);
    const scale = s.fit(1.81, 1.49);
    bp.position.copy(contact);
    bp.position.x -= 0.412 * scale;
    const prof: P2[] = [
      [0, 0],
      [0.018, 0],
      [0.02, 0.01],
      [0.014, 0.03],
      [0.013, 0.18],
      [0.02, 0.3],
      [0.03, 0.44],
      [0.031, 0.49],
      [0.0001, 0.5],
    ];
    prop(s, new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x * 1.74, y)), 18), solidMat(s, '#E8B473', { metal: 0.05, rough: 0.44, emissive: '#955425', emissiveIntensity: 0.52 }), undefined, bp);
    const grip = parts(s, bp);
    for (let i = 0; i < 6; i++) grip.ring(i % 2 ? '#993034' : '#1E2D43', [0, 0.032 + i * 0.019, 0], 0.024, 0.006).rotation.x = 1.38;
    grip.rod('#A12538', [0, 0.345, 0], [0, 0.362, 0], 0.046);
    bp.rotation.z = -0.017;
    popIn(s, bp, 0, 0.08, scale);
    fly(s, ball, { from: [s.fit(1.787, 1.262), -0.211, 0.252], to: contact, t: 0, dur: 0.15, arc: -0.571, ease: 'power1.in', spin: [0, 6, 20] });
    s.tl.to(bp.rotation, { z: -1.57, duration: 0.08, ease: 'power3.in' }, 0.07);
    s.tl.to(bp.rotation, { z: -2.29, duration: 0.14, ease: 'power2.out' }, 0.15);
    fly(s, ball, {
      from: contact,
      to: [-2.4, 1.9, -0.8],
      t: 0.15,
      dur: 0.3,
      ease: 'power1.out',
      spin: [0, 0, 30],
      trail: { color: '#FBC02D', width: 0.05, length: 12 },
      onArrive: () => {
        ball.visible = false;
      },
    });
    s.at(0.15, () => {
      const p = g.localToWorld(contact.clone());
      s.fx.hitStop(0.04);
      glint(s, p, { color: '#FFF4C0', size: 0.4 });
      sparks(s, p, { count: 14, color: ['#FBC02D', '#FFFFFF'] });
      s.fx.shake(0.1);
    });
    sfx(s, 0.15, 'clash_hit', 0.45, 1.25);
    word(s, 'SMAAAAASH!!', { t: 0.16, at: s.p(-1.25, 0.6, 0.2), w: 1.2, fill: '#FFFFFF', stroke: '#E53935', italic: true, skew: -0.15, hold: 0.4 });
    s.drop(bp, 0.42, 0.12);
    s.drop(ball, 0.5, 0.02);

    // The cap pops up on the follow-through, its peak lagging behind.
    const cap = miniature(s, s.p(s.fit(1.056, 0.919), -0.049, 0.19));
    cap.part(new THREE.SphereGeometry(0.274, 24, 10, 0, TAU, 0, Math.PI / 2), '#C71C31', [0, 0, 0]).scale.set(1, 0.794, 1.17);
    cap.ball('#1C356E', [0, -0.009, 0.298], [0.252, 0.023, 0.241]);
    cap.ball('#F03B43', [0, 0.222, 0], [0.038, 0.021, 0.039]);
    cap.ring('#27457C', [0, 0, 0], 0.269, 0.019).rotation.x = Math.PI / 2;
    for (const k of [-1, 1]) cap.ring('#492634', [0.212 * k, 0.105, 0.137], 0.021, 0.007).rotation.y = k * 0.78;
    cap.pivot.rotation.set(0.339, -0.488, -0.403);
    cap.show(0.248, 0.849);
    s.tl.to(cap.pivot.position, { y: 0.557, duration: 0.237, ease: 'power1.out' }, 0.259);
    s.tl.to(cap.pivot.position, { y: -0.405, duration: 0.381, ease: 'power1.in' }, 0.496);
    s.tl.to(cap.pivot.rotation, { z: 0.471, y: -1.208, duration: 0.61, ease: 'sine.inOut' }, 0.248);

    // PK Rockin'
    const rainbow = ['#FF4D6D', '#FFD23F', '#3EC1FF', '#7CFF6B', '#C77DFF'];
    s.at(0.32, () => {
      s.fx.burst({
        count: 50,
        at: s.center,
        ring: { radius: [0.85, 1.2], axis: 'z' },
        velocity: { radial: [0.2, 0.8], swirl: [1.2, 2.4] },
        life: [0.5, 0.9],
        size: [0.12, 0.18],
        endScale: 0.7,
        color: rainbow,
        shape: 'star',
        spin: [-3, 3],
        delay: [0, 0.15],
        intensity: [2.2, 3.4],
      });
      motes(s, s.center, { color: rainbow, count: 20, spread: [1.0, 1.1, 0.2], shape: 'star' });
    });
    sfx(s, 0.32, 'mythic_star', 0.3, 1.6);
  },

  // Alien X — the starry three-horned colossus rises behind the slab and opens its green eyes; Serena and Bellicus
  // circle the card arguing, collide, finally agree... and reality is rewritten in a lime pulse.
  'alien-x': (s) => {
    const W = 2.0;
    const AS = 0.9;
    const rng = s.rng;
    const body: Draw = (c, w, h) => {
      const cx = w / 2;
      const horn = (pts: [number, number][]) => poly(c, pts, { fill: '#E3E6F0', stroke: 'rgba(120,130,170,0.9)', lineWidth: 2 });
      horn([
        [cx - 13, h * 0.32],
        [cx, h * 0.06],
        [cx + 13, h * 0.32],
      ]);
      horn([
        [cx - w * 0.1, h * 0.38],
        [cx - w * 0.2, h * 0.1],
        [cx - w * 0.05, h * 0.32],
      ]);
      horn([
        [cx + w * 0.1, h * 0.38],
        [cx + w * 0.2, h * 0.1],
        [cx + w * 0.05, h * 0.32],
      ]);
      const p = new Path2D();
      p.ellipse(cx, h * 1.02, w * 0.4, h * 0.3, 0, 0, TAU);
      p.rect(cx - w * 0.06, h * 0.55, w * 0.12, h * 0.25);
      p.ellipse(cx, h * 0.46, w * 0.12, h * 0.17, 0, 0, TAU);
      glow(c, 'rgba(150,170,255,0.7)', 16, () => {
        c.fillStyle = '#05060F';
        c.fill(p);
      });
      c.save();
      c.clip(p);
      radial(c, cx, h * 0.85, w * 0.32, [
        [0, 'rgba(80,90,200,0.3)'],
        [1, 'rgba(80,90,200,0)'],
      ]);
      for (let i = 0; i < 150; i++) {
        c.fillStyle = `rgba(255,255,255,${(0.45 + rng() * 0.55).toFixed(2)})`;
        c.beginPath();
        c.arc(rng() * w, rng() * h, rng() < 0.12 ? 2.4 : 1.1, 0, TAU);
        c.fill();
      }
      c.restore();
    };
    const eyes: Draw = (c, w, h) => {
      for (const sx of [-1, 1]) {
        c.save();
        c.translate(w / 2 + sx * w * 0.05, h * 0.45);
        c.rotate(-sx * 0.3);
        glow(c, '#A6FF3D', 18, () => {
          c.beginPath();
          c.ellipse(0, 0, w * 0.03, h * 0.016, 0, 0, TAU);
          c.fillStyle = '#E4FFC2';
          c.fill();
        });
        c.restore();
      }
    };
    const C0 = s.p(0, 0.85, -0.7);
    const C1 = s.p(0, 1.07, -0.7);
    const bd = sprite(s, { draw: body, w: W, aspect: AS, px: 512, at: C0, blend: 'alpha', opacity: 0 });
    const ey = sprite(s, { draw: eyes, w: W, aspect: AS, px: 512, at: C0, blend: 'add', opacity: 0, renderOrder: 32 });
    s.tl.to(bd.mat, { opacity: 0.95, duration: 0.2, ease: 'power1.out' }, 0);
    for (const o of [bd.obj, ey.obj]) s.tl.to(o.position, { x: C1.x, y: C1.y, z: C1.z, duration: 0.32, ease: 'power2.out' }, 0);
    s.tl.set(ey.mat, { opacity: 1 }, 0.2);
    s.at(0.2, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.1, 1.16, -0.66), { color: '#D8FF9C', size: 0.24 });
    });
    s.drop(bd.obj, 0.78, 0.22);
    s.drop(ey.obj, 0.78, 0.22);

    // Serena & Bellicus
    const orbMk = (col: string) => {
      const o = prop(s, new THREE.SphereGeometry(0.05, 16, 12), glowMat(s, col, { intensity: 3 }).material);
      o.visible = false;
      return o;
    };
    const ser = orbMk('#E9FFF8');
    const bel = orbMk('#FF5A3C');
    const stops: ((fade?: number) => void)[] = [];
    s.at(0.22, () => {
      ser.visible = true;
      bel.visible = true;
      stops.push(s.fx.trail(ser, { color: '#BFFFF2', width: 0.04, length: 14, intensity: 2 }));
      stops.push(s.fx.trail(bel, { color: '#FF5A3C', width: 0.04, length: 14, intensity: 2 }));
    });
    orbit(s, [ser, bel], { t: 0.22, dur: 0.3, radius: [1.25, 0.95], speed: 11, center: s.p(0, 0.15, 0.05) });
    const meet = s.p(0, 0.98, 0.15);
    for (const o of [ser, bel]) s.tl.to(o.position, { x: meet.x, y: meet.y, z: meet.z, duration: 0.1, ease: 'power2.in' }, 0.52);
    s.at(0.62, () => {
      for (const st of stops) st(0.15);
      sparks(s, meet, { count: 16, color: ['#E9FFF8', '#FF5A3C', '#FFFFFF'] });
      s.fx.shockwave(s.center, { color: '#A6FF3D', radius: 2.2, duration: 0.45, thickness: 0.06, facing: 'camera', intensity: 2.8 });
      s.fx.burst({ count: 30, at: s.center, ring: { radius: [0.6, 0.9], axis: 'z' }, velocity: { radial: [1.5, 3] }, life: [0.4, 0.7], size: [0.04, 0.08], color: ['#A6FF3D', '#FFFFFF', '#C8D0FF'], shape: 'star', spin: [-2, 2], drag: 1.6, intensity: [2, 3.2] });
      s.fx.light(meet, { color: '#A6FF3D', intensity: 14, duration: 0.45 });
      s.fx.flash('#A6FF3D', 0.15, 0.25);
    });
    sfx(s, 0.62, 'clash_hit', 0.3, 1.6);
    sfx(s, 0.66, 'synergy_link', 0.4, 0.8);
    s.drop(ser, 0.63, 0.04);
    s.drop(bel, 0.63, 0.04);
  },

  // Captain Marvel — Binary: her fists ignite with photon energy and fire twin blasts into the vault, an eight-pointed
  // gold star spins in behind her head and golden binary sparks stream up the slab's edges.
  'captain-marvel': (s) => {
    // The wrists counter-rotate. Each pulse travels up the cuff, turns
    // through the knuckles and leaves from the fist's current world point.
    for (const sign of [-1, 1]) {
      const t = sign < 0 ? 0.235 : 0.334;
      const arm = miniature(s, s.p(sign * 0.682, -0.637, 0.092));
      const gauntlet = hand(s, arm.pivot, '#AD2233', '*#FFC859');
      const pose = gauntlet.root;
      pose.scale.setScalar(s.fit(1.745, 1.469));
      pose.scale.x *= sign;
      pose.rotation.set(0.241, sign * 2.538, sign * 0.387, 'ZYX');
      arm.rod('*#243E6B', [0, -0.405, 0], [0, -0.156, 0], 0.097, 0.084, pose);
      arm.rod('*#A42832', [0, -0.341, 0], [0, -0.196, 0], 0.113, 0.109, pose);
      for (let i = 0; i < 3; i++) {
        const trim = arm.ring(i === 1 ? '*#FFDB84' : '*#CA8D34', [0, -0.219 - i * 0.046, 0], 0.114, 0.009, pose);
        trim.rotation.x = Math.PI / 2;
        const pulse = arm.ring('+#FFE974', [0, -0.318, 0], 0.128, 0.012, pose);
        pulse.rotation.x = Math.PI / 2;
        popIn(s, pulse, t - 0.199 + 0.066 * i, 0.061);
        s.tl.to(pulse.position, { y: 0.54, duration: 0.336, ease: 'power2.in' }, t - 0.127 + i * 0.063);
        s.tl.to(pulse.scale, { x: 1.626, y: 1.626, duration: 0.21 }, t - 0.086 + i * 0.063);
        s.tl.to(pulse.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.065 }, t + 0.133 + i * 0.063);
      }
      const insignia = arm.part(shapeGeo(starShape(0.108, 0.039, 8), 0.014), '*#FFE290', [0, -0.016, -0.072], pose);
      insignia.scale.x = 0.873;
      const close = { v: 0 };
      gauntlet.pose(0.141, 0.114, 0.219);
      arm.show(t - 0.231, 0.874 + sign * 0.031, 0.123);
      s.tl.to(close, { v: 1, duration: 0.141, ease: 'power3.in', onUpdate: () => gauntlet.pose(0.141 + 0.829 * close.v, 0.114 - 0.098 * close.v, 0.219 + 0.728 * close.v) }, t - 0.184);
      const reach = s.p(sign * s.fit(1.031, 0.823), 0.145, 0.119);
      s.tl.to(arm.carrier.position, { x: reach.x, y: reach.y, z: reach.z, duration: 0.176, ease: 'power1.inOut' }, t - 0.176);
      s.tl.to(pose.rotation, { z: -sign * 0.594, y: sign * (Math.PI - 0.094), x: -0.154, duration: 0.173, ease: 'sine.inOut' }, t - 0.173);
      s.at(t, () => {
        const origin = pose.localToWorld(new THREE.Vector3(0, 0.151, 0.06));
        const end = s.p(sign * s.fit(2.272, 1.927), 1.951, -0.671);
        s.fx.sphere(origin, { color: '#FFE08A', radius: 0.138, duration: 0.277, mode: 'energy', intensity: 1.844, grow: 0.33 });
        s.fx.beam(origin, end, { color: '#FF8B2F', width: 0.151, duration: 0.247, attack: 0.049, intensity: 2.142 });
        s.fx.beam(origin, end, { color: '#FFF8A6', width: 0.041, duration: 0.301, attack: 0.026, intensity: 3.437 });
        s.fx.shake(0.094);
        s.fx.light(origin, { color: '#FFD95D', intensity: 6, duration: 0.247 });
      });
      s.tl.to(pose.rotation, { y: sign * 3.564, z: -sign * 0.104, duration: 0.276 }, t + 0.279);
      const withdraw = s.p(0.791 * sign, -0.253, 0.031);
      s.tl.to(arm.carrier.position, { x: withdraw.x, y: withdraw.y, z: withdraw.z, duration: 0.251, ease: 'sine.inOut' }, t + 0.274);
    }
    sfx(s, 0, 'mythic_charge', 0.25, 1.5);
    sfx(s, 0.235, 'mythic_laser', 0.3, 1.25);
    const g = rig(s, s.p(0, 1.142, -0.452));
    const star = prop(
      s,
      shapeGeo(starShape(0.55, 0.21, 8), 0.04, 0.01),
      solidMat(s, '#F2C14E', { metal: 0.9, rough: 0.2, emissive: '#FBC02D', emissiveIntensity: 0.6 }),
      undefined,
      g,
    );
        star.rotation.y = s.ctx.sm.rig.calm ? 1.178 : 6;
    const bevel = parts(s, star);
    bevel.part(shapeGeo(starShape(0.411, 0.139, 8), 0.023), '*#FFEFA3', [0, 0, 0.05]);
    bevel.part(new THREE.OctahedronGeometry(0.127), '+#FFF0A3', [0, 0, 0.064]);
    popIn(s, g, 0.2, 0.22, 1, 'back.out(1.8)');
    s.tl.to(star.rotation, { y: 0, duration: 0.38, ease: 'power3.out' }, 0.2);
    s.at(0.56, () => {
      glint(s, s.p(0, 1.55, -0.35), { color: '#FFF4C0', size: 0.4 });
      s.fx.light(s.p(0, 1.1, -0.2), { color: '#FBC02D', intensity: 10, duration: 0.4 });
    });
    s.drop(g, 0.85, 0.2);

    s.at(0.3, () => {
      s.fx.burst({
        count: 40,
        at: s.p(0, 0, -0.12),
        spread: [0.62, 0.9, 0.04],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [1.5, 3] },
        life: [0.3, 0.6],
        size: [0.02, 0.035],
        color: ['#FFD45C', '#FFF4C0', '#FF9A3C'],
        gravity: -1,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: [2.2, 3.2],
      });
      embers(s, s.p(0, -0.6, -0.1), { color: ['#FFD45C', '#FF9A3C'], count: 16, spread: 0.6 });
    });
  },

  // Professor X — two fingers to the temple: psychic rings ripple out from his mind, Cerebro's dome lattice lights up
  // behind him and mutant signatures ping across it, their signals racing back to him.
  'professor-x': (s) => {
    const H = s.p(0, 0.38, -0.1);
    for (let i = 0; i < 3; i++) s.at(i * 0.09, () => s.fx.shockwave(H, { color: '#8FC1FF', radius: 1.5 + i * 0.25, duration: 0.5, thickness: 0.05, intensity: 2.2, facing: 'camera' }));
    s.at(0, () => s.fx.shock(H, { strength: 0.012, duration: 0.45, radius: 0.5 }));
    sfx(s, 0, 'rarity_epic', 0.25, 1.4);

    // The ear pieces slide in from opposite sides. The brow follows
    // each of the five returning signals.
    const receiver = miniature(s, s.p(0, 1.212, -0.061));
    receiver.part(new THREE.SphereGeometry(0.362, 30, 12, 0, TAU, 0, Math.PI * 0.55),
      '*#91ABC6', [0, 0, 0]).scale.y = 0.92;
    receiver.ring('*#3E5273', [0, -0.051, 0], 0.356, 0.034).rotation.x = Math.PI / 2;
    const lens = receiver.ball('#18243A', [0, 0.01, 0.309], [0.289, 0.096, 0.119]);
    const pilot = receiver.ball('+#71BFFF', [0, 0.023, 0.439], [0.119, 0.018, 0.013]);
    for (const side of [-1, 1]) {
      const cup = new THREE.Group();
      receiver.pivot.add(cup);
      cup.position.set(side * 0.617, 0.175, 0);
      receiver.rod('*#AFBBC9', [0, -0.038, 0], [0.098 * side, -0.038, 0], 0.154, 0.122, cup);
      receiver.box('#30445C', [0.061 * side, -0.121, 0.079], [0.089, 0.169, 0.092], cup);
      receiver.box('+#6CC8F9', [0.061 * side, -0.121, 0.129], [0.045, 0.075, 0.01], cup);
      receiver.box('*#F7D470', [0, 0.013, 0.463], [0.041, 0.19, 0.017]).rotation.z = side * 0.732;
      receiver.rod('*#465B78', [0.18 * side, 0.237, 0.14], [0.248 * side, 0.352, 0.146], 0.027, 0.011);
      s.tl.to(cup.position, { x: side * 0.326, y: 0, duration: 0.177, ease: 'power2.in' }, 0.009);
    }
    receiver.pivot.rotation.set(0.24, -0.68, 0.03);
    receiver.show(0, 0.847, 0.165);
    s.tl.to(receiver.pivot.rotation, { y: 0.006, x: -0.113, duration: 0.319, ease: 'back.out(1.618)' }, 0.072);
    const rng = s.rng;
    const dome: Draw = (c, w, h) => {
      const cx = w / 2;
      const by = h * 0.96;
      const R = w * 0.46;
      c.strokeStyle = 'rgba(110,170,255,0.55)';
      c.lineWidth = 2;
      for (let k = -6; k <= 6; k++) {
        c.beginPath();
        c.ellipse(cx, by, Math.max(0.5, Math.abs(Math.sin(((k / 6) * Math.PI) / 2)) * R), R, 0, Math.PI, TAU);
        c.stroke();
      }
      for (let j = 1; j <= 5; j++) {
        const th = (j / 6) * (Math.PI / 2);
        const rx = R * Math.cos(th);
        c.beginPath();
        c.ellipse(cx, by - R * Math.sin(th), rx, rx * 0.12, 0, 0, TAU);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(cx - R, by);
      c.lineTo(cx + R, by);
      c.stroke();
      for (let i = 0; i < 30; i++) {
        const th = 0.1 + rng() * 1.2;
        const ph = (rng() - 0.5) * 2.8;
        const x = cx + R * Math.cos(th) * Math.sin(ph);
        const y = by - R * Math.sin(th);
        const col = rng() < 0.75 ? '#FF4A4A' : '#FBC02D';
        glow(c, col, 8, () => {
          c.fillStyle = col;
          c.beginPath();
          c.arc(x, y, 3.2, 0, TAU);
          c.fill();
        });
      }
    };
    const dm = sprite(s, { draw: dome, w: 3.0, aspect: 0.62, px: 512, at: s.p(0, 0.1, -0.7), blend: 'add', opacity: 0 });
    s.tl.to(dm.mat, { opacity: 0.85, duration: 0.2, ease: 'power1.out' }, 0.16);
    s.tl.fromTo(dm.obj.scale, { x: 0.9, y: 0.9, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, 0.16);
    s.drop(dm.obj, 0.82, 0.2);
    const pings: readonly P2[] = [
      [-1.2, -0.2],
      [-0.95, 0.3],
      [1.05, -0.4],
      [1.25, 0.1],
      [0.8, 0.45],
    ];
    pings.forEach(([x, y], i) => {
      const p = s.p(x, y, -0.68);
      s.tl.to(pilot.position, { x: x * 0.115, duration: 0.049, ease: 'sine.inOut' }, 0.398 + i * 0.041);
      s.tl.to(lens.scale, { y: 0.072, duration: 0.021, repeat: 1, yoyo: true }, 0.402 + i * 0.041);
      const d = H.clone().sub(p);
      const dist = d.length();
      d.normalize();
      s.at(0.42 + i * 0.04, () => {
        glint(s, p, { color: i % 2 ? '#FBC02D' : '#FF4A4A', size: 0.2 });
        s.fx.burst({ count: 3, at: p, velocity: { dir: d, cone: 0.05, speed: dist / 0.3 }, life: 0.3, size: 0.02, color: '#9CC8FF', gravity: 0, drag: 0, shape: 'dot', delay: [0, 0.08], intensity: 2.6 });
      });
    });
    sfx(s, 0.42, 'synergy_link', 0.3, 1.3);
  },

  // Silver Surfer compresses into the turn, then rides the rail up the far side.
  'silver-surfer': (s) => {
    const m = miniature(s, s.center);
    const surf = new THREE.Group();
    m.pivot.add(surf);
    const silver = '*#C2D3E3', dark = '*#8296AF', white = '*#EDF5FF';
    // Bend the rails and the stringer with the rocker. A steeper nose
    // lifts the bow clear of the spray on the way out of the turn.
    const edge: [number, number][] = [];
    const rocker = (x: number) => 0.177 * x * x + 0.155 * x ** 3;
    for (let i = 0; i < 50; i++) {
      const t = TAU * i / 50;
      edge.push([0.646 * Math.cos(t), 0.188 * Math.sin(t) * (1 - 0.246 * Math.cos(t))]);
    }
    const deck = shapeGeo(edge, 0.033, 0.012);
    deck.rotateX(-Math.PI / 2);
    const pos = deck.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + rocker(pos.getX(i)));
    deck.computeVertexNormals();
    m.part(deck, silver, [0, 0, 0], surf);
    for (const j of [-1, 0, 1]) {
      const path = new THREE.CatmullRomCurve3(Array.from({ length: 19 }, (_, i) => {
        const a = i / 18 * Math.PI, x = 0.641 * Math.cos(a);
        return new THREE.Vector3(x, rocker(x) + 0.021, 0.168 * Math.sin(a) * (1 - 0.238 * Math.cos(a)) * j);
      }));
      m.part(new THREE.TubeGeometry(path, 26, j ? 0.011 : 0.009, 5), j ? '+#9DDFFF' : '*#495E7E', [0, 0, 0], surf);
    }
    const chest = new THREE.Group();
    surf.add(chest);
    m.ball(dark, [0, 0, 0], [0.105, 0.081, 0.069], chest);
    m.rod(silver, [0, 0.031, 0], [0, 0.233, 0], 0.067, 0.123, chest);
    m.ball(white, [0, 0.214, 0.012], [0.145, 0.088, 0.066], chest);
    m.rod(silver, [0, 0.251, 0], [0.011, 0.323, 0], 0.062, 0.042, chest);
    const head = new THREE.Group();
    head.position.set(0.026, 0.362, 0.029);
    chest.add(head);
    m.ball(silver, [0, 0, 0], [0.076, 0.098, 0.081], head);
    m.ball(white, [0, -0.035, 0.021], [0.061, 0.066, 0.063], head);
    for (const d of [-1, 1]) {
      m.rod('*#455978', [d * 0.009, 0, 0.084], [d * 0.059, 0.021, 0.06], 0.011, 0.008, head);
      m.ball('+#DBFCFF', [0.027 * d, 0.004, 0.079], [0.017, 0.005, 0.007], head);
    }
    const axis = new THREE.Vector3(0, 1, 0);
    const link = (a: THREE.Vector3, b: THREE.Vector3, r: number, col: string) => {
      const bone = m.rod(col, [0, -0.5, 0], [0, 0.5, 0], r, r * 0.709, surf);
      const dir = new THREE.Vector3();
      return () => {
        bone.position.lerpVectors(a, b, 0.5);
        bone.scale.y = dir.subVectors(b, a).length();
        bone.quaternion.setFromUnitVectors(axis, dir.normalize());
      };
    };
    const limbs = [-1, 1].map(d => {
      const x = d * 0.245;
      const foot = m.ball(silver, [x, 0.051 + rocker(x), 0.011], [0.051, 0.036, 0.093], surf);
      foot.rotation.y = 0.431 + 0.225 * d;
      const ankle = new THREE.Vector3(x, foot.position.y + 0.011, -0.037);
      const knee = m.ball(white, [0, 0, 0], [0.05, 0.042, 0.05], surf).position;
      const hip = new THREE.Vector3();
      const shoulder = m.ball(silver, [0, 0, 0], [0.064, 0.063, 0.064], surf).position;
      const elbow = m.ball(dark, [0, 0, 0], [0.036, 0.037, 0.038], surf).position;
      const palm = m.ball(white, [0, 0, 0], [0.071, 0.024, 0.041], surf).position;
      const bones = [link(hip, knee, 0.067, silver), link(knee, ankle, 0.051, dark),
        link(shoulder, elbow, 0.047, dark), link(elbow, palm, 0.038, silver)];
      const line = new THREE.Vector3(), side = new THREE.Vector3();
      return (k: number) => {
        hip.set(0.067 * d, 0, 0).applyMatrix4(chest.matrix);
        shoulder.set(0.124 * d, 0.214, 0).applyMatrix4(chest.matrix);
        // Keep the two leg lengths constant through the compression.
        const h = Math.sqrt(Math.max(0, 0.231 ** 2 - 0.25 * hip.distanceToSquared(ankle)));
        line.subVectors(ankle, hip).normalize();
        side.set(d < 0 ? 0.661 : 0.581, 0, 0.914).addScaledVector(line, -line.dot(side)).normalize();
        knee.lerpVectors(hip, ankle, 0.5).addScaledVector(side, h);
        elbow.copy(shoulder).add(new THREE.Vector3(d * 0.176, -0.063 + d * k * 0.064, d * 0.064));
        palm.copy(elbow).add(new THREE.Vector3(d * 0.151, 0.017 + k * 0.116, d * 0.067));
        bones.forEach(f => f());
      };
    });
    const tail = new THREE.Group();
    tail.position.set(-0.578, 0.045, 0);
    surf.add(tail);
    const w = s.fit(1.34, 0.975);
    const path = new THREE.CatmullRomCurve3([[-s.fit(1.611, 1.315), 0.45, 0.323], [-1.03, -0.547, 0.522], [-0.19, -0.961, 0.619],
      [0.677, -0.803, 0.568], [s.fit(0.981, 1.071), -0.194, 0.114], [s.fit(0.91, 1.038), s.fit(0.353, 0.728), 0.078]].map(([x, y, z]) => new THREE.Vector3(x! * w, y, z)));
    const phase = { k: 0 };
    const carve = () => {
      const u = phase.k, k = Math.sin(Math.PI * u);
      path.getPointAt(u, surf.position);
      surf.rotation.set(0.052 + k * 0.46, 0.261 - 0.879 * u, -0.658 + 0.771 * u + 0.459 * Math.sin(2.67 * u), 'ZXY');
      surf.scale.setScalar(s.fit(1.117, 0.818) * (1 - 0.236 * u));
      chest.position.set(-0.037 - 0.076 * k, 0.426 - 0.176 * k, 0.006);
      chest.rotation.set(0.132 + 0.383 * k, 0.395 - 0.722 * u, -0.117 - k * 0.521);
      head.rotation.set(0.024, 0.897 - u * 0.61, 0.217 + k * 0.347);
      chest.updateMatrix();
      limbs.forEach(f => f(k));
    };
    carve();
    m.show(0, 0.877, 0.114);
    s.tl.to(phase, { k: 1, ease: 'power1.inOut', duration: 0.854, onUpdate: carve }, 0);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.021, () => {
      stop = s.fx.trail(tail, { color: '#A6F5FF', width: 0.123, length: 17, intensity: 1.71 });
    });
    s.at(0.813, () => stop?.(0.174));
    for (let i = 0; i < 13; i++) s.at(0.108 + 0.046 * i, () => {
      burst(s, { count: 6, at: tail.getWorldPosition(new THREE.Vector3()), spread: 0.087,
        velocity: { dir: [-0.54, 0.889, 0], cone: 0.796, speed: [0.54, 1.92] }, gravity: 3.42, drag: 0.45,
        life: [0.212, 0.483], size: [0.019, 0.058], color: ['#78DDFF', '#84B8FF', '#B4FFF0'], shape: i % 2 ? 'dot' : 'star', intensity: [1.73, 2.4] });
    });
    s.at(0.742, () => glint(s, surf.localToWorld(new THREE.Vector3(0.623, 0.086, 0)), { color: '#EDF7FF', size: 0.511 }));
    sfx(s, 0, 'card_whoosh', 0.35, 0.8);
    sfx(s, 0.718, 'mythic_star', 0.3, 1.3);
  },

  // Zatanna — stage magic spoken backwards: a top hat appears on the pedestal, her wand taps it twice, "!RAEPPA" and
  // a flurry of white dove feathers and stars bursts out of it.
  zatanna: (s) => {
    const F = floorAt(s, -0.93, 0.3, 0);
    const g = upright(s, F);
    g.scale.setScalar(1.48);
    const black = solidMat(s, '#171225', { metal: 0.34, rough: 0.27, emissive: '#453376', emissiveIntensity: 0.24 });
    const white = solidMat(s, '#F5F5F5', { metal: 0, rough: 0.4 });
    const hat = s.fx.add(new THREE.Group(), g);
    const brim = prop(s, new THREE.RingGeometry(0.102, 0.18, 40), black, [0, 0.24, 0], hat);
    brim.rotation.x = -Math.PI / 2;
    const piping = prop(s, new THREE.TorusGeometry(0.18, 0.005, 6, 40), white, [0, 0.24, 0], hat);
    piping.rotation.x = Math.PI / 2;
    prop(s, new THREE.CylinderGeometry(0.114, 0.105, 0.24, 32, 1, true), black, [0, 0.12, 0], hat);
    prop(s, new THREE.CylinderGeometry(0.115, 0.114, 0.039, 32, 1, true), white, [0, 0.197, 0], hat);
    const lining = solidMat(s, '#211A40', { metal: 0.1, rough: 0.46, emissive: '#885EFF', emissiveIntensity: 1.2 });
    prop(s, new THREE.CylinderGeometry(0.108, 0.1, 0.021, 32), lining, [0, 0.21, 0], hat);
    popIn(s, hat, 0, 0.16);

    const wg = s.fx.add(new THREE.Group(), g);
    wg.position.set(0.12, 0.62, 0.05);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.37, 10), black, [0, -0.185, 0], wg);
    prop(s, new THREE.CylinderGeometry(0.015, 0.015, 0.055, 10), white, [0, -0.345, 0], wg);
    prop(s, new THREE.CylinderGeometry(0.015, 0.015, 0.036, 10), white, [0, -0.015, 0], wg);
    wg.rotation.z = 0.25;
    popIn(s, wg, 0.04, 0.12);
    for (const t of [0.12, 0.24]) {
      s.tl.to(wg.rotation, { z: -0.245, duration: 0.05, yoyo: true, repeat: 1, ease: 'power2.in' }, t);
      s.at(t + 0.05, () => glint(s, g.localToWorld(new THREE.Vector3(0.03, 0.26, 0.05)), { color: '#FFFFFF', size: 0.18 }));
    }
    sfx(s, 0.17, 'ui_click', 0.35, 1.4);

    const hatTop = g.localToWorld(new THREE.Vector3(0, 0.26, 0));
    s.tl.to(hat.position, { y: 0.05, duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.36);
    s.at(0.38, () => {
      flakes(s, hatTop, { shape: 'feather', color: ['#FFFFFF', '#E8ECF5'], count: 22, speed: [1.2, 2.4], gravity: 0.4, cone: 0.6, spread: 0.08, size: [0.05, 0.09] });
      motes(s, hatTop, { color: ['#FFFFFF', '#9FA8FF'], count: 16, spread: 0.2, shape: 'star', speed: [0.4, 1.2] });
      sparks(s, hatTop, { count: 10, color: ['#FFFFFF', '#C5CAE9'], speed: [1.5, 3], cone: 0.7 });
    });
    sfx(s, 0.38, 'mythic_wings', 0.35, 1.4);
    // Launch from inside the crown, climb clear of the face, bank across
    // the top edge. The wrist follows the upstroke a little after the elbow.
    const dove = miniature(s, hatTop);
    dove.ball('#EEF4FF', [0, 0, 0], [0.163, 0.096, 0.089]).rotation.z = 0.293;
    const head = new THREE.Group();
    head.position.set(0.114, 0.086, 0);
    dove.pivot.add(head);
    dove.ball('#FFF5EB', [0, 0, 0], [0.081, 0.078, 0.075], head);
    dove.rod('#FEC178', [0.053, 0, 0], [0.15, -0.012, 0], 0.032, 0.003, head);
    const wings = [-1, 1].map(side => {
      dove.ball('#171323', [0.031, 0.01, 0.067 * side], [0.015, 0.015, 0.009], head);
      const elbow = new THREE.Group(), wrist = new THREE.Group();
      dove.pivot.add(elbow);
      elbow.position.set(-0.02, 0.036, side * 0.058);
      elbow.add(wrist);
      wrist.position.set(0.029, 0.01, side * 0.151);
      dove.ball('#BDD0EB', [-0.037, 0, side * 0.087], [0.129, 0.026, 0.133], elbow);
      for (let k = 0; k < 7; k++) {
        const a = -0.27 + k * 0.208;
        const f = dove.ball(k % 2 ? '#FAFBFF' : '#E5E9F9', [-0.018 - 0.122 * Math.sin(a), 0.003 * k, side * 0.121 * Math.cos(a)],
          [0.039, 0.015, 0.18 - k * 0.006], wrist);
        f.rotation.y = -side * a;
      }
      return { side, elbow, wrist };
    });
    for (let k = -2; k <= 2; k++) {
      const feather = dove.ball(k % 2 ? '#D8E1F7' : '#FFFFFF', [-0.188, -0.052, k * 0.029], [0.107, 0.011, 0.031]);
      feather.rotation.set(0, k * 0.145, 0.178);
    }
    const flight = { u: 0 };
    const finish = s.p(s.fit(1.252, 0.914), 0.566, 0.12);
    const flap = () => {
      const u = flight.u;
      const t = THREE.MathUtils.smoothstep(u, 0.171, 1);
      const phase = u * TAU * (s.ctx.sm.rig.calm ? 1.362 : 3.286);
      dove.carrier.position.lerpVectors(hatTop, finish, t);
      dove.carrier.position.addScaledVector(s.up, 4.197 * u * (1 - u) + 0.046 * Math.sin(phase));
      dove.pivot.rotation.set(-0.446 - 0.414 * Math.sin(u * 3.98), 0.48 - t * 0.83, 0.846 - u * 1.206);
      head.rotation.z = -0.541 * dove.pivot.rotation.z;
      for (const { side, elbow, wrist } of wings) {
        elbow.rotation.x = -side * (0.25 + 0.883 * Math.sin(phase));
        wrist.rotation.x = -side * (0.469 * Math.sin(phase - 1.05) - 0.117);
        wrist.rotation.y = -side * 0.418 * (1 - Math.cos(phase));
      }
    };
    dove.show(0.351, 0.938, 0.147);
    s.tl.to(flight, { u: 1, duration: 0.673, ease: 'none', onUpdate: flap }, 0.36);
    word(s, '!RAEPPA', { t: 0.34, at: s.p(0.387, -1.063, 0.2), w: 1.2, font: 'serif', italic: true, fill: '#F5F5F5', stroke: '#1A237E', hold: 0.45 });
    s.drop(g, 0.85, 0.2);
  },
};

export default SET;
