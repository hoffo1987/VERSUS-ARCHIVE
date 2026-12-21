import { starShape } from '../../signatures/kit';
import { view, foley, silk, wire, orbit, scatter, shock, pulse, sound, dial, fan, fracture } from '../score';
import { act, type Openings } from './rig';

export const panels: Openings = {
  // A comic page splits on the fold under the impact of a gold gauntlet.
  'all-might': act(85, view(0, -17, -11, 28, -5, -12, 9), ({ model, group, move, turn, spark, trail }) => {
    const page = model(0, 149, [0, 19, -37], [5, 37, 16], 21, 43);
    for (const s of [-1, 1]) {
      const strip = group(page.root, [0, s * 31, 0]);
      page.box('#100F1E', [0, 0, 0], [168, 64, 5], strip);
      page.box(s > 0 ? '#13268F' : '#C41722', [0, 0, 3], [159, 54, 2], strip);
      page.print((c, w, h) => {
        for (let j = 0; j < 5; j++) for (let i = 0; i < 21; i++) {
          c.fillStyle = '#100F283D';
          c.beginPath(); c.arc(6 + i * 12 + j % 2 * 6, 8 + j * 15, 3, 0, Math.PI * 2); c.fill();
        }
        c.textBaseline = 'middle';
        c.textAlign = 'center';
        c.font = 'italic 900 68px Impact, sans-serif';
        c.fillStyle = '#171327';
        c.fillText(s > 0 ? 'PLUS' : 'ULTRA!', w / 2 + 5, h / 2 + 7, w * 0.88);
        c.fillStyle = '#FFDC43';
        c.fillText(s > 0 ? 'PLUS' : 'ULTRA!', w / 2, h / 2, w * 0.88);
      }, [0, 0, 5], 155, 51, strip);
      move(strip, 52, 48, [s * 99, s * 151, -77], 'power2.out');
      turn(strip, 52, 63, [s * -115, s * 67, -29]);
    }
    turn(page.mount, 0, 36, [-6, -6, -5]);
    const fist = model(39, 114, [0, 17, -156], [31, 16, -39], 16, 29);
    fist.rod('#1E3191', [0, 0, -105], [0, 0, -26], 34, 29);
    fist.rod('#F7C025', [0, 0, -47], [0, 0, -6], 39, 33);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 20;
      fist.box('#E69919', [x, 0, 3], [19, 51, 35]);
      fist.ball('#F6C131', [x, 9 - i, 19], [11, 21, 13]);
    }
    fist.ball('#F6B324', [17, -21, 17], [31, 13, 16]).rotation.z = 0.32;
    move(fist.mount, 37, 26, [0, 17, 81], 'power2.in');
    turn(fist.mount, 39, 27, [9, -11, 7]);
    spark(fist.root, 55, [0, 3, 37], '#FFE562', 0.6);
    move(fist.mount, 66, 38, [120, 162, -14], 'power1.in');
    trail(fist.root, 54, 92, '#EFB724', 21);
  },
    foley(21, 'paper', -5, 0.36, -0.3, 0.24), foley(53, 'land', 4, 0.32), foley(59, 'paper', 4, 0.27, 0.21),
    sound(15, 'card_inspect_flip', 1.07), sound(53, 'mythic_punch', 0.93, 0.47),
    pulse(55, [0, 16, -36], 145, 'gold'), fan(55, 'ray', [0, 15, -47], 32, 360, 211, '#FFE151', 14)),

  'monkey-d-luffy': act(96, view(0, -27, -13, 22, -9, -27, -4), ({ model, group, move, turn, spark, trail }) => {
    const hull = model(0, 165, [-162, -66, -141], [3, 69, -25], 19, 32);
    hull.cut('#9F4121', [0, 0, 0], [[-92, 24], [83, 24], [52, -21], [-59, -21]], 56);
    hull.box('#F9CC8C', [0, 22, 0], [176, 9, 59]);
    for (const s of [-1, 1]) for (let i = -2; i < 3; i++) {
      hull.ring('#F4C264', [i * 26, 0, 29 * s], 8, 2);
      hull.ball('#1C2945', [i * 26, 0, 29 * s], [7, 7, 1]);
    }
    hull.rod('#703B32', [-14, 20, 0], [-14, 125, 0], 5, 3);
    const sail = group(hull.root, [-14, 91, 0], [0, 37, 0]);
    hull.cut('#FFF0D7', [0, -21, 0], [[-42, 0], [44, 0], [39, -23], [46, -52], [-48, -52], [-39, -28]], 3, sail);
    hull.ball('#251B23', [0, -22, 3], [15, 16, 3], sail);
    hull.box('#FFD45F', [0, -15, 8], [43, 6, 2], sail);
    hull.ball('#F8BE47', [0, -11, 5], [14, 9, 5], sail);
    for (const s of [-1, 1]) hull.ball('#FFFCF1', [s * 6, -24, 6], [3, 4, 1], sail);
    const prow = group(hull.root, [77, 21, 0], [0, 75, 0]);
    hull.cut('#D8391A', [0, 0, 0], starShape(38, 21, 9), 12, prow);
    hull.ball('#FFC039', [0, 0, 6], [22, 22, 17], prow);
    hull.ball('#FAEFBF', [0, -6, 20], [10, 7, 5], prow);
    for (const s of [-1, 1]) hull.ball('#2D1923', [s * 8, 4, 21], [4, 5, 2], prow);
    turn(sail, 4, 57, [0, -4, 0]);
    move(hull.mount, 0, 47, [0, -17, -7], 'power2.out');
    turn(hull.mount, 4, 47, [11, -34, 8]);
    spark(prow, 54, [6, 9, 29], '#FEED7C', 0.23);
    turn(hull.mount, 53, 47, [-16, -12, 27]);
    move(hull.mount, 52, 55, [245, 163, -135], 'power2.in');
    trail(group(hull.root, [-71, 4, 0]), 52, 113, '#A6F4FC', 23);
  },
    foley(8, 'splash', -3, 0.23, -0.29, 0.23), foley(38, 'wood', -7, 0.32), foley(61, 'shot', -11, 0.28),
    sound(8, 'mythic_wings', 0.68), sound(61, 'mythic_explosion', 1.42, 0.29),
    silk(12, 65, '#76E6FC', 13, [-242, -16], [-132, -61, -41], [47, -38, 29], [201, -63]),
    scatter(54, 'dot', [61, -31, 14], 27, '#CAEDFF', 18, 83), pulse(69, [-79, -33, -73], 108, '#A6FEFF')),

  mario: act(88, view(0, -21, -19, 28, -3, -15, -29), ({ model, move, turn, size, spark, trail, floor }) => {
    const pipe = model(0, 153, [-56, floor - 97, 0], [0, 0, 0], 7, 37);
    pipe.contact([0, 0, 0], 68, 68, 0.9);
    pipe.rod('#147625', [0, 0, 0], [0, 54, 0], 36, 36);
    pipe.rod('#1EA831', [0, 51, 0], [0, 79, 0], 44, 44);
    pipe.rod('#0A2716', [0, 79, 0], [0, 81, 0], 37, 37);
    pipe.ring('#5DD139', [0, 80, 0], 40, 3).rotation.x = Math.PI / 2;
    pipe.box('#629B25', [-11, 23, 34], [9, 49, 3]);
    move(pipe.mount, 0, 22, [-56, floor, 0], 'back.out(1.42)');
    const cap = model(23, 137, [-56, floor + 64, 0], [0, -17, 0], 12, 31);
    cap.contact([0, -18, 0], 62, 43, 0.83);
    cap.ball('#FADEBA', [0, -4, 0], [25, 22, 23]);
    cap.ball('#D4121B', [0, 18, 0], [39, 31, 39]);
    cap.ball('#FFF5EA', [0, 24, 35], [15, 15, 5]);
    for (const s of [-1, 1]) {
      cap.ball('#FBF2DD', [s * 32, 24, 15], [6, 14, 14]).rotation.y = -s * 0.39;
      cap.ball('#1C1724', [s * 8, -9, 22], [2.4, 7, 2]);
      cap.ball('#F6F9FF', [s * 8, -6, 24], [1, 2, 0.7]);
    }
    move(cap.mount, 24, 24, [-56, 23, 0], 'power2.out');
    turn(cap.mount, 26, 42, [5, 23, -8]);
    spark(cap.root, 48, [-21, 33, 24], '#FBC638', 0.37);
    move(cap.mount, 48, 21, [4, 64, 8], 'power1.out');
    move(cap.mount, 69, 24, [81, floor + 21, 1], 'power1.in');
    size(cap.root, 89, 5, [1.18, 0.78, 1.18]);
    size(cap.root, 94, 9, 1);
    move(cap.mount, 94, 31, [139, 23, -47], 'power2.out');
    trail(cap.root, 57, 97, '#FFBA37', 5);
    move(pipe.mount, 91, 29, [-56, floor - 91, 0], 'back.in(1.34)');
  },
    foley(10, 'spring', -7, 0.19), foley(43, 'knock', 8, 0.23), foley(71, 'chip', 5, 0.19),
    sound(14, 'vfx_mech', 1.67, 0.17), sound(29, 'mythic_coin', 1.33), sound(92, 'mythic_coin', 1.69),
    scatter(29, 'square', [-56, -27, -6], 95, '#71DB3F', 14, 140), shock(93, 0.55, '#FFF542', 79)),

  'mr-fantastic': act(96, view(0, 19, -21, 17, 8, 24, 8), ({ model, group, move, turn, size, spark, trail }) => {
    // A four-seat explorer separates at its seams. The negative-space
    // window behind it stretches long before the slab emerges.
    const ship = model(0, 153, [0, -31, -73], [24, -45, 37], 23, 38);
    for (let j = 0; j < 4; j++) {
      const x = j % 2 ? 1 : -1, z = j > 1 ? 1 : -1;
      const pod = group(ship.root, [x * 41, 0, z * 39]);
      ship.box('*#C0D4DF', [0, 0, 0], [78, 27, 74], pod);
      ship.box('#0A387A', [0, 1, 0], [80, 14, 76], pod);
      ship.ball('*#16366A', [0, 12, 6], [28, 22, 29], pod);
      ship.ring('+#7DF5FE', [0, -14, 0], 23, 3, pod).rotation.x = Math.PI / 2;
      ship.rod('+#56ACFF', [0, -14, 0], [0, -44, 0], 17, 1, pod);
      ship.rod('#EDF7FF', [0, 0, 38], [0, 0, 40], 12, 12, pod);
      ship.print((c, w) => {
        c.fillStyle = '#11386B';
        c.font = '900 240px Arial';
        c.textAlign = 'center';
        c.fillText('4', w / 2, 213);
      }, [0, 0, 41], 21, 22, pod);
      const t = 53 + 5 * j;
      move(pod, t, 59, [x * 186, -z * 98, 68 * z], 'power1.in');
      turn(pod, t, 53, [-27 * z, 44 * x, x * z * 39]);
      trail(pod, t, t + 59, '#479EFF', 9);
    }
    move(ship.mount, 7, 53, [0, 3, -4]);
    turn(ship.mount, 3, 54, [6, 12, 1]);
    spark(ship.root, 58, [0, 14, 34], '#5ACDFF', 0.68);
    const door = model(40, 169, [0, 5, -131], [0, 0, 0], 32, 49);
    door.ring('+#418BFC', [0, 0, 0], 83, 2);
    door.ring('+#A1EEFF', [0, 0, 0], 77, 1);
    size(door.root, 44, 39, [1.7, 0.39, 1]);
    size(door.root, 83, 44, [0.87, 1.17, 1], 'elastic.out(1,0.6)');
  },
    foley(17, 'engine', 8, 0.16), foley(44, 'latch', 3, 0.29, -0.23), foley(60, 'spring', -6, 0.12, 0.24),
    sound(8, 'vfx_mech', 1.17), sound(53, 'mythic_portal', 1.25), sound(81, 'card_inspect_flip', 1.54),
    orbit(46, 63, '#669BFF', 8, 106, -75, 141, 35, 428, -29), scatter(81, 'square', [1, 2, -69], 46, 'ice', 18, 331)),

  accelerator: act(79, view(0, -22, -19, 34, 3, -17, -17), ({ model, group, move, turn, spark, trail }) => {
    const collar = model(0, 159, [0, -13, -7], [29, 58, 21], 21, 41);
    for (let i = 0; i < 5; i++) collar.ring('#232431', [0, -9 + i * 4, 0], 59, 4).rotation.x = Math.PI / 2;
    collar.box('*#595963', [0, 0, 59], [63, 37, 17]);
    collar.box('#171922', [-9, 0, 69], [36, 20, 2]);
    for (let j = 0; j < 5; j++) {
      const meter = collar.box(j ? '+#9BD4F5' : '+#FF2431', [-21 + j * 6, 0, 71], [4, 14, 2]);
      move(meter, 13 + (5 - j) * 5, 6, [-21 + j * 6, 0, 65]);
    }
    const switcher = collar.box('#DCDBD8', [19, 8, 71], [13, 12, 8]);
    move(switcher, 38, 6, [19, -9, 71], 'power3.out');
    spark(switcher, 43, [1, 0, 6], '#E02825', 0.57);
    turn(collar.mount, 5, 34, [10, 1, -6], 'power2.out');
    move(collar.mount, 45, 59, [0, -83, -48]);
    for (let i = 0; i < 8; i++) {
      const axis = group(collar.root, [0, 0, -17], [0, 0, 22.5 + i * 45]);
      const arrow = group(axis, [0, 237, 0], [0, 0, 180]);
      collar.cut(i % 2 ? '#F8F0E7' : '#DC1418', [0, 0, 0], [[-4, -26], [4, -26], [4, 9], [14, 9], [0, 27], [-14, 9], [-4, 9]], 3, arrow);
      move(arrow, 4 + i * 2, 39 - i * 2, [0, 96, 0], 'power1.in');
      turn(arrow, 42, 13, [0, 0, 0], 'back.out(1.4)');
      move(arrow, 55, 33, [0, 331, 0], 'power2.in');
      if (i % 2 === 0) trail(arrow, 53, 87, '#DA1526', 4);
    }
  },
    foley(19, 'heart', 5, 0.21), foley(42, 'latch', 7, 0.34, 0.22), foley(51, 'spark', 1, 0.23),
    sound(41, 'mythic_snap', 1.53), sound(50, 'vfx_glitch', 1.17),
    pulse(45, [0, 4, -42], 129, '#DA3B39'), wire(47, 21, 'light', 5, [-159, -82], [-23, 3], [-139, 54])),

  // Check: the knight jumps in two axes. Pawns fall in a staggered wave,
  // leaving the black king to finish the game on the pedestal.
  'lelouch-vi-britannia': act(99, view(0, 25, -13, 21, -2, 0, -23), ({ model, group, move, turn, size, spark, trail }) => {
    const board = model(0, 164, [0, -41, -21], [31, 27, 0], 16, 55);
    board.box('*#B68D56', [0, -4, 0], [201, 7, 201]);
    // A single satin inlay keeps the pale squares from blooming into the
    // ivory men as the board tips towards the spotlight.
    board.print((c, w) => {
      const step = w / 8;
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        const x = step * i, y = step * j;
        c.fillStyle = (i + j) % 2 ? '#241732' : '#B5987F';
        c.fillRect(x, y, step, step);
        c.strokeStyle = '#E5B5757C'; c.lineWidth = 0.6;
        c.strokeRect(x + 1.4, y + 1.4, step - 2.8, step - 2.8);
      }
    }, [0, 0, 0], 192, 192).rotation.x = -Math.PI / 2;
    const path = group(board.root, [-12, 0.57, 36]);
    const rank = group(board.root, [-12, 0.57, -12]);
    path.renderOrder = rank.renderOrder = 33;
    board.box('+#F42B4E', [0, 0, -24], [2, 0.34, 48], path);
    board.box('+#F42B4E', [12, 0, 0], [24, 0.34, 2], rank);
    path.scale.z = rank.scale.x = 0.001;
    size(path, 13, 24, 1, 'none'); size(rank, 37, 17, 1, 'none');
    size(path, 61, 14, [0.001, 1, 1]); size(rank, 61, 14, [1, 1, 0.001]);
    // e6–e5, then the black knight jumps from d3 to e5. The captured
    // pawn goes first, and the rest of the rank falls outwards in a wave.
    for (let i = 0; i < 8; i++) {
      const x = 24 * i - 84, pawn = group(board.root, [x, 0.28, -36]);
      board.rod('*#8D6647', [0, 0, 0], [0, 3, 0], 10, 10, pawn);
      board.rod('#D2C0A2', [0, 3, 0], [0, 6, 0], 10, 6, pawn);
      board.rod('#CFB99C', [0, 6, 0], [0, 17, 0], 5.3, 3.2, pawn);
      board.rod('*#BB8D5A', [0, 16, 0], [0, 18, 0], 6.8, 6.5, pawn);
      board.ball('#ECDABC', [0, 23, 0], [7, 7, 7], pawn);
      if (i === 4) {
        move(pawn, 7, 18, [x, 0.28, -12]);
        move(pawn, 54, 18, [18, 63, -61], 'power1.out');
        move(pawn, 72, 26, [51, -14, -145], 'power1.in');
        turn(pawn, 54, 49, [-293, 32, -98]); trail(pawn, 55, 96, '#FFE6A5', 3);
      } else {
        const t = 57 + Math.abs(4 - i) * 6;
        turn(pawn, t, 19, [-91, 0, i < 4 ? 12 : -12], 'bounce.out');
        move(pawn, t, 12, [x, 10, -44], 'power2.out');
      }
    }
    const knight = group(board.root, [-12, 0.4, 36]);
    board.rod('*#282034', [0, 0, 0], [0, 12, 0], 11, 8, knight);
    board.ring('*#DDB471', [0, 9, 0], 9, 1.46, knight).rotation.x = Math.PI / 2;
    board.cut('*#463752', [2, 31, 0], [[-10, 0], [-14, 11], [-13, 24], [-8, 33], [-8, 43],
      [-1, 36], [7, 35], [17, 25], [17, 19], [13, 18], [5, 22], [2, 19], [9, 4], [9, 0]], 13, knight);
    for (const z of [-1, 1]) {
      board.ball('*#644B65', [1, 38, z * 5], [6, 6, 3], knight);
      board.gem('+#F60336', [6, 41, z * 7], [1.7, 2.2, 1.6], knight);
      board.tube('*#D5A760', 0.82, [[-7, 44, z * 7], [5, 36, z * 8], [13, 32, z * 7], [16, 36, z * 7]], knight);
    }
    for (let j = 0; j < 5; j++) board.gem('*#796477', [-11 + j * 0.46, 26 + j * 4, 0], [4, 5, 6], knight);
    turn(knight, 11, 31, [12, 12, 9]);
    turn(knight, 42, 17, [0, 19, 0], 'power2.in');
    move(knight, 12, 26, [-12, 84, -12], 'power1.out');
    move(knight, 38, 21, [12, 0.4, -12], 'power2.in');
    trail(knight, 16, 58, '#DC0E29', 5);
    spark(knight, 59, [0, 8, 8], '#FB142D', 0.41);
    turn(board.mount, 9, 59, [16, -12, 2]);
    move(board.mount, 74, 62, [0, -158, -162], 'power2.in');
  },
    foley(26, 'wood', -2, 0.42, -0.25), foley(45, 'wood', 2, 0.39, 0.23), foley(58, 'wood', -7, 0.43), foley(69, 'rubble', 6, 0.14),
    sound(8, 'mythic_coin', 0.79), sound(59, 'mythic_snap', 0.83), sound(76, 'mythic_glass', 1.39, 0.23),
    pulse(60, [0, -41, -31], 107, '#D7213F'), scatter(63, 'square', [1, -46], 78, 'gold', 13, 149)),

  kang: act(99, view(0, -26, -17, 26, -2, -22, 7), ({ model, group, move, turn, spark, trail }) => {
    const throne = model(0, 164, [0, -39, -113], [-7, 86, 0], 24, 34);
    throne.rod('*#713DD5', [0, -31, 0], [0, -13, 0], 45, 54);
    throne.ring('+#34C7AC', [0, -19, 0], 52, 2).rotation.x = Math.PI / 2;
    throne.box('#351761', [0, 27, -31], [78, 111, 14]);
    throne.box('#0A6257', [0, 31, -22], [55, 85, 9]);
    throne.box('#0D6F69', [0, -6, -2], [74, 16, 61]);
    for (const s of [-1, 1]) {
      throne.box('*#6C38AC', [s * 41, 5, 6], [14, 39, 61]);
      throne.rod('*#A967EA', [s * 33, 11, -21], [s * 45, 92, -42], 8, 2);
      throne.box('+#6AFFBE', [s * 41, 25, 16], [11, 3, 27]);
      const orbit = group(throne.root, [0, 27, -42], [0, -s * 33, 0]);
      throne.ring('*#9567D8', [0, 0, 0], 81, 3, orbit);
      const time = throne.gem('+#55F6DA', [0, 82, 0], [11, 13, 7], orbit);
      turn(orbit, 8, 39, [15, -s * 29, s * 197]);
      turn(orbit, 48, 28, [0, -s * 33, 0]);
      trail(time, 13, 83, '#64DBBC', 4);
      spark(time, 74, [0, 1, 0], '#32EEC6', 0.63);
    }
    move(throne.mount, 4, 43, [38, 4, 0], 'power2.out');
    turn(throne.mount, 0, 45, [6, -38, -7]);
    move(throne.mount, 47, 29, [0, -39, -113], 'power2.in');
    turn(throne.mount, 47, 29, [-7, 86, 0]);
    move(throne.mount, 76, 51, [-153, 77, -74], 'power1.in');
    turn(throne.mount, 76, 42, [12, 27, 21]);
  },
    foley(16, 'servo', -6, 0.29), foley(37, 'latch', 2, 0.24, 0.32), foley(71, 'latch', 2, 0.24, -0.31),
    sound(12, 'vfx_mech', 0.73), sound(45, 'mythic_timestop', 1.53), sound(78, 'vfx_mech', 1.36),
    wire(41, 25, '#73FCC9', 7, [-211, 37, -67], [217, 37, -67]), wire(54, 25, '#985EE4', 9, [217, -23], [-211, -23]),
    pulse(79, [0, -21, -71], 121, 'alt')),

  // The jewel passes through three illusion boxes. Only the empty boxes
  // open: the gem was concealed inside the sceptre all along.
  loki: act(102, view(0, 19, -13, 27, 2, 14, 19), ({ model, group, move, turn, size, spark, trail }) => {
    const trick = model(0, 148, [0, 1, -28], [0, -21, 0], 21, 39);
    for (let j = -1; j <= 1; j++) {
      const box = group(trick.root, [86 * j, 0, 0], [19, 36, 0]);
      for (const s of [-1, 1]) {
        const half = group(box, [0, 12 * s, 0]);
        trick.box('*#15553A', [0, 0, 0], [49, 23, 49], half);
        trick.box('*#ECC044', [0, -10 * s, 0], [51, 3, 51], half);
        trick.gem('+#52F4A4', [0, 0, 26], [5, 9, 2], half);
        move(half, 61 + j * 6, 42, [s * 11, s * 127, -48], 'power2.in');
        turn(half, 64 + j * 6, 41, [s * 71, 130, 32]);
      }
      move(box, 12, 23, [j * 73, 43 * (1 - 2 * Math.abs(j)), -j * 28]);
      move(box, 36, 29, [-j * 88, 14 * j, 0]);
      turn(box, 13, 49, [24, 237, -j * 83]);
    }
    const staff = model(25, 191, [-78, -8, 8], [0, -9, 68], 18, 38);
    const cane = group(staff.root);
    staff.rod('*#DFAD48', [0, -123, 0], [0, -13, 0], 2, 5, cane);
    staff.cut('*#FFCE6D', [12, 1, 0], [[0, -35], [17, -8], [21, 39], [35, 18], [32, -19]], 7, cane);
    staff.tube('*#D6B34E', 4, [[0, -32, 0], [-17, -4, 0], [-10, 11, 0], [0, 14, 0]], cane);
    staff.gem('+#55B8FF', [0, 0, 0], [12, 18, 12]);
    cane.scale.setScalar(0.001);
    size(cane, 51, 23, 1);
    move(staff.mount, 23, 19, [87, -12, 27]);
    move(staff.mount, 43, 21, [0, 15, 11]);
    trail(staff.root, 22, 69, '#28E8FE', 5);
    spark(staff.root, 66, [0, 0, 17], '#52DAFE', 0.71);
    turn(staff.mount, 54, 51, [3, 15, -19]);
    move(staff.mount, 68, 51, [108, 72, -28]);
  },
    foley(13, 'wood', 4, 0.31, -0.39), foley(38, 'wood', 1, 0.32, 0.02), foley(59, 'wood', 5, 0.35, 0.36),
    foley(74, 'glass', -4, 0.21),
    sound(13, 'mythic_coin', 1.34), sound(39, 'mythic_coin', 1.18), sound(66, 'mythic_portal', 1.26),
    scatter(67, 'shard', [2, 13, 1], 81, '#24D26F', 19, 260), orbit(63, 48, '#FFE174', 4, 112, -46, 116, -121, 273, 17)),

  'tomura-shigaraki': act(87, view(0, -19, -32, 28, 4, -26, -9), ({ model, group, turn, move, size, spark, floor }) => {
    const block = model(0, 148, [0, floor, -22], [0, 57, 0], 17, 37);
    // Delay the collapse by distance to propagate the decay through each street.
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const h = 89 + Math.sin(i * 19 + j * 37) * 55 - 26 * j;
      const facades = group(block.root, [i * 43, 0, j * 44]);
      const t = 35 + (Math.abs(i) + Math.abs(j)) * 9;
      for (let k = 0; k < 3; k++) {
        const floor = group(facades, [0, h * (k + 0.5) / 3, 0]);
        if (!k) block.contact([0, -h / 6, 0], 33, 39, 0.74, floor);
        block.box(k % 2 ? '#666779' : '#817E81', [0, 0, 0], [33, h / 3, 35], floor);
        block.box('#282630', [0, 1, 18], [28, 6, 2], floor);
        block.box('#302C37', [17, 1, 0], [3, 5, 28], floor);
        if ((i + j + k) % 3 === 0) block.box('+#FFCE88', [6, 1, 19], [6, 5, 1], floor);
        turn(floor, t + k * 5, 35, [47 * j, 28 * i, -i * 35]);
        move(floor, t + k * 5, 47, [i * 23, k * 5, 21 * j], 'power1.in');
        size(floor, t + 11, 45, 0.03, 'power2.in');
      }
    }
    turn(block.mount, 0, 84, [0, -16, 0]);
    spark(block.root, 32, [0, 63, 26], '#FB3F22', 0.68);
  },
    foley(33, 'knock', -10, 0.34), foley(46, 'rubble', -5, 0.31, -0.36, 0), foley(67, 'rubble', 4, 0.26, 0.05, 0.42),
    sound(32, 'mythic_rumble', 1.18), sound(54, 'vfx_glitch', 0.73), fracture(36, [0, -22], 137, '#A72629'),
    scatter(59, 'smoke', [-60, -57, 7], 142, '#5C515D', 15, 94), scatter(67, 'smoke', [71, -68, -11], 45, '#90817B', 16, 112)),

  giygas: act(103, view(0, -13, -9, 29, -2, -11, 0, 37), ({ model, group, move, turn, size, spark }) => {
    const device = model(0, 184, [0, 2, -21], [0, 51, 0], 24, 47);
    device.rod('*#32222E', [0, 0, -12], [0, 0, 10], 68, 61);
    device.ring('#981126', [0, 0, 12], 57, 5);
    device.ring('*#716375', [0, 0, 17], 49, 3);
    const screen = group(device.root, [0, 0, 18]);
    device.ball('#1C0B19', [0, 0, 0], [47, 47, 9], screen);
    for (let j = 0; j < 8; j++) {
      const arm = group(device.root, [0, 0, 0], [0, 0, j * 45]);
      device.tube('#642433', 9, [[0, 63, 0], [11, 97, 8], [46, 109, 13], [32, 174, -41], [63, 249, -61]], arm);
      device.rod('*#7E6965', [0, 61, 0], [2, 78, 4], 13, 11, arm);
      device.ball('+#EE1017', [0, 54, 17], [5, 5, 4], arm);
      move(arm, 69 + j * 3, 37, [38, 156, -21], 'power2.in');
      turn(arm, 51 + j * 2, 43, [0, 0, j * 45 - 21]);
    }
    const spiral = group(screen, [0, 0, 14]);
    for (let i = 0; i < 38; i++) {
      const a = i * 0.39;
      const pixel = device.box(i % 4 ? '#B0122C' : '+#FF1026', [Math.cos(a) * i, Math.sin(a) * i, 0], [7, 7, 3], spiral);
      move(pixel, 74 + i % 11, 33, [Math.cos(a) * 112, Math.sin(a) * 151, -61], 'power1.in');
    }
    turn(device.mount, 4, 33, [-7, -3, 0]);
    turn(spiral, 4, 81, [0, 0, -227]);
    for (const t of [21, 51]) {
      size(screen, t, 8, 1.16);
      size(screen, t + 8, 16, 0.96);
    }
    spark(spiral, 76, [8, 1, 0], '#DD0823', 0.38);
    move(device.mount, 78, 61, [0, 0, -223], 'power2.in');
  },
    foley(6, 'heart', -6, 0.29), foley(43, 'heart', -3, 0.23), foley(76, 'spark', -8, 0.22),
    sound(21, 'mythic_void', 0.84), sound(51, 'mythic_void', 0.74), sound(73, 'vfx_glitch', 0.6),
    pulse(24, [0, 2, -38], 101, '#B8202E'), pulse(56, [0, 2, -38], 138, '#F11D21'),
    fan(82, 'pixel', [-8, 6, 25], 0, 359, 176, '#BF021C', 22)),

  'g-man': act(100, view(0, -19, -13, 32, 0, -23, 8, 51), ({ model, group, move, turn, spark, trail }) => {
    // At the last station the clock stops. The bogies brake on the
    // overhead rails while the cabin keeps swinging below their axles.
    const tracks = model(0, 164, [0, 103, -38], [0, -11, 0], 13, 48);
    for (const s of [-1, 1]) {
      tracks.box('*#615E53', [0, 0, s * 24], [691, 8, 7]);
      tracks.box('*#938572', [0, -4, s * 24], [691, 3, 10]);
    }
    for (let j = -6; j <= 6; j++) tracks.box('#4D4036', [51 * j, 8, 0], [9, 7, 68]);
    const bogie = group(tracks.root, [-225, -14, 0]);
    const swing = group(bogie);
    const car = group(swing, [0, -95, 0]);
    tracks.box('*#2E383A', [0, -3, 0], [146, 8, 23], bogie);
    for (const s of [-1, 1]) {
      const x = s * 57;
      tracks.rod('*#B8BDA7', [x, 0, -31], [x, 0, 31], 4, 4, bogie);
      for (const z of [-24, 24]) {
        const wheel = group(bogie, [x, 0, z]);
        tracks.rod('*#3D3A39', [0, 0, -4], [0, 0, 4], 8.5, 8.5, wheel);
        tracks.ring('*#AA9E7A', [0, 0, 4], 7, 1.5, wheel);
        tracks.box('*#C19757', [0, 0, 4.5], [12, 3, 1], wheel);
        turn(wheel, 0, 38, [0, 0, 225 / 8.5 * 180 / Math.PI], 'power2.out');
        turn(wheel, 67, 43, [0, 0, 555 / 8.5 * 180 / Math.PI], 'power2.in');
      }
      tracks.rod('*#434647', [x, 0, 0], [x, -44, 0], 6, 8, swing);
      tracks.box('*#BB8A43', [x, -31, 0], [15, 5, 17], swing);
      tracks.rod('*#797863', [x, -17, 0], [x - s * 21, -48, 0], 3, 3, swing);
      tracks.box('*#394446', [x, -43, 0], [21, 8, 56], swing);
    }
    tracks.box('#B2AC8B', [0, 0, 0], [179, 91, 79], car);
    tracks.box('#34373B', [0, 46, 0], [184, 9, 85], car);
    tracks.box('*#4B4D49', [0, -45, 0], [182, 5, 82], car);
    for (const s of [-1, 1]) {
      tracks.box('#E0782E', [s * 55, -21, 40], [69, 12, 3], car);
      tracks.box('#312F30', [s * 90, 14, 0], [5, 41, 64], car);
      tracks.ball('+#F9E195', [89, -23, s * 23], [7, 7, 7], car);
      for (const x of [37, 71]) {
        tracks.box('*#596561', [s * x, 15, 41], [30, 42, 4], car);
        tracks.box('#16283D', [s * x, 15, 44], [26, 38, 2], car);
        tracks.cut('*#688580', [s * x, 23, 45], [[-12, 11], [12, 11], [12, 7], [-12, -11]], 1, car);
      }
    }
    tracks.box('#1C1C1C', [0, -4, 41], [42, 76, 4], car);
    tracks.box('+#EFDB8B', [0, -1, 44], [38, 67, 1], car);
    // Silhouette and briefcase stand behind the two sliding doors.
    tracks.box('#172339', [-3, -9, 46], [15, 27, 3], car);
    tracks.ball('#201D22', [-3, 14, 47], [7, 10, 4], car);
    tracks.box('#171B26', [11, -22, 47], [13, 12, 3], car);
    tracks.ring('#232133', [11, -15, 47], 3, 1, car);
    tracks.cut('#EAE7E2', [-3, 0, 48], [[-5, 6], [5, 6], [0, -6]], 1, car);
    tracks.gem('#941A2A', [-3, -4, 50], [2, 8, 1], car);
    for (const s of [-1, 1]) {
      tracks.box('#151627', [-3 + s * 4, -30, 46], [6, 19, 3], car);
      tracks.rod('#1B2133', [-3 + s * 7, 3, 46], [-3 + s * 11, -14, 46], 3, 2, car);
      const door = group(car, [s * 10, -4, 52]);
      tracks.box('*#B5B99E', [0, 0, 0], [20, 76, 3], door);
      tracks.box('#283C42', [0, 15, 2], [15, 37, 2], door);
      tracks.box('#EB822D', [0, -17, 2], [19, 12, 2], door);
      move(door, 27, 14, [s * 30, -4, 52], 'power2.inOut');
      move(door, 68, 11, [s * 10, -4, 52], 'power2.inOut');
    }
    tracks.box('+#DEF386', [0, 39, 43], [86, 4, 2], car);
    move(bogie, 0, 38, [0, -14, 0], 'power2.out');
    turn(swing, 12, 24, [0, 0, 5]);
    turn(swing, 36, 16, [0, 0, -2.5]);
    turn(swing, 52, 14, [0, 0, 0.6]);
    turn(swing, 67, 38, [0, 0, -9], 'power1.in');
    spark(car, 41, [88, -23, 27], '#F6E199', 0.61);
    move(bogie, 67, 43, [330, -14, 0], 'power2.in');
    trail(car, 81, 113, '#A6CB72', 7);
  },
    foley(5, 'engine', -12, 0.2, -0.37, 0), foley(24, 'steel', -10, 0.24, 0.26), foley(41, 'latch', -2, 0.23),
    foley(79, 'latch', -4, 0.25, 0.08), foley(81, 'engine', -7, 0.19, 0.04, 0.62),
    sound(9, 'vfx_mech', 0.69), sound(42, 'mythic_timestop', 0.82), sound(78, 'vfx_glitch', 0.92),
    scatter(36, 'spark', [62, 97, -21], 166, '#FFBD71', 16, 45), dial(45, 'clock', [-129, 42, -61], 76, '#DCE872', -16, 0),
    wire(85, 24, '#CAED68', 4, [-241, -27], [211, -26])),

  'agente-smith': act(88, view(0, 25, -25, 33, 2, 15, -12), ({ model, group, move, turn, spark, trail }) => {
    const phone = model(0, 152, [0, -26, -18], [15, -49, 0], 18, 38);
    phone.box('*#121A1F', [0, -15, 0], [130, 26, 93]);
    phone.box('#152321', [0, -26, 0], [134, 6, 96]);
    const shell = phone.cut('*#202C2D', [0, 11, -1], [[-46, -3], [46, -3], [44, 25], [17, 25], [-42, 0]], 127);
    shell.rotation.y = Math.PI / 2;
    const plate = group(phone.root, [0, 12, 14], [-65, 0, 0]);
    phone.rod('*#121715', [0, 0, 0], [0, 0, 5], 36, 36, plate);
    phone.ring('*#647874', [0, 0, 5], 35, 1, plate);
    phone.print((c, w) => {
      c.fillStyle = '#F9FFE8';
      c.font = 'bold ' + w * 0.111 + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 6 + 0.42;
        c.fillText(String((i + 1) % 10), w * (0.5 + 0.446 * Math.cos(a)), w * (0.5 - 0.446 * Math.sin(a)));
      }
    }, [0, 0, 5.2], 69, 69, plate);
    const dial = group(plate);
    phone.rod('*#879893', [0, 0, 5], [0, 0, 8], 26, 26, dial);
    phone.ring('*#BCD1BB', [0, 0, 8], 14, 1, dial);
    phone.rod('#CAD0BA', [0, 0, 8], [0, 0, 9], 12, 12, dial);
    phone.box('#2F3734', [0, 0, 10], [17, 1.6, 1], dial);
    phone.box('*#DAE6D8', [24, -12, 11], [17, 4, 3], plate).rotation.z = -0.36;
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 6 + 0.42;
      phone.ball('#0C1613', [20 * Math.cos(a), 20 * Math.sin(a), 8], [4.6, 4.6, 1.4], dial);
    }
    turn(dial, 23, 23, [0, 0, -118], 'power1.inOut');
    turn(dial, 46, 26, [0, 0, 0], 'back.out(1.37)');
    const receiver = group(phone.root, [0, 35, -28]);
    phone.tube('*#192827', 9, [[-58, 0, 0], [-43, 16, 0], [0, 19, 0], [44, 16, 0], [58, 0, 0]], receiver);
    for (const s of [-1, 1]) {
      phone.box('*#1E2625', [s * 33, 32, -28], [9, 21, 21]);
      phone.rod('*#A6B594', [s * 33, 42, -28], [s * 33, 48, -28], 3.4);
      phone.rod('*#1E282A', [s * 53, -9, 0], [s * 53, 12, 0], 20, 12, receiver);
      phone.rod('#334944', [s * 53, -10, 0], [s * 53, -8, 0], 17, 17, receiver);
      phone.ring('+#34C35B', [s * 53, -9, 0], 17, 1, receiver).rotation.x = Math.PI / 2;
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        phone.ball('#0C1315', [s * 53 + Math.cos(a) * 9, -10, Math.sin(a) * 9], [2, 1.3, 2], receiver);
      }
    }
    phone.rod('*#5F7471', [-62, -16, -18], [-72, -16, -18], 5, 3);
    phone.rod('*#304039', [-64, 0, 0], [-74, 0, 0], 6, 3, receiver);
    phone.cord('#354F46', 1.95, group(phone.root, [-72, -16, -18]), group(receiver, [-74, 0, 0]), [-48, -34, 41], 14, 5.8);
    move(receiver, 13, 9, [0, 41, -28]);
    move(receiver, 22, 7, [0, 35, -28]);
    move(receiver, 36, 7, [0, 41, -28]);
    move(receiver, 43, 29, [-5, 99, 0], 'power2.out');
    turn(receiver, 42, 33, [-39, 5, -17]);
    spark(receiver, 65, [52, -9, 5], '#59FF8D', 0.72);
    turn(phone.mount, 1, 48, [27, 8, -4]);
    move(receiver, 72, 47, [-143, 166, 42], 'power1.in');
    trail(receiver, 67, 117, '#3EE954', 6);
    move(phone.mount, 74, 46, [119, -143, -61]);
  },
    foley(13, 'glass', 7, 0.26, -0.14), foley(36, 'glass', 7, 0.26, -0.14), foley(45, 'latch', -3, 0.28),
    foley(51, 'chip', 3, 0.19), foley(56, 'chip', 2, 0.17), foley(61, 'chip', 1, 0.16), foley(66, 'chip', 0, 0.16),
    sound(17, 'mythic_coin', 1.56), sound(39, 'mythic_coin', 1.63), sound(62, 'vfx_glitch', 1.31),
    scatter(72, 'square', [11, 49, 24], 76, '#23FF66', 16, 175), wire(68, 21, '#64DE87', 4, [32, 31], [32, 91], [110, 91], [110, 152])),
};
