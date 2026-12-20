import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../types';
import { canvasTex, spriteMat, type Draw } from '../signatures/kit';
import type { Gobo, Setting } from './score';

type Canvas = CanvasRenderingContext2D;
type XY = readonly [number, number];
const TAU = Math.PI * 2;

// Shared 1024 × 512 drafting grid. A fixed sequence keeps distant details like windows
// in the same place on repeat, including in the frame-by-frame FX lab.
function noise(i: number) {
  const x = Math.sin(i * 42.374 + 19.979) * 31751.382;
  return x - Math.floor(x);
}
function path(c: Canvas, points: XY[], fill: string, line?: string, width = 1) {
  c.beginPath();
  points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  if (fill) { c.closePath(); c.fillStyle = fill; c.fill(); }
  if (line) { c.strokeStyle = line; c.lineWidth = width; c.stroke(); }
}
function oval(c: Canvas, x: number, y: number, rx: number, ry: number, color: string) {
  c.fillStyle = color;
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
}
function halo(c: Canvas, x: number, y: number, radius: number, tone: string, weight: number) {
  c.save();
  c.globalAlpha *= weight;
  c.translate(x, y);
  const color = c.createRadialGradient(0, 0, 0, 0, 0, radius);
  color.addColorStop(0, tone);
  color.addColorStop(0.31, tone + '88');
  color.addColorStop(1, tone + '00');
  c.fillStyle = color;
  c.fillRect(-radius, -radius, 2 * radius, 2 * radius);
  c.restore();
}

/** The same die cut can also make a physical comic panel. Print the two inks on
 * slightly different registers, with the half-tone opening up towards the face. */
function panel(c: Canvas, light: Gobo, accent: string) {
  const { x, y, shade, edge, tint } = light;
  const cut = new Path2D(shade);
  const paper = '#FFF1CE', black = '#120E22';
  const emboss = (color: string, width: number) => {
    c.strokeStyle = color; c.lineWidth = width; c.stroke(cut);
  };
  // Tapered quill marks extend the gesture into the empty parts of a wide shot.
  // The cut itself hides their roots, so no speed line can stray across the art.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const distal = (258 + noise(i * 7 + y) * 58) * sign;
      const tip = (133 + noise(51 + i + y) * 81) * sign;
      const tail = (i - 6) * 28 + (noise(i * 3 + x) - 0.5) * 29;
      const aim = y * 0.32;
      const h = aim + (tail - aim) * (tip - x * 0.32) / (distal - x * 0.32);
      const nib = 1.8 + 4.1 * noise(25 + i);
      const shoulder = 0.61 + 0.23 * noise(i + x);
      const u = tip + (distal - tip) * shoulder, v = h + (tail - h) * shoulder;
      path(c, [[distal, tail], [u, v - nib], [tip, h], [u, v + nib]],
        i % 4 === 1 ? accent : paper, black, 1.46);
    }
  }
  // Outer flecks of a misregistered print, beyond the paper cut.
  c.save();
  c.translate(5, -6);
  emboss(black, 16); emboss(accent, 11);
  c.restore();
  emboss(paper, 12); emboss(black, 7); emboss(accent, 3.1);
  c.fillStyle = tint; c.fill(cut, 'evenodd');
  c.save();
  c.clip(cut, 'evenodd');
  c.translate(x, y);
  for (let i = 0; i < 31; i++) {
    c.rotate(TAU / 31);
    path(c, [[11, 0], [471, -20], [471, 15]], i % 2 ? '#FFF3D95E' : '#1E073940');
  }
  c.restore();
  c.save(); c.clip(cut, 'evenodd');
  c.fillStyle = '#191024A7'; c.beginPath();
  for (let j = -18; j <= 18; j++) for (let i = -29; i <= 29; i++) {
    const u = i * 7.7 + (j % 2) * 3.85, v = j * 7.7;
    const radius = Math.min(3.1, 0.39 + 0.012 * Math.hypot(u - x * 0.45, v - y * 0.54));
    c.moveTo(u + radius, v); c.arc(u, v, radius, 0, TAU);
  }
  c.fill(); c.restore();
  if (edge) {
    const lines = new Path2D(edge);
    c.strokeStyle = black; c.lineWidth = 6; c.stroke(lines);
    c.strokeStyle = paper; c.lineWidth = 2.8; c.stroke(lines);
  }
}

/** On Rare cards the action catches the contours of the scenery in a second light.
 * The illuminated band passes from one side to the other, following the turn of
 * the card. Only the index range changes at runtime. No per-frame canvas uploads. */
function trace(ctx: EntranceContext, tl: gsap.core.Timeline, light: Gobo, beat: number, panel: THREE.Mesh) {
  const { shade, edge, tint, drift, x, y } = light;
  const map = canvasTex(ctx, (c, w, h) => {
    c.translate(w / 2, h / 2);
    c.scale(w / 640, -w / 640);
    c.lineJoin = 'round';
    const cut = new Path2D(shade);
    c.lineWidth = 6; c.strokeStyle = tint + '66'; c.stroke(cut);
    c.lineWidth = 1.8; c.strokeStyle = tint; c.stroke(cut);
    c.strokeStyle = '#FFEAD0C9'; c.lineWidth = 2.3; c.stroke(new Path2D(edge));
    c.globalCompositeOperation = 'destination-in';
    const falloff = c.createRadialGradient(x, y, 4, x, y, 343);
    falloff.addColorStop(0, '#FFF');
    falloff.addColorStop(0.52, '#FFFB');
    falloff.addColorStop(1, '#FFF0');
    c.fillStyle = falloff;
    c.fillRect(-321, -193, 642, 386);
  }, 720, 0.6);
  const mat = spriteMat(ctx, map, { opacity: 0 });
  mat.forceSinglePass = true;
  const steps = 96;
  const geo = new THREE.PlaneGeometry(6.4, 3.84, steps, 1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = 0.014;
  mesh.renderOrder = 5;
  panel.add(mesh);
  const state = { head: 0, tail: 0 };
  const update = () => {
    const left = Math.floor(state.tail * steps), right = Math.ceil(state.head * steps);
    geo.setDrawRange(6 * (drift < 0 ? steps - right : left), 6 * (right - left));
  };
  const at = Math.max(0, beat / 100 - 0.34);
  tl.to(state, { head: 1, duration: 0.54, ease: 'sine.inOut', onUpdate: update }, at);
  tl.to(state, { tail: 1, duration: 0.54, ease: 'sine.inOut', onUpdate: update }, at + 0.3);
  tl.to(mat, { opacity: 0.79, duration: 0.19, ease: 'sine.in' }, at);
  tl.to(mat, { opacity: 0, duration: 0.28, ease: 'sine.in' }, at + 0.52);
  tl.set(mesh, { visible: false }, at + 0.84);
}

/** A pool of coloured light cast through a cut mask. It stays behind the glass
 * as the camera moves. Keep both edges soft enough to dissolve into the vault. */
export function project(ctx: EntranceContext, tl: gsap.core.Timeline, light: Gobo, beat: number) {
  const { x, y, tint, shade, edge } = light;
  const rare = ctx.rarity === 'rare';
  const comic = ctx.character.vfx.archetype === 'halftone';
  const low = ctx.vfx.rm.quality === 'low';
  const map = canvasTex(ctx, (c, w, h) => {
    c.translate(w / 2, h / 2);
    c.scale(w / 640, -w / 640);
    if (comic) {
      panel(c, light, ctx.colors.secondaryHex);
      return;
    }
    const fill = c.createRadialGradient(x, y, 0, x, y, 261);
    fill.addColorStop(0, tint);
    fill.addColorStop(0.39, tint + 'B9');
    fill.addColorStop(0.94, '#070816');
    c.fillStyle = '#090A16'; c.fillRect(-321, -193, 642, 386);
    c.fillStyle = fill; c.fillRect(-321, -193, 642, 386);
    halo(c, x, y, 79, '#FFF5DD', 0.39);
    halo(c, -x * 0.94, -y * 0.57, 134, tint, 0.52);
    if (shade) {
      const cut = new Path2D(shade);
      c.fillStyle = '#040615C2';
      c.fill(cut, 'evenodd');
      c.strokeStyle = tint + '72';
      c.lineWidth = 0.94; c.stroke(cut);
    }
    if (edge) {
      const strokes = new Path2D(edge);
      c.lineWidth = 6;
      c.strokeStyle = tint + '3A'; c.stroke(strokes);
      c.lineWidth = rare ? 1.56 : 1.23;
      c.strokeStyle = '#FFFAE3AE'; c.stroke(strokes);
    }
    c.globalCompositeOperation = 'destination-in';
    c.scale(1.75, 1);
    const vignette = c.createRadialGradient(0, 0, 0, 0, 0, 182);
    vignette.addColorStop(0.26, '#000');
    vignette.addColorStop(0.57, '#000D');
    vignette.addColorStop(0.86, '#0003');
    vignette.addColorStop(1, '#0000');
    c.fillStyle = vignette; c.fillRect(-193, -193, 386, 386);
  }, low ? 480 : 800, 0.6);
  const mat = spriteMat(ctx, map, { blend: 'alpha', opacity: 0 });
  mat.forceSinglePass = true;
  const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.84), mat));
  mesh.renderOrder = 4;
  if (rare && !comic && !low && !ctx.sm.rig.calm) trace(ctx, tl, light, beat, mesh);
  const duration = beat / 100 + (rare ? 0.73 : 0.56);
  const dx = light.drift * (ctx.sm.rig.calm ? 0.0014 : 0.01);
  const home = ctx.rest.position;
  mesh.position.set(home.x - dx * 0.76, home.y + 0.06, home.z - 1.11);
  tl.to(mesh.position, { x: home.x + dx * 0.24, duration, ease: 'sine.out' }, 0);
  if (comic) {
    const pop = Math.max(0, beat / 100 - 0.19);
    mesh.scale.setScalar(ctx.sm.rig.calm ? 0.95 : 0.24);
    mesh.rotation.z = dx * 0.47;
    tl.to(mat, { opacity: 1, duration: 0.086 }, pop);
    tl.to(mesh.scale, { x: 1, y: 1, duration: 0.21, ease: 'back.out(1.9)' }, pop);
    tl.to(mesh.rotation, { z: -dx * 0.08, duration: 0.33, ease: 'power2.out' }, pop);
    tl.to(mesh.scale, { x: 0.83, y: 0.83, duration: 0.24, ease: 'power2.in' }, duration - 0.29);
  } else {
    tl.to(mat, { opacity: rare ? 0.88 : 0.73, duration: Math.min(0.22, beat / 165), ease: 'sine.out' }, 0);
  }
  const fade = comic ? 0.24 : 0.38;
  tl.to(mat, { opacity: 0, duration: fade, ease: 'sine.inOut' }, duration - fade);
  tl.set(mesh, { visible: false }, duration);
}

function sky(c: Canvas, s: Setting) {
  const { dusk, glow } = s;
  const x = 512 + s.x, y = 256 - s.y;
  const ramp = c.createLinearGradient(0, 0, 0, 475);
  ramp.addColorStop(0, '#060715');
  ramp.addColorStop(0.37, dusk);
  ramp.addColorStop(0.73, glow);
  ramp.addColorStop(1, dusk);
  c.fillStyle = ramp; c.fillRect(0, 0, 1024, 512);
  if (['code', 'ink', 'stars', 'rift'].includes(s.sky)) {
    c.fillStyle = dusk + 'EC'; c.fillRect(0, 0, 1024, 512);
  }
  halo(c, x, y, 309, glow, 0.64);
  switch (s.sky) {
    case 'moon':
    case 'sun':
    case 'binary':
    case 'eclipse': {
      const r = s.sky === 'sun' ? 84 : s.sky === 'moon' ? 57 : s.sky === 'binary' ? 47 : 88;
      if (s.sky === 'binary') {
        halo(c, x - 91, y - 59, 87, '#FF9445', 0.9);
        oval(c, x - 91, y - 59, 27, 27, '#FFD195');
      }
      halo(c, x, y, r * 2, '#FFF3D2', 0.47);
      oval(c, x, y, r, r, '#FFFBE8');
      if (s.sky === 'eclipse') {
        oval(c, x - 2, y + 1, r - 4, r - 4, '#0B0817');
        halo(c, x + r - 6, y - 25, 45, glow, 0.98);
        halo(c, x + r - 6, y - 25, 18, '#FFFFFF', 0.95);
      } else if (s.sky === 'moon') {
        c.save(); c.clip();
        for (let i = 0; i < 78; i++) {
          const t = i * 2.4, k = r * noise(i + 8);
          oval(c, x + k * Math.cos(t), y + k * Math.sin(t), 2 + 20 * noise(i), 2 + 8 * noise(i), dusk + '12');
        }
        c.restore();
      } else {
        c.save(); c.clip();
        for (let i = 0; i < 9; i++) {
          c.fillStyle = glow + 'CB';
          c.fillRect(x - r, y + r * i / 8, r * 2, i * 0.7);
        }
        c.restore();
      }
      for (let i = 0; i < 27; i++) {
        const a = i * 95 % 1031, b = 172 + noise(i) * 121;
        const len = 42 + noise(i + 1) * 172;
        path(c, [[a - len, b], [a, b - 2 - 3 * noise(i + 4)], [a + len, b + 1]], dusk + '59');
      }
      break;
    }
    case 'stars':
    case 'rift': {
      c.save();
      c.translate(x, y); c.rotate(-0.56);
      for (let i = 0; i < 91; i++) {
        halo(c, i * 12 - 530, Math.sin(i / 10) * 31 + 93 * (noise(i) - 0.5), 14 + 91 * noise(i + 3),
          i % 4 === 0 ? '#DEBEFF' : glow, 0.13);
      }
      if (s.sky === 'rift') {
        for (let i = 0; i < 29; i++) {
          c.rotate(0.08);
          c.lineWidth = 0.7 + 7 * noise(i);
          c.strokeStyle = i % 4 === 0 ? '#FFFFFFA3' : glow + '8F';
          c.beginPath(); c.ellipse(0, 0, 46 + i * 9, 41 + i * 3, 0, i, i + 2.6); c.stroke();
        }
        oval(c, 0, 0, 49, 49, dusk);
      }
      c.restore();
      for (let i = 0; i < 528; i++) {
        const a = noise(i) * 1024, b = noise(i + 37) * 409;
        const r = 0.47 + 1.15 * noise(i + 1);
        oval(c, a, b, r, r, '#EEF9FFF2');
        if (i % 31 === 0) {
          halo(c, a, b, 21, glow, 0.8);
          oval(c, a, b, 7, 0.84, '#FFFFFF');
          oval(c, a, b, 0.86, 8, '#FFFFFF');
        }
      }
      break;
    }
    case 'code':
      c.font = 'bold 13px monospace';
      for (let i = 0; i < 62; i++) {
        const b = noise(i) * 510;
        for (let j = 0; j < 19; j++) {
          c.fillStyle = !j ? '#E1FFF9' : j % 3 ? glow + '91' : glow + '5A';
          c.fillText('010111011000101101'[Math.floor(noise(i - j * 7) * 18)]!, i * 17, b - 15 * j);
        }
      }
      for (let i = 0; i < 22; i++) {
        c.fillStyle = i % 2 ? '#070A1845' : glow + '39';
        c.fillRect(noise(i) * 935, noise(i + 17) * 333, 168 * noise(i + 4), 12 * noise(i + 5));
      }
      break;
    case 'ink':
      c.save(); c.translate(x, y);
      for (let i = 0; i < 186; i++) {
        const start = 36 + 246 * noise(2 * i), h = 2 + noise(i + 9) ** 4 * 59;
        c.rotate(TAU / 186);
        path(c, [[start, 0], [1012, -h], [1012, h]], i % 4 ? glow + '8A' : '#100D1CDA');
      }
      c.restore();
      for (let i = 0; i < 68; i++) {
        for (let j = 0; j < 29; j++) {
          const a = i * 15 + (j % 2) * 8, b = 15 * j;
          const r = Math.min(5.5, 0.009 * Math.hypot(a - x, b - y));
          oval(c, a, b, r, r, '#0C062A88');
        }
      }
      break;
    case 'storm':
    case 'dawn': {
      const dark = s.sky === 'storm';
      for (let i = 0; i < 53; i++) {
        const a = i * 21 - 25, b = 105 + Math.sin(i * 0.24) * 54 + noise(i + 2) * 60;
        const r = 32 + noise(i) * 119;
        c.save(); c.translate(a, b); c.scale(1.6, dark ? 0.88 : 0.28);
        halo(c, 0, 0, r, dark ? '#070917' : '#FFF0D6', dark ? 0.82 : 0.34);
        c.restore();
      }
      halo(c, x, y, dark ? 104 : 177, '#F5F9FF', 0.63);
      if (dark) {
        for (let i = 0; i < 170; i++) {
          const a = 1090 * noise(i), b = 410 * noise(i - 6);
          path(c, [[a, b], [a - 18, b + 36]], '', '#E9F7FF5C', noise(i) + 0.5);
        }
      } else {
        for (let i = 0; i < 37; i++) {
          const a = i * 38 - 128;
          path(c, [[x, y], [a, 396], [a + 9 + 31 * noise(i), 396]], '#FFEEB922');
        }
      }
    }
  }
}

function landscape(c: Canvas, s: Setting, near: boolean) {
  const { glow, dusk } = s;
  const ink = near ? '#0B0B16' : dusk;
  const light = near ? glow : '#FFF0BA';
  const base = near ? 350 : 286;
  const skip = near ? 5 : 0;
  const box = (x: number, y: number, w: number, h: number, color: string = ink) => {
    c.fillStyle = color; c.fillRect(x, y, w, h);
  };
  const skyline = () => {
    for (let i = 0; i < 38; i++) {
      const x = i * 31, y = base - 4 + Math.sin(i * 0.62) * 9 - 91 * noise(i + 8 + skip);
      const w = 29 + Math.floor(34 * noise(i + skip));
      box(x, y, w, 326); box(x + 7, y - 9, w / 3, 10);
      box(x + w * 0.32, y - 24, 2, 22); box(x, y, w, 2, glow + '7F');
      box(x + w * 0.6, y + 3, w * 0.4, 195, '#0507116A');
      if (i % 3 === 1) oval(c, x + w * 0.32, y - 26, 2, 2, light);
      for (let a = 0; a < (w - 9) / 8; a++) {
        for (let b = 0; b < 12; b++) {
          const lit = noise(i + a * 521 + b * 3);
          if (lit > 0.47) box(x + 5 + a * 8, y + 9 + b * 9, 4, 5, lit > 0.87 ? light : glow + '73');
        }
      }
    }
  };
  const ridge = (height: number, roughness: number) => {
    const crest: XY[] = [];
    for (let i = 0; i < 100; i++) {
      const y = height - roughness * (Math.cos(i * 0.29 + skip) * 0.35 + Math.sin(i * 0.51) * 0.13 + noise(i) * 0.19);
      crest.push([i * 11, y]);
    }
    path(c, [[0, 512], ...crest, [1070, 512]], ink);
    path(c, crest, '', glow + 'C0', near ? 3 : 1);
    return crest;
  };
  switch (s.ground) {
    case 'city':
      skyline();
      break;
    case 'works':
      if (!near) { skyline(); break; }
      for (const sign of [-1, 1]) {
        c.save(); c.translate(512, 0); c.scale(sign, 1);
        for (const x of [165, 295, 377]) {
          box(x, 245, 23, 211); box(x - 4, 241, 31, 6);
          box(x + 3, 256, 3, 164, glow + 'AB');
        }
        for (const x of [208, 351]) {
          box(x, 107, 6, 355); box(x + 31, 107, 6, 355);
          for (let i = 0; i < 10; i++) {
            const y = 116 + 31 * i;
            path(c, [[x, y], [x + 31, y + 31], [x + 31, y], [x, y + 31]], '', ink, 5);
          }
          box(x - 92, 161, 206, 12); box(x - 76, 171, 2, 106);
          oval(c, x, 107, 3, 3, '#FF775A'); halo(c, x, 107, 15, '#FF5E54', 0.9);
        }
        c.restore();
      }
      break;
    case 'peaks':
    case 'lava': {
      const lava = s.ground === 'lava';
      const pts = ridge(base - 2, near ? 77 : 154);
      for (let i = 4; i < 94; i += 5) {
        const [x, y] = pts[i]!;
        if (!lava) {
          path(c, [[x, y], pts[i + 1]!, [x + 42, y + 94], [x + 7, y + 27], [x - 3, y + 61]], light + '55');
          continue;
        }
        path(c, [[x, y], [x + 28, y + 37], [x + 18, y + 49], [x + 67, 421]], '', glow, near ? 4 : 2);
        halo(c, x + 17, y + 29, 68, glow, 0.48);
      }
      break;
    }
    case 'forest':
    case 'shrine': {
      if (!near) {
        ridge(306, 97);
        for (let i = 0; i < 58; i++) {
          const x = 18 * i, y = 215 + 76 * noise(i);
          for (let a = 0; a < 4; a++) {
            const w = 13 + a * 3;
            path(c, [[x, y + a * 15], [x - w, y + a * 17 + 42], [x + w, y + a * 17 + 42]], dusk);
          }
        }
        break;
      }
      ridge(379, 56);
      if (s.ground === 'shrine') {
        const x = 512;
        for (const sign of [-1, 1]) {
          path(c, [[x + sign * 153, 113], [x + sign * 177, 113], [x + sign * 195, 417], [x + sign * 164, 417]], ink);
          box(x + sign * 164 - 16, 133, 34, 5, glow + '94');
          box(x + sign * 213, 176, 2, 48);
          oval(c, x + sign * 213, 227, 9, 16, light);
          halo(c, x + sign * 213, 227, 29, glow, 0.9);
        }
        path(c, [[257, 83], [339, 101], [685, 101], [767, 83], [749, 113], [657, 124], [367, 124], [275, 113]], ink);
        box(281, 155, 462, 16); box(499, 119, 26, 41);
      } else {
        const branch = (x: number, y: number, a: number, r: number, step: number) => {
          const p = x + r * Math.cos(a), q = y + r * Math.sin(a);
          path(c, [[x, y], [p, q]], '', ink, r * 0.127);
          if (step > 0) {
            branch(p, q, a + 0.5 * noise(p) + 0.14, r * 0.71, step - 1);
            branch(p, q, a - 0.72 * noise(q) - 0.12, r * 0.78, step - 1);
          } else {
            for (let j = 0; j < 5; j++) oval(c, p + 18 * Math.sin(j), q - 8 * Math.cos(j), 12, 4, j === 0 ? glow : ink);
          }
        };
        branch(229, 405, -1.38, 124, 5);
        branch(796, 389, -1.97, 141, 5);
      }
      break;
    }
    case 'spire':
    case 'ruins':
    case 'arena':
    case 'hall': {
      const gothic = s.ground === 'spire', ruins = s.ground === 'ruins', hall = s.ground === 'hall';
      if (ruins && !near) { ridge(295, 89); break; }
      if (s.ground === 'arena') {
        for (let i = 0; i < 11; i++) {
          const y = base + 12 * i - 30;
          c.strokeStyle = i % 3 ? ink : light; c.lineWidth = i % 3 ? 17 : 3;
          c.beginPath(); c.ellipse(512, y - 243, 549, 248, 0, 0, Math.PI); c.stroke();
        }
      }
      const pitch = near ? 158 : 94;
      for (let i = 0; i < 1024 / pitch + 1; i++) {
        const x = (i - Math.floor(512 / pitch)) * pitch + 512 + (near ? 0 : pitch * 0.5);
        if (near && Math.abs(x - 512) < 121) continue;
        const y = hall ? 51 : base - (gothic ? 91 : 54) - noise(i + skip) * 127;
        const w = near ? 24 : 14;
        box(x - w, y, w * 2, 401); box(x - w - 7, y - 14, w * 2 + 14, 14);
        box(x - w - 10, y - 22, w * 2 + 20, 6);
        box(x + (x < 512 ? w - 4 : -w), y, 4, 331, glow + '88');
        for (let j = 0; j < 3; j++) box(x - w * 0.6 + j * 0.6 * w, y + 7, 3, 266, '#0807148C');
        if (gothic) {
          path(c, [[x - w - 7, y - 21], [x, y - 127], [x + w + 7, y - 21]], ink);
          for (let j = 0; j < 3; j++) {
            const bx = x + (j - 1) * w * 0.63;
            path(c, [[bx - 3, y + 65], [bx - 3, y + 29], [bx, y + 19], [bx + 3, y + 29], [bx + 3, y + 65]], light);
          }
        } else if (ruins && i % 2) {
          c.save(); c.translate(x - 23, y - 39); c.rotate(0.13);
          box(0, 0, 113, 24); box(4, 3, 97, 3, glow + '78'); c.restore();
        } else if (hall) {
          c.strokeStyle = ink; c.lineWidth = near ? 22 : 14;
          c.beginPath(); c.arc(x + pitch / 2, y + 83, pitch / 2, Math.PI, TAU); c.stroke();
          box(x - 3, 114, 6, 142, light); halo(c, x, 186, 36, glow, 0.33);
        } else if (!ruins) {
          box(x - 2, y - 96, 4, 80);
          path(c, [[x, y - 93], [x + 49, y - 81], [x + 31, y - 72], [x + 47, y - 57], [x, y - 67]], glow);
        }
      }
      break;
    }
    case 'sea': {
      // Keep the horizon quiet, with a broken path of light under the moon. A storm
      // throws up a pair of taller breakers at the sides, leaving the face in the trough.
      const storm = s.sky === 'storm';
      if (!near) {
        const water = c.createLinearGradient(0, 248, 0, 371);
        water.addColorStop(0, glow + 'AC'); water.addColorStop(0.13, dusk);
        water.addColorStop(1, '#0B0B16');
        c.fillStyle = water; c.fillRect(0, 248, 1024, 264);
        for (let i = 0; i < 173; i++) {
          const v = noise(i + 11), y = 247 + 97 * v;
          const x = 512 + s.x + (noise(i) - 0.5) * (63 + 147 * v);
          box(x, y, 4 + 39 * noise(i + 4), 0.8 + v, i % 4 ? light + '65' : glow);
        }
        for (let i = 0; i < 67; i++) {
          const x = 1037 * noise(i), y = 253 + 69 * noise(i + 5);
          path(c, [[x, y + 2], [x + 19, y], [x + noise(i + 9) * 97, y + 3]], glow + '68');
        }
        break;
      }
      const breaker = (x: number, y: number, wide: number, high: number, k: number) => {
        c.save(); c.translate(x, y); c.scale(wide / 300, high / 100);
        const swell = c.createLinearGradient(0, -104, 0, 11);
        swell.addColorStop(0, glow); swell.addColorStop(0.36, dusk); swell.addColorStop(1, ink);
        c.beginPath(); c.moveTo(-26, 15);
        c.bezierCurveTo(121, -17, 132, -119, 222, -101);
        c.bezierCurveTo(233, -98, 251, -87, 255, -68);
        c.bezierCurveTo(222, -84, 191, -22, 353, 14);
        c.lineTo(353, 131); c.lineTo(-26, 131); c.closePath();
        c.fillStyle = swell; c.fill();
        for (let j = 0; j < 6; j++) {
          const a = j * 6;
          c.beginPath(); c.moveTo(11 + a * 2, 11 + a);
          c.bezierCurveTo(139 + a, -36, 159 + a, -135 + a * 2, 241, -88 + a / 3);
          c.strokeStyle = j === 0 ? '#E1F7FF' : glow + '88';
          c.lineWidth = j === 0 ? 2.3 : 1.2; c.stroke();
        }
        for (let j = 0; j < 52; j++) {
          const a = noise(j + k) * 1.28 - 0.45;
          const r = 51 + noise(j + k * 3) ** 3 * 43;
          oval(c, 207 + Math.sin(a) * r, -55 - Math.cos(a) * r, j % 3 + 0.93, j % 3 + 1.41, '#E2F8FFB0');
        }
        c.restore();
      };
      breaker(35, 326, 333, storm ? 114 : 35, 19);
      breaker(451, 349, 349, storm ? 96 : 45, 37);
      breaker(693, 351, 223, storm ? 61 : 31, 51);
      breaker(117, 392, 378, storm ? 107 : 38, 73);
      breaker(563, 423, 343, storm ? 107 : 64, 87);
      break;
    }
    case 'grid': {
      const x = 512 + s.x * 0.3;
      if (!near) {
        for (let i = 0; i < 15; i++) {
          c.strokeStyle = glow + '7B'; c.lineWidth = 1.6;
          const r = 76 + i * 19;
          c.strokeRect(x - r * 1.6, 248 - r, 3.2 * r, 2 * r);
        }
        for (let i = 0; i < 9; i++) {
          const r = i * 152;
          path(c, [[r, 12], [x, 248], [r, 423]], '', light + '61', 2);
        }
      } else {
        for (let i = 0; i < 21; i++) {
          const a = i * 2.4, r = noise(i) * 216 + 156;
          const p = x + r * Math.cos(a), q = 218 + r * Math.sin(a);
          path(c, [[p - 41, q - 81], [p, q - 29], [p, q], [p + 59, q]], '', light + 'C4', 2);
          box(p + 55, q - 4, 8, 8, glow);
        }
      }
      break;
    }
    case 'debris': {
      for (let i = 0; i < (near ? 25 : 74); i++) {
        const x = 1031 * noise(i + skip), y = 81 + 307 * noise(i - 6 - skip);
        const r = 4 + (near ? 38 : 17) * noise(i + 8);
        c.save(); c.translate(x, y); c.rotate(i * 2.11);
        path(c, [[-r, -r * 0.48], [5, -r], [r, 4], [r * 0.4, r], [-r, -2]], ink, glow + '66', 1);
        path(c, [[-r, -r * 0.48], [5, -r], [2, -r * 0.53]], glow);
        path(c, [[2, -r * 0.53], [5, -r], [r, 4]], glow + '62');
        c.restore();
      }
      break;
    }
    case 'rays': {
      c.save(); c.translate(512 + s.x * 0.4, 256 - s.y * 0.4);
      for (let i = 0; i < (near ? 27 : 62); i++) {
        c.rotate(TAU / (near ? 27 : 62));
        path(c, [[91 + 113 * noise(i), 0], [711, -8], [711, 7]], near ? glow + '99' : light + '4D');
      }
      c.restore(); break;
    }
    case 'orbit': {
      // The planet and both halves of its rings must share a plane through camera
      // moves. Reserve the front plane for smaller passing satellites.
      if (near) {
        const x = 512 - s.x * 1.14, y = 247 + s.y * 0.41;
        oval(c, x, y, 26, 26, glow);
        oval(c, x + 5, y + 3, 25, 25, dusk);
        oval(c, x + 74, y - 51, 7, 7, light);
        halo(c, x + 74, y - 51, 23, glow, 0.48);
        break;
      }
      c.save(); c.translate(512 + s.x, 256 - s.y); c.rotate(s.drift < 0 ? 0.36 : -0.36);
      {
        const sphere = c.createRadialGradient(-56, -69, 0, 0, 0, 71);
        sphere.addColorStop(0, light); sphere.addColorStop(0.44, glow);
        sphere.addColorStop(0.95, ink); sphere.addColorStop(1, '#080615');
        c.fillStyle = sphere;
        c.beginPath(); c.arc(0, 0, 71, 0, TAU); c.fill();
        c.strokeStyle = '#EAF8FF'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 72, Math.PI, 5.2); c.stroke();
      }
      for (let i = 0; i < 38; i++) {
        c.strokeStyle = i % 4 === 1 ? light + 'BE' : glow + '9D';
        const r = 101 + i * 2;
        const edge = Math.acos(70 / r);
        c.beginPath(); c.ellipse(0, 0, r, 16 + i * 0.49, 0, -edge, Math.PI + edge);
        c.lineWidth = 0.52 + noise(i) * 0.71; c.stroke();
      }
      c.restore(); break;
    }
    case 'clouds':
      // Broken banks with a ragged silver lining. High wisps drift faster
      // than the low, deep banks and leave a window for the main action.
      for (let layer = 0; layer < 3; layer++) {
        const crest: XY[] = [];
        for (let i = 0; i <= 256; i++) {
          const x = i * 4, u = x * 0.014 + layer * 7.3 + skip;
          const y = base + 42 * layer - 54 + Math.sin(u) * 26 + Math.cos(1.7 * u) * 17
            - 17 * Math.abs(Math.sin(u * 3.2)) - 8 * Math.abs(Math.cos(u * 9.7)) + noise(i + layer) * 4;
          crest.push([x, y + 66 * Math.exp(-(((x - 512) / 173) ** 2))]);
        }
        c.save();
        c.shadowBlur = 12; c.shadowColor = light + 'B4';
        path(c, crest, '', light + 'B6', 2);
        c.restore();
        const haze = c.createLinearGradient(0, base + 42 * layer - 98, 0, base + 42 * layer + 62);
        haze.addColorStop(0, light + 'AC');
        haze.addColorStop(0.34, glow + '70');
        haze.addColorStop(1, ink + 'EA');
        path(c, [[0, 512], ...crest, [1024, 512]], '');
        c.fillStyle = haze; c.fill();
        for (let j = 0; j < 42; j++) {
          const [x, y] = crest[(j * 47 + layer * 5) % 256]!;
          c.save(); c.translate(x, y + (noise(j) - 0.41) * 58); c.scale(1, 0.16);
          halo(c, 0, 0, 37 + 67 * noise(j - 5), j % 3 ? light : ink, 0.27);
          c.restore();
        }
      }
      break;
  }
}

/** Dissolve the little theatre into the vault, without a rectangular edge above the disc. */
function layer(s: Setting, i: number): Draw {
  return (c, w) => {
    c.scale(w / 1024, w / 1024);
    if (!i) sky(c, s);
    else landscape(c, s, i === 2);
    c.globalCompositeOperation = 'destination-in';
    for (const axis of [0, 1]) {
      const g = c.createLinearGradient(0, 0, axis ? 0 : 1024, axis ? 464 : 0);
      g.addColorStop(0, '#0000'); g.addColorStop(axis ? 0.22 : 0.2, '#000');
      g.addColorStop(axis ? 0.64 : 0.8, '#000'); g.addColorStop(1, '#0000');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
    }
  };
}

/** Backlight, skyline and foreground sit at three different depths in the vault.
 * Paint once during the prelude. Only transform and opacity change on a live frame. */
export function stage(ctx: EntranceContext, tl: gsap.core.Timeline, s: Setting, beat: number) {
  const subtle = ctx.sm.rig.calm;
  const start = s.at / 100;
  const apex = beat / 100;
  const low = ctx.vfx.rm.quality === 'low';
  for (let i = 0; i < 3; i++) {
    const near = i === 2;
    const map = canvasTex(ctx, layer(s, i), low ? 512 : 1024, 0.5);
    const mat = spriteMat(ctx, map, { blend: 'alpha', opacity: 0 });
    mat.forceSinglePass = true;
    const w = 9.85 - i * 0.86;
    const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5), mat));
    mesh.renderOrder = 2 + i;
    const offset = (subtle ? 0.18 : 1) * s.drift / 100 * (near ? 1 : i ? 0.31 : -0.09);
    mesh.position.copy(ctx.rest.position);
    mesh.position.x -= offset * 0.69;
    mesh.position.y += (near ? -0.18 : -0.04);
    mesh.position.z -= 2.52 - i * 0.79;
    mesh.visible = false;
    const at = start + i * 0.038;
    tl.set(mesh, { visible: true }, at);
    tl.to(mesh.position, { x: ctx.rest.position.x + offset * 0.31, y: ctx.rest.position.y,
      duration: apex - at + 1.1, ease: 'sine.out' }, at);
    tl.to(mat, { opacity: i === 1 ? 0.8 : 0.94, duration: 0.27, ease: 'sine.inOut' }, at);
    tl.to(mat, { opacity: 0, duration: 0.6, ease: 'sine.inOut' }, apex + 0.57 - i * 0.07);
    tl.set(mesh, { visible: false }, apex + 1.18);
  }
}
