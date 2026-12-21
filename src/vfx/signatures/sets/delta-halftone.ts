import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { parts } from './miniature';
import { hand } from './hand';
import type { SfxKey } from '../../../config/sfxManifest';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  motes,
  poly,
  popIn,
  prop,
  radial,
  smoke,
  solidMat,
  sparks,
  sprite,
  spriteMat,
  starPts,
  streaks,
  text,
} from '../kit';

/**
 * Signatures — delta set "halftone" (2026-12-08 roster delta; see ../kit.ts for the contract).
 *
 * Same stage as ./halftone.ts and ./halftone-b.ts: the archetype fires `sig` at 0.40 s, its lettering card sits
 * top-right of the slab until ~0.31 s after that and the printed starburst spins shut behind the slab, so every gag
 * here opens on the left / below / on the pedestal and only reaches the top-right once the lettering has gone.
 * Flat printed inks with an ink keyline, like a page of a comic.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const INK = '#141418';
const PAPER = '#F2EDE4';
const _hr = new THREE.Vector3();
const _hz = new THREE.Vector3();

type Pt = readonly [number, number];

/** Screen-aligned rig at the slab centre: children use slab-plane coords (x right, y up, z toward camera). */
function frame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.center);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Point on the pedestal top: x along the camera's horizontal right, z toward the camera (horizontal), `lift` above. */
function floorPt(s: Sig, x: number, z: number, lift = 0.012, out = new THREE.Vector3()): THREE.Vector3 {
  _hr.set(s.right.x, 0, s.right.z).normalize();
  _hz.set(s.toCam.x, 0, s.toCam.z).normalize();
  return out.copy(s.disc).addScaledVector(_hr, x).addScaledVector(_hz, z).setY(s.disc.y + lift);
}

/** Upright rig standing on the pedestal: x = horizontal screen-right, y = world up, z = toward the camera. */
function stand(s: Sig, x: number, z: number): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  floorPt(s, x, z, 0.012, g.position);
  g.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z), 0);
  return g;
}

function group(s: Sig, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  g.position.set(x, y, z);
  return g;
}

function part(s: Sig, parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  return prop(s, geo, mat, [x, y, z], parent);
}

/** Flat textured card inside a rig. */
function flat(s: Sig, parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = part(s, parent, new THREE.PlaneGeometry(w, h), mat, x, y, z);
  m.renderOrder = 30;
  return m;
}

/** Flat ink card from a drawing (alpha). */
function card(s: Sig, parent: THREE.Object3D, draw: Draw, w: number, aspect: number, x = 0, y = 0, z = 0, px = 256): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const mat = spriteMat(s, canvasTex(s, draw, px, aspect), { blend: 'alpha' });
  return { mesh: flat(s, parent, mat, w, w * aspect, x, y, z), mat };
}

function sfx(s: Sig, t: number, key: SfxKey, volume: number, rate = 1): void {
  s.at(t, () => {
    s.fx.sfx(key, { volume, rate });
  });
}

/** Cartoon "boing" on a uniform scale `base`. */
function boing(s: Sig, obj: THREE.Object3D, t: number, base = 1, k = 1.22, dur = 0.22): void {
  s.tl.to(obj.scale, { x: base * k, y: base * k, z: base * k, duration: dur * 0.3, ease: 'power2.out' }, t);
  s.tl.to(obj.scale, { x: base, y: base, z: base, duration: dur * 0.7, ease: 'elastic.out(1.2, 0.4)' }, t + dur * 0.3);
}

/* ── canvas drawing ─────────────────────────────────────────────────────── */

function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function inked(c: CanvasRenderingContext2D, fill: string, lw = 8): void {
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = lw;
  c.stroke();
}

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = fill;
  c.fill();
}

/** Heart path centred on (x, y) of half-width r. */
function heart(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  c.moveTo(x, y + r * 0.9);
  c.bezierCurveTo(x - r * 1.3, y, x - r * 0.9, y - r * 1.1, x, y - r * 0.4);
  c.bezierCurveTo(x + r * 0.9, y - r * 1.1, x + r * 1.3, y, x, y + r * 0.9);
  c.closePath();
}

/** An eighth note (head bottom-left, stem, flag). */
function note(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(-0.35);
  c.beginPath();
  c.ellipse(0, 0, r, r * 0.72, 0, 0, TAU);
  inked(c, fill, r * 0.3);
  c.restore();
  c.lineCap = 'round';
  c.strokeStyle = INK;
  c.lineWidth = r * 0.42;
  c.beginPath();
  c.moveTo(x + r * 0.85, y - r * 0.2);
  c.lineTo(x + r * 0.85, y - r * 3.2);
  c.quadraticCurveTo(x + r * 2.2, y - r * 2.6, x + r * 1.9, y - r * 1.4);
  c.stroke();
}

/**
 * Comic speech balloon (canvas fills the card): rounded body with a tail toward `tail`, text in the middle.
 * `jag` > 0 makes it a spiky shout balloon instead.
 */
function balloon(
  str: string,
  o: { fill?: string; ink?: string; color?: string; tail?: 'left' | 'right' | 'down'; jag?: number; font?: string; size?: number; italic?: boolean; extra?: (c: CanvasRenderingContext2D, w: number, h: number) => void },
): Draw {
  return (c, w, h) => {
    const fill = o.fill ?? PAPER;
    const ink = o.ink ?? INK;
    const bx = w * 0.06;
    const by = h * 0.08;
    const bw = w * 0.88;
    const bh = h * 0.66;
    if (o.jag) {
      const pts: [number, number][] = [];
      const n = 22;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const r = i % 2 ? 1 : 1 + o.jag;
        pts.push([w / 2 + Math.cos(a) * bw * 0.44 * r, h * 0.44 + Math.sin(a) * bh * 0.46 * r]);
      }
      poly(c, pts, { fill, stroke: ink, lineWidth: w * 0.018 });
    } else {
      rrect(c, bx, by, bw, bh, bh * 0.42);
      c.fillStyle = fill;
      c.fill();
      // tail
      const tx = o.tail === 'right' ? w * 0.72 : o.tail === 'down' ? w * 0.5 : w * 0.28;
      const ex = o.tail === 'right' ? w * 0.86 : o.tail === 'down' ? w * 0.5 : w * 0.14;
      c.beginPath();
      c.moveTo(tx - w * 0.06, by + bh - 2);
      c.lineTo(ex, h * 0.97);
      c.lineTo(tx + w * 0.06, by + bh - 2);
      c.closePath();
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = w * 0.016;
      rrect(c, bx, by, bw, bh, bh * 0.42);
      c.stroke();
      c.fillStyle = fill;
      c.fillRect(tx - w * 0.05, by + bh - w * 0.016, w * 0.1, w * 0.03);
      c.beginPath();
      c.moveTo(tx - w * 0.06, by + bh);
      c.lineTo(ex, h * 0.97);
      c.lineTo(tx + w * 0.06, by + bh);
      c.stroke();
    }
    text(c, str, { x: w / 2, y: h * 0.42, size: o.size ?? h * 0.3, font: o.font ?? 'display', weight: 700, fill: o.color ?? ink, italic: o.italic, maxWidth: bw * 0.86 });
    o.extra?.(c, w, h);
  };
}

/** A balloon that pops in at `at` (billboard), holds, and fades. */
function say(s: Sig, draw: Draw, o: { t: number; at: THREE.Vector3; w?: number; aspect?: number; hold?: number }) {
  return emblem(s, draw, { t: o.t, at: o.at, w: o.w ?? 0.9, aspect: o.aspect ?? 0.55, px: 512, blend: 'alpha', hold: o.hold ?? 0.5, pop: 0.16, ease: 'back.out(2.6)', renderOrder: 34 });
}

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Misa Amane — her Shinigami Eyes flare red beside the slab (she can read your name and lifespan at a glance),
  // then the gothic love-note: KIRA ♥.
  'misa-amane': (s) => {
    const eyes = emblem(
      s,
      (c, w, h) => {
        for (const cx of [0.27, 0.73]) {
          c.beginPath();
          c.moveTo(w * (cx - 0.22), h * 0.5);
          c.quadraticCurveTo(w * cx, h * 0.04, w * (cx + 0.22), h * 0.5);
          c.quadraticCurveTo(w * cx, h * 0.96, w * (cx - 0.22), h * 0.5);
          c.closePath();
          inked(c, PAPER, w * 0.02);
          glow(c, '#FF1A2A', 16, () => {
            radial(c, w * cx, h * 0.5, h * 0.28, [
              [0, '#FFB0B0'],
              [0.45, '#FF1A2A'],
              [1, '#6A0008'],
            ]);
          });
          dot(c, w * cx, h * 0.5, h * 0.07, INK);
          dot(c, w * (cx - 0.03), h * 0.42, h * 0.035, '#FFFFFF');
        }
      },
      { t: 0, at: s.p(-1.08, 0.45, 0.15), w: 1.0, aspect: 0.38, px: 256, blend: 'alpha', hold: 0.55, pop: 0.12 },
    );
    s.tl.to(eyes.obj.scale, { y: 0.08, duration: 0.05, yoyo: true, repeat: 1, ease: 'power2.in' }, 0.3);
    s.at(0.02, () => {
      s.fx.light(s.p(-1.0, 0.45, 0.4), { color: '#FF1A2A', intensity: 8, duration: 0.5, distance: 3 });
      motes(s, s.p(-1.0, 0.45, 0.15), { color: ['#FF3A4A', '#FFB0B0'], count: 12, spread: [0.35, 0.12, 0.05] });
    });
    // "KIRA ♥" in a gothic balloon
    say(
      s,
      balloon('KIRA', {
        fill: '#141016',
        ink: '#F48FB1',
        color: '#FFD6E6',
        tail: 'down',
        size: 120,
        extra: (c, w, h) => {
          heart(c, w * 0.82, h * 0.26, w * 0.055);
          c.fillStyle = '#FF4F8A';
          c.fill();
        },
      }),
      { t: 0.2, at: s.p(-0.95, 1.02, 0.2), w: 0.75 },
    );
    sfx(s, 0, 'rarity_rare', 0.25, 1.6);
    sfx(s, 0.2, 'synergy_link', 0.25, 1.5);
  },

  // Miyuki Shirogane — the student council president vs. volleyball: a perfect set floats in, he swings with total
  // conviction... whiff. Bonk, bounce, roll away. Sweat drop.
  'miyuki-shirogane': (s) => {
    const ballTex = canvasTex(s, (c, w, h) => {
      c.fillStyle = '#F4F1E8';
      c.fillRect(0, 0, w, h);
      c.lineWidth = h * 0.02;
      c.strokeStyle = INK;
      for (let k = 0; k < 3; k++) {
        c.fillStyle = k === 1 ? '#2F56B8' : '#F2C72E';
        c.beginPath();
        for (let i = 0; i <= 32; i++) {
          const x = (i / 32) * w;
          const y = h * (0.18 + k * 0.28) + Math.sin((i / 32) * TAU * 2) * h * 0.05;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        for (let i = 32; i >= 0; i--) {
          const x = (i / 32) * w;
          c.lineTo(x, h * (0.28 + k * 0.28) + Math.sin((i / 32) * TAU * 2) * h * 0.05);
        }
        c.closePath();
        c.fill();
        c.stroke();
      }
    }, 256, 0.5);
    const ball = prop(s, new THREE.SphereGeometry(0.15, 20, 14), spriteMat(s, ballTex, { blend: 'alpha' }));
    ball.renderOrder = 31;
    const setP = s.p(-0.9, 0.42, 0.3);
    fly(s, ball, { from: s.p(-1.7, 1.4, 0.3), to: setP, t: 0, dur: 0.24, arc: 0.12, ease: 'power1.out', spin: [4, 6, 0] });
    // the swing: full conviction, zero contact
    s.at(0.24, () => {
      s.fx.slash(s.p(-0.72, 0.62, 0.35), { color: '#FFFFFF', angle: -0.9, length: 0.8, width: 0.05, duration: 0.14, intensity: 3 });
      streaks(s, s.p(-0.7, 0.6, 0.35), s.p(-0.45, 0.25, 0.35).sub(s.p(-0.7, 0.6, 0.35)).normalize(), { color: [PAPER, '#FFFFFF'], count: 8, spread: [0.12, 0.12, 0.05] });
    });
    const bonk = floorPt(s, -0.8, 0.35, 0.15);
    fly(s, ball, { from: setP, to: bonk, t: 0.3, dur: 0.14, ease: 'power2.in', spin: [0, 0, 8] });
    s.at(0.44, () => {
      burst(s, { count: 6, at: bonk, spread: 0.02, velocity: { dir: [0, 1, 0], cone: 1, speed: [1, 2] }, life: [0.2, 0.35], size: [0.03, 0.05], color: [PAPER, '#F2C72E'], gravity: 4, drag: 1, shape: 'star', intensity: [1.6, 2.2] });
    });
    fly(s, ball, { from: bonk, to: floorPt(s, -1.5, 0.75, 0.15), t: 0.44, dur: 0.3, arc: 0.12, ease: 'power1.out', spin: [0, 0, 14] });
    s.drop(ball, 0.74, 0.12);
    // sweat drop and "..."
    say(
      s,
      (c, w, h) => {
        c.beginPath();
        c.moveTo(w * 0.22, h * 0.12);
        c.quadraticCurveTo(w * 0.36, h * 0.6, w * 0.22, h * 0.82);
        c.quadraticCurveTo(w * 0.08, h * 0.6, w * 0.22, h * 0.12);
        inked(c, '#9FD3FF', w * 0.025);
        for (let i = 0; i < 3; i++) dot(c, w * (0.5 + i * 0.16), h * 0.62, w * 0.04, INK);
      },
      { t: 0.46, at: s.p(-0.62, 0.95, 0.25), w: 0.55, aspect: 0.6, hold: 0.42 },
    );
    // A double swish straddles the missed swing. Keep the two onsets
    // separated even when both pass through the same video frame.
    s.at(0.216, () => {
      s.fx.sfx('card_whoosh', { volume: 0.32, rate: 1.35 });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.4, delay: 1 / 30 });
    });
    sfx(s, 0.44, 'card_place', 0.3, 1.7);
  },

  // Chika Fujiwara — the Chika Dance: music notes hop around the slab on the beat, her big black bow bouncing along.
  'chika-fujiwara': (s) => {
    const P = '#F48FB1';
    const fr = frame(s);
    const spots: readonly Pt[] = [
      [-0.85, 0.15],
      [-0.7, -0.6],
      [0.82, -0.5],
      [-0.95, 0.75],
      [0.9, 0.75],
    ];
    spots.forEach(([x, y], i) => {
      const beat = i * 0.12;
      const tex = canvasTex(s, (c, w) => note(c, w * 0.3, w * 0.75, w * 0.14, i % 2 ? P : '#FFFFFF'), 128);
      const n = flat(s, fr, spriteMat(s, tex, { blend: 'alpha' }), 0.52, 0.52, x, y, 0.15);
      n.scale.setScalar(0.001);
      s.tl.to(n.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(3)' }, beat);
      s.tl.to(n.position, { y: y + 0.12, duration: 0.06, yoyo: true, repeat: 5, ease: 'power1.out' }, beat + 0.1);
      s.tl.to(n.rotation, { z: (i % 2 ? 1 : -1) * 0.3, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, beat);
    });
    // the bow
    const bow = card(
      s,
      fr,
      (c, w, h) => {
        for (const sd of [-1, 1]) {
          c.beginPath();
          c.moveTo(w / 2, h / 2);
          c.bezierCurveTo(w * (0.5 + sd * 0.15), h * 0.05, w * (0.5 + sd * 0.48), h * 0.05, w * (0.5 + sd * 0.44), h * 0.5);
          c.bezierCurveTo(w * (0.5 + sd * 0.48), h * 0.95, w * (0.5 + sd * 0.15), h * 0.95, w / 2, h / 2);
          inked(c, '#1A1A1A', w * 0.03);
          c.strokeStyle = 'rgba(255,255,255,0.35)';
          c.lineWidth = w * 0.015;
          c.beginPath();
          c.moveTo(w * (0.5 + sd * 0.12), h * 0.32);
          c.quadraticCurveTo(w * (0.5 + sd * 0.3), h * 0.22, w * (0.5 + sd * 0.38), h * 0.4);
          c.stroke();
        }
        rrect(c, w * 0.43, h * 0.36, w * 0.14, h * 0.28, w * 0.03);
        inked(c, '#2A2A2A', w * 0.025);
      },
      0.5,
      0.55,
      -0.72,
      1.0,
      0.1,
    );
    popIn(s, bow.mesh, 0, 0.16);
    for (let b = 0; b < 4; b++) boing(s, bow.mesh, 0.12 + b * 0.12, 1, 1.18, 0.12);
    s.at(0.06, () => flakes(s, s.p(0, -0.85, 0.3), { shape: 'star', color: [P, '#FFFFFF'], count: 12, spread: [0.8, 0.05, 0.2], speed: [0.6, 1.4], gravity: 1, blend: 'add' }));
    s.drop(fr, 0.8, 0.15);
    sfx(s, 0, 'ui_click', 0.3, 1.6);
    sfx(s, 0.24, 'ui_click', 0.3, 1.9);
  },

  // Mayuri Shiina — "Tutturu~♪": the sing-song greeting pops up in a balloon while her Metal Upa keychain hops
  // across the pedestal.
  'mayuri-shiina': (s) => {
    const B = '#6FB7D8';
    say(
      s,
      balloon('TUTTURU~', {
        fill: '#BBDEF1',
        color: '#123F62',
        tail: 'down',
        size: 108,
        italic: true,
        extra: (c, w, h) => note(c, w * 0.83, h * 0.5, w * 0.03, '#FFE16A'),
      }),
      { t: 0, at: s.fx.camera.aspect < 0.76 ? s.p(-0.41, 1.24, 0.2) : s.p(-1.07, 0.98, 0.2), w: 1.19, hold: 0.55 },
    );
    // Metal Upa: a silver ball with cat ears
    const st = stand(s, -0.78, 0.45);
    const upa = group(s, st, 0, 0.19, 0);
    const silver = solidMat(s, '#C9CED6', { metal: 0.95, rough: 0.2, emissive: '#3A4048', emissiveIntensity: 0.5 });
    part(s, upa, new THREE.SphereGeometry(0.1, 20, 14), silver);
    for (const sd of [-1, 1]) {
      const ear = part(s, upa, new THREE.ConeGeometry(0.035, 0.07, 8), silver, sd * 0.055, 0.09, 0);
      ear.rotation.z = -sd * 0.4;
    }
    const face = card(
      s,
      upa,
      (c, w, h) => {
        dot(c, w * 0.32, h * 0.45, w * 0.08, INK);
        dot(c, w * 0.68, h * 0.45, w * 0.08, INK);
        c.strokeStyle = INK;
        c.lineWidth = w * 0.04;
        c.beginPath();
        c.moveTo(w * 0.4, h * 0.7);
        c.quadraticCurveTo(w * 0.5, h * 0.78, w * 0.6, h * 0.7);
        c.stroke();
      },
      0.12,
      1,
      0,
      0.0,
      0.1,
    );
    face.mesh.renderOrder = 31;
    upa.scale.setScalar(0.001);
    s.tl.to(upa.scale, { x: 1.9, y: 1.9, z: 1.9, duration: 0.16, ease: 'back.out(2.5)' }, 0.1);
    for (let i = 0; i < 2; i++) {
      const t = 0.28 + i * 0.2;
      s.tl.to(upa.position, { y: 0.42, duration: 0.09, ease: 'power2.out' }, t);
      s.tl.to(upa.position, { y: 0.19, duration: 0.09, ease: 'power2.in' }, t + 0.09);
      s.tl.to(st.position, { x: `+=${s.right.x * 0.12}`, z: `+=${s.right.z * 0.12}`, duration: 0.18, ease: 'none' }, t);
    }
    s.at(0.66, () => glint(s, floorPt(s, -0.5, 0.45, 0.2), { color: '#FFFFFF', size: 0.3 }));
    s.drop(st, 0.86, 0.15);
    s.at(0.02, () => motes(s, s.p(-1.13, 0.56, 0.15), { color: [B, '#FFF3D1'], count: 7, spread: 0.23, shape: 'star' }));
    sfx(s, 0, 'synergy_link', 0.3, 1.6);
    sfx(s, 0.28, 'card_place', 0.25, 1.8);
  },

  // Team Rocket — Jessie & James make their entrance in a flurry of rose petals behind the big red R... and, as
  // always, blast off again: a twinkle in the sky. Ding!
  'team-rocket': (s) => {
    const R = '#D81B60';
    s.at(0, () => flakes(s, s.p(-0.9, 0.3, 0.1), { shape: 'feather', color: ['#E0204A', '#B0103A', '#FF6A8A'], count: 22, spread: 0.3, size: [0.04, 0.07], speed: [0.8, 2], dir: [0, 1, 0], cone: 1.4, gravity: 1 }));
    emblem(
      s,
      (c, w) => {
        const m = w / 2;
        c.beginPath();
        c.arc(m, m, m * 0.88, 0, TAU);
        inked(c, PAPER, w * 0.04);
        text(c, 'R', { x: m, y: m * 1.04, size: w * 0.78, font: 'serif', weight: 900, fill: '#E01E2E', stroke: INK, lineWidth: w * 0.025 });
      },
      { t: 0.02, at: s.p(-0.98, 0.42, 0.12), w: 0.62, px: 256, blend: 'alpha', hold: 0.5, pop: 0.18 },
    );
    s.at(0.02, () => s.fx.light(s.p(-0.95, 0.42, -0.5), { color: R, intensity: 3, duration: 0.36, distance: 2 }));
    // blasting off again
    const tw = sprite(s, {
      draw: (c, w) => {
        glow(c, '#FFFFFF', 12, () => poly(c, starPts(w / 2, w / 2, w * 0.46, w * 0.12, 4, 0), { fill: '#FFFFFF' }));
      },
      w: 0.3,
      at: s.p(0.6, 0.6, 0.2),
      blend: 'add',
      color: '#FFF4C0',
      opacity: 0,
    });
    s.tl.set(tw.mat, { opacity: 1 }, 0.38);
    s.tl.to(tw.obj.position, { x: s.p(1.6, 1.7, -1.2).x, y: s.p(1.6, 1.7, -1.2).y, z: s.p(1.6, 1.7, -1.2).z, duration: 0.28, ease: 'power2.out' }, 0.38);
    s.tl.fromTo(tw.obj.scale, { x: 1, y: 1, z: 1 }, { x: 0.35, y: 0.35, z: 0.35, duration: 0.28, ease: 'power2.out', immediateRender: false }, 0.38);
    s.tl.to(tw.mesh.rotation, { z: TAU, duration: 0.5, ease: 'none' }, 0.38);
    s.at(0.66, () => glint(s, s.p(1.6, 1.7, -1.2), { color: '#FFFFFF', size: 0.5, life: 0.4 }));
    s.drop(tw.obj, 0.7, 0.15);
    sfx(s, 0.38, 'card_whoosh', 0.3, 1.2);
    sfx(s, 0.66, 'mythic_star', 0.3, 1.6);
  },

  // Miles Edgeworth — the prosecution's OBJECTION! balloon slams in beside the slab, trimmed in his burgundy.
  'miles-edgeworth': (s) => {
    say(
      s,
      (c, w, h) => {
        const pts: [number, number][] = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU;
          const r = i % 2 ? 0.8 : 1;
          pts.push([w / 2 + Math.cos(a) * w * 0.47 * r, h * 0.5 + Math.sin(a) * h * 0.47 * r]);
        }
        poly(c, pts, { fill: '#8E1B3F' });
        const inner = pts.map(([x, y]) => [w / 2 + (x - w / 2) * 0.9, h * 0.5 + (y - h * 0.5) * 0.86] as [number, number]);
        poly(c, inner, { fill: '#F1D9AF', stroke: INK, lineWidth: w * 0.018 });
        text(c, 'OBJECTION!', { x: w / 2, y: h * 0.52, size: h * 0.38, font: 'display', weight: 900, fill: '#D92429', stroke: '#151434', lineWidth: h * 0.05, skew: -0.12, maxWidth: w * 0.84 });
      },
      { t: 0, at: s.fx.camera.aspect < 0.76 ? s.p(-0.34, 1.28, 0.23) : s.p(-1.29, 0.74, 0.23), w: 1.64, aspect: 0.49, hold: 0.55 },
    );
    s.at(0.04, () => {
      s.fx.shake(0.16);
      s.fx.hitStop(0.04);
      streaks(s, s.p(-0.95, 0.55, 0.2), [0, 1, 0], { color: [PAPER, '#FFFFFF'], count: 10, spread: [0.5, 0.25, 0.05], speed: [3, 6] });
      s.fx.light(s.p(-0.9, 0.25, -0.4), { color: '#FF718D', intensity: 2.4, duration: 0.23, distance: 2 });
    });
    sfx(s, 0, 'clash_hit', 0.35, 1.3);
  },

  // Isabelle — ding-dong! The town hall bell rings out beside the slab and her note pad pops up with today's notices.
  isabelle: (s) => {
    const Y = '#F5CF52';
    const fr = frame(s);
    const bell = group(s, fr, -0.95, 0.72, 0.1);
    const brass = solidMat(s, '#E8BC48', { metal: 0.7, rough: 0.3, emissive: '#7A5410', emissiveIntensity: 0.7 });
    const cup = new THREE.CylinderGeometry(0.06, 0.15, 0.2, 24, 1, true);
    part(s, bell, cup, brass, 0, -0.14, 0);
    part(s, bell, new THREE.SphereGeometry(0.06, 16, 8, 0, TAU, 0, Math.PI / 2), brass, 0, -0.04, 0);
    part(s, bell, new THREE.CylinderGeometry(0.018, 0.022, 0.14, 10), solidMat(s, '#6B3E1E', { metal: 0.1, rough: 0.6 }), 0, 0.06, 0);
    part(s, bell, new THREE.SphereGeometry(0.03, 10, 8), brass, 0, -0.25, 0);
    popIn(s, bell, 0, 0.14, 1.9);
    s.tl.fromTo(bell.rotation, { z: -0.55 }, { z: 0.55, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut', immediateRender: false }, 0.08);
    for (let i = 0; i < 2; i++) {
      s.at(0.1 + i * 0.24, () => {
        s.fx.shockwave(s.p(-0.95, 0.4, 0.15), { color: '#FFE9A0', radius: 0.4, duration: 0.3, facing: 'camera', intensity: 2, thickness: 0.08 });
        motes(s, s.p(-0.95, 0.4, 0.15), { color: [Y, '#FFFFFF'], count: 8, spread: 0.15, shape: 'star' });
      });
    }
    s.drop(bell, 0.62, 0.15);
    // the note pad
    const pad = card(
      s,
      fr,
      (c, w, h) => {
        rrect(c, w * 0.06, h * 0.08, w * 0.88, h * 0.88, w * 0.05);
        inked(c, '#FFFDF2', w * 0.03);
        c.fillStyle = '#3F8F4E';
        c.fillRect(w * 0.08, h * 0.1, w * 0.84, h * 0.16);
        for (let i = 0; i < 5; i++) dot(c, w * (0.2 + i * 0.15), h * 0.08, w * 0.03, '#8A8D91');
        text(c, 'AVVISI', { x: w / 2, y: h * 0.18, size: h * 0.1, font: 'display', fill: '#FFFFFF' });
        c.strokeStyle = 'rgba(63,143,78,0.35)';
        c.lineWidth = w * 0.01;
        for (let i = 0; i < 5; i++) {
          c.beginPath();
          c.moveTo(w * 0.14, h * (0.4 + i * 0.11));
          c.lineTo(w * 0.86, h * (0.4 + i * 0.11));
          c.stroke();
        }
        c.strokeStyle = INK;
        c.lineWidth = w * 0.018;
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(w * 0.16, h * (0.37 + i * 0.11));
          for (let k = 1; k <= 8; k++) c.lineTo(w * (0.16 + k * (0.5 + (i % 2) * 0.12) * 0.125), h * (0.37 + i * 0.11) + (k % 2 ? -h * 0.015 : h * 0.01));
          c.stroke();
        }
        c.beginPath();
        c.moveTo(w * 0.72, h * 0.8);
        c.lineTo(w * 0.78, h * 0.86);
        c.lineTo(w * 0.88, h * 0.72);
        c.lineWidth = w * 0.03;
        c.strokeStyle = '#D84A3A';
        c.stroke();
      },
      0.55,
      1.2,
      0.92,
      -0.5,
      0.15,
    );
    popIn(s, pad.mesh, 0.36, 0.16);
    s.tl.fromTo(pad.mesh.rotation, { z: 0.3 }, { z: -0.08, duration: 0.3, ease: 'back.out(2)', immediateRender: false }, 0.36);
    s.drop(fr, 0.92, 0.16);
    sfx(s, 0.1, 'rarity_rare', 0.3, 1.8);
    sfx(s, 0.36, 'card_inspect_flip', 0.3, 1.2);
  },

  // King Dice — "Dice, darling!": two dice clatter across the pedestal and come up snake eyes for you... then the house
  // fans out its deck: the card soldiers, at your service.
  'king-dice': (s) => {
    // Raised enamel pips on rounded dice. Opposite faces add up to seven.
    const ivory = '#F3EBD6';
    const spots = [
      [[0, 0]],
      [[-1, 1], [1, -1]],
      [[-1, 1], [0, 0], [1, -1]],
      [[-1, 1], [1, 1], [-1, -1], [1, -1]],
      [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]],
      [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]],
    ] as const;
    const lands = [floorPt(s, -0.886, 0.396, 0.147), floorPt(s, -0.426, 0.665, 0.147)];
    const block = s.fx.track(new RoundedBoxGeometry(0.292, 0.292, 0.292, 3, 0.046));
    lands.forEach((land, i) => {
      const d = s.fx.add(new THREE.Group());
      const m = parts(s, d);
      m.part(block, ivory, [0, 0, 0]);
      const normals = [[0, 0, 1], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as const;
      for (const [k, pattern] of spots.entries()) {
        const panel = new THREE.Group();
        d.add(panel);
        panel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normals[k]!));
        for (const [x, y] of pattern) {
          const r = k === 0 ? 0.053 : 0.025;
          m.rod(k === 0 ? '#C62828' : '#281D32', [x * 0.069, y * 0.074, 0.145], [x * 0.069, y * 0.074, 0.149], r, r, panel);
        }
      }
      const yaw = Math.atan2(s.toCam.x, s.toCam.z) + (i ? -0.198 : 0.242);
      d.rotation.set(0, yaw, 0, 'YXZ');
      const t = i * 0.06;
      // The short second arc ends on a level face. Roll is zero on both contacts.
      const from = s.p(s.fit(-1.811, -1.017), 0.919 + i * 0.249, 0.248);
      const touch = land.clone().addScaledVector(s.right, -0.146).addScaledVector(s.toCam, -0.087);
      const clock = { u: 0 };
      d.position.copy(from);
      d.visible = false;
      s.at(t, () => { d.visible = true; });
      s.tl.to(clock, { u: 1, duration: 0.26, ease: 'none', onUpdate() {
        const t = clock.u;
        d.position.copy(from).lerp(touch, t);
        d.position.y += t * (1 - t) * 2.163;
        d.rotation.set((1 - t) * TAU * (i ? 1.75 : 1.25), yaw + (1 - t) * 2.086, (t - 1) * TAU, 'YXZ');
      } }, t);
      s.tl.to(clock, { u: 2, duration: 0.14, ease: 'none', onUpdate() {
        const t = clock.u - 1;
        d.position.copy(touch).lerp(land, t);
        d.position.y += t * (1 - t) * (i ? 0.484 : 0.616);
        d.rotation.z = Math.sin(t * Math.PI) * (i ? -0.473 : 0.534);
      } }, t + 0.26);
      s.at(t + 0.26, () => smoke(s, touch.clone().setY(land.y - 0.109), { count: 2, size: [0.06, 0.1], rise: [0.05, 0.2] }));
      s.at(t + 0.419, () => glint(s, land.clone().addScaledVector(s.toCam, 0.151), { color: '#FFF1B9', size: 0.189 }));
      s.drop(d, 0.887, 0.151);
    });
    const fr = frame(s);
    const cx = s.fit(1.151, 0.89);
    const deck = new THREE.Group();
    deck.position.set(cx, 0.097, 0.105);
    fr.add(deck);
    const sleeve = parts(s, deck);
    const dealer = hand(s, deck, '#FFFAE3');
    dealer.root.position.set(0.041, -0.088, -0.021);
    dealer.root.rotation.set(0.532, -0.32, 0.114);
    dealer.root.scale.setScalar(1.223);
    dealer.pose([0.561, 0.607, 0.644, 0.711], 0.096, 0.741);
    sleeve.rod('#5E2B7E', [0.05, -0.665, 0.068], [0.044, -0.269, -0.037], 0.216, 0.131);
    sleeve.rod('#3C235A', [0.056, -0.669, 0.069], [0.048, -0.615, 0.055], 0.223, 0.209);
    sleeve.rod('#FFFAE3', [0.041, -0.379, -0.015], [0.047, -0.246, -0.058], 0.198, 0.156);
    sleeve.ball('*#D6A53B', [0.032, -0.315, 0.136], [0.035, 0.035, 0.029]);
    const fan = new THREE.Group();
    deck.add(fan);
    fan.position.set(0, 0.019, 0.157);
    deck.rotation.z = -1.243;
    s.tl.to(deck.rotation, { z: 0.068, duration: 0.174, ease: 'back.out(1.388)' }, 0.291);
    popIn(s, deck, 0.276, 0.169, s.fit(1.188, 0.817), 'power2.out');
    for (let i = 0; i < 5; i++) {
      const red = i % 2 === 1;
      const c0 = card(
        s,
        fan,
        (c, w, h) => {
          rrect(c, 4, 4, w - 8, h - 8, w * 0.1);
          inked(c, '#F8F2E2', w * 0.05);
          text(c, ['A', 'K', 'Q', 'J', '10'][i]!, { x: w * 0.22, y: h * 0.14, size: w * 0.22, font: 'serif', fill: red ? '#C62828' : INK });
          if (red) {
            heart(c, w / 2, h * 0.52, w * 0.2);
            c.fillStyle = '#C62828';
            c.fill();
          } else {
            poly(c, [[w / 2, h * 0.3], [w * 0.7, h * 0.52], [w / 2, h * 0.74], [w * 0.3, h * 0.52]], { fill: INK });
          }
        },
        0.321,
        1.4,
        0,
        0.303,
        0.001 + i * 0.004,
        128,
      );
      c0.mesh.scale.setScalar(0.001);
      c0.mesh.renderOrder = 33 + i;
      c0.mesh.geometry.translate(0, 0.21, 0);
      const a = (i - 2) * 0.359;
      c0.mesh.position.y = -0.002;
      s.tl.to(c0.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(2)' }, 0.323 + i * 0.013);
      s.tl.to(c0.mesh.rotation, { z: -a, duration: 0.237, ease: 'back.out(1.59)' }, 0.401 + i * 0.018);
      s.tl.to(c0.mesh.position, { x: Math.sin(a) * 0.134, y: Math.cos(a) * 0.119, duration: 0.196, ease: 'back.out(1.602)' }, 0.414 + i * 0.018);
    }
    s.tl.to(fan.rotation, { z: -0.189, y: 0.174, duration: 0.168, ease: 'sine.inOut' }, 0.61);
    s.drop(fr, 0.824, 0.168);
    sfx(s, 0.26, 'card_place', 0.35, 1.4);
    sfx(s, 0.38, 'card_whoosh', 0.3, 1.6);
  },

  // Mugman — finger-gun Spread: five pale-blue rounds fan out from beside the slab with that rubber-hose recoil.
  mugman: (s) => {
    const B = '#2F6BD8';
    const muzzle = s.p(-0.72, -0.3, 0.3);
    s.at(0, () => {
      glint(s, muzzle, { color: '#FFFFFF', size: 0.35 });
      smoke(s, muzzle, { count: 3, color: [PAPER, '#D9D2C4'], size: [0.06, 0.1], rise: [0.1, 0.3] });
    });
    const pelletTex = canvasTex(s, (c, w, h) => {
      c.beginPath();
      c.ellipse(w * 0.55, h / 2, w * 0.38, h * 0.32, 0, 0, TAU);
      inked(c, '#9FD3FF', w * 0.06);
      dot(c, w * 0.66, h * 0.4, w * 0.08, '#FFFFFF');
    }, 64);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (i - 2) * 0.22;
      const g = s.fx.add(new THREE.Group());
      g.position.copy(muzzle);
      s.billboard(g);
      const m = part(s, g, new THREE.PlaneGeometry(0.3, 0.3), spriteMat(s, pelletTex, { blend: 'alpha' }));
      m.renderOrder = 31;
      m.rotation.z = a + Math.PI;
      const to = s.p(-0.72 + Math.cos(a) * 1.7, -0.3 + Math.sin(a) * 1.7, 0.3);
      const t = 0.02 + Math.abs(i - 2) * 0.015;
      s.tl.to(g.position, { x: to.x, y: to.y, z: to.z, duration: 0.3, ease: 'power1.in' }, t);
      s.at(t + 0.3, () => burst(s, { count: 4, at: to, spread: 0.02, velocity: { cone: Math.PI, speed: [0.6, 1.4] }, life: [0.15, 0.3], size: [0.03, 0.05], color: ['#9FD3FF', PAPER], drag: 2, shape: 'star', intensity: [1.6, 2.2] }));
      s.drop(g, t + 0.3, 0.04);
    }
    s.at(0.02, () => s.fx.light(muzzle, { color: B, intensity: 7, duration: 0.3, distance: 3 }));
    sfx(s, 0, 'ui_click', 0.35, 1.5);
    sfx(s, 0.06, 'card_whoosh', 0.25, 1.8);
  },

  // Carl Johnson — Grove Street's finest finishes the job: MISSION PASSED! RESPECT +
  'carl-johnson': (s) => {
    emblem(
      s,
      (c, w, h) => {
        text(c, 'MISSION PASSED!', { x: w / 2, y: h * 0.34, size: h * 0.36, font: 'display', weight: 800, fill: '#F2B42E', stroke: INK, lineWidth: h * 0.06, maxWidth: w * 0.96 });
        text(c, 'RESPECT +', { x: w / 2, y: h * 0.78, size: h * 0.24, font: 'display', weight: 700, fill: '#FFFFFF', stroke: INK, lineWidth: h * 0.045 });
      },
      { t: 0, at: s.p(-0.05, -0.98, 0.45), w: 1.6, aspect: 0.3, px: 512, blend: 'alpha', hold: 0.62, pop: 0.14, ease: 'power3.out' },
    );
    // the respect meter fills
    const fr = frame(s);
    const barBg = flat(s, fr, spriteMat(s, null, { blend: 'alpha', color: '#0E0F12', opacity: 0.85 }), 0.6, 0.05, 0.0, -1.24, 0.42);
    const bar = flat(s, fr, spriteMat(s, null, { blend: 'alpha', color: '#3BB54A' }), 0.58, 0.032, -0.29, -1.24, 0.43);
    bar.geometry.translate(0.29, 0, 0);
    bar.scale.set(0.001, 1, 1);
    barBg.scale.set(0.001, 1, 1);
    s.tl.to(barBg.scale, { x: 1, duration: 0.1, ease: 'power2.out' }, 0.12);
    s.tl.to(bar.scale, { x: 0.35, duration: 0.01 }, 0.18);
    s.tl.to(bar.scale, { x: 0.82, duration: 0.3, ease: 'power2.out' }, 0.22);
    s.at(0.5, () => sparks(s, s.p(0.18, -1.24, 0.45), { color: ['#7CFF8A', '#FFFFFF'], count: 8, speed: [0.8, 2] }));
    s.drop(fr, 0.8, 0.15);
    sfx(s, 0, 'round_win', 0.35, 1.05);
    sfx(s, 0.22, 'stat_bonus', 0.25, 1.2);
  },
};

export default SET;
