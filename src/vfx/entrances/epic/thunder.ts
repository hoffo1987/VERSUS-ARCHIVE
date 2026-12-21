import * as THREE from 'three/webgpu';
import { starShape } from '../../signatures/kit';
import { view, foley, wire, discharge, blade, vapor, orbit, scatter, shock, pulse, sound, fan } from '../score';
import { act, type Openings } from './rig';

export const thunder: Openings = {
  'slave-knight-gael': act(96, view(0, -14, -34, 41, 5, 0, 7), ({ model, group, move, turn, spark, trail, size }) => {
    // The magazine rattles down by one notch on every release of the repeating crossbow.
    const bow = model(0, 144, [63, -61, -88], [7, 96, 7], 21, 26);
    bow.box('#6E3A25', [0, -5, -12], [13, 14, 102]);
    for (const z of [-49, -32, 13, 30]) bow.box('*#C19748', [0, -4, z], [15, 16, 3]);
    bow.rod('*#B8A991', [0, 3, 36], [0, 3, 54], 10, 7);
    bow.box('*#6C5B51', [0, 4, 4], [16, 5, 96]);
    bow.box('#37201B', [0, -8, -61], [19, 21, 31]).rotation.x = -0.29;
    bow.ring('*#8C6C42', [0, -14, -3], 8, 2).rotation.y = 1.57;
    const magazine = group(bow.root, [0, 27, -16]);
    bow.box('#442E26', [0, 0, 0], [22, 38, 29], magazine);
    for (let j = -2; j <= 2; j++) bow.box('*#B08859', [0, j * 7, 0], [25, 2, 31], magazine);
    for (const s of [-1, 1]) {
      const arm = group(bow.root, [0, 4, 39], [0, s * 31, 0]);
      bow.tube('*#C5B480', 5, [[0, 0, 0], [s * 29, 0, 2], [s * 55, 1, -12], [s * 73, 1, -16]], arm);
      bow.rod('*#BFAA79', [0, 0, 0], [s * 73, 0, -16], 1.2, 1.2, arm);
      const nock = group(arm, [s * 73, 1, -16]);
      bow.ball('*#BBA465', [0, 0, 0], [4, 4, 4], nock);
      const slider = group(bow.root, [0, 6, -33]);
      bow.cable('#F9C99E', 1.26, nock, slider, 106);
      for (const at of [33, 49, 65, 81]) {
        turn(arm, at, 4, [0, s * -2, 0], 'power3.out');
        move(slider, at, 4, [0, 6, 32], 'power3.out');
        turn(arm, at + 4, 11, [0, s * 17, 0]);
        move(slider, at + 4, 11, [0, 6, -33]);
      }
    }
    move(bow.mount, 1, 31, [-21, -6, -9], 'power3.out');
    turn(bow.mount, 2, 29, [8, 24, -23]);
    turn(bow.mount, 32, 54, [-12, 33, 48]);
    for (let j = 0; j < 4; j++) {
      const at = 33 + 16 * j;
      const arrow = group(bow.root, [0, 9, -4]);
      bow.rod('#BA945B', [0, 0, -31], [0, 0, 31], 1.4, 1.4, arrow);
      bow.rod('*#ADB0AC', [0, 0, 30], [0, 0, 46], 5, 0, arrow);
      move(magazine, at, 7, [0, 23 - j * 5, -16]);
      arrow.scale.setScalar(0.001);
      size(arrow, at - 9, 7, 1);
      size(arrow, at + 15, 4, 0.001);
      move(arrow, at, 19, [0, 9, 386], 'power1.in');
      trail(arrow, at + 2, at + 15, '#EE6246', 5);
      move(bow.root, at, 4, [0, 0, -15], 'power2.out');
      move(bow.root, at + 4, 9, [0, 0, 0]);
      spark(arrow, at + 3, [0, 0, 28], '#F97556', 0.53);
    }
    move(bow.mount, 86, 56, [154, -94, -89], 'power2.in');
    turn(bow.mount, 87, 52, [46, -26, -154]);
  },
    foley(27, 'string', -5, 0.37, 0.16, -0.31), foley(46, 'string', -3, 0.33, 0.12, -0.2),
    foley(63, 'string', -4, 0.35, 0.09, 0.24), foley(80, 'string', 1, 0.37, 0.06, 0.39),
    sound(28, 'mythic_snap', 0.74, 0.22), sound(47, 'vfx_slash', 1.48, 0.22),
    sound(63, 'mythic_snap', 0.91, 0.19), sound(80, 'vfx_slash', 1.33, 0.23),
    vapor(9, 79, '#817266', 61, [-141, -46], [29, -61], [176, -16]),
    ...discharge(51, 24, '#EC281D', 1.15, [[169, 169], [88, 104], [122, 114], [81, 31], [99, 14], [75, -93]], [1, [52, 48], [16, 36]], [3, [47, 33], [63, -1]])),

  'kazuya-mishima': act(83, view(0, 22, -4, 32, -8, 0, -24), ({ model, group, move, turn, spark, trail, floor }) => {
    // An uppercut through the lip of the ravine. Two rock faces peel off independently.
    const crag = model(0, 144, [0, floor + 51, -42], [5, 14, -9], 18, 33);
    for (const s of [-1, 1]) {
      const wall = group(crag.root, [s * 15, 0, 0]);
      crag.contact([s * 21, -48, 0], 79, 94, 0.83, wall);
      for (let j = 0; j < 6; j++) {
        const d = 21 - j * 1.8;
        const x = s * (5 + j * 22);
        const h = 79 + Math.cos(j * 2.4) * 37 + s * 10;
        const stone = group(wall, [x, h * 0.5 - 58, -4 * j], [3, s * j * 11, -s * (5 + j * 2)]);
        const block = crag.part(new THREE.DodecahedronGeometry(1), j % 2 ? '#4E3644' : '#30222B', [0, -6, 0], stone);
        block.scale.set(d * 2.4, h * 0.76, 36);
        crag.gem('#7D4942', [s * d, h * 0.24, 11], [d * 1.3, h * 0.49, 18], stone).rotation.z = 0.32;
        crag.gem('#311B2B', [0, -h * 0.2, 19], [d * 1.91, h * 0.47, 22], stone);
        if (j % 2 === 0) crag.tube('+#E23911', 1.53, [[-7, h * 0.47, 19], [8, 8, 33], [-1, -6, 43], [12, -h * 0.41, 28]], stone);
      }
      move(wall, 44, 37, [s * 93, -23, -8], 'power3.out');
      turn(wall, 45, 72, [19, s * 18, -s * 59], 'power1.in');
      move(wall, 81, 53, [s * 156, -172, -70], 'power1.in');
    }
    const fist = model(19, 111, [-54, floor + 3, 37], [17, 41, -32], 20, 19);
    fist.rod('#861C28', [0, -52, 0], [0, -13, 0], 24, 19);
    fist.rod('*#373140', [0, -43, 0], [0, -34, 0], 25, 24);
    fist.ball('#A02126', [0, 0, 0], [33, 29, 26]);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 15;
      fist.ball('#BD2328', [x, 17 - i, -3], [10, 15, 22]);
      fist.ball('*#DED0BE', [x, 11 - i, 19 - Math.abs(x) * 0.14], [5, 5, 5]);
    }
    fist.ball('#891720', [-25, 0, -13], [14, 22, 16]).rotation.z = 0.67;
    move(fist.mount, 25, 25, [-6, -3, 34], 'power3.in');
    move(fist.mount, 50, 20, [23, 45, 21], 'power3.out');
    turn(fist.mount, 38, 31, [-14, -42, -17]);
    move(fist.mount, 74, 32, [121, 177, -68], 'power2.in');
    spark(fist.root, 55, [-6, 10, 18], '#AE77FF', 0.88);
    trail(fist.root, 31, 91, '#AE59F4', 36);
  },
    foley(31, 'gust', 6, 0.2), foley(43, 'knock', -9, 0.34), foley(46, 'rubble', 1, 0.33, -0.29, 0.37),
    vapor(8, 45, '#62495C', 84, [-151, -52], [-23, 0], [124, -38]),
    ...discharge(28, 18, '#C060FF', 1.2, [[-69, 149], [-27, 73], [-48, 38], [-24, 48], [-9, -6, 47]], [1, [-73, 71], [-97, 37]], [3, [11, 51], [37, 13]]),
    sound(44, 'mythic_punch', 0.77, 0.4), fan(46, 'stone', [-4, -29, -14], 86, 187, 131, '#6F4A64', 17), shock(48, 0.74, '#8428CA')),

  'raiden-mk': act(97, view(0, -17, -19, 22, -2, 0, 27), ({ model, group, move, turn, size, spark, floor }) => {
    // The thunder staff grounds the charge of a rotating crown of tomoe drums.
    const altar = model(0, 165, [0, 10, -59], [-17, 47, -38], 36, 44);
    altar.ring('*#AA9154', [0, 0, 0], 91, 2.7);
    for (let j = 0; j < 6; j++) {
      const t = j * Math.PI / 3;
      const drum = group(altar.root, [Math.cos(t) * 91, Math.sin(t) * 91, 0], [0, -50, 0]);
      altar.rod('#103068', [0, 0, -16], [0, 0, 8], 22, 23, drum);
      altar.rod('#DED9C4', [0, 0, 8], [0, 0, 10], 21, 21, drum);
      for (const z of [-14, 10]) altar.ring('*#DAA458', [0, 0, z], 22, 3, drum);
      for (let i = 0; i < 3; i++) {
        const comma = group(drum, [0, 0, 11], [0, 0, i * 120]);
        altar.ball('#1C294A', [0, 9, 0], [5, 5, 1], comma);
        altar.cut('#1C294A', [-6, 8, 0], [[0, 4], [-7, 2], [-12, -6], [-3, -3]], 1, comma);
      }
      turn(drum, 12 + j * 4, 17, [0, 0, 120], 'back.out(1.37)');
      const hit = 43 + j * 4;
      size(drum, hit, 3, [1.23, 1.23, 0.67]);
      size(drum, hit + 3, 17, 1, 'elastic.out(1,0.42)');
      spark(drum, hit, [0, 0, 12], '#53DFFF', 0.55);
    }
    turn(altar.mount, 7, 78, [0, 0, 121]);
    size(altar.root, 81, 46, 1.68);
    move(altar.mount, 80, 68, [-15, 54, -190]);
    const staff = model(17, 121, [-37, 146, 8], [6, 0, 42], 13, 19);
    staff.contact([0, -99, 0], 19, 17, 0.96);
    staff.rod('*#B68A42', [0, -99, 0], [0, 39, 0], 4.7);
    for (let i = 0; i < 4; i++) staff.rod('#1D325A', [0, -79 + i * 24, 0], [0, -59 + i * 24, 0], 5.2);
    staff.rod('*#E9B35E', [0, 21, 0], [0, 33, 0], 5, 14);
    staff.ring('*#E8C882', [0, 55, 0], 23, 4);
    staff.ring('+#7BEAFF', [0, 55, 0], 18, 1.6);
    staff.ball('+#1B85E9', [0, 55, 0], [12, 12, 12]);
    move(staff.mount, 18, 46, [0, floor + 99, 0], 'power2.in');
    turn(staff.mount, 17, 47, [0, 360, 0], 'power2.out');
    spark(staff.root, 64, [0, 55, 9], '#C5F4FF', 1.2);
    move(staff.mount, 82, 28, [-146, 124, -38], 'power2.in');
    turn(staff.mount, 82, 33, [13, 460, 162]);
  },
    foley(18, 'drum', -2, 0.33, -0.31), foley(33, 'drum', 2, 0.26, 0.34), foley(49, 'drum', 5, 0.34, -0.21),
    foley(61, 'hammer', -3, 0.31),
    sound(15, 'mythic_charge', 1.09, 0.17), sound(60, 'mythic_thunder', 0.83, 0.34), shock(64, 1, 'ice'),
    ...discharge(47, 17, '#339CFF', 1.5, [[-146, 138], [-63, 81], [-74, 65], [-28, 72], [0, 51, 11]], [2, [-83, 39], [-101, 28]]),
    ...discharge(56, 9, '#4DBEFF', 0.8, [[87, -29], [109, -16], [62, 8], [61, 31], [0, 51, 11]], [2, [71, 33], [57, 48]])),

  raiden: act(88, view(0, 29, -7, 26, 4, -15, 0), ({ model, group, move, turn, spark, trail }) => {
    // Cut through a walking machine at the knees. Piston rods slide out as the upper half lifts off.
    const chassis = model(0, 151, [-21, 47, -116], [17, 23, -11], 22, 33);
    chassis.box('*#444E55', [0, 0, 0], [101, 28, 48]);
    chassis.cut('*#8398A2', [0, 14, 25], [[-52, 16], [37, 12], [57, -6], [3, -29], [-43, -12]], 26);
    chassis.box('#060D15', [0, 13, 40], [57, 7, 5]);
    const eye = chassis.ball('+#EF182C', [-23, 13, 42], [6, 6, 5]);
    move(eye, 13, 25, [22, 13, 42]);
    for (const s of [-1, 1]) {
      const thigh = group(chassis.root, [s * 51, 0, 0]);
      chassis.rod('*#475455', [0, 0, 0], [s * 19, -62, 17], 22, 15, thigh);
      chassis.rod('*#CECABF', [s * 13, -9, 19], [s * 19, -79, 24], 4, 4, thigh);
      chassis.rod('*#707A7F', [-13, 0, 0], [13, 0, 0], 23, 23, thigh);
      chassis.box('+#FC3C28', [s * 21, -64, 18], [23, 3, 24], thigh);
      const shin = model(0, 149, [s * 59, -21, -87], [0, 10, s * 31], 18, 29);
      shin.rod('*#626C71', [0, -6, 0], [s * 21, -68, -11], 16, 9);
      shin.ball('*#252931', [0, 0, 0], [19, 19, 18]);
      shin.ring('*#ADA88B', [0, 0, 13], 13, 3);
      shin.box('*#343C41', [s * 21, -76, 2], [34, 20, 57]);
      move(shin.mount, 1, 34, [s * 70, -21, -12], 'power3.out');
      turn(shin.mount, 0, 34, [0, 0, 0]);
      move(shin.mount, 58, 65, [s * 136, -82, -44], 'power2.in');
      turn(shin.mount, 54, 68, [-21, s * 47, s * -91]);
      spark(shin.root, 53 - s * 4, [0, 9, 17], '#F64139', 0.86);
    }
    move(chassis.mount, 1, 34, [0, 41, -29], 'power3.out');
    turn(chassis.mount, 0, 34, [0, 0, 0]);
    move(chassis.mount, 58, 38, [23, 169, -148], 'power2.in');
    turn(chassis.mount, 57, 54, [46, -23, 131]);
    const edge = model(19, 88, [143, -13, 69], [5, 17, 51], 15, 11);
    edge.rod('#22242A', [0, -74, 0], [0, -31, 0], 5);
    edge.box('*#505860', [0, -32, 0], [23, 6, 11]);
    edge.cut('*#B6D1DA', [0, 29, 0], [[-6, -61], [-4, 32], [7, 61], [5, -61]], 3);
    edge.box('+#ACFFFF', [6, 25, 0], [1.5, 110, 3]);
    move(edge.mount, 35, 38, [-167, -6, 27], 'power3.inOut');
    turn(edge.mount, 35, 42, [27, -16, -106], 'power3.inOut');
    trail(group(edge.root, [6, 71, 0]), 39, 72, '#CDEAFF', 15);
  },
    foley(14, 'servo', -4, 0.34, 0.24), foley(46, 'steel', 3, 0.37, -0.4, 0.31), foley(66, 'hammer', -7, 0.32, 0.29),
    sound(14, 'mythic_drill', 0.71, 0.18), sound(46, 'vfx_slash', 0.97, 0.43),
    wire(14, 19, '#E4212E', 4, [-152, -22, 41], [164, -17, 41]),
    blade(47, 13, '#B3F5FF', 16, [182, -23, 13], [14, -17, 19], [-179, -12, 6]),
    scatter(54, 'spark', [62, -17, 4], 23, 'gold', 27, 33), scatter(58, 'spark', [-63, -12, 0], 147, '#FF543E', 21, 57)),

  'shadow-the-hedgehog': act(76, view(0, -27, -7, 37, 6, 8, -15), ({ model, group, move, turn, trail, spark }) => {
    // Drop both inhibitor rings. The second air shoe ignites a beat later and passes the first.
    for (const s of [-1, 1]) {
      const dt = s === 1 ? 7 : 0;
      const shoe = model(dt, 93 + dt, [-92 * s, 91, -101], [-7, -53 * s, 31 * s], 17, 15);
      shoe.ball('#221D29', [1, 0, 0], [24, 21, 33]);
      shoe.ball('#D6CED1', [0, -3, 21], [25, 16, 29]);
      shoe.ball('#C11020', [0, 5, 21], [10, 14, 30]);
      shoe.box('#121225', [0, -13, 6], [48, 9, 75]);
      shoe.ball('#BC0A23', [0, -16, 7], [29, 6, 48]);
      shoe.ball('*#584F58', [0, -21, 7], [27, 4, 45]);
      for (const u of [-1, 1]) {
        shoe.tube('#991620', 3, [[23 * u, -13, -19], [23 * u, 5, -8], [12 * u, 13, 17]]);
        shoe.ball('*#D89B32', [24 * u, -4, -14], [3, 6, 6]);
      }
      shoe.rod('#211F2A', [0, 4, -11], [0, 39, -11], 20, 15);
      shoe.rod('#BFBBC4', [0, 21, -11], [0, 37, -11], 28, 29);
      const limiter = group(shoe.root, [0, 27, -11], [90, 0, 0]);
      shoe.ring('*#FFBD17', [0, 0, 0], 31, 6, limiter);
      for (const z of [-18, 27]) {
        shoe.rod('*#B8B8BE', [0, -18, z], [0, -24, z], 16, 12);
        shoe.rod('+#F9A300', [0, -24, z], [0, -26, z], 9);
        const port = group(shoe.root, [0, -25, z]);
        spark(port, 47 + dt, [0, -3, 0], '#FFA916', 0.88);
        trail(port, 44 + dt, 75 + dt, z < 0 ? '#FD230D' : '#FFC641', 17);
      }
      move(shoe.mount, dt, 29, [s * 39, -34, s * 21], 'power2.out');
      turn(shoe.mount, dt, 32, [7, s * 42, -7 * s]);
      move(limiter, 31 + dt, 24, [0, 97, 0], 'power3.out');
      move(limiter, 55 + dt, 28, [s * 192, 88, -119], 'power2.in');
      turn(limiter, 32 + dt, 48, [0, s * 267, 0]);
      turn(shoe.mount, 43 + dt, 27, [-11, -78, 42], 'power2.in');
      move(shoe.mount, 43 + dt, 31, [-232, 15 - s * 27, 24], 'power2.in');
    }
  },
    foley(24, 'steel', 5, 0.28, -0.25), foley(29, 'steel', 8, 0.25, 0.27), foley(41, 'engine', 12, 0.17, -0.37, 0.42),
    foley(52, 'fire', 8, 0.17, 0.28, -0.33),
    sound(28, 'mythic_coin', 1.52, 0.2), sound(45, 'vfx_flame', 1.56, 0.23),
    scatter(49, 'spark', [-31, -59, -8], -28, '#F7A732', 16, 23), scatter(54, 'spark', [51, -72, 0], -11, '#F2262D', 15, 17),
    ...discharge(48, 15, '#E60026', 0.98, [[173, -2, 0], [87, -13, 0], [116, -41, 2], [-26, -48, 2], [-104, -25, 0]], [1, [68, 13], [38, 6]], [3, [-68, -73], [-117, -65]])),

  'zeus-gow': act(102, view(0, 16, -12, 29, -1, 0, 22), ({ model, group, move, turn, spark, floor }) => {
    // Olympus assembles from fluted drums, then the thunderbolt splits its pediment.
    const temple = model(0, 186, [0, floor, -79], [0, -42, 0], 18, 33);
    for (const x of [-64, 0, 64]) temple.contact([x, 0, 0], 109, 88, 0.83);
    temple.box('#A39372', [0, 3, 0], [231, 7, 90]);
    temple.box('#DDD4B7', [0, 10, 0], [213, 7, 77]);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const col = group(temple.root, [s * (23 + j * 35), 13, 0]);
        temple.box('*#C3994D', [0, 5, 0], [28, 10, 28], col);
        temple.rod('#CEBC94', [0, 6, 0], [0, 103, 0], 12, 9, col);
        for (let k = -2; k <= 2; k++) {
          const t = k * 0.68;
          temple.rod('#E5D7AF', [12 * Math.sin(t), 6, 12 * Math.cos(t)], [9 * Math.sin(t), 104, 9 * Math.cos(t)], 1.38, 1.1, col);
        }
        temple.rod('#F0D8A7', [0, 103, 0], [0, 112, 0], 9, 15, col);
        temple.box('*#DAA344', [0, 114, 0], [31, 6, 31], col);
        col.position.y = -107;
        move(col, 4 + 4 * (2 - j), 27, [s * (23 + j * 35), 13, 0], 'power2.out');
        turn(col, 81 + j * 4, 51, [-9, 0, -s * (75 - j * 13)], 'power2.in');
        move(col, 89 + j * 4, 53, [s * (68 + j * 32), -38, -41], 'power2.in');
      }
      const roof = group(temple.root, [s * 59, 238, -6]);
      temple.box('#D5BC8A', [0, 0, 0], [118, 18, 61], roof);
      temple.cut('#A27F43', [0, 26, 0], [[-s * 59, -17], [-s * 59, 17], [s * 59, -17]], 42, roof);
      temple.rod('*#F3CC69', [-s * 59, 45, 28], [s * 59, 10, 28], 3, 3, roof);
      for (let i = 0; i < 6; i++) temple.box('#F1DEB4', [i * 19 - 48, 0, 32], [7, 12, 3], roof);
      move(roof, 21, 27, [s * 59, 139, 0], 'bounce.out');
      move(roof, 73, 52, [s * 163, 235, 8], 'power2.out');
      turn(roof, 73, 65, [37, s * 39, -s * 126]);
    }
    turn(temple.mount, 0, 57, [0, 0, 0]);
    move(temple.mount, 0, 53, [0, floor, -12]);
    spark(temple.root, 72, [0, 174, 19], '#FAE492', 1.2);
  },
    foley(14, 'rubble', -5, 0.21), foley(37, 'land', -4, 0.25), foley(66, 'spark', -9, 0.28),
    foley(75, 'rubble', 4, 0.23, 0.24, -0.38),
    sound(8, 'mythic_rumble', 0.77, 0.19), sound(69, 'mythic_thunder', 0.93, 0.39),
    ...discharge(52, 20, '#FFE281', 1.65, [[-63, 193], [-31, 133], [-48, 130], [-9, 99], [-22, 89], [0, 72, 19]], [1, [4, 143], [21, 122]], [3, [-67, 87], [-99, 65]]),
    fan(73, 'stone', [0, 54, 7], 90, 219, 138, '#D2C49B', 19), pulse(77, [0, 55], 137, 'gold'), scatter(82, 'smoke', [0, 7], -87, '#AFA183', 16, 79)),

  'black-adam': act(96, view(0, -21, -11, 34, 3, 0, 0), ({ model, group, move, turn, spark, trail }) => {
    // A lapis and gold scarab releases the solar disc. The chains pull against the wings.
    const charm = model(0, 161, [0, -31, -71], [12, 132, 0], 24, 35);
    charm.ball('*#D6A143', [0, 0, 0], [32, 46, 14]);
    charm.ball('#0E2636', [0, 0, 4], [29, 42, 17]);
    charm.ball('*#296276', [0, 27, 8], [23, 18, 11]);
    charm.rod('*#F0BA59', [0, -39, 13], [0, 17, 18], 2.4);
    charm.cut('+#FBC02D', [0, 0, 22], [[4, 25], [-13, -2], [0, -2], [-5, -25], [13, 5], [2, 5]], 1.8);
    const sun = group(charm.root, [0, 58, 1]);
    charm.ball('#DD5019', [0, 0, 0], [19, 19, 7], sun);
    charm.ring('*#F4C14A', [0, 0, 0], 21, 3, sun);
    move(sun, 62, 52, [0, 167, -83], 'power2.in');
    trail(sun, 67, 117, '#FFAE2B', 26);
    for (const s of [-1, 1]) {
      const pinion = group(charm.root, [s * 24, 13, -3], [0, s * 63, s * -71]);
      charm.cut('*#DAA746', [s * 51, 10, 0], [[0, 15], [s * 50, 23], [s * 102, 52], [s * 91, 24], [0, -13]], 6, pinion);
      for (let j = 0; j < 9; j++) {
        const a = group(pinion, [s * (8 + 10 * j), -11 + j * 2.8 + j * j * 0.19, 1], [0, 0, s * (11 + j * 3)]);
        charm.ball('*#EDBE64', [0, -5, 0], [7.6, 27, 5], a);
        charm.ball(j % 3 === 1 ? '#152D5B' : '#008CA6', [0, -5, 2], [5.9, 23, 4.7], a);
      }
      turn(pinion, 27, 38, [0, -s * 5, s * 8], 'back.out(1.25)');
      const chain = group(charm.root, [s * 24, -23, 12], [0, 0, s * -37]);
      for (let i = 0; i < 10; i++) {
        const link = charm.ring('*#876240', [s * i * 12, 0, 0], 6, 2.8, chain);
        link.scale.x = 1.56;
        link.rotation.x = i % 2 ? 1.05 : -0.46;
      }
      spark(chain, 63, [0, 0, 0], '#FBC02D', 0.78);
      move(chain, 63, 53, [s * 152, -164, 36], 'power2.in');
      turn(chain, 63, 57, [69, s * 47, s * 73]);
    }
    move(charm.mount, 0, 41, [0, -5, 4], 'power2.out');
    turn(charm.mount, 0, 41, [0, -9, 0], 'power2.out');
    move(charm.mount, 82, 62, [0, 112, -174]);
  },
    foley(16, 'chain', 1, 0.24, -0.29), foley(31, 'chain', -3, 0.27, 0.27), foley(44, 'wing', -6, 0.25),
    foley(61, 'steel', 6, 0.25),
    sound(19, 'mythic_coin', 0.67, 0.17), sound(60, 'mythic_glass', 0.73, 0.27),
    ...discharge(44, 19, '#FFBB2F', 1.09, [[0, 62, 22], [-19, 42, 27], [0, 9, 33], [-26, -32, 11]], [2, [13, -3, 35], [26, -32, 11]]),
    scatter(63, 'spark', [25, -28, 23], 7, 'gold', 13, 56), scatter(63, 'spark', [-25, -28, 23], 167, 'gold', 13, 56),
    pulse(70, [0, 53, 14], 108, '#FFBB2D')),

  'darth-sidious': act(107, view(0, -22, -30, 32, -4, 13, -14), ({ model, group, move, turn, spark, trail }) => {
    // Concentric tiers of Senate pods break ranks, spin up and fly past the lens.
    const dais = model(0, 175, [0, -121, -116], [0, -73, 0], 27, 34);
    dais.rod('*#363643', [0, -58, 0], [0, 26, 0], 38, 21);
    dais.rod('*#6A6A74', [0, 24, 0], [0, 52, 0], 21, 67);
    dais.rod('#511129', [0, 52, 0], [0, 68, 0], 67, 62);
    dais.rod('*#BEB9BB', [0, 67, 0], [0, 71, 0], 65, 65);
    for (let j = 0; j < 17; j++) {
      const a = 2 * Math.PI * j / 17;
      dais.ball('+#5487D0', [62 * Math.cos(a), 51, 62 * Math.sin(a)], [3, 1, 3]);
    }
    const podium = group(dais.root, [0, 71, 0]);
    dais.rod('#271629', [0, 0, 0], [0, 29, 6], 12, 22, podium);
    dais.box('*#806476', [0, 30, 6], [48, 6, 23], podium);
    dais.ring('*#BA9769', [0, 19, 24], 8, 1.6, podium);
    for (const s of [-1, 1]) dais.rod('*#858592', [s * 15, 32, 3], [s * 7, 42, -4], 1, 1, podium);
    move(dais.mount, 2, 46, [0, -64, 0], 'power3.out');
    turn(dais.mount, 0, 71, [0, 8, 0]);
    move(dais.mount, 81, 51, [0, -209, -32], 'power2.in');
    for (const s of [-1, 1]) for (let j = 0; j < 4; j++) {
      const pod = model(3 + 5 * j, 127 + j * 8, [s * 147, j * 48 - 107, -137], [26, -s * 19, 0], 21, 17);
      pod.rod('*#41445A', [0, -13, 0], [0, 4, 0], 16, 44);
      pod.rod('#4F1831', [0, 5, 0], [0, 10, 0], 39, 34);
      pod.ring('*#9C9CAE', [0, 6, 0], 41, 3).rotation.x = 1.57;
      pod.box('+#68A7FC', [0, -2, 33], [21, 2, 4]);
      move(pod.mount, 12 + j * 5, 32, [s * (101 + j * 6), j * 48 - 59, -81 + j * 19]);
      const at = 58 + j * 11 + 4 * s;
      spark(pod.root, at, [0, 0, 31], '#A593FF', 0.72);
      turn(pod.mount, at, 40, [-47, s * 239, s * 75], 'power2.in');
      move(pod.mount, at, 41, [s * (j % 2 ? -201 : 199), 65 - j * 36, 233], 'power2.in');
      trail(pod.root, at + 7, at + 39, '#595BEA', 11);
    }
  },
    foley(13, 'servo', -5, 0.24, -0.31), foley(32, 'servo', -2, 0.26, 0.36), foley(51, 'spark', -8, 0.24),
    foley(76, 'gust', 6, 0.3, 0.41, -0.44),
    sound(5, 'mythic_void', 1.37, 0.26), sound(59, 'mythic_thunder', 1.13, 0.22), sound(79, 'vfx_slash', 0.76, 0.18),
    ...discharge(41, 13, '#6857FF', 1.22, [[0, 41, 0], [-39, 26], [-46, -13], [-82, -3], [-101, -59]], [1, [-73, 31], [-109, 17]], [2, [-83, -51]]),
    ...discharge(51, 22, '#A881FF', 1.18, [[0, 41, 0], [34, 38], [49, 66], [87, 67], [107, -11]], [2, [63, 81], [119, 85]], [3, [107, 38], [114, 39]])),

  'reverse-flash': act(87, view(0, -18, -8, 41, -6, -8, 14), ({ model, group, move, turn, spark, trail, size }) => {
    // The hourglass repairs itself from the outside in. Sand climbs back through the neck.
    const clock = model(0, 130, [31, -8, -39], [6, 73, 68], 12, 21);
    for (const s of [-1, 1]) {
      const cup = group(clock.root, [-s * 57, s * 82, 0], [91, 73, s * 61]);
      clock.rod('*#B95A1A', [0, s * 63, 0], [0, s * 72, 0], 46, 49, cup);
      clock.rod('*#E6AB39', [0, s * 56, 0], [0, s * 63, 0], 41, 47, cup);
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        const x = Math.cos(a), z = Math.sin(a);
        clock.tube('#E1C5AF', 0.9, [[36 * x, s * 55, 36 * z], [33 * x, s * 37, 33 * z], [6 * x, s * 6, 6 * z], [5 * x, 0, 5 * z]], cup);
        if (j % 2) clock.rod('*#BD8337', [43 * x, s * 60, 43 * z], [43 * x, 0, 43 * z], 2.4, 2.4, cup);
      }
      move(cup, 0, 27, [0, 0, 0], 'power2.out');
      turn(cup, 0, 27, [0, 0, 0], 'power2.out');
      const sand = group(cup, [0, s * 55, 0]);
      clock.rod('#FEC628', [0, 0, 0], [0, -s * 45, 0], 33, 5, sand);
      if (s > 0) sand.scale.y = 0.02;
      size(sand, 27, 44, [1, s > 0 ? 1 : 0.02, 1], 'sine.inOut');
      spark(cup, s < 0 ? 27 : 69, [0, s * 54, 32], '#FFA52E', 0.66);
    }
    for (let j = 0; j < 17; j++) {
      const grain = clock.gem('+#FF8F06', [Math.sin(j) * 4, -53, j % 3], [1.6, 4, 1.6]);
      move(grain, j * 2 + 23, 18, [Math.cos(j) * 3, 54, 0], 'power1.in');
    }
    clock.ring('*#D01826', [0, 0, 0], 7, 3).rotation.x = 1.57;
    move(clock.mount, 0, 29, [0, 1, 0]);
    turn(clock.mount, 0, 35, [0, 0, 0]);
    turn(clock.root, 15, 73, [0, -288, 0]);
    move(clock.mount, 68, 34, [-234, -4, -18], 'power3.in');
    trail(clock.root, 72, 104, '#F5160C', 22);
  },
    foley(12, 'ice', -4, 0.26, 0.27, -0.22), foley(43, 'glass', -6, 0.26), foley(58, 'fire', 5, 0.21, -0.19, 0.31),
    sound(1, 'mythic_timestop', 1.16, 0.24), sound(26, 'mythic_snap', 0.89, 0.36),
    pulse(28, [0, 0], 117, '#EE3729'), ...discharge(55, 16, '#E71916', 1.27, [[-69, -136], [-103, -58], [-91, -63], [-63, 32], [-97, 21], [-59, 142]], [3, [-34, 41], [-56, 87]]),
    wire(70, 18, 'gold', 13, [135, -24, 21], [-11, -23, 18], [23, -10, 14], [-223, -8])),

  shazam: act(102, view(0, 24, -9, 24, 3, -18, -8), ({ model, group, move, turn, spark, floor }) => {
    // A subway pulls in. The middle doors part on the light of the Rock of Eternity.
    const car = model(0, 182, [-293, 13, -145], [0, -34, 0], 19, 48);
    for (const s of [-1, 1]) {
      car.box('*#6A737A', [s * 109, 0, 0], [112, 137, 29]);
      car.box('#9D2029', [s * 109, -19, 17], [112, 11, 4]);
      car.box('#102339', [s * 109, 19, 16], [84, 54, 4]);
      car.box('#72A1AA', [s * 109, 19, 18], [77, 47, 3]);
      car.box('*#748794', [s * 109, 19, 22], [4, 52, 4]);
      for (let j = 0; j < 5; j++) car.box('*#ADC0C5', [s * 109, -33 - j * 6, 16], [112, 2, 4]);
      const door = group(car.root, [s * 27, 0, 19]);
      car.box('*#9C9FA2', [0, 0, 0], [52, 129, 8], door);
      car.box('#22252E', [-s * 25, 0, 6], [3, 129, 4], door);
      car.box('#102033', [0, 24, 5], [38, 51, 4], door);
      car.box('#6497A2', [0, 24, 7], [31, 44, 3], door);
      car.box('#A52A29', [0, -19, 6], [49, 11, 3], door);
      move(door, 53, 33, [s * 79, 0, -8], 'power3.inOut');
      const axle = group(car.root, [s * 98, -79, 0]);
      for (const x of [-23, 23]) car.contact([x, -15, 0], 28, 24, 0.92, axle);
      for (const x of [-23, 23]) car.rod('*#272631', [x, 0, -5], [x, 0, 8], 15, 15, axle);
      car.ball('+#FF5C18', [s * 54, 74, 15], [6, 6, 4]);
    }
    car.box('*#474450', [0, 69, 0], [332, 18, 38]);
    car.box('*#403C38', [0, -69, 0], [332, 9, 38]);
    car.box('#181A21', [0, 69, 21], [89, 18, 5]);
    car.print((c, w, h) => {
      c.font = 'bold ' + h * 0.8 + 'px monospace';
      c.fillStyle = '#FFC353';
      c.textAlign = 'center';
      c.fillText('ETERNITY', w / 2, h * 0.77, w);
    }, [0, 69, 24], 79, 14);
    move(car.mount, 0, 48, [0, floor + 95, 0], 'power2.out');
    turn(car.mount, 1, 44, [0, 0, 0]);
    spark(car.root, 54, [0, 69, 25], '#FFAA1D', 0.76);
    move(car.mount, 86, 54, [0, 12, -221], 'power2.in');
  },
    foley(3, 'thunder', -2, 0.23, -0.46, 0.13), foley(37, 'steel', -9, 0.24), foley(49, 'servo', -2, 0.28),
    foley(66, 'choir', 2, 0.21),
    sound(14, 'mythic_rumble', 1.26, 0.2), sound(48, 'mythic_coin', 1.38, 0.19), sound(64, 'mythic_portal', 1.41, 0.24),
    scatter(29, 'spark', [-93, -96], 169, '#FFD289', 19, 17),
    ...discharge(57, 17, '#FFBD24', 1.13, [[0, 54, 24], [-19, 8, 25], [19, 8, 25], [-12, -69, 24]], [3, [-39, -78, 20], [-81, -74]]),
    fan(74, 'ray', [0, -14, -29], 90, 350, 130, '#ECB737', 13), pulse(87, [0, 0, -23], 83, '#FFE0B1')),

  thor: act(95, view(0, -26, -16, 29, -5, -14, 25), ({ model, group, move, turn, spark, trail }) => {
    // Coloured facets of the Bifröst run up to the winged helm. The bridge falls away behind it.
    const helmet = model(8, 143, [-64, 130, -142], [15, 121, -17], 20, 32);
    helmet.part(new THREE.SphereGeometry(47, 26, 15, 0, Math.PI * 2, 0, 1.66), '*#ABC0D2', [0, -5, 0]);
    helmet.rod('*#546074', [0, -16, 0], [0, -5, 0], 48, 47);
    helmet.rod('*#F7D694', [0, -10, 0], [0, -7, 0], 48, 48);
    helmet.gem('*#EBE4D2', [0, 12, 38], [8, 41, 12]);
    for (const s of [-1, 1]) {
      helmet.cut('*#839AAD', [s * 35, -29, 19], [[0, 21], [s * 22, 21], [s * 18, -8], [-s * 7, -21], [0, 1]], 16);
      const wing = group(helmet.root, [s * 44, -3, 0], [0, -s * 68, s * -22]);
      helmet.rod('*#E1B35D', [s * -5, 0, 0], [s * 6, 0, 0], 13, 14, wing);
      for (let i = 0; i < 6; i++) {
        const plume = group(wing, [s * 2, i - 4, 0]);
        const l = 92 - i * 7;
        helmet.cut(i % 2 ? '*#A3BED1' : '*#E3EFF9', [s * 4, l / 2, 0],
          [[-s * 5, 0], [s * 11, 12], [s * 17, l], [0, l - 22]], 7, plume);
        turn(plume, 21 + i * 4, 23, [-17, 0, -s * (8 + 11 * i)], 'power3.out');
        spark(plume, 53 + i * 3, [s * 12, l, 1], '#B2ECFF', 0.38);
      }
      turn(wing, 19, 39, [0, 0, 0]);
    }
    move(helmet.mount, 9, 43, [0, 0, -9], 'power2.out');
    turn(helmet.mount, 12, 42, [0, -7, 1]);
    move(helmet.mount, 78, 42, [72, 152, -116], 'power2.in');
    turn(helmet.mount, 78, 49, [-13, -91, 24]);
    trail(helmet.root, 82, 115, '#599FEA', 24);
    const bridge = model(0, 141, [0, -65, -66], [0, 39, 0], 13, 31);
    const spectrum = ['#BA2437', '#D38120', '#F6D751', '#289B7D', '#347FC4', '#3646BA', '#993EB6'];
    spectrum.forEach((c, i) => {
      const rail = bridge.box(c, [(i - 3) * 13, -19, -317], [12, 6, 328]);
      move(rail, i * 3, 33, [(i - 3) * 13, 0, 0], 'power2.out');
      move(rail, 63 + i * 5, 39, [(i - 3) * 24, -77, 312], 'power1.in');
    });
    turn(bridge.mount, 1, 73, [0, -28, 0]);
  },
    foley(9, 'glass', -5, 0.21, -0.34), foley(25, 'glass', 2, 0.18, 0.14), foley(42, 'glass', 7, 0.21, 0.3),
    foley(55, 'wing', -4, 0.3),
    sound(14, 'mythic_portal', 1.34, 0.21), sound(47, 'mythic_wings', 0.88, 0.23),
    ...discharge(57, 21, '#64CAFF', 1, [[-138, 139], [-71, 103], [-114, 94], [-68, 61], [-50, 0, -7]], [3, [-122, 54], [-138, -7]]),
    fan(74, 'crystal', [0, -68, -23], 88, 183, 142, '#70CAFC', 12)),

  gohan: act(98, view(0, 26, -23, 38, 4, -4, -8), ({ model, group, move, turn, size, spark, trail }) => {
    // A gust tears through the schoolwork and lifts the four-star ball off the open book.
    const book = model(0, 144, [3, 31, -88], [-54, -19, -13], 18, 30);
    for (const s of [-1, 1]) {
      const half = group(book.root, [0, 0, 0], [0, s * -72, 0]);
      book.box('#421C61', [s * 47, 0, -7], [95, 119, 5], half);
      book.box('#ADA386', [s * 47, 0, 0], [90, 112, 11], half);
      for (let j = 0; j < 11; j++) {
        book.box('#645753', [s * 45, 43 - j * 8, 6], [j % 4 === 3 ? 41 : 69, 1, 1], half);
      }
      turn(half, 8, 28, [0, -s * 17, 0], 'power2.out');
      turn(half, 75, 43, [0, -s * 83, 0]);
    }
    book.rod('#652787', [0, -59, -6], [0, 59, -6], 6);
    move(book.mount, 0, 38, [0, -46, -3], 'power2.out');
    turn(book.mount, 0, 44, [-42, -4, -7]);
    move(book.mount, 77, 52, [-78, -148, -86], 'power1.in');
    for (let j = 0; j < 7; j++) {
      const leaf = group(book.root, [0, 0, 7], [0, -19, 0]);
      book.box('#BAA78D', [43, 0, 0], [85, 109, 0.75], leaf);
      for (let k = 0; k < 5; k++) book.box('#70634D', [45, 39 - k * 11, 0.7], [k === 4 ? 29 : 57, 1.2, 0.7], leaf);
      turn(leaf, 23 + j * 4, 23, [0, -161, 0]);
      if (j % 2 === 0) {
        move(leaf, 47 + j * 3, 61, [-123 + 48 * j, 207, 108], 'power2.in');
        turn(leaf, 47 + j * 3, 54, [-101 + j * 9, -262, 49 * j]);
      }
    }
    const ball = model(31, 125, [0, -17, -4], [-17, 137, 31], 23, 17);
    ball.ball('#E27805', [0, 0, 0], [34, 34, 34]);
    ball.ball('+#FFBE2A', [13, 17, 27], [7, 5, 2]);
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const star = ball.cut('#A30617', [s * 10, t * 10, 31], starShape(7.6, 3.6), 2);
      star.rotation.set(-0.3 * t, 0.3 * s, 0);
    }
    move(ball.mount, 33, 37, [0, 28, 19], 'power3.out');
    turn(ball.mount, 33, 34, [0, -2, 0], 'power2.out');
    size(ball.root, 71, 12, 0.79);
    spark(ball.root, 78, [13, 17, 28], '#F6DA45', 0.75);
    move(ball.mount, 82, 31, [107, 151, -81], 'power3.in');
    trail(ball.root, 83, 115, '#FFC948', 29);
  },
    foley(13, 'paper', -5, 0.3, -0.29), foley(26, 'paper', 4, 0.27, 0.31), foley(39, 'paper', 7, 0.24, -0.11, 0.34),
    foley(66, 'glass', -2, 0.26),
    sound(17, 'mythic_wings', 1.65, 0.2), sound(64, 'mythic_star', 1.11, 0.25),
    scatter(29, 'feather', [-23, -29, 13], 114, '#FFF5CB', 9, 41),
    ...discharge(67, 16, '#6FBCFF', 1.13, [[22, 49, 12], [67, 36], [53, 26], [72, -36], [98, -56], [80, -89]], [3, [116, -12], [132, -18]]),
    pulse(83, [0, 27, -7], 112, '#F1C722')),

  'sasuke-uchiha': act(91, view(0, 27, -16, 29, 6, 9, -6), ({ model, group, move, turn, spark, trail }) => {
    // The four hinged edges of a Fūma shuriken lock in succession, carrying Chidori from tip to tip.
    const wheel = model(0, 138, [42, -13, -95], [14, -61, -147], 19, 34);
    wheel.ring('*#252439', [0, 0, 0], 24, 9);
    wheel.ring('*#9C9AA5', [0, 0, 7], 21, 2);
    wheel.ring('+#DA1D32', [0, 0, 6], 18, 1.4);
    for (let j = 0; j < 4; j++) {
      const pin = group(wheel.root, [0, 0, j * 2 - 3], [0, 0, j * 5]);
      wheel.cut('*#42435B', [10, 58, 0], [[-11, 0], [8, 63], [31, 78], [13, 45], [29, 12], [15, 2]], 4, pin);
      wheel.cut('*#B8C2D3', [8, 58, 2.4], [[-10, 0], [9, 63], [27, 77], [13, 58], [-3, 0]], 1, pin);
      wheel.ball('*#999DBA', [3, 25, 4], [4, 4, 3], pin);
      turn(pin, 7 + j * 6, 21, [0, 0, j * 90], 'back.out(1.05)');
      spark(pin, 27 + j * 6, [29, 93, 1], '#8BDDFF', 0.6);
      trail(group(pin, [28, 94, 1]), 42, 84, j % 2 ? '#AD7BFF' : '#81D6FF', 10);
    }
    move(wheel.mount, 1, 39, [0, 0, 8]);
    turn(wheel.mount, 0, 49, [0, 5, 15]);
    turn(wheel.root, 43, 71, [0, 0, 739], 'power1.in');
    turn(wheel.mount, 70, 38, [64, -8, 61], 'power1.in');
    move(wheel.mount, 67, 45, [-198, -76, 142], 'power2.in');
  },
    foley(12, 'latch', 2, 0.28, -0.32), foley(22, 'latch', 4, 0.24, 0.11), foley(32, 'latch', 6, 0.22, 0.33),
    foley(42, 'latch', 8, 0.28, -0.15), foley(56, 'spark', -1, 0.3, 0.34, -0.22),
    sound(11, 'mythic_sword_draw', 1.05, 0.23), sound(45, 'mythic_charge', 1.4, 0.21), sound(78, 'vfx_slash', 0.81, 0.23),
    ...discharge(42, 19, '#79CFFF', 1.12, [[-89, 15, 12], [-43, 51, 10], [-61, 69, 7], [11, 64, 13], [11, 95, 14]], [1, [-16, 21, 16], [-34, 30, 18], [-52, 4, 7]]),
    orbit(47, 42, '#5E9BFF', 11, 103, 13, -33, 117, 567, 13), pulse(76, [0, 0, -22], 107, '#922FFF')),

  'minato-namikaze': act(88, view(0, -21, -19, 31, -4, 8, 8), ({ model, move, turn, spark, trail }) => {
    const mantle = model(0, 126, [46, 95, -79], [0, 51, 18], 18, 31);
    mantle.cloth((c, w, h) => {
      c.fillStyle = '#FAF1DA';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#C72021';
      c.beginPath();
      c.moveTo(0, h);
      for (let j = 0; j < 9; j++) {
        const d = w / 9, x = j * d;
        c.lineTo(x, h * 0.91);
        c.quadraticCurveTo(x + d * 0.52, h * 0.88, x + d * 0.24, h * (0.75 - j % 2 * 0.07));
        c.bezierCurveTo(x + d, h * 0.81, x + d * 0.55, h * 0.87, x + d, h * 0.91);
      }
      c.lineTo(w, h);
      c.fill();
      c.textAlign = 'center';
      c.font = 'bold ' + h * 0.113 + 'px serif';
      [...'四代目火影'].forEach((ch, i) => c.fillText(ch, w / 2, h * (0.17 + i * 0.127)));
    }, [0, 0, 0], 155, 143, -0.84, 0.47);
    mantle.rod('#F1E3C9', [0, -3, -6], [0, 21, -6], 26, 34);
    mantle.rod('#C2221E', [0, 20, -6], [0, 22, -6], 34, 34);
    move(mantle.mount, 3, 37, [5, 63, 3], 'power2.out');
    turn(mantle.mount, 3, 29, [4, -7, 0]);
    move(mantle.mount, 60, 19, [-205, 107, -103], 'power3.in');
    turn(mantle.mount, 60, 21, [27, -99, -13], 'power2.in');
    const knife = model(13, 116, [-133, 93, 66], [17, 26, -136], 11, 17);
    knife.ring('*#494549', [0, 25, 0], 9, 2.5);
    knife.rod('#EEE0BF', [0, -18, 0], [0, 17, 0], 5);
    for (let j = 0; j < 6; j++) knife.box('#181713', [0, j * 5 - 13, 5], [j % 2 ? 5 : 8, 2, 1]);
    knife.gem('*#484A51', [0, -36, 0], [10, 28, 5]);
    for (const s of [-1, 1]) knife.cut('*#6D7484', [s * 12, -30, 0], [[0, 0], [s * 18, -9], [s * 15, -29], [s * 11, -16], [0, -12]], 3);
    move(knife.mount, 14, 38, [84, 16, 43], 'power1.out');
    turn(knife.mount, 14, 45, [0, 0, 307]);
    spark(knife.root, 54, [0, 0, 6], '#FFE01C', 0.93);
    move(knife.mount, 59, 29, [-141, -57, 91], 'power3.in');
    trail(knife.root, 16, 48, '#FFEE66', 7);
    trail(knife.root, 62, 89, '#FFF876', 12);
  },
    foley(16, 'cloth', -3, 0.29, -0.34, 0.31), foley(39, 'steel', 6, 0.29, 0.12), foley(56, 'paper', 6, 0.18, 0.23),
    foley(75, 'gust', 8, 0.2, -0.41, 0.32),
    sound(13, 'mythic_wings', 1.26, 0.18), sound(53, 'mythic_snap', 1.53, 0.29), sound(73, 'vfx_slash', 1.45, 0.19),
    scatter(29, 'feather', [-41, -52], 162, '#D92512', 11, 49), pulse(54, [84, 16, 38], 83, 'gold'),
    ...discharge(62, 14, '#FFDE38', 1.05, [[83, 13, 38], [21, 26, 31], [52, 2, 31], [-47, 23, 26], [-114, 59, 2]], [3, [-102, 3], [-173, 21]])),

  'veldora-tempest': act(104, view(0, -19, -16, 25, -5, -12, 21), ({ model, group, move, turn, spark, trail, size }) => {
    // The seal opens along three different axes. The jaws snap shut on its last strand.
    const prison = model(0, 149, [0, -6, -33], [4, -26, 13], 14, 33);
    prison.ball('#30334E', [0, 0, 0], [62, 62, 62]);
    for (let j = -1; j <= 1; j++) {
      const seal = group(prison.root, [0, 0, 0], [57, 8, j * 60]);
      prison.ring('*#C49750', [0, 0, 0], 76, 5, seal);
      prison.ring('+#E7A124', [0, 0, 0], 82, 1.4, seal);
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3;
        prison.gem('#DEC368', [76 * Math.sin(a), 76 * Math.cos(a), 0], [6, 8, 8], seal);
      }
      turn(seal, 5, 65, [j * 83, 87, j * 151]);
      move(seal, 45 + j * 5, 48, [j * 168, 97 - j * j * 179, -167], 'power3.in');
    }
    move(prison.mount, 32, 49, [0, -36, -154]);
    const dragon = model(16, 280, [-52, -25, -58], [17, 74, -21], 28, 21);
    dragon.ball('*#282639', [0, 0, 0], [41, 39, 43]);
    dragon.ball('#333044', [0, -6, 43], [27, 16, 37]);
    const jaw = group(dragon.root, [0, -17, 11]);
    dragon.ball('*#786244', [0, -8, 31], [24, 8, 33], jaw);
    dragon.ball('#5E232B', [0, -2, 33], [18, 5, 26], jaw);
    for (const s of [-1, 1]) {
      dragon.rod('*#B18334', [s * 24, 24, -2], [s * 48, 69, -46], 13, 0);
      dragon.rod('*#D6A74C', [s * 15, 11, 51], [s * 27, 35, 38], 5, 0);
      dragon.ball('+#FFBD18', [s * 24, 9, 33], [11, 4, 5]).rotation.z = s * 0.39;
      dragon.rod('*#DAB260', [s * 15, 11, 40], [s * 48, 29, 11], 4, 10);
      dragon.ball('#18151C', [s * 12, 1, 74], [6, 3, 5]);
      for (let j = 0; j < 4; j++) {
        dragon.rod('#F0D8B1', [s * 17, -14, 39 + 10 * j], [s * 19, -29 - j, 39 + 10 * j], 4, 0);
        dragon.gem('*#655038', [s * 38, j * 11 - 25, -16], [6, 7, 42]).rotation.y = -s * 0.58;
      }
    }
    move(dragon.mount, 18, 39, [-8, 24, -7], 'power3.out');
    turn(dragon.mount, 20, 52, [-11, -16, 6]);
    turn(jaw, 47, 21, [41, 0, 0]);
    turn(jaw, 69, 8, [4, 0, 0], 'power2.in');
    spark(jaw, 74, [0, 8, 42], '#FFD145', 1.04);
    trail(jaw, 76, 126, '#E0AB28', 19);
    move(dragon.mount, 82, 72, [159, 92, -167], 'power2.in');
    turn(dragon.mount, 79, 62, [-41, 74, -36]);
    // The head that bit through the seal rears from behind the card.
    // Two short jaw movements end in a longer, thrown-back laugh.
    size(dragon.root, 111, 34, 0.001, 'sine.inOut');
    move(dragon.mount, 155, 32, [0, 77, -74]);
    turn(dragon.mount, 155, 32, [23, -8, 0]);
    move(dragon.mount, 187, 23, [0, 118, -51], 'power2.out');
    size(dragon.root, 187, 20, 0.681);
    turn(dragon.mount, 190, 25, [-5, -12, 0]);
    for (let j = 0; j < 3; j++) {
      const t = 221 + j * 12;
      turn(jaw, t, 5, [j === 2 ? 48 : 36, 0, 0]);
      turn(jaw, t + 5, j === 2 ? 14 : 6, [8, 0, 0]);
      turn(dragon.mount, t, 6, [j === 2 ? -28 : -17, j * 12 - 14, 3]);
      turn(dragon.mount, t + 6, 6, [-7, j * 12 - 8, 0]);
    }
    move(dragon.mount, 258, 22, [0, 74, -94]);
  },
    foley(22, 'chain', -9, 0.25, 0.28), foley(40, 'chain', -5, 0.29, -0.29), foley(52, 'roar', -5, 0.349),
    foley(74, 'knock', -4, 0.33),
    sound(9, 'mythic_void', 1.18, 0.24), sound(47, 'mythic_rumble', 0.92, 0.33), sound(74, 'mythic_snap', 0.61, 0.34),
    ...discharge(51, 22, '#F2B723', 1.12, [[178, 39, 21], [89, 39, 32], [69, 14, 42], [58, 24, 42], [-22, 6, 62]], [1, [103, 71], [139, 98]], [2, [114, -18], [63, -51]]),
    fan(76, 'crystal', [-21, 4, 51], -31, 126, 87, '#E7CA71', 11), scatter(82, 'smoke', [0, -22], -77, '#40324E', 17, 101)),

  'kishou-arima': act(85, view(0, 23, -18, 39, -3, 8, 4), ({ model, group, move, turn, spark, trail }) => {
    const books = model(0, 129, [-32, -122, -37], [0, -23, 0], 19, 29);
    for (let j = 0; j < 3; j++) {
      const book = group(books.root, [0, j * 19, 0], [0, j * 19, 0]);
      const color = j === 0 ? '#24405C' : j === 1 ? '#481F24' : '#282632';
      books.box('#DDCAB0', [0, 0, 0], [109, 13, 73], book);
      books.box(color, [0, 0, 37], [115, 18, 5], book);
      for (const s of [-1, 1]) {
        books.box(color, [0, s * 8, 0], [115, 3, 78], book);
        books.box('*#CFA352', [s * 43, 0, 40], [4, 16, 1], book);
      }
    }
    move(books.mount, 1, 25, [0, -84, 0], 'power3.out');
    move(books.mount, 64, 51, [103, -147, -99], 'power2.in');
    const glasses = model(5, 118, [-15, -29, 4], [-46, -3, -9], 18, 22);
    glasses.tube('*#787C8D', 2, [[-13, 6, 0], [0, 12, 2], [13, 6, 0]]);
    for (const s of [-1, 1]) {
      const lens = group(glasses.root, [s * 39, 0, 0], [0, 9 * s, 0]);
      glasses.tube('*#B3B7C7', 2.4, [[-29, 11, 0], [0, 15, 0], [29, 12, 0], [23, -12, 0], [0, -18, 0], [-23, -12, 0]], lens, true);
      const glass = glasses.ball('#78A2BF', [0, 0, 0], [29, 16, 1], lens);
      const pane = glass.material as THREE.Material;
      pane.opacity = 0.43;
      pane.depthWrite = false;
      const arm = group(lens, [s * 28, 8, 0], [0, s * 84, 0]);
      glasses.tube('*#515465', 2, [[0, 0, 0], [s * 1, 0, -57], [0, -12, -77]], arm);
      turn(arm, 21 + s * 6, 26, [0, 0, 0]);
      spark(lens, 51 + s * 5, [s * 13, 6, 4], '#AEDFFF', 0.78);
      trail(arm, 59, 87, '#708BFF', 4);
    }
    move(glasses.mount, 15, 34, [0, 13, 32], 'power3.out');
    turn(glasses.mount, 13, 42, [0, -11, 4]);
    move(glasses.mount, 61, 36, [87, 53, -46], 'power2.in');
    turn(glasses.mount, 61, 52, [46, 126, -21], 'power1.in');
  },
    foley(7, 'paper', 1, 0.28, -0.2), foley(20, 'paper', 6, 0.24, 0.22), foley(39, 'glass', -1, 0.24),
    foley(58, 'ice', -4, 0.23, -0.25, 0.34),
    sound(4, 'mythic_sword_draw', 0.77, 0.13), sound(50, 'mythic_glass', 1.34, 0.13),
    blade(39, 22, 'ice', 9, [-144, 7, 42], [2, 14, 43], [151, 23, 47]),
    ...discharge(53, 14, '#4D77FF', 0.83, [[62, 21, 39], [97, 54], [91, 63], [147, 74], [201, 111]], [1, [116, 35], [147, 39]])),

  yasha: act(86, view(0, 27, -8, 34, 2, 13, 14), ({ model, group, move, turn, spark, trail }) => {
    // A metal visor and silk muffler part at the bridge of the nose, leaving two aftertrails.
    const mask = model(0, 137, [-43, 42, -102], [16, -58, -16], 26, 34);
    const cloth = mask.cloth((c, w, h) => {
      c.fillStyle = '#303491';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#1D2064';
      c.fillRect(w * 0.6, 0, w * 0.24, h);
      c.fillStyle = '#B89A45';
      for (let j = 0; j < 3; j++) c.fillRect(0, h * (0.84 + j * 0.04), w, h * 0.014);
    }, [-19, -11, -16], 43, 162, 0.88);
    cloth.rotation.z = -1.65;
    for (const s of [-1, 1]) {
      const cheek = group(mask.root, [s * 86, 0, 0], [0, -s * 71, 0]);
      mask.cut('*#202C47', [s * 22, 0, 0], [[0, 43], [s * 39, 38], [s * 44, -7], [s * 28, -34], [0, -47]], 27, cheek);
      mask.cut('*#BC9148', [s * 19, -23, 16], [[0, 0], [s * 38, 21], [s * 24, -12], [0, -23]], 6, cheek);
      mask.gem('+#79DFFF', [s * 23, 9, 15], [20, 3, 5], cheek).rotation.z = s * 0.41;
      mask.tube('*#D6B05C', 3.4, [[0, 18, 19], [s * 39, 36, 16], [s * 64, 69, -11]], cheek);
      for (let i = 0; i < 3; i++) {
        const stripe = mask.box('#2B2238', [s * (8 + 7 * i), -31 + 6 * i, 20], [3, 19, 3], cheek);
        stripe.rotation.z = -s * 0.34;
      }
      move(cheek, 0, 33, [s * 1, 0, 0], 'power3.out');
      turn(cheek, 0, 36, [0, s * 8, 0]);
      spark(cheek, 43 + s * 3, [s * 24, 9, 18], '#43CFFF', 0.91);
      move(cheek, 61, 43, [s * 176, s * 41, -96], 'power2.in');
      turn(cheek, 62, 47, [s * 49, s * 93, -s * 61]);
      trail(cheek, 68, 109, '#1185FF', 18);
    }
    move(mask.mount, 1, 41, [19, 5, 0], 'power3.out');
    turn(mask.mount, 5, 40, [0, 4, 0]);
    move(cloth, 63, 39, [-221, 12, 31], 'power2.in');
    turn(cloth, 49, 37, [14, -24, -123]);
  },
    foley(11, 'cloth', 8, 0.27, 0.31, -0.22), foley(32, 'steel', 5, 0.35), foley(58, 'cloth', 4, 0.31, -0.21, 0.42),
    sound(33, 'mythic_snap', 1.21, 0.24), sound(62, 'mythic_wings', 1.27, 0.29),
    wire(41, 15, '#51A8FF', 6, [-161, 17, 26], [18, 12, 19], [178, 17, 26]),
    ...discharge(51, 15, '#3784FF', 1.26, [[31, 169], [3, 98], [31, 76], [19, 17, 27], [28, -53], [-2, -89]], [4, [41, -47], [65, -76]]),
    fan(73, 'quill', [7, 4, -2], 164, 282, 152, '#3757BF', 11)),

  'thor-gow': act(99, view(0, -16, -12, 23, 4, 0, 23), ({ model, group, move, turn, spark, trail }) => {
    // Leviathan and Mjölnir meet edge to face. The ice suspended between them breaks on the recoil.
    const axe = model(0, 143, [-185, -46, -21], [22, -9, -53], 17, 25);
    axe.tube('#623B26', 6, [[-19, -85, 0], [-4, -26, 0], [0, 39, 0], [-4, 81, 0]]);
    axe.cut('*#77808C', [18, 43, 0], [[-24, 19], [19, 23], [64, 47], [73, 21], [69, -16], [43, -47], [31, -14], [-21, -11]], 17);
    axe.tube('+#63BFE9', 2, [[58, 89, 8], [67, 63, 8], [62, 27, 8], [38, -2, 8]]);
    axe.tube('*#D4AF69', 1.6, [[-4, 61, 9], [24, 50, 9], [42, 63, 9], [55, 37, 9], [29, 42, 9]]);
    axe.ring('*#C5994E', [6, 48, 9], 12, 2);
    axe.ball('#1696BD', [6, 48, 11], [7, 7, 4]);
    const hammer = model(4, 162, [148, 105, -88], [6, -42, 27], 16, 25);
    hammer.rod('#402B26', [0, -64, 0], [0, 51, 0], 7);
    for (let j = 0; j < 8; j++) hammer.rod('*#B48945', [0, j * 9 - 63, 0], [0, j * 9 - 60, 0], 8);
    hammer.box('*#606570', [0, 39, 0], [81, 54, 53]);
    for (const s of [-1, 1]) {
      hammer.box('*#C1964C', [s * 31, 39, 0], [6, 59, 57]);
      hammer.box('*#B5B7B1', [s * 42, 39, 0], [7, 51, 47]);
      hammer.tube('*#DEB368', 2, [[0, 62, 27], [s * 23, 38, 27], [0, 17, 27], [-s * 11, 45, 28], [0, 48, 28]]);
    }
    hammer.gem('+#5DC0FF', [0, 39, 29], [5, 12, 3]);
    hammer.ring('*#C3924D', [0, -72, 0], 9, 3);
    move(axe.mount, 0, 33, [-132, -34, -9], 'power2.out');
    move(hammer.mount, 6, 29, [117, -27, -12], 'power2.out');
    turn(axe.mount, 1, 38, [0, 0, 22]);
    turn(hammer.mount, 5, 34, [0, 0, -27]);
    move(axe.mount, 34, 24, [-66, -28, 0], 'power2.in');
    move(hammer.mount, 35, 23, [46, -15, 0], 'power2.in');
    turn(axe.mount, 39, 19, [0, 0, 0], 'power2.in');
    turn(hammer.mount, 39, 19, [0, 0, 0], 'power2.in');
    trail(group(axe.root, [62, 55, 0]), 34, 62, '#79E2FF', 13);
    spark(hammer.root, 58, [-45, 38, 0], '#92EBFF', 1.08);
    move(axe.mount, 65, 45, [-164, 28, -119], 'power2.out');
    turn(axe.mount, 65, 63, [35, 85, 226]);
    move(hammer.mount, 65, 51, [162, 75, 38], 'power2.out');
    turn(hammer.mount, 65, 62, [-42, -36, -121]);
  },
    foley(26, 'ice', -4, 0.23, -0.19), foley(55, 'hammer', -8, 0.49), foley(60, 'ice', -9, 0.29, 0.13, -0.33),
    sound(9, 'mythic_sword_draw', 0.74, 0.19), sound(56, 'clash_hit', 0.83, 0.38), sound(67, 'mythic_glass', 1.25, 0.23),
    fan(58, 'crystal', [0, 19, -12], 91, 67, 111, 'ice', 9), scatter(67, 'shard', [2, 47, 21], 79, '#8ED3FF', 33, 161),
    ...discharge(59, 17, '#6FCBFF', 1.23, [[0, 21, 17], [-31, 90], [4, 91], [-21, 174]], [1, [-73, 93], [-116, 117]]), shock(68, 1.1, '#82BCE7')),

  'jin-kazama': act(89, view(0, -18, -12, 31, 5, 0, 7), ({ model, group, move, turn, spark, trail }) => {
    // One white and one black pinion pierce the double helix and cut the bloodline.
    const helix = model(0, 118, [0, -19, -51], [0, 71, -18], 21, 33);
    for (let j = 0; j < 11; j++) {
      const rung = group(helix.root, [0, j * 16 - 80, 0], [0, 37 * j, 0]);
      helix.rod('*#B6A198', [-32, 0, 0], [32, 0, 0], 1.8, 1.8, rung);
      for (const s of [-1, 1]) {
        const color = s > 0 ? '#70AFE2' : '#DC282A';
        helix.gem(color, [s * 31, 0, 0], [9, 8, 8], rung);
        if (j < 10) helix.rod(color, [s * 31, 0, 0], [s * 24.8, 16, -s * 18.66], 3.2, 3.2, rung);
      }
      const t = 57 + 3 * Math.abs(j - 5);
      move(rung, t, 26, [j % 2 ? 83 : -83, (j - 5) * 28, -109], 'power2.in');
      turn(rung, t, 27, [89, j * 37 + 139, j * 16]);
    }
    move(helix.mount, 0, 31, [0, 0, 0]);
    turn(helix.mount, 0, 83, [0, 447, 21], 'none');
    for (const s of [-1, 1]) {
      const quill = model(s > 0 ? 14 : 21, 136, [s * 167, 107, -71], [6, 51, -s * 9], 16, 23);
      quill.tube(s > 0 ? '#E1D2B5' : '#553041', 2, [[0, -83, 0], [2, -8, 0], [0, 33, 0], [8, 79, 0]]);
      for (let j = 0; j < 12; j++) for (const side of [-1, 1]) {
        const d = 7 + 14 * Math.sin(Math.PI * j / 12);
        const barb = quill.gem(s > 0 ? '#DED8C5' : '#25182E', [side * d * 0.47 + 2, -49 + 10 * j, 0], [8, 20, 3]);
        barb.rotation.z = -side * 0.29;
      }
      move(quill.mount, 20, 24, [s * 79, 43, 26], 'power3.out');
      move(quill.mount, 44, 14, [s * 11, 6, s * 9], 'power2.in');
      turn(quill.mount, 18, 38, [0, 0, -s * 44]);
      spark(quill.root, 58, [0, -4, 0], s > 0 ? '#56B8FF' : '#FB3535', 0.67);
      move(quill.mount, 63, 47, [-s * 159, -69, -71], 'power2.out');
      turn(quill.mount, 61, 58, [36, s * 64, s * 138]);
      trail(quill.root, 43, 86, s > 0 ? '#5FDCFF' : '#FD301F', 12);
    }
  },
    foley(12, 'heart', 3, 0.27), foley(41, 'wing', -1, 0.31, 0.29, -0.01), foley(50, 'wing', 2, 0.26, -0.34, 0.14),
    foley(58, 'ice', 6, 0.21),
    sound(8, 'mythic_charge', 0.97, 0.16), sound(56, 'mythic_snap', 0.86, 0.35), sound(67, 'mythic_wings', 1.23, 0.22),
    ...discharge(52, 13, '#F12F37', 1.21, [[-127, 147], [-57, 48], [-81, 52], [-39, 3], [0, 6, 23]], [1, [-29, 68], [0, 44]]),
    ...discharge(59, 12, '#5CBAFF', 1.15, [[0, 6, 23], [33, 37], [55, 17], [66, 52], [136, 85]], [2, [94, -4], [124, 32]]),
    scatter(66, 'feather', [-2, 1, 0], 87, '#321F2F', 26, 142)),

  tempesta: act(103, view(0, -29, -23, 21, -6, -7, -11), ({ model, group, move, turn, size, spark, trail }) => {
    // The eyewall lifts individual drops on widening orbits; then the diadem parts the storm.
    const storm = model(0, 174, [-31, -82, -41], [3, 0, -17], 20, 36);
    for (let i = 0; i < 13; i++) {
      const radius = 11 + i * 7.5;
      const wind = group(storm.root, [0, 11 * i, 0], [0, i * 61, i % 2 ? 6 : -4]);
      const run: [number, number, number][] = [];
      for (let j = 0; j <= 13; j++) {
        const a = i * 1.3 + j * 0.31;
        run.push([radius * Math.cos(a), j * 1.3, radius * Math.sin(a)]);
      }
      storm.tube(i % 3 ? '*#9EBCD1' : '+#62A2DA', 1.1 + (i % 3) * 0.42, run, wind);
      for (let j = 0; j < 3; j++) {
        const bead = storm.gem('#7CBCE1', run[2 + j * 5]!, [2, 5, 2], wind);
        bead.rotation.z = 0.59;
      }
      turn(wind, 0, 149, [0, i * 61 - 925 + i * 19, 7], 'none');
      size(wind, 67 + i * 2, 55, [1.71, 1.32, 1.71]);
      move(wind, 62 + i * 2, 61, [i * 3, 17 * i + 41, -54]);
    }
    turn(storm.mount, 1, 52, [2, 0, 8]);
    move(storm.mount, 0, 43, [0, -86, -7]);
    move(storm.mount, 74, 64, [39, -33, -174]);
    const crown = model(26, 142, [-18, -39, -37], [32, 112, 17], 29, 21);
    for (const s of [-1, 1]) {
      crown.cut('*#202036', [s * 37, 17, 0], [[0, 0], [s * 74, 56], [s * 49, -10], [s * 39, 9], [0, -23]], 8);
      crown.tube('*#E1B345', 2, [[0, 0, 6], [s * 74, 56, 6], [s * 50, -9, 5]]);
      const bangle = group(crown.root, [s * 56, 3, 0]);
      crown.ring('*#D6A250', [0, -26, 1], 15, 3, bangle);
      turn(bangle, 33, 32, [0, 0, s * 64]);
      turn(bangle, 65, 36, [0, 0, -s * 26]);
      spark(crown.root, 65 + s * 4, [s * 71, 54, 2], '#87CBFF', 0.79);
    }
    crown.gem('#B51F38', [0, -3, 6], [9, 13, 5]);
    move(crown.mount, 28, 37, [0, 6, 38], 'power3.out');
    turn(crown.mount, 31, 34, [0, -9, 0], 'power2.out');
    move(crown.mount, 81, 46, [21, 154, -31], 'power2.in');
    trail(crown.root, 89, 128, '#82B1FF', 18);
  },
    foley(7, 'gust', -5, 0.26, 0.39, -0.39), foley(23, 'drop', -3, 0.14, 0.31), foley(34, 'drop', 3, 0.12, -0.29),
    foley(52, 'splash', 3, 0.24),
    sound(6, 'mythic_wings', 0.76, 0.21), sound(55, 'mythic_thunder', 0.86, 0.3),
    vapor(1, 83, '#677D9F', 65, [-97, -76], [39, -59], [-87, -13], [71, 23], [-136, 79]),
    ...discharge(41, 20, '#85AFFF', 0.95, [[-177, 123], [-78, 105], [-119, 81], [-71, 60, 33]], [1, [-39, 81], [-22, 107]]),
    ...discharge(48, 21, '#91DDFF', 1.13, [[139, 173], [117, 117], [137, 103], [71, 60, 48]], [2, [162, 85], [171, 49]]),
    scatter(75, 'spark', [0, 57, -22], -88, '#91BDFF', 29, 143)),
};
