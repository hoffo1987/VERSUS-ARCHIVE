import * as THREE from 'three/webgpu';
import { abs, atan, color, float, fract, mix, mx_noise_float, smoothstep, uniform, uv, vec3, length } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, solidMat } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  HI NO KOKYŪ // DANZA DEL DIO DEL FUOCO — Yoriichi Tsugikuni (Demon Slayer)  ~5.7 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  «SILENZIO»  Almost nothing. A single warm light in the dark; close on his hanafuda earrings
 *                (the rising sun over red rays) swinging gently, and the little wooden flute he carved for his
 *                brother turning in the air. One soft note. The caption, quiet: «Cosa pensi che sia la vita?»
 *  S2 0.95–1.70  «IL MONDO TRASPARENTE»  The vault drains of colour and every edge glows: he sees through
 *                bodies. His face hangs in the haze as a ghost of light; a heartbeat thumps twice through the
 *                room. Cut-in on his eyes: 透き通る世界.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.70–2.45  «AKATŌ»  Profile, close: his black Nichirin blade stands in front of the pedestal and turns
 *                scarlet from the guard to the point (赫刀), heat shimmer, sparks.
 *  S4 2.45–3.15  «HINOKAMI KAGURA»  Crane, straight down: the blade runs one perfect circle around the
 *                pedestal — the thirteen forms in a single unbroken ring — leaving a trail of fire that is drawn
 *                on the basalt as a sun. Cut-in on the Demon Slayer mark on his temple: 日の呼吸. Speed ramp as the
 *                circle closes.
 *  S5 3.15–3.75  «IL SOLE»  Worm's eye: the ring of fire rises around the camera and the flames gather into a
 *                sun above the pedestal; every slab on the table bows in the heat.
 *
 *  III · HERO FRAME
 *  S6 3.75–5.68  The sun comes down into the slab; the blade is gone; calm, embers drifting like snow. HERO
 *                FRAME + title at 4.3, the earring catches the light with a tiny clink. Nothing else: he has
 *                already won. Settle 5.46 → 5.68.
 *
 *  Source nods: the hanafuda earrings · the wooden flute (Michikatsu's) · «命を何だと思っている» to Muzan · the
 *  Transparent World · the black blade turned scarlet (赫刀) · Sun Breathing, all forms chained into one circle
 *  (the 13th form) · the Demon Slayer mark · his serene, effortless calm.
 */

const SCARLET = '#C62828';
const FLAME = '#FF5A1F';
const GOLD = '#F6C343';
const SUN_WHITE = '#FFF2C8';
const WARM = '#FFB067';

const T_GHOST = 0.95;
const T_EYES_CUT = 1.12;
const T_BEAT = 1.3;
const T_BLADE = 1.7;
const T_HEAT = 1.86;
const T_DANCE = 2.45;
const T_MARK_CUT = 2.5;
const T_CLOSE = 3.0;
const T_RISE = 3.15;
const T_SUN = 3.42;
const T_HERO_CUT = 3.75;
const T_LAND = 3.9;
const T_HERO = 4.3;
const T_EARRING = 4.78;
const T_SETTLE = 5.46;

/* Yoriichi's portrait (yoriichi-tsugikuni.webp, 640×768, face close-up). */
const EYES_FOCUS: readonly [number, number] = [0.45, 0.35];
const MARK_FOCUS: readonly [number, number] = [0.74, 0.42];
/* the same on the slab face (slab-local, cover-fit) */
const SLAB_EARRING: readonly [number, number] = [-0.309, -0.315];
const SLAB_MARK: readonly [number, number] = [0.219, 0.0];

/** The flame ring around the pedestal. */
const RING_R = 1.72;
const RING_Y = 0.36;
const BLADE_LEN = 1.36;

function hanafudaTexture(fx: FxScope): THREE.CanvasTexture {
  return canvasTex(
    { fx },
    (c, w, h) => {
      // the card
      c.fillStyle = '#F3E9D2';
      c.fillRect(0, 0, w, h);
      // red rays below the sun (vertical bands, as on the earrings)
      const bands = 7;
      for (let i = 0; i < bands; i++) {
        c.fillStyle = i % 2 === 0 ? '#C62828' : '#F3E9D2';
        c.fillRect((w * i) / bands, h * 0.46, w / bands + 1, h * 0.54);
      }
      // the rising sun
      c.fillStyle = '#B71C1C';
      c.beginPath();
      c.arc(w / 2, h * 0.3, w * 0.3, 0, Math.PI * 2);
      c.fill();
      // a horizon line and the frame
      c.fillStyle = '#2A1A10';
      c.fillRect(0, h * 0.44, w, h * 0.03);
      c.strokeStyle = '#2A1A10';
      c.lineWidth = 6;
      c.strokeRect(3, 3, w - 6, h - 6);
    },
    96,
    1.6,
  );
}

/** A black Nichirin blade that heats from the guard to the point (heat 0 → 1.25). */
function makeBlade(fx: FxScope): { mesh: THREE.Mesh; heat: THREE.UniformNode<'float', number> } {
  const heat = uniform(0);
  const t = fx.vfx.simTime;
  const v = uv().y;
  const across = uv().x;
  const glow = smoothstep(heat, heat.sub(0.28), v);
  const flicker = mx_noise_float(vec3(v.mul(14.0).sub(t.mul(6.0)), across.mul(3.0), 2.3)).mul(0.3).add(0.85);
  const edge = smoothstep(0.62, 0.98, across); // the cutting edge (hamon) catches the light
  const steel = color('#9AA4B0').mul(edge.mul(0.5)).add(color('#0E0F12'));
  const hot = mix(color(SCARLET), color('#FF8A4A'), edge).mul(3.2).mul(flicker).add(vec3(1, 0.9, 0.7).mul(edge.mul(glow).mul(1.4)));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  mat.colorNode = mix(steel, hot, glow);
  // a slender, slightly curved blade: a tapered plane bent along its length
  const geo = new THREE.PlaneGeometry(0.085, BLADE_LEN, 1, 24);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / BLADE_LEN + 0.5; // 0 at the guard, 1 at the point
    const x = pos.getX(i);
    const taper = y > 0.9 ? 1 - (y - 0.9) / 0.1 : 1;
    const curve = Math.pow(y, 2) * 0.06;
    pos.setX(i, x * (0.55 + 0.45 * taper) * (x > 0 && y > 0.9 ? taper : 1) + curve);
    pos.setY(i, (y - 0.5) * BLADE_LEN + BLADE_LEN / 2);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  return { mesh, heat };
}

/** A flat ring of fire on the basalt, drawn as the blade goes round (sweep 0 → 1). */
function makeFireRing(fx: FxScope): { mesh: THREE.Mesh; sweep: THREE.UniformNode<'float', number>; amp: THREE.UniformNode<'float', number> } {
  const sweep = uniform(0);
  const amp = uniform(0);
  const t = fx.vfx.simTime;
  const inner = RING_R - 0.36;
  const outer = RING_R + 0.36;
  const q = uv().sub(0.5).mul(outer * 2);
  const r = length(q);
  const ang = atan(q.y, q.x).div(Math.PI * 2).add(0.5); // 0..1 around
  const nr = r.sub(inner).div(outer - inner).clamp(0, 1);
  const drawn = smoothstep(sweep, sweep.sub(0.03), fract(ang.add(0.25)));
  const n1 = mx_noise_float(vec3(ang.mul(40.0), nr.mul(3.0).sub(t.mul(4.0)), t.mul(0.7))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(ang.mul(90.0).add(3.0), nr.mul(6.0).sub(t.mul(7.0)), 1.7)).mul(0.5).add(0.5);
  const band = smoothstep(0.0, 0.35, nr).mul(smoothstep(1.0, 0.55, nr));
  const core = smoothstep(0.18, 0.0, abs(nr.sub(0.5)));
  const fire = band.mul(n1.mul(0.7).add(n2.mul(0.5))).add(core.mul(0.8));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  mat.colorNode = mix(color(SCARLET), mix(color(FLAME), color(SUN_WHITE), core), n1).mul(float(2.6));
  mat.opacityNode = fire.mul(drawn).mul(amp).min(1.0);
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 160, 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return { mesh, sweep, amp };
}

const sunBreathing: CinematicDef = {
  id: 'sun-breathing',
  title: 'HI NO KOKYŪ // DANZA DEL DIO DEL FUOCO',
  subtitle: 'Yoriichi Tsugikuni — Cosa pensi che sia la vita?',
  owner: 'yoriichi-tsugikuni',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const ped = ctx.pedestalTop;

    /* ── build ─────────────────────────────────────────────────────────────────────────── */
    // the earrings and the flute, hanging in the dark in front of the pedestal
    const H0 = new THREE.Vector3(0, 1.62, -0.25);
    const cardMat = spriteMat({ fx }, hanafudaTexture(fx), { blend: 'alpha', opacity: 1 });
    const cordMat = spriteMat({ fx }, null, { blend: 'alpha', color: '#3A2618', opacity: 1 });
    const cardGeo = new THREE.PlaneGeometry(0.16, 0.256);
    const cordGeo = new THREE.PlaneGeometry(0.008, 0.16);
    const earrings = [-1, 1].map((side) => {
      const pivot = fx.add(new THREE.Group());
      pivot.position.set(H0.x + side * 0.2, H0.y + 0.25, H0.z);
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.y = -0.08;
      const card = new THREE.Mesh(cardGeo, cardMat);
      card.position.y = -0.16 - 0.128;
      cord.renderOrder = 14;
      card.renderOrder = 14;
      pivot.add(cord, card);
      pivot.visible = false;
      return { pivot, card, side };
    });
    const woodMat = solidMat({ fx }, '#7A5230', { metal: 0.05, rough: 0.55, emissive: '#2A1408', emissiveIntensity: 0.6 });
    const bindMat = solidMat({ fx }, '#1A0F08', { metal: 0.1, rough: 0.5 });
    const flute = fx.add(new THREE.Group());
    flute.position.set(H0.x, H0.y - 0.32, H0.z + 0.08);
    flute.rotation.set(0.2, 0.4, Math.PI / 2 - 0.12);
    flute.add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.56, 12), woodMat));
    for (const y of [-0.22, 0.05, 0.2]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.018, 12), bindMat);
      band.position.y = y;
      flute.add(band);
    }
    for (let i = 0; i < 5; i++) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0065, 10), bindMat);
      hole.position.set(0.021, -0.14 + i * 0.06, 0);
      hole.rotation.y = Math.PI / 2;
      flute.add(hole);
    }
    flute.visible = false;

    // the blade
    const katana = fx.add(new THREE.Group());
    const blade = makeBlade(fx);
    katana.add(blade.mesh);
    const ironMat = solidMat({ fx }, '#1C1712', { metal: 0.7, rough: 0.4 });
    const gripMat = solidMat({ fx }, '#2A1C14', { metal: 0.05, rough: 0.8 });
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 6), ironMat);
    katana.add(tsuba);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.3, 8), gripMat);
    grip.position.y = -0.16;
    katana.add(grip);
    const tip = new THREE.Object3D();
    tip.position.y = BLADE_LEN * 0.96;
    katana.add(tip);
    const midB = new THREE.Object3D();
    midB.position.y = BLADE_LEN * 0.55;
    katana.add(midB);
    katana.visible = false;
    const BLADE_STAND = new THREE.Vector3(0.0, 0.72, -0.2);
    katana.position.copy(BLADE_STAND);

    // the fire ring
    const ring = makeFireRing(fx);
    fx.add(ring.mesh);
    ring.mesh.position.set(ped.x, RING_Y, ped.z);

    // the dance: one orbit of the blade around the pedestal
    const dance = { a: -Math.PI / 2, on: 0 };
    const UPV = new THREE.Vector3(0, 1, 0);
    const Z_AXIS = new THREE.Vector3(0, 0, 1);
    const tanV = new THREE.Vector3();
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    const camQ = fx.camera.quaternion;
    let swing = 1;
    let tsec = 0;
    fx.onUpdate((dt) => {
      tsec += dt;
      // earrings: a slow pendulum that keeps dying down
      swing = Math.max(0.15, swing - dt * 0.3);
      for (const e of earrings) {
        const ang = Math.sin(tsec * 2.6 + e.side * 0.9) * 0.22 * swing;
        e.pivot.quaternion.multiplyQuaternions(qb.copy(camQ), qa.setFromAxisAngle(Z_AXIS, ang));
      }
      flute.rotation.y += dt * 0.5;
      if (dance.on > 0) {
        // blade lies flat, edge outwards, sweeping tangentially around the pedestal
        const a = dance.a;
        katana.position.set(ped.x + Math.cos(a) * RING_R, 0.95, ped.z + Math.sin(a) * RING_R);
        tanV.set(-Math.sin(a), 0, Math.cos(a));
        qa.setFromUnitVectors(UPV, tanV);
        qb.setFromAxisAngle(tanV, 0.5);
        katana.quaternion.multiplyQuaternions(qb, qa);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.66, key: 0.06, duration: 0.25 });

    // S1 — the earrings and the flute in the silence
    const H0a: [number, number, number] = [H0.x, H0.y - 0.05, H0.z];
    c.shot(0, orbit({ target: H0a, yaw: 14, pitch: 4, dist: 1.55, fov: 34 }), {
      to: orbit({ target: H0a, yaw: 6, pitch: 2, dist: 1.25, fov: 32 }),
      hold: T_GHOST,
      roll: -0.03,
      rollTo: 0.0,
    });
    tl.set([...earrings.map((e) => e.pivot), flute], { visible: true }, 0);
    tl.fromTo([cardMat, cordMat], { opacity: 0 }, { opacity: 1, duration: 0.3, immediateRender: false }, 0.05);
    tl.call(() => {
      fx.light([H0.x + 0.6, H0.y + 0.6, H0.z + 0.9], { color: WARM, intensity: 5, distance: 4, duration: 1.0, attack: 0.3 });
      fx.sfx('synergy_link', { volume: 0.32, rate: 0.62 });
      fx.burst({
        count: 18,
        at: H0,
        spread: [0.9, 0.6, 0.4],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.05, 0.15] },
        life: [0.8, 1.0],
        size: [0.006, 0.014],
        color: [WARM, GOLD],
        shape: 'ember',
        intensity: 2,
      });
    }, [], 0.08);
    tl.call(() => fx.sfx('ui_hover', { volume: 0.4, rate: 1.4 }), [], 0.52);
    c.caption(0.24, {
      speaker: 'Yoriichi Tsugikuni',
      line: 'Cosa pensi che sia la vita?',
      original: '命を何だと思っている',
      cps: 30,
      hold: 1.05,
    });
    tl.to([cardMat, cordMat], { opacity: 0, duration: 0.1 }, T_GHOST - 0.08);
    tl.set([...earrings.map((e) => e.pivot), flute], { visible: false }, T_GHOST);

    // S2 — the Transparent World
    c.shot(T_GHOST, orbit({ target: [0, 2.2, -1.4], yaw: 0, pitch: 4, dist: 7.0, fov: 44 }), {
      to: orbit({ target: [0, 2.25, -1.4], yaw: 0, pitch: 3, dist: 6.0, fov: 44 }),
      hold: T_BLADE - T_GHOST,
    });
    c.apparition(T_GHOST, {
      look: 'spectral',
      colorA: '#FF9A5A',
      colorB: GOLD,
      at: [0, 2.55, -3.8],
      height: 4.4,
      from: 'center',
      in: 0.3,
      hold: 0.35,
      out: 0.25,
      intensity: 0.85,
    });
    tl.call(() => {
      fx.post('saturation', 0.05, 0.12);
      fx.post('exposure', 0.8, 0.12);
      fx.edgeGlow('#FFD9A8', 0.7, 0.15);
      fx.haze('#3A2010', 0.8, 0.3);
      fx.sfx('vfx_aura', { volume: 0.35, rate: 0.7 });
    }, [], T_GHOST);
    c.cutIn(T_EYES_CUT, {
      focus: EYES_FOCUS,
      zoom: 0.24,
      from: 'left',
      y: 0.74,
      height: 0.2,
      window: 0.5,
      windowX: 0.42,
      look: 'duotone',
      colorA: '#2A0C08',
      colorB: '#FFE2C0',
      label: '透き通る世界',
      labelFont: 'cjk',
      sublabel: 'sukitōru sekai · il mondo trasparente',
      in: 0.1,
      hold: 0.32,
      out: 0.1,
      seed: 3,
    });
    // a heartbeat through the room (he sees it)
    for (const k of [0, 0.2]) {
      tl.call(() => {
        fx.sfx('clash_hit', { volume: 0.3, rate: 0.45 });
        fx.shock(core, { strength: 0.03, duration: 0.3, radius: 1.2 });
        fx.burst({ count: 1, at: [core.x, core.y, core.z + 0.2], life: 0.3, size: 1.0, endScale: 2.6, color: '#FF6A4A', shape: 'ring', intensity: 1.2 });
      }, [], T_BEAT + k);
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — Akatō: the black blade turns scarlet
    const bladeMid: [number, number, number] = [BLADE_STAND.x, BLADE_STAND.y + BLADE_LEN * 0.5, BLADE_STAND.z];
    c.shot(T_BLADE, orbit({ target: bladeMid, yaw: 50, pitch: -8, dist: 1.8, fov: 40 }), {
      to: orbit({ target: bladeMid, yaw: 34, pitch: -3, dist: 1.45, fov: 40 }),
      hold: T_DANCE - T_BLADE,
      roll: 0.1,
      rollTo: 0.03,
    });
    tl.set(katana, { visible: true }, T_BLADE);
    tl.fromTo(katana.position, { y: BLADE_STAND.y - 0.25 }, { y: BLADE_STAND.y, duration: 0.25, ease: 'power3.out', immediateRender: false }, T_BLADE);
    tl.call(() => {
      fx.post('saturation', 1.1, 0.2);
      fx.post('edgeGlow', 0, 0.25);
      fx.post('exposure', 0.75, 0.2);
      fx.sfx('mythic_sword_draw', { volume: 0.55, rate: 0.9 });
      fx.key({ color: WARM, intensity: 0.7, angle: 0.25, duration: 0.2 });
    }, [], T_BLADE);
    tl.to(blade.heat, { value: 1.3, duration: 0.5, ease: 'power2.in' }, T_HEAT);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.45, rate: 0.8 });
      fx.light(bladeMid, { color: FLAME, intensity: 12, distance: 4, duration: 0.7, attack: 0.3 });
      fx.stream({
        rate: 70,
        duration: 0.55,
        count: 0,
        at: midB.getWorldPosition(new THREE.Vector3()),
        spread: [0.03, 0.6, 0.03],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
        life: [0.3, 0.6],
        size: [0.01, 0.025],
        color: [FLAME, GOLD, SUN_WHITE],
        gravity: -1,
        shape: 'ember',
        intensity: 3,
      });
    }, [], T_HEAT);
    c.stamp(T_HEAT + 0.2, { text: '赫刀', font: 'cjk', x: 0.27, y: 0.42, size: 0.2, color: '#FF6A3A', enter: 'slam', hold: 0.2, out: 0.12 });

    // S4 — Hinokami Kagura: one circle, thirteen forms
    c.shot(T_DANCE, SHOT.crane({ pitch: 78, dist: 6.2, yaw: 0, fov: 50 }), {
      to: SHOT.crane({ pitch: 72, dist: 5.4, yaw: 20, fov: 50 }),
      hold: T_RISE - T_DANCE,
      roll: 0,
      rollTo: 0.15,
    });
    let trailStop: ((fade?: number) => void) | null = null;
    let flameStop: (() => void) | null = null;
    const tipW = new THREE.Vector3();
    tl.call(() => {
      dance.on = 1;
      trailStop = fx.trail(tip, { color: FLAME, width: 0.16, length: 26, intensity: 3.4 });
      flameStop = fx.stream({
        rate: 220,
        duration: T_CLOSE - T_DANCE + 0.1,
        count: 0,
        at: tipW,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.4] },
        life: [0.25, 0.5],
        size: [0.04, 0.09],
        endScale: 0.3,
        color: [SCARLET, FLAME, GOLD],
        gravity: -2,
        shape: 'smoke',
        intensity: 2.6,
      });
      fx.sfx(character.vfx.sfxKey || 'vfx_flame', { volume: 0.85, rate: 0.9 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.75 });
      fx.haze(FLAME, 0.45, 0.4);
    }, [], T_DANCE);
    fx.onUpdate(() => {
      if (dance.on > 0) midB.getWorldPosition(tipW);
    });
    tl.fromTo(dance, { a: -Math.PI / 2 }, { a: Math.PI * 1.5, duration: T_CLOSE - T_DANCE, ease: 'sine.inOut', immediateRender: false }, T_DANCE);
    tl.fromTo(ring.sweep, { value: 0 }, { value: 1.02, duration: T_CLOSE - T_DANCE, ease: 'sine.inOut', immediateRender: false }, T_DANCE);
    tl.to(ring.amp, { value: 1, duration: 0.1 }, T_DANCE);
    // the thirteen forms flash past as the circle is drawn
    for (let i = 0; i < 12; i++) {
      const t = T_DANCE + 0.06 + (i / 12) * (T_CLOSE - T_DANCE - 0.06);
      tl.call(() => {
        const a = dance.a;
        fx.slash([ped.x + Math.cos(a) * RING_R, RING_Y + 0.02, ped.z + Math.sin(a) * RING_R], {
          color: i % 2 ? GOLD : FLAME,
          angle: -a + Math.PI / 2 + (i % 3 - 1) * 0.5,
          length: 1.3,
          width: 0.12,
          duration: 0.3,
          intensity: 3.4,
          facing: 'y',
        });
        if (i % 3 === 0) fx.sfx('vfx_slash', { volume: 0.26, rate: 1.1 + i * 0.03 });
      }, [], t);
    }
    c.cutIn(T_MARK_CUT, {
      focus: MARK_FOCUS,
      zoom: 0.3,
      from: 'right',
      y: 0.2,
      height: 0.2,
      window: 0.34,
      windowX: 0.68,
      colorA: '#3A0A06',
      colorB: GOLD,
      label: '日の呼吸',
      labelFont: 'cjk',
      sublabel: 'hi no kokyū · respirazione del sole',
      in: 0.1,
      hold: 0.26,
      out: 0.1,
      seed: 13,
    });
    c.ramp(T_CLOSE - 0.12, 0.3, { in: 0.05, hold: 0.18, out: 0.14 });
    tl.call(() => {
      dance.on = 0;
      katana.visible = false;
      trailStop?.(0.15);
      flameStop?.();
      fx.sfx('mythic_explosion', { volume: 0.4, rate: 1.25 });
      fx.flash(GOLD, 0.16, 0.25);
      fx.shockwave([ped.x, RING_Y + 0.03, ped.z], { color: GOLD, radius: RING_R * 1.5, duration: 0.5, facing: 'y', intensity: 3 });
      fx.light([ped.x, 1.0, ped.z], { color: FLAME, intensity: 26, distance: 8, duration: 0.7 });
      fx.shake(0.2);
    }, [], T_CLOSE);

    // S5 — the ring of fire rises and gathers into a sun above the pedestal
    c.shot(T_RISE, SHOT.worm({ yaw: 18, pitch: -30, dist: 2.6, fov: 64, target: [0, 2.3, -0.6] }), {
      to: SHOT.worm({ yaw: 6, pitch: -36, dist: 2.3, fov: 66, target: [0, 2.6, -0.6] }),
      hold: T_HERO_CUT - T_RISE,
      roll: 0.12,
      rollTo: -0.04,
    });
    tl.fromTo(ring.mesh.position, { y: 1.3 }, { y: 2.6, duration: T_SUN - T_RISE, ease: 'power2.in', immediateRender: false }, T_RISE);
    tl.to(ring.mesh.scale, { x: 0.35, y: 0.35, z: 0.35, duration: T_SUN - T_RISE, ease: 'power3.in' }, T_RISE);
    let sunH: ReturnType<typeof fx.sphere> | null = null;
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.4, rate: 0.9 });
      fx.burst({
        count: 160,
        at: [ped.x, RING_Y + 0.1, ped.z],
        ring: { radius: [RING_R * 0.9, RING_R * 1.1], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [3, 6], swirl: [1, 2] },
        life: [0.35, 0.6],
        size: [0.03, 0.07],
        color: [FLAME, GOLD, SUN_WHITE],
        gravity: -2,
        shape: 'ember',
        intensity: 3.2,
      });
    }, [], T_RISE);
    tl.to(ring.amp, { value: 0, duration: 0.12 }, T_SUN - 0.04);
    tl.call(() => {
      sunH = fx.sphere([0, 2.6, -0.8], { mode: 'energy', radius: 0.85, color: GOLD, intensity: 4.5, duration: 1, grow: 0.18, hold: true });
      fx.sphere([0, 2.6, -0.8], { mode: 'shell', radius: 1.8, color: FLAME, intensity: 2.4, duration: 0.5 });
      fx.light([0, 2.6, -0.8], { color: GOLD, intensity: 30, distance: 10, duration: 0.8 });
      fx.flash(SUN_WHITE, 0.2, 0.3);
      fx.sfx('vfx_aura', { volume: 0.5, rate: 1.1 });
      fx.key({ color: GOLD, intensity: 1.2, angle: 0.4, duration: 0.1 });
      for (const s of ctx.tableSlabs) {
        const dx = s.group.position.x - ped.x;
        fx.jolt(s.group, { height: 0.06, tilt: 0.12 * Math.sign(dx || 1), duration: 0.55, delay: Math.abs(dx) * 0.02 });
      }
    }, [], T_SUN);
    c.focusLines(T_SUN, { color: '#FFE2B0', inner: 0.4, density: 1.0, opacity: 0.4, in: 0.05, hold: 0.25, out: 0.15 });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 3.8, pitch: -8, yaw: -8, fov: 46 }), {
      to: SHOT.hero({ dist: 3.4, pitch: -6, yaw: -3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.1,
      roll: -0.04,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    tl.call(() => {
      fx.haze('#2A140A', 0.6, 0.3);
      fx.post('exposure', 0.82, 0.2);
      if (sunH) {
        const h = sunH;
        fx.tween(h.object.position, { x: core.x, y: core.y, z: core.z, duration: 0.18, ease: 'power3.in' });
        fx.tween(h.object.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.2, ease: 'power3.in', onComplete: () => h.dispose() });
      }
    }, [], T_HERO_CUT);
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { offset: [0, 0.5, 0], scale: 0.6, duration: 0.42, ease: 'power3.out' });
    c.lightsUp(T_LAND, { ambience: 0.24, exposure: 0.9, key: 1.05, duration: 0.5 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.45, rate: 0.9 });
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: GOLD, radius: 2.8, duration: 0.6, facing: 'y', intensity: 2.6 });
      fx.light(core, { color: GOLD, intensity: 14, duration: 0.5 });
      fx.post('saturation', 1.05, 0.3);
      ctx.slab.pulse(2.2, 0.7);
      // calm: embers drifting like snow
      fx.stream({
        rate: 30,
        duration: 1.3,
        count: 0,
        at: [core.x, core.y + 1.8, core.z],
        spread: [2.6, 0.4, 1.2],
        velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.15, 0.35] },
        life: [1.0, 1.4],
        size: [0.01, 0.022],
        color: [WARM, GOLD, FLAME],
        shape: 'ember',
        intensity: 2.2,
      });
    }, [], T_LAND + 0.06);
    c.heroFrame(T_HERO, { color: GOLD, flash: 0.1 });

    // the mark burns once on his temple, the earring catches the light
    const p = new THREE.Vector3();
    tl.call(() => {
      portraitPoint(ctx, SLAB_MARK[0], SLAB_MARK[1], 0.1, p);
      fx.burst({ count: 12, at: p, spread: 0.04, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.5] }, life: [0.3, 0.5], size: [0.012, 0.02], color: [FLAME, GOLD], shape: 'ember', intensity: 3 });
      fx.light(p, { color: FLAME, intensity: 4, duration: 0.4, distance: 2 });
    }, [], T_HERO + 0.2);
    tl.call(() => {
      portraitPoint(ctx, SLAB_EARRING[0], SLAB_EARRING[1], 0.1, p);
      fx.burst({ count: 1, at: p, life: 0.32, size: 0.12, endScale: 0.3, color: SUN_WHITE, shape: 'star', intensity: 4.2, spin: 1.4 });
      fx.sfx('ui_hover', { volume: 0.4, rate: 1.6 });
      fx.sfx('rarity_rare', { volume: 0.2, rate: 1.3 });
    }, [], T_EARRING);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default sunBreathing;
