import * as THREE from 'three/webgpu';
import { view, foley, silk, wire, discharge, blade, vapor, fire, scatter, shock, pulse, sound, fan } from '../score';
import { act, type Openings } from './rig';

export const umbra: Openings = {
  'all-for-one': act(96, view(0, -21, -6, 34, 3, 0, 7), ({ model, group, move, turn, spark, trail, size }) => {
    // The breathing lines lock into a nine-port life-support mask. The intake steals the lights.
    const mask = model(0, 149, [0, -7, -129], [-6, 81, -7], 21, 29);
    mask.ball('*#282530', [0, 9, 0], [46, 67, 43]);
    mask.ball('*#423844', [0, -25, 16], [36, 36, 36]);
    mask.cut('*#171720', [0, 21, 34], [[-38, 34], [0, 46], [38, 34], [41, -21], [0, -36], [-41, -21]], 23);
    for (let i = -4; i <= 4; i++) {
      const t = i * 0.53, x = 33 * Math.sin(t), y = -24 - 17 * Math.cos(t);
      mask.ring('*#ABA09A', [x, y, 46], 5.2, 1.7);
      mask.rod('#100D15', [x, y, 44], [x, y, 48], 4.2);
      const pulse = mask.ball('+#CE1125', [x, y, 48], [3, 3, 2]);
      size(pulse, 59 + 3 * i, 14, [4.1, 4.1, 6], 'power2.in');
      size(pulse, 74 + 3 * i, 12, 0.01);
    }
    for (const s of [-1, 1]) {
      mask.tube('*#847E88', 2, [[s * 4, -5, 47], [s * 12, 27, 47], [s * 23, 55, 39], [s * 12, 67, 21]]);
      mask.tube('*#544D59', 4, [[s * 19, -4, 47], [s * 31, 29, 47], [s * 28, 54, 29]]);
      for (let i = 0; i < 3; i++) {
        const hose = group(mask.root, [s * 116, -44, 9]);
        const x = s * (39 + i * 5), y = i * 21 - 29;
        const path: [number, number, number][] = [[x, y, 14], [s * 64, y - 9, 23], [s * (79 + i * 21), -18, 19], [s * 111, 21 - 43 * i, -51], [s * 166, -42 * i, -101]];
        mask.tube('*#494A58', 6, path, hose);
        mask.rod('*#BEB4A8', [x, y, 14], [s * 57, y - 6, 21], 9, 8, hose);
        const t = 14 + i * 9 + s * 4;
        move(hose, t, 19, [0, 0, 0], 'power3.in');
        spark(hose, t + 19, [x, y, 14], '#F74753', 0.52);
        move(hose, t + 60, 33, [s * 132, 22, -85], 'power1.in');
        const soul = group(mask.root, [s * 145, 71 - i * 59, -34]);
        mask.gem(['+#3DAB76', '+#BDDFFF', '+#EF971B'][i]!, [0, 0, 0], [6, 11, 6], soul);
        move(soul, t + 13, 30, [s * i * 9, -31, 48], 'power2.in');
        trail(soul, t + 15, t + 44, '#FB394A', 6);
        size(soul, t + 38, 6, 0.01);
      }
    }
    move(mask.mount, 0, 39, [0, 4, 7], 'power2.out');
    turn(mask.mount, 0, 39, [0, 3, 0]);
    move(mask.mount, 76, 43, [0, 0, -247], 'power2.in');
    size(mask.root, 82, 23, 0.02, 'power2.in');
  },
    foley(13, 'servo', -11, 0.28), foley(26, 'latch', -9, 0.34), foley(56, 'gust', -9, 0.24),
    sound(9, 'mythic_void', 0.68, 0.19), sound(25, 'vfx_mech', 0.66, 0.23), sound(68, 'vfx_shadow', 1.28, 0.33),
    vapor(33, 54, '#4D343F', 71, [-144, -27], [-84, 23], [-54, -68], [-13, -31, 44]), pulse(82, [0, -33, 29], 87, '#C91825')),

  'itachi-uchiha': act(99, view(0, 22, -13, 34, 2, 9, 14), ({ model, group, move, turn, spark, trail }) => {
    // A red-eyed crow lets go of a broken utility pole. The wrist leads the outer primaries on the upstroke.
    const perch = model(0, 156, [-12, -42, -19], [0, -23, 4], 13, 35);
    perch.contact([0, -70, 0], 32, 29, 0.94);
    perch.rod('#372C31', [0, -107, 0], [0, 0, 0], 11, 8);
    perch.box('#413036', [0, -13, 0], [142, 7, 17]);
    for (const s of [-1, 1]) for (const k of [39, 62]) {
      perch.rod('#A99A86', [s * k, -13, 0], [s * k, 3, 0], 4);
      perch.tube('#1B1521', 1.1, [[s * k, 0, 1], [s * 116, -29, k - 41], [s * 209, -46, (k - 39) * 2]]);
    }
    move(perch.mount, 61, 58, [-44, -142, -113], 'power1.in');
    const bird = model(1, 137, [-44, 63, -51], [12, 79, -16], 14, 23);
    bird.ball('#201C2B', [0, 0, 0], [23, 36, 26]).rotation.x = 0.55;
    const head = group(bird.root, [0, 29, 13]);
    bird.ball('#171820', [0, 2, 0], [21, 21, 23], head);
    bird.rod('*#39394D', [0, 0, 17], [0, -8, 49], 10, 0, head);
    for (const s of [-1, 1]) {
      bird.ball('+#EF1824', [s * 13, 5, 17], [4.3, 3.8, 4], head);
      bird.rod('#12121B', [s * 4, 9, 22], [s * 19, 13, 11], 2.8, 4.1, head);
      bird.gem('#14131F', [s * 6, -16, -24], [8, 7, 42]).rotation.x = -0.75;
      bird.ball('#15111D', [s * 13, 5, 20], [2, 2, 2], head);
      bird.tube('#4B454A', 2.4, [[s * 9, -19, 0], [s * 12, -42, 4], [s * 13, -42, 14]]);
      const wing = group(bird.root, [s * 13, 14, 1], [0, s * 16, -s * 76]);
      bird.ball('#252333', [s * 25, 0, -4], [31, 15, 15], wing);
      const wrist = group(wing, [s * 39, 0, 0], [0, s * 87, 0]);
      for (let j = 0; j < 8; j++) {
        const feather = bird.gem(j % 2 ? '#211E2E' : '#121322', [s * (31 - j * 3), 9 - j * 5, -j * 4], [51 - 2 * j, 9, 4], wrist);
        feather.rotation.z = s * (0.32 - j * 0.13);
      }
      turn(wing, 39, 27, [0, s * 5, s * 39], 'power2.out');
      turn(wrist, 46, 23, [0, s * 7, s * 7], 'power2.out');
      turn(wing, 66, 17, [0, 0, -s * 31]);
      turn(wrist, 69, 19, [0, s * 2, -s * 26]);
      turn(wing, 84, 22, [0, 0, s * 43]);
      turn(wrist, 89, 21, [0, s * 24, s * 17]);
      trail(wrist, 56, 97, '#722239', 6);
    }
    move(bird.mount, 0, 23, [-12, -7, -19], 'power2.out');
    turn(bird.mount, 0, 29, [0, 34, 0]);
    turn(head, 19, 13, [1, -35, 7]);
    spark(head, 36, [14, 5, 18], '#FF1839', 0.56);
    move(bird.mount, 57, 21, [17, 26, 11], 'power1.in');
    move(bird.mount, 78, 35, [147, 92, 163], 'power2.in');
    turn(bird.mount, 57, 43, [22, 57, -22]);
  },
    foley(19, 'wood', -3, 0.33, 0.04), foley(36, 'wing', -1, 0.3), foley(53, 'wing', -4, 0.27, 0.11),
    foley(83, 'wing', -2, 0.3, 0.19),
    sound(23, 'mythic_snap', 0.87, 0.22), sound(54, 'mythic_wings', 0.82, 0.37), sound(83, 'mythic_wings', 1.27, 0.2),
    pulse(37, [4, 26, -48], 76, '#B51A2C'), fan(76, 'quill', [-4, -9, -27], 169, 197, 138, '#251C34', 14),
    scatter(81, 'feather', [12, 21, 17], -137, '#1A1021', 21, 61)),

  makima: act(95, view(0, -24, -23, 39, -5, -12, 14), ({ model, group, move, turn, spark, trail }) => {
    // When the tongue of the buckle falls the loose tag swings free. Then the lead snaps taut.
    const collar = model(0, 149, [0, 112, -21], [46, 67, -26], 17, 26);
    const brass = '*#E4AF51';
    const strap = collar.part(new THREE.CylinderGeometry(56, 56, 25, 52, 1, true), '#921D21', [0, 0, 0]);
    (strap.material as THREE.Material).side = THREE.DoubleSide;
    for (const s of [-1, 1]) {
      collar.ring('#44151C', [0, s * 12, 0], 56, 1.7).rotation.x = Math.PI / 2;
      collar.box(brass, [s * 18, 0, 56], [4, 33, 5]);
      collar.box(brass, [0, s * 15, 56], [39, 4, 5]);
      for (let j = 0; j < 5; j++) {
        const a = 0.53 + j * 0.32;
        const eyelet = group(collar.root, [56 * s * Math.sin(a), 0, 56 * Math.cos(a)], [0, s * a * 180 / Math.PI, 0]);
        collar.ring(brass, [0, 0, 0], 3.2, 1, eyelet);
        collar.ball('#210F1D', [0, 0, 0], [2.4, 2.4, 1.1], eyelet);
      }
    }
    const pin = group(collar.root, [-18, 0, 59], [0, -91, 0]);
    collar.box(brass, [19, 0, 0], [39, 2, 2], pin);
    const tag = group(collar.root, [0, -14, 57], [0, -45, 54]);
    collar.ring(brass, [0, -6, 0], 6, 1.7, tag);
    collar.rod(brass, [0, -28, -2], [0, -28, 2], 17, 17, tag);
    collar.ring('*#8E3B25', [0, -28, 2.3], 12, 0.9, tag);
    collar.ring('#8E3B25', [0, -28, 2.3], 8, 1, tag);
    collar.ball('+#DA1B24', [0, -28, 2.3], [4, 4, 3], tag);
    const leash = group(collar.root, [0, 11, -56], [0, 0, 57]);
    for (let i = 0; i < 13; i++) {
      const link = collar.ring(brass, [0, i * 14 + 5, 0], 6, 1.8, leash);
      link.rotation.y = (i % 2 ? -0.5 : 1.07);
      link.scale.y = 1.7;
    }
    move(collar.mount, 0, 31, [0, 22, -9], 'power2.out');
    turn(collar.mount, 0, 39, [14, -5, 5]);
    turn(tag, 6, 34, [-3, 10, -31]);
    turn(tag, 40, 24, [0, 5, 11]);
    turn(pin, 27, 16, [0, 0, 0], 'power3.in');
    spark(pin, 43, [38, 0, 1], '#FFDA76');
    turn(leash, 43, 26, [0, 4, -26], 'power2.in');
    turn(tag, 64, 21, [37, -31, -39]);
    turn(collar.mount, 66, 41, [28, 27, -29], 'power1.in');
    move(collar.mount, 66, 42, [114, 172, 43], 'power2.in');
    trail(tag, 69, 103, '#CB1E2B', 11);
  },
    foley(19, 'cloth', -3, 0.2), foley(38, 'latch', 3, 0.32), foley(52, 'steel', 6, 0.22, 0.18), foley(67, 'string', -9, 0.29),
    sound(43, 'mythic_snap', 1.29, 0.42), sound(65, 'card_whoosh', 1.29, 0.38),
    wire(44, 27, '#D52222', 4, [-202, -138], [-127, -54], [1, -28, 31], [146, -11], [211, 101]),
    pulse(66, [8, -24, 21], 79, '#EF423B'), scatter(78, 'spark', [25, 18], -117, '#E7B85D', 15, 53)),

  artorias: act(101, view(0, -33, -9, 21, 4, -16, -24), ({ model, group, move, turn, trail, spark, floor }) => {
    // A lone wolf crouches. The greatshield braces in front, taking the blow meant for Sif.
    const wolf = model(0, 148, [4, floor + 46, -51], [0, 31, 0], 21, 33);
    wolf.contact([0, -29, 0], 62, 89);
    const head = group(wolf.root, [0, 29, 28], [14, -21, 0]);
    wolf.ball('#97A1B2', [0, 4, 0], [27, 31, 47]);
    const brush = group(wolf.root, [0, -2, -34]);
    wolf.tube('#8D93A5', 9, [[0, 0, 0], [-17, -23, -10], [-52, -30, -15], [-79, -21, 3]], brush);
    wolf.rod('#D2D1D1', [-76, -21, 1], [-91, -8, 16], 9, 0.4, brush);
    turn(brush, 23, 36, [-4, 21, -9]);
    turn(brush, 59, 38, [3, -18, 5]);
    wolf.ball('#C4C7CE', [0, 9, 27], [24, 31, 21]);
    wolf.ball('#9AA1B1', [0, 4, 0], [24, 26, 27], head);
    wolf.rod('#393A4A', [0, -13, 20], [0, -15, 36], 9, 7, head);
    wolf.rod('#D2CFC4', [0, -3, 9], [0, -9, 38], 17, 9, head);
    wolf.ball('#1C1D31', [0, -5, 39], [8, 5, 6], head);
    for (const s of [-1, 1]) {
      wolf.rod('#9EA3A9', [s * 14, 18, 2], [s * 22, 46, 4], 13, 0, head);
      wolf.gem('#424563', [s * 17, 29, 11], [5, 12, 3], head).rotation.z = -s * 0.26;
      wolf.ball('#26283A', [s * 13, 9, 21], [7, 4, 3], head).rotation.z = s * 0.36;
      wolf.ball('+#E7B34F', [s * 13, 9, 24], [2.5, 2, 2], head);
      wolf.rod('#A3A6B4', [s * 17, 0, 17], [s * 22, -36, 42], 13, 7);
      wolf.ball('#898DA1', [s * 19, -4, -26], [13, 26, 22]).rotation.x = -0.24;
      wolf.rod('#989FAF', [s * 18, -11, -21], [s * 21, -29, -39], 12, 8);
      wolf.rod('#BCC0C9', [s * 21, -29, -39], [s * 19, -39, -28], 7, 6);
      wolf.ball('#CDC7BD', [s * 19, -38, -22], [10, 7, 14]);
      for (let j = -1; j <= 1; j++) wolf.ball('#9C948B', [s * 23 + j * 5, -41, 66], [2.4, 3.5, 5]);
      wolf.gem('#85879D', [s * 14, 15, 18], [13, 5, 5], head).rotation.z = 0.5 * s;
      wolf.ball('#DAD4C8', [s * 23, -38, 51], [11, 8, 18]);
      wolf.contact([s * 23, -46, 52], 22, 38, 0.92);
      wolf.contact([s * 19, -45, -22], 21, 26);
      for (let k = 0; k < 4; k++)
        wolf.gem(k % 2 ? '#CACED3' : '#A8AFC3', [s * (18 + k), -2 - k * 4, 7], [10, 20, 10], head).rotation.z = 0.75 * s;
    }
    turn(head, 19, 31, [-21, -54, -13]);
    turn(head, 50, 23, [27, -19, 1], 'power2.in');
    const guard = model(16, 145, [153, 114, -58], [-47, 119, -54], 16, 33);
    const kite: [number, number][] = [[0, 80], [51, 53], [44, -15], [21, -59], [0, -87], [-27, -57], [-48, -9], [-51, 53]];
    guard.cut('*#C6B8A0', [0, 0, 0], kite, 12);
    guard.contact([0, -84, 0], 41, 22, 0.93);
    guard.cut('*#303352', [0, 0, 6.7], kite.map(([x, y]) => [x * 0.92, y * 0.95]), 2);
    guard.gem('*#D8C5A3', [0, -4, 9], [15, 67, 8]);
    guard.gem('*#53568D', [0, 9, 16], [11, 20, 7]);
    for (const s of [-1, 1]) {
      guard.tube('*#C4AB80', 1.7, [[0, -53, 10], [s * 31, -9, 10], [s * 39, 49, 10], [s * 16, 27, 10], [s * 24, 19, 10]]);
      guard.tube('+#8995FF', 1.2, [[0, -31, 10], [s * 19, -6, 10], [s * 19, 11, 10], [s * 6, 38, 10]]);
    }
    move(guard.mount, 18, 41, [-14, floor + 82, 49], 'power2.in');
    turn(guard.mount, 18, 41, [-7, -19, 11]);
    trail(guard.mount, 23, 61, '#5362DE', 21);
    spark(guard.root, 64, [-27, 38, 10], '#B3C9FF');
    turn(guard.mount, 64, 14, [6, 7, -4], 'power3.out');
    turn(guard.mount, 78, 43, [-2, 21, 12]);
    move(guard.mount, 82, 51, [-111, floor + 64, -26]);
  },
    foley(8, 'growl', -1, 0.18, -0.24), foley(25, 'servo', 4, 0.19, 0.29), foley(56, 'hammer', -5, 0.37, 0.07),
    foley(60, 'steel', -7, 0.32),
    sound(26, 'card_whoosh', 0.74, 0.24), sound(59, 'mythic_sword_draw', 0.71), shock(59, 0.86, '#8495F2', -9, 44),
    blade(50, 14, '#6F5CEC', 19, [-153, 129], [-91, 72], [-44, 16, 56]), fan(65, 'steel', [-44, 16, 56], 152, 126, 117, '#A6DAFF', 13),
    vapor(78, 45, '#383368', 82, [-41, -96, 7], [-87, -32, 54], [-141, 11], [-113, 142])),

  bayonetta: act(103, view(0, -19, -13, 30, 7, 0, 3), ({ model, group, move, turn, spark, trail }) => {
    // Offset shots. The slides kick first, the charms hang at the bottom of their swing in Witch Time.
    for (const s of [-1, 1]) {
      const t = s < 0 ? 46 : 61, gold = '*#F2C055';
      const gun = model(0, t + 78, [-s * 99, -86, -39], [19, s < 0 ? 121 : 27, -s * 147], 14, 33);
      const slide = group(gun.root);
      gun.box('*#A91832', [22, 6, 0], [91, 20, 15], slide);
      gun.rod(gold, [-15, 13, 0], [71, 13, 0], 5, 6, slide);
      gun.rod('#1C141F', [68, 13, 0], [73, 13, 0], 3.8, 3.8, slide);
      gun.box(gold, [18, -4, 0], [82, 4, 17]);
      gun.rod('*#B62D40', [16, -10, 0], [66, -10, 0], 5, 8);
      gun.cut('#331622', [-14, -25, 0], [[-9, 0], [14, 0], [4, -26], [3, -44], [-21, -44]], 14);
      gun.box(gold, [-20, -47, 0], [29, 6, 18]);
      gun.tube(gold, 1.8, [[-7, -24, 0], [9, -23, 0], [17, -19, 0], [18, -4, 0]]);
      gun.tube('*#D7825E', 2, [[1, -6, 0], [0, -13, 0], [5, -17, 0]]);
      for (const f of [-1, 1]) {
        gun.ring(gold, [1, 7, f * 9], 12, 2, slide);
        gun.ball(s > 0 ? '*#50AEDE' : '*#E95233', [1, 7, f * 9], [9, 9, 5], slide);
        gun.gem(gold, [-14, -25, f * 7], [5, 15, 2]).rotation.z = -0.29;
        gun.tube(gold, 1, [[12, 11, f * 8], [26, 4, f * 8], [50, 8, f * 8], [64, 4, f * 8]], slide);
        for (let k = 0; k < 4; k++) gun.box(gold, [22 + 10 * k, 0, f * 8], [4, 2, 1], slide);
      }
      const charm = group(gun.root, [-28, -48, 0], [0, 0, 77]);
      gun.rod(gold, [0, 0, 0], [0, -25, 0], 0.96, 0.96, charm);
      for (const f of [-1, 1]) {
        gun.gem('+#B056D7', [f * 6, -23, 0], [6, 11, 3], charm).rotation.z = -f * 0.78;
        gun.ball('*#974AAB', [f * 4, -31, 0], [5, 6, 3], charm);
      }
      turn(gun.mount, 2, 37, [0, s < 0 ? 180 : 0, 12], 'power3.out');
      move(gun.mount, 0, 39, [s * 38, 6, s * 9], 'power2.out');
      turn(charm, 13, 29, [0, 14, -41]);
      turn(charm, 42, 23, [3, -12, 23]);
      spark(slide, t, [75, 12, 0], '#FFF298', 1.45);
      move(slide, t, 5, [-11, 1, 0], 'power4.out');
      move(slide, t + 6, 10, [0, 0, 0]);
      turn(gun.mount, t, 9, [0, s < 0 ? 180 : 0, 32], 'power3.out');
      turn(charm, t + 5, 19, [11, 21, -60]);
      move(gun.mount, t, 17, [s * 33, 12, s * 9]);
      turn(gun.mount, t + 25, 39, [15, s < 0 ? 213 : -29, 227], 'power2.in');
      move(gun.mount, t + 25, 41, [s * 182, -79, 45], 'power2.in');
      trail(charm, t + 19, t + 63, '#B949D2', 7);
    }
  },
    foley(13, 'latch', 2, 0.28, -0.23), foley(42, 'shot', 1, 0.33, -0.29, 0.31), foley(58, 'shot', -1, 0.36, 0.32, -0.34),
    foley(72, 'chain', 3, 0.18, 0.22),
    sound(17, 'mythic_snap', 1.54), sound(46, 'clash_crack', 1.62), sound(61, 'clash_hit', 1.81),
    fan(46, 'ray', [-109, 34, -9], 166, 68, 95, '#FFD988'), fan(61, 'ray', [109, 34, 9], 14, 68, 95, '#FFE0B4'),
    vapor(53, 48, '#A650B9', 26, [-116, 34, -8], [-127, 57], [-114, 94], [-159, 132]),
    vapor(67, 45, '#773B97', 24, [116, 34, 8], [136, 71], [126, 112], [189, 145]), scatter(74, 'feather', [31, 7], 129, '#B04192', 15, 193)),

  'master-xehanort': act(108, view(0, 27, -32, 29, -7, 3, -10), ({ model, group, move, turn, size, spark, trail }) => {
    // Thirteen dark pieces against seven lights. One move tips the balance and breaks the board in two.
    const board = model(0, 169, [0, -36, -109], [-9, 43, -9], 18, 30);
    for (const s of [-1, 1]) {
      const half = group(board.root, [0, -7, s * 131], [-s * 53, 0, 0]);
      board.box('*#AA8253', [0, -5, s * 48], [196, 8, 98], half);
      board.print((c, w, h) => {
        for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) {
          c.fillStyle = (i + j) % 2 ? '#E6D7B5' : '#2A2643';
          c.fillRect(w * i / 8, h * j / 4, w / 8, h / 4);
        }
      }, [0, 0, s * 48], 192, 96, half).rotation.x = -Math.PI / 2;
      for (let j = 0; j < (s > 0 ? 7 : 13); j++) {
        const king = j === 0;
        const x = king ? 12 : j <= 6 ? (j - 3.5) * 24 : (j - 9.5) * 24;
        const z = s * (king ? 12 : j <= 6 ? 61 : 84);
        const piece = group(half, [x, 0, z]);
        const shade = s > 0 ? '#DEDFE7' : '*#313446';
        board.rod(shade, [0, 1, 0], [0, 6, 0], 10, 7, piece);
        board.rod(shade, [0, 5, 0], [0, king ? 31 : 21, 0], 6, 3, piece);
        board.gem(king ? '*#FFB744' : shade, [0, king ? 37 : 22, 0], [7, king ? 15 : 10, 7], piece);
        if (!king) continue;
        board.ring('*#F0CB67', [0, 34, 0], 9, 1.5, piece).rotation.x = Math.PI / 2;
        if (s < 0) {
          move(piece, 39, 20, [x, 38, 2]);
          move(piece, 59, 10, [x, 0, 12], 'power2.in');
          trail(piece, 43, 69, '#9664D4', 9);
          spark(piece, 68, [0, 23, 0], '#FFBF45');
        } else {
          turn(piece, 65, 16, [93, 10, -13], 'power1.in');
          move(piece, 66, 23, [x, 6, 31], 'power2.out');
          size(piece, 83, 14, 0.01);
        }
      }
      move(half, 0, 35, [0, 0, 0], 'power2.out');
      turn(half, 0, 32, [0, 0, 0]);
      move(half, 86, 47, [s * 146, -76, 47 * s], 'power1.in');
      turn(half, 86, 44, [s * 37, s * 27, s * -41]);
    }
    move(board.mount, 1, 39, [0, -22, -32], 'power2.out');
    turn(board.mount, 1, 72, [16, -11, 0]);
  },
    foley(28, 'wood', 3, 0.38, -0.26), foley(59, 'wood', -4, 0.42, 0.27), foley(76, 'wood', -10, 0.44),
    foley(83, 'rubble', 2, 0.21),
    sound(34, 'card_place', 0.67), sound(69, 'mythic_snap', 0.66), sound(84, 'mythic_glass', 1.02, 0.21),
    pulse(70, [12, 7, -12], 82, '#FFCE69'), scatter(73, 'shard', [12, 1], 73, '#FCDF8D', 19, 167),
    wire(82, 17, 'gold', 5, [-152, -26], [-46, -9], [-23, -18], [11, -9], [52, -24], [170, 15])),

  apocalypse: act(107, view(0, -23, -25, 28, -1, 0, 3), ({ model, group, move, turn, spark, trail, size }) => {
    // Layered broad collar and a gilded face. Blue coolant dislodges the lid of the regeneration chamber.
    const tomb = model(0, 155, [0, -64, -49], [-68, 11, 0], 24, 35);
    const gold = '*#E2AD56', lapis = '*#233C7B';
    const caseShape: [number, number][] = [[0, 97], [23, 91], [31, 74], [33, 48], [48, 34], [45, 1],
      [31, -53], [31, -97], [-31, -97], [-32, -49], [-45, 0], [-48, 34], [-32, 48], [-31, 74], [-19, 92]];
    tomb.cut('*#423B50', [0, 0, -12], caseShape, 29);
    const reactor = tomb.cut('*#162540', [0, 0, 2], caseShape, 2);
    reactor.scale.set(0.91, 0.97, 1);
    // Recessed vertebrae channel the light into a rotating core as the lid releases.
    for (let j = -5; j < 5; j++) {
      const y = j * 16 + 6;
      tomb.box('*#32587C', [0, y, 4], [42, 13, 2]);
      tomb.box('#101A39', [0, y, 6], [36, 8, 2]);
      const cell = tomb.box('+#69D3FA', [0, y, 7], [32, 3.8, 1.1]);
      cell.scale.x = 0.03;
      size(cell, 58 + 3 * Math.abs(j), 17, 1);
    }
    const rotor = group(tomb.root, [0, 13, 9]);
    tomb.rod('*#121A33', [0, 0, -3], [0, 0, 0], 24, 21, rotor);
    tomb.ring('*#C49A65', [0, 0, -1], 21, 2, rotor);
    tomb.ring('+#4897FA', [0, 0, 0], 16, 1, rotor);
    tomb.gem('+#5CCBDD', [0, 0, 1], [6, 14, 3], rotor);
    turn(rotor, 56, 68, [0, 0, 384]);
    for (const s of [-1, 1])
      tomb.tube('+#548DF4', 1.2, [[s * 5, 85, 5], [s * 24, 71, 5], [s * 29, 35, 5], [s * 37, 26, 5], [s * 24, -77, 5], [s * 19, -86, 5]]);
    const door = group(tomb.root, [0, 0, 19]);
    tomb.cut(gold, [0, 0, 0], caseShape, 9, door);
    tomb.cut(lapis, [0, 0, 4], caseShape.map(([x, y]) => [x * 0.93, y * 0.97]), 2, door);
    tomb.ball(gold, [0, 60, 7], [19, 23, 16], door);
    tomb.gem(gold, [0, 57, 22], [3, 10, 4], door);
    tomb.rod(gold, [0, 45, 19], [0, 28, 17], 4, 3, door);
    for (const s of [-1, 1]) {
      tomb.gem('#122033', [s * 9, 64, 21], [8, 3.2, 2], door).rotation.z = s * 0.16;
      const eye = tomb.ball('+#75F2FF', [s * 8, 64, 23], [0.01, 0.01, 0.01], door);
      size(eye, 37, 17, [4.1, 1.8, 1.5]);
      for (let j = 0; j < 9; j++)
        tomb.box(gold, [s * (23 + j * 0.74), 78 - j * 5, 6], [10, 2.4, 2], door);
      tomb.tube('*#5273AB', 4, [[s * 31, 5, -12], [s * 66, 14, -33], [s * 69, -51, 14], [s * 25, -58, -16]]);
      tomb.rod(gold, [s * 26, -17, 7], [s * 18, -74, 7], 1.6, 1.6, door);
      tomb.rod(gold, [s * 3, -13, 7], [s * 18, -59, 7], 3, 2, door);
    }
    tomb.box(gold, [0, -43, 7], [24, 4, 2], door);
    for (let j = 0; j < 6; j++) {
      const y = 39 - j * 4;
      tomb.tube([gold, '#3F989D', gold, '#AB3834', gold, lapis][j]!, 1.9,
        [[-36, y, 9], [-19, y - 17, 9], [0, y - 22, 9], [19, y - 17, 9], [36, y, 9]], door);
    }
    move(tomb.mount, 0, 35, [0, 0, -22], 'power2.out');
    turn(tomb.mount, 0, 45, [-4, -11, 0], 'power2.out');
    spark(door, 48, [0, 63, 23], '#6FD8FF', 0.74);
    move(door, 56, 12, [0, 6, 28], 'power4.out');
    move(door, 68, 49, [181, 2, 29], 'power2.in');
    turn(door, 69, 53, [-5, -85, -13]);
    trail(door, 70, 116, '#DDAB53', 18);
    move(tomb.mount, 81, 52, [-153, -63, -49], 'power3.in');
  },
    foley(12, 'rubble', -8, 0.28), foley(34, 'gong', -8, 0.21), foley(48, 'drop', -8, 0.18, 0.29), foley(69, 'servo', -10, 0.34),
    foley(85, 'splash', 0, 0.24, -0.29),
    sound(14, 'mythic_rumble', 0.88, 0.22), sound(42, 'mythic_charge', 1.35), sound(68, 'vfx_mech', 0.79, 0.26),
    ...discharge(48, 22, '#779DFF', 0.8, [[-69, 91], [-45, 43], [-67, 1], [-53, -15], [-77, -78]], [2, [-91, 11], [-119, -9]]),
    scatter(69, 'shard', [15, 11], 27, '#CCA05F', 21, 174), fan(87, 'ray', [1, -6, -46], 108, 344, 142, '#5AB8FD', 17)),

  spawn: act(92, view(0, 18, -13, 35, 3, 12, 0), ({ model, group, move, turn, size, spark, trail }) => {
    // The skull buckle bites down and the links whip into tension, one joint after the next.
    const skull = model(0, 141, [0, 48, -132], [32, -69, 9], 19, 28);
    const bone = '*#D4C7AB', metal = '*#9595A2';
    skull.ball(bone, [0, 16, 0], [42, 38, 22]);
    skull.ball(bone, [0, -12, 4], [28, 28, 17]);
    skull.gem('#181420', [0, -12, 22], [6, 11, 2]);
    const jaw = group(skull.root, [0, -22, 1], [41, 0, 0]);
    skull.tube(bone, 5, [[-24, 6, 0], [-21, -19, 13], [0, -23, 17], [21, -19, 13], [24, 6, 0]], jaw);
    for (let j = -3; j <= 3; j++) {
      skull.rod(bone, [j * 6, -23 + Math.abs(j), 17], [j * 6, -35, 19], 3.1, 2.1);
      skull.rod(bone, [j * 6, -22, 16], [j * 6, -14, 19], 3.3, 2.1, jaw);
    }
    for (const s of [-1, 1]) {
      skull.ball('#100F1A', [s * 18, 8, 18], [17, 13, 7]).rotation.z = 0.47 * s;
      const eye = skull.gem('+#44F768', [s * 18, 9, 25], [0.1, 0.1, 0.1]);
      eye.rotation.z = s * 0.51;
      size(eye, 32, 18, [12, 7, 3]);
      skull.rod(bone, [s * 4, 16, 25], [s * 39, 31, 14], 4, 1);
      skull.rod(bone, [s * 19, -9, 4], [s * 34, -26, 13], 9, 0);
      let end = group(skull.root, [s * 39, 1, -5]);
      for (let i = 0; i < 10; i++) {
        const t = 14 + i * 3;
        const link = group(end, [i ? s * 15 : 0, 0, 0], [0, 0, s * (i === 0 ? -52 : 18)]);
        const hoop = skull.ring(metal, [0, 0, 0], 6.7, 2.2, link);
        hoop.scale.x = 1.63;
        hoop.rotation.x = i % 2 ? 1.24 : -0.5;
        turn(link, t, 22, [0, 0, s * (i === 0 ? 11 : -2)]);
        turn(link, 62 + i * 2, 21, [0, 0, s * (i === 0 ? 23 : 8)]);
        end = link;
      }
      skull.rod(metal, [s * 3, 0, 0], [s * 36, 0, 0], 8, 0, end);
      trail(end, 23, 96, '#48D363', 7);
      spark(skull.root, 51, [s * 18, 9, 25], '#42F765', 0.75);
    }
    turn(skull.mount, 0, 42, [0, 2, 0], 'power2.out');
    move(skull.mount, 0, 41, [0, 6, 0], 'power2.out');
    turn(jaw, 17, 24, [68, 0, 0]);
    turn(jaw, 41, 14, [0, 0, 0], 'power4.in');
    move(skull.mount, 64, 46, [-121, -122, 76], 'power2.in');
    turn(skull.mount, 68, 37, [-9, 36, 32]);
  },
    foley(12, 'chain', -2, 0.28, -0.34), foley(34, 'chain', -5, 0.32, 0.37), foley(55, 'latch', -7, 0.37),
    sound(17, 'ui_reroll', 0.64), sound(55, 'clash_crack', 0.71), sound(74, 'vfx_shadow', 1.11, 0.23),
    fire(42, 44, '#34CF58', 14, [-17, 13, 21], [-64, 22], [-74, 59], [-130, 108]),
    fire(43, 38, '#39F56D', 15, [17, 13, 21], [57, 29], [69, 75], [121, 93]),
    scatter(57, 'ember', [0, -23], -72, '#5BE352', 19, 138)),

  ryuk: act(95, view(0, -21, -17, 38, 6, 11, 6), ({ model, group, move, turn, trail, spark, size }) => {
    // The wedge is sectioned through the real apple profile, with two cut surfaces and a pair of seeds.
    const fruit = model(0, 153, [21, 143, -46], [67, -137, -29], 14, 34);
    const profile: [number, number][] = [[0, -36], [12, -43], [24, -42], [35, -34], [46, -16],
      [51, 6], [48, 23], [42, 34], [34, 41], [23, 44], [11, 40], [0, 34]];
    const skin = profile.map(([x, y]) => new THREE.Vector2(x, y));
    const a = 0.75;
    const wedge = group(fruit.root);
    fruit.part(new THREE.LatheGeometry(skin, 39, a, 2 * Math.PI - 2 * a), '#AB0D25', [0, 0, 0]);
    fruit.part(new THREE.LatheGeometry(skin, 15, -a, 2 * a), '#AB0D25', [0, 0, 0], wedge);
    for (const s of [-1, 1]) {
      const wall = group(fruit.root, [0, 0, 0], [0, s * a * 180 / Math.PI - 90, 0]);
      const pulp = group(wedge, [0, 0, 0], [0, s * a * 180 / Math.PI - 90, 0]);
      for (const p of [wall, pulp]) {
        const flesh = fruit.cut('#F1C887', [25, 0.5, 0], profile, 0.31, p);
        flesh.scale.set(0.963, 0.966, 0.95);
        p.scale.setScalar(0.001);
        size(p, 51, 3, 1);
        fruit.gem('#461625', [10, -5, 0], [3, 7, 2], p).rotation.z = 0.43;
      }
    }
    fruit.tube('#4A2C22', 2.4, [[0, 32, 0], [3, 49, 3], [14, 64, 4]]);
    fruit.cut('#4B7B37', [-11, 55, 2], [[-24, 17], [-5, 16], [6, 11], [17, -4], [-1, -7], [-13, -2]], 2);
    fruit.rod('#9FA556', [-27, 62, 4], [4, 48, 5], 0.68);
    move(fruit.mount, 0, 31, [0, -8, 3], 'power1.in');
    turn(fruit.mount, 0, 52, [5, 26, -11], 'power2.out');
    move(fruit.mount, 31, 26, [0, 11, -7], 'power2.out');
    spark(wedge, 51, [18, 19, 47], '#FFFBE3', 0.64);
    move(wedge, 54, 25, [22, 8, 28], 'power3.out');
    turn(wedge, 54, 27, [8, 39, -26]);
    move(wedge, 79, 27, [136, -17, 59], 'power2.in');
    move(fruit.mount, 69, 47, [-128, -154, -48], 'power2.in');
    turn(fruit.mount, 68, 61, [-33, -21, 134], 'power1.in');
    trail(wedge, 60, 98, '#E92845', 5);
  },
    foley(28, 'wood', 5, 0.23), foley(53, 'paper', -9, 0.37, 0.16), foley(55, 'ice', 9, 0.2, 0.13), foley(70, 'wing', -4, 0.25),
    sound(31, 'card_place', 0.83), sound(53, 'clash_crack', 1.65), sound(71, 'mythic_wings', 0.91, 0.24),
    blade(41, 15, '#EC3043', 9, [133, 129], [12, 16, 51], [-139, -71]), scatter(55, 'dot', [15, 29, 47], 56, '#F5DBBE', 21, 101),
    scatter(81, 'feather', [-31, 6, 23], 106, '#241E2F', 17, 158)),

  'chrollo-lucilfer': act(100, view(0, 22, -19, 33, 3, 0, 19), ({ model, group, move, turn, spark, trail, size }) => {
    // An articulated twelve-legged spider spins a cross as it drops, then carries the stolen mark up the thread.
    const thief = model(0, 147, [0, 135, 0], [-4, 53, -31], 12, 19);
    thief.ball('#201B2C', [0, 17, 0], [31, 37, 26]);
    thief.ball('*#393849', [0, -19, 0], [21, 21, 17]);
    thief.ring('#F3E9D1', [0, 19, 26], 11, 2).scale.y = 1.36;
    const anchor = group(thief.root, [0, 45, 0]);
    const line = model(0, 129, [0, 191, -22], [0, 0, 0], 0);
    line.cable('#D4C1C3', 0.76, line.root, anchor, 106);
    for (const s of [-1, 1]) {
      thief.tube('*#D6C8AE', 3, [[s * 9, -28, 6], [s * 13, -39, 6], [s * 4, -48, 7]]);
      for (let j = 0; j < 3; j++)
        thief.ball('+#F2324B', [s * (4 + j * 5), -22 + j * 2, 17 - j * 2], [2, 2, 2]);
      for (let j = 0; j < 6; j++) {
        const leg = group(thief.root, [s * 16, 14 - 7 * j, 1], [0, 0, s * 65]);
        const knee = group(leg, [s * 49, 0, 0], [0, 0, s * -147]);
        thief.rod('*#514558', [0, 0, 0], [s * 49, 0, 0], 4, 2, leg);
        thief.gem('*#BCB1AB', [0, 0, 0], [5, 5, 5], knee);
        thief.rod('#221C2F', [0, 0, 0], [s * 55, 0, 9], 3.2, 0, knee);
        const t = 14 + j * 4 + s * 3;
        turn(leg, t, 24, [0, s * -13, s * (65 - j * 24)], 'power2.out');
        turn(knee, t + 6, 19, [0, s * 24, s * (-31 - j * 4)]);
        turn(knee, t + 37, 31, [-13, s * 52, -s * 89]);
        turn(leg, t + 41, 25, [0, -s * 34, s * (37 - j * 15)]);
        if (j === 1 || j === 5) trail(knee, t + 9, t + 51, '#C0B4CC', 2);
      }
    }
    const seal = group(thief.root, [0, -77, 51]);
    thief.box('*#CBB3A4', [0, 0, 0], [5, 47, 4], seal);
    thief.box('*#CBB3A4', [0, 8, 0], [27, 5, 4], seal);
    move(seal, 47, 24, [0, -29, 13]);
    spark(seal, 66, [0, 12, 0], '#F2CD80');
    size(seal, 68, 11, 0.01);
    move(thief.mount, 0, 33, [0, 3, -17], 'power2.out');
    turn(thief.mount, 0, 49, [-3, -4, 12]);
    turn(thief.mount, 49, 37, [36, -21, -8]);
    move(thief.mount, 73, 41, [-23, 189, -23], 'power2.in');
  },
    foley(19, 'string', 3, 0.29, 0.26, 0.03), foley(35, 'wood', 8, 0.22, 0.21), foley(53, 'wood', 5, 0.24, -0.17),
    foley(68, 'string', 8, 0.19),
    sound(28, 'vfx_stealth', 1.23, 0.27), sound(66, 'mythic_star', 0.65, 0.29),
    wire(41, 30, '#CFBBA7', 2, [-184, 71], [-97, 44], [0, -27, -17], [93, 41], [175, 95]),
    wire(51, 22, '#E0D9C6', 2, [-171, -117], [-101, -68], [0, -27, -17], [92, -74], [173, -124]),
    scatter(75, 'square', [1, -34], 81, '#E0D9C6', 13, 61)),

  naraku: act(103, view(0, -27, -13, 26, -6, -9, 18), ({ model, group, move, turn, spark, trail, size }) => {
    // The white pelt turns of its own accord. The jewel slips between the fangs, then the empty hide collapses.
    const hide = model(0, 157, [0, -116, -71], [31, 83, -13], 22, 38);
    const mask = group(hide.root, [0, 19, 17], [29, 0, 0]);
    hide.ball('#ADB1CB', [0, 2, -15], [54, 53, 38]);
    hide.ball('#32233B', [0, -17, 0], [42, 63, 24]);
    hide.ball('#745964', [0, 3, 0], [30, 30, 23], mask);
    hide.ball('#77243E', [0, -11, 20], [12, 22, 13], mask);
    hide.ball('#58233A', [0, -25, 30], [20, 10, 11], mask);
    for (const s of [-1, 1]) {
      hide.ball('#1C1526', [s * 7, -24, 39], [4, 3, 2], mask);
      hide.rod('#F1DBA4', [s * 15, -29, 28], [s * 12, -54, 36], 4.8, 0, mask);
      hide.ball('#211927', [s * 14, 8, 21], [13, 9, 4], mask).rotation.z = 0.39 * s;
      hide.ball('+#DB305B', [s * 13, 7, 24], [5, 2.8, 2.4], mask).rotation.z = 0.34 * s;
      for (let j = 0; j < 5; j++) {
        const tuft = group(hide.root, [s * (27 + 6 * j), 34 - 6 * j, 19 - 3 * j], [0, 0, 11 * s]);
        hide.gem(j % 2 ? '#CAC9D5' : '#E2E0DE', [0, -34, 0], [21, 54 + 5 * j, 18], tuft);
        turn(tuft, 28 + j * 3, 21, [0, -s * 14, s * (31 - 3 * j)]);
        turn(tuft, 61 + j, 33, [9, s * 13, s * (3 + 4 * j)]);
        hide.gem('#DADEE5', [s * (8 + 5 * j), 27 - 1.4 * j, 10], [11, 27, 16], mask).rotation.z = -s * (0.25 + 0.13 * j);
      }
    }
    const pearl = group(hide.root, [96, -49, 73]);
    hide.ball('*#D64B9F', [0, 0, 0], [13, 13, 13], pearl);
    hide.ball('+#FFE9F5', [-5, 5, 10], [3, 3, 2], pearl);
    move(hide.mount, 0, 41, [0, 4, -26], 'power2.out');
    turn(hide.mount, 0, 49, [0, -5, 0], 'power2.out');
    turn(mask, 23, 24, [-31, 0, 0]);
    move(pearl, 23, 42, [0, -34, 46], 'sine.inOut');
    trail(pearl, 26, 71, '#DB48AD', 8);
    spark(pearl, 59, [-5, 5, 10], '#FFC9F3', 0.8);
    move(pearl, 65, 16, [0, -13, 17], 'power2.in');
    turn(mask, 63, 18, [7, 0, 0], 'power2.in');
    size(pearl, 73, 8, 0.01);
    size(hide.root, 82, 29, [1.32, 0.01, 0.91], 'power2.in');
    move(hide.mount, 82, 32, [0, -117, -52], 'power2.in');
  },
    foley(16, 'cloth', -7, 0.24), foley(48, 'glass', -7, 0.26), foley(68, 'growl', -6, 0.26), foley(81, 'knock', -1, 0.27),
    sound(14, 'mythic_void', 1.29, 0.29), sound(55, 'mythic_star', 1.32, 0.26), sound(81, 'clash_hit', 0.59, 0.3),
    pulse(78, [0, -17, 7], 89, '#C63E8A'), vapor(79, 45, '#864889', 77, [0, -17], [-92, -7], [-123, -65], [-189, -46]),
    vapor(85, 43, '#493567', 101, [0, -31], [93, -23], [126, 14], [164, -52])),

  'yuta-okkotsu': act(105, view(0, 27, -31, 24, -4, 0, -18), ({ model, group, move, turn, spark, size, trail }) => {
    // The velvet box stops at its hinge. The ring hangs above the slit and is pulled onto the thread.
    const box = model(0, 143, [0, -66, -17], [5, -52, 13], 18, 30);
    const velvet = '#432639', piping = '*#E6C29A';
    const lid = group(box.root, [0, 0, -34]);
    box.box(velvet, [0, -15, 0], [102, 29, 74]);
    box.box(piping, [0, -1, 0], [102, 2, 74]);
    box.box(velvet, [0, 14, 34], [102, 26, 74], lid);
    box.box(piping, [0, 1, 34], [102, 2, 74], lid);
    box.box('#DBC5BE', [0, -0.5, 34], [92, 3, 65], lid);
    box.box(piping, [0, 1, 72], [18, 11, 3], lid);
    for (const s of [-1, 1]) {
      box.rod(piping, [s * 27, 0, -35], [s * 44, 0, -35], 4);
      box.ball('#CAACB9', [0, -3, s * 16], [47, 8, 16]);
      box.tube('#8D4D65', 0.89, [[0, -3, 20], [s * 14, -3, 37], [s * 8, -3, 46], [0, -3, 41]], lid);
    }
    const promise = group(box.root, [0, 12, 0], [0, -13, 0]);
    box.ring('*#D5D6EB', [0, 0, 0], 19, 3.3, promise);
    box.ring('*#EFE2CC', [0, 0, 2.7], 19, 0.71, promise);
    box.gem('*#EEEEFF', [0, 20, 0], [6.8, 6, 6], promise);
    box.gem('+#BDEFFF', [0, 21, 2], [4.1, 4.8, 5], promise);
    move(box.mount, 0, 31, [0, -24, -6], 'power2.out');
    turn(box.mount, 0, 37, [5, 9, 0]);
    turn(lid, 14, 29, [-109, 0, 0], 'power2.out');
    turn(lid, 43, 9, [-103, 0, 0]);
    move(promise, 39, 38, [0, 58, 64], 'power2.out');
    turn(promise, 37, 45, [-10, 347, -8]);
    size(promise, 39, 34, 1.38);
    spark(promise, 73, [0, 24, 4], '#D0F6FF');
    move(promise, 78, 42, [-87, 124, 101], 'power2.in');
    trail(promise, 81, 117, '#E2ADCF', 6);
    move(box.mount, 73, 46, [11, -144, -61], 'power1.in');
    turn(lid, 79, 22, [0, 0, 0], 'power2.in');
  },
    foley(11, 'cloth', 8, 0.17), foley(27, 'latch', 5, 0.23), foley(54, 'glass', 3, 0.29), foley(72, 'string', 0, 0.23, 0.24),
    sound(15, 'ui_panel_open', 1.54, 0.21), sound(43, 'ui_click', 1.32, 0.24), sound(73, 'mythic_star', 1.04, 0.26),
    silk(54, 55, '#E797BC', 4, [174, -101], [88, -7], [47, 49, 92], [-28, 16, 11], [-113, 87], [-168, 112]),
    scatter(81, 'star', [1, 38, 4], 93, '#E4D6EF', 11, 152)),
};
