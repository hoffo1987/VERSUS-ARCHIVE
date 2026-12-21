import * as THREE from 'three/webgpu';
import { starShape } from '../../signatures/kit';
import { view, foley, silk, wire, blade, fire, orbit, scatter, pulse, bolt, sound, dial, fan } from '../score';
import { act, type Openings } from './rig';

export const horizons: Openings = {
  // A personal hover pod turns above a grid of targets. The scouter picks
  // a planet and the pod veers out of the firing line.
  frieza: act(88, view(0, -31, -25, 29, 4, -23, 16), ({ model, group, move, turn, spark, trail }) => {
    const pod = model(0, 147, [-91, -34, -73], [2, 112, 15], 23, 23);
    pod.part(new THREE.SphereGeometry(62, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '*#312645', [0, 0, 0]);
    pod.ring('#F5ECF8', [0, 0, 0], 59, 5).rotation.x = Math.PI / 2;
    pod.ring('*#D6A351', [0, -11, 0], 61, 2).rotation.x = Math.PI / 2;
    pod.rod('#1C0D2C', [0, -5, 0], [0, -3, 0], 58, 58);
    pod.ball('#AF8FBF', [0, 1, -28], [41, 46, 17]);
    pod.ball('#472050', [0, 3, -21], [36, 39, 15]);
    pod.ball('*#EDB349', [0, -18, 56], [18, 15, 8]);
    pod.ball('+#8623DA', [0, -17, 61], [13, 10, 4]);
    pod.rod('*#B5A9C0', [0, -57, 0], [0, -64, 0], 26, 22);
    pod.rod('+#ED67FF', [0, -64, 0], [0, -67, 0], 18, 14);
    for (const s of [-1, 1]) {
      pod.rod('#ECE4F1', [s * 41, 4, -19], [s * 37, 9, 29], 7, 9);
      pod.ball('+#FF415A', [s * 37, 14, 29], [4, 4, 4]);
    }
    move(pod.mount, 5, 53, [37, 21, 4], 'power2.out');
    turn(pod.mount, 0, 61, [-7, -13, -3], 'power1.out');
    const sight = group(pod.root, [0, -64, 0]);
    trail(sight, 48, 112, '#CC38FF', 18);
    spark(pod.root, 61, [0, -17, 66], '#DA48F3', 0.49);
    turn(pod.mount, 60, 32, [13, 65, 27]);
    move(pod.mount, 64, 49, [188, 131, -124], 'power2.in');
  },
    foley(10, 'servo', 6, 0.23, 0.17), foley(34, 'chip', -4, 0.14, 0.31), foley(64, 'ray', 1, 0.22, 0.31, -0.41),
    sound(11, 'mythic_charge', 1.17, 0.21), sound(63, 'mythic_laser', 0.67),
    dial(24, 'sight', [-111, 58, -63], 104, '#64FC93', -65, 4),
    wire(62, 15, '#E93CFC', 4, [28, 8, 48], [-110, 59, -57]), scatter(74, 'dot', [-107, 58, -65], 30, '#83FCAF', 18, 340)),

  'madara-uchiha': act(96, view(0, 21, -22, 34, 3, 12, 19), ({ model, group, turn, move, trail, spark }) => {
    const fan = model(0, 176, [83, 27, -72], [-6, -68, -81], 25, 29);
    fan.rod('#251A21', [0, -110, 0], [0, 55, 0], 5, 4);
    for (let i = 0; i < 2; i++) {
      const r = i ? 31 : 42, y = i ? 53 : -5;
      fan.ball('#241620', [0, y, 0], [r + 4, r + 3, 9]);
      fan.ball('#DABBA0', [0, y, 2], [r, r, 9]);
      for (let j = 0; j < 3; j++) {
        const tomoe = group(fan.root, [0, y, 11], [0, 0, j * 120 + 13]);
        fan.ball('#930D21', [0, r * 0.51, 0], [6, 6, 2], tomoe);
        fan.tube('#930D21', 1.7, [[-3, r * 0.51 - 1, 0], [-9, r * 0.51 + 3, 0], [-11, r * 0.51 + 9, 0]], tomoe);
      }
    }
    for (let i = 0; i < 9; i++) {
      fan.ring('*#574B49', [5 * i + i * i, -108 + 1.6 * i * i, 0], 7 + i, 1.6).rotation.y = i % 2 ? 1.2 : 0;
    }
    move(fan.mount, 3, 39, [2, 7, -1], 'power2.out');
    turn(fan.mount, 2, 45, [0, 22, 19], 'back.out(1.05)');
    spark(fan.root, 47, [0, 3, 13], '#0085EE', 1.1);
    turn(fan.mount, 46, 11, [17, 52, 4], 'power2.out');
    turn(fan.mount, 57, 19, [-12, -43, -37], 'power3.in');
    move(fan.mount, 61, 43, [-146, 6, -99], 'power1.out');
    trail(group(fan.root, [0, 82, 0]), 52, 114, '#D10D2D', 8);
  },
    foley(12, 'cloth', -6, 0.32, -0.31, 0.24), foley(48, 'gust', -8, 0.24, 0.32, -0.41), foley(70, 'fire', -5, 0.27),
    sound(9, 'mythic_wings', 0.96), sound(47, 'vfx_lightning', 1.28), sound(69, 'vfx_flame', 0.96),
    bolt(38, [187, 51, 0], [4, 12, 12], 'ice'), pulse(46, [0, 12, 8], 81, 'ice'),
    fire(67, 33, '#E03622', 43, [-23, 6, 11], [36, 21, 27], [131, 11], [250, 81]),
    scatter(72, 'ember', [-29, 1, 26], 13, '#FD4A1A', 25, 53)),

  'captain-marvel': act(76, view(0, -28, -32, 13, -7, -32, 26), ({ model, group, move, turn, trail, spark }) => {
    const jet = model(0, 123, [-181, -41, -202], [11, -127, -57], 17, 15);
    jet.root.scale.setScalar(1.13);
    jet.rod('*#B6BBC1', [0, 0, -54], [0, 0, 44], 16, 11);
    jet.rod('*#DDDFD6', [0, 0, 43], [0, 0, 89], 11, 0.4);
    jet.ball('*#132446', [0, 10, 23], [11, 11, 26]);
    for (const s of [-1, 1]) {
      const flaps = group(jet.root, [0, 0, -11], [-90, 0, 0]);
      jet.cut('*#456899', [s * 45, 0, 0], [[0, -51], [s * 83, 34], [s * 84, 48], [0, 26]], 4, flaps);
      jet.rod('#AA1B28', [s * 79, -1, -49], [s * 79, -1, -26], 3, 2);
      jet.cut('#A21A2C', [s * 14, 14, -52], [[-24, 0], [8, 29], [19, 31], [11, 0]], 4).rotation.y = Math.PI / 2;
      jet.rod('*#3A3B4D', [s * 9, -5, -63], [s * 9, -5, -23], 9, 12);
      const plume = jet.rod('+#FFC457', [s * 9, -5, -63], [s * 9, -5, -96], 7, 0.4);
      trail(plume, 12, 103, '#FFD559', 9);
      spark(plume, 59, [0, 14, 0], '#FF762A', 0.63);
    }
    jet.cut('*#FFCE53', [0, 15, -16], starShape(14, 5, 8), 3).rotation.x = -Math.PI / 2;
    move(jet.mount, 0, 39, [1, 19, -9], 'power1.out');
    turn(jet.mount, 0, 37, [32, 18, 19], 'power1.out');
    turn(jet.mount, 37, 43, [-21, 64, 197]);
    move(jet.mount, 47, 53, [256, 91, 109], 'power2.in');
  },
    foley(4, 'jet', 5, 0.316, -0.43, 0.36), foley(49, 'servo', 2, 0.24, 0.4),
    sound(8, 'vfx_mech', 0.86), sound(52, 'mythic_charge', 1.48),
    silk(30, 55, '#3376FB', 9, [-211, -56], [-81, 5, -30], [65, 34], [194, 110]), pulse(64, [51, 32, -47], 164, 'gold')),

  // The planet crests an iridescent wave. The ring breaks at the point
  // where the silver comet cuts through, and falls away in arcs.
  'silver-surfer': act(86, view(0, 25, -7, 28, -8, 33, 17), ({ model, group, move, turn, spark, trail }) => {
    const world = model(0, 159, [-62, -69, -115], [12, -9, -19], 31, 51);
    world.ball('*#3F74BB', [0, 0, 0], [58, 58, 58]);
    for (let i = -2; i < 3; i++) {
      world.ring(i % 2 ? '#6CBADB' : '#26558E', [0, i * 18, 0], Math.sqrt(58 ** 2 - (i * 18) ** 2), 3 + i).rotation.x = Math.PI / 2;
    }
    const halo = group(world.root, [0, 0, 0], [71, 0, 0]);
    for (let i = 0; i < 12; i++) {
      const piece = group(halo, [0, 0, 0], [0, 0, 30 * i]);
      const arc = group(piece);
      for (let j = 0; j < 3; j++) {
        world.part(new THREE.TorusGeometry(83 + j * 7, j === 1 ? 3 : 1, 6, 9, Math.PI / 6),
          j === 1 ? '*#BCD8E4' : '+#9CB1EC', [0, 0, 0], arc);
      }
      move(arc, 48 + i * 3, 57, [152, 15, 98 * Math.cos(i * 1.5)], 'power1.in');
      turn(arc, 53 + i * 3, 47, [60, 53, 35]);
    }
    move(world.mount, 3, 42, [12, 31, -70], 'power2.out');
    turn(world.mount, 6, 57, [-24, -23, 36]);
    move(world.mount, 51, 69, [-136, 91, -211], 'power1.in');
    const comet = model(6, 109, [-200, 88, -77]);
    comet.gem('+#D1E6FF', [0, 0, 0], [29, 6, 6]);
    trail(comet.root, 7, 98, '#65CCFF', 18);
    move(comet.mount, 6, 29, [-83, -6, -23]);
    move(comet.mount, 35, 29, [74, 41, 12], 'none');
    move(comet.mount, 64, 29, [171, 130, -11], 'power1.in');
    turn(comet.mount, 6, 66, [0, -7, 43]);
    spark(comet.root, 57, [6, 0, 0], '#A8DDFE');
  },
    foley(23, 'choir', -2, 0.17), foley(43, 'splash', 5, 0.22, 0.43, -0.42),
    sound(14, 'mythic_portal', 1.4, 0.28), sound(50, 'mythic_glass', 1.32),
    scatter(54, 'shard', [54, 27, -56], -21, '#9EC6EE', 21, 135),
    silk(16, 66, '#DCEBFF', 8, [-209, 113], [-103, -6, -51], [16, 12, 19], [132, 84], [206, 129])),

  // The flow stops part way through inversion. The grains keep their exact
  // spacing until the prison of ice cracks.
  esdeath: act(95, view(0, -21, -16, 29, 0, -5, 6), ({ model, group, move, turn, size, spark }) => {
    const clock = model(0, 162, [0, -18, 5], [-9, -32, 19], 24, 39);
    for (const s of [-1, 1]) {
      clock.rod('*#435677', [0, s * 59, 0], [0, s * 69, 0], 38, 43);
      clock.ring('*#C6DAF5', [0, s * 57, 0], 36, 3).rotation.x = Math.PI / 2;
      for (let j = 0; j < 5; j++) {
        const axis = group(clock.root, [0, 0, 0], [0, j * 72 + 14, 0]);
        clock.rod('*#9CACC8', [35, 0, 0], [35, 58 * s, 0], 1, 3, axis);
        clock.tube('+#74C7FF', 0.9, [[2, 0, 0], [10, 14 * s, 0], [28, 38 * s, 0], [27, 56 * s, 0]], axis);
      }
    }
    clock.rod('#9BDAFE', [0, 45, 0], [0, 9, 0], 25, 4);
    clock.rod('#A3DFF7', [0, -58, 0], [0, -41, 0], 29, 3);
    for (let j = 0; j < 14; j++) {
      const t = 2 * j;
      const grain = clock.gem('+#A4E8FF', [0, 13, 0], [1.5, 3, 1.5]);
      move(grain, t, 37 - t, [Math.cos(j) * 2, t * 1.6 - 39, 2 * Math.sin(j)], 'power1.in');
      move(grain, 73, 21 + j, [2 * j - 14, 14, 0], 'power2.in');
    }
    move(clock.mount, 7, 42, [0, 12, 0]);
    turn(clock.mount, 7, 34, [12, 0, 103], 'power1.inOut');
    const ice = group(clock.root);
    for (let j = 0; j < 11; j++) {
      const axis = group(ice, [0, 0, 0], [0, 50 * j, 29 * j]);
      clock.gem('*#75BBE3', [0, 37, 0], [8, 41 + j * 2, 9], axis);
      move(axis, 78 + j, 43, [Math.cos(j) * 165, Math.sin(j) * 175, -76], 'power1.in');
    }
    ice.scale.setScalar(0.001);
    size(ice, 35, 12, 1);
    spark(clock.root, 39, [1, 4, 33], '#7EDCFF', 0.6);
    turn(clock.mount, 74, 26, [-2, 37, 181], 'power2.out');
    move(clock.mount, 84, 55, [0, 159, -102]);
  },
    foley(13, 'ice', 4, 0.25, 0.27, -0.06), foley(33, 'glass', -3, 0.25), foley(74, 'ice', -6, 0.2, -0.29),
    sound(38, 'mythic_timestop', 1.28), sound(76, 'mythic_glass', 1.14),
    pulse(37, [0, 6, -83], 102, 'ice'), scatter(81, 'shard', [2, 7, -18], 90, '#86CAE6', 24, 360)),

  frieren: act(105, view(0, -31, -15, 23, 3, -27, -2), ({ model, group, move, turn, size, trail, spark }) => {
    const staff = model(0, 209, [-96, -29, -53], [7, -35, -63], 27, 47);
    staff.rod('#8F2944', [0, -103, 0], [0, 37, 0], 3, 5);
    staff.rod('*#D8B257', [0, 13, 0], [0, 29, 0], 8, 6);
    staff.rod('*#FAC969', [0, -90, 0], [0, -106, 0], 5, 2);
    staff.part(new THREE.TorusGeometry(24, 5, 10, 42, Math.PI * 1.61), '*#E2B959', [0, 49, 0]).rotation.z = 0.63;
    staff.ball('*#B80228', [0, 49, 0], [18, 18, 18]);
    staff.gem('+#FFACA4', [-5, 56, 16], [2.4, 5, 2]);
    for (let j = 0; j < 3; j++) {
      staff.gem('*#FFECA1', [-23 - 4 * j, 45 + 6 * j, 0], [12 + 6 * j, 5, 5]).rotation.z = -0.5;
    }
    move(staff.mount, 6, 43, [-39, -16, 12], 'power2.out');
    turn(staff.mount, 5, 39, [9, 4, -51]);
    spark(staff.root, 41, [1, 46, 17], '#FEC397', 0.56);
    move(staff.mount, 45, 52, [-112, -5, -12]);
    turn(staff.mount, 40, 70, [0, 17, 7]);
    trail(group(staff.root, [0, 56, 4]), 32, 93, '#C0F4DE', 6);
    const flower = model(33, 161, [5, 16, -24], [5, 9, -5], 31, 39);
    flower.ball('*#F7D757', [0, 0, 0], [10, 10, 8]);
    for (let i = 0; i < 10; i++) {
      const stem = group(flower.root, [0, 0, 0], [0, 0, i * 36]);
      const petal = group(stem, [0, 5, i % 2 * -4], [77, 0, 0]);
      flower.ball(i % 2 ? '#829ACD' : '#C1DCF6', [0, 32, 0], [12, i % 2 ? 35 : 27, 6], petal);
      flower.rod('#DEE1FF', [0, 0, 5], [0, 47, 5], 1.5, 0.2, petal);
      turn(petal, 38 + i * 3, 29, [i % 2 ? -13 : 17, 0, 0]);
      move(petal, 92 + i, 51, [18 * Math.sin(i), 124 + i * 7, -82 + i * 6], 'power1.in');
      turn(petal, 93 + i, 44, [41, 137, i * 19]);
    }
    turn(flower.root, 39, 107, [-7, -23, 83]);
    size(flower.root, 100, 34, [1.13, 1.13, 0.13]);
  },
    foley(19, 'wood', 3, 0.34), foley(43, 'chime', 7, 0.19, 0.07, -0.26),
    sound(12, 'mythic_star', 0.71), sound(44, 'mythic_wings', 1.34, 0.24), sound(96, 'mythic_coin', 1.09, 0.23),
    scatter(54, 'dot', [9, 21, -21], 35, '#E2FFE5', 27, 340), scatter(97, 'feather', [0, -18, 16], 103, '#AABEFF', 18, 310)),

  // Eight enamel badges in their hinged case. The last one locks into its
  // socket, releasing an avalanche of square snow.
  red: act(93, view(0, 9, -26, 38, -1, 0, -9), ({ model, group, move, turn, spark, trail }) => {
    const kit = model(0, 156, [0, -57, 4], [0, 36, -23], 23, 27);
    kit.box('#A81422', [0, 0, 0], [155, 94, 15]);
    kit.box('#292C34', [0, 0, 8], [145, 84, 2]);
    const cover = group(kit.root, [0, 46, 10]);
    kit.box('#DB1726', [0, -46, 4], [155, 92, 9], cover);
    kit.box('#EEEEEA', [0, -69, 9], [155, 46, 1], cover);
    kit.box('#181A24', [0, -46, 10], [154, 9, 2], cover);
    kit.rod('#181A24', [0, -46, 8], [0, -46, 12], 17, 17, cover);
    kit.rod('#F1F4F4', [0, -46, 12], [0, -46, 14], 11, 11, cover);
    turn(cover, 16, 27, [-131, 0, 0], 'back.out(1.09)');
    move(kit.mount, 4, 31, [0, -6, 7]);
    turn(kit.mount, 1, 39, [-8, -8, 4]);
    const colors = ['#ADBBCA', '#3CA4FB', '#F79436', '#4DBE66', '#E665BA', '#F4CB38', '#CA4423', '#53BCAC'];
    colors.forEach((c, i) => {
      const x = (i % 4 - 1.5) * 35, y = i < 4 ? 19 : -19;
      kit.rod('#12131A', [x, y, 9], [x, y, 11], 16, 16);
      const badge = group(kit.root, [x + 17, y + 97, 61], [0, 90, -66]);
      kit.cut('*#EFDCAA', [0, 0, 0], starShape(15, i % 2 ? 10 : 8, i + 3), 4, badge);
      kit.cut(c, [0, 0, 3], starShape(13, i % 2 ? 8 : 6, i + 3), 3, badge);
      kit.gem('*#FFF2D5', [0, 0, 6], [4, 6, 3], badge);
      move(badge, 15 + i * 5, 21, [x, y, 14], 'power2.in');
      turn(badge, 15 + i * 5, 21, [0, 0, 0]);
      if (i % 3 === 1) spark(badge, 36 + i * 5, [3, 4, 5], c, 0.46);
      if (i === 7) trail(badge, 49, 69, '#78FFE8', 4);
    });
    move(kit.mount, 73, 37, [0, -186, -114], 'power2.in');
    turn(kit.mount, 73, 31, [-94, 7, 0]);
  },
    foley(28, 'latch', 1, 0.31, -0.29), foley(67, 'chip', 2, 0.16, 0.27),
    sound(23, 'card_inspect_flip', 1.31), sound(47, 'mythic_coin', 1.26), sound(71, 'mythic_coin', 1.53),
    scatter(74, 'square', [42, -28, 14], 119, '#DCF3FD', 19, 122), fan(87, 'pixel', [-43, 76, -73], -62, 154, 203, '#B8DEFC', 23)),

  bowser: act(87, view(0, -19, -6, 25, -5, -12, 21), ({ model, group, move, turn, spark, floor }) => {
    const keep = model(0, 199, [0, floor + 61, -76], [0, 28, 0], 24, 47);
    for (const s of [-1, 1]) {
      const wall = group(keep.root, [s * 89, 0, 0]);
      keep.contact([0, -57, 0], 65, 66, 0.88, wall);
      keep.rod('#5E4944', [0, -57, 0], [0, 92, 0], 36, 29, wall);
      keep.rod('#3D2F32', [0, 78, 0], [0, 92, 0], 40, 40, wall);
      for (let j = 0; j < 8; j++) {
        const merlon = group(wall, [0, 90, 0], [0, 45 * j, 0]);
        keep.box('#704D45', [0, 6, 32], [18, 19, 13], merlon);
      }
      for (const y of [0, 49]) keep.box('+#FC6317', [0, y, 34], [8, 24, 3], wall);
      keep.rod('*#B5A69F', [0, 92, 0], [0, 142, 0], 2, 1, wall);
      keep.cut('#C61926', [s * 22, 129, 0], [[0, 0], [s * 51, 15], [0, 31]], 2, wall);
      const gate = group(wall, [-s * 34, 0, 12]);
      keep.box('#783524', [-s * 27, -2, 0], [56, 117, 11], gate);
      for (const y of [-35, 29]) {
        keep.box('*#2E2529', [-s * 27, y, 7], [58, 12, 5], gate);
        for (let j = 0; j < 3; j++) keep.rod('#FFEBC9', [-s * (8 + 18 * j), y, 8], [-s * (8 + 18 * j), y, 31], 7, 0.1, gate);
      }
      keep.ball('*#D39425', [-s * 45, 0, 12], [8, 8, 8], gate);
      turn(gate, 38 + s * 3, 32, [0, s * 106, 0], 'back.out(1.46)');
      spark(gate, 39, [-s * 38, 0, 19], '#FF861B', 0.62);
      move(wall, 77, 52, [s * 141, -11, -41]);
    }
    turn(keep.mount, 7, 37, [0, -4, 0]);
    move(keep.mount, 81, 77, [0, floor + 67, -218]);
  },
    foley(22, 'rubble', -6, 0.29), foley(56, 'roar', -3, 0.36, 0.23, 0.02),
    sound(14, 'mythic_rumble', 0.91), sound(40, 'vfx_impact', 0.74), sound(61, 'vfx_flame', 1.16),
    fire(53, 61, '#FF600E', 54, [0, -82, -89], [-34, -22, -35], [17, 15, 17], [9, 118, 24]),
    scatter(66, 'ember', [-6, -23], 84, 'gold', 26, 91)),

  'joker-p5': act(79, view(0, 13, -16, 29, -11, 12, 4), ({ model, group, turn, move, trail, spark }) => {
    // Inside a stolen heart, the bars and the padlock tear in opposite directions.
    const cage = model(0, 146, [0, -13, -54], [8, -51, -21], 14, 33);
    for (const s of [-1, 1]) {
      const cell = group(cage.root);
      for (let i = 0; i < 6; i++) cage.rod('*#29252E', [s * (14 + i * 31), -163, 0], [s * (14 + i * 31), 170, 0], 4, 4, cell);
      for (const y of [-69, 78]) cage.box('#171721', [s * 92, y, 0], [185, 13, 9], cell);
      move(cell, 52, 52, [s * 144, s * 48, -99], 'power3.out');
      turn(cell, 51, 34, [0, -s * 42, -s * 14]);
    }
    const heart = group(cage.root, [0, 5, 23]);
    cage.cut('#DB0313', [0, 0, 0], [[0, 32], [19, 49], [44, 44], [57, 19], [49, -4], [0, -58], [-47, -6], [-57, 19], [-46, 42], [-19, 49]], 12, heart);
    const lock = group(heart, [0, 36, -4]);
    cage.tube('*#D9B34F', 6, [[-19, -11, 0], [-19, 12, 0], [-11, 32, 0], [9, 35, 0], [19, 15, 0], [19, 0, 0]], lock);
    cage.rod('#16151E', [0, 9, 6], [0, 9, 11], 12, 12, heart);
    cage.cut('#100E15', [0, -8, 11], [[0, 12], [9, -15], [-10, -15]], 3, heart);
    move(cage.mount, 5, 28, [0, 3, -23]);
    turn(cage.mount, 3, 31, [-6, 9, -4], 'power3.out');
    move(lock, 40, 24, [-37, 112, 5], 'power2.in');
    turn(lock, 41, 31, [0, 47, 126]);
    spark(heart, 43, [0, 6, 12], '#FFFADB', 0.74);
    turn(heart, 50, 37, [9, -114, 28]);
    move(heart, 50, 57, [157, 125, -78], 'power2.in');
    trail(heart, 44, 101, '#FF0D22', 13);
  },
    foley(15, 'heart', 5, 0.27), foley(31, 'latch', 1, 0.3), foley(52, 'chain', 4, 0.21, 0.32, -0.3),
    sound(34, 'mythic_snap', 0.91), sound(51, 'mythic_glass', 1.29),
    wire(35, 19, '#FFFFFF', 11, [-184, -41, 23], [14, 16, 22], [-19, 2, 21], [207, 114, 24]),
    fan(46, 'steel', [0, 8, -29], 43, 220, 147, '#EFF4FE', 8), scatter(61, 'shard', [-4, 15], 129, '#E80019', 19, 205)),

  'lady-maria': act(94, view(0, 16, -24, 26, 2, 7, 33), ({ model, group, move, turn, trail, spark }) => {
    // Intermeshing brass trains set the pendulum in motion.
    const tower = model(0, 177, [0, 9, -76], [0, -27, -7], 21, 48);
    for (const s of [-1, 1]) {
      const train = group(tower.root, [s * 76, s * 17, -19]);
      for (const r of [12, 62]) tower.ring('*#AA7E43', [0, 0, 0], r, 5, train);
      for (let j = 0; j < 24; j++) {
        const tooth = group(train, [0, 0, 0], [0, 0, j * 15]);
        tower.box('*#9C6F37', [0, 69, 0], [9, 14, 8], tooth);
        if (j % 4 === 0) tower.rod('*#81502F', [0, 12, 0], [0, 61, 0], 4, 3, tooth);
      }
      turn(train, 4, 101, [0, 0, -s * 87], 'power1.inOut');
      move(train, 82, 69, [s * 127, s * 63, -61]);
    }
    const pendulum = group(tower.root, [0, 108, 61], [0, 0, -38]);
    tower.rod('*#AC7953', [0, 0, 0], [0, -139, 0], 4, 3, pendulum);
    tower.rod('*#CC8C4B', [0, -137, -6], [0, -137, 8], 36, 32, pendulum);
    tower.ring('*#F7D8A5', [0, -137, 8], 27, 2, pendulum);
    const drop = tower.gem('*#A7051D', [0, -137, 11], [12, 22, 5], pendulum);
    turn(pendulum, 0, 51, [0, 0, 34]);
    turn(pendulum, 51, 54, [0, 0, -27]);
    trail(drop, 22, 98, '#C71231', 6);
    spark(drop, 78, [0, 0, 1], '#FD2842', 0.57);
    turn(tower.mount, 10, 59, [-5, 4, 1]);
    move(tower.mount, 78, 80, [0, 61, -145]);
  },
    foley(13, 'latch', -3, 0.28, -0.23), foley(42, 'latch', 2, 0.28, 0.23), foley(65, 'gong', 6, 0.24),
    sound(23, 'mythic_coin', 0.64), sound(52, 'mythic_coin', 0.77), sound(79, 'mythic_sword_draw', 0.94),
    blade(69, 33, '#E90A21', 13, [119, 8], [48, -34], [-31, -41], [-137, 7]),
    scatter(81, 'ember', [0, -39, -7], 166, '#CE1332', 20, 98)),

  ridley: act(83, view(0, -26, -8, 29, 7, -9, 23), ({ model, group, move, turn, spark, trail }) => {
    const capsule = model(0, 144, [6, 25, -12], [-9, 43, 22], 21, 33);
    for (const s of [-1, 1]) {
      const cap = group(capsule.root, [0, s * 59, 0]);
      capsule.rod('*#312457', [0, -9, 0], [0, 9, 0], 51, 51, cap);
      capsule.ring('+#7EEF97', [0, 1, 0], 51, 1.8, cap).rotation.x = Math.PI / 2;
      for (let j = 0; j < 5; j++) {
        const bar = group(cap, [0, 0, 0], [0, j * 72, 0]);
        capsule.rod('*#709CAC', [43, 0, 0], [43, -s * 62, 0], 3, 1, bar);
      }
      move(cap, 53 + s * 4, 51, [s * 116, s * 145, s * 47], 'power2.in');
      turn(cap, 46, 61, [54, s * 101, s * 78]);
    }
    const core = group(capsule.root);
    capsule.ball('*#169F79', [0, 8, 0], [33, 25, 30], core);
    for (let j = -1; j < 2; j++) {
      capsule.ball('+#DB1526', [j * 13, j ? 4 : 15, 25], [7, 7, 7], core);
      capsule.rod('#F7E5CB', [j * 17, -9, 0], [j * 10, -38, 6], 7, 0.1, core);
    }
    turn(capsule.mount, 3, 51, [2, -11, -7]);
    move(capsule.mount, 8, 42, [0, 5, 0]);
    const claw = model(22, 126, [147, 142, 41], [0, 16, -18], 13, 19);
    for (let j = -1; j < 2; j++) {
      claw.rod('*#512677', [j * 9, 66, 0], [j * 19, 17, 0], 13, 9);
      const nail = claw.rod('*#F1BE75', [j * 19, 17, 0], [j * 19 - 22, -31, -14], 9, 0.2);
      trail(nail, 40, 67, '#F24619', 6);
    }
    move(claw.mount, 27, 21, [0, 17, 36], 'power2.in');
    spark(claw.root, 48, [0, -19, -12], '#FA7130', 0.9);
    move(claw.mount, 48, 34, [-164, -87, -5], 'power1.out');
    move(core, 49, 37, [-156, -67, 4], 'power1.out');
  },
    foley(23, 'servo', -8, 0.28), foley(44, 'roar', 3, 0.316, 0.36, 0.11), foley(61, 'wing', -8, 0.31),
    sound(11, 'vfx_glitch', 0.84, 0.23), sound(47, 'mythic_glass', 0.93), sound(60, 'mythic_wings', 0.7),
    scatter(51, 'shard', [-4, 4, 11], 201, '#87FBD3', 28, 149), blade(43, 24, '#FEB13C', 9, [113, 141], [-7, 3, 35], [-171, -117])),

  // The headband's limiter disengages a tooth at a time, then the red
  // band lashes around the flying buckle.
  'sol-badguy': act(78, view(0, 23, -12, 34, 3, 14, 11), ({ model, group, move, turn, trail, spark }) => {
    const belt = model(0, 137, [-47, -17, -19], [27, 55, 32], 23, 26);
    belt.box('*#2E2729', [0, 0, 0], [117, 49, 28]);
    belt.box('#C21A16', [0, 0, 15], [91, 39, 3]);
    belt.print((c, w, h) => {
      c.fillStyle = '#FFDEAA';
      c.font = '900 63px Impact, sans-serif';
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      c.fillText('ROCK YOU', w / 2, h / 2, w * 0.97);
    }, [0, 0, 17], 73, 28);
    for (const s of [-1, 1]) {
      const catchPlate = group(belt.root, [s * 52, 0, 0]);
      belt.box('*#C8873C', [0, 0, 0], [14, 58, 34], catchPlate);
      belt.rod('*#BEB8AF', [0, 0, 15], [0, 0, 22], 11, 11, catchPlate);
      belt.box('#272221', [0, 0, 23], [12, 4, 2], catchPlate);
      for (let i = 0; i < 5; i++) {
        const tooth = belt.box('*#D48D31', [0, i * 10 - 19, 1], [29, 7, 8], catchPlate);
        move(tooth, 21 + i * 5, 9, [s * 12, i * 10 - 19, 1]);
      }
      turn(catchPlate, 43, 21, [42, s * 19, -s * 87]);
      move(catchPlate, 49, 44, [s * 149, 33 * s, -15], 'power1.in');
      spark(catchPlate, 51 + s * 4, [0, 7, 21], '#FE7F19', 0.57);
      trail(catchPlate, 47, 98, '#BE1712', 16);
    }
    move(belt.mount, 7, 33, [0, 15, 23], 'power1.out');
    turn(belt.mount, 1, 37, [-4, -7, -12]);
    turn(belt.mount, 54, 59, [289, 19, -18]);
    move(belt.mount, 57, 57, [-31, 134, -71], 'power1.in');
  },
    foley(13, 'latch', -3, 0.31, -0.2), foley(31, 'latch', -1, 0.26, 0.16), foley(49, 'cloth', -3, 0.3, -0.34, 0.37),
    sound(17, 'vfx_mech', 1.24), sound(51, 'mythic_explosion', 1.39, 0.27),
    fire(53, 41, '#FE531B', 27, [-104, -97], [-68, -47], [6, 18], [17, 112]), scatter(52, 'spark', [12, -9, 12], 117, '#FAB441', 21, 109)),

  dormammu: act(104, view(0, -8, -8, 23, -7, 3, 19, 31), ({ model, group, move, turn, size, spark, trail }) => {
    const chaos = model(0, 175, [0, 13, -91], [4, -22, 34], 17, 35);
    const star = chaos.part(new THREE.IcosahedronGeometry(39), '*#41005D', [0, 0, 0]);
    chaos.ball('+#FA6115', [0, 0, 0], [31, 31, 31]);
    for (let i = 0; i < 13; i++) {
      const ray = group(chaos.root, [0, 0, 0], [0, 0, i * 360 / 13]);
      const mirror = group(ray, [0, 69, -11], [11, i * 19, 0]);
      chaos.cut('*#DA69E4', [0, 0, 0], [[0, 53], [17, -11], [4, -37], [-11, -13]], 9, mirror);
      chaos.gem('+#FA4521', [0, -4, 6], [4, 33, 6], mirror);
      chaos.gem('+#F78A0C', [0, -4, -6], [3, 33, 6], mirror);
      const t = 21 + i % 4;
      move(mirror, t, 19, [11, 119 + 3 * i, i * 7 - 32], 'power2.out');
      move(mirror, 43 + i % 4, 19, [0, 69, -11], 'power2.in');
      move(mirror, 77 + i % 5, 54, [-47, 211, 69], 'power2.in');
      turn(mirror, t, 21, [0, i * 19 + 87, 47]);
      turn(mirror, 43 + i % 4, 19, [11, i * 19, 0]);
      if (i % 3 === 0) trail(mirror, 77, 132, '#FF5808', 8);
    }
    turn(chaos.mount, 4, 36, [-8, 11, 143]);
    turn(chaos.mount, 41, 28, [4, -22, 34]);
    turn(chaos.mount, 69, 63, [2, 4, 279]);
    size(star, 21, 19, 0.11);
    size(star, 44, 21, 1);
    size(star, 77, 31, 0.07);
    spark(star, 65, [0, 1, 40], '#62FF80');
    move(chaos.mount, 77, 63, [0, 119, -203]);
  },
    foley(11, 'fire', -8, 0.21), foley(42, 'pulse', -8, 0.25), foley(79, 'pulse', -8, 0.24),
    sound(17, 'mythic_void', 1.34), sound(39, 'mythic_timestop', 1.16), sound(79, 'mythic_void', 1.34),
    orbit(37, 29, '#3EE576', 9, 123, 13, 0, 426, -117, -56), pulse(76, [0, 13, -69], 168, '#F44C10'),
    scatter(87, 'ember', [0, 14, -67], 89, '#FC4C19', 29, 353)),

  'ghost-rider': act(84, view(0, -26, -8, 36, 8, -14, 14), ({ model, group, move, turn, spark, trail }) => {
    const skull = model(0, 157, [26, -71, -71], [38, 67, -24], 26, 34);
    skull.ball('#CEB599', [0, 18, 0], [42, 44, 37]);
    skull.box('#B49B7F', [0, -14, 21], [45, 28, 23]);
    const jaw = group(skull.root, [0, -7, 0]);
    skull.box('#AB8865', [0, -34, 24], [44, 11, 18], jaw);
    for (let i = -2; i <= 2; i++) {
      skull.box('#E4CDA1', [i * 8, -29, 34], [6, 9, 6]);
      skull.box('#CDAF82', [i * 8, -28, 31], [5, 6, 6], jaw);
    }
    skull.gem('#271113', [0, -8, 35], [6, 11, 5]);
    for (const s of [-1, 1]) {
      skull.ball('#C69B64', [s * 24, -9, 27], [13, 9, 7]);
      skull.ball('#180D14', [s * 18, 12, 32], [14, 14, 8]).rotation.z = s * 0.41;
      skull.rod('#D2B994', [s * 4, 17, 41], [s * 32, 34, 23], 5, 8);
      skull.gem('+#FC3309', [s * 18, 11, 41], [6, 9, 3]);
      skull.rod('#B69576', [s * 16, -36, 23], [s * 30, -4, 0], 5, 8, jaw);
      spark(skull.root, 42 + s * 6, [s * 17, 11, 47], '#FF4209', 0.47);
      trail(group(skull.root, [s * 29, 34, 9]), 68, 127, '#FF710F', 16);
    }
    turn(jaw, 32, 24, [28, 0, 0], 'back.out(1.7)');
    turn(skull.mount, 7, 47, [-7, -27, -5]);
    move(skull.mount, 7, 43, [0, -8, 1], 'power2.out');
    turn(skull.mount, 59, 49, [-31, 4, 11]);
    move(skull.mount, 68, 62, [0, 136, -153]);
  },
    foley(11, 'growl', -6, 0.24), foley(39, 'fire', -5, 0.32, 0.18, -0.15),
    sound(11, 'mythic_rumble', 0.79), sound(36, 'vfx_flame', 0.86),
    fire(23, 58, '#FF6F13', 48, [-23, 3, -12], [-37, 48, -5], [-34, 79], [-18, 123]),
    fire(25, 63, '#FF390E', 48, [21, -16, -14], [29, 36, -18], [13, 61, -25], [74, 118]),
    scatter(54, 'ember', [6, 39], 74, '#FF6B11', 19, 112)),

  homelander: act(95, view(0, -13, -7, 36, 1, -8, -12, 26), ({ model, group, turn, move, spark, floor }) => {
    const podium = model(0, 149, [0, floor - 12, -44], [1, -26, 0], 19, 28);
    podium.contact([0, 0, 0], 119, 56, 0.92);
    podium.box('#162342', [0, 43, 0], [116, 87, 48]);
    podium.box('*#C59956', [0, 87, 0], [124, 6, 56]);
    podium.rod('#203668', [0, 51, 22], [0, 51, 31], 31, 31);
    podium.ring('*#D6BA6C', [0, 51, 31], 28, 2);
    podium.gem('*#FFCE6D', [0, 49, 32], [9, 14, 4]);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        podium.rod('*#FFDC77', [s * 5, 44 + i * 5, 32], [s * (13 + 4 * i), 47 + i * 8, 33], 3, 1);
      }
      const mic = group(podium.root, [s * 33, 89, 11], [0, 0, s * 18]);
      podium.rod('*#49444F', [0, 0, 0], [0, 27, -4], 2, 1.6, mic);
      podium.rod('*#484450', [0, 29, 3], [0, 29, -21], 4, 7, mic);
      podium.ball('#1C1A21', [0, 29, -22], [8, 8, 9], mic);
      turn(mic, 63 + s * 6, 19, [9, 0, -s * 103], 'bounce.out');
      const flag = group(podium.root, [s * 93, -23, -36]);
      podium.rod('*#B68D56', [0, 0, 0], [0, 210, 0], 2, 2, flag);
      podium.gem('*#E9BF61', [0, 212, 0], [6, 11, 6], flag);
      podium.box('#162F60', [s * 22, 139, 0], [46, 132, 4], flag);
      for (let j = 0; j < 5; j++) podium.box(j % 2 ? '#E1DABA' : '#AD111B', [s * (5 + j * 9), 114, 3], [9, 85, 2], flag);
      podium.cut('*#E4C588', [s * 22, 182, 3], starShape(17, 7), 2, flag);
      turn(flag, 4, 77, [0, -s * 33, s * -4]);
      spark(mic, 36 + s * 15, [0, 27, 21], '#BADEFF', 0.83);
    }
    move(podium.mount, 3, 26, [0, floor, 7]);
    turn(podium.mount, 7, 43, [0, 8, 0]);
    move(podium.mount, 69, 59, [0, floor - 181, -104], 'power2.in');
  },
    foley(20, 'latch', 5, 0.23, -0.25), foley(47, 'latch', 3, 0.2, 0.24), foley(60, 'ray', -1, 0.2, 0.2, -0.3),
    sound(23, 'mythic_snap', 1.35, 0.24), sound(51, 'mythic_snap', 1.56, 0.25), sound(59, 'mythic_laser', 0.89),
    wire(55, 17, '#FF1107', 5, [-5, 223], [-43, -30, 18]), wire(61, 17, '#FF1107', 5, [5, 223], [49, -32, 21]),
    scatter(70, 'spark', [47, -15], 30, '#F05721', 17, 74)),

  sauron: act(109, view(0, 31, -10, 28, -1, 22, 14), ({ model, group, move, turn, size, spark, floor }) => {
    const fortress = model(0, 233, [0, floor, -39], [0, -73, 0], 28, 48);
    fortress.contact([0, 0, 0], 123, 123, 0.89);
    for (let i = 0; i < 4; i++) {
      const level = group(fortress.root, [0, 34 * i, 0]);
      const r = 51 - 8 * i;
      fortress.rod('*#2B242A', [0, 0, 0], [0, 39, 0], r, r - 7, level);
      fortress.ring('*#534449', [0, 32, 0], r, 4, level).rotation.x = Math.PI / 2;
      for (let j = 0; j < 8; j++) {
        const rib = group(level, [0, 0, 0], [0, j * 45, 0]);
        fortress.gem('*#45383B', [r, 23, 0], [7, 32, 8], rib);
        fortress.box('+#FC480B', [r - 3, 11, 11], [4, 15, 3], rib);
      }
      level.scale.y = 0.01;
      size(level, 5 + i * 7, 24, 1);
      turn(level, 19 + i * 4, 41, [0, i % 2 ? 85 : -92, 0]);
    }
    for (const s of [-1, 1]) {
      const horn = group(fortress.root, [s * 14, 133, 0], [0, 0, s * 27]);
      fortress.cut('*#322834', [s * 15, 37, 0], [[0, 0], [s * 24, 0], [s * 32, 37], [s * 27, 88], [s * 18, 35]], 24, horn);
      turn(horn, 33, 31, [0, 0, -s * 8], 'back.out(1.09)');
    }
    turn(fortress.mount, 1, 57, [0, -5, 0]);
    const pupil = model(48, 177, [0, floor + 177, -39], [0, 11, 0], 23, 31);
    pupil.ball('#F9730D', [0, 0, 0], [37, 22, 13]);
    pupil.ring('+#FF9F12', [0, 0, 1], 29, 2).scale.set(1.29, 0.79, 1);
    pupil.gem('#150B15', [0, 0, 14], [6, 19, 3]);
    spark(pupil.root, 66, [20, 1, 11], '#FC5A0C', 0.57);
    move(pupil.mount, 79, 56, [0, 83, -82]);
    move(fortress.mount, 79, 56, [0, floor, -113]);
  },
    foley(14, 'rubble', -10, 0.27), foley(49, 'fire', -6, 0.31), foley(76, 'growl', -10, 0.2),
    sound(4, 'mythic_rumble', 0.67), sound(57, 'mythic_void', 1.17),
    fire(63, 47, '#FF7C15', 21, [0, 56, -47], [-51, 69, -44], [-89, 136]), fire(66, 49, '#FE4712', 23, [0, 57, -42], [58, 76], [82, 121]),
    scatter(75, 'ember', [2, 58, -45], 77, '#FC7012', 29, 161)),
};
