import * as THREE from 'three/webgpu';

/**
 * The studio the instruments are lit in: a second environment, baked once at boot beside the vault's own.
 *
 * The vault's light-box is made for the table and the slabs; a small machined part facing the lens finds nothing
 * to reflect in it, and brass with nothing to reflect is brown paint. This one is laid out as a product table:
 *
 *  - long soft boxes at the sides and behind, over the horizon: every bevel, moulding and screw head crosses one
 *    and draws a crisp line of light along itself;
 *  - between them, along the arc from the front horizon to just past the zenith, a low and even gradient. It is what
 *    the faces to be read mirror (the deck looks up, the caption and the backboard lean back): the light on them
 *    falls off from one side to the other, and no strip ever crosses the print.
 *
 * Only the instruments' materials use it (`finishes.ts`), so it costs the rest of the scene nothing.
 */
/** The scene's environment at full room light (the vault's light-box; the studio follows it as the room dims). */
export const ENV_INTENSITY = 0.36;

let map: THREE.Texture | null = null;

/** The studio's environment, or null before `bakeStudio` (the materials then fall back to the vault's). */
export function studioMap(): THREE.Texture | null {
  return map;
}

export function bakeStudio(pmrem: THREE.PMREMGenerator): void {
  const scene = new THREE.Scene();
  const trash: { dispose(): void }[] = [];

  // the room: a sphere whose light is painted per vertex, so the low tones are gradients and not a flat grey
  const dome = new THREE.SphereGeometry(40, 64, 40);
  const pos = dome.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const d = new THREE.Vector3();
  const c = new THREE.Color();
  const cool = new THREE.Color('#A9B4C6');
  const warm = new THREE.Color('#FFE3C0');
  const bump = (x: number, at: number, w: number): number => Math.exp(-(((x - at) / w) ** 2));
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    // the arc the readable faces mirror: brighter high up, darker towards the front horizon
    const front = Math.max(0, d.z) * (0.1 + 0.26 * Math.max(0, d.y));
    const zenith = 0.3 * Math.max(0, d.y) ** 2;
    // light that falls off sideways: warm from the left of the room, cool from the right
    const side = 0.34 * Math.max(0, Math.abs(d.x) - 0.12);
    const floor = d.y < 0 ? 0.05 * (1 + d.y) + 0.025 : 0;
    const v = 0.05 + front + zenith + side + floor + 0.22 * bump(d.y, 0.04, 0.07);
    c.copy(warm).lerp(cool, 0.5 + 0.5 * THREE.MathUtils.clamp(d.x * 1.4, -1, 1)).multiplyScalar(v);
    c.toArray(col, i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  scene.add(new THREE.Mesh(dome, domeMat));
  trash.push(dome, domeMat);

  /** A soft box `w` × `h`, its light dying towards its rim, hung in the direction `dir` and facing the centre. */
  const box = (dir: [number, number, number], w: number, h: number, hex: string, power: number, roll = 0): void => {
    const g = new THREE.PlaneGeometry(w, h, 12, 12);
    const p = g.getAttribute('position');
    const k = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(p.getX(i)) / (w / 2);
      const y = Math.abs(p.getY(i)) / (h / 2);
      const e = (1 - THREE.MathUtils.smoothstep(x, 0.55, 1)) * (1 - THREE.MathUtils.smoothstep(y, 0.55, 1));
      c.set(hex).multiplyScalar(power * (0.06 + 0.94 * e)).toArray(k, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(k, 3));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...dir).normalize().multiplyScalar(14);
    mesh.lookAt(0, 0, 0);
    mesh.rotateZ(roll);
    scene.add(mesh);
    trash.push(g, m);
  };

  // behind and above: the line along every upper edge
  box([0, 0.72, -0.82], 26, 3.4, '#FFF4E6', 7.5);
  box([0, 0.2, -1], 30, 1.5, '#FFE2B4', 4.2);
  // the sides: tall boxes a little to the front, for the flanks of caps and frames
  box([-1, 0.62, 0.12], 3.2, 15, '#FFEBD2', 6.4);
  box([1, 0.62, 0.12], 3.2, 15, '#E9F0FF', 6.0);
  // low in front, under the arc of the faces: lower edges, the near side of mouldings
  box([0, -0.2, 1], 26, 1.7, '#FFF0DC', 3.6);

  map = pmrem.fromScene(scene, 0.02, 0.1, 100).texture;
  map.name = 'studio';
  for (const t of trash) t.dispose();
}
