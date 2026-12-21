import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../types';
import { canvasTex, spriteMat, type Draw } from '../signatures/kit';
import type { Gobo, Setting } from './score';
import { scenery } from './epic/scenery';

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
  mesh.visible = false;
  mesh.position.z = 0.014;
  mesh.renderOrder = -6;
  panel.add(mesh);
  const state = { head: 0, tail: 0 };
  const update = () => {
    const left = Math.floor(state.tail * steps), right = Math.ceil(state.head * steps);
    mesh.visible = right > left;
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
  // Transparent props and particles usually draw at zero. The backdrop
  // must be composited first, including its illuminated outline.
  mesh.renderOrder = -7;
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

/** Near side of the moon. The terminator is the projection of a great
 * circle, so the two tips of even a narrow crescent reach opposite poles.
 * The lunar seas keep their bearings as the sun moves around the limb. */
function moonlight(c: Canvas, x: number, y: number, s: Setting) {
  const { light, radius, lit, tilt } = s.moon ?? { light: '#FFFBE8', radius: 57, lit: 1, tilt: 0 };
  halo(c, x, y, radius * 2.28, light, 0.26 + lit * 0.25);
  c.save();
  c.translate(x, y); c.scale(radius / 60, radius / 60);
  oval(c, 0, 0, 60, 60, s.dusk + 'BB');
  c.lineWidth = 0.87; c.strokeStyle = light + '61'; c.stroke();
  const angle = tilt * Math.PI / 180;
  c.rotate(angle);
  c.beginPath(); c.arc(0, 0, 60, -Math.PI / 2, Math.PI / 2);
  for (let k = 0; k <= 48; k++) {
    const a = k * Math.PI / 48;
    c.lineTo(60 * (1 - 2 * lit) * Math.sin(a), 60 * Math.cos(a));
  }
  c.closePath();
  c.fillStyle = light; c.fill(); c.clip();
  const edge = c.createLinearGradient(-60, 0, 60, 0);
  edge.addColorStop(0, s.dusk + '54'); edge.addColorStop(0.52, s.glow + '20');
  edge.addColorStop(1, '#FFFFFF2D');
  c.fillStyle = edge; c.fillRect(-60, -60, 120, 120);
  c.rotate(-angle + s.drift * 0.0028);
  c.fillStyle = s.dusk + '32';
  c.fill(new Path2D(
    'M-60-6Q-55-39-22-49L-28-39Q-20-43-10-37Q5-35 3-23L-6-12L-9-5L-23-8L-27 1L-42-1L-33 9L-49 14L-51 8L-63 2Z'
    + 'M0-51Q18-51 31-37L25-34L9-39L-3-39Z M9-29Q21-33 26-23L25-12L16-9Q6-8 7-20Z'
    + 'M12-6L26-13Q35-14 40-2L33 8L23 5L21 1L13 3Z M43-21Q55-25 55-16Q53-8 45-12Z'
    + 'M-52 20L-37 12L-28 25L-41 33Z M-28 13L-14 5L-4 14L-10 28L-25 25Z M38 6L53-2L56 8L47 20L39 16Z',
  ));
  for (let i = 0; i < 106; i++) {
    const t = i * 2.4, r = 62 * Math.sqrt(noise(i + 8));
    const a = Math.cos(t) * r, b = Math.sin(t) * r, size = 0.42 + 3.2 * noise(i + 3) ** 3;
    oval(c, a, b, size, size * 0.77, s.dusk + '1B');
    if (size > 1.5) oval(c, a + 0.39, b - 0.52, size, size * 0.77, light + '77');
  }
  // Tycho and its bright radial ejecta in the southern highlands.
  for (let i = 0; i < 17; i++) {
    const t = i * 3.56, r = 12 + noise(i) * 55;
    path(c, [[-7, 42], [-7 + Math.cos(t) * r, 42 + Math.sin(t) * r], [-5, 42]], light + '98');
  }
  oval(c, -6, 42, 3.2, 2.7, '#FFFDEF87');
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
    case 'binary':
    case 'eclipse': {
      const r = s.sky === 'sun' ? 84 : s.sky === 'binary' ? 47 : 88;
      if (s.sky === 'binary') {
        halo(c, x - 91, y - 59, 87, '#FF9445', 0.9);
        oval(c, x - 91, y - 59, 27, 27, '#FFD195');
      }
      if (s.sky === 'moon') moonlight(c, x, y, s);
      else {
        halo(c, x, y, r * 2, '#FFF3D2', 0.47);
        oval(c, x, y, r, r, '#FFFBE8');
      }
      if (s.sky === 'eclipse') {
        oval(c, x - 2, y + 1, r - 4, r - 4, '#0B0817');
        halo(c, x + r - 6, y - 25, 45, glow, 0.98);
        halo(c, x + r - 6, y - 25, 18, '#FFFFFF', 0.95);
      } else if (s.sky !== 'moon') {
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
        path(c, [[a - len, b], [a, b - 2 - 3 * noise(i + 4)], [a + len, b + 1]], dusk + (s.sky === 'moon' ? '31' : '59'));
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

/** Paint the visible hemisphere. Keep the two arcs of each ring on one
 * plane so a tracking shot never pulls the near arc off the equator. */
function planet(c: Canvas, s: Setting, id: string) {
  const mars = id === 'martian-manhunter', moon = id === 'lobo', flare = id === 'captain-marvel';
  const shadow = id === 'sinestro';
  const r = mars ? 87 : moon ? 62 : shadow ? 88 : flare ? 66 : 75;
  const light = mars ? '#FD9661' : moon ? '#D0A7AA' : s.glow;
  if (shadow) {
    // The existing eclipse is the opaque disk. An angular orbit picks up
    // the same perspective as the golden construct in the foreground.
    c.save(); c.translate(512 + s.x, 256 - s.y); c.rotate(0.35);
    for (let i = 0; i < 3; i++) {
      const w = r + i * 19;
      const pts: XY[] = [[-w, 0], [-w * 0.63, -w * 0.78], [0, -w], [w * 0.63, -w * 0.78],
        [w, 0], [w * 0.63, w * 0.78], [0, w], [-w * 0.63, w * 0.78], [-w, 0]];
      path(c, pts, '', light + (i === 0 ? 'D8' : '5B'), i ? 1.6 : 3.5);
      for (let j = i; j < 8; j += 3) {
        const [x, y] = pts[j]!;
        oval(c, x, y, 3.1, 3.1, '#FFEEAB');
        halo(c, x, y, 17, light, 0.6);
      }
    }
    c.restore(); return;
  }
  c.save();
  c.translate(512 + s.x, 256 - s.y);
  c.rotate(mars ? -0.27 : moon ? -0.48 : flare ? -0.34 : 0.36);
  halo(c, 0, 0, r * 2.45, light, 0.51);
  const rings = (front: boolean) => {
    for (let i = 0; i < 36; i++) {
      if (i === 20 || i === 21 || i === 30) continue;
      const dist = r * 1.24 + i * 2.5;
      c.beginPath(); c.ellipse(0, 0, dist, dist * 0.22, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
      c.strokeStyle = i % 4 === 1 ? '#FCF7DCEB' : light + (i < 9 ? '6A' : 'B9');
      c.lineWidth = 0.45 + noise(i) * 0.78; c.stroke();
    }
  };
  if (!mars && !moon && !flare) rings(false);
  c.save();
  c.beginPath(); c.arc(0, 0, r, 0, TAU); c.clip();
  const surface = c.createRadialGradient(-0.49 * r, -0.62 * r, 0, -0.28 * r, -0.34 * r, r * 1.26);
  surface.addColorStop(0, '#FFF3D1'); surface.addColorStop(0.43, light);
  surface.addColorStop(0.87, s.dusk); surface.addColorStop(1, '#0B0B16');
  c.fillStyle = surface; c.fillRect(-r, -r, 2 * r, 2 * r);
  if (mars || moon) {
    for (let i = 0; i < 131; i++) {
      const x = r * (noise(i) * 2 - 1), y = r * (noise(i + 153) * 2 - 1);
      const size = 0.79 + noise(i + 311) ** 4 * (moon ? 11 : 5);
      const k = Math.sqrt(Math.max(0, 1 - (x * x + y * y) / (r * r)));
      c.save(); c.translate(x, y); c.rotate(Math.atan2(y, x));
      oval(c, 0, 1.2, size * k, size, '#FBD6A353');
      oval(c, 0, 0, size * k, size, '#1808365E'); c.restore();
    }
    if (mars) {
      // Broken branches converge on the broad trough of Valles Marineris.
      path(c, [[-85,-21],[-61,-20],[-49,-10],[-21,-4],[-49,-22],[-13,-10],
        [17,-7],[30,-29],[27,-5],[53,-15],[29,0],[64,-1],[78,8],[42,4],
        [11,3],[-32,15],[-9,1],[-45,-2],[-29,3],[-53,8],[-43,-3]], '#411C28B6');
      path(c, [[-83,-24],[-42,-7],[-14,-3],[6,-4],[23,-2],[51,-10]], '', '#FFCC9B', 2);
      path(c, [[-69,-94],[-17,-71],[9,-79],[68,-68],[59,-92]], '#FFF6D6AD');
    } else {
      path(c, [[-58,-41],[-25,-11],[-28,8],[8,14],[16,38],[42,66]], '', '#492039', 7);
      path(c, [[-57,-40],[-24,-12],[-27,8],[11,14],[16,38],[42,66]], '', '#FF795C', 2.3);
      path(c, [[-23,-6],[0,-23],[14,-12],[26,-26],[58,-28]], '', '#FFBC8A', 1.6);
    }
  } else {
    for (let i = 0; i < 29; i++) {
      const y = r * Math.cos(i * Math.PI / 29);
      c.beginPath(); c.moveTo(-r, y - 10);
      c.bezierCurveTo(-31, y + 11, 48, y + 14, r, y - 11);
      c.lineWidth = 0.7 + 4.6 * noise(i + 2);
      c.strokeStyle = i % 3 ? '#FFFCED49' : '#391A4836'; c.stroke();
    }
    if (!flare) {
      c.strokeStyle = '#091C3189'; c.lineWidth = 10;
      c.beginPath(); c.ellipse(0, 22, 103, 23, 0, 0, Math.PI); c.stroke();
    }
  }
  const shade = c.createLinearGradient(-r * 0.37, -r * 0.36, r * 0.63, r * 0.71);
  shade.addColorStop(0, '#07071200'); shade.addColorStop(1, '#070712E7');
  c.fillStyle = shade; c.fillRect(-r, -r, 2 * r, 2 * r);
  c.restore();
  c.strokeStyle = '#FFF3D9D3'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, Math.PI, 5.2); c.stroke();
  if (flare) {
    for (let i = 0; i < 8; i++) {
      c.beginPath(); c.moveTo(-253, -36 + i * 3);
      c.quadraticCurveTo(-49 + i * 41, 98, 243, 16 - i * 5);
      c.lineWidth = i === 2 ? 3 : 1; c.strokeStyle = light + (i === 2 ? 'E1' : '71'); c.stroke();
    }
    oval(c, -106, 19, 9.3, 9.3, '#FFF2C1'); halo(c, -106, 19, 55, light, 0.66);
  } else if (!mars && !moon) rings(true);
  c.restore();
}

function landscape(c: Canvas, s: Setting, near: boolean, id: string) {
  const { glow, dusk } = s;
  const ink = near ? '#0B0B16' : dusk;
  const light = near ? glow : '#FFF0BA';
  const base = near ? 350 : 286;
  // Light placement determines the valley in the skyline. Leave negative space
  // around the bright disk and vary the fragments on either side of the light.
  const skip = s.x + s.y * 0.37 + (near ? 5 : 0);
  const relief = (x: number) => 1 - Math.exp(-(((x - 512 - s.x) / 118) ** 2));
  const box = (x: number, y: number, w: number, h: number, color: string = ink) => {
    c.fillStyle = color; c.fillRect(x, y, w, h);
  };
  const skyline = () => {
    const works = s.ground === 'works';
    const pitch = works ? 64 : 25 + Math.abs(s.drift) * 0.16;
    for (let i = 0; i * pitch < 1040; i++) {
      const t = i + skip;
      const x = i * pitch - 6, w = Math.ceil(pitch * (1.01 + 0.77 * noise(t)));
      const y = base - 9 - (works ? 57 : 119) * noise(t + 8) * (0.32 + 0.68 * relief(x));
      box(x, y, w, 326); box(x, y, w, 2, glow + '7F');
      box(x + w * 0.6, y + 3, w * 0.4, 195, '#0507116A');
      if (works) {
        const tall = 34 + noise(t + 11) * 77 * relief(x);
        const bx = x + w * 0.32, by = y - tall;
        if (noise(t + 17) > 0.5) {
          box(bx, by, 5, tall); box(bx + 23, by, 5, tall);
          for (let v = by; v < y; v += 22)
            path(c, [[bx, v], [bx + 24, v + 22], [bx + 24, v], [bx, v + 22]], '', ink, 3.5);
          box(bx - 37, by + 17, 81, 5); box(bx - 31, by + 21, 1.8, tall * 0.39);
        } else {
          box(bx - 9, by, 18, tall); box(bx - 12, by, 24, 6);
          box(bx - 5, by + 6, 3, tall - 6, glow + '48');
        }
        oval(c, bx, by - 2, 2.4, 2.4, '#FFC38F');
        halo(c, bx, by - 2, 13, '#FE5648', 0.85);
        for (let j = 0; j < 5; j++) box(x, y + 9 + j * 7, w * 0.51, 2.3, glow + '70');
        continue;
      }
      const tier = 9 + 12 * noise(t - 3);
      box(x + 7, y - tier + 1, w * 0.35, tier);
      if (noise(t + 3) < 0.51) {
        box(x + w * 0.32, y - tier - 16, 2, 17);
        oval(c, x + w * 0.32, y - tier - 17, 2, 2, light);
      }
      for (let a = 0; a < (w - 9) / 8; a++) {
        for (let b = 0; b < 12; b++) {
          const lit = noise(t + a * 521 + b * 3);
          if (lit > 0.5) box(x + 5 + a * 8, y + 9 + b * 9, 4, 5, lit > 0.9 ? light + 'B9' : glow + '69');
        }
      }
    }
  };
  const ridge = (height: number, roughness: number) => {
    const crest: XY[] = [];
    for (let i = 0; i < 100; i++) {
      const reliefScale = near ? 1 : 0.5 + 0.5 * relief(i * 11);
      const y = height - roughness * reliefScale * (
        Math.cos(i * (0.25 + 0.14 * noise(skip)) + skip) * 0.31
        + Math.sin(i * 0.51 - s.y) * 0.16 + noise(i + skip) * 0.18
      );
      crest.push([i * 11, y]);
    }
    path(c, [[0, 512], ...crest, [1070, 512]], ink);
    path(c, crest, '', glow + 'C0', near ? 3 : 1);
    return crest;
  };
  switch (s.ground) {
    case 'city':
    case 'works':
      skyline();
      break;
    case 'peaks':
    case 'lava': {
      const lava = s.ground === 'lava';
      const pts = ridge(base - 2, near ? 77 : 154);
      for (let i = 3; i < 94; i++) {
        const summit = pts[i]!;
        const [x, y] = summit;
        if (y >= pts[i - 1]![1] || y > pts[i + 1]![1]) continue;
        // Only expose the face which points towards the light. The lip is
        // part of the actual ridgeline so no glints float above the rock.
        const f = x > 512 + s.x ? -1 : 1;
        const depth = 11 + 42 * noise(i + skip + 78);
        const tip: XY = [x + f * (depth * 0.6 - 7), y + depth];
        path(c, [summit, pts[i + f]!, pts[i + f * 2]!, [x + f * 41, y + depth + 20],
          [x + 9 * f, y + 15], tip], light + (near ? '27' : '48'));
        if (lava && noise(i - skip) > 0.28) {
          path(c, [summit, tip, [tip[0] - f * 11, tip[1] + 8], [x + f * 67, 421]], '', glow, near ? 3 : 1.8);
          halo(c, tip[0], tip[1], 48, glow, near ? 0.45 : 0.32);
        }
      }
      break;
    }
    case 'forest':
    case 'shrine':
      ridge(306, 97);
      for (let i = 0; i < 58; i++) {
        const x = 18 * i, y = 273 - 84 * noise(i + skip) * (0.5 + 0.5 * relief(x));
        for (let a = 0; a < 4; a++) {
          const w = 13 + a * 3;
          path(c, [[x, y + a * 15], [x - w, y + a * 17 + 42], [x + w, y + a * 17 + 42]], dusk);
        }
      }
      break;
    case 'ruins':
      ridge(295, 89);
      break;
    case 'arena': {
      if (id === 'cell' || id === 'gohan') {
        ridge(297, id === 'gohan' ? 223 : 117);
        for (let i = 0; i < 4; i++) {
          const x = 119 + 243 * i;
          path(c, [[x, 421], [x, 275], [x + 5, 245], [x + 8, 217], [x + 71, 213], [x + 78, 279], [x + 109, 341]], ink);
          box(x + 9, 215, 54, 2, glow + '7C');
        }
        break;
      }
      const coliseum = ['ares', 'godfrey', 'shao-kahn'].includes(id);
      const bow = id === 'baki-hanma' ? 171 : id === 'toguro-minore' ? 339 : 228;
      for (let i = 0; i < (coliseum ? 4 : 11); i++) {
        const y = base + 12 * i - 30;
        c.strokeStyle = i % 3 ? ink : light + 'AC'; c.lineWidth = i % 3 ? 16 : 2;
        c.beginPath(); c.ellipse(512, y - bow, 549, bow, 0, 0, Math.PI); c.stroke();
        if (i !== 0 && !coliseum) {
          for (let j = 0; j < 126; j++) {
            const x = (noise(126 * i + j + skip) - 0.5) * 1024;
            const v = y + bow * (Math.sqrt(1 - (x / 549) ** 2) - 1);
            oval(c, 512 + x, v - 4, 2, 3, j % 4 ? glow + '72' : light + 'A1');
          }
        }
      }
      if (coliseum) {
        const r = id === 'ares' ? 24 : id === 'godfrey' ? 36 : 28;
        for (let i = -10; i <= 10; i++) {
          const x = 512 + i * (r * 2 + 11);
          const y = 247 - ((x - 512) / 51) ** 2;
          box(x - r - 9, y, 13, 106); box(x - r - 13, y, 20, 6);
          c.strokeStyle = ink; c.lineWidth = 12;
          c.beginPath(); c.arc(x + 3, y, r + 5, Math.PI, TAU); c.stroke();
          box(x - r - 9, y - r - 15, 2 * r + 15, 6);
          if (i % 3 === 0) {
            oval(c, x - r - 3, y + 23, 3.2, 8, light); halo(c, x - r - 3, y + 23, 28, glow, 0.69);
          }
        }
      }
      break;
    }
    case 'spire': {
      ridge(284, 56);
      const pitch = 60 + Math.abs(s.drift) * 0.3;
      for (let i = 0; i * pitch < 1056; i++) {
        const x = i * pitch + (noise(i + skip) - 0.5) * 27;
        const y = 241 - (55 + noise(i + 5 + skip) * 89) * relief(x);
        const w = 10 + 11 * noise(i + skip - 2);
        const tip = 19 + 64 * noise(i - skip) * relief(x);
        box(x - w, y, w * 2, 171); box(x - w - 5, y - 10, w * 2 + 10, 10);
        box(x + (x < 512 + s.x ? w - 4 : -w), y, 4, 163, glow + '66');
        path(c, [[x - w - 6, y - 11], [x, y - tip - 13], [x + w + 6, y - 11]], ink);
        if (tip > 59) box(x - 1, y - tip - 33, 2, 21);
        const n = w > 14 ? 3 : 1;
        for (let j = 0; j < n; j++) {
          const bx = x + (j - (n - 1) / 2) * w * 0.56;
          const h = 22 + noise(i + 2 - skip) * 23;
          path(c, [[bx - 2, y + h], [bx - 2, y + 13], [bx, y + 6], [bx + 2, y + 13], [bx + 2, y + h]], light + 'B3');
        }
        if (noise(i + 2 + skip) > 0.59) {
          box(x + w + 3, y + 55, pitch * 1.4, 69);
          box(x + w + 3, y + 50, pitch * 1.4, 5, glow + 'B9');
        }
      }
      break;
    }
    case 'hall':
      for (let i = -5; i <= 5; i++) {
        const x = 512 + 94 * (i + 0.5);
        if (Math.abs(x - 512) < 121) continue;
        const y = 51, w = 14;
        box(x - w, y, w * 2, 401); box(x - w - 7, y - 14, w * 2 + 14, 14);
        box(x - w - 10, y - 22, w * 2 + 20, 6);
        box(x + (x < 512 ? w - 4 : -w), y, 4, 331, glow + '88');
        for (let j = 0; j < 3; j++) box(x - w * 0.6 + j * 0.6 * w, y + 7, 3, 266, '#0807148C');
        const opening = i === -2;
        const r = opening ? 512 - x : 47;
        c.strokeStyle = ink; c.lineWidth = 14;
        c.beginPath(); c.arc(x + r, opening ? 182 : y + 83, r, Math.PI, TAU); c.stroke();
        box(x - 2, 114, 4, 142, light + 'B4'); halo(c, x, 186, 36, glow, 0.33);
      }
      break;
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
      for (let i = 0; i < 15; i++) {
        c.strokeStyle = glow + '7B'; c.lineWidth = 1.6;
        const r = 76 + i * 19;
        c.strokeRect(x - r * 1.6, 248 - r, 3.2 * r, 2 * r);
      }
      for (let i = 0; i < 9; i++) {
        const r = i * 152;
        path(c, [[r, 12], [x, 248], [r, 423]], '', light + '61', 2);
      }
      break;
    }
    case 'debris': {
      for (let i = 0; i < 74; i++) {
        const x = 1031 * noise(i + skip), y = 81 + 307 * noise(i - 6 - skip);
        const r = 4 + 17 * noise(i + 8);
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
      for (let i = 0; i < 62; i++) {
        c.rotate(TAU / 62);
        path(c, [[91 + 113 * noise(i), 0], [711, -8], [711, 7]], light + '4D');
      }
      c.restore(); break;
    }
    case 'orbit':
      planet(c, s, id);
      break;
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
function layer(s: Setting, i: number, id: string): Draw {
  return (c, w) => {
    c.scale(w / 1024, w / 1024);
    if (!i) sky(c, s);
    else if (i === 1) landscape(c, s, false, id);
    else {
      // Draw the hulls, islands and roots first, then lap the water, ground
      // or mist over their feet. The other sets fill the whole front plane.
      scenery(c, s, id);
      if (['sea', 'peaks', 'lava', 'clouds'].includes(s.ground)) landscape(c, s, true, id);
    }
    c.globalCompositeOperation = 'destination-in';
    for (const axis of [0, 1]) {
      // Fade before the plane intersects the table, even on a low shot.
      const g = c.createLinearGradient(0, 0, axis ? 0 : 1024, axis ? 390 + i * 12 : 0);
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
    const map = canvasTex(ctx, layer(s, i, ctx.character.id), low ? 512 : 1024, 0.5);
    const mat = spriteMat(ctx, map, { blend: 'alpha', opacity: 0 });
    mat.forceSinglePass = true;
    const w = 9.85 - i * 0.86;
    const mesh = ctx.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5), mat));
    mesh.renderOrder = -9 + i;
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
