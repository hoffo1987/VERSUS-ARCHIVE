import * as THREE from 'three/webgpu';
import { type Range, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  embers,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  smoke,
  solidMat,
  sparks,
  streaks,
  text,
  word,
} from '../kit';
import { parts, strand } from './miniature';
import { hand } from './hand';
import { drape } from '../../entrances/epic/cloth';

/**
 * Signatures — delta 2026-12-08, archetype "flame" (see ../kit.ts for the contract, ./flame.ts for the archetype).
 *
 * They fire at the flame archetype's `sig` label (0.62 s, the PARTING: the fire column recedes into the disc and
 * the slab un-chars). The archetype still owns the coal bed, the snuffed-wick wisp at the right of the base (+0.18)
 * and the stray ember on the top-right corner (+0.24): every signature frames the slab around those.
 */

type ColorIn = THREE.ColorRepresentation | readonly THREE.ColorRepresentation[];

/** Real fire colours (for characters whose own palette is not fire-coloured). */
const FIRE = ['#FFF1C4', '#FFB347', '#FF6A1F'] as const;
const TAU = Math.PI * 2;

/* ── shared helpers ─────────────────────────────────────────────────────── */

/** Flame licks: stretched additive puffs licking upward (the archetype's own fire vocabulary). */
function licks(
  s: Sig,
  at: Vec3In,
  o: { color?: ColorIn; count?: number; spread?: number | readonly [number, number, number]; dir?: Vec3In; cone?: number; speed?: Range; size?: Range; life?: Range; ring?: Range } = {},
): void {
  burst(s, {
    count: o.count ?? 12,
    at,
    spread: o.spread ?? 0.06,
    ring: o.ring !== undefined ? { radius: o.ring, axis: 'y' } : undefined,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? 0.45, speed: o.speed ?? [0.7, 1.5] },
    life: o.life ?? [0.2, 0.36],
    size: o.size ?? [0.09, 0.16],
    endScale: 0.3,
    color: o.color ?? FIRE,
    gravity: -2,
    drag: 1.6,
    shape: 'smoke',
    stretch: 0.22,
    hot: 0.5,
    intensity: [1.3, 2.1],
  });
}

/** Point on the pedestal disc: x along the camera's (flattened) right, z toward the camera, `lift` above the top. */
function floorPt(s: Sig, x: number, z: number, lift = 0.02, out = new THREE.Vector3()): THREE.Vector3 {
  const rl = Math.hypot(s.right.x, s.right.z) || 1;
  const fl = Math.hypot(s.toCam.x, s.toCam.z) || 1;
  return out.set(s.disc.x + (s.right.x / rl) * x + (s.toCam.x / fl) * z, s.disc.y + lift, s.disc.z + (s.right.z / rl) * x + (s.toCam.z / fl) * z);
}

/** A group lying on the pedestal disc: local x = screen right, z = toward the camera (both flattened), y = up. */
function floorFrame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.disc);
  g.position.y += 0.01;
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  return g;
}

/** A group in the slab's screen plane (local x = right, y = up, z = toward the camera), origin at s.p(x, y, z). */
function frame(s: Sig, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** World direction in the screen plane (x right, y up). */
function sdir(s: Sig, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).normalize();
}

/** A fiery explosion at `p` (ball + sparks + smoke + light). */
function blast(s: Sig, p: THREE.Vector3, o: { r?: number; color?: string; light?: boolean; smokeCol?: ColorIn } = {}): void {
  const r = o.r ?? 0.35;
  s.fx.sphere(p, { color: o.color ?? '#FF8A3A', radius: r, duration: 0.32, mode: 'energy', intensity: 2.4, grow: 0.07 });
  sparks(s, p, { count: 12, color: ['#FFF1C4', o.color ?? '#FF8A3A'], speed: [1.5, 3.5] });
  licks(s, p, { count: 8, spread: r * 0.4, speed: [0.8, 1.8], size: [0.12, 0.2] });
  smoke(s, p, { count: 4, size: [r * 0.6, r], opacity: [0.25, 0.4], color: o.smokeCol ?? ['#4A4440', '#6A625A'] });
  if (o.light) s.fx.light(p, { color: o.color ?? '#FF8A3A', intensity: 6, duration: 0.35, distance: 4 });
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Megumin's crimson magic circle: double ring, hexagram, rune ticks. */
const drawMagicCircle: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF2A2A', 16, () => {
    c.strokeStyle = '#FF6A5A';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(m, m, m * 0.9, 0, TAU);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.arc(m, m, m * 0.76, 0, TAU);
    c.stroke();
    for (const rot of [-Math.PI / 2, Math.PI / 2]) {
      const pts: [number, number][] = [0, 1, 2].map((i) => [m + Math.cos(rot + (i * TAU) / 3) * m * 0.74, m + Math.sin(rot + (i * TAU) / 3) * m * 0.74]);
      poly(c, pts, { stroke: '#FF8A7A', lineWidth: 4 });
    }
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      c.fillStyle = '#FFB0A0';
      c.fillRect(m + Math.cos(a) * m * 0.83 - 3, m + Math.sin(a) * m * 0.83 - 3, 6, i % 3 ? 4 : 9);
    }
  });
};


/** Asanoha (hemp-leaf) star tile in Nezuko's pink. */
const drawAsanoha: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF7AB0', 12, () => {
    c.strokeStyle = '#FFB8D4';
    c.lineWidth = 4;
    for (let ring = 0; ring < 2; ring++) {
      const r = m * (0.45 + ring * 0.42);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU - Math.PI / 2;
        const b = ((i + 1) / 6) * TAU - Math.PI / 2;
        c.beginPath();
        c.moveTo(m, m);
        c.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
        c.lineTo(m + Math.cos(b) * r, m + Math.sin(b) * r);
        c.closePath();
        c.stroke();
      }
    }
  });
};

/** Sniper scope reticle. */
const drawScope: Draw = (c, w) => {
  const m = w / 2;
  c.strokeStyle = '#FFD0A0';
  c.lineWidth = 5;
  c.beginPath();
  c.arc(m, m, m * 0.9, 0, TAU);
  c.stroke();
  glow(c, '#FF3B1A', 10, () => {
    c.strokeStyle = '#FF5A3A';
    c.lineWidth = 3;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      c.beginPath();
      c.moveTo(m + dx * m * 0.15, m + dy * m * 0.15);
      c.lineTo(m + dx * m * 0.85, m + dy * m * 0.85);
      c.stroke();
    }
    for (let i = 1; i <= 3; i++) c.fillRect(m - 8, m + i * m * 0.16, 16, 3);
    c.beginPath();
    c.arc(m, m, 4, 0, TAU);
    c.fill();
  });
};

/** A bullet hole: dark pit, bright rim, crack rays. */
const drawBulletHole: Draw = (c, w) => {
  const m = w / 2;
  c.strokeStyle = 'rgba(230,230,230,0.8)';
  c.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    c.beginPath();
    c.moveTo(m, m);
    c.lineTo(m + Math.cos(a) * m * (0.6 + (i % 3) * 0.12), m + Math.sin(a) * m * (0.6 + (i % 3) * 0.12));
    c.stroke();
  }
  radial(c, m, m, m * 0.34, [
    [0, '#050505'],
    [0.7, '#1A1A1A'],
    [1, 'rgba(200,200,200,0.9)'],
  ]);
};


/** Ace's arm tattoo: «ASCE» with the S crossed out. */
const drawAsce: Draw = (c, w, h) => {
  const size = h * 0.7;
  text(c, 'ASCE', { x: w / 2, y: h / 2, size, font: 'display', weight: 700, fill: '#211420', stroke: '#FFE2B0', lineWidth: size * 0.091 });
  c.strokeStyle = '#FFF0BA';
  c.lineWidth = size * 0.084;
  c.beginPath();
  c.moveTo(w * 0.36, h * 0.82);
  c.lineTo(w * 0.5, h * 0.18);
  c.stroke();
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Yoko Littner — her long rifle's scope settles on a mark beside the slab; one tracer cracks in from across the room and hits dead centre.
  'yoko-littner': (s) => {
    const mark = s.p(s.fx.camera.aspect < 0.78 ? 0.94 : 1.45, 0.55, 0.1);
    const h = emblem(s, drawScope, { t: 0, at: mark, w: 0.7, blend: 'add', hold: 0.36, pop: 0.16, ease: 'power3.out' });
    s.tl.fromTo(h.obj.scale, { x: 1.8, y: 1.8, z: 1.8 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'power3.out', immediateRender: false }, 0);
    s.at(0.04, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.8 }));
    s.at(0.3, () => {
      s.fx.beam(s.p(-2.8, 1.2, -0.3), mark, { color: '#FFB300', width: 0.035, duration: 0.14, intensity: 5, attack: 0.01 });
      sparks(s, mark, { count: 16, color: ['#FFF1C4', '#FFB300', '#E53935'], speed: [1.5, 3.5] });
      glint(s, mark, { color: '#FFF4D0', size: 0.5 });
      s.fx.light(mark, { color: '#FFB300', intensity: 4, duration: 0.25, distance: 3 });
      s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.9 });
    });
  },

  // Daisuke Jigen — three Combat Magnum shots punch one tight group beside the slab; then his fedora spins down and settles on the slab's corner.
  'daisuke-jigen': (s) => {
    const x = s.fx.camera.aspect < 0.76 ? 0.91 : 1.38;
    const holes = [s.p(x, 0.52, 0.12), s.p(x + 0.1, 0.42, 0.12), s.p(x - 0.02, 0.36, 0.12)];
    holes.forEach((p, i) => {
      const t = i * 0.09;
      s.at(t, () => {
        s.fx.beam(s.p(-2.6, 0.2 + i * 0.05, -0.4), p, { color: '#FFE6B0', width: 0.02, duration: 0.08, intensity: 4, attack: 0.01 });
        sparks(s, p, { count: 8, color: ['#FFFFFF', '#C0C6CC'], speed: [1.2, 2.6] });
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.28, rate: 2.1 });
      });
      emblem(s, drawBulletHole, { t, at: p, w: 0.36, blend: 'alpha', hold: 0.6 - t, pop: 0.06, ease: 'power4.out' });
    });
    s.at(0, () => s.fx.light(s.p(-1.8, 0.2, 0), { color: '#FFD08A', intensity: 3, duration: 0.3, distance: 3 }));
    // the hat
    const hat = s.fx.add(new THREE.Group());
    const felt = solidMat(s, '#1F2326', { metal: 0.1, rough: 0.75 });
    const brim = prop(s, new THREE.CylinderGeometry(0.2, 0.2, 0.015, 24), felt, undefined, hat);
    brim.position.y = 0;
    const crown = prop(s, new THREE.CylinderGeometry(0.1, 0.12, 0.12, 20), felt, undefined, hat);
    crown.position.y = 0.065;
    const band = prop(s, new THREE.CylinderGeometry(0.121, 0.121, 0.025, 20), solidMat(s, '#3A3F44', { metal: 0.2, rough: 0.6 }), undefined, hat);
    band.position.y = 0.025;
    hat.scale.setScalar(1.5);
    hat.rotation.z = 0.25;
    fly(s, hat, { from: s.p(-0.9, 1.9, 0.25), to: s.onSlab(-0.36, 0.86, 0.12), t: 0.3, dur: 0.3, arc: 0.1, ease: 'power2.out', spin: [0, 9, 0] });
    s.at(0.6, () => {
      smoke(s, s.onSlab(-0.36, 0.86, 0.12), { count: 3, size: [0.08, 0.14], opacity: [0.2, 0.3] });
      s.fx.sfx('ui_click', { volume: 0.3, rate: 0.7 });
    });
    s.drop(hat, 0.9, 0.16);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Reze — the Bomb Devil pulls the pin on her choker: the ring flies off on its chain, then a necklace of detonations chains round the slab. BOOM.
  reze: (s) => {
    const neck = frame(s, 0, 1.039, 0.09);
    const collar = parts(s, neck);
    const band = new THREE.Group();
    neck.add(band);
    const velvet = '*#362546', metal = '*#C6BDD0';
    collar.part(new THREE.CylinderGeometry(0.518, 0.534, 0.196, 44, 1, true), velvet, [0, 0, -0.37], band);
    for (const d of [-1, 1]) {
      collar.ring('#181526', [0, d * 0.093, -0.37], 0.526, 0.012, band).rotation.x = 1.571;
      for (let i = 1; i < 5; i++) {
        const a = i * 0.289;
        collar.ball(metal, [d * 0.526 * Math.sin(a), 0, 0.526 * Math.cos(a) - 0.368], [0.023, 0.023, 0.018], band);
      }
    }
    collar.box('*#6A6777', [0, 0, 0.166], [0.194, 0.216, 0.051], band);
    collar.ring(metal, [0, 0, 0.198], 0.062, 0.021, band);
    collar.ball('#31142F', [0, 0, 0.201], [0.043, 0.046, 0.028], band);
    band.rotation.x = 0.177;
    popIn(s, band, 0, 0.109);
    const pull = new THREE.Group();
    neck.add(pull);
    pull.position.set(0, -0.101, 0.274);
    const ring = collar.ring(metal, [0, -0.024, 0], 0.133, 0.028, pull);
    collar.rod(metal, [0, 0.121, 0], [0, 0.242, -0.056], 0.019, 0.019, pull);
    popIn(s, pull, 0, 0.108);
    s.tl.to(pull.position, { x: s.fit(-1.312, -0.892), y: 0.109, z: 0.242, duration: 0.183, ease: 'power2.out' }, 0.112);
    s.tl.to(pull.position, { x: s.fit(-1.613, -1.133), y: -0.958, duration: 0.337, ease: 'power2.in' }, 0.295);
    s.tl.to(pull.rotation, { z: 4.77, y: 1.152, duration: 0.491, ease: 'power1.out' }, 0.109);
    s.tl.to(band.rotation, { z: -0.159, duration: 0.127, repeat: 1, yoyo: true, ease: 'power2.out' }, 0.12);
    const links = Array.from({ length: 14 }, (_, j) => {
      const link = collar.ring(metal, [0, 0, 0.228], 0.037, 0.011);
      link.rotation.x = j % 2 ? 0.908 : 0.112;
      return link;
    });
    const pos = new THREE.Vector3(), pullPoint = new THREE.Vector3();
    const tension = { u: 0 };
    const follow = () => {
      neck.worldToLocal(pull.localToWorld(pullPoint.set(0, 0.106, 0)));
      const start = pos.set(0, 0, 0.218);
      const len = start.distanceTo(pullPoint);
      const a = Math.atan2(pullPoint.y, pullPoint.x);
      for (let j = 0; j < links.length; j++) {
        const link = links[j]!, f = j / links.length;
        link.position.lerpVectors(start, pullPoint, f);
        link.position.y -= Math.sin(f * Math.PI) * Math.max(0, 1.284 - len) * 0.24;
        link.rotation.z = a;
        link.scale.set(Math.max(0.012, len / 0.732), Math.min(1, len / 0.5), 1);
      }
    };
    for (const link of links) link.visible = false;
    s.at(0.111, () => { for (const link of links) link.visible = true; });
    s.tl.to(tension, { u: 1, duration: 0.504, ease: 'none', onUpdate: follow }, 0.109);
    s.at(0.121, () => {
      glint(s, ring.getWorldPosition(new THREE.Vector3()), { color: '#FFFFFF', size: 0.419 });
      s.fx.sfx('ui_click', { volume: 0.45, rate: 1.9 });
    });
    s.drop(neck, 0.413, 0.177);
    // Six muted brass beads light one after the next in an arc.
    const ringPts = [-0.2, 0.6, 1.4, 2.2, 3.0, 3.8].map(a => s.p(Math.cos(a) * s.fit(1.403, 1.058), Math.sin(a) * 1.076 + 0.048, -0.32));
    ringPts.forEach((p, i) => {
      const t = 0.28 + i * 0.05;
      const bead = s.fx.add(new THREE.Group());
      bead.position.copy(p);
      const link = parts(s, bead);
      link.ball('*#35314D', [0, 0, 0], [0.109, 0.109, 0.109]);
      link.ring('*#D8A24E', [0, 0, 0], 0.116, 0.014).rotation.x = 1.571;
      link.ball('+#FD8136', [0, 0.107, 0], [0.036, 0.036, 0.036]);
      popIn(s, bead, t - 0.176, 0.084);
      s.tl.to(bead.rotation, { z: -1.24, y: 1.214, duration: 0.176 }, t - 0.176);
      s.drop(bead, t, 0.023);
      s.at(t, () => {
        blast(s, p, { r: i === 5 ? 0.389 : 0.247, color: i % 2 ? '#FF8A2A' : '#FFB347', light: i === 2 });
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.38, rate: 1.2 });
        if (i === 3) s.fx.shake(0.18);
      });
    });
    word(s, 'BOOM', { t: 0.46, where: 'below', w: 1.1, fill: '#FFE0C0', stroke: '#3D2E5C', skew: -0.15, halo: '#FF8A2A', hold: 0.38 });
  },

  // Nezuko Kamado — her bamboo muzzle pops into view; then Exploding Blood: pink demon fire blooms in a ring round the pedestal over a hemp-leaf crest.
  'nezuko-kamado': (s) => {
    const clasp = frame(s, 0, 1.146, 0.057);
    const top = new THREE.Group();
    clasp.add(top);
    const reed = parts(s, top);
    reed.rod('#5F913F', [-0.521, 0, 0], [0.521, 0, 0], 0.113, 0.11);
    for (let j = -2; j < 3; j++) {
      const t = 0.491 * j;
      const h = Math.sin(t) * 0.111, z = Math.cos(t) * 0.111;
      reed.rod(j % 2 ? '#749E54' : '#9CAE54', [-0.503, h, z], [0.511, h, z], 0.004, 0.002);
    }
    const pattern: Draw = (c, w) => {
      c.fillStyle = '#F594A5';
      c.fillRect(0, 0, w, w * 3);
      c.strokeStyle = '#953948';
      c.lineWidth = 2.741;
      const R = w * 0.236;
      const stride = R * Math.sqrt(3);
      for (let i = -1; i < 5; i++) {
        for (let j = -1; j < 9; j++) {
          const cx = i * 1.5 * R;
          const cy = (j + i % 2 / 2) * stride;
          c.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = TAU * k / 6;
            const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
            const u = cx + R * Math.cos(a + TAU / 6), v = cy + R * Math.sin(a + TAU / 6);
            const p = (cx + x + u) / 3, q = (cy + y + v) / 3;
            c.moveTo(cx, cy); c.lineTo(x, y); c.lineTo(u, v); c.lineTo(p, q); c.lineTo(x, y);
            c.moveTo(p, q); c.lineTo(cx, cy);
          }
          c.stroke();
        }
      }
      c.fillStyle = '#98273F';
      c.fillRect(0, 0, w * 0.052, 3 * w);
      c.fillRect(0.948 * w, 0, w * 0.052, 3 * w);
    };
    for (const d of [-1, 1]) {
      for (const j of [0.216, 0.45]) {
        reed.ring('#344D2C', [d * j, 0, 0], 0.112, 0.014).rotation.y = Math.PI / 2;
        reed.ring('#A9BC67', [d * (j + 0.016), 0, 0], 0.115, 0.009).rotation.y = Math.PI / 2;
      }
      reed.rod('#253A20', [d * 0.521, 0, 0], [d * 0.527, 0, 0], 0.094);
      reed.ring('#BFC981', [d * 0.524, 0, 0], 0.102, 0.012).rotation.y = Math.PI / 2;
      const knot = reed.ball('#9C223D', [d * 0.547, 0, 0], [0.049, 0.047, 0.051]);
      for (let j = 0; j < 2; j++) {
        const loop = reed.ring('#C32E40', [d * (0.636 + j * 0.014), 0.036 - j * 0.124, 0], 0.082, 0.015);
        loop.rotation.z = d * (0.454 - j * 1.08);
        loop.scale.set(1.46, 0.665, 1);
      }
      const sash = drape(s.ctx, s.tl, 0, 98, 0.327, 1.783, pattern, 0.73 * d, 0.211);
      sash.position.copy(knot.position);
      sash.position.z -= 0.099;
      top.add(sash);
      sash.rotation.z = d * 1.362;
      sash.scale.y = 0.001;
      s.tl.to(sash.scale, { y: s.fit(1.036, 0.895), duration: 0.297, ease: 'power2.out' }, 0.076);
      s.tl.to(sash.rotation, { z: d * 0.043, duration: 0.391, ease: 'power2.out' }, 0.089);
      s.tl.to(sash.rotation, { z: d * 0.231, duration: 0.247, ease: 'sine.inOut' }, 0.419);
      s.tl.to(sash.scale, { y: 0.032, x: 0.227, duration: 0.199, ease: 'power2.in' }, 0.654);
    }
    top.rotation.y = 0.824;
    s.tl.to(top.rotation, { y: -0.212, duration: 0.211, ease: 'power2.out' }, 0);
    popIn(s, top, 0, 0.147, s.fit(1.118, 0.925));
    s.tl.to(top.rotation, { keyframes: [{ z: 0.126, duration: 0.063 }, { z: -0.081, duration: 0.071 }, { z: 0, duration: 0.069 }] }, 0.162);
    s.drop(clasp, 0.786, 0.158);
    s.at(0, () => s.fx.sfx('ui_click', { volume: 0.3, rate: 0.7 }));
    word(s, 'MMH!', { t: 0.1, at: s.p(0.72, 1.45, 0.05), w: 0.7, fill: '#FFE4EE', stroke: '#E8578A', skew: -0.1, hold: 0.3 });
    emblem(s, drawAsanoha, { t: 0.24, where: 'behind', w: 2.2, blend: 'add', hold: 0.36, pop: 0.14, ease: 'power3.out', spin: 0.6, drift: 1.1 });
    const pink = ['#FFE4EE', '#FF7AB0', '#E8578A'] as const;
    s.at(0.26, () => {
      licks(s, floorPt(s, 0, 0, 0.05), { color: pink, count: 30, ring: [0.75, 0.95], speed: [1.2, 2.4], size: [0.12, 0.22], life: [0.3, 0.5] });
      for (const sx of [-1, 1]) licks(s, s.p(sx * 1.2, -0.2, 0.05), { color: pink, count: 12, spread: [0.1, 0.4, 0.1], speed: [1, 2], size: [0.12, 0.2] });
      s.fx.light(s.p(0, 0, 0.4), { color: '#FF7AB0', intensity: 2.4, duration: 0.39, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.25 });
    });
  },

  // Megumin — crimson magic circles stack up above her... and EXPLOSION! The sky behind the slab erupts. Then the staff topples: she's spent.
  megumin: (s) => {
    for (let i = 0; i < 3; i++)
      emblem(s, drawMagicCircle, { t: i * 0.08, at: s.p(0, 0.95 + i * 0.28, -0.45), w: 1.4 - i * 0.32, blend: 'add', hold: 0.32 - i * 0.04, pop: 0.12, spin: i % 2 ? -2 : 2, ease: 'power3.out' });
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.3 }));
    s.at(0.32, () => {
      const p = s.p(0, 1.4, -1.4);
      s.fx.sphere(p, { color: '#FF6A2A', radius: 1.07, duration: 0.46, mode: 'energy', intensity: 2.6, grow: 0.1 });
      s.fx.pillar(s.p(0, -0.6, -1.4), { color: '#FF8A3A', radius: 0.45, height: 3.65, duration: 0.49, intensity: 1.48 });
      embers(s, p, { count: 30, spread: 0.8, color: ['#FFE08A', '#FF6A1A'], rise: [0.8, 2] });
      smoke(s, p, { count: 10, size: [0.5, 0.8], opacity: [0.25, 0.4], color: ['#3A2A26', '#5A4440'] });
      s.fx.light(s.p(0, 1, -0.6), { color: '#FF7A2A', intensity: 8, duration: 0.49, distance: 6 });
      s.fx.flash('#FFE0C0', 0.22, 0.3);
      s.fx.shake(0.25);
      s.fx.fov(2.5);
      s.fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.85 });
    });
    word(s, 'EXPLOSION!', { t: 0.38, at: s.p(-0.49, -1.093, 0.155), w: 1.24, fill: '#FFF1C4', stroke: '#C8102E', skew: -0.15, halo: '#FF5A1F', hold: 0.42 });
    // her staff falls over on the pedestal
    const g = floorFrame(s);
    const staff = new THREE.Group();
    // The base stays planted. Tip the crook across the front of the disc.
    const fall = s.fit(-2.156, -2.277);
    const hinge = new THREE.Group();
    hinge.position.set(s.fit(0.939, 0.792), 0.021, 0.195);
    hinge.rotation.y = fall;
    const socket = new THREE.Group();
    g.add(hinge);
    hinge.add(socket);
    socket.add(staff);
    socket.rotation.y = -Math.PI - fall;
    s.tl.to(socket.rotation, { y: 0, duration: 0.129, ease: 'sine.inOut' }, 0.554);
    const pole = prop(s, new THREE.CylinderGeometry(0.018, 0.022, 0.9, 8), solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.7 }), undefined, staff);
    pole.position.y = 0.45;
    const bezel = solidMat(s, '#AF6537', { metal: 0.36, rough: 0.45, emissive: '#854015', emissiveIntensity: 0.35 });
    const crook = prop(s, new THREE.TorusGeometry(0.143, 0.024, 8, 29, Math.PI * 1.64), bezel, [0.034, 1.01, 0], staff);
    crook.rotation.z = -1.87;
    prop(s, new THREE.OctahedronGeometry(0.089), glowMat(s, '#FF3B3B', { intensity: 1.7 }).material, [0.032, 1.01, 0], staff);
    for (const y of [0.68, 0.725, 0.77]) prop(s, new THREE.CylinderGeometry(0.027, 0.027, 0.032, 10), bezel, [0, y, 0], staff);
    popIn(s, staff, 0.5, 0.08, 1, 'power2.out');
    s.tl.to(staff.rotation, { z: -1.392, duration: 0.339, ease: 'bounce.out' }, 0.58);
    s.at(0.7, () => s.fx.sfx('clash_hit', { volume: 0.2, rate: 1.6 }));
    s.drop(g, 0.98, 0.14);
  },

  // Sanji — the lighter flicks, the cigarette smoke curls; then Diable Jambe: his leg ignites and a blazing kick arcs across the pedestal.
  sanji: (s) => {
    const x = s.fit(1.18, 0.923);
    const tipAt = s.p(x, 0.695, 0.1);
    const lighter = frame(s, x, 0.695, 0.1);
    const gold = '*#F7BC54', brass = '*#B56923';
    const lighterParts = parts(s, lighter);
    lighterParts.rod(gold, [0, -0.54, 0], [0, -0.18, 0], 0.117, 0.082).scale.z = 0.65;
    for (const y of [-0.544, -0.523, -0.212, -0.194])
      lighterParts.ring(gold, [0, y, 0], -y * 0.104 + 0.064, 0.009).rotation.x = Math.PI / 2;
    lighterParts.ball(brass, [0, -0.352, 0.059], [0.087, 0.116, 0.018]);
    const scroll = strand(s, lighter, solidMat(s, '#FFF3B5', { metal: 0.75, emissive: '#FCE493', emissiveIntensity: 0.73 }), 40);
    scroll.pts.forEach((v, i) => {
      const t = i / 40, a = t * TAU * 1.62, r = 0.016 + t * 0.062;
      v.set(r * Math.cos(a), -0.35 + r * Math.sin(a) * 1.23, 0.082);
    });
    scroll.bend(0.007);
    lighterParts.rod(gold, [0, -0.19, 0], [0, -0.114, 0], 0.054, 0.036);
    const wheel = lighterParts.rod('*#B8C6D9', [0.062, -0.14, 0.034], [0.062, -0.14, -0.034], 0.033);
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8;
      lighterParts.box(brass, [0.032 * Math.cos(a), 0, 0.032 * Math.sin(a)], [0.008, 0.069, 0.008], wheel);
    }
    const lid = new THREE.Group();
    lighter.add(lid);
    lid.position.set(0.084, -0.186, 0);
    lighterParts.rod(gold, [-0.084, 0, 0], [-0.084, 0.11, 0], 0.096, 0.073, lid);
    lighterParts.ball(gold, [-0.084, 0.109, 0], [0.073, 0.032, 0.073], lid);
    lighterParts.ball(brass, [0, 0, 0], [0.027, 0.027, 0.027], lid);
    const plume = lighterParts.ball('+#FF8F21', [0, -0.059, 0], [0.033, 0.078, 0.033]);
    const flame = lighterParts.ball('+#FFF096', [0, -0.078, 0.019], [0.018, 0.046, 0.019]);
    popIn(s, lighter, 0, 0.074, 1, 'power2.out');
    s.tl.to(lid.rotation, { z: -2.812, duration: 0.075, ease: 'back.out(1.3)' }, 0.006);
    s.tl.to(wheel.rotation, { y: 3.8, duration: 0.053 }, 0.043);
    for (const tongue of [plume, flame]) {
      s.tl.from(tongue.scale, { y: 0.001, duration: 0.028 }, 0.064);
      s.tl.to(tongue.position, { x: 0.018, duration: 0.043, repeat: 4, yoyo: true }, 0.091);
      s.tl.to(tongue.scale, { y: 0.001, duration: 0.032 }, 0.282);
    }
    s.tl.to(lid.rotation, { z: 0, duration: 0.081, ease: 'power2.in' }, 0.251);
    s.drop(lighter, 0.362, 0.095);
    s.at(0.076, () => {
      licks(s, tipAt, { count: 6, color: ['#FFF1C4', '#FFB347'], size: [0.05, 0.08], speed: [0.3, 0.6] });
      glint(s, tipAt, { color: '#FFE0A0', size: 0.3 });
      s.fx.light(tipAt, { color: '#FFB347', intensity: 2.5, duration: 0.25, distance: 2 });
      s.fx.sfx('ui_click', { volume: 0.4, rate: 1.5 });
    });
    const cig = prop(s, new THREE.CylinderGeometry(0.019, 0.019, 0.25, 10), solidMat(s, '#F2EEE6', { metal: 0, rough: 0.8 }), tipAt.clone().addScaledVector(s.right, -0.123).addScaledVector(s.up, 0.025));
    cig.quaternion.copy(s.fx.camera.quaternion);
    cig.rotateZ(Math.PI / 2 - 0.2);
    popIn(s, cig, 0, 0.08, 1, 'power2.out');
    for (const t of [0.08, 0.2, 0.32]) s.at(t, () => smoke(s, tipAt, { count: 3, spread: 0.03, size: [0.07, 0.12], rise: [0.3, 0.6], opacity: [0.3, 0.45], color: ['#D8D8D8', '#B8B8B8'] }));
    s.drop(cig, 0.5, 0.15);
    // The pivot is the toe cap. The sole traces the kick and plants the hit on the beat.
    const toe = frame(s);
    const shoe = new THREE.Group();
    toe.add(shoe);
    const shoeParts = parts(s, shoe);
    const shoeBlack = '*#15203A', leather = '#151828';
    shoeParts.rod('#19253A', [-0.398, 0.142, 0], [-0.692, 0.649, -0.107], 0.172, 0.109);
    shoeParts.rod('*#2E4163', [-0.411, 0.155, 0], [-0.451, 0.244, -0.019], 0.181, 0.17);
    shoeParts.rod('#7595BE', [-0.466, 0.177, 0.165], [-0.699, 0.623, 0.001], 0.008);
    shoeParts.ball(shoeBlack, [-0.373, 0.122, 0], [0.136, 0.13, 0.107]);
    shoeParts.ball(leather, [-0.257, 0.051, 0], [0.254, 0.096, 0.118]);
    shoeParts.ball(shoeBlack, [-0.116, 0.046, 0], [0.132, 0.077, 0.114]);
    shoeParts.ball('*#F7D09B', [-0.108, 0.09, 0.088], [0.059, 0.01, 0.009]);
    shoeParts.box(leather, [-0.413, -0.04, 0], [0.145, 0.071, 0.17]);
    shoeParts.cut('+#FF7017', [-0.238, -0.028, 0], [[0, 0.036], [0.49, 0.018], [0.528, 0.057], [0.492, 0.001], [0.183, 0.006], [0.156, 0.021], [0, 0.016]], 0.206);
    for (let i = 0; i < 4; i++) shoeParts.rod('#9DA2B4', [-0.321 + i * 0.029, 0.169 - i * 0.012, 0.052], [-0.303 + i * 0.029, 0.124 - i * 0.013, 0.108], 0.006);
    const hit = s.fit(1.239, 1.068);
    const path = new THREE.CatmullRomCurve3([
      s.p(-1.32, -0.57, 0.37), s.p(-0.74, -0.936, 0.379), s.p(0.24, -0.871, 0.413), s.p(hit, -0.43, 0.226),
    ]);
    const kick = { u: 0 };
    toe.position.copy(path.points[0]!);
    shoe.rotation.z = 0.392;
    popIn(s, toe, 0.214, 0.091, s.fit(1.078, 0.925), 'power2.out');
    s.tl.to(kick, { u: 1, duration: 0.206, ease: 'power1.in', onUpdate() {
      path.getPoint(kick.u, toe.position);
      shoe.rotation.z = 0.355 - 1.059 * Math.sin(kick.u * Math.PI) + 0.594 * kick.u;
      shoe.rotation.y = Math.sin(kick.u * Math.PI) * 1.023;
    } }, 0.254);
    for (let i = 0; i < 10; i++) s.at(0.281 + i * 0.022, () => {
      licks(s, toe.position, { count: 4, size: [0.086, 0.163], dir: sdir(s, -0.6, 0.74) });
    });
    const high = s.p(hit - 0.06, 0.538, 0.074);
    s.tl.to(toe.position, { x: high.x, y: high.y, z: high.z, duration: 0.139, ease: 'power2.out' }, 0.46);
    s.tl.to(shoe.rotation, { z: 1.217, x: -0.138, y: -0.346, duration: 0.162, ease: 'power2.out' }, 0.461);
    s.at(0.46, () => sparks(s, toe.position, { count: 16, color: FIRE, dir: sdir(s, 0.5, 1), speed: [2, 4], cone: 0.61 }));
    s.drop(toe, 0.664, 0.147);
    s.at(0.3, () => {
      s.fx.slash(s.p(0, -0.75, 0.45), { color: '#FF6A1F', angle: 0.35, length: 2.6, width: 0.092, duration: 0.26, intensity: 2.03, facing: 'camera', curve: 0.35 });
      s.fx.light(s.p(0, -0.7, 0.5), { color: '#FF7A2A', intensity: 3.8, duration: 0.27, distance: 4 });
      s.fx.shake(0.14);
      s.fx.sfx('vfx_flame', { volume: 0.38, rate: 1.15 });
    });
    word(s, 'DIABLE JAMBE!', { t: 0.36, where: 'above', w: 1.45, fill: '#FFE7C0', stroke: '#2F6BFF', skew: -0.15, halo: '#E8541E', hold: 0.4 });
  },

  // Portgas D. Ace — HIKEN! a fist of fire roars across behind the slab; his «ASCE» tattoo (S crossed out) flares... and he nods off mid-entrance. Zzz.
  'portgas-d-ace': (s) => {
    const punch = frame(s, s.fit(-1.618, -1.157), 0.398, -0.541);
    const fist = hand(s, punch, '#FF8427', '#FFDD83');
    const embersAtWrist = parts(s, fist.root);
    fist.root.rotation.set(0.113, -1.53, -1.418, 'ZXY');
    fist.pose(0.538, 0.04, 0.316);
    const grip = { n: 0.538 };
    s.tl.to(grip, { n: 0.986, duration: 0.072, onUpdate() { fist.pose(grip.n, 0.031, grip.n); } }, 0.012);
    s.tl.to(fist.root.rotation, { y: -0.363, x: 0.063, duration: 0.186, ease: 'power1.inOut' }, 0.064);
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 9;
      const x = 0.094 * Math.cos(a), z = 0.059 * Math.sin(a);
      const tail = new THREE.Group();
      fist.root.add(tail);
      tail.position.set(x, -0.11, z);
      embersAtWrist.rod(i % 2 ? '+#F35713' : '#E8330E', [0, 0, 0], [x, -0.34 - 0.041 * i, z], 0.048, 0.003, tail);
      embersAtWrist.rod('+#FBA335', [0, 0.046, 0], [x * 0.25, -0.235 - 0.028 * i, z], 0.026, 0.003, tail);
      tail.scale.y = 0.312;
      s.tl.to(tail.scale, { y: 1.243, duration: 0.151 + 0.007 * i, yoyo: true, repeat: 1 }, 0.008);
    }
    for (const finger of fist.fingers)
      embersAtWrist.rod('+#FFE287', [0, -0.021, -0.029], [0, 0.094, -0.037], 0.016, 0.009, finger.base);
    popIn(s, punch, 0, 0.072, s.fit(2.237, 1.974), 'power2.out');
    const end = s.p(s.fit(2.56, 1.894), 0.549, -0.722);
    s.tl.to(punch.position, { x: end.x, y: end.y, z: end.z, duration: 0.299, ease: 'sine.in' }, 0.038);
    for (let i = 0; i < 8; i++) s.at(0.04 + i * 0.033, () => licks(s, punch.position, { count: 3, dir: sdir(s, -1, 0.3), cone: 0.6, speed: [0.6, 1.4], size: [0.16, 0.26] }));
    s.at(0, () => {
      s.fx.light(s.p(0, 0.5, -0.1), { color: '#FF6A1F', intensity: 5.18, duration: 0.4, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.4, rate: 0.85 });
    });
    s.drop(punch, 0.326, 0.068);
    // The brim lands on the live top edge as the slab nods off.
    const hat = frame(s, 1.25, 1.527, 0.072);
    const crown = new THREE.Group();
    hat.add(crown);
    const felt = parts(s, crown);
    felt.ball('#68321F', [0, -0.017, 0], [0.588, 0.044, 0.432]);
    felt.ball('#F57835', [0, 0.003, 0], [0.596, 0.042, 0.437]);
    felt.rod('#EA6129', [0, 0, 0], [0, 0.273, 0], 0.329, 0.263).scale.z = 0.91;
    felt.ball('#F97B39', [0, 0.271, 0], [0.264, 0.047, 0.237]);
    felt.ball('#B3441E', [0, 0.298, 0], [0.158, 0.028, 0.144]);
    for (let i = 0; i < 22; i++) {
      const a = TAU * i / 22;
      felt.ball('*#B91B27', [0.331 * Math.cos(a), 0.077, 0.305 * Math.sin(a)], [0.048, 0.048, 0.048]);
    }
    for (const side of [-1, 1]) {
      const x = side * 0.108;
      felt.ball('#4A8CD5', [x, 0.141, 0.293], [0.101, 0.101, 0.044]);
      felt.ring('*#FFEBC8', [x, 0.141, 0.313], 0.097, 0.013);
      for (const u of [-1, 1]) felt.ball('#10182A', [x + u * 0.034, 0.166, 0.336], [0.011, 0.019, 0.006]);
      const smile = strand(s, crown, solidMat(s, '#141528'), 9);
      smile.pts.forEach((v, i) => {
        const f = (i - 4.5) / 4.5;
        v.set(x + f * 0.053, 0.108 + side * (0.023 - 0.042 * f * f), 0.34);
      });
      smile.bend(0.008);
    }
    const dropFrom = hat.position.clone();
    const fall = { t: 0 };
    popIn(s, hat, 0.334, 0.123, 1, 'power2.out');
    crown.rotation.set(0.167, -2.046, -0.608);
    s.tl.to(crown.rotation, { x: 0.089, y: 0.069, z: 0.123, duration: 0.188, ease: 'power2.out' }, 0.334);
    s.tl.to(fall, { t: 1, duration: 0.167, ease: 'power1.in', onUpdate() {
      s.onSlab(-0.081, 0.895, 0.064, hat.position).lerp(dropFrom, 1 - fall.t);
    } }, 0.334);
    s.tl.to(crown.rotation, { x: 0.379, z: -0.142, y: -0.063, duration: 0.166, ease: 'sine.inOut', repeat: 1, yoyo: true,
      onUpdate() { s.onSlab(-0.081, 0.895, 0.064, hat.position); } }, 0.501);
    s.drop(hat, 0.794, 0.146);
    word(s, 'HIKEN!', { t: 0.021, where: 'below', w: 1.1, fill: '#FFF1C4', stroke: '#B3261E', skew: -0.18, halo: '#FF4D1A', hold: 0.3 });
    emblem(s, drawAsce, { t: 0.36, at: s.p(s.fit(-1.15, -0.901), -0.28, 0.12), w: s.fit(0.99, 0.721), aspect: 0.4, px: 384, blend: 'alpha', hold: 0.34, pop: 0.12, ease: 'back.out(2.5)' });
    s.at(0.36, () => embers(s, s.p(s.fit(-1.4, -0.969), -0.35, 0.12), { count: 8, spread: 0.2 }));
    for (let i = 0; i < 3; i++) word(s, 'Z', { t: 0.52 + i * 0.08, at: s.p(0.62 + i * 0.14, 1.05 + i * 0.16, 0.1), w: 0.22 + i * 0.06, aspect: 1, fill: '#FFF7E0', stroke: '#5A3A22', hold: 0.32 - i * 0.07 });
  },

  // Endeavor — Hell Spider: blazing threads rake down behind the slab; then a Jet Burn punch flares out the side and the ranking speaks: «HERO N°1».
  endeavor: (s) => {
    for (let i = 0; i < 5; i++) {
      const x = -1.0 + i * 0.5;
      s.at(i * 0.03, () => {
        s.fx.beam(s.p(x - 0.15, 1.8, -0.5), s.p(x + 0.15, -1.0, -0.5), { color: '#FF7A1A', width: 0.027, duration: 0.21, intensity: 1.93, attack: 0.02 });
        licks(s, s.p(x + 0.15, -0.95, -0.45), { count: 5, size: [0.1, 0.18] });
      });
    }
    s.at(0, () => {
      s.fx.light(s.p(0, 0.4, -0.4), { color: '#FF6A1F', intensity: 9, duration: 0.35, distance: 5 });
      s.fx.sfx('vfx_flame', { volume: 0.4, rate: 0.9 });
    });
    const x = s.fit(1.087, 0.883);
    const wrist = frame(s, 0.142, -0.57, -0.341);
    const fist = hand(s, wrist, '*#273B55');
    const jets = parts(s, fist.root);
    const cuff = '*#899CA8', navy = '*#1B2B4B', flame = '#EF661D';
    jets.rod(navy, [0, -0.434, -0.006], [0, -0.177, -0.006], 0.154, 0.094);
    for (let k = 0; k < 4; k++) {
      const collar = jets.ring(k % 2 ? cuff : flame, [0, -0.213 - 0.057 * k, 0], 0.11 + 0.012 * k, 0.024);
      collar.rotation.x = Math.PI / 2;
      const digit = fist.fingers[k]!;
      jets.ball(cuff, [0, 0.037, -0.027], [0.038, 0.061, 0.027], digit.base);
      jets.rod('+#FC8032', [0, 0, -0.039], [0, 0.092, -0.034], 0.009, 0.012, digit.base);
    }
    for (let k = 0; k < 6; k++) {
      const a = TAU * k / 6;
      const cx = 0.128 * Math.cos(a), cz = 0.128 * Math.sin(a);
      const plume = new THREE.Group();
      fist.root.add(plume);
      plume.position.set(cx, -0.413, cz);
      jets.rod('+#F03A15', [0, 0, 0], [cx * 0.274, -0.465, cz * 0.213], 0.081, 0.002, plume);
      jets.rod('+#FFBE44', [0, 0.022, 0], [0, -0.284, 0], 0.042, 0.001, plume);
      plume.scale.y = 0.011;
      s.tl.to(plume.scale, { y: 1.134, duration: 0.077, ease: 'power2.in' }, 0.23 + k * 0.006);
      s.tl.to(plume.scale, { y: 0.532, duration: 0.047, yoyo: true, repeat: 3 }, 0.357 + k * 0.004);
      s.tl.to(plume.scale, { y: 0.011, duration: 0.208, ease: 'sine.inOut' }, 0.573);
    }
    for (const side of [-1, 1]) {
      jets.rod(cuff, [side * 0.058, -0.082, -0.049], [side * 0.052, 0.082, -0.056], 0.016, 0.012);
      jets.rod('+#FE9034', [side * 0.038, -0.064, -0.066], [side * 0.028, 0.051, -0.061], 0.007);
    }
    const curl = { t: 0.244 };
    fist.pose(curl.t, 0.174);
    popIn(s, wrist, 0.113, 0.192, s.fit(1.582, 1.264), 'power2.out');
    fist.root.rotation.set(0.274, -1.561, -0.383, 'ZXY');
    s.tl.to(fist.root.rotation, { z: -1.413, y: -2.874, x: 0.224, duration: 0.183, ease: 'power1.inOut' }, 0.164);
    s.tl.to(curl, { t: 0.979, duration: 0.108, ease: 'power2.in', onUpdate() { fist.pose(curl.t, (1 - curl.t) * 0.217, curl.t); } }, 0.179);
    const impact = s.p(x, 0.087, -0.239);
    s.tl.to(wrist.position, { x: impact.x, y: impact.y, z: impact.z, duration: 0.139, ease: 'power2.in' }, 0.204);
    const fistAt = new THREE.Vector3();
    s.at(0.34, () => {
      fist.fingers[1]!.base.getWorldPosition(fistAt);
      s.fx.beam(fistAt, s.p(3.2, 0.25, 0.1), { color: '#FF5A1F', width: 0.15, duration: 0.26, intensity: 1.46, attack: 0.03 });
      s.fx.beam(fistAt, s.p(3.2, 0.25, 0.1), { color: '#FFF1C4', width: 0.037, duration: 0.21, intensity: 1.91, attack: 0.02 });
      s.fx.shockwave(fistAt, { color: '#FFB347', radius: 0.55, duration: 0.25, facing: sdir(s, 1, 0), intensity: 2.4 });
      sparks(s, fistAt, { count: 16, dir: sdir(s, 1, 0.1), cone: 0.5, speed: [3, 6] });
      s.fx.shake(0.18);
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.1 });
    });
    s.tl.to(fist.root.rotation, { z: -0.724, x: 0.761, y: -1.913, duration: 0.271, ease: 'power2.out' }, 0.535);
    s.drop(wrist, 0.809, 0.121);
    word(s, 'HERO N°1', { t: 0.4, where: 'below', w: 1.25, fill: '#FFE8C8', stroke: '#1C2E4A', skew: -0.14, halo: '#FF5A1F', hold: 0.4 });
  },
  // Khotun Khan — the Mongol archers loose a volley of fire arrows that rain onto the pedestal around the slab and keep burning where they stick.
  'khotun-khan': (s) => {
    const box = s.fx.add(new THREE.Group());
    const m = parts(s, box);
    // Stagger the two flanks. Keep a window over the portrait even at impact.
    const spots: [number, number, number][] = [
      [-1.022, 0.116, 0.84], [-0.722, 0.491, 0.75], [0.892, 0.226, 0.81],
      [-0.417, 0.816, 0.52], [0.474, 0.76, 0.508], [1.124, 0.08, 0.643], [0.718, 0.551, 0.727],
    ];
    const feather = shapeGeo([[-0.014, -0.084], [0.02, -0.092], [0.017, 0.023], [-0.014, 0.084]], 0.007);
    const head = new THREE.ConeGeometry(0.028, 0.095, 5);
    spots.forEach(([side, z, len], i) => {
      const x = side * s.fit(1, 0.884);
      const to = floorPt(s, x, z, 0.013);
      const from = s.p(x + Math.sign(x) * (1.06 + i * 0.098) * s.fit(1, 0.76), 2.155, -0.351);
      const ar = new THREE.Group();
      box.add(ar);
      const dir = to.clone().sub(from);
      dir.y -= 1.42;
      ar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      const shaft = m.rod('#CD8D45', [0, -1, 0], [0, -0.057, 0], 0.014, 0.011, ar);
      shaft.scale.y = (len - 0.057) / 0.943;
      shaft.position.y = -(len + 0.057) / 2;
      m.part(head, '*#F2C294', [0, -0.049, 0], ar);
      m.rod('+#ED6128', [0, -0.164, 0], [0, -0.083, 0], 0.026, 0.043, ar);
      for (let k = -1; k <= 1; k += 2)
        m.part(feather, i % 2 ? '#E4BA64' : '#C4422B', [k * 0.031, -len + 0.096, 0], ar).rotation.y = k > 0 ? 0 : Math.PI;
      const t = i * 0.037;
      const ember = new THREE.Group();
      box.add(ember);
      ember.position.copy(to).addScaledVector(dir, -0.103);
      m.ball('+#FF661F', [0, 0.087, 0], [0.051, 0.12, 0.043], ember).rotation.z = 0.19;
      m.ball('+#FFD666', [0.016, 0.048, 0.029], [0.03, 0.078, 0.025], ember);
      popIn(s, ember, t + 0.303, 0.062);
      s.tl.to(ember.scale, { y: 0.44 + i * 0.032, duration: 0.077 + i * 0.003, ease: 'sine.inOut', repeat: 3, yoyo: true }, t + 0.366);
      s.tl.to(ember.rotation, { z: 0.31, duration: 0.136, ease: 'sine.inOut', repeat: 2, yoyo: true }, t + 0.335);
      fly(s, ar, {
        from, to, t, dur: 0.3, arc: 0.355, ease: 'power1.in',
        trail: { color: '#FFB347', width: 0.034, length: 8, intensity: 1.45 },
        onArrive: () => {
          sparks(s, to, { count: 5, speed: [0.8, 1.8] });
          licks(s, to, { count: 6, size: [0.07, 0.12], speed: [0.4, 0.9] });
        },
      });
      for (const dt of [0.12, 0.26]) s.at(t + 0.3 + dt, () => licks(s, to, { count: 3, size: [0.06, 0.1], speed: [0.3, 0.7] }));
    });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
    s.at(0.32, () => {
      s.fx.light(floorPt(s, 0, 0.5, 0.3), { color: '#FF8A3A', intensity: 4, duration: 0.5, distance: 3 });
      s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.3 });
    });
    s.drop(box, 0.94, 0.14);
  },

  // John Marston — his lasso whirls overhead, then sails out to the side and cinches tight in a puff of prairie dust.
  'john-marston': (s) => {
    const g = floorFrame(s);
    const m = parts(s, g);
    const x = s.fit(0.957, 0.862), z = 0.205;
    const post = new THREE.Group();
    post.position.set(x, 0, z);
    g.add(post);
    m.rod('#77452D', [0, 0, 0], [0, 0.754, 0], 0.112, 0.094, post);
    m.rod('#DD9E60', [0, 0.752, 0], [0, 0.783, 0], 0.097, 0.084, post);
    for (const y of [0.107, 0.657]) {
      m.rod('*#645343', [0, y - 0.043, 0], [0, y + 0.043, 0], 0.115, 0.115, post);
      m.ball('*#D1C0A2', [0, y, 0.113], [0.018, 0.018, 0.007], post);
    }
    for (const a of [-1.17, -0.5, 0.23, 1, 1.65]) {
      m.rod('#AC7647', [0.107 * Math.sin(a), 0.138, 0.107 * Math.cos(a)],
        [0.099 * Math.sin(a), 0.564 + 0.05 * Math.sin(a * 2), 0.099 * Math.cos(a)], 0.007, 0.005, post);
    }
    popIn(s, post, 0.165, 0.178, 1, 'back.out(1.38)');
    const hemp = solidMat(s, '#FFCE84', { metal: 0.05, rough: 0.78, emissive: '#C37226', emissiveIntensity: 0.92 });
    const loop = strand(s, g, hemp, 64, true);
    const lead = strand(s, g, hemp, 21);
    const slip = new THREE.Group();
    g.add(slip);
    m.rod('#68371B', [-0.052, 0, 0], [0.052, 0, 0], 0.045, 0.045, slip);
    for (const k of [-1, 0, 1]) m.ring(k ? '#F3BB6B' : '*#AD733B', [k * 0.03, 0, 0], 0.043, 0.009, slip).rotation.y = Math.PI / 2;
    const state = { t: 0 };
    const smooth = THREE.MathUtils.smoothstep;
    const calm = s.ctx.sm.rig.calm;
    function toss() {
      const t = state.t;
      const out = smooth(t, 0.27, 0.551);
      const drop = smooth(t, 0.33, 0.587);
      const snap = smooth(t, 0.53, 0.664);
      const tug = Math.sin(Math.PI * smooth(t, 0.625, 0.821));
      post.rotation.z = 0.119 * tug;
      const twist = (calm ? 1.11 : TAU * 1.24) * (1 - smooth(t, -0.12, 0.54));
      const size = 0.02 + 0.98 * smooth(t, 0, 0.087);
      const radius = (0.127 + (0.52 - 0.14 * out - 0.38 * snap) * s.fit(1, 0.82)) * size;
      const cx = x - 0.607 * (1 - out) - 0.055 * tug;
      const cy = 1.984 - 1.548 * drop;
      // The loop banks in the air and flattens over the post. Its first sample
      // is the honda, the actual point through which the free line runs.
      for (let k = 0; k < 64; k++) {
        const a = TAU * k / 64;
        const h = a + 2.71 - twist;
        const w = radius * (1 + (0.124 * Math.cos(a - 0.57) - 0.069 * Math.sin(2 * a)) * (1 - snap));
        const bank = 0.205 * Math.sin(a + twist * 0.36) + 0.31 * Math.cos(h) - 0.18 * Math.sin(h);
        loop.pts[k]!.set(cx + w * Math.cos(h), cy + w * (1 - drop) * bank,
          z + w * Math.sin(h) * (0.71 + 0.29 * drop));
      }
      slip.position.copy(loop.pts[0]!);
      slip.rotation.y = Math.PI - twist;
      slip.scale.setScalar(size);
      const a = lead.pts[0]!;
      a.set(0.407 + 0.11 * Math.sin(twist) - 0.15 * tug, 1.467 - 0.41 * out, 0.296);
      for (let i = 1; i < lead.pts.length; i++) {
        const f = i / (lead.pts.length - 1);
        const bow = Math.sin(Math.PI * f) * (1 - snap);
        const p = lead.pts[i]!.lerpVectors(a, slip.position, f);
        p.y -= 0.143 * bow;
        p.x -= bow * 0.133 * Math.sin(twist + f * 2.6);
        p.z += bow * 0.098 * Math.cos(twist);
      }
      loop.bend(0.024 * size);
      lead.bend(0.021 * size);
    }
    toss();
    s.tl.to(state, { t: 0.834, duration: 0.834, ease: 'none', onUpdate: toss }, 0);
    s.fx.sfx('card_whoosh', { volume: 0.33, rate: 0.75 });
    s.at(0.306, () => s.fx.sfx('card_whoosh', { volume: 0.32, rate: 1.2 }));
    s.at(0.645, () => {
      smoke(s, floorPt(s, x, z, 0.07), { count: 8, size: [0.15, 0.27], opacity: [0.3, 0.45], color: ['#C8B08A', '#A88E68'] });
      s.fx.sfx('clash_hit', { volume: 0.19, rate: 1.85 });
    });
    s.drop(g, 0.842, 0.141);
  },

  // Uncle Iroh — a White Lotus Pai Sho tile spins in beside the slab (the old general's quiet secret), and he exhales a gentle dragon's breath of flame.
  'zio-iroh': (s) => {
    const narrow = s.fx.camera.aspect < 0.77;
    const offset = narrow ? 0.888 : 1.121;
    const F = frame(s);
    const m = parts(s, F);
    const teacup = new THREE.Group();
    F.add(teacup);
    teacup.position.set(narrow ? -0.87 : -0.954, -0.444, 0.14);
    teacup.rotation.x = 0.39;
    // The lip rolls inward above a short raised foot. Petals stand proud of the glaze.
    const profile = [[0, -0.142], [0.106, -0.142], [0.114, -0.132], [0.109, -0.086],
      [0.163, -0.059], [0.21, -0.011], [0.24, 0.044], [0.26, 0.129], [0.27, 0.155],
      [0.254, 0.163], [0.235, 0.112], [0.177, -0.007], [0.085, -0.057], [0, -0.065]];
    m.part(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 32),
      '#78A89A', [0, 0, 0], teacup);
    for (let i = 0; i < 13; i++) {
      const a = i * TAU / 13;
      m.ball(i % 2 ? '#ABD3B4' : '#9AC9AD', [Math.sin(a) * 0.203, 0.014, Math.cos(a) * 0.203],
        [0.043, 0.097, 0.021], teacup).rotation.set(0.534, a, 0, 'YXZ');
    }
    const tea = m.rod('#9B471D', [0, 0.086, 0], [0, 0.11, 0], 0.225, 0.237, teacup);
    m.ring('*#F4D398', [0, 0.157, 0], 0.26, 0.011, teacup).rotation.x = Math.PI / 2;
    m.ring('#395948', [0, -0.125, 0], 0.112, 0.008, teacup).rotation.x = Math.PI / 2;
    m.ball('#FFD485', [-0.111, 0.112, -0.1], [0.068, 0.006, 0.013], teacup).rotation.y = -0.46;
    s.tl.from(teacup.position, { y: -0.79, duration: 0.213, ease: 'power2.out' }, 0);
    popIn(s, teacup, 0, 0.18, 1, 'sine.out');
    s.tl.fromTo(tea.rotation, { z: 0.09 }, { z: -0.053, duration: 0.114, yoyo: true, repeat: 2, ease: 'sine.inOut' }, 0.07);
    s.tl.to(tea.rotation, { z: 0, duration: 0.171, ease: 'sine.out' }, 0.413);
    const token = new THREE.Group();
    F.add(token);
    token.position.set(offset, 0.342, 0.017);
    m.rod('#7C4F2A', [0, 0, -0.05], [0, 0, 0.05], 0.333, 0.333, token);
    m.ring('*#EDBE7D', [0, 0, 0.044], 0.311, 0.019, token);
    m.print(
      (c, w) => {
        const m = w / 2;
        radial(c, m, m, m * 0.96, [
          [0, '#D8B27A'],
          [0.85, '#9C6E3C'],
          [1, '#5A3A1C'],
        ]);
        c.strokeStyle = '#4A2E14';
        c.lineWidth = 5;
        c.beginPath();
        c.arc(m, m, m * 0.9, 0, TAU);
        c.stroke();
        for (let i = 0; i < 8; i++) {
          c.save();
          c.translate(m, m);
          c.rotate((i / 8) * TAU);
          c.fillStyle = i % 2 ? '#F2EEE6' : '#FFFFFF';
          c.beginPath();
          c.ellipse(0, -m * 0.38, m * 0.13, m * 0.36, 0, 0, TAU);
          c.fill();
          c.restore();
        }
        c.fillStyle = '#E8A0B4';
        c.beginPath();
        c.arc(m, m, m * 0.15, 0, TAU);
        c.fill();
      },
      [0, 0, 0.056], 0.627, 0.627, token);
    popIn(s, token, 0.07, 0.23);
    s.tl.fromTo(token.rotation, { y: s.ctx.sm.rig.calm ? -0.54 : -4.4, z: -0.46 },
      { y: -0.23, z: 0.06, duration: 0.268, ease: 'power2.out' }, 0.048);
    s.drop(F, 0.76, 0.182);
    s.at(0.319, () => {
      glint(s, s.p(offset + 0.176, 0.55, 0.113), { color: '#FFE7C5', size: 0.194 });
      const mouth = s.p(teacup.position.x, 0.415, 0.09);
      licks(s, mouth, { count: 12, dir: sdir(s, -0.53, 0.85), cone: 0.3, speed: [1.6, 2.6], size: [0.12, 0.2], life: [0.3, 0.45], color: ['#FFF1C4', '#FFB347', '#E6C36A'] });
      s.fx.light(mouth, { color: '#FFB347', intensity: 3, duration: 0.4, distance: 3 });
      s.fx.sfx('vfx_flame', { volume: 0.25, rate: 1.4 });
    });
  },

  // Marty McFly — two lines of fire streak across the front of the pedestal at 88 mph, then the DeLorean is gone in a flash.
  'marty-mcfly': (s) => {
    for (let i = 0; i < 12; i++) {
      const x = -1.5 + i * 0.27;
      s.at(i * 0.022, () => {
        for (const z of [0.55, 0.85]) licks(s, floorPt(s, x, z, 0.03), { count: 7, size: [0.12, 0.18], speed: [0.5, 1.2], life: [0.35, 0.55] });
      });
    }
    s.at(0, () => {
      streaks(s, floorPt(s, -1.2, 0.7, 0.15), s.right, { color: ['#BFE6FF', '#FFFFFF'], count: 16, spread: [0.3, 0.1, 0.2], speed: [12, 18] });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 });
    });
    s.at(0.27, () => {
      const p = floorPt(s, 1.7, 0.7, 0.2);
      glint(s, p, { color: '#DFF2FF', size: 0.8 });
      s.fx.light(p, { color: '#9FD8FF', intensity: 6, duration: 0.25, distance: 4 });
      s.fx.flash('#E8F6FF', 0.08, 0.18);
      s.fx.sfx('mythic_thunder', { volume: 0.25, rate: 1.5 });
    });
    word(s, '88 MPH', { t: 0.3, where: 'above', w: 1.0, font: 'mono', fill: '#FFB0A0', stroke: '#3A1A14', halo: '#D7262E', hold: 0.42 });
  },

  // Makoto Shishio — the serrated Mugenjin drags along the pedestal, sparking until the fat-soaked blade ignites... Guren Kaina: the gauntlet blows.
  'makoto-shishio': (s) => {
    const blade = s.fx.add(new THREE.Group());
    blade.quaternion.copy(s.fx.camera.quaternion);
    const steel = solidMat(s, '#D7DEE5', { metal: 0.76, rough: 0.26, emissive: '#C6441C', emissiveIntensity: 0.48 });
    const b = prop(s, shapeGeo([[-0.35, 0.044], [0.35, 0.041], [0.279, -0.038], [-0.35, -0.032]], 0.012, 0.004), steel, undefined, blade);
    b.position.x = 0.2;
    const spine = prop(s, new THREE.BoxGeometry(0.675, 0.009, 0.022), glowMat(s, '#FFC650', { intensity: 1.6 }).material, [0.194, 0.035, 0], blade);
    const guard = prop(s, new THREE.CylinderGeometry(0.075, 0.081, 0.025, 12), solidMat(s, '#B5863F', { metal: 0.75, rough: 0.32 }), [-0.153, 0, 0], blade);
    guard.rotation.z = Math.PI / 2;
    spine.scale.x = 0.001;
    s.tl.to(spine.scale, { x: 1, duration: 0.19, ease: 'power1.in' }, 0.16);
    for (let i = 0; i < 9; i++) {
      const tooth = prop(s, new THREE.ConeGeometry(0.02, 0.04, 3), steel, undefined, blade);
      tooth.rotation.z = Math.PI;
      tooth.position.set(-0.1 + i * 0.07, -0.05, 0);
    }
    const hilt = prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 8), solidMat(s, '#2A1E18', { metal: 0.1, rough: 0.8 }), undefined, blade);
    hilt.rotation.z = Math.PI / 2;
    hilt.position.x = -0.2;
    blade.rotateZ(-0.18);
    blade.scale.setScalar(1.8);
    // Measure the lowest serration in the camera-relative orientation.
    const toothTip = new THREE.Vector3(0.46, -0.07, 0).multiplyScalar(blade.scale.x).applyQuaternion(blade.quaternion);
    const a = floorPt(s, -1.86, 0.57, 0.004 - toothTip.y);
    const e = floorPt(s, s.fit(0.543, 0.242), 0.57, 0.004 - toothTip.y);
    fly(s, blade, { from: a, to: e, dur: 0.4, ease: 'power1.inOut' });
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++)
      s.at(0.04 + i * 0.045, () => {
        blade.getWorldPosition(v).add(toothTip);
        v.y = s.disc.y + 0.018;
        sparks(s, v, { count: 6, color: ['#FFF1C4', '#FFB347'], dir: sdir(s, -1, 0.6), cone: 0.6, speed: [1.5, 3] });
        if (i >= 3) licks(s, v, { count: 4, size: [0.1, 0.16] });
      });
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 0.8 }));
    s.at(0.2, () => s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.1 }));
    s.drop(blade, 0.44, 0.067);
    // Heat travels back from the last tooth, each tooth leading its own jet.
    for (let i = 0; i < 9; i++) {
      const t = 0.207 + i * 0.023;
      s.at(t, () => {
        v.set(0.461 - 0.07 * i, 0.038, 0);
        blade.localToWorld(v);
        licks(s, v, { count: 5, size: [0.072, 0.134], dir: sdir(s, -0.5, 1), speed: [0.64, 1.218] });
      });
    }
    const at = s.fit(1.207, 0.886);
    const palm = frame(s, at, -0.193, 0.177);
    const palmModel = hand(s, palm, '#863C28', '*#AD8551');
    const wrap = parts(s, palmModel.root);
    const gauze = '#E5CFAA';
    for (let i = 0; i < 7; i++) {
      const radius = i < 3 ? 0.127 : 0.16;
      const band = wrap.rod(i % 2 ? gauze : '#C9AF8B', [0, -0.271 + i * 0.046, 0], [0, -0.216 + i * 0.046, 0], radius, radius);
      band.scale.z = 0.623;
      band.rotation.z = (i % 3 - 1) * 0.211;
    }
    wrap.rod('*#352724', [0, -0.044, 0.09], [0, -0.044, 0.112], 0.084);
    wrap.ring('*#A98F67', [0, -0.044, 0.119], 0.073, 0.009);
    const fuse = wrap.ball('+#FF4916', [0, -0.044, 0.123], [0.012, 0.012, 0.008]);
    for (const digit of [...palmModel.fingers, palmModel.thumb]) {
      for (let i = 0; i < digit.joints.length; i++) {
        const joint = digit.joints[i]!;
        const r = i === 0 ? 0.037 : 0.032;
        wrap.rod(gauze, [0, 0.006, 0], [0, 0.052, 0], r, r, joint).rotation.z = (i % 2 ? 1 : -1) * 0.104;
      }
    }
    const open = { n: 0.861 };
    palmModel.pose(open.n, 0.044, 0.768);
    palmModel.root.rotation.set(0.153, -1.121, -0.901);
    popIn(s, palm, 0.315, 0.153, s.fit(1.746, 1.362), 'power2.out');
    s.tl.to(fuse.scale, { x: 0.061, y: 0.061, z: 0.045, duration: 0.114 }, 0.374);
    s.tl.to(palmModel.root.rotation, { x: 0.051, y: -0.21, z: -0.379, duration: 0.159, ease: 'power1.inOut' }, 0.347);
    s.tl.to(open, { n: 0.048, duration: 0.135, ease: 'power2.out', onUpdate() {
      palmModel.pose(open.n, 0.044 + 0.201 * (1 - open.n), open.n);
    } }, 0.392);
    s.tl.to(palmModel.root.rotation, { y: 0.649, z: -0.743, x: -0.317, duration: 0.274, ease: 'power3.out' }, 0.506);
    s.drop(palm, 0.763, 0.141);
    s.at(0.5, () => {
      const p = fuse.getWorldPosition(new THREE.Vector3());
      blast(s, p, { r: 0.5, color: '#FF6A1F', light: true });
      flakes(s, p, { color: ['#EDE6D6', '#D8CBB0'], count: 10, shape: 'feather', size: [0.06, 0.12], speed: [1, 2.4], gravity: 1.5 });
      s.fx.shake(0.2);
    });
    word(s, 'GUREN KAINA!', { t: 0.54, where: 'above', w: 1.35, fill: '#FFE6C8', stroke: '#6A1A0E', skew: -0.14, halo: '#E2461E', hold: 0.38 });
  },

  // Hiei — the Jagan opens on a third-eye scar above the slab; then the Dragon of the Darkness Flame coils once round the slab in black-violet fire.
  hiei: (s) => {
    const eye = frame(s, 0, 1.151, 0.091);
    const lids = new THREE.Group();
    eye.add(lids);
    const gem = parts(s, lids);
    const sclera: [number, number][] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      sclera.push([0.913 * (t - 0.5), 0.19 * Math.sin(Math.PI * t)]);
    }
    for (let i = 19; i > 0; i--) {
      const t = i / 20;
      sclera.push([0.913 * (t - 0.5), -0.164 * Math.sin(Math.PI * t)]);
    }
    gem.cut('*#3D2058', [0, 0, -0.019], sclera, 0.073).scale.set(1.11, 1.23, 1);
    gem.cut('#F4EFFF', [0, 0, 0.024], sclera, 0.057);
    const iris = new THREE.Group();
    lids.add(iris);
    iris.position.set(-0.15, 0, 0.084);
    gem.ball('*#411069', [0, 0, 0], [0.153, 0.172, 0.069], iris);
    gem.ball('#8D3AD1', [0, 0, 0.042], [0.133, 0.149, 0.048], iris);
    for (let i = 0; i < 18; i++) {
      const x = Math.cos(i * TAU / 18), y = Math.sin(i * TAU / 18);
      gem.rod('+#B579EA', [x * 0.061, y * 0.068, 0.089], [x * 0.126, y * 0.138, 0.063], 0.002, 0.008, iris);
    }
    const pupil = gem.ball('#100422', [0, 0, 0.082], [0.049, 0.157, 0.034], iris);
    gem.ball('+#F9E4FF', [-0.047, 0.074, 0.108], [0.022, 0.021, 0.011], iris);
    popIn(s, eye, 0, 0.116, 1.062, 'power3.out');
    lids.scale.y = 0.002;
    s.tl.to(lids.scale, { y: 1, duration: 0.149, ease: 'power2.out' }, 0.01);
    s.tl.to(iris.position, { x: 0.118, duration: 0.111, ease: 'power3.out' }, 0.089);
    s.tl.to(iris.position, { x: -0.086, duration: 0.167, ease: 'sine.inOut' }, 0.267);
    s.tl.to(pupil.scale, { x: 0.014, duration: 0.071, repeat: 1, yoyo: true }, 0.169);
    s.tl.to(lids.scale, { y: 0.001, duration: 0.168, ease: 'power2.in' }, 0.472);
    s.at(0.02, () => {
      s.fx.light(s.p(0, 1.15, 0.3), { color: '#9B4DFF', intensity: 3, duration: 0.3, distance: 3 });
      s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.2 });
    });
    s.drop(eye, 0.589, 0.071);
    // Each vertebra samples the same helix at a fixed distance behind the bite.
    const serpent = frame(s);
    const skull = new THREE.Group();
    serpent.add(skull);
    const m = parts(s, skull);
    const scales = '*#20103C', horn = '*#5E2599', fang = '+#DDAAFF';
    m.ball(scales, [-0.04, 0.036, 0], [0.159, 0.11, 0.113]);
    m.rod(scales, [-0.011, 0.016, 0], [0.232, 0.036, 0], 0.083, 0.051);
    const bite = new THREE.Group();
    skull.add(bite);
    bite.position.set(-0.061, -0.035, 0);
    m.rod(scales, [0, -0.013, 0], [0.284, 0.007, 0], 0.067, 0.024, bite);
    m.rod('+#A550F1', [0.04, 0.033, 0], [0.265, 0.027, 0], 0.031, 0.007, bite);
    for (const side of [-1, 1]) {
      m.rod(horn, [-0.05, 0.099, side * 0.051], [-0.313, 0.215, side * 0.138], 0.057, 0.003);
      m.rod('+#9A4CEA', [-0.15, 0.091, side * 0.108], [-0.326, 0.1, side * 0.149], 0.041, 0.001);
      m.rod(fang, [-0.03, 0.091, side * 0.107], [0.086, 0.037, side * 0.083], 0.027, 0.004);
      m.rod(horn, [-0.064, 0.13, side * 0.067], [0.118, 0.066, side * 0.062], 0.035, 0.007);
      for (let j = 0; j < 3; j++) {
        const x = 0.084 + j * 0.059;
        m.rod(fang, [x, 0.001, side * 0.041], [x + 0.011, -0.068 - j * 0.011, side * 0.031], 0.019, 0.001);
        m.rod(fang, [x + 0.038, 0.014, side * 0.031], [x + 0.044, 0.054, side * 0.036], 0.014, 0.001, bite);
      }
    }
    const body = Array.from({ length: 22 }, (_, i) => {
      const joint = new THREE.Group();
      serpent.add(joint);
      m.ball(i % 2 ? scales : '*#30134E', [0, 0, 0], [0.121, 0.071, 0.074], joint);
      m.rod(i % 3 ? horn : '+#9F3AED', [0.021, 0.026, 0], [-0.093, 0.144, 0], 0.04, 0.002, joint);
      return joint;
    });
    const radius = s.fit(1.189, 0.896);
    const state = { angle: 0 };
    const position = (obj: THREE.Object3D, a: number, scale: number) => {
      const c = Math.cos(a), n = Math.sin(a);
      obj.position.set(c * radius, -0.754 + a * 0.223, n * 0.751);
      obj.rotation.set(0, -Math.atan2(0.751 * c, -radius * n), Math.atan2(0.223, Math.hypot(radius * n, 0.751 * c)), 'YXZ');
      obj.scale.setScalar(scale);
    };
    const update = () => {
      const a = state.angle;
      const end = TAU + 0.337;
      position(skull, Math.min(end, a), s.fit(1.48, 1.174) * Math.min(1, a * 2.8));
      for (const [i, joint] of body.entries()) {
        const p = a - 0.209 - i * 0.129;
        joint.visible = p >= 0 && p < end;
        if (joint.visible) position(joint, p, (1.41 - i * 0.035) * Math.min(1, p * 5, (end - p) * 3.2));
      }
    };
    update();
    s.at(0.181, () => s.fx.sfx('vfx_flame', { volume: 0.38, rate: 0.7 }));
    s.tl.to(bite.rotation, { z: -0.494, duration: 0.114, repeat: 2, yoyo: true, ease: 'sine.inOut' }, 0.208);
    s.tl.to(bite.rotation, { z: -0.807, duration: 0.096, ease: 'power2.out' }, 0.572);
    s.tl.to(bite.rotation, { z: -0.037, duration: 0.058, ease: 'power1.in' }, 0.668);
    s.tl.to(state, { angle: TAU + 0.337, duration: 0.481, ease: 'sine.inOut', onUpdate: update }, 0.189);
    s.tl.to(state, { angle: TAU + 3.408, duration: 0.179, ease: 'none', onUpdate: update }, 0.671);
    const mouth = new THREE.Vector3();
    for (let i = 0; i < 11; i++) s.at(0.218 + i * 0.042, () => {
      skull.getWorldPosition(mouth);
      licks(s, mouth, { count: 5, color: ['#C995FF', '#6A2AB0', '#1A0A26'], size: [0.078, 0.164] });
    });
    s.at(0.723, () => {
      skull.localToWorld(mouth.set(0.193, 0.017, 0));
      s.fx.sphere(mouth, { color: '#9B4DFF', radius: 0.317, duration: 0.244, mode: 'energy', intensity: 2.2, grow: 0.06 });
      s.fx.shake(0.14);
    });
    s.drop(serpent, 0.772, 0.143);
    word(s, 'KOKURYUHA!', { t: 0.34, where: 'below', w: 1.25, fill: '#EAD8FF', stroke: '#1A0A26', halo: '#9B4DFF', skew: -0.14, hold: 0.4 });
  },

  // Ken Masters — SHORYUKEN! a flaming dragon-punch arc rips up beside the slab; then the Shinryuken fire tornado spirals up the other side.
  'ken-masters': (s) => {
    const left = s.fit(-1.154, -0.886);
    const right = s.fit(1.259, 0.929);
    const arm = frame(s, left + 0.259, -0.794, 0.06);
    const glove = hand(s, arm, '#901923');
    glove.pose(0.967, 0.021, 0.975);
    const m = parts(s, glove.root);
    const red = '#D42929', gold = '*#FBC152';
    m.rod('#DC8757', [0, -0.444, 0], [0, -0.186, 0], 0.137, 0.086);
    m.rod(red, [0, -0.299, 0], [0, -0.192, 0], 0.24, 0.152);
    m.rod('#821821', [0, -0.293, 0], [0, -0.264, 0], 0.244, 0.224);
    for (let i = 0; i < 9; i++) {
      const t = TAU * i / 9;
      const x = 0.225 * Math.cos(t), z = 0.225 * Math.sin(t);
      m.rod(red, [x * 0.831, -0.257, z * 0.831], [x, -0.354 + 0.036 * Math.sin(3 * t + 0.192), z], 0.063, 0.002);
    }
    m.rod('#201821', [0, -0.207, 0], [0, -0.113, 0], 0.113, 0.11).scale.z = 0.823;
    for (let i = 0; i < 3; i++)
      m.rod(i === 1 ? '#D1AD8B' : '#FFF3D5', [0, -0.209 + i * 0.018, 0], [0, -0.19 + i * 0.018, 0], 0.118).rotation.z = 0.056 * (i - 1);
    m.ball(red, [0, -0.023, -0.037], [0.163, 0.141, 0.057]);
    m.cut(gold, [-0.008, -0.059, -0.096], [[-0.076, 0.025], [0, 0.077], [0.076, 0.025], [0, 0.052]], 0.014);
    for (const finger of glove.fingers) {
      m.ball(red, [0, 0.033, -0.036], [0.041, 0.081, 0.034], finger.base);
      m.ball('#EFBD89', [0, 0.03, 0], [0.031, 0.046, 0.033], finger.joints[2]);
    }
    glove.root.rotation.set(0.028, -0.316, 0.721, 'ZXY');
    popIn(s, arm, 0, 0.076, s.fit(1.837, 1.445), 'power2.out');
    const rise = { u: 0 };
    s.tl.to(rise, { u: 1, duration: 0.233, ease: 'power1.out', onUpdate() {
      const t = rise.u;
      s.p(left + 0.261 * (1 - t) - 0.207 * Math.sin(Math.PI * t), t * 1.551 - 0.794, 0.06 + 0.137 * Math.sin(Math.PI * t), arm.position);
      glove.root.rotation.set(0.287 * t, -0.316 - 2.603 * t, 0.721 - 0.975 * t, 'ZXY');
    } }, 0.014);
    s.tl.to(glove.root.rotation, { z: 0.27, y: -3.847, x: -0.171, duration: 0.194 }, 0.247);
    s.drop(arm, 0.348, 0.185);
    s.at(0, () => {
      s.fx.slash(s.p(left, 0.25, 0.1), { color: '#FF6A1F', angle: Math.PI / 2 - 0.25, length: 1.9, width: 0.116, duration: 0.256, intensity: 1.67, facing: 'camera', curve: 0.4 });
      s.fx.light(s.p(left, 0.3, 0.3), { color: '#FF7A2A', intensity: 5.3, duration: 0.3, distance: 3 });
      s.fx.shake(0.14);
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.2 });
    });
    const knuckles = new THREE.Vector3();
    for (let i = 0; i < 8; i++) s.at(0.027 + i * 0.03, () => {
      glove.fingers[0]!.base.getWorldPosition(knuckles);
      licks(s, knuckles, { count: 6, size: [0.095, 0.152] });
    });
    word(s, 'SHORYUKEN!', { t: 0.04, at: s.p(s.fit(-1.029, -0.636), 1.396, 0.1), w: 1.2, fill: '#FFF1C4', stroke: '#D32F2F', skew: -0.18, hold: 0.32 });
    const base = frame(s, right, -0.861, 0.057);
    const spiral = ['#FF4D17', '#FFAE28', '#FFE87B'].map(color => strand(s, base, glowMat(s, color, { intensity: 1.919 }).material, 43));
    const radius = s.fit(0.393, 0.279);
    const turn = { f: 0 };
    // Two full turns remain visible behind the front. Closing from below keeps
    // the pillar moving upward until the last of the heat has dissipated.
    base.visible = false;
    s.at(0.295, () => { base.visible = true; });
    s.tl.to(turn, { f: 1.394, duration: 0.542, ease: 'none', onUpdate() {
      for (const [k, helix] of spiral.entries()) {
        const to = Math.min(1, turn.f), from = Math.max(0, turn.f - 0.464);
        const size = Math.min(1, (to - from) * 5);
        for (const [i, point] of helix.pts.entries()) {
          const t = from + (to - from) * i / 43;
          const ang = 19.462 * t - 8.19 * turn.f + k * TAU / 3;
          const r = (0.418 + t * 0.582) * radius;
          point.set(r * Math.cos(ang), 2.03 * t, 0.75 * r * Math.sin(ang));
        }
        helix.bend((0.031 - 0.0083 * k) * size);
      }
    } }, 0.295);
    const at = new THREE.Vector3();
    for (let i = 0; i < 23; i++) s.at(0.304 + i * 0.017, () => {
      const helix = spiral[i % 3]!;
      base.localToWorld(at.copy(helix.pts[43]!));
      licks(s, at, { count: 4, size: [0.102, 0.201], speed: [0.4, 1], life: [0.154, 0.3] });
    });
    s.drop(base, 0.725, 0.108);
    s.at(0.3, () => {
      s.fx.light(s.p(right, 0.2, 0.3), { color: '#FFC72C', intensity: 6, duration: 0.45, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.0 });
    });
  },

  // Azula — twin jets of blue fire knife past the slab; then she conjures lightning, cold and blue-white: «Quasi non basta.»
  azula: (s) => {
    const BLUE = ['#EAF2FF', '#7FA8FF', '#2F6BFF'] as const;
    const gold = '*#F2B847';
    const crest = frame(s, 0, 0.964, -0.024);
    const finial = parts(s, crest);
    finial.ball('#3F121C', [0, 0.047, 0], [0.267, 0.067, 0.172]);
    finial.rod(gold, [-0.416, 0.071, 0], [0.417, 0.071, 0], 0.027, 0.007);
    finial.ball('*#EA422C', [-0.38, 0.071, 0], [0.052, 0.052, 0.051]);
    finial.cut(gold, [0, 0.257, 0.083], [[-0.053, 0], [-0.106, 0.14], [-0.063, 0.256], [0, 0.465], [0.072, 0.239], [0.106, 0.128], [0.046, 0]], 0.049);
    finial.cut('*#C83022', [0, 0.181, 0.119], [[0, 0], [0.048, 0.091], [0, 0.212], [-0.048, 0.091]], 0.028);
    for (const sign of [-1, 1]) {
      const petal = finial.cut(gold, [sign * 0.114, 0.199, 0.072], [[0, 0], [0.081, 0.186], [0.179, 0.311], [0.154, 0.121], [0.051, 0.023]], 0.037);
      petal.scale.x = sign;
      petal.rotation.z = sign * 0.388;
      s.tl.to(petal.rotation, { z: sign * -0.143, duration: 0.182, ease: 'back.out(1.69)' }, 0.078);
    }
    popIn(s, crest, 0.024, 0.176, 1, 'power2.out');
    s.drop(crest, 0.681, 0.183);
    const gestures = [-1, 1].map(side => {
      const left = side < 0;
      const arm = frame(s, side * s.fit(0.861, 0.732), left ? 0.167 : -0.013, 0.065);
      const flip = new THREE.Group();
      arm.add(flip);
      flip.scale.x = -side;
      const pose = hand(s, flip, '#F7BF96', '*#AE2738');
      pose.pose([0.053, 0.011, 0.912, 0.924], 0.081, 0.844);
      const sleeve = parts(s, pose.root);
      sleeve.rod('#651425', [0, -0.54, 0], [0, -0.146, 0], 0.179, 0.098);
      sleeve.rod('*#2E1931', [0, -0.319, 0], [0, -0.138, 0], 0.133, 0.103);
      for (let i = 0; i < 3; i++)
        sleeve.rod(gold, [0, -0.334 + i * 0.086, 0], [0, -0.302 + i * 0.086, 0], 0.144 - i * 0.014);
      sleeve.cut(gold, [0, -0.235, 0.129], [[-0.052, 0], [0, 0.092], [0.052, 0], [0, -0.092]], 0.019);
      pose.root.rotation.set(0.374, 1.753, left ? 0.148 : 1.428, 'ZXY');
      const start = left ? 0 : 0.127;
      popIn(s, arm, start, left ? 0.069 : 0.141, s.fit(1.292, 1.057), 'power2.out');
      s.tl.to(pose.root.rotation, { z: left ? 1.132 : 0.473, x: -0.11, y: 0.593, duration: left ? 0.066 : 0.183, ease: 'power2.out' }, start);
      s.tl.to(pose.root.rotation, { z: left ? 0.724 : 0.297, x: 0.359, y: -0.244, duration: 0.151, ease: 'sine.inOut' }, left ? 0.316 : 0.566);
      s.drop(arm, left ? 0.363 : 0.716, 0.131);
      return pose;
    });
    for (const [i, y] of [0.5, 0.2].entries()) {
      const from = new THREE.Vector3();
      const to = s.p(-3.0, y + 0.55, -0.2);
      s.at(0.069 + i * 0.059, () => {
        gestures[0]!.fingers[i]!.end.getWorldPosition(from);
        s.fx.beam(from, to, { color: '#4F86FF', width: 0.095, duration: 0.26, intensity: 2.4, attack: 0.03 });
        licks(s, from, { color: BLUE, count: 10, dir: to.clone().sub(from).normalize(), cone: 0.25, speed: [2.5, 4], size: [0.12, 0.2] });
      });
    }
    s.at(0, () => {
      s.fx.light(s.p(-1.6, 0.4, 0.2), { color: '#4F86FF', intensity: 7, duration: 0.35, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 });
    });
    const tip = new THREE.Vector3();
    const other = new THREE.Vector3();
    for (let i = 0; i < 4; i++) s.at(0.212 + 0.029 * i, () => {
      gestures[1]!.fingers[0]!.end.getWorldPosition(tip);
      gestures[1]!.fingers[1]!.end.getWorldPosition(other);
      s.fx.bolt(tip, other, { color: '#B3DAFF', jitter: 0.07, width: 0.009, duration: 0.048, intensity: 1.79 });
      sparks(s, other, { count: 4, color: BLUE, speed: [0.27, 0.654] });
    });
    s.at(0.34, () => {
      gestures[1]!.fingers[0]!.end.getWorldPosition(tip);
      s.fx.bolt(tip, s.p(2.7, 1.7, -0.2), { color: '#CFE0FF', width: 0.028, duration: 0.26, intensity: 3.2, branches: 2, jitter: 0.12 });
      s.fx.bolt(tip, s.p(2.9, 0.9, -0.2), { color: '#9FC0FF', width: 0.018, duration: 0.21, intensity: 2.8, branches: 1 });
      glint(s, tip, { color: '#FFFFFF', size: 0.5 });
      s.fx.light(tip, { color: '#BFD4FF', intensity: 7, duration: 0.25, distance: 4 });
      s.fx.flash('#DDE8FF', 0.059, 0.14);
      s.fx.sfx('mythic_thunder', { volume: 0.3, rate: 1.4 });
    });
    word(s, 'QUASI NON BASTA.', { t: 0.4, where: 'below', w: 1.6, font: 'serif', italic: true, fill: '#E6EEFF', stroke: '#8E0E0E', halo: '#2F6BFF', hold: 0.4 });
  },

};

export default SET;
