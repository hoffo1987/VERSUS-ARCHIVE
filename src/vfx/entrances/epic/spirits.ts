import * as THREE from 'three/webgpu';
import { starShape } from '../../signatures/kit';
import { view, foley, blade, vapor, fire, orbit, scatter, shock, pulse, sound, dial, fan, fracture } from '../score';
import { act, type Openings } from './rig';

export const spirits: Openings = {
  'hashirama-senju': act(99, view(0, -16, -24, 32, 4, 9, -15), ({ model, group, move, turn, size, spark, floor }) => {
    // Rings of exposed roots lift the village gate. Over the lintel a seed unfurls into paired leaves.
    const gate = model(0, 204, [0, floor - 72, -21], [0, 27, -4], 13, 51);
    for (const s of [-1, 1]) {
      const wall = group(gate.root, [s * 56, 0, 0]);
      gate.contact([s * 12, 0, 2], 62, 46, 0.88, wall);
      gate.contact([-s * 24, 2, 27], 43, 26, 0.64, wall);
      for (let j = 0; j < 5; j++) {
        const d = j * 18 * s;
        const h = 132 - j * 12;
        const trunk = group(wall, [d, 0, -j * 4]);
        gate.rod(j % 2 ? '#715331' : '#966B41', [0, 0, 0], [0, h, 0], 13, 11, trunk);
        gate.rod('#A78554', [0, h, 0], [s * 3, h + 18, 0], 11, 0, trunk);
        for (const y of [26, h - 13]) gate.rod('*#352B29', [0, y, 0], [0, y + 6, 0], 13, 13, trunk);
        trunk.scale.y = 0.02;
        size(trunk, 3 + j * 6, 33, 1, 'back.out(1.47)');
      }
      const root = group(wall, [0, 12, 0]);
      gate.tube('#4A331F', 9, [[-s * 47, -11, 31], [s * 21, 17, 26], [s * 44, 71, 33], [s * 22, 111, 21], [s * 61, 157, 2]], root);
      gate.tube('#7C6130', 4, [[-s * 39, 1, 36], [s * 37, 22, 29], [s * 56, 64, 34], [s * 25, 93, 23], [s * 42, 138, 11]], root);
      for (let j = 0; j < 8; j++) {
        const leaf = gate.gem(j % 2 ? '#87AC38' : '#3E7B3A', [s * (27 + 17 * Math.cos(j * 3) + j * 3), 34 + j * 16, 31], [7, 24, 4], root);
        leaf.rotation.z = s * (j % 2 ? -0.85 : 0.76);
        leaf.scale.setScalar(0.01);
        size(leaf, 23 + j * 5, 19, [7, 24, 4], 'back.out(1.71)');
      }
      root.scale.y = 0.01;
      size(root, 18, 46, 1);
      const door = group(wall, [s * -3, 0, 0]);
      for (let j = 0; j < 4; j++) gate.box('#365540', [-s * (7 + j * 13), 55, 0], [12, 111, 9], door);
      for (const y of [22, 90]) gate.box('#222D27', [-s * 26, y, 5], [52, 7, 3], door);
      turn(door, 65, 36, [0, s * 117, 0], 'power3.inOut');
    }
    const lintel = group(gate.root, [0, 53, -3]);
    gate.box('#9A3731', [0, 0, 0], [143, 23, 23], lintel);
    gate.rod('#D2B77D', [0, 0, 10], [0, 0, 18], 21, 21, lintel);
    gate.tube('#372321', 2, [[1, -3, 20], [6, 4, 20], [-1, 7, 20], [-9, -1, 20], [0, -10, 20], [12, -5, 20], [12, 6, 20], [18, 13, 20]], lintel);
    move(lintel, 13, 33, [0, 122, 0], 'power3.out');
    spark(lintel, 61, [0, 0, 22], '#A3D270', 0.77);
    move(gate.mount, 0, 31, [0, floor, 0]);
    turn(gate.mount, 12, 61, [0, 0, 0]);
    move(gate.mount, 73, 79, [0, floor - 2, -174]);
    size(gate.root, 78, 63, 1.53);
  },
    foley(13, 'wood', -7, 0.32, -0.28), foley(26, 'wood', -9, 0.4, 0.23), foley(52, 'rubble', -5, 0.23),
    foley(71, 'cloth', 6, 0.2, 0.19),
    sound(11, 'mythic_rumble', 0.93, 0.28), sound(67, 'mythic_wings', 0.84, 0.21),
    fracture(15, [0, -14], 108, '#926644'), fan(43, 'petal', [91, 47, 29], 73, 155, 87, '#95AA4A', 9),
    scatter(54, 'feather', [-103, 55, 33], 144, '#ADDF49', 11, 53), pulse(76, [0, 8, -23], 83, '#BFFE81')),

  'isaac-netero': act(104, view(0, -14, -9, 21, 0, 0, 13), ({ model, group, move, turn, spark, trail, size }) => {
    // Gasshō. The central palms meet first. The smaller hands open in a descending wave.
    const halo = model(0, 179, [0, 8, -52], [0, -11, -9], 26, 45);
    halo.ring('*#CAA156', [0, 0, 0], 75, 4);
    halo.ring('+#DA8F29', [0, 0, 0], 68, 1);
    for (const s of [-1, 1]) {
      const palm = model(4, 153, [s * 121, -43, 36], [9, -s * 19, -s * 54], 16, 28);
      palm.contact([0, -92, 0], 44, 44, 0.72);
      palm.rod('*#B37B2D', [0, -92, 0], [0, -23, 0], 17, 14);
      palm.rod('*#70491B', [0, -43, 0], [0, -35, 0], 19);
      palm.ball('*#D8AB5E', [0, -2, 0], [23, 32, 9]);
      for (let j = 0; j < 4; j++) {
        const x = s * (j - 1.5) * 11;
        const finger = group(palm.root, [x, 18 - 2 * j, 0], [-32, 0, -s * (j - 1.5) * 12]);
        const h = [43, 49, 45, 37][j]!;
        palm.rod('*#D7A050', [0, 0, 0], [0, h, 0], 6.4, 4.7, finger);
        palm.ball('*#E4B970', [0, h, 0], [4.7, 6, 4.7], finger);
        palm.rod('*#83542D', [0, h * 0.58, 0], [0, h * 0.58 + 1.6, 0], 5.94, 5.94, finger);
        turn(finger, 21 + j * 3, 23, [0, 0, 0]);
      }
      palm.ball('*#BD8B51', [-s * 22, -2, 5], [9, 23, 7]).rotation.z = 0.31 * s;
      move(palm.mount, 6, 26, [s * 57, -22, 22], 'power2.out');
      move(palm.mount, 32, 22, [s * 9, -4, 0], 'power3.in');
      turn(palm.mount, 16, 38, [0, -s * 90, 0]);
      trail(palm.root, 37, 55, '#D88E3A', 12);
      spark(palm.root, 54, [0, 36, 8], '#FCD98A', 0.58);
      move(palm.mount, 84, 54, [s * 167, -101, -32], 'power2.in');
      turn(palm.mount, 84, 62, [14, -s * 144, -s * 48]);
      for (let j = 0; j < 7; j++) {
        const arm = group(halo.root, [0, 0, 0], [0, 0, s * 148]);
        halo.rod('*#C38B48', [0, 51, 0], [0, 89, 0], 6, 5, arm);
        halo.ball('*#CE9547', [0, 96, 0], [12, 14, 5], arm);
        for (let k = -2; k <= 2; k++) halo.rod('*#DEAD64', [k * 4, 98, 0], [k * 5, 123 - Math.abs(k) * 3, 0], 2.7, 2.1, arm);
        arm.scale.setScalar(0.001);
        size(arm, 47 + j * 4, 22, 1);
        turn(arm, 47 + j * 4, 26, [0, 0, s * (13 + j * 21)], 'power3.out');
      }
    }
    turn(halo.mount, 6, 58, [0, 0, 0]);
    move(halo.mount, 93, 64, [0, 34, -176]);
    size(halo.root, 83, 64, 1.47);
  },
    foley(11, 'chant', 1, 0.185), foley(51, 'knock', 5, 0.31), foley(57, 'gong', -6, 0.29),
    sound(4, 'mythic_star', 0.68, 0.19), sound(53, 'mythic_snap', 0.74, 0.33), sound(65, 'mythic_portal', 1.25, 0.16),
    pulse(55, [0, 9, -21], 117, '#FFE0A6'), scatter(63, 'dot', [0, 6, -7], 90, '#E2AD47', 25, 169),
    dial(81, 'seal', [0, 10, -63], 176, '#DC8D38', -18, 0)),

  'kenpachi-zaraki': act(87, view(0, -13, -7, 24, 4, -5, 15), ({ model, group, move, turn, spark, trail, floor, notes }) => {
    // All roads lead to a fight. The post is severed and the bells swing in the slipstream.
    const post = model(0, 139, [0, floor, -37], [0, -61, -12], 17, 26);
    post.contact([0, 0, 0], 31, 31, 0.93);
    post.rod('#5E4032', [0, 0, 0], [0, 72, 0], 9);
    post.rod('#B38863', [0, 71, 0], [4, 79, 0], 8, 1);
    const top = group(post.root, [0, 72, 0]);
    post.rod('#724934', [0, 0, 0], [0, 102, 0], 9, 9, top);
    const chime = notes('bell');
    for (let j = 0; j < 3; j++) {
      const s = j % 2 ? -1 : 1;
      const sign = group(top, [0, j * 31 + 17, 14], [0, s * 87, s * j * 4]);
      post.cut('#956345', [s * 16, 0, 0], [[-s * 52, -11], [s * 37, -11], [s * 52, 0], [s * 37, 11], [-s * 52, 11]], 6, sign);
      post.ball('*#353238', [0, 5, 4], [2, 2, 2], sign);
      post.ball('*#353238', [0, -5, 4], [2, 2, 2], sign);
      post.print((c, w, h) => {
        c.fillStyle = '#F9EBCB';
        c.font = 'bold ' + h * 0.94 + 'px serif';
        c.textAlign = 'center';
        c.fillText(['十一', '四', '一'][j]!, w * 0.5, h * 0.87, w);
      }, [25 * s, 0, 4], 36, 17, sign);
      turn(sign, 4 + j * 4, 34, [0, s * 13, -s * 7], 'back.out(1.62)');
      const bell = group(sign, [s * 45, -5, -2], [0, 0, -s * 37]);
      post.rod('#33252B', [0, 0, 0], [0, -24, 0], 1, 1, bell);
      post.ball('*#E4B938', [0, -26, 0], [8, 8, 8], bell);
      post.box('#301C13', [0, -28, 7], [12, 2, 2], bell);
      turn(bell, 23 + j * 4, 24, [0, 0, s * 48]);
      turn(bell, 48 + j * 4, 29, [0, 0, -s * 71]);
      spark(bell, 27 + j * 9, [0, -23, 8], '#F6CB4A', 0.48);
      chime(27 + j * 9, [2, -2, 7][j]!, 0.34, s * 0.17);
    }
    turn(post.mount, 0, 34, [0, 3, 5]);
    const edge = model(29, 98, [-137, 54, 53], [0, 0, -13], 8, 7);
    edge.cut('*#908E8B', [0, 0, 0], [[-10, -86], [-9, 54], [9, 86], [9, 45], [3, 38], [8, 38], [8, 18], [4, 13], [7, 10], [10, -86]], 8);
    edge.rod('#EEE0C4', [0, -84, 0], [0, -146, 0], 7);
    move(edge.mount, 33, 38, [183, -122, 39], 'power3.inOut');
    turn(edge.mount, 33, 38, [8, 6, -107]);
    trail(group(edge.root, [4, 49, 0]), 37, 66, '#D7D1B9', 18);
    move(top, 52, 54, [102, 5, -51], 'power1.in');
    turn(top, 52, 61, [-31, 51, -116], 'power1.in');
  },
    foley(12, 'wood', -3, 0.37), foley(52, 'wood', -8, 0.4), foley(60, 'chain', 6, 0.17, 0.21),
    sound(48, 'vfx_slash', 0.72, 0.38),
    blade(47, 13, '#F5CF65', 21, [-197, 76, 63], [0, -28, 5], [123, -137, 37]),
    fan(53, 'stone', [0, -24, -23], 39, 98, 102, '#B4926B', 11), scatter(54, 'spark', [1, -22], -27, 'gold', 13, 33)),

  'mob-kageyama': act(96, view(0, 21, -25, 30, 2, -3, -18), ({ model, group, turn, move, spark, trail, floor }) => {
    // A perfectly still classroom, until even the four feet of the desk lose contact.
    const desk = model(0, 149, [0, floor + 73, 0], [0, -11, 0], 19, 34);
    desk.box('#9A6442', [0, 3, 0], [114, 7, 74]);
    desk.box('*#6A7984', [0, -11, 0], [106, 20, 67]);
    desk.box('#242232', [0, -11, 34], [86, 13, 2]);
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      desk.rod('*#7E8897', [s * 45, -70, t * 26], [s * 45, -16, t * 26], 3.5);
      desk.rod('#23232F', [s * 45, -73, t * 26], [s * 45, -67, t * 26], 4);
      desk.contact([s * 45, -73, t * 26], 16, 15, 0.9);
    }
    const bag = group(desk.root, [59, -11, -7]);
    desk.box('#152335', [9, -17, 0], [22, 38, 48], bag);
    desk.tube('#151927', 2, [[9, 0, -9], [0, 12, 0], [9, 0, 11]], bag);
    desk.box('*#C39965', [9, -13, 23], [12, 7, 5], bag);
    turn(bag, 21, 54, [-117, 13, 27]);
    move(bag, 31, 47, [109, 42, -7]);
    const chair = model(1, 151, [-21, floor + 41, -69], [0, -7, 0], 21, 27);
    chair.box('#A4754A', [0, 0, 0], [71, 6, 62]);
    chair.box('#A4754A', [0, 57, -29], [71, 28, 6]);
    for (const s of [-1, 1]) {
      chair.rod('*#7D828C', [s * 29, -41, 27], [s * 29, 0, 27], 3);
      chair.rod('*#7D828C', [s * 29, -41, -26], [s * 29, 66, -26], 3);
      chair.contact([s * 29, -41, 27], 13);
      chair.contact([s * 29, -41, -26], 13);
    }
    move(chair.mount, 24, 56, [-101, 42, -41], 'sine.inOut');
    turn(chair.mount, 27, 73, [131, -47, -38]);
    for (let j = 0; j < 6; j++) {
      const pen = group(desk.root, [-27 + j * 7, 9, 0], [91, 0, j * 7]);
      desk.rod(j % 2 ? '#C53731' : '#E0AC3F', [0, -21, 0], [0, 18, 0], 2.3, 2.3, pen);
      desk.rod('#BD9272', [0, 18, 0], [0, 25, 0], 2.3, 0, pen);
      move(pen, 13 + j * 4, 34, [-67 + 26 * j, 62 + Math.sin(j) * 29, 8]);
      turn(pen, 11 + j * 4, 54, [0, 11, 60 * j + 31]);
      spark(pen, 36 + j * 5, [0, 25, 0], j % 2 ? '#F26DFF' : '#4EE4FF', 0.38);
      trail(pen, 53, 81, '#4BDFFF', 3);
      move(pen, 58 + j, 37, [-129 + 58 * j, 163, -85], 'power2.in');
    }
    move(desk.mount, 29, 52, [17, 21, -9]);
    turn(desk.mount, 37, 52, [8, -51, 22]);
    move(desk.mount, 81, 52, [169, 117, -105], 'power2.in');
    turn(desk.mount, 89, 49, [67, 45, 122]);
  },
    foley(17, 'wood', 2, 0.39, -0.26), foley(34, 'wood', -5, 0.34, 0.24), foley(48, 'paper', 1, 0.28, 0.23, -0.24),
    foley(62, 'pulse', 8, 0.2),
    sound(12, 'mythic_charge', 0.84, 0.19), sound(62, 'vfx_glitch', 1.41, 0.18),
    orbit(23, 56, '#5FC7FF', 9, 101, -77, 156, 36, 584, -18), pulse(63, [0, 24, -78], 137, '#F773EB'),
    scatter(81, 'shard', [54, -76], 91, '#CC70FF', 13, 69)),

  'naruto-uzumaki': act(96, view(0, -18, -31, 33, -4, 8, 8), ({ model, group, move, turn, spark, trail, size }) => {
    // A bowl at Ichiraku. A pair of chopsticks winds a rising spiral of noodles into a vortex.
    const bowl = model(0, 144, [33, -91, -41], [13, -71, -9], 23, 33);
    bowl.rod('#782528', [0, -41, 0], [0, -28, 0], 24, 27);
    bowl.rod('#D2C2AE', [0, -32, 0], [0, 21, 0], 28, 69);
    bowl.rod('#BC3524', [0, 8, 0], [0, 17, 0], 60, 68);
    bowl.rod('#D3721F', [0, 21, 0], [0, 22, 0], 66);
    bowl.ring('#F5D6A9', [0, 22, 0], 68, 3).rotation.x = 1.57;
    for (let j = 0; j < 17; j++) {
      const t = j * Math.PI / 8.5;
      bowl.box('#46722A', [47 * Math.cos(t), 24, 47 * Math.sin(t)], [6, 3, 5]).rotation.y = t;
    }
    const egg = group(bowl.root, [-31, 22, -9], [0, 13, -18]);
    bowl.ball('#E6D8BC', [0, 0, 0], [19, 9, 24], egg);
    bowl.ball('#E89316', [0, 7, 0], [11, 6, 12], egg);
    for (const x of [18, 30]) bowl.box('#1C3027', [x, 39, -36], [28, 57, 2]).rotation.z = x * -0.024;
    const cake = group(bowl.root, [24, 25, 29], [-57, 0, 9]);
    bowl.rod('#F7E6D7', [0, 0, -4], [0, 0, 3], 16, 16, cake);
    const spiral: [number, number, number][] = [];
    for (let i = 0; i < 32; i++) spiral.push([i * 0.39 * Math.sin(i * 0.4), i * 0.39 * Math.cos(i * 0.4), 4]);
    bowl.tube('#E36166', 1.6, spiral, cake);
    const sticks = group(bowl.root, [4, 31, 4], [0, 36, 0]);
    const swirl = group(bowl.root, [4, 23, 4]);
    for (const s of [-1, 1]) {
      bowl.rod('#A65F2E', [s * 2, 0, 0], [74 + s * 12, 72 - s * 8, 21], 1, 3, sticks);
      const strand: [number, number, number][] = [];
      for (let i = 0; i <= 40; i++) {
        const d = 2 + 0.63 * (40 - i);
        strand.push([s * d * Math.cos(i * 0.44), i * 2, s * d * Math.sin(i * 0.44)]);
      }
      bowl.tube('#F5BF52', 2, strand, swirl);
    }
    swirl.scale.y = 0.1;
    size(swirl, 24, 44, 1, 'sine.inOut');
    move(sticks, 24, 44, [4, 103, 4]);
    turn(sticks, 24, 51, [18, -31, -8]);
    turn(swirl, 18, 59, [0, 534, 0]);
    spark(sticks, 66, [0, 2, 0], '#8DE7FF', 0.75);
    trail(sticks, 71, 105, '#78C4FF', 8);
    move(sticks, 71, 41, [152, 191, -46], 'power2.in');
    move(cake, 58, 52, [-112, 134, 1], 'power1.in');
    turn(cake, 51, 53, [-12, 7, 237]);
    move(bowl.mount, 0, 28, [0, -49, -5], 'power3.out');
    turn(bowl.mount, 0, 39, [1, 2, 1]);
    move(bowl.mount, 75, 58, [4, -203, -42], 'power2.in');
    size(swirl, 72, 22, [2, 0.04, 2]);
  },
    foley(12, 'wood', 5, 0.39, 0.27), foley(23, 'wood', 7, 0.28, 0.25), foley(45, 'splash', 6, 0.22),
    foley(73, 'gust', 6, 0.21, 0.08, -0.29),
    sound(9, 'mythic_coin', 1.34, 0.16), sound(47, 'mythic_drill', 1.66, 0.17), sound(75, 'mythic_wings', 1.42, 0.21),
    vapor(12, 55, '#D7BC9A', 33, [-7, -25, -9], [-31, 11], [7, 48], [-36, 99]),
    orbit(44, 39, '#72D8FF', 9, 47, -11, 79, 156, 874, 5), pulse(77, [0, 42], 103, '#ABDDED')),

  tatsumaki: act(95, view(0, -21, -19, 23, 7, -9, -19), ({ model, group, move, turn, spark, trail, floor }) => {
    // The tarmac peels up in strips. Two stalled cars break free and tumble in opposite directions.
    const street = model(0, 148, [0, floor, 0], [0, 24, 0], 17, 39);
    for (let i = -3; i <= 3; i++) {
      const x = i * 44;
      const road = group(street.root, [x, 0, 0]);
      street.contact([0, -6, 0], 42, 131, 0.77, road);
      street.box('#34373C', [0, 0, 0], [43, 13, 144], road);
      street.box('#E2C170', [0, 7, 0], [26, 1, 4], road);
      for (const z of [-71, 71]) street.box('#7F8685', [0, 7, z], [43, 11, 14], road);
      move(road, 11 + i * 3, 66, [x * 0.71, 201 - i * i * 14, -31], 'sine.inOut');
      turn(road, 11 + i * 3, 66, [17 - i * 11, i * 8, -i * 31]);
      move(road, 77 + i * 3, 49, [x * 1.91, 299, -138], 'power2.in');
    }
    const stop = group(street.root, [101, 2, -69]);
    street.rod('*#878A83', [0, 0, 0], [0, 119, 0], 3, 3, stop);
    street.box('#202C2A', [0, 96, 7], [23, 55, 17], stop);
    for (let j = 0; j < 3; j++) street.ball(['+#00DD77', '#514333', '#872024'][j]!, [0, j * 16 + 81, 16], [6, 6, 3], stop);
    turn(stop, 26, 61, [-12, 19, -94]);
    move(stop, 36, 64, [142, 167, -93]);
    for (const s of [-1, 1]) {
      const car = group(street.root, [s * 66, 24, s * 34], [0, s < 0 ? 180 : 0, 0]);
      street.box(s > 0 ? '#EEB01C' : '#2B6992', [0, 2, 0], [97, 22, 41], car);
      street.box('#203843', [-8, 21, 0], [51, 18, 39], car);
      street.box('#A1B3B7', [-8, 31, 0], [55, 4, 42], car);
      street.box('#677A7B', [-9, 21, 0], [4, 18, 41], car);
      for (const u of [-1, 1]) {
        street.box('+#FFE9B6', [49, 3, u * 13], [3, 7, 11], car);
        street.rod('#161923', [u * 32, -6, -23], [u * 32, -6, 23], 11, 11, car);
        street.rod('*#98A4AE', [u * 32, -6, -24], [u * 32, -6, 24], 6, 6, car);
      }
      move(car, 9, 56, [s * 74, 129 + s * 26, 41], 'power2.out');
      turn(car, 23, 75, [s * 56, s * 139, s * 167]);
      move(car, 65, 51, [-s * 177, 253, 81], 'power3.in');
      trail(car, 53, 107, '#47C574', 18);
      spark(car, 45 + s * 6, [49, 2, 11], '#74FFC2', 0.67);
    }
    turn(street.mount, 17, 76, [0, -16, 0]);
  },
    foley(17, 'rubble', 0, 0.32, -0.34, 0.31), foley(37, 'engine', 9, 0.14, -0.25), foley(61, 'steel', -7, 0.28, 0.31),
    foley(85, 'gust', 5, 0.24, 0.27, -0.36),
    sound(4, 'mythic_rumble', 0.76, 0.24), sound(46, 'mythic_charge', 1.21, 0.13), sound(87, 'mythic_wings', 1.03, 0.24),
    fracture(14, [-28, 0], 146, '#74E197'), scatter(29, 'shard', [-51, -72], 83, '#6F927F', 17, 49),
    orbit(33, 54, '#4BE781', 7, 136, -74, 147, 292, 891, 17), pulse(77, [0, 95, -44], 101, '#74E687')),

  vegeta: act(99, view(0, -19, -11, 17, -4, 17, 41), ({ model, group, move, turn, spark, trail, floor }) => {
    // A recessed escape-pod hatch hinges out towards the camera after a hard landing.
    const pod = model(0, 164, [92, 175, -98], [19, -63, 24], 16, 29);
    const shell = pod.part(new THREE.SphereGeometry(73, 36, 24, 0, Math.PI * 2, 0.81, Math.PI - 0.81), '#B9BDC1', [0, 0, 0]);
    shell.rotation.x = Math.PI / 2;
    pod.ring('*#50515A', [0, 0, 49], 53, 5);
    pod.ring('*#C6BDA9', [0, 0, 52], 48, 3.2);
    pod.rod('#202438', [0, 0, 6], [0, 0, 17], 59, 57);
    pod.box('#573742', [0, -5, 23], [43, 61, 13]);
    for (const s of [-1, 1]) {
      pod.ball('*#333743', [s * 66, 0, -5], [12, 27, 24]);
      pod.box('+#FC5732', [s * 41, 5, 24], [8, 24, 4]);
      for (let j = 0; j < 5; j++) pod.box('*#2E313C', [s * (59 - j * 2), 5 + j * 9, 41], [8, 3, 5]);
    }
    const hatch = group(pod.root, [0, -52, 50]);
    pod.rod('#D2CBBE', [0, 52, 1], [0, 52, 14], 48, 43, hatch);
    pod.ring('*#3D3C49', [0, 52, 14], 33, 5, hatch);
    pod.ball('#951625', [0, 52, 14], [31, 31, 12], hatch);
    pod.ball('+#FF8F74', [8, 66, 24], [12, 4, 2], hatch).rotation.z = -0.5;
    pod.contact([0, -72, 0], 92, 83, 0.94);
    move(pod.mount, 1, 39, [0, floor + 73, -13], 'power2.in');
    turn(pod.mount, 2, 49, [0, -6, 0]);
    trail(pod.root, 7, 37, '#EB9B34', 38);
    spark(hatch, 51, [3, 62, 24], '#F65036', 0.81);
    turn(hatch, 54, 29, [82, 0, 0], 'back.out(1.09)');
    spark(pod.root, 71, [0, 0, 32], '#77B7FF', 0.82);
    move(pod.mount, 91, 61, [88, floor - 104, -98], 'power2.in');
    turn(pod.mount, 90, 71, [39, 43, -21]);
  },
    foley(12, 'engine', -8, 0.25, 0.32, 0.02), foley(37, 'land', -6, 0.35), foley(55, 'servo', -6, 0.24),
    foley(74, 'latch', -3, 0.29),
    sound(9, 'mythic_drill', 0.64, 0.14), sound(38, 'vfx_impact', 0.83, 0.35), sound(54, 'vfx_mech', 0.87, 0.28),
    fire(6, 33, '#F5AF21', 54, [159, 284], [79, 144], [0, -39, -65]), shock(40, 1.21, '#BF9F73'),
    fracture(41, [0, -11], 149, '#86664D'), scatter(43, 'smoke', [-54, -91, 13], 137, '#A59880', 17, 57),
    scatter(54, 'smoke', [55, -12, 36], 41, '#B3C4CC', 8, 24), pulse(76, [0, -9, 18], 107, '#699DAA')),

  sora: act(101, view(0, 24, -23, 31, 4, -7, 4), ({ model, group, move, turn, size, spark, trail }) => {
    // Rotate a stained-glass station upright. Its panes break free around a hovering crown.
    const glass = model(0, 186, [0, -55, -24], [-87, -2, 43], 24, 46);
    glass.ring('*#4B4B78', [0, 0, 0], 102, 4);
    glass.ring('+#7CC1F3', [0, 0, 0], 98, 1.3);
    const colors = ['#BE4D68', '#4558B4', '#4076A9', '#547CB5', '#C7A145', '#5756A9'];
    for (let j = 0; j < 12; j++) {
      const t = j * Math.PI / 6;
      const panel = group(glass.root, [0, 0, 0], [0, 0, j * 30]);
      glass.cut(colors[j % 6]!, [0, 66, 0], [[0, 26], [18, 54], [25, 94], [-25, 94], [-19, 54]], 3, panel);
      glass.ring('*#E1BE6B', [0, 75, 4], 13, 1.6, panel);
      glass.cut(j % 3 ? '#EEBF5E' : '#E5E8FB', [0, 75, 5], starShape(9, 4.3, 4), 2, panel);
      glass.gem('+#87B8F9', [0, 46, 3], [7, 13, 2.8], panel);
      const release = 65 + j * 1.65;
      spark(panel, release, [0, 74, 6], '#A8D9FF', 0.46);
      move(panel, release, 54, [-148 * Math.sin(t), 148 * Math.cos(t), j % 3 === 0 ? 46 : -112], 'power1.in');
      turn(panel, release, 57, [j * 18, 173, j * 30 + 37], 'power1.in');
    }
    move(glass.mount, 3, 45, [0, 2, -19]);
    turn(glass.mount, 0, 54, [-6, 0, 0]);
    turn(glass.root, 7, 79, [0, 0, -152], 'power2.out');
    size(glass.root, 72, 56, 1.6);
    move(glass.mount, 73, 71, [0, 19, -179]);
    const crown = model(14, 131, [0, -8, 4], [11, -74, 8], 28, 25);
    crown.cut('*#E8B941', [0, 8, 0], [[-24, -22], [-41, 22], [-16, 2], [0, 31], [16, 2], [41, 22], [24, -22]], 9);
    crown.gem('#D52838', [0, 4, 7], [8, 10, 4]);
    crown.ring('*#CEA23B', [0, -22, 1], 6, 2);
    turn(crown.mount, 16, 47, [0, 1, -3]);
    spark(crown.root, 63, [0, 4, 12], '#FFC856', 0.74);
    move(crown.mount, 73, 46, [44, 153, -52], 'power2.in');
    trail(crown.root, 81, 118, '#F7E83A', 9);
  },
    foley(13, 'glass', 1, 0.32, 0.18, -0.04), foley(34, 'choir', 7, 0.23), foley(59, 'ice', 2, 0.21, 0.31, -0.27),
    sound(9, 'mythic_portal', 1.48, 0.18), sound(61, 'mythic_glass', 1.19, 0.26),
    scatter(37, 'dot', [0, 2, -24], 97, '#B1DEFF', 21, 174), pulse(67, [0, 3, 9], 113, '#A5C6FF'),
    scatter(79, 'shard', [-59, 61], 133, '#6494DE', 21, 105), scatter(86, 'shard', [54, 51], -41, '#D56B99', 19, 96)),

  aang: act(87, view(0, -21, -22, 14, -5, -12, -9), ({ model, group, move, turn, spark, trail, size }) => {
    // The staff breaks through the ice and locks into a two-plane glider.
    const frost = model(0, 124, [0, -28, -41], [0, -21, 0], 14, 33);
    for (let j = 0; j < 11; j++) {
      const t = j * Math.PI * 2 / 11;
      const x = Math.sin(t), z = Math.cos(t);
      const h = 74 + 29 * Math.sin(4 * t);
      const ice = frost.gem(j % 2 ? '#579CB5' : '#93D6E4', [51 * x, 0, 51 * z], [24, h, 23]);
      ice.rotation.z = x * 0.38;
      turn(ice, 27 + j, 54, [-105 * z, j * 22, -86 * x], 'power1.in');
      move(ice, 31 + j, 45, [148 * x, -91, 135 * z], 'power2.out');
    }
    const staff = model(7, 136, [0, -38, -18], [-14, 0, 19], 19, 17);
    staff.rod('#744722', [0, -87, 0], [0, 93, 0], 3.2);
    for (const s of [-1, 1]) {
      staff.rod('#9C2319', [0, 71 * s, 0], [0, 93 * s, 0], 4.7);
      const wing = group(staff.root, [0, 51, 0], [0, s * 87, 0]);
      staff.cut('#E67523', [s * 64, -12, 0], [[0, 0], [s * 101, 9], [s * 128, -7], [s * 87, -32], [s * 47, -26], [0, -33]], 1.7, wing);
      staff.rod('#854830', [0, 0, 0], [s * 104, 8, 0], 2.8, 2.3, wing);
      for (let k = 0; k < 4; k++) staff.rod('#983323', [s * (4 + 27 * k), k * 2, 1], [s * (9 + 29 * k), -29, 1], 1.6, 1.4, wing);
      turn(wing, 32, 24, [0, 0, -s * 7], 'back.out(1.09)');
      const tail = group(staff.root, [0, -53, 0]);
      staff.cut('#B43E23', [s * 23, -8, 0], [[0, 0], [s * 46, 9], [s * 35, -16], [0, -25]], 2, tail);
      tail.scale.x = 0.003;
      size(tail, 33, 22, 1);
      spark(wing, 54, [s * 119, -7, 0], '#FFF6D6', 0.52);
      trail(group(wing, [s * 118, -7, 0]), 52, 94, '#ABEDFF', 6);
    }
    move(staff.mount, 12, 38, [0, 7, 6], 'power2.out');
    turn(staff.mount, 14, 36, [28, 1, -6]);
    turn(staff.mount, 56, 42, [76, 11, 40]);
    move(staff.mount, 61, 43, [-201, 111, 77], 'power2.in');
  },
    foley(19, 'ice', -2, 0.27), foley(37, 'wood', 3, 0.34), foley(48, 'cloth', -1, 0.31, -0.34, 0.32), foley(63, 'gust', 7, 0.21),
    sound(28, 'mythic_glass', 1.14, 0.25), sound(48, 'mythic_wings', 1.23, 0.23),
    scatter(36, 'shard', [2, -17, 26], 79, '#AFFBFF', 24, 132), shock(41, 0.89, '#77AFBA'),
    orbit(48, 47, '#BDE7FB', 14, 127, -53, 142, 47, 498, 14), vapor(59, 39, '#BFCBD1', 42, [111, -68], [-29, -51], [-151, 28])),

  gandalf: act(106, view(0, 27, -21, 21, 0, 0, -4), ({ model, group, move, turn, spark, trail, floor }) => {
    // A chain of voussoirs fails from the keystone outwards. The whip reaches across the gap.
    const bridge = model(0, 218, [0, floor - 72, -21], [0, -27, 0], 14, 48);
    for (let j = -7; j <= 7; j++) {
      const a = j * 0.154;
      const block = group(bridge.root, [138 * Math.sin(a), 138 * Math.cos(a), 0], [0, 0, -j * 8.82]);
      bridge.cut(j % 2 ? '#5F5858' : '#756969', [0, 0, 0], [[-12, 16], [12, 16], [9, -17], [-9, -17]], 42, block);
      const h = 162 - 154 * Math.cos(a);
      bridge.box('#40383A', [0, 14 + h / 2, 0], [23, h, 37], block);
      const stone = group(block, [0, 22 + h * 0.44, 0], [0, 0, j * 8.82]);
      bridge.box('#908278', [0, 0, 0], [25, 8, 53], stone);
      if (Math.abs(j) > 5) continue;
      const t = 61 + Math.abs(j) * 7;
      move(block, t, 49, [j * 23, -39, Math.sin(j * 2) * 67], 'power2.in');
      turn(block, t, 65, [71 * Math.cos(j), j * 32, -j * 19]);
      spark(stone, t, [0, 1, 21], '#F4DAC1', 0.48);
    }
    turn(bridge.mount, 3, 73, [0, 13, 0]);
    const haft = model(0, 143, [0, 124, 11], [14, -43, 41], 14, 17);
    haft.tube('#60402A', 4.1, [[0, 0, 0], [3, 67, 0], [-4, 88, 0], [2, 123, 0]]);
    for (const s of [-1, 1]) haft.tube('#906548', 3.7, [[-3, 83, 0], [s * 16, 113, 1], [s * 8, 132, 0], [s * 17, 144, 0]]);
    haft.gem('+#AEDFFF', [0, 127, 0], [7, 13, 8]);
    move(haft.mount, 0, 31, [0, 15, 2]);
    turn(haft.mount, 0, 43, [0, 0, 0]);
    move(haft.mount, 35, 22, [0, floor + 95, 4], 'power2.in');
    spark(haft.root, 57, [0, 1, 0], '#EFFBFF', 1.21);
    move(haft.mount, 65, 38, [153, 87, -104], 'power1.in');
    turn(haft.mount, 65, 39, [-8, 65, -92]);
    const whip = model(43, 148, [193, -81, -74], [0, 11, -71], 18, 19);
    whip.tube('+#E85913', 3, [[0, 0, 0], [-67, 24, 0], [-111, 106, 17], [-139, 62, 33], [-96, 38, 13], [-54, 92, 0]]);
    turn(whip.mount, 49, 62, [14, -7, 7]);
    move(whip.mount, 54, 47, [109, -59, -35]);
    move(whip.mount, 101, 43, [-17, -191, 6], 'power2.in');
    trail(group(whip.root, [-54, 92, 0]), 58, 121, '#EA732B', 12);
  },
    foley(18, 'fire', -6, 0.22, -0.32), foley(51, 'wood', -9, 0.46), foley(64, 'string', -9, 0.29, 0.43, -0.19),
    foley(73, 'rubble', -8, 0.32),
    sound(21, 'mythic_charge', 0.67, 0.15), sound(53, 'clash_hit', 0.84, 0.35), sound(71, 'mythic_rumble', 0.86, 0.27),
    pulse(57, [0, -6, 8], 152, 'ice'), fan(62, 'stone', [0, -14, 1], 86, 164, 129, '#80635A', 17),
    fire(72, 39, '#E34512', 37, [169, -85], [77, 41], [18, 12], [-37, -96]), scatter(79, 'ember', [73, -71], 118, '#F47431', 28, 69)),
};
