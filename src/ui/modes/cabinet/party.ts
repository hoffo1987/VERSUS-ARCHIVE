import * as T from 'three/webgpu';
import { type Workshop, type XYZ, ball, box, cut, disc, drum, ease, group, hoop, lathe, lozenge, mesh, pi, pipe, repeat, rim, rod, sides, tau, wave } from './Workshop';
import { coin, pile, rivet, tiers } from './hardware';

/** An old desk microphone with a pivoting grille and the two illuminated vote keys. */
export function broadcast(k: Workshop) {
  const b = k.root;
  k.foot(b, 3.257, 1.916, 0, .112);
  box(b, k.black, 2.184, .265, 1.124, 0, -1.069, .132, .122);
  box(b, k.bronze, 2.196, .059, 1.123, 0, -1.115, .132, .05);
  box(b, k.tone, 2.086, .072, 1.056, 0, -.933, .132, .04);
  const gold = k.alloy('#e99b3f', .76, .293);
  for (const s of sides) {
    for (let i = 0; i < 5; i++) {
      const led = k.pivot(b, s * (.949 + i * .103), .248, -.079);
      box(led, s > 0 ? k.blue : k.red, .067, 1, .069);
      box(led, k.lamp, .032, .968, .022, 0, 0, .037, .01);
      k.animate((t, m, _, action) => {
        const signal = Math.sin(pi * ease((action - .14) / .812));
        const votes = (k.result ?? 0) * 5;
        led.scale.y = .076 + (i < votes ? .18 : 0) + (.41 + .67 * signal + .219 * m) * wave(t * 6.67 + i * 2.67 + s * pi / 4) ** 1.8;
      });
    }
    const button = k.pivot(b, s * .759, -.913, .233);
    drum(button, k.black, .231, .063, 0, .026);
    drum(button, k.bright, .214, .064, 0, .064);
    drum(button, s === 1 ? k.blue : k.red, .196, .12, 0, .13, 0, .184);
    rim(button, k.gold, .191, .011, .1);
    ball(button, s === 1 ? k.blue : k.red, .173, 0, .167, 0, .263);
    k.animate((t, m, _, action) => {
      const press = Math.sin(pi * ease((action - .38 - s * .169) / .27));
      button.position.y = -.913 - .052 * m * wave(t * 6.2 + s * pi / 2) - press * .082;
    });
  }
  drum(b, k.bronze, .354, .075, 0, -.877);
  lathe(b, k.gold, [[.307, -.84], [.316, -.81], [.205, -.751], [.115, -.71], [.099, -.462], [.141, -.384]]);
  rim(b, k.bright, .117, .018, -.63);
  pipe(b, k.bronze, .076, [[-.697, .384, 0], [-.697, -.144, 0], [-.592, -.36, 0], [-.393, -.425, 0], [.396, -.425, 0], [.599, -.36, 0], [.697, -.144, 0], [.697, .384, 0]]);
  for (const s of sides) {
    rod(b, k.gold, .131, [.47 * s, .343, 0], [.775 * s, .343, 0]);
    rod(b, k.black, .089, [.764 * s, .343, 0], [.821 * s, .343, 0]);
    ball(b, k.gold, .072, .815 * s, .343);
  }
  const head = k.pivot(b, 0, .343);
  box(head, gold, 1.059, 1.363, .793, 0, 0, 0, .287);
  const grill = k.alloy('#564938', .714, .48);
  grill.map = k.canvas(256, 256, g => {
    g.fillStyle = '#cecac6'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#080604';
    for (let j = 0; j < 32; j++) for (let i = -1; i <= 29; i++) {
      g.beginPath(); g.arc(i * 9 + (j % 2) * 4.5, j * 8, 3.8, 0, tau); g.fill();
    }
  });
  grill.bumpMap = grill.map;
  grill.bumpScale = .008;
  box(head, grill, .927, 1.077, .814, 0, .083, 0, .204);
  for (const s of sides) {
    for (let i = 0; i < 8; i++) {
      const y = .462 - .112 * i;
      const w = i === 0 || i === 7 ? .777 : .936;
      box(head, k.gold, w, .056, .059, 0, y, s * .412, .027);
      box(head, k.bright, w * .893, .009, .06, 0, y + .016, s * .413, .004);
    }
    box(head, gold, .086, 1.088, .083, 0, .104, s * .412, .037);
    disc(head, k.bronze, .174, .059, 0, .099, s * .456);
    disc(head, k.lacquer, .14, .069, 0, .099, s * .459);
    lozenge(head, k.bright, .055, .098, 0, .098, s * .501);
    for (let i = -2; i <= 2; i++) box(head, k.lacquer, .04, .119, .753, .109 * i, -.503, 0);
  }
  box(b, k.gold, 1.056, .272, .098, 0, -1.069, .688);
  k.glint(head, -.385, .479, .445, .636, 1.27);
  const air = k.flat('#ff3014', 1.3);
  box(b, air, .979, .195, .102, 0, -1.069, .694);
  const label = k.type(b, 'IN ONDA', .838, .22, 0, -1.069, .752, k.black);
  label.material.metalness = .074;
  k.animate((t, m, _, action) => {
    head.rotation.x = .096 + .164 * Math.sin(t * 1.584) + m * .182 + .269 * Math.sin(action * 6 * pi) * Math.sin(action * pi);
  });
}

/** Separate radio channels: one chooses, one places. */
export function radios(k: Workshop) {
  const b = k.root;
  for (const s of sides) {
    const socket = group(b, s * .503, -1.176, s * -.177);
    k.foot(b, 1.589, 1.261, s * .503, s * -.177);
    box(socket, k.iron, .995, .103, .771, 0, .012, 0, .046);
    box(socket, k.gold, .938, .023, .704, 0, .064);
    const unit = k.pivot(b, s * .503, -.317, s * -.177);
    unit.rotation.set(-.087, -s * .286, -s * .152);
    const paint = s > 0 ? k.blue : k.red;
    box(unit, k.black, .836, 1.571, .59, 0, 0, 0, .105);
    box(unit, paint, .807, 1.384, .616, 0, .018, 0, .072);
    box(unit, k.bronze, .823, .055, .609, 0, -.663);
    box(unit, k.iron, .669, .538, .096, 0, .287, .298, .059);
    box(unit, k.bright, .602, .427, .101, 0, .291, .312, .036);
    box(unit, k.black, .55, .359, .105, 0, .291, .325, .025);
    const channel = k.type(unit, s === -1 ? '01' : '02', .365, .394, 0, .297, .385, k.ivory);
    channel.material.emissive.set(s > 0 ? '#62c6ff' : '#ff824d');
    k.animate((t, m, _, action) => {
      const send = Math.sin(pi * ease((action - .275 - s * .159) / .39));
      channel.material.emissiveIntensity = .33 + .52 * wave(t * 3.4 + s * pi / 2) + 1.62 * send;
      unit.position.y = -.317 + .12 * send;
      unit.rotation.y = -s * (.286 + .096 * m + .242 * send);
    });
    for (const i of sides) for (const j of sides) rivet(k, unit, .312 * i, .591 * j, .317, .022);
    for (let i = 0; i < 5; i++) box(unit, k.black, .506, .053, .054, 0, -.154 - i * .089, .314, .02);
    box(unit, k.gold, .127, .352, .222, .414 * s, .178, 0, .041);
    for (let i = 0; i < 4; i++) box(unit, k.bronze, .133, .029, .225, .414 * s, .28 - .067 * i, 0);
    const aerial = group(unit, .21 * s, .764);
    lathe(aerial, k.steel, [[.113, 0], [.118, .086], [.081, .144], [.043, .171], [.033, .819]]);
    rim(aerial, k.gold, .1, .017, .089);
    ball(aerial, k.bronze, .076, 0, .82);
    if (s === 1) k.glint(aerial, -.038, .864, .053, .452, 2.44);
    drum(unit, k.bronze, .119, .172, -.185 * s, .818);
    drum(unit, k.gold, .103, .071, -.185 * s, .909);
    ball(unit, k.lamp, .038, -.185 * s, .949);
    for (let j = 0; j < 3; j++) {
      const curve = k.pivot(b, s * 1.014, 1.01, -s * .16);
      const arc = hoop(curve, k.lamp, .182 + j * .141, .024, 0, 0, 0, 1.782);
      arc.rotation.z = s === 1 ? -.891 : pi - .891;
      k.animate((t, m, _, action) => {
        const travel = wave(t * 3.52 + s * 1.572 - j * .76 + tau * ease(action));
        curve.scale.setScalar(.805 + .183 * travel + .091 * m);
        curve.visible = travel > .156;
      });
    }
  }
  pipe(b, k.iron, .046, [[-.508, -.854, .233], [-.669, -1.097, .561], [-.333, -1.158, .792], [.151, -1.147, .67], [.665, -1.139, .567], [.566, -.959, .163]]);
}

export function gavel(k: Workshop) {
  const b = k.root;
  const wood = k.alloy('#873220', .191, .32);
  wood.map = k.canvas(256, 256, g => {
    g.fillStyle = '#ffeace';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 230; i++) {
      g.beginPath();
      const a = i * 2.355, y = 256 * wave(a);
      g.moveTo(0, y);
      g.bezierCurveTo(51, y + 19 * Math.sin(a), 137, y - 28 * Math.sin(a), 256, y);
      g.strokeStyle = i % 3 ? '#671f0a36' : '#c0845c3c';
      g.lineWidth = .2 + .98 * wave(i * 3.39);
      g.stroke();
    }
  });
  k.foot(b, 2.184, 2.268, .468, .219);
  k.foot(b, .657, .67, -.064, 1.105);
  const pad = group(b, .468, -1.218, .219);
  drum(pad, wood, .806, .161, 0, .08, 0, .712);
  rim(pad, k.bronze, .763, .026, .067);
  drum(pad, k.lacquer, .687, .104, 0, .194);
  rim(pad, k.gold, .691, .029, .171);
  drum(pad, wood, .713, .111, 0, .29, 0, .685);
  rim(pad, k.bright, .679, .011, .341);
  const lever = k.pivot(b, -1.304, -.289, .277);
  rod(lever, wood, .125, [0, 0, 0], [1.726, 0, 0], .089, 36);
  for (const x of [.079, .227, 1.041, 1.174, 1.334]) {
    const ferrule = x < .39 ? .158 : .117;
    rod(lever, k.gold, ferrule, [x, 0, 0], [x + .059, 0, 0], ferrule, 36);
  }
  ball(lever, wood, .166);
  const head = group(lever, 1.765);
  drum(head, wood, .366, .886);
  drum(head, k.gold, .389, .321);
  rim(head, k.bright, .384, .018, .14);
  rim(head, k.bright, .384, .018, -.14);
  for (const s of sides) {
    drum(head, k.bronze, .397, .088, 0, .399 * s);
    rim(head, k.bright, .409, .024, .432 * s);
    drum(head, wood, .428, .121, 0, .486 * s);
    drum(head, k.lacquer, .37, .036, 0, .563 * s);
    rim(head, k.gold, .421, .012, .531 * s);
  }
  disc(head, k.lacquer, .131, .056, 0, 0, .377);
  lozenge(head, k.bright, .07, .092, 0, 0, .41);
  const sign = group(b, -1.016, .709, -.332);
  sign.rotation.set(-.107, .197, .169);
  box(sign, k.bronze, .143, 1.646, .136, 0, -1.123);
  disc(sign, k.bright, .566, .121);
  disc(sign, k.lacquer, .525, .133);
  hoop(sign, k.gold, .48, .012, 0, 0, .076);
  k.type(sign, () => String(k.result ?? 100), .753, .482, 0, .009, .076, k.ivory);
  k.glint(head, .295, .429, .317, .428, 2.57);
  for (const s of sides) lozenge(sign, k.gold, .037, .065, 0, s * .369, .078);
  pile(k, b, -.866, -1.217, .354, 8);
  pile(k, b, -.432, -1.217, .781, 4);
  coin(k, b, .22, -.064, -1.169, 1.105).rotation.x = -pi / 2;
  const shock = k.pivot(b, .468, -.829, .219);
  rim(shock, k.lamp, .69, .012, 0);
  k.animate((t, m, _, action) => {
    const cycle = (t / 3.15 + 2 * ease(action)) % 1;
    const up = ease(cycle / .47);
    const fall = Math.min(1, Math.max(0, (cycle - .588) / .206));
    const after = ease((cycle - .794) / .206);
    lever.rotation.z = (.503 + m * .091) * (up - fall * fall) + .044 * Math.sin(after * 2 * pi) ** 2 * (1 - after);
    shock.visible = after > 0 && after < .94;
    shock.scale.set(1 + .59 * after, 1 - after, 1 + .59 * after);
    shock.position.y = -.852 + .009 * after;
  });
}

// Two families of diagonal seams. Displace a separate piece of cloth and shade its
// folds before baking the geometry. The brass pins sink into each intersection.
function upholstery(k: Workshop, back: T.Group) {
  const velvet = k.alloy('#6b2fb3', .089, .789);
  velvet.vertexColors = true;
  const quilt = new T.PlaneGeometry(1, 1, 76, 80);
  const points = quilt.getAttribute('position'), uv = quilt.getAttribute('uv');
  const colors = new Float32Array(points.count * 3);
  for (let i = 0; i < points.count; i++) {
    const v = uv.getY(i), x = (uv.getX(i) - .5) * (1.09 + v * .193);
    const y = .049 + v * (1.254 - Math.abs(x) * .624);
    const a = pi * x / .212, d = pi * y / .384;
    const fold = Math.abs(Math.sin(a + d) * Math.sin(a - d)) ** .53;
    const edge = Math.min(1, Math.min(v, 1 - v, uv.getX(i), 1 - uv.getX(i)) * 21);
    points.setXYZ(i, x, y, .341 + .063 * fold * edge);
    const l = .273 + .571 * fold * edge;
    colors.set([l, l, l], i * 3);
  }
  quilt.setAttribute('color', new T.BufferAttribute(colors, 3));
  quilt.computeVertexNormals();
  mesh(back, velvet, quilt);
}

/** Seven sword-shaped uprights. The back is buttoned velvet, the arms are cast lions' paws. */
export function throne(k: Workshop) {
  const b = k.root;
  const violet = k.alloy('#4f217f', .109, .69);
  tiers(k, b, 1.095, -1.215);
  for (const s of sides) for (const t of sides) {
    const post = group(b, s * .658, -.988, t * .49);
    k.foot(b, .404, .438, s * .658, t * .49, -.988);
    lathe(post, k.gold, [[.113, 0], [.117, .089], [.059, .15], [.056, .229], [.13, .35], [.093, .372]]);
    rim(post, k.bronze, .102, .016, .093);
  }
  box(b, k.gold, 1.596, .223, 1.364, 0, -.606, 0, .076);
  box(b, k.lacquer, 1.413, .094, 1.381, 0, -.601);
  box(b, violet, 1.435, .217, 1.253, 0, -.426, 0, .104);
  const back = group(b, 0, -.363, -.491);
  back.rotation.x = -.135;
  for (let i = -3; i <= 3; i++) {
    const blade = group(back, i * .18);
    blade.rotation.z = -i * .1391;
    const h = 1.992 - Math.abs(i) * .146;
    cut(blade, k.gold, [[-.137, .35], [-.131, h - .364], [-.199, h - .32], [0, h], [.199, h - .32], [.131, h - .364], [.137, .35]], .088);
    lozenge(blade, k.bright, .07, .309, 0, h - .368, .059);
    lozenge(blade, k.lacquer, .065, .114, 0, h - .273, .083);
    const gem = k.pivot(blade, 0, h - .273, .103);
    lozenge(gem, k.lamp, .053, .092, 0, 0, 0);
    k.animate((t, m, _, action) => {
      const pulse = wave(t * 2.77 - i * .892 + tau * ease(action));
      const idle = .412 + .538 * pulse ** 2 + .141 * m;
      gem.scale.setScalar(k.result === null ? idle : i+3 < k.result ? .65 + .35 * pulse ** 2 + .141 * m : .18 + .12*pulse);
    });
    if (i === -2 || i === 2) k.glint(blade, 0, h - .162, .102, .47, i < 0 ? 1.18 : 2.729);
  }
  cut(back, k.bronze, [[-.595, 0], [-.778, .977], [0, 1.436], [.778, .977], [.595, 0]], .186, 0, 0, .104, .049);
  cut(back, violet, [[-.529, 0], [-.68, .928], [0, 1.341], [.68, .928], [.529, 0]], .124, 0, 0, .231, .047);
  upholstery(k, back);
  pipe(back, k.bright, .023, [[-.567, .057, .345], [-.616, .472, .345], [-.685, .91, .345], [-.505, 1.034, .345], [0, 1.345, .345], [.505, 1.034, .345], [.685, .91, .345], [.616, .472, .345], [.567, .057, .345]]);
  for (let j = 1; j <= 6; j++) for (let i = -2; i <= 2; i++) {
    const x = (i + (j % 2) * .5) * .212, y = .192 * j;
    if (Math.abs(x) > .518 || Math.abs(x) + y > 1.345) continue;
    ball(back, k.gold, .029, x, y, .362);
  }
  for (const s of sides) {
    box(b, k.bronze, .146, .56, 1.055, s * .684, -.162, -.021, .067);
    box(b, k.gold, .212, .126, 1.207, s * .689, .156, .036, .054);
    box(b, violet, .145, .116, .791, s * .689, .227, -.066, .052);
    ball(b, k.gold, .122, s * .688, .122, .596);
    for (let i = -1; i <= 1; i++) ball(b, k.bright, .043, s * .688 + i * .057, .058, .667, 1.6);
  }
  for (let i = -3; i <= 3; i++) lozenge(b, k.bright, .037, .048, i * .154, -.602, .704);
}

export function diadem(k: Workshop) {
  const b = k.root;
  const velvet = k.alloy('#a00c26', .053, .717);
  velvet.vertexColors = true;
  const ruby = k.alloy('#ca1421', .59, .138);
  const cushion = group(b, 0, -.942);
  cushion.rotation.y = .251;
  k.foot(cushion, 3.319, 2.579, 0, 0, -.268);
  const hem = (u: number, v: number): XYZ => [1.01 * u * (1 - .056 * (1 - v * v)), 0, .796 * v * (1 - .081 * (1 - u * u))];
  for (const sign of sides) {
    const silk = new T.PlaneGeometry(1, 1, 46, 36);
    const points = silk.getAttribute('position'), uv = silk.getAttribute('uv');
    const colors = new Float32Array(points.count * 3);
    for (let i = 0; i < points.count; i++) {
      const u = uv.getX(i) * 2 - 1, v = (1 - uv.getY(i) * 2) * sign;
      const [x, , z] = hem(u, v);
      const pressure = ((1 - u * u) * (1 - v * v)) ** .369;
      const seam = Math.sin(23 * Math.atan2(1 - Math.abs(u), 1 - Math.abs(v))) * (u * v) ** 4;
      const fabric = .965 + seam * .381;
      const tone = .59 + .351 * pressure + .314 * seam;
      colors.set([tone, tone, tone], i * 3);
      points.setXYZ(i, x, sign * (.007 + .274 * pressure * fabric), z);
    }
    silk.setAttribute('color', new T.BufferAttribute(colors, 3));
    silk.computeVertexNormals();
    mesh(cushion, velvet, silk);
  }
  const border: XYZ[] = [];
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    for (let i = 0; i < 8; i++) border.push(x === z ? hem(x * (1 - i * .25), z) : hem(x, z * (1 - i * .25)));
    const tip = group(cushion, ...hem(x, z));
    tip.rotation.z = x * .392;
    ball(tip, k.bright, .062);
    drum(tip, k.gold, .08, .173, 0, -.136, 0, .028, 12);
    rim(tip, k.bronze, .043, .012, -.079);
    repeat(8, a => rod(tip, k.bright, .008, [.036 * Math.sin(a), -.094, .036 * Math.cos(a)], [.081 * Math.sin(a), -.227, .081 * Math.cos(a)], .011, 5));
  }
  pipe(cushion, k.gold, .019, border, true);
  const crown = k.pivot();
  const trim = k.alloy('#e09530', .89, .267);
  lathe(crown, k.gold, [[.757, -.337], [.828, -.321], [.824, -.264], [.769, -.24], [.798, .068], [.843, .092], [.82, .152], [.758, .141], [.714, -.27], [.757, -.337]]);
  rim(crown, k.bright, .812, .029, -.308);
  rim(crown, k.bronze, .784, .025, -.219);
  rim(crown, k.bright, .813, .023, .05);
  lathe(crown, k.lacquer, [[.732, .064], [.701, .021], [.694, -.241], [.73, -.256]]);
  repeat(60, a => ball(crown, k.bright, .021, .827 * Math.cos(a), -.246, .827 * Math.sin(a)));
  repeat(10, (a, i) => {
    const petal = group(crown);
    petal.rotation.y = a;
    const h = i % 2 ? .662 : .925;
    const tooth = group(petal, 0, .082, .792);
    tooth.rotation.x = .242;
    cut(tooth, i % 2 ? trim : k.gold, [[-.242, 0], [-.241, .122], [-.162, .154], [-.092, h * .462], [0, h], [.092, h * .462], [.162, .154], [.241, .122], [.242, 0]], .053, 0, 0, 0, .021);
    ball(tooth, k.bright, .087, 0, h);
    if (i === 2 || i === 9) k.glint(tooth, 0, h + .029, .081, .532, i === 9 ? 1.96 : .92);
    lozenge(tooth, k.bright, .112, .192, 0, h * .314, .048);
    lozenge(tooth, i % 2 ? k.jewel : ruby, .086, .14, 0, h * .314, .074);
    ball(tooth, k.ivory, .02, -.023, h * .364, .097);
    disc(petal, k.bronze, .106, .065, 0, -.081, .781);
    ball(petal, i % 2 ? k.ivory : ruby, .078, 0, -.08, .828, 1, .542);
    for (const s of sides) ball(petal, k.bright, .033, .15 * s, -.08, .772);
  });
  const aura = k.wash(crown, '#ffe899', 1.494, 0, .233, -.503, .503);
  aura.scale.y = .652;
  k.animate((t, m, a, action) => {
    const bounty = (k.result ?? 0) >= 3;
    aura.material.color.setHex(bounty ? 0xff532a : 0xffe899);
    aura.material.opacity = bounty ? .96 + .36 * wave(t * 3.5) : .503;
    aura.scale.set(bounty ? 1.65 : 1, bounty ? 1.13 : .652, 1);
    const rest = ease((action - .213) / .269) - ease((action - .581) / .391);
    const free = -.067 + .087 * Math.sin(t * 1.85) + .153 * m - .224 * (1 - a);
    const squash = Math.sin(pi * ease((action - .413) / .25));
    cushion.scale.y = 1 - .18 * squash;
    crown.position.y = free * (1 - rest) - (.387 + .028 * squash) * rest;
    crown.rotation.set((.103 + .039 * Math.cos(t * 1.14)) * (1 - rest), t * tau / 24, (-.084 + .129 * m) * (1 - rest));
  });
}
