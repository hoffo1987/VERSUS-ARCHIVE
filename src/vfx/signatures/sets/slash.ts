import * as THREE from 'three/webgpu';
import type { Vec3In } from '../../particles';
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
  starShape,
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
 * A lit ribbon (scarf cloth, symbiote goo) trailing behind a moving head: the head is sampled every frame and the
 * body follows its history. Width runs along `side` (world). No per-frame allocation.
 */
function strip(
  s: Sig,
  o: { n: number; width: number; mat: THREE.Material; head: (out: THREE.Vector3) => void; side?: THREE.Vector3; taper?: number },
): THREE.Mesh {
  const n = o.n;
  const pts = Array.from({ length: n }, () => new THREE.Vector3());
  const geo = new THREE.PlaneGeometry(1, 1, n - 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  nor.setUsage(THREE.DynamicDrawUsage);
  const mesh = prop(s, geo, o.mat);
  const side = (o.side ?? s.up).clone().normalize();
  const head = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const taper = o.taper ?? 0.75;
  let primed = false;
  const un = s.fx.onUpdate(() => {
    if (!mesh.parent) {
      un();
      return;
    }
    o.head(head);
    if (!primed) {
      for (const p of pts) p.copy(head);
      primed = true;
    }
    for (let i = n - 1; i > 0; i--) pts[i]!.copy(pts[i - 1]!);
    pts[0]!.copy(head);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      tan.subVectors(pts[Math.max(0, i - 1)]!, pts[Math.min(n - 1, i + 1)]!);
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
  });
  return mesh;
}

/**
 * A ribbon rebuilt every frame from `at(f)` (f = 0 at the root → 1 at the tip), so it keeps its full length while
 * held still (strip() follows a history that collapses when its head stops). Width runs along `side` (or, without one,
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

function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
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
    const barMat = solidMat(s, '#9A9CA3', { metal: 0.9, rough: 0.32, emissive: orange, emissiveIntensity: 0.12 });
    const saws: { x: number; y: number; rz: number; len: number }[] = [
      { x: 0, y: 0.6, rz: 0, len: 0.8 },
      { x: -0.55, y: -0.05, rz: 0.95, len: 0.62 },
      { x: 0.55, y: -0.05, rz: -0.95, len: 0.62 },
    ];
    const stages: THREE.Group[] = [];
    saws.forEach((d, i) => {
      const S = stage(s, d.x, d.y, -0.12);
      const pv = pivot(s, S, 0, 0, 0, d.rz);
      extrude(s, pv, stadiumPts(0.15, d.len), barMat, 0.025);
      const ch = prop(s, new THREE.PlaneGeometry(0.28, d.len), chainMat, [0, d.len / 2, 0.016], pv);
      ch.renderOrder = 31;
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
    const S = stage(s, 0.95, -0.38, 0.12);
    const aim = -0.62;
    const pv = pivot(s, S, 0, 0, 0, aim - TAU);
    const steel = solidMat(s, '#2E2E33', { metal: 0.9, rough: 0.3 });
    for (const x of [-0.032, 0.032]) prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.52, 12), steel, [x, 0.34, 0], pv);
    extrude(s, pv, [[-0.07, 0.1], [0.07, 0.1], [0.08, -0.1], [0.13, -0.38], [-0.03, -0.42], [-0.07, -0.12]], solidMat(s, '#6D4C41', { metal: 0.05, rough: 0.7 }), 0.07, 0.01);
    pv.scale.setScalar(0.001);
    s.tl.to(pv.scale, { x: 1.3, y: 1.3, z: 1.3, duration: 0.14, ease: 'back.out(2)' }, 0);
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
    // two spent shells tumble out of the breech onto the pedestal
    const breech = s.p(0.95, -0.32, 0.16);
    [0, 1].forEach((i) => {
      const shell = prop(s, new THREE.CylinderGeometry(0.04, 0.04, 0.13, 10), solidMat(s, '#C62828', { metal: 0.3, rough: 0.45, emissive: '#C9A227', emissiveIntensity: 0.4 }));
      faceCam(s, shell, 0.5);
      fly(s, shell, { from: breech, to: floorPt(s, 1.1 + i * 0.22, 0.28 - i * 0.12, 0.04), t: 0.36 + i * 0.05, dur: 0.32, arc: 0.28, ease: 'power1.in', spin: [9, 4, 14] });
      s.drop(shell, 0.98, 0.2);
    });
    s.at(0.37, () => s.fx.sfx('ui_reroll', { volume: 0.35, rate: 1.15 }));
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
    const SIL: Pt[] = [
      [-0.02, 0],
      [0.02, 0],
      [0.02, 0.12],
      [0.085, 0.12],
      [0.085, 0.155],
      [0.03, 0.155],
      [0.03, 0.62],
      [0, 0.72],
      [-0.03, 0.62],
      [-0.03, 0.155],
      [-0.085, 0.155],
      [-0.085, 0.12],
      [-0.02, 0.12],
    ];
    const { geo, cx, cy } = extrudeGeo(SIL, 0.02, 0.004);
    const mat = solidMat(s, '#D8DDE6', { metal: 0.95, rough: 0.18, emissive: s.c.primary, emissiveIntensity: 0.3 });
    const ring = pivot(s, W, 0, 0, 0.04);
    const blades: THREE.Mesh[] = [];
    const N = 8;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU + Math.PI / 2;
      const pv = pivot(s, ring, Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0, a - Math.PI / 2);
      blades.push(prop(s, geo, mat, [cx, cy, 0], pv));
      popIn(s, pv, 0.03 + i * 0.022, 0.16);
    }
    s.tl.to(ring.rotation, { z: -1.4, duration: 0.42, ease: 'power2.inOut' }, 0.04);
    s.at(0, () => {
      s.fx.sfx('ui_swap', { volume: 0.45, rate: 1.25 });
      s.fx.light(s.p(0, 0, -0.2), { color: s.c.light, intensity: 8, duration: 0.5 });
      motes(s, s.p(0, 0, -0.3), { color: [s.c.light, '#FFE6A8'], count: 26, spread: 1.0, shape: 'star' });
    });
    // Circle Sword: all eight shoot outward along their own blades
    blades.forEach((m, i) => s.tl.to(m.position, { y: cy + 1.9, duration: 0.24, ease: 'power3.in' }, 0.46 + i * 0.012));
    s.at(0.5, () => {
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 1.35 });
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + Math.PI / 2 - 1.4;
        streaks(s, s.p(Math.cos(a) * 1.45, Math.sin(a) * 1.45 + 0.05, -0.3), dirOf(s, Math.cos(a), Math.sin(a)), { count: 4, spread: 0.08, color: [s.c.light, '#FFFFFF'] });
      }
    });
    s.drop(W, 0.72, 0.12);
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
    fang.scale.setScalar(0.001);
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
    const wireMat = solidMat(s, '#C9C3B5', { metal: 0.9, rough: 0.3 });
    const hookMat = solidMat(s, '#3A3F44', { metal: 0.85, rough: 0.35 });
    const sides = [
      { o: s.p(-0.38, -0.3, -0.05), a: s.p(-1.6, 1.25, -0.45) },
      { o: s.p(0.38, -0.3, -0.05), a: s.p(1.6, 1.12, -0.45) },
    ];
    for (const d of sides) {
      const hook = prop(s, new THREE.ConeGeometry(0.035, 0.11, 8), hookMat);
      hook.quaternion.setFromUnitVectors(Y_AXIS, d.a.clone().sub(d.o).normalize());
      const wireGeo = new THREE.BoxGeometry(0.008, 0.008, 1);
      wireGeo.translate(0, 0, 0.5);
      const wire = prop(s, wireGeo, wireMat);
      wire.scale.z = 0.001;
      fly(s, hook, { from: d.o, to: d.a, t: 0, dur: 0.12, ease: 'power2.out', onArrive: () => sparks(s, d.a, { count: 8, color: ['#FFFFFF', '#C9C3B5'], speed: [1, 2.5] }) });
      fly(s, hook, { from: d.a, to: d.o, t: 0.42, dur: 0.12, ease: 'power2.in' });
      hook.position.copy(d.o);
      const un = s.fx.onUpdate(() => {
        if (!wire.parent) {
          un();
          return;
        }
        wire.position.copy(d.o);
        wire.lookAt(hook.position);
        wire.scale.z = Math.max(0.001, d.o.distanceTo(hook.position));
      });
      for (const t of [0, 0.42]) s.at(t, () => smoke(s, d.o, { count: 6, color: ['#F4F4F2', '#D6D9DC'], size: [0.1, 0.2], rise: [0.3, 0.8], opacity: [0.2, 0.35] }));
      s.drop(hook, 0.56, 0.04);
      s.drop(wire, 0.56, 0.04);
    }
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
    const head = (out: THREE.Vector3) => {
      const u = st.u;
      s.p(-1.6 + u * 3.3, 0.05 + u * 0.25 + Math.sin(u * 9) * 0.12, -0.12 + Math.sin(u * 4) * 0.06, out);
    };
    s.tl.to(st, { u: 1, duration: 0.62, ease: 'power1.inOut' }, 0);
    const scarf = strip(s, { n: 26, width: 0.28, taper: 0.35, mat: solidMat(s, '#D42A32', { metal: 0, rough: 0.85, emissive: '#7A0F14', emissiveIntensity: 1.2 }), head });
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
    const S = stage(s, -0.98, -0.55, 0.06);
    const pv = pivot(s, S);
    const ex = sword(s, pv, { len: 1.08, w: 0.085, tip: 0.13, taper: 0.1, steel: '#EEF2F7', emissive: '#E5C25B', glowI: 0, guardW: 0.28, guardColor: '#D8B04A', grip: '#2C4BA0', gripLen: 0.22 });
    prop(s, new THREE.SphereGeometry(0.04, 12, 10), solidMat(s, '#D8B04A', { metal: 0.9, rough: 0.25 }), [0, -0.26, 0], pv);
    pv.scale.setScalar(0.001);
    // the wind sheath: swirling streaks around the hidden blade
    for (let i = 0; i < 3; i++) {
      s.at(i * 0.07, () => {
        s.fx.burst({
          count: 14,
          at: s.p(-0.98, -0.2 + i * 0.35, 0.06),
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
        at: s.p(-0.98, 0, 0.06),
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
      smoke(s, s.p(-0.98, -0.5, 0.06), { count: 6, color: ['#DDE6EE', '#B8C4CF'], opacity: [0.12, 0.22] });
    });
    // EXCALIBUR
    s.tl.to(ex.steel, { emissiveIntensity: 2.4, duration: 0.14, ease: 'power2.out' }, 0.4);
    s.at(0.4, () => {
      s.fx.sfx('rarity_epic', { volume: 0.35, rate: 1.1 });
      s.fx.pillar(s.p(-0.98, 0.45, 0.06), { color: '#FFE08A', radius: 0.14, height: 3, duration: 0.6, intensity: 2.2 });
      s.fx.light(s.p(-0.98, 0.3, 0.2), { color: '#FFE08A', intensity: 14, duration: 0.55 });
      motes(s, s.p(-0.98, 0.3, 0.06), { color: ['#FFE08A', '#FFFFFF'], count: 18, spread: 0.3, shape: 'star' });
    });
    word(s, 'EXCALIBUR!', { t: 0.42, font: 'serif', weight: 700, fill: '#FFE9A8', stroke: '#1E3478', halo: '#E5C25B', w: 1.45, hold: 0.4 });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.55 }));
    s.drop(S, 0.9, 0.22);
  },

  // Geralt — the wolf medallion swings in on its chain and starts humming (magic nearby); then the Aard sign blasts a gust.
  geralt: (s) => {
    const M = stage(s, -0.9, 1.02, 0.12);
    const P = pivot(s, M, 0, 0, 0, 0.9);
    const silver = solidMat(s, '#C9CCD2', { metal: 0.95, rough: 0.28 });
    prop(s, new THREE.BoxGeometry(0.012, 0.42, 0.012), silver, [0, -0.21, 0], P);
    const D = pivot(s, P, 0, -0.58, 0);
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
      const hits = [
        { t: 0.2, x: 0.72, y: 0.25, a: 0.6, len: 1.3, w: 0.035, curve: 0.18 },
        { t: 0.3, x: 0.75, y: -0.05, a: -0.55, len: 1.4, w: 0.035, curve: -0.2 },
        { t: 0.42, x: 0.6, y: -0.25, a: 0.05, len: 2.0, w: 0.06, curve: 0.26 },
      ];
      hits.forEach((d, i) => {
        s.at(d.t, () => {
          const at = s.p(d.x, d.y, 0.22);
          s.fx.slash(at, { angle: d.a, length: d.len, width: d.w, color: '#5CFF7A', duration: 0.3, intensity: 3.4, curve: d.curve });
          sparks(s, at, { color: ['#E4FFE8', '#5CFF7A'], count: 10, speed: [2, 4.5] });
          s.fx.light(at, { color: '#5CFF7A', intensity: 6 + i * 3, duration: 0.25 });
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
        const r = d.len * u * f;
        const wig = Math.sin(f * 7 + d.ph + st.w) * 0.12 * u * f;
        s.p(ox + ca * r - sa * wig, oy + sa * r + ca * wig, -0.08 + 0.13 * Math.min(1, r / 0.25), out);
      };
      s.tl.to(st, { u: 1, duration: 0.28, ease: 'power2.out' }, i * 0.025);
      s.tl.to(st, { w: 8, duration: 0.82, ease: 'none' }, 0);
      s.tl.to(st, { u: 0.35, duration: 0.25, ease: 'power2.in' }, 0.55);
      s.drop(rope(s, { n: 16, width: 0.12, taper: 0.6, mat: goo, at, side: dirOf(s, -sa, ca) }), 0.82, 0.15);
      s.at(0.26 + i * 0.025, () =>
        s.fx.burst({
          count: 5,
          at: s.p(ox + ca * d.len, oy + sa * d.len, 0.05),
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
    emblem(
      s,
      (c, w, h) => {
        const q = (p0: Pt, cp: Pt, p1: Pt, u: number): [number, number] => {
          const iu = 1 - u;
          return [iu * iu * p0[0] + 2 * iu * u * cp[0] + u * u * p1[0], iu * iu * p0[1] + 2 * iu * u * cp[1] + u * u * p1[1]];
        };
        const L: Pt = [w * 0.06, h * 0.42];
        const R: Pt = [w * 0.94, h * 0.42];
        const Ct: Pt = [w * 0.5, h * 0.66];
        const Cb: Pt = [w * 0.5, h * 1.12];
        poly(c, [[w * 0.16, h * 0.06], [w * 0.43, h * 0.24], [w * 0.34, h * 0.34], [w * 0.14, h * 0.2]], { fill: '#FFFFFF', stroke: '#2A0000', lineWidth: 4 });
        poly(c, [[w * 0.84, h * 0.06], [w * 0.57, h * 0.24], [w * 0.66, h * 0.34], [w * 0.86, h * 0.2]], { fill: '#FFFFFF', stroke: '#2A0000', lineWidth: 4 });
        c.beginPath();
        c.moveTo(L[0], L[1]);
        c.quadraticCurveTo(Cb[0], Cb[1], R[0], R[1]);
        c.quadraticCurveTo(Ct[0], Ct[1], L[0], L[1]);
        c.closePath();
        c.fillStyle = '#140405';
        c.fill();
        c.strokeStyle = '#E53935';
        c.lineWidth = 5;
        c.stroke();
        for (let i = 1; i < 12; i++) {
          const u = i / 12;
          const tc = q(L, Ct, R, u);
          poly(c, [q(L, Ct, R, u - 0.03), q(L, Ct, R, u + 0.03), [tc[0], tc[1] + h * 0.13]], { fill: '#F4F1EA' });
          const bc = q(L, Cb, R, u);
          poly(c, [q(L, Cb, R, u - 0.03), q(L, Cb, R, u + 0.03), [bc[0], bc[1] - h * 0.15]], { fill: '#F4F1EA' });
        }
      },
      { t: 0.34, w: 1.15, aspect: 0.55, px: 512, at: s.p(0, 1.16, -0.02), blend: 'alpha', hold: 0.38, drift: 1.08 },
    );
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
    const dot = s.p(0.36, 0.6, 0.12);
    s.at(0, () => {
      s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.8 });
      s.fx.beam(s.p(2.0, 1.05, 0.45), dot, { color: '#FF2A1A', width: 0.012, duration: 0.5, intensity: 3, attack: 0.03 });
      glint(s, dot, { color: '#FF4A3A', size: 0.16, life: 0.5 });
    });
    s.at(0.3, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 1.6 });
      s.fx.light(s.p(0, 0, 0.4), { color: '#FF5A1A', intensity: 6, duration: 0.3 });
    });
    // the mask: orange half with the eye slit, black half over the lost eye
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        const mask = new Path2D();
        mask.moveTo(cx, h * 0.04);
        mask.bezierCurveTo(w * 0.96, h * 0.06, w * 0.96, h * 0.62, cx, h * 0.97);
        mask.bezierCurveTo(w * 0.04, h * 0.62, w * 0.04, h * 0.06, cx, h * 0.04);
        c.save();
        c.clip(mask);
        c.fillStyle = '#FF8F00';
        c.fillRect(0, 0, cx, h);
        c.fillStyle = '#16161A';
        c.fillRect(cx, 0, cx, h);
        c.restore();
        c.strokeStyle = '#3A3A3E';
        c.lineWidth = 4;
        c.stroke(mask);
        poly(c, [[w * 0.18, h * 0.4], [w * 0.44, h * 0.43], [w * 0.42, h * 0.5], [w * 0.2, h * 0.47]], { fill: '#0A0A0C' });
        c.strokeStyle = '#2A2A2E';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(w * 0.3, h * 0.76);
        c.lineTo(w * 0.7, h * 0.76);
        c.moveTo(cx, h * 0.04);
        c.lineTo(cx, h * 0.97);
        c.stroke();
      },
      { t: 0.38, w: 0.56, aspect: 1.2, px: 256, at: s.p(-1.0, 0.42, 0.06), blend: 'alpha', hold: 0.42 },
    );
    s.at(0.56, () => glint(s, s.p(-1.1, 0.45, 0.12), { color: '#FFD08A', size: 0.24 }));
  },

  // Obi-Wan — the blue saber hums on in a Soresu guard and bats three blaster bolts away; then, of course: "Hello there."
  'obi-wan-kenobi': (s) => {
    const S = stage(s, 0.88, -0.5, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.55);
    const ls = lightsaber(s, pv, '#29B6F6', 1.05);
    s.tl.to(ls.blade.scale, { y: 1, duration: 0.12, ease: 'power2.out' }, 0.02);
    s.tl.to(ls.blade.scale, { y: 0.001, duration: 0.1, ease: 'power2.in' }, 0.84);
    s.at(0.02, () => {
      s.fx.sfx('mythic_laser', { volume: 0.3, rate: 0.75 });
      s.fx.light(s.p(0.6, 0, 0.3), { color: '#29B6F6', intensity: 7, duration: 0.8 });
    });
    const shots = [
      { t: 0.16, f: 0.75, from: s.p(2.2, 0.55, 0.3), out: dirOf(s, 0.4, 1, 0.2) },
      { t: 0.28, f: 0.45, from: s.p(2.2, -0.1, 0.35), out: dirOf(s, 0.9, 0.6, 0.3) },
      { t: 0.38, f: 0.62, from: s.p(2.2, 0.95, 0.25), out: dirOf(s, 1, -0.3, 0.4) },
    ];
    const boltMat = glowMat(s, '#FF3B30', { intensity: 3.2 }).material;
    shots.forEach((d, i) => {
      const hit = worldOf(pv, 0, d.f * 1.05, 0);
      const bolt = prop(s, new THREE.CylinderGeometry(0.013, 0.013, 0.26, 8), boltMat);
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
          s.fx.light(hit, { color: '#9FE3FF', intensity: 6, duration: 0.15 });
        },
      });
      fly(s, bolt, { from: hit, to: hit.clone().addScaledVector(d.out, 2.4), t: d.t + 0.07, dur: 0.12, ease: 'none' });
      s.tl.to(pv.rotation, { z: 0.55 + (i % 2 ? -0.14 : 0.14), duration: 0.04, yoyo: true, repeat: 1 }, d.t + 0.04);
      s.drop(bolt, d.t + 0.2, 0.02);
    });
    s.at(0.23, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2 }));
    word(s, 'Hello there.', { t: 0.5, at: s.p(-0.2, 1.15, 0.05), font: 'serif', italic: true, weight: 700, fill: '#F2EDE4', halo: '#29B6F6', w: 1.35, hold: 0.4 });
    s.drop(S, 0.96, 0.05);
  },

  // Wolverine — SNIKT! three adamantium claws spring from his fist beside the slab, then rake three parallel cuts across the frame.
  wolverine: (s) => {
    const S = stage(s, 0.8, -0.48, 0.16);
    const fist = pivot(s, S, 0, 0, 0, -0.45);
    const steel = solidMat(s, '#DCE1E8', { metal: 0.98, rough: 0.14 });
    for (const x of [-0.075, 0, 0.075]) extrude(s, pivot(s, fist, x, 0, 0, -x * 0.8), bladePts(0.62, 0.048, 0.05, 0.14, 0.35), steel, 0.018, 0.003);
    fist.scale.set(1, 0.001, 1);
    s.tl.to(fist.scale, { y: 1, duration: 0.07, ease: 'power4.out' }, 0);
    s.tl.to(fist.scale, { y: 0.001, duration: 0.07, ease: 'power3.in' }, 0.62);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 2 }));
    s.at(0.08, () => {
      for (const x of [-0.075, 0, 0.075]) glint(s, worldOf(fist, x - 0.05, 0.6, 0.02), { size: 0.16 });
      sparks(s, worldOf(fist, 0, 0.04, 0), { color: ['#FFFFFF', '#FFC20E'], count: 10, speed: [1.5, 3] });
      s.fx.light(worldOf(fist, 0, 0.3, 0.1), { color: '#FFE7A0', intensity: 6, duration: 0.3 });
    });
    word(s, 'SNIKT!', { t: 0.04, at: s.p(1.08, 0.62, 0.1), font: 'display', weight: 900, skew: -0.2, fill: '#FFC20E', stroke: '#2B3990', w: 0.9, hold: 0.36 });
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
    const G = stage(s, 0.45, 0.25, -0.15);
    const pv = pivot(s, G, 0, 0, 0, 0.75);
    extrude(s, pv, [[-0.16, 0.04], [0.16, 0.04], [0.16, 1.8], [0.06, 2.02], [-0.12, 1.92], [-0.16, 1.72]], solidMat(s, '#6A6A74', { metal: 0.85, rough: 0.4 }), 0.07, 0.012);
    prop(s, new THREE.BoxGeometry(0.44, 0.07, 0.1), solidMat(s, '#2A2A2E', { metal: 0.8, rough: 0.45 }), [0, 0, 0], pv);
    prop(s, new THREE.CylinderGeometry(0.035, 0.035, 0.34, 10), solidMat(s, '#2B2320', { metal: 0.05, rough: 0.85 }), [0, -0.2, 0], pv);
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
    s.tl.to(pv.rotation, { z: -2.72, duration: 0.18, ease: 'power3.in' }, 0.12);
    s.at(0.12, () => s.fx.sfx('card_whoosh', { volume: 0.5, rate: 0.5 }));
    s.at(0.3, () => {
      const hit = worldOf(pv, 0, 1.4, 0.05);
      s.fx.sfx('mythic_punch', { volume: 0.5, rate: 0.7 });
      s.fx.shake(0.24);
      s.fx.hitStop(0.045, 0.06);
      s.fx.fov(2);
      sparks(s, hit, { color: ['#FFD08A', '#FF7A3A'], count: 26, speed: [2.5, 6], cone: 1.3 });
      shards(s, hit, { color: ['#CFC7B8', '#8E877C', '#4A4A52'], count: 16, speed: [1.5, 3.5] });
      smoke(s, hit, { count: 10, color: ['#7E776D', '#5A544C'], size: [0.25, 0.45] });
      s.fx.crack(floorPt(s, 0.7, 0), { color: '#C2261E', radius: 0.55, duration: 0.8, intensity: 1.8 });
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
    const Z = stage(s, 0.95, -0.4, -0.16);
    const pv = pivot(s, Z, 0, -0.7, 0, 0);
    extrude(s, pv, [[-0.12, 0], [0.14, 0], [0.17, 1.18], [-0.02, 1.44], [-0.12, 1.34]], solidMat(s, '#CDD1D7', { metal: 0.95, rough: 0.18, emissive: '#FF7A1A', emissiveIntensity: 0.35 }), 0.035, 0.008);
    prop(s, new THREE.CylinderGeometry(0.032, 0.032, 0.34, 10), solidMat(s, '#EDEDE8', { metal: 0, rough: 0.9 }), [-0.01, -0.18, 0], pv);
    prop(s, new THREE.TorusGeometry(0.05, 0.012, 6, 16), solidMat(s, '#B8BCC2', { metal: 0.9, rough: 0.3 }), [-0.01, -0.39, 0], pv);
    s.tl.to(pv.position, { y: 0, duration: 0.18, ease: 'power3.out' }, 0);
    s.tl.to(pv.rotation, { z: 0.55, duration: 0.12, ease: 'power2.out' }, 0.16);
    s.tl.to(pv.rotation, { z: -1.05, duration: 0.09, ease: 'power4.in' }, 0.28);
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
    // the Getsuga: a black crescent with a red-hot rim, flung across the top of the frame
    const cres = sprite(s, {
      w: 1.0,
      aspect: 0.62,
      px: 512,
      blend: 'alpha',
      opacity: 0,
      at: s.p(0.55, 0.4, 0.38),
      draw: (c, w, h) => {
        const cy = h / 2;
        const ox = w * 0.62;
        const orr = h * 0.47;
        const ix = w * 0.8;
        const ir = h * 0.5;
        const shape = () => {
          c.beginPath();
          c.arc(ox, cy, orr, Math.PI * 0.5, Math.PI * 1.5);
          c.arc(ix, cy, ir, Math.PI * 1.5, Math.PI * 0.5, true);
          c.closePath();
        };
        glow(c, '#FF3B1F', 30, () => {
          shape();
          c.fillStyle = '#0B0B0E';
          c.fill();
        });
        shape();
        c.strokeStyle = '#FF5A2A';
        c.lineWidth = 6;
        c.stroke();
        c.beginPath();
        c.arc(ox, cy, orr - 5, Math.PI * 0.62, Math.PI * 1.38);
        c.strokeStyle = '#FFE8D8';
        c.lineWidth = 3;
        c.stroke();
      },
    });
    // mirrored so the convex edge leads: it flies the way the blade swung (to the right)
    cres.mesh.scale.x = -1;
    cres.mesh.rotation.z = 0.35;
    s.tl.set(cres.mat, { opacity: 1 }, 0.36);
    fly(s, cres.obj, { from: cres.obj.position.clone(), to: s.p(2.3, 0.95, 0.42), t: 0.36, dur: 0.28, ease: 'power2.in' });
    s.tl.fromTo(cres.obj.scale, { x: 0.8, y: 0.8, z: 0.8 }, { x: 2, y: 2, z: 2, duration: 0.28, ease: 'power1.in', immediateRender: false }, 0.36);
    s.drop(cres.obj, 0.6, 0.06);
    s.at(0.36, () => {
      s.fx.sfx('mythic_void', { volume: 0.4, rate: 1.5 });
      s.fx.shake(0.18);
      s.fx.flash('#FF7A1A', 0.12, 0.2);
      s.fx.light(s.p(0.3, 0.5, 0.4), { color: '#FF5A1A', intensity: 14, duration: 0.4 });
    });
    s.at(0.48, () => {
      embers(s, s.p(1.3, 0.75, 0.35), { color: ['#FF3B1F', '#FFB070'], count: 18, spread: 0.6, rise: [0.2, 0.8] });
      smoke(s, s.p(1.1, 0.7, 0.3), { count: 8, color: ['#0B0B0E', '#1E0A06'], opacity: [0.3, 0.5], spread: 0.5 });
    });
    word(s, 'GETSUGA TENSHŌ!', { t: 0.34, italic: true, weight: 900, skew: -0.15, fill: '#F2EDE4', stroke: '#141418', halo: '#FF7A1A', w: 1.6, hold: 0.42 });
    s.drop(Z, 0.58, 0.18);
  },

  // Zoro — Santōryū: three katana fan out (one clenched "in the mouth" over the slab), cross in ONI GIRI; then he's lost again.
  'roronoa-zoro': (s) => {
    const kat = (parent: THREE.Object3D, grip: string, guardColor: string, steel?: string, emissive?: string) =>
      sword(s, parent, { len: 1.12, w: 0.06, curve: 0.04, tip: 0.1, guard: 'disc', guardW: 0.12, guardColor, grip, gripLen: 0.26, steel, emissive, glowI: 0.35 });
    const L = stage(s, -0.6, -0.25, -0.2);
    const Lp = pivot(s, L, 0, 0, 0, 0.55);
    kat(Lp, '#1F1F24', '#8A6A2A', '#2E2E36', '#5A0A0A'); // Shūsui: black blade
    const R = stage(s, 0.6, -0.25, -0.2);
    const Rp = pivot(s, R, 0, 0, 0, -0.55);
    kat(Rp, '#8B1A1A', '#6B5B3E'); // Sandai Kitetsu
    const M = stage(s, -0.56, 0.98, 0.04);
    const Mp = pivot(s, M, 0, 0, 0, -Math.PI / 2);
    kat(Mp, '#F2F2F2', '#C9A227'); // Wadō Ichimonji, "in the mouth"
    popIn(s, Lp, 0, 0.14);
    popIn(s, Rp, 0.04, 0.14);
    popIn(s, Mp, 0.08, 0.14);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.0 }));
    s.at(0.16, () => {
      glint(s, s.p(-1.2, 0.68, -0.1), { size: 0.22 });
      glint(s, s.p(1.2, 0.68, -0.1), { size: 0.22 });
      glint(s, s.p(0.56, 0.98, 0.1), { size: 0.2 });
    });
    // ONI GIRI: cross the three cuts just behind the glass, level with the hilts.
    s.tl.to(Lp.rotation, { z: -1.0, duration: 0.12, ease: 'power3.in' }, 0.28);
    s.tl.to(Rp.rotation, { z: 1.0, duration: 0.12, ease: 'power3.in' }, 0.28);
    s.at(0.36, () => {
      const at = s.p(0, -0.24, -0.28);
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
      w: 0.9,
      aspect: 0.5,
      px: 256,
      blend: 'alpha',
      opacity: 0,
      at: s.p(0.95, 0.75, 0.1),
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
    const end = s.p(1.2, -0.85, 0.25);
    const tip = lash(s, [s.p(0.55, -0.15, 0.1), s.p(1.35, 0.6, 0.2), s.p(1.7, -0.5, 0.15), end], 0.2, 0.28, 'power2.inOut');
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.2, () => {
      stop = s.fx.trail(tip, { color: '#B6FF5A', width: 0.05, length: 16, intensity: 2.2 });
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
    const K = stage(s, -0.72, 0.15, -0.08);
    const kp = pivot(s, K, 0, 0, 0, 1.15);
    sword(s, kp, { len: 1.1, w: 0.07, curve: 0.08, tip: 0.12, guardW: 0.2, guardColor: '#C9A227', grip: '#1C1C1C' });
    popIn(s, K, 0.3, 0.1);
    s.tl.to(kp.rotation, { z: -1.9, duration: 0.14, ease: 'power3.in' }, 0.38);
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
    const C = stage(s, 1.0, -0.55, -0.15);
    const pv = pivot(s, C, 0.9, 0.6, 0, -TAU + 0.18);
    extrude(s, pv, [[-0.15, 0.03], [0.15, 0.03], [0.15, 1.22], [0.03, 1.42], [-0.15, 1.42]], solidMat(s, '#C7CCD3', { metal: 0.95, rough: 0.22 }), 0.04, 0.008);
    prop(s, new THREE.BoxGeometry(0.34, 0.05, 0.09), solidMat(s, '#3B3B40', { metal: 0.8, rough: 0.4 }), [0, 0, 0], pv);
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10), solidMat(s, '#2A2420', { metal: 0.1, rough: 0.8 }), [0, -0.17, 0], pv);
    const materia = ['#5CFF7A', '#FFE14D'].map((col, i) => {
      const h = glowMat(s, col, { intensity: 0.5 });
      prop(s, new THREE.SphereGeometry(0.034, 12, 10), h.material, [0, 0.13 + i * 0.12, 0.03], pv);
      return h;
    });
    popIn(s, pv, 0, 0.12);
    s.tl.to(pv.position, { x: 0, y: 0, duration: 0.24, ease: 'power3.out' }, 0);
    s.tl.to(pv.rotation, { z: 0.18, duration: 0.24, ease: 'power3.out' }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 }));
    for (const h of materia) s.tl.to(h.intensity, { value: 3.2, duration: 0.12 }, 0.24);
    s.at(0.24, () => {
      glint(s, worldOf(pv, 0.0, 1.42, 0.05), { size: 0.26 });
      s.fx.light(worldOf(pv, 0, 0.2, 0.1), { color: '#5CFF7A', intensity: 7, duration: 0.5 });
    });
    // Cross Slash: five cuts that write 凶 (メ inside 凵), then the glyph burns in
    const K = { x: -0.98, y: 0.08 };
    const strokes = [
      { t: 0.3, x: 0, y: 0.1, a: -0.8, len: 0.75 },
      { t: 0.35, x: 0, y: 0.1, a: 0.8, len: 0.75 },
      { t: 0.41, x: -0.36, y: -0.02, a: Math.PI / 2, len: 0.7 },
      { t: 0.45, x: 0, y: -0.37, a: 0, len: 0.76 },
      { t: 0.49, x: 0.36, y: -0.02, a: Math.PI / 2, len: 0.7 },
    ];
    for (const d of strokes) {
      s.at(d.t, () => {
        const at = s.p(K.x + d.x, K.y + d.y, 0.2);
        s.fx.slash(at, { angle: d.a, length: d.len, width: 0.03, color: '#BFF4FF', duration: 0.5, intensity: 3.2 });
        sparks(s, at, { color: ['#FFFFFF', '#3BC9E8'], count: 6, speed: [1.5, 3] });
      });
    }
    s.at(0.3, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.3 }));
    s.at(0.47, () => s.fx.light(s.p(K.x, K.y, 0.3), { color: '#3BC9E8', intensity: 9, duration: 0.4 }));
    emblem(
      s,
      (c, w) => glow(c, '#3BC9E8', 24, () => text(c, '凶', { x: w / 2, y: w * 0.53, size: w * 0.84, font: 'cjk', weight: 900, fill: '#FFFFFF' })),
      { t: 0.52, w: 0.95, at: s.p(K.x, K.y, 0.18), color: '#BFF4FF', hold: 0.26 },
    );
    s.drop(C, 0.88, 0.2);
  },

  // Dante — Ebony & Ivory orbit the slab blazing in every direction while the style meter climbs D → SSS: "JACKPOT!"
  dante: (s) => {
    const guns = ['#4A4D55', '#EDEDE6'].map((col, i) => {
      const g = s.fx.add(new THREE.Group());
      const m = solidMat(s, col, { metal: i ? 0.55 : 0.85, rough: 0.28, emissive: i ? '#000000' : '#FF9A3A', emissiveIntensity: i ? 1 : 0.25 });
      prop(s, new THREE.BoxGeometry(0.36, 0.07, 0.045), m, [0.06, 0, 0], g);
      const grip = prop(s, new THREE.BoxGeometry(0.07, 0.17, 0.05), m, [-0.07, -0.09, 0], g);
      grip.rotation.z = 0.28;
      return g;
    });
    const q0 = s.fx.camera.quaternion.clone();
    const st = { u: 0 };
    const place = () => {
      guns.forEach((g, i) => {
        const a = st.u * TAU * 1.15 + i * Math.PI + 0.4;
        s.p(Math.cos(a) * 1.08, Math.sin(a) * 1.0, 0.1, g.position);
        g.quaternion.copy(q0);
        g.rotateZ(a);
      });
    };
    place();
    for (const g of guns) popIn(s, g, 0, 0.14, 1.6);
    s.tl.to(st, { u: 1, duration: 0.62, ease: 'power1.inOut', onUpdate: place }, 0);
    const muzzle = new THREE.Vector3();
    const dir = new THREE.Vector3();
    [0.08, 0.15, 0.22, 0.29, 0.36, 0.43, 0.5].forEach((t, i) => {
      s.at(t, () => {
        const g = guns[i % 2]!;
        worldOf(g, 0.26, 0.01, 0, muzzle);
        dir.set(1, 0, 0).applyQuaternion(g.quaternion);
        s.fx.burst({ count: 1, at: muzzle, life: 0.07, size: 0.22, endScale: 0.4, color: '#FFE2A8', shape: 'star', intensity: 5 });
        sparks(s, muzzle, { color: ['#FFE2A8', '#FF9A3A'], count: 6, dir, cone: 0.2, speed: [4, 8] });
        s.fx.burst({ count: 1, at: muzzle, spread: 0.02, velocity: { dir: s.up, cone: 0.6, speed: [1, 2] }, life: 0.5, size: 0.045, color: '#D4AF37', gravity: 7, drag: 0.5, shape: 'square', spin: [-12, 12], intensity: 1.6 });
        s.fx.light(muzzle, { color: '#FFB060', intensity: 6, duration: 0.1 });
      });
    });
    s.at(0.08, () => s.fx.sfx('clash_hit', { volume: 0.35, rate: 2.1 }));
    for (const g of guns) s.drop(g, 0.7, 0.15);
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
    atlas.repeat.set(0.5, 0.25);
    const setCell = (i: number) => atlas.offset.set((i % 2) * 0.5, 1 - (Math.floor(i / 2) + 1) * 0.25);
    setCell(0);
    const meter = s.fx.add(new THREE.Group());
    s.p(1.02, 0.62, 0.12, meter.position);
    s.billboard(meter);
    const rank = plane(s, meter, atlas, { w: 0.62, aspect: 0.5, blend: 'alpha' });
    popIn(s, meter, 0.04, 0.12);
    RANKS.forEach((_, i) => {
      const t = 0.06 + i * 0.055;
      const big = i === RANKS.length - 1;
      s.at(t, () => setCell(i));
      s.tl.fromTo(rank.mesh.scale, { x: big ? 1.7 : 1.25, y: big ? 1.7 : 1.25 }, { x: 1, y: 1, duration: big ? 0.14 : 0.05, ease: 'power2.out', immediateRender: false }, t);
    });
    s.at(0.39, () => {
      s.fx.sfx('round_win', { volume: 0.4, rate: 1.25 });
      glint(s, s.p(1.2, 0.72, 0.18), { size: 0.3 });
      s.fx.light(s.p(1.0, 0.6, 0.3), { color: '#FF2A2A', intensity: 7, duration: 0.4 });
    });
    word(s, 'JACKPOT!', { t: 0.44, at: s.p(-0.15, 1.15, 0.05), italic: true, weight: 900, skew: -0.18, fill: '#E6E6E6', stroke: '#C1121F', w: 1.25, hold: 0.4 });
    s.drop(meter, 0.9, 0.2);
  },

  // Link — "item get!": the Master Sword rises over the slab in golden rays; a Spin Attack rings the pedestal; three heart containers pop.
  link: (s) => {
    const I = stage(s, 0, 1.12, -0.06);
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
    sword(s, pv, { len: 0.75, w: 0.075, tip: 0.12, taper: 0.12, steel: '#E8EDF3', emissive: '#5C8DFF', glowI: 0.6, guard: 'none', grip: '#283593', gripLen: 0.2 });
    extrude(s, pv, [[-0.2, 0.06], [-0.07, -0.02], [0, 0.02], [0.07, -0.02], [0.2, 0.06], [0.13, -0.05], [0, -0.04], [-0.13, -0.05]], solidMat(s, '#3949AB', { metal: 0.8, rough: 0.3 }), 0.04, 0.006);
    prop(s, new THREE.SphereGeometry(0.022, 10, 8), glowMat(s, '#FFE14D', { intensity: 2.2 }).material, [0, -0.01, 0.035], pv);
    s.tl.to(pv.position, { y: 0, duration: 0.25, ease: 'power2.out' }, 0.02);
    s.tl.to(rays.mat, { opacity: 0.45, duration: 0.12 }, 0.1);
    s.tl.to(rays.mesh.rotation, { z: 0.8, duration: 0.6, ease: 'none' }, 0.1);
    s.at(0.18, () => {
      s.fx.sfx('rarity_rare', { volume: 0.5, rate: 1.0 });
      s.fx.light(s.p(0, 1.3, 0.2), { color: '#FFE9A0', intensity: 6, duration: 0.5 });
      motes(s, s.p(0, 1.4, -0.2), { color: ['#FFE9A0', '#FFFFFF'], count: 18, spread: 0.7, shape: 'star' });
    });
    s.at(0.28, () => glint(s, worldOf(pv, 0, 0.75, 0.04), { size: 0.34 }));
    s.drop(I, 0.5, 0.15);
    // Spin Attack: a blade of light whirls once around the slab, ringing the pedestal
    const rt = s.right.clone().setY(0).normalize();
    const fw = s.toCam.clone().setY(0).normalize();
    const c0 = s.p(0, -0.42, 0);
    const tip = new THREE.Object3D();
    const st = { u: 0 };
    const place = () => {
      const a = Math.PI + st.u * TAU * 1.05;
      tip.position.copy(c0).addScaledVector(rt, Math.cos(a) * 0.9).addScaledVector(fw, Math.sin(a) * 0.55);
    };
    place();
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.48, () => {
      stop = s.fx.trail(tip, { color: '#BFE3FF', width: 0.12, length: 14, intensity: 2 });
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 1.1 });
    });
    s.tl.to(st, { u: 1, duration: 0.26, ease: 'power1.inOut', onUpdate: place }, 0.48);
    s.at(0.74, () => {
      stop?.(0.15);
      s.fx.shockwave(floorPt(s, 0, 0, 0.03), { color: '#BFE3FF', radius: 1.5, duration: 0.4, thickness: 0.06, intensity: 2 });
      sparks(s, tip.position, { color: ['#FFFFFF', '#BFE3FF'], count: 12 });
    });
    // three heart containers
    const heart = canvasTex(
      s,
      (c, w) => {
        const rows = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
        const px = w / 8;
        rows.forEach((row, y) => {
          for (let x = 0; x < row.length; x++) {
            if (row[x] !== '1') continue;
            c.fillStyle = x === 1 && y === 1 ? '#FFD6D6' : '#E53935';
            c.fillRect((x + 0.5) * px, (y + 1) * px, px, px);
          }
        });
      },
      64,
      1,
    );
    heart.magFilter = THREE.NearestFilter;
    for (let i = 0; i < 3; i++) {
      const g = stage(s, -1.12 + i * 0.2, 1.04, 0.05);
      plane(s, g, heart, { w: 0.18, blend: 'alpha' });
      popIn(s, g, 0.72 + i * 0.06, 0.12);
      s.drop(g, 1.02, 0.18);
    }
  },

  // Malenia — a scarlet-rot flower blooms open on the pedestal and bursts into spores; then the Waterfowl Dance: three flurries and crimson feathers.
  malenia: (s) => {
    const FL = s.fx.add(new THREE.Group());
    FL.position.copy(s.disc).setY(s.disc.y + 0.02);
    const { geo, cx, cy } = extrudeGeo([[0, 0], [0.12, 0.12], [0.17, 0.35], [0.14, 0.58], [0.06, 0.75], [0, 0.8], [-0.06, 0.75], [-0.14, 0.58], [-0.17, 0.35], [-0.12, 0.12]], 0.02, 0.006);
    const mat = solidMat(s, '#C2263A', { metal: 0.1, rough: 0.5, emissive: '#7A0A14', emissiveIntensity: 0.7 });
    const hinges: THREE.Group[] = [];
    for (let i = 0; i < 8; i++) {
      const P = s.fx.add(new THREE.Group(), FL);
      P.rotation.y = (i / 8) * TAU + 0.2;
      const H = s.fx.add(new THREE.Group(), P);
      H.position.z = 0.16;
      H.rotation.x = 0.45;
      prop(s, geo, mat, [cx, cy, 0], H);
      hinges.push(H);
    }
    popIn(s, FL, 0, 0.2, 1, 'power2.out');
    hinges.forEach((H, i) => s.tl.to(H.rotation, { x: 1.38, duration: 0.3, ease: 'back.out(1.6)' }, 0.02 + (i % 2) * 0.04));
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
    // Waterfowl Dance: three flurries of short red-gold cuts all around her, feathers flying
    [0.45, 0.57, 0.69].forEach((t, k) =>
      s.at(t, () => {
        for (let j = 0; j < 3; j++) {
          const a = s.rng() * TAU;
          const r = 0.85 + s.rng() * 0.3;
          const at = s.p(Math.cos(a) * r, Math.sin(a) * r * 1.1, 0.15);
          s.fx.slash(at, {
            angle: s.rng() * Math.PI,
            length: 0.55 + s.rng() * 0.35,
            width: 0.035,
            color: j % 2 ? '#FFC4A8' : '#E6C35C',
            duration: 0.2,
            intensity: 3.2,
            delay: j * 0.025,
          });
          // crimson feathers burst where each cut lands (around the slab, never over the portrait)
          flakes(s, at, { color: ['#D7263D', '#8E1020', '#E6C35C'], shape: 'feather', count: 5, speed: [0.8, 2], spread: 0.2, gravity: 0.8, size: [0.09, 0.16] });
        }
        if (k === 0) s.fx.sfx('mythic_wings', { volume: 0.4, rate: 1.3 });
      }),
    );
  },

  // Ryu Hayabusa — 忍 flashes, four ninpo Fire Wheels orbit the slab trailing flame, and a windmill shuriken boomerangs behind it.
  'ryu-hayabusa': (s) => {
    word(s, '忍', { t: 0, font: 'cjk', weight: 900, fill: '#DDE3EA', stroke: '#1A237E', halo: '#4A6BFF', w: 0.5, aspect: 1, hold: 0.3 });
    const wheelMat = glowMat(s, '#FF7A2A', { intensity: 2.8 }).material;
    const wheels: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const w = prop(s, new THREE.TorusGeometry(0.1, 0.026, 8, 24), wheelMat);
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
        w.position.copy(c0).addScaledVector(rt, Math.cos(a)).addScaledVector(fw, Math.sin(a) * 0.6).addScaledVector(s.up, Math.sin(a * 2 + i) * 0.12);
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
    // the windmill shuriken: thrown wide behind the slab and back again
    const shur = prop(s, shapeGeo(starShape(0.24, 0.07, 4), 0.025, 0.006), solidMat(s, '#2A2D35', { metal: 0.9, rough: 0.3, emissive: '#3A4AA8', emissiveIntensity: 0.25 }));
    faceCam(s, shur);
    const A = s.p(1.9, 1.1, -0.3);
    const B = s.p(-1.35, 0.35, -0.4);
    fly(s, shur, { from: A, to: B, t: 0.12, dur: 0.26, arc: 0.25, ease: 'power1.out', spin: [0, 0, 32], trail: { color: '#9FB3FF', width: 0.05 } });
    fly(s, shur, { from: B, to: s.p(1.9, -0.2, -0.3), t: 0.38, dur: 0.26, arc: -0.2, ease: 'power1.in', spin: [0, 0, 32], trail: { color: '#9FB3FF', width: 0.05 } });
    s.at(0.12, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.5 }));
    s.drop(shur, 0.66, 0.04);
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
    const V = stage(s, -0.86, -0.55, 0.12);
    const pv = pivot(s, V, 0, 0, 0, -0.45);
    const ls = lightsaber(s, pv, '#FF1A1A', 1.1, 2, 0.75);
    popIn(s, V, 0.06, 0.1);
    s.tl.to(ls.blade.scale, { y: 1, duration: 0.13, ease: 'power2.out' }, 0.14);
    s.tl.to(ls.blade.scale, { y: 0.001, duration: 0.1, ease: 'power2.in' }, 0.84);
    s.at(0.14, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 0.6 });
      s.fx.light(worldOf(pv, 0, 0.5, 0.1), { color: '#FF1A1A', intensity: 9, duration: 0.75 });
      sparks(s, worldOf(pv, 0, 0.02, 0), { color: ['#FFFFFF', '#FF4A4A'], count: 8, speed: [1, 2.5] });
    });
    s.drop(V, 0.96, 0.05);
    // the Force choke: an open black glove... closes
    const glove = (c: CanvasRenderingContext2D, w: number, h: number, closed: boolean) => {
      c.save();
      c.shadowColor = '#FF1A1A';
      c.shadowBlur = 16;
      c.fillStyle = '#0B0B0D';
      const px = w * 0.5;
      const py = h * 0.64;
      rrect(c, px - w * 0.2, py - h * 0.16, w * 0.4, h * 0.34, w * 0.08);
      c.fill();
      rrect(c, px - w * 0.17, py + h * 0.14, w * 0.34, h * 0.18, w * 0.04);
      c.fill();
      const fingers: readonly (readonly [number, number, number])[] = closed
        ? [[-0.13, 0.1, 0], [-0.045, 0.11, 0], [0.045, 0.11, 0], [0.13, 0.1, 0]]
        : [[-0.15, 0.26, -0.32], [-0.05, 0.3, -0.1], [0.05, 0.29, 0.1], [0.15, 0.24, 0.3]];
      for (const [dx, len, ang] of fingers) {
        c.save();
        c.translate(px + dx * w, py - h * 0.13);
        c.rotate(ang);
        rrect(c, -w * 0.042, -len * h, w * 0.084, len * h + w * 0.04, w * 0.042);
        c.fill();
        c.restore();
      }
      c.save();
      c.translate(px - w * 0.19, py + h * 0.02);
      c.rotate(closed ? 0.9 : -0.85);
      rrect(c, -w * 0.045, -h * 0.2, w * 0.09, h * 0.22, w * 0.045);
      c.fill();
      c.restore();
      c.restore();
    };
    const H = stage(s, 0.98, 0.28, 0.12);
    const open = plane(s, H, (c, w, h) => glove(c, w, h, false), { w: 0.5, aspect: 1.1, blend: 'alpha', opacity: 0 });
    const fist = plane(s, H, (c, w, h) => glove(c, w, h, true), { w: 0.5, aspect: 1.1, blend: 'alpha', opacity: 0 });
    popIn(s, H, 0.38, 0.14);
    s.tl.to(open.mat, { opacity: 1, duration: 0.08 }, 0.38);
    s.tl.set(open.mat, { opacity: 0 }, 0.56);
    s.tl.set(fist.mat, { opacity: 1 }, 0.56);
    s.tl.fromTo(fist.mesh.scale, { x: 1.12, y: 1.12 }, { x: 1, y: 1, duration: 0.1, ease: 'power3.out', immediateRender: false }, 0.56);
    s.tl.to(fist.mesh.position, { x: 0.01, duration: 0.025, yoyo: true, repeat: 9, ease: 'none' }, 0.6);
    s.at(0.56, () => {
      const at = s.p(0.98, 0.32, 0.12);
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
