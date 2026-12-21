import { view, foley, wire, blade, vapor, orbit, scatter, shock, pulse, bolt, sound, dial, fan, fracture } from '../score';
import { act, type Openings } from './rig';

export const machines: Openings = {
  'bt-7274': act(96, view(0, -21, -16, 29, 1, -8, 24), ({ model, group, move, turn, spark, trail }) => {
    // Protocol 3: the pilot seat departs through the top of the clamshell.
    const hatch = model(0, 174, [-41, -21, -74], [0, -47, -13], 21, 39);
    hatch.box('*#2C383E', [0, 0, -27], [131, 117, 41]);
    for (const s of [-1, 1]) {
      const door = group(hatch.root, [0, s * 68, 0]);
      hatch.box('*#738C72', [0, -s * 34, 11], [134, 64, 34], door);
      hatch.box('#CE6324', [-34, -s * 34, 29], [16, 64, 4], door);
      for (let j = 0; j < 5; j++) hatch.box('#1D2729', [41, -s * (12 + j * 9), 30], [31, 5, 4], door);
      hatch.rod('*#BFC0B4', [-73, 0, 2], [73, 0, 2], 7, 7, door);
      if (s > 0) {
        hatch.rod('*#1A2228', [0, -36, 27], [0, -36, 42], 27, 24, door);
        hatch.ring('*#C48646', [0, -36, 43], 21, 3, door);
        hatch.ball('+#0DC4FF', [0, -36, 42], [16, 16, 7], door);
        spark(door, 33, [0, -36, 53], '#1DCCFF', 0.53);
      }
      turn(door, 37, 27, [s * -106, 0, 0], 'back.out(1.13)');
      move(door, 37, 23, [0, s * 85, 7]);
    }
    const seat = group(hatch.root, [0, 0, 3]);
    hatch.box('#353336', [0, 0, 1], [51, 91, 13], seat);
    hatch.box('#CB641F', [0, -38, 12], [46, 11, 34], seat);
    hatch.ball('*#586971', [0, 28, 12], [18, 19, 16], seat);
    hatch.box('+#86CDF1', [0, 31, 27], [25, 4, 3], seat);
    hatch.box('+#86CDF1', [0, 25, 27], [4, 10, 3], seat);
    move(hatch.mount, 2, 34, [0, 5, 5], 'power2.out');
    turn(hatch.mount, 6, 43, [1, 5, -2]);
    move(seat, 49, 16, [0, -7, 47]);
    move(seat, 65, 36, [-23, 249, -39], 'power2.in');
    trail(seat, 63, 107, '#7CC8FF', 15);
    move(hatch.mount, 66, 51, [0, -196, -121], 'power1.in');
  },
    foley(12, 'servo', -7, 0.32), foley(39, 'latch', -9, 0.34), foley(65, 'shot', -8, 0.27), foley(69, 'gust', 4, 0.21),
    sound(11, 'vfx_mech', 0.81), sound(36, 'mythic_snap', 0.62), sound(67, 'mythic_explosion', 1.31, 0.27),
    scatter(66, 'smoke', [0, -38, 24], -96, '#9EACB5', 17, 127), wire(75, 23, '#FF822C', 9, [3, -44, 8], [-21, 201, 12])),

  'master-chief': act(97, view(0, 27, -7, 33, 2, 12, 12, 28), ({ model, group, move, turn, spark, trail }) => {
    const pod = model(0, 155, [0, -7, -27], [0, -59, -8], 18, 36);
    pod.box('*#2C3B3A', [0, -6, -33], [141, 181, 24]);
    for (const s of [-1, 1]) {
      const cover = group(pod.root, [s * 36, -4, 39]);
      pod.box('*#435047', [0, 0, 0], [71, 179, 17], cover);
      pod.cut('*#688B9F', [0, 19, 9], [[-24, 57], [23, 57], [23, -32], [10, -57], [-23, -57]], 3, cover);
      pod.box('+#59D9EF', [s * 24, -61, 10], [4, 31, 2], cover);
      const hinge = group(pod.root, [s * 71, 0, 19]);
      pod.box('*#718078', [0, 0, 0], [18, 183, 41], hinge);
      for (let j = 0; j < 7; j++) pod.box('#ADB4AE', [0, 64 - j * 20, 21], [13, 2, 3], hinge);
      move(hinge, 21, 33, [s * 121, 0, 0]);
      move(cover, 27, 28, [s * 104, 0, 24], 'power2.out');
      turn(cover, 37, 27, [0, -s * 79, 0]);
    }
    const helmet = group(pod.root, [0, 12, 0]);
    pod.ball('*#536338', [0, 4, 0], [47, 49, 42], helmet);
    pod.box('*#758050', [0, 33, 28], [78, 13, 36], helmet);
    pod.cut('*#FF9F14', [0, 8, 43], [[-39, 19], [39, 19], [33, -10], [17, -11], [11, -21], [-10, -21], [-16, -12], [-32, -9]], 9, helmet);
    pod.rod('+#FFE9A7', [-27, 19, 49], [21, 19, 49], 1.2, 0.5, helmet);
    for (const s of [-1, 1]) {
      pod.box('*#3D4F36', [s * 37, -13, 29], [16, 39, 26], helmet).rotation.z = -s * 0.35;
      pod.rod('*#242B27', [s * 27, -26, 31], [s * 27, -26, 44], 8, 7, helmet);
    }
    pod.box('*#566447', [0, -30, 30], [42, 13, 27], helmet);
    turn(pod.mount, 0, 44, [-2, 4, 0]);
    move(helmet, 29, 36, [0, 12, 36]);
    turn(helmet, 49, 29, [-7, -14, 0]);
    spark(helmet, 66, [22, 17, 56], '#FFC24B', 0.34);
    trail(group(helmet, [21, 16, 49]), 67, 117, '#EFCC64', 5);
    move(pod.mount, 71, 49, [-159, -39, -136], 'power2.in');
  },
    foley(7, 'ice', -5, 0.23), foley(25, 'servo', -8, 0.33, -0.29, 0.37), foley(63, 'latch', -4, 0.27),
    sound(7, 'mythic_rumble', 0.82, 0.25), sound(25, 'vfx_mech', 1.06), sound(64, 'stat_bonus', 1.12, 0.23),
    vapor(28, 39, '#93C6D9', 56, [0, -69, 24], [-87, -13], [-137, 79]),
    vapor(30, 37, '#9ED6E5', 48, [0, -61, 21], [89, -13], [126, 54]), wire(58, 25, '#F5AF27', 4, [-84, 27, 55], [116, 22, 49])),

  'nero-dmc': act(84, view(0, 15, -12, 31, 4, 18, 11), ({ model, group, move, turn, spark, trail }) => {
    const arm = model(0, 147, [-67, -71, -91], [4, -51, -67], 25, 41);
    arm.rod('*#2A4553', [0, -86, 0], [0, -23, 0], 32, 19);
    for (let i = 0; i < 4; i++) arm.rod('*#CFD3E5', [0, -78 + i * 13, 0], [0, -72 + i * 13, 0], 35 - i * 4, 34 - i * 4);
    arm.box('*#304778', [0, 0, 0], [61, 51, 22]);
    arm.rod('*#232438', [0, 0, 8], [0, 0, 16], 23, 21);
    arm.ring('+#34B3FE', [0, 0, 18], 15, 3);
    for (let i = 0; i < 5; i++) {
      const x = i === 4 ? -29 : i * 15 - 22;
      const base = group(arm.root, [x, i === 4 ? -3 : 25, 0], [-71, 0, 0]);
      const tip = group(base, [0, 24, 0], [68, 0, 0]);
      arm.rod('*#8BB0C3', [0, 0, 0], [0, 24, 0], 7, 5, base);
      arm.ball('*#243562', [0, 0, 0], [7, 7, 7], tip);
      arm.rod('*#A6B4C7', [0, 4, 0], [0, 27 - Math.abs(i - 1) * 3, 0], 5, 3, tip);
      turn(base, 15 + i * 3, 19, [11, 0, i === 4 ? 61 : (1.5 - i) * 9]);
      turn(tip, 18 + i * 3, 19, [20, 0, 0]);
      turn(base, 59, 14, [83, 0, i === 4 ? 44 : 0]);
      turn(tip, 57, 14, [99, 0, 0]);
    }
    move(arm.mount, 0, 46, [0, 12, 14], 'power2.out');
    turn(arm.mount, 2, 43, [-11, -6, -21]);
    const dart = group(arm.root, [0, 0, 21]);
    arm.gem('+#5EE5FF', [0, 0, 0], [11, 11, 19], dart);
    spark(dart, 45, [0, 0, 8], '#22BDFF', 0.68);
    arm.cable('+#239DD9', 1.1, group(arm.root, [0, 0, 21]), dart, 69, 13);
    move(dart, 46, 16, [144, 67, 45], 'none');
    move(dart, 62, 18, [2, 2, 16], 'power1.in');
    trail(dart, 45, 80, '#48B8ED', 7);
    move(arm.mount, 70, 38, [-122, -67, -42]);
  },
    foley(12, 'latch', 2, 0.31), foley(43, 'string', -8, 0.31, -0.21, 0.46), foley(65, 'servo', 5, 0.28, 0.39, 0.06),
    sound(15, 'vfx_mech', 1.19), sound(45, 'mythic_laser', 1.42), sound(67, 'mythic_snap', 0.91),
    bolt(49, [14, 25, 33], [137, 16, 35], '#39C5FF', 0.8), pulse(76, [-48, -9, 8], 82, '#167ADA')),

  'samus-aran': act(87, view(0, -19, -9, 29, -7, -19, 9), ({ model, group, move, turn, size, spark, trail }) => {
    const cannon = model(0, 144, [136, -66, -53], [12, -97, 0], 24, 31);
    cannon.rod('*#286849', [0, 0, -86], [0, 0, 45], 41, 28);
    cannon.rod('*#D2671B', [0, 0, -89], [0, 0, -35], 47, 42);
    cannon.rod('#111F28', [0, 0, 42], [0, 0, 48], 23, 24);
    cannon.ring('+#7DF93E', [0, 0, 48], 24, 2);
    for (let i = 0; i < 6; i++) {
      const rail = group(cannon.root, [0, 0, 0], [0, 0, 60 * i]);
      const fin = group(rail, [0, 31, 0]);
      cannon.box('*#4B8770', [0, 2, 9], [17, 12, 72], fin);
      cannon.box('+#6CCF12', [0, 9, 14], [6, 2, 48], fin);
      move(fin, 29 + i, 19, [0, 42, -16]);
      turn(fin, 31, 23, [-17, 0, 0]);
      turn(fin, 61, 13, [1, 0, 0]);
      move(fin, 63, 13, [0, 33, 1]);
    }
    const charge = group(cannon.root, [0, 0, 57]);
    cannon.ball('+#75FC40', [0, 0, 0], [18, 18, 18], charge);
    for (let i = 0; i < 3; i++) cannon.ring('+#B6FD5D', [0, 0, 0], 21 + i * 5, 1, charge).rotation.x = i * 0.79;
    charge.scale.setScalar(0.01);
    size(charge, 25, 32, 1.18, 'power1.in');
    turn(charge, 13, 69, [133, -320, 153]);
    move(cannon.mount, 7, 37, [13, 4, -11]);
    turn(cannon.mount, 12, 36, [-9, -23, 37]);
    spark(charge, 58, [1, 1, 19], '#A6F52F', 0.71);
    move(charge, 58, 24, [-149, 53, 201], 'power1.in');
    trail(charge, 57, 86, '#6FC628', 21);
    move(cannon.mount, 59, 39, [122, -37, -96], 'power3.out');
  },
    foley(21, 'surge', 4, 0.25, 0.26), foley(57, 'ray', -4, 0.33, 0.23, -0.46),
    sound(14, 'mythic_charge', 1.13), sound(58, 'mythic_laser', 0.64), pulse(61, [-12, 13, 27], 99, '#96FB31'),
    scatter(59, 'spark', [-7, 18, 13], 147, '#AEFD4B', 19, 67)),

  'iron-man': act(98, view(0, 22, -13, 29, 4, 17, 17, 27), ({ model, group, move, turn, size, spark }) => {
    const core = model(0, 162, [0, 3, -27], [13, -59, -35], 16, 63);
    core.rod('*#661821', [0, 0, -13], [0, 0, 3], 65, 66);
    core.ring('*#C48633', [0, 0, 5], 63, 4);
    core.ring('#81CBD2', [0, 0, 7], 46, 11);
    for (let i = 0; i < 10; i++) {
      const spoke = group(core.root, [0, 0, 0], [0, 0, 36 * i]);
      const coil = group(spoke, [0, 127, 39], [0, 90, 0]);
      core.box('*#C6804D', [0, 0, 0], [15, 24, 17], coil);
      for (let j = -2; j < 3; j++) core.box('*#F3AB6A', [0, j * 4, 0], [17, 2, 19], coil);
      core.rod('*#4C5357', [0, 24, 22], [0, 37, 14], 2, 3, spoke);
      move(coil, 4 + 3 * i, 21, [0, 46, 16], 'power3.in');
      turn(coil, 3 + 3 * i, 21, [0, 0, 0]);
      if (i % 3 === 0) spark(coil, 25 + 3 * i, [0, 0, 11], '#C2F3FF', 0.36);
    }
    const insert = group(core.root, [0, 0, 117]);
    core.rod('*#656979', [0, 0, -7], [0, 0, 4], 32, 28, insert);
    core.ring('*#D3D7E1', [0, 0, 4], 23, 3, insert);
    const light = core.rod('+#94EAFF', [0, 0, 4], [0, 0, 6], 17, 18, insert);
    light.scale.setScalar(0.01);
    size(light, 57, 16, 1, 'power1.in');
    move(insert, 17, 41, [0, 0, 25], 'power2.in');
    turn(insert, 20, 45, [0, 0, 173]);
    turn(core.mount, 0, 64, [-9, 7, 117]);
    spark(insert, 69, [0, 0, 11], '#82DFFF', 0.68);
    move(core.mount, 73, 52, [0, -26, -136]);
    turn(core.mount, 68, 61, [73, 2, 206]);
  },
    foley(21, 'servo', 1, 0.24, -0.21, 0.12), foley(48, 'latch', -2, 0.3), foley(59, 'surge', 5, 0.2),
    sound(7, 'vfx_mech', 1.41), sound(49, 'mythic_snap', 0.89), sound(57, 'mythic_charge', 1.51),
    dial(65, 'reactor', [0, 4, -16], 171, '#5FCFEB', 65, 4), pulse(77, [0, 9, 11], 143, '#69D9FE')),

  magneto: act(107, view(0, 27, -17, 24, 5, 26, -8), ({ model, group, move, turn, spark, trail, narrow }) => {
    const bridge = model(0, 182, [0, -7, -83 - 72 * narrow], [0, -16, 0], 21, 43);
    const decks = Array.from({ length: 9 }, (_, i) => group(bridge.root, [(i - 4) * 43, -36, 0]));
    for (const s of [-1, 1]) {
      const tower = group(bridge.root, [s * 97, 0, 0]);
      for (const a of [-1, 1]) {
        bridge.box('*#B53D32', [0, -8, a * 25], [11, 176, 12], tower);
        bridge.tube('*#DD624A', 2, [[s * 107, -37, a * 25], [s * 31, 24, a * 25], [0, 69, a * 25],
          [-s * 33, 37, a * 25], [-s * 95, 4, a * 25]], tower);
        // The hangers stay attached to their own dislodged section until it
        // snaps free. The first span fails at the centre, then the outer bays.
        for (const [x, y, section] of [[-78, 11, 0], [-33, 37, 1], [31, 24, 3], [68, -7, 4]] as const) {
          const top = group(tower, [s * x, y, a * 25]);
          const deck = decks[4 + section * s]!;
          const socket = group(deck, [s * (97 + x - 43 * section), 6, 25 * a]);
          const sever = 36 + section * 7 + a * 2;
          bridge.cable('*#FA8862', 0.89, top, socket, sever, 9);
          if (a === 1 && section % 2 === 0) spark(socket, sever, [0, 0, 0], '#FFA757', 0.39);
        }
      }
      for (const y of [65, 19, -21, -47]) bridge.box('#99352B', [0, y, 0], [10, 9, 57], tower);
      turn(tower, 38, 41, [-s * 16, s * 24, -s * 23]);
      move(tower, 38, 64, [s * 128, 65, -47], 'power1.inOut');
      spark(tower, 49, [0, -37, 25], '#F8376A', 0.58);
    }
    for (let i = -4; i <= 4; i++) {
      const deck = decks[i + 4]!;
      bridge.box('*#6A6D76', [0, 0, 0], [43, 13, 53], deck);
      bridge.box('#F1C458', [0, 7, 0], [26, 2, 2], deck);
      bridge.box('#A54034', [0, 0, 27], [43, 9, 3], deck);
      const t = 21 + 7 * Math.abs(i);
      move(deck, t, 49, [i * 51, 112 - 9 * i * i, 47 * Math.sin(i)], 'power2.inOut');
      turn(deck, t + 6, 54, [-44 * i, 24 * i, -i * 21]);
      move(deck, t + 49, 48, [i * 102, 210, -139]);
      if (i % 2 === 0) trail(deck, t, t + 79, '#AD144A', 6);
    }
    turn(bridge.mount, 13, 64, [6, 14, -4]);
    move(bridge.mount, 85, 77, [0, 99, -186]);
  },
    foley(14, 'steel', -12, 0.26, -0.22), foley(42, 'rubble', -5, 0.27, 0.32, -0.12), foley(57, 'chain', -8, 0.28, -0.23, 0.36),
    foley(76, 'string', -9, 0.32, 0.35),
    sound(15, 'mythic_rumble', 0.68), sound(58, 'vfx_mech', 0.71), sound(81, 'mythic_charge', 1.21),
    bolt(49, [-91, -28, -52], [0, 108, -43], '#D41F4A', 0.71), bolt(61, [94, -21, -59], [12, 97, -21], '#AF317E', 0.77),
    orbit(48, 62, '#C62067', 7, 147, -64, 144, -22, 319, 19)),

  megatron: act(95, view(0, -28, -12, 31, 4, -26, 13), ({ model, group, move, turn, spark, trail }) => {
    const tank = model(0, 144, [93, -23, -113], [0, -97, 7], 21, 26);
    tank.box('*#545264', [0, 0, 0], [83, 34, 128]);
    const turret = group(tank.root, [0, 24, 0]);
    tank.cut('*#A8A9AE', [0, 0, 0], [[-54, 0], [-32, 34], [32, 34], [54, 0]], 78, turret);
    tank.rod('*#251E31', [0, 0, 31], [0, 0, 109], 13, 9, turret);
    tank.rod('*#ADADBC', [0, 0, 88], [0, 0, 112], 16, 16, turret);
    tank.rod('+#B11CF6', [0, 0, 110], [0, 0, 114], 11, 11, turret);
    for (const s of [-1, 1]) {
      const track = group(tank.root, [s * 52, -13, -2]);
      tank.box('*#242434', [0, 0, 0], [27, 38, 146], track);
      for (let j = 0; j < 5; j++) {
        const z = 29 * j - 58;
        tank.rod('*#888A92', [s * 13, 0, z], [s * 16, 0, z], 13, 12, track);
        tank.box('#282334', [s * 17, 0, z], [3, 5, 5], track);
        tank.box('*#4C4557', [0, -19, z], [28, 4, 17], track);
      }
      tank.box('+#E62350', [0, 7, 74], [17, 3, 2], track);
      move(track, 49, 37, [s * 87, 47, -38]);
      turn(track, 53, 38, [74, 0, -s * 49]);
      trail(group(track, [0, 0, 66]), 52, 94, '#AB53EE', 6);
    }
    move(tank.mount, 7, 39, [2, -17, -34]);
    tank.box('*#2E2631', [0, 0, 66], [61, 23, 8]);
    for (let j = -3; j <= 3; j++) tank.box('*#BCC2CC', [8 * j, 1, 71], [4, 17, 3]);
    tank.gem('+#FF252A', [0, 9, 41], [3, 5, 2], turret);
    for (const s of [-1, 1]) {
      tank.box('*#35314A', [33 * s, 2, 39], [19, 9, 4], turret);
      tank.box('+#ED3628', [33 * s, 1, 42], [13, 3, 2], turret);
    }
    turn(tank.mount, 1, 41, [9, -53, -2]);
    turn(turret, 15, 31, [0, 41, -4]);
    spark(turret, 48, [0, 0, 119], '#C338EF', 0.6);
    turn(turret, 51, 48, [37, 127, 24]);
    move(tank.mount, 61, 58, [112, 137, -138], 'power2.in');
  },
    foley(10, 'engine', -10, 0.25), foley(35, 'servo', -8, 0.36, -0.32, 0.31), foley(70, 'latch', -5, 0.29),
    sound(9, 'mythic_drill', 0.71), sound(50, 'vfx_mech', 0.94), sound(82, 'mythic_charge', 1.33),
    vapor(28, 41, '#6F6079', 34, [139, -39, -77], [86, -27], [167, -11]), scatter(61, 'spark', [57, -8, 24], 31, '#B499F6', 13, 62)),

  'optimus-prime': act(102, view(0, 22, -9, 23, -2, 22, -15), ({ model, group, move, turn, spark, floor }) => {
    // Cab splits on the centre seam. The axle and wheel assemblies stay
    // with the lower frame as the windshields hinge into a breastplate.
    const cab = model(0, 169, [-161, floor + 29, -184], [0, 58, 0], 24, 37);
    cab.contact([0, -11, -7], 89, 138, 0.76);
    for (const s of [-1, 1]) {
      const half = group(cab.root, [s * 31, 0, 0]);
      const hood = group(half, [0, 36, 0]);
      cab.box('*#C81620', [0, 17, 0], [61, 97, 83], hood);
      cab.box('*#C6BDB5', [0, 36, 41], [56, 41, 5], hood);
      cab.box('*#24517A', [0, 36, 44], [48, 34, 4], hood);
      cab.box('#FAF5EF', [0, -4, 42], [60, 11, 3], hood);
      cab.box('+#FFE899', [s * 13, -15, 47], [19, 9, 4], hood);
      cab.rod('*#B5C4CD', [36 * s, -19, -31], [36 * s, 91, -31], 5, 5, hood);
      cab.box('*#253C81', [0, 0, -38], [49, 37, 164], half);
      for (let i = 0; i < 3; i++) {
        const tire = group(half, [s * 23, -8, i ? -29 - 41 * i : 16]);
        cab.contact([s * 23, -30, tire.position.z], 24, 33, 0.91, half);
        cab.ring('#131522', [0, 0, 0], 16, 6, tire).rotation.y = Math.PI / 2;
        cab.rod('*#BBBBBC', [0, 0, 0], [s * 12, 0, 0], 13, 12, tire);
        cab.box('*#646871', [s * 13, 0, 0], [2, 17, 4], tire);
        turn(tire, 1, 62, [459, 0, 0], 'power1.out');
      }
      spark(hood, 41 + s * 4, [s * 12, -14, 56], '#FFF5CB', 0.39);
      turn(hood, 56, 33, [11, -s * 32, -s * 14]);
      move(hood, 58, 32, [s * 38, 75, -16]);
      turn(half, 77, 42, [42, s * 21, 0]);
      move(half, 78, 59, [s * 129, 18, -62], 'power2.in');
    }
    const grille = group(cab.root, [0, 16, 48]);
    cab.box('*#3A3743', [0, 7, 0], [66, 39, 3], grille);
    for (let i = -4; i <= 4; i++) cab.box('*#D6E4EC', [7 * i, 7, 2], [4, 38, 3], grille);
    cab.box('*#B6C2C5', [0, -16, 0], [133, 11, 13], grille);
    move(grille, 72, 34, [0, 9, -72]);
    turn(grille, 68, 34, [-85, 0, 0]);
    move(cab.mount, 0, 51, [-6, floor + 29, -6], 'power2.out');
    turn(cab.mount, 9, 49, [0, -16, 0]);
    move(cab.mount, 65, 53, [0, -28, -78]);
  },
    foley(3, 'engine', -7, 0.32, -0.32, 0.17), foley(40, 'servo', -2, 0.33, -0.24, 0.31), foley(76, 'hammer', -3, 0.31),
    sound(5, 'mythic_rumble', 1.19), sound(48, 'vfx_mech', 0.87), sound(78, 'mythic_snap', 0.68),
    scatter(54, 'smoke', [-61, -91, -8], 151, '#AFAFB2', 9, 67), pulse(88, [0, -21, -32], 122, '#5FCAEB')),

  ultron: act(95, view(0, -12, -16, 29, 1, -8, 19), ({ model, group, move, turn, spark, trail }) => {
    const puppet = model(0, 148, [0, 8, 4], [0, 31, 11], 17, 36);
    puppet.rod('*#667179', [0, -24, 0], [0, 23, 0], 16, 27);
    puppet.gem('+#E32E1A', [0, 8, 23], [7, 11, 6]);
    puppet.ball('*#959FA7', [0, 49, 0], [23, 24, 21]);
    const bar = group(puppet.root, [0, 108, 0]);
    puppet.box('*#4C4952', [0, 0, 0], [173, 8, 9], bar);
    puppet.box('*#4C4952', [0, 0, 0], [13, 8, 88], bar);
    for (const s of [-1, 1]) {
      puppet.gem('+#EF1216', [s * 9, 51, 19], [7, 2, 3]).rotation.z = 0.3 * s;
      const arm = group(puppet.root, [s * 29, 18, 0], [0, 0, 13 * s]);
      const leg = group(puppet.root, [s * 11, -21, 0], [0, 0, s * 8]);
      for (const limb of [arm, leg]) {
        puppet.ball('*#474450', [0, 0, 0], [11, 11, 11], limb);
        puppet.rod('*#ABB4BC', [0, -4, 0], [0, -33, 0], 8, 5, limb);
        puppet.rod('*#484B56', [0, -31, 0], [0, -64, 7], 7, 4, limb);
      }
      const hand = group(arm, [0, -64, 7]);
      const peg = group(bar, [66 * s, 0, 0]);
      puppet.cable('+#E63723', 1.15, peg, hand, 54 + s * 6, 14);
      turn(arm, 13 + 7 * s, 34, [0, 0, 92 * s]);
      turn(arm, 51 + s * 6, 21, [0, 0, 6 * s], 'back.out(1.7)');
      turn(leg, 36, 56, [s * 51, -s * 5, 17 * s]);
      spark(hand, 54 + s * 6, [0, 0, 0], '#EF382B', 0.51);
      trail(hand, 46, 103, '#F62F26', 6);
    }
    turn(bar, 0, 47, [-11, -13, -12]);
    move(bar, 55, 33, [-7, 159, -98]);
    turn(puppet.mount, 3, 54, [-5, -7, -9]);
    move(puppet.mount, 66, 48, [0, -167, -77], 'power2.in');
  },
    foley(13, 'servo', -4, 0.26), foley(43, 'string', 4, 0.27, 0.28), foley(57, 'string', 1, 0.24, -0.33),
    foley(70, 'knock', -3, 0.25),
    sound(11, 'mythic_drill', 0.92, 0.22), sound(49, 'mythic_snap', 1.11), sound(60, 'mythic_snap', 0.73),
    blade(41, 27, '#EE1908', 7, [-161, 98, 12], [-56, 74, 12], [66, 61, 9], [177, 69, 14]), scatter(60, 'spark', [67, 63], 83, '#F23719', 12, 97)),

  mechagodzilla: act(96, view(0, 16, -12, 27, 2, 11, 31), ({ model, group, move, turn, spark, floor }) => {
    const foot = model(0, 161, [27, 107, -48], [-26, -48, 12], 17, 35);
    foot.contact([0, -12, 4], 103, 91, 0.93);
    foot.rod('*#A4B0B5', [0, 17, 0], [0, 136, 0], 29, 56);
    for (let i = 0; i < 5; i++) {
      const r = 37 + i * 6;
      foot.rod('*#4A4E58', [0, 23 + i * 24, 0], [0, 31 + i * 24, 0], r, r + 2);
      foot.ring('+#DA1C11', [0, 32 + i * 24, 0], r - 1, 1.2).rotation.x = Math.PI / 2;
    }
    foot.box('*#75787E', [0, 9, 8], [109, 35, 91]);
    for (let j = -1; j <= 1; j++) {
      const toe = group(foot.root, [33 * j, 1, 49], [-47, j * 7, 0]);
      foot.box('*#525869', [0, 1, 8], [32, 28, 46], toe);
      foot.contact([0, -14, 17], 27, 49, 0.74, toe);
      foot.rod('*#B5BAC0', [0, 3, 19], [0, -14, 63], 17, 0.4, toe);
      turn(toe, 45 + j * 2, 12, [0, 14 * j, 0], 'back.out(1.31)');
    }
    move(foot.mount, 2, 29, [0, 13, -51], 'power3.out');
    turn(foot.mount, 6, 45, [0, 11, 0]);
    move(foot.mount, 30, 21, [0, floor + 16, -41], 'power2.in');
    spark(foot.root, 51, [18, -6, 79], '#FF983E', 0.61);
    turn(foot.mount, 71, 37, [24, 25, -9]);
    move(foot.mount, 68, 43, [-152, 163, -61], 'power2.in');
  },
    foley(14, 'servo', -10, 0.3), foley(50, 'land', -10, 0.37), foley(56, 'rubble', -7, 0.28, 0.27, -0.34),
    sound(11, 'vfx_mech', 0.59), sound(50, 'mythic_explosion', 0.65, 0.43),
    shock(51, 1.29, '#FD4F1D'), fracture(51, [15, 0], 129, '#E74327'),
    fan(52, 'stone', [-21, -96, 7], 101, 151, 148, '#868892', 16), scatter(54, 'smoke', [32, -81, 26], 75, '#9A9896', 12, 98)),
};
