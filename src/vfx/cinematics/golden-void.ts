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
import { loadFoley, soundtrack } from './incursion/foley';
import { createSpray } from './incursion/spray';
import { createPuddles } from './incursion/puddles';
import { createStreet } from './incursion/street';
import { createEclipse } from './incursion/eclipse';
import { createSun } from './incursion/sun';
import { createWorlds } from './incursion/worlds';
import { SETTLE } from './incursion/kinematics';
import { performanceAt, SHOT_TIME } from './incursion/blocking';

const { STREET, FIST, BOOTS, RISE, REVERSE, IRIS, EYES, IGNITION, OPEN, REACH, CONTACT, PINCH, WEIGHT, FAIL, RELEASE,
  PUSH, RETURN, LAND, END } = SHOT_TIME;
const SUN = '#FFCE72';
const CORE = '#FFF1CE';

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
  const warm = (object: THREE.Object3D, graph: 'current' | 'normals' = 'current') => {
    if (fx.isDisposed) return;
    void fx.vfx.rm.precompile(object, fx.vfx.sm.scene, fx.camera, graph, true)
      .catch((error) => console.warn('[golden-void] shader warm-up', error));
  };
  // Let the first shot compile while the director stages the street.
  if (fx.vfx.onStageEffects) fx.vfx.onStageEffects([space]);
  else warm(space);
  const debris = createDebris(fx, city);
  const reverse = createCountershot(fx, city);
  const eye = createEye(fx, macro);
  const paving = new THREE.Group();
  city.add(paving);
  const puddles = createPuddles(fx, paving);
  const avenue = createAvenue(fx, city, paving, puddles.lamp.value);
  const street = createStreet(fx, paving, puddles);
  const figure = createFigure(fx, city, puddles.reflect);
  const spray = createSpray(fx, city);
  const sun = createSun(fx, room);
  const eclipse = createEclipse(fx);
  // The head, hands, hair and cloth each deform independently in the
  // opaque pre-pass. Stage them off camera, even on a prepared draw.
  if (!fx.vfx.onStageEffects) warm(room);
  if (fx.vfx.rm.ultra) warm(city, 'normals');
  return { room, space, city, macro, worlds, debris, reverse, eye, avenue, street, figure, sun, spray, eclipse, warm };
});

const goldenVoid: CinematicDef = {
  id: 'golden-void',
  title: 'TRA DUE MONDI',
  subtitle: 'Sentry — La forza di un milione di soli',
  owner: 'sentry',
  titleAt: LAND,
  titleLayout: 'letterbox',
  soundtrack,
  prepare: props,
  fn(ctx, tl) {
    const { fx, rest, slab, pedestalTop: p } = ctx;
    if (ctx.character.id !== 'sentry' || !soundtrack.hasEffects(fx.vfx.audio)) loadFoley(fx.vfx.audio);
    const c = cutscene(ctx, tl, { calibrated: 'canonical' });
    const { room, space, city, macro, worlds, debris, reverse, eye, avenue, street, figure, sun, spray, eclipse, warm } = props(fx);
    // Prime the landing during the unobstructed return to orbit.
    if (!fx.vfx.onStageEffects) {
      tl.call(() => warm(slab.group), [], PUSH + 0.92);
      tl.call(() => warm(eclipse.set), [], PUSH + 1.33);
    }
    eclipse.halo.position.copy(rest.position);
    eclipse.halo.position.z -= 0.42;
    eclipse.waves.position.set(p.x, p.y + 0.014, p.z);

    // The projected point between the two horizons matches the solar core
    // above the pavement. Keep both sets on the hit-stop / slow-motion clock.
    const playhead = { t: 0 };
    const { rig } = ctx.sm;
    const oldFocus = rig.focusDistance, oldAperture = rig.aperture;
    const shutter = ctx.vfx.rm.shutter;
    const exposure = shutter.strength;
    const oldForeground = ctx.vfx.rm.holdForeground;
    let refocus = false;
    fx.onDispose(() => {
      shutter.strength = exposure;
      ctx.vfx.rm.holdForeground = oldForeground;
      ctx.vfx.rm.setLens(oldFocus, 2, oldAperture);
    });
    tl.set(room, { visible: true }, 0);
    tl.to(playhead, { t: RETURN, duration: RETURN, ease: 'none' }, 0);
    tl.set(room, { visible: false }, RETURN);
    fx.onUpdate((dt) => {
      const t = playhead.t;
      if (t <= 0) return;
      // Keep subpixel hair in the focal plane during the close passes.
      ctx.vfx.rm.holdForeground = (t >= STREET && t < FIST) || (t >= REVERSE && t < IRIS)
        || (t >= EYES && t < OPEN) || (t >= WEIGHT && t < PUSH);
      // Shorten the exposure as the fingertips enter the foreground.
      // Preserve the player's blur setting, including a disabled shutter.
      shutter.strength = t >= WEIGHT && t < RELEASE ? exposure * 0.43 : exposure;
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
      // Start the cloth and hair while the planets still fill the frame.
      // Spread the initial settling over real steps instead of integrating
      // an entire gust on the first frame of the close-up.
      const pose = performanceAt(t);
      const hands = t >= SETTLE && t < PUSH ? figure(t, pose) : null;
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
      spray(t);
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
    // Preserve the arc of the arms without driving a long lens through
    // the pavement on a tall display. In portrait, share the extra field
    // between focal length and dolly distance to show both heels as well.
    const gate = Math.min(1, aspect / 1.38, 0.317 + 0.683 * smooth(aspect, 0.57, 1.04));
    const safePitch = (d: number, y: number, angle: number) =>
      Math.max(angle, THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, (-1.47 - y) / d))));
    function upward(d: number, fov: number, y: number, yaw: number, pitch: number, x: number) {
      const dolly = d / gate ** 0.75;
      const lens = Math.atan(Math.tan(fov * Math.PI / 360) / gate ** 0.25) * 360 / Math.PI;
      return shot(dolly, lens, y, yaw, safePitch(dolly, y, pitch), 0, x);
    }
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
    tl.call(() => fx.sfx('incursion_avenue', { volume: 0.39 }), [], STREET - 0.69);
    tl.call(() => fx.sfx('incursion_pulse', { volume: 0.45 }), [], FIST - 1.35);
    const cheek = THREE.MathUtils.smoothstep(aspect, 0.46, 1.5);
    cut(STREET, shot(1.114, 23.1 / portraitFit, -0.211, -20.4, 8, 0.12, -0.061 - cheek * 0.034, 1.52),
      shot(0.958, 17.29 / portraitFit, -0.209, -12.1, 4.1, 0.13, -0.049 - cheek * 0.035, 1.925), FIST, 0.019, -0.028);
    tl.call(() => fx.sfx('mythic_timestop', { rate: 0.64, volume: 0.22, duration: 2.19 }), [], STREET + 0.27);
    cut(FIST, shot(0.983, 24.2 / portraitFit, -1.014, -31, 4, 0.224, -0.219, 1.1),
      shot(0.805, 15.41 / portraitFit, -0.869, -46.6, -8.97, 0.146, -0.151, 1.71), BOOTS - 0.22, -0.079, 0.063);
    tl.call(() => fx.sfx('incursion_leather', { volume: 0.58 }), [], FIST + 0.16);
    tl.call(() => {
      fx.sfx('mythic_sword_draw', { rate: 0.48, volume: 0.14, duration: 1.16 });
      fx.sfx('mythic_rumble', { rate: 0.57, volume: 0.26, duration: 4.13 });
    }, [], FIST + 0.28);
    tl.call(() => fx.sfx('clash_crack', { rate: 0.59, volume: 0.23 }), [], BOOTS - 0.4);

    // Keep the eye just above the puddle. The boots and their contact shadows separate first.
    // Pulling back in portrait must not lower the lens through the road.
    // Keep the vertical component of the orbit independent of the gate.
    const lowAngle = (deg: number) => THREE.MathUtils.radToDeg(Math.asin(narrow * Math.sin(THREE.MathUtils.degToRad(deg))));
    cut(BOOTS, shot(1.46 / narrow, 28, -1.692, 14, lowAngle(-1.1), 0.045, 0, 0.87),
      shot(2.77 / narrow, 32, -1.448, -3.4, lowAngle(-5.3), 0.06, -0.162, 0.56), REVERSE, 0.029, -0.026);
    tl.call(() => {
      fx.shake(0.11);
      fx.sfx('mythic_wings', { volume: 0.24, rate: 0.68 });
      fx.sfx('mythic_glass', { volume: 0.16, rate: 0.71, duration: 1.48 });
    }, [], RISE);
    tl.call(() => fx.sfx('incursion_water', { volume: 0.66 }), [], RISE + 0.21);
    tl.call(() => fx.sfx('incursion_cloth', { volume: 0.5, pan: 0.21 }), [], RISE + 0.34);
    // See what he sees. Carry the curve of the receding daylight through
    // the cut onto the cornea. Keep the cloth moving off camera.
    const rearFit = Math.max(0.65, narrow);
    cut(REVERSE, shot(2.62 / rearFit, 43, 0.206, 173, -8, 0, -0.099),
      shot(1.978 / rearFit, 37.46, 0.187, 179.1, -8, 0, -0.008), IRIS, 0.054, -0.012, 'sine.out');
    tl.call(() => {
      fx.sfx('incursion_cloth', { volume: 0.61, pan: -0.24, delay: 0.07 });
      fx.sfx('mythic_thunder', { volume: 0.25, rate: 0.55, duration: 3.22 });
    }, [], REVERSE);
    cut(IRIS, shot(2.04, 21.3 / eyeGate, -0.019, -6, -2, -0.036, mobile ? -0.004 : -0.062, 1.8),
      shot(1.81, 14.2 / eyeGate, 0.002, 2.3, -1.1, -0.018, -0.012, 1.75), EYES, 0.066, -0.033, 'power1.inOut');
    tl.call(() => fx.sfx('incursion_pulse', { volume: 0.72 }), [], IRIS + 0.2);
    tl.call(() => fx.sfx('incursion_pulse', { volume: 0.62 }), [], IRIS + 1.11);
    tl.call(() => fx.sfx('mythic_charge', { rate: 0.77, volume: 0.35, duration: 3.77 }), [], EYES - 0.48);
    tl.call(() => fx.sfx('incursion_corona', { volume: 0.31 }), [], EYES + 0.06);
    // Stay on the near eye while he turns into the light. The higher
    // target halfway through the answer keeps the lips inside the gate.
    cut(EYES, shot(1.032, 18.86 / portraitFit, 0.218, -12.1, -3.18, 0.143, -0.009, 1.457),
      shot(0.821, 11.44 / portraitFit, 0.207, -20.4, -7.76, 0.125, 0.051, 1.67), OPEN, -0.064, -0.057);
    c.caption(IGNITION - 0.67, { speaker: 'Sentry', line: 'Tutti e due.', cps: 19, hold: 1.48 });
    tl.call(() => {
      fx.sfx('mythic_star', { rate: 1.09, volume: 0.41 });
      fx.post('bloomStrength', 0.55, 0.19);
    }, [], IGNITION);

    // Weightless drift, then he has to lock both arms against the pressure.
    cut(OPEN, shot(2.84 / narrow, 34, -0.05, 19, -10),
      shot(6.48 / fullFigure, 43.27, -0.965, -10.71, safePitch(6.48 / fullFigure, -0.965, -4.13)), REACH, -0.062, 0, 'power2.out');
    tl.call(() => {
      fx.flash(CORE, 0.072, 0.19);
      fx.sfx('card_whoosh', { rate: 0.52, volume: 0.48 });
      fx.sfx('vfx_aura', { volume: 0.36, rate: 0.73 });
    }, [], OPEN);
    const climb = 4.52 / THREE.MathUtils.clamp(aspect / 1.18, 0.47, 1);
    c.move(REACH, shot(climb, 43, -0.359, 4, safePitch(climb, -0.359, -10.3)), PINCH - REACH, 'sine.inOut');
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
    tl.call(() => fx.sfx('incursion_pressure', { volume: 0.39 }), [], PINCH - 0.49);
    tl.call(() => fx.sfx('mythic_void', { rate: 0.69, volume: 0.27, duration: 2.32 }), [], PINCH);
    // Track his palm and the closest eye as a pair. Follow the wrist
    // down, then pass it as the face turns back into the key.
    const extraRoom = (1 - actionFit) * 4.7;
    cut(WEIGHT, shot(1.136, (14.73 + extraRoom) / actionFit, 0.108, -17.4, -1.34, 0.317, -0.271, 0.29),
      shot(1.113, (13.43 + extraRoom) / actionFit, -0.064, -14.5, -1.11, 0.362, -0.318, 0.38), FAIL, 0.052, -0.018);
    c.move(FAIL, shot(0.991, (13.61 + extraRoom) / portraitFit, 0.014, -12.78, -1.04, 0.145, -0.049, 1.33),
      RELEASE - FAIL, 'sine.inOut');
    c.roll(FAIL, 0.025, RELEASE - FAIL, 'sine.inOut');
    tl.call(() => fx.sfx('incursion_corona', { volume: 0.49, pan: -0.29 }), [], WEIGHT - 0.41);
    tl.call(() => fx.sfx('mythic_rumble', { rate: 0.76, volume: 0.39, duration: 3.77 }), [], WEIGHT);
    tl.call(() => fx.sfx('incursion_pulse', { volume: 0.52 }), [], FAIL + 0.64);
    tl.call(() => fx.sfx('incursion_cloth', { volume: 0.55 }), [], RELEASE + 0.35);
    tl.call(() => fx.sfx('incursion_corona', { volume: 0.41, pan: 0.15 }), [], RELEASE + 0.68);
    tl.call(() => {
      fx.sfx('mythic_wings', { rate: 0.61, volume: 0.45 });
      fx.sfx('vfx_cosmic', { rate: 0.89, volume: 0.52, duration: 1.86 });
    }, [], RELEASE);
    const heelRoom = 0.486 * (1 - smooth(aspect, 0.57, 0.835));
    cut(RELEASE, upward(2.48, 42.4, 0.011, 14, -15.86, -0.046),
      upward(1.839, 32.92, 0.481 - heelRoom, -4.75, -4.86, 0.014), PUSH - 0.46, -0.061, -0.041);
    c.move(PUSH - 0.46, upward(1.587, 39.35, 0.58 - heelRoom, -11.37, -12.64, 0.022), 0.46, 'sine.inOut');
    c.roll(PUSH - 0.46, -0.058, 0.46, 'sine.inOut');

    // The human silhouette is absent at this scale. Light reaches the cloud
    // decks, stops their approach, and runs over their surface in waves.
    cut(PUSH, shot(9.25, 33, 0), shot(14.5, 42, 0), RETURN, Math.PI / 2, Math.PI / 2);
    tl.call(() => fx.sfx('incursion_pressure', { volume: 0.56 }), [], PUSH - 0.27);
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
    const arrival = { ...SHOT.hero({ yaw: -16, dist: 4.69, pitch: -9.1, fov: 43, target: [0, 1.44, -0.55] }),
      aperture: 0.41, fit: 0.4 };
    const pedestal = { ...SHOT.hero({ yaw: -2, dist: 4.06, pitch: 4.1, fov: 43, target: [0, 1.268, -0.55] }),
      aperture: 0.356, fit: 0.4 };
    cut(RETURN, arrival, pedestal, LAND, -0.042, 0);
    c.lightsUp(RETURN, { duration: 0.35, ambience: 0.29, key: 1.19 });
    c.flare(RETURN, rest.position, { width: 9, height: 0.28, color: CORE, peak: 0.56, out: 0.21 });
    tl.set(eclipse.set, { visible: true }, RETURN);
    tl.to(eclipse.time, { value: END - RETURN, ease: 'none', duration: END - RETURN }, RETURN);
    tl.fromTo(eclipse.halo.scale, { x: 0.12, y: 0.12 }, { x: 1.143, y: 1.143, duration: 0.69, ease: 'power2.out' }, RETURN);
    tl.fromTo(eclipse.halo.rotation, { z: -0.351 }, { z: 0.215, duration: 1.87, ease: 'sine.out' }, RETURN);
    tl.set(eclipse.set, { visible: false }, LAND + 1.81);
    reveal(ctx, tl, RETURN);
    enterFrom(ctx, tl, RETURN, { offset: [0, 0.14, -1.04], rot: [0.23, -1.53, -0.14], scale: 0.08,
      duration: LAND - RETURN, ease: 'power2.out', rotEase: 'power2.out' });
    tl.call(() => {
      fx.flash(CORE, 0.136, 0.24);
      fx.light([0, 2, -1.48], { color: SUN, intensity: 30, distance: 7, duration: 0.65 });
      fx.pedestalGlow(SUN, 4, 0.2);
      fx.sfx('vfx_aura', { volume: 0.36, rate: 0.92 });
    }, [], RETURN);
    c.heroFrame(LAND, { color: SUN, freeze: 0.055, flash: 0.012, ring: false, sweep: false, flare: false });
    c.tableQuake(LAND, { height: 0.16, tilt: 0.11, stagger: 0.018 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.81, rate: 0.71 });
      fx.shake(0.19);
      fx.gust(p, 4.5, 5.4);
      slab.pulse(2.2, 0.65);
    }, [], LAND);
    c.move(LAND + 0.53, SHOT.mythic(), END - LAND - 0.59, 'sine.inOut');
    settle(ctx, tl, END - 0.2, 0.2);
  },
};

export default goldenVoid;
