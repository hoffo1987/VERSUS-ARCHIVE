import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import { enterFrom, reveal, settle } from '../choreo';
import { cinematicProps, cutscene, orbit, SHOT } from '../cutscene';
import { overlayRoot } from '../cutscene/overlay';
import { createAvenue } from './incursion/avenue';
import { createCountershot } from './incursion/countershot';
import { createEye } from './incursion/eye';
import { createDebris } from './incursion/debris';
import { createFigure } from './incursion/figure';
import { createStreet } from './incursion/street';
import { createAfterglow, createSun } from './incursion/sun';
import { createWorlds } from './incursion/worlds';
import { performanceAt, SHOT_TIME } from './incursion/blocking';

const { STREET, FIST, BOOTS, RISE, REVERSE, IRIS, EYES, IGNITION, OPEN, REACH, CONTACT, PINCH, WEIGHT, FAIL, RELEASE,
  PUSH, RETURN, LAND, END } = SHOT_TIME;
const SUN = '#FFCE72';
const CORE = '#FFF1CE';
const BLUE = '#659CFF';

// Keep the vault *outside* both the forward and reverse frusta, including
// the wide orbital establishing shot. Its hidden props would otherwise
// compile on the first frame even behind the opaque planetary backdrop.
// The human figure and the worlds occupy mutually exclusive sets.
const Y = 31;
const Z = -24;
const S = 0.42;
const smooth = THREE.MathUtils.smoothstep;
const centre: [number, number, number] = [0, Y, Z];

// Stage exactly the meshes that will be drawn. A prepared draw keeps them
// detached, including cloth and skeleton state, until EntranceDirector
// activates its own scope. There is no global cache of live actors.
const props = cinematicProps((fx) => {
  const room = fx.add(new THREE.Group());
  room.name = 'incursion';
  room.scale.setScalar(S);
  room.visible = false;
  room.position.set(0, Y, Z);
  const space = new THREE.Group();
  const city = new THREE.Group();
  const macro = new THREE.Group();
  room.add(space, city, macro);
  const worlds = createWorlds(fx, space);
  // Let the first shot compile while the director stages the street.
  if (fx.vfx.onStageEffects) fx.vfx.onStageEffects([space]);
  else void fx.vfx.rm.precompile(space, fx.vfx.sm.scene, fx.camera, 'current', true)
    .catch((error) => console.warn('[golden-void] orbital warm-up', error));
  const debris = createDebris(fx, city);
  const reverse = createCountershot(fx, city);
  const eye = createEye(fx, macro);
  const avenue = createAvenue(fx, city);
  const street = createStreet(fx, city);
  const figure = createFigure(fx, city);
  const sun = createSun(fx, room);
  return { room, space, city, macro, worlds, debris, reverse, eye, avenue, street, figure, sun };
});

const goldenVoid: CinematicDef = {
  id: 'golden-void',
  title: 'TRA DUE MONDI',
  subtitle: 'Sentry — La forza di un milione di soli',
  owner: 'sentry',
  titleAt: LAND,
  prepare: props,
  fn(ctx, tl) {
    const { fx, rest, slab, pedestalTop: p } = ctx;
    const c = cutscene(ctx, tl, { calibrated: 'canonical' });
    const { room, space, city, macro, worlds, debris, reverse, eye, avenue, street, figure, sun } = props(fx);
    // Standalone playback has no ShaderGate. Use the same sliced compiler
    // while the camera is still on the table and on the two worlds.
    if (!fx.vfx.onStageEffects) {
      // Keep the first pipeline by itself. The rest can be compiled during
      // the approach. Never enqueue more draws for a skipped performance.
      const warm = (object: THREE.Object3D) => {
        if (fx.isDisposed) return;
        void ctx.vfx.rm.precompile(object, ctx.sm.scene, fx.camera, 'current', true)
          .catch((error) => console.warn('[golden-void] shader warm-up', error));
      };
      tl.call(() => warm(room), [], 0.21);
      tl.call(() => warm(slab.group), [], PUSH + 0.92);
    }
    const echo = createAfterglow(fx, rest.position);

    // The projected point between the two horizons matches the solar core
    // above the pavement. Keep both sets on the hit-stop / slow-motion clock.
    const playhead = { t: 0 };
    const { rig } = ctx.sm;
    const oldFocus = rig.focusDistance, oldAperture = rig.aperture;
    let refocus = false;
    fx.onDispose(() => ctx.vfx.rm.setLens(oldFocus, 2, oldAperture));
    tl.set(room, { visible: true }, 0);
    tl.to(playhead, { t: RETURN, duration: RETURN, ease: 'none' }, 0);
    tl.set(room, { visible: false }, RETURN);
    fx.onUpdate((dt) => {
      const t = playhead.t;
      if (t <= 0) return;
      // The game also drives this lens after the frame. Snap focus at the
      // edit itself, then follow the dolly as the subject changes distance.
      if (!refocus) ctx.vfx.rm.setLens(rig.focusDistance, dt, rig.aperture);
      refocus = false;
      if (!room.visible) return;
      const insert = t >= PINCH && t < WEIGHT;
      const horizon = insert || t >= PUSH;
      space.visible = t < STREET || horizon;
      macro.visible = t >= IRIS && t < EYES;
      city.visible = !space.visible && !macro.visible;
      // No jump in cloth inertia or rubble trajectories during the cutaway.
      const pose = performanceAt(t);
      const hands = t >= STREET && t < PUSH ? figure(t, pose) : null;
      if (macro.visible) {
        eye(t);
        sun(t, 0, 0, null, 0, false);
        return;
      }
      if (space.visible) {
        const push = smooth(t, PUSH + 0.63, RETURN - 0.16);
        const gap = insert ? 0.38 - smooth(t, PINCH, WEIGHT + 0.1) * 0.303
          : horizon ? 0.077 + push * 1.53 : 1.81 - 1.49 * smooth(t, -0.5, STREET + 0.38);
        const energy = insert ? 0.14 + 0.32 * smooth(t, PINCH, WEIGHT)
          : horizon ? 0.69 + (1 - push) * 0.63 : 0;
        worlds(t, gap, energy, push, horizon);
        sun(t, 0, 0, null, push, horizon, insert);
        return;
      }
      const { heat, load, lift, strain } = pose;
      const light = 0.13 + 0.16 * heat + 0.27 * load - 0.24 * strain;
      reverse(t);
      avenue(t, light, t >= OPEN && (t < WEIGHT || t >= RELEASE));
      street(t, light);
      debris(t, lift, 1.85);
      sun(t, heat, load * (1 - 0.32 * strain), hands, lift);
    });

    const shift = ctx.sm.rig.lensShift;
    const aspect = fx.camera.aspect * (1 - 2 * Math.abs(shift));
    if (shift) overlayRoot(fx).style[shift < 0 ? 'right' : 'left'] = `${200 * Math.abs(shift)}vw`;
    const narrow = Math.min(1, aspect / 0.88);
    function shot(distance: number, fov: number, y: number, yaw = 0, pitch = 0, z = 0, x = 0, aperture = 0.21) {
      const cam = orbit({ target: [S * x, Y + y * S, Z + z * S], dist: S * distance, fov, yaw, pitch });
      return { ...cam, fit: 0, aperture };
    }
    function cut(t: number, from: ReturnType<typeof shot>, to: ReturnType<typeof shot>, end: number,
      roll = 0, finishRoll = 0, ease = 'sine.inOut') {
      tl.call(() => {
        rig.cut(from, { roll });
        const [x, y, z] = from.target;
        const [u, v, w] = from.position;
        ctx.vfx.rm.setLens(Math.hypot(u - x, v - y, w - z), 2, from.aperture);
        refocus = true;
      }, [], t);
      c.move(t, to, end - t, ease);
      if (roll !== finishRoll) c.roll(t, finishRoll, end - t, 'sine.inOut');
    }
    const mobile = aspect < 1;
    const portraitFit = THREE.MathUtils.clamp(aspect / 1.35, 0.44, 1);
    const spread = Math.min(1, aspect / 1.38);
    // The safe width for the palm and face is the narrow *visible* gate.
    // The macro study has to fill even the area behind the gallery drawer.
    const actionFit = THREE.MathUtils.clamp(aspect / 1.4, 0.32, 1);
    const eyeGate = Math.max(1, fx.camera.aspect * (1 + 2 * Math.abs(shift)) / 1.85);
    const fullFigure = THREE.MathUtils.clamp(aspect / 0.79, 0.59, 1);
    c.begin({ duration: 0.28 });
    c.blackout(0, { exposure: 0.96, key: 0.04, ambience: 0.02, duration: 0.1 });
    tl.call(() => {
      fx.edgeGlow(SUN, 0, 0.12);
      fx.post('vignette', 0.66, 0.26);
      fx.post('saturation', 1.01, 0.28);
      fx.post('bloomStrength', 0.55, 0.22);
      fx.sfx('mythic_rumble', { rate: 0.66, volume: 0.52, duration: 2.5 });
    }, [], 0);
    // The two lit continents approach. The roll becomes almost vertical on phones.
    cut(0, shot(mobile ? 16.3 : 15.1, 45, 0, -3, 2), shot(9.27, 38, 0), STREET,
      mobile ? 1.41 : 0.023, mobile ? 1.57 : 0.24, 'power1.in');
    c.caption(1.59, { speaker: 'Void', line: 'Quale dei due salverai?', cps: 18, hold: 2.45, color: '#FB6C54' });
    tl.call(() => fx.sfx('mythic_void', { rate: 0.64, volume: 0.43, duration: 3.64 }), [], 1.56);

    // From his lowered gaze to the glove tightening below the hip.
    cut(STREET, shot(1.16, 26 / portraitFit, -0.215, -24, 6, 0.123, -0.06, 1.29),
      shot(0.97, 20 / portraitFit, -0.19, 9, -4, 0.13, 0, 1.59), FIST, 0.038, -0.025);
    tl.call(() => fx.sfx('mythic_timestop', { rate: 0.64, volume: 0.22, duration: 2.19 }), [], STREET + 0.27);
    cut(FIST, shot(0.983, 23.6 / portraitFit, -0.998, -27, 5, 0.224, -0.219, 1.1),
      shot(0.849, 17.4 / portraitFit, -0.839, -44, -8, 0.214, -0.151, 1.41), BOOTS - 0.29, -0.079, 0.018);
    tl.call(() => {
      fx.sfx('mythic_sword_draw', { rate: 0.48, volume: 0.28, duration: 1.16 });
      fx.sfx('mythic_rumble', { rate: 0.57, volume: 0.26, duration: 4.13 });
    }, [], FIST + 0.28);
    tl.call(() => fx.sfx('clash_crack', { rate: 0.59, volume: 0.23 }), [], BOOTS - 0.4);

    // Keep the eye just above the puddle. The boots and their contact shadows separate first.
    cut(BOOTS, shot(1.46 / narrow, 28, -1.692, 14, -1.1, 0.045, 0, 0.87),
      shot(2.77 / narrow, 32, -1.448, -3.4, -5.3, 0.06, -0.162, 0.56), REVERSE, 0.029, -0.026);
    tl.call(() => {
      fx.shake(0.11);
      fx.sfx('mythic_wings', { volume: 0.38, rate: 0.68 });
      fx.sfx('mythic_glass', { volume: 0.23, rate: 0.71, duration: 1.48 });
    }, [], RISE);
    // See what he sees. Carry the curve of the receding daylight through
    // the cut onto the cornea. Keep the cloth moving off camera.
    const rearFit = Math.max(0.65, narrow);
    cut(REVERSE, shot(2.68 / rearFit, 43, 0.32, 173, -8, 0, -0.127),
      shot(1.97 / rearFit, 38, 0.331, 184, -8, 0, -0.037), IRIS, 0.054, -0.012, 'sine.out');
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.21, rate: 0.49 });
      fx.sfx('mythic_thunder', { volume: 0.27, rate: 0.55, duration: 3.22 });
    }, [], REVERSE);
    cut(IRIS, shot(2.04, 21.3 / eyeGate, -0.019, -6, -2, -0.036, mobile ? -0.004 : -0.062, 1.8),
      shot(1.81, 14.2 / eyeGate, 0.002, 2.3, -1.1, -0.018, -0.012, 1.75), EYES, 0.066, -0.033, 'power1.inOut');
    tl.call(() => fx.sfx('mythic_charge', { rate: 0.77, volume: 0.48, duration: 3.77 }), [], EYES - 0.98);
    cut(EYES, shot(1.04, 21 / portraitFit, 0.203, -11, -3, 0.14, 0, 1.35),
      shot(0.94, 12 / portraitFit, 0.236, 2, 0, 0.14, 0, 1.73), OPEN, -0.042, 0);
    c.caption(IGNITION - 0.67, { speaker: 'Sentry', line: 'Tutti e due.', cps: 19, hold: 1.48 });
    tl.call(() => {
      fx.sfx('mythic_star', { rate: 1.09, volume: 0.41 });
      fx.post('bloomStrength', 0.55, 0.19);
    }, [], IGNITION);

    // Weightless drift, then he has to lock both arms against the pressure.
    cut(OPEN, shot(2.84 / narrow, 34, -0.05, 19, -10),
      shot(5.42 / fullFigure, 40, -0.637, -8, 2), REACH, -0.062, 0, 'power2.out');
    tl.call(() => {
      fx.flash(CORE, 0.072, 0.19);
      fx.sfx('card_whoosh', { rate: 0.52, volume: 0.48 });
      fx.sfx('vfx_aura', { volume: 0.36, rate: 0.73 });
    }, [], OPEN);
    c.move(REACH, shot(4.45 / Math.max(0.47, Math.min(1, aspect / 1.18)), 42, -0.492, 3, -6), PINCH - REACH, 'sine.inOut');
    tl.call(() => fx.sfx('mythic_charge', { rate: 1.14, volume: 0.51, duration: 2.14 }), [], REACH);
    c.ramp(CONTACT - 0.11, 0.44, { in: 0.1, hold: 0.29, out: 0.16 });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.65, rate: 0.72 });
      fx.sfx('mythic_thunder', { volume: 0.41, rate: 0.73, duration: 3.78 });
      fx.shake(0.29);
      fx.hitStop(0.064, 0.1);
      fx.post('bloomStrength', ctx.vfx.rm.backend === 'webgl2' ? 0.14 : 0.34, 0.11);
    }, [], CONTACT);

    // Show the last sliver of light disappearing. Match the darkening gap
    // to the face and the drop of his shoulders, then pull out on extension.
    cut(PINCH, shot(12.66, 39, 0), shot(8.69, 32, 0), WEIGHT, 1.37, Math.PI / 2, 'sine.in');
    tl.call(() => fx.sfx('mythic_void', { rate: 0.69, volume: 0.34, duration: 2.32 }), [], PINCH);
    cut(WEIGHT, shot(1.28, 17.8 / actionFit, 0.139, -17, -2, 0.33, -0.255, 0.38),
      shot(1.177, (16.1 + (1 - actionFit) * 2.45) / actionFit, -0.046, -11, -0.51, 0.352, -0.281, 0.59), FAIL, 0.048, -0.018, 'sine.inOut');
    // Do not reset the lens as he loses his grip. Catch the arm on its
    // way down, then push past it while the face turns back into the key.
    c.move(FAIL, shot(1.041, 18.9 / portraitFit, -0.018, -13.1, -2.4, 0.122, -0.056, 1.23),
      RELEASE - FAIL, 'sine.inOut');
    c.roll(FAIL, 0.025, RELEASE - FAIL, 'sine.inOut');
    tl.call(() => fx.sfx('mythic_rumble', { rate: 0.76, volume: 0.49, duration: 3.77 }), [], WEIGHT);
    tl.call(() => {
      fx.sfx('mythic_wings', { rate: 0.61, volume: 0.45 });
      fx.sfx('vfx_cosmic', { rate: 0.89, volume: 0.52, duration: 1.86 });
    }, [], RELEASE);
    const heelRoom = 0.242 * (1 - smooth(aspect, 0.46, 0.71));
    cut(RELEASE, shot(3.08 / spread, 41, -0.035, 19, -10),
      shot(1.928 / spread, 37.5, 0.512 - heelRoom, -4.1, -11.2), PUSH - 0.21, -0.054, 0);
    c.move(PUSH - 0.21, shot(1.836 / spread, 37.4, 0.561 - heelRoom, -3.72, -11.5), 0.21, 'sine.out');

    // The human silhouette is absent at this scale. Light reaches the cloud
    // decks, stops their approach, and runs over their surface in waves.
    cut(PUSH, shot(9.25, 33, 0), shot(14.5, 42, 0), RETURN, Math.PI / 2, Math.PI / 2);
    c.flare(PUSH, centre, { color: CORE, width: 4.68, height: 0.19, in: 0.13, out: 1.68, peak: 0.47 });
    tl.call(() => {
      fx.sfx(ctx.character.vfx.sfxKey, { volume: 0.72, rate: 0.79 });
      fx.shake(0.28);
      fx.shock(centre, { strength: 0.034, duration: 0.71, radius: 1.3 });
    }, [], PUSH);
    tl.call(() => {
      fx.sfx('mythic_star', { volume: 0.27, rate: 0.68 });
      fx.sfx('mythic_portal', { volume: 0.29, rate: 0.55 });
    }, [], PUSH + 2.54);

    // V. Match the solar core to the pedestal and drive the card out of it.
    tl.call(() => ctx.sm.rig.cut(SHOT.hero({ yaw: -18, dist: 4.7, pitch: -12, fov: 43 }), { roll: -0.05 }), [], RETURN);
    c.move(RETURN, SHOT.hero({ yaw: -5, dist: 3.92, pitch: -6, fov: 42 }), LAND - RETURN, 'sine.inOut');
    c.roll(RETURN, 0, LAND - RETURN, 'sine.inOut');
    c.lightsUp(RETURN, { duration: 0.32, ambience: 0.3, key: 1.27 });
    c.flare(RETURN, rest.position, { width: 9, height: 0.65, color: CORE, peak: 0.8, out: 0.19 });
    tl.fromTo(echo.disk.scale, { x: 0.7, y: 0.7 }, { x: 2.75, y: 2.75, duration: 0.39, ease: 'power2.out' }, RETURN);
    tl.to(echo.power, { value: 0.87, duration: 0.1 }, RETURN);
    tl.to(echo.power, { value: 0, duration: 1.11, ease: 'power2.inOut' }, LAND);
    tl.set(echo.disk, { visible: false }, LAND + 1.11);
    reveal(ctx, tl, RETURN);
    enterFrom(ctx, tl, RETURN, { offset: [0, 0.14, -1.04], rot: [0.23, -1.53, -0.14], scale: 0.08,
      duration: LAND - RETURN, ease: 'power2.out', rotEase: 'power2.out' });
    tl.call(() => {
      fx.flash(CORE, 0.23, 0.28);
      fx.light([0, 2, -1.48], { color: SUN, intensity: 30, distance: 7, duration: 0.65 });
      fx.pedestalGlow(SUN, 4, 0.2);
      fx.sfx('vfx_aura', { volume: 0.36, rate: 0.92 });
      fx.burst({ at: [0, 1.52, -0.91], count: 260, spread: 0.22, velocity: { radial: [1.2, 6], swirl: [0, 1] },
        size: [0.013, 0.036], shape: 'spark', life: [0.35, 1.15], drag: 2, color: [CORE, SUN, BLUE], intensity: 3, stretch: 0.035 });
    }, [], RETURN);
    c.heroFrame(LAND, { color: SUN, freeze: 0.065, flash: 0.045, sweep: false, flare: false });
    c.tableQuake(LAND, { height: 0.16, tilt: 0.11, stagger: 0.018 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.81, rate: 0.71 });
      fx.shake(0.19);
      fx.shockwave([p.x, p.y + 0.015, p.z], { facing: 'y', radius: 6, duration: 0.82, color: BLUE, thickness: 0.018, intensity: 1.6 });
      slab.pulse(2.2, 0.65);
    }, [], LAND);
    c.move(LAND + 0.09, SHOT.mythic(), END - LAND - 0.16, 'sine.inOut');
    settle(ctx, tl, END - 0.2, 0.2);
  },
};

export default goldenVoid;
