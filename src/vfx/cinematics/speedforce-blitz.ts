import * as THREE from 'three/webgpu';
import { abs, attribute, float, max, mix, mx_noise_float, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { BurstOptions } from '../particles';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, squash, slabPoint, mixHex } from '../choreo';
import { SLAB } from '../../engine/layout';
import { cutscene, orbit, SHOT, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  BLITZ DELLA FORZA VELOCE — The Flash (Barry Allen, DC)        ~5.3 s timeline
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s prelude; real time ≈ +1.4 s: "Flash time" is a 0.1× speed ramp of the whole world, plus the slow-mo
 *  of the punch and two hit-stops.)
 *
 *  The grammar of a speedster: everything is either a blur or frozen. The cutscene alternates the two — a tiny
 *  still object, a vibration, a blur too fast for the camera, then the world STOPS and we see it from inside
 *  Barry's head (he alone moves, his lightning alone is alive), then time slams back in with one punch.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  MACRO, low, slow push · THE RING. The vault goes dark. In the key light hovers a small gold
 *                ring with the red lightning-bolt emblem on its lid — Barry's costume ring. Static ticks off it,
 *                sparks crawl over the gold. Caption: «Mi chiamo Barry Allen, e sono l'uomo più veloce del
 *                mondo.» (the show's opening line). 0.80 *click*: the spring-loaded lid flips off like a tossed coin, gold light pours out;
 *                0.98 the suit springs out of the ring — the classic Silver Age gag: the compressed costume
 *                expands on contact with the air — here it is the SLAB that shoots out of the ring at 3 % scale
 *                and unfolds to full size, in a burst of red streamers.
 *  S2 1.10–1.93  LOW MEDIUM, dutch · VIBRATING AT FREQUENCY. The slab hovers over the ring, buzzing: a red and
 *                a gold double flicker out of phase (molecular vibration), a lightning bolt hits it from above,
 *                Speed Force static crawls around its frame (TSL electric sheath). The Flash himself towers in
 *                the haze behind the pedestal (duotone apparition, crimson on gold). He sets like a sprinter.
 *                1.86 ZIP — mythic_thunder (the character's sfx): the slab is simply gone, an afterimage stays.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.93–3.11  WIDE, high · THREE LAPS OF THE TABLE. Accelerating laps around the whole Monolith Table,
 *                banking into the hairpins: speed band + white core + scorch line on the basalt (analytic path
 *                ribbons), lightning crackling in its wake, sparks and dust, a light painting the table, the
 *                motorised key spotlight hopelessly chasing it, the slabs on the table hopping as it blows past.
 *                The giant Flash shudders with speed (apparition glitch). Doppler whooshes.
 *                ~2.5 AUTOVELOX: on the second lap's front pass a speed camera photographs it — flash bulb, shutter,
 *                0.12 s freeze-frame, «AUTOVELOX ▸ 1.079.252.848 km/h» (the speed of light; Barry is a CSI, he'd
 *                file the ticket himself).
 *  S4 3.11–3.28  (≈1.07 s real) LOW TRACKING SHOT · FLASH TIME. Hard cut into his perception: SPEED RAMP 0.1×.
 *                The world freezes — the lap's sparks and dust hang in the air, five lightning bolts are caught
 *                mid-strike (frozen arcs), the grade drains to cold grey — and only he moves, at a jog, out of
 *                the hairpin and into the front lane, his own lightning still crackling in real time, leaving
 *                four time remnants frozen behind him (red, gold, red, gold). Radio: «Corri, Barry. Corri!».
 *                CUT-IN (real time, inside the frozen world): the eyes behind the cowl, gold lightning
 *                crackling in them — «PUGNO A MASSA INFINITA».
 *  S5 3.28–3.70  FROM P2'S SIDE, push · INFINITE MASS PUNCH. Time slams back in: the frozen bolts shatter, the
 *                hanging dust blows away in his wake, he covers the lane in a blink, brakes, his time remnants
 *                are dragged into him by Speed Force lightning — and he punches straight at the lens: the Flash
 *                emblem as a white-hot impact frame, a shell of light, focus lines, every slab on the table
 *                jumps — SPEED RAMP 0.22× on the shockwave.
 *
 *  III · HERO FRAME
 *  S6 3.70–5.34  LOW, from P1's side → mythic pose. heroFrame + title at 3.78 (the emblem's gold). Residual
 *                static crackles along the frame, the cocky glint, the electric sheath dies out. Settle.
 *
 *  Source nods: the costume ring that springs open · «My name is Barry Allen, and I'm the fastest man alive» ·
 *  vibrating at frequency · the Speed Force lightning trail in red & gold · time remnants · "Flash time"
 *  (the frozen world of the TV show) · «Run, Barry, run!» · the Infinite Mass Punch · the lightning-bolt emblem
 *  · Barry the forensic scientist vs. the speed camera · eternally late (the title card's line).
 *
 *  Sound (the character's theme plays underneath): static + ticks · ui_click + mythic_coin (the lid) ·
 *  card_whoosh (the suit) · vfx_lightning + mythic_charge (vibration) · mythic_thunder (ZIP, the signature) ·
 *  doppler whooshes · ui_click (shutter) · mythic_timestop (Flash time) · whoosh (cut-in) · vfx_lightning (time
 *  resumes) · mythic_punch + vfx_impact + mythic_rumble · mythic_coin glint.
 */

type FU = THREE.UniformNode<'float', number>;

const ELEC = '#FFE14A';
const HOT = '#FFF7D6';
const GOLD = '#FFD000';
const RING_GOLD = '#D9A23A';
const CRIMSON = '#D2122E';
const COLD = '#9DB8FF';
const DUST = ['#8E877C', '#6E6A64', '#B3AA9A'] as const;

/* ── the portrait (public/assets/portraits/the-flash.webp, 640×768): Barry's eyes behind the cowl ── */
const EYES_FOCUS = [0.675, 0.7] as const;
const EYE_L = [0.605, 0.68] as const;
const EYE_R = [0.746, 0.713] as const;

/* ── track (world units, table top y = 0) ── */
const RX = 8.0;
const RZ = 3.3;
const CZ = -0.25;
const TRACK_Y = 0.95;
const LAPS = 3;
const THETA0 = Math.PI; // start parameter: left hairpin
const ACC = 0.6; // speed profile g(τ) = (τ + ACC τ²)/(1+ACC): final speed 2.2× the launch speed
const TAU_IN = 0.15; // launch blend (pedestal → track), in lap-phase fraction

/* ── timeline (seconds, from the start of this choreography) ── */
const T_CLICK = 0.8; // the ring's lid springs open
const T_POP = 0.98; // the suit (slab) springs out of the ring
const T_S2 = 1.1;
const T_LAUNCH = 1.86;
const T_S3 = T_LAUNCH + 0.07;
const T_LAPS = 1.25; // launch + three laps
const T_GLIDE = 0.17; // Flash time (timeline seconds at a 0.1× ramp ≈ 1.07 s real)
const T_BRAKE = 0.17; // the dash into the pedestal (real speed again)
const T_PATH = T_LAPS + T_GLIDE + T_BRAKE;
const T_FT = T_LAUNCH + T_LAPS; // 3.11 — cut into Flash time
const T_DASH = T_FT + T_GLIDE; // 3.28 — time resumes
const T_SLAM = T_DASH + 0.12; // 3.40 — infinite mass punch
const T_STOP = T_LAUNCH + T_PATH;
const T_S6 = T_SLAM + 0.3;
const T_HERO = T_S6 + 0.08;
const T_SETTLE = 5.12;
const T_END = 5.34;

/* ── trails ── */
const WIN_BAND = 0.085; // seconds of path shown by the speed band
const WIN_GROUND = 0.3; // seconds of path scorched on the table
const N_BAND = 64;
const N_GROUND = 72;
const FD = 1 / 240; // finite-difference step for velocity / acceleration

/* ── time remnants & emblem ── */
const ECHO_F = [0.34, 0.52, 0.7, 0.88] as const; // fractions of Flash time where a remnant is left behind
const RUSH = 0.06; // the remnants converge into the slab, landing exactly on the punch
const FACE = SLAB.D / 2 + 0.01; // a ghost sits just above the glass
/** Flash emblem bolt, ring radius 1: a bold Z-shaped zigzag whose tips poke just past the ring. */
const BOLT = [
  [0.62, 1.02],
  [-0.56, -0.1],
  [0.04, -0.1],
  [-0.62, -1.02],
  [0.56, 0.1],
  [-0.04, 0.1],
] as const;

/* ── the ring (Barry's costume ring) hovering over the pedestal ── */
const RING_AT = new THREE.Vector3(0, 0.56, -0.55);
const RING_R = 0.1;

/* ── camera ── */
const MACRO_A = orbit({ target: [RING_AT.x, RING_AT.y + 0.02, RING_AT.z], yaw: 26, pitch: 14, dist: 1.0, fov: 30 });
const MACRO_B = orbit({ target: [RING_AT.x, RING_AT.y + 0.03, RING_AT.z], yaw: 12, pitch: 10, dist: 0.74, fov: 30 });
const VIB_A = orbit({ target: [0, 1.75, -0.55], yaw: -16, pitch: -9, dist: 4.4, fov: 46 });
const VIB_B = orbit({ target: [0, 1.72, -0.55], yaw: -9, pitch: -7, dist: 3.7, fov: 45 });
const WIDE: CameraPose = { position: [0, 8.3, 10.5], target: [0, 0.45, -0.5], fov: 47 };
/** Slow lateral drift during the laps (parallax, keeps both hairpins in frame). */
const CREEP: CameraPose = { position: [0.9, 7.9, 10.15], target: [0.1, 0.45, -0.5], fov: 46 };
const FT_A: CameraPose = { position: [-4.7, 1.22, 2.95], target: [-7.5, 1.0, 0.25], fov: 42 };
const FT_B: CameraPose = { position: [-1.7, 1.2, 2.6], target: [-3.3, 1.05, -0.5], fov: 40 };
const PUNCH_A = orbit({ yaw: 58, pitch: 4, dist: 4.7, fov: 46 });
const PUNCH_B = orbit({ yaw: 48, pitch: 2, dist: 3.95, fov: 44 });

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const wrapPi = (a: number): number => a - TAU * Math.round(a / TAU);
const g = (tau: number): number => (tau + ACC * tau * tau) / (1 + ACC);
const gInv = (v: number): number => (-1 + Math.sqrt(1 + 4 * ACC * v * (1 + ACC))) / (2 * ACC);
const thetaAt = (tau: number): number => THETA0 - LAPS * TAU * g(tau);
/** Timeline time at which the racer passes parametric angle θ (θ decreases while racing). */
const crossT = (theta: number): number => T_LAUNCH + T_LAPS * gInv((THETA0 - theta) / (LAPS * TAU));
const EXPO_NORM = 1 / (1 - Math.pow(2, -10));

function additive(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

/**
 * A ribbon whose vertices are sampled from an analytic path every frame (not from a per-frame
 * history), so it stays perfectly smooth through tight hairpins at any speed.
 */
class PathRibbon {
  readonly mesh: THREE.Mesh;
  readonly intensity: FU;
  readonly opacity: FU;
  private readonly n: number;
  private readonly pts: Float32Array;
  private readonly pos: Float32Array;
  private readonly attr: THREE.BufferAttribute;

  constructor(n: number, head: THREE.ColorRepresentation, tail: THREE.ColorRepresentation, intensity: number, fadePow: number) {
    this.n = n;
    this.pts = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 6);
    const along = new Float32Array(n * 2);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      along[i * 2] = along[i * 2 + 1] = i / (n - 1);
      if (i < n - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.pos, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attr);
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setIndex(idx);
    this.intensity = uniform(intensity);
    this.opacity = uniform(1);
    const a = attribute<'float'>('along', 'float');
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    mat.colorNode = mix(uniform(new THREE.Color(head)), uniform(new THREE.Color(tail)), a).mul(this.intensity);
    // fades in behind the slab so the hero stays readable at the head of its own trail
    mat.opacityNode = float(1).sub(a).pow(fadePow).mul(smoothstep(0.0, 0.1, a)).mul(this.opacity);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 23;
    this.mesh.visible = false;
  }

  get material(): THREE.Material {
    return this.mesh.material as THREE.Material;
  }

  /**
   * Rebuild from `sample(T_i)` for T_i in [T - win, T]. `ground` lays the ribbon flat at height
   * `groundY` (scorch mark); otherwise it faces the camera.
   */
  update(
    T: number,
    win: number,
    width: number,
    sample: (t: number, out: THREE.Vector3) => THREE.Vector3,
    cam: THREE.Vector3,
    ground: boolean,
    groundY: number,
  ): void {
    const { n, pts, pos } = this;
    for (let i = 0; i < n; i++) {
      sample(T - (win * i) / (n - 1), _s);
      pts[i * 3] = _s.x;
      pts[i * 3 + 1] = ground ? groundY : _s.y;
      pts[i * 3 + 2] = _s.z;
    }
    let sx = 0;
    let sy = 1;
    let sz = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      const q = Math.min(n - 1, i + 1) * 3;
      const r = Math.max(0, i - 1) * 3;
      const dx = pts[r]! - pts[q]!;
      const dy = pts[r + 1]! - pts[q + 1]!;
      const dz = pts[r + 2]! - pts[q + 2]!;
      let cx: number;
      let cy: number;
      let cz: number;
      if (ground) {
        cx = -dz;
        cy = 0;
        cz = dx;
      } else {
        const tx = cam.x - pts[p]!;
        const ty = cam.y - pts[p + 1]!;
        const tz = cam.z - pts[p + 2]!;
        cx = dy * tz - dz * ty;
        cy = dz * tx - dx * tz;
        cz = dx * ty - dy * tx;
      }
      const len = Math.sqrt(cx * cx + cy * cy + cz * cz);
      if (len > 1e-6) {
        sx = cx / len;
        sy = cy / len;
        sz = cz / len;
      }
      const a = i / (n - 1);
      const w = width * Math.pow(1 - a, 0.75) * (0.55 + 0.45 * sstep(0, 0.08, a));
      const o = i * 6;
      pos[o] = pts[p]! + sx * w;
      pos[o + 1] = pts[p + 1]! + sy * w;
      pos[o + 2] = pts[p + 2]! + sz * w;
      pos[o + 3] = pts[p]! - sx * w;
      pos[o + 4] = pts[p + 1]! - sy * w;
      pos[o + 5] = pts[p + 2]! - sz * w;
    }
    this.attr.needsUpdate = true;
  }
}
const _s = new THREE.Vector3();

/* ── the emblem as a canvas (the ring's lid): gold rim, crimson field, gold bolt ── */
function emblemCanvas(): HTMLCanvasElement {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g2 = c.getContext('2d')!;
  const h = S / 2;
  const rim = g2.createRadialGradient(h * 0.8, h * 0.7, 10, h, h, h);
  rim.addColorStop(0, '#FFE9A8');
  rim.addColorStop(0.6, '#E0AE3E');
  rim.addColorStop(1, '#8A5A12');
  g2.fillStyle = rim;
  g2.beginPath();
  g2.arc(h, h, h, 0, TAU);
  g2.fill();
  const field = g2.createRadialGradient(h * 0.85, h * 0.75, 6, h, h, h * 0.84);
  field.addColorStop(0, '#FF3B4E');
  field.addColorStop(0.7, CRIMSON);
  field.addColorStop(1, '#6E0614');
  g2.fillStyle = field;
  g2.beginPath();
  g2.arc(h, h, h * 0.84, 0, TAU);
  g2.fill();
  g2.strokeStyle = '#F7D36A';
  g2.lineWidth = 5;
  g2.beginPath();
  g2.arc(h, h, h * 0.66, 0, TAU);
  g2.stroke();
  // the bolt (same zigzag as the impact-frame emblem), dark outline then gold
  const k = h * 0.64;
  const path = (): void => {
    g2.beginPath();
    g2.moveTo(h + BOLT[0][0] * k, h - BOLT[0][1] * k);
    for (let i = 1; i < BOLT.length; i++) g2.lineTo(h + BOLT[i]![0] * k, h - BOLT[i]![1] * k);
    g2.closePath();
  };
  path();
  g2.lineJoin = 'miter';
  g2.strokeStyle = '#3A0208';
  g2.lineWidth = 9;
  g2.stroke();
  const bolt = g2.createLinearGradient(h - k, h - k, h + k, h + k);
  bolt.addColorStop(0, '#FFF6C8');
  bolt.addColorStop(0.5, GOLD);
  bolt.addColorStop(1, '#C98A10');
  g2.fillStyle = bolt;
  path();
  g2.fill();
  return c;
}

interface FlashRing {
  group: THREE.Group;
  hinge: THREE.Group;
  /** inner light of the compartment under the lid (0..) */
  glow: FU;
  /** emblem self-illumination */
  emblemLit: FU;
}

/**
 * Barry Allen's ring: a gold band, a bezel cup and a hinged lid with the lightning emblem. Lit (metal, the vault's
 * PMREM reflections), tilted so the lid faces the camera, hovering over the pedestal like an exhibit.
 */
function makeRing(fx: FxScope): FlashRing {
  const glow = uniform(0);
  const emblemLit = uniform(0.35);
  const gold = fx.track(new THREE.MeshStandardNodeMaterial({ color: RING_GOLD, metalness: 1, roughness: 0.26 }));
  gold.emissiveNode = vec3(0.32, 0.2, 0.04).mul(0.18);
  const tex = fx.track(new THREE.CanvasTexture(emblemCanvas()));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const lid = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.55, roughness: 0.32 }));
  const tsamp = texture(tex);
  lid.colorNode = tsamp.rgb;
  lid.emissiveNode = tsamp.rgb.mul(emblemLit);
  // the compartment's light (additive disc under the lid)
  const inner = additive(fx, THREE.FrontSide);
  const r = uv().sub(0.5).length().mul(2.0);
  inner.colorNode = mix(vec3(1, 0.97, 0.85), vec3(1, 0.72, 0.15), r).mul(glow.mul(1.2));
  inner.opacityNode = smoothstep(1.0, 0.2, r).mul(glow.min(1.0));

  const group = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(RING_R, 0.021, 18, 64), gold);
  group.add(band);
  // bezel cup on top of the band
  const cupH = 0.03;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.064, cupH, 48), gold);
  cup.position.y = RING_R + cupH / 2 + 0.006;
  group.add(cup);
  const light = new THREE.Mesh(new THREE.CircleGeometry(0.066, 40), inner);
  light.rotation.x = -Math.PI / 2;
  light.position.y = RING_R + cupH + 0.0075;
  light.renderOrder = 21;
  group.add(light);
  // lid on a hinge at the back edge of the cup
  const hinge = new THREE.Group();
  hinge.position.set(0, RING_R + cupH + 0.006, -0.078);
  const lidH = 0.016;
  const lidMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, lidH, 48), [gold, lid, gold]);
  lidMesh.position.set(0, lidH / 2, 0.078);
  hinge.add(lidMesh);
  group.add(hinge);
  group.traverse((o) => (o.frustumCulled = false));
  group.position.copy(RING_AT);
  group.rotation.set(1.05, 0, 0); // the lid faces the camera (and the players)
  group.visible = false;
  fx.add(group);
  return { group, hinge, glow, emblemLit };
}

/**
 * Speed Force static crawling around the slab's frame: ridged-noise filaments in a band around the slab
 * (never over the portrait), white-hot where they cross, flickering by regions. Rides the slab (child of its
 * group); its clock is REAL time, so in Flash time his lightning stays alive while the world hangs.
 */
function makeSheath(fx: FxScope, parent: THREE.Object3D, clock: FU): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0);
  const W = SLAB.W + 0.9;
  const H = SLAB.H + 0.9;
  const mat = additive(fx);
  const p = uv().sub(0.5).mul(vec2(W, H));
  const d = max(abs(p.x).sub(SLAB.W / 2), abs(p.y).sub(SLAB.H / 2));
  const t = clock;
  const n1 = mx_noise_float(vec3(p.x.mul(3.6), p.y.mul(3.6), t.mul(2.4)));
  const n2 = mx_noise_float(vec3(p.x.mul(8.5).add(3.1), p.y.mul(8.5).sub(1.7), t.mul(4.6)));
  const fil = smoothstep(0.075, 0.0, abs(n1)).add(smoothstep(0.05, 0.0, abs(n2)).mul(0.6));
  const band = smoothstep(0.3, 0.02, d).mul(smoothstep(-0.08, 0.0, d));
  const regions = smoothstep(0.25, 0.6, mx_noise_float(vec3(p.x.mul(1.4), p.y.mul(1.4), t.mul(6.5))).mul(0.5).add(0.5));
  const edge = smoothstep(0.025, 0.0, abs(d)).mul(0.4);
  const hot = fil.pow(2.0).min(1.0);
  mat.colorNode = mix(vec3(1.0, 0.78, 0.14), vec3(1.0, 0.97, 0.86), hot).mul(1.7);
  mat.opacityNode = fil.mul(band).mul(regions).add(edge.mul(regions.mul(0.6).add(0.4))).mul(amp).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.position.z = SLAB.D / 2 + 0.03;
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return { mesh, amp };
}

/** Jagged polyline from a to b (a lightning path). */
function jagged(a: THREE.Vector3, b: THREE.Vector3, segs: number, jit: number): THREE.Vector3[] {
  const pts = [a.clone()];
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const s1 = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0.2)).normalize();
  const s2 = new THREE.Vector3().crossVectors(dir, s1).normalize();
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const env = Math.sin(t * Math.PI);
    pts.push(
      a
        .clone()
        .lerp(b, t)
        .addScaledVector(s1, (Math.random() * 2 - 1) * jit * len * env)
        .addScaledVector(s2, (Math.random() * 2 - 1) * jit * len * env * 0.6),
    );
  }
  pts.push(b.clone());
  return pts;
}

function tube(pts: THREE.Vector3[], r: number): THREE.TubeGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i]!, pts[i + 1]!));
  return new THREE.TubeGeometry(path, pts.length * 3, r, 5, false);
}

/**
 * FROZEN LIGHTNING: the bolts the laps left behind, caught mid-strike when time stops. Built once (random
 * paths around the left hairpin and the front lane), shown only in Flash time: a hot core and a soft sheath that
 * breathe very slowly — a still photograph of a lightning strike. `shards` = sample points to burst sparks from
 * when time resumes and they shatter.
 */
function makeFrozenArcs(fx: FxScope): { group: THREE.Group; amp: FU; shards: THREE.Vector3[] } {
  const amp = uniform(0);
  const core = additive(fx, THREE.FrontSide);
  core.colorNode = vec3(1.0, 0.93, 0.62).mul(2.8);
  core.opacityNode = amp;
  const sheath = additive(fx, THREE.FrontSide);
  sheath.colorNode = vec3(1.0, 0.78, 0.16).mul(1.6);
  sheath.opacityNode = amp.mul(0.2);
  const group = new THREE.Group();
  const shards: THREE.Vector3[] = [];
  const spans: [number[], number[]][] = [
    [[-7.9, 1.6, -2.0], [-6.9, 0.5, -1.0]],
    [[-6.4, 1.9, -1.7], [-5.0, 0.6, -1.25]],
    [[-4.9, 0.45, -2.1], [-3.6, 1.65, -1.45]],
    [[-8.5, 1.85, -0.9], [-8.35, 0.5, 1.1]],
    [[-3.3, 1.95, -2.0], [-2.1, 0.7, -1.55]],
  ];
  for (const [a, b] of spans) {
    const A = new THREE.Vector3(a[0], a[1], a[2]);
    const B = new THREE.Vector3(b[0], b[1], b[2]);
    const main = jagged(A, B, 13, 0.13);
    const paths = [main];
    const k = 3 + Math.floor(Math.random() * 6);
    const end = main[k]!.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.9));
    paths.push(jagged(main[k]!, end, 6, 0.2));
    paths.forEach((pts, i) => {
      const geoC = tube(pts, i ? 0.004 : 0.0065);
      const geoS = tube(pts, i ? 0.012 : 0.02);
      const m1 = new THREE.Mesh(geoC, core);
      const m2 = new THREE.Mesh(geoS, sheath);
      for (const m of [m1, m2]) {
        m.renderOrder = 26;
        m.frustumCulled = false;
        group.add(m);
      }
      for (let j = 1; j < pts.length; j += 2) shards.push(pts[j]!.clone());
    });
  }
  group.visible = false;
  fx.add(group);
  return { group, amp, shards };
}

const speedforceBlitz: CinematicDef = {
  id: 'speedforce-blitz',
  title: 'BLITZ DELLA FORZA VELOCE',
  subtitle: 'The Flash — Tre giri del tavolo, e arrivo comunque in ritardo.',
  owner: 'the-flash',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character } = ctx;
    const c = cutscene(ctx, tl);
    const R = rest.position;
    const primary = colors.primaryHex;
    const primLite = mixHex(colors.primary, '#FFFFFF', 0.22);
    const primHot = mixHex(colors.primary, '#FFFFFF', 0.5);

    /* ── Flash time runs in REAL time: its cut-in, caption and live lightning live on their own timeline ── */
    const rt = fx.timeline({ paused: true });
    const rc = cutscene(ctx, rt);

    /* ── the path: launch blend → 3 laps → Flash-time glide (bezier) → expo dash ── */
    const G0 = new THREE.Vector3(-RX, TRACK_Y, CZ);
    const G1 = new THREE.Vector3(-RX, TRACK_Y + 0.02, CZ + 1.8);
    const G2 = new THREE.Vector3(-6.0, 1.02, R.z);
    const G3 = new THREE.Vector3(R.x - 3.0, 1.06, R.z);
    const OVER = new THREE.Vector3(R.x + 0.3, R.y + 0.03, R.z);

    const pathAt = (Tin: number, out: THREE.Vector3): THREE.Vector3 => {
      const T = Tin < 0 ? 0 : Tin > T_PATH ? T_PATH : Tin;
      if (T <= T_LAPS) {
        const tau = T / T_LAPS;
        const th = thetaAt(tau);
        const w = sstep(0, TAU_IN, tau);
        const ex = RX * Math.cos(th);
        const ez = CZ + RZ * Math.sin(th);
        return out.set(R.x + (ex - R.x) * w, R.y + (TRACK_Y - R.y) * w, R.z + (ez - R.z) * w);
      }
      if (T <= T_LAPS + T_GLIDE) {
        const s = (T - T_LAPS) / T_GLIDE;
        const u = 1 - s;
        const b0 = u * u * u;
        const b1 = 3 * u * u * s;
        const b2 = 3 * u * s * s;
        const b3 = s * s * s;
        return out.set(
          b0 * G0.x + b1 * G1.x + b2 * G2.x + b3 * G3.x,
          b0 * G0.y + b1 * G1.y + b2 * G2.y + b3 * G3.y,
          b0 * G0.z + b1 * G1.z + b2 * G2.z + b3 * G3.z,
        );
      }
      const e = (1 - Math.pow(2, -10 * ((T - T_LAPS - T_GLIDE) / T_BRAKE))) * EXPO_NORM;
      return out.copy(G3).lerp(OVER, e);
    };

    /** Yaw so that the slab's local +x is the direction of travel (face looks outwards). */
    const yawAt = (Tin: number): number => {
      const T = Tin < 0 ? 0 : Tin > T_PATH ? T_PATH : Tin;
      if (T <= T_LAPS) {
        const tau = T / T_LAPS;
        const th = thetaAt(tau);
        const phi = Math.PI / 2 - th;
        const psi = phi + wrapPi(Math.atan2(Math.cos(th) / RX, Math.sin(th) / RZ) - phi);
        return psi * sstep(0, TAU_IN, tau);
      }
      if (T <= T_LAPS + T_GLIDE) {
        const s = (T - T_LAPS) / T_GLIDE;
        const u = 1 - s;
        const dx = 3 * u * u * (G1.x - G0.x) + 6 * u * s * (G2.x - G1.x) + 3 * s * s * (G3.x - G2.x);
        const dz = 3 * u * u * (G1.z - G0.z) + 6 * u * s * (G2.z - G1.z) + 3 * s * s * (G3.z - G2.z);
        return Math.atan2(-dz, dx);
      }
      return 0;
    };

    /** Share of the rest tilt (towards the camera) applied at T. */
    const tiltShare = (T: number): number => {
      if (T <= T_LAPS) return 1 - sstep(0, TAU_IN, T / T_LAPS);
      if (T <= T_LAPS + T_GLIDE) return sstep(0, 1, (T - T_LAPS) / T_GLIDE);
      return 1;
    };

    /* ── slab driver (tween onUpdate; zero allocation) ── */
    const prog = { T: 0 };
    const P = new THREE.Vector3();
    const Pm = new THREE.Vector3();
    const Pp = new THREE.Vector3();
    let bank = 0;
    let lean = 0;
    let lastApplyT = 0;
    /** Displayed path time (what the slab, trails and emitters use). */
    let curT = 0;
    // AUTOVELOX: the fastest front pass is "photographed" exactly at the front-centre crossing
    const T_PHOTO = crossT(Math.PI / 2 - TAU) - T_LAUNCH; // lap 2: the ticket clears before Flash time
    let photo = 0;
    const firePhoto = (): void => {
      fx.hitStop(0.12, 0.02);
      fx.flash('#FFFFFF', 0.05, 0.1);
      // flash bulb right in its face: the portrait pops for the "photo"
      fx.light([0, 1.5, CZ + RZ + 1.5], { color: '#FFFFFF', intensity: 26, duration: 0.24, distance: 6 });
      slab.portraitGlow.value = 3;
      fx.tween(slab.portraitGlow, { value: 1.9, duration: 0.3 });
      fx.sfx('ui_click', { volume: 1 });
    };
    const applyPath = (): void => {
      let T = prog.T;
      if (photo === 0 && T >= T_PHOTO) {
        photo = 1;
        firePhoto();
      }
      if (photo === 1) {
        if (T < T_PHOTO + 0.02) T = T_PHOTO;
        else photo = 2;
      }
      curT = T;
      pathAt(T, P);
      pathAt(T - FD, Pm);
      pathAt(T + FD, Pp);
      const vx = (Pp.x - Pm.x) / (2 * FD);
      const vz = (Pp.z - Pm.z) / (2 * FD);
      const ax = (Pp.x - 2 * P.x + Pm.x) / (FD * FD);
      const az = (Pp.z - 2 * P.z + Pm.z) / (FD * FD);
      const psi = yawAt(T);
      const cs = Math.cos(psi);
      const sn = Math.sin(psi);
      const vt = vx * cs - vz * sn; // speed along the direction of travel (local +x)
      const at = ax * cs - az * sn; // longitudinal acceleration
      const an = ax * sn + az * cs; // lateral acceleration along the face normal
      const bankT = 0.62 * Math.tanh(an / 1100); // inward lean (face tilts up to the camera)
      const leanT = -(0.24 * Math.tanh(vt / 40) + 0.42 * Math.tanh(Math.max(0, -at) / 1400)); // top leads
      const k = 1 - Math.exp(-Math.abs(T - lastApplyT) * 40);
      lastApplyT = T;
      bank += (bankT - bank) * k;
      lean += (leanT - lean) * k;
      const rot = slab.group.rotation;
      if (rot.order !== 'YXZ') rot.order = 'YXZ';
      slab.group.position.copy(P);
      rot.set(rest.rotation.x * tiltShare(T) + bank, psi, lean);
    };

    /* ── build everything up-front (materials compile during the prelude) ── */
    const band = new PathRibbon(N_BAND, primLite, primary, 2.3, 1.35);
    const core = new PathRibbon(N_BAND, HOT, ELEC, 3.0, 1.9);
    const ground = new PathRibbon(N_GROUND, ELEC, primary, 1.5, 1.15);
    for (const r of [ground, band, core]) {
      fx.add(r.mesh);
      fx.track(r.material);
    }
    let ribbonsLive = true;

    const clock = uniform(0);
    const ring = makeRing(fx);
    const sheath = makeSheath(fx, slab.group, clock);
    const frozen = makeFrozenArcs(fx);

    /*
     * ── time remnants: four slab ghosts (red, gold, red, gold), built once and drawn at opacity 0
     * from the first frame (no shader build mid-sequence). Ghosts 0/1 double as the vibration blur
     * over the pedestal; then all four are left behind in Flash time and catch up on the punch. ──
     */
    const echoes = [primLite, ELEC, primLite, ELEC].map((col) => fx.ghost(slab, { color: col, opacity: 0, intensity: 1.75, portrait: 0.5 }));
    const ECHO_N = echoes.length;
    const echoFrom = echoes.map(() => new THREE.Vector3());
    const echoLive = echoes.map(() => false);
    const echoPT = ECHO_F.map((f) => T_LAPS + T_GLIDE * f);
    const RUSH_T1 = T_SLAM - T_LAUNCH; // path time of the punch
    const RUSH_T0 = RUSH_T1 - RUSH;
    const rushTo = pathAt(RUSH_T1, new THREE.Vector3());
    rushTo.z += FACE;
    let echoNext = 0;
    let vib = false;
    let vibAge = 0;
    const VIB_DUR = T_LAUNCH - T_S2;
    const _ax = new THREE.Vector3();
    const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
    /** Ghost on the slab's live pose, shifted (dx, dy) in the slab plane. */
    const placeOnSlab = (e: (typeof echoes)[number], dx: number, dy: number): void => {
      const o = e.object;
      slab.group.matrixWorld.decompose(o.position, o.quaternion, o.scale);
      o.position.add(_ax.set(dx, dy, FACE).applyQuaternion(o.quaternion));
    };
    /** Ghost frozen at the exact path pose of path time T (frame-rate independent strobe). */
    const placeOnPath = (e: (typeof echoes)[number], T: number): void => {
      const o = e.object;
      pathAt(T, o.position);
      _eul.set(rest.rotation.x * tiltShare(T) + bank, yawAt(T), lean, 'YXZ');
      o.quaternion.setFromEuler(_eul);
      o.scale.set(1, 1, 1);
      o.position.add(_ax.set(0, 0, FACE).applyQuaternion(o.quaternion));
    };

    /* ── the Flash emblem: gold ring + zigzag bolt, camera-facing impact frame on the punch ── */
    const emCol = uniform(new THREE.Color(HOT));
    const emInt = uniform(0);
    const emOp = uniform(0);
    const emMat = additive(fx);
    emMat.colorNode = emCol.mul(emInt);
    emMat.opacityNode = emOp;
    const boltShape = new THREE.Shape();
    boltShape.moveTo(BOLT[0][0], BOLT[0][1]);
    for (let i = 1; i < BOLT.length; i++) boltShape.lineTo(BOLT[i]![0], BOLT[i]![1]);
    boltShape.closePath();
    const emblem = new THREE.Group();
    for (const geo of [new THREE.RingGeometry(0.86, 1.0, 72), new THREE.ShapeGeometry(boltShape)]) {
      const m = new THREE.Mesh(geo, emMat);
      m.renderOrder = 24;
      m.frustumCulled = false;
      emblem.add(m);
    }
    emblem.position.copy(R);
    fx.add(emblem);
    const emAt = new THREE.Vector3();
    const hotC = new THREE.Color(HOT);
    const elecC = new THREE.Color(ELEC);

    /* ── per-frame emission (pre-allocated burst descriptors) ── */
    const sparkAt = new THREE.Vector3();
    const dotAt = new THREE.Vector3();
    const dustAt = new THREE.Vector3();
    const skidAt = new THREE.Vector3();
    const sparkO: BurstOptions = {
      count: 1,
      at: sparkAt,
      spread: 0.14,
      velocity: { dir: [0, 1, 0], cone: 1.15, speed: [1.5, 4.5] },
      life: [0.18, 0.4],
      size: [0.025, 0.05],
      color: [ELEC, HOT, primLite],
      gravity: 9,
      drag: 2.5,
      shape: 'spark',
      stretch: 0.05,
      hot: 0.9,
      intensity: 3,
    };
    const dotO: BurstOptions = {
      count: 1,
      at: dotAt,
      spread: [0.2, 0.5, 0.2],
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
      life: [0.2, 0.45],
      size: [0.02, 0.05],
      color: [ELEC, HOT, primLite],
      shape: 'dot',
      intensity: 3.5,
    };
    const dustO: BurstOptions = {
      count: 1,
      at: dustAt,
      spread: 0.18,
      velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 1.2] },
      life: [0.45, 0.85],
      size: [0.22, 0.42],
      endScale: 2.4,
      color: DUST,
      gravity: -0.3,
      drag: 2.2,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1, 1],
      intensity: [0.22, 0.38],
    };
    const skidO: BurstOptions = {
      count: 2,
      at: skidAt,
      spread: [0.4, 0.04, 0.06],
      velocity: { dir: [1, 0.32, 0], cone: 0.55, speed: [3, 10] },
      life: [0.25, 0.5],
      size: [0.03, 0.06],
      color: [ELEC, HOT, '#FFB347'],
      gravity: 8,
      drag: 1.8,
      shape: 'spark',
      stretch: 0.07,
      hot: 1,
      intensity: 3.5,
    };

    const segA = new THREE.Vector3();
    const segB = new THREE.Vector3();
    const S = new THREE.Vector3();
    const keyAim = new THREE.Vector3();
    const camPos = fx.camera.position;
    const segDist2 = (px: number, pz: number): number => {
      const dx = segB.x - segA.x;
      const dz = segB.z - segA.z;
      const L = dx * dx + dz * dz;
      const u = L > 1e-9 ? clamp01(((px - segA.x) * dx + (pz - segA.z) * dz) / L) : 0;
      const ex = segA.x + dx * u - px;
      const ez = segA.z + dz * u - pz;
      return ex * ex + ez * ez;
    };

    const tableSlabs = ctx.tableSlabs;
    /*
     * Local jolt for the table slabs. fx.jolt captures its "rest" when it STARTS, so a jolt that begins while a
     * previous one is still airborne (sim-time gating drifts from the slowable timelines under ramps/hit-stops)
     * bakes the lifted pose in, and the scope's restores then leave the slab off by a few mm. Here the rest pose
     * is captured once, at build time; a new hop kills the previous one and always lands back on that pose.
     */
    const tBase = tableSlabs.map((s) => ({ p: s.group.position.clone(), r: s.group.rotation.clone() }));
    const tHop: (ReturnType<FxScope['timeline']> | null)[] = tableSlabs.map(() => null);
    const tUnslow: ((() => void) | null)[] = tableSlabs.map(() => null);
    const endHop = (i: number): void => {
      tHop[i]?.kill();
      tHop[i] = null;
      tUnslow[i]?.();
      tUnslow[i] = null;
    };
    const hop = (i: number, height: number, tilt: number, dur: number): void => {
      if (fx.isDisposed) return;
      endHop(i);
      const o = tableSlabs[i]!.group;
      const b = tBase[i]!;
      const h = fx.timeline();
      tHop[i] = h;
      tUnslow[i] = fx.vfx.registerSlowable(h);
      h.eventCallback('onComplete', () => endHop(i));
      h.to(o.position, { y: b.p.y + height, duration: dur * 0.22, ease: 'power2.out' });
      h.to(o.rotation, { x: b.r.x + (Math.random() - 0.5) * tilt, z: b.r.z + (Math.random() - 0.5) * tilt, duration: dur * 0.22, ease: 'power2.out' }, 0);
      h.to(o.position, { y: b.p.y, duration: dur * 0.5, ease: 'bounce.out' });
      h.to(o.rotation, { x: b.r.x, z: b.r.z, duration: dur * 0.5, ease: 'elastic.out(1, 0.4)' }, '<');
      h.call(() => {
        o.position.copy(b.p);
        o.rotation.copy(b.r);
      });
    };
    fx.onDispose(() => {
      for (let i = 0; i < tableSlabs.length; i++) {
        endHop(i);
        tableSlabs[i]!.group.position.copy(tBase[i]!.p);
        tableSlabs[i]!.group.rotation.copy(tBase[i]!.r);
      }
    });
    const joltBusy = tableSlabs.map(() => -1);
    const slamPending = tableSlabs.map(() => false);
    const JOLT_R = 2.3;
    const JOLT_DUR = 0.32;
    let followLight: THREE.PointLight | null = null;
    let lastT = 0;
    let ringSpin = 0;
    // lap hops are rate-limited on SIM time (the hop timelines are slowable too)
    let simNow = 0;

    fx.onUpdate((dt, now) => {
      clock.value = now; // real seconds: Speed Force lightning ignores the ramps
      simNow += dt;
      const T = curT;
      if (ribbonsLive && T > 0) {
        band.update(T, WIN_BAND, 0.42, pathAt, camPos, false, 0);
        core.update(T, WIN_BAND * 0.8, 0.1, pathAt, camPos, false, 0);
        ground.update(T, WIN_GROUND, 0.13, pathAt, camPos, true, 0.075);
      }

      // the ring hovers like an exhibit, turning a hair
      if (ring.group.visible) {
        ringSpin += dt;
        ring.group.rotation.y = Math.sin(ringSpin * 1.3) * 0.18;
        ring.group.position.y = RING_AT.y + Math.sin(ringSpin * 2.1) * 0.006;
      }

      // molecular vibration: a red and a gold double buzz out of phase, swelling towards the launch
      if (vib) {
        vibAge += dt;
        const amp = 0.03 + 0.08 * clamp01(vibAge / VIB_DUR);
        const j = amp * (0.45 + 0.55 * Math.random());
        slab.group.updateWorldMatrix(true, false);
        placeOnSlab(echoes[0]!, j, amp * 0.25 * (Math.random() * 2 - 1));
        placeOnSlab(echoes[1]!, -j * (0.7 + 0.6 * Math.random()), amp * 0.25 * (Math.random() * 2 - 1));
        echoes[0]!.opacity.value = 0.2 + 0.18 * Math.random();
        echoes[1]!.opacity.value = 0.18 + 0.16 * Math.random();
      }

      // time remnants: left behind at exact path poses in Flash time, then dragged into the slab on the punch
      while (echoNext < ECHO_N && T >= echoPT[echoNext]!) {
        const i = echoNext++;
        const e = echoes[i]!;
        placeOnPath(e, echoPT[i]!);
        echoFrom[i]!.copy(e.object.position);
        e.opacity.value = 0.95;
        echoLive[i] = true;
      }
      for (let i = 0; i < ECHO_N; i++) {
        if (!echoLive[i]) continue;
        const e = echoes[i]!;
        if (T < RUSH_T0) {
          e.opacity.value += (0.55 - e.opacity.value) * (1 - Math.exp(-dt * 16));
        } else if (T < RUSH_T1) {
          const u = (T - RUSH_T0) / RUSH;
          e.object.position.lerpVectors(echoFrom[i]!, rushTo, u * u * u);
          e.opacity.value = 0.55 + 0.4 * u;
        } else {
          e.opacity.value = 0;
          echoLive[i] = false;
        }
      }

      // the emblem rides just in front of the glass, always square to the lens
      slabPoint(ctx, 0, 0.04, 0.3, emAt);
      emblem.position.copy(emAt);
      emblem.quaternion.copy(fx.camera.quaternion);

      if (T > lastT + 1e-6 && lastT < T_PATH) {
        pathAt(lastT, segA);
        pathAt(T, segB);
        const dist = segA.distanceTo(segB);
        const braking = T > T_LAPS + T_GLIDE;
        const K = Math.min(10, Math.max(1, Math.ceil(dist / 0.4)));
        for (let k = 1; k <= K; k++) {
          pathAt(lastT + ((T - lastT) * k) / K, S);
          if (!braking) {
            sparkAt.set(S.x, S.y - 0.72, S.z);
            fx.burst(sparkO);
            dotAt.copy(S);
            fx.burst(dotO);
          }
          if ((k & 1) === 0 && Math.abs(S.x) < 8.4 && S.z > -3.45 && S.z < 2.9) {
            dustAt.set(S.x, 0.1, S.z);
            fx.burst(dustO);
          }
        }
        if (braking && T < T_PATH - 0.06) {
          slab.group.updateWorldMatrix(true, false);
          slab.group.localToWorld(skidAt.set(0, -0.78, 0));
          fx.burst(skidO);
        }
        // slabs on the table hop as it blows past
        for (let i = 0; i < tableSlabs.length; i++) {
          if (simNow < joltBusy[i]!) continue;
          const tp = tableSlabs[i]!.group.position;
          const d2 = segDist2(tp.x, tp.z);
          if (d2 < JOLT_R * JOLT_R) {
            const f = 1 - Math.sqrt(d2) / JOLT_R;
            hop(i, 0.04 + 0.12 * f, 0.05 + 0.08 * f, JOLT_DUR);
            joltBusy[i] = simNow + JOLT_DUR + 0.05;
          }
        }
        if (followLight && T < T_LAPS + T_GLIDE) followLight.position.set(segB.x, 0.75, segB.z);
        if (T < T_LAPS) {
          keyAim.set(segB.x, 0.3, segB.z);
          ctx.sm.key.aimAt(keyAim);
        }
      }
      // the final shockwave: every slab on the table jumps (a hop still in the air is simply taken over)
      for (let i = 0; i < tableSlabs.length; i++) {
        if (!slamPending[i]) continue;
        slamPending[i] = false;
        const tp = tableSlabs[i]!.group.position;
        const f = clamp01(1 - Math.hypot(tp.x - R.x, tp.z - R.z) / 9);
        hop(i, 0.12 + 0.22 * f, 0.1 + 0.12 * f, 0.5);
        joltBusy[i] = simNow + 0.5 + 0.05;
      }
      lastT = T;
    });

    fx.onDispose(() => {
      slab.group.rotation.order = 'XYZ';
      slab.portraitGlow.value = 1;
      ctx.sm.key.aimAt(ctx.pedestalTop);
    });

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */

    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.74, key: 0.4, duration: 0.3 });
    c.caption(0.15, {
      speaker: 'Barry Allen',
      line: "Mi chiamo Barry Allen, e sono l'uomo più veloce del mondo.",
      original: "My name is Barry Allen, and I'm the fastest man alive.",
      cps: 44,
      hold: 0.8,
    });

    /* S1 · the ring in the dark */
    c.shot(0, MACRO_A, { to: MACRO_B, hold: T_S2, ease: 'sine.inOut', roll: 0.05, rollTo: 0.02 });
    tl.set(ring.group, { visible: true }, 0);
    tl.call(() => {
      ctx.sm.rig.breathing = 0.15;
      fx.key({ color: '#FFE2B8', angle: 0.12, duration: 0.3, aim: RING_AT });
      fx.pedestalGlow(CRIMSON, 0.5, 0.3);
      fx.light([RING_AT.x + 0.25, RING_AT.y + 0.35, RING_AT.z + 0.45], { color: '#FFD9A0', intensity: 3.2, distance: 2.4, duration: 1.15, attack: 0.25 });
      fx.sfx('vfx_lightning', { volume: 0.14, rate: 1.55 });
    }, [], 0);
    // static ticks off the gold: little arcs, a few sparks, a tick each
    for (const [t, ax, ay, bx, by] of [
      [0.22, -0.11, 0.05, -0.32, -0.12],
      [0.44, 0.1, 0.1, 0.3, 0.26],
      [0.6, -0.05, 0.14, -0.2, 0.38],
      [0.72, 0.09, -0.06, 0.34, -0.2],
    ] as const) {
      tl.call(() => {
        const a = new THREE.Vector3(RING_AT.x + ax, RING_AT.y + ay, RING_AT.z + 0.06);
        const b = new THREE.Vector3(RING_AT.x + bx, RING_AT.y + by, RING_AT.z + 0.02);
        fx.bolt(a, b, { color: ELEC, width: 0.005, jitter: 0.22, segments: 9, branches: 1, duration: 0.1, intensity: 3.2 });
        fx.burst({
          count: 5,
          at: a,
          spread: 0.02,
          velocity: { dir: [0, 1, 0.4], cone: 1.4, speed: [0.3, 1.1] },
          life: [0.12, 0.28],
          size: [0.006, 0.012],
          color: [ELEC, HOT],
          gravity: 3,
          shape: 'spark',
          stretch: 0.02,
          intensity: 3,
        });
        fx.sfx('stat_tick', { volume: 0.22, rate: 0.75 + t * 0.4 });
      }, [], t);
    }
    tl.to(ring.emblemLit, { value: 0.9, duration: 0.5, ease: 'power2.in' }, 0.3);

    // *click* — the lid springs open, gold light pours out of the compartment
    // spring-loaded: the lid flips off and tumbles away like a tossed coin
    tl.to(ring.hinge.position, { y: '+=0.16', z: '-=0.62', duration: 0.32, ease: 'power2.out' }, T_CLICK);
    tl.to(ring.hinge.rotation, { x: -7.6, z: 0.6, duration: 0.32, ease: 'power1.out' }, T_CLICK);
    tl.set(ring.hinge, { visible: false }, T_CLICK + 0.32);
    tl.fromTo(ring.glow, { value: 0 }, { value: 0.5, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_CLICK + 0.02);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.7, rate: 0.8 });
      fx.sfx('mythic_coin', { volume: 0.3, rate: 1.55 });
      const top = new THREE.Vector3(0, RING_R + 0.05, 0).applyEuler(ring.group.rotation).add(RING_AT);
      fx.light([top.x + 0.2, top.y + 0.2, top.z + 0.35], { color: GOLD, intensity: 1.4, distance: 1.4, duration: 0.4 });
      fx.burst({
        count: 14,
        at: top,
        spread: 0.02,
        velocity: { dir: [0, 0.45, 0.9], cone: 0.6, speed: [0.4, 1.4] },
        life: [0.2, 0.4],
        size: [0.006, 0.014],
        color: [GOLD, HOT],
        drag: 2,
        shape: 'dot',
        intensity: 3,
      });
    }, [], T_CLICK);

    // the suit springs out of the ring: the slab ejects at 3 % scale and unfolds to full size
    reveal(ctx, tl, T_POP);
    enterFrom(ctx, tl, T_POP, {
      offset: [RING_AT.x - R.x, RING_AT.y + 0.12 - R.y, RING_AT.z + 0.08 - R.z],
      rot: [0.35, 0.4, 0.1],
      scale: 0.03,
      duration: 0.36,
      ease: 'back.out(1.5)',
      rotEase: 'power3.out',
    });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.6, rate: 1.25 });
      fx.sfx('vfx_halftone', { volume: 0.22, rate: 1.3 });
      const top = new THREE.Vector3(0, RING_R + 0.05, 0).applyEuler(ring.group.rotation).add(RING_AT);
      fx.shockwave(top, { color: GOLD, radius: 0.32, duration: 0.26, facing: 'camera', intensity: 1.4, thickness: 0.06 });
      // red streamers: the costume unfurling
      fx.burst({
        count: 30,
        at: top,
        spread: 0.03,
        velocity: { dir: [0, 1, 0.25], cone: 0.75, speed: [1.5, 4] },
        life: [0.18, 0.36],
        size: [0.008, 0.018],
        color: [CRIMSON, primLite, GOLD],
        drag: 3,
        gravity: 2,
        shape: 'spark',
        stretch: 0.07,
        hot: 0.6,
        intensity: 2.8,
      });
      fx.tween(ring.glow, { value: 0.25, duration: 0.4 });
    }, [], T_POP);

    /* S2 · vibrating at frequency, the Flash towers in the haze */
    c.shot(T_S2, VIB_A, { to: VIB_B, hold: T_S3 - T_S2, ease: 'sine.inOut', roll: -0.07, rollTo: -0.02 });
    tl.call(() => {
      ctx.sm.rig.breathing = 0.35;
      fx.key({ color: mixHex('#FFE9CF', CRIMSON, 0.3), intensity: 0.9, angle: 0.3, duration: 0.2, aim: ctx.pedestalTop });
      fx.ambience(0.16, 0.3);
      fx.haze(CRIMSON, 0.6, 0.8);
      fx.edgeGlow(CRIMSON, 0.22, 0.25);
      fx.pedestalGlow(GOLD, 2.2, 0.2);
      fx.sfx('vfx_lightning', { volume: 0.42 });
      fx.sfx('mythic_charge', { volume: 0.34, rate: 1.15 });
      fx.bolt([R.x + 0.7, R.y + 3.4, R.z - 0.5], [R.x + 0.05, R.y + 0.82, R.z], {
        color: ELEC,
        width: 0.03,
        jitter: 0.14,
        branches: 2,
        duration: 0.22,
        intensity: 4,
      });
      fx.light([R.x, R.y + 0.6, R.z + 0.5], { color: ELEC, intensity: 9, duration: 0.45 });
      fx.burst({
        count: 36,
        at: R,
        spread: [0.55, 0.85, 0.08],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 2] },
        life: [0.15, 0.35],
        size: [0.02, 0.045],
        color: [ELEC, HOT, primLite],
        shape: 'spark',
        stretch: 0.04,
        drag: 3,
        intensity: 3.2,
      });
      vib = true;
    }, [], T_S2);
    tl.fromTo(sheath.amp, { value: 0 }, { value: 0.45, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_S2);
    tl.to(sheath.amp, { value: 0.75, duration: 0.5, ease: 'power2.in' }, T_S2 + 0.25);
    rattle(ctx, tl, T_S2 + 0.12, 0.02, T_LAUNCH - T_S2 - 0.2, 20);
    // the sprinter sets: a lean back away from the launch… then ZIP
    tl.to(slab.body.rotation, { z: -0.09, x: -0.04, duration: 0.24, ease: 'power2.out' }, T_LAUNCH - 0.3);
    tl.to(slab.body.rotation, { z: 0, x: 0, duration: 0.06, ease: 'power3.in' }, T_LAUNCH - 0.04);
    for (const [t, x0, y0, x1, y1] of [
      [T_S2 + 0.16, -0.5, 0.42, -0.86, 0.66],
      [T_S2 + 0.3, 0.5, -0.34, 0.9, -0.52],
      [T_S2 + 0.45, 0.26, 0.8, 0.5, 1.12],
      [T_S2 + 0.58, -0.52, -0.5, -0.9, -0.82],
      [T_S2 + 0.68, 0.52, 0.3, 0.92, 0.48],
    ] as const) {
      tl.call(() => {
        const a = slabPoint(ctx, x0, y0, 0.07, new THREE.Vector3());
        const b = slabPoint(ctx, x1, y1, 0.07, new THREE.Vector3());
        fx.bolt(a, b, { color: ELEC, width: 0.012, jitter: 0.25, branches: 1, duration: 0.12, intensity: 3.5 });
      }, [], t);
    }

    // the giant: Barry in the haze behind the pedestal, crimson ink on Speed Force gold
    const app = c.apparition(T_S2 + 0.04, {
      look: 'duotone',
      colorA: '#3A0309',
      colorB: '#FFC531',
      at: [2.9, 3.9, -4.3],
      height: 5.4,
      from: 'center',
      in: 0.5,
      hold: T_FT - 0.32 - (T_S2 + 0.04 + 0.5),
      out: 0.3,
      rise: 0.3,
      scaleFrom: 0.9,
      opacity: 0.9,
      intensity: 0.92,
    });
    // he shudders with speed while the laps tear around the table
    tl.to(app.glitch, { value: 0.32, duration: 0.15, ease: 'power2.out' }, T_LAUNCH);
    tl.to(app.warp, { value: 0.45, duration: 0.3, ease: 'power2.out' }, T_LAUNCH);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* ZIP — he's gone, an afterimage stays over the ring */
    let ghost: ReturnType<typeof fx.ghost> | null = null;
    let stopTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      vib = false;
      echoes[0]!.opacity.value = 0;
      echoes[1]!.opacity.value = 0;
      fx.sfx(character.vfx.sfxKey || 'mythic_thunder', { volume: 1 });
      ghost = fx.ghost(slab, { color: primLite, opacity: 0.6, intensity: 1.8, portrait: 0.55 });
      fx.tween(ghost.opacity, { value: 0.14, duration: 1.0, ease: 'power2.out' });
      const ped = ctx.pedestalTop.clone();
      ped.y += 0.03;
      fx.shockwave(ped, { color: primLite, radius: 2.8, duration: 0.45, facing: 'y', intensity: 3 });
      fx.burst({
        count: 22,
        at: ped,
        ring: { radius: [0.6, 1.1] },
        velocity: { radial: [1.5, 4], dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.8] },
        life: [0.5, 0.9],
        size: [0.25, 0.45],
        endScale: 2.2,
        color: DUST,
        gravity: -0.2,
        drag: 2.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.25, 0.4],
      });
      fx.burst({
        count: 40,
        at: R,
        spread: 0.3,
        velocity: { dir: [-0.6, 0.15, 0.78], cone: 0.5, speed: [4, 11] },
        life: [0.2, 0.45],
        size: [0.025, 0.055],
        color: [ELEC, HOT, primLite],
        drag: 2.5,
        gravity: 4,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
      // the ring went with him
      fx.burst({ count: 1, at: RING_AT, life: 0.25, size: 0.3, endScale: 0.2, color: GOLD, shape: 'star', intensity: 3.5, spin: 3 });
      ring.group.visible = false;
      fx.fov(6);
      fx.shake(0.22);
      fx.pedestalKick(10, 1.0);
      fx.ambience(0.5, 0.45);
      fx.post('vignette', 0.55, 0.4);
      fx.key({ intensity: 0.85, angle: 0.4, duration: 0.3 });
      // the portrait self-lights while racing so it reads in the wide shot
      fx.tween(slab.portraitGlow, { value: 1.9, duration: 0.2 });
      fx.tween(slab.boost, { value: 2.2, duration: 0.2 });
      followLight = fx.light(R, { color: primLite, intensity: 14, duration: 1.45, ease: 'power2.in', distance: 6.5 });
      stopTrail = fx.trail(slab.group, { color: ELEC, width: 0.045, length: 12, intensity: 3, offset: [0, 0.74, 0] });
      band.mesh.visible = true;
      core.mesh.visible = true;
      ground.mesh.visible = true;
    }, [], T_LAUNCH);
    tl.to(prog, { T: T_PATH, duration: T_PATH, ease: 'none', onUpdate: applyPath }, T_LAUNCH);

    /* S3 · three laps of the table, from high and wide */
    c.shot(T_S3, WIDE, { to: CREEP, hold: T_FT - T_S3, ease: 'sine.inOut' });

    // yellow lightning crackling in its wake
    for (let t = T_LAUNCH + 0.06; t < T_FT; t += 0.06) {
      tl.call(() => {
        const T = curT;
        const a = pathAt(T - 0.007, new THREE.Vector3());
        const b = pathAt(T - 0.03, new THREE.Vector3());
        a.y += fx.rnd([-0.3, 0.3]);
        b.y += fx.rnd([-0.35, 0.35]);
        fx.bolt(a, b, {
          color: Math.random() < 0.7 ? ELEC : primHot,
          width: 0.018,
          jitter: 0.09,
          segments: 10,
          branches: 1,
          duration: 0.15,
          intensity: 3.4,
        });
      }, [], t);
    }
    // doppler whoosh on the front passes of laps 2 and 3 (lap 1 rides the thunder)
    for (let k = 1; k < LAPS; k++)
      tl.call(() => void fx.sfx('card_whoosh', { volume: 0.5 + 0.12 * k, rate: 1 + 0.14 * k }), [], crossT(Math.PI / 2 - TAU * k) - 0.07);

    // AUTOVELOX — the ticket (the giant flips to a photo negative for the flash bulb)
    const T_PHOTO_TL = T_LAUNCH + T_PHOTO;
    c.stamp(T_PHOTO_TL, {
      text: 'AUTOVELOX ▸ 1.079.252.848 km/h',
      font: 'mono',
      size: 0.042,
      x: 0.5,
      y: 0.205,
      color: ELEC,
      enter: 'wipe',
      hold: 0.3,
      out: 0.1,
      letterSpacing: '0.1em',
    });
    tl.set(app.negative, { value: 1 }, T_PHOTO_TL);
    tl.set(app.negative, { value: 0 }, T_PHOTO_TL + 0.05);

    /* S4 · FLASH TIME — the world stops, only he moves */
    c.ramp(T_FT - 0.004, 0.1, { in: 0.12, hold: 0.82, out: 0.1 });
    c.shot(T_FT, FT_A, { to: FT_B, hold: T_GLIDE, ease: 'sine.inOut', roll: 0.04, rollTo: 0 });
    tl.set(frozen.group, { visible: true }, T_FT);
    tl.call(() => {
      void rt.play(0);
      frozen.amp.value = 1;
      fx.post('saturation', 0.3, 0.14);
      fx.post('vignette', 0.95, 0.2);
      fx.edgeGlow(COLD, 0.2, 0.2);
      fx.ambience(0.3, 0.2);
      fx.key({ color: '#DCE6FF', intensity: 0.6, duration: 0.2 });
      fx.sfx('mythic_timestop', { volume: 0.45, rate: 1.1 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.5 });
      // his own light keeps up with him now (it is his time)
      followLight = fx.light(P, { color: primLite, intensity: 9, duration: 1.25, ease: 'power1.in', distance: 5 });
      // a ripple of dilated time spreads out of him
      fx.shock(P, { strength: 0.022, duration: 0.6, radius: 0.8 });
      // suspended grit: frozen mid-air in the dilated time (the warp slows them to a near-standstill)
      fx.burst({
        count: 60,
        at: [-6.2, 0.9, 0.6],
        spread: [2.2, 0.7, 1.4],
        velocity: { dir: [1, 0.2, 0], cone: 1.2, speed: [0.05, 0.3] },
        life: [0.22, 0.3],
        size: [0.012, 0.028],
        color: ['#E9E1D0', '#B9AF9E', HOT],
        drag: 0.5,
        shape: 'dot',
        intensity: 1.3,
      });
      fx.burst({
        count: 34,
        at: [-6.0, 0.7, 0.2],
        spread: [2.4, 0.6, 1.2],
        velocity: { dir: [1, 0.5, 0], cone: 1.0, speed: [0.1, 0.4] },
        life: [0.24, 0.3],
        size: [0.018, 0.04],
        color: ['#B9AF9E', '#7C766C', '#D8CFBE'],
        drag: 0.4,
        shape: 'square',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: 0.85,
      });
      fx.burst({
        count: 9,
        at: [-6.6, 0.35, 0.3],
        spread: [1.8, 0.2, 1.0],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.05, 0.2] },
        life: [0.26, 0.3],
        size: [0.35, 0.6],
        endScale: 1.2,
        color: DUST,
        drag: 0.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.18, 0.28],
      });
    }, [], T_FT);
    // the frozen arcs breathe almost imperceptibly (a still photograph of lightning)
    tl.to(frozen.amp, { value: 0.75, duration: 0.08, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_FT + 0.01);

    // in real time: his lightning stays alive around him while the world hangs
    for (let i = 0; i < 14; i++) {
      rt.call(() => {
        const x0 = fx.rnd([-0.5, 0.5]);
        const top = Math.random() < 0.5;
        const a = slabPoint(ctx, x0, top ? 0.78 : -0.78, 0.06, new THREE.Vector3());
        const b = slabPoint(ctx, x0 + fx.rnd([-0.6, 0.6]), (top ? 1 : -1) * fx.rnd([0.95, 1.35]), 0.06, new THREE.Vector3());
        fx.bolt(a, b, { color: i % 3 ? ELEC : primHot, width: 0.011, jitter: 0.24, segments: 9, branches: 1, duration: 0.09, intensity: 3.6 });
        if (i % 4 === 0) fx.sfx('vfx_lightning', { volume: 0.12, rate: 1.6 });
      }, [], 0.04 + i * 0.065);
    }
    rc.caption(0.08, { speaker: 'S.T.A.R. Labs · radio', line: 'Corri, Barry. Corri!', original: 'Run, Barry, run!', cps: 38, hold: 0.42 });

    // CUT-IN inside the frozen world: the eyes behind the cowl, lightning crackling in them
    const T_EYES = 0.34;
    const eyes = rc.cutIn(T_EYES, {
      focus: EYES_FOCUS,
      zoom: 0.14,
      from: 'left',
      y: 0.31,
      height: 0.24,
      slant: -10,
      label: 'PUGNO A\nMASSA INFINITA',
      sublabel: 'infinite mass punch',
      labelFont: 'display',
      colorA: '#7A0716',
      colorB: GOLD,
      in: 0.1,
      hold: 0.38,
      out: 0.1,
      seed: 7,
    });
    rt.call(() => fx.sfx('card_whoosh', { volume: 0.42, rate: 1.3 }), [], T_EYES);
    {
      const iw = eyes.geom.imgW;
      const ih = eyes.geom.imgH;
      const glows: HTMLDivElement[] = [];
      const sparks: HTMLDivElement[] = [];
      for (const [ex, ey] of [EYE_L, EYE_R]) {
        const p = eyes.toWindow(ex, ey);
        const w = iw * 0.05;
        const h = ih * 0.022;
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.9) 0%, rgba(255,243,176,0.55) 22%, rgba(255,208,0,0.5) 45%, rgba(255,160,0,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            eyes.art,
          ),
        );
        // lightning crackling out of the eyes: thin gold strokes at odd angles
        for (const [ang, len] of [
          [-28, 0.09],
          [16, 0.075],
          [168, 0.06],
        ] as const) {
          const L = iw * len;
          sparks.push(
            el(
              'div',
              {
                position: 'absolute',
                left: `${p.x}px`,
                top: `${p.y - 1}px`,
                width: `${L}px`,
                height: '2px',
                background: 'linear-gradient(90deg, #FFFFFF, #FFE14A 40%, rgba(255,208,0,0))',
                boxShadow: '0 0 6px #FFD000',
                transformOrigin: '0 50%',
                transform: `rotate(${ang}deg) scaleX(0)`,
                mixBlendMode: 'screen',
              },
              eyes.art,
            ),
          );
        }
      }
      const tOn = T_EYES + 0.12;
      rt.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      rt.to(glows, { scale: 1.3, duration: 0.1, ease: 'sine.inOut', yoyo: true, repeat: 2 }, tOn + 0.07);
      rt.fromTo(sparks, { scaleX: 0 }, { scaleX: 1, duration: 0.05, ease: 'power3.out', stagger: 0.025, immediateRender: false }, tOn + 0.03);
      rt.to(sparks, { opacity: 0, duration: 0.06, stagger: 0.02 }, tOn + 0.14);
      rt.set(sparks, { opacity: 1, scaleX: 0 }, tOn + 0.24);
      rt.to(sparks, { scaleX: 0.8, duration: 0.04, stagger: 0.02 }, tOn + 0.25);
      rt.to(sparks, { opacity: 0, duration: 0.06 }, tOn + 0.36);
      rt.call(() => fx.sfx('vfx_lightning', { volume: 0.2, rate: 1.45 }), [], tOn);
    }

    /* ════ S5 · INFINITE MASS PUNCH — time slams back in ════════════════════════════════════ */
    c.shot(T_DASH, PUNCH_A, { to: PUNCH_B, hold: T_S6 - T_DASH, ease: 'expo.out', roll: -0.06, rollTo: 0.02 });
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.45, rate: 1.3 });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 1.45 });
      fx.post('saturation', 1.12, 0.12);
      fx.post('vignette', 0.9, 0.3);
      fx.edgeGlow(GOLD, 0.12, 0.1);
      fx.ambience(0.24, 0.3);
      fx.key({ intensity: 0.6, angle: 0.24, color: mixHex('#FFE9CF', CRIMSON, 0.25), duration: 0.25, aim: ctx.pedestalTop });
      fx.tween(slab.portraitGlow, { value: 1.25, duration: 0.3 });
      // the frozen lightning shatters into sparks
      frozen.group.visible = false;
      for (let i = 0; i < frozen.shards.length; i += 2) {
        fx.burst({
          count: 3,
          at: frozen.shards[i]!,
          spread: 0.04,
          velocity: { dir: [1, 0.3, 0], cone: 1.4, speed: [1, 4] },
          life: [0.18, 0.36],
          size: [0.015, 0.03],
          color: [ELEC, HOT],
          drag: 2.5,
          gravity: 4,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }
      // the hanging dust is blown away in his wake
      fx.burst({
        count: 24,
        at: [-4.8, 0.45, -0.3],
        spread: [2.0, 0.3, 0.9],
        velocity: { dir: [1, 0.25, 0], cone: 0.5, speed: [3, 7] },
        life: [0.4, 0.7],
        size: [0.3, 0.55],
        endScale: 2.2,
        color: DUST,
        drag: 2.4,
        gravity: -0.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.25, 0.4],
      });
    }, [], T_DASH);
    // magnetic brake: arcs earth into the table
    for (const t of [T_DASH + 0.03, T_DASH + 0.06, T_DASH + 0.09]) {
      tl.call(() => {
        const a = slabPoint(ctx, fx.rnd([-0.35, 0.35]), -0.78, 0, new THREE.Vector3());
        const b = new THREE.Vector3(a.x - fx.rnd([0.2, 0.6]), 0.06, a.z + fx.rnd([-0.3, 0.3]));
        fx.bolt(a, b, { color: ELEC, width: 0.018, jitter: 0.22, branches: 1, duration: 0.14, intensity: 4 });
        fx.burst({
          count: 8,
          at: b,
          spread: 0.08,
          velocity: { dir: [1, 0.6, 0], cone: 0.7, speed: [1.5, 4] },
          life: [0.2, 0.4],
          size: [0.02, 0.045],
          color: [ELEC, HOT],
          gravity: 8,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
      }, [], t);
    }

    // Speed Force lightning snaps from every remnant to the slab and drags them in
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.32, rate: 1.35 });
      for (let i = 0; i < ECHO_N; i++) {
        if (!echoLive[i]) continue;
        fx.bolt(echoFrom[i]!, rushTo, {
          color: i % 2 ? ELEC : HOT,
          width: 0.016,
          jitter: 0.12,
          segments: 12,
          branches: 1,
          duration: 0.12,
          intensity: 3.8,
          delay: (ECHO_N - 1 - i) * 0.008,
        });
      }
    }, [], T_SLAM - RUSH);

    // THE PUNCH — straight at the lens
    tl.call(() => {
      for (let i = 0; i < ECHO_N; i++) {
        echoLive[i] = false;
        echoes[i]!.opacity.value = 0;
      }
      const at = slab.group.position.clone();
      fx.sfx('mythic_punch', { volume: 0.95 });
      fx.sfx('vfx_impact', { volume: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.35, delay: 0.05 });
      fx.shake(0.55);
      fx.hitStop(0.07, 0.05);
      fx.fov(-4);
      fx.flash(HOT, 0.1, 0.16);
      fx.post('chroma', 0.008, 0.03);
      fx.light([at.x, at.y - 0.3, at.z + 0.9], { color: ELEC, intensity: 18, duration: 0.6, distance: 9 });
      fx.shockwave(at, { color: primLite, radius: 2.6, duration: 0.5, facing: 'camera', intensity: 1.9, thickness: 0.05 });
      fx.sphere(at, { mode: 'shell', radius: 1.5, color: GOLD, intensity: 0.4, duration: 0.4 });
      fx.shock(at, { strength: 0.04, duration: 0.6, radius: 1.0 });
      const ped = ctx.pedestalTop.clone();
      ped.y += 0.03;
      fx.shockwave(ped, { color: ELEC, radius: 5.2, duration: 0.75, facing: 'y', intensity: 2.4 });
      fx.haze(GOLD, 0.4, 0.7);
      fx.pedestalKick(30, 1.6);
      for (let i = 0; i < 6; i++) {
        const ang = -Math.PI * (0.08 + (0.84 * i) / 5) + fx.rnd([-0.12, 0.12]);
        const rad = fx.rnd([2.2, 3.6]);
        fx.bolt([at.x, 0.36, at.z], [at.x + Math.cos(ang) * rad, 0.07, at.z + Math.sin(ang) * rad * 0.8], {
          color: i % 2 ? ELEC : primHot,
          width: 0.022,
          jitter: 0.16,
          branches: 2,
          duration: 0.24,
          intensity: 4,
          delay: i * 0.015,
        });
      }
      // the punch's blast at the lens, momentum still going: sparks, dust and grit
      const toCam = fx.camera.position.clone().sub(at).normalize();
      fx.burst({
        count: 70,
        at,
        spread: 0.1,
        velocity: { dir: toCam, cone: 0.6, speed: [6, 15] },
        life: [0.16, 0.34],
        size: [0.02, 0.045],
        color: [ELEC, HOT, primLite],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.5,
      });
      fx.burst({
        count: 50,
        at,
        spread: [0.2, 0.6, 0.1],
        velocity: { dir: [1, 0.22, 0.12], cone: 0.55, speed: [5, 13] },
        life: [0.3, 0.6],
        size: [0.025, 0.055],
        color: [ELEC, HOT, primLite],
        gravity: 5,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 26,
        at: [at.x, 0.35, at.z],
        spread: [0.5, 0.2, 0.5],
        velocity: { dir: [1, 0.35, 0], cone: 0.9, speed: [2, 5.5] },
        life: [0.6, 1.0],
        size: [0.3, 0.55],
        endScale: 2.2,
        color: DUST,
        gravity: -0.15,
        drag: 2.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.25, 0.42],
      });
      fx.burst({
        count: 20,
        at: [at.x, 0.4, at.z],
        spread: [0.4, 0.3, 0.4],
        velocity: { dir: [1, 0.6, 0], cone: 0.8, speed: [2, 6] },
        life: [0.5, 0.9],
        size: [0.03, 0.06],
        color: ['#B9AF9E', '#7C766C'],
        gravity: 7,
        drag: 1.2,
        shape: 'square',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      // it snaps into its own afterimage
      if (ghost) {
        ghost.dispose();
        ghost = null;
      }
      for (let i = 0; i < slamPending.length; i++) slamPending[i] = true;
      slab.pulse(3.4, 0.8);
      fx.tween(band.intensity, { value: 4, duration: 0.05, yoyo: true, repeat: 1 });
      fx.tween(core.intensity, { value: 5, duration: 0.05, yoyo: true, repeat: 1 });
    }, [], T_SLAM);
    tl.call(() => fx.post('chroma', 0, 0.4), [], T_SLAM + 0.1);
    c.focusLines(T_SLAM, { color: '#FFE9A0', inner: 0.38, density: 1.1, opacity: 0.55, in: 0.03, hold: 0.22, out: 0.12 });
    c.ramp(T_SLAM + 0.015, 0.22, { in: 0.05, hold: 0.28, out: 0.25 });
    tl.call(() => {
      stopTrail?.(0.2);
      fx.tween(band.opacity, { value: 0, duration: 0.22 });
      fx.tween(core.opacity, { value: 0, duration: 0.22 });
      fx.tween(ground.opacity, { value: 0, duration: 0.5 });
    }, [], T_SLAM + 0.06);
    // the emblem: white-hot impact frame held by the hit-stop, cools to gold, then is sucked into the glass
    tl.set(emOp, { value: 1 }, T_SLAM);
    tl.fromTo(emInt, { value: 3.4 }, { value: 1.6, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_SLAM);
    tl.fromTo(emCol.value, { r: hotC.r, g: hotC.g, b: hotC.b }, { r: elecC.r, g: elecC.g, b: elecC.b, duration: 0.1, immediateRender: false }, T_SLAM);
    tl.fromTo(emblem.scale, { x: 0.95, y: 0.95, z: 0.95 }, { x: 0.8, y: 0.8, z: 0.8, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_SLAM);
    tl.to(emblem.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.19, ease: 'power3.in' }, T_SLAM + 0.07);
    tl.to(emOp, { value: 0, duration: 0.19, ease: 'power2.in' }, T_SLAM + 0.07);

    // the punch itself: the slab lunges at the lens and springs back
    squash(ctx, tl, T_SLAM, 0.06, 0.3);
    tl.to(slab.body.position, { z: 0.22, duration: 0.045, ease: 'power4.out' }, T_SLAM - 0.01);
    tl.to(slab.body.position, { z: 0, duration: 0.4, ease: 'power3.out' }, T_SLAM + 0.06);
    tl.to(slab.body.rotation, { z: 0.11, x: -0.06, duration: 0.09, ease: 'power2.out' }, T_SLAM + 0.02);
    tl.to(slab.body.rotation, { z: 0, x: 0, duration: 0.42, ease: 'elastic.out(1, 0.45)' }, '>');

    // overshoot → back to rest
    tl.to(slab.group.position, { x: R.x, y: R.y, z: R.z, duration: 0.22, ease: 'power2.inOut' }, T_STOP);
    tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: 0.22, ease: 'power2.out' }, T_STOP);
    tl.to(sheath.amp, { value: 0.35, duration: 0.3, ease: 'power2.out' }, T_SLAM + 0.05);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */
    c.shot(T_S6, SHOT.hero({ yaw: -22, pitch: -10, dist: 3.7, fov: 46 }), {
      to: SHOT.hero({ yaw: -12, pitch: -7, dist: 3.45, fov: 45 }),
      hold: T_HERO - T_S6 + 0.12,
      ease: 'power2.out',
      roll: 0.05,
      rollTo: 0,
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_S6, { ambience: 0.32, exposure: 0.92, key: 1.05, duration: 0.3 });
    tl.call(() => {
      fx.post('saturation', 1.06, 0.3);
      fx.post('vignette', 0.85, 0.3);
      fx.edgeGlow(CRIMSON, 0.08, 0.4);
      fx.pedestalGlow(GOLD, 1.8, 0.3);
    }, [], T_S6);
    c.heroFrame(T_HERO, { color: GOLD, flare: false });
    c.flare(T_HERO, slabPoint(ctx, 0, 0.84, 0.12, new THREE.Vector3()), { color: '#FFE2B0', width: 7, height: 0.5, in: 0.05, out: 0.85, peak: 0.85 });
    tl.to(sheath.amp, { value: 0, duration: 0.9, ease: 'power2.in' }, T_HERO + 0.2);

    // residual static, cocky glint
    tl.call(() => {
      const a = slabPoint(ctx, -0.52, 0.45, 0.07, new THREE.Vector3());
      const b = slabPoint(ctx, -0.52, -0.1, 0.07, new THREE.Vector3());
      fx.bolt(a, b, { color: ELEC, width: 0.01, jitter: 0.2, branches: 1, duration: 0.12, intensity: 2.6 });
    }, [], T_HERO + 0.32);
    tl.call(() => {
      const a = slabPoint(ctx, 0.52, -0.2, 0.07, new THREE.Vector3());
      const b = slabPoint(ctx, 0.52, -0.62, 0.07, new THREE.Vector3());
      fx.bolt(a, b, { color: ELEC, width: 0.01, jitter: 0.2, branches: 1, duration: 0.08, intensity: 2.4 });
    }, [], T_HERO + 0.4);
    tl.call(() => {
      const glint = slabPoint(ctx, 0.38, 0.66, 0.1, new THREE.Vector3());
      fx.burst({ count: 1, at: glint, life: 0.42, size: 0.42, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.5, spin: 2 });
      fx.sfx('mythic_coin', { volume: 0.25, rate: 1.6 });
    }, [], T_HERO + 0.62);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.call(() => {
      ribbonsLive = false;
      for (const r of [ground, band, core]) fx.remove(r.mesh);
      fx.remove(emblem);
      fx.remove(sheath.mesh);
      fx.remove(frozen.group);
      fx.remove(ring.group);
      for (const e of echoes) e.dispose();
      slab.group.rotation.order = 'XYZ';
    }, [], T_END);
  },
};

export default speedforceBlitz;
