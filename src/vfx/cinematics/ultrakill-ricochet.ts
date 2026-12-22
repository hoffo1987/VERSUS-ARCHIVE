import * as THREE from 'three/webgpu';
import {
  uniform,
  float,
  color,
  mix,
  abs,
  dot,
  exp,
  length,
  max,
  sin,
  smoothstep,
  uv,
  vec3,
  normalView,
  positionViewDirection,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef, EntranceContext } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Knob } from '../shared';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, squash, rattle, mixHex } from '../choreo';
import { cutscene, orbit, overlayRoot, el, OVERLAY_FONTS, BAR, type Apparition } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RIMBALZO ULTRAKILL — V1 (ULTRAKILL)                                   ~5.6 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  ULTRAKILL is a first-person boomer shooter about a war machine that runs on blood. The cutscene is built like
 *  a run of the game: the boot text, the coins in the air, the first-person RICOSHOT chain with the style meter
 *  climbing D → ULTRAKILL, the ground slam, and the blood drunk off the floor to heal.
 *
 *  I · PRESAGIO — «MANKIND IS DEAD.»
 *  S1 0.00–1.05  DETAIL, low, at the pedestal's lip. The vault is dead and blood-red. Drops of blood fall out of
 *                the dark through the key cone and splash on the disc; a wet, glossy pool spreads (TSL: noisy
 *                edge, clear-coat sheen). Single drips (stat_tick at half speed). The caption types the game's
 *                opening text: «L'umanità è morta. Il sangue è carburante. L'Inferno è pieno.»
 *                (MANKIND IS DEAD. BLOOD IS FUEL. HELL IS FULL.)
 *  S2 1.05–1.90  WIDE, low, slow push. High in the red haze ONE YELLOW EYE ignites (servo whine, anamorphic flare)
 *                — then V1 materialises around it, enormous: a spectral apparition whose eye sits exactly where the
 *                light came on, the fan of gold wing-blades blazing (mythic_wings).
 *
 *  II · MANIFESTAZIONE — the coin chain
 *  S3 1.90–2.45  CLOSE, low, tilting up. *ching* — a gold coin is thumb-flicked up past the lens, tumbling end over
 *                end on a true parabola with a gold streak; three more follow (ching-ching-ching, pitch rising): the
 *                Marksman's four-coin toss.
 *  S4 2.45–3.08  MEDIUM, frontal, low. The four coins hang in a zigzag in front of the giant, each one GLINTING as
 *                it peaks (the ricoshot window). Fighting-game CUT-IN on V1's eye, the lens flaring on the art:
 *                «RICOSHOT — marksman · 4 monete».
 *  S5 3.08–3.32  FIRST PERSON — V1's own eyes: the crosshair (health / stamina arcs) is on coin #1, the style HUD
 *                slides in on the right. BANG: a railcannon beam (custom TSL helix beam, white core, blue sheath)
 *                fires from the lower right of the frame, where the revolver is in the game. SPEED RAMP ×0.28 and a
 *                hit-stop: the shot RICOCHETS coin → coin → coin → coin, each segment visibly travelling, hotter
 *                and thicker (blue → white-gold → gold → orange), each coin ringing higher, kicked away white-hot,
 *                the feed counting «+RICOSHOT ×4» and the rank rolling D → C → B → A. Then the last coin bends the
 *                shot STRAIGHT DOWN, blood-red and amplified: S — SUPREME.
 *  S6 3.32–3.84  WORM'S EYE up the beam column. Impact on the pedestal: SS — SSADISTIC, red shockwave, scorched
 *                fissures, every slab on the table jumps, the giant tears apart in the blast. The slab is forged
 *                INSIDE the column and GROUND-SLAMS onto its rest point (afterimages, squash, micro hit-stop):
 *                the meter maxes out, ULTRAKILL, «+ULTRAKILL» in gold; a short rain of blood over the glass.
 *
 *  III · HERO FRAME — «Il sangue è carburante»
 *  S7 3.84–5.62  MEDIUM, rising to the mythic pose. Hero frame + title at 3.92. BLOOD IS FUEL: the pool from Act I
 *                is drawn up off the disc in red streaks into the slab (V1 heals on blood), the kintsugi flares.
 *                Coda «la moneta decide»: coin #1 falls back from the sky, lands on its edge with a tink, wobbles
 *                down like Euler's disk, lies flat, glints and pops like a collected pickup. Settle by 5.56.
 *
 *  Source nods: the opening text «MANKIND IS DEAD. BLOOD IS FUEL. HELL IS FULL.» · the Marksman coin toss and the
 *  RICOSHOT chain (coin glint window, the ricochet that seeks the next coin) · the Electric Railcannon helix beam ·
 *  first-person framing with V1's crosshair arcs · the style meter D DESTRUCTIVE … SS SSADISTIC … ULTRAKILL and its
 *  bonus feed · the ground slam · healing by drinking blood · V1's single yellow eye and gold wing-blades.
 *
 *  Sound (sparse; V1's theme plays underneath): drips · low rumble · servo + charge (the eye) · wings · mythic_coin
 *  ×4 (the sfxKey: flick, ricochet dings, the tink) · whoosh under the cut-in · mythic_laser (the shot) ·
 *  mythic_explosion (impact) · card_place + clash_hit (slam) · vfx_shadow reversed-feel suction (blood) · ui_click.
 */

type FU = THREE.UniformNode<'float', number>;

const GOLD = '#E6B84C';
const GOLD_HOT = '#FFE3A0';
const WHITE_HOT = '#FFF6E2';
const EYE_YELLOW = '#FFD21F';
const PAPER = '#F2EDE4';
const HELL = '#5A0A0C';
const BLOOD_DARK = '#2E0003';
const BLOOD = '#7A0710';
const DEEP_RED = '#B3121B';

const COIN_R = 0.2;
const COIN_T = 0.026;

/* ── beats (timeline seconds; the director's 0.45 s prelude comes before 0) ─────────────────── */
const T_S2 = 1.05;
const T_EYE = 1.12;
const T_APP = 1.25;
const T_S3 = 1.9;
const LAUNCH = [1.95, 2.12, 2.24, 2.34] as const;
const FLIGHT = [0.62, 0.58, 0.55, 0.52] as const;
const T_S4 = 2.45;
const T_CUTIN = 2.52;
const T_S5 = 3.08;
const T_SHOT = 3.12;
/** Coin k is struck at HIT[k]; the last coin bends the shot down at T_DOWN, the column lands at T_IMPACT. */
const HIT = [3.12, 3.18, 3.22, 3.26] as const;
const SEG = 0.04;
const T_DOWN = 3.28;
const T_IMPACT = 3.32;
const T_FORGE = 3.36;
const T_SLAM = 3.56;
const T_S7 = 3.84;
const T_HERO = 3.92;
const T_DRINK = 3.98;
const T_HEALED = 4.42;
const T_FALL = 4.55;
const T_TINK = 4.85;
const T_GLINT = 5.22;
const T_POP = 5.3;
const T_SETTLE = 5.36;

/* ── where things happen (world units; pedestal top is (0, 0.3, -0.55)) ───────────────────── */
const FLICK = new THREE.Vector3(1.25, 0.5, 0.45);
/** Apexes of the four coins: a zigzag in front of the pedestal, read from the front. */
const APEX = [
  new THREE.Vector3(-1.6, 2.25, -0.4),
  new THREE.Vector3(1.35, 2.8, -0.65),
  new THREE.Vector3(-0.95, 3.35, -0.75),
  new THREE.Vector3(0.35, 3.9, -0.6),
] as const;
/** How far each coin sinks while it hangs at the top of its arc (the shot finds it exactly there). */
const DRIFT = 0.07;
const LAND = new THREE.Vector3(0.62, 0.3, -0.18);

/* The giant: centre, height; V1's eye on the portrait (640 × 768, the yellow lens at px 228, 188). */
const APP_AT: readonly [number, number, number] = [0.5, 3.15, -4.2];
const APP_H = 5.8;
const IMG_EYE: readonly [number, number] = [228 / 640, 188 / 768];
/** Cut-in framing: the head between eye and antenna housing, a hint of the wing-blades either side. */
const CUT_FOCUS: readonly [number, number] = [0.37, 0.255];
const CUT_ZOOM = 0.17;

/* ── camera ─────────────────────────────────────────────────────────────────────────────────── */
const DRIP_A: CameraPose = { position: [1.25, 1.55, 1.25], target: [0.0, 0.62, -0.55], fov: 40 };
const DRIP_B: CameraPose = { position: [1.0, 1.32, 1.0], target: [0.0, 0.5, -0.55], fov: 38 };
const WIDE_A: CameraPose = { position: [0.0, 1.0, 6.4], target: [0.05, 2.45, -1.5], fov: 56 };
const WIDE_B: CameraPose = { position: [0.05, 1.05, 5.5], target: [0.0, 2.6, -1.5], fov: 54 };
const FLIP_A: CameraPose = { position: [2.55, 0.8, 2.6], target: [1.05, 0.95, 0.2], fov: 42 };
const FLIP_B: CameraPose = { position: [2.45, 0.95, 2.75], target: [0.15, 2.05, -0.35], fov: 46 };
const COINS_A: CameraPose = { position: [0.3, 1.45, 5.6], target: [-0.05, 3.0, -0.8], fov: 47 };
const COINS_B: CameraPose = { position: [0.2, 1.5, 5.0], target: [-0.05, 3.05, -0.8], fov: 46 };
const FPS_EYE = new THREE.Vector3(-4.7, 2.85, 3.15);
const FPS_A: CameraPose = { position: [FPS_EYE.x, FPS_EYE.y, FPS_EYE.z], target: [APEX[0].x, APEX[0].y - DRIFT, APEX[0].z], fov: 58 };
const FPS_B: CameraPose = { position: [-4.45, 2.9, 3.0], target: [-0.35, 2.55, -0.6], fov: 62 };
const WORM_A = orbit({ yaw: 22, pitch: -12, dist: 3.4, target: [0, 1.85, -0.55], fov: 56 });
const WORM_B = orbit({ yaw: 18, pitch: -10, dist: 3.0, target: [0, 1.7, -0.55], fov: 54 });
const HERO_A: CameraPose = { position: [0.0, 1.5, 5.5], target: [0, 1.58, -0.55], fov: 40 };
/** A touch above the stock mythic pose: eye-level glass mirrors the bright room and washes the plate out. */
const HERO_END: CameraPose = { position: [0, 2.2, 4.45], target: [0, 1.45, -0.55], fov: 42 };

/* coda: the wobble starts at tilt WOB_A; the fall spins into exactly that orientation */
const WOB_A = 1.25;
const X_LAND = -Math.PI / 2 + WOB_A - Math.PI * 4;

const UP = new THREE.Vector3(0, 1, 0);

function additive(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ── the coin: lathe profile with a raised rim, metallic gold + emissive edge ─────────────── */
interface Coin {
  root: THREE.Group;
  spin: THREE.Group;
  glow: FU;
  heat: FU;
  rim: Knob;
}

function makeCoin(fx: FxScope): Coin {
  const R = COIN_R;
  const h = COIN_T / 2;
  const pts: [number, number][] = [
    [0, h * 0.7],
    [R * 0.72, h * 0.7],
    [R * 0.8, h],
    [R * 0.95, h],
    [R, h * 0.55],
    [R, -h * 0.55],
    [R * 0.95, -h],
    [R * 0.8, -h],
    [R * 0.72, -h * 0.7],
    [0, -h * 0.7],
  ];
  const geo = new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    44,
  );
  geo.rotateX(Math.PI / 2); // lathe axis y → z (face towards +z)

  const glow = uniform(0.35);
  const heat = uniform(0);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ color: GOLD, metalness: 1, roughness: 0.24, side: THREE.DoubleSide }));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
  mat.emissiveNode = mix(color(GOLD), color(WHITE_HOT), heat).mul(fres.mul(1.8).add(glow));

  const rimH = fx.glowMaterial({ color: GOLD_HOT, intensity: 1.4, opacity: 0.9 });
  const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(R * 1.01, 0.008, 6, 48), rimH.material);
  rimMesh.renderOrder = 24;

  const coinMesh = new THREE.Mesh(geo, mat);
  const spin = new THREE.Group();
  spin.add(coinMesh, rimMesh);
  const root = new THREE.Group();
  root.add(spin);
  coinMesh.frustumCulled = false;
  rimMesh.frustumCulled = false;
  return { root, spin, glow, heat, rim: rimH.intensity };
}

/* ── the railcannon beam: a ribbon (base at the origin, +y along the shot) turned every frame to
   face the lens about its own axis, so it reads from any angle — even straight down the barrel in
   the first-person shot. All TSL: a hair-thin white core, a soft sheath, an electric DOUBLE HELIX
   twisting round the axis (the Electric Railcannon), and a travelling FRONT (`head` 0→1) with a
   white-hot tip, so a ricochet is seen flying from one coin to the next in the slow motion.
   `tail` eats it from the base, `inten` fades it. Built at scope creation (compiled in the prelude). */
interface Rail {
  mesh: THREE.Mesh;
  head: FU;
  tail: FU;
  inten: FU;
  len: FU;
  /** World endpoints (the ribbon re-orients itself towards the camera each frame). */
  a: THREE.Vector3;
  b: THREE.Vector3;
  width: number;
  live: boolean;
}

function makeRail(fx: FxScope, sheathHex: string, width: number): Rail {
  const head = uniform(0);
  const tail = uniform(0);
  const inten = uniform(0);
  const len = uniform(1);
  const sheath = color(sheathHex);
  const time = fx.vfx.simTime;
  const mat = additive(fx);
  const v = uv().y; // 0 at the muzzle / struck coin, 1 at the target
  const s = uv().x.sub(0.5).mul(2.0); // −1 … 1 across
  const a = abs(s);
  const core = smoothstep(0.1, 0.0, a);
  const glow = exp(a.mul(-3.6)).mul(smoothstep(1.0, 0.7, a));
  // two strands winding round the axis, racing along the shot; the far half of each turn dims
  const ph = v.mul(len).mul(11.0).sub(time.mul(42.0));
  const s1 = sin(ph).mul(0.55);
  const depth = sin(ph.add(Math.PI / 2)).mul(0.35).add(0.65);
  const helix = smoothstep(0.1, 0.0, abs(s.sub(s1)))
    .mul(depth)
    .add(smoothstep(0.1, 0.0, abs(s.add(s1))).mul(float(1.3).sub(depth)));
  const front = smoothstep(head, head.sub(0.012), v);
  const back = smoothstep(tail, tail.add(0.04), v);
  const tip = smoothstep(0.045, 0.0, abs(v.sub(head))).mul(smoothstep(0.0, 0.02, head)).mul(smoothstep(1.0, 0.97, head));
  const body = sheath.mul(glow.mul(0.9).add(helix.mul(0.9))).add(vec3(1, 1, 1).mul(core.mul(1.7)));
  mat.colorNode = body.add(vec3(1, 0.97, 0.9).mul(tip.mul(smoothstep(0.6, 0.0, a)).mul(2.6))).mul(inten);
  mat.opacityNode = glow.mul(0.7).add(core).add(helix.mul(0.6)).add(tip.mul(smoothstep(0.7, 0.0, a))).mul(front).mul(back).min(1.0);
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  // parked visible-but-black (inten 0) so the pipeline compiles during the prelude
  mesh.scale.set(0.001, 0.001, 0.001);
  fx.add(mesh);
  return { mesh, head, tail, inten, len, a: new THREE.Vector3(), b: new THREE.Vector3(), width, live: false };
}

function aimRail(r: Rail, from: THREE.Vector3, to: THREE.Vector3): void {
  r.a.copy(from);
  r.b.copy(to);
  r.len.value = from.distanceTo(to);
  r.live = true;
}

const _ax = new THREE.Vector3();
const _ay = new THREE.Vector3();
const _az = new THREE.Vector3();
const _basis = new THREE.Matrix4();
/** Turn a live rail's ribbon to the camera about its axis (per frame, no allocations). */
function faceRail(r: Rail, cam: THREE.Vector3): void {
  if (!r.live) return;
  _ay.subVectors(r.b, r.a);
  const L = _ay.length();
  _ay.multiplyScalar(1 / Math.max(1e-4, L));
  _az.subVectors(cam, r.a);
  _ax.crossVectors(_ay, _az);
  if (_ax.lengthSq() < 1e-8) _ax.set(1, 0, 0);
  _ax.normalize();
  _az.crossVectors(_ax, _ay);
  _basis.makeBasis(_ax, _ay, _az);
  r.mesh.quaternion.setFromRotationMatrix(_basis);
  r.mesh.position.copy(r.a);
  r.mesh.scale.set(r.width, L, 1);
}

/* ── the blood pool on the pedestal disc: a wet, glossy decal with a noisy spreading edge ──── */
interface Pool {
  mesh: THREE.Mesh;
  /** Radius as a fraction of the decal (0 = none, 1 = 0.75 world units). */
  rad: FU;
  /** The fuel glows when V1 drinks it. */
  glow: FU;
}

function makePool(fx: FxScope): Pool {
  const rad = uniform(0);
  const glow = uniform(0);
  const mat = fx.track(
    new THREE.MeshStandardNodeMaterial({
      color: BLOOD_DARK,
      roughness: 0.07,
      metalness: 0.15,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const p = uv().sub(0.5);
  const r = length(p).mul(2.0);
  const n1 = mx_noise_float(vec3(p.x.mul(5.5), p.y.mul(5.5), 1.7)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(p.x.mul(17.0), p.y.mul(17.0), 4.2)).mul(0.5).add(0.5);
  const edgeR = rad.mul(n1.mul(0.32).add(n2.mul(0.1)).add(0.76));
  const body = smoothstep(edgeR, edgeR.sub(0.035), r);
  // satellite droplets around the rim
  const sat = smoothstep(0.86, 0.9, n2).mul(smoothstep(edgeR.add(0.12), edgeR, r)).mul(smoothstep(0.02, 0.1, rad));
  const mask = max(body, sat);
  // a darker meniscus ring + a faint fuel glow from the depth
  const rim = smoothstep(0.05, 0.0, abs(r.sub(edgeR.sub(0.03)))).mul(body);
  mat.colorNode = mix(color(BLOOD), color(BLOOD_DARK), rim.mul(0.8).add(r.mul(0.3)));
  mat.emissiveNode = color(DEEP_RED).mul(glow.mul(1.6).add(0.22)).mul(float(1).sub(r.mul(0.6)));
  mat.opacityNode = mask.mul(0.96);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.75, 48), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, rad, glow };
}

/* ── V1's eye: a yellow lens igniting in the dark (hot core, disc, halo, horizontal streak) ── */
interface Eye {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeEye(fx: FxScope): Eye {
  const inten = uniform(0);
  const mat = additive(fx);
  mat.depthTest = false;
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const core = smoothstep(0.07, 0.0, r);
  const disc = smoothstep(0.15, 0.12, r);
  const halo = exp(r.mul(-7.0)).mul(0.55);
  const streak = exp(abs(q.y).mul(-70.0)).mul(max(float(1).sub(abs(q.x)), 0.0).pow(2.0)).mul(0.8);
  const col = mix(color(EYE_YELLOW), vec3(1, 1, 0.95), core);
  mat.colorNode = col.mul(inten).mul(1.6);
  mat.opacityNode = core.add(disc.mul(0.9)).add(halo).add(streak).mul(inten.min(1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), mat);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the style HUD (DOM, crisp at any resolution): rank letter, meter bar, bonus feed ───────── */
const RANKS: readonly (readonly [string, string, string])[] = [
  ['D', 'ESTRUCTIVE', '#5C9BFF'],
  ['C', 'HAOTIC', '#5FD36A'],
  ['B', 'RUTAL', '#F2CE48'],
  ['A', 'NARCHIC', '#FF8D3A'],
  ['S', 'UPREME', '#FF3A2E'],
  ['SS', 'ADISTIC', '#FF2B2B'],
  ['ULTRAKILL', '', GOLD_HOT],
];
const R_S = 4;
const R_SS = 5;
const R_UK = 6;

interface StyleHud {
  root: HTMLDivElement;
  ranks: HTMLDivElement[];
  fill: HTMLDivElement;
  feed: HTMLDivElement;
  feedCount: HTMLSpanElement;
  bonus: HTMLDivElement;
}

function makeStyleHud(fx: FxScope, red: string): StyleHud {
  const layer = overlayRoot(fx);
  const root = el(
    'div',
    {
      position: 'absolute',
      right: '2.6vw',
      top: `${BAR * 100 + 3.2}vh`,
      width: '25vw',
      padding: '1.1vh 1.2vw 1.3vh',
      background: 'linear-gradient(90deg, rgba(8,6,7,0) 0%, rgba(8,6,7,0.7) 22%, rgba(8,6,7,0.78) 100%)',
      borderRight: `2px solid ${PAPER}`,
      visibility: 'hidden',
      opacity: '0',
      boxSizing: 'border-box',
    },
    layer,
  );
  const label = el(
    'div',
    {
      fontFamily: OVERLAY_FONTS.mono,
      fontSize: '1.45vh',
      letterSpacing: '0.3em',
      color: 'rgba(242,237,228,0.6)',
      textAlign: 'right',
    },
    root,
  );
  label.textContent = 'STYLE';
  const box = el('div', { position: 'relative', height: '8.6vh', marginTop: '0.3vh' }, root);
  const ranks = RANKS.map(([head, tail, ink]) => {
    const r = el(
      'div',
      {
        position: 'absolute',
        inset: '0',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'flex-end',
        whiteSpace: 'nowrap',
        fontFamily: OVERLAY_FONTS.syne,
        fontWeight: '800',
        lineHeight: '0.86',
        opacity: '0',
        transformOrigin: '100% 85%',
        textShadow: '0.45vh 0.45vh 0 rgba(6,4,4,0.95)',
      },
      box,
    );
    const big = el('span', { fontSize: tail ? '8.4vh' : '6.2vh', color: ink, letterSpacing: '-0.02em' }, r);
    if (!tail) {
      big.style.backgroundImage = `linear-gradient(180deg, #FFF4CC 0%, ${GOLD_HOT} 45%, ${GOLD} 100%)`;
      big.style.webkitBackgroundClip = 'text';
      big.style.backgroundClip = 'text';
      big.style.color = 'transparent';
      big.style.textShadow = 'none';
      big.style.filter = 'drop-shadow(0.45vh 0.45vh 0 rgba(6,4,4,0.95))';
    }
    big.textContent = head;
    if (tail) {
      const t = el('span', { fontSize: '3.1vh', color: PAPER, marginLeft: '0.25vw', paddingBottom: '0.5vh' }, r);
      t.textContent = tail;
    }
    return r;
  });
  const track = el('div', { height: '0.75vh', marginTop: '0.9vh', background: 'rgba(242,237,228,0.16)' }, root);
  const fill = el('div', { height: '100%', width: '100%', background: PAPER, transformOrigin: '0% 50%', transform: 'scaleX(0)' }, track);
  const feedBox = el(
    'div',
    {
      marginTop: '1vh',
      fontFamily: OVERLAY_FONTS.mono,
      fontWeight: '700',
      fontSize: '1.9vh',
      letterSpacing: '0.06em',
      color: PAPER,
      textAlign: 'right',
      lineHeight: '1.35',
    },
    root,
  );
  const bonus = el('div', { opacity: '0', color: GOLD_HOT }, feedBox);
  bonus.innerHTML = `<span style="color:${GOLD_HOT}">+</span> ULTRAKILL`;
  const feed = el('div', { opacity: '0' }, feedBox);
  const plus = el('span', { color: red }, feed);
  plus.textContent = '+ ';
  const word = el('span', {}, feed);
  word.textContent = 'RICOSHOT';
  const feedCount = el('span', { color: GOLD_HOT, marginLeft: '0.5em' }, feed) as unknown as HTMLSpanElement;
  feedCount.textContent = '';
  return { root, ranks, fill, feed, feedCount, bonus };
}

/** First-person crosshair: a split cross with V1's health (left, red) and stamina (right, blue) arcs. */
function makeCrosshair(fx: FxScope, red: string, blue: string): HTMLDivElement {
  const layer = overlayRoot(fx);
  const c = el(
    'div',
    {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: '15vh',
      height: '15vh',
      transform: 'translate(-50%, -50%)',
      visibility: 'hidden',
      opacity: '0',
      filter: 'drop-shadow(0 0 2px rgba(0,0,0,0.9))',
    },
    layer,
  );
  c.innerHTML = `<svg viewBox="-50 -50 100 100" width="100%" height="100%" fill="none" stroke-linecap="square">
    <g stroke="${PAPER}" stroke-width="2.2">
      <line x1="0" y1="-14" x2="0" y2="-5"/><line x1="0" y1="5" x2="0" y2="14"/>
      <line x1="-14" y1="0" x2="-5" y2="0"/><line x1="5" y1="0" x2="14" y2="0"/>
    </g>
    <path d="M -20 -26 A 33 33 0 0 0 -20 26" stroke="${red}" stroke-width="4"/>
    <path d="M 20 -26 A 33 33 0 0 1 20 26" stroke="${blue}" stroke-width="4"/>
    <path d="M -24 -30 A 38 38 0 0 0 -24 30" stroke="rgba(242,237,228,0.35)" stroke-width="1"/>
    <path d="M 24 -30 A 38 38 0 0 1 24 30" stroke="rgba(242,237,228,0.35)" stroke-width="1"/>
  </svg>`;
  return c;
}

/* scratch vectors (no allocations in per-frame hooks / hot callbacks) */
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();

function goldSparks(ctx: EntranceContext, at: THREE.Vector3, count: number, speed: readonly [number, number], delay: readonly [number, number] = [0, 0]): void {
  ctx.fx.burst({
    count,
    at,
    spread: 0.04,
    velocity: { dir: [0, 1, 0], cone: Math.PI, speed },
    life: [0.25, 0.6],
    size: [0.03, 0.065],
    color: [GOLD, GOLD_HOT, WHITE_HOT],
    gravity: 5,
    drag: 2.6,
    shape: 'spark',
    stretch: 0.06,
    hot: 1,
    intensity: 3.2,
    delay,
  });
}

const ultrakillRicochet: CinematicDef = {
  id: 'ultrakill-ricochet',
  title: 'RIMBALZO ULTRAKILL',
  subtitle: 'V1 — la moneta decide. Il sangue è carburante.',
  owner: 'v1',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, character, colors, slab, rest } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const coinKey = character.vfx.sfxKey || 'mythic_coin';
    const BLUE = colors.primaryHex; // #2A6BFF
    const RED = colors.secondaryHex; // #FF2B2B
    // a hair cooler than the slab blue: saturated #2A6BFF tone-maps towards violet at beam intensities
    const BEAM_BLUE = mixHex(BLUE, '#3FA0FF', 0.4);
    const BLUE_HOT = mixHex(BEAM_BLUE, '#FFFFFF', 0.5);
    const RED_HOT = mixHex(RED, '#FFE6D8', 0.45);
    const ped = ctx.pedestalTop.clone();
    const pedHit = ped.clone().setY(ped.y + 0.03);
    const face = rest.position.clone();
    face.z += 0.12;

    /* ── build (everything parked invisible so its shaders compile during the prelude) ─────── */
    const coins = APEX.map(() => {
      const k = makeCoin(fx);
      k.root.position.copy(FLICK);
      k.root.scale.setScalar(0.0001);
      fx.add(k.root);
      return k;
    });
    const coin = coins[0]!; // the decider: it comes back for the coda
    /* the shot's path: muzzle (lower right of V1's view) → the four coins where they hang → the pedestal */
    const look = new THREE.Matrix4().lookAt(FPS_EYE, _tmp.set(FPS_A.target[0], FPS_A.target[1], FPS_A.target[2]), UP);
    const camX = new THREE.Vector3().setFromMatrixColumn(look, 0);
    const camY = new THREE.Vector3().setFromMatrixColumn(look, 1);
    const camZ = new THREE.Vector3().setFromMatrixColumn(look, 2); // points back at the eye
    const MUZZLE = FPS_EYE.clone().addScaledVector(camZ, -1.05).addScaledVector(camX, 0.5).addScaledVector(camY, -0.34);
    const HANG = APEX.map((a) => a.clone().setY(a.y - DRIFT));
    const PATH = [MUZZLE, ...HANG, pedHit];
    // segment colours climb with the style rank: blue railcannon → white-gold → gold → orange → blood red
    const railSpec: readonly [string, number][] = [
      [BEAM_BLUE, 0.2],
      [mixHex(GOLD_HOT, '#FFFFFF', 0.4), 0.16],
      [GOLD, 0.19],
      ['#FF8D3A', 0.23],
      [RED, 0.42],
    ];
    const rails = railSpec.map(([hex, w]) => makeRail(fx, hex, w));
    fx.onUpdate(() => {
      const cam = fx.camera.position;
      for (const r of rails) faceRail(r, cam);
    });
    const pool = makePool(fx);
    pool.mesh.position.set(ped.x, ped.y + 0.004, ped.z);
    const eye = makeEye(fx);
    const hud = makeStyleHud(fx, RED);
    const cross = makeCrosshair(fx, RED, BLUE);

    /* ════ ACT I · PRESAGIO ══════════════════════════════════════════════════════════════════ */

    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.72, key: 0.55, duration: 0.3 });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.key({ color: mixHex(RED, '#FFD9C8', 0.35), angle: 0.16, duration: 0.3 });
      fx.pedestalGlow(DEEP_RED, 0.9, 0.3);
      fx.haze(HELL, 0.55, 1.6);
      fx.edgeGlow(DEEP_RED, 0.22, 0.4);
      fx.post('saturation', 1.0, 0.3);
    }, [], 0);

    /* S1 · blood falls out of the dark onto the disc */
    c.shot(0, DRIP_A, { to: DRIP_B, hold: T_S2, ease: 'sine.inOut' });
    c.caption(0.1, {
      speaker: 'ULTRAKILL',
      line: "L'umanità è morta. Il sangue è carburante. L'Inferno è pieno.",
      original: 'MANKIND IS DEAD. BLOOD IS FUEL. HELL IS FULL.',
      cps: 40,
      hold: 0.75,
    });
    const DROPS: readonly [number, number, number][] = [
      [0.04, 0.05, -0.5],
      [0.3, -0.16, -0.62],
      [0.47, 0.12, -0.42],
      [0.6, -0.04, -0.66],
      [0.71, 0.18, -0.58],
      [0.8, -0.2, -0.45],
      [0.88, 0.0, -0.55],
      [0.94, 0.09, -0.7],
      [1.0, -0.1, -0.5],
      [1.12, 0.14, -0.48],
      [1.3, -0.05, -0.6],
      [1.45, 0.06, -0.52],
    ];
    const FALL_H = 1.45;
    const FALL_V = 2;
    const FALL_T = (-FALL_V + Math.sqrt(FALL_V * FALL_V + 2 * 9 * FALL_H)) / 9;
    DROPS.forEach(([t, dx, z], i) => {
      tl.call(() => {
        const x = ped.x + dx;
        fx.burst({
          count: 1,
          at: [x, ped.y + FALL_H, z],
          velocity: { dir: [0, -1, 0], cone: 0, speed: FALL_V },
          life: FALL_T,
          size: 0.085,
          color: i % 2 ? RED : RED_HOT,
          gravity: 9,
          shape: 'spark',
          stretch: 0.22,
          hot: 0.35,
          intensity: 3,
        });
        // the splash: a crown of droplets and a thin wet ring
        fx.burst({
          count: 7,
          at: [x, ped.y + 0.02, z],
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.5, 1.4] },
          life: [0.18, 0.32],
          size: [0.014, 0.03],
          color: [RED, RED_HOT, DEEP_RED],
          gravity: 9,
          drag: 1,
          shape: 'dot',
          intensity: 2,
          delay: FALL_T,
        });
        fx.burst({ count: 1, at: [x, ped.y + 0.012, z], life: 0.3, size: 0.06, endScale: 3.2, color: RED, shape: 'ring', intensity: 1.4, delay: FALL_T });
        if (i < 6 || i % 3 === 0) fx.sfx('stat_tick', { volume: 0.16, rate: 0.45 + (i % 3) * 0.04, delay: FALL_T });
      }, [], t);
    });
    tl.fromTo(pool.rad, { value: 0 }, { value: 0.48, duration: 0.85, ease: 'power1.out', immediateRender: false }, 0.04 + FALL_T);
    tl.to(pool.rad, { value: 0.66, duration: 0.9, ease: 'sine.out' }, 0.9 + FALL_T);

    /* S2 · the eye ignites high in the haze; V1 towers around it */
    c.shot(T_S2, WIDE_A, { to: WIDE_B, hold: T_S3 - T_S2 + 0.1, ease: 'sine.inOut' });
    tl.call(() => {
      rig.breathing = 0.35;
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.7 });
      fx.ambience(0.08, 0.3);
      fx.haze(DEEP_RED, 0.7, 1.2);
    }, [], T_S2);
    const giant: Apparition = c.apparition(T_APP, {
      look: 'spectral',
      colorA: '#FF9A2E',
      colorB: EYE_YELLOW,
      at: APP_AT,
      height: APP_H,
      from: 'noise',
      in: 0.6,
      hold: T_IMPACT - T_APP - 0.6 + 0.04,
      out: 0.32,
      rise: 0.3,
      scaleFrom: 0.94,
      opacity: 1,
      intensity: 1.55,
    });
    // the eye rides the giant's lens (camera-facing plane: offsets along the camera's own axes)
    const eyeLocal = new THREE.Vector3((IMG_EYE[0] - 0.5) * giant.width, (0.5 - IMG_EYE[1]) * giant.height, 0.06);
    const eyeFlare = c.flare(T_EYE, [0, 0, 0], { color: EYE_YELLOW, width: 6.5, height: 0.5, intensity: 2.2, in: 0.05, out: 0.75, peak: 0.9 });
    fx.onUpdate(() => {
      const m = giant.mesh;
      _tmp2.set(eyeLocal.x * m.scale.x, eyeLocal.y * m.scale.y, eyeLocal.z).applyQuaternion(m.quaternion).add(m.position);
      eye.mesh.position.copy(_tmp2);
      eye.mesh.quaternion.copy(fx.camera.quaternion);
      eyeFlare.mesh.position.copy(_tmp2);
    });
    tl.fromTo(eye.inten, { value: 0 }, { value: 2.2, duration: 0.05, ease: 'power3.out', immediateRender: false }, T_EYE);
    tl.to(eye.inten, { value: 0.9, duration: 0.35, ease: 'power2.out' }, T_EYE + 0.06);
    tl.to(eye.inten, { value: 1.4, duration: 0.12, ease: 'power2.out' }, T_S4 + 0.05);
    tl.to(eye.inten, { value: 0.8, duration: 0.3, ease: 'power1.out' }, T_S4 + 0.2);
    tl.to(eye.inten, { value: 0, duration: 0.12, ease: 'power2.in' }, T_IMPACT);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.55, rate: 0.9 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 });
      fx.edgeGlow(EYE_YELLOW, 0.18, 0.15);
    }, [], T_EYE);
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.4, rate: 0.95 });
      fx.post('exposure', 0.85, 0.4);
      fx.edgeGlow(DEEP_RED, 0.2, 0.5);
    }, [], T_APP + 0.1);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · the four-coin toss, close and low */
    c.shot(T_S3, FLIP_A, { to: FLIP_B, hold: T_S4 - T_S3, ease: 'power2.inOut' });
    tl.call(() => {
      fx.key({ color: mixHex(GOLD_HOT, RED, 0.25), intensity: 0.75, angle: 0.24, duration: 0.2 });
      fx.ambience(0.12, 0.2);
    }, [], T_S3);
    const coinTrails: ((fade?: number) => void)[] = [];
    coins.forEach((k, i) => {
      const L = LAUNCH[i]!;
      const D = FLIGHT[i]!;
      const A = APEX[i]!;
      const arrive = L + D;
      tl.set(k.root.scale, { x: 1, y: 1, z: 1 }, L);
      tl.call(() => {
        fx.sfx(coinKey, { volume: i === 0 ? 0.95 : 0.5, rate: 1 + i * 0.08 });
        coinTrails[i] = fx.trail(k.root, { color: GOLD, width: 0.05, length: 16, intensity: 1.7 });
        fx.burst({
          count: 10,
          at: FLICK,
          spread: 0.03,
          velocity: { dir: [-0.4, 1, 0], cone: 0.7, speed: [1.5, 3.5] },
          life: [0.12, 0.26],
          size: [0.018, 0.035],
          color: [GOLD_HOT, WHITE_HOT],
          drag: 3,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.burst({ count: 1, at: FLICK, life: 0.16, size: 0.3, endScale: 0.3, color: GOLD_HOT, shape: 'star', intensity: 4, spin: 3 });
      }, [], L);
      // true projectile arc: linear in x/z, quadratic ease-out (= constant gravity) in y
      tl.fromTo(k.root.position, { x: FLICK.x, z: FLICK.z }, { x: A.x, z: A.z, duration: D, ease: 'none', immediateRender: false }, L);
      tl.fromTo(k.root.position, { y: FLICK.y }, { y: A.y, duration: D, ease: 'power2.out', immediateRender: false }, L);
      // end over end: exactly 4 turns, so the face meets the lens at the apex glint
      tl.fromTo(k.spin.rotation, { x: 0, z: 0.2 }, { x: -Math.PI * 8, z: -0.2 + i * 0.08, duration: D, ease: 'power1.out', immediateRender: false }, L);
      // hang at the top of the arc until the shot finds it (exactly at HANG[i] on HIT[i])
      tl.to(k.root.position, { y: A.y - DRIFT, x: A.x + (i % 2 ? 0.02 : -0.02), duration: HIT[i]! - arrive, ease: 'sine.in' }, arrive);
      tl.to(k.spin.rotation, { x: `-=${0.9}`, duration: HIT[i]! - arrive, ease: 'none' }, arrive);
      // apex glint — the ricoshot window
      tl.call(() => {
        const p = k.root.position;
        fx.burst({ count: 1, at: p, life: 0.3, size: 0.8, endScale: 0.25, color: GOLD_HOT, shape: 'star', intensity: 5, spin: 2.2 });
        fx.burst({ count: 1, at: p, life: 0.24, size: 0.45, endScale: 1.6, color: GOLD, shape: 'ring', intensity: 2.2 });
        fx.sfx('stat_tick', { volume: 0.3, rate: 1.4 + i * 0.1 });
      }, [], arrive);
      tl.to(k.glow, { value: 2.6, duration: 0.04, ease: 'power2.out' }, arrive);
      tl.to(k.glow, { value: 0.7, duration: 0.16, ease: 'power2.in' }, arrive + 0.04);
      tl.to(k.rim, { value: 4, duration: 0.04 }, arrive);
      tl.to(k.rim, { value: 1.8, duration: 0.16 }, arrive + 0.04);
    });

    /* S4 · the coins hang in a zigzag in front of the giant */
    c.shot(T_S4, COINS_A, { to: COINS_B, hold: T_S5 - T_S4, ease: 'sine.inOut' });
    tl.call(() => {
      fx.ambience(0.1, 0.2);
      fx.key({ color: mixHex(GOLD_HOT, RED, 0.3), intensity: 0.65, angle: 0.3, duration: 0.2, aim: [0, 2.6, -0.6] });
    }, [], T_S4);
    const band = c.cutIn(T_CUTIN, {
      focus: CUT_FOCUS,
      zoom: CUT_ZOOM,
      from: 'left',
      y: 0.74,
      height: 0.22,
      slant: 7,
      label: 'RICOSHOT',
      sublabel: 'marksman · 4 monete',
      labelFont: 'syne',
      colorA: '#3A0306',
      colorB: EYE_YELLOW,
      in: 0.12,
      hold: 0.3,
      out: 0.12,
      seed: 11,
    });
    {
      // the lens flares on the art (inside the portrait layer: it follows the zoom)
      const p = band.toWindow(IMG_EYE[0], IMG_EYE[1]);
      const d = band.geom.imgH * 0.075;
      const glow = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x - d / 2}px`,
          top: `${p.y - d / 2}px`,
          width: `${d}px`,
          height: `${d}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle, #FFFFFF 0%, #FFF3A0 22%, rgba(255,200,40,0.85) 42%, rgba(255,160,20,0) 70%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      const streak = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x - d * 5}px`,
          top: `${p.y - 1.5}px`,
          width: `${d * 10}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(255,210,31,0) 0%, #FFE890 40%, #FFFFFF 50%, #FFE890 60%, rgba(255,210,31,0) 100%)',
          mixBlendMode: 'screen',
          boxShadow: '0 0 10px #FFD21F',
          opacity: '0',
        },
        band.art,
      );
      const tOn = T_CUTIN + 0.12;
      tl.fromTo(glow, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.06, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glow, { scale: 1.35, duration: 0.14, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.06);
      tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
      tl.to(streak, { opacity: 0, duration: 0.2, ease: 'power1.in' }, tOn + 0.18);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 });
      fx.sfx('vfx_mech', { volume: 0.35, rate: 1.35 });
    }, [], T_CUTIN);

    /* S5 · first person: the crosshair on coin #1, the style HUD on the right */
    c.shot(T_S5, FPS_A, { to: FPS_B, hold: 0.42, ease: 'power2.inOut' });
    tl.call(() => {
      rig.breathing = 0;
      fx.ambience(0.14, 0.1);
      fx.post('vignette', 1.1, 0.1);
    }, [], T_S5);
    tl.set([cross, hud.root], { visibility: 'visible' }, T_S5);
    tl.fromTo(cross, { opacity: 0, scale: 1.5 }, { opacity: 0.95, scale: 1, duration: 0.04, ease: 'power3.out', immediateRender: false }, T_S5);
    tl.to(cross, { opacity: 0, duration: 0.03 }, T_IMPACT);
    tl.set(cross, { visibility: 'hidden' }, T_IMPACT + 0.04);
    tl.fromTo(hud.root, { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.05, ease: 'power3.out', immediateRender: false }, T_S5);

    // rank changes: the new letter slams in, the meter refills
    const rankUp = (k: number, t: number, punch: number): void => {
      const r = hud.ranks[k]!;
      // opacity by instant sets only: ranks follow each other 0.02 s apart inside the slow motion
      for (let j = 0; j < k; j++) tl.set(hud.ranks[j]!, { opacity: 0 }, t);
      tl.set(r, { opacity: 1 }, t);
      tl.fromTo(r, { scale: 1 + punch, skewX: -10 }, { scale: 1, skewX: -10, duration: 0.02 + punch * 0.05, ease: 'back.out(2.4)', immediateRender: false }, t);
      tl.fromTo(r, { filter: 'brightness(2.4)' }, { filter: 'brightness(1)', duration: 0.05 + punch * 0.12, ease: 'power2.out', immediateRender: false }, t);
      tl.fromTo(hud.fill, { scaleX: k >= R_UK ? 1 : 0.15 }, { scaleX: k >= R_UK ? 1 : 0.9, duration: k >= R_UK ? 0.01 : 0.05, ease: 'power2.out', immediateRender: false }, t);
    };

    /* BANG — the railcannon from the lower right of V1's view onto coin #1 */
    tl.call(() => {
      const r = rails[0]!;
      aimRail(r, MUZZLE, HANG[0]!);
      r.head.value = 1;
      r.tail.value = 0;
      r.inten.value = 2.4;
      fx.bolt(MUZZLE, HANG[0]!, { color: BLUE_HOT, segments: 20, jitter: 0.02, branches: 1, duration: 0.3, width: 0.011, intensity: 5 });
      fx.sfx('mythic_laser', { volume: 0.95 });
      fx.sfx(coinKey, { volume: 0.9, rate: 1.45 });
      fx.hitStop(0.12, 0.03);
      fx.flash(BLUE_HOT, 0.06, 0.08);
      fx.fov(-4);
      fx.shake(0.25);
      fx.post('chroma', 0.012, 0.04);
      fx.light(HANG[0]!, { color: BLUE_HOT, intensity: 14, duration: 0.35, distance: 6 });
      // muzzle flash
      fx.burst({ count: 1, at: MUZZLE, life: 0.1, size: 0.32, endScale: 0.5, color: BLUE_HOT, shape: 'star', intensity: 4, spin: 2 });
      fx.burst({
        count: 16,
        at: MUZZLE,
        spread: 0.02,
        velocity: { dir: _tmp.subVectors(HANG[0]!, MUZZLE).normalize(), cone: 0.5, speed: [3, 7] },
        life: [0.06, 0.14],
        size: [0.02, 0.04],
        color: [BLUE_HOT, WHITE_HOT],
        drag: 4,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_SHOT);
    c.ramp(T_SHOT + 0.004, 0.28, { in: 0.05, hold: 0.62, out: 0.2 });
    tl.call(() => void fx.post('chroma', 0.003, 0.15), [], T_SHOT + 0.03);
    // every segment of the chain is gone by the cut to the impact (the new angle must read clean)
    tl.to(rails[0]!.inten, { value: 0, duration: T_IMPACT - T_SHOT - 0.05, ease: 'power2.in' }, T_SHOT + 0.04);
    tl.to(rails[0]!.tail, { value: 1, duration: T_IMPACT - T_SHOT - 0.07, ease: 'power2.in' }, T_SHOT + 0.06);

    // the ricochets: each struck coin rings, bursts gold and is kicked away white-hot; the shot seeks the next one
    const RANK_COLORS = RANKS.map((r) => r[2]);
    coins.forEach((k, i) => {
      const th = HIT[i]!;
      const at = HANG[i]!;
      tl.call(() => {
        coinTrails[i]?.(0.1);
        if (i > 0) {
          fx.sfx(coinKey, { volume: 0.75, rate: 1.1 + i * 0.15 });
          fx.hitStop(0.05, 0.05);
          fx.flash(RANK_COLORS[i]!, 0.1, 0.06);
          fx.shake(0.12 + i * 0.04);
        }
        goldSparks(ctx, at, 60 + i * 15, [3, 8 + i]);
        fx.burst({ count: 1, at, life: 0.2, size: 1.2 + i * 0.15, endScale: 0.4, color: WHITE_HOT, shape: 'star', intensity: 5, spin: 1.5 });
        fx.shockwave(at, { color: RANK_COLORS[i]!, radius: 0.8 + i * 0.15, duration: 0.28, thickness: 0.05, facing: 'camera', intensity: 2.2 });
        if (i > 0) fx.light(at, { color: RANK_COLORS[i]!, intensity: 16, duration: 0.25, distance: 5 });
        // and the next segment leaves
        const r = rails[i + 1]!;
        aimRail(r, at, PATH[i + 2]!);
        r.head.value = 0;
        r.tail.value = 0;
        r.inten.value = i === 3 ? 0 : 2.6;
      }, [], th);
      tl.to(k.heat, { value: 1, duration: 0.01 }, th);
      tl.to(k.glow, { value: 2.2, duration: 0.01 }, th);
      tl.to(k.root.position, { x: `+=${(i % 2 ? 1 : -1) * (0.7 + i * 0.1)}`, y: `+=${2.6 + i * 0.3}`, z: `+=${0.4}`, duration: 0.45, ease: 'power2.out' }, th + 0.005);
      tl.to(k.spin.rotation, { x: `-=${24}`, y: `+=${5}`, duration: 0.5, ease: 'power1.out' }, th + 0.005);
      tl.to(k.heat, { value: 0.1, duration: 0.6, ease: 'power1.out' }, th + 0.12);
      tl.to(k.glow, { value: 0.3, duration: 0.6, ease: 'power1.out' }, th + 0.12);
      if (i > 0) tl.set(k.root.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, T_S7);
      // the rank climbs D → C → B → A, the feed counts the ricoshots
      rankUp(i, th, 0.35 + i * 0.08);
      tl.call(() => {
        hud.feedCount.textContent = i > 0 ? `×${i + 1}` : '';
      }, [], th);
      if (i === 0) tl.fromTo(hud.feed, { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.03, ease: 'power3.out', immediateRender: false }, th);
      else tl.fromTo(hud.feedCount, { scale: 1.8 }, { scale: 1, duration: 0.04, ease: 'back.out(3)', immediateRender: false }, th);
      // segment i+1 travels coin → next coin (the last one waits for the bend down)
      if (i < 3) {
        const r = rails[i + 1]!;
        const t0 = th + 0.002;
        tl.fromTo(r.head, { value: 0 }, { value: 1, duration: SEG - 0.004, ease: 'none', immediateRender: false }, t0);
        const tf = t0 + SEG + 0.01;
        tl.to(r.inten, { value: 0, duration: T_IMPACT - tf - 0.005, ease: 'power2.in' }, tf);
        tl.to(r.tail, { value: 1, duration: T_IMPACT - tf - 0.005, ease: 'power1.in' }, tf);
      }
    });

    /* the last coin bends the shot STRAIGHT DOWN, blood-red and amplified — S */
    {
      const r = rails[4]!;
      tl.set(r.inten, { value: 3.2 }, T_DOWN);
      tl.fromTo(r.head, { value: 0 }, { value: 1, duration: T_IMPACT - T_DOWN, ease: 'power2.in', immediateRender: false }, T_DOWN);
      tl.call(() => {
        fx.sfx('mythic_laser', { volume: 0.7, rate: 0.75 });
        fx.bolt(HANG[3]!, pedHit, { color: BLUE_HOT, segments: 14, jitter: 0.05, branches: 2, duration: 0.3, width: 0.015, intensity: 4.5, delay: 0.035 });
        fx.flash(RED_HOT, 0.12, 0.08);
      }, [], T_DOWN);
      rankUp(R_S, T_DOWN, 0.6);
      tl.to(r.inten, { value: 0, duration: 0.35, ease: 'power2.in' }, T_IMPACT + 0.12);
      tl.to(r.tail, { value: 1, duration: 0.35, ease: 'power2.in' }, T_IMPACT + 0.16);
    }

    /* S6 · worm's eye up the column: impact on the pedestal — SS */
    c.shot(T_IMPACT, WORM_A, { to: WORM_B, hold: T_S7 - T_IMPACT, ease: 'expo.out', roll: -0.08, rollTo: -0.02 });
    rankUp(R_SS, T_IMPACT, 0.7);
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.9 });
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 1.1 });
      fx.shockwave(pedHit, { color: RED, radius: 3.6, duration: 0.6, facing: 'y', intensity: 4, thickness: 0.06 });
      fx.shockwave(_tmp.copy(ped).setY(ped.y + 0.012), { color: BLUE_HOT, radius: 2.5, duration: 0.5, facing: 'y', intensity: 3, thickness: 0.045, delay: 0.06 });
      fx.sphere(_tmp.copy(ped).setY(ped.y + 0.15), { mode: 'energy', radius: 0.7, color: RED, intensity: 3, duration: 0.34, grow: 0.07 });
      fx.crack(_tmp.copy(ped).setY(ped.y + 0.008), { color: RED, radius: 0.95, duration: 1.3, intensity: 4, scale: 3.6 });
      fx.burst({
        count: 110,
        at: _tmp.copy(ped).setY(ped.y + 0.06),
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.25, speed: [3, 9] },
        life: [0.3, 0.7],
        size: [0.024, 0.055],
        color: [RED, RED_HOT, '#FFF1E8'],
        gravity: 9,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.9,
        intensity: 3.2,
      });
      fx.burst({
        count: 50,
        at: _tmp.copy(ped).setY(ped.y + 0.05),
        ring: { radius: [0.1, 0.3], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.8], radial: [3, 7] },
        life: [0.25, 0.5],
        size: [0.02, 0.045],
        color: [BLUE, BLUE_HOT],
        gravity: 4,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      fx.burst({
        count: 18,
        at: _tmp.copy(ped).setY(ped.y + 0.1),
        ring: { radius: [0.3, 0.8], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.8], radial: [0.6, 1.4] },
        life: [0.8, 1.2],
        size: [0.35, 0.7],
        endScale: 2.2,
        color: ['#5A2A2A', '#6B3A34', '#4A2424'],
        gravity: -0.6,
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.8,
      });
      fx.light(_tmp.copy(ped).setY(ped.y + 0.45), { color: RED, intensity: 26, duration: 0.6, distance: 8 });
      fx.shake(0.6);
      fx.fov(8);
      fx.flash(RED_HOT, 0.14, 0.16);
      fx.haze(RED, 0.4, 0.9);
      fx.pedestalGlow(RED, 6, 0.08);
      fx.pedestalKick(22, 1.3);
      fx.post('saturation', 1.25, 0.15);
      fx.post('exposure', 1.0, 0.12);
      fx.post('vignette', 1.0, 0.2);
      fx.ambience(0.22, 0.1);
      // the blast splatters the pool outwards
      fx.burst({
        count: 40,
        at: _tmp.copy(ped).setY(ped.y + 0.03),
        ring: { radius: [0.15, 0.45], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1, 2.6], radial: [1.5, 3.5] },
        life: [0.35, 0.6],
        size: [0.03, 0.06],
        color: [BLOOD, DEEP_RED],
        gravity: 9,
        drag: 0.8,
        shape: 'dot',
        blend: 'alpha',
        intensity: 1.1,
      });
    }, [], T_IMPACT);
    c.tableQuake(T_IMPACT, { height: 0.3, tilt: 0.12, duration: 0.6, stagger: 0.025 });
    // the giant tears apart in the blast
    tl.to(giant.glitch, { value: 1, duration: 0.08, ease: 'power2.out' }, T_IMPACT);
    tl.to(giant.warp, { value: 1, duration: 0.15, ease: 'power2.out' }, T_IMPACT);
    tl.to(pool.glow, { value: 1, duration: 0.05 }, T_IMPACT);
    tl.to(pool.glow, { value: 0.25, duration: 0.5, ease: 'power2.out' }, T_IMPACT + 0.06);

    /* the slab is forged inside the column and GROUND-SLAMS onto its rest point — ULTRAKILL */
    reveal(ctx, tl, T_FORGE);
    enterFrom(ctx, tl, T_FORGE, { offset: [0, 1.15, 0.05], rot: [-0.3, 0, 0.06], duration: T_SLAM - T_FORGE, ease: 'power3.in', rotEase: 'power2.in' });
    tl.call(() => slab.pulse(3, 0.5), [], T_FORGE);
    for (const t of [T_FORGE + 0.1, T_FORGE + 0.16]) {
      tl.call(() => {
        const g = fx.ghost(slab, { color: BLUE_HOT, opacity: 0.55, intensity: 1.8, portrait: 0.3, duration: 0.22 });
        fx.tween(g.opacity, { value: 0, duration: 0.2, ease: 'power2.in' });
      }, [], t);
    }
    squash(ctx, tl, T_SLAM, 0.14, 0.34);
    rattle(ctx, tl, T_SLAM + 0.01, 0.022, 0.22, 6);
    // a light punch only: the word is ~2× wider than a letter rank and, scaled from the right edge, a big
    // punch spills across the slab right on the slam frame
    rankUp(R_UK, T_SLAM, 0.28);
    tl.fromTo(hud.bonus, { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.04, ease: 'power3.out', immediateRender: false }, T_SLAM);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.8 });
      fx.sfx('clash_hit', { volume: 0.45, rate: 0.85 });
      fx.hitStop(0.06, 0.05);
      fx.shake(0.4);
      fx.shockwave(pedHit, { color: RED_HOT, radius: 2.4, duration: 0.45, facing: 'y', intensity: 3.2, thickness: 0.07 });
      fx.light(_tmp.copy(ped).setY(ped.y + 0.12).add(_tmp2.set(0, 0, 0.7)), { color: RED_HOT, intensity: 10, duration: 0.35 });
      fx.post('chroma', 0, 0.35);
      fx.burst({
        count: 36,
        at: _tmp.copy(ped).setY(ped.y + 0.08),
        ring: { radius: [0.3, 0.6], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.5, 4.5], radial: [1, 3] },
        life: [0.25, 0.55],
        size: [0.02, 0.045],
        color: [RED, GOLD_HOT, '#FFF1E8'],
        gravity: 8,
        drag: 1.8,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
      // blood is fuel: a short, dense rain of blood-red streaks across the slab face
      fx.stream({
        rate: 180,
        duration: 0.32,
        count: 0,
        at: [0.05, 2.9, -0.25],
        spread: [1.5, 0.15, 0.14],
        velocity: { dir: [0, -1, 0], cone: 0.06, speed: [4, 6.5] },
        life: [0.4, 0.58],
        size: [0.035, 0.06],
        color: [RED, BLOOD, DEEP_RED],
        gravity: 9,
        drag: 0.2,
        shape: 'spark',
        stretch: 0.4,
        hot: 0,
        intensity: [1.4, 1.8],
      });
    }, [], T_SLAM);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S7 · the hero: blood is fuel, then the coin decides */
    c.shot(T_S7, HERO_A, { to: HERO_END, hold: T_SETTLE - T_S7 + 0.2, ease: 'sine.inOut' });
    tl.to(hud.root, { opacity: 0, x: 30, duration: 0.12, ease: 'power2.in' }, T_S7 - 0.04);
    tl.set(hud.root, { visibility: 'hidden' }, T_S7 + 0.1);
    c.lightsUp(T_S7, { ambience: 0.36, exposure: 0.98, key: 1.1, duration: 0.25 });
    tl.call(() => {
      rig.breathing = 0.25;
      fx.post('saturation', 1.05, 0.4);
      fx.post('vignette', 0.9, 0.3);
      fx.edgeGlow(DEEP_RED, 0.08, 0.3);
      fx.pedestalGlow(mixHex(RED, GOLD, 0.35), 2.4, 0.4);
    }, [], T_S7);
    c.heroFrame(T_HERO, { color: GOLD });

    // V1 drinks the pool: red streaks rise off the disc into the glass, the kintsugi flares
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.4, rate: 1.35 });
      fx.stream({
        rate: 240,
        duration: 0.36,
        count: 0,
        at: _tmp.copy(ped).setY(ped.y + 0.03),
        ring: { radius: [0.12, 0.42], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.05, speed: [2.7, 3.1], radial: [-0.75, -0.55] },
        life: [0.36, 0.4],
        size: [0.03, 0.05],
        color: [RED, RED_HOT, DEEP_RED],
        drag: 0.2,
        shape: 'spark',
        stretch: 0.09,
        hot: 0.3,
        intensity: [1.8, 2.4],
      });
      fx.stream({
        rate: 160,
        duration: 0.2,
        count: 0,
        at: face,
        ring: { radius: [1.02, 1.18], axis: 'z' },
        velocity: { radial: [-3.5, -3.3] },
        life: [0.31, 0.33],
        size: [0.03, 0.05],
        color: [RED, RED_HOT, BLOOD],
        shape: 'spark',
        stretch: 0.06,
        hot: 0.25,
        intensity: [1.8, 2.4],
      });
    }, [], T_DRINK);
    tl.to(pool.glow, { value: 1.2, duration: 0.12, ease: 'power2.out' }, T_DRINK);
    tl.to(pool.rad, { value: 0, duration: T_HEALED - T_DRINK, ease: 'power2.in' }, T_DRINK + 0.04);
    tl.call(() => {
      slab.pulse(3.4, 0.5);
      fx.burst({ count: 1, at: face, life: 0.26, size: 2.7, endScale: 0.4, color: RED_HOT, shape: 'ring', intensity: 1.1 });
      fx.light(face, { color: RED_HOT, intensity: 7, duration: 0.4, distance: 4 });
      fx.sfx('rarity_rare', { volume: 0.25, rate: 0.8 });
    }, [], T_HEALED);
    tl.call(() => slab.sweep(0.5, 2.0), [], T_HEALED + 0.06);

    /* CODA · la moneta decide */
    tl.set(coin.root.scale, { x: 1, y: 1, z: 1 }, T_FALL);
    tl.set(coin.heat, { value: 0.2 }, T_FALL);
    tl.set(coin.root.position, { x: LAND.x + 0.06, y: 4.4, z: LAND.z - 0.04 }, T_FALL);
    tl.to(coin.root.position, { x: LAND.x, z: LAND.z, duration: T_TINK - T_FALL, ease: 'none' }, T_FALL);
    tl.to(coin.root.position, { y: LAND.y + COIN_R * Math.sin(WOB_A) + COIN_T * 0.5 * Math.cos(WOB_A), duration: T_TINK - T_FALL, ease: 'power2.in' }, T_FALL);
    // spin straight into the wobble's start orientation (y = z = 0 → XYZ ≡ YXZ, no pop at the tink)
    tl.call(() => coin.spin.rotation.set(X_LAND + 13.2, 0, 0.22, 'YXZ'), [], T_FALL);
    tl.fromTo(coin.spin.rotation, { x: X_LAND + 13.2 }, { x: X_LAND, duration: T_TINK - T_FALL, ease: 'power1.out', immediateRender: false }, T_FALL);
    tl.fromTo(coin.spin.rotation, { z: 0.22 }, { z: 0, duration: T_TINK - T_FALL, ease: 'power2.in', immediateRender: false }, T_FALL);
    // Euler's-disk wobble state (driven by tl tweens, applied per frame)
    const wob = { on: 0, a: WOB_A, p: 0, hop: 0 };
    fx.onUpdate(() => {
      if (wob.on < 0.5) return;
      coin.spin.rotation.set(-Math.PI / 2 + wob.a, wob.p, 0, 'YXZ');
      coin.root.position.y = LAND.y + COIN_R * Math.sin(wob.a) + COIN_T * 0.5 * Math.cos(wob.a) + wob.hop;
    });
    tl.set(wob, { on: 1, a: WOB_A, p: 0, hop: 0 }, T_TINK);
    tl.call(() => {
      fx.sfx(coinKey, { volume: 0.55, rate: 1.18 });
      fx.burst({
        count: 9,
        at: _tmp.copy(LAND).setY(LAND.y + 0.02),
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.8, 2] },
        life: [0.15, 0.3],
        size: [0.014, 0.028],
        color: [GOLD_HOT, WHITE_HOT],
        gravity: 6,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 2.6,
      });
    }, [], T_TINK);
    tl.to(wob, { hop: 0.09, duration: 0.07, ease: 'power2.out' }, T_TINK);
    tl.to(wob, { hop: 0, duration: 0.07, ease: 'power2.in' }, T_TINK + 0.07);
    tl.to(wob, { a: 0, duration: T_GLINT - T_TINK, ease: 'power2.in' }, T_TINK);
    tl.to(wob, { p: Math.PI * 6, duration: T_GLINT - T_TINK, ease: 'power2.in' }, T_TINK);
    tl.to(coin.heat, { value: 0, duration: 0.3 }, T_TINK);
    // decided: it glints, then pops like a collected pickup
    tl.call(() => {
      fx.burst({ count: 1, at: _tmp.copy(LAND).setY(LAND.y + 0.06), life: 0.24, size: 0.42, endScale: 0.2, color: GOLD_HOT, shape: 'star', intensity: 4, spin: 2 });
    }, [], T_GLINT);
    tl.to(coin.glow, { value: 1.8, duration: 0.05 }, T_GLINT);
    tl.to(coin.root.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.1, ease: 'back.in(2.2)' }, T_POP);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.3, rate: 1.4 });
      fx.burst({
        count: 10,
        at: _tmp.copy(LAND).setY(LAND.y + 0.08),
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.6, 1.6] },
        life: [0.25, 0.45],
        size: [0.025, 0.05],
        color: [GOLD_HOT, GOLD],
        gravity: -0.5,
        drag: 2,
        shape: 'star',
        spin: [-4, 4],
        intensity: 3,
      });
    }, [], T_POP + 0.08);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.06 }, T_POP + 0.2);
  },
};

export default ultrakillRicochet;
