import { starShape } from '../../signatures/kit';
import { view, foley, silk, wire, blade, vapor, fire, orbit, scatter, pulse, bolt, sound, fan, strike } from '../score';
import { act, type Openings } from './rig';

export const blades: Openings = {
  // Requip. The skirt closes last, then the separate pauldrons fan out as
  // the plate vanishes, leaving a pair of steel wings for the second rotation.
  'erza-scarlet': act(91, view(0, -26, -11, 33, -4, 0, 7), ({ model, group, move, turn, size, spark, trail }) => {
    const suit = model(0, 179, [0, -8, -8], [-8, 77, 9], 29, 34);
    const chest = group(suit.root);
    suit.rod('*#B5CAE0', [0, -23, 0], [0, 32, 0], 19, 34, chest).scale.z = 0.62;
    suit.rod('*#4B5374', [0, 31, 0], [0, 48, 0], 20, 17, chest);
    for (let i = 0; i < 4; i++) {
      suit.rod('*#F0E9D1', [0, -20 + i * 7, 0], [0, -15 + i * 7, 0], 20 + i * 2, 22 + i * 2, chest).scale.z = 0.64;
    }
    for (let j = -4; j <= 4; j++) {
      const tasset = group(chest, [j * 18, -96, 0], [0, 31 * j, 0]);
      suit.cut(j % 2 ? '#263467' : '#3F559B', [0, -17, 27], [[-7, 0], [7, 0], [13, -35], [0, -40], [-12, -35]], 5, tasset).rotation.x = -0.5;
      suit.gem('*#FFDA8C', [0, -30, 37], [5, 6, 2], tasset);
      move(tasset, 16 + Math.abs(j) * 4, 23, [0, -22, 0], 'back.out(1.1)');
    }
    for (const s of [-1, 1]) {
      const wing = group(suit.root, [s * 112, 62, -45], [12, -s * 15, -s * 50]);
      suit.ball('*#D6E4FC', [0, 0, 0], [21, 17, 20], wing);
      suit.ring('*#FBC985', [0, 0, 16], 12, 2, wing);
      suit.gem('+#EC3151', [0, 0, 17], [6, 9, 6], wing);
      for (let i = 0; i < 5; i++) {
        const feather = group(wing, [s * 9, -6, -6 - i * 2], [0, 0, -s * 131]);
        suit.cut(i % 2 ? '*#8FA6C7' : '*#E4E6F1', [0, 28, 0], [[-7, 0], [7, 0], [8, 31], [0, 65], [-8, 27]], 4, feather);
        turn(feather, 49 + i * 3, 32, [8, s * 12, -s * (18 + 19 * i)], 'power3.out');
      }
      move(wing, 9, 33, [s * 36, 34, 1], 'power3.in');
      spark(wing, 42, [0, 6, 19], '#EDFCFF', 0.81);
      turn(wing, 18, 30, [0, 0, 0]);
      move(wing, 76, 43, [s * 85, 22, -85]);
      turn(wing, 97, 52, [2, s * -29, s * -31]);
      trail(wing, 72, 131, '#C1DBFF', 4);
    }
    suit.gem('*#EDD19B', [0, 22, 22], [15, 19, 7], chest);
    suit.gem('+#C00935', [0, 22, 28], [7, 13, 4], chest);
    turn(suit.mount, 4, 59, [4, -7, 0], 'power2.out');
    move(suit.mount, 5, 77, [0, 3, -23]);
    size(chest, 71, 23, [0.01, 1.7, 0.01], 'power3.in');
  },
    foley(23, 'latch', 2, 0.31, -0.19), foley(42, 'latch', 5, 0.25, 0.19), foley(71, 'chain', 4, 0.18),
    sound(15, 'mythic_charge', 1.49, 0.24), sound(42, 'mythic_sword_draw', 1.54), sound(81, 'mythic_wings', 1.35),
    orbit(29, 45, '#FF2A51', 5, 89, -47, 132, 331, -236, 22), scatter(84, 'feather', [0, 42], 100, 'ice', 26, 329),
    pulse(89, [0, 23, -61], 110, '#FFAB95')),

  // Fold the iron fingers clear before the concealed cannon can fire.
  guts: act(87, view(0, 13, -8, 34, 4, 10, 4), ({ model, group, move, turn, spark, trail }) => {
    const arm = model(0, 139, [101, -72, -43], [0, -51, 22], 21, 31);
    arm.rod('*#3D3B43', [-38, 0, 0], [74, 0, 0], 20, 34);
    for (let i = 0; i < 6; i++) {
      const x = -34 + i * 18, r = 22 + i * 2.45;
      arm.rod(i === 3 ? '#6A3525' : '*#796B66', [x, 0, 0], [x + 8, 0, 0], r, r + 1);
      arm.ball('*#BF8D59', [x + 4, 0, r], [2, 2, 2]);
    }
    arm.rod('*#998374', [-50, 0, 0], [-38, 0, 0], 23, 19);
    arm.rod('#100C11', [-51, 0, 0], [-49, 0, 0], 17, 17);
    const fist = group(arm.root, [-44, -21, 0]);
    arm.box('*#635B56', [-16, 23, 0], [29, 44, 37], fist);
    arm.rod('*#C49760', [0, 0, -24], [0, 0, 24], 6, 6, fist);
    for (let i = 0; i < 4; i++) {
      const finger = group(fist, [-28, 7 + i * 10, 0], [0, -27, 0]);
      arm.box('*#AA9180', [-8, 0, 0], [19, 8, 28], finger);
      arm.box('*#66585C', [-16, 0, 16], [13, 8, 15], finger);
      arm.ball('*#D3A76F', [0, 0, 14], [3, 3, 2], finger);
      turn(finger, 19 + i * 2, 18, [0, 9, 6 * (2 - i)]);
    }
    move(arm.mount, 3, 38, [24, 0, 13], 'power2.out');
    turn(arm.mount, 14, 43, [6, 47, -11]);
    turn(fist, 33, 17, [0, 0, 123], 'back.out(1.45)');
    const shell = group(arm.root, [-52, 0, 0]);
    arm.ball('+#FF791A', [0, 0, 0], [9, 9, 9], shell);
    spark(shell, 62, [0, 0, 0], '#FF951E', 1.4);
    move(shell, 62, 18, [-253, 6, 0], 'none');
    trail(shell, 61, 81, '#FF7022', 17);
    move(arm.mount, 62, 16, [93, 2, -39], 'power4.out');
    turn(arm.mount, 62, 28, [-14, 29, -36], 'power3.out');
    move(arm.mount, 82, 44, [157, -129, -69], 'power2.in');
  },
    foley(21, 'latch', -9, 0.34, 0.22), foley(55, 'shot', -8, 0.37, 0.33, -0.14),
    sound(31, 'vfx_mech', 0.82), sound(62, 'mythic_explosion', 0.83, 0.51),
    fire(61, 16, '#FF6C19', 43, [-13, 13, 52], [-91, 29, 107], [-172, 43, 191]),
    strike(63, [-21, 11, 23], '#FFB641', 1.23), scatter(64, 'spark', [-16, 17, 51], 162, '#FF7C2C', 27, 63),
    vapor(67, 55, '#746461', 76, [-91, 14, 13], [14, 32, -15], [122, 76, -58])),

  // Two interlocking pieces of porcelain. The black chain stretches across
  // the cut and each half then follows its own arc into the night.
  'ichigo-kurosaki': act(88, view(0, -18, -11, 27, -7, -3, 18), ({ model, group, move, turn, spark, trail }) => {
    const mask = model(0, 155, [0, 17, -63], [3, -55, 21], 31, 43);
    for (const s of [-1, 1]) {
      const half = group(mask.root, [s * 61, -s * 24, 0], [5, -s * 43, -s * 29]);
      mask.cut('#E8DCCB', [s * 24 - (s > 0 ? 2.5 : 0), 0, 0], [[0, 59], [s * 32, 57], [s * 48, 31], [s * 46, 1], [s * 38, -17],
        [s * 34, -35], [s * 12, -58], [0, -59], [0, -21], [-5, 1], [0, 19]], 16, half);
      const eye = group(half, [s * 21, 11, 10], [0, 0, s * 21]);
      mask.ball('#100C1C', [0, 0, 0], [19, 7, 4], eye);
      mask.gem('+#FFA221', [-s * 6, 0, 4], [3, 6, 1], eye);
      for (let i = 0; i < 4; i++) {
        mask.rod('#281621', [s * (4 + 8 * i), -28 + 3 * i, 9], [s * (4 + 7 * i), -49 + 4 * i, 9], 1, 0.5, half);
        if (s === 1) mask.cut('#AD0920', [8 + 10 * i, 41 - i * 4, 9], [[0, -19], [-5, 13], [5, 19]], 1, half);
        mask.cut('#A60A20', [s * (14 + 8 * i), -9 - 5 * i, 9], [[s * 9, 6], [-s * 11, -5], [s * 7, 0]], 1, half);
      }
      move(half, 7, 29, [0, 0, 0], 'power3.out');
      turn(half, 9, 31, [0, s * 15, 0]);
      spark(eye, 43 + s * 7, [0, 0, 6], '#FF6C00', 0.37);
      move(half, 68, 51, [s * 121, -s * 93, -106], 'power2.out');
      turn(half, 69, 72, [s * 95, s * 243, 56]);
      trail(eye, 68, 113, '#FF3824', 5);
      const chain = group(half, [s * 36, -22, -11]);
      for (let j = 0; j < 8; j++) {
        const link = mask.ring('*#74687B', [s * (8 + 17 * j), j * (j - 4), -2 * j], 8, 2, chain);
        link.rotation.x = j % 2 ? 1.46 : 0.18;
        link.scale.x = 1.32;
      }
      turn(chain, 5, 59, [0, 0, s * 37]);
    }
    move(mask.mount, 2, 57, [0, 5, 9], 'power2.out');
    turn(mask.mount, 5, 53, [-9, 1, -6]);
  },
    foley(29, 'chain', -7, 0.32, -0.39, 0.33), foley(62, 'ice', -6, 0.21),
    sound(18, 'vfx_shadow', 1.34), sound(68, 'mythic_glass', 0.71, 0.42),
    blade(56, 20, '#FF321C', 12, [-136, -97, 18], [-4, 6, 24], [132, 136, 18]), scatter(69, 'shard', [2, 2], 128, '#FFEED8', 22, 294)),

  // A pair of gas-powered reels work in opposition, changing the course of
  // the dive. Rooftops pass the lens much faster than the far towers.
  'levi-ackerman': act(79, view(0, -19, -26, 19, -9, -23, 12), ({ model, group, move, turn, spark, trail }) => {
    const roof = model(0, 157, [0, -36, -241], [0, 19, 0], 10, 25);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const roofline = group(roof.root, [s * (162 + j * 23), j * 16, -j * 124]);
        roof.box('#796A5D', [0, -72, 0], [83, 158, 109], roofline);
        roof.cut('#8D3A2D', [0, 19, 0], [[-51, 0], [0, 47], [51, 0]], 116, roofline);
        roof.box('#543B35', [21, 33, -29], [16, 60, 16], roofline);
        for (let k = -1; k < 2; k++) roof.box('#382F2D', [k * 21, -19, 56], [12, 21, 2], roofline);
      }
      const rig = model(s > 0 ? 8 : 0, 106, [s * 14, -17, -22], [8, s * -36, s * 31]);
      rig.box('*#635C4E', [0, -2, 0], [42, 89, 23]);
      for (let i = 0; i < 4; i++) rig.box('*#C2CAD0', [-14 + i * 9, -24, 12], [5, 37, 5]);
      rig.rod('*#B8B8AD', [27, -39, 0], [27, 21, 0], 7, 7);
      const reel = group(rig.root, [0, 17, 15]);
      rig.rod('*#343434', [0, 0, 0], [0, 0, 11], 22, 21, reel);
      for (let i = 0; i < 4; i++) rig.box('*#BBB9B4', [0, 0, 13], [39, 3, 3], reel).rotation.z = i * Math.PI / 4;
      rig.ring('*#D6B05B', [0, 0, 13], 18, 1.7, reel);
      const hook = group(rig.root, [0, 39, 7]);
      rig.gem('*#CCD6D8', [0, 0, 0], [8, 24, 5], hook);
      const t = s < 0 ? 27 : 45;
      move(hook, t, 14, [s * 135, 231, -6], 'none');
      rig.cable('#C3D3DA', 1.1, reel, hook, 71, 16);
      trail(hook, t, t + 18, '#C7DADF', 2);
      spark(reel, t, [0, 14, 16], '#D9F0FF', 0.6);
      turn(reel, t, 46, [0, 0, -s * 679], 'power2.out');
      move(rig.mount, 7, 25, [s * 52, 4, 17]);
      move(rig.mount, 53, 41, [92 + s * 44, 173, -86], 'power3.in');
    }
    move(roof.mount, 12, 121, [-68, -103, 226], 'power1.in');
  },
    foley(21, 'string', 9, 0.34, -0.31), foley(39, 'string', 6, 0.27, 0.37), foley(53, 'cloth', -2, 0.3, 0.28, -0.41),
    sound(26, 'vfx_mech', 1.58), sound(45, 'vfx_mech', 1.36), sound(63, 'vfx_stealth', 1.18),
    wire(27, 16, 'ice', 3, [-43, 22], [-198, 165]), wire(45, 16, 'light', 3, [52, 14], [241, 161]),
    vapor(40, 37, '#DEE3DD', 33, [-62, -23], [-102, -75], [-146, -81]),
    scatter(54, 'smoke', [51, -38], -112, '#E7EDF4', 15, 23)),

  'roronoa-zoro': act(90, view(0, 28, -24, 35, 7, 9, 3), ({ model, group, turn, move, spark, trail }) => {
    const compass = model(0, 158, [0, -24, -23], [-56, 23, -11], 23, 33);
    compass.rod('*#C78B31', [0, 0, -7], [0, 0, 1], 57, 55);
    compass.ring('*#FFDC84', [0, 0, 3], 53, 5);
    compass.rod('#E2C79B', [0, 0, 1], [0, 0, 3], 49, 49);
    compass.ring('*#D79830', [0, 64, -3], 11, 3);
    compass.print((c, w) => {
      c.translate(w / 2, w / 2);
      c.fillStyle = '#26323A';
      c.font = 'bold 34px Georgia';
      c.textAlign = 'center';
      for (let j = 0; j < 32; j++) {
        if (j % 8) c.fillRect(-2, -125, 4, j % 4 ? 12 : 27);
        else c.fillText('NESW'[j / 8], 0, -89);
        c.rotate(Math.PI / 16);
      }
    }, [0, 0, 4], 95, 95);
    compass.cut('#21563C', [0, 0, 5], starShape(32, 9, 8), 1);
    const needle = group(compass.root, [0, 0, 9]);
    compass.gem('#D51821', [0, 21, 0], [7, 22, 3], needle);
    compass.gem('*#A3B4D3', [0, -21, 0], [7, 22, 3], needle);
    compass.ball('*#EEBF66', [0, 0, 10], [6, 6, 6]);
    turn(compass.mount, 9, 43, [-12, 3, 7]);
    move(compass.mount, 5, 47, [0, 11, 12]);
    turn(needle, 8, 28, [0, 0, 123], 'back.out(2)');
    turn(needle, 37, 35, [0, 0, -567], 'power2.in');
    spark(needle, 72, [0, 43, 0], '#8DFFA6', 0.54);
    move(needle, 72, 31, [175, 103, 0], 'power1.in');
    trail(needle, 71, 107, '#45E69D', 6);
    move(compass.mount, 74, 56, [-112, -47, -38], 'power3.out');
    turn(compass.mount, 71, 71, [-41, -96, -173]);
  },
    foley(19, 'latch', 4, 0.24), foley(48, 'latch', -1, 0.29), foley(62, 'wood', -4, 0.27),
    sound(33, 'mythic_coin', 1.37), sound(68, 'mythic_snap', 0.8), scatter(72, 'spark', [5, -12], 33, 'gold', 13),
    blade(75, 25, '#B1FFAD', 7, [84, 121], [42, 58], [-102, -111])),

  // The golden scabbard floats above the Round Table. The chairs bow in
  // sequence, converging on the empty seat.
  'saber-artoria': act(102, view(0, 36, -37, 27, -2, 7, -23), ({ model, group, move, turn, spark, trail }) => {
    const table = model(0, 151, [0, -51, -24], [0, 0, 0], 31, 39);
    table.rod('*#5C3C2C', [0, -9, 0], [0, 0, 0], 98, 102);
    for (const r of [46, 91]) table.ring('*#DBA84C', [0, 1, 0], r, 2).rotation.x = Math.PI / 2;
    for (let j = 1; j <= 12; j++) {
      const spoke = group(table.root, [0, 0, 0], [0, j * 360 / 13, 0]);
      const chair = group(spoke, [0, -12, 112]);
      table.box('*#A6733F', [0, 14, 0], [33, 71, 7], chair);
      table.box('*#C9A133', [0, 37, 4], [28, 4, 2], chair);
      table.gem('#243E7A', [0, 12, 5], [12, 19, 2], chair);
      table.box('#1D3C87', [0, 22, -4], [27, 49, 3], chair);
      table.gem('*#FFD765', [0, 49, 0], [12, 12, 6], chair);
      table.gem('+#FFECA0', [0, 2, 68], [4, 1, 14], spoke);
      turn(chair, 32 + j * 3, 29, [-69, 0, 0]);
    }
    turn(table.root, 0, 93, [0, 79, 0], 'sine.inOut');
    move(table.mount, 86, 54, [0, -128, -129], 'power2.in');
    const avalon = model(16, 170, [0, -50, 0], [-4, 20, -44], 33, 32);
    avalon.cut('#1B3F97', [0, 0, 0], [[-11, 66], [11, 66], [9, -52], [0, -66], [-9, -52]], 10);
    for (const s of [-1, 1]) {
      avalon.rod('*#EFA936', [s * 9, -53, 5], [s * 11, 62, 5], 1, 2);
      avalon.tube('*#FFD063', 2, [[0, 3, 7], [s * 6, 17, 7], [0, 30, 7], [s * 8, 45, 7]]);
      avalon.gem('*#FFD67A', [s * 11, 54, 6], [8, 18, 5]).rotation.z = -s * 0.62;
    }
    avalon.gem('+#FDDF75', [0, -54, 2], [11, 14, 8]);
    avalon.gem('*#EFB238', [0, 58, 1], [22, 10, 11]);
    move(avalon.mount, 19, 46, [0, 18, 11], 'power2.out');
    turn(avalon.mount, 19, 56, [0, -8, 18]);
    spark(avalon.root, 66, [0, 53, 13], '#FFDE69', 0.47);
    move(avalon.mount, 78, 51, [-97, -21, -55]);
    turn(avalon.mount, 78, 68, [-11, -34, -9]);
    trail(avalon.root, 83, 143, '#F5C45A', 9);
  },
    foley(18, 'wood', -7, 0.34, -0.26), foley(36, 'wood', -3, 0.33, 0.23), foley(56, 'choir', 5, 0.24),
    sound(7, 'mythic_star', 0.81), sound(68, 'mythic_sword_draw', 0.85),
    orbit(16, 76, '#EAC458', 6, 96, -57, 11, -173, 372), pulse(71, [0, 17, -47], 130, 'gold'),
    fan(82, 'ray', [0, -46, -27], 90, 122, 161, '#EDDD91', 13)),

  // A pair of fangs, independent ears and trailing locks silhouette the
  // giant hound. The jaw opens on the same beat as the cloud of poison.
  sesshomaru: act(86, view(0, -21, -8, 24, 4, -23, 14), ({ model, group, move, turn, spark, trail }) => {
    const hound = model(0, 149, [-131, 7, -114], [19, 84, -19], 31, 33);
    hound.ball('#898DA6', [0, 8, 0], [44, 44, 38]);
    hound.ball('#B7A9B4', [0, -7, 37], [25, 16, 29]);
    hound.ball('#201D32', [0, -4, 62], [13, 8, 6]);
    const jaw = group(hound.root, [0, -19, 14]);
    hound.ball('#A999A7', [0, 0, 23], [23, 10, 29], jaw);
    hound.ball('#67162E', [0, 7, 23], [20, 4, 28], jaw);
    for (const s of [-1, 1]) {
      const ear = group(hound.root, [s * 26, 29, -7], [0, 0, -s * 42]);
      hound.gem('#B0AABD', [0, 12, 0], [22, 38, 17], ear);
      hound.gem('#BE6378', [0, 14, 11], [10, 22, 5], ear);
      turn(ear, 13, 28, [4, -s * 10, -s * 21]);
      const eye = hound.ball('#A40C2E', [s * 21, 14, 31], [14, 5, 6]);
      eye.rotation.z = s * 0.39;
      hound.gem('+#FFBE30', [s * 20, 14, 37], [2, 4, 2]);
      hound.rod('#FFF9D1', [s * 16, -12, 46], [s * 14, -37, 51], 5, 0.3);
      for (let j = 0; j < 3; j++) {
        hound.rod('#8F163E', [s * 27, -j * 6, 32], [s * 40, 4 - j * 7, 19], 2.4, 0.4);
        const lock = group(hound.root, [s * 29, 6 - j * 20, 0]);
        hound.gem('#8495BC', [s * 16, -8, -29], [18, 19, 69], lock);
        turn(lock, 16 + j * 5, 86, [-35 + j * 26, -s * (27 + 6 * j), -s * 14]);
      }
    }
    hound.tube('#3F3BA3', 2.6, [[-10, 35, 29], [-6, 28, 33], [0, 26, 34], [6, 28, 33], [10, 35, 29]]);
    move(hound.mount, 7, 47, [0, 13, -17], 'power2.out');
    turn(hound.mount, 5, 49, [-3, 5, 2]);
    turn(jaw, 37, 21, [44, 0, 0]);
    spark(jaw, 57, [3, 15, 56], '#A7FF59', 0.37);
    turn(hound.mount, 60, 35, [-21, -42, 18]);
    move(hound.mount, 62, 66, [-117, 139, -201], 'power2.in');
    trail(jaw, 54, 118, '#6EEE84', 12);
  },
    foley(16, 'cloth', -8, 0.21), foley(42, 'roar', -3, 0.371),
    vapor(5, 55, '#C0C7EF', 70, [-222, 82, -66], [-71, -9, -64], [46, 22, -53]),
    sound(12, 'vfx_frost', 0.69, 0.22), sound(56, 'mythic_rumble', 1.29),
    scatter(59, 'smoke', [0, -3, 16], -56, '#5FE176', 19, 71), silk(60, 36, '#AAFF66', 7, [3, -9], [92, -21], [155, -52], [167, -121])),

  shanks: act(96, view(0, -19, -29, 33, 6, -17, -23), ({ model, move, turn, spark, group }) => {
    const hat = model(0, 183, [-99, -42, -39], [-17, 7, 32], 25, 44);
    hat.rod('#D88E3B', [0, -3, 0], [0, 1, 0], 69, 67);
    hat.ring('#F0C272', [0, 0, 0], 68, 3).rotation.x = Math.PI / 2;
    hat.ball('#E8AB51', [0, 5, 0], [40, 43, 40]);
    hat.rod('#AE0B19', [0, 0, 0], [0, 14, 0], 43, 42);
    for (let i = 0; i < 7; i++) {
      hat.ring('#AC6A2D', [0, 0.9, 0], 44 + 3.4 * i, 0.47).rotation.x = Math.PI / 2;
      hat.ring('#CE903D', [0, 16 + 4 * i, 0], 40 * Math.sqrt(1 - ((11 + 4 * i) / 43) ** 2), 0.74).rotation.x = Math.PI / 2;
    }
    move(hat.mount, 2, 43, [0, 8, 12], 'power2.out');
    turn(hat.mount, 4, 57, [14, -43, -11]);
    spark(hat.root, 55, [31, 14, 33], '#FFBD73', 0.32);
    move(hat.mount, 66, 64, [88, 85, -36]);
    turn(hat.mount, 61, 93, [0, 42, -21]);
    const fleet = model(10, 159, [0, -45, -121], [0, 0, 0], 37, 37);
    for (let i = -2; i <= 2; i++) {
      const ship = group(fleet.root, [i * 82, 6 * i, i % 2 * 37], [0, -14 * i, i * 6]);
      fleet.cut('#301420', [0, 0, 0], [[-35, 13], [32, 12], [21, -7], [-21, -7]], 22, ship);
      fleet.rod('#48232A', [0, 8, 0], [0, 78, 0], 3, 1, ship);
      fleet.cut('#721C1D', [12, 72, 0], [[0, 9], [29, 1], [0, -6]], 1, ship);
      fleet.rod('#583038', [-21, 64, 1], [22, 64, 1], 1, 1, ship);
      fleet.cut('#E3AC80', [0, 42, 1], [[-19, 0], [-14, 29], [-17, 48], [16, 45], [26, 3]], 4, ship);
      fleet.gem('#711026', [0, 45, 4], [11, 14, 2], ship);
      turn(ship, 64 + Math.abs(i) * 7, 36, [-49, i * 13, i < 0 ? 107 : -117], 'power2.in');
      move(ship, 68 + Math.abs(i) * 7, 57, [107 * i, -92, 0], 'power2.in');
    }
  },
    foley(7, 'gust', -4, 0.26, 0.39, -0.31), foley(25, 'splash', -3, 0.23, -0.24), foley(62, 'knock', -8, 0.28),
    silk(9, 49, '#FFBA73', 7, [-231, -69], [-43, -39], [62, -53], [208, -46]),
    sound(61, 'mythic_thunder', 0.71), pulse(62, [0, -42, -57], 184, '#CA131F'),
    bolt(69, [-180, 95, -97], [-76, -25, -113], '#FF2D29', 0.94), bolt(79, [156, 95, -99], [111, -38, -111], '#FF4637')),

  // Rubber meets wet steel. Each wheel has its own axle under the suspension.
  'cloud-strife': act(97, view(0, -27, -9, 27, 4, -41, -32), ({ model, group, move, turn, trail, spark, floor }) => {
    const bike = model(0, 135, [-198, floor + 37, -67], [0, 31, 0], 15, 20);
    bike.contact([0, -16, 0], 86, 38, 0.72);
    for (const s of [-1, 1]) {
      const wheel = group(bike.root, [s * 63, 0, 0]);
      bike.contact([s * 63, -37, 0], 34, 24, 0.91);
      bike.ring('#141722', [0, 0, 0], 27, 10, wheel);
      bike.ring('*#A3AAB3', [0, 0, 8], 22, 3, wheel);
      for (let i = 0; i < 5; i++) bike.box('*#818B99', [0, 0, 0], [45, 5, 9], wheel).rotation.z = i * Math.PI / 5;
      bike.rod('*#B5ACA1', [0, 0, -7], [0, 0, 11], 11, 10, wheel);
      bike.ring('+#25FBA9', [0, 0, 12], 7, 1.3, wheel);
      turn(wheel, 2, 119, [0, 0, -750], 'none');
      bike.rod('*#56545D', [s * 63, 0, 14], [s * 24, s > 0 ? 67 : 28, 14], 6, 8);
      bike.rod('*#B5B7C7', [-23, 11, s * 19], [-88, 35, s * 19], 6, 8);
    }
    bike.cut('#1B2631', [1, 33, 0], [[-92, 40], [-12, 28], [41, 68], [58, 45], [12, 0], [-28, 0]], 32);
    bike.ball('*#293240', [7, 44, 0], [32, 21, 21]);
    bike.rod('*#808CA3', [14, 66, -33], [14, 66, 33], 3, 3);
    bike.ball('+#C1F9FF', [48, 52, 0], [11, 8, 11]);
    for (let i = 0; i < 4; i++) bike.box('*#76828D', [-21 + i * 9, 16, 18], [6, 24, 7]).rotation.z = -0.5;
    move(bike.mount, 0, 49, [-2, floor + 37, 7], 'power2.out');
    turn(bike.mount, 9, 37, [-6, -27, 0]);
    spark(bike.root, 42, [48, 52, 12], '#ACF3FF');
    move(bike.mount, 55, 22, [6, floor + 69, 9]);
    turn(bike.mount, 55, 22, [3, -18, 31]);
    move(bike.mount, 77, 41, [316, 44, -33], 'power2.in');
    trail(group(bike.root, [-75, 35, 21]), 61, 119, '#1ADDA7', 9);
  },
    foley(9, 'engine', 3, 0.32, -0.38, 0.21), foley(62, 'chain', -6, 0.25, 0.21),
    sound(11, 'mythic_drill', 0.74), sound(62, 'vfx_mech', 1.05), scatter(47, 'spark', [-68, -96, 7], 159, 'gold', 22, 33),
    vapor(53, 38, '#B5D9D5', 48, [-61, -91, 4], [-104, -59], [-192, -49]), wire(83, 34, 'ice', 5, [24, -23], [235, 113])),

  // A slice takes the first shot. The other seven fly clear a beat later.
  dante: act(84, view(0, 16, -39, 38, 6, 12, 8), ({ model, group, move, turn, spark, trail }) => {
    const pizza = model(0, 141, [0, -23, -44], [11, -109, -6], 25, 30);
    for (let i = 0; i < 8; i++) {
      const spoke = group(pizza.root, [0, 0, 0], [0, i * 45, 0]);
      const wedge = group(spoke, [0, 0, 0], [-90, 0, 0]);
      pizza.cut('#D58037', [0, 36, 0], [[0, 0], [28, 67], [10, 72], [-10, 72], [-28, 67]], 6, wedge);
      pizza.cut('#FFC657', [0, 33, 4], [[0, 0], [25, 61], [0, 66], [-25, 61]], 3, wedge);
      pizza.tube('#C96428', 5, [[-26, 66, 4], [0, 71, 4], [26, 66, 4]], wedge);
      for (let j = 0; j < 3; j++) {
        const x = j === 0 ? 0 : j === 1 ? -11 : 12;
        pizza.rod('#BA1E1C', [x, j ? 50 : 27, 5], [x, j ? 50 : 27, 7], 8, 8, wedge);
        pizza.gem('#7D9D36', [x + 5, j ? 58 : 36, 7], [2, 4, 1], wedge);
      }
      if (i === 0) {
        move(wedge, 31, 19, [0, 54, 7]);
        turn(wedge, 29, 21, [-23, 0, 33]);
        spark(wedge, 53, [0, 29, 14], '#FFB345', 0.49);
        trail(wedge, 56, 107, '#FFBD55', 4);
      }
      const t = i ? 62 + i * 2 : 54;
      move(wedge, t, 47, [0, i ? 21 + i * 9 : 179, -269], 'power2.in');
      turn(wedge, t, 47, [243, i * 37, 118]);
    }
    move(pizza.mount, 7, 37, [0, -4, 7]);
    turn(pizza.mount, 3, 54, [23, 17, -11], 'power2.out');
    turn(pizza.root, 59, 49, [24, 126, 14]);
  },
    foley(7, 'paper', -8, 0.29), foley(52, 'shot', 2, 0.33, -0.28), foley(66, 'shot', -2, 0.31, 0.31),
    sound(11, 'card_inspect_flip', 1.29), sound(53, 'mythic_snap', 0.83), sound(66, 'mythic_snap', 1.12),
    wire(45, 10, '#FFB450', 3, [-164, -17, 7], [0, 79, -16]), wire(58, 12, '#FF6022', 4, [174, -47, 21], [-17, 1]),
    scatter(66, 'ember', [-7, 21, -19], 93, '#E6321D', 24, 237)),

  link: act(106, view(0, 28, -25, 42, -4, 11, -39), ({ model, group, move, turn, size, spark, trail, floor }) => {
    const coffer = model(0, 171, [0, 11, 12], [0, 45, -12], 17, 38);
    const lid = group(coffer.root, [0, 24, -32]);
    coffer.box('#804022', [0, 1, 0], [108, 48, 64]);
    coffer.rod('#A25327', [-53, 0, 32], [53, 0, 32], 32, 32, lid).scale.z = 0.93;
    coffer.contact([0, -25, 0], 99, 65, 0.94);
    coffer.box('*#E2B461', [0, 21, 33], [27, 21, 6]);
    coffer.rod('#160F16', [0, 22, 36], [0, 22, 38], 5, 5);
    coffer.box('#170F17', [0, 16, 38], [5, 10, 1]);
    for (const x of [-48, -28, 28, 48]) {
      coffer.box('*#6E707E', [x, 0, 0], [8, 49, 69]);
      coffer.rod('*#74727A', [x - 4, 0, 32], [x + 4, 0, 32], 34, 34, lid);
      for (const y of [-18, 12]) coffer.ball('*#D29534', [x, y, 35], [3, 3, 2]);
    }
    coffer.box('+#FFE89B', [0, 25, 0], [102, 3, 61]);
    move(coffer.mount, 0, 32, [0, floor + 25, 11], 'bounce.out');
    turn(coffer.mount, 5, 26, [0, -9, 0]);
    turn(lid, 30, 11, [-9, 0, 0]);
    turn(lid, 42, 22, [-113, 0, 0], 'back.out(1.42)');
    spark(coffer.root, 51, [0, 36, 23], '#FFDD67', 1.14);
    size(coffer.root, 93, 26, [1.32, 0.01, 1.05], 'power2.in');
    const relic = model(49, 178, [0, floor + 48, 9], [0, -151, 0], 24, 28);
    for (const x of [-1, 0, 1]) {
      const piece = relic.cut('*#FFCC19', [x * 23, x ? -19 : 21, 0], [[-22, -19], [0, 19], [22, -19]], 8);
      move(piece, 97, 49, [x * 131, x ? -55 : 102, -65]);
      trail(piece, 92, 153, '#FFDA31', 5);
    }
    move(relic.mount, 46, 42, [0, 24, 4], 'power2.out');
    turn(relic.mount, 46, 49, [-13, 3, 2], 'power2.out');
  },
    foley(16, 'wood', -5, 0.41), foley(32, 'latch', -4, 0.27), foley(54, 'chime', 5, 0.24),
    sound(20, 'vfx_impact', 1.29, 0.23), sound(43, 'mythic_coin', 1.18), sound(66, 'mythic_star', 1.37),
    fan(51, 'ray', [0, -63, -32], 90, 83, 200, '#FFD758', 14), scatter(72, 'star', [1, -22], 90, 'gold', 13, 99),
    pulse(92, [0, 25, -69], 108, '#FFEB75')),

  // Tarnished gold under a single scarlet butterfly. The wings on the helm
  // separate into individual vanes as the insect leaves the visor.
  malenia: act(99, view(0, 16, -13, 27, -3, 13, 21), ({ model, group, turn, move, trail, spark }) => {
    const helm = model(0, 163, [0, -12, -42], [6, 55, 24], 26, 46);
    helm.ball('*#B98138', [0, 9, 0], [38, 43, 40]);
    helm.rod('#2E160F', [0, -29, 0], [0, 5, 0], 32, 39);
    helm.ring('*#FFCE6D', [0, 4, 0], 39, 3).rotation.x = Math.PI / 2;
    helm.gem('*#FFCB67', [0, 5, 40], [12, 36, 7]);
    for (const s of [-1, 1]) {
      helm.cut('*#CD9445', [s * 24, -19, 25], [[s * 13, 19], [-s * 18, 10], [-s * 7, -7], [s * 8, -38]], 10).rotation.y = s * 0.52;
      helm.ball('*#CD9235', [s * 38, 0, 5], [8, 17, 14]);
      for (let i = 0; i < 6; i++) {
        const wing = group(helm.root, [s * 35, 3, -i * 3], [0, 0, -s * 124]);
        helm.cut('*#DCAA56', [0, 36, 0], [[-7, 0], [9, 11], [7, 51], [s * 14, 81], [-8, 44]], 4, wing);
        helm.rod('*#F7D781', [0, 6, 3], [0, 58, 3], 2, 0.4, wing);
        turn(wing, 11 + i * 4, 42, [16, -s * 12, -s * (27 + i * 12)], 'power2.out');
        move(wing, 88 + i * 2, 39, [s * (74 + i * 11), 111 - i * 21, -62], 'power1.in');
      }
    }
    turn(helm.mount, 8, 69, [-3, -19, -12]);
    move(helm.mount, 2, 60, [0, -7, -2]);
    move(helm.mount, 77, 42, [0, -164, -114], 'power2.in');
    const moth = model(29, 194, [-123, 61, 31], [22, 26, 7], 14, 37);
    for (const s of [-1, 1]) {
      const wing = group(moth.root);
      moth.root.scale.setScalar(1.48);
      moth.tube('#3C1720', 0.9, [[0, 1, 0], [s * 3, 11, 0], [s * 9, 17, 0]], wing);
      moth.cut('#B80524', [s * 13, 3, 1], [[0, 1], [s * 22, 14], [s * 24, 2], [s * 11, -4], [s * 7, -12]], 1, wing);
      moth.gem('+#FF8C13', [s * 16, 5, 3], [3, 5, 2], wing);
      for (let i = 0; i < 12; i++) turn(wing, 31 + 11 * i, 11, [0, s * (i % 2 ? 31 : -63), 0]);
    }
    move(moth.mount, 28, 41, [-17, 14, 46], 'power2.out');
    spark(moth.root, 74, [14, 2, 5], '#FF6B23', 0.29);
    move(moth.mount, 84, 36, [99, 74, 11]);
    move(moth.mount, 120, 48, [155, -33, -62]);
    trail(moth.root, 81, 169, '#FB3632', 6);
  },
    foley(27, 'steel', -4, 0.19), foley(48, 'wing', 7, 0.18, 0.22), foley(64, 'wing', 10, 0.15, 0.14),
    sound(22, 'mythic_wings', 0.74), sound(80, 'vfx_shadow', 1.36), scatter(74, 'ember', [-7, 7, 29], 65, '#FA2531', 23, 113),
    silk(85, 51, '#E34B44', 12, [-6, -68, -75], [61, -9, -94], [92, 89, -37], [142, 113])),

  'ryu-hayabusa': act(81, view(0, 27, -16, 23, 8, 29, 47), ({ model, group, move, turn, trail, spark }) => {
    const ninpo = model(0, 141, [0, 13, -21], [-13, 0, 0], 24, 21);
    // Stagger the body along the same helix as the head.
    for (let i = 0; i < 17; i++) {
      const t = i * 2;
      const bone = group(ninpo.root, [0, 102, 0], [0, -135, 0]);
      const spine = group(bone, [83, 0, 0]);
      const r = i ? 22 - i : 24;
      ninpo.ball(i % 2 ? '*#292E63' : '*#385AA4', [0, 0, 0], [r, r, r * 1.41], spine);
      ninpo.gem('+#66A6F5', [r, 1, 0], [5, r * 0.81, r * 0.5], spine);
      ninpo.gem('*#CCD7FA', [0, r, 4], [r * 0.47, 19, 7], spine).rotation.x = 0.62;
      if (!i) {
        ninpo.ball('*#2E345B', [0, -3, -19], [16, 13, 27], spine);
        for (const s of [-1, 1]) {
          ninpo.rod('*#CCD6F3', [s * 15, 5, 6], [s * 29, 37, 46], 8, 0.8, spine);
          ninpo.gem('+#FF780E', [s * 17, 7, -16], [6, 3, 5], spine);
          ninpo.tube('*#5EB4DB', 1.2, [[s * 8, -5, -37], [s * 36, 11, -21], [s * 39, -4, 33]], spine);
        }
        spark(spine, 52, [0, -7, -36], '#FD9532');
        trail(group(spine, [0, -2, -37]), 41, 90, '#FB5620', 13);
      }
      turn(bone, t, 82, [0, 312, 0], 'none');
      move(bone, t, 66, [0, -95, 0], 'none');
      move(bone, t + 66, 29, [0, 106, 0], 'power2.in');
    }
    move(ninpo.mount, 65, 36, [0, 21, -126]);
  },
    foley(22, 'growl', 6, 0.22, -0.28, 0.31), foley(43, 'fire', 2, 0.28),
    sound(9, 'mythic_drill', 1.16, 0.25), sound(50, 'vfx_flame', 1.29),
    orbit(16, 68, '#1F99EA', 8, 97, 105, -184, 20, -409, 16), fire(51, 35, '#FA661C', 22, [-62, -23], [-87, -72], [9, -92], [83, -67])),

  // The meditation capsule. Its two toothed shells separate as the red
  // reflection in the corridor cuts through the seam.
  'darth-vader': act(107, view(0, -4, -5, 31, 0, 0, 13, 38), ({ model, group, move, turn, spark, floor }) => {
    const chamber = model(0, 202, [0, 4, -42], [0, -33, 0], 20, 54);
    for (const s of [-1, 1]) {
      const half = group(chamber.root, [0, s * 4, 0], [s < 0 ? 180 : 0, 0, 0]);
      chamber.rod('*#292931', [0, 18, 0], [0, 66, 0], 88, 52, half);
      chamber.rod('*#11141A', [0, 54, 0], [0, 73, 0], 64, 46, half);
      chamber.ring('*#6A686B', [0, 19, 0], 88, 2, half).rotation.x = Math.PI / 2;
      for (let i = 0; i < 18; i++) {
        const tooth = group(half, [0, 0, 0], [0, i * 20 + s * 5, 0]);
        chamber.cut('*#3A3741', [0, 9, 86], [[-16, 19], [0, -8], [16, 19]], 8, tooth);
        chamber.rod('*#4F4F54', [0, 19, 87], [0, 51, 64], 1, 2, tooth);
        if (i % 3 === 0) chamber.box('+#FC110A', [0, 28, 82], [11, 3, 3], tooth);
      }
      move(half, 36, 22, [0, 12 * s, 0], 'power3.out');
      move(half, 62, 53, [0, s > 0 ? 191 : floor - 18, -38], 'power2.inOut');
      turn(half, 62, 58, [s > 0 ? -23 : 204, 0, 0]);
    }
    turn(chamber.mount, 3, 53, [0, 1, 0], 'power1.out');
    const line = model(36, 102, [0, 4, 31], [0, 0, 0], 25, 12);
    line.rod('+#FA0A0D', [-82, 0, 0], [82, 0, 0], 1.6);
    spark(line.root, 59, [1, 0, 1], '#FF1408', 0.94);
  },
    foley(16, 'servo', -9, 0.35, 0.2), foley(45, 'latch', -8, 0.27), foley(66, 'gust', -7, 0.28),
    sound(4, 'mythic_rumble', 0.54), sound(35, 'vfx_mech', 0.64), sound(69, 'vfx_shadow', 0.61, 0.34),
    vapor(40, 62, '#A6A8AE', 52, [-59, 2, 19], [-117, 18], [-164, 71]), vapor(43, 58, '#A6A8AE', 36, [63, 2, 12], [97, 16], [176, -16]),
    wire(72, 39, '#F51610', 9, [0, -95, -60], [0, 141, -73])),
};
