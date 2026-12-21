import * as THREE from 'three/webgpu';
import { view, foley, fire, orbit, scatter, shock, pulse, bolt, sound, dial, fan } from '../score';
import { act, type Openings } from './rig';

export const arena: Openings = {
  'baki-hanma': act(83, view(0, -26, -17, 28, -5, -12, 21), ({ model, group, move, turn, size, spark, trail }) => {
    const bag = model(0, 157, [0, 143, -7], [0, 21, 19], 16, 29);
    const hide = group(bag.root, [0, -138, 0]);
    bag.rod('#883025', [0, -67, 0], [0, 63, 0], 33, 32, hide);
    bag.ball('#4D231E', [0, -63, 0], [33, 9, 33], hide);
    for (const y of [-51, 49]) bag.rod('#322324', [0, y - 5, 0], [0, y + 5, 0], 34, 34, hide);
    for (let i = 0; i < 4; i++) {
      const rope = group(bag.root, [0, -21, 0], [0, i * 90, 0]);
      bag.rod('*#B5A294', [0, 0, 0], [30, -61, 0], 1.5, 2, rope);
      bag.ring('*#AA9484', [30, -62, 0], 5, 2, rope);
    }
    bag.ring('*#BCB0A1', [0, -14, 0], 9, 3);
    for (let i = 0; i < 3; i++) {
      const t = [21, 43, 62][i], sign = i % 2 ? -1 : 1;
      const x = [-46, 23, -29][i];
      const jab = model(t - 13, t + 21, [x - sign * 117, i * 34 - 35, 18], [0, 0, sign * 24], 9, 11);
      jab.rod('#9A6B4E', [-sign * 61, 0, 0], [0, 0, 0], 13, 9);
      jab.ball('#C3845A', [16 * sign, 0, 0], [19, 17, 13]);
      for (let j = 0; j < 5; j++) jab.rod('#DDD2B8', [j * 5 - 8, 0, 0], [j * 5 - 4, 0, 0], 13, 14);
      move(jab.mount, t - 13, 13, [x, i * 31 - 24, 6], 'power1.in');
      move(jab.mount, t, 14, [x - sign * 142, i * 44 - 53, -8], 'power2.out');
      spark(jab.root, t, [sign * 19, 0, 0], '#FCBA71', 0.53);
      trail(jab.root, t - 12, t + 7, '#C29273', 7);
      size(hide, t, 4, [0.76, 1.04, 1.11]);
      size(hide, t + 4, 12, 1, 'elastic.out(1,0.68)');
      turn(bag.mount, t, 14, [0, 11, sign * (i === 2 ? 68 : 14)], 'power2.out');
    }
    turn(bag.mount, 78, 51, [-51, 11, 124]);
  },
    foley(21, 'knock', 3, 0.29, -0.17), foley(43, 'knock', -2, 0.32, 0.18), foley(62, 'drum', -2, 0.32),
    foley(66, 'chain', -3, 0.2),
    sound(21, 'clash_hit', 1.51), sound(43, 'clash_hit', 1.13), sound(62, 'mythic_punch', 0.84),
    scatter(44, 'smoke', [13, 4], 133, '#D4B493', 8, 71), pulse(63, [-23, 37, -23], 103, '#F08B41')),

  // The key swings like a pendulum, turns in the lock, and the gate splits
  // down the middle. Steam obscures the base of the falling stonework.
  'eren-yeager': act(104, view(0, 8, -8, 32, 1, 0, 24), ({ model, group, move, turn, spark, trail }) => {
    const gate = model(0, 183, [0, 0, -93], [0, 7, 0], 21, 39);
    for (const s of [-1, 1]) {
      const half = group(gate.root);
      for (let j = 0; j < 7; j++) {
        const brick = group(half, [s * 138, 36 * j - 83, 0]);
        gate.box(j % 2 ? '#937964' : '#A18B7B', [0, 0, 0], [156, 35, 39], brick);
        gate.box('#705747', [s * (j % 2 ? -23 : 21), 0, 20], [2, 35, 1], brick);
        move(brick, 69 + j * 2, 52, [s * (132 + j * 24), 37 * j - 169, -73], 'power1.in');
        turn(brick, 69 + j, 63, [12 * j, s * j * 21, -s * 11]);
      }
      gate.box('#604133', [s * 30, -9, 0], [58, 202, 25], half);
      for (const y of [-67, -4, 51]) gate.box('*#2E2728', [s * 31, y, 14], [59, 9, 6], half);
      gate.box('#B4ABA1', [s * 71, -9, 21], [23, 239, 23], half);
      move(half, 66, 39, [s * 97, 0, -51]);
      turn(half, 68, 47, [0, s * -31, -s * 11]);
    }
    const key = model(0, 134, [0, 9, 39], [0, -28, 29], 19, 21);
    key.ring('*#D6A95D', [0, 43, 0], 17, 6);
    key.rod('*#C5994B', [0, -47, 0], [0, 29, 0], 5, 5);
    for (let j = 0; j < 3; j++) key.box('*#ECC184', [7, -46 + 10 * j, 0], [j % 2 ? 11 : 22, 6, 9]);
    const cord = key.tube('#362626', 1.7, [[-69, 173, 0], [-9, 67, 0], [0, 63, 0], [18, 83, 0], [41, 167, 0]]);
    turn(key.mount, 3, 34, [0, 19, -6]);
    turn(cord, 37, 24, [-79, 0, 0]);
    turn(key.mount, 37, 24, [81, 4, 14]);
    move(key.mount, 42, 23, [0, 8, -42]);
    spark(key.root, 65, [0, 0, 5], '#FEAD21', 0.91);
    turn(key.root, 62, 16, [0, 87, 0]);
    turn(cord, 62, 16, [-79, -85, 0]);
    move(key.mount, 70, 38, [0, -119, -143]);
    trail(key.root, 59, 105, '#EF9734', 8);
  },
    foley(19, 'chain', 3, 0.23, -0.29, 0.22), foley(48, 'latch', -6, 0.39), foley(71, 'rubble', -10, 0.34, 0.13, -0.38),
    sound(28, 'mythic_coin', 0.61), sound(66, 'clash_crack', 0.68), sound(78, 'mythic_rumble', 0.78),
    bolt(67, [0, 194, -59], [0, -61, -51], 'gold', 1.12), scatter(81, 'smoke', [0, -53, -31], 93, '#DBD6BB', 21, 147),
    fan(86, 'stone', [-9, -73, -19], 79, 159, 146, '#886953', 15)),

  'jotaro-kujo': act(95, view(0, -24, -23, 32, -6, -8, 19), ({ model, group, move, turn, trail, spark }) => {
    const cap = model(0, 183, [0, 101, -11], [-37, -61, 23], 16, 41);
    cap.rod('#251E39', [0, 0, 0], [0, 42, -4], 51, 57);
    cap.rod('*#BC8640', [0, 3, 0], [0, 10, 0], 53, 54);
    cap.ball('#110F27', [0, 0, 46], [54, 6, 42]);
    cap.rod('*#D8A646', [23, 23, 42], [23, 23, 53], 13, 13);
    cap.box('*#E6B749', [-4, 24, 53], [22, 23, 4]);
    for (let j = 0; j < 4; j++) cap.box('#54372E', [-12 + 5 * j, 25, 56], [3, 11 + j % 3, 2]);
    for (let j = 0; j < 8; j++) cap.gem('#1B1631', [-35 + j * 10, 17, -49], [10, 18, j % 2 ? 42 : 29]);
    move(cap.mount, 1, 34, [0, 4, 1], 'power3.out');
    turn(cap.mount, 0, 39, [18, 9, -6]);
    spark(cap.root, 39, [-8, 23, 58], '#FFDF57', 0.61);
    const chain = model(10, 161, [-127, -17, -21], [0, 27, -18], 24, 46);
    for (let i = 0; i < 12; i++) {
      const link = group(chain.root, [22 * i, 1.67 * (i - 5) ** 2 - 13, 0], [i % 2 ? 61 : 11, 0, (i - 5) * 7]);
      chain.ring('*#E9AA45', [0, 0, 0], 10, 3, link).scale.x = 1.63;
      move(link, 68 + i, 47, [29 * i, -i * 13, -65], 'power2.in');
      turn(link, 73 + i, 36, [119, i * 13, 74]);
    }
    move(chain.mount, 12, 32, [-135, -24, 52]);
    move(cap.mount, 71, 41, [74, 91, -91]);
    turn(cap.mount, 71, 47, [3, -23, -14]);
    trail(group(cap.root, [-3, 7, 63]), 74, 111, '#ECC55B', 5);
  },
    foley(15, 'chain', 0, 0.29, -0.18, 0.3), foley(39, 'pulse', -4, 0.27), foley(72, 'latch', 1, 0.29),
    sound(19, 'mythic_coin', 0.75), sound(42, 'mythic_timestop', 0.96), sound(74, 'mythic_snap', 0.89),
    dial(38, 'clock', [0, 16, -69], 196, '#CEA1FF', -10, -9), pulse(74, [0, 13, -21], 147, '#8536EA')),

  kaido: act(103, view(0, -19, -8, 24, 4, -11, 12), ({ model, group, move, turn, spark, trail }) => {
    const island = model(0, 187, [0, -81, -168], [0, 36, 0], 24, 57);
    island.rod('#493852', [0, -48, 0], [0, -3, 0], 23, 113);
    island.rod('#5A4259', [0, 0, 0], [0, 13, 0], 121, 106);
    island.ball('#AA9290', [0, 41, 0], [61, 58, 61]);
    island.gem('#372437', [0, 23, 62], [9, 14, 3]);
    for (const s of [-1, 1]) {
      island.ball('#291833', [s * 24, 45, 54], [19, 13, 8]);
      island.gem('+#F24415', [s * 24, 45, 62], [12, 4, 3]);
      island.tube('*#AA8C79', 14, [[s * 37, 76, 0], [s * 69, 71, 0], [s * 95, 78, 0], [s * 116, 95, 0]]);
      island.rod('*#BEB3A2', [s * 115, 93, 0], [s * 131, 146, 0], 14, 0.1);
      const tower = group(island.root, [s * 76, 16, -19]);
      for (let j = 0; j < 3; j++) {
        island.box('#7E292B', [0, 16 * j, 0], [28 - 3 * j, 19, 26], tower);
        island.rod('#211C39', [0, 16 * j + 6, 0], [0, 16 * j + 16, 0], 28 - 4 * j, 12, tower);
      }
    }
    move(island.mount, 5, 57, [0, -32, -98], 'power2.out');
    turn(island.mount, 0, 53, [-5, -8, -3]);
    spark(island.root, 51, [-21, 43, 69], '#FF5219', 0.4);
    move(island.mount, 68, 61, [47, 127, -217], 'power1.in');
    const flask = model(34, 153, [-111, -76, -6], [0, -9, 37], 31, 32);
    flask.ball('#814221', [0, -9, 0], [31, 34, 31]);
    flask.ball('#9F5529', [0, 28, 0], [21, 21, 21]);
    flask.rod('#CA9453', [0, 42, 0], [0, 62, 0], 8, 13);
    flask.ring('#9A1525', [0, 14, 0], 21, 4).rotation.x = Math.PI / 2;
    flask.print((c, w) => {
      c.textAlign = 'center'; c.fillStyle = '#21142B'; c.font = 'bold 203px serif'; c.fillText('酒', w / 2, 201);
    }, [0, -11, 32], 41, 41);
    move(flask.mount, 34, 47, [-62, -23, 8]);
    turn(flask.mount, 63, 54, [-13, 41, 119]);
    move(flask.mount, 87, 52, [-147, 73, -45]);
    trail(flask.root, 89, 131, '#AF73EC', 5);
  },
    foley(13, 'rubble', -7, 0.23), foley(42, 'wood', -6, 0.27, -0.22), foley(80, 'splash', -3, 0.27, -0.32, 0.06),
    sound(11, 'mythic_rumble', 0.74), sound(60, 'mythic_thunder', 0.72), orbit(21, 79, '#8249E4', 15, 137, -91, 70, 206, 641, -26),
    bolt(59, [141, 183, -37], [92, -54, -44], '#AD78FE', 0.89), scatter(67, 'ember', [71, 24], 107, '#FC6B29', 13, 59)),

  kenshiro: act(98, view(0, 18, -16, 32, -1, 11, 22), ({ model, group, move, turn, spark, floor }) => {
    // Seven points of pressure stay lit until a single beat collapses
    // the whole stone practice dummy.
    const dummy = model(0, 149, [0, floor + 11, -8], [0, -36, 0], 22, 38);
    dummy.contact([0, -10, 0], 59, 52, 0.89);
    dummy.rod('#494558', [0, -9, 0], [0, 57, 0], 29, 21);
    for (let i = 0; i < 6; i++) {
      const row = group(dummy.root, [0, 58 + i * 19, 0]);
      const w = i === 5 ? 54 : 51 + i * 13;
      dummy.box('#958178', [0, 0, 0], [w, 19, 38], row);
      dummy.box('#665A5B', [0, 7, 0], [w + 1, 2, 41], row);
      move(row, 72 + i, 43, [(i % 2 ? 31 : -31) * i, 16 * i, -92], 'power1.in');
      turn(row, 73 + i, 44, [41 * i, 155, 73]);
    }
    const crown = group(dummy.root, [0, 189, 0]);
    dummy.part(new THREE.DodecahedronGeometry(26, 0), '#A08E79', [0, 0, 0], crown);
    move(crown, 75, 43, [-76, 283, -65], 'power1.in');
    const points = [[-33, 134], [-14, 127], [1, 113], [23, 111], [24, 94], [3, 89], [-12, 107]];
    points.forEach(([x, y], i) => {
      const t = 21 + i * 7;
      const spot = dummy.ball('+#FF3825', [x, y, -19], [4, 4, 4]);
      move(spot, t, 3, [x, y, 22]);
      move(spot, 73, 12, [x * 4, y, -77]);
      spark(spot, t + 2, [0, 0, 1], '#FF462A', 0.24);
    });
    turn(dummy.mount, 3, 51, [3, 9, -1]);
    move(dummy.mount, 82, 44, [0, floor - 115, -11]);
  },
    foley(21, 'wood', -8, 0.36, -0.17), foley(31, 'wood', -6, 0.32, 0.2), foley(43, 'wood', -3, 0.3, -0.08),
    foley(55, 'wood', -1, 0.3, 0.16), foley(74, 'rubble', 3, 0.31),
    sound(22, 'clash_hit', 1.65), sound(43, 'clash_hit', 1.49), sound(65, 'clash_hit', 1.24), sound(75, 'clash_crack', 0.72),
    pulse(75, [0, 9, -4], 143, '#F53D34'), fan(76, 'stone', [0, -9, -37], 96, 266, 136, '#A88167', 17)),

  meruem: act(106, view(0, -22, -9, 32, 1, -8, 18, 19), ({ model, group, move, turn, spark, trail }) => {
    // A black rose opens under the royal crown. White and black stones
    // take opposite paths, then come to rest together.
    const crown = model(0, 168, [0, 67, -39], [19, 31, -8], 22, 39);
    crown.ring('*#C4903E', [0, 0, 0], 53, 7).rotation.x = Math.PI / 2;
    for (let i = 0; i < 9; i++) {
      const branch = group(crown.root, [0, 0, 0], [0, 40 * i, 0]);
      crown.cut('*#E4BD75', [0, 17, 53], [[-19, 0], [0, 45], [19, 0]], 4, branch);
      crown.gem('*#399773', [0, 17, 57], [7, 11, 4], branch);
      const petal = group(branch, [0, -14, 12], [0, 0, 0]);
      crown.ball('#381C39', [0, 37, 4], [19, 48, 9], petal);
      crown.gem('#A7334A', [0, 44, 13], [7, 34, 3], petal);
      turn(petal, 23 + i * 3, 41, [109, -22, 0]);
      move(petal, 79 + i, 51, [0, -147, 143], 'power1.in');
    }
    move(crown.mount, 0, 43, [0, 9, -21], 'power2.out');
    turn(crown.mount, 2, 81, [-7, -113, 1]);
    move(crown.mount, 72, 54, [0, 158, -139]);
    for (const s of [-1, 1]) {
      const piece = model(46, 194, [s * 159, s * 47, -38], [1, 0, 12], 17, 41);
      piece.rod(s > 0 ? '#D8CBB7' : '*#2C1C30', [0, -7, 0], [0, 7, 0], 21, 21);
      piece.ring('*#B08958', [0, 7, 0], 16, 1.6).rotation.x = Math.PI / 2;
      turn(piece.root, 48, 42, [65, 81, 57]);
      move(piece.mount, 45, 44, [s * 22, -32, 26]);
      spark(piece.root, 90, [-s * 21, 0, 0], '#FFD685', 0.34);
      move(piece.mount, 92, 48, [s * 22, -91, 21], 'bounce.out');
      turn(piece.root, 91, 48, [0, 22, 0]);
      trail(piece.root, 48, 87, '#74CBB0', 3);
    }
  },
    foley(22, 'cloth', -2, 0.27), foley(46, 'wood', 2, 0.34, -0.29), foley(72, 'wood', 4, 0.34, 0.32), foley(90, 'glass', 4, 0.15),
    sound(29, 'mythic_wings', 0.68, 0.27), sound(73, 'mythic_void', 1.3, 0.27), sound(91, 'mythic_coin', 0.83),
    scatter(81, 'feather', [0, 19, -11], 38, '#601730', 22, 357), pulse(93, [0, -33, -29], 94, '#C7D994')),

  'shao-kahn': act(96, view(0, -19, -6, 33, -1, -6, 19, 37), ({ model, group, move, turn, spark, floor }) => {
    const throne = model(0, 189, [0, floor - 97, -86], [0, 44, 0], 24, 58);
    throne.contact([0, 0, 21], 147, 84, 0.86);
    throne.box('#592425', [0, 42, 0], [92, 33, 71]);
    throne.box('#581C1D', [0, 103, -25], [97, 142, 17]);
    for (let j = 0; j < 3; j++) throne.box('*#634642', [0, 6 + j * 12, 0], [184 - j * 23, 12, 139 - j * 21]);
    for (const s of [-1, 1]) {
      throne.box('*#876036', [s * 51, 56, 4], [17, 47, 74]);
      throne.rod('*#B38343', [s * 53, 63, -24], [s * 53, 191, -24], 9, 6);
      throne.gem('*#FFCA62', [s * 53, 192, -24], [13, 27, 8]);
      throne.ball('#D4BA8A', [s * 50, 81, 41], [15, 17, 12]);
      for (const q of [-1, 1]) throne.ball('#241416', [s * 50 + q * 6, 81, 52], [4, 5, 2]);
      const banner = group(throne.root, [s * 56, 166, -36], [0, 85, 0]);
      throne.rod('*#BC925D', [0, 0, 0], [s * 84, 0, 0], 3, 3, banner);
      throne.cut('#981A24', [s * 45, -64, 0], [[-36, 0], [36, 0], [36, -103], [0, -128], [-36, -103]], 3, banner);
      throne.ring('*#D6A442', [s * 45, -48, 3], 24, 3, banner);
      throne.gem('*#C59956', [s * 45, -48, 4], [9, 23, 3], banner);
      turn(banner, 28 + s * 4, 31, [7, s * -13, s * 6], 'back.out(1.47)');
      spark(banner, 63, [s * 45, -48, 8], '#EA9A36', 0.41);
    }
    move(throne.mount, 3, 37, [0, floor, -78], 'power3.out');
    turn(throne.mount, 6, 48, [0, -9, 0]);
    move(throne.mount, 72, 83, [0, floor - 29, -214]);
  },
    foley(14, 'drum', -7, 0.32), foley(47, 'wing', -8, 0.24), foley(72, 'hammer', -7, 0.39),
    sound(9, 'mythic_rumble', 0.57), sound(45, 'mythic_wings', 0.85), sound(72, 'clash_hit', 0.74),
    fire(53, 52, '#FF6118', 24, [-129, -86], [-132, -18], [-166, 54]), fire(57, 48, '#FF7321', 21, [124, -91], [136, -11], [162, 46]),
    shock(71, 0.84, '#CF8633')),

  radahn: act(98, view(0, -9, -18, 19, 6, -7, 24), ({ model, group, move, turn, spark, trail }) => {
    const swords = model(0, 165, [0, 2, -37], [0, 41, 12], 17, 47);
    for (const s of [-1, 1]) {
      const blade = group(swords.root, [s * 138, -129, 0], [7, -s * 18, s * 9]);
      swords.rod('#674337', [0, -43, 0], [0, 5, 0], 6, 6, blade);
      swords.gem('*#DB9D44', [0, -43, 0], [10, 14, 11], blade);
      swords.rod('*#D6A55B', [-27, 1, 0], [27, 1, 0], 6, 6, blade);
      swords.cut('*#423543', [-s * 14, 63, 0], [[s * 17, 0], [s * 11, 61], [-s * 6, 113], [-s * 47, 132],
        [-s * 21, 86], [-s * 28, 17], [-s * 9, 0]], 11, blade);
      swords.tube('*#D5A452', 2, [[s * 10, 4, 7], [s * 7, 49, 7], [-s * 4, 98, 7], [-s * 37, 127, 7]], blade);
      swords.gem('*#C6984D', [-s * 3, 28, 6], [9, 20, 3], blade);
      move(blade, 3, 41, [s * 31, -42, 3], 'power2.out');
      turn(blade, 15, 31, [2, 0, s * 31], 'power2.in');
      spark(blade, 48, [0, 39, 11], '#BB6FF5', 0.73);
      turn(blade, 56, 46, [14, -s * 26, -s * 105], 'power3.inOut');
      move(blade, 68, 51, [s * 99, -13, -88]);
      trail(group(blade, [-s * 36, 125, 0]), 39, 112, '#AA5DFC', 10);
    }
    turn(swords.mount, 0, 62, [-12, 0, 0]);
    const sky = model(12, 184, [0, 21, -133], [37, 0, 0], 26, 34);
    for (let i = 0; i < 13; i++) {
      const spoke = group(sky.root, [0, 0, 0], [0, 0, i * 360 / 13]);
      const rock = sky.part(new THREE.DodecahedronGeometry(7 + i % 4 * 3), '*#79546D', [0, 153, 0], spoke);
      move(rock, 13 + i * 2, 43 - i, [0, 94, 0]);
      move(rock, 69, 47, [0, 241, -61], 'power2.in');
    }
    turn(sky.root, 12, 49, [0, 0, -73], 'power2.out');
    turn(sky.root, 74, 54, [0, 0, -344], 'power1.in');
  },
    foley(26, 'steel', -9, 0.31, -0.31, 0.21), foley(42, 'steel', -7, 0.27, 0.26, -0.28), foley(77, 'surge', -9, 0.26),
    sound(13, 'mythic_charge', 0.74), sound(45, 'mythic_sword_draw', 0.72), sound(78, 'mythic_rumble', 1.18),
    bolt(49, [-97, 67, -29], [33, 51, -29], '#945EE1'), pulse(73, [0, 29, -56], 163, '#824DE3')),

  hulk: act(82, view(0, 18, -17, 32, -4, 18, 12), ({ model, group, move, turn, size, spark, trail }) => {
    const shackles = model(0, 132, [0, 8, -29], [0, -36, 15], 17, 31);
    for (const s of [-1, 1]) {
      const wrist = group(shackles.root, [s * 63, 0, 0], [0, 0, -s * 18]);
      shackles.rod('#52832E', [0, -123, 0], [0, 0, 0], 26, 19, wrist);
      shackles.box('#52892B', [0, 31, 0], [59, 49, 38], wrist);
      for (let i = 0; i < 4; i++) {
        const finger = group(wrist, [i * 15 - 22, 49, 8]);
        shackles.ball('#629F39', [0, 0, 0], [9, 13, 15], finger);
        shackles.box('#5B9C32', [0, -7, 13], [14, 27, 16], finger);
      }
      shackles.ball('#478827', [-s * 16, 23, 22], [24, 11, 13], wrist).rotation.z = -s * 0.51;
      const cuff = group(wrist, [0, -9, 0]);
      shackles.rod('*#494359', [0, -17, 0], [0, 16, 0], 33, 33, cuff);
      for (const y of [-15, 13]) shackles.ring('*#B9AEB3', [0, y, 0], 33, 3, cuff).rotation.x = Math.PI / 2;
      shackles.box('+#C6321B', [0, 0, 33], [21, 6, 2], cuff);
      const link = shackles.ring('*#817D83', [s * 12, -9, 0], 13, 4);
      link.rotation.x = s * 0.7;
      move(wrist, 11, 26, [s * 49, -19, 0]);
      size(wrist, 14, 34, [1.32, 1.13, 1.21]);
      move(wrist, 40, 28, [s * 123, 21, 12], 'power3.inOut');
      turn(wrist, 42, 33, [-17, s * 24, -s * 49]);
      move(link, 49, 49, [s * 145, s * 116, -72], 'power1.out');
      turn(link, 49, 42, [114, 39, s * 227]);
      trail(link, 47, 92, '#C7FF43', 6);
      spark(link, 49, [0, 0, 6], '#AEFF57', 0.72);
    }
    turn(shackles.mount, 0, 46, [0, 7, 0]);
    move(shackles.mount, 71, 44, [0, -85, -149]);
  },
    foley(16, 'chain', -8, 0.35, -0.34), foley(25, 'chain', -5, 0.29, 0.3), foley(50, 'steel', -8, 0.43),
    foley(61, 'land', -6, 0.33),
    sound(14, 'mythic_rumble', 0.72), sound(50, 'clash_crack', 0.59), sound(60, 'mythic_punch', 0.88),
    pulse(49, [0, -4, 7], 147, '#95F145'), scatter(53, 'spark', [0, -7], 97, '#DEE4BD', 23, 243), fan(59, 'steel', [1, -18, -31], 85, 292, 92, '#777386', 7)),

  invincible: act(88, view(0, -16, -16, 29, 6, -8, 24), ({ model, group, move, turn, size, spark, trail }) => {
    // The impossible game of catch. The close seams of the ball shrink
    // into an orbital trail, then return to the same point above the globe.
    const ball = model(0, 144, [0, 6, 21], [-6, -11, 12], 13, 27);
    ball.ball('#E0D9C6', [0, 0, 0], [42, 42, 42]);
    for (const s of [-1, 1]) {
      ball.tube('#A31822', 1.36, Array.from({ length: 25 }, (_, j) => {
        const a = j * Math.PI / 12;
        return [s * 24, 35 * Math.cos(a), 35 * Math.sin(a)];
      }), ball.root, true);
      for (let i = 0; i < 13; i++) {
        const stitch = group(ball.root, [24 * s, 0, 0], [i * 360 / 13, 0, 0]);
        ball.rod('#A91C2B', [-4, 37, 1], [4, 32, -1], 1, 1, stitch);
      }
    }
    const earth = model(14, 122, [0, 3, -114], [7, -39, -19], 24, 33);
    earth.ball('#1C63AE', [0, 0, 0], [59, 59, 59]);
    for (let i = 0; i < 9; i++) {
      const arc = group(earth.root, [0, 0, 0], [47 * Math.sin(i * 6.7), i * 57, i * 17]);
      earth.part(new THREE.DodecahedronGeometry(1), '#53A366', [0, 0, 54], arc).scale.set(27, 21, 9);
    }
    turn(earth.root, 0, 121, [0, 127, 0], 'none');
    turn(ball.root, 1, 103, [237, 358, 119], 'none');
    size(ball.root, 20, 19, 0.21);
    move(ball.mount, 17, 18, [105, 38, -57], 'power1.inOut');
    move(ball.mount, 35, 18, [0, 39, -208], 'none');
    move(ball.mount, 53, 14, [-111, -21, -71], 'none');
    move(ball.mount, 67, 21, [-3, -13, 46], 'power1.in');
    trail(ball.root, 23, 89, '#FFCD0B', 7);
    spark(ball.root, 84, [0, 0, 43], '#FFE561', 0.83);
    move(ball.mount, 88, 23, [191, 131, -32], 'power1.out');
    size(ball.root, 74, 26, 0.67);
  },
    foley(16, 'knock', 6, 0.35, -0.22, 0.38), foley(41, 'cloth', 9, 0.29, 0.47, -0.45), foley(84, 'knock', 2, 0.34, -0.43, 0.06),
    sound(16, 'mythic_punch', 1.27), sound(53, 'card_whoosh', 1.5), sound(85, 'clash_hit', 1.36),
    pulse(86, [0, -14, 19], 145, 'gold'), scatter(89, 'star', [1, -14, 11], 134, '#FFCC0E', 12, 133)),

  lobo: act(91, view(0, -17, -11, 28, -6, -18, 19), ({ model, group, move, turn, spark, trail }) => {
    // Chrome space chopper. A skull on the fairing and three pairs of
    // exhausts distinguish the hovering bike from a road machine.
    const bike = model(0, 143, [-188, 54, -91], [0, -64, 21], 19, 21);
    bike.rod('*#595963', [-98, -6, 0], [79, 0, 0], 24, 33);
    bike.ball('*#231B26', [-23, 14, 0], [44, 21, 22]);
    bike.rod('*#9CA5B6', [18, -9, 0], [17, 41, 0], 4, 3);
    bike.rod('*#CECAC5', [17, 41, -48], [17, 41, 48], 4);
    for (let j = -1; j <= 1; j++) for (const s of [-1, 1]) {
      const z = s * 24;
      bike.rod('*#938899', [-99 + j * 12, j * 16, z], [-36, j * 16, z], 8, 6);
      const jet = bike.rod('+#EC3C19', [-99 + j * 12, j * 16, z], [-129 + j * 10, j * 18, z], 7, 0.3);
      if (j === 0) trail(jet, 8, 117, '#CA4B2D', 11);
    }
    const skull = group(bike.root, [85, 6, 0], [0, 77, 0]);
    bike.ball('#D9D5C9', [0, 0, 0], [31, 31, 23], skull);
    bike.box('#CDC1B1', [0, -23, 8], [31, 24, 18], skull);
    for (const s of [-1, 1]) {
      bike.ball('#291F2A', [s * 13, 0, 21], [11, 9, 5], skull);
      bike.gem('+#EC0111', [s * 13, -1, 26], [5, 4, 2], skull);
      bike.rod('*#D6C1AE', [s * 21, 6, 0], [s * 54, 46, -21], 11, 1, skull);
      spark(skull, 37 + s * 5, [s * 13, 2, 27], '#F21A20', 0.49);
    }
    move(bike.mount, 3, 43, [-23, 11, -9], 'power2.out');
    turn(bike.mount, 9, 36, [-14, -52, -13]);
    turn(bike.mount, 46, 38, [13, 14, 28]);
    move(bike.mount, 49, 63, [261, 161, -141], 'power2.in');
  },
    foley(4, 'bike', -3, 0.33, -0.43, 0.31), foley(36, 'chain', -5, 0.25, 0.27), foley(65, 'fire', 6, 0.26, 0.34, -0.32),
    sound(8, 'mythic_drill', 0.78), sound(65, 'mythic_explosion', 1.06, 0.23),
    scatter(54, 'smoke', [-106, 19], 176, '#878390', 13, 61), fire(66, 39, '#F14D23', 22, [-179, -41], [-56, -9], [66, 43], [175, 119])),

  'omni-man': act(96, view(0, 13, -5, 21, -1, 9, 17), ({ model, group, move, turn, spark, trail }) => {
    const rock = model(0, 169, [0, 42, -169], [33, 48, 0], 31, 37);
    // Each fragment starts at its own position in the asteroid. The
    // impact parts the rock from the inside in a growing cone.
    for (let i = 0; i < 21; i++) {
      const a = i * 2.4, r = 53 * Math.sqrt(i / 21);
      const x = r * Math.cos(a), y = r * Math.sin(a);
      const shard = group(rock.root, [x, y, 13 * Math.sin(i * 3.18)], [i * 47, i * 21, i * 17]);
      rock.part(new THREE.DodecahedronGeometry(22 + i % 4 * 3), i % 3 ? '#76675E' : '#987D6F', [0, 0, 0], shard);
      const t = 47 + Math.floor(r / 5);
      move(shard, t, 61, [(r + 203) * Math.cos(a), (r + 161) * Math.sin(a), i % 3 * 84 - 71], 'power2.out');
      turn(shard, t, 81, [i * 33, i * 53, -131]);
      if (i % 5 === 0) trail(shard, t, t + 38, '#F8AC59', 6);
    }
    move(rock.mount, 3, 42, [0, 7, -37], 'power1.in');
    turn(rock.mount, 0, 59, [4, 11, -34]);
    const streak = model(32, 113, [-179, 148, -97], [0, 0, 51], 8, 14);
    streak.gem('+#FF2413', [0, 0, 0], [6, 67, 6]);
    move(streak.mount, 33, 15, [0, 13, -26], 'power1.in');
    spark(streak.root, 49, [0, 0, 31], '#FFB98D', 1.21);
    move(streak.mount, 49, 33, [169, -88, 3], 'power2.out');
    trail(streak.root, 35, 82, '#E8241B', 12);
  },
    foley(39, 'gust', 6, 0.31, 0.44, 0), foley(49, 'rubble', -4, 0.37), foley(65, 'land', -9, 0.21),
    sound(7, 'mythic_rumble', 0.62), sound(48, 'clash_crack', 0.72), sound(61, 'mythic_explosion', 0.81),
    pulse(50, [0, 7, -22], 183, '#FFC189'), scatter(51, 'smoke', [0, 6, -68], 39, '#8A766E', 23, 360),
    fan(54, 'ray', [0, 14, -66], 0, 360, 201, '#F85937', 18)),

  raoh: act(107, view(0, -17, -9, 24, 4, -14, 11), ({ model, group, move, turn, spark, trail, floor }) => {
    const steed = model(0, 157, [-172, floor + 61, -81], [0, -21, 0], 24, 29);
    steed.contact([0, -36, 0], 94, 51, 0.86);
    steed.ball('#241D25', [0, 0, 0], [59, 27, 24]);
    steed.rod('#211C26', [37, 7, 0], [48, 57, 0], 25, 16);
    steed.ball('#38313B', [53, 52, 0], [22, 18, 17]);
    steed.rod('#302B34', [62, 54, 0], [86, 35, 0], 15, 11);
    steed.ring('*#D6A036', [74, 44, 0], 14, 2).rotation.y = 0.94;
    steed.box('#8F1427', [0, 15, 0], [54, 21, 54]);
    steed.tube('#18151B', 8, [[-42, 9, 0], [-71, 0, 0], [-88, -21, 0], [-112, -15, 0]]);
    for (let i = 0; i < 6; i++) steed.gem('#17131C', [30 - i * 4, 57 - i * 8, 0], [22, 9, 11]).rotation.z = 0.43;
    for (const s of [-1, 1]) {
      steed.gem('#211C2A', [47, 71, 10 * s], [6, 14, 4]);
      steed.gem('+#EA3214', [58, 55, 16 * s], [4, 2, 1]);
      steed.gem('*#FFCA62', [0, 10, 28 * s], [14, 21, 2]);
      steed.tube('#BA8639', 1.4, [[73, 41, 12 * s], [47, 24, 19 * s], [17, 35, 14 * s]]);
      for (const j of [-1, 1]) {
        const leg = group(steed.root, [j * 33, -5, s * 12], [0, 0, j * s * 32]);
        steed.rod('#31262E', [0, 0, 0], [0, -26, 0], 11, 6, leg);
        const hoof = group(leg, [0, -26, 0]);
        steed.rod('#211E27', [0, 0, 0], [0, -26, 0], 6, 4, hoof);
        steed.box('*#C49756', [2, -26, 0], [16, 8, 12], hoof);
        steed.contact([2, -30, 0], 21, 16, 0.89, hoof);
        // The trailing foot lifts first. The suspended pose has the
        // four feet gathered under the body, then the hind pair land.
        const lead = s < 0 ? 0 : 5;
        const fore = j === 1;
        turn(leg, lead, 11, [0, 0, fore ? -13 : -42]);
        turn(hoof, lead, 11, [0, 0, fore ? -12 : 27]);
        turn(leg, 11 + lead, 10, [0, 0, fore ? 3 : 55]);
        turn(hoof, 11 + lead, 10, [0, 0, fore ? -67 : -32]);
        turn(leg, 21 + lead, 11, [0, 0, fore ? 52 : 21]);
        turn(hoof, 21 + lead, 11, [0, 0, fore ? -34 : -16]);
        turn(leg, 32 + lead, 13, [0, 0, fore ? 22 : -37]);
        turn(hoof, 32 + lead, 13, [0, 0, fore ? -25 : 31]);
        turn(leg, 51 + lead, 20, [0, 0, fore ? 61 + s * 8 : -17]);
        turn(hoof, 52 + lead, 19, [0, 0, fore ? -72 : 3]);
        turn(leg, 76 + lead, 17, [0, 0, s * 8]);
        turn(hoof, 76 + lead, 17, [0, 0, 0]);
        turn(leg, 103 + lead, 23, [0, 0, fore ? 42 : -37]);
        turn(hoof, 103 + lead, 23, [0, 0, fore ? -21 : 18]);
        if (j === 1) trail(hoof, 73, 96, '#DEA349', 3);
      }
    }
    move(steed.mount, 0, 12, [-136, floor + 61, -53], 'none');
    move(steed.mount, 12, 12, [-88, floor + 69, -23], 'sine.out');
    move(steed.mount, 24, 11, [-46, floor + 61, -9], 'sine.in');
    move(steed.mount, 35, 11, [-17, floor + 61, -9], 'power1.out');
    turn(steed.root, 0, 21, [-3, 0, -4]);
    turn(steed.root, 21, 21, [2, 0, 3]);
    turn(steed.root, 42, 15, [0, 0, 0]);
    turn(steed.mount, 40, 31, [0, -37, 32]);
    move(steed.mount, 46, 26, [-27, floor + 78, 3]);
    turn(steed.mount, 73, 22, [0, -33, 0], 'power2.in');
    move(steed.mount, 73, 22, [-18, floor + 61, 0], 'power2.in');
    spark(steed.root, 95, [33, -56, 9], '#E49835', 0.76);
    move(steed.mount, 95, 43, [229, floor + 77, -101], 'power2.in');
  },
    foley(9, 'hoof', -1, 0.42, -0.44), foley(16, 'hoof', 2, 0.29, -0.34), foley(34, 'hoof', -3, 0.43, -0.19),
    foley(43, 'hoof', 1, 0.36, -0.04), foley(94, 'hoof', -6, 0.53, 0.12),
    sound(9, 'clash_hit', 0.7), sound(36, 'clash_hit', 0.81), sound(94, 'mythic_punch', 0.61),
    shock(95, 1.1, 'gold', 13), scatter(96, 'smoke', [13, -91, 24], 173, '#AB9071', 17, 91)),

  'pain-nagato': act(99, view(0, 14, -19, 17, 0, 9, 12), ({ model, group, move, turn, size, spark, trail }) => {
    const star = model(0, 167, [0, 77, -91], [4, 0, 0], 19, 43);
    star.ball('#110D18', [0, 0, 0], [28, 28, 28]);
    star.ring('+#DA1C2A', [0, 0, 0], 29, 1.9);
    move(star.mount, 0, 69, [0, 24, -23], 'power2.out');
    for (let i = 0; i < 22; i++) {
      const spoke = group(star.root, [0, 0, 0], [0, i % 2 ? -27 : 21, i * 137]);
      const rock = group(spoke, [0, 247 + i * 6, 0]);
      const t = 13 + (i * 13) % 39;
      if (i % 5) star.part(new THREE.DodecahedronGeometry(14 + i % 4 * 3), '#5C5159', [0, 0, 0], rock);
      else {
        star.box('#917862', [0, 0, 0], [26, 23, 24], rock);
        star.cut('#953932', [0, 17, 0], [[-19, 0], [0, 13], [19, 0]], 32, rock);
      }
      move(rock, t, 26, [0, 49 + i % 3 * 11, 0], 'power2.in');
      turn(rock, t, 41, [i * 37, 138, 29 * i]);
      move(rock, 82 + i % 11, 45, [0, 266, 9 * i], 'power1.in');
      if (i % 4 === 1) trail(rock, t, t + 31, '#9E82B5', 3);
    }
    turn(star.root, 16, 104, [0, 0, -67]);
    spark(star.root, 81, [0, 0, 36], '#A83D74', 0.81);
    size(star.root, 66, 14, 0.81);
    size(star.root, 81, 26, 1.44);
    move(star.mount, 83, 49, [0, 139, -151]);
  },
    foley(8, 'surge', -9, 0.25, 0.33, -0.31), foley(44, 'rubble', -6, 0.31, -0.44, 0.09), foley(81, 'land', -6, 0.33),
    sound(11, 'mythic_void', 1.16), sound(53, 'mythic_rumble', 0.66), sound(82, 'mythic_explosion', 0.77),
    orbit(27, 45, '#BA8EDD', 7, 104, -31, 119, -64, 311, 11), pulse(82, [0, 16, -24], 207, '#E6C7FC'),
    scatter(88, 'smoke', [0, 17, -13], 13, '#927E87', 23, 343)),

  garou: act(82, view(0, -25, -13, 23, 5, -17, -19), ({ model, group, move, turn, spark, trail, floor }) => {
    const boulder = model(0, 144, [0, floor + 53, -11], [11, 19, 0], 23, 46);
    boulder.contact([0, -52, 0], 87, 67, 0.89);
    for (let i = 0; i < 9; i++) {
      const shard = group(boulder.root, [Math.cos(i * 2.4) * i * 5, Math.sin(i * 2.4) * i * 6, 9 * (i % 3)]);
      boulder.part(new THREE.DodecahedronGeometry(35 + i % 3 * 7), i % 2 ? '#645E63' : '#87868B', [0, 0, 0], shard);
      const t = 54 + i;
      move(shard, t, 49, [159 * Math.cos(i * 2.4), 68 + 135 * Math.sin(i * 2.4), -97 - i * 6], 'power1.out');
      turn(shard, t, 49, [-139, 94, 41 * i]);
    }
    for (const s of [-1, 1]) {
      const arc = group(boulder.root, [0, 11, 0], [16, 12, 180 * s]);
      const fist = group(arc, [s * 89, 11, 0]);
      boulder.ball('#C99674', [0, 0, 0], [15, 18, 17], fist);
      boulder.rod('#243B51', [0, 6, 0], [s * 16, 72, -28], 12, 19, fist);
      for (let j = 0; j < 4; j++) boulder.ball('#DAA079', [-9 + j * 6, -8, 13], [4, 9, 4], fist);
      turn(arc, 5, 47, [14, 7, 0], 'power1.inOut');
      move(fist, 37, 19, [s * 34, 17, 43], 'power2.in');
      spark(fist, 56, [0, 0, 11], '#99F7FF', 0.62);
      move(fist, 57, 31, [s * 156, 99, -41], 'power2.out');
      trail(fist, 9, 83, '#61B9EF', 11);
    }
    move(boulder.mount, 53, 58, [0, -97, -68]);
  },
    foley(8, 'splash', -1, 0.25, -0.23, 0.21), foley(41, 'cloth', 4, 0.27, 0.27, -0.22), foley(55, 'rubble', 1, 0.28),
    sound(19, 'vfx_stealth', 1.14), sound(56, 'clash_crack', 0.73),
    pulse(56, [0, -27, -6], 122, '#83F0F7'), scatter(58, 'shard', [2, -48], 87, '#AAB9C4', 21, 230)),

  // A shield within folded wings. The wrist follows the shoulder on
  // recovery. Each row of coverts hides the bases of the flight feathers.
  albedo: act(105, view(0, -17, -8, 24, 3, -11, 16), ({ model, group, move, turn, spark, trail, narrow }) => {
    const aegis = model(0, 159, [0, -13, -17], [7, 51, -17], 23, 41);
    const shield = group(aegis.root);
    aegis.cut('*#C6A15B', [0, 0, 0], [[0, 61], [47, 42], [31, -27], [0, -69], [-31, -27], [-47, 42]], 11, shield);
    aegis.cut('#29243E', [0, 0, 7], [[0, 56], [40, 38], [25, -24], [0, -59], [-25, -24], [-40, 38]], 6, shield);
    aegis.ring('*#D6BD92', [0, 8, 11], 23, 2, shield);
    aegis.gem('*#FFB026', [0, 9, 15], [12, 24, 4], shield);
    aegis.gem('#271823', [0, 9, 19], [2, 15, 2], shield);
    for (const s of [-1, 1]) {
      const arm = group(aegis.root, [s * 27, -16, -24], [0, 0, -s * 61]);
      const wrist = group(arm, [s * 37, 43, 0], [0, 0, s * 67]);
      aegis.tube('#302540', 8, [[0, 0, 0], [s * 21, 21, -6], [s * 37, 43, 0]], arm);
      aegis.tube('#251833', 6, [[0, 0, 0], [s * 37, 13, 0], [s * 75, 12, 0]], wrist);
      for (let j = 0; j < 11; j++) {
        const outer = j >= 5;
        const x = outer ? 9 * (j - 5) : 6 * j;
        const plume = group(outer ? wrist : arm, [s * x, outer ? 4 : x + 7, -j], [0, 0, -s * 149]);
        const length = outer ? 78 + (j - 5) * 5 : 51 + 4 * j;
        aegis.cut(j % 2 ? '#211832' : '#1D1A35', [0, length * 0.47, 0],
          [[0, 0], [s * 12, 16], [s * 9, length * 0.76], [-s * 5, length], [-s * 12, length * 0.58], [-s * 7, 11]], 4, plume);
        aegis.rod('*#65568A', [0, 1, 3], [0, length * 0.89, 3], 1, 0.2, plume);
        aegis.ball('#3F3054', [0, 14, 6], [11, 24, 4], plume);
        turn(plume, 28 + 2 * j, 27, [7, s * 6, -s * (134 - j * 7)], 'power2.out');
      }
      turn(arm, 13, 39, [8, -s * 17, s * 17], 'power2.out');
      turn(wrist, 21, 45, [11, s * 27, -s * 13], 'power2.out');
      turn(arm, 68, 34, [43, s * 21, -s * 39]);
      turn(wrist, 76, 33, [4, -s * 61, s * 27]);
      move(arm, 85, 49, [s * 116, 87, -101], 'power1.in');
      trail(wrist, 64, 121, '#A67BDC', 6);
      aegis.tube('#E1DACE', 5, [[s * 22, 38, 6], [s * 45, 59, 0], [s * 36, 79, -8], [s * 16, 86, 0]], shield);
    }
    move(aegis.mount, 7, 54, [0, 1, -3 - 44 * narrow]);
    turn(aegis.mount, 3, 54, [-5, -6, -2]);
    spark(shield, 61, [3, 7, 22], '#FFB245', 0.48);
    turn(shield, 78, 42, [27, 159, -13]);
    move(shield, 76, 43, [0, -149, -99], 'power2.in');
  },
    foley(19, 'wing', -5, 0.37, -0.37), foley(29, 'wing', -3, 0.34, 0.39), foley(66, 'wing', -8, 0.32),
    foley(84, 'steel', -8, 0.23),
    sound(31, 'mythic_wings', 0.69, 0.43), sound(69, 'vfx_shadow', 1.31),
    scatter(73, 'feather', [-86, 22], 124, '#302249', 18, 123), scatter(76, 'feather', [91, 39], 26, '#55386B', 19, 151),
    pulse(91, [0, 17, -76], 143, '#F7E2B9')),

  'toguro-minore': act(90, view(0, 16, -14, 29, 1, 13, -24), ({ model, group, move, turn, size, spark, floor, narrow }) => {
    const weights = model(0, 153, [0, floor + 44, -7], [0, -38, 0], 14, 34);
    for (const s of [-1, 1]) {
      const bar = group(weights.root);
      weights.rod('*#AFB2AF', [0, 0, 0], [s * 141, 0, 0], 6, 6, bar);
      weights.rod('#29312E', [s * 22, 0, 0], [s * 49, 0, 0], 8, 8, bar);
      const grip = group(bar, [s * 35, -28, 54], [21, 180, 0]);
      grip.scale.set(0.001, 0.001, 0.001);
      const fist = weights.grip(grip, '#AE6749', '#D18A68');
      fist.root.scale.set(-s * 117, 117, 117);
      size(grip, 12, 14, 1);
      move(grip, 12, 16, [s * 35, -3, 14], 'power2.out');
      turn(grip, 15, 13, [0, 180, 0]);
      fist.curl(21, 12, 0.844, 0.009, 0.79);
      fist.curl(61, 13, 0.19, 0.14, 0.29);
      size(grip, 64, 18, 0.001);
      for (let j = 0; j < 3; j++) {
        const x = s * (8 + 4 * j);
        weights.ring('*#787D77', [x, 0, 0], 6.1, 0.65, bar).rotation.y = Math.PI / 2;
        const edge = weights.rod('*#B5B7A2', [0, -4 + 4 * j, 0], [-s * (8 - j), -4 + 4 * j, 0], 2.45, 0.31, bar);
        edge.scale.x = 0.001;
        size(edge, 56, 6, 1);
      }
      weights.rod('*#BBCBB7', [s * 60, 0, 0], [s * 68, 0, 0], 14, 12, bar);
      for (let j = 0; j < 4; j++) {
        const x = 68 + 14 * j, r = 43 - j * 4;
        const plate = group(bar, [s * 171, 0, 0]);
        if (j < 2) weights.contact([s * 6.5, -r, 0], 24, 43, 0.79, plate);
        weights.rod(j % 2 ? '*#333E37' : '*#343137', [0, 0, 0], [s * 13, 0, 0], r, r, plate);
        weights.ring('*#7E9370', [s * 14, 0, 0], r * 0.75, 2, plate).rotation.y = Math.PI / 2;
        weights.ring('*#829584', [s * 6.5, 0, 0], r, 1.5, plate).rotation.y = Math.PI / 2;
        if (j === 3) weights.print((c, w, h) => {
          c.fillStyle = '#FBD683';
          c.font = 'bold ' + h * 0.88 + 'px sans-serif';
          c.textAlign = 'center';
          c.fillText('45 KG', w / 2, h * 0.86, w);
        }, [s * 14, 14, 0], 25, 11, plate).rotation.y = s * Math.PI / 2;
        move(plate, 1 + j * 7, 14, [s * x, 0, 0], 'power2.in');
        move(plate, 61 + j * 3, 45, [s * (116 + 29 * j), (j % 2 ? 99 : -87) + j * 14, j * 11], 'power2.out');
        turn(plate, 62 + j * 3, 47, [s * 124, s * 132, s * 24]);
      }
      spark(bar, 34, [s * 99, 32, 0], '#B9CE87', 0.51);
      turn(bar, 37, 10, [0, 0, s * -6], 'power2.out');
      turn(bar, 47, 7, [0, 0, s * 3]);
      turn(bar, 54, 14, [0, 0, s * -23], 'power3.out');
      move(bar, 65, 53, [s * 122, 18, -38]);
    }
    turn(weights.mount, 10, 48, [0, 3, 0]);
    move(weights.mount, 33, 23, [0, 31, -59 * narrow], 'power3.out');
    move(weights.mount, 62, 43, [0, 163, -87], 'power2.in');
  },
    foley(15, 'hammer', -6, 0.31, -0.24), foley(22, 'hammer', -4, 0.27, 0.26), foley(29, 'hammer', -7, 0.31, -0.26),
    foley(36, 'hammer', -8, 0.32, 0.26), foley(57, 'steel', -9, 0.3),
    sound(15, 'clash_hit', 0.77), sound(33, 'clash_hit', 0.68), sound(55, 'clash_crack', 0.53),
    shock(35, 0.68, '#9EA25C'), scatter(59, 'spark', [0, 21], 79, '#EECE82', 23, 253), pulse(61, [0, 29, 8], 121, '#BDDE52')),

  godfrey: act(103, view(0, -31, -11, 24, 3, -19, 13), ({ model, group, move, turn, spark, trail }) => {
    const lion = model(0, 172, [-67, -29, -93], [0, 73, -13], 26, 47);
    lion.ball('#C9B89D', [0, 7, 0], [45, 54, 38]);
    lion.ball('#3F3031', [0, -8, 41], [13, 9, 7]);
    const jaw = group(lion.root, [0, -31, 7]);
    lion.ball('#AF946F', [0, -5, 24], [28, 12, 24], jaw);
    lion.ball('#3A1A22', [0, 0, 28], [21, 8, 16], jaw);
    for (const s of [-1, 1]) {
      lion.ball('#D7BE97', [s * 13, -17, 34], [17, 14, 14]);
      lion.ball('#776356', [s * 37, 39, 0], [17, 22, 14]);
      lion.ball('#6B462B', [s * 21, 14, 31], [12, 5, 4]).rotation.z = 0.39 * s;
      lion.gem('+#FFE172', [s * 19, 14, 36], [7, 3, 3]);
      lion.rod('#F0E3CA', [s * 14, -23, 39], [s * 11, -47, 42], 5, 0.1);
      for (let j = 0; j < 3; j++) lion.rod('#C5AF95', [s * 17, -16, 48], [s * 55, -29 + 7 * j, 31], 0.9, 0.27);
    }
    for (let i = 0; i < 21; i++) {
      const spoke = group(lion.root, [0, 1, -6], [0, 0, i * 360 / 21]);
      const lock = group(spoke, [0, 51, 0], [-16, 0, 18]);
      lion.gem(i % 2 ? '#887061' : '#AD966F', [0, 8, 0], [19, 29 + i % 4 * 6, 18], lock);
      lion.gem('*#FFCE6D', [0, 16, 13], [3, 23, 4], lock);
      turn(lock, 37 + i % 6 * 3, 33, [-49, 26, -21]);
      move(lock, 80 + i % 4 * 3, 51, [39, 158, -99], 'power1.in');
    }
    move(lion.mount, 7, 56, [0, 1, 0], 'power2.out');
    turn(lion.mount, 1, 52, [-5, -7, 1]);
    turn(jaw, 38, 21, [44, 0, 0]);
    spark(lion.root, 51, [21, 13, 39], '#FFD986', 0.39);
    move(lion.mount, 68, 61, [-89, 143, -136], 'power2.in');
    trail(jaw, 69, 119, '#FBC253', 12);
  },
    foley(19, 'roar', -5, 0.294), foley(54, 'roar', -3, 0.392), foley(79, 'chain', -8, 0.21),
    sound(11, 'mythic_charge', 0.56), sound(53, 'mythic_rumble', 0.63, 0.49), pulse(56, [0, -17, 18], 112, 'gold'),
    pulse(70, [0, -13, -21], 166, '#E28F34'), scatter(73, 'ember', [0, -11, 6], 12, '#EFBD74', 25, 331)),

  vilgax: act(89, view(0, 23, -11, 29, -3, 17, 13), ({ model, group, turn, move, size, spark, trail }) => {
    const cruiser = model(0, 173, [-121, 51, -133], [-19, -46, 34], 26, 42);
    cruiser.ball('*#233D39', [0, 0, 0], [47, 43, 61]);
    cruiser.ring('*#776D74', [0, 0, 51], 28, 6);
    cruiser.ball('+#B11313', [0, 0, 52], [23, 23, 15]);
    for (let j = 0; j < 7; j++) {
      const axis = group(cruiser.root, [0, 0, 0], [0, 0, 360 * j / 7]);
      const claw = group(axis, [0, 39, 1], [-19, 0, 0]);
      cruiser.rod('*#6A8278', [0, 0, 0], [0, 41, 31], 16, 11, claw);
      const hook = group(claw, [0, 41, 31]);
      cruiser.rod('*#384A48', [0, 0, 0], [0, -28, 51], 13, 2, hook);
      cruiser.gem('+#F1300D', [0, 0, 5], [7, 6, 8], hook);
      turn(claw, 16 + 3 * j, 21, [-46, -16, 0]);
      turn(hook, 29 + 2 * j, 23, [-35, 18, 0]);
      turn(claw, 63, 19, [11, 19, 0]);
      if (j % 2) trail(hook, 45, 86, '#BD0C22', 4);
    }
    move(cruiser.mount, 1, 54, [0, 16, -69], 'power2.out');
    turn(cruiser.mount, 3, 57, [-7, 5, -44]);
    const beam = cruiser.rod('+#82FB44', [0, 0, 57], [0, 0, 157], 3, 12);
    beam.scale.setScalar(0.001);
    size(beam, 49, 19, 1);
    size(beam, 68, 12, 0.01);
    spark(cruiser.root, 55, [0, 0, 65], '#C3F53C', 0.81);
    move(cruiser.mount, 72, 81, [127, 119, -197]);
    turn(cruiser.mount, 69, 66, [24, 121, -116]);
  },
    foley(13, 'engine', 8, 0.16, 0.38, -0.37), foley(39, 'servo', -1, 0.29), foley(54, 'ray', -8, 0.25, 0.19, -0.21),
    sound(11, 'vfx_mech', 0.77), sound(53, 'mythic_laser', 0.93), dial(39, 'sight', [0, 17, 15], 123, '#6FDE35', 73, 4),
    scatter(71, 'square', [1, 18], 18, '#7CFC4D', 24, 354)),

  doomsday: act(95, view(0, -22, -9, 27, -4, -17, 8), ({ model, group, move, turn, spark, trail }) => {
    const vault = model(0, 167, [0, -13, -54], [12, 53, -7], 21, 41);
    for (const s of [-1, 1]) {
      const shell = group(vault.root, [s * 36, 0, 0]);
      vault.box('*#505857', [0, 0, 0], [71, 177, 69], shell);
      vault.box('*#343A34', [0, 0, 36], [51, 148, 6], shell);
      for (let j = -2; j <= 2; j++) {
        const bar = group(shell, [0, 33 * j, 42]);
        vault.box('*#838B83', [0, 0, 0], [72, 12, 11], bar);
        vault.box('+#F0251A', [-s * 27, 0, 6], [9, 4, 3], bar);
        const t = 31 + Math.abs(j) * 9;
        move(bar, t, 34, [s * 111, 44 * j, 77], 'power2.in');
        turn(bar, t, 43, [s * 21, s * 99, j * 59]);
        if (j % 2) spark(bar, t, [-s * 33, 1, 9], '#FF9539', 0.56);
      }
      move(shell, 51, 14, [s * 39, 0, 0], 'elastic.out(1,0.42)');
      move(shell, 69, 42, [s * 184, -41, -119], 'power3.out');
      turn(shell, 68, 59, [19, s * 83, -s * 63]);
      const spine = group(vault.root, [s * 11, 0, -3]);
      for (let i = -1; i < 2; i++) vault.rod('#DCCB9F', [0, 0, 0], [s * (83 + 13 * i), 61 * i, 69], 16, 0.1, spine);
      move(spine, 56, 23, [s * 31, 0, 39], 'power3.in');
      move(spine, 79, 41, [s * 106, -113, -76]);
      trail(spine, 67, 117, '#CABBA2', 7);
    }
    turn(vault.mount, 1, 39, [2, -11, -6], 'power2.out');
    turn(vault.mount, 41, 27, [-4, 5, 5], 'elastic.out(1,0.41)');
  },
    foley(7, 'hammer', -12, 0.26, -0.18), foley(36, 'chain', -8, 0.29, 0.27), foley(62, 'roar', -6, 0.316),
    foley(69, 'rubble', -8, 0.26),
    sound(12, 'mythic_rumble', 0.52), sound(37, 'clash_crack', 0.83), sound(68, 'mythic_explosion', 0.69),
    pulse(69, [0, 13, -51], 159, '#B49F7D'), scatter(71, 'smoke', [0, 4, -73], 38, '#AEA395', 19, 334), shock(79, 1.21, 'alt')),
};
