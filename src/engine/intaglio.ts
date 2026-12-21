import * as THREE from 'three/webgpu';
import {
  abs, color, dot, exp, float, fract, instanceIndex, length, max, min, mix, smoothstep, step,
  texture, time, varying, vec2, vec3,
} from 'three/tsl';
import { DEVICE } from './device';
import { crisp } from './detail';

/**
 * Die cuts for a set of seven engine-turned plates. The two players get the same tool path,
 * in different metals. The last two cells contain the foil on the pane, for each orientation.
 * Red is a shallow cut, green a polished land, blue the shadow under a lip. All are linear.
 */
const TAU = Math.PI * 2;
const CELL = DEVICE.handheld ? 256 : 448;
const ROSES = [
  // lobes, angular drift, second harmonic, relative phase
  [24, 1.12, 0.12, 0],
  [16, -1.32, 0.21, 0.5],
  [12, 1.09, -0.26, 0.13],
  [8, 1.2, 0.36, 0.4],
  [10, -1.18, 0.14, 0],
  [18, 0.87, -0.28, 0.32],
  [7, -1.31, 0.4, 0.14],
] as const;
let sheet: THREE.CanvasTexture | undefined;

function rose(c: CanvasRenderingContext2D, id: number): void {
  const [lobes, drift, extra, start] = ROSES[id]!;
  c.translate(256, 256);
  const circle = (r: number, w: number, ink: string): void => {
    c.lineWidth = w;
    c.strokeStyle = ink;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.stroke();
  };
  // One revolution of the cutter repeated with a small phase offset, then the return cut.
  // Crossing directions give a real interlaced figure even in the middle tones of the enamel.
  c.globalCompositeOperation = 'lighter';
  for (const sign of [-1, 1]) {
    for (let pass = 0; pass <= 10; pass++) {
      const t = pass / 10;
      const offset = (t - 0.5) * drift;
      c.beginPath();
      const steps = 48 * lobes;
      for (let i = 0; i <= steps; i++) {
        const a = i * TAU / steps;
        const phase = a * lobes + start * TAU;
        const lobe = Math.cos(phase + sign * offset * 3);
        const harmonic = Math.sin(2 * phase + sign * offset * 4);
        const r = 129 + 42 * t + (35 + 6 * sign) * (lobe + extra * harmonic);
        const x = r * Math.cos(a), y = r * Math.sin(a);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.lineWidth = pass === 10 ? 1.74 : 1.27;
      c.strokeStyle = pass === 10 ? '#ce6200' : sign === 1 ? '#985300' : '#641100';
      c.stroke();
    }
  }
  // Snailed field and a notched chapter ring.
  for (let i = 0; i < 144; i++) {
    c.rotate(TAU / 144);
    c.fillStyle = '#380c00';
    c.fillRect(-0.74, 42, 1.48, 166);
  }
  circle(217, 8, '#0000c0');
  circle(213, 2.4, '#df7200');
  circle(210, 1.1, '#8a4300');
  circle(239, 5, '#0000ba');
  circle(235, 1.3, '#844700');
  circle(246, 2, '#c37500');
  for (let i = 0; i < 72; i++) {
    c.rotate(TAU / 72);
    if (i % 3 === 2) {
      c.fillStyle = '#db7e00';
      c.fillRect(-1.75, 220, 3.5, 10);
    } else {
      c.fillStyle = '#bd5300';
      c.fillRect(-1, 225, 2, 5);
    }
  }
}

/** Contacts go under the lacquer. The four axis lights are in the glass shader above this layer. */
function conductors(c: CanvasRenderingContext2D, portrait: boolean): void {
  c.scale(1, 512 / 800);
  const path = (points: number[][], width: number, stroke: string): void => {
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x!, y!) : c.moveTo(x!, y!));
    c.lineWidth = width;
    c.strokeStyle = stroke;
    c.stroke();
  };
  const eye = (x: number, y: number, r: number): void => {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.lineWidth = 3.3;
    c.strokeStyle = '#f08900';
    c.stroke();
  };
  for (let i = 0; i < 2; i++) {
    c.save();
    if (i) {
      c.translate(512, 0);
      c.scale(-1, 1);
    }
    const y = portrait ? 392 : 463;
    for (let j = 0; j < 3; j++) {
      const x = 56 + 18 * j, h = y + 22 * j;
      path([[8, h + 18], [x - 30, h + 18], [x - 12, h], [x - 6, h]], 2.8, '#d24400');
      eye(x, h, 5.4);
    }
    for (const top of [true, false]) {
      c.save();
      if (!top) {
        c.translate(0, 800);
        c.scale(1, -1);
      }
      // Black ceramic quadrant with a brass edge, milled into the corner behind the collar.
      path([[20, 118], [20, 59], [59, 20], [116, 20]], 21, '#0000e0');
      path([[28, 122], [28, 63], [63, 28], [124, 28]], 2.6, '#cd7000');
      path([[37, 76], [37, 66], [66, 37], [76, 37]], 3.2, '#b45300');
      for (let j = 0; j < 4; j++) path([[47 + 6 * j, 101], [47 + 6 * j, 90 - j * 6]], 1.9, '#8a3400');
      if (!portrait) {
        const d = top ? 110 : 73;
        path([[157, 14], [157, d - 38], [173, d - 22], [198, d - 22]], 2.5, '#9d3100');
        eye(203, d - 22, 4.5);
        path([[183, 15], [183, d - 58], [199, d - 42], [219, d - 42]], 2, '#be4000');
      }
      c.restore();
    }
    c.restore();
  }
}

function dies(): THREE.CanvasTexture {
  if (sheet) return sheet;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 3;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 9; i++) {
    c.save();
    c.translate(i % 3 * CELL, Math.floor(i / 3) * CELL);
    c.scale(CELL / 512, CELL / 512);
    if (i < 7) rose(c, i);
    else conductors(c, i === 8);
    c.restore();
  }
  sheet = new THREE.CanvasTexture(canvas);
  sheet.name = 'wells:guilloche';
  sheet.anisotropy = 8;
  return sheet;
}

type V2 = THREE.Node<'vec2'>;
type F = THREE.Node<'float'>;

/** Refraction through a thin upper film of the glass, a different depth from the PCB. The
 * brushed fan moves with the eye. The only running light is on the free and exchangeable wells. */
export function intaglio(
  p: V2, ring: V2, lean: V2, size: { w: number; h: number },
  hue: THREE.Node<'color'>, level: F, pulse: F, plate: F, paneEdge: F,
) {
  const film = p.sub(lean.mul(0.25));
  const rel = vec2(film.x, film.y.sub(ring.x));
  const r = ring.y.sub(0.05);
  const radial = length(rel).div(r);
  const dir = rel.div(max(length(rel), 0.001));
  const id = float(instanceIndex);
  const y = id.div(3).floor();
  const tile = varying(vec2(id.sub(y.mul(3)), float(2).sub(y)));
  const uv = rel.mul(vec2(0.5, -0.5)).div(r).add(0.5).clamp(0.006, 0.994);
  const cut = crisp(texture(dies(), uv.add(tile).div(3))).rgb.mul(smoothstep(1, 0.978, radial));
  const field = film.div(vec2(size.w, -size.h)).add(0.5).clamp(0.006, 0.994);
  const column = float(2).sub(step(0.36, r));
  const pins = crisp(texture(dies(), field.add(vec2(column, 0)).div(3))).rgb;
  const pattern = cut.add(pins);
  const fan = abs(dot(dir, vec2(0.43, -0.92).add(lean.mul(1.7)).normalize()));
  const sparkle = fan.pow(12).mul(0.68).add(fan.pow(3).mul(0.18));
  const fade = smoothstep(0.3, 0.79, radial).mul(0.81).add(0.19);
  const etch = pattern.r.mul(fade);
  const polish = pattern.g.mul(sparkle.add(0.27)).mul(fade);
  // A black enamel escutcheon with a rolled gold fillet and an undercut shadow on the low side.
  const inside = smoothstep(-0.013, -0.029, plate);
  const border = exp(plate.add(0.026).mul(165).pow2().negate());
  const lip = exp(plate.add(0.012).mul(84).pow2().negate());
  const seam = exp(radial.sub(1.022).mul(25).pow2().negate());
  const shade = float(1).sub(pattern.b.mul(0.68)).mul(float(1).sub(seam.mul(0.84)))
    .mul(float(1).sub(lip.mul(0.86))).mul(float(1).sub(inside.mul(0.93)));
  const gold = color('#E6AC59');
  const wire = mix(gold, hue, 0.31).mul(etch.mul(0.38)).add(color('#FFDDA6').mul(polish.mul(0.83))).add(gold.mul(border.mul(0.68)));
  const enamel = hue.mul(sparkle.mul(0.045)).mul(smoothstep(1, 0.9, radial)).mul(smoothstep(0.2, 0.8, radial));
  const foil = wire.mul(0.7).add(enamel).add(hue.mul(inside.mul(0.019)));

  // The trace crosses the corners with the same phase on the two decks. Four light pipes
  // indicate the axes of the socket even from behind a slab seated in it.
  const phase = time.mul(pulse).mul(1 / TAU).sub(radial.mul(0.28));
  const front = abs(fract(phase).sub(0.5));
  const chase = exp(front.mul(-14)).mul(step(0.01, pulse));
  const axes = min(abs(p.x), abs(p.y));
  const pole = smoothstep(0.021, 0.007, axes).mul(smoothstep(0.108, 0.067, paneEdge));
  const hot = mix(hue, vec3(1, 0.91, 0.73), 0.29);
  const lit = hot.mul(pole).mul(level.mul(1.49).add(0.67));
  const flash = hue.mul(chase).mul(etch.add(polish).mul(0.53).add(0.031));
  const glow = lit.add(flash).add(wire.mul(level.min(1).mul(0.26).add(0.12)));
  return { foil, glow, shade, border, seam, chase };
}
