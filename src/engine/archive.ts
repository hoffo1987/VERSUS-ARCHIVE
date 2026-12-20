import * as THREE from 'three/webgpu';
import { abs, color, exp, float, floor, fract, hash, max, min, normalWorld, positionWorld, smoothstep, sin, uniform, vec2 } from 'three/tsl';
import { emissiveMaterial, type EmissiveHandle } from './materials';
import { n1, n2 } from './noise';

/**
 * The archive behind the table: two monumental banks of steel archive drawers set into the Ando concrete on
 * either side of the central light fissure, washed from above by a cove light under their brass cornice.
 *
 * Everything is instanced (drawer fronts, label holders, pulls: three draws for ~600 drawers) and lit inside its
 * own material (the cove wash is an emissive term over the albedo), so the whole wall adds no light to the
 * per-pixel lighting of the rest of the vault. `level` follows the room ambience (OP blackouts dim it).
 */

export interface ArchiveOptions {
  wallZ: number;
  floorY: number;
  /** Inner and outer x of each bank (mirrored on −x). */
  x0: number;
  x1: number;
  /** Bottom and top of the drawer field, above the floor. */
  y0: number;
  y1: number;
}

const COL_W = 0.92;
const ROW_H = 0.5;
const GAP = 0.045;
const FRONT_D = 0.05;

export class ArchiveWall {
  readonly group = new THREE.Group();
  /** Room ambience 0..1 (see SceneManager.setAmbience). */
  readonly level = uniform(1);
  readonly cove: EmissiveHandle;
  private readonly coveBase: number;

  constructor(o: ArchiveOptions) {
    this.group.name = 'archive';
    const zFace = o.wallZ + 0.42; // carcass front plane
    const yTop = o.floorY + o.y1;
    const yBot = o.floorY + o.y0;
    const cols = Math.floor((o.x1 - o.x0) / COL_W);
    const rows = Math.floor((o.y1 - o.y0) / ROW_H);
    const bankW = cols * COL_W;
    const bankH = rows * ROW_H;

    // ── cove wash: brightest just under the cornice, scalloped under each luminaire, falling off towards the floor
    const p = positionWorld;
    const fromTop = float(yTop).sub(p.y).max(0);
    const scallop = sin(p.x.mul((2 * Math.PI) / (COL_W * 3))).mul(0.12).add(0.88);
    // The second bronze rail divides the bank in two, with a much dimmer wash underneath.
    const rail = p.y.sub(yBot + bankH / 2);
    const lower = exp(rail.min(0).mul(1.08)).mul(smoothstep(0.08, -0.07, rail));
    const wash = exp(fromTop.mul(-1 / 2.75)).mul(1.55).add(exp(fromTop.mul(-1 / 0.45)).mul(1.2))
      .add(lower.mul(0.76)).mul(scallop);
    const facing = max(normalWorld.z, float(0)).mul(0.85).add(0.15);
    const warm = color('#FFD6A0');

    // per-drawer identity from its cell (no instance attribute needed in the fragment stage)
    const cellId = vec2(floor(abs(p.x).sub(o.x0).div(COL_W)).mul(p.x.sign()), floor(p.y.sub(yBot).div(ROW_H)));
    const cellHash = hash(cellId.x.mul(37.0).add(cellId.y.mul(113.0)).add(7.0));

    // ── drawer fronts: blackened steel, each panel a touch different, fine vertical brushing
    const frontMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.62, roughness: 0.46 });
    {
      const brush = n2(vec2(p.x.mul(1.2), p.y.mul(60.0))).mul(0.05);
      const blotch = n1(vec2(p.x, p.y).mul(1.7)).mul(0.06);
      const albedo = color('#46433F').mul(cellHash.mul(0.38).add(0.81).add(brush).add(blotch));
      frontMat.colorNode = albedo;
      frontMat.roughnessNode = float(0.42).add(cellHash.mul(0.12)).add(brush);
      frontMat.emissiveNode = albedo.mul(warm.mul(wash).add(color('#ACC1D6').mul(0.24))).mul(facing).mul(this.level);
      frontMat.name = 'archive-front';
    }
    // ── label holders: small paper cards in brass frames; a few drawers are "open files", their label lit warm
    const labelMat = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.75 });
    {
      const lit = smoothstep(0.943, 0.995, cellHash);
      const lineY = fract(p.y.mul(1 / 0.016)); // faint typed lines on the card
      const ink = smoothstep(0.55, 0.5, abs(lineY.sub(0.5))).mul(0.12);
      const paper = color('#CFC5B2').mul(float(1).sub(ink));
      labelMat.colorNode = paper;
      labelMat.emissiveNode = paper
        .mul(warm)
        .mul(wash.mul(0.38).add(lit.mul(1.4)))
        .mul(this.level);
      labelMat.name = 'archive-label';
    }
    const pullMat = new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.32 });
    {
      const brass = color('#B2925E');
      pullMat.colorNode = brass;
      pullMat.emissiveNode = brass.mul(wash.add(0.11)).mul(this.level).mul(0.58);
      pullMat.name = 'archive-pull';
    }
    const carcassMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.4, roughness: 0.7 });
    {
      const albedo = color('#16140F');
      carcassMat.colorNode = albedo;
      carcassMat.emissiveNode = albedo.mul(wash).mul(warm).mul(this.level).mul(0.6);
      carcassMat.name = 'archive-carcass';
    }

    const frontGeo = new THREE.BoxGeometry(COL_W - GAP, ROW_H - GAP, FRONT_D);
    const labelGeo = new THREE.BoxGeometry(0.25, 0.085, 0.012);
    const pullGeo = new THREE.BoxGeometry(0.32, 0.048, 0.062);
    const total = cols * rows * 2;
    const fronts = new THREE.InstancedMesh(frontGeo, frontMat, total);
    const labels = new THREE.InstancedMesh(labelGeo, labelMat, total);
    const pulls = new THREE.InstancedMesh(pullGeo, pullMat, total);
    const m = new THREE.Matrix4();
    let i = 0;
    for (const sign of [-1, 1]) {
      const xStart = sign < 0 ? -o.x0 - bankW : o.x0;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const cx = xStart + (c + 0.5) * COL_W;
          const cy = yBot + (r + 0.5) * ROW_H;
          // drawers sit a hair proud of the carcass, a few pulled out a few millimetres (an archive in use)
          const out = hash01(c * 7.1 + r * 3.3 + sign) > 0.93 ? 0.035 : 0;
          const z = zFace + FRONT_D / 2 + 0.004 + out;
          m.makeTranslation(cx, cy, z);
          fronts.setMatrixAt(i, m);
          m.makeTranslation(cx, cy + 0.11, z + FRONT_D / 2 + 0.006);
          labels.setMatrixAt(i, m);
          m.makeTranslation(cx, cy - 0.09, z + FRONT_D / 2 + 0.031);
          pulls.setMatrixAt(i, m);
          i++;
        }
      }
      // carcass behind the fronts, cornice + cove luminaire on top, a plinth below
      const carcass = new THREE.Mesh(new THREE.BoxGeometry(bankW + 0.16, bankH + 0.16, 0.42), carcassMat);
      carcass.position.set(xStart + bankW / 2, yBot + bankH / 2, o.wallZ + 0.21);
      this.group.add(carcass);
    }
    for (const im of [fronts, labels, pulls]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = false;
      im.receiveShadow = false;
      this.group.add(im);
    }

    // cornice (dark bronze) and the cove strip that lights the drawers
    const corniceMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.8, roughness: 0.38 });
    corniceMat.colorNode = color('#5E4C33');
    corniceMat.name = 'archive-cornice';
    this.coveBase = 2.6;
    this.cove = emissiveMaterial('#FFE2B8', this.coveBase);
    for (const sign of [-1, 1]) {
      const xStart = sign < 0 ? -o.x0 - bankW : o.x0;
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(bankW + 0.5, 0.34, 0.95), corniceMat);
      cornice.position.set(xStart + bankW / 2, yTop + 0.25, o.wallZ + 0.47);
      this.group.add(cornice);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(bankW + 0.2, 0.035, 0.08), this.cove.material);
      strip.position.set(xStart + bankW / 2, yTop + 0.065, o.wallZ + 0.86);
      this.group.add(strip);
    }
  }

  get coveIntensity(): number {
    return this.coveBase;
  }
}

/** Pillar uplight wash (the four floor canisters), painted into the pillars' own concrete as light. */
export function applyUplightWash(
  m: THREE.MeshStandardNodeMaterial,
  pillarX: readonly number[],
  floorY: number,
  level: THREE.UniformNode<'float', number>,
): void {
  const p = positionWorld;
  let dx = abs(p.x.sub(pillarX[0]!));
  for (const x of pillarX.slice(1)) dx = min(dx, abs(p.x.sub(x)));
  const h = p.y.sub(floorY + 0.15).max(0);
  const width = h.mul(0.3).add(0.18);
  const across = exp(dx.div(width).pow2().mul(-1.6));
  const rise = smoothstep(0.05, 0.9, h);
  const fall = float(1).div(h.div(3.4).pow(2).add(1));
  const facing = max(normalWorld.z, float(0)).add(abs(normalWorld.x).mul(0.18));
  const albedo = (m.colorNode ?? color('#5C5A55')) as THREE.Node<'vec3'>;
  const light = across.mul(rise).mul(fall).mul(facing).mul(4.2);
  m.emissiveNode = albedo.mul(color('#FFD8A6').mul(light).add(color('#9FBDDD').mul(0.25))).mul(level);
}

function hash01(x: number): number {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

