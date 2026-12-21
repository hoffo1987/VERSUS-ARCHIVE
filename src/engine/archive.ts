import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, color, exp, float, floor, hash, length, max, min, mix, normalWorld,
  positionGeometry, positionWorld, texture, smoothstep, sin, uniform, vec2,
} from 'three/tsl';
import { FONT_MONO, inkTexture } from './textures';
import { aaLine, detailFade, emissiveMaterial, pixelFootprint, proceduralBump, TABLE_LIGHT, type EmissiveHandle } from './materials';
import { tableTextures } from './tableTextures';
import { crisp } from './detail';
import { ArchiveCase, DRAWER_TRAVEL } from './archiveCase';
import { boundDraw, instanceBoxes } from './drawBounds';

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
const GAP = 0.033;
const FRONT_D = 0.2; // at the largest extension the sides still engage the carcass
const FRONT_LIP = 0.054;
const CASE_W = COL_W - GAP, CASE_H = ROW_H - GAP;
const CARD_W = 0.414, CARD_H = 0.134;
const CARD_Y = 0.093, PULL_Y = -0.084;
const PULL_X = 0.202;

/**
 * The archive addresses run outwards from the lock, top to bottom. A drawer can leave its seat
 * without changing its number. The small printed cards share one mipmapped sheet on both walls.
 */
function indexCards(cols: number, rows: number): THREE.DataTexture {
  const page = document.createElement('canvas');
  const w = 160, h = 52;
  page.width = cols * w;
  page.height = rows * 2 * h;
  const c = page.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, page.width, page.height);
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = '600 27px ' + FONT_MONO;
  const two = (n: number) => String(n).padStart(2, '0');
  for (let col = 0; col < cols; col++) {
    for (let r = 0; r < 2 * rows; r++) {
      const x = col * w, y = r * h;
      c.fillStyle = '#181818';
      c.fillText((r < rows ? 'A' : 'B') + two(col + 1) + '·' + two((r % rows) + 1), x + 48, y + 23, w - 65);
      c.fillStyle = '#777777';
      c.fillRect(x + 7, y + 40, w - 14, 1.65);
      c.save();
      c.translate(x + 23, y + 14);
      c.transform(1, 0, -0.335, 1, 0, 0);
      c.fillStyle = '#353535';
      for (const mark of [0, 8]) c.fillRect(mark, 0, 3.45, 17);
      c.restore();
    }
  }
  return inkTexture(c, 'archive:addresses');
}

/** Column markers on the overhanging rail. The numbers increase away from the lock on
 * either side, with a second witness at every fourth column to mark the edge of a bay. */
function headings(cols: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  const cell = 144, h = 52;
  c.width = cols * cell;
  c.height = 2 * h;
  const pen = c.getContext('2d')!;
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, c.width, c.height);
  pen.font = 'bold 24px ' + FONT_MONO;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (let bank = 0; bank < 2; bank++) {
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * cell, y = (bank + 0.5) * h;
      const address = bank ? i + 1 : cols - i;
      pen.fillStyle = '#fefefe';
      pen.fillText((bank ? 'B' : 'A') + String(address).padStart(2, '0'), x, y + 1);
      pen.fillStyle = '#606060';
      for (const sign of [-1, 1]) pen.fillRect(x + sign * 36, y, sign * 21, 1.89);
      if (i % 4 === 0) {
        pen.fillStyle = '#cccccc';
        pen.fillRect(x - cell / 2 + 2, y - 10, 4, 20);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.name = 'archive:bay-index';
  t.anisotropy = 8;
  return t;
}

/** A folded front with a mitred bevel. No rear panel hidden in the cabinet. This is
 * the same pressing for the drawer and its ticket frame, at two different scales. */
function pressing(w: number, h: number, d: number, edge: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const point = (corner: number, step: number) => {
    const inset = step === 2 ? edge : 0;
    return [
      (corner === 0 || corner === 3 ? -1 : 1) * (w / 2 - inset),
      (corner < 2 ? -1 : 1) * (h / 2 - inset),
      step ? d / 2 - (step === 1 ? edge * 0.85 : 0) : -d / 2,
    ];
  };
  const quad = (...points: number[][]) => {
    const i = pos.length / 3;
    for (const p of points) pos.push(...p);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (let l = 0; l < 2; l++) for (let a = 0; a < 4; a++) {
    const b = (a + 1) % 4;
    quad(point(a, l), point(b, l), point(b, l + 1), point(a, l + 1));
  }
  quad(point(0, 2), point(1, 2), point(2, 2), point(3, 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** One bent length of brass. A half ellipse in plan, with the underside open between
 * the feet. Analytic normals keep the reflected line unbroken across the bends. */
function bentPull(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const a = i * Math.PI / steps;
    const c = -Math.cos(a), s = Math.sin(a);
    const x = c * (PULL_X - 0.031), z = s * 0.112 - 0.001;
    const k = Math.hypot(c * 0.108, s * (PULL_X - 0.031));
    const nx = c * 0.108 / k, nz = s * (PULL_X - 0.031) / k;
    const h = 0.014 + Math.pow(c, 4) * 0.017;
    // Slender front arris and a domed upper leaf. Duplicate the four corners for
    // independent normals on the top, edge and underside of the stamping.
    for (const [q, y, side, up] of [
      [1, -1, 1, -0.18], [1, 1, 1, 0.24], [1, 1, 0.52, 0.85], [-1, 1, -0.45, 0.89],
      [-1, 1, -1, 0.12], [-1, -1, -1, -0.18], [-1, -1, -0.47, -0.88], [1, -1, 0.75, -0.66],
    ] as const) {
      pos.push(x + q * nx * 0.023, y * h + s * (0.023 - 0.007 * q), z + q * nz * 0.023);
      nor.push(nx * side, up, nz * side + up * 0.13);
    }
    if (i) for (let j = 0; j < 8; j += 2) {
      const t = (i - 1) * 8 + j;
      idx.push(t, t + 8, t + 9, t, t + 9, t + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class ArchiveWall {
  readonly group = new THREE.Group();
  /** Room ambience 0..1 (see SceneManager.setAmbience). */
  readonly level = uniform(1);
  readonly cove: EmissiveHandle;
  readonly specimen?: ArchiveCase;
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
    const warm = color('#FFDCB2');

    // per-drawer identity from its cell (no instance attribute needed in the fragment stage)
    const cellId = vec2(floor(abs(p.x).sub(o.x0).div(COL_W)).mul(p.x.sign()), floor(p.y.sub(yBot).div(ROW_H)));
    const cellHash = hash(cellId.x.mul(37.0).add(cellId.y.mul(113.0)).add(7.0));
    // The amber work light follows a drawer out of the cabinet. A much fainter
    // ripple travels down both wings as the lock picks up pressure.
    const reveal = smoothstep(zFace + 0.38, zFace + 0.89, p.z);
    const ripple = exp(abs(p.x).sub(TABLE_LIGHT.lock.mul(23).add(3)).mul(0.34).pow2().negate())
      .mul(TABLE_LIGHT.lock).mul(0.67);
    const lit = smoothstep(0.908, 0.989, cellHash).add(ripple).add(reveal.mul(1.45));
    const eye = cameraPosition.sub(p).normalize();
    const cool = color('#BBD8F9');
    const fp = pixelFootprint();
    const near = detailFade(fp, 12);
    const x = abs(positionGeometry.x), y = positionGeometry.y;
    const textured = vec2(p.x.mul(0.83), p.y.mul(1.34)).add(cellHash);
    const grain = crisp(texture(tableTextures().tempered, textured)).r.sub(0.382);
    const plume = exp(eye.x.mul(3.21).sub(cellHash.mul(1.22)).add(0.83).pow2().negate());
    const light = warm.mul(wash.add(0.29)).add(cool.mul(0.25));
    // A flush rivet with a brass lip and the highlight of the domed head. Use the same
    // turned part on the pull mounting plates and the ears of the ticket holder.
    const stud = (px: THREE.Node<'float'>, py: THREE.Node<'float'>) => {
      const q = vec2(px, py);
      const r = length(q);
      const head = smoothstep(0.014, 0.011, r).mul(near);
      const lip = aaLine(abs(r.sub(0.01)), 0.0038);
      const sparkle = smoothstep(0.008, 0, length(q.sub(vec2(0.001, 0.005))));
      const ink = float(0.05).add(sparkle.mul(2.27)).add(lip.mul(0.685));
      return { head, ink };
    };

    // Blackened steel with a rolled edge. The light above casts the shadow of the paper
    // frame and the curved bridge on the steel, even when the screen-space pass is off.
    const frontMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.72, roughness: 0.46 });
    {
      const top = smoothstep(0.47, 0.91, normalWorld.z);
      const border = min(float(CASE_W / 2).sub(x), float(CASE_H / 2).sub(abs(y)));
      const rim = aaLine(abs(border.sub(0.013)), 0.008);
      const line = aaLine(abs(border.sub(0.025)), 0.0037);
      const bevel = smoothstep(0.036, 0.007, border).mul(facing);
      const lower = y.sub(PULL_Y);
      const bridge = vec2(x.div(0.199), lower.add(0.038).div(0.064));
      const shadow = exp(bridge.dot(bridge).mul(-1.31)).mul(0.86);
      const pocket = smoothstep(0.223, 0.154, x).mul(smoothstep(0.105, 0.047, abs(lower.add(0.023))));
      const frame = smoothstep(CARD_W / 2 + 0.038, CARD_W / 2 - 0.005, x)
        .mul(smoothstep(CARD_H / 2 + 0.028, CARD_H / 2 - 0.007, abs(y.sub(CARD_Y - 0.018))));
      const lobe = smoothstep(-0.08, 0.245, y).mul(lit).add(exp(y.add(0.217).div(0.045).pow2().negate()).mul(0.128));
      const pool = exp(positionGeometry.x.mul(4.81).pow2().negate()).mul(lobe);
      const base = smoothstep(0.068, 0.03, abs(x.sub(PULL_X))).mul(smoothstep(0.08, 0.023, abs(lower.add(0.019))));
      const shade = float(1).sub(frame.mul(0.91)).sub(shadow).sub(pocket.mul(0.082)).sub(base.mul(0.78)).max(0.055);
      const open = shade.mul(top.mul(0.76).add(0.24));
      const patina = grain.mul(4.16).add(cellHash.mul(0.47)).add(0.81).clamp(0.28, 1.68);
      const bed = color('#585658').mul(patina).mul(open).mul(float(1).sub(line.mul(0.23)));
      const cap = normalWorld.y.max(0).mul(1.07).add(abs(normalWorld.x).mul(0.66)).add(0.125);
      const spec = exp(positionGeometry.x.mul(2.94).sub(eye.x.mul(3.21)).sub(cellHash).add(0.61).pow2().negate());
      const glint = spec.add(smoothstep(0.04, 0.235, y).mul(0.36)).add(pool.mul(0.58)).add(0.112);
      const edge = bevel.mul(cap).mul(0.43).add(rim.mul(0.69)).mul(glint).mul(near.mul(0.64).add(0.36));
      const sky = smoothstep(-0.15, 0.21, y).mul(0.65).add(0.35);
      const catchLight = light.add(cool.mul(plume.mul(0.26))).mul(sky).add(color('#FFC180').mul(pool.mul(3.14)));
      const brushed = bed.mul(catchLight).mul(edge.mul(1.57).add(0.98));
      const foot = max(x.sub(PULL_X).abs().sub(0.043), abs(lower).sub(0.034));
      const mounts = smoothstep(0.004, -0.003, foot).mul(near);
      const screw = stud(x.sub(PULL_X + 0.01), lower);
      const mountEdge = aaLine(abs(foot.add(0.004)), 0.006);
      const brass = color('#AE8C65').mul(mix(float(0.46).add(mountEdge.mul(0.63)).add(grain.mul(2.53)), screw.ink, screw.head));
      const hardware = brass.mul(light.mul(0.63).add(warm.mul(0.14)));
      frontMat.colorNode = mix(bed, brass, mounts);
      frontMat.aoNode = mix(open, float(0.86), mounts);
      frontMat.roughnessNode = float(0.5).add(cellHash.mul(0.092)).sub(grain.mul(1.55)).sub(edge.mul(0.126)).clamp(0.31, 0.7);
      frontMat.normalNode = proceduralBump(grain.mul(0.0014).add(mounts.mul(0.004)).add(screw.head.mul(0.002)).sub(line.mul(0.001)));
      frontMat.emissiveNode = mix(brushed, hardware, mounts).mul(this.level);
      frontMat.name = 'archive-front';
    }
    // A brass ticket holder with two fastening ears and a card behind its lip. Only the
    // face takes ink. The return is solid brass, even on a drawer that projects outwards.
    const labelMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.2, roughness: 0.54 });
    {
      const face = smoothstep(0.81, 0.99, normalWorld.z);
      const bound = max(x.sub(0.171), abs(y).sub(0.048));
      const paper = smoothstep(0.0016, -0.0018, bound).mul(face);
      const window = positionGeometry.xy.div(vec2(0.347, 0.1)).add(0.5).clamp(0.009, 0.991);
      const id = vec2(abs(cellId.x), cellId.y.add(smoothstep(1, -1, p.x).mul(rows)));
      const address = crisp(texture(indexCards(cols, rows), id.add(window).div(vec2(cols, rows * 2)))).r;
      const undercut = smoothstep(0.002, -0.019, bound).mul(0.44).add(0.56);
      const lightPaper = cellHash.mul(0.18).add(grain.mul(0.98)).add(0.86).mul(undercut);
      const stock = color('#EADCC9').mul(address.mul(0.968).add(0.032)).mul(lightPaper);
      const bead = aaLine(abs(bound.sub(0.004)), 0.006).add(aaLine(abs(y.sub(0.059)), 0.007));
      const pin = stud(x.sub(0.187), y);
      const sheen = float(0.42).add(bead.mul(0.7)).add(plume.mul(0.36)).add(grain.mul(1.67)).add(normalWorld.y.max(0));
      const plate = color('#AD8F68').mul(mix(sheen, pin.ink, pin.head));
      const sleeve = mix(plate, stock, paper);
      labelMat.colorNode = sleeve;
      labelMat.metalnessNode = float(0.86).sub(paper.mul(0.82));
      labelMat.roughnessNode = float(0.32).add(paper.mul(0.38)).sub(grain.mul(1.1));
      labelMat.normalNode = proceduralBump(pin.head.mul(0.003).sub(paper.mul(0.0035)).add(grain.mul(0.0007)));
      const source = wash.mul(0.378).add(lit.mul(0.71)).add(0.189);
      labelMat.emissiveNode = sleeve.mul(mix(color('#F8F3ED'), warm, lit)).mul(source).mul(this.level).mul(facing);
      labelMat.name = 'archive-label';
    }
    const pullMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.91, roughness: 0.29 });
    {
      const l = normalWorld.x.mul(0.89).sub(eye.x.mul(0.64)).add(0.24);
      const streak = exp(l.pow2().mul(-8)).mul(0.72).add(exp(l.pow2().mul(-80)).mul(1.33));
      const lip = aaLine(abs(y.sub(0.029)), 0.005);
      const sky = normalWorld.y.mul(0.91).add(0.76).max(0.12);
      const shine = sky.add(lip.mul(0.84)).mul(streak.add(0.49));
      const contact = smoothstep(-0.018, 0.066, positionGeometry.z).mul(0.74).add(0.25);
      const brass = color('#B18A5F').mul(cellHash.mul(0.25).add(0.74).add(grain.mul(4.14)));
      const amber = warm.mul(wash.mul(0.68).add(lit.mul(0.61)).add(0.48));
      pullMat.colorNode = brass.mul(contact);
      pullMat.roughnessNode = float(0.37).sub(grain.mul(1.15)).sub(lip.mul(0.15));
      pullMat.emissiveNode = brass.mul(shine).mul(amber).mul(contact).mul(this.level);
      pullMat.name = 'archive-pull';
    }
    const carcassMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.4, roughness: 0.7 });
    {
      const albedo = color('#191B20');
      carcassMat.colorNode = albedo;
      carcassMat.emissiveNode = albedo.mul(wash).mul(warm).mul(this.level).mul(0.6);
      carcassMat.name = 'archive-carcass';
    }

    const frontGeo = pressing(CASE_W, CASE_H, FRONT_D, 0.011);
    const labelGeo = pressing(CARD_W, CARD_H, 0.026, 0.0055);
    const pullGeo = bentPull();
    const total = cols * rows * 2;
    const fronts = new THREE.InstancedMesh(frontGeo, frontMat, total);
    const labels = new THREE.InstancedMesh(labelGeo, labelMat, total);
    const pulls = new THREE.InstancedMesh(pullGeo, pullMat, total);
    const m = new THREE.Matrix4();
    let specimen = -1;
    let i = 0;
    for (const sign of [-1, 1]) {
      const xStart = sign < 0 ? -o.x0 - bankW : o.x0;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const cx = xStart + (c + 0.5) * COL_W;
          const cy = yBot + (r + 0.5) * ROW_H;
          if (sign > 0 && c === 1 && r === rows - 10) specimen = i;
          // drawers sit a hair proud of the carcass, a few pulled out a few millimetres (an archive in use)
          const open = hash01(c * 7.1 + r * 3.3 + sign);
          const out = open > 0.99 ? 0.14 : open > 0.88 ? 0.035 : 0;
          const z = zFace + FRONT_LIP - FRONT_D / 2 + out;
          m.makeTranslation(cx, cy, z);
          fronts.setMatrixAt(i, m);
          m.makeTranslation(cx, cy + CARD_Y, z + FRONT_D / 2 + 0.012);
          labels.setMatrixAt(i, m);
          m.makeTranslation(cx, cy + PULL_Y, z + FRONT_D / 2);
          pulls.setMatrixAt(i, m);
          i++;
        }
      }
      // carcass behind the fronts, cornice + cove luminaire on top, a plinth below
      const carcass = new THREE.Mesh(new THREE.BoxGeometry(bankW + 0.16, bankH + 0.16, 0.42), carcassMat);
      carcass.position.set(xStart + bankW / 2, yBot + bankH / 2, o.wallZ + 0.21);
      this.group.add(carcass);
    }
    const drawers = [fronts, labels, pulls];
    for (const im of drawers) {
      im.name = im.material.name;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = false;
      im.receiveShadow = false;
      this.group.add(im);
    }
    if (specimen >= 0) {
      this.specimen = new ArchiveCase(drawers, specimen, zFace, FRONT_D / 2, this.level);
      this.group.add(this.specimen.mesh);
    }

    // cornice (dark bronze) and the cove strip that lights the drawers
    const corniceMat = new THREE.MeshStandardNodeMaterial({ metalness: 0.8, roughness: 0.38 });
    const u = positionGeometry.x.div(bankW).add(0.5).clamp(0, 1);
    const bank = smoothstep(0.1, -0.1, p.x);
    const v = positionGeometry.y.div(0.34).add(0.5).add(bank).mul(0.5);
    const print = crisp(texture(headings(cols), vec2(u, v))).r.mul(smoothstep(0.8, 1, normalWorld.z));
    const groove = aaLine(abs(abs(positionGeometry.y).sub(0.136)), 0.017);
    const plate = color('#43352B').mul(grain.mul(3.21).add(0.91)).mul(float(1).sub(groove.mul(0.81)));
    const ink = mix(plate, color('#D0AD73'), print);
    corniceMat.colorNode = ink;
    corniceMat.emissiveNode = ink.mul(warm).mul(this.level).mul(0.81);
    corniceMat.name = 'archive-cornice';
    this.coveBase = 2.02;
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

    // Test a few columns at a time. The empty gap in front of the vault door
    // must not keep both banks in the render list. Only B02·10 moves.
    const block = 4 * rows;
    for (const part of this.group.children) {
      if (part instanceof THREE.InstancedMesh) {
        const boxes = instanceBoxes(part, block);
        if (specimen >= 0) boxes[Math.floor(specimen / block)]!.max.z += DRAWER_TRAVEL;
        boundDraw(part, boxes);
      } else if (part instanceof THREE.Mesh) {
        boundDraw(part);
      }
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
  const light = across.mul(rise).mul(fall).mul(facing).mul(6.18);
  const side = normalWorld.x.abs().mul(0.38).add(0.29);
  const cornice = exp(p.y.sub(17.66).abs().mul(-0.41)).mul(normalWorld.y.abs().oneMinus()).mul(1.14);
  m.emissiveNode = albedo.mul(color('#FFCF98').mul(light.add(cornice)).add(color('#9FBDDD').mul(side))).mul(level);
}

function hash01(x: number): number {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

