import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { abs, float, smoothstep, texture, uniform, uv } from 'three/tsl';
import { PEDESTAL } from './layout';
import { poseProjection, type PoseName } from './CameraRig';
import { ensureFonts } from './textures';

export interface LightLine {
  /** the word, set in capitals */
  text: string;
  /** a small mono line above it (catalogue number and series, «Round 3 di 7») */
  kicker?: string;
  /** a hollow numeral before the word («03») */
  numeral?: string;
  /** colour of the light */
  color?: string;
  /** the word itself drawn as an outline (a name standing behind its slab) */
  hollow?: boolean;
}

/** Where a line is written: behind the slab presented on the pedestal, or above the duel. */
export type LightStage = 'reveal' | 'showdown';

interface Stage {
  pose: PoseName;
  /** centre of the type, world space */
  center: [number, number, number];
  /** width of the plate as a fraction of the frame's width at that depth */
  span: number;
  /** emitted level (1 = paper white before tone mapping; above 1 the bloom picks it up) */
  level: number;
}

/**
 * The type sits behind the action, between the table's back edge and the hall: far enough for the slabs to stand
 * in front of it (they hide part of it, like a cover star in front of a masthead) and for the camera's moves to
 * slide it against them.
 */
const STAGES: Record<LightStage, Stage> = {
  reveal: { pose: 'reveal', center: [PEDESTAL.x, 1.02, PEDESTAL.z - 2.7], span: 0.86, level: 1.25 },
  // over the duelling slabs' heads (they hide no more than the foot of the type), the one name the round has
  showdown: { pose: 'showdown', center: [0, 2.67, -3.4], span: 0.5, level: 1.02 },
};

/** The display face: Archivo, its wide cut. */
const face = (size: number): string => `850 expanded ${size}px 'Archivo Variable', system-ui, sans-serif`;

const CW = 2048;
const CH = 640;

/**
 * Type written in light inside the scene: the name of the character behind its slab during the reveal, the
 * round's word above the duel. It is a plane in world space with a canvas texture (the HUD's own faces), drawn
 * additively and depth-tested: slabs and table occlude it, the haze and the bloom take it, the camera's travel
 * gives it parallax. The DOM keeps the small print; this carries the one big word.
 *
 * One plane, one texture, redrawn on `show()`. Placement is derived from the arrival pose of the camera
 * (`poseProjection`), never per frame: the plate faces that pose and spans a fixed share of its frame.
 */
export class LightType {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private readonly mesh: THREE.Mesh;
  private readonly tint = uniform(new THREE.Color('#F2EDE4'));
  private readonly level = uniform(0);
  private readonly open = uniform(0);
  private readonly cam = new THREE.PerspectiveCamera();
  private readonly v = new THREE.Vector3();
  private tween: gsap.core.Timeline | null = null;
  private token = 0;

  constructor(scene: THREE.Scene) {
    this.canvas.width = CW;
    this.canvas.height = CH;
    this.ctx = this.canvas.getContext('2d')!;
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 8;
    this.map.generateMipmaps = true;

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      side: THREE.DoubleSide,
    });
    const ink = texture(this.map, uv()).a;
    // the word opens from its centre outwards, like a shutter
    const reach = this.open.mul(0.56).sub(abs(uv().x.sub(0.5)));
    const shutter = smoothstep(float(-0.035), float(0.0), reach);
    const lit = ink.mul(shutter);
    mat.colorNode = this.tint.mul(this.level).mul(lit);
    mat.opacityNode = lit;

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, CH / CW), mat);
    this.mesh.name = 'LightType';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    scene.add(this.mesh);
  }

  /** Write a line at `where`. Replaces whatever was written. */
  show(where: LightStage, line: LightLine): void {
    const token = ++this.token;
    void ensureFonts().then(() => {
      if (token !== this.token) return;
      const st = STAGES[where];
      this.draw(line);
      this.place(st);
      this.tint.value.set(line.color ?? '#F2EDE4');
      this.tween?.kill();
      this.mesh.visible = true;
      this.level.value = st.level;
      this.open.value = 0;
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.tween = gsap.timeline().to(this.open, { value: 1, duration: calm ? 0.01 : 0.62, ease: 'power3.out' });
    });
  }

  hide(duration = 0.32): void {
    this.token++;
    if (!this.mesh.visible) return;
    this.tween?.kill();
    if (duration <= 0) {
      this.mesh.visible = false;
      this.level.value = 0;
      return;
    }
    this.tween = gsap.timeline().to(this.level, {
      value: 0,
      duration,
      ease: 'power2.in',
      onComplete: () => {
        this.mesh.visible = false;
      },
    });
  }

  /** The plate faces the camera of the stage's pose and spans `span` of that frame's width. */
  private place(st: Stage): void {
    const aspect = (window.innerWidth || 16) / Math.max(1, window.innerHeight || 9);
    const cam = poseProjection(st.pose, aspect, this.cam);
    this.mesh.position.set(st.center[0], st.center[1], st.center[2]);
    this.mesh.lookAt(cam.position);
    const d = this.v.copy(this.mesh.position).sub(cam.position).length();
    const frameW = 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * aspect;
    // a portrait frame is narrow: let the plate overflow it a little rather than set the word too small
    const w = frameW * (aspect < 1 ? Math.min(1.5, st.span * 1.6) : st.span);
    this.mesh.scale.setScalar(w);
  }

  private draw(line: LightLine): void {
    const g = this.ctx;
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';

    const word = line.text;
    const numeral = line.numeral ?? '';
    const maxW = CW - 120;
    const gap = numeral ? 0.26 : 0;

    // the largest size at which numeral + word fit the plate
    let size = 400;
    const widthAt = (s: number, spacing: number): { word: number; num: number } => {
      g.font = face(s);
      g.letterSpacing = `${spacing}px`;
      const ww = g.measureText(word).width - spacing;
      g.letterSpacing = '0px';
      const nw = numeral ? g.measureText(numeral).width : 0;
      return { word: ww, num: nw };
    };
    let m = widthAt(size, size * 0.02);
    let total = m.word + m.num + (numeral ? size * gap : 0);
    if (total > maxW) {
      size = Math.floor((size * maxW) / total);
      m = widthAt(size, size * 0.02);
      total = m.word + m.num + (numeral ? size * gap : 0);
    }
    // a short word is tracked out, so it still reaches past the slab standing in front of it
    let spacing = size * 0.02;
    const minW = maxW * 0.58;
    if (!numeral && total < minW && word.length > 1) {
      spacing = Math.min(size * 0.6, spacing + (minW - total) / (word.length - 1));
      m = widthAt(size, spacing);
      total = m.word;
    }

    const baseline = CH * 0.5 + size * 0.36 + (line.kicker ? 34 : 0);
    let x = (CW - total) / 2;
    g.font = face(size);
    if (numeral) {
      g.letterSpacing = '0px';
      g.lineWidth = Math.max(3, size * 0.016);
      g.strokeText(numeral, x, baseline);
      x += m.num + size * gap;
    }
    g.letterSpacing = `${spacing}px`;
    if (line.hollow) {
      g.lineWidth = Math.max(4, size * 0.02);
      g.strokeText(word, x, baseline);
      g.globalAlpha = 0.1;
      g.fillText(word, x, baseline);
      g.globalAlpha = 1;
    } else {
      g.fillText(word, x, baseline);
    }
    g.letterSpacing = '0px';

    if (line.kicker) {
      const ks = 46;
      g.font = `700 semi-expanded ${ks}px 'Archivo Variable', system-ui, sans-serif`;
      g.letterSpacing = `${ks * 0.02}px`;
      const text = line.kicker;
      const kw = Math.min(maxW, g.measureText(text).width);
      const ky = baseline - size * 0.76 - 30;
      const kx = (CW - kw) / 2;
      g.globalAlpha = 0.9;
      g.fillText(text, kx, ky, maxW);
      g.letterSpacing = '0px';
      // a rule on either side of the kicker
      g.globalAlpha = 0.55;
      const rule = Math.min(220, (CW - kw) / 2 - 90);
      if (rule > 40) {
        g.fillRect(kx - 40 - rule, ky - ks * 0.36, rule, 3);
        g.fillRect(kx + kw + 40, ky - ks * 0.36, rule, 3);
      }
      g.globalAlpha = 1;
    }
    this.map.needsUpdate = true;
  }
}
