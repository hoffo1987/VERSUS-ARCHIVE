import * as THREE from 'three/webgpu';
import { SLAB } from '../../engine/layout';
import { accentOffset } from '../../config/sfxManifest';
import type { EntranceShot } from '../entranceShots';
import type { EntranceContext, EntranceFn } from '../types';
import type { Point, Pose, Take, Tone, View } from './score';
import { paint } from './strokes';
import { turnDial, volley } from './accents';
import { project, stage } from './stage';
import { reflect } from './reflection';
import { foleySound } from './recordings';
import { rig, sequence, type Opening } from './epic/rig';
import { emblem, makeSig, poly, starPts, text } from '../signatures/kit';

type Tier = 'common' | 'rare' | 'epic';
const DEG = Math.PI / 180;
const LIMITS = {
  common: { tail: 59, rest: 22, dolly: 0.15, fill: 0.74, backlight: 5, gain: 0.46 },
  rare:   { tail: 76, rest: 26, dolly: 0.19, fill: 0.58, backlight: 8, gain: 0.54 },
  epic:   { tail: 124, rest: 36, dolly: 0.22, fill: 0.43, backlight: 11, gain: 0.58 },
};

function frame(v: View) {
  return {
    yaw: v.yaw * DEG, pitch: v.pitch * DEG, dolly: v.dolly / 100, roll: v.roll * DEG,
    aim: [v.x / 100, 0.31 + v.y / 100, 0] as const, lens: v.lens / 100,
  };
}

/** The lens looks into the movement, then gives the prop room on both sides of the face. */
function camera(take: Take, tier: Tier): EntranceShot {
  const { from: [x, y, z = 0, roll = 0, yaw = 0], beat, views } = take;
  const { clamp } = THREE.MathUtils;
  const { dolly } = LIMITS[tier];
  const approach = clamp((yaw * 0.18 - x * 0.11) * DEG, -0.36, 0.36);
  const open = views[0] ? frame(views[0]) : {
    yaw: approach, pitch: clamp(-0.2 - y * 0.0016, -0.34, -0.06),
    aim: [clamp(x * 0.0026, -0.44, 0.44), 0.31 + clamp(y * 0.003, -0.19, 0.6), 0] as const,
    roll: clamp(roll * 0.001, -0.055, 0.055), dolly: clamp(0.11 - z * 0.0007, 0, 0.24),
  };
  const moves = [];
  let at = Math.min(0.26, beat * 0.005);
  for (const v of views.slice(1)) {
    moves.push({ at, over: v.at / 100 - at, to: frame(v), ease: 'sine.inOut' });
    at = v.at / 100;
  }
  const lock = Math.max(at + 0.18, beat / 100 + 0.08);
  moves.push({
    at, over: lock - at, ease: 'power2.out',
    to: { yaw: -open.yaw * 0.24, pitch: -0.24, dolly, roll: 0, aim: [0, 0.31, 0] as const },
  });
  moves.push({
    at: lock, ease: 'sine.inOut',
    to: { yaw: open.yaw * 0.12, pitch: -0.16, dolly: dolly + 0.035, roll: 0, aim: [0, 0.28, 0] as const },
  });
  return { open, moves };
}

/**
 * Animate one rigid transform. Test the lowest corner of the rotated slab, including its
 * thickness, against the disc on every sample. Rolling a corner through the table loses
 * the impression of weight even when both endpoint poses are valid.
 */
function perform(ctx: EntranceContext, tl: gsap.core.Timeline, take: Take, tier: Tier, reveal: number): void {
  const { rest, slab, sm, pedestalTop } = ctx;
  const g = slab.group;
  const travel = sm.rig.calm ? 0.22 : 1;
  // In reduced motion even a multiple somersault stays within a few degrees of rest.
  const tilt = (d: number) => DEG * (sm.rig.calm ? 0.045 * THREE.MathUtils.clamp(d, -140, 140) : d);
  const pose = ([x, y, z = 0, roll = 0, yaw = 0, pitch = 0, size = 100]: Pose) => ({
    x: rest.position.x + travel * x / 100, y: rest.position.y + travel * y / 100, z: rest.position.z + travel * z / 100,
    rx: rest.rotation.x + tilt(pitch), ry: rest.rotation.y + tilt(yaw), rz: rest.rotation.z + tilt(roll),
    size: 1 + (size / 100 - 1) * travel,
  });
  const state = pose(take.from);
  const basis = new THREE.Matrix4();
  const update = () => {
    g.rotation.set(state.rx, state.ry, state.rz);
    const m = basis.makeRotationFromQuaternion(g.quaternion).elements;
    const h = (SLAB.W * Math.abs(m[1]) + SLAB.H * Math.abs(m[5]) + SLAB.D * Math.abs(m[9])) * state.size * 0.5;
    g.position.set(state.x, Math.max(state.y, pedestalTop.y + h + 0.008), state.z);
    g.scale.setScalar(state.size);
  };
  tl.addLabel('reveal', reveal / 100);
  tl.call(update, [], reveal / 100);
  tl.set(g, { visible: true }, reveal / 100);
  let prev = reveal;
  for (const k of take.keys) {
    tl.to(state, { ...pose(k.pose), ease: k.ease, duration: (k.at - prev) / 100, onUpdate: update }, prev / 100);
    prev = k.at;
  }
  const timing = LIMITS[tier];
  const finish = Math.max(prev + timing.rest, take.beat + timing.tail);
  tl.to(state, { ...pose([0, 0]), ease: 'power2.out', duration: (finish - prev) / 100, onUpdate: update }, prev / 100);
  tl.addLabel('sig', take.beat / 100);
}

function lightAndSound(ctx: EntranceContext, tl: gsap.core.Timeline, take: Take, tier: Tier): void {
  const { fx, character, colors, rest } = ctx;
  const { fill, backlight, gain } = LIMITS[tier];
  const [x, , z = 0] = take.from;
  const wash = colors.primary.clone().lerp(colors.secondary, 0.24);
  const key = new THREE.Color('#FFF1DF').lerp(wash, 0.19);
  const rim = rest.position.clone().add(new THREE.Vector3(x > 0 ? 0.66 : -0.66, -0.35, -0.68));
  tl.call(() => {
    fx.ambience(fill, 0.23);
    fx.light(rim, { color: wash, intensity: backlight * 0.5, attack: 0.12, duration: take.beat / 100 });
    if (tier === 'epic') {
      fx.edgeGlow(wash, 0.19, 0.36);
      fx.post('vignette', 0.76, 0.32);
    }
  }, [], 0);
  const sound = character.vfx.sfxKey;
  const offset = accentOffset(sound);
  // Aura includes a spoken line. Keep the smoke bomb for actual puffs of
  // smoke so quieter props (e.g. the watch and guitar) can stand on their own.
  const smoke = sound === 'vfx_stealth';
  const accent = sound !== 'vfx_aura' && (!smoke || take.effects.some(e => e.kind === 'scatter' && e.shape === 'smoke'));
  const approach = take.beat / 100 - tl.labels.reveal;
  tl.call(() => {
    // Follow the moving slab into the centre. Leave the contact transient
    // and the quieter details immediately after it to the character.
    fx.sfx('foley/slide', {
      duration: approach + 0.07,
      volume: tier === 'common' ? 0.3 : tier === 'rare' ? 0.32 : 0.34,
      rate: THREE.MathUtils.clamp(1.38 - approach * 0.52 + z * 0.00059, 0.83, 1.38),
      pan: THREE.MathUtils.clamp(x / 200, -0.48, 0.48), panEnd: 0,
    });
  }, [], tl.labels.reveal);
  if (accent) tl.call(() => {
    fx.sfx(sound, {
      volume: smoke ? gain * 0.42 : gain * 0.82, rate: THREE.MathUtils.clamp(1.18 - approach * 0.17 + z * 0.00067, 0.8, 1.22),
      offset, pan: THREE.MathUtils.clamp(x / 300, -0.28, 0.28), panEnd: 0,
    });
  }, [], Math.max(0, take.beat / 100 - (offset ? Math.min(0.11, offset / 2) : 0)));
  tl.call(() => {
    fx.key({ color: key, intensity: 1.13, duration: 0.24 });
    fx.light(rim, { color: colors.primary, intensity: backlight, duration: 0.49 });
    fx.pedestalGlow(wash, 2.2, 0.16);
    if (tier === 'epic') fx.edgeGlow(wash, 0, 0.58);
  }, [], take.beat / 100);
}

function accents(ctx: EntranceContext, tl: gsap.core.Timeline, take: Take): void {
  const { colors, fx, sm, rest, slab } = ctx;
  const calm = sm.rig.calm;
  const point = ([x, y, z = 0]: Point) => new THREE.Vector3(x, y, z).multiplyScalar(0.01).add(rest.position);
  const pigment = (tone: Tone) => {
    switch (tone) {
      case 'main': return colors.primary.clone().lerp(new THREE.Color('#FFFFFF'), 0.045);
      case 'alt': return colors.secondary.clone().lerp(new THREE.Color('#FFFFFF'), 0.045);
      case 'light': return colors.primary.clone().lerp(new THREE.Color('#FFFFFF'), 0.68);
      case 'gold': return new THREE.Color('#FFC564');
      case 'ice': return new THREE.Color('#9ADAFF');
      default: return new THREE.Color(tone);
    }
  };

  for (const e of take.effects) {
    const t = e.at / 100;
    if (e.kind === 'setting') {
      stage(ctx, tl, e, take.beat);
      continue;
    }
    if (e.kind === 'gobo') {
      project(ctx, tl, e, take.beat);
      continue;
    }
    if (e.kind === 'stroke') {
      paint(ctx, tl, e, pigment(e.tone));
      continue;
    }
    if (e.kind === 'blink') {
      if (!calm) tl.set(slab.group, { visible: false }, t).set(slab.group, { visible: true }, t + e.span / 100);
      continue;
    }
    if (e.kind === 'sound') {
      tl.call(() => fx.sfx(e.id, { volume: e.volume, rate: e.rate }), [], t);
      continue;
    }
    if (e.kind === 'foley') {
      const key = foleySound(e.surface, e.rate);
      const { volume, rate, pan, panEnd } = e;
      // Short gestures on Cult cards often have just one audible contact.
      const gain = ctx.rarity === 'common' ? volume * 1.18 : volume;
      tl.call(() => fx.sfx(key, { volume: gain, rate, pan, panEnd }), [], t);
      continue;
    }
    if (e.kind === 'print') {
      tl.call(() => {
        const s = makeSig(ctx);
        const ink = '#161422';
        const narrow = 1 - THREE.MathUtils.smoothstep(fx.camera.aspect, 0.47, 0.84);
        const x = THREE.MathUtils.lerp(e.x, Math.sign(e.x) * 38, narrow);
        const y = THREE.MathUtils.lerp(e.y, 122, narrow);
        const width = THREE.MathUtils.lerp(e.width * 1.12, Math.min(116, e.width * 1.16), narrow);
        const lettersColor = '#' + colors.secondary.clone().lerp(new THREE.Color('#FFF6D8'), 0.48).getHexString();
        const print = emblem(s, (c, w, h) => {
          c.save();
          c.scale(1, h / w);
          const burst = starPts(w / 2, w / 2, w * 0.486, w * 0.335, 14);
          poly(c, burst, { fill: '#FFF6D8', stroke: ink, lineWidth: 18 });
          c.restore();
          const letters = { x: w / 2, y: h / 2, size: h * 0.52, maxWidth: w * 0.83, skew: -0.12 };
          text(c, e.line, { ...letters, y: h * 0.54, fill: ink, stroke: ink, lineWidth: 16 });
          text(c, e.line, { ...letters, fill: lettersColor, stroke: ink, lineWidth: 8 });
        }, { at: s.p(x / 100, y / 100, 0.32), w: width / 100, px: 512, aspect: 0.46,
          blend: 'alpha', pop: 0.12, hold: 0.34, drift: 1.07 });
        print.mesh.rotation.z = e.tilt * DEG;
      }, [], t);
      continue;
    }
    const color = pigment(e.tone);
    if (e.kind === 'rim') {
      reflect(ctx, tl, e, color);
      continue;
    }
    tl.call(() => {
      switch (e.kind) {
        case 'dial':
          turnDial(makeSig(ctx), e, point(e.point), color);
          break;
        case 'fan':
          volley(makeSig(ctx), e, point(e.point), color);
          break;
        case 'strike': {
          const p = point(e.point);
          fx.burst({ at: p, count: 1, shape: 'star', size: 0.62 * e.power, color, intensity: 4.5, life: 0.26, spin: 1.8 });
          fx.light(p, { intensity: 6 * e.power, duration: 0.26, distance: 4, color });
          if (!calm) {
            fx.shake(0.16 * e.power);
            fx.fov(-1.6 * e.power);
            if (e.power >= 1) fx.hitStop(Math.min(0.05, e.power * 0.032), 0.09);
          }
          break;
        }
        case 'scatter': {
          const { shape, point: origin, angle, count, cone } = e;
          const smoke = shape === 'smoke', spark = shape === 'spark', shard = shape === 'shard', light = shape === 'ember' || shape === 'dot';
          const alpha = smoke || shard || shape === 'feather';
          fx.burst({
            at: point(origin), spread: smoke ? 0.25 : 0.056, count: calm ? Math.ceil(count * 0.45) : count,
            velocity: {
              dir: [Math.cos(angle * DEG), Math.sin(angle * DEG), 0.14], cone: cone * DEG,
              speed: spark ? [3, 7] : smoke ? [0.4, 1.2] : light ? [0.35, 1.8] : [1.4, 3.8],
            },
            color: [color, color.clone().lerp(new THREE.Color('#FFF9EE'), alpha ? 0.16 : 0.48)],
            life: spark ? [0.19, 0.45] : [0.4, 0.86],
            size: smoke ? [0.23, 0.52] : spark || light ? [0.012, 0.034] : [0.035, 0.086],
            endScale: smoke ? 2 : 0.1, gravity: smoke ? -0.3 : shard ? 7 : light ? -0.44 : 2.4,
            shape, drag: spark ? 3 : 1.65, blend: alpha ? 'alpha' : 'add', spin: spark ? 0 : [-4, 4],
            stretch: spark ? 0.065 : 0, intensity: smoke ? 0.38 : alpha ? 0.95 : 2.4,
            solid: shard ? 'glass' : false, crowd: 1, linger: 0.15,
          });
          break;
        }
        case 'echo': {
          if (calm) break;
          const duration = e.life / 100;
          const { object, opacity } = fx.ghost(slab, { color, duration, opacity: 0.54, portrait: 0.69, intensity: 1.35 });
          const [x, y, z = -12] = e.offset;
          fx.tween(object.position, {
            x: object.position.x + x / 100, y: object.position.y + y / 100, z: object.position.z + z / 100,
            duration, ease: 'power2.out',
          });
          fx.tween(object.rotation, { z: object.rotation.z + e.twist * DEG, duration, ease: 'power1.out' });
          fx.tween(opacity, { value: 0, duration, ease: 'power1.in' });
          break;
        }
        case 'fracture': {
          const hit = ctx.pedestalTop.clone().add(new THREE.Vector3(e.x / 100, 0.016, e.z / 100));
          fx.crack(hit, { color, radius: e.radius / 100, duration: 0.6, intensity: calm ? 0.89 : 2.45, scale: 2.7 });
          break;
        }
        case 'shock': {
          const p = ctx.pedestalTop.clone().add(new THREE.Vector3(e.x / 100, 0.024, e.z / 100));
          const f = e.power;
          fx.shockwave(p, { radius: 1.05 + f, intensity: 1.9, color, duration: 0.31 + f * 0.09, facing: 'y', thickness: 0.054 });
          fx.pedestalKick(6 * f, 0.61);
          fx.shake(0.17 * f);
          if (f >= 1 && !calm) {
            fx.gust(p, 2.6 * f, 2.5);
            fx.shock(p, { strength: 0.009 * f, duration: 0.4, radius: 0.43 });
            fx.hitStop(Math.min(0.05, 0.032 * f), 0.13);
          }
          break;
        }
        case 'pulse': {
          const p = point(e.point);
          fx.shockwave(p, { color, radius: e.size / 100, duration: 0.42, intensity: 1.65, thickness: 0.048, facing: 'camera' });
          fx.burst({ at: p, count: 1, color, size: Math.min(0.54, e.size / 180), life: 0.29, intensity: 4, shape: 'star', spin: 1.4 });
          break;
        }
        case 'bolt':
          fx.bolt(point(e.a), point(e.b), { color, width: e.power * 0.026, jitter: 0.095, intensity: 3, duration: 0.23, branches: calm ? 0 : 2 });
          break;
      }
    }, [], t);
  }
}

export function production(score: Take, tier: Tier, opening?: Opening): { fn: EntranceFn; shot: EntranceShot } {
  const take = opening ? sequence(score, opening) : score;
  const fn: EntranceFn = (ctx, tl) => {
    // Keep the portrait legible under the signature's original full-screen flashes.
    ctx.fx.flashGain = ctx.sm.rig.calm ? 0 : tier === 'epic' ? 0.38 : tier === 'rare' ? 0.28 : 0.2;
    if (opening) {
      const props = rig(ctx, tl);
      opening.build(props);
      props.finish();
    }
    perform(ctx, tl, take, tier, opening?.lead ?? 0);
    lightAndSound(ctx, tl, take, tier);
    accents(ctx, tl, take);
  };
  return { fn, shot: camera(take, tier) };
}
