import { view, scatter, pulse, sound, dial, fan, fracture } from '../score';
import { act, type Openings } from './rig';

export const spirits: Openings = {
  'hashirama-senju': act(99, view(0, -16, -24, 32, 4, 9, -15), ({ model, group, move, turn, size, spark, floor }) => {
    // Rings of exposed roots lift the village gate. Over the lintel a seed unfurls into paired leaves.
    const gate = model(0, 204, [0, floor - 72, -21], [0, 27, -4], 13, 51);
    for (const s of [-1, 1]) {
      const wall = group(gate.root, [s * 56, 0, 0]);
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
  }, sound(11, 'mythic_rumble', 0.93, 0.28), sound(67, 'mythic_wings', 0.84, 0.21),
    fracture(15, [0, -14], 108, '#926644'), fan(43, 'petal', [91, 47, 29], 73, 155, 87, '#95AA4A', 9),
    scatter(54, 'feather', [-103, 55, 33], 144, '#ADDF49', 11, 53), pulse(76, [0, 8, -23], 83, '#BFFE81')),

  'isaac-netero': act(104, view(0, -14, -9, 21, 0, 0, 13), ({ model, group, move, turn, spark, trail, size }) => {
    // Gasshō. The central palms meet first. The smaller hands open in a descending wave.
    const halo = model(0, 179, [0, 8, -52], [0, -11, -9], 26, 45);
    halo.ring('*#CAA156', [0, 0, 0], 75, 4);
    halo.ring('+#DA8F29', [0, 0, 0], 68, 1);
    for (const s of [-1, 1]) {
      const palm = model(4, 153, [s * 121, -43, 36], [9, -s * 19, -s * 54], 16, 28);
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
  }, sound(4, 'mythic_star', 0.68, 0.19), sound(53, 'mythic_snap', 0.74, 0.33), sound(65, 'mythic_portal', 1.25, 0.16),
    pulse(55, [0, 9, -21], 117, '#FFE0A6'), scatter(63, 'dot', [0, 6, -7], 90, '#E2AD47', 25, 169),
    dial(81, 'seal', [0, 10, -63], 176, '#DC8D38', -18, 0)),
};
