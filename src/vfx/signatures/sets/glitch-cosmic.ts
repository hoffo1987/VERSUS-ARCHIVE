import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Rng,
  type Sig,
  type SignatureSet,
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

/** Jagged tapering spike from (x0, y0) along angle `a` (canvas px). */
function spike(c: CanvasRenderingContext2D, x0: number, y0: number, a: number, len: number, bw: number, jag: number, fill: string): void {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const L: [number, number][] = [];
  const R: [number, number][] = [];
  for (let k = 0; k <= 5; k++) {
    const u = k / 5;
    const half = (bw + (k % 2 ? jag : 0)) * (1 - u);
    const px = x0 + ca * len * u;
    const py = y0 + sa * len * u;
    L.push([px - sa * half, py + ca * half]);
    R.push([px + sa * half, py - ca * half]);
  }
  poly(c, [...L, ...R.reverse()], { fill });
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
    const brass = solidMat(s, '#CDA85C', { metal: 0.95, rough: 0.22 });
    const starts: readonly (readonly [number, number, number])[] = [
      [-3.0, 0.9, 0.8],
      [3.1, -0.1, 0.6],
      [-2.4, -1.25, 1.0],
    ];
    starts.forEach(([x, y, z], i) => {
      const a = s.p(x, y, z);
      const dir = a.clone().sub(C).normalize();
      const hit = C.clone().addScaledVector(dir, 0.8);
      const b = prop(s, new THREE.CylinderGeometry(0.016, 0.016, 0.075, 10), brass);
      b.quaternion.setFromUnitVectors(Y, dir);
      const t0 = 0.01 + i * 0.045;
      fly(s, b, { from: a, to: hit, t: t0, dur: 0.1, ease: 'none' });
      fly(s, b, {
        from: hit,
        to: a,
        t: t0 + 0.1,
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
      s.drop(b, 0.42, 0.04);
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
    emblem(s, arrows, { t: 0.08, w: 2.7, px: 512, where: 'behind', blend: 'add', hold: 0.3, spin: -0.9, drift: 1.18, opacity: 0.85 });

    // the black wings
    const wings: Draw = (c, w, h) => {
      for (const side of [-1, 1]) {
        const x0 = w / 2 + side * 20;
        const y0 = h * 0.86;
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI / 2 + side * (0.3 + i * 0.22);
          glow(c, '#C2202E', 18, () => spike(c, x0, y0, a, h * (0.8 - i * 0.07), 15 - i, 6, '#08080A'));
        }
      }
    };
    const W = 3.0;
    const wg = sprite(s, { draw: wings, w: W, aspect: 0.6, px: 512, at: s.p(0, -0.45, -0.5), blend: 'alpha', opacity: 0 });
    wg.mesh.position.y = 0.36 * W * 0.6;
    wg.obj.scale.set(0.6, 0.02, 1);
    s.tl.set(wg.mat, { opacity: 0.95 }, 0.36);
    s.tl.to(wg.obj.scale, { x: 1, y: 1, duration: 0.14, ease: 'expo.out' }, 0.36);
    s.tl.to(wg.obj.scale, { x: 1.06, y: 0.94, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.52);
    s.drop(wg.obj, 0.8, 0.2);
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
    const hand: Draw = (c, w, h) => {
      c.fillStyle = '#C68A5C';
      c.strokeStyle = '#1E1E24';
      c.lineWidth = 5;
      const cap = (x: number, y: number, wd: number, ht: number, rot = 0) => {
        c.save();
        c.translate(x, y);
        c.rotate(rot);
        rrect(c, -wd / 2, -ht / 2, wd, ht, wd / 2);
        c.fill();
        c.stroke();
        c.restore();
      };
      cap(w * 0.27, h * 0.3, w * 0.17, h * 0.34);
      cap(w * 0.45, h * 0.24, w * 0.17, h * 0.4);
      cap(w * 0.63, h * 0.27, w * 0.17, h * 0.36);
      cap(w * 0.79, h * 0.35, w * 0.15, h * 0.27);
      cap(w * 0.86, h * 0.66, w * 0.17, h * 0.3, -0.7);
      rrect(c, w * 0.16, h * 0.42, w * 0.66, h * 0.5, 22);
      c.fill();
      c.stroke();
    };
    const tex = canvasTex(s, hand, 128, 1.4);
    const g = rig(s, s.p(0, 1.18, 0.12));
    const L = plate(s, g, tex, 0.42, 1.4, 'alpha').mesh;
    const R = plate(s, g, tex, 0.42, 1.4, 'alpha').mesh;
    R.scale.x = -1;
    L.position.x = -0.66;
    R.position.x = 0.66;
    L.rotation.z = -0.22;
    R.rotation.z = 0.22;
    const swing = (t: number, out: number, inDur: number) => {
      s.tl.to(L.position, { x: -0.19, duration: inDur, ease: 'power3.in' }, t);
      s.tl.to(R.position, { x: 0.19, duration: inDur, ease: 'power3.in' }, t);
      s.tl.to(L.position, { x: -out, duration: 0.1, ease: 'power2.out' }, t + inDur + 0.03);
      s.tl.to(R.position, { x: out, duration: 0.1, ease: 'power2.out' }, t + inDur + 0.03);
    };
    swing(0, 0.42, 0.11);
    swing(0.25, 0.56, 0.09);
    s.drop(g, 0.5, 0.15);

    // the pebbles that trade places on every clap
    const stone = solidMat(s, '#CFC7B8', { metal: 0.05, rough: 0.7, emissive: '#F2A900', emissiveIntensity: 0.25 });
    const p1 = prop(s, new THREE.DodecahedronGeometry(0.12), stone, s.p(-0.95, -0.58, 0.2));
    const p2 = prop(s, new THREE.DodecahedronGeometry(0.11), stone, s.p(0.95, 0.3, 0.15));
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
    const eye = s.p(0.1, 0.3, 0.12);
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
    king.scale.setScalar(1.8);
    prop(s, new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 28), ebony, undefined, king);
    prop(s, new THREE.BoxGeometry(0.016, 0.07, 0.016), ebony, [0, 0.3, 0], king);
    prop(s, new THREE.BoxGeometry(0.05, 0.016, 0.016), ebony, [0, 0.31, 0], king);
    prop(s, new THREE.TorusGeometry(0.05, 0.005, 8, 32), glowMat(s, '#FF2A3D', { intensity: 2.6 }).material, [0, 0.188, 0], king).rotation.x = Math.PI / 2;
    const F = floorAt(s, 0.7, 0.3, 0.002);
    fly(s, king, {
      from: F.clone().setY(F.y + 0.75),
      to: F,
      t: 0.22,
      dur: 0.16,
      ease: 'power2.in',
      spin: [0, 9, 0],
      onArrive: () => {
        s.fx.sfx('card_place', { volume: 0.35, rate: 1.7 });
        sparks(s, F, { count: 8, color: ['#FF4A5A', '#FFFFFF'], speed: [1, 2.5] });
        s.fx.shockwave(F.clone().setY(F.y + 0.01), { color: '#E3132B', radius: 0.45, duration: 0.35, thickness: 0.1, facing: 'y', intensity: 2.4 });
        glint(s, F.clone().setY(F.y + 0.58), { color: '#FFB3BC', size: 0.28 });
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
    sfx(s, 0.5, 'vfx_stealth', 0.3, 1.3);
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
    const land = new THREE.Vector3(1.2, -0.85, 0.35);
    fly(s, cube, {
      from: [-1.95, 0.85, 0.1],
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
      spin: [7, 5, 0],
      onArrive: () => {
        s.fx.sfx('card_place', { volume: 0.35, rate: 1.3 });
        sparks(s, g.localToWorld(land.clone()), { count: 8, color: ['#FFB21C', '#FFFFFF'], speed: [1, 2.5] });
      },
    });
    s.tl.to(cube.position, { y: land.y + 0.07, duration: 0.07, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.51);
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
    const orange = solidMat(s, '#FF5A1F', { metal: 0.05, rough: 0.55 });
    prop(s, new THREE.BoxGeometry(0.24, 0.025, 0.24), solidMat(s, '#C8401A', { metal: 0.05, rough: 0.6 }), [0, 0.0125, 0], cone);
    prop(s, new THREE.ConeGeometry(0.1, 0.3, 24), orange, [0, 0.175, 0], cone);
    prop(s, new THREE.CylinderGeometry(0.0463, 0.063, 0.05, 24, 1, true), solidMat(s, '#F2F2F2', { metal: 0, rough: 0.4 }), [0, 0.17, 0], cone);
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
    s.tl.to(cone.position, { y: 1.1, duration: 0.4, ease: 'power2.out' }, 0.42);
    s.tl.to(cone.rotation, { x: 7, duration: 0.4, ease: 'power1.out' }, 0.42);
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
    const kdur = 0.28;
    knife.rotation.z = Math.PI + 0.2 - 30 * kdur;
    fly(s, knife, {
      from: [0, 0.3, 0],
      to: [0.24, 0.1, 0.1],
      t: 0.44,
      dur: kdur,
      arc: 0.35,
      spin: [0, 0, 30],
      onArrive: () => {
        const tip = g.localToWorld(new THREE.Vector3(0.24, 0.01, 0.1));
        sparks(s, tip, { count: 10, color: ['#FFE6A0', '#FFFFFF'] });
        glint(s, g.localToWorld(new THREE.Vector3(0.24, 0.12, 0.1)), { color: '#FFFFFF', size: 0.24 });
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
    const A = 0.3;
    const g = upright(s, floorAt(s, 0.9, 0.3));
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
    const pix = ['#5FA83A', '#7A5232', '#5B3A1E', '#6DBB45'];
    [0.12, 0.22, 0.32].forEach((t, i) => {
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
    s.tl.to(cube.position, { y: 0.13, duration: 0.14, ease: 'power2.out' }, 0.42);
    s.tl.to(cube.position, { y: 0.18, duration: 0.14, yoyo: true, repeat: 2, ease: 'sine.inOut' }, 0.56);
    s.tl.to(cube.rotation, { y: '+=5', duration: 0.5, ease: 'none' }, 0.42);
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

    // the multiverse, sprouting and pruned
    const rng = s.rng;
    const branches: Draw = (c, w, h) => {
      const seg = (x: number, y: number, a: number, len: number, depth: number) => {
        const x2 = x + Math.cos(a) * len;
        const y2 = y + Math.sin(a) * len;
        c.strokeStyle = depth % 2 ? '#7FF5E3' : '#E6FFF9';
        c.lineWidth = 2 + depth * 1.6;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x2, y2);
        c.stroke();
        if (depth > 0) {
          seg(x2, y2, a - 0.55 - rng() * 0.25, len * 0.74, depth - 1);
          seg(x2, y2, a + 0.55 + rng() * 0.25, len * 0.74, depth - 1);
        }
      };
      glow(c, '#26E0C8', 10, () => seg(w / 2, h * 0.98, -Math.PI / 2, h * 0.28, 5));
    };
    const BW = 2.4;
    const br = sprite(s, { draw: branches, w: BW, aspect: 0.8, px: 512, at: s.p(0, -0.72, -0.3), blend: 'add', opacity: 0 });
    br.mesh.position.y = 0.48 * BW * 0.8;
    br.obj.scale.set(1, 0.02, 1);
    s.tl.set(br.mat, { opacity: 1 }, 0.44);
    s.tl.to(br.obj.scale, { y: 1, duration: 0.2, ease: 'power2.out' }, 0.44);
    s.tl.to(br.obj.scale, { x: 0.03, duration: 0.14, ease: 'power3.in' }, 0.7);
    s.drop(br.obj, 0.84, 0.1);
  },

  // Loki — the god of mischief: two illusory doubles of the slab slide out to either side and shatter into green-gold
  // glass, while his golden horns rise from behind the card.
  loki: (s) => {
    const slab = s.ctx.slab;
    for (const side of [-1, 1]) {
      const gh = s.fx.ghost(slab, { color: '#7CFF8A', opacity: 0.55, intensity: 1.4, portrait: 0.7, duration: 0.62 });
      const to = gh.object.position.clone().addScaledVector(s.right, side * 1.15).addScaledVector(s.toCam, -0.2);
      s.tl.to(gh.object.position, { x: to.x, y: to.y, z: to.z, duration: 0.2, ease: 'power3.out' }, 0);
      s.tl.to(gh.opacity, { value: 0, duration: 0.08, ease: 'power1.in' }, 0.4);
      s.at(0.4, () => {
        shards(s, to, { color: ['#7CFF8A', '#FBC02D', '#E8FFE8'], count: 16, speed: [1, 2.6] });
        s.fx.burst({ count: 18, at: to, spread: [0.45, 0.75, 0.05], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.8] }, life: [0.3, 0.6], size: [0.015, 0.03], color: ['#7CFF8A', '#FBC02D'], shape: 'dot', intensity: [2, 3] });
      });
    }
    sfx(s, 0.4, 'mythic_glass', 0.25, 1.5);

    // the horned crown
    const g = rig(s, s.p(0, 0.3, -0.15));
    const hornLine: P2[] = [
      [0, 0],
      [0.05, 0.12],
      [0.12, 0.24],
      [0.17, 0.38],
      [0.18, 0.52],
      [0.14, 0.64],
    ];
    const goldM = solidMat(s, '#E8B53A', { metal: 0.95, rough: 0.18, emissive: '#7A5200', emissiveIntensity: 0.6 });
    for (const side of [-1, 1]) {
      const pts = hornLine.map(([x, y]) => [x * side, y] as const);
      prop(s, shapeGeo(band(pts, taper(pts.length, 0.075, 0.006)), 0.04, 0.006), goldM, [side * 0.25, 0.2, 0], g);
    }
    g.visible = false;
    const top = s.p(0, 0.62, -0.15);
    s.tl.set(g, { visible: true }, 0.3);
    s.tl.to(g.position, { x: top.x, y: top.y, z: top.z, duration: 0.24, ease: 'back.out(1.6)' }, 0.3);
    s.at(0.54, () => {
      for (const side of [-1, 1]) glint(s, s.p(side * 0.4, 1.12, -0.1), { color: '#FFE9A8', size: 0.26 });
      s.fx.light(s.p(0, 0.9, 0.1), { color: '#FBC02D', intensity: 8, duration: 0.4 });
      motes(s, s.p(0, 0.9, 0), { color: ['#7CFF8A', '#FBC02D'], count: 16, spread: 0.5 });
    });
    sfx(s, 0.3, 'rarity_rare', 0.35, 0.75);
    s.drop(g, 0.92, 0.2);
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
    const P = s.p(-1.1, 0.6, -0.25);
    const pg = s.fx.add(new THREE.Group());
    pg.position.copy(P);
    const planetMat = solidMat(s, '#3F8F5F', { metal: 0.1, rough: 0.7, emissive: '#0E2A1A', emissiveIntensity: 1 });
    prop(s, new THREE.SphereGeometry(0.16, 32, 20), planetMat, undefined, pg);
    prop(s, new THREE.SphereGeometry(0.185, 24, 16), glowMat(s, '#A8E6FF', { fresnel: true, intensity: 1.6, opacity: 0.8 }).material, undefined, pg);
    popIn(s, pg, 0, 0.18);
    s.tl.to(pg.rotation, { y: 2, duration: 0.5, ease: 'none' }, 0);
    const F = s.p(0.72, 0.72, -0.15);
    s.at(0.2, () => glint(s, F, { color: '#E28CFF', size: 0.22 }));
    s.at(0.3, () => {
      s.fx.beam(F, P, { color: '#E28CFF', width: 0.018, duration: 0.16, attack: 0.02, intensity: 6 });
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
    s.drop(pg, 0.5, 0.03);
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
    const M0 = s.p(0.55, 0.6, -0.9);
    const M1 = s.p(0.55, 1.05, -0.9);
    const mn = sprite(s, { draw: moon, w: 1.5, px: 512, at: M0, blend: 'alpha', opacity: 0 });
    s.tl.to(mn.mat, { opacity: 0.95, duration: 0.2, ease: 'power1.out' }, 0);
    s.tl.to(mn.obj.position, { x: M1.x, y: M1.y, z: M1.z, duration: 0.45, ease: 'power2.out' }, 0);
    s.tl.to(mn.mesh.rotation, { z: -0.8, duration: 0.9, ease: 'none' }, 0);
    s.drop(mn.obj, 0.88, 0.25);

    // Tengai Shinsei
    const impact = floorAt(s, -0.5, -0.95, 0.05);
    const start = impact.clone().addScaledVector(s.right, -2.3).addScaledVector(s.toCam, -0.6);
    start.y += 3.3;
    const met = prop(s, rock(0.3, 1, s.rng), solidMat(s, '#3A2D27', { metal: 0.1, rough: 0.95, emissive: '#FF4A1C', emissiveIntensity: 0.35 }));
    fly(s, met, { from: start, to: impact, t: 0.12, dur: 0.38, ease: 'power2.in', spin: [3, 4, 2], trail: { color: '#FF6A2B', width: 0.2, length: 16, intensity: 2 } });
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
      s.fx.light(impact.clone().setY(impact.y + 0.4), { color: '#FF6A2B', intensity: 22, duration: 0.5 });
    });
    sfx(s, 0.5, 'mythic_explosion', 0.3, 0.75);
    s.drop(met, 0.5, 0.02);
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
    const ball = prop(s, new THREE.SphereGeometry(0.072, 24, 16), solidMat(s, '#FFF5E3', { metal: 0, rough: 0.58, emissive: '#86593B', emissiveIntensity: 0.26 }), undefined, g);
    // The seams turn with the ball and give the pitch a readable spin.
    const thread = solidMat(s, '#C91132', { metal: 0, rough: 0.62 });
    for (const sign of [-1, 1]) {
      const seam = prop(s, new THREE.TorusGeometry(0.063, 0.0045, 6, 24), thread, [sign * 0.034, 0, 0], ball);
      seam.rotation.y = Math.PI / 2;
    }
    const bp = s.fx.add(new THREE.Group(), g);
    bp.position.set(-1.12, -0.32, 0.2);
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
    prop(s, new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x * 1.53, y)), 18), solidMat(s, '#D89D59', { metal: 0.05, rough: 0.44 }), undefined, bp);
    bp.rotation.z = 0.7;
    popIn(s, bp, 0, 0.08);
    const contact = new THREE.Vector3(-0.7, -0.32, 0.2);
    fly(s, ball, { from: [2.6, 0.15, 0.3], to: contact, t: 0, dur: 0.15, ease: 'none', spin: [0, 0, 20] });
    s.tl.to(bp.rotation, { z: -1.57, duration: 0.08, ease: 'power3.in' }, 0.07);
    s.tl.to(bp.rotation, { z: -2.6, duration: 0.14, ease: 'power2.out' }, 0.15);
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
    const fists = [-1, 1].map((sx) => s.p(sx * 0.64, -0.28, 0.18));
    s.at(0, () => fists.forEach((f) => s.fx.sphere(f, { color: '#FFE08A', radius: 0.11, duration: 0.45, mode: 'energy', intensity: 3.5, grow: 0.12 })));
    sfx(s, 0, 'mythic_charge', 0.25, 1.5);
    s.at(0.14, () => {
      fists.forEach((f, i) => s.fx.beam(f, s.p((i ? 1 : -1) * 2.6, 1.9, -0.6), { color: '#FFD45C', width: 0.06, duration: 0.32, attack: 0.04, intensity: 5 }));
      s.fx.shake(0.15);
      s.fx.fov(2);
      s.fx.light(s.center, { color: '#FFD45C', intensity: 16, duration: 0.45 });
    });
    sfx(s, 0.14, 'mythic_laser', 0.3, 1.25);

    const g = rig(s, s.p(0, 1.0, -0.4));
    const star = prop(
      s,
      shapeGeo(starShape(0.55, 0.21, 8), 0.04, 0.01),
      solidMat(s, '#F2C14E', { metal: 0.9, rough: 0.2, emissive: '#FBC02D', emissiveIntensity: 0.6 }),
      undefined,
      g,
    );
    star.rotation.y = 6;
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

  // Silver Surfer — the board: a chrome surfboard carves a full loop around the pedestal on a wake of power cosmic,
  // then flips up and plants itself upright beside him with a starry glint.
  'silver-surfer': (s) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      pts.push([0.42 * Math.cos(a), 0.11 * Math.sin(a) * (1 - 0.22 * Math.cos(a))]);
    }
    const geo = shapeGeo(pts, 0.022, 0.008);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 2);
    const bd = s.fx.add(new THREE.Group());
    prop(s, geo, solidMat(s, '#E6EBF0', { metal: 0.7, rough: 0.25, emissive: '#BFD8FF', emissiveIntensity: 0.45 }), undefined, bd);
    const dur = 0.48;
    const speed = 9;
    orbit(s, [bd], { t: 0, dur, radius: [1.55, 1.0], speed, center: s.p(0, -0.98, -0.05), axisA: s.right, axisB: s.toCam, squash: 0.7, phase: 0.15 - dur * speed, face: true });
    popIn(s, bd, 0, 0.12);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stop = s.fx.trail(bd, { color: '#9CC8FF', width: 0.1, length: 18, intensity: 2 });
      s.fx.stream({
        count: 1,
        rate: 50,
        duration: dur,
        at: bd.position,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3] },
        life: [0.3, 0.6],
        size: [0.02, 0.04],
        color: ['#E6EBF0', '#9CC8FF', '#3D7FD9'],
        gravity: 0,
        drag: 1,
        shape: 'star',
        spin: [-3, 3],
        intensity: [2, 3],
      });
    });
    s.at(0.62, () => stop?.(0.25));
    sfx(s, 0, 'card_whoosh', 0.35, 0.8);

    // flip up into the stance
    const T = s.p(0.85, 0.1, -0.28);
    const zA = s.up.clone().applyAxisAngle(s.toCam, -0.2).normalize();
    const yA = s.toCam.clone().addScaledVector(zA, -s.toCam.dot(zA)).normalize();
    const xA = new THREE.Vector3().crossVectors(yA, zA).normalize();
    const q1 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
    const q0 = new THREE.Quaternion();
    const st = { u: 0 };
    s.at(dur, () => {
      q0.copy(bd.quaternion);
    });
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.24,
        ease: 'power3.out',
        onUpdate: () => {
          bd.quaternion.slerpQuaternions(q0, q1, st.u);
        },
      },
      dur,
    );
    s.tl.to(bd.position, { x: T.x, y: T.y, z: T.z, duration: 0.24, ease: 'power3.out' }, dur);
    s.at(dur + 0.22, () => {
      glint(s, T.clone().addScaledVector(zA, 0.42), { color: '#FFFFFF', size: 0.38 });
      s.fx.light(T, { color: '#9CC8FF', intensity: 12, duration: 0.45 });
      motes(s, T, { color: ['#E6EBF0', '#9CC8FF'], count: 20, spread: [0.15, 0.45, 0.1], shape: 'star' });
    });
    sfx(s, dur + 0.22, 'mythic_star', 0.3, 1.3);
    s.drop(bd, 0.98, 0.2);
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
    word(s, '!RAEPPA', { t: 0.34, at: s.p(-0.85, 1.0, 0.2), w: 1.2, font: 'serif', italic: true, fill: '#F5F5F5', stroke: '#1A237E', hold: 0.45 });
    s.drop(g, 0.85, 0.2);
  },
};

export default SET;
