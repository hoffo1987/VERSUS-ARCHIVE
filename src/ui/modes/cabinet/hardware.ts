import * as T from 'three/webgpu';
import { type Workshop, ball, box, cut, disc, drum, group, hoop, lozenge, pi, repeat, rim } from './Workshop';

/** Repeated findings on the models, in the same proportions as the vault furniture. */
export function rivet(k: Workshop, p: T.Object3D, x: number, y: number, z: number, radius = .034) {
  disc(p, k.bronze, radius * 1.35, .012, x, y, z, 14);
  ball(p, k.bright, radius, x, y, z + .01, 1, .48);
}

/** A second, smaller seat projects from the plinth during single-card deals.
 * The raised bearing leaves the team label clear of its reflective lip. */
export function sideTray(k: Workshop) {
  const arm = k.pivot(k.root, -1.57, -.942, .214);
  box(arm, k.black, 1.15, .12, .56, .53, -.379);
  box(arm, k.gold, 1.13, .04, .57, .53, -.356);
  drum(arm, k.iron, .277, .19, 0, -.244, 0, .318, 36);
  drum(arm, k.gold, .322, .036, 0, -.309, 0, .322, 36);
  rim(arm, k.bronze, .293, .021, -.224);
  drum(arm, k.bronze, .641, .165, 0, -.093, 0, .54, 72);
  drum(arm, k.iron, .651, .067, 0, -.051, 0, .65, 72);
  drum(arm, k.lacquer, .609, .032, 0, -.018, 0, .633, 72);
  rim(arm, k.bright, .635, .013, -.01);
  rim(arm, k.bronze, .547, .009, -.002);
  rim(arm, k.gold, .648, .012, -.075);
  arm.visible = false;
  return arm;
}

export function keyhole(k: Workshop, p: T.Object3D, r: number, x: number, y: number, z: number) {
  const key = group(p, x, y, z);
  key.scale.setScalar(r);
  disc(key, k.bronze, 1.05, .14);
  disc(key, k.gold, .98, .15, 0, 0, .03);
  hoop(key, k.bright, .89, .05, 0, 0, .108);
  disc(key, k.black, .29, .03, 0, .24, .122);
  cut(key, k.black, [[-.12, .14], [-.26, -.59], [.26, -.59], [.12, .14]], .02, 0, 0, .12);
  return key;
}

export function coin(k: Workshop, p: T.Object3D, r: number, x: number, y: number, z: number, elaborate = true) {
  const token = group(p, x, y, z);
  token.scale.setScalar(r);
  disc(token, k.gold, 1, .21, 0, 0, 0, 32);
  hoop(token, k.bright, .91, .06, 0, 0, .098);
  hoop(token, k.bronze, .94, .04, 0, 0, -.078);
  if (elaborate) {
    for (const s of [-1, 1]) {
      const relief = group(token);
      relief.rotation.y = s === 1 ? 0 : pi;
      disc(relief, k.bronze, .76, .018, 0, 0, .11, 32);
      lozenge(relief, k.gold, .46, .59, 0, 0, .14, .026);
      lozenge(relief, k.bright, .22, .33, 0, 0, .17);
    }
    repeat(24, a => box(token, k.bright, .079, .04, .16, -Math.sin(a), Math.cos(a), 0, 0).rotation.z = a);
  }
  return token;
}

export function pile(k: Workshop, p: T.Object3D, x: number, y: number, z: number, n: number, r = .235) {
  if (p === k.root) k.foot(p, r * 3.25, r * 3.25, x, z);
  for (let i = 0; i < n; i++) {
    const u = x + .023 * Math.sin(i * 12.3), v = y + (i + .5) * r * .258, w = z + .022 * Math.sin(i * 8);
    if (i === n - 1) {
      const t = coin(k, p, r, u, v, w);
      t.rotation.x = -pi / 2;
      t.rotateZ(i * .42);
    } else {
      drum(p, k.gold, r, r * .18, u, v, w, r, 26);
      drum(p, k.bright, r, r * .078, u, v + r * .129, w, r * .94, 26);
    }
  }
}

/** Vault back. The two slashes are actually set in relief in the central seal. */
export function archiveCard(k: Workshop, p: T.Object3D, h = 1, x = 0, y = 0, z = 0) {
  const card = group(p, x, y, z);
  card.scale.setScalar(h);
  box(card, k.gold, .69, 1, .058, 0, 0, 0, .028);
  box(card, k.lacquer, .649, .956, .062);
  box(card, k.bright, .585, .898, .064);
  box(card, k.tone, .57, .88, .066);
  for (const s of [-1, 1]) {
    const stamp = group(card);
    stamp.rotation.y = s === 1 ? 0 : pi;
    for (const i of [-1, 1]) for (const j of [-1, 1]) lozenge(stamp, k.bright, .034, .052, i * .231, j * .36, .039, .004);
    lozenge(stamp, k.gold, .259, .387, 0, 0, .036, .004);
    lozenge(stamp, k.lacquer, .236, .361, 0, 0, .039, .005);
    hoop(stamp, k.bright, .165, .009, 0, 0, .051);
    for (const i of [-1, 1]) box(stamp, k.bright, .044, .204, .014, i * .044, 0, .058, .004).rotation.z = -.34;
  }
  return card;
}

export function tiers(k: Workshop, p: T.Object3D, r: number, baseY: number) {
  k.foot(p, r * 2.83, r * 2.83);
  drum(p, k.bronze, r, .085, 0, baseY + .04, 0, r * .955);
  drum(p, k.black, r * .944, .105, 0, baseY + .125);
  rim(p, k.gold, r * .948, .02, baseY + .09);
  rim(p, k.bright, r * .94, .014, baseY + .17);
  drum(p, k.lacquer, r * .95, .042, 0, baseY + .2, 0, r * .88);
}
