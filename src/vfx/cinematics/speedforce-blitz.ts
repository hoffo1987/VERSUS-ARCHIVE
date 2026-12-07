import * as THREE from 'three/webgpu';
import { float, uniform, attribute, mix, smoothstep } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { BurstOptions } from '../particles';
import { reveal, settle, rattle, squash, slabPoint, mixHex } from '../choreo';
import { SLAB } from '../../engine/layout';

/**
 * BLITZ DELLA FORZA VELOCE — The Flash (Barry Allen, DC). Speed Force red & gold. ~2.5 s (+0.45 s prelude).
 *
 * 0.00  The slab crackles into existence on the pedestal, vibrating at frequency (molecular
 *       vibration): a red and a gold double of it buzz out of phase on either side — the classic
 *       Flash blur — while yellow Speed Force static arcs off its edges. The camera yanks back and
 *       up into a wide shot that frames the whole Monolith Table.
 * 0.30  ZIP. Thunder. The slab is simply gone — it leaves a glowing afterimage on the pedestal —
 *       and peels out towards the camera, joining an elliptical "track" around the table.
 * 0.30–1.55  THREE accelerating laps, banking hard into the hairpins and leaning into the
 *       straights: a primary-coloured speed band with a white-hot core and a yellow scorch line on
 *       the table (all sampled analytically from the path, so they stay smooth at 150 u/s), a
 *       short yellow fx.trail, electric bolts crackling behind it, sparks + dust kicked off the
 *       basalt, a following light painting the table, and a motorised key spotlight that
 *       hopelessly tries to keep up. Slabs already on the table hop as it blows past. Doppler
 *       whooshes on the front passes of laps 2 and 3.
 * ~1.31 AUTOVELOX: exactly as it crosses front-centre on the fastest lap, a speed camera
 *       "photographs" it — flash bulb in its face, shutter click, 0.12 s freeze-frame hit-stop
 *       with the slab caught mid-lean (Barry is a CSI: he'd file that photo himself).
 * 1.40  The camera dives back to the mythic close-up and the spotlight swings home, arriving
 *       first; the slab hooks out of the left hairpin and screeches into frame.
 * 1.72  TIME REMNANTS: as it brakes it strobes — four frozen afterimages (red, gold, red, gold)
 *       stamped along the braking line, each caught at the exact lean it had in that instant.
 * 1.73  HARD BRAKE: the slab pitches forward, sparks spray ahead of it, arcs earth into the
 *       table. At 1.81 Speed Force lightning snaps from every remnant to the all-but-stopped slab
 *       and drags them in; at 1.88 they all land at once — the trail catching up: the Flash
 *       emblem (gold ring + zigzag bolt) stamps over it as an impact frame through the hit-stop,
 *       then is sucked into the glass; shockwave, earth bolts, forward gust of dust and grit,
 *       every slab on the table jumps. It snaps into its own lingering pedestal afterimage,
 *       overshoots a hair, rocks back and settles at rest.
 * 2.08  Residual static crackles along the frame edge; a cocky glint on the corner. From 2.15 the
 *       slab is clean (emblem, remnants and speed band gone). Settle.
 */

const ELEC = '#FFE14A';
const HOT = '#FFF7D6';
const DUST = ['#8E877C', '#6E6A64', '#B3AA9A'] as const;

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
const T_LAUNCH = 0.3;
const T_LAPS = 1.25; // launch + three laps
const T_HOOK = 0.18; // hairpin exit into the centre lane
const T_BRAKE = 0.26; // hard brake into the overshoot point
const T_PATH = T_LAPS + T_HOOK + T_BRAKE;
const T_HOOK_AT = T_LAUNCH + T_LAPS;
const T_BRAKE_AT = T_HOOK_AT + T_HOOK;
const T_SLAM = T_BRAKE_AT + 0.15; // the trail (its time remnants) catches up with the all-but-stopped slab
const T_STOP = T_LAUNCH + T_PATH;
const T_SETTLE = 2.3;
const T_END = 2.5;

/* ── trails ── */
const WIN_BAND = 0.085; // seconds of path shown by the speed band
const WIN_GROUND = 0.3; // seconds of path scorched on the table
const N_BAND = 64;
const N_GROUND = 72;
const FD = 1 / 240; // finite-difference step for velocity / acceleration

/* ── time remnants & emblem ── */
const ECHO_X = [-3.2, -2.5, -1.85, -1.3] as const; // x (from rest) where the braking strobe stamps its afterimages
const RUSH = 0.07; // the remnants converge into the slab, landing exactly on the slam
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

const WIDE: CameraPose = { position: [0, 8.3, 10.5], target: [0, 0.45, -0.5], fov: 47 };
/** Slow lateral drift during the laps (parallax, keeps both hairpins in frame). */
const CREEP: CameraPose = { position: [0.9, 7.9, 10.15], target: [0.1, 0.45, -0.5], fov: 46 };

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

/**
 * A ribbon whose vertices are sampled from an analytic path every frame (not from a per-frame
 * history), so it stays perfectly smooth through tight hairpins at any speed.
 */
class PathRibbon {
  readonly mesh: THREE.Mesh;
  readonly intensity: THREE.UniformNode<'float', number>;
  readonly opacity: THREE.UniformNode<'float', number>;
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

const speedforceBlitz: CinematicDef = {
  id: 'speedforce-blitz',
  title: 'BLITZ DELLA FORZA VELOCE',
  subtitle: 'The Flash — Tre giri del tavolo, e arrivo comunque in ritardo.',
  owner: 'the-flash',
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character } = ctx;
    const R = rest.position;
    const primary = colors.primaryHex;
    const primLite = mixHex(colors.primary, '#FFFFFF', 0.22);
    const primHot = mixHex(colors.primary, '#FFFFFF', 0.5);

    /* ── the path: launch blend → 3 laps → bezier hook → expo brake ── */
    const P0 = new THREE.Vector3(-RX, TRACK_Y, CZ);
    const P1 = new THREE.Vector3(-RX, TRACK_Y + 0.02, CZ + 3.0);
    const P3 = new THREE.Vector3(R.x - 2.7, 1.08, R.z + 0.04);
    const P2 = new THREE.Vector3(P3.x - 3.4, 1.04, P3.z);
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
      if (T <= T_LAPS + T_HOOK) {
        const s = (T - T_LAPS) / T_HOOK;
        const u = 1 - s;
        const b0 = u * u * u;
        const b1 = 3 * u * u * s;
        const b2 = 3 * u * s * s;
        const b3 = s * s * s;
        return out.set(
          b0 * P0.x + b1 * P1.x + b2 * P2.x + b3 * P3.x,
          b0 * P0.y + b1 * P1.y + b2 * P2.y + b3 * P3.y,
          b0 * P0.z + b1 * P1.z + b2 * P2.z + b3 * P3.z,
        );
      }
      const e = (1 - Math.pow(2, -10 * ((T - T_LAPS - T_HOOK) / T_BRAKE))) * EXPO_NORM;
      return out.copy(P3).lerp(OVER, e);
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
      if (T <= T_LAPS + T_HOOK) {
        const s = (T - T_LAPS) / T_HOOK;
        const u = 1 - s;
        const dx = 3 * u * u * (P1.x - P0.x) + 6 * u * s * (P2.x - P1.x) + 3 * s * s * (P3.x - P2.x);
        const dz = 3 * u * u * (P1.z - P0.z) + 6 * u * s * (P2.z - P1.z) + 3 * s * s * (P3.z - P2.z);
        return Math.atan2(-dz, dx);
      }
      return 0;
    };

    /** Share of the rest tilt (towards the camera) applied at T. */
    const tiltShare = (T: number): number => {
      if (T <= T_LAPS) return 1 - sstep(0, TAU_IN, T / T_LAPS);
      if (T <= T_LAPS + T_HOOK) return sstep(0, 1, (T - T_LAPS) / T_HOOK);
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
    const T_PHOTO = crossT(Math.PI / 2 - TAU * 2) - T_LAUNCH;
    let photo = 0;
    const firePhoto = (): void => {
      fx.hitStop(0.12, 0.02);
      fx.flash('#FFFFFF', 0.045, 0.1);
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
      const c = Math.cos(psi);
      const s = Math.sin(psi);
      const vt = vx * c - vz * s; // speed along the direction of travel (local +x)
      const at = ax * c - az * s; // longitudinal acceleration
      const an = ax * s + az * c; // lateral acceleration along the face normal
      const bankT = 0.62 * Math.tanh(an / 1100); // inward lean (face tilts up to the camera)
      const leanT = -(0.24 * Math.tanh(vt / 55) + 0.42 * Math.tanh(Math.max(0, -at) / 1400)); // top leads
      const k = 1 - Math.exp(-Math.abs(T - lastApplyT) * 40);
      lastApplyT = T;
      bank += (bankT - bank) * k;
      lean += (leanT - lean) * k;
      const rot = slab.group.rotation;
      if (rot.order !== 'YXZ') rot.order = 'YXZ';
      slab.group.position.copy(P);
      rot.set(rest.rotation.x * tiltShare(T) + bank, psi, lean);
    };

    /* ── trails ── */
    const band = new PathRibbon(N_BAND, primLite, primary, 2.3, 1.35);
    const core = new PathRibbon(N_BAND, HOT, ELEC, 3.0, 1.9);
    const ground = new PathRibbon(N_GROUND, ELEC, primary, 1.5, 1.15);
    for (const r of [ground, band, core]) {
      fx.add(r.mesh);
      fx.track(r.material);
    }
    let ribbonsLive = true;

    /*
     * ── time remnants: four slab ghosts (red, gold, red, gold), built once and drawn at opacity 0
     * from the first frame (no shader build mid-sequence). Ghosts 0/1 double as the vibration blur
     * on the pedestal; then all four become the braking strobe that catches up on the slam. ──
     */
    const echoes = [primLite, ELEC, primLite, ELEC].map((c) => fx.ghost(slab, { color: c, opacity: 0, intensity: 1.75, portrait: 0.5 }));
    const ECHO_N = echoes.length;
    const echoFrom = echoes.map(() => new THREE.Vector3());
    const echoLive = echoes.map(() => false);
    const echoPT: number[] = [];
    {
      const tmp = new THREE.Vector3();
      for (const dx of ECHO_X) {
        // late hook + brake: x grows monotonically, so bisect the path time that reaches R.x + dx
        let lo = T_LAPS + T_HOOK * 0.55;
        let hi = T_PATH;
        for (let i = 0; i < 28; i++) {
          const mid = (lo + hi) / 2;
          if (pathAt(mid, tmp).x < R.x + dx) lo = mid;
          else hi = mid;
        }
        echoPT.push(hi);
      }
    }
    const RUSH_T1 = T_SLAM - T_LAUNCH; // path time of the slam
    const RUSH_T0 = RUSH_T1 - RUSH;
    const rushTo = pathAt(RUSH_T1, new THREE.Vector3());
    rushTo.z += FACE;
    let echoNext = 0;
    let vib = false;
    let vibAge = 0;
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

    /* ── the Flash emblem: gold ring + zigzag bolt, camera-facing impact frame on the slam ── */
    const emCol = uniform(new THREE.Color(HOT));
    const emInt = uniform(0);
    const emOp = uniform(0);
    const emMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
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
    const joltBusy = tableSlabs.map(() => -1);
    const slamPending = tableSlabs.map(() => false);
    const JOLT_R = 2.3;
    const JOLT_DUR = 0.32;
    let followLight: THREE.PointLight | null = null;
    let lastT = 0;

    fx.onUpdate((dt, now) => {
      const T = curT;
      if (ribbonsLive && T > 0) {
        band.update(T, WIN_BAND, 0.42, pathAt, camPos, false, 0);
        core.update(T, WIN_BAND * 0.8, 0.1, pathAt, camPos, false, 0);
        ground.update(T, WIN_GROUND, 0.13, pathAt, camPos, true, 0.075);
      }

      // molecular vibration: a red and a gold double buzz out of phase, swelling towards the launch
      if (vib) {
        vibAge += dt;
        const amp = 0.035 + 0.075 * clamp01(vibAge / T_LAUNCH);
        const j = amp * (0.45 + 0.55 * Math.random());
        slab.group.updateWorldMatrix(true, false);
        placeOnSlab(echoes[0]!, j, amp * 0.25 * (Math.random() * 2 - 1));
        placeOnSlab(echoes[1]!, -j * (0.7 + 0.6 * Math.random()), amp * 0.25 * (Math.random() * 2 - 1));
        echoes[0]!.opacity.value = 0.2 + 0.18 * Math.random();
        echoes[1]!.opacity.value = 0.18 + 0.16 * Math.random();
      }

      // time remnants: stamped at exact path poses, linger, then get dragged into the slab on the slam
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
          e.opacity.value += (0.5 - e.opacity.value) * (1 - Math.exp(-dt * 16));
        } else if (T < RUSH_T1) {
          const u = (T - RUSH_T0) / RUSH;
          e.object.position.lerpVectors(echoFrom[i]!, rushTo, u * u * u);
          e.opacity.value = 0.5 + 0.45 * u;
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
        const braking = T > T_LAPS + T_HOOK;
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
          if (now < joltBusy[i]!) continue;
          const tp = tableSlabs[i]!.group.position;
          const d2 = segDist2(tp.x, tp.z);
          if (d2 < JOLT_R * JOLT_R) {
            const f = 1 - Math.sqrt(d2) / JOLT_R;
            fx.jolt(tableSlabs[i]!.group, { height: 0.04 + 0.12 * f, tilt: 0.05 + 0.08 * f, duration: JOLT_DUR });
            joltBusy[i] = now + JOLT_DUR * 0.72 + 0.06;
          }
        }
        if (followLight && T < T_LAPS + T_HOOK) followLight.position.set(segB.x, 0.75, segB.z);
        if (T < T_LAPS) {
          keyAim.set(segB.x, 0.3, segB.z);
          ctx.sm.key.aimAt(keyAim);
        }
      }
      // the final shockwave: every slab on the table jumps (once it is free)
      for (let i = 0; i < tableSlabs.length; i++) {
        if (!slamPending[i] || now < joltBusy[i]!) continue;
        slamPending[i] = false;
        const tp = tableSlabs[i]!.group.position;
        const f = clamp01(1 - Math.hypot(tp.x - R.x, tp.z - R.z) / 9);
        fx.jolt(tableSlabs[i]!.group, { height: 0.08 + 0.16 * f, tilt: 0.08 + 0.1 * f, duration: 0.42 });
        joltBusy[i] = now + 0.42 * 0.72 + 0.06;
      }
      lastT = T;
    });

    fx.onDispose(() => {
      slab.group.rotation.order = 'XYZ';
      slab.portraitGlow.value = 1;
      ctx.sm.key.aimAt(ctx.pedestalTop);
    });

    /* ═════════ BEAT 1 — vibrating on the pedestal, camera yanks wide ═════════ */
    tl.call(
      () => {
        fx.sfx('vfx_lightning', { volume: 0.42 });
        fx.bolt([R.x + 0.7, R.y + 3.4, R.z - 0.5], [R.x + 0.05, R.y + 0.82, R.z], {
          color: ELEC,
          width: 0.03,
          jitter: 0.14,
          branches: 2,
          duration: 0.22,
          intensity: 4,
        });
        fx.light([R.x, R.y + 0.6, R.z + 0.4], { color: ELEC, intensity: 9, duration: 0.4 });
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
        fx.ambience(0.5, 0.45);
        fx.post('vignette', 0.55, 0.4);
        fx.key({ intensity: 0.85, angle: 0.4, duration: 0.3 });
        vib = true;
      },
      [],
      0,
    );
    reveal(ctx, tl, 0);
    tl.set(slab.group, { visible: false }, 0.035);
    tl.set(slab.group, { visible: true }, 0.07);
    rattle(ctx, tl, 0.02, 0.022, 0.24, 10);
    tl.call(() => void fx.cameraTo(WIDE, { duration: 0.55, ease: 'power2.inOut' }), [], 0.04);
    for (const [t, x0, y0, x1, y1] of [
      [0.1, -0.5, 0.42, -0.86, 0.66],
      [0.17, 0.5, -0.34, 0.9, -0.52],
      [0.24, 0.26, 0.8, 0.5, 1.12],
    ] as const) {
      tl.call(
        () => {
          const a = slabPoint(ctx, x0, y0, 0.07, new THREE.Vector3());
          const b = slabPoint(ctx, x1, y1, 0.07, new THREE.Vector3());
          fx.bolt(a, b, { color: ELEC, width: 0.012, jitter: 0.25, branches: 1, duration: 0.12, intensity: 3.5 });
        },
        [],
        t,
      );
    }

    /* ═════════ BEAT 2 — ZIP: three accelerating laps ═════════ */
    let ghost: ReturnType<typeof fx.ghost> | null = null;
    let stopTrail: ((fade?: number) => void) | null = null;
    tl.call(
      () => {
        // the vibration doubles collapse into the launch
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
        fx.fov(6);
        fx.shake(0.22);
        fx.pedestalKick(10, 1.0);
        // the portrait self-lights while racing so it reads in the wide shot
        fx.tween(slab.portraitGlow, { value: 1.9, duration: 0.2 });
        fx.tween(slab.boost, { value: 2.2, duration: 0.2 });
        followLight = fx.light(R, { color: primLite, intensity: 14, duration: 1.45, ease: 'power2.in', distance: 6.5 });
        stopTrail = fx.trail(slab.group, { color: ELEC, width: 0.045, length: 12, intensity: 3, offset: [0, 0.74, 0] });
        band.mesh.visible = true;
        core.mesh.visible = true;
        ground.mesh.visible = true;
      },
      [],
      T_LAUNCH,
    );
    tl.to(prog, { T: T_PATH, duration: T_PATH, ease: 'none', onUpdate: applyPath }, T_LAUNCH);
    tl.call(() => void fx.cameraTo(CREEP, { duration: 0.95, ease: 'sine.inOut' }), [], 0.62);

    // yellow lightning crackling in its wake
    for (let t = T_LAUNCH + 0.06; t < T_BRAKE_AT; t += 0.06) {
      tl.call(
        () => {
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
        },
        [],
        t,
      );
    }
    // doppler whoosh on the front passes of laps 2 and 3 (lap 1 rides the thunder)
    for (let k = 1; k < LAPS; k++)
      tl.call(() => void fx.sfx('card_whoosh', { volume: 0.5 + 0.12 * k, rate: 1 + 0.14 * k }), [], crossT(Math.PI / 2 - TAU * k) - 0.07);

    /* ═════════ BEAT 3 — hook, hard brake, slam ═════════ */
    tl.call(
      () => {
        void fx.cameraTo('mythic', { duration: 0.42, ease: 'power3.inOut' });
        ctx.sm.key.aimAt(ctx.pedestalTop);
        fx.ambience(0.24, 0.5);
        fx.post('vignette', 0.9, 0.5);
        fx.key({ intensity: 0.55, angle: 0.22, color: mixHex('#FFE9CF', colors.primary, 0.25), duration: 0.4 });
        fx.tween(slab.portraitGlow, { value: 1.25, duration: 0.3 });
      },
      [],
      T_HOOK_AT - 0.15,
    );
    // magnetic brake: arcs earth into the table
    for (const t of [T_BRAKE_AT, T_BRAKE_AT + 0.035, T_BRAKE_AT + 0.075]) {
      tl.call(
        () => {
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
        },
        [],
        t,
      );
    }
    tl.call(
      () => {
        fx.burst({
          count: 18,
          at: [P3.x + 0.6, 0.12, P3.z],
          spread: [0.8, 0.05, 0.4],
          velocity: { dir: [1, 0.25, 0], cone: 0.8, speed: [1.5, 4] },
          life: [0.5, 0.9],
          size: [0.25, 0.45],
          endScale: 2.4,
          color: DUST,
          gravity: -0.2,
          drag: 2.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.25, 0.4],
        });
      },
      [],
      T_BRAKE_AT,
    );

    // 1.81 — Speed Force lightning snaps from every remnant to the slab and drags them in
    tl.call(
      () => {
        fx.sfx('vfx_lightning', { volume: 0.32, rate: 1.35 });
        for (let i = 0; i < ECHO_N; i++) {
          if (!echoLive[i]) continue;
          fx.bolt(echoFrom[i]!, rushTo, {
            color: i % 2 ? ELEC : HOT,
            width: 0.016,
            jitter: 0.12,
            segments: 12,
            branches: 1,
            duration: 0.11,
            intensity: 3.8,
            delay: (ECHO_N - 1 - i) * 0.008,
          });
        }
      },
      [],
      T_SLAM - RUSH,
    );

    // 1.88 — the trail catches up and slams into the slab
    tl.call(
      () => {
        for (let i = 0; i < ECHO_N; i++) {
          echoLive[i] = false;
          echoes[i]!.opacity.value = 0;
        }
        const at = slab.group.position.clone();
        fx.sfx('vfx_impact', { volume: 0.75 });
        fx.sfx('vfx_lightning', { volume: 0.4, rate: 1.2 });
        fx.shake(0.42);
        fx.hitStop(0.07, 0.05);
        fx.fov(5);
        fx.light([at.x, at.y - 0.5, at.z + 0.7], { color: ELEC, intensity: 12, duration: 0.45 });
        fx.shockwave(at, { color: primLite, radius: 2.8, duration: 0.5, facing: 'camera', intensity: 2.6, thickness: 0.06 });
        const ped = ctx.pedestalTop.clone();
        ped.y += 0.03;
        fx.shockwave(ped, { color: ELEC, radius: 3.8, duration: 0.6, facing: 'y', intensity: 2.4 });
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
        // momentum keeps going: sparks, dust and grit blow past the stopped slab
        fx.burst({
          count: 70,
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
          fx.burst({
            count: 30,
            at: R,
            spread: [0.5, 0.8, 0.05],
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 2] },
            life: [0.2, 0.4],
            size: [0.02, 0.04],
            color: [primLite, HOT],
            shape: 'spark',
            stretch: 0.04,
            drag: 3,
            intensity: 3,
          });
          ghost.dispose();
          ghost = null;
        }
        for (let i = 0; i < slamPending.length; i++) slamPending[i] = true;
        fx.tween(slab.portraitGlow, { value: 1, duration: 0.35 });
        slab.pulse(3.4, 0.8);
        fx.tween(band.intensity, { value: 4, duration: 0.05, yoyo: true, repeat: 1 });
        fx.tween(core.intensity, { value: 5, duration: 0.05, yoyo: true, repeat: 1 });
      },
      [],
      T_SLAM,
    );
    tl.call(
      () => {
        stopTrail?.(0.2);
        fx.tween(band.opacity, { value: 0, duration: 0.22 });
        fx.tween(core.opacity, { value: 0, duration: 0.22 });
        fx.tween(ground.opacity, { value: 0, duration: 0.4 });
      },
      [],
      T_SLAM + 0.06,
    );
    // the emblem: white-hot impact frame held by the hit-stop, cools to gold, then is sucked into the glass
    tl.set(emOp, { value: 1 }, T_SLAM);
    tl.fromTo(emInt, { value: 6.5 }, { value: 3, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_SLAM);
    tl.fromTo(emCol.value, { r: hotC.r, g: hotC.g, b: hotC.b }, { r: elecC.r, g: elecC.g, b: elecC.b, duration: 0.1, immediateRender: false }, T_SLAM);
    tl.fromTo(emblem.scale, { x: 1.55, y: 1.55, z: 1.55 }, { x: 1.3, y: 1.3, z: 1.3, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_SLAM);
    tl.to(emblem.scale, { x: 0.3, y: 0.3, z: 0.3, duration: 0.19, ease: 'power3.in' }, T_SLAM + 0.07);
    tl.to(emOp, { value: 0, duration: 0.19, ease: 'power2.in' }, T_SLAM + 0.07);

    squash(ctx, tl, T_SLAM, 0.06, 0.3);
    tl.to(slab.body.rotation, { z: 0.11, duration: 0.09, ease: 'power2.out' }, T_SLAM + 0.03);
    tl.to(slab.body.rotation, { z: 0, duration: 0.42, ease: 'elastic.out(1, 0.45)' }, '>');

    // overshoot → back to rest
    tl.to(slab.group.position, { x: R.x, y: R.y, z: R.z, duration: 0.22, ease: 'power2.inOut' }, T_STOP);
    tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: 0.22, ease: 'power2.out' }, T_STOP);

    /* ═════════ aftermath — residual static, cocky glint ═════════ */
    tl.call(
      () => {
        const a = slabPoint(ctx, -0.52, 0.45, 0.07, new THREE.Vector3());
        const b = slabPoint(ctx, -0.52, -0.1, 0.07, new THREE.Vector3());
        fx.bolt(a, b, { color: ELEC, width: 0.01, jitter: 0.2, branches: 1, duration: 0.12, intensity: 2.6 });
      },
      [],
      2.08,
    );
    tl.call(
      () => {
        const a = slabPoint(ctx, 0.52, -0.2, 0.07, new THREE.Vector3());
        const b = slabPoint(ctx, 0.52, -0.62, 0.07, new THREE.Vector3());
        fx.bolt(a, b, { color: ELEC, width: 0.01, jitter: 0.2, branches: 1, duration: 0.08, intensity: 2.4 });
      },
      [],
      2.13,
    );
    tl.call(
      () => {
        const glint = slabPoint(ctx, 0.38, 0.66, 0.1, new THREE.Vector3());
        fx.burst({ count: 1, at: glint, life: 0.42, size: 0.42, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.5, spin: 2 });
      },
      [],
      2.2,
    );

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.call(
      () => {
        ribbonsLive = false;
        for (const r of [ground, band, core]) fx.remove(r.mesh);
        fx.remove(emblem);
        for (const e of echoes) e.dispose();
        slab.group.rotation.order = 'XYZ';
      },
      [],
      T_END,
    );
  },
};

export default speedforceBlitz;
