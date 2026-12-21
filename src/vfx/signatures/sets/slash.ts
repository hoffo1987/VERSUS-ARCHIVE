import * as THREE from 'three/webgpu';
import type { Vec3In } from '../../particles';
import { parts, propSound, strand } from './miniature';
import { hand } from './hand';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  embers,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  motes,
  ngonPts,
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
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "slash" (see ../kit.ts for the contract).
 * The slash archetype already carves three crescent arcs, an X-brand on the pedestal and a chiburi flick:
 * every signature here brings the character's OWN steel (or gag) instead — real 3D blades, props and glyphs.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
type Pt = readonly [number, number];
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Camera-aligned group in the slab's screen plane (local x = right, y = up, z = toward the camera). */
function stage(s: Sig, x: number, y: number, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Child pivot at local (x, y, z), turned `rz` in its parent's plane. */
function pivot(s: Sig, parent: THREE.Object3D, x = 0, y = 0, z = 0, rz = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  g.position.set(x, y, z);
  g.rotation.z = rz;
  return g;
}

/** Orient a top-level object like the camera, turned `rz` in the screen plane (fly() spins add to that). */
function faceCam(s: Sig, obj: THREE.Object3D, rz = 0): void {
  obj.quaternion.copy(s.fx.camera.quaternion);
  if (rz) obj.rotateZ(rz);
}

/** World position of a local point of `obj` (read now). */
function worldOf(obj: THREE.Object3D, x: number, y: number, z = 0, out = new THREE.Vector3()): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return obj.localToWorld(out.set(x, y, z));
}

/** Unit direction in the slab's screen plane. */
function dirOf(s: Sig, x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z).normalize();
}

/** Point on the pedestal top: x along the screen's right, z toward the camera (flattened). */
function floorPt(s: Sig, x: number, z: number, lift = 0.012): THREE.Vector3 {
  const f = s.toCam.clone().setY(0);
  if (f.lengthSq() < 1e-6) f.set(0, 0, 1);
  f.normalize();
  const r = s.right.clone().setY(0).normalize();
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** Extruded outline + the offset that puts its vertices back where `pts` drew them (shapeGeo re-centres). */
function extrudeGeo(pts: readonly Pt[], depth = 0.03, bevel = 0): { geo: THREE.ExtrudeGeometry; cx: number; cy: number } {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { geo: shapeGeo(pts, depth, bevel), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

function extrude(s: Sig, parent: THREE.Object3D, pts: readonly Pt[], mat: THREE.Material, depth = 0.03, bevel = 0): THREE.Mesh {
  const { geo, cx, cy } = extrudeGeo(pts, depth, bevel);
  const m = prop(s, geo, mat, undefined, parent);
  m.position.set(cx, cy, 0);
  return m;
}

/** Blade outline from the guard (y = 0) to the tip (y = len); `curve` bends it toward the spine (−x) like a katana. */
function bladePts(len: number, w: number, curve = 0, tip = w * 1.4, taper = 0.2): Pt[] {
  const N = curve ? 6 : 1;
  const body = len - tip;
  const edge: Pt[] = [];
  const spine: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const off = -curve * u * u;
    const hw = (w / 2) * (1 - taper * u);
    edge.push([off + hw, u * body]);
    spine.push([off - hw, u * body]);
  }
  const hwEnd = (w / 2) * (1 - taper);
  return [...edge, [-curve * 1.12 - hwEnd * 0.5, len], ...spine.reverse()];
}

/** Rounded bar (chainsaw guide bar) from y = 0 to y = len. */
function stadiumPts(w: number, len: number, seg = 8): Pt[] {
  const r = w / 2;
  const pts: Pt[] = [
    [-r, 0],
    [r, 0],
  ];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    pts.push([Math.cos(a) * r, len - r + Math.sin(a) * r]);
  }
  return pts;
}

interface SwordSpec {
  len: number;
  w: number;
  curve?: number;
  tip?: number;
  taper?: number;
  depth?: number;
  steel?: string;
  metal?: number;
  rough?: number;
  emissive?: string;
  glowI?: number;
  guard?: 'disc' | 'bar' | 'none';
  guardW?: number;
  guardColor?: string;
  grip?: string;
  gripLen?: number;
  gripR?: number;
}

/** A sword in `parent`'s plane: guard at the origin, blade along +y (edge on +x), grip along −y. ≤ 3 meshes. */
function sword(s: Sig, parent: THREE.Object3D, o: SwordSpec): { g: THREE.Group; steel: THREE.MeshStandardNodeMaterial } {
  const g = s.fx.add(new THREE.Group(), parent);
  const steel = solidMat(s, o.steel ?? '#D6DCE4', {
    metal: o.metal ?? 0.95,
    rough: o.rough ?? 0.2,
    emissive: o.emissive,
    emissiveIntensity: o.glowI ?? 0.5,
  });
  extrude(s, g, bladePts(o.len, o.w, o.curve, o.tip, o.taper), steel, o.depth ?? 0.022, 0.004);
  const guard = o.guard ?? 'bar';
  if (guard !== 'none') {
    const gw = o.guardW ?? o.w * 2.4;
    const geo = guard === 'disc' ? new THREE.CylinderGeometry(gw / 2, gw / 2, 0.03, 20) : new THREE.BoxGeometry(gw, 0.045, 0.06);
    prop(s, geo, solidMat(s, o.guardColor ?? '#3A332B', { metal: 0.8, rough: 0.35 }), [0, 0, 0], g);
  }
  const gl = o.gripLen ?? 0.24;
  const r = o.gripR ?? 0.028;
  prop(s, new THREE.CylinderGeometry(r, r, gl, 10), solidMat(s, o.grip ?? '#1E1B19', { metal: 0.1, rough: 0.8 }), [0, -gl / 2 - 0.02, 0], g);
  return { g, steel };
}

/** Lightsaber: hilt at the origin, blade group (scale.y 0 → 1 to ignite) along +y. 4 meshes. */
function lightsaber(s: Sig, parent: THREE.Object3D, color: string, len = 1.05, coreI = 3.2, haloO = 0.55): { g: THREE.Group; blade: THREE.Group } {
  const g = s.fx.add(new THREE.Group(), parent);
  prop(s, new THREE.CylinderGeometry(0.03, 0.034, 0.26, 14), solidMat(s, '#C4C8CE', { metal: 0.95, rough: 0.22 }), [0, -0.13, 0], g);
  prop(s, new THREE.CylinderGeometry(0.037, 0.037, 0.08, 14), solidMat(s, '#17171A', { metal: 0.5, rough: 0.55 }), [0, -0.18, 0], g);
  const blade = s.fx.add(new THREE.Group(), g);
  const core = new THREE.CylinderGeometry(0.014, 0.016, len, 10);
  core.translate(0, len / 2, 0);
  const halo = new THREE.CylinderGeometry(0.04, 0.046, len + 0.03, 14);
  halo.translate(0, len / 2, 0);
  prop(s, core, glowMat(s, '#FFFFFF', { intensity: coreI }).material, undefined, blade);
  prop(s, halo, glowMat(s, color, { intensity: 2.6, opacity: haloO }).material, undefined, blade);
  blade.scale.set(1, 0.001, 1);
  return { g, blade };
}

interface PlaneH {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicNodeMaterial;
  tex: THREE.CanvasTexture;
}

/** Canvas-drawn plane inside `parent` (not billboarded: it follows its parent). Pass a texture to share one. */
function plane(
  s: Sig,
  parent: THREE.Object3D,
  src: Draw | THREE.CanvasTexture,
  o: { w: number; aspect?: number; px?: number; blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation; opacity?: number; at?: Vec3In; geo?: THREE.BufferGeometry },
): PlaneH {
  const aspect = o.aspect ?? 1;
  const tex = src instanceof THREE.CanvasTexture ? src : canvasTex(s, src, o.px ?? 256, aspect);
  const mat = spriteMat(s, tex, { blend: o.blend, color: o.color, opacity: o.opacity ?? 1 });
  const mesh = prop(s, o.geo ?? new THREE.PlaneGeometry(o.w, o.w * aspect), mat, o.at, parent);
  mesh.renderOrder = 30;
  return { mesh, mat, tex };
}

/** Top or bottom half of a w × h plane, UVs cropped to match (one texture, two halves that can separate). */
function halfPlane(w: number, h: number, top: boolean): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h / 2);
  g.translate(0, top ? h / 4 : -h / 4, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, top ? 0.5 + uv.getY(i) * 0.5 : uv.getY(i) * 0.5);
  return g;
}

/**
 * A ribbon rebuilt every frame from `at(f)` (f = 0 at the root → 1 at the tip), so it keeps its full length while
 * held still. Width runs along `side` (or, without one,
 * across the path facing the camera, for curves), tapering to the tip.
 */
function rope(
  s: Sig,
  o: { n: number; width: number; mat: THREE.Material; at: (f: number, out: THREE.Vector3) => void; side?: THREE.Vector3; taper?: number },
): THREE.Mesh {
  const n = o.n;
  const pts = Array.from({ length: n }, () => new THREE.Vector3());
  const geo = new THREE.PlaneGeometry(1, 1, n - 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  nor.setUsage(THREE.DynamicDrawUsage);
  const mesh = prop(s, geo, o.mat);
  const fixed = o.side?.clone().normalize() ?? null;
  const side = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const taper = o.taper ?? 0.6;
  const build = () => {
    for (let i = 0; i < n; i++) o.at(i / (n - 1), pts[i]!);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      tan.subVectors(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - 1)]!);
      if (fixed) side.copy(fixed);
      else {
        side.crossVectors(tan, s.toCam);
        if (side.lengthSq() < 1e-10) side.copy(s.up);
        else side.normalize();
      }
      nrm.crossVectors(tan, side);
      if (nrm.lengthSq() < 1e-10) nrm.copy(s.toCam);
      else nrm.normalize();
      const w = o.width * 0.5 * (1 - taper * (i / (n - 1)));
      pos.setXYZ(i, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      pos.setXYZ(n + i, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      nor.setXYZ(i, nrm.x, nrm.y, nrm.z);
      nor.setXYZ(n + i, nrm.x, nrm.y, nrm.z);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  };
  build();
  const un = s.fx.onUpdate(() => {
    if (!mesh.parent) {
      un();
      return;
    }
    build();
  });
  return mesh;
}

/** Cubic Bézier through four world points. */
function bez(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u: number, out: THREE.Vector3): THREE.Vector3 {
  const iu = 1 - u;
  const k0 = iu * iu * iu;
  const k1 = 3 * iu * iu * u;
  const k2 = 3 * iu * u * u;
  const k3 = u * u * u;
  return out.set(
    a.x * k0 + b.x * k1 + c.x * k2 + d.x * k3,
    a.y * k0 + b.y * k1 + c.y * k2 + d.y * k3,
    a.z * k0 + b.z * k1 + c.z * k2 + d.z * k3,
  );
}

/** A path follower (invisible) for ribbon trails: moves along a cubic Bézier between t and t + dur. */
function lash(s: Sig, pts: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], t: number, dur: number, ease: string): THREE.Object3D {
  const tip = new THREE.Object3D();
  const st = { u: 0 };
  bez(pts[0], pts[1], pts[2], pts[3], 0, tip.position);
  s.tl.to(st, { u: 1, duration: dur, ease, onUpdate: () => void bez(pts[0], pts[1], pts[2], pts[3], st.u, tip.position) }, t);
  return tip;
}

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ═══ COMMON — one crisp idea ═══ */

  // Denji — the starter cord is yanked out of his chest and three chainsaws rip out (head + both forearms), chains racing.
  denji: (s) => {
    const orange = '#F57C1F';
    // the pull cord: a T-handle yanked out from the slab's right edge on a taut cord, then snapping back
    const F = stage(s, 0.46, -0.1, 0.1);
    const cordGeo = new THREE.BoxGeometry(1, 0.012, 0.012);
    cordGeo.translate(0.5, 0, 0);
    const cord = prop(s, cordGeo, solidMat(s, '#2B2B2B', { metal: 0.1, rough: 0.9 }), undefined, F);
    const handle = prop(s, new THREE.BoxGeometry(0.05, 0.2, 0.05), solidMat(s, orange, { metal: 0.2, rough: 0.5 }), undefined, F);
    const pull = { x: 0.001 };
    const sync = () => {
      handle.position.x = pull.x;
      cord.scale.x = Math.max(0.001, pull.x);
    };
    sync();
    s.tl.to(pull, { x: 0.62, duration: 0.11, ease: 'power3.out', onUpdate: sync }, 0);
    s.tl.to(pull, { x: 0.04, duration: 0.08, ease: 'power2.in', onUpdate: sync }, 0.14);
    s.at(0, () => s.fx.sfx('ui_reroll', { volume: 0.45, rate: 1.3 }));
    s.drop(F, 0.24, 0.06);

    // three chainsaws burst out behind the slab: head (up) and both forearms (out & up)
    const chainTex = canvasTex(
      s,
      (c, w, h) => {
        const n = 8;
        const step = h / n;
        const tw = w * 0.26;
        for (let i = 0; i < n; i++) {
          const y = i * step;
          poly(c, [[0, y + step * 0.95], [tw, y + step * 0.55], [tw * 0.55, y + step * 0.04], [tw * 0.12, y + step * 0.35]], { fill: '#D9D4CC', stroke: '#1A1A1E', lineWidth: 3 });
          poly(c, [[w, y + step * 0.45], [w - tw, y + step * 0.05], [w - tw * 0.55, y + step * 0.55], [w - tw * 0.12, y + step * 0.85]], { fill: '#D9D4CC', stroke: '#1A1A1E', lineWidth: 3 });
        }
      },
      64,
      4,
    );
    chainTex.wrapT = THREE.RepeatWrapping;
    chainTex.repeat.set(1, 3);
    const chainMat = spriteMat(s, chainTex, { blend: 'alpha' });
    const barMat = solidMat(s, '#9A9CA3', { metal: 0.9, rough: 0.32, emissive: '#FBB47E', emissiveIntensity: 0.33 });
    const saws: { x: number; y: number; rz: number; len: number }[] = [
      { x: 0, y: 0.6, rz: 0, len: 0.8 },
      { x: -0.55, y: -0.05, rz: 0.95, len: 0.87 },
      { x: 0.55, y: -0.05, rz: -0.95, len: 0.87 },
    ];
    const stages: THREE.Group[] = [];
    saws.forEach((d, i) => {
      const S = stage(s, d.x, d.y, -0.12);
      const pv = pivot(s, S, 0, 0, 0, d.rz);
      extrude(s, pv, stadiumPts(0.176, d.len), barMat, 0.025);
      const ch = prop(s, new THREE.PlaneGeometry(0.325, d.len), chainMat, [0, d.len / 2, 0.016], pv);
      ch.renderOrder = 31;
      const motor = parts(s, pv);
      motor.box('#D9580F', [0, 0.057, 0.035], [0.222, 0.208, 0.094]);
      motor.ring('#282124', [0, 0.104, 0.094], 0.054, 0.017);
      motor.box('#622A24', [0, d.len * 0.531, 0.032], [0.029, d.len * 0.51, 0.016]);
      pv.scale.set(1, 0.001, 1);
      s.tl.to(pv.scale, { y: 1, duration: 0.13, ease: 'back.out(2.6)' }, 0.15 + i * 0.03);
      s.tl.to(pv.scale, { y: 0.001, duration: 0.12, ease: 'power2.in' }, 0.64);
      stages.push(S);
      const tip = s.p(d.x - Math.sin(d.rz) * d.len, d.y + Math.cos(d.rz) * d.len, -0.05);
      const out = dirOf(s, -Math.sin(d.rz), Math.cos(d.rz));
      const rip = s.p(d.x - Math.sin(d.rz) * 0.25, d.y + Math.cos(d.rz) * 0.25, 0.12);
      s.at(0.2 + i * 0.03, () => {
        sparks(s, tip, { color: [orange, '#FFE2B0'], count: 16, dir: out, cone: 1.1, speed: [2.5, 5.5] });
        burst(s, {
          count: 7,
          at: rip,
          spread: 0.05,
          velocity: { dir: out, cone: 1.0, speed: [1.2, 2.8] },
          life: [0.4, 0.7],
          size: [0.035, 0.06],
          color: ['#C81E1E', '#7E0B0B'],
          gravity: 6,
          drag: 1,
          shape: 'dot',
          blend: 'alpha',
          intensity: 1,
        });
      });
    });
    s.tl.to(chainTex.offset, { y: -5, duration: 0.65, ease: 'none' }, 0.15);
    s.at(0.16, () => {
      s.fx.sfx('mythic_drill', { volume: 0.4, rate: 1.45 });
      s.fx.shake(0.12);
      s.fx.light(s.p(0, 1.0, 0.1), { color: orange, intensity: 9, duration: 0.5 });
    });
    for (const S of stages) s.drop(S, 0.74, 0.08);
  },

  // Inosuke — the boar-head mask gallops in, rams to a stop beside the slab and snorts steam: 猪突猛進!
  'inosuke-hashibira': (s) => {
    const boar = sprite(s, {
      w: 0.78,
      px: 256,
      blend: 'alpha',
      at: s.p(-2.0, -0.42, -0.18),
      draw: (c, w, h) => {
        const cx = w / 2;
        const cy = h * 0.54;
        // ears
        poly(c, [[cx - w * 0.3, cy - h * 0.16], [cx - w * 0.42, cy - h * 0.44], [cx - w * 0.12, cy - h * 0.28]], { fill: '#46596A' });
        poly(c, [[cx + w * 0.3, cy - h * 0.16], [cx + w * 0.42, cy - h * 0.44], [cx + w * 0.12, cy - h * 0.28]], { fill: '#46596A' });
        // shaggy fur rim + head
        poly(c, ngonPts(cx, cy, w * 0.38, 22).map(([x, y], i) => {
          const k = i % 2 ? 0.86 : 1.06;
          return [cx + (x - cx) * k, cy + (y - cy) * k * 0.92] as const;
        }), { fill: '#4E606C' });
        c.fillStyle = '#6B7F8C';
        c.beginPath();
        c.ellipse(cx, cy, w * 0.31, h * 0.29, 0, 0, TAU);
        c.fill();
        // hollow eyes
        for (const e of [-1, 1]) {
          c.fillStyle = '#121619';
          c.beginPath();
          c.ellipse(cx + e * w * 0.13, cy - h * 0.06, w * 0.06, h * 0.045, e * 0.35, 0, TAU);
          c.fill();
          c.fillStyle = '#DDE6EE';
          c.beginPath();
          c.arc(cx + e * w * 0.12, cy - h * 0.07, w * 0.012, 0, TAU);
          c.fill();
        }
        // snout, nostrils, tusks
        c.fillStyle = '#B9A79A';
        c.beginPath();
        c.ellipse(cx, cy + h * 0.13, w * 0.15, h * 0.1, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#3A2E28';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.ellipse(cx + e * w * 0.05, cy + h * 0.13, w * 0.022, h * 0.034, 0, 0, TAU);
          c.fill();
        }
        for (const e of [-1, 1]) poly(c, [[cx + e * w * 0.13, cy + h * 0.2], [cx + e * w * 0.2, cy + h * 0.02], [cx + e * w * 0.17, cy + h * 0.21]], { fill: '#F4F1E8', stroke: '#8C877F', lineWidth: 2 });
      },
    });
    const stop = s.p(-0.98, -0.34, -0.1);
    fly(s, boar.obj, { from: boar.obj.position.clone(), to: stop, t: 0, dur: 0.2, ease: 'power2.out' });
    s.tl.to(boar.mesh.position, { y: 0.05, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0);
    s.tl.to(boar.mesh.rotation, { z: -0.16, duration: 0.05, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.2);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.75 }));
    s.at(0.06, () => smoke(s, floorPt(s, -1.35, 0.15), { count: 6, color: ['#8D7F70', '#6E6257'], size: [0.12, 0.22] }));
    s.at(0.2, () => {
      s.fx.sfx('mythic_punch', { volume: 0.3, rate: 1.5 });
      s.fx.shake(0.1);
      for (const e of [-1, 1]) {
        s.fx.burst({
          count: 4,
          at: s.p(-0.98 + e * 0.04, -0.46, 0),
          spread: 0.02,
          velocity: { dir: dirOf(s, e * 0.6, -0.6, 0.4), cone: 0.35, speed: [0.6, 1.3] },
          life: [0.35, 0.6],
          size: [0.06, 0.12],
          endScale: 2.4,
          color: ['#F2F2F0', '#D8DCE0'],
          drag: 2,
          gravity: -0.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.35, 0.55],
        });
      }
    });
    word(s, '猪突猛進!', { t: 0.2, font: 'cjk', weight: 900, fill: '#F2EDE4', stroke: '#2B3A44', w: 1.35, hold: 0.42 });
    s.drop(boar.obj, 0.68, 0.18);
  },

  // Kenshin — the sakabatō slides out under the slab and turns over: the edge faces HIM. Then: "おろ?"
  'kenshin-himura': (s) => {
    const F = stage(s, 0, -0.98, 0.22);
    const holder = pivot(s, F, -1.7, 0, 0, -Math.PI / 2);
    const k = sword(s, holder, { len: 1.0, w: 0.07, tip: 0.1, guard: 'disc', guardW: 0.15, guardColor: '#3B2A1E', grip: '#7A1E1E', gripLen: 0.26 });
    const edgeGlow = glowMat(s, '#FFE7C2', { intensity: 1.47, opacity: 0 });
    prop(s, new THREE.BoxGeometry(0.007, 0.86, 0.026), edgeGlow.material, [0.034, 0.45, 0], k.g);
    s.tl.to(holder.position, { x: -0.5, duration: 0.14, ease: 'power4.out' }, 0);
    s.at(0, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.2 });
      streaks(s, s.p(-0.6, -0.98, 0.22), s.right, { count: 10, spread: [0.3, 0.04, 0.04] });
    });
    // the turn-over: the glowing edge rolls from facing the enemy (down) to facing the wielder (up)
    s.tl.to(edgeGlow.opacity, { value: 1, duration: 0.08 }, 0.16);
    s.tl.to(k.g.rotation, { y: Math.PI, duration: 0.22, ease: 'power2.inOut' }, 0.18);
    s.at(0.4, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.75 });
      glint(s, s.p(0.48, -0.95, 0.26), { size: 0.26, color: '#FFE7C2' });
      s.fx.light(s.p(0.43, -0.71, 0.37), { color: '#FFD4AA', intensity: 1.74, duration: 0.31, distance: 1.68 });
    });
    emblem(
      s,
      (c, w, h) => {
        text(c, 'おろ?', { x: w * 0.4, y: h * 0.55, size: h * 0.6, font: 'cjk', weight: 900, fill: '#F5E6CA', stroke: '#2A1A14', lineWidth: 6 });
        c.strokeStyle = '#F5E6CA';
        c.lineWidth = 4;
        c.beginPath();
        for (let i = 0; i <= 36; i++) {
          const a = i * 0.5;
          const r = 2 + i * 0.75;
          const x = w * 0.86 + Math.cos(a) * r;
          const y = h * 0.32 + Math.sin(a) * r;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      },
      { t: 0.44, w: 0.6, aspect: 0.5, at: s.p(0.78, 0.98, 0.1), blend: 'alpha', hold: 0.34, spin: 0.4 },
    );
    s.drop(F, 0.8, 0.22);
  },

  // Musashi — a sumi-e brush paints an ensō around the slab, flicks ink, and a red 武 seal stamps the painting.
  'musashi-miyamoto': (s) => {
    const paper = '#E6D8B8';
    const R = 0.98;
    const a0 = Math.PI * 0.95;
    const sweep = TAU * 0.86;
    // the brush: a ribbon tip running the circle (screen angle = −canvas angle)
    const tip = new THREE.Object3D();
    const st = { u: 0 };
    const place = () => {
      const a = -(a0 + sweep * st.u);
      s.p(Math.cos(a) * R, Math.sin(a) * R, -0.3, tip.position);
    };
    place();
    let stopTrail: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stopTrail = s.fx.trail(tip, { color: paper, width: 0.08, length: 14, intensity: 1.3 });
      s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.6 });
    });
    s.tl.to(st, { u: 1, duration: 0.3, ease: 'power1.inOut', onUpdate: place }, 0);
    s.at(0.32, () => stopTrail?.(0.15));
    // the finished ensō: dry-brush bristles, thick at the start, broken at the tail
    const enso = sprite(s, {
      w: 2.45,
      px: 512,
      blend: 'alpha',
      color: paper,
      opacity: 0,
      at: s.p(0, 0, -0.3),
      draw: (c, w) => {
        const cx = w / 2;
        const Rp = w * 0.4;
        c.strokeStyle = '#FFFFFF';
        for (let b = 0; b < 22; b++) {
          const rOff = (s.rng() - 0.5) * w * 0.045;
          const base = w * (0.005 + s.rng() * 0.011);
          const dry = 0.55 + s.rng() * 0.4;
          const SEG = 44;
          for (let j = 0; j < SEG; j++) {
            const u = j / SEG;
            if (u > dry && s.rng() < 0.55) continue;
            c.globalAlpha = (0.45 + s.rng() * 0.5) * (1 - u * 0.45);
            c.lineWidth = base * (1.25 - u * 0.8);
            c.beginPath();
            c.arc(cx, cx, Rp + rOff, a0 + sweep * u, a0 + sweep * (u + 1 / SEG) + 0.004);
            c.stroke();
          }
        }
        c.globalAlpha = 1;
      },
    });
    s.tl.to(enso.mat, { opacity: 0.88, duration: 0.08 }, 0.27);
    s.drop(enso.obj, 0.86, 0.3);
    // ink flicked off the brush as it leaves the paper
    s.at(0.3, () => {
      const a = -(a0 + sweep);
      s.fx.burst({
        count: 14,
        at: s.p(Math.cos(a) * R, Math.sin(a) * R, -0.25),
        spread: 0.05,
        velocity: { dir: dirOf(s, Math.sin(a), -Math.cos(a)), cone: 0.5, speed: [1.2, 3] },
        life: [0.4, 0.8],
        size: [0.015, 0.04],
        color: [paper, '#CBBE9F'],
        gravity: 4,
        drag: 1.5,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.9,
      });
    });
    // the hanko seal stamps down at the corner of the painting
    const seal = sprite(s, {
      w: 0.26,
      px: 128,
      blend: 'alpha',
      opacity: 0,
      at: s.p(0.84, -0.74, 0.08),
      draw: (c, w) => {
        poly(c, [[w * 0.08, w * 0.1], [w * 0.92, w * 0.07], [w * 0.9, w * 0.92], [w * 0.1, w * 0.9]], { fill: '#B3261E' });
        text(c, '武', { x: w / 2, y: w * 0.52, size: w * 0.64, font: 'cjk', weight: 900, fill: '#F2E6CF' });
      },
    });
    s.tl.set(seal.mat, { opacity: 0.95 }, 0.36);
    s.tl.fromTo(seal.obj.scale, { x: 1.7, y: 1.7, z: 1.7 }, { x: 1, y: 1, z: 1, duration: 0.07, ease: 'power4.in', immediateRender: false }, 0.36);
    s.at(0.43, () => {
      s.fx.sfx('card_place', { volume: 0.4, rate: 1.4 });
      s.fx.shake(0.06);
    });
    s.drop(seal.obj, 0.92, 0.25);
  },

  // Thorfinn — his father's twin daggers whirl in and bite point-first into the pedestal, quivering; Vinland's wheat chaff rises.
  thorfinn: (s) => {
    const daggers: { x: number; z: number; tilt: number; t: number; from: THREE.Vector3 }[] = [
      { x: -0.85, z: 0.5, tilt: 0.22, t: 0, from: s.p(-1.4, 0.9, 0.3) },
      { x: 0.85, z: 0.5, tilt: -0.18, t: 0.07, from: s.p(-1.2, 1.1, 0.2) },
    ];
    const spin = -20;
    const dur = 0.2;
    for (const d of daggers) {
      const g = s.fx.add(new THREE.Group());
      sword(s, g, { len: 0.6, w: 0.1, tip: 0.13, taper: 0.15, steel: '#B8BEC6', rough: 0.32, guardW: 0.22, guardColor: '#6B5B3E', grip: '#4A3626', gripLen: 0.19, gripR: 0.028 });
      const final = Math.PI + d.tilt;
      faceCam(s, g, final - spin * dur);
      const tip = floorPt(s, d.x, d.z);
      const to = tip.clone().addScaledVector(s.up, 0.6 * 0.72);
      fly(s, g, {
        from: d.from,
        to,
        t: d.t,
        dur,
        arc: 0.12,
        ease: 'power1.in',
        spin: [0, 0, spin],
        trail: { color: '#D4B06A', width: 0.05, length: 8 },
        onArrive: () => {
          sparks(s, tip, { color: ['#FFF4E0', '#D4B06A'], count: 12, speed: [1.5, 3.5], cone: 1.1 });
          shards(s, tip, { color: ['#CFC7B8', '#9C9488'], count: 8, speed: [0.8, 2], size: [0.02, 0.04] });
        },
      });
      s.tl.to(g.rotation, { z: '+=0.09', duration: 0.04, yoyo: true, repeat: 5, ease: 'sine.inOut' }, d.t + dur);
      s.drop(g, 0.86, 0.22);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 }));
    s.at(dur, () => {
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.6 });
      s.fx.shake(0.08);
    });
    s.at(0.32, () => {
      for (const d of daggers)
        flakes(s, floorPt(s, d.x, d.z, 0.12), { color: ['#F2D98A', '#FFE9A8', '#D4B06A'], shape: 'feather', blend: 'add', count: 15, gravity: -0.5, speed: [0.4, 1.1], spread: [0.35, 0.1, 0.2], life: [0.8, 1.3], size: [0.06, 0.1] });
    });
  },

  // Ash Williams — the boomstick twirls up, fires both barrels skyward, spits two red shells: "Groovy."
  'ash-williams': (s) => {
    const x = s.fx.camera.aspect < 0.76 ? 0.841 : 0.983;
    const S = stage(s, x, -0.307, 0.113);
    const aim = -0.324;
    const pv = pivot(s, S, 0, 0, 0, aim - (s.ctx.sm.rig.calm ? 0.421 : TAU));
    const kit = parts(s, pv);
    const barrels = pivot(s, pv, 0, 0.083, 0);
    for (const side of [-1, 1]) {
      const px = side * 0.042;
      kit.rod('*#69727C', [px, 0, 0], [px, 0.527, 0], 0.041, 0.036, barrels);
      kit.rod('*#ADB4B6', [px, 0.518, 0], [px, 0.543, 0], 0.041, 0.041, barrels);
      kit.rod('#17191D', [px, 0.541, 0], [px, 0.547, 0], 0.032, 0.032, barrels);
      kit.box('*#EFE5C9', [px, 0.277, 0.036], [0.006, 0.46, 0.004], barrels);
    }
    kit.box('#995031', [0, 0.139, -0.043], [0.145, 0.225, 0.062], barrels);
    kit.box('*#424A56', [0, 0.29, 0], [0.013, 0.523, 0.055], barrels);
    kit.rod('*#CFA26A', [-0.101, 0, 0], [0.101, 0, 0], 0.021, 0.021, barrels);
    extrude(s, pv, [[-0.079, 0.026], [0.077, 0.026], [0.076, -0.108], [0.147, -0.321],
      [0.123, -0.384], [-0.013, -0.429], [-0.014, -0.367], [-0.073, -0.177]],
      solidMat(s, '#9C5033', { metal: 0.05, rough: 0.68, emissive: '#562717' }), 0.083, 0.008);
    kit.box('*#9599A5', [0, 0.009, 0], [0.18, 0.129, 0.119]);
    kit.ring('*#D8B16E', [-0.007, -0.006, 0.062], 0.041, 0.009);
    kit.ball('*#606671', [-0.006, -0.005, 0.062], [0.016, 0.016, 0.009]);
    kit.ring('*#D8B16E', [-0.063, -0.101, 0], 0.05, 0.009);
    kit.box('#383338', [0.055, -0.407, 0], [0.164, 0.043, 0.105]).rotation.z = 0.279;
    for (let i = 0; i < 4; i++) kit.box('#733926', [0.021 + 0.012 * i, -0.19 - i * 0.047, 0.05],
      [0.122, 0.008, 0.004]).rotation.z = 0.16;
    const scale = s.fit(1.34, 1.05);
    popIn(s, pv, 0, 0.14, scale, 'back.out(2)');
    s.tl.to(pv.rotation, { z: aim, duration: 0.26, ease: 'power2.out' }, 0);
    // BOOM
    const kick = { x: Math.sin(aim) * 0.09, y: -Math.cos(aim) * 0.09 };
    s.tl.to(pv.position, { x: kick.x, y: kick.y, duration: 0.05, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.3);
    s.at(0.3, () => {
      const muzzle = worldOf(pv, 0, 0.64, 0);
      const fwd = worldOf(pv, 0, 1.64, 0).sub(muzzle).normalize();
      s.fx.sfx('mythic_explosion', { volume: 0.4, rate: 1.75 });
      s.fx.burst({ count: 2, at: muzzle, spread: 0.03, life: 0.1, size: [0.34, 0.42], endScale: 0.3, color: ['#FFE2A8', '#FFB060'], shape: 'star', intensity: 5 });
      sparks(s, muzzle, { color: ['#FFE2A8', '#FF9A3A'], count: 22, dir: fwd, cone: 0.28, speed: [4, 8] });
      smoke(s, muzzle, { count: 8, color: ['#8C877F', '#5E5A55'], size: [0.14, 0.26] });
      s.fx.light(muzzle, { color: '#FFB060', intensity: 16, duration: 0.25 });
      s.fx.shake(0.14);
      s.fx.flash('#FFD8A0', 0.1, 0.18);
    });
    // The cases separate from the moving breech only once the barrels tip forward.
    s.tl.to(barrels.rotation, { x: -0.89, z: s.fit(-0.66, -0.47), duration: 0.129, ease: 'back.out(1.3)' }, 0.374);
    s.tl.to(barrels.rotation, { x: 0, z: 0, duration: 0.094, ease: 'power2.in' }, 0.741);
    for (const side of [-1, 1]) {
      const shell = s.fx.add(new THREE.Group());
      const m = parts(s, shell);
      m.rod('#DE3122', [0, -0.081, 0], [0, 0.063, 0], 0.038);
      m.rod('*#FFCE6D', [0, 0.061, 0], [0, 0.093, 0], 0.04);
      m.rod('#441819', [0, -0.085, 0], [0, -0.079, 0], 0.031);
      m.ring('#962919', [0, -0.049, 0], 0.036, 0.004).rotation.x = Math.PI / 2;
      shell.visible = false;
      const t = 0.471 + side * 0.017;
      const path = { u: 0 };
      const from = new THREE.Vector3();
      const to = floorPt(s, x + side * 0.232, 0.473 - side * 0.153, 0.045);
      s.at(t, () => {
        from.copy(worldOf(barrels, side * 0.042, 0.011, 0.038));
        shell.visible = true;
      });
      s.tl.to(path, { u: 1, duration: 0.352 + side * 0.027, ease: 'none', onUpdate: () => {
        const u = path.u;
        shell.position.lerpVectors(from, to, u);
        shell.position.y += (1.43 + side * 0.182) * u * (1 - u);
        shell.rotation.set(3.2 * u, 1.38 * side * u, side * 2.5 * Math.PI * u);
      } }, t);
      s.drop(shell, 0.872, 0.144);
    }
    s.at(0.836, () => s.fx.sfx('ui_click', { volume: 0.37, rate: 0.658 }));
    word(s, 'Groovy.', { t: 0.46, at: s.p(-0.2, 1.15, 0.05), font: 'display', italic: true, weight: 800, skew: -0.22, fill: '#F2C14E', stroke: '#4A2F25', w: 1.15, hold: 0.4 });
    s.drop(S, 0.86, 0.2);
  },

  // Finn — the white bear-ear hat pops up over the slab like a curious head: "MATEMATICO!"
  'finn-the-human': (s) => {
    const hat = sprite(s, {
      w: 0.52,
      px: 256,
      blend: 'alpha',
      at: s.p(0.3, 0.42, -0.1),
      draw: (c, w, h) => {
        const cx = w / 2;
        c.lineWidth = w * 0.025;
        c.strokeStyle = '#1E2A44';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.arc(cx + e * w * 0.24, h * 0.24, w * 0.085, 0, TAU);
          c.fillStyle = '#FFFFFF';
          c.fill();
          c.stroke();
        }
        c.beginPath();
        c.ellipse(cx, h * 0.57, w * 0.36, h * 0.38, 0, 0, TAU);
        c.fillStyle = '#FFFFFF';
        c.fill();
        c.stroke();
        c.beginPath();
        c.ellipse(cx, h * 0.63, w * 0.24, h * 0.22, 0, 0, TAU);
        c.fillStyle = '#FFE0BD';
        c.fill();
        c.stroke();
        c.fillStyle = '#1E2A44';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.arc(cx + e * w * 0.08, h * 0.6, w * 0.022, 0, TAU);
          c.fill();
        }
        c.beginPath();
        c.arc(cx, h * 0.66, w * 0.075, 0.15 * Math.PI, 0.85 * Math.PI);
        c.stroke();
      },
    });
    s.tl.to(hat.obj.position, { x: s.p(0.3, 0.98, -0.1).x, y: s.p(0.3, 0.98, -0.1).y, z: s.p(0.3, 0.98, -0.1).z, duration: 0.2, ease: 'back.out(3)' }, 0);
    s.tl.to(hat.mesh.rotation, { z: 0.14, duration: 0.07, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.2);
    const down = s.p(0.3, 0.42, -0.1);
    s.tl.to(hat.obj.position, { x: down.x, y: down.y, z: down.z, duration: 0.13, ease: 'power2.in' }, 0.62);
    s.drop(hat.obj, 0.74, 0.04);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.8 }));
    s.at(0.16, () => {
      s.fx.sfx('mythic_star', { volume: 0.3, rate: 1.4 });
      flakes(s, s.p(0.3, 1.05, 0), { color: ['#FFE14D', '#7FD3FF', '#FF8FC8'], shape: 'star', blend: 'add', count: 14, speed: [0.8, 2], gravity: 1, size: [0.04, 0.07] });
    });
    word(s, 'MATEMATICO!', { t: 0.16, at: s.p(-0.38, 1.32, 0.05), font: 'display', weight: 900, skew: -0.12, fill: '#FFE14D', stroke: '#1E88E5', w: 1.38, hold: 0.42 });
  },

  // Indiana Jones — the bullwhip arcs over the slab and cracks at its corner; the fedora sails in and skids to a stop.
  'indiana-jones': (s) => {
    const P0 = s.p(-1.05, -0.55, 0.25);
    const P3 = s.p(1.15, 0.52, 0.3);
    const tip = lash(s, [P0, s.p(-1.25, 1.4, 0.2), s.p(0.55, 1.5, 0.3), P3], 0, 0.2, 'power2.in');
    let stopWhip: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stopWhip = s.fx.trail(tip, { color: '#E0B98A', width: 0.07, length: 16, intensity: 2 });
    });
    s.at(0.2, () => {
      s.fx.sfx('mythic_snap', { volume: 0.55, rate: 1.15 });
      glint(s, P3, { size: 0.32 });
      sparks(s, P3, { color: ['#FFF4E0', '#E8C79A'], count: 12, speed: [2, 4.5] });
      s.fx.shock(P3, { strength: 0.012, radius: 0.22, duration: 0.3 });
    });
    s.at(0.3, () => stopWhip?.(0.15));
    const hat = sprite(s, {
      w: 0.65,
      aspect: 0.6,
      px: 256,
      blend: 'alpha',
      at: s.p(-1.5, 1.2, 0.15),
      draw: (c, w, h) => {
        c.fillStyle = '#5E412F';
        c.beginPath();
        c.ellipse(w / 2, h * 0.74, w * 0.47, h * 0.16, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#7B5640';
        c.beginPath();
        c.moveTo(w * 0.24, h * 0.76);
        c.bezierCurveTo(w * 0.22, h * 0.2, w * 0.4, h * 0.1, w * 0.5, h * 0.24);
        c.bezierCurveTo(w * 0.6, h * 0.1, w * 0.78, h * 0.2, w * 0.76, h * 0.76);
        c.closePath();
        c.fill();
        c.fillStyle = '#2E1E16';
        c.fillRect(w * 0.235, h * 0.56, w * 0.53, h * 0.12);
        c.fillStyle = 'rgba(255,230,200,0.18)';
        c.fillRect(w * 0.3, h * 0.3, w * 0.06, h * 0.24);
      },
    });
    const land = floorPt(s, -0.95, 0.3).addScaledVector(s.up, 0.13);
    fly(s, hat.obj, { from: hat.obj.position.clone(), to: land, t: 0.24, dur: 0.32, arc: 0.22, ease: 'power1.in' });
    s.tl.fromTo(hat.mesh.rotation, { z: TAU * 1.5 }, { z: 0, duration: 0.32, ease: 'power1.out', immediateRender: false }, 0.24);
    const skid = land.clone().addScaledVector(s.right, 0.14);
    s.tl.to(hat.obj.position, { x: skid.x, y: skid.y, z: skid.z, duration: 0.14, ease: 'power2.out' }, 0.56);
    s.tl.to(hat.mesh.rotation, { z: -0.12, duration: 0.07, yoyo: true, repeat: 1 }, 0.56);
    s.at(0.24, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.2 }));
    s.at(0.56, () => smoke(s, floorPt(s, -0.95, 0.3), { count: 5, color: ['#A08C78', '#7E6E5E'], size: [0.08, 0.16], rise: [0.1, 0.4] }));
    s.drop(hat.obj, 0.96, 0.24);
  },

  // Samurai Jack — a split-screen panel slides in beside the slab; a falling red leaf is halved by one silent cut.
  'samurai-jack': (s) => {
    const P = stage(s, 1.0, 0.05, 0.08);
    const panel = plane(
      s,
      P,
      (c, w, h) => {
        c.fillStyle = 'rgba(14,15,18,0.6)';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#EFE8DA';
        c.lineWidth = 6;
        c.strokeRect(3, 3, w - 6, h - 6);
      },
      { w: 0.58, aspect: 2.2, px: 128, blend: 'alpha' },
    );
    panel.mesh.position.y = 1.7;
    s.tl.to(panel.mesh.position, { y: 0, duration: 0.16, ease: 'power3.out' }, 0);
    const L = pivot(s, P, 0, 0.5, 0.02, 0.35);
    const leafTex = canvasTex(
      s,
      (c, w, h) => {
        c.fillStyle = '#C1272D';
        c.beginPath();
        c.moveTo(w / 2, h * 0.04);
        c.bezierCurveTo(w * 0.96, h * 0.25, w * 0.9, h * 0.7, w / 2, h * 0.86);
        c.bezierCurveTo(w * 0.1, h * 0.7, w * 0.04, h * 0.25, w / 2, h * 0.04);
        c.fill();
        c.strokeStyle = '#7E1418';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(w / 2, h * 0.08);
        c.lineTo(w / 2, h * 0.98);
        for (let i = 1; i <= 4; i++) {
          const y = h * (0.16 + i * 0.13);
          c.moveTo(w / 2, y);
          c.lineTo(w * 0.24, y - h * 0.1);
          c.moveTo(w / 2, y);
          c.lineTo(w * 0.76, y - h * 0.1);
        }
        c.stroke();
      },
      128,
      1.4,
    );
    const lw = 0.2;
    const lh = lw * 1.4;
    const top = plane(s, L, leafTex, { w: lw, blend: 'alpha', geo: halfPlane(lw, lh, true) });
    const bot = plane(s, L, leafTex, { w: lw, blend: 'alpha', geo: halfPlane(lw, lh, false) });
    // the drift (sways down inside the panel), then the cut
    const st = { u: 0 };
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.36,
        ease: 'none',
        onUpdate: () => {
          L.position.set(Math.sin(st.u * 7) * 0.07, 0.5 - st.u * 0.5, 0.02);
          L.rotation.z = 0.35 + Math.sin(st.u * 7 + 1) * 0.3;
        },
      },
      0.02,
    );
    s.at(0.38, () => {
      const at = worldOf(L, 0, 0, 0.04);
      s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.5 });
      s.fx.slash(at, { angle: L.rotation.z, length: 0.9, width: 0.012, color: '#FFFFFF', duration: 0.18, intensity: 4.5 });
      glint(s, at, { size: 0.2 });
    });
    s.tl.to(top.mesh.position, { x: 0.05, y: 0.06, duration: 0.45, ease: 'power2.out' }, 0.4);
    s.tl.to(top.mesh.rotation, { z: 0.35, duration: 0.45, ease: 'power2.out' }, 0.4);
    s.tl.to(bot.mesh.position, { x: -0.03, y: -0.2, duration: 0.45, ease: 'power1.in' }, 0.4);
    s.tl.to(bot.mesh.rotation, { z: -0.45, duration: 0.45, ease: 'power1.in' }, 0.4);
    s.at(0.62, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.55 }));
    s.drop(P, 0.88, 0.24);
  },

  /* ═══ RARE — two beats ═══ */

  // Erza — Requip: a magic circle flares behind her, eight swords materialise in a wheel (Heaven's Wheel), spin, and fire outward.
  'erza-scarlet': (s) => {
    const W = stage(s, 0, 0.05, -0.36);
    const circle = plane(
      s,
      W,
      (c, w) => {
        const cx = w / 2;
        const r = w * 0.46;
        c.strokeStyle = '#FFFFFF';
        c.lineWidth = 5;
        c.beginPath();
        c.arc(cx, cx, r, 0, TAU);
        c.stroke();
        c.lineWidth = 2;
        for (const k of [0.9, 0.64]) {
          c.beginPath();
          c.arc(cx, cx, r * k, 0, TAU);
          c.stroke();
        }
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * TAU;
          const k = i % 3 ? 0.85 : 0.74;
          c.beginPath();
          c.moveTo(cx + Math.cos(a) * r * 0.9, cx + Math.sin(a) * r * 0.9);
          c.lineTo(cx + Math.cos(a) * r * k, cx + Math.sin(a) * r * k);
          c.stroke();
        }
        poly(c, ngonPts(cx, cx, r * 0.62, 3), { stroke: '#FFFFFF', lineWidth: 3 });
        poly(c, ngonPts(cx, cx, r * 0.62, 3, Math.PI / 2), { stroke: '#FFFFFF', lineWidth: 3 });
      },
      { w: 2.9, px: 512, color: s.c.light, opacity: 0, at: [0, 0, -0.05] },
    );
    s.tl.to(circle.mat, { opacity: 0.75, duration: 0.1 }, 0);
    s.tl.to(circle.mesh.rotation, { z: 1.1, duration: 0.8, ease: 'power1.out' }, 0);
    const ring = pivot(s, W, 0, 0, 0.04);
    const N = 8, radius = s.fit(0.797, 0.726);
    const armour = parts(s, ring);
    const blade = s.fx.track(shapeGeo([[-0.06, 0], [0.06, 0], [0.049, 0.454], [0, 0.61], [-0.049, 0.454]], 0.029, 0.007));
    const feather = s.fx.track(shapeGeo([[-0.02, -0.07], [0.018, 0], [0.014, 0.09], [-0.015, 0.04]], 0.018, 0.003));
    const blades: THREE.Group[] = [];
    for (let i = 0; i < N; i++) {
      const a = i * TAU / N + Math.PI / 2;
      const pv = pivot(s, ring, Math.cos(a) * radius, Math.sin(a) * radius, 0, a - Math.PI / 2);
      const hilt = pivot(s, pv);
      blades.push(hilt);
      armour.part(blade, '*#B5C9ED', [0, 0.491, 0], hilt);
      armour.rod('+#B6C7EA', [0, 0.193, 0.025], [0, 0.797, 0.025], 0.011, 0.002, hilt);
      armour.rod('#6F1431', [0, -0.015, 0], [0, 0.167, 0], 0.029, 0.023, hilt);
      armour.ball('*#F3CC86', [0, -0.014, 0], [0.044, 0.042, 0.04], hilt);
      armour.rod('*#E9A64C', [-0.159, 0.171, 0], [0.159, 0.171, 0], 0.026, 0.026, hilt);
      armour.ball('+#CB1433', [0, 0.17, 0.027], [0.057, 0.065, 0.03], hilt);
      for (const dir of [-1, 1]) {
        const joint = pivot(s, hilt, dir * 0.056, 0.174);
        joint.rotation.z = dir * 0.86;
        for (let j = 0; j < 3; j++) {
          const pinion = armour.part(feather, '*#DFE4ED', [dir * (0.036 + j * 0.038), 0.094 - j * 0.021, 0.022], joint);
          pinion.rotation.z = -dir * (0.255 + j * 0.285);
        }
        s.tl.to(joint.rotation, { z: 0, duration: 0.134, ease: 'back.out(2)' }, 0.181 + (i % 4) * 0.034);
      }
      hilt.rotation.y = Math.PI * 0.512;
      s.tl.to(hilt.rotation, { y: i % 2 ? -0.264 : 0.226, duration: 0.271 }, 0.064 + (i % 4) * 0.031);
      popIn(s, pv, 0.017 + (i % 4) * 0.035, 0.19, s.fit(1.034, 0.857));
    }
    s.tl.to(ring.rotation, { z: -1.392, duration: 0.42, ease: 'power2.inOut' }, 0.04);
    s.at(0, () => {
      s.fx.sfx('ui_swap', { volume: 0.45, rate: 1.25 });
      s.fx.light(s.p(0, 0, -0.2), { color: s.c.light, intensity: 8, duration: 0.5 });
      motes(s, s.p(0, 0, -0.3), { color: [s.c.light, '#FFE6A8'], count: 26, spread: 1.0, shape: 'star' });
    });
    // Launch opposing pairs, sighting along each blade before release.
    blades.forEach((sword, i) => {
      const t = 0.487 + (i % 4) * 0.051;
      s.tl.to(sword.position, { y: -0.17, duration: 0.088, ease: 'power2.out' }, t - 0.088);
      s.tl.to(sword.position, { y: 1.94, duration: 0.242, ease: 'power3.in' }, t);
      s.tl.to(sword.rotation, { x: 0.527, duration: 0.139 }, t - 0.072);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t, () => { stop = s.fx.trail(sword, { color: i % 2 ? '#F17A98' : '#D0DCFF', width: 0.049, length: 10, intensity: 1.72 }); });
      s.at(t + 0.228, () => stop?.(0.094));
    });
    s.at(0.5, () => {
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 1.35 });
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + Math.PI / 2 - 1.4;
        streaks(s, s.p(Math.cos(a) * 1.45, Math.sin(a) * 1.45 + 0.05, -0.3), dirOf(s, Math.cos(a), Math.sin(a)), { count: 4, spread: 0.08, color: [s.c.light, '#FFFFFF'] });
      }
    });
    s.drop(W, 0.831, 0.128);
  },

  // Inuyasha — the rusty Tessaiga swells into the great fang (fur tuft flying), then the Wind Scar rips four golden rifts across the floor.
  inuyasha: (s) => {
    const S = stage(s, 0.98, -0.55, 0.05);
    const pv = pivot(s, S, 0, 0, 0, 0.18);
    const rusty = sword(s, pv, { len: 0.85, w: 0.06, curve: 0.03, tip: 0.1, steel: '#8A6E57', metal: 0.5, rough: 0.8, guard: 'disc', guardW: 0.12, grip: '#E8E0D0' });
    popIn(s, rusty.g, 0, 0.1);
    const fang = s.fx.add(new THREE.Group(), pv);
    extrude(
      s,
      fang,
      [[-0.1, 0.02], [0.17, 0.02], [0.25, 0.26], [0.25, 0.56], [0.17, 0.88], [0.03, 1.15], [-0.08, 1.26], [-0.06, 1.0], [-0.08, 0.7], [-0.13, 0.36]],
      solidMat(s, '#EEF2F6', { metal: 0.95, rough: 0.15, emissive: '#FFD54A', emissiveIntensity: 0.25 }),
      0.05,
      0.012,
    );
    prop(s, new THREE.SphereGeometry(0.075, 12, 10), solidMat(s, '#F4F1EA', { metal: 0, rough: 0.95 }), [0.02, 0, 0], fang);
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.26, 10), solidMat(s, '#D8D0C0', { metal: 0.1, rough: 0.8 }), [0.02, -0.15, 0], fang);
    const hilt = parts(s, fang);
    hilt.cut('#E8D19A', [0, 0, 0.055], [[0.149, 0.028], [0.232, 0.26], [0.235, 0.54], [0.148, 0.88], [-0.06, 1.214], [0.072, 0.85], [0.143, 0.5], [0.115, 0.3]], 0.006);
    for (let i = 0; i < 9; i++) {
      const t = TAU * i / 9;
      hilt.rod('#F7EEDA', [0, 0.026, 0.05], [0.171 * Math.sin(t), 0.084 * Math.cos(t) - 0.036, 0.096], 0.044, 0.003);
    }
    for (let i = 0; i < 4; i++) hilt.ring('#803435', [0.02, -0.11 - 0.045 * i, 0], 0.035, 0.008).rotation.x = 1.27;
    fang.scale.setScalar(0.001);
    s.tl.to(pv.rotation, { z: -0.21, y: 0.4, duration: 0.208, ease: 'sine.inOut' }, 0.16);
    s.tl.to(pv.rotation, { z: 0.14, y: -0.164, duration: 0.19, ease: 'power3.out' }, 0.37);
    s.tl.to(rusty.g.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.07, ease: 'power2.in' }, 0.14);
    s.tl.to(fang.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.2)' }, 0.18);
    s.at(0.18, () => {
      const g0 = s.p(0.98, -0.55, 0.1);
      s.fx.sfx('mythic_sword_draw', { volume: 0.42, rate: 0.85 });
      s.fx.light(g0, { color: '#FFD54A', intensity: 12, duration: 0.45 });
      s.fx.shockwave(s.p(0.98, 0, 0.1), { facing: 'camera', color: '#FFD54A', radius: 0.9, duration: 0.35, thickness: 0.06, intensity: 2 });
      flakes(s, g0, { color: ['#FFFFFF', '#EDE6DA'], shape: 'feather', count: 16, speed: [0.6, 1.6], gravity: 0.8, size: [0.04, 0.08] });
      glint(s, s.p(0.9, 0.68, 0.12), { size: 0.3, color: '#FFF3C4' });
    });
    // Kaze no Kizu: four golden rifts tear across the pedestal toward the viewer
    s.at(0.36, () => {
      s.fx.sfx('card_whoosh', { volume: 0.5, rate: 0.6 });
      s.fx.shake(0.14);
      const fwd = s.toCam.clone().setY(0).normalize();
      for (let i = 0; i < 4; i++) {
        const x = -0.55 + i * 0.36;
        s.fx.slash(floorPt(s, x, 0.45, 0.02), { facing: 'y', angle: -Math.PI / 2 + (i - 1.5) * 0.12, length: 1.05, width: 0.05, color: '#FFD54A', duration: 0.42, intensity: 3.2, delay: i * 0.03, curve: (i - 1.5) * 0.05 });
        streaks(s, floorPt(s, x, 0.1, 0.06), fwd, { count: 5, spread: [0.05, 0.02, 0.05], color: ['#FFE082', '#FFFFFF'], speed: [5, 9] });
      }
      smoke(s, floorPt(s, 0, 0.5, 0.05), { count: 8, color: ['#C9B98F', '#8E8064'], spread: 0.45, opacity: [0.14, 0.24] });
      s.fx.light(floorPt(s, 0, 0.5, 0.3), { color: '#FFD54A', intensity: 10, duration: 0.4 });
    });
    word(s, '風の傷!', { t: 0.38, font: 'cjk', weight: 900, fill: '#FFE082', stroke: '#7A1010', w: 1.2, hold: 0.42 });
    s.drop(S, 0.9, 0.2);
  },

  // Levi — ODM gear: two grapple hooks bite off-frame on steel wires amid gas bursts; then the clean freak: soap bubbles and "Sporco."
  'levi-ackerman': (s) => {
    const set = s.fx.add(new THREE.Group());
    const m = parts(s, set);
    for (const dir of [-1, 1]) {
      const o = s.onSlab(dir * 0.422, -0.317, -0.078);
      const a = s.p(dir * s.fit(1.394, 1.058), dir > 0 ? 1.037 : 0.891, -0.151);
      const hook = new THREE.Group();
      set.add(hook);
      const axis = a.clone().sub(o).normalize();
      hook.quaternion.setFromUnitVectors(Y_AXIS, axis);
      m.rod('*#B5C9D0', [0, -0.189, 0], [0, 0.142, 0], 0.037, 0.021, hook);
      m.rod('*#485157', [0, 0.042, 0], [0, 0.235, 0], 0.073, 0.002, hook);
      for (let j = 0; j < 3; j++) m.rod('*#566372', [0, -0.114 + j * 0.059, 0],
        [0, -0.093 + j * 0.059, 0], 0.047, 0.047, hook);
      const t = dir > 0 ? 0.092 : 0.009;
      for (const branch of [-1, 1]) {
        const barb = new THREE.Group();
        hook.add(barb);
        barb.position.y = 0.049;
        m.rod('*#CBD4DA', [0, 0, 0], [0, -0.163, 0], 0.027, 0.009, barb);
        m.rod('*#B5CBD1', [0, -0.143, 0], [-branch * 0.058, -0.177, 0], 0.019, 0.001, barb);
        barb.rotation.z = branch * 0.203;
        s.tl.to(barb.rotation, { z: branch * 1.033, duration: 0.079, ease: 'back.out(2)' }, t + 0.128);
        s.tl.to(barb.rotation, { z: branch * 0.163, duration: 0.063 }, t + 0.41);
      }
      fly(s, hook, { from: o, to: a, t, dur: 0.13, ease: 'power1.out',
        onArrive: () => sparks(s, a, { count: 8, color: ['#FFFFFF', '#C9C3B5'], speed: [1, 2.5] }) });
      const lead = strand(s, set, solidMat(s, '#C1C1AB', { metal: 0.789, rough: 0.289, emissive: '#53524B' }), 21);
      const cable = { u: 0, slack: 0.157 };
      const clip = new THREE.Vector3();
      lead.mesh.visible = false;
      const wind = () => {
        s.onSlab(dir * 0.432, -0.317, -0.07, clip);
        if (cable.u > 0) hook.position.lerpVectors(a, clip, cable.u);
        lead.pts.forEach((v, j) => {
          const progress = j / 21;
          v.lerpVectors(clip, hook.position, progress);
          v.y -= Math.sin(progress * Math.PI) * cable.slack;
        });
        lead.bend(0.009);
      };
      s.at(t, () => { lead.mesh.visible = true; wind(); });
      const stop = s.fx.onUpdate(wind);
      s.tl.to(cable, { slack: 0.012, duration: 0.168, ease: 'sine.in' }, t);
      s.tl.to(cable, { u: 1, duration: 0.191, ease: 'power2.in' }, t + 0.422);
      s.at(t + 0.615, () => { stop(); hook.visible = lead.mesh.visible = false; });
      for (const fire of [t, t + 0.422]) s.at(fire, () => smoke(s, clip, { count: 6, color: ['#F4F4F2', '#D6D9DC'],
        size: [0.1, 0.2], rise: [0.3, 0.8], opacity: [0.2, 0.35] }));
    }
    s.drop(set, 0.732, 0.062);
    // Cleaning duty. The soft head trails the handle as he brushes
    // debris off the podium, lifting a wake of soap bubbles.
    const duster = stage(s, s.fit(1.103, 0.931), -0.221, 0.031);
    const brush = parts(s, duster);
    brush.rod('#A67549', [0, -0.384, 0], [0, 0.181, 0], 0.027, 0.03);
    brush.rod('*#B9B2A6', [0, 0.083, 0], [0, 0.174, 0], 0.047, 0.07);
    const head = pivot(s, duster, 0, 0.155);
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4;
      const tuft = brush.ball(i % 2 ? '#D4DAD0' : '#F6F4EA', [0.134 * Math.cos(a), 0.21 + 0.081 * Math.sin(i),
        0.132 * Math.sin(a)], [0.067, 0.245, 0.062], head);
      tuft.rotation.set(0.411 * Math.sin(a), a * 0.1, -0.351 * Math.cos(a));
    }
    popIn(s, duster, 0.472, 0.148);
    duster.rotation.z = -0.451;
    s.tl.to(duster.rotation, { z: 0.684, duration: 0.192, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.586);
    s.tl.to(head.rotation, { z: -0.29, duration: 0.183, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.623);
    s.drop(duster, 0.976, 0.194);
    s.at(0, () => s.fx.sfx('vfx_stealth', { volume: 0.35, rate: 1.6 }));
    s.at(0.12, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 1.3 }));
    // the clean freak: soap bubbles float up from both sides of the slab
    s.at(0.44, () => {
      for (const e of [-1, 1]) {
        s.fx.burst({
          count: 11,
          at: s.p(e * 0.78, -0.25, 0.05),
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.15, 0.5], swirl: [0.1, 0.4] },
          life: [0.7, 1.1],
          size: [0.05, 0.11],
          color: ['#E8FBFF', '#BFEFFF', '#FFFFFF'],
          gravity: -0.25,
          drag: 1.2,
          shape: 'ring',
          intensity: [1.2, 1.8],
        });
      }
    });
    word(s, 'Sporco.', { t: 0.48, at: s.p(0.9, 1.05, 0.05), font: 'serif', italic: true, weight: 700, fill: '#E9E4D8', stroke: '#2F3A33', w: 0.75, hold: 0.38 });
  },

  // Mikasa — her red scarf streams across behind the slab in the wind; two spent ODM blade segments snap off and clatter on the pedestal.
  'mikasa-ackerman': (s) => {
    const st = { u: 0 };
    // Sample the length in centimetres, independent of the frame rate.
    const cloth = solidMat(s, '#C72431', { metal: 0, rough: 0.9, emissive: '#CC182A', emissiveIntensity: 0.57 });
    const weave = canvasTex(s, (c, w, h) => {
      c.fillStyle = '#FDF5E8';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#70384B';
      for (const y of [0.09, 0.88]) c.fillRect(0, y * h, w, 0.045 * h);
      for (const x of [0.04, 0.92, 0.94]) c.fillRect(w * x, 0, w * 0.009, h);
      for (let i = 0; i < 10; i++) c.clearRect(w * 0.966, h * i / 10, w * 0.04, h * 0.035);
    }, 512, 0.125);
    cloth.map = cloth.emissiveMap = weave;
    s.tl.to(st, { u: 1, duration: 0.87, ease: 'sine.inOut' }, 0);
    const scarf = rope(s, { n: 49, width: 0.285, taper: 0.23, mat: cloth,
      at(f, out) {
        const u = st.u, a = 10.1 * f - 9 * u;
        const x = -1.72 + Math.min(u * 1.57, 1) * 3.46;
        const y = 0.47 - 0.25 * f + 0.199 * Math.sin(a) + 0.083 * Math.sin(a * 1.62 + 2.8);
        s.p(x - 3.51 * f, y, -0.29 - 0.105 * Math.cos(a), out);
      },
    });
    s.drop(scarf, 0.72, 0.2);
    s.at(0, () => {
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 });
      streaks(s, s.p(0, 0.45, -0.35), s.right, { count: 10, spread: [1.2, 0.3, 0.1], color: ['#E9E4D8', '#FFFFFF'], speed: [5, 9], life: [0.12, 0.22] });
    });
    // two dulled blade segments snap off and tumble onto the pedestal
    [-1, 1].forEach((e, i) => {
      const seg = prop(s, new THREE.BoxGeometry(0.1, 0.42, 0.014), solidMat(s, '#E8EDF3', { metal: 0.8, rough: 0.18, emissive: '#9FB3C8', emissiveIntensity: 0.55 }));
      faceCam(s, seg, e * 0.4);
      const to = floorPt(s, e * 0.95, 0.25 + i * 0.1, 0.03);
      fly(s, seg, {
        from: s.p(e * 0.5, -0.5, 0.05),
        to,
        t: 0.42 + i * 0.06,
        dur: 0.3,
        arc: 0.3,
        ease: 'power1.in',
        spin: [3, 8, 16 * e],
        onArrive: () => sparks(s, to, { count: 8, color: ['#FFFFFF', '#C9D2DC'], speed: [1, 2.5] }),
      });
      s.drop(seg, 0.96, 0.2);
    });
    s.at(0.42, () => {
      for (const e of [-1, 1]) shards(s, s.p(e * 0.5, -0.5, 0.05), { color: ['#E6EBF0', '#9AA4AE'], count: 6, size: [0.015, 0.03], speed: [0.8, 2] });
    });
    s.at(0.72, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.4 }));
  },

  // Saber — Invisible Air: a whirlwind sheath around an unseen blade peels away to reveal Excalibur, which flares gold: "EXCALIBUR!"
  'saber-artoria': (s) => {
    const x = s.fit(-1.064, -0.857);
    const S = stage(s, x, -0.476, 0.06);
    const pv = pivot(s, S);
    const ex = sword(s, pv, { len: 1.24, w: 0.128, tip: 0.174, taper: 0.122, steel: '#B8C6D4', emissive: '#F6E399',
      glowI: 0.49, guardW: 0.311, guardColor: '#D8B04A', grip: '#2C4BA0', gripLen: 0.29, gripR: 0.051 });
    const m = parts(s, pv);
    const gold = solidMat(s, '#CCA342', { metal: 0.831, rough: 0.314, emissive: '#D6871A', emissiveIntensity: 0.623 });
    for (const sign of [-1, 1]) {
      const quillon: Pt[] = [[0, -0.053], [sign * 0.128, -0.047], [sign * 0.251, 0.089],
        [sign * 0.168, 0.074], [sign * 0.087, 0.038], [0, 0.056]];
      extrude(s, pv, quillon, gold, 0.089, 0.008);
      m.rod('*#244089', [sign * 0.073, 0, 0.049], [sign * 0.182, 0.036, 0.049], 0.021, 0.003);
    }
    m.cut('#163866', [0, 0.139, 0.026], [[-0.058, 0], [0.058, 0], [0.058, 0.179], [0, 0.291], [-0.058, 0.179]], 0.014);
    m.box('*#EDBE51', [0, 0.044, 0.062], [0.102, 0.102, 0.035]).rotation.z = 0.7854;
    m.ball('#174AC1', [0, 0.048, 0.081], [0.043, 0.057, 0.033]);
    m.ball('*#D8B04A', [0, -0.32, 0], [0.065, 0.081, 0.065]);
    m.rod('*#EDBF54', [0, 0.128, 0.042], [0, 1.169, 0.022], 0.015, 0.004);
    for (let j = 0; j < 5; j++) {
      m.ring('*#D8B04A', [0, -0.269 + j * 0.044, 0], 0.051, 0.006).rotation.x = 1.274;
      const seal = m.box('+#FFE382', [0, 0.174 + j * 0.196, 0.053], [0.036, 0.036, 0.01]);
      seal.rotation.z = Math.PI / 4;
      popIn(s, seal, 0.263 + j * 0.035, 0.083);
    }
    pv.scale.setScalar(0.001);
    // Air outlines the hidden weapon first. The coils unzip from the guard
    // and peel outwards just ahead of the travelling gold reflection.
    const winds = pivot(s, S);
    for (let i = 0; i < 3; i++) {
      const helix = new THREE.CatmullRomCurve3(Array.from({ length: 44 }, (_, j) => {
        const f = j / 43, r = 0.098 + 0.069 * Math.sin(Math.PI * f);
        return new THREE.Vector3(Math.cos(11.25 * f) * r, 1.227 * f, Math.sin(11.25 * f) * r);
      }));
      const air = prop(s, new THREE.TubeGeometry(helix, 74, 0.01, 4), glowMat(s, '#B1E3FF', { intensity: 1.29 }).material, undefined, winds);
      air.rotation.y = TAU * i / 3;
      popIn(s, air, 0.022 * i, 0.164, 1, 'power2.out');
      s.tl.to(air.rotation, { y: air.rotation.y + 8.149, duration: 0.38, ease: 'power1.in' }, 0);
      s.tl.to(air.scale, { x: 2.384, z: 2.384, y: 0.164, duration: 0.15, ease: 'power2.in' }, 0.221);
      s.tl.to(air.position, { y: 1.068, duration: 0.141, ease: 'power1.in' }, 0.221 + i * 0.021);
    }
    s.drop(winds, 0.327, 0.095);
    s.tl.fromTo(pv.rotation, { y: -1.05 }, { y: 0.281, duration: 0.311, ease: 'back.out(1.7)', immediateRender: false }, 0.222);
    s.tl.to(pv.rotation, { y: -0.113, duration: 0.383, ease: 'sine.inOut' }, 0.533);
    for (let i = 0; i < 3; i++) {
      s.at(i * 0.07, () => {
        s.fx.burst({
          count: 14,
          at: s.p(x, -0.2 + i * 0.35, 0.06),
          ring: { radius: [0.14, 0.22], axis: 'y' },
          velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.2, 0.5], swirl: [3, 5] },
          life: [0.18, 0.3],
          size: [0.012, 0.022],
          color: ['#FFFFFF', '#CFE3FF'],
          drag: 1,
          shape: 'spark',
          stretch: 0.06,
          intensity: 2,
        });
      });
    }
    s.tl.to(pv.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(1.8)' }, 0.24);
    s.at(0.24, () => {
      s.fx.burst({
        count: 20,
        at: s.p(x, 0, 0.06),
        ring: { radius: [0.1, 0.2], axis: 'y' },
        velocity: { radial: [2, 4], swirl: [1.5, 3] },
        life: [0.25, 0.4],
        size: [0.015, 0.03],
        color: ['#FFFFFF', '#CFE3FF'],
        drag: 2,
        shape: 'spark',
        stretch: 0.07,
        intensity: 2.2,
      });
      smoke(s, s.p(x, -0.5, 0.06), { count: 6, color: ['#DDE6EE', '#B8C4CF'], opacity: [0.12, 0.22] });
    });
    // EXCALIBUR
    s.tl.to(ex.steel, { emissiveIntensity: 1.558, duration: 0.14, ease: 'power2.out' }, 0.4);
    s.at(0.436, () => {
      glint(s, worldOf(pv, 0, 1.24), { size: 0.451, color: '#FFF9B6' });
      s.fx.sfx('rarity_epic', { volume: 0.35, rate: 1.1 });
      s.fx.pillar(s.p(x, 0.45, 0.06), { color: '#FFE08A', radius: 0.092, height: 3, duration: 0.48, intensity: 1.65 });
      s.fx.light(s.p(x, 0.3, 0.2), { color: '#FFE08A', intensity: 14, duration: 0.55 });
      motes(s, s.p(x, 0.3, 0.06), { color: ['#FFE08A', '#FFFFFF'], count: 18, spread: 0.3, shape: 'star' });
    });
    word(s, 'EXCALIBUR!', { t: 0.42, font: 'serif', weight: 700, fill: '#FFE9A8', stroke: '#1E3478', halo: '#E5C25B', w: 1.45, hold: 0.4 });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.55 }));
    s.drop(S, 0.9, 0.22);
  },

  // Geralt — the wolf medallion swings in on its chain and starts humming (magic nearby); then the Aard sign blasts a gust.
  geralt: (s) => {
    const M = stage(s, -1.08, 1.04, 0.05);
    const P = pivot(s, M, 0, 0, 0, 0.9);
    const silver = solidMat(s, '#C9CCD2', { metal: 0.95, rough: 0.28 });
    prop(s, new THREE.BoxGeometry(0.012, 0.42, 0.012), silver, [0, -0.21, 0], P);
    const D = pivot(s, P, 0, -0.58, 0);
    const pendant = parts(s, P);
    for (let i = 0; i < 9; i++) {
      const link = pendant.ring('*#D6D9DB', [0, -0.039 * i, 0], 0.027, 0.007);
      link.rotation.y = i % 2 ? 1.17 : -0.53;
    }
    D.scale.setScalar(1.69);
    pendant.ring('*#D6D9DB', [0, 0, 0.018], 0.156, 0.012, D);
    pendant.ring('#695643', [0, 0, 0.021], 0.135, 0.006, D);
    const disc = prop(s, new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32), silver, [0, 0, 0], D);
    disc.rotation.x = Math.PI / 2;
    plane(
      s,
      D,
      (c, w) => {
        const cx = w / 2;
        const k = w / 2.3;
        const head: Pt[] = [[-0.55, -0.9], [-0.25, -0.45], [0.25, -0.45], [0.55, -0.9], [0.62, -0.2], [0.45, 0.2], [0.22, 0.55], [0.1, 0.95], [-0.1, 0.95], [-0.22, 0.55], [-0.45, 0.2], [-0.62, -0.2]];
        poly(c, head.map(([x, y]) => [cx + x * k, cx + y * k] as const), { fill: '#2B2E34', stroke: '#8E939B', lineWidth: 3 });
        for (const e of [-1, 1]) poly(c, [[cx + e * 0.34 * k, cx - 0.14 * k], [cx + e * 0.1 * k, cx - 0.02 * k], [cx + e * 0.3 * k, cx + 0.02 * k]], { fill: '#E5C25B' });
        for (const e of [-1, 1]) poly(c, [[cx + e * 0.17 * k, cx + 0.5 * k], [cx + e * 0.07 * k, cx + 0.5 * k], [cx + e * 0.12 * k, cx + 0.72 * k]], { fill: '#F2EDE4' });
      },
      { w: 0.3, blend: 'alpha', at: [0, 0, 0.018] },
    );
    popIn(s, M, 0, 0.14);
    s.tl.to(P.rotation, { z: 0, duration: 0.55, ease: 'elastic.out(1, 0.35)' }, 0);
    // humming: the pendant trembles and pings out detection rings
    s.tl.to(D.position, { x: 0.012, duration: 0.022, yoyo: true, repeat: 15, ease: 'none' }, 0.18);
    for (const t of [0.2, 0.34]) s.at(t, () => s.fx.shockwave(worldOf(D, 0, 0, 0.02), { facing: 'camera', color: '#E5E5DC', radius: 0.55, duration: 0.4, thickness: 0.06, intensity: 1.5 }));
    s.at(0.2, () => s.fx.sfx('synergy_link', { volume: 0.35, rate: 0.8 }));
    // Aard: the sign flashes and a telekinetic gust blows out to the right
    const signAt = s.p(0.95, 0.15, 0.18);
    emblem(
      s,
      (c, w) => {
        const cx = w / 2;
        glow(c, '#FFFFFF', 18, () => {
          poly(c, [[cx - w * 0.3, w * 0.3], [cx + w * 0.3, w * 0.3], [cx, w * 0.82]], { stroke: '#FFFFFF', lineWidth: 10 });
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 10;
          c.beginPath();
          c.moveTo(cx, w * 0.12);
          c.lineTo(cx, w * 0.6);
          c.stroke();
        });
      },
      { t: 0.44, w: 0.55, at: signAt, color: '#9FD8FF', hold: 0.22 },
    );
    s.at(0.5, () => {
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.8 });
      s.fx.shockwave(signAt, { facing: 'camera', color: '#9FD8FF', radius: 0.9, duration: 0.35, thickness: 0.08, intensity: 2.2 });
      s.fx.shock(signAt, { strength: 0.018, radius: 0.35, duration: 0.4 });
      streaks(s, signAt, s.right, { count: 16, spread: [0.1, 0.3, 0.1], color: ['#CFEAFF', '#FFFFFF'], speed: [6, 11] });
      s.fx.burst({
        count: 8,
        at: signAt,
        spread: 0.1,
        velocity: { dir: s.right, cone: 0.5, speed: [1.5, 3] },
        life: [0.5, 0.8],
        size: [0.14, 0.26],
        endScale: 2,
        color: ['#B8C4CF', '#8E9AA6'],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.15, 0.25],
      });
      s.fx.light(signAt, { color: '#9FD8FF', intensity: 9, duration: 0.35 });
    });
    s.drop(M, 0.86, 0.2);
  },

  'zero-mmx': {
    // Zero — Mega Man X's "READY" blinks while the slab is still on its way…
    intro: (s) => {
      const h = word(s, 'READY', { t: 0.04, font: 'mono', weight: 800, fill: '#FFFFFF', stroke: '#1A3C8C', w: 0.95, hold: 0.42 });
      s.tl.to(h.mat, { opacity: 0.08, duration: 0.05, yoyo: true, repeat: 5, ease: 'steps(1)' }, 0.22);
    },
    // …then a red teleport beam drops beside it, lands with a ring, and the green Z-Saber rips its 3-hit combo.
    main: (s) => {
      const land = floorPt(s, -0.95, 0.25);
      s.at(0, () => {
        s.fx.sfx('mythic_laser', { volume: 0.3, rate: 2 });
        s.fx.beam(land.clone().addScaledVector(s.up, 2.6), land, { color: '#FF3B3B', width: 0.07, duration: 0.22, intensity: 3, attack: 0.04 });
      });
      s.at(0.1, () => {
        s.fx.shockwave(land, { color: '#FF6B6B', radius: 0.7, duration: 0.35, thickness: 0.08, intensity: 2.2 });
        sparks(s, land, { color: ['#FFFFFF', '#FF8A8A'], count: 14, speed: [1.5, 3.5] });
        s.fx.light(land, { color: '#FF3B3B', intensity: 9, duration: 0.3 });
      });
      // The hilt arrives in the beam first, then crosses behind the
      // glass. Forward / reverse / turning cuts all share the same wrist.
      const saber = stage(s, 0, 0, -0.162);
      const hand = pivot(s, saber, -0.94, -0.723, 0, -0.491);
      const z = parts(s, hand);
      const red = '*#CB333C', gilt = '*#FCBA3B', chrome = '*#C5CDDB';
      z.rod(chrome, [0, -0.374, 0], [0, 0.031, 0], 0.056, 0.068);
      z.rod(red, [0, -0.405, 0], [0, -0.291, 0], 0.039, 0.076);
      z.ring(gilt, [0, -0.298, 0], 0.074, 0.016).rotation.x = 1.571;
      z.rod('*#37374B', [0, -0.266, 0], [0, -0.081, 0], 0.065);
      for (let i = 0; i < 4; i++) z.ring(chrome, [0, -0.239 + i * 0.038, 0], 0.062, 0.009).rotation.x = 1.57;
      z.rod(red, [0, -0.08, 0], [0, 0.054, 0], 0.08, 0.109);
      z.ring(gilt, [0, 0.051, 0], 0.112, 0.017).rotation.x = 1.57;
      z.ball('+#75FC77', [0, -0.011, 0.091], [0.048, 0.046, 0.015]);
      const plasma = pivot(s, hand, 0, 0.06);
      const blade: [number, number][] = [[-0.058, 0], [0.068, 0], [0.116, 0.132], [0.136, 0.92], [0.054, 1.127], [-0.078, 1.274], [-0.016, 1.058]];
      z.part(shapeGeo(blade, 0.024, 0.005), glowMat(s, '#22F371', { intensity: 1.175, blend: 'alpha' }).material, [0.029, 0.636, 0], plasma);
      z.rod('+#B6FD9F', [0.006, 0, 0.029], [0.042, 1.05, 0.029], 0.026, 0.013, plasma);
      z.rod('+#B6FD9F', [0.042, 1.05, 0.029], [-0.055, 1.23, 0.029], 0.013, 0.003, plasma);
      plasma.scale.y = 0.001;
      popIn(s, hand, 0.075, 0.099, s.fit(1.011, 0.884));
      s.tl.to(plasma.scale, { y: 1, duration: 0.08, ease: 'power1.in' }, 0.102);
      s.tl.to(hand.position, { x: 0.819, y: -0.416, duration: 0.129, ease: 'sine.inOut' }, 0.101);
      s.tl.to(hand.rotation, { z: 0.341, duration: 0.097, ease: 'power2.in' }, 0.114);
      s.tl.to(hand.rotation, { z: -1.207, y: 0.521, duration: 0.103, ease: 'power2.inOut' }, 0.211);
      s.tl.to(hand.position, { y: 0.227, x: 0.708, duration: 0.112, ease: 'sine.inOut' }, 0.234);
      s.tl.to(hand.rotation, { z: -2.556, y: -0.288, duration: 0.11, ease: 'power2.inOut' }, 0.314);
      s.tl.to(hand.position, { y: -0.385, x: 0.846, z: 0.254, duration: 0.116, ease: 'power1.out' }, 0.395);
      s.tl.to(hand.rotation, { z: -0.175, y: 0.272, duration: 0.164, ease: 'power3.out' }, 0.424);
      s.tl.to(hand.rotation, { z: 0.249, y: -0.342, duration: 0.253, ease: 'sine.inOut' }, 0.601);
      s.tl.to(plasma.scale, { y: 0.001, duration: 0.138, ease: 'power2.inOut' }, 0.786);
      s.drop(saber, 0.883, 0.119);
      const hits = [
        { t: 0.2, x: 0.72, y: 0.25, a: 0.6, len: 1.3, w: 0.035, curve: 0.18 },
        { t: 0.3, x: 0.75, y: -0.05, a: -0.55, len: 1.4, w: 0.035, curve: -0.2 },
        { t: 0.42, x: 0.6, y: -0.25, a: 0.05, len: 2.0, w: 0.06, curve: 0.26 },
      ];
      hits.forEach((d, i) => {
        s.at(d.t, () => {
          const at = s.p(d.x + 0.285, d.y, -0.22);
          const tip = worldOf(plasma, 0.01, 1.142, 0.028);
          glint(s, tip, { color: '#91FAAD', size: 0.237, life: 0.118 });
          s.fx.slash(at, { angle: d.a, length: d.len, width: d.w, color: '#5CFF7A', duration: 0.245, intensity: 2.67, curve: d.curve });
          sparks(s, at, { color: ['#E4FFE8', '#5CFF7A'], count: 10, speed: [2, 4.5] });
          s.fx.light(at, { color: '#5CFF7A', intensity: 2.9 + i * 1.1, duration: 0.25 });
          if (i === 2) {
            s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.6 });
            s.fx.shake(0.12);
            s.fx.hitStop(0.03, 0.08);
          }
        });
      });
    },
  },

  // Carnage — glossy red symbiote tendrils lash out from behind the slab and spatter; a jagged white-fanged grin leers above it.
  carnage: (s) => {
    const goo = solidMat(s, '#B71C1C', { metal: 0.25, rough: 0.22, emissive: '#7A0A0A', emissiveIntensity: 1.3 });
    const T = [
      { a: 0.35, len: 1.0, ph: 0 },
      { a: 1.25, len: 0.85, ph: 1.3 },
      { a: 2.05, len: 0.95, ph: 2.1 },
      { a: 2.85, len: 1.05, ph: 0.7 },
      { a: -0.5, len: 0.95, ph: 1.8 },
      { a: -2.55, len: 1.0, ph: 2.6 },
    ];
    T.forEach((d, i) => {
      const st = { u: 0, w: 0 };
      const ca = Math.cos(d.a);
      const sa = Math.sin(d.a);
      const ox = ca * 0.45;
      const oy = sa * 0.72;
      // rebuilt root → tip every frame (full length while held), writhing; the root tucks behind the slab's edge
      const at = (f: number, out: THREE.Vector3) => {
        const u = st.u;
        const r = d.len * s.fit(1, 0.794) * u * f;
        const wig = (Math.sin(f * 7 + d.ph + st.w) * 0.14 + Math.cos(f * 15 - st.w) * 0.038) * u * f;
        s.p(ox + ca * r - sa * wig, oy + sa * r + ca * wig, -0.08 + 0.13 * Math.min(1, r / 0.25), out);
      };
      s.tl.to(st, { u: 1, duration: 0.28, ease: 'power2.out' }, i * 0.025);
      s.tl.to(st, { w: 8, duration: 0.82, ease: 'none' }, 0);
      s.tl.to(st, { u: 0.35, duration: 0.25, ease: 'power2.in' }, 0.55);
      s.drop(rope(s, { n: 29, width: 0.188, taper: 0.89, mat: goo, at, side: dirOf(s, -sa, ca) }), 0.82, 0.15);
      const vein = solidMat(s, '#501122', { rough: 0.21, metal: 0.22, emissive: '#340F1D', emissiveIntensity: 0.79 });
      const thread = dirOf(s, -sa, ca);
      s.drop(rope(s, { n: 28, width: 0.047, taper: 0.85, mat: vein, side: thread, at(f, v) {
        at(f, v);
        v.addScaledVector(thread, Math.sin(f * 12 - d.ph - st.w) * (1 - f) * 0.054).addScaledVector(s.toCam, 0.016);
      }}), 0.82, 0.15);
      // The outer strands form scythe blades. Follow the actual tangent
      // at the tip, even on the way back into the symbiote.
      if (i !== 1 && i !== 2) {
        const hook = stage(s, 0, 0);
        const sink = pivot(s, hook);
        const nails = parts(s, sink);
        const side = i === 3 || i === 5 ? -1 : 1;
        const axe = i < 4;
        const profile: [number, number][] = axe
          ? [[-0.134, 0], [0.127, 0.164], [0.203, 0.282], [0.264, 0.178], [0.282, 0.04], [0.227, -0.164], [0.1, -0.27], [0.137, -0.118]]
          : [[-0.175, 0.017], [0.137, 0.064], [0.317, 0.136], [0.151, -0.031], [0.033, -0.069]];
        const flesh = nails.cut('#AA1631', axe ? [0.074, 0.006, 0] : [0.071, 0.033, 0], profile, 0.044);
        nails.cut('*#34182B', [0, 0, 0.025], profile, 0.024, flesh).scale.set(0.835, 0.812, 1);
        nails.rod('#EA3341', [-0.102, 0.023, 0.049], [0.18, axe ? 0.051 : 0.047, 0.047], 0.034, 0.005);
        const tangent = new THREE.Vector3(), base = new THREE.Vector3();
        const lash = () => {
          at(1, hook.position);
          at(0.804, base);
          tangent.subVectors(hook.position, base);
          sink.rotation.z = Math.atan2(tangent.dot(s.up), tangent.dot(s.right));
          sink.rotation.x = side * (0.32 + Math.sin(st.w * 1.22 + i) * 0.46);
        };
        lash();
        popIn(s, sink, 0.096 + i * 0.025, 0.14, s.fit(1, 0.823));
        s.tl.to({}, { duration: 0.863, onUpdate: lash }, 0);
        s.tl.to(sink.scale, { x: 0.024, y: 0.024, z: 0.024, duration: 0.224, ease: 'power1.in' }, 0.598);
        s.drop(hook, 0.751, 0.073);
      }
      s.at(0.26 + i * 0.025, () =>
        s.fx.burst({
          count: 5,
          at: s.p(ox + ca * d.len * s.fit(1, 0.794), oy + sa * d.len * s.fit(1, 0.794), 0.05),
          spread: 0.04,
          velocity: { dir: dirOf(s, ca, sa), cone: 0.8, speed: [0.8, 2] },
          life: [0.4, 0.7],
          size: [0.02, 0.045],
          color: ['#8E0E0E', '#D32F2F'],
          gravity: 5,
          drag: 1,
          shape: 'dot',
          blend: 'alpha',
          intensity: 0.95,
        }),
      );
    });
    s.at(0, () => s.fx.sfx('vfx_shadow', { volume: 0.4, rate: 1.4 }));
    s.at(0.04, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.6 }));
    const visage = stage(s, 0, 1.172, -0.062);
    const snarl = pivot(s, visage);
    const teeth = parts(s, snarl);
    const lips = pivot(s, snarl, 0, 0.045);
    const mandible = pivot(s, snarl, 0, -0.086);
    const throat = teeth.ball('#160812', [0, -0.046, -0.104], [0.492, 0.122, 0.15]);
    const crimson = '*#AA1834', enamel = '#F9E6C7';
    for (let i = -7; i <= 7; i++) {
      const t = i / 7;
      const z = 0.079 - t * t * 0.193;
      const h = Math.abs(i) === 5 ? 0.139 : 0.075 + (i % 3) * 0.009;
      const x = t * 0.481;
      const y = t * t * 0.074;
      const y2 = -0.078 + 0.141 * t * t;
      teeth.ball(crimson, [x, y, z], [0.058, 0.043, 0.039], lips);
      teeth.ball('#792038', [x, y2, z - 0.035], [0.047, 0.031, 0.031], mandible);
      teeth.rod(enamel, [x, y, z + 0.014], [x - t * 0.033, y - h, z + 0.034], 0.029, 0.001, lips);
      teeth.rod('#E5E5D6', [x + 0.014, y2, z - 0.026], [x - t * 0.043, y2 + h * 0.85, z + 0.01], 0.024, 0.002, mandible);
    }
    for (const d of [-1, 1]) {
      const eye = pivot(s, lips, 0.244 * d, 0.167, -0.026);
      eye.scale.x = d;
      teeth.cut('#380F24', [0, 0, 0], [[-0.191, -0.074], [0.17, 0.114], [0.146, 0.032], [0.24, 0.079], [0.123, -0.071], [-0.113, -0.129]], 0.046, eye);
      teeth.cut('#F5FAFF', [-0.008, -0.007, 0.031], [[-0.15, -0.056], [0.156, 0.082], [0.105, 0], [0.185, 0.029], [0.097, -0.053], [-0.101, -0.09]], 0.022, eye);
      s.tl.to(eye.rotation, { z: d * 0.252, duration: 0.157, ease: 'sine.inOut' }, 0.407);
      s.tl.to(eye.scale, { y: 0.503, duration: 0.131, repeat: 1, yoyo: true }, 0.42);
    }
    popIn(s, snarl, 0.178, 0.129, s.fit(1.197, 1.066));
    snarl.rotation.set(0.271, -0.733, 0.241);
    s.tl.to(snarl.rotation, { z: -0.043, y: 0.1, x: -0.047, duration: 0.199, ease: 'power1.inOut' }, 0.207);
    s.tl.to(snarl.rotation, { z: 0.06, y: 0.647, duration: 0.25, ease: 'sine.in' }, 0.547);
    mandible.position.y = -0.16;
    s.tl.to(mandible.position, { y: 0.004, duration: 0.069, ease: 'power3.in' }, 0.271);
    s.tl.to(mandible.position, { y: -0.079, duration: 0.197, ease: 'elastic.out(1,0.64)' }, 0.34);
    s.tl.to(throat.scale, { y: 0.074, duration: 0.078, yoyo: true, repeat: 1 }, 0.264);
    s.drop(visage, 0.719, 0.152);
  },

  // Deathstroke — a sniper laser finds the slab and a reticle cinches onto it (LOCK); then his split orange/black mask, one eye glinting.
  deathstroke: (s) => {
    const R = sprite(s, {
      w: 2.15,
      px: 512,
      color: '#FF8F00',
      opacity: 0,
      at: s.p(0, 0, 0.3),
      draw: (c, w) => {
        const cx = w / 2;
        const r = w * 0.44;
        c.strokeStyle = '#FFFFFF';
        c.lineWidth = 4;
        c.beginPath();
        c.arc(cx, cx, r, 0, TAU);
        c.stroke();
        c.lineWidth = 2;
        c.setLineDash([14, 10]);
        c.beginPath();
        c.arc(cx, cx, r * 0.92, 0, TAU);
        c.stroke();
        c.setLineDash([]);
        c.lineWidth = 5;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          c.beginPath();
          c.moveTo(cx + Math.cos(a) * r * 1.08, cx + Math.sin(a) * r * 1.08);
          c.lineTo(cx + Math.cos(a) * r * 0.84, cx + Math.sin(a) * r * 0.84);
          c.stroke();
        }
      },
    });
    s.tl.set(R.mat, { opacity: 0.85 }, 0);
    s.tl.fromTo(R.obj.scale, { x: 1.6, y: 1.6, z: 1.6 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power3.out', immediateRender: false }, 0);
    s.tl.fromTo(R.mesh.rotation, { z: -0.7 }, { z: 0, duration: 0.3, ease: 'power3.out', immediateRender: false }, 0);
    s.tl.to(R.mat.color, { r: 1, g: 0.12, b: 0.08, duration: 0.05 }, 0.3);
    s.tl.to(R.obj.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.06, yoyo: true, repeat: 1 }, 0.3);
    s.drop(R.obj, 0.58, 0.18);
    const dot = s.p(0.435, 0.64, 0.112);
    const lock = stage(s, 1.16, -0.36, 0.075);
    const marks = parts(s, lock);
    for (let i = 0; i < 4; i++) {
      const dash = marks.box('+#FC733E', [i * 0.087 - 0.13, 0, 0], [0.049, 0.168, 0.012]);
      dash.rotation.z = -0.5;
      popIn(s, dash, 0.06 + 0.071 * i, 0.079);
    }
    s.drop(lock, 0.49, 0.16);
    s.at(0, () => {
      s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.8 });
      s.fx.beam(s.p(2.0, 1.05, 0.45), dot, { color: '#FF2A1A', width: 0.012, duration: 0.5, intensity: 3, attack: 0.03 });
      glint(s, dot, { color: '#FF4A3A', size: 0.16, life: 0.5 });
    });
    s.at(0.3, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 1.6 });
      s.fx.light(s.p(0.65, 0.22, -0.07), { color: '#FF5A1A', intensity: 6, duration: 0.3 });
    });
    // The two shells interlock over the reticle. The closed side of the
    // helmet is intentionally blank, with a riveted plate over the temple.
    const helmet = stage(s, s.fit(-1.049, -0.865), 0.365, 0.13);
    const casque = pivot(s, helmet);
    const mask = parts(s, casque);
    const outline = [[0.008, -0.389], [0.117, -0.358], [0.192, -0.281], [0.273, -0.148],
      [0.303, 0.092], [0.267, 0.242], [0.208, 0.324], [0.112, 0.374], [0, 0.393]].map(([r, y]) => new THREE.Vector2(r, y));
    for (const d of [-1, 1]) {
      const cheek = pivot(s, casque);
      cheek.scale.x = d;
      const side = d < 0 ? '*#F68433' : '*#34364C';
      const bevel = d < 0 ? '*#A44820' : '*#1C2233';
      mask.part(new THREE.LatheGeometry(outline, 22, 0, Math.PI), side, [0, 0, 0], cheek);
      const plate = mask.cut(bevel, [0.196, -0.104, 0.189], [[0.033, -0.1], [0.166, 0.021], [0.221, -0.012], [0.199, -0.091], [0.066, -0.189]], 0.03, cheek);
      plate.rotation.y = 0.813;
      mask.rod(bevel, [0.039, -0.276, 0.209], [0.18, -0.173, 0.21], 0.016, 0.008, cheek);
      mask.rod('*#B0A6A1', [0.033, -0.244, 0.224], [0.137, -0.185, 0.224], 0.004, 0.005, cheek);
      const ear = mask.ball(bevel, [0.288, 0.026, -0.019], [0.028, 0.137, 0.099], cheek);
      ear.rotation.z = -0.12;
      for (let i = 0; i < 3; i++) mask.ball('*#B69B7A', [0.224 + i * 0.017, 0.192 - i * 0.067, 0.163], [0.013, 0.013, 0.013], cheek);
      if (d < 0) {
        const socket = mask.cut('#180E18', [0.14, 0.035, 0.271], [[-0.13, -0.02], [0.126, 0.077], [0.092, -0.023], [-0.074, -0.069]], 0.051, cheek);
        socket.rotation.y = 0.517;
        const iris = mask.ball('+#FFD19C', [0.005, -0.004, 0.036], [0.076, 0.012, 0.01], socket);
        iris.rotation.z = 0.338;
        s.at(0.561, () => glint(s, iris.getWorldPosition(new THREE.Vector3()), { color: '#FFD08A', size: 0.261 }));
      } else {
        const blind = mask.cut('*#424656', [0.141, 0.044, 0.267], [[-0.131, -0.002], [0.129, 0.104], [0.111, -0.006], [-0.092, -0.065]], 0.032, cheek);
        blind.rotation.y = 0.524;
      }
      cheek.position.x = d * 0.352;
      cheek.rotation.y = d * 0.913;
      s.tl.to(cheek.position, { x: 0, duration: 0.199, ease: 'power2.inOut' }, 0.184);
      s.tl.to(cheek.rotation, { y: 0, duration: 0.211, ease: 'power2.out' }, 0.172);
    }
    popIn(s, casque, 0.162, 0.178, s.fit(1.123, 0.96), 'power2.out');
    casque.rotation.y = -0.844;
    s.tl.to(casque.rotation, { y: 0.349, x: -0.077, duration: 0.394, ease: 'power2.out' }, 0.33);
    s.tl.to(casque.rotation, { y: 1.561, z: 0.201, duration: 0.204, ease: 'power2.in' }, 0.771);
    s.drop(helmet, 0.832, 0.15);
  },

  // Obi-Wan — the blue saber hums on in a Soresu guard and bats three blaster bolts away; then, of course: "Hello there."
  'obi-wan-kenobi': (s) => {
    const guardX = s.fit(1.077, 0.892);
    const S = stage(s, guardX, -0.407, 0.103);
    const pv = pivot(s, S, 0, 0, 0, 0.37);
    const ls = lightsaber(s, pv, '#29B6F6', 1.101, 2.45, 0.511);
    const handle = parts(s, pv);
    const steel = '*#C5CDDB', black = '*#242632', copper = '*#C4824B';
    handle.rod(black, [0, -0.321, 0], [0, -0.064, 0], 0.045, 0.042);
    handle.rod(copper, [0, -0.078, 0], [0, -0.009, 0], 0.04, 0.033);
    handle.rod(steel, [0, -0.028, 0], [0, 0.009, 0], 0.046, 0.081);
    handle.rod(steel, [0, -0.374, 0], [0, -0.321, 0], 0.072, 0.053);
    for (let i = 0; i < 6; i++) handle.ring('*#616879', [0, -0.098 - i * 0.027, 0], 0.046, 0.009).rotation.x = 1.571;
    handle.box(steel, [0, -0.256, 0.04], [0.074, 0.089, 0.037]);
    handle.box(copper, [0, -0.248, 0.062], [0.045, 0.058, 0.01]);
    handle.box('+#6CC6FF', [0.026, -0.203, 0.049], [0.017, 0.02, 0.009]);
    const probe = stage(s, 0, 0, 0);
    const remote = pivot(s, probe);
    const drone = parts(s, remote);
    const dome = '*#E0D9C9';
    drone.ball(dome, [0, 0, 0], [0.18, 0.18, 0.18]);
    drone.rod(black, [0, -0.032, 0], [0, 0.032, 0], 0.184);
    for (const sign of [-1, 1]) {
      drone.ring(steel, [0, sign * 0.036, 0], 0.176, 0.009).rotation.x = 1.571;
      drone.ring('*#606674', [0, sign * 0.121, 0], 0.133, 0.007).rotation.x = 1.571;
    }
    const rotor = pivot(s, remote);
    for (let i = 0; i < 7; i++) {
      const o = pivot(s, rotor);
      o.rotation.y = TAU * i / 7;
      drone.box('*#78624F', [0, 0, 0.183], [0.066, 0.053, 0.008], o);
      drone.ball('+#F34229', [0, 0, 0.193], [0.019, 0.017, 0.008], o);
      drone.ball(black, [0, 0.078, 0.148], [0.048, 0.043, 0.022], o);
      drone.ball(steel, [0, 0.078, 0.165], [0.028, 0.026, 0.015], o);
      drone.ball(black, [0, -0.132, 0.106], [0.036, 0.034, 0.018], o);
    }
    const radius = s.fit(1.04, 0.819);
    const track = [
      { x: s.fit(1.527, 1.102), y: 0.848, t: 0.16, f: 0.75, out: dirOf(s, 0.15, 1, 0.2) },
      { x: s.fit(1.761, 1.193), y: 0.272, t: 0.28, f: 0.45, out: dirOf(s, 0.874, -0.782, 0.3) },
      { x: s.fit(1.647, 1.133), y: 0.716, t: 0.38, f: 0.62, out: dirOf(s, 1, -0.3, 0.4) },
    ];
    const shots = track.map(d => ({ ...d, from: s.p(d.x, d.y, 0.159) }));
    probe.position.copy(s.p(1.238, 1.42, 0.081));
    popIn(s, remote, 0, 0.176, radius);
    s.tl.to(rotor.rotation, { y: 4.12, duration: 0.631, ease: 'sine.inOut' }, 0);
    s.tl.to(remote.rotation, { x: 0.34, z: 0.519, duration: 0.162, ease: 'power1.inOut' }, 0);
    s.tl.to(remote.rotation, { x: -0.2, z: -0.372, duration: 0.219, ease: 'sine.inOut' }, 0.162);
    s.tl.to(ls.blade.scale, { y: 1, duration: 0.12, ease: 'power2.out' }, 0.02);
    s.tl.to(ls.blade.scale, { y: 0.001, duration: 0.1, ease: 'power2.in' }, 0.84);
    s.at(0.02, () => {
      s.fx.sfx('mythic_laser', { volume: 0.3, rate: 0.75 });
      s.fx.light(s.p(0.92, 0, -0.026), { color: '#29B6F6', intensity: 4.5, duration: 0.8 });
    });
    const makeBolt = () => glowMat(s, '#FF3B30', { intensity: 3.2 }).material;
    shots.forEach((d, i) => {
      const guard = 0.37 + (i % 2 ? -0.22 : 0.14);
      const start = i ? shots[i - 1]!.t : 0;
      const { x, y, z } = d.from;
      s.tl.to(probe.position, { x, y, z, duration: d.t - start, ease: 'sine.inOut' }, start);
      s.at(d.t, () => glint(s, d.from.clone().addScaledVector(s.right, -0.117), { color: '#FC4633', size: 0.262, life: 0.082 }));
      const hit = worldOf(S, -Math.sin(guard) * d.f * 1.101, Math.cos(guard) * d.f * 1.101, 0);
      if (i === 2) d.out.subVectors(d.from, hit).normalize();
      const bolt = prop(s, new THREE.CylinderGeometry(0.013, 0.013, 0.26, 8), makeBolt());
      bolt.quaternion.setFromUnitVectors(Y_AXIS, hit.clone().sub(d.from).normalize());
      fly(s, bolt, {
        from: d.from,
        to: hit,
        t: d.t,
        dur: 0.07,
        ease: 'none',
        onArrive: () => {
          bolt.quaternion.setFromUnitVectors(Y_AXIS, d.out);
          sparks(s, hit, { color: ['#FFFFFF', '#9FE3FF', '#FF8A80'], count: 12, speed: [2, 4.5] });
          s.fx.light(hit, { color: '#9FE3FF', intensity: 2.8, duration: 0.15 });
        },
      });
      fly(s, bolt, { from: hit, to: i === 2 ? d.from : hit.clone().addScaledVector(d.out, 2.4), t: d.t + 0.07, dur: i === 2 ? 0.071 : 0.12, ease: 'none' });
      s.tl.to(pv.rotation, { z: guard, duration: 0.04, yoyo: true, repeat: 1 }, d.t + 0.03);
      s.drop(bolt, d.t + (i === 2 ? 0.141 : 0.2), 0.02);
    });
    s.at(0.23, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2 }));
    s.at(0.521, () => {
      const ext = shots[2]!.from;
      sparks(s, ext, { color: ['#F7D9A4', '#78D5FF'], count: 15, speed: [1.71, 3.19] });
      smoke(s, ext, { color: ['#747A92', '#CCDEEF'], count: 5, spread: 0.102, opacity: [0.19, 0.31], life: [0.221, 0.357] });
    });
    const deck = s.p(s.fit(1.719, 1.094), -0.843, 0.16);
    s.tl.to(probe.position, { x: deck.x, y: deck.y, z: deck.z, duration: 0.319, ease: 'power2.in' }, 0.524);
    s.tl.to(remote.rotation, { z: -4.264, x: -1.883, duration: 0.304, ease: 'none' }, 0.528);
    s.drop(probe, 0.721, 0.124);
    word(s, 'Hello there.', { t: 0.5, at: s.p(-0.2, 1.15, 0.05), font: 'serif', italic: true, weight: 700, fill: '#F2EDE4', halo: '#29B6F6', w: 1.35, hold: 0.4 });
    s.drop(S, 0.96, 0.05);
  },

  // Wolverine — SNIKT! three adamantium claws spring from his fist beside the slab, then rake three parallel cuts across the frame.
  wolverine: (s) => {
    const S = stage(s, 0.8, -0.48, 0.16);
    const fist = pivot(s, S, 0, 0, 0, -0.45);
    const steel = solidMat(s, '#DCE1E8', { metal: 0.98, rough: 0.15, emissive: '#CED3DE', emissiveIntensity: 0.42 });
    for (const x of [-0.075, 0, 0.075]) extrude(s, pivot(s, fist, x, 0, 0, -x * 0.8), bladePts(0.791, 0.062, 0.063, 0.169, 0.35), steel, 0.018, 0.003);
    const gauntlet = parts(s, S);
    const cuff = new THREE.Group();
    cuff.rotation.z = -0.45;
    S.add(cuff);
    gauntlet.box('#172D66', [0, -0.096, 0], [0.316, 0.18, 0.176], cuff);
    gauntlet.box('#E3A324', [0, -0.174, 0.04], [0.345, 0.091, 0.108], cuff);
    for (let i = 0; i < 4; i++) {
      const dx = 0.079 * (i - 1.5);
      gauntlet.ball('#334F9D', [dx, -0.029, 0.064], [0.04, 0.061, 0.061], cuff);
    }
    popIn(s, cuff, 0, 0.069);
    fist.scale.set(1, 0.001, 1);
    s.tl.to(fist.scale, { y: 1, duration: 0.07, ease: 'power4.out' }, 0);
    s.tl.to(fist.scale, { y: 0.001, duration: 0.07, ease: 'power3.in' }, 0.62);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 2 }));
    s.at(0.08, () => {
      for (const x of [-0.075, 0, 0.075]) glint(s, worldOf(fist, x - 0.05, 0.77, 0.02), { size: 0.16 });
      sparks(s, worldOf(fist, 0, 0.04, 0), { color: ['#FFFFFF', '#FFC20E'], count: 10, speed: [1.5, 3] });
      s.fx.light(worldOf(fist, 0, 0.3, 0.1), { color: '#FFE7A0', intensity: 6, duration: 0.3 });
    });
    word(s, 'SNIKT!', { t: 0.04, at: s.p(1.09, 0.794, 0.07), font: 'display', weight: 900, skew: -0.2, fill: '#FFC20E', stroke: '#2B3990', w: 0.9, hold: 0.36 });
    s.at(0.3, () => {
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.4 });
      const a = -1.0;
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      for (let k = -1; k <= 1; k++) {
        const at = s.p(-0.88 + nx * k * 0.14, 0.12 + ny * k * 0.14, 0.24);
        s.fx.slash(at, { angle: a, length: 1.35, width: 0.028, color: '#FFF3C4', duration: 0.3, intensity: 3.6, delay: (k + 1) * 0.025 });
        sparks(s, at, { color: ['#FFFFFF', '#FFC20E'], count: 8, speed: [2, 4], dir: dirOf(s, Math.cos(a), Math.sin(a)), cone: 0.6 });
      }
      s.fx.shake(0.12);
    });
    s.drop(S, 0.74, 0.04);
  },

  /* ═══ EPIC — small set pieces ═══ */

  // Guts — the Dragonslayer, a heap of raw iron, swings over his shoulder and buries itself in the pedestal; the Brand of Sacrifice bleeds above.
  guts: (s) => {
    const G = stage(s, 0.361, 0.06, -0.164);
    const pv = pivot(s, G, 0, 0, 0, 0.75);
    const iron = parts(s, pv);
    const target = floorPt(s, s.fit(0.976, 0.897), 0.196);
    const angle = -3.05;
    // The guard comes to rest one blade length from the impact point.
    // Use this same point for the bevel, hot chips and crack on the disc.
    const planted = target.clone().addScaledVector(s.right, Math.sin(angle) * 1.951).addScaledVector(s.up, -Math.cos(angle) * 1.951);
    const polish = solidMat(s, '#B1B6BE', { metal: 0.823, rough: 0.261, emissive: '#758096', emissiveIntensity: 0.672 });
    const black = solidMat(s, '#2B2C32', { metal: 0.755, rough: 0.417, emissive: '#232329' });
    extrude(s, pv, [[-0.18, 0.019], [0.18, 0.019], [0.18, 1.753], [0.023, 2.017], [-0.18, 1.748]], polish, 0.085, 0.008);
    extrude(s, pv, [[-0.124, 0.026], [0.122, 0.026], [0.122, 1.728], [0.016, 1.91], [-0.124, 1.731]], black, 0.101, 0.006);
    for (let i = 0; i < 13; i++) {
      const dir = i % 2 ? 1 : -1;
      const y = 0.102 + 0.113 * i;
      iron.rod('*#B6A493', [dir * 0.16, y, 0.054], [dir * (0.008 + s.rng() * 0.091), y + 0.079 * s.rng(), 0.058], 0.006, 0.001);
    }
    iron.box('*#494A4C', [0, 0.019, 0], [0.45, 0.097, 0.137]);
    iron.rod('#322521', [0, -0.482, 0], [0, 0, 0], 0.043);
    for (let i = 0; i < 9; i++) iron.ring('#8C6955', [0, -0.054 - 0.046 * i, 0], 0.039, 0.011).rotation.x = 1.33;
    iron.ball('*#7C7567', [0, -0.479, 0], [0.06, 0.048, 0.06]);
    for (const dir of [-1, 1]) iron.ball('*#AA9782', [dir * 0.143, 0.023, 0.078], [0.021, 0.021, 0.011]);
    const chain = pivot(s, pv, -0.201, 0.021, 0.059);
    let loop = chain;
    for (let j = 0; j < 5; j++) {
      loop = pivot(s, loop, 0, 0.069, 0);
      const link = iron.ring('*#AA9371', [0, -0.023, 0], 0.038, 0.012, loop);
      link.rotation.y = j % 2 ? 1.149 : 0.147;
      link.scale.y = 1.347;
      s.tl.to(loop.rotation, { z: 0.467, duration: 0.144 }, 0.141 + j * 0.018);
      s.tl.to(loop.rotation, { z: -0.364, duration: 0.156, ease: 'power2.out' }, 0.316 + j * 0.014);
      s.tl.to(loop.rotation, { z: 0.052, duration: 0.353, ease: 'sine.inOut' }, 0.486 + j * 0.013);
    }
    // the swing: a smooth heavy arc swept behind the blade, rebuilt from the blade angle every frame
    const swing = glowMat(s, '#C23A2A', { intensity: 1.6, opacity: 0 });
    const arcPt = (f: number, out: THREE.Vector3) => {
      const th = pv.rotation.z + f * Math.min(1.5, Math.max(0, 1.0 - pv.rotation.z));
      worldOf(G, -Math.sin(th) * 1.6, Math.cos(th) * 1.6, 0.04, out);
    };
    const arc = rope(s, { n: 20, width: 0.5, taper: 0.85, mat: swing.material, at: arcPt });
    s.tl.set(swing.opacity, { value: 0.75 }, 0.12);
    s.drop(arc, 0.3, 0.18);
    popIn(s, G, 0, 0.12);
    s.tl.to(pv.rotation, { z: 1.0, duration: 0.12, ease: 'power2.out' }, 0);
    s.tl.to(G.position, { x: planted.x, y: planted.y, z: planted.z, duration: 0.195, ease: 'power1.inOut' }, 0.105);
    s.tl.to(pv.rotation, { z: angle, duration: 0.18, ease: 'power2.in' }, 0.12);
    s.tl.to(pv.rotation, { z: angle - 0.032, duration: 0.048, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.3);
    s.at(0.12, () => s.fx.sfx('card_whoosh', { volume: 0.5, rate: 0.5 }));
    s.at(0.3, () => {
      const hit = target;
      s.fx.sfx('mythic_punch', { volume: 0.5, rate: 0.7 });
      s.fx.shake(0.24);
      s.fx.hitStop(0.045, 0.06);
      s.fx.fov(2);
      sparks(s, hit, { color: ['#FFD08A', '#FF7A3A'], count: 26, speed: [2.5, 6], cone: 1.3 });
      shards(s, hit, { color: ['#CFC7B8', '#8E877C', '#4A4A52'], count: 16, speed: [1.5, 3.5] });
      smoke(s, hit, { count: 10, color: ['#7E776D', '#5A544C'], size: [0.25, 0.45] });
      s.fx.crack(hit, { color: '#C2261E', radius: 0.55, duration: 0.8, intensity: 1.8 });
      s.fx.light(hit, { color: '#FF6A3A', intensity: 16, duration: 0.45 });
    });
    const brandAt = s.p(-0.05, 1.12, -0.02);
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        glow(c, '#FF2020', 16, () => {
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = w * 0.05;
          c.beginPath();
          c.moveTo(cx, h * 0.88);
          c.lineTo(cx, h * 0.3);
          c.moveTo(cx, h * 0.42);
          c.quadraticCurveTo(cx - w * 0.28, h * 0.3, cx - w * 0.24, h * 0.08);
          c.moveTo(cx, h * 0.42);
          c.quadraticCurveTo(cx + w * 0.28, h * 0.3, cx + w * 0.24, h * 0.08);
          c.moveTo(cx - w * 0.2, h * 0.62);
          c.quadraticCurveTo(cx, h * 0.72, cx + w * 0.2, h * 0.62);
          c.stroke();
          c.fillStyle = '#FFFFFF';
          for (const [dx, dy] of [[0, 0.93], [-0.2, 0.68], [0.2, 0.7]] as const) {
            c.beginPath();
            c.ellipse(cx + dx * w, dy * h, w * 0.022, h * 0.03, 0, 0, TAU);
            c.fill();
          }
        });
      },
      { t: 0.42, w: 0.48, aspect: 1.15, at: brandAt, color: '#FF2A2A', hold: 0.4, drift: 1.06 },
    );
    s.at(0.42, () => s.fx.light(brandAt, { color: '#FF2020', intensity: 6, duration: 0.5 }));
    s.at(0.5, () =>
      s.fx.burst({
        count: 10,
        at: s.p(-0.05, 0.92, 0),
        spread: [0.08, 0.02, 0.02],
        velocity: { dir: [0, -1, 0], cone: 0.15, speed: [0.2, 0.6] },
        life: [0.5, 0.8],
        size: [0.02, 0.035],
        color: ['#8B0000', '#B71C1C'],
        gravity: 4,
        drag: 0.5,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.95,
        delay: [0, 0.3],
      }),
    );
    s.drop(G, 0.92, 0.25);
  },

  // Ichigo — Zangetsu rises behind him in black reiatsu, swings, and hurls a black-and-red crescent: GETSUGA TENSHŌ!
  'ichigo-kurosaki': (s) => {
    const Z = stage(s, s.fit(0.95, 0.796), -0.4, -0.361);
    const pv = pivot(s, Z, 0, -0.7, 0, 0);
    const edge = solidMat(s, '#E7EDF3', { metal: 0.87, rough: 0.17, emissive: '#A8C6CF', emissiveIntensity: 0.68 });
    const spine = solidMat(s, '#17182A', { metal: 0.84, rough: 0.37, emissive: '#1C1C29' });
    extrude(s, pv, [[-0.117, 0], [0.137, 0.057], [0.171, 1.144], [-0.019, 1.443], [-0.126, 1.337]], edge, 0.034, 0.006);
    extrude(s, pv, [[-0.122, 0.006], [0.082, 0.055], [0.096, 1.142], [-0.021, 1.426], [-0.124, 1.338]], spine, 0.049, 0.006);
    const ribbon = strand(s, pv, solidMat(s, '#F5EEE4', { metal: 0, rough: 0.72, emissive: '#AB8779' }), 18);
    const wrap = parts(s, pv);
    for (let i = 0; i < 7; i++) wrap.ring('#9A8170', [-0.01, -0.041 - i * 0.044, 0], 0.034, 0.006).rotation.x = 1.25;
    const charge = glowMat(s, '#F72138', { intensity: 1.64, opacity: 0 });
    const cut = wrap.part(new THREE.CylinderGeometry(0.002, 0.013, 1.076, 6), charge.material, [0.122, 0.599, 0.036]);
    cut.rotation.z = -0.025;
    s.tl.to(charge.opacity, { value: 1, duration: 0.164, repeat: 1, yoyo: true }, 0.189);
    const swing = { t: 0 };
    const wave = () => {
      for (let i = 0; i < ribbon.pts.length; i++) {
        const u = i / 18;
        const lag = THREE.MathUtils.smoothstep(swing.t - 0.149 * u, 0.317, 0.421);
        ribbon.pts[i]!.set(-0.016 + u * (0.117 * Math.sin(swing.t * 24 - 6 * u) + 0.224 * (2 * lag - 1)),
          -0.416 - u * (0.291 - 0.091 * lag), 0.116 * Math.sin(u * 5 + swing.t * 13) * u);
      }
      ribbon.bend(0.022);
    };
    wave();
    s.tl.to(swing, { t: 0.911, duration: 0.911, onUpdate: wave, ease: 'none' }, 0);
    prop(s, new THREE.CylinderGeometry(0.032, 0.032, 0.34, 10), solidMat(s, '#EDEDE8', { metal: 0, rough: 0.9 }), [-0.01, -0.18, 0], pv);
    prop(s, new THREE.TorusGeometry(0.05, 0.012, 6, 16), solidMat(s, '#B8BCC2', { metal: 0.9, rough: 0.3 }), [-0.01, -0.39, 0], pv);
    s.tl.to(pv.position, { y: 0, duration: 0.18, ease: 'power3.out' }, 0);
    s.tl.to(pv.rotation, { z: s.fit(-0.49, -0.265), duration: 0.12, ease: 'power2.out' }, 0.16);
    s.tl.to(pv.rotation, { z: 1.142, y: s.fit(-0.141, -0.396), duration: 0.09, ease: 'power2.in' }, 0.28);
    s.tl.to(pv.rotation, { z: -0.278, y: s.fit(0.29, 0.458), duration: 0.332, ease: 'power2.out' }, 0.417);
    s.at(0.15, () => {
      s.fx.burst({
        count: 16,
        at: s.p(0.95, 0.15, -0.05),
        spread: [0.25, 0.4, 0.1],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.6] },
        life: [0.5, 0.9],
        size: [0.18, 0.34],
        endScale: 1.8,
        color: ['#0B0B0E', '#2A0806'],
        gravity: -0.8,
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.6, 0.85],
        spin: [-1, 1],
      });
      embers(s, s.p(0.9, -0.3, -0.1), { color: ['#FF3B1F', '#FF7A1A'], count: 16, spread: 0.35 });
    });
    s.at(0.28, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 0.8 }));
    // The cutting edge releases a black crescent along the same diagonal
    // as the two red strokes of the entrance. The tips taper to a single
    // vertex on each end, with an incandescent band along the leading rim.
    const cres = stage(s, 0.986, 0.807, -0.317);
    const moon = parts(s, cres);
    const edgeLine = (r: number, x: number, span: number): Pt[] => Array.from({ length: 28 }, (_, i) => {
      const t = i / 27;
      return [x - r * Math.sin(Math.PI * t), (t - 0.5) * span];
    });
    const rim = edgeLine(0.315, 0.157, 1.24);
    const back = edgeLine(0.145, 0.157, 1.24);
    extrude(s, cres, [...rim, ...back.slice(1, -1).reverse()], solidMat(s, '#0B0B11', { metal: 0.229, rough: 0.791 }), 0.047, 0);
    for (const [radius, color] of [[0.033, '+#E71C27'], [0.011, '+#FFE7EB']] as const) {
      const curve = new THREE.CatmullRomCurve3(rim.map(([x, y]) => new THREE.Vector3(x, y, 0.067 - radius)));
      moon.part(new THREE.TubeGeometry(curve, 29, radius, 6), color, [0, 0, 0]);
    }
    cres.rotation.z = 0.441;
    cres.scale.setScalar(0.001);
    const origin = s.p(0.986, 0.807, -0.317);
    const dest = s.p(-2.342, -0.796, -0.238);
    fly(s, cres, { from: origin, to: dest, t: 0.297, dur: 0.327, ease: 'power1.inOut',
      trail: { color: '#B8192B', width: 0.146, intensity: 1.24, length: 8 } });
    popIn(s, cres, 0.291, 0.131, 0.89, 'power2.out');
    s.tl.to(cres.scale, { x: 1.635, y: 1.635, z: 1.635, duration: 0.198, ease: 'power2.in' }, 0.422);
    s.drop(cres, 0.581, 0.119);
    s.at(0.36, () => {
      s.fx.sfx('mythic_void', { volume: 0.4, rate: 1.5 });
      s.fx.shake(0.18);
      s.fx.flash('#FF7A1A', 0.12, 0.2);
      s.fx.light(s.p(0.94, 0.46, 0.192), { color: '#FF5A1A', intensity: 6.942, duration: 0.4 });
    });
    s.at(0.48, () => {
      embers(s, s.p(-1.081, -0.183, -0.236), { color: ['#FF3B1F', '#FFB070'], count: 18, spread: 0.6, rise: [0.2, 0.8] });
      smoke(s, s.p(-1.15, -0.29, -0.217), { count: 8, color: ['#0B0B0E', '#1E0A06'], opacity: [0.3, 0.5], spread: 0.5 });
    });
    word(s, 'GETSUGA TENSHŌ!', { t: 0.34, italic: true, weight: 900, skew: -0.15, fill: '#F2EDE4', stroke: '#141418', halo: '#FF7A1A', w: 1.6, hold: 0.42 });
    s.drop(Z, 0.58, 0.18);
  },

  // Zoro — Santōryū: three katana fan out (one clenched "in the mouth" over the slab), cross in ONI GIRI; then he's lost again.
  'roronoa-zoro': (s) => {
    const L = stage(s, -0.622, -0.312, -0.161);
    const R = stage(s, 0.622, -0.312, -0.264);
    const M = stage(s, -0.586, 0.963, 0.076);
    const fan = s.fit(0.671, 0.358);
    const Lp = pivot(s, L, 0, 0, 0, fan);
    const Rp = pivot(s, R, 0, 0, 0, -fan);
    const Mp = pivot(s, M, 0, 0, 0, -Math.PI / 2);
    // Shūsui, Sandai Kitetsu, Wadō Ichimonji. Different guards, silk
    // wraps and temper lines. Follow the actual cutting points through the cross.
    [Lp, Rp, Mp].forEach((root, k) => {
      const t = 0.046 * k;
      const silk = ['#191520', '#941B25', '#F3EFE2'][k]!;
      const guard = ['#AF863C', '#CA9042', '#DDB052'][k]!;
      const tint = ['#D04C8B', '#FFAB74', '#BEFFF9'][k]!;
      const katana = sword(s, root, { len: 1.218, w: 0.074, curve: 0.054, tip: 0.118, guard: 'disc',
        guardW: k === 2 ? 0.166 : 0.111, guardColor: guard, grip: silk, gripR: 0.039, gripLen: 0.307,
        steel: k ? '#A8B9C9' : '#1E1029', emissive: k ? '#909EB8' : '#422038', glowI: 0.79 });
      const m = parts(s, katana.g);
      for (let j = 0; j < [8, 4, 0][k]!; j++) {
        const a = j * TAU / (k ? 4 : 8);
        const petal = m.ring('*' + guard, [0.075 * Math.cos(a), 0, 0.075 * Math.sin(a)], 0.031, 0.012);
        petal.rotation.set(Math.PI / 2, 0, a);
        petal.scale.x = k ? 1.432 : 0.931;
      }
      for (let j = 0; j < 6; j++) {
        const y = -0.062 - j * 0.044;
        m.box(k === 2 ? '#65463E' : '#F3CDA7', [0, y, 0.038], [0.023, 0.023, 0.009]).rotation.z = Math.PI / 4;
        m.rod(silk, [-0.036, y - 0.016, 0.026], [0.036, y + 0.016, 0.026], 0.013);
      }
      m.rod('*' + guard, [0, -0.35, 0], [0, -0.311, 0], 0.044);
      m.box('*' + guard, [0, 0.052, 0], [0.089, 0.068, 0.041]);
      const polish = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, j) => {
        const u = j / 27;
        return new THREE.Vector3(-0.054 * u * u + 0.022 - 0.008 * u + (k === 2 ? 0 : 0.01 * Math.sin(j * 1.91)), 0.09 + u, 0.017);
      }));
      prop(s, new THREE.TubeGeometry(polish, 48, 0.008, 5), glowMat(s, tint, { intensity: 1.366 }).material, undefined, katana.g);
      popIn(s, root, t, 0.134, 1, 'back.out(1.345)');
      const tip = pivot(s, katana.g, -0.073, 1.218, 0);
      s.tl.fromTo(katana.g.rotation, { x: -0.665, y: 1.217 }, { x: 0.067, y: -0.077,
        duration: 0.221, ease: 'power2.out', immediateRender: false }, t);
      s.at(0.158 + t, () => glint(s, tip.getWorldPosition(new THREE.Vector3()), { size: 0.218, color: tint }));
      let stop: ((fade?: number) => void) | undefined;
      s.at(0.269 + t * 0.56, () => { stop = s.fx.trail(tip, { color: tint, width: 0.045, length: 10, intensity: 1.751 }); });
      s.at(0.443 + t * 0.56, () => stop?.(0.152));
    });
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.0 }));
    s.tl.to(Lp.rotation, { z: -1.237, duration: 0.139, ease: 'power2.in' }, 0.269);
    s.tl.to(Rp.rotation, { z: 1.237, duration: 0.139, ease: 'power2.in' }, 0.295);
    // The white blade slips behind the portrait before dropping horizontally.
    s.tl.to(Mp.position, { z: -0.611, duration: 0.086, ease: 'power2.in' }, 0.231);
    s.tl.to(Mp.position, { y: -1.22, duration: 0.134, ease: 'power2.in' }, 0.317);
    s.tl.to(Mp.position, { y: -1.661, duration: 0.121, ease: 'power2.out' }, 0.451);
    s.at(0.391, () => {
      const at = s.p(0, -0.09, -0.28);
      [0.8, -0.8, 0].forEach((a, i) =>
        s.fx.slash(at, { angle: a, length: i === 2 ? 2.8 : 3.1, width: 0.036, color: '#C8FFD4', duration: 0.32, intensity: 3.1, delay: i * 0.03 }),
      );
      sparks(s, at, { color: ['#FFFFFF', '#7CFF9A'], count: 22, speed: [2.5, 5.5] });
      s.fx.light(at, { color: '#7CFF9A', intensity: 12, duration: 0.35 });
      s.fx.flash('#B8FFC8', 0.1, 0.18);
      s.fx.shake(0.16);
    });
    word(s, '鬼斬り', { t: 0.38, where: 'below', font: 'cjk', weight: 900, fill: '#E6E6E6', stroke: '#1E4D26', w: 1.0, hold: 0.36 });
    for (const g of [L, R, M]) s.drop(g, 0.6, 0.15);
    // ...and then he's lost: a signpost arrow spins, undecided, and points nowhere useful
    const sign = sprite(s, {
      w: s.fit(0.918, 0.698),
      aspect: 0.5,
      px: 256,
      blend: 'alpha',
      opacity: 0,
      at: s.p(s.fit(1.041, 0.859), 0.75, 0.1),
      draw: (c, w, h) => {
        poly(c, [[w * 0.06, h * 0.25], [w * 0.7, h * 0.25], [w * 0.7, h * 0.06], [w * 0.96, h * 0.5], [w * 0.7, h * 0.94], [w * 0.7, h * 0.75], [w * 0.06, h * 0.75]], { fill: '#8D6E4A', stroke: '#3E2C1C', lineWidth: 5 });
        c.strokeStyle = 'rgba(62,44,28,0.45)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(w * 0.1, h * 0.42);
        c.lineTo(w * 0.66, h * 0.4);
        c.moveTo(w * 0.1, h * 0.6);
        c.lineTo(w * 0.62, h * 0.62);
        c.stroke();
        text(c, '?', { x: w * 0.4, y: h * 0.52, size: h * 0.6, font: 'display', weight: 900, fill: '#F2EDE4', stroke: '#3E2C1C', lineWidth: 5 });
      },
    });
    s.tl.set(sign.mat, { opacity: 1 }, 0.58);
    s.tl.fromTo(sign.obj.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2.5)', immediateRender: false }, 0.58);
    s.tl.fromTo(sign.mesh.rotation, { z: 0 }, { z: TAU * 2 + 2.4, duration: 0.42, ease: 'power3.out', immediateRender: false }, 0.6);
    s.at(0.6, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.7 }));
    s.drop(sign.obj, 1.02, 0.2);
  },

  // Sesshōmaru — his indigo crescent moon rises cold above the slab; the poison light-whip (Dokkasō) lashes and hisses; white fur drifts.
  sesshomaru: (s) => {
    const C = stage(s, 0, 1.15, -0.28);
    const moonP = pivot(s, C, 0, -0.38, 0);
    plane(
      s,
      moonP,
      (c, w) => radial(c, w / 2, w / 2, w / 2, [[0, 'rgba(255,255,255,0.9)'], [0.4, 'rgba(255,255,255,0.3)'], [1, 'rgba(255,255,255,0)']]),
      { w: 0.95, px: 128, color: '#7E6CFF', opacity: 0.7, at: [0, -0.12, -0.06] },
    );
    const moon: Pt[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI + 0.4 + (i / 16) * (Math.PI - 0.8);
      moon.push([Math.cos(a) * 0.3, Math.sin(a) * 0.3]);
    }
    for (let i = 16; i >= 0; i--) {
      const a = Math.PI + 0.55 + (i / 16) * (Math.PI - 1.1);
      moon.push([Math.cos(a) * 0.25, 0.1 + Math.sin(a) * 0.25]);
    }
    extrude(s, moonP, moon, glowMat(s, '#9C8CFF', { intensity: 2.6, fresnel: true }).material, 0.05, 0.01);
    s.tl.to(moonP.position, { y: 0, duration: 0.3, ease: 'power2.out' }, 0);
    s.tl.fromTo(moonP.rotation, { y: -1.0 }, { y: 0, duration: 0.45, ease: 'power2.out', immediateRender: false }, 0);
    s.at(0, () => {
      s.fx.sfx('rarity_rare', { volume: 0.35, rate: 0.75 });
      s.fx.light(s.p(0, 1.0, 0), { color: '#9C8CFF', intensity: 7, duration: 0.7 });
    });
    // Dokkasō: a green poison whip lashes out from his claws and spits acid where it cracks
    // The flick starts at the index claw, then curls down toward the disc.
    const Cuff = stage(s, s.fit(0.923, 0.811), 0.109, 0.131);
    const wrist = pivot(s, Cuff, 0, 0, 0, -0.371);
    const claws = hand(s, wrist, '#ECD5C5');
    const m = parts(s, wrist);
    m.rod('#F1E9DD', [0, -0.464, -0.01], [0, -0.206, -0.01], 0.186, 0.141);
    m.rod('#962944', [0, -0.278, -0.01], [0, -0.233, -0.01], 0.159, 0.154);
    for (let j = 0; j < 2; j++) m.rod('#AC3862', [-0.08, -0.149 + j * 0.034, 0.036],
      [0.074, -0.16 + j * 0.034, 0.041], 0.011, 0.006);
    for (const finger of claws.fingers) m.rod('*#ECECDD', [0, -0.021, -0.021], [0, 0.087, 0], 0.022, 0.001, finger.end);
    claws.pose([0.042, 0.13, 0.81, 0.84], 0.115, 0.635);
    popIn(s, Cuff, 0.041, 0.183, s.fit(1.186, 0.93));
    wrist.rotation.y = -0.81;
    s.tl.to(wrist.rotation, { z: 0.126, y: -0.336, duration: 0.23, ease: 'sine.inOut' }, 0.062);
    s.tl.to(wrist.rotation, { z: -2.265, y: -1.02, duration: 0.171, ease: 'power2.inOut' }, 0.292);
    s.tl.to(wrist.rotation, { z: -1.58, duration: 0.281, ease: 'elastic.out(1,0.65)' }, 0.463);
    const end = floorPt(s, s.fit(1.186, 0.875), 0.334);
    const index = claws.fingers[0]!.end;
    const wave = s.fx.add(new THREE.Group());
    const whip = strand(s, wave, glowMat(s, '#ADFF45', { intensity: 1.988 }).material, 39);
    const tip = s.fx.add(new THREE.Group(), wave);
    parts(s, tip).ball('+#E7FFCA', [0, 0, 0], [0.036, 0.036, 0.036]);
    const v = new THREE.Vector3();
    const st = { reach: 0.001, curl: 0, slack: 0.711 };
    const lashClaw = () => {
      v.set(0, 0.08, 0);
      index.localToWorld(v);
      whip.pts.forEach((p, i) => {
        const f = st.reach * i / 39;
        const arc = Math.sin(Math.PI * f) * st.slack;
        p.lerpVectors(v, end, f).addScaledVector(s.right, arc * (0.499 + Math.sin(f * 6.642 - st.curl) * 0.691) * s.fit(1, 0.493))
          .addScaledVector(s.up, arc * 0.862).addScaledVector(s.toCam, arc * Math.sin(st.curl - f * 3.775));
      });
      whip.bend(0.016);
      tip.position.copy(whip.pts[39]!);
    };
    wave.visible = false;
    s.tl.set(wave, { visible: true }, 0.208);
    s.tl.to(st, { reach: 0.718, curl: 3.882, duration: 0.187, ease: 'power1.inOut', onUpdate: lashClaw }, 0.208);
    s.tl.to(st, { reach: 1, curl: 6.14, slack: 0.073, duration: 0.085, ease: 'power2.out', onUpdate: lashClaw }, 0.395);
    s.tl.to(st, { reach: 0.001, curl: 9.31, slack: 0.329, duration: 0.182, ease: 'power1.in', onUpdate: lashClaw }, 0.48);
    s.drop(wave, 0.593, 0.073);
    s.drop(Cuff, 0.712, 0.176);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.208, () => {
      lashClaw();
      stop = s.fx.trail(tip, { color: '#B6FF5A', width: 0.045, length: 10, intensity: 1.733 });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.6 });
    });
    s.at(0.48, () => {
      stop?.(0.2);
      sparks(s, end, { color: ['#E8FFB0', '#7CC63A'], count: 14, speed: [1, 3], gravity: 6 });
      smoke(s, end, { count: 8, color: ['#5E8C2A', '#3E6A1A'], opacity: [0.2, 0.35], size: [0.12, 0.24] });
      s.fx.light(end, { color: '#B6FF5A', intensity: 7, duration: 0.35 });
    });
    s.at(0.42, () =>
      flakes(s, s.p(-0.95, 0.15, -0.05), { color: ['#FFFFFF', '#E6E6F0'], shape: 'feather', count: 22, dir: s.right, cone: 0.6, speed: [0.4, 1.0], gravity: 0.25, life: [0.9, 1.4], spread: 0.4 }),
    );
    s.drop(C, 0.86, 0.24);
  },

  // Shanks — Conqueror's Haki: black-red lightning cracks out of the slab and every slab on the table swoons; then Gryphon's Kamusari cut.
  shanks: (s) => {
    s.at(0, () => {
      s.fx.sfx('mythic_thunder', { volume: 0.45, rate: 0.7 });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + 0.3;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        s.fx.bolt(s.p(ca * 0.5, sa * 0.8, -0.05), s.p(ca * 1.55, sa * 1.35, -0.1), { color: '#FF2D2D', segments: 8, jitter: 0.2, branches: 1, duration: 0.32, width: 0.025, intensity: 3 });
      }
      s.fx.burst({
        count: 14,
        at: s.center,
        ring: { radius: [0.75, 0.95], axis: 'z' },
        velocity: { radial: [0.5, 1.2] },
        life: [0.6, 1.0],
        size: [0.25, 0.45],
        endScale: 2,
        color: ['#120406', '#2A0A0C'],
        drag: 1.4,
        gravity: -0.3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.4, 0.6],
        spin: [-1, 1],
      });
      s.fx.shockwave(s.center, { facing: 'camera', color: '#B22222', radius: 2.3, duration: 0.45, thickness: 0.05, intensity: 2 });
      s.fx.shock(s.center, { strength: 0.022, radius: 0.6, duration: 0.5 });
      s.fx.flash('#B22222', 0.12, 0.2);
      s.fx.shake(0.2);
      s.fx.fov(2);
      s.fx.light(s.center, { color: '#FF2D2D', intensity: 10, duration: 0.4 });
    });
    // one look and the whole fleet faints: every slab on the table buckles
    s.ctx.tableSlabs.forEach((sl, i) => s.fx.jolt(sl.group, { height: 0.07, tilt: 0.16, duration: 0.55, delay: 0.06 + (i % 7) * 0.025 }));
    // Kamusari: Gryphon comes down in one diagonal cut wrapped in Haki lightning
    const K = stage(s, -0.755, 0.167, -0.197);
    const kp = pivot(s, K, 0, 0, 0, s.fit(0.791, 0.269));
    const gryphon = sword(s, kp, { len: 1.219, w: 0.097, curve: 0.13, tip: 0.17, guardW: 0.24,
      guardColor: '#B4832A', grip: '#3C2018', gripLen: 0.321, gripR: 0.046, steel: '#232028', emissive: '#6E1412', glowI: 0.812 });
    const m = parts(s, gryphon.g);
    const basket = new THREE.CatmullRomCurve3([[0.075, 0, 0], [0.182, -0.034, 0], [0.204, -0.162, 0],
      [0.144, -0.309, 0], [0.024, -0.339, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    prop(s, new THREE.TubeGeometry(basket, 28, 0.029, 7), solidMat(s, '#D7A348',
      { metal: 0.846, emissive: '#E59F23', emissiveIntensity: 0.467 }), undefined, gryphon.g);
    m.ball('*#D49F3E', [0, -0.34, 0], [0.077, 0.057, 0.067]);
    m.rod('*#C5994B', [0, 0, 0], [0, 0.071, 0], 0.083, 0.063);
    for (let j = 0; j < 7; j++) m.ring('*#CA9041', [0, -0.057 - j * 0.037, 0], 0.044, 0.006).rotation.x = 1.253;
    const edge = new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, j) => {
      const t = j / 13;
      return new THREE.Vector3(-0.13 * t * t + 0.038 - 0.011 * t, 0.076 + t * 0.965, 0.019);
    }));
    prop(s, new THREE.TubeGeometry(edge, 27, 0.009, 5), glowMat(s, '#FF493A', { intensity: 2.45 }).material, undefined, gryphon.g);
    const tip = pivot(s, gryphon.g, -0.163, 1.219);
    let stop: ((fade?: number) => void) | undefined;
    popIn(s, K, 0.181, 0.151, 1, 'power2.out');
    s.at(0.337, () => {
      const point = tip.getWorldPosition(new THREE.Vector3());
      s.fx.bolt(worldOf(kp, 0, 0, 0.061), point, { segments: 11, jitter: 0.094, branches: 1, color: '#FD343C', duration: 0.144, width: 0.017 });
      glint(s, point, { color: '#FFA596', size: 0.331 });
      stop = s.fx.trail(tip, { color: '#F32624', width: 0.093, length: 13, intensity: 1.957 });
    });
    s.at(0.564, () => stop?.(0.129));
    s.tl.to(kp.rotation, { z: -2.84, duration: 0.144, ease: 'power2.inOut' }, 0.398);
    s.tl.to(kp.rotation, { z: -2.635, duration: 0.165, ease: 'back.out(1.855)' }, 0.542);
    s.tl.to(kp.position, { x: -0.109, y: 0.161, duration: 0.217, ease: 'power1.out' }, 0.466);
    s.at(0.45, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.85 });
      const a = -0.95;
      const at = s.p(-0.55, 0, 0.26);
      const d = dirOf(s, Math.cos(a), Math.sin(a));
      s.fx.slash(at, { angle: a, length: 2.4, width: 0.05, color: '#FF4040', duration: 0.36, intensity: 3.4 });
      s.fx.bolt(at.clone().addScaledVector(d, -1.1), at.clone().addScaledVector(d, 1.1), { color: '#FF2D2D', segments: 10, jitter: 0.08, duration: 0.25, width: 0.02, intensity: 2.6 });
      sparks(s, at, { color: ['#FFB0A0', '#FF2D2D'], count: 18 });
      s.fx.hitStop(0.03, 0.08);
    });
    s.drop(K, 0.78, 0.18);
  },

  // Cloud — the Buster Sword cartwheels in and stands guard, materia lighting up; then Cross Slash carves 凶 into the air.
  'cloud-strife': (s) => {
    const x = s.fit(1.122, 0.896);
    const C = stage(s, x, -0.472, -0.062);
    const pv = pivot(s, C, 0.738, 0.463, 0, -TAU + 0.139);
    const m = parts(s, pv);
    const dark = solidMat(s, '#4D505B', { metal: 0.731, rough: 0.224, emissive: '#3B404C', emissiveIntensity: 0.474 });
    const polish = solidMat(s, '#C7CCD3', { metal: 0.679, rough: 0.173, emissive: '#B3C2D3', emissiveIntensity: 0.481 });
    extrude(s, pv, [[-0.155, 0.035], [0.151, 0.035], [0.151, 1.216], [0.03, 1.412], [-0.155, 1.412]], dark, 0.064, 0.008);
    const edge = extrude(s, pv, [[0.073, 0.043], [0.153, 0.043], [0.153, 1.217], [0.031, 1.413], [-0.153, 1.413],
      [-0.153, 1.358], [-0.007, 1.358], [0.073, 1.199]], polish, 0.014, 0.002);
    edge.position.z = 0.038;
    m.box('*#2D3138', [-0.131, 0.687, 0.037], [0.026, 1.302, 0.017]);
    m.box('*#715E4B', [0, 0, 0], [0.394, 0.102, 0.122]);
    m.box('*#BEB9A6', [0, 0, 0.06], [0.372, 0.073, 0.02]);
    m.rod('#722D23', [0, -0.381, 0], [0, -0.038, 0], 0.042);
    for (let j = 0; j < 5; j++) {
      m.rod('*#3D3A3B', [j * 0.076 - 0.152, 0, 0.064], [j * 0.076 - 0.152, 0, 0.091], 0.019);
      m.ring('#3A1D20', [0, -0.094 - j * 0.055, 0], 0.042, 0.009).rotation.x = 1.302;
    }
    const tip = pivot(s, pv, 0.021, 1.413, 0);
    const materia = ['#5CFF7A', '#59D3FF'].map((col, i) => {
      const centre = pivot(s, pv, -0.048, 0.171 + i * 0.145, 0.039);
      m.ring('*#252628', [0, 0, 0], 0.057, 0.014, centre);
      const orb = prop(s, new THREE.SphereGeometry(0.046, 16, 10), glowMat(s, col, { intensity: 1.349 }).material, undefined, centre);
      orb.position.set(1.069 * (i ? 1 : -1), 0.988, 0.232);
      orb.visible = false;
      s.tl.set(orb, { visible: true }, 0.137 + i * 0.072);
      s.tl.to(orb.position, { x: 0, y: 0, z: 0, duration: 0.128, ease: 'power2.in' }, 0.137 + i * 0.072);
      s.at(0.265 + i * 0.072, () => glint(s, worldOf(centre, 0, 0, 0), { color: col, size: 0.165 }));
      return orb;
    });
    popIn(s, pv, 0, 0.123, 1, 'power2.out');
    s.tl.to(pv.position, { x: 0, y: 0, duration: 0.231, ease: 'power3.out' }, 0);
    s.tl.to(pv.rotation, { z: 0.137, duration: 0.24, ease: 'power3.out' }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 }));
    s.at(0.336, () => {
      glint(s, worldOf(tip, 0, 0), { size: 0.297 });
      s.fx.light(worldOf(materia[0]!, 0, 0), { color: '#5CFF7A', intensity: 5, duration: 0.378 });
    });
    // Cross Slash: five cuts that write 凶 (メ inside 凵), then the glyph burns in
    const K = { x: s.fit(-1.078, -0.854), y: 0.024 };
    const f = s.fit(1, 0.847);
    const strokes = [
      [-0.263, 0.383, 0.264, -0.166], [0.263, 0.383, -0.264, -0.166],
      [-0.368, 0.311, -0.368, -0.354], [-0.368, -0.354, 0.368, -0.354], [0.368, -0.354, 0.368, 0.311],
    ] as const;
    // Keep the bevel aligned with the drawn mark. Its tip writes five
    // strokes while the foreshortened hilt stays behind the glass.
    const cursor = { x: 0, y: 0, bank: 0 };
    const place = () => {
      pv.rotation.set(0.826, 0, cursor.bank, 'ZXY');
      pv.position.set(K.x + f * cursor.x - x, K.y + f * cursor.y + 0.472, 0.129)
        .sub(edgeOffset.copy(tip.position).applyQuaternion(pv.quaternion));
    };
    const edgeOffset = new THREE.Vector3();
    const first = strokes[0]!;
    cursor.x = first[0]; cursor.y = first[1]; cursor.bank = 1.147;
    const startPoint = new THREE.Vector3(K.x + f * first[0] - x, K.y + f * first[1] + 0.472, 0.129);
    startPoint.sub(edgeOffset.copy(tip.position).applyEuler(new THREE.Euler(0.826, 0, 1.147, 'ZXY')));
    pv.rotation.order = 'ZXY';
    s.tl.to(pv.rotation, { x: 0.826, z: 1.147, duration: 0.115, ease: 'power1.inOut' }, 0.349);
    s.tl.to(pv.position, { x: startPoint.x, y: startPoint.y, z: startPoint.z, duration: 0.115, ease: 'power1.inOut' }, 0.349);
    const edgePoint = new THREE.Vector3();
    strokes.forEach(([ax, ay, bx, by], i) => {
      const t = 0.464 + i * 0.069;
      if (i) s.tl.to(cursor, { x: ax, y: ay, bank: 1.267 + 0.359 * Math.sin(i * 3.75), duration: 0.024, ease: 'sine.inOut', onUpdate: place }, t - 0.024);
      s.tl.to(cursor, { x: bx, y: by, bank: 1.492 - 0.52 * Math.cos(i * 3.04), duration: 0.045, ease: 'power1.inOut', onUpdate: place }, t);
      s.at(t + 0.021, () => {
        s.p(K.x + f * (ax + bx) / 2, K.y + f * (ay + by) / 2, 0.104, edgePoint);
        s.fx.slash(edgePoint.clone(), { angle: Math.atan2(by - ay, bx - ax), length: f * Math.hypot(by - ay, bx - ax),
          width: 0.024, color: '#BFF4FF', duration: 0.429, intensity: 2.163 });
        sparks(s, worldOf(tip, 0, 0), { color: ['#FFFFFF', '#3BC9E8'], count: 5, speed: [1.341, 2.34] });
      });
    });
    s.tl.to(pv.rotation, { x: 1.032, z: 2.162, duration: 0.158, ease: 'power2.out' }, 0.785);
    s.at(0.425, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.3 }));
    s.at(0.735, () => s.fx.light(s.p(K.x, K.y, 0.3), { color: '#3BC9E8', intensity: 9, duration: 0.4 }));
    emblem(
      s,
      (c, w) => glow(c, '#3BC9E8', 24, () => text(c, '凶', { x: w / 2, y: w * 0.53, size: w * 0.84, font: 'cjk', weight: 900, fill: '#FFFFFF' })),
      { t: 0.767, w: 0.87 * f, at: s.p(K.x, K.y, 0.18), color: '#BFF4FF', hold: 0.16 },
    );
    s.drop(C, 0.843, 0.17);
  },

  // Dante — Ebony & Ivory orbit the slab blazing in every direction while the style meter climbs D → SSS: "JACKPOT!"
  dante: (s) => {
    const shoot = propSound(s, 'pistol');
    const guns = ['*#424652', '*#EEEDE6'].map((col, i) => {
      const holder = stage(s, 0, 0, 0);
      const gun = pivot(s, holder);
      const slide = pivot(s, gun);
      const m = parts(s, gun);
      const dark = i ? '*#626573' : '*#2B242B';
      m.box(col, [0.105, 0.021, 0], [0.51, 0.068, 0.092], slide);
      m.box(dark, [0.108, -0.035, 0], [0.462, 0.051, 0.08]);
      m.rod(dark, [0.299, 0.019, 0], [0.388, 0.019, 0], 0.034);
      m.rod('#100F14', [0.382, 0.019, 0], [0.392, 0.019, 0], 0.026);
      m.box(dark, [0.324, 0.061, 0], [0.036, 0.021, 0.027], slide);
      m.box('#272327', [-0.004, 0.033, 0.041], [0.084, 0.043, 0.021], slide);
      m.box('*#C3A06D', [0.152, 0.019, 0.047], [0.178, 0.011, 0.011], slide);
      for (let j = 0; j < 5; j++) m.box(dark, [-0.123 + j * 0.016, 0.018, 0.047], [0.006, 0.055, 0.006], slide).rotation.z = -0.285;
      m.rod(i ? '#656972' : '#DCBA7C', [-0.148, 0.058, 0.047], [0.334, 0.058, 0.047], 0.009, 0.007, slide);
      const grip = pivot(s, gun, -0.075, -0.042, 0, -0.284);
      m.box(col, [0, -0.112, 0], [0.13, 0.281, 0.096], grip);
      m.box('#592C25', [0, -0.128, 0.046], [0.102, 0.205, 0.014], grip);
      m.ball('*#D6AB73', [0, -0.118, 0.058], [0.036, 0.062, 0.012], grip);
      m.ring(dark, [0.03, -0.078, 0], 0.065, 0.011).scale.y = 0.81;
      m.rod(col, [0.006, -0.048, 0], [0.018, -0.102, 0], 0.012, 0.006);
      return { holder, gun, slide };
    });
    const spin = { a: 0 };
    const place = () => {
      guns.forEach(({ holder }, i) => {
        const a = spin.a + i * Math.PI - 0.287;
        s.p(Math.cos(a) * s.fit(1.031, 0.831), 0.127 + Math.sin(a) * 0.971, -0.033 + 0.173 * Math.sin(2 * a), holder.position);
        holder.quaternion.copy(s.fx.camera.quaternion);
        holder.rotateZ(a);
        holder.rotateY(s.fit(-0.15, -0.593));
      });
    };
    place();
    for (const { holder } of guns) popIn(s, holder, 0, 0.108, s.fit(1.407, 1.103));
    s.tl.to(spin, { a: TAU - 0.126, duration: 0.628, ease: 'sine.inOut', onUpdate: place }, 0);
    const times = [0.087, 0.162, 0.237, 0.312, 0.387, 0.462, 0.537];
    times.forEach((t, i) => {
      const { gun, slide } = guns[i % 2]!;
      const casing = s.fx.add(new THREE.Group());
      const m = parts(s, casing);
      m.rod('*#CC9543', [0, -0.062, 0], [0, 0.062, 0], 0.024);
      m.rod('*#E6C978', [0, -0.062, 0], [0, -0.048, 0], 0.028);
      casing.visible = false;
      s.at(t, () => {
        const muzzle = worldOf(gun, 0.391, 0.02);
        const dir = muzzle.clone().sub(worldOf(gun, 0, 0.02)).normalize();
        shoot(muzzle, i % 2 ? 3 : -2, i === 6 ? 0.34 : 0.232);
        worldOf(slide, -0.008, 0.042, 0.065, casing.position);
        casing.visible = true;
        s.fx.burst({ count: 1, at: muzzle, life: 0.07, size: 0.207, endScale: 0.4, color: '#FFE2A8', shape: 'star', intensity: 3.71 });
        sparks(s, muzzle, { color: ['#FFE2A8', '#FF9A3A'], count: 6, dir, cone: 0.2, speed: [4, 8] });
        s.fx.light(muzzle, { color: '#FFB060', intensity: 5, duration: 0.1 });
      });
      s.tl.to(slide.position, { x: -0.085, duration: 0.031, repeat: 1, yoyo: true, ease: 'power1.out' }, t);
      s.tl.to(gun.rotation, { z: 0.206, duration: 0.048, repeat: 1, yoyo: true, ease: 'power2.out' }, t);
      const d = i % 2 ? -1 : 1;
      s.tl.to(casing.position, { x: '+=' + (d * 0.373 * s.right.x + 0.211 * s.toCam.x),
        z: '+=' + (d * 0.373 * s.right.z + 0.211 * s.toCam.z), duration: 0.315, ease: 'none' }, t + 0.001);
      s.tl.to(casing.position, { y: '+=0.229', duration: 0.116, ease: 'power1.out' }, t + 0.001);
      s.tl.to(casing.position, { y: '-=0.799', duration: 0.222, ease: 'power1.in' }, t + 0.117);
      s.tl.to(casing.rotation, { x: 8.937, z: 5.876 * d, duration: 0.335, ease: 'none' }, t);
      s.drop(casing, t + 0.209, 0.119);
    });
    for (const { holder } of guns) s.drop(holder, 0.728, 0.158);
    // the style meter: one 2 × 4 atlas, one cell shown at a time
    const RANKS = [
      ['D', 'Dope!'],
      ['C', 'Crazy!'],
      ['B', 'Blast!'],
      ['A', 'Alright!'],
      ['S', 'Sweet!'],
      ['SS', 'SShowtime!'],
      ['SSS', 'SSStylish!'],
    ] as const;
    const COLS = ['#9FB3C8', '#7FB2FF', '#7FE0A0', '#FFE14D', '#FFB347', '#FF6A3A', '#FF2A2A'];
    const atlas = canvasTex(
      s,
      (c, w, h) => {
        const cw = w / 2;
        const ch = h / 4;
        RANKS.forEach(([r, sub], i) => {
          const x0 = (i % 2) * cw;
          const y0 = Math.floor(i / 2) * ch;
          text(c, r, { x: x0 + cw * 0.5, y: y0 + ch * 0.42, size: ch * 0.66, font: 'serif', italic: true, weight: 900, fill: COLS[i], stroke: '#0E0F12', lineWidth: 5, skew: -0.15, maxWidth: cw * 0.86 });
          text(c, sub, { x: x0 + cw * 0.5, y: y0 + ch * 0.86, size: ch * 0.17, font: 'serif', italic: true, weight: 700, fill: '#F2EDE4', stroke: '#0E0F12', lineWidth: 3, maxWidth: cw * 0.9 });
        });
      },
      512,
      1,
    );
    const meter = stage(s, s.fit(1.352, 0.874), 0.809, 0.317);
    RANKS.forEach((_, i) => {
      const w = s.fit(0.848, 0.657);
      const geo = new THREE.PlaneGeometry(w, w * 0.5);
      const uv = geo.getAttribute('uv');
      for (let j = 0; j < uv.count; j++) {
        uv.setXY(j, (uv.getX(j) + i % 2) / 2, (uv.getY(j) + 3 - Math.floor(i / 2)) / 4);
      }
      const rank = plane(s, meter, atlas, { geo, w, aspect: 0.5, blend: 'alpha' });
      const t = times[i]!;
      const last = i === RANKS.length - 1;
      rank.mesh.visible = false;
      s.tl.set(rank.mesh, { visible: true }, t);
      if (!last) s.tl.set(rank.mesh, { visible: false }, times[i + 1]!);
      s.tl.fromTo(rank.mesh.scale, { x: last ? 1.378 : 1.163, y: last ? 1.656 : 1.25 },
        { x: 1, y: 1, duration: last ? 0.134 : 0.059, ease: 'power2.out', immediateRender: false }, t);
    });
    s.at(0.537, () => {
      s.fx.sfx('round_win', { volume: 0.4, rate: 1.25 });
      glint(s, s.p(s.fit(1.281, 1.084), 0.819, 0.252), { size: 0.3 });
      s.fx.light(s.p(1.0, 0.6, 0.3), { color: '#FF2A2A', intensity: 7, duration: 0.4 });
    });
    word(s, 'JACKPOT!', { t: 0.552, at: s.p(-0.15, 1.15, 0.05), italic: true, weight: 900, skew: -0.18, fill: '#E6E6E6', stroke: '#C1121F', w: 1.25, hold: 0.311 });
    s.drop(meter, 0.9, 0.2);
  },

  // Link — "item get!": the Master Sword rises over the slab in golden rays; a Spin Attack rings the pedestal; three heart containers pop.
  link: (s) => {
    const I = stage(s, 0, 1.043, -0.142);
    const rays = plane(
      s,
      I,
      (c, w) => {
        const cx = w / 2;
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU;
          const da = i % 2 ? 0.05 : 0.09;
          c.globalAlpha = i % 2 ? 0.55 : 1;
          poly(c, [[cx, cx], [cx + Math.cos(a - da) * cx, cx + Math.sin(a - da) * cx], [cx + Math.cos(a + da) * cx, cx + Math.sin(a + da) * cx]], { fill: '#FFFFFF' });
        }
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'destination-in';
        radial(c, cx, cx, cx, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]);
        c.globalCompositeOperation = 'source-over';
      },
      { w: 1.7, px: 256, color: '#E6B84C', opacity: 0, at: [0, 0.45, -0.3] },
    );
    const pv = pivot(s, I, 0, -0.6, 0);
    sword(s, pv, { len: 0.832, w: 0.105, tip: 0.12, taper: 0.12, steel: '#E8EDF3', emissive: '#5C8DFF', glowI: 0.6, guard: 'none', grip: '#283593', gripLen: 0.2 });
    extrude(s, pv, [[-0.2, 0.06], [-0.07, -0.02], [0, 0.02], [0.07, -0.02], [0.2, 0.06], [0.13, -0.05], [0, -0.04], [-0.13, -0.05]], solidMat(s, '#3949AB', { metal: 0.8, rough: 0.3 }), 0.04, 0.006);
    const m = parts(s, pv);
    const borders = solidMat(s, '#203461', { emissive: '#19254C', emissiveIntensity: 0.438 });
    extrude(s, pv, [[-0.076, 0], [0.076, 0], [0.067, 0.709], [0, 0.864], [-0.067, 0.709]], borders, 0.011).position.z = -0.024;
    m.box('*#203F83', [0, -0.016, 0.021], [0.127, 0.127, 0.064]).rotation.z = Math.PI / 4;
    m.box('+#FDCE49', [0, -0.016, 0.064], [0.054, 0.054, 0.023]).rotation.z = Math.PI / 4;
    m.rod('+#ADE0FE', [0, 0.119, 0.021], [0, 0.741, 0.016], 0.01, 0.002);
    m.ball('#343693', [0, -0.267, 0], [0.049, 0.069, 0.042]);
    for (let j = 0; j < 5; j++) m.ring('#529795', [0, -0.217 + j * 0.033, 0], 0.035, 0.005).rotation.x = 1.136;
    for (const sign of [-1, 1]) {
      const pennon = pivot(s, pv, sign * 0.092, -0.014);
      const swept = m.cut('*#3C56BD', [sign * 0.087, 0.022, 0], [[0, 0], [0.189, 0.136], [0.153, 0.008], [0.079, -0.055], [0, -0.042]], 0.054, pennon);
      swept.scale.x = sign;
      m.rod('*#93C0EE', [0.032 * sign, -0.014, 0.036], [sign * 0.15, 0.067, 0.036], 0.011, 0.004, pennon);
      s.tl.fromTo(pennon.rotation, { z: -1.02 * sign }, { z: 0.113 * sign, duration: 0.165, ease: 'back.out(1.382)', immediateRender: false }, 0.147);
    }
    const tip = pivot(s, pv, 0, 0.832);
    s.tl.to(pv.position, { y: -0.049, x: -0.423, duration: 0.271, ease: 'power2.out' }, 0.02);
    s.tl.to(pv.rotation, { z: -0.691, y: 0.197, duration: 0.265, ease: 'power2.out' }, 0.02);
    s.tl.to(rays.mat, { opacity: 0.379, duration: 0.12 }, 0.1);
    s.tl.to(rays.mesh.rotation, { z: 0.8, duration: 0.417, ease: 'none' }, 0.1);
    s.tl.to(rays.mat, { opacity: 0, duration: 0.149 }, 0.311);
    s.at(0.18, () => {
      s.fx.sfx('rarity_rare', { volume: 0.5, rate: 1.0 });
      s.fx.light(s.p(0, 1.3, 0.2), { color: '#FFE9A0', intensity: 3.124, duration: 0.395 });
      motes(s, s.p(0, 1.4, -0.2), { color: ['#FFE9A0', '#FFFFFF'], count: 18, spread: 0.7, shape: 'star' });
    });
    s.at(0.28, () => glint(s, worldOf(tip, 0, 0), { size: 0.289 }));
    // The acquired sword becomes the one making the spin attack. Tuck it
    // behind the left edge, then sweep the point right around the pedestal.
    const radius = s.fit(0.534, 0.31);
    const st = { a: Math.PI };
    pv.rotation.order = 'YXZ';
    s.tl.to(pv.position, { x: -radius, y: -1.48, z: -0.063, duration: 0.171, ease: 'sine.inOut' }, 0.306);
    s.tl.to(pv.rotation, { z: Math.PI / 2, y: 0, duration: 0.171, ease: 'power1.inOut' }, 0.306);
    const place = () => {
      const a = st.a;
      pv.position.set(radius * Math.cos(a), -1.48 - 0.148 * Math.sin(a), (0.636 + radius) * Math.sin(a) - 0.063);
      pv.rotation.set(0.087 * Math.cos(a), Math.PI - a, Math.PI / 2, 'YXZ');
    };
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.477, () => {
      stop = s.fx.trail(tip, { color: '#BFE3FF', width: 0.112, length: 11, intensity: 1.735 });
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 1.1 });
    });
    s.tl.to(st, { a: Math.PI + TAU * 1.086, duration: 0.302, ease: 'power1.inOut', onUpdate: place }, 0.477);
    s.at(0.779, () => {
      stop?.(0.153);
      s.fx.shockwave(floorPt(s, 0, 0, 0.03), { color: '#BFE3FF', radius: 1.5, duration: 0.389, thickness: 0.06, intensity: 2 });
      sparks(s, worldOf(tip, 0, 0), { color: ['#FFFFFF', '#BFE3FF'], count: 12 });
    });
    s.drop(I, 0.786, 0.13);
    // Three faceted heart containers refill from left to right.
    const outline: [number, number][] = [[0, 0.089], [0.086, 0.143], [0.163, 0.083], [0.157, -0.026],
      [0, -0.163], [-0.157, -0.026], [-0.163, 0.083], [-0.086, 0.143]];
    for (let i = 0; i < 3; i++) {
      const heart = stage(s, (i - 1) * 0.369, 1.123, 0.051);
      const t = 0.713 + 0.074 * i;
      const gem = parts(s, heart);
      gem.cut('*#EAA13D', [0, 0, 0], outline, 0.064);
      const ruby = pivot(s, heart, 0, 0, 0.044);
      gem.cut('#E71C34', [0, 0, 0], outline, 0.067, ruby).scale.set(0.815, 0.784, 1);
      gem.ball('+#FF8F80', [-0.061, 0.051, 0.046], [0.039, 0.018, 0.008], ruby).rotation.z = 0.563;
      popIn(s, heart, 0.647 + i * 0.043, 0.134, 1, 'back.out(1.674)');
      popIn(s, ruby, t, 0.123, 1, 'back.out(2.175)');
      s.tl.fromTo(heart.rotation, { y: -1.432 }, { y: 0.267, duration: 0.213, ease: 'power2.out', immediateRender: false }, t - 0.055);
      s.drop(heart, 1.031, 0.144);
    }
  },

  // Malenia — a scarlet-rot flower blooms open on the pedestal and bursts into spores; then the Waterfowl Dance: three flurries and crimson feathers.
  malenia: (s) => {
    const FL = s.fx.add(new THREE.Group());
    FL.position.copy(s.disc).setY(s.disc.y + 0.02);
    // Three staggered whorls. Cup the middle of the blade and curl the
    // serrated tip back over the petal below it.
    const bloom = parts(s, FL);
    const filament = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.027, 0.21, 0.073),
      new THREE.Vector3(0.026, 0.378, 0.235), new THREE.Vector3(0, 0.444, 0.495),
    ]);
    const thread = new THREE.TubeGeometry(filament, 16, 0.006, 5);
    const stamen = solidMat(s, '#FF7639', { emissive: '#F85621', emissiveIntensity: 1.243 });
    for (let layer = 0; layer < 3; layer++) {
      const petal = new THREE.PlaneGeometry(1, 1, 10, 21);
      const pos = petal.getAttribute('position');
      const colors = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
      const root = new THREE.Color('#700A1C'), edge = new THREE.Color(layer === 2 ? '#FF8F38' : '#FF4B38');
      const shade = new THREE.Color();
      for (let j = 0; j < pos.count; j++) {
        const f = 0.5 - pos.getY(j), u = 2 * pos.getX(j);
        const width = (0.008 + 0.19 * Math.sin(Math.PI * f) ** 0.722) * (1 + 0.158 * Math.sin(22 * f + u));
        const curl = 1.975 * f;
        const length = 0.584 - layer * 0.053;
        pos.setXYZ(j, u * width + f ** 2 * 0.095, Math.sin(curl) * length + u * u * 0.217 * width,
          (1 - Math.cos(curl)) * length - 0.041 * Math.abs(u) + 0.018 * Math.sin(f * 18 + u * 4));
        shade.copy(root).lerp(edge, Math.min(1, 0.13 + f * 0.73 + Math.abs(u) * 0.24));
        colors.setXYZ(j, shade.r, shade.g, shade.b);
      }
      petal.setAttribute('color', colors);
      petal.computeVertexNormals();
      const blush = solidMat(s, '#F5CEC7', { emissive: '#93241C', emissiveIntensity: 0.437 + layer * 0.142, rough: 0.617, metal: 0.151 });
      blush.vertexColors = true;
      const n = 11 - layer * 2;
      for (let i = 0; i < n; i++) {
        const whorl = pivot(s, FL, 0, 0.036 + layer * 0.036);
        whorl.rotation.y = TAU * i / n + 0.486 * layer;
        const H = pivot(s, whorl, 0, 0, 0.086 - 0.021 * layer);
        const start = 0.009 + 0.062 * layer + 0.041 * (i % 3);
        H.rotation.x = -0.643;
        prop(s, petal, blush, undefined, H);
        s.tl.to(H.rotation, { x: 0.507 - 0.226 * layer, duration: 0.294, ease: 'back.out(1.471)' }, start);
        s.tl.to(H.rotation, { x: 0.444 - 0.272 * layer, duration: 0.285, ease: 'sine.inOut' }, start + 0.31);
        if (layer === 0) continue;
        const stem = pivot(s, whorl, 0, 0.045, 0.075);
        stem.rotation.x = layer === 1 ? 0.36 : -0.096;
        prop(s, thread, stamen, undefined, stem);
        bloom.ball('+#FFBF50', [0, 0.444, 0.495], [0.026, 0.014, 0.016], stem);
        popIn(s, stem, start + 0.118, 0.231, 1.001, 'back.out(1.641)');
      }
    }
    popIn(s, FL, 0, 0.209, s.fit(1.198, 1.065), 'power2.out');
    s.tl.to(FL.rotation, { y: 1.018, duration: 0.781, ease: 'power2.out' }, 0);
    s.at(0, () => s.fx.sfx('vfx_flame', { volume: 0.35, rate: 0.65 }));
    s.at(0.3, () => {
      burst(s, {
        count: 40,
        at: floorPt(s, 0, 0.3, 0.15),
        spread: 0.7,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.6], swirl: [0.2, 0.9] },
        life: [0.7, 1.3],
        size: [0.04, 0.07],
        color: ['#FFD08A', '#FF8A4A', '#FFF0C0'],
        gravity: -0.8,
        drag: 1.2,
        shape: 'ember',
        intensity: [2.4, 3.6],
      });
      smoke(s, floorPt(s, 0, 0, 0.1), { count: 8, color: ['#9C2B1E', '#6E1A14'], opacity: [0.18, 0.3], spread: 0.5 });
      s.fx.light(floorPt(s, 0, 0, 0.3), { color: '#FF4A3A', intensity: 10, duration: 0.6 });
    });
    s.drop(FL, 0.85, 0.25);
    // Three linked, alternating cuts. Sample the sweep in the plane of
    // the blade so the feathers scatter where the gold edge passed.
    const dance = stage(s, 0, 0, -0.268);
    const wrist = pivot(s, dance);
    const metal = parts(s, wrist);
    const katana = sword(s, wrist, { len: 1.121, w: 0.065, curve: 0.127, guard: 'none', gripLen: 0.228, gripR: 0.039,
      steel: '#BF913E', emissive: '#F0A747', glowI: 0.991, grip: '#977333' });
    metal.cut('*#C99746', [0.06, -0.195, 0], [[0, 0], [0.146, -0.048], [0.099, -0.249], [0.035, -0.343], [-0.027, -0.25]], 0.068);
    metal.ring('*#D6A350', [0, -0.103, 0.058], 0.081, 0.021);
    for (let i = 0; i < 4; i++) metal.rod('*#BC9144', [-0.082, -0.049 - i * 0.042, 0.043],
      [0.056, -0.063 - i * 0.042, 0.056], 0.021, 0.017);
    const tip = pivot(s, katana.g, -0.157, 1.123);
    const spin = { a: 2.891 };
    const position = () => {
      const a = spin.a;
      wrist.position.set(Math.cos(a) * 0.269, Math.sin(a) * 0.137, 0.077 * Math.cos(2 * a));
      wrist.rotation.set(0, 0, a - Math.PI / 2 + 0.123);
    };
    position();
    popIn(s, dance, 0.309, 0.115, s.fit(1.007, 0.872), 'power2.out');
    const arcs = [2.891, -0.363, 3.974, -1.732];
    [0.396, 0.542, 0.697].forEach((t, i) => {
      const start = arcs[i]!, end = arcs[i + 1]!, span = 0.131 + i * 0.024;
      let stop: ((fade?: number) => void) | undefined;
      s.at(t, () => { stop = s.fx.trail(tip, { color: i % 2 ? '#FFCA7F' : '#EF4467', width: 0.072, length: 10, intensity: 1.794 }); });
      s.tl.to(spin, { a: end, duration: span, ease: 'power1.inOut', onUpdate: position }, t);
      s.at(t + span, () => stop?.(0.113));
      for (let j = 0; j < 3; j++) {
        const u = (j + 1) / 4;
        const a = THREE.MathUtils.lerp(start, end, u <= 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2);
        s.at(t + span * u, () => {
          const at = s.p(Math.cos(a) * s.fit(1.254, 1.052), Math.sin(a) * 1.135, -0.11);
          s.fx.slash(at, { angle: a + Math.PI / 2, length: 0.761, width: 0.033,
            color: j % 2 ? '#FFC4A8' : '#E6C35C', duration: 0.21, intensity: 2.906 });
          flakes(s, at, { color: ['#D7263D', '#8E1020', '#E6C35C'], shape: 'feather', count: 5, speed: [0.8, 2],
            spread: 0.15, gravity: 0.8, size: [0.075, 0.163] });
        });
      }
    });
    s.at(0.381, () => s.fx.sfx('mythic_wings', { volume: 0.312, rate: 1.3 }));
    s.drop(dance, 0.841, 0.157);
  },

  // Ryu Hayabusa — 忍 flashes, four ninpo Fire Wheels orbit the slab trailing flame, and a windmill shuriken boomerangs behind it.
  'ryu-hayabusa': (s) => {
    word(s, '忍', { t: 0, font: 'cjk', weight: 900, fill: '#DDE3EA', stroke: '#1A237E', halo: '#4A6BFF', w: 0.5, aspect: 1, hold: 0.3 });
    const wheels: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const w = s.fx.add(new THREE.Group());
      const halo = parts(s, w);
      halo.ring('+#FF8F27', [0, 0, 0], 0.129, 0.014);
      halo.ring('+#F03A13', [0, 0, 0], 0.101, 0.013);
      const rotor = new THREE.Group();
      w.add(rotor);
      for (let j = 0; j < 5; j++) {
        const a = TAU * j / 5;
        const flame = new THREE.Group();
        flame.rotation.z = a;
        rotor.add(flame);
        halo.rod('+#F84B11', [0, 0.106, 0], [-0.127, 0.153, 0], 0.038, 0.005, flame);
        halo.rod('+#FFCF6A', [0, 0.117, 0.009], [-0.08, 0.138, 0.018], 0.016, 0.002, flame);
      }
      s.tl.to(rotor.rotation, { z: -TAU * (s.ctx.sm.rig.calm ? 0.19 : 1.846), duration: 0.712, ease: 'none' }, 0.05);
      w.scale.setScalar(0.001);
      s.billboard(w);
      wheels.push(w);
    }
    const rt = s.right.clone().setY(0).normalize();
    const fw = s.toCam.clone().setY(0).normalize();
    const c0 = s.p(0, -0.05, 0);
    const st = { u: 0 };
    const place = () =>
      wheels.forEach((w, i) => {
        const a = (i / 4) * TAU + st.u * TAU * 1.1;
        w.position.copy(c0).addScaledVector(rt, Math.cos(a) * s.fit(1.217, 1.02)).addScaledVector(fw, Math.sin(a) * 0.731).addScaledVector(s.up, Math.sin(a * 2 + i) * 0.207 - 0.312);
      });
    place();
    wheels.forEach((w, i) => s.tl.to(w.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(2)' }, 0.05 + i * 0.03));
    s.tl.to(st, { u: 1, duration: 0.62, ease: 'none', onUpdate: place }, 0.05);
    const stops: ((fade?: number) => void)[] = [];
    s.at(0.06, () => {
      for (const w of wheels) stops.push(s.fx.trail(w, { color: '#FF8A2A', width: 0.07, length: 10, intensity: 2 }));
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 });
      s.fx.light(c0, { color: '#FF7A2A', intensity: 8, duration: 0.7 });
    });
    s.at(0.67, () => {
      for (const stop of stops) stop(0.15);
      for (const w of wheels) embers(s, w.position, { color: ['#FFB060', '#FF5A1A'], count: 10, spread: 0.08 });
    });
    for (const w of wheels) s.drop(w, 0.68, 0.06);
    // Each of the four knives folds independently at its steel hinge.
    // Spin lives on the hub, so the turn at the far end of the throw is continuous.
    const A = s.p(s.fit(1.273, 0.944), 0.738, -0.164);
    const B = s.p(s.fit(-1.183, -0.947), 0.355, -0.439);
    const C = s.p(s.fit(1.043, 0.852), 0.188, 0.031);
    const hub = s.fx.add(new THREE.Group());
    faceCam(s, hub);
    const shur = new THREE.Group();
    hub.add(shur);
    const steel = parts(s, shur);
    steel.ring('*#333756', [0, 0, 0], 0.094, 0.052);
    steel.ring('*#FFC86F', [0, 0, 0.036], 0.081, 0.016);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Group();
      spoke.rotation.z = Math.PI * i / 2;
      shur.add(spoke);
      const hinge = new THREE.Group();
      hinge.position.set(0, 0.119, i % 2 ? 0.016 : -0.016);
      spoke.add(hinge);
      steel.cut('*#8296C1', [-0.047, 0.127, 0], [[0.065, -0.038], [-0.059, 0], [-0.032, 0.128], [-0.151, 0.324], [0.026, 0.226], [0.064, 0.114]], 0.037, hinge);
      steel.cut('#D9E7FA', [-0.042, 0.197, 0.026], [[0.073, 0.081], [0.027, 0.233], [-0.155, 0.348], [-0.001, 0.209]], 0.004, hinge);
      steel.rod('*#26294F', [-0.008, 0.058, 0.028], [-0.036, 0.184, 0.029], 0.019, 0.006, hinge);
      steel.ring('*#E1B266', [0, 0.007, 0.043], 0.027, 0.009, hinge);
      steel.ball('+#512FD9', [0, 0.007, 0.046], [0.013, 0.013, 0.01], hinge);
      s.tl.fromTo(hinge.rotation, { z: -1.161 }, { z: 0, duration: 0.146, ease: 'back.out(1.8)' }, 0.053 + i * 0.019);
      s.tl.to(hinge.rotation, { z: -1.191, duration: 0.113, ease: 'power2.inOut' }, 0.846 + i * 0.014);
    }
    const size = s.fit(1.207, 0.962);
    popIn(s, shur, 0.027, 0.143, size);
    const turns = s.ctx.sm.rig.calm ? 0.5 : 3.5;
    s.tl.to(shur.rotation, { z: turns * TAU + 0.472, duration: 0.819, ease: 'power1.inOut' }, 0.037);
    s.tl.fromTo(hub.rotation, { y: hub.rotation.y + 0.814 }, { y: hub.rotation.y, duration: 0.222 }, 0.067);
    fly(s, hub, { from: A, to: B, t: 0.137, dur: 0.244, arc: 0.438, ease: 'power1.out', trail: { color: '#9FB3FF', width: 0.069 } });
    fly(s, hub, { from: B, to: C, t: 0.428, dur: 0.301, arc: -0.531, ease: 'power1.in', trail: { color: '#9FB3FF', width: 0.065 } });
    hub.position.copy(A);
    hub.visible = true;
    s.at(0.137, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.5 }));
    s.at(0.388, () => sparks(s, B, { count: 16, color: ['#C4E7FF', '#FFD570'] }));
    s.at(0.737, () => glint(s, C, { size: 0.277, color: '#A6F7FF' }));
    s.drop(hub, 0.996, 0.147);
  },

  // Darth Vader — a cold respirator exhale, the red saber ignites at his side, and a black glove closes into a Force choke.
  'darth-vader': (s) => {
    for (const t of [0, 0.34]) {
      s.at(t, () =>
        s.fx.burst({
          count: 6,
          at: s.p(-0.35, 0.95, 0.15),
          spread: 0.04,
          velocity: { dir: dirOf(s, -0.4, -0.1, 1), cone: 0.5, speed: [0.3, 0.7] },
          life: [0.5, 0.8],
          size: [0.1, 0.18],
          endScale: 2.4,
          color: ['#DDE3EA', '#AEB6BF'],
          drag: 1.6,
          gravity: -0.2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.45, 0.6],
        }),
      );
    }
    s.at(0, () => s.fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.6 }));
    const V = stage(s, s.fit(-0.997, -0.812), -0.41, 0.116);
    const pv = pivot(s, V, 0, 0, 0, -0.431);
    const ls = lightsaber(s, pv, '#FF1210', 1.125, 1.91, 0.72);
    const handle = parts(s, pv);
    // Offset emitter shroud, clamp, ignition stud and six rubber grips.
    handle.rod('*#15141B', [0, -0.077, 0], [0, 0.017, 0], 0.041, 0.047);
    handle.box('*#2D3037', [0.026, 0.009, 0], [0.049, 0.098, 0.07]).rotation.z = 0.322;
    handle.rod('*#DEE3E3', [0, -0.147, 0], [0, -0.104, 0], 0.045);
    handle.box('*#555364', [-0.047, -0.123, 0], [0.024, 0.071, 0.062]);
    handle.ball('+#FF180D', [0, -0.09, 0.034], [0.012, 0.013, 0.012]);
    handle.rod('*#ADB0B7', [0, -0.29, 0], [0, -0.246, 0], 0.044, 0.036);
    handle.ring('*#C0C0CE', [0, -0.303, 0], 0.025, 0.006);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      handle.box('#19191D', [Math.cos(a) * 0.036, -0.221, Math.sin(a) * 0.036], [0.015, 0.131, 0.021]).rotation.y = -a;
    }
    popIn(s, V, 0.026, 0.128, s.fit(1.421, 1.275));
    s.tl.to(pv.rotation, { z: 0.217, duration: 0.371, ease: 'power2.out' }, 0.107);
    s.tl.to(pv.rotation, { z: -0.111, duration: 0.231, ease: 'sine.inOut' }, 0.569);
    s.tl.to(ls.blade.scale, { y: 1, duration: 0.13, ease: 'power2.out' }, 0.14);
    s.tl.to(ls.blade.scale, { y: 0.001, duration: 0.1, ease: 'power2.in' }, 0.84);
    s.at(0.14, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 0.6 });
      s.fx.light(worldOf(pv, 0, 0.5, 0.1), { color: '#FF1A1A', intensity: 9, duration: 0.75 });
      sparks(s, worldOf(pv, 0, 0.02, 0), { color: ['#FFFFFF', '#FF4A4A'], count: 8, speed: [1, 2.5] });
    });
    s.drop(V, 0.96, 0.05);
    const x = s.fit(1.034, 0.824);
    const H = stage(s, x, -0.317, 0.094);
    const glove = hand(s, H, '*#22222B', '#34343F');
    const leather = parts(s, glove.root);
    const pose = glove.root;
    pose.rotation.set(-0.141, -0.643, 0.116, 'ZYX');
    leather.rod('#1C1B22', [0, -0.393, 0], [0, -0.127, 0], 0.147, 0.112);
    for (let i = 0; i < 7; i++)
      leather.rod('*#34323B', [0, -0.391 + i * 0.039, 0], [0, -0.376 + i * 0.039, 0], 0.151 - i * 0.005);
    for (const finger of [...glove.fingers, glove.thumb]) for (const joint of finger.joints) {
      leather.rod('*#46434C', [0, 0.011, 0], [0, 0.017, 0], 0.038, 0.037, joint);
      leather.rod('#4F424B', [-0.031, 0.02, 0.017], [-0.025, 0.061, 0.012], 0.005, 0.003, joint);
    }
    const squeeze = { p: 0 };
    glove.pose([0.119, 0.194, 0.398, 0.561], 0.169, 0.04);
    popIn(s, H, 0.146, 0.228, s.fit(1.91, 1.659), 'power2.out');
    const lift = s.p(x, 0.213, 0.181);
    s.tl.to(H.position, { x: lift.x, y: lift.y, z: lift.z, duration: 0.276, ease: 'power2.out' }, 0.199);
    s.tl.to(pose.rotation, { z: 0.47, y: -1.087, x: -0.175, duration: 0.347, ease: 'sine.inOut' }, 0.309);
    s.tl.to(squeeze, { p: 1, duration: 0.254, ease: 'power2.in', onUpdate: () => {
      const t = squeeze.p;
      glove.pose([0.119 + 0.472 * t, 0.194 + 0.575 * t, 0.398 + 0.568 * t, 0.561 + 0.376 * t], 0.169 - 0.151 * t, 0.04 + t * 0.881);
    } }, 0.325);
    s.tl.to(pose.position, { y: 0.061, duration: 0.107, ease: 'power3.out' }, 0.554);
    s.tl.to(pose.rotation, { y: -0.597, z: 0.167, duration: 0.264, ease: 'sine.inOut' }, 0.657);
    // Buckled steel bands draw in around the hand, then split at the pinch.
    const fragments = parts(s, H);
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10;
      const link = fragments.box('*#A39794', [Math.cos(a) * 0.33, 0.102 + Math.sin(a) * 0.317, -0.059], [0.081, 0.033, 0.031]);
      link.rotation.z = Math.PI / 2 + a;
      popIn(s, link, 0.246 + i * 0.011, 0.112);
      s.tl.to(link.position, { x: Math.cos(a) * 0.194, y: 0.104 + Math.sin(a) * 0.167, duration: 0.155, ease: 'power2.in' }, 0.416);
      s.tl.to(link.position, { x: Math.cos(a) * 0.315, y: -0.436 - s.rng() * 0.118, z: (i % 3 - 1) * 0.132, duration: 0.213 + i * 0.012, ease: 'power2.in' }, 0.581);
      s.tl.to(link.rotation, { z: -a, x: TAU, duration: 0.241, ease: 'none' }, 0.581);
      s.tl.to(link.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.104 }, 0.691 + i * 0.009);
    }
    s.at(0.56, () => {
      const at = worldOf(pose, 0, 0.127, 0.107);
      s.fx.burst({
        count: 18,
        at,
        ring: { radius: [0.35, 0.5], axis: 'z' },
        velocity: { radial: [-2.5, -1.5] },
        life: [0.15, 0.25],
        size: [0.015, 0.03],
        color: ['#FF2A2A', '#5A0000'],
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.4,
      });
      s.fx.shock(at, { strength: 0.012, radius: 0.25, duration: 0.35 });
      s.fx.light(at, { color: '#FF1A1A', intensity: 6, duration: 0.35 });
    });
    s.drop(H, 0.95, 0.2);
  },
};

export default SET;
