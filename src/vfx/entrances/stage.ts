import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../types';
import { canvasTex, spriteMat, type Draw } from '../signatures/kit';
import type { Setting } from './score';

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
    case 'eclipse': {
      const r = s.sky === 'sun' ? 84 : s.sky === 'moon' ? 57 : 88;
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
        for (let i = 0; i < 9; i++) {
          c.fillStyle = glow + 'CB';
          c.fillRect(x - r, y + 10 * i, r * 2, i * 0.7);
        }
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
      for (let j = 0; j < 5; j++) {
        const y = base + j * 21 - 15;
        box(0, y + 8, 1024, 150);
        for (let i = 0; i < 10; i++) {
          const x = 132 * i - j * 24;
          const h = 16 + 77 * noise(i + j * 43 + skip);
          c.beginPath(); c.moveTo(x, y + 16);
          c.bezierCurveTo(x + 54, y - 4, x + 53, y - h - 17, x + 111, y - h);
          c.bezierCurveTo(x + 77, y - h + 14, x + 93, y, x + 156, y + 15);
          c.fillStyle = ink; c.fill(); c.strokeStyle = light; c.lineWidth = 2.4; c.stroke();
          for (let k = 0; k < 10; k++) oval(c, x + 94 + noise(k) * 28, y - h + Math.sin(k * 3) * 15, 2, 2, light);
        }
      }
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
      for (let i = 0; i < 24; i++) {
        const x = i * 47, y = base + 44 - 87 * noise(i + skip);
        const r = 37 + 59 * noise(i + 31);
        oval(c, x, y - 6, r, r * 0.72, light);
        oval(c, x, y, r, r * 0.72, ink);
        halo(c, x, y - 21, r, glow, 0.63);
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
      duration: apex - at + 0.8, ease: 'sine.out' }, at);
    tl.to(mat, { opacity: i === 1 ? 0.8 : 0.94, duration: 0.27, ease: 'sine.inOut' }, at);
    tl.to(mat, { opacity: 0, duration: 0.56, ease: 'sine.inOut' }, apex + 0.37 - i * 0.07);
    tl.set(mesh, { visible: false }, apex + 0.94);
  }
}
