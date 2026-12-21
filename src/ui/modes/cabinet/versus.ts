import * as T from 'three/webgpu';
import { type Workshop, ball, box, cut, disc, drum, ease, group, hoop, lathe, lozenge, pi, pipe, repeat, rim, rod, sides, tau, wave } from './Workshop';
import { archiveCard, coin, pile, rivet, tiers } from './hardware';

/** An actual rear hinge. The numbered case stays on the turntable while its catch and cards rise. */
export function mystery(k: Workshop) {
  const b = k.root;
  k.foot(b, 3.19, 2.19);
  for (const s of sides) for (const t of sides) {
    k.foot(b, .618, .528, s * .88, t * .51);
    box(b, k.bronze, .29, .135, .27, s * .88, -1.147, t * .51, .035);
    box(b, k.bright, .31, .043, .29, s * .88, -1.105, t * .51);
  }
  box(b, k.lacquer, 2.18, .72, 1.35, 0, -.725, 0, .068);
  box(b, k.tone, 2.205, .563, 1.37, 0, -.737, 0, .048);
  for (const [y, h] of [[-1.026, .108], [-.385, .106]] as const) {
    box(b, k.gold, 2.25, h, 1.42, 0, y, 0, .026);
    box(b, k.bright, 2.255, .02, 1.432, 0, y + .024, 0, .008);
  }
  for (const s of sides) {
    for (const t of sides) {
      box(b, k.bronze, .24, .64, .24, s * .992, -.722, t * .602);
      box(b, k.gold, .17, .644, 1.465, s * .885, -.72);
      box(b, k.bright, .032, .637, 1.47, s * .93, -.72);
      for (const y of [-.937, -.747, -.514]) rivet(k, b, s * .879, y, t * .735);
      box(b, k.iron, .122, .48, 1.428, s * .653, -.71);
      rivet(k, b, s * .653, -.878, t * .713, .026);
      rivet(k, b, s * .653, -.54, t * .713, .026);
    }
    const handle = group(b, s * 1.117, -.684, 0);
    handle.rotation.y = s * 1.571;
    hoop(handle, k.gold, .214, .043, 0, -.065, .038);
    box(handle, k.bronze, .27, .15, .13, 0, .115, .04);
    rivet(k, handle, 0, .115, .107, .041);
    lozenge(b, k.bright, .099, .173, s * .445, -.715, .698);
    lozenge(b, k.lacquer, .051, .098, s * .445, -.715, .719);
  }
  box(b, k.black, 2.1, .035, 1.27, 0, -.327);
  box(b, k.lamp, 1.91, .039, 1.11, 0, -.322);
  const lid = k.pivot(b, 0, -.336, -.687);
  for (const s of sides) {
    rod(b, k.bronze, .059, [s * .546, -.347, -.696], [s * .868, -.347, -.696]);
    rod(lid, k.gold, .066, [s * .628, 0, 0], [s * .758, 0, 0]);
    box(lid, k.gold, .129, .228, .045, s * .692, .112, -.018, .012);
    box(b, k.bronze, .22, .262, .064, s * .698, -.484, -.681, .019);
  }
  box(lid, k.lacquer, 2.204, .244, 1.396, 0, .125, .687, .048);
  box(lid, k.gold, 2.252, .068, 1.436, 0, .06, .687);
  box(lid, k.bright, 2.218, .026, 1.4, 0, .205, .687);
  box(lid, k.tone, 2.104, .187, 1.292, 0, .269, .687, .092);
  box(lid, k.bronze, 2.017, .024, 1.245, 0, .004, .687);
  box(lid, k.tone, 1.965, .032, 1.183, 0, .004, .687);
  for (const s of sides) {
    box(lid, k.gold, .173, .34, 1.427, s * .884, .195, .687, .048);
    box(lid, k.bright, .031, .377, 1.432, s * .926, .195, .687);
    for (const t of sides) rivet(k, lid, s * .884, .128, .687 + t * .715);
    box(lid, k.bright, .025, .039, 1.119, s * .905, .002, .687);
  }
  disc(b, k.bronze, .356, .16, 0, -.647, .7);
  disc(b, k.bright, .311, .176, 0, -.647, .71);
  disc(b, k.lacquer, .269, .181, 0, -.647, .72);
  hoop(b, k.bright, .247, .012, 0, -.647, .815);
  k.type(b, '?', .276, .545, 0, -.653, .824);
  k.glint(b, -.213, -.422, .832, .613, 2.38);
  const clasp = group(b, 0, -.732, -.701);
  clasp.rotation.y = pi;
  box(clasp, k.gold, .878, .372, .058);
  box(clasp, k.lacquer, .822, .327, .072);
  k.type(clasp, 'VA 01', .617, .219, 0, 0, .043);
  const lift = k.pivot();
  for (const s of sides) {
    const card = archiveCard(k, lift, 1.21, .46 * s, .151, -.11);
    card.rotation.set(-.05, s * -.17, -s * .43);
  }
  const front = k.pivot(lift, 0, .394, .153);
  archiveCard(k, front, 1.388).rotation.z = .095;
  k.glint(front, .397, .711, .125, .79, 1.08);
  const glow = k.wash(lift, k.light, 2.3, 0, -.27, .52, 1.38);
  glow.scale.y = .39;
  const flash = k.wash(lift, k.light, 1.97, 0, .287, -.257, .87);
  flash.scale.x = 1.38;
  k.animate((t, move, arrival, action) => {
    const shut = ease(action / .194) - ease((action - .262) / .239);
    const open = (1 - shut) * (1 - Math.pow(1 - Math.min(1, arrival * 1.32), 3));
    lid.rotation.x = -open * (1.093 + .055 * wave(t * 1.35) + .14 * move);
    lift.position.y = -.619 + (.674 + .099 * wave(t * 1.65) + .17 * move) * open;
    lift.scale.setScalar(.015 + .985 * open);
    front.rotation.y = .095 * Math.sin(t * 1.562) + .19 * move;
    glow.material.opacity = .74 + .35 * wave(t * 2.7) + .52 * move;
  });
}

/** With every tick the card gains weight. Counter-rotate the suspension on each end
 * of the beam so both pans stay horizontal while travelling on their true arc. */
export function scales(k: Workshop) {
  const b = k.root;
  tiers(k, b, .644, -1.215);
  lathe(b, k.gold, [[.359, -1], [.323, -.928], [.244, -.91], [.226, -.837], [.121, -.738], [.084, .618], [.165, .643], [.14, .718]]);
  for (const y of [-.745, -.68, .383, .548, .657]) {
    rim(b, k.bronze, y < 0 ? .132 : .104, .027, y);
    rim(b, k.bright, y < 0 ? .132 : .104, .014, y + .026);
  }
  drum(b, k.lacquer, .112, .944, 0, -.139, 0, .089);
  const beam = k.pivot(b, 0, .667);
  let weight = 0, last = 0;
  k.animate((t, move, arrival, action) => {
    const pull = ease(action / .32) - ease((action - .62) / .38);
    // The card pan physically sinks as an unsold lot gains value.
    const target = (k.result ?? 0) / 12;
    weight = t > last ? T.MathUtils.damp(weight, target, 8, t - last) : target;
    last = t;
    const idle = k.result === null ? -.094 + .198 * Math.sin(t * 1.72) + .193 * move :
      -.182 + .355 * weight + .047 * Math.sin(t * 1.72) + .068 * move;
    beam.rotation.z = idle * (1 - pull) + .286 * pull * Math.sin((action - .17) * tau * 2.18) + .22 * (1 - arrival);
  });
  const bearing = group(b, 0, .666, .189);
  disc(bearing, k.gold, .195, .093);
  disc(bearing, k.lacquer, .155, .118);
  lozenge(bearing, k.bright, .049, .107, 0, 0, .081);
  k.glint(bearing, .135, .117, .081, .376, .84);
  ball(b, k.gold, .111, 0, .966, 0);
  cut(b, k.gold, [[0, 1.43], [-.103, 1.193], [0, 1.056], [.103, 1.193]], .078);
  lozenge(b, k.jewel, .069, .132, 0, 1.22, .058);
  for (const s of sides) {
    const length = 1.061 * s;
    const hanger = k.pivot(beam, length, .012);
    const arm = group(beam);
    arm.rotation.y = s === 1 ? 0 : pi;
    cut(arm, k.gold, [[.022, -.079], [.055, .128], [.63, .036], [.812, .032], [1.028, .137], [1.134, .065], [1.126, -.017], [.819, -.073]], .094);
    pipe(arm, k.bright, .021, [[.113, .116, .016], [.356, .291, .016], [.664, .178, .016], [.99, .117, .016]]);
    ball(arm, k.gold, .09, 1.055, .058);
    hoop(hanger, k.bright, .079, .014, 0, -.061, .012);
    // Fine, alternating links and split suspension.
    repeat(3, (a) => {
      const x = Math.sin(a) * .443, z = Math.cos(a) * .443;
      rod(hanger, k.bright, .012, [0, -.121, 0], [x, -1.18, z]);
      for (let i = 1; i < 12; i++) {
        const w = i / 12;
        ball(hanger, k.gold, .019, x * w, -.121 - 1.059 * w, z * w, 1.48);
      }
    }, pi);
    lathe(hanger, k.gold, [[.02, -1.339], [.217, -1.307], [.414, -1.234], [.473, -1.157], [.486, -1.14], [.486, -1.114], [.447, -1.121], [.341, -1.187], [0, -1.188]]);
    rim(hanger, k.bright, .473, .015, -1.136);
    if (s === 1) {
      pile(k, hanger, -.172, -1.182, 0, 8, .183);
      pile(k, hanger, .175, -1.189, .023, 12, .176);
      coin(k, hanger, .175, .064, -.899, .214).rotation.y = -.31;
      k.glint(hanger, .224, -.647, .198, .628, 2.272);
    } else {
      const tile = archiveCard(k, hanger, .873, 0, -.732, .041);
      tile.rotation.set(-.05, .184, .128);
    }
    k.animate(() => { hanger.rotation.z = -beam.rotation.z; });
  }
  pile(k, b, -.665, -1.214, .595, 4);
  pile(k, b, .441, -1.214, .699, 3);
  k.foot(b, .802, .626, .661, .853);
  coin(k, b, .228, .662, -1.087, .853).rotation.x = -1.24;
}

/** A rose enamel atomiser emerging from a silk-lined parcel. */
export function venom(k: Workshop) {
  const b = k.root;
  k.foot(b, 2.896, 2.269);
  k.foot(b, .91, 1.925, 1.222, -.167);
  box(b, k.lacquer, 1.664, .588, 1.317, 0, -.914, 0, .076);
  box(b, k.tone, 1.622, .505, 1.326, 0, -.891, 0, .051);
  box(b, k.gold, 1.694, .055, 1.384, 0, -1.168);
  box(b, k.bright, 1.723, .054, 1.399, 0, -.598);
  box(b, k.black, 1.584, .05, 1.272, 0, -.583);
  box(b, k.gold, .27, .603, 1.38, 0, -.897);
  box(b, k.bright, 1.71, .587, .235, 0, -.883);
  for (const s of sides) {
    for (let i = 0; i < 3; i++) lozenge(b, k.gold, .031, .062, s * (.337 + i * .16), -.899, .669);
    pipe(b, k.bright, .054, [[0, -.736, .78], [s * .246, -.607, .771], [s * .417, -.693, .76], [s * .321, -.845, .768], [0, -.758, .825]], true);
    cut(b, k.gold, [[0, -.736], [.178, -.69], [.364, -1.092], [.244, -1.011], [.207, -1.127]].map(([x, y]) => [x! * s, y!]), .024, 0, 0, .739);
  }
  ball(b, k.bright, .119, 0, -.752, .839);
  const lid = group(b, 1.056, -.46, -.295);
  lid.rotation.set(-.34, .33, -1.25);
  box(lid, k.tone, 1.668, .341, 1.304, 0, 0, 0, .047);
  box(lid, k.gold, 1.722, .067, 1.33, 0, -.14);
  box(lid, k.bright, .268, .368, 1.346);
  box(lid, k.gold, 1.694, .36, .19);
  const body = k.pivot();
  const potion = k.alloy('#ec175a', .26, .163);
  potion.emissive.set('#940531');
  lathe(body, potion, [[.06, -.419], [.33, -.41], [.509, -.33], [.61, -.134], [.646, .091], [.59, .316], [.392, .527], [.216, .599], [.222, .753], [.08, .757]]);
  for (const [y, r] of [[-.381, .421], [.545, .36], [.641, .222], [.735, .254]] as const) {
    rim(body, k.gold, r, .039, y);
    rim(body, k.bright, r, .012, y + .027);
  }
  const stopper = k.pivot(body, 0, .83);
  drum(stopper, k.bronze, .181, .22, 0, 0, 0, .197);
  drum(stopper, k.gold, .224, .059, 0, .109);
  ball(stopper, k.jewel, .173, 0, .192, 0, .823);
  rim(stopper, k.bright, .18, .019, .188);
  k.glint(stopper, -.106, .269, .121, .573, 1.593);
  const puff = k.wash(body, '#ff4484', .87, 0, .878, .118, 0);
  const label = group(body, 0, .063, .597);
  disc(label, k.bright, .379, .062);
  disc(label, k.lacquer, .343, .066, 0, 0, .009);
  for (const s of sides) {
    rod(label, k.ivory, .019, [s * -.201, -.202, .061], [s * .201, -.086, .061]);
    ball(label, k.ivory, .031, s * .201, -.202, .061);
    ball(label, k.ivory, .031, s * .201, -.086, .061);
  }
  ball(label, k.ivory, .178, 0, .086, .057, .864, .34);
  box(label, k.ivory, .179, .086, .058, 0, -.051, .071);
  for (const s of sides) ball(label, k.black, .052, s * .077, .08, .113, 1.07, .293);
  for (const i of [-1, 0, 1]) box(label, k.lacquer, .009, .049, .024, i * .042, -.08, .091, .002);
  const vapour = k.wash(b, '#ff196b', 2.4, 0, -.467, .033, 1.52);
  vapour.scale.y = .395;
  for (let i = 0; i < 6; i++) {
    const bubble = k.pivot(b, (i % 2 === 0 ? 1 : -1) * (.617 + .16 * (i % 3)), 0, .124);
    const size = .046 + .036 * (i % 3);
    ball(bubble, potion, size);
    ball(bubble, k.bright, size * .24, -size * .27, size * .51, size * .763);
    k.animate((t, _, __, action) => {
      const phase = (t * .234 + i * .183 + ease((action - .226) / .616)) % 1;
      bubble.position.y = -.42 + 1.86 * phase;
      bubble.scale.setScalar(Math.sin(phase * pi));
    });
  }
  k.animate((t, m, a, action) => {
    const pop = ease((action - .227) / .21) - ease((action - .564) / .327);
    stopper.position.set(.298 * pop, .83 + .389 * pop, 0);
    stopper.rotation.z = -.645 * pop;
    puff.material.opacity = pop * 1.37;
    body.rotation.z = .194 + .113 * Math.sin(t * 1.35) + m * .092;
    body.rotation.y = .17;
    body.position.set(-.195, .089 + .062 * Math.sin(t * 1.72) + .149 * m - (1 - a) ** 3 * .85, .046);
  });
}

export function wager(k: Workshop) {
  const b = k.root;
  for (const s of sides) {
    k.foot(b, 1.819, 1.743, s * .615, -.128 * s);
    const stack = group(b, s * .615, -1.215, -.128 * s);
    const n = s < 0 ? 4 : 6;
    for (let i = 0; i < n; i++) {
      const t = group(stack, .03 * Math.sin(i), .068 + i * .126, .028 * Math.cos(i));
      t.rotation.y = 1.332 * i;
      const paint = s > 0 ? k.lacquer : k.red;
      drum(t, paint, .56, .117);
      rim(t, k.bright, .548, .011, .051);
      rim(t, k.bronze, .548, .012, -.051);
      repeat(8, a => {
        const notch = group(t);
        notch.rotation.y = a;
        box(notch, k.ivory, .151, .117, .103, 0, 0, .512, .006);
      });
      if (i === n - 1) rim(t, k.gold, .418, .016, .063);
    }
    const die = k.pivot();
    const color = s < 0 ? k.red : k.ivory;
    const dots = s < 0 ? k.ivory : k.black;
    box(die, color, .842, .842, .842, 0, 0, 0, .108);
    for (let i = 0; i < 6; i++) {
      const face = group(die);
      if (i < 4) face.rotation.y = pi * i / 2;
      else face.rotation.x = i === 4 ? pi / 2 : -pi / 2;
      const count = [5, 3, 2, 4, 1, 6][i]!;
      if (count % 2 === 1) ball(face, dots, .074, 0, 0, .417, 1, .273);
      for (const q of sides) {
        if (count >= 2) ball(face, dots, .063, .211 * q, .211 * q, .417, 1, .263);
        if (count >= 4) ball(face, dots, .063, -.211 * q, .211 * q, .417, 1, .263);
        if (count === 6) ball(face, dots, .063, .211 * q, 0, .417, 1, .263);
      }
    }
    k.animate((t, move, arrival, action) => {
      const roll = ease((action - .094 * s - .16) / .68);
      const toss = Math.sin(pi * roll);
      die.position.set((.652 + .07 * toss) * s, (s > 0 ? .556 : .204) + .101 * Math.sin(t * 1.686 + s) + .087 * move + .202 * toss, .083 - s * .107);
      die.rotation.set(-s * .214 + .152 * Math.cos(t * 1.04 + s) + s * move * pi + tau * roll, s * .405 + t * .196 + s * (1 - arrival) * pi - s * tau * roll, s * .372 + .082 * Math.cos(t * 1.225));
    });
  }
  const bet = group(b, .129, -.701, .621);
  bet.rotation.set(-.37, .157, -.186);
  disc(bet, k.gold, .598, .132);
  disc(bet, k.red, .47, .136);
  hoop(bet, k.bright, .572, .018, 0, 0, .064);
  hoop(bet, k.bright, .416, .012, 0, 0, .072);
  repeat(10, a => {
    box(bet, k.ivory, .106, .126, .14, -.502 * Math.sin(a), .502 * Math.cos(a), 0, .009).rotation.z = a;
  });
  k.type(bet, '×2', .61, .604, 0, .001, .076, k.ivory);
  k.glint(bet, .272, .491, .078, .592, 1.82);
  k.foot(b, 1.15, .659, .129, .746);
}

// Sample the radius of the inner glass. Integrating r² once lets the two moving
// surfaces exchange equal volumes, even close to the neck.
const wall = [[0, .019], [.037, .031], [.125, .13], [.309, .344], [.392, .419], [.495, .454], [.593, .469], [.755, .45]] as const;
function radius(y: number) {
  for (let i = 1; i < wall.length; i++) {
    const [y0, r0] = wall[i - 1]!, [y1, r1] = wall[i]!;
    if (y <= y1) return r0 + (r1 - r0) * (y - y0) / (y1 - y0);
  }
  return wall.at(-1)![1];
}
const height = .755;
const levels = [0];
for (let i = 1; i <= 96; i++) levels.push(levels[i - 1]! + radius(height * (i - .5) / 96) ** 2);
function depth(volume: number) {
  const target = levels[96]! * volume;
  for (let i = 1; i <= 96; i++) {
    const a = levels[i - 1]!, b = levels[i]!;
    if (b >= target) return height * (i - 1 + (target - a) / (b - a)) / 96;
  }
  return height;
}

function reservoir(k: Workshop, axle: T.Group, direction: number, sand: T.Material) {
  const bulb = k.pivot(axle);
  if (direction < 0) bulb.rotation.z = pi;
  const vessel = new T.CylinderGeometry(1, 1, 1, 32, 14);
  const pos = vessel.getAttribute('position') as T.BufferAttribute;
  const original = pos.clone();
  pos.setUsage(T.DynamicDrawUsage);
  vessel.boundingSphere = new T.Sphere(new T.Vector3(0, .378, 0), .687);
  bulb.add(new T.Mesh(vessel, sand));
  let was = -1, wallSide = -1;
  return (amount: number, toWall: number) => {
    if (amount === was && wallSide === toWall) return;
    was = amount;
    wallSide = toWall;
    bulb.visible = amount > .001;
    if (!bulb.visible) return;
    const volume = amount * .66;
    const from = (1 - volume) * toWall;
    const low = depth(from), high = depth(from + volume);
    for (let i = 0; i < pos.count; i++) {
      const x = original.getX(i), z = original.getZ(i);
      let y = low + (high - low) * (original.getY(i) + .5);
      const r = radius(y);
      if (x === 0 && z === 0 && original.getY(i) < 0) y -= toWall * Math.min(.106, amount * .56);
      pos.setXYZ(i, x * r, y, z * r);
    }
    pos.needsUpdate = true;
    vessel.computeVertexNormals();
  };
}

/** The sand travels with both bulbs. It slides toward the neck on the far
 * side of the turn, then the stream resumes. */
export function timepiece(k: Workshop) {
  const b = k.root;
  const sand = k.alloy('#b4e14e', .38, .51);
  sand.emissive.set('#a9c827').multiplyScalar(.526);
  const lens = k.alloy('#a2ead5', .29, .125);
  lens.transparent = true;
  lens.opacity = .162;
  lens.depthWrite = false;
  lens.side = T.DoubleSide;
  lens.forceSinglePass = true;
  tiers(k, b, 1.106, -1.213);
  const rotor = k.pivot(b, 0, .105);
  const below = reservoir(k, rotor, -1, sand), above = reservoir(k, rotor, 1, sand);
  const sandStream = k.pivot(rotor, 0, -.394);
  drum(sandStream, k.lamp, .018, .784);
  for (const s of sides) {
    const foot = group(b, s * .879, .105);
    box(foot, k.lacquer, .151, 1.29, .19, 0, -.467, 0, .064);
    box(foot, k.gold, .048, 1.279, .2, 0, -.461, 0);
    drum(foot, k.bronze, .145, .084, 0, -1.062);
    rim(foot, k.bright, .137, .015, -1.021);
    disc(foot, k.bright, .153, .238);
    disc(foot, k.bronze, .112, .26);
    disc(foot, k.lamp, .069, .267);
    rod(foot, k.gold, .084, [0, 0, 0], [-.362 * s, 0, 0]);
    rod(rotor, k.bronze, .084, [s * .562, 0, 0], [s * .562, .806, 0], .035);
    rod(rotor, k.bronze, .084, [s * .562, 0, 0], [s * .562, -.806, 0], .035);
    ball(rotor, k.bright, .11, s * .552);
    const bulb = group(rotor);
    if (s === 1) bulb.rotation.z = pi;
    lathe(bulb, lens, [[.471, -.78], [.49, -.593], [.478, -.495], [.441, -.392], [.366, -.309], [.146, -.125], [.045, -.037], [.041, .001]]);
    drum(bulb, k.gold, .62, .111, 0, -.83, 0, .591);
    drum(bulb, k.lacquer, .523, .056, 0, -.907, 0, .577);
    rim(bulb, k.bright, .598, .015, -.777);
    rim(bulb, k.bright, .575, .017, -.886);
    rim(bulb, k.bronze, .515, .027, -.755);
    repeat(18, a => ball(bulb, k.bright, .022, .599 * Math.sin(a), -.835, .6 * Math.cos(a)));
  }
  repeat(4, (a) => {
    const col = group(rotor, .574 * Math.sin(a), 0, .574 * Math.cos(a));
    drum(col, k.gold, .034, 1.57);
    for (const s of sides) {
      drum(col, k.bronze, .064, .168, 0, s * .702);
      rim(col, k.bright, .06, .012, s * .621);
      rim(col, k.bright, .064, .015, s * .734);
    }
  }, pi / 4);
  rim(rotor, k.gold, .065, .016, 0);
  const light = k.wash(rotor, k.light, 1.64, 0, 0, -.362, .32);
  k.glint(rotor, .287, .855, .56, .487, 2.32);
  let lastAction = 1, bonus = 0;
  k.animate((t, m, _, action) => {
    if (action < lastAction) bonus++;
    lastAction = action;
    const c = t / 6.86 + bonus - 1 + ease(action), step = Math.floor(c), phase = c - step;
    const u = Math.min(1, phase / .75);
    const turn = ease((phase - .775) / .225);
    const invert = ease((turn - .45) / .42);
    const up = step % 2 === 0;
    rotor.rotation.x = pi * (step + turn) + .075 * m;
    above(up ? 1 - u : u, up ? invert : 1 - invert);
    below(up ? u : 1 - u, up ? 1 - invert : invert);
    const reach = depth(1 - u * .66);
    sandStream.position.y = (up ? -1 : 1) * reach * .5;
    sandStream.scale.y = reach / .784;
    sandStream.visible = turn === 0 && phase < .75;
    light.material.opacity = .16 + .096 * wave(t * 2.186);
  });
}
