import * as THREE from 'three/webgpu';
import { starShape } from '../../signatures/kit';
import { view, foley, silk, wire, blade, vapor, fire, orbit, scatter, shock, pulse, sound, fan } from '../score';
import { act, type Openings } from './rig';

export const legends: Openings = {
  'swamp-thing': act(102, view(0, -26, -19, 28, -6, -8, -9), ({ model, group, move, turn, spark, size, floor }) => {
    // Holland's sample takes root on the bench and grows out through the glass.
    const flask = model(0, 147, [28, floor + 59, -14], [0, -64, 12], 23, 34);
    flask.contact([0, -54, 0], 73);
    const bulb = flask.ball('#93B2AA', [0, 0, 0], [53, 49, 53]);
    bulb.material.opacity = 0.26;
    bulb.material.depthWrite = false;
    flask.ring('*#9FA89A', [0, -42, 0], 38, 4).rotation.x = 1.57;
    flask.rod('#93B2AA', [0, 36, 0], [0, 93, 0], 21);
    flask.ring('*#758B74', [0, 92, 0], 21, 4).rotation.x = 1.57;
    const sap = flask.ball('#72A529', [0, -14, 0], [46, 31, 46]);
    flask.rod('+#82B139', [0, 4, 0], [0, 6, 0], 40);
    flask.box('#DCC8AA', [0, -1, 53], [44, 27, 4]);
    flask.print((c, w, h) => {
      c.fillStyle = '#29392A';
      c.font = 'bold ' + h * 0.62 + 'px monospace';
      c.textAlign = 'center';
      c.fillText('A.H.', w / 2, h * 0.72);
    }, [0, 0, 56], 38, 20);
    const cork = flask.rod('#704225', [0, 81, 0], [0, 101, 0], 18, 22);
    move(cork, 44, 41, [71, 223, -53], 'power2.out');
    turn(cork, 44, 48, [0, 11, -233]);
    turn(flask.mount, 1, 34, [0, 7, 0]);
    size(sap, 15, 33, [47, 42, 47]);
    spark(sap, 44, [0, 0, 0.9], '#60D731', 0.6);
    move(flask.mount, 71, 54, [-17, floor - 68, 34], 'power2.in');
    turn(flask.mount, 75, 58, [25, 16, 136]);
    const bush = model(17, 203, [0, floor, -51], [0, 46, 0], 22, 38);
    bush.contact([0, 0, 7], 88, 58, 0.73);
    for (let j = 0; j < 5; j++) {
      const s = j % 2 ? -1 : 1;
      const vine = group(bush.root, [0, 24, 0]);
      const points: [number, number, number][] = [];
      for (let k = 0; k < 10; k++) {
        const x = s * k * (6 + j * 2.4) + Math.cos(k * 1.71) * 19;
        const y = k * (21 - j * 2);
        const z = Math.sin(k * 1.19 + j) * 34;
        points.push([x, y, z]);
        if (k < 3) continue;
        const leaf = bush.gem(k % 2 ? '#43752B' : '#92AB3F', [x, y, z], [11, 27, 4], vine);
        leaf.rotation.z = s * (k % 2 ? -1.02 : 0.54);
        leaf.scale.setScalar(0.01);
        size(leaf, 31 + 4 * k + 2 * j, 19, [11, 27, 4], 'back.out(1.37)');
      }
      bush.tube(j % 2 ? '#47722C' : '#314B1A', 6 - j * 0.4, points, vine);
      vine.scale.setScalar(0.01);
      size(vine, 17 + 5 * j, 54, 1);
      turn(vine, 44, 83, [s * 12, 16, -s * 21]);
    }
    turn(bush.mount, 36, 61, [0, 2, 0]);
    move(bush.mount, 92, 77, [0, floor - 27, -149]);
  },
    foley(9, 'drop', -3, 0.2, -0.29), foley(31, 'wood', -9, 0.33, 0.23), foley(53, 'glass', -3, 0.22), foley(69, 'splash', 3, 0.2),
    sound(11, 'mythic_void', 1.52, 0.19), sound(43, 'mythic_snap', 0.73, 0.27), sound(70, 'mythic_glass', 0.77, 0.19),
    scatter(29, 'ring', [11, -26, 24], 91, '#C1DC79', 13, 49), vapor(44, 46, '#93A93F', 47, [0, 44, 0], [-16, 89], [56, 121]),
    scatter(74, 'shard', [2, -11, 5], 85, '#98C2AD', 27, 151), fan(83, 'petal', [1, -28, 4], 85, 233, 142, '#518137', 13)),

  'wonder-woman': act(93, view(0, 23, -10, 29, 4, -11, 7), ({ model, group, move, turn, spark, trail }) => {
    // Three incoming arrows glance off the convex bronze boss on different tangents.
    const shield = model(0, 151, [-76, -57, -61], [24, -127, -43], 16, 31);
    shield.rod('*#362C31', [0, 0, -9], [0, 0, 4], 74, 72);
    shield.ball('*#73523B', [0, 0, 0], [71, 71, 15]);
    for (const r of [69, 61, 43, 26]) shield.ring('*#EBBD5C', [0, 0, 15 - r * 0.1], r, r === 69 ? 4 : 1.7);
    for (let j = 0; j < 16; j++) {
      const arc = group(shield.root, [0, 0, 0], [0, 0, j * 22.5]);
      shield.gem('*#D69F45', [0, 52, 13], [7, 8, 3], arc);
      shield.ball('*#C39042', [0, 65, 9], [2, 2, 3], arc);
    }
    shield.cut('*#EBC66D', [0, 0, 16], starShape(43, 18, 8), 3);
    shield.ball('*#86332D', [0, 0, 18], [13, 13, 5]);
    move(shield.mount, 1, 26, [0, 4, 0], 'power2.out');
    turn(shield.mount, 1, 28, [0, 6, 0], 'power2.out');
    for (let j = 0; j < 3; j++) {
      const s = j === 1 ? -1 : 1;
      const t = 35 + j * 17;
      const y = 33 - j * 28;
      const arrow = model(t - 20, t + 47, [s * 199, 98 - j * 73, 104], [-19, -s * 21, s * 76], 6, 11);
      arrow.rod('#926347', [0, 0, 0], [0, -81, 0], 1.6);
      arrow.gem('*#DDC69F', [0, -69, 0], [6, 13, 3]);
      for (const u of [-1, 1]) arrow.gem('#941927', [u * 3, -9, 0], [4, 12, 2]).rotation.z = -u * 0.37;
      move(arrow.mount, t - 20, 20, [s * 94, y + 11, 52], 'power1.in');
      turn(arrow.mount, t - 20, 20, [18, -s * 24, -s * 82]);
      turn(arrow.mount, t, 28, [-17, s * 27, s * 158], 'power2.out');
      move(arrow.mount, t, 34, [s * 207, y * 4 - 31, 134], 'power1.out');
      spark(shield.root, t, [s * 27, y, 16], '#FFE8B0', 0.94);
      trail(arrow.root, t - 18, t + 22, '#FFC264', 4);
      turn(shield.root, t, 7, [j * 5 - 4, -s * 16, s * 9], 'power3.out');
      turn(shield.root, t + 7, 9, [0, s * 5, 0]);
    }
    move(shield.mount, 80, 46, [-174, 28, -73], 'power2.in');
    turn(shield.mount, 76, 52, [-11, -113, 207]);
  },
    foley(29, 'steel', 3, 0.34, -0.26), foley(48, 'steel', 6, 0.3, 0.23), foley(66, 'hammer', 1, 0.37, 0.01),
    sound(33, 'mythic_sword_draw', 1.51, 0.24), sound(51, 'mythic_coin', 1.3, 0.22), sound(67, 'clash_hit', 1.19, 0.28),
    scatter(35, 'spark', [27, 37, 17], 41, 'gold', 13, 53), scatter(52, 'spark', [-27, 9, 17], 163, 'gold', 13, 47),
    scatter(69, 'spark', [27, -19, 17], -19, 'gold', 16, 74), pulse(71, [27, -19, 11], 82, '#FFF6D8')),

  yoda: act(109, view(0, 29, -17, 18, -3, 11, -34), ({ model, group, move, turn, spark, floor }) => {
    // Lift a stranded four-wing fighter by the nose. Water drips from the lower two nacelles.
    const ship = model(0, 186, [-46, floor - 39, -33], [31, -59, -23], 14, 53);
    ship.contact([0, -19, 0], 79, 125, 0.78);
    ship.box('#6E746F', [0, 0, -40], [45, 37, 61]);
    ship.rod('#ADA997', [0, 0, -29], [0, 0, 118], 22, 7);
    ship.rod('#6E706E', [0, 0, 114], [0, 0, 132], 7, 5);
    ship.ball('#192734', [0, 15, 9], [13, 11, 34]);
    ship.box('*#A6A394', [0, 23, 3], [26, 4, 5]);
    ship.ball('#293F70', [0, 20, -35], [8, 8, 8]);
    ship.rod('#B2AC97', [0, 16, -35], [0, 22, -35], 9);
    for (const s of [-1, 1]) for (const u of [-1, 1]) {
      const wing = group(ship.root, [s * 16, u * 3, -37]);
      ship.box('#9A9688', [42 * s, 0, 0], [91, 4, 44], wing);
      ship.box('#92322A', [67 * s, u * 2, 0], [15, 2, 41], wing);
      ship.rod('*#544D46', [s * 19, u * 14, -51], [s * 19, u * 14, 19], 9, 14, wing);
      ship.rod('#AFAEA2', [s * 19, u * 14, -4], [s * 19, u * 14, 23], 14, 15, wing);
      ship.ring('*#3B3431', [s * 19, u * 14, 24], 10, 4, wing);
      ship.rod('*#313334', [s * 87, 0, -29], [s * 87, 0, 98], 4, 1.8, wing);
      ship.rod('+#BD4135', [s * 19, u * 14, -49], [s * 19, u * 14, -53], 7, 7, wing);
      turn(wing, 39, 38, [0, 0, s * u * 19]);
      if (u > 0) spark(wing, 83, [s * 87, 0, 97], '#BEE2FF', 0.41);
      else for (let j = 0; j < 5; j++) {
        const d = group(wing, [s * (18 + 7 * j), -11, 7 * j - 12]);
        ship.gem('#7CADA3', [0, 0, 0], [1.6, 4, 1.6], d);
        move(d, 40 + j * 7, 41, [s * 19, -193, 24], 'power2.in');
      }
    }
    move(ship.mount, 1, 39, [-8, -58, -16], 'power2.out');
    turn(ship.mount, 0, 67, [-7, -34, 3]);
    move(ship.mount, 39, 47, [0, 23, -12], 'sine.inOut');
    move(ship.mount, 86, 74, [-139, 158, -113], 'power2.in');
    turn(ship.mount, 84, 79, [-21, -63, 23]);
  },
    foley(7, 'splash', -6, 0.31, 0.17, -0.21), foley(26, 'servo', -7, 0.22), foley(52, 'drop', -2, 0.19, -0.29),
    foley(66, 'drop', 2, 0.17, 0.26), foley(85, 'drop', 5, 0.12, -0.2),
    sound(1, 'mythic_rumble', 0.69, 0.18), sound(37, 'mythic_portal', 0.77, 0.2),
    shock(24, 0.75, '#689786'), scatter(32, 'ring', [-43, -94, 29], 94, '#B3C989', 11, 64),
    vapor(34, 56, '#6F9185', 48, [-171, -74], [-67, -62], [44, -91], [142, -73]),
    silk(57, 48, '#A6F788', 9, [142, -78], [87, -32], [-97, -27], [-133, 16], [-94, 81])),

  cell: act(101, view(0, -21, -12, 31, 4, -7, 15), ({ model, group, move, turn, size, spark, trail }) => {
    // The vacant shell of a cicada splits down the back, shedding its wings in layers.
    const shell = model(0, 164, [38, -41, -52], [21, 139, -23], 22, 42);
    shell.ball('#332144', [0, 2, -13], [32, 63, 24]);
    for (let i = 0; i < 6; i++) shell.ball(i % 2 ? '#829444' : '#38512C', [0, -11 - i * 11, 6], [31 - i * 3, 9, 13]);
    const sting = group(shell.root, [0, -68, 0], [13, 2, 33]);
    shell.tube('#A39249', 6, [[0, 0, 0], [39, -18, 5], [66, 0, 19], [73, 52, 16]], sting);
    shell.rod('#B86028', [73, 49, 16], [68, 77, 8], 9, 1, sting);
    turn(sting, 27, 44, [-28, 37, 4]);
    for (const s of [-1, 1]) {
      const elytron = group(shell.root, [s * 5, 37, 11]);
      shell.ball('#597735', [s * 22, -31, 0], [24, 57, 11], elytron);
      shell.ball('*#B17D47', [s * 27, 13, 3], [18, 17, 11], elytron);
      shell.ball('#91212F', [s * 31, 18, 12], [9, 7, 5], elytron);
      for (let i = 0; i < 6; i++) shell.ball('#192D23', [s * (17 + i % 2 * 11), -11 - i * 11, 10], [4 + i % 3, 5, 2], elytron);
      for (let i = 0; i < 3; i++) {
        const leg = group(elytron, [s * 31, -i * 13, -7]);
        shell.tube('#897240', 3.2, [[0, 0, 0], [s * 24, 19 - i * 13, 1], [s * 43, 7 - i * 24, 16]], leg);
        turn(leg, 36 + i * 4, 28, [s * 41, 12, -s * 29]);
      }
      const wing = group(shell.root, [s * 7, 31, -17]);
      shell.cut('*#202C26', [s * 14, -47, 0], [[0, 0], [s * 31, 11], [s * 33, -73], [s * 4, -112]], 5, wing);
      shell.rod('+#7CAE42', [0, 0, 3], [s * 6, -107, 3], 2, 0.7, wing);
      turn(wing, 42, 33, [11, s * 12, s * 109], 'power2.out');
      turn(elytron, 47, 38, [5, s * 51, s * 33]);
      move(elytron, 66, 69, [s * 133, -98, 31], 'power2.in');
      trail(elytron, 73, 123, '#67AD43', 8);
    }
    const nucleus = shell.ball('+#75C83A', [0, 11, 0], [13, 21, 16]);
    size(nucleus, 51, 24, [26, 39, 29]);
    spark(shell.root, 66, [0, 7, 29], '#C2E36A', 0.68);
    turn(shell.mount, 1, 46, [0, 0, 0], 'power3.out');
    move(shell.mount, 2, 46, [0, 4, 0]);
    move(shell.mount, 78, 64, [0, 156, -154], 'power2.in');
  },
    foley(18, 'heart', -5, 0.24), foley(40, 'wood', -7, 0.34), foley(47, 'paper', -8, 0.33, -0.24, 0.27),
    foley(66, 'wing', -4, 0.36),
    sound(1, 'mythic_void', 0.96, 0.21), sound(43, 'mythic_snap', 0.74, 0.24), sound(67, 'mythic_wings', 0.93, 0.2),
    scatter(54, 'shard', [3, 5, 21], 79, '#8CAD59', 18, 128), fan(72, 'quill', [-5, -42, -31], 90, 233, 128, '#293624', 12),
    pulse(76, [0, 19, -32], 98, '#B4E570')),

  'kaworu-nagisa': act(113, view(0, -26, -17, 26, 0, 0, 4), ({ model, group, move, turn, spark, floor, size, notes }) => {
    // The hammers follow the first five notes of the Ode. The lid lifts away above the red sea.
    const piano = model(0, 172, [-24, floor + 62, -33], [0, -74, 0], 24, 28);
    piano.contact([0, -34, -9], 126, 91, 0.74);
    piano.box('*#121420', [0, 0, 0], [172, 37, 97]);
    piano.ball('*#151722', [-34, 1, -56], [51, 18, 88]);
    for (const [x, z] of [[-71, 37], [71, 37], [-41, -108]] as const) {
      piano.rod('*#1C1B22', [x, -57, z], [x, -16, z], 4, 8);
      piano.contact([x, -62, z], 20, 20, 0.92);
      piano.ball('*#C7913D', [x, -57, z], [5, 5, 5]);
    }
    const lid = group(piano.root, [-85, 21, 0]);
    piano.box('*#222130', [86, 0, 0], [173, 5, 101], lid);
    piano.ball('*#222130', [51, 0, -57], [51, 3, 88], lid);
    // Pivot below the lid. Both ends of the brass stay follow its opening.
    const pin = group(piano.root, [67, 19, -29]);
    const socket = group(lid, [135, -2, -29]);
    piano.cable('*#CCA149', 1.4, pin, socket, 91, 9);
    piano.box('*#C99642', [0, 19, 39], [149, 2, 4]);
    piano.box('#59191B', [0, 19, 29], [149, 1, 3]);
    for (let j = 0; j < 21; j++) {
      piano.rod('*#C99742', [-78 + 7.6 * j, 19, -46], [-70 + 7 * j, 19, 41], j < 6 ? 0.76 : 0.47);
    }
    // The sustain pedal and the dampers lift with the last repeated G.
    for (const x of [-14, 14]) piano.rod('*#27202A', [x, -17, 43], [x, -52, 48], 2.8);
    piano.box('*#231E24', [0, -51, 49], [37, 6, 12]);
    for (const x of [-9, 0, 9]) {
      const pedal = group(piano.root, [x, -51, 50], [-9, 0, 0]);
      piano.rod('*#C89446', [0, 0, 0], [0, 0, 14], 1.3, 2.4, pedal);
      piano.ball('*#DFAD53', [0, 0, 16], [3, 1.3, 6], pedal);
      if (x > 0) turn(pedal, 81, 11, [13, 0, 0]);
    }
    turn(lid, 9, 41, [0, 0, 39], 'power2.out');
    piano.box('#6E171F', [0, 7, 51], [158, 7, 3]);
    piano.box('*#14131B', [0, -13, 69], [171, 13, 46]);
    const press = notes('piano');
    for (let i = 0; i < 21; i++) {
      const key = group(piano.root, [(i - 10) * 7.6, -2, 48]);
      piano.box('#CCC5B9', [0, 0, 21], [7, 8, 41], key);
      if (i % 7 !== 2 && i % 7 !== 6) piano.box('#090C1A', [key.position.x + 3.8, 4, 60], [4, 7, 23]);
      const damper = group(piano.root, [-70 + 7 * i, 19, 15]);
      piano.box('#221B19', [0, 1, 0], [3.8, 2, 12], damper);
      move(damper, 81, 11, [damper.position.x, 23, 15]);
      [9, 9, 10, 11, 11].forEach((note, j) => {
        if (note !== i) return;
        const t = 31 + j * 14;
        turn(key, t, 4, [9, 0, 0], 'power2.in');
        turn(key, t + 5, 8, [0, 0, 0]);
        if (j < 4) {
          move(damper, t, 3, [damper.position.x, 24, 15]);
          move(damper, t + 6, 5, [damper.position.x, 19, 15]);
        }
        spark(key, t + 3, [0, 5, 31], '#D4ECFF', 0.33);
        press(t + 3, [0, 1, 3][note - 9]!, j % 2 ? 0.37 : 0.47, (i - 10) * 0.08, j === 4 ? 0.79 : 0.38);
        const symbol = group(piano.root, [key.position.x, 6, 73], [0, 0, -8]);
        piano.ball('+#CEDEFF', [0, 0, 0], [6, 4, 2], symbol);
        piano.rod('+#CEDEFF', [5, 0, 0], [5, 24, 0], 1, 1, symbol);
        symbol.scale.setScalar(0.001);
        piano.rod('+#CEDEFF', [5, 24, 0], [14, 17, 0], 2.3, 0.9, symbol);
        move(symbol, t, 59, [-72 + j * 39, 171, -74], 'power1.out');
        size(symbol, t, 15, 1);
      });
    }
    move(piano.mount, 0, 39, [0, floor + 62, -7]);
    turn(piano.mount, 1, 44, [10, 9, 0]);
    move(piano.mount, 96, 51, [-97, -141, -83], 'power2.in');
    turn(piano.mount, 91, 73, [21, 54, -13]);
    move(lid, 94, 37, [-123, 128, -103], 'power2.in');
  },
    foley(16, 'wood', -5, 0.24, -0.09), foley(93, 'latch', -4, 0.1),
    sound(11, 'mythic_void', 1.21, 0.12), sound(98, 'mythic_star', 1.21, 0.1),
    silk(27, 73, '#A6CFF4', 7, [-168, 22], [-74, 43], [27, 86], [124, 54], [187, 98]),
    silk(29, 73, '#E0D3F8', 4, [-168, 31], [-74, 52], [27, 95], [124, 63], [187, 107])),

  'milim-nava': act(94, view(0, -21, -17, 34, 4, -5, 21), ({ model, group, turn, move, spark, size, trail }) => {
    // One drop on the honey dipper stretches into a thread, then the comb detonates.
    const honey = model(0, 157, [0, -9, -52], [7, 61, 0], 22, 38);
    for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) {
      if (Math.abs(x + y) > 2) continue;
      const cell = group(honey.root, [0, 0, 1]);
      const wall = honey.part(new THREE.TorusGeometry(24, 3.5, 6, 6), '*#F5AD2D', [0, 0, 3], cell);
      wall.rotation.z = Math.PI / 6;
      const filling = honey.part(new THREE.CylinderGeometry(23, 23, 9, 6), (x + y) % 2 ? '#C46916' : '#F19A1B', [0, 0, -4], cell);
      filling.rotation.x = Math.PI / 2;
      const px = 42 * (x + y / 2), py = 36.5 * y;
      const lag = (Math.abs(x) + Math.abs(y)) * 4;
      move(cell, 2 + lag, 27, [px, py, 1], 'power2.out');
      move(cell, 73 + lag, 43, [px * 2.49, py * 1.98, -169], 'power3.out');
      turn(cell, 71 + lag, 54, [43 * x, 57 * y, 143]);
    }
    turn(honey.mount, 0, 39, [0, 3, -9]);
    const spoon = model(7, 117, [124, 119, 43], [0, 23, -42], 13, 19);
    spoon.rod('#A75E25', [0, 0, 0], [0, 137, 0], 6);
    for (let j = -2; j <= 2; j++) spoon.rod('#C88740', [0, 11 * j, 0], [0, 11 * j + 7, 0], 26 - j * j * 2);
    spoon.ball('#EC9523', [0, -14, 0], [23, 17, 23]);
    move(spoon.mount, 7, 29, [-22, -9, 39], 'power2.out');
    turn(spoon.mount, 16, 47, [14, 156, -67]);
    move(spoon.mount, 37, 33, [-7, 54, 29]);
    move(spoon.mount, 72, 29, [174, 76, -73], 'power1.in');
    const drop = model(33, 99, [-34, -13, 41], [0, 0, 0], 9, 9);
    drop.ball('#E47213', [0, 0, 0], [14, 14, 14]);
    const thread = drop.rod('#F69515', [0, 0, 0], [0, 1, 0], 5, 4);
    move(thread, 36, 34, [0, 26, -2]);
    size(thread, 36, 34, [0.47, 54, 0.47], 'sine.inOut');
    size(thread, 70, 5, 0.01);
    move(drop.mount, 69, 21, [-23, -93, 46], 'power2.in');
    spark(drop.root, 64, [6, 4, 12], '#FFE483', 0.65);
    trail(drop.root, 73, 92, '#FF8427', 7);
  },
    foley(12, 'wood', 4, 0.3, 0.29), foley(38, 'drop', -9, 0.24, 0.17), foley(68, 'drop', 4, 0.25), foley(74, 'spring', 6, 0.14),
    sound(32, 'mythic_coin', 1.61, 0.19), sound(70, 'mythic_snap', 1.34, 0.26),
    scatter(54, 'star', [-22, 13, 51], 98, '#FFD968', 12, 118), fan(78, 'crystal', [-23, -38, -7], 90, 206, 154, '#EF69B4', 13),
    orbit(64, 46, '#6FC4FF', 16, 107, -73, 167, 107, 532, -14)),

  'geese-howard': act(97, view(0, -21, -6, 32, -4, 6, 17), ({ model, group, move, turn, spark, size, floor, narrow }) => {
    // Climb the façade to a moonlit penthouse. Individual panes blow out before the descent.
    const tower = model(0, 298, [0, 106, -164], [0, -33, -4], 13, 19);
    tower.box('*#2C3854', [0, -133, 0], [133, 286, 89]);
    tower.box('*#413849', [0, 19, 0], [166, 43, 107]);
    for (let j = 0; j < 11; j++) {
      const row = group(tower.root, [0, -11 - 22 * j, 45]);
      for (let i = 0; i < 6; i++) tower.box((j * 3 + i) % 4 ? '#315175' : '+#D3974F', [i * 21 - 52, 0, 0], [17, 13, 2], row);
    }
    for (const s of [-1, 1]) {
      tower.box('*#BF8C4B', [s * 66, -121, 46], [4, 265, 5]);
      tower.rod('*#B5B6BF', [s * 54, 37, 0], [s * 54, 89, 0], 1.7);
      tower.ball('+#FF1523', [s * 54, 89, 0], [3, 3, 3]);
    }
    tower.box('*#1B2233', [0, 38, 0], [175, 8, 118]);
    tower.box('#2A1821', [0, 51, 35], [109, 20, 7]);
    tower.print((c, w, h) => {
      c.font = 'bold ' + h * 0.94 + 'px serif';
      c.fillStyle = '#FFE294';
      c.textAlign = 'center';
      c.fillText('G E E S E', w / 2, h * 0.84, w);
    }, [0, 51, 39], 99, 17);
    for (let i = -4; i <= 4; i++) {
      const glass = tower.box(i % 2 ? '#587BA0' : '#658DA7', [i * 18, 19, 55], [15, 28, 2]);
      if (Math.abs(i) > 2) continue;
      const t = 61 + Math.abs(i) * 3;
      move(glass, t, 41, [i * 72, -43 + i * 19, 219], 'power1.in');
      turn(glass, t, 49, [i * 48, 196, i * 99]);
      size(glass, t + 21, 17, 0.01);
      spark(glass, t, [0, 0, 1], '#C5EBFF', 0.36);
    }
    move(tower.mount, 0, 47, [0, 0, -92], 'power2.out');
    turn(tower.mount, 1, 51, [0, 6, 0]);
    size(tower.root, 18, 43, 1.6, 'power1.inOut');
    move(tower.mount, 76, 49, [-28, floor + 462, -161], 'power2.in');
    turn(tower.mount, 82, 57, [21, 31, 16]);
    // The penthouse returns at miniature scale. The panes that broke
    // earlier are still missing as the figure clears the opening.
    size(tower.root, 123, 17, 0.001);
    move(tower.mount, 147, 42, [-108 + 27 * narrow, 72, -43]);
    turn(tower.mount, 152, 41, [0, 17, 0]);
    size(tower.root, 199, 31, 0.51 - narrow * 0.083);
    const man = group(tower.root, [0, 17, -4]);
    const black = '#202332', skin = '#CE9676';
    tower.ball(black, [0, 19, 0], [13, 19, 7], man);
    tower.rod('#A01A23', [0, 37, 7], [0, 8, 7], 2.4, 1, man);
    tower.ball(skin, [0, 44, 0], [8, 10, 8], man);
    tower.ball('#E2C07C', [0, 51, -2], [9, 6, 8], man);
    tower.rod('#1A192A', [-6, 44, 7], [6, 44, 7], 1, 1, man);
    for (const d of [-1, 1]) {
      const arm = group(man, [11 * d, 32, 0], [0, 0, d * 25]);
      const fore = group(arm, [0, -17, 0], [56, 0, d * 9]);
      tower.rod(black, [0, 0, 0], [0, -17, 0], 5, 4, arm);
      tower.rod(black, [0, 0, 0], [0, -13, 0], 4, 4, fore);
      tower.rod('#F0E9D1', [0, -11, 0], [0, -15, 0], 4, 4, fore);
      tower.ball(skin, [0, -18, 0], [4, 5, 4], fore);
      const thigh = group(man, [d * 6, 6, 0], [0, 0, d * 9]);
      const shin = group(thigh, [0, -22, 0]);
      tower.rod(black, [0, 0, 0], [0, -22, 0], 6, 5, thigh);
      tower.rod(black, [0, 0, 0], [0, -25, 0], 5, 4, shin);
      tower.box('#160F17', [0, -27, 2], [9, 7, 15], shin);
      turn(arm, 222, 19, [-11, -34 * d, d * 132]);
      turn(fore, 229, 27, [-47, 29 * d, 41 * d]);
      turn(arm, 249, 21, [12, 21 * d, 65 * d]);
      turn(thigh, 224, 33, [-29 * d, 0, d * 28]);
      turn(shin, 232, 24, [26 + 18 * d, 0, d * 9]);
      turn(thigh, 259, 16, [13 * d, 0, d * 14]);
    }
    man.scale.setScalar(0.001);
    size(man, 221, 13, 1.386);
    move(man, 223, 13, [1, 18, 84], 'power1.out');
    move(man, 236, 43, [46, -362, 149], 'power1.in');
    turn(man, 226, 43, [73, -6, -159]);
    turn(man, 269, 11, [41, 52, -191]);
  },
    foley(4, 'gust', 3, 0.27), foley(45, 'glass', -8, 0.24, 0.25), foley(62, 'ice', 3, 0.25, -0.39, 0.38),
    foley(71, 'gust', -5, 0.27),
    sound(3, 'card_whoosh', 0.68, 0.18), sound(60, 'mythic_glass', 0.86, 0.31),
    wire(23, 33, '#F1B95A', 4, [-118, -125], [-118, 34], [0, 94], [118, 34], [118, -125]),
    scatter(64, 'shard', [2, 19, 16], 97, '#92C3ED', 31, 158), blade(66, 29, 'ice', 12, [12, 41, -21], [-36, 106], [101, 156])),

  'terra-branford': act(108, view(0, 21, -8, 26, 4, -7, 9), ({ model, group, move, turn, spark, trail, floor }) => {
    // Magitek armour stomps into Narshe. The control crown breaks and the magicite comes free.
    const walker = model(0, 191, [-95, floor + 92, -113], [0, 59, -8], 18, 51);
    walker.ball('*#60493E', [0, 0, 0], [52, 43, 42]);
    walker.box('*#7E5F4A', [0, 31, -8], [79, 45, 54]);
    walker.ball('*#3D4548', [0, 47, 21], [34, 20, 23]);
    walker.box('+#EA9336', [0, 44, 44], [43, 5, 3]);
    walker.ring('*#DFA052', [0, 0, 41], 24, 5);
    for (const s of [-1, 1]) {
      const leg = group(walker.root, [s * 34, -8, 0]);
      walker.rod('*#795347', [0, 0, 0], [s * 9, -42, 16], 19, 13, leg);
      walker.rod('*#B4B09C', [s * 9, -42, 16], [s * 9, -71, -9], 7, 7, leg);
      walker.rod('*#5B403C', [s * 9, -42, 16], [s * 9, -48, 33], 15, 13, leg);
      walker.box('*#5A4A40', [s * 9, -76, 6], [36, 16, 62], leg);
      walker.contact([s * 9, -84, 6], 38, 63, 0.94, leg);
      move(leg, s < 0 ? 0 : 19, 14, [s * 34, 11, 24]);
      move(leg, s < 0 ? 14 : 33, 12, [s * 34, -8, 0], 'power2.in');
      const arm = group(walker.root, [s * 51, 17, 0]);
      walker.ball('*#927359', [0, 0, 0], [21, 21, 21], arm);
      walker.rod('*#8A8174', [0, 0, 0], [s * 13, -36, 0], 8, 8, arm);
      walker.rod('*#513F38', [s * 13, -36, 0], [s * 13, -36, 56], 17, 15, arm);
      walker.ring('*#BB8D57', [s * 13, -36, 56], 16, 4, arm);
      walker.rod('*#413C41', [s * 32, 35, -24], [s * 31, 74, -27], 8, 9);
      turn(arm, 13, 44, [-35, 18 * s, 9 * s]);
      turn(arm, 71, 34, [33, 33 * s, 34 * s]);
      const brace = group(walker.root, [0, 7, 41]);
      walker.tube('*#D9B661', 4, [[0, 29, 0], [s * 22, 18, 7], [s * 26, -5, 7], [s * 8, -24, 0]], brace);
      move(brace, 68, 59, [s * 147, -64, 13], 'power2.out');
      turn(brace, 69, 61, [12, s * 35, -s * 174]);
    }
    move(walker.mount, 0, 26, [-36, floor + 92, -51]);
    move(walker.mount, 26, 19, [0, floor + 92, -23]);
    turn(walker.mount, 1, 42, [0, -3, 0]);
    const shard = walker.gem('+#39D58A', [0, 0, 48], [13, 21, 12]);
    move(shard, 53, 29, [0, 41, 96]);
    turn(shard, 55, 53, [23, 253, -24]);
    spark(shard, 71, [0, 0, 1], '#E7BCFF', 0.71);
    move(shard, 85, 39, [86, 191, 55], 'power2.in');
    trail(shard, 57, 118, '#7CFCBE', 17);
    move(walker.mount, 95, 73, [92, -139, -131], 'power1.in');
    turn(walker.mount, 88, 83, [36, 87, -32]);
  },
    foley(14, 'servo', -6, 0.26), foley(22, 'hammer', -4, 0.32, -0.27), foley(43, 'hammer', -6, 0.34, 0.3),
    foley(64, 'ice', 6, 0.19), foley(76, 'chime', -1, 0.2),
    sound(24, 'vfx_mech', 0.71, 0.23), sound(43, 'vfx_impact', 0.75, 0.22), sound(67, 'mythic_glass', 1.13, 0.24),
    shock(26, 0.53, '#B78561', -57, -54), shock(45, 0.74, '#B27762', 46, -12),
    vapor(17, 63, '#736076', 43, [-118, 49], [-137, 83], [-51, 132]),
    pulse(71, [0, 9, 41], 97, '#76F3A5'), scatter(73, 'star', [1, 8, 34], 124, '#FF99CF', 17, 135)),

  'the-radiance': act(106, view(0, -13, -9, 19, 0, 0, 14), ({ model, group, move, turn, spark, trail, size }) => {
    // The forewings reverse first. Each trailing tail bends after its hindwing catches up.
    const moth = model(0, 175, [0, -37, -67], [0, 68, 11], 29, 40);
    moth.ball('#D6BB83', [0, 0, 0], [17, 47, 17]);
    moth.ball('#E3D0A0', [0, 32, 0], [23, 21, 21]);
    moth.gem('*#E4BD61', [0, 59, -1], [6, 32, 7]);
    for (const s of [-1, 1]) {
      moth.ball('#342730', [s * 11, 34, 17], [4, 9, 4]).rotation.z = -s * 0.21;
      moth.tube('*#D6A557', 2, [[s * 9, 49, 0], [s * 26, 73, 1], [s * 39, 78, 4]]);
      for (let j = 0; j < 5; j++) moth.rod('#EDC680', [s * (13 + j * 4), 59 + 4 * j, 2], [s * (13 + j * 5), 74 + 4 * j, 1], 2.3, 0.3);
      const upper = group(moth.root, [s * 11, 14, -5], [0, s * -78, s * -57]);
      moth.cut('#E8D4A9', [s * 58, 14, 0], [[0, 0], [s * 21, 31], [s * 79, 58], [s * 116, 62], [s * 104, 13], [s * 72, -21], [s * 39, -34], [0, -22]], 4, upper);
      moth.tube('*#AE7839', 3.2, [[0, -3, 3], [s * 24, 31, 3], [s * 82, 56, 3], [s * 113, 62, 3]], upper);
      for (let j = 0; j < 4; j++) moth.rod('#CB9853', [0, -16, 3], [s * (49 + j * 19), -26 + j * 26, 3], 1.6, 0.8, upper);
      moth.ball('#95511A', [s * 68, 19, 3], [17, 12, 3], upper);
      moth.ball('+#FFBD53', [s * 68, 19, 5], [11, 8, 2], upper);
      const lower = group(moth.root, [s * 8, -9, -9], [0, -s * 73, 0]);
      const lobe = moth.ball('#CBA273', [s * 35, -19, 0], [33, 48, 4], lower);
      lobe.rotation.z = s * 0.77;
      moth.ring('*#744730', [s * 44, -33, 4], 13, 3, lower);
      const tail = group(lower, [s * 56, -42, 0]);
      moth.tube('#DCBA79', 6, [[0, 0, 0], [s * 25, -13, -3], [s * 33, -37, -2], [s * 21, -54, 4]], tail);
      moth.gem('#F2D79A', [s * 21, -56, 3], [7, 17, 5], tail);
      turn(upper, 8, 32, [0, 0, s * 7], 'power3.out');
      turn(lower, 14, 35, [0, 0, s * 6], 'power2.out');
      for (const t of [39, 80]) {
        turn(upper, t, 16, [0, -s * 63, s * 14]);
        turn(upper, t + 16, 22, [0, s * 9, -s * 6]);
        turn(lower, t + 6, 16, [0, -s * 52, s * 7]);
        turn(lower, t + 22, 17, [0, s * 13, -s * 3]);
        turn(tail, t + 9, 22, [36, s * 22, -s * 31]);
        turn(tail, t + 31, 18, [-16, -s * 18, s * 13]);
      }
      spark(upper, 74, [s * 68, 19, 8], '#FFB132', 0.74);
      trail(group(upper, [s * 112, 62, 2]), 68, 116, '#F2A344', 6);
    }
    move(moth.mount, 1, 41, [0, 21, 2]);
    turn(moth.mount, 4, 38, [0, 0, 0]);
    move(moth.mount, 41, 28, [0, 7, 0]);
    move(moth.mount, 77, 71, [0, 162, -151], 'power2.in');
    size(moth.root, 89, 46, 1.36);
  },
    foley(19, 'wing', -6, 0.29, 0.32), foley(33, 'wing', -4, 0.24, -0.28), foley(55, 'wing', -8, 0.27), foley(79, 'choir', 6, 0.19),
    sound(14, 'mythic_wings', 0.92, 0.18), sound(53, 'mythic_wings', 0.81, 0.26), sound(83, 'mythic_star', 1.12, 0.22),
    scatter(54, 'dot', [0, 21], -93, '#E69B31', 28, 102), pulse(76, [0, 8, -31], 152, '#FFCC61'),
    fan(92, 'ray', [0, 34, -71], 90, 297, 193, '#E7B76B', 17)),

  rayquaza: act(103, view(0, -23, -29, 24, 6, 18, 19), ({ model, group, move, turn, spark, trail, size, floor }) => {
    // At the summit of Sky Pillar two streams pull the encroaching meteor apart.
    const pillar = model(0, 179, [-39, floor - 97, -79], [0, 71, 0], 24, 47);
    pillar.contact([0, 0, 0], 99, 99, 0.78);
    pillar.rod('#82664C', [0, -48, 0], [0, 41, 0], 68, 51);
    for (let j = 0; j < 4; j++) {
      const row = group(pillar.root, [0, 40 + j * 23, 0]);
      const r = 51 - j * 8;
      pillar.rod('#8F8061', [0, 0, 0], [0, 24, 0], r, r - 1, row);
      pillar.rod('#BC9D60', [0, 0, 0], [0, 6, 0], r + 5, r + 4, row);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        const p = pillar.box('#312F29', [r * Math.sin(a), 13, r * Math.cos(a)], [8, 13, 3], row);
        p.rotation.y = a;
      }
    }
    pillar.rod('#A6956D', [0, 132, 0], [0, 139, 0], 37);
    for (let j = 0; j < 6; j++) {
      const t = j * Math.PI / 3;
      const x = Math.sin(t) * 28, z = Math.cos(t) * 28;
      pillar.rod('#B6AA86', [x, 135, z], [x, 164, z], 4);
      pillar.gem('+#46C375', [x, 168, z], [5, 9, 5]);
    }
    move(pillar.mount, 0, 38, [-31, floor - 5, -63], 'power2.out');
    turn(pillar.mount, 5, 88, [0, -64, 0]);
    move(pillar.mount, 70, 76, [-69, floor - 173, -137], 'power1.in');
    const comet = model(11, 142, [146, 117, -105], [-22, 32, -43], 12, 31);
    comet.gem('+#E57217', [0, 0, 0], [31, 31, 31]);
    for (let j = 0; j < 9; j++) {
      const t = j * 2.4;
      const fragment = comet.part(new THREE.DodecahedronGeometry(19), j % 3 ? '#514644' : '#985339', [19 * Math.cos(t), 18 * Math.sin(t), j * 4 - 15]);
      move(fragment, 61 + j, 45, [139 * Math.cos(t), 127 * Math.sin(t), j * 23 - 97], 'power2.out');
      turn(fragment, 60, 53, [j * 37, j * -40, j * 68]);
      size(fragment, 72, 39, 0.13);
      trail(fragment, 63 + j, 108, '#FF8427', 6);
    }
    move(comet.mount, 12, 52, [46, 26, 19], 'power2.in');
    turn(comet.mount, 12, 83, [-11, -131, 77]);
    spark(comet.root, 64, [0, 0, 24], '#F6E66A', 1.04);
    size(comet.root, 88, 39, 0.01);
  },
    foley(8, 'gust', -5, 0.23), foley(32, 'surge', -2, 0.23, -0.34, 0.21), foley(58, 'land', -6, 0.32),
    foley(67, 'rubble', 0, 0.26, 0.2, -0.28),
    sound(9, 'mythic_rumble', 0.93, 0.24), sound(60, 'mythic_explosion', 1.14, 0.26),
    fire(19, 42, '#F38536', 39, [199, 144, -109], [101, 83, -48], [45, 28, 4]),
    blade(39, 24, '#4DDF77', 21, [-144, -64], [-51, 19], [49, 26, 43], [172, 81]),
    blade(44, 21, '#F1D541', 13, [-89, 166], [54, 25, 29], [96, -87]), pulse(64, [44, 28, -24], 158, '#B1FBBB'),
    scatter(66, 'shard', [45, 26, 13], 77, '#95C492', 25, 149)),

  'm-bison': act(87, view(0, 23, -7, 37, -5, 7, 13), ({ model, group, move, turn, spark, trail }) => {
    // An officer's cap spins to a halt above a hinged pair of silver epaulettes.
    const uniform = model(0, 134, [0, 96, -57], [22, -123, -21], 14, 32);
    uniform.rod('#AD1826', [0, -18, 0], [0, 22, 0], 47, 66);
    uniform.ball('#C02632', [0, 24, 0], [67, 16, 67]);
    uniform.rod('#251933', [0, -27, 0], [0, -12, 0], 48);
    uniform.ball('*#231B28', [0, -28, 29], [53, 5, 47]).rotation.x = 0.18;
    const piping = uniform.ring('*#D6A351', [0, -13, 0], 49, 2.5);
    piping.rotation.x = Math.PI / 2;
    uniform.ball('*#C6BDA5', [0, 6, 60], [14, 15, 5]);
    uniform.box('*#C6BDA5', [0, -6, 60], [15, 11, 8]);
    for (const s of [-1, 1]) {
      uniform.ball('#29172A', [s * 6, 3, 64], [4, 5, 3]).rotation.z = -s * 0.34;
      uniform.cut('*#C9B997', [s * 22, 14, 53], [[0, 0], [s * 26, 19], [s * 21, 0], [s * 2, -12]], 3);
      const plate = group(uniform.root, [s * 61, -91, 4], [91, 0, -s * 45]);
      uniform.ball('*#727987', [s * 22, 0, 4], [42, 19, 37], plate);
      for (let i = 0; i < 3; i++) uniform.box('*#A3A6B2', [s * 37, -8 - 7 * i, 4], [47, 5, 62], plate);
      turn(plate, 14, 32, [0, -s * 14, -s * 17]);
      move(plate, 9, 37, [s * 49, -68, -11]);
      spark(plate, 46, [s * 39, 9, 26], '#B68AFF', 0.74);
      move(plate, 64, 32, [s * 151, -84, 16], 'power2.in');
      trail(plate, 66, 94, '#AB40D3', 17);
    }
    move(uniform.mount, 0, 28, [0, 21, -19], 'power2.out');
    turn(uniform.mount, 2, 35, [0, 8, 0], 'power3.out');
    spark(uniform.root, 57, [0, 4, 65], '#CF51FA', 0.84);
    turn(uniform.mount, 61, 43, [21, 43, -271], 'power1.in');
    move(uniform.mount, 68, 43, [184, -41, 8], 'power2.in');
  },
    foley(7, 'cloth', -2, 0.38), foley(35, 'steel', 2, 0.21, -0.25), foley(44, 'steel', -2, 0.22, 0.25),
    foley(67, 'pulse', -4, 0.26),
    sound(18, 'card_whoosh', 0.86, 0.16), sound(49, 'mythic_charge', 1.24, 0.21), sound(68, 'vfx_shadow', 1.11, 0.19),
    fire(43, 41, '#B347EA', 37, [-129, -86], [-109, 16], [-132, 63], [14, 123]),
    fire(44, 39, '#F1336B', 27, [124, -91], [96, 7], [113, 41], [3, 123]), pulse(59, [0, 19, 47], 123, '#A94ADA')),

  'principessa-zelda': act(102, view(0, -23, -15, 29, -2, 1, 21), ({ model, group, move, turn, spark, trail, notes }) => {
    // A winged lyre. Each string deflects sideways, rebounds and releases one note of light.
    const harp = model(0, 157, [0, -68, -81], [8, 99, -31], 18, 30);
    harp.cut('*#E5AE45', [0, -52, 0], [[-59, 8], [-9, -23], [9, -23], [59, 8], [31, 18], [-31, 18]], 17);
    harp.rod('*#B68D49', [-56, 49, 0], [56, 49, 0], 4);
    harp.gem('#33959F', [0, -58, 12], [12, 17, 7]);
    for (const s of [-1, 1]) {
      harp.tube('*#D69A32', 7.3, [[0, -52, 0], [s * 43, -44, 0], [s * 67, -11, 0], [s * 48, 41, 0], [s * 58, 65, 0], [s * 74, 48, 0]], harp.root);
      for (let j = 0; j < 5; j++) {
        const wing = group(harp.root, [s * 58, 4 - j * 6, 0], [0, 0, s * 23]);
        harp.cut('*#E4C47D', [s * 22, 16, -3], [[0, 0], [s * 9, 17], [s * 53, 41], [s * 38, 17], [s * 22, 3]], 4, wing);
        turn(wing, 19 + 6 * j, 26, [0, 0, s * (11 - j * 9)]);
      }
    }
    const order = [0, 4, 1, 5, 2, 6, 3];
    const pluck = notes('lyre');
    for (let j = 0; j < 7; j++) {
      const x = (j - 3) * 11;
      const t = 33 + order[j]! * 7;
      const a = group(harp.root, [x, 49, 2]);
      const b = group(harp.root, [x, -44, 2]);
      const v = group(harp.root, [x, 2, 3]);
      harp.cable('+#FBD884', 0.63, a, v, 124);
      harp.cable('+#FBD884', 0.63, b, v, 124);
      harp.ball('*#D8B457', [x, 49, 5], [3, 5, 4]);
      move(v, t - 8, 8, [x + 7, 2, 8]);
      move(v, t, 29, [x, 2, 3], 'elastic.out(1,0.22)');
      spark(v, t, [0, 0, 0], '#FFF4A1', 0.61);
      pluck(t, [0, 2, 4, 7, 9, 12, 14][j]!, j === 3 ? 0.42 : 0.33, x * 0.008, 0.51);
      const note = harp.gem('+#8EDDF8', [x, 2, 3], [3, 6, 2]);
      move(note, t, 63, [x * 4.1, 149, -24], 'power1.in');
      trail(note, t, t + 56, '#BDDFFF', 4);
    }
    move(harp.mount, 1, 38, [0, 6, -6], 'power2.out');
    turn(harp.mount, 1, 41, [-2, 9, 0], 'power2.out');
    move(harp.mount, 81, 57, [98, 141, -138], 'power2.in');
    turn(harp.mount, 79, 56, [19, -63, 24]);
  },
    foley(18, 'wing', 5, 0.17, 0.05),
    sound(21, 'mythic_wings', 1.14, 0.09), sound(75, 'mythic_star', 1.51, 0.1),
    fan(76, 'petal', [1, -56, -28], 88, 189, 124, '#99C7F8', 11),
    silk(49, 59, '#F5DC8C', 9, [-159, -47], [-48, 53], [37, 43], [108, 104], [156, 74])),

  sinestro: act(95, view(0, -24, -16, 29, -3, 0, 11), ({ model, group, move, turn, size, spark, trail }) => {
    // A yellow power battery projects an articulated construct. Its mandibles close around the charge.
    const lamp = model(0, 151, [17, 66, -53], [15, 98, 9], 25, 38);
    lamp.ball('*#98722B', [0, 0, 0], [44, 43, 41]);
    lamp.ring('*#DAB236', [0, 49, 0], 38, 4);
    lamp.ring('*#EDBE37', [0, 0, 37], 31, 6);
    lamp.ball('#261923', [0, 0, 36], [28, 28, 8]);
    const battery = lamp.ball('+#FFBD03', [0, 0, 37], [13, 13, 13]);
    for (const s of [-1, 1]) {
      lamp.rod('*#D0A12E', [0, s * 31, 0], [0, s * 48, 0], 27, 44);
      lamp.rod('*#775226', [0, s * 45, 0], [0, s * 54, 0], 45, 43);
      lamp.rod('*#BC7C25', [s * 41, 41, 0], [s * 43, -43, 0], 3);
      const claw = group(lamp.root, [s * 42, -4, 0], [0, s * 117, 0]);
      lamp.cut('+#EDA300', [s * 29, -19, 0], [[0, 0], [s * 33, -41], [s * 61, -46], [s * 51, -29], [s * 16, 7]], 7, claw);
      lamp.ball('*#B4782A', [s * 56, -36, 0], [12, 12, 10], claw);
      const jaw = group(claw, [s * 56, -36, 0], [0, 0, -s * 73]);
      lamp.tube('+#F7C01C', 5.2, [[0, 0, 0], [s * 12, 61, 0], [-s * 14, 121, 3], [-s * 54, 138, 12]], jaw);
      for (let i = 0; i < 5; i++) lamp.rod('+#FFC913', [s * (8 - i * 4), 35 + i * 19, 2], [-s * (19 + i * 4), 29 + i * 19, 3], 8, 0, jaw);
      lamp.rod('+#FFCC16', [-s * 49, 134, 12], [-s * 85, 114, 21], 10, 0, jaw);
      turn(claw, 25 + s * 4, 29, [0, s * -4, 0]);
      turn(jaw, 46, 22, [0, 0, s * 8], 'power3.in');
      turn(jaw, 70, 19, [7, s * 25, -s * 46], 'power2.out');
      trail(group(jaw, [-s * 85, 114, 21]), 49, 84, '#FFD121', 8);
    }
    turn(lamp.mount, 0, 37, [0, -1, 0], 'power3.out');
    move(lamp.mount, 1, 34, [0, -17, -9], 'power3.out');
    size(battery, 30, 37, [26, 26, 26], 'power2.in');
    spark(lamp.root, 68, [0, 58, 14], '#FFC716', 0.88);
    move(lamp.mount, 79, 47, [0, -184, -117], 'power2.in');
  },
    foley(15, 'servo', -3, 0.25), foley(34, 'surge', 4, 0.25), foley(57, 'latch', 0, 0.29), foley(65, 'knock', -5, 0.31),
    sound(8, 'mythic_charge', 0.8, 0.22), sound(65, 'mythic_snap', 0.93, 0.33),
    wire(41, 25, '#FFD12A', 6, [-114, -61, 11], [-96, 42, 4], [0, 57, 8], [96, 42, 4], [114, -61, 11]),
    pulse(69, [0, 48, 11], 119, '#F2CA3F'), scatter(71, 'spark', [0, 51, 6], -92, 'gold', 27, 119)),

  'generale-zod': act(99, view(0, -17, -11, 33, -4, 9, 17), ({ model, group, move, turn, spark, trail }) => {
    // A rotating sliver of the Phantom Zone. Cracks meet the borders, then all six facets separate.
    const prism = model(0, 159, [63, -32, -171], [-23, 171, -53], 19, 38);
    const corners: [number, number, number][] = [[-79, -72, 0], [79, -72, 0], [79, 72, 0], [-79, 72, 0]];
    const paths = [[0, 1, 0], [1, 2, 1], [2, 3, 0], [3, 0, 1]] as const;
    for (const [a, b, vertical] of paths) {
      const p = corners[a]!, q = corners[b]!;
      const face = group(prism.root, [0, 0, 0]);
      const facet = prism.cut(vertical ? '*#274257' : '*#3F5159', [(p[0] + q[0]) / 4, (p[1] + q[1]) / 4, 0],
        [[0, 0], [p[0], p[1]], [q[0], q[1]]], 4, face);
      facet.material.opacity = 0.79;
      prism.rod('*#B5D9EA', p, q, 3, 3, face);
      prism.rod('+#BBDFFF', [0, 0, 2.4], [p[0], p[1], 2.4], 0.6, 0.3, face);
      const x = (p[0] + q[0]) * 0.81, y = (p[1] + q[1]) * 0.75;
      move(face, 66, 64, [x, y, vertical ? 73 : -88], 'power3.out');
      turn(face, 65, 73, [y, x, x + y]);
      spark(face, 63 + a * 2, p, '#94E0FF', 0.6);
      trail(face, 69, 97, '#92AFD1', 7);
    }
    const crest = group(prism.root, [0, 0, 4]);
    prism.cut('#1C1B22', [0, 3, 1], [[-51, 24], [0, 48], [51, 24], [31, -24], [0, -49], [-31, -24]], 5, crest);
    const mark: [number, number, number][] = [[-27, 21, 5], [25, 21, 5], [-19, -17, 5], [18, -17, 5]];
    for (let j = 0; j < 3; j++) prism.rod('*#A3AFBA', mark[j]!, mark[j + 1]!, 4, 4, crest);
    for (const s of [-1, 1]) {
      const laser = prism.box('+#FD170F', [s * 17, -1, 14], [16, 3, 3], crest);
      laser.rotation.z = 0.27 * s;
      spark(laser, 54, [0, 0, 0], '#ED3727', 0.56);
    }
    move(prism.mount, 0, 41, [0, 8, 2], 'power2.out');
    turn(prism.mount, 0, 47, [0, -7, 5], 'power2.out');
    move(crest, 67, 42, [0, 176, -62], 'power2.in');
    turn(crest, 66, 55, [6, 244, -6]);
  },
    foley(13, 'glass', -4, 0.26, -0.27, 0.24), foley(43, 'ice', -6, 0.28), foley(63, 'ice', 1, 0.22, 0.11, -0.3),
    sound(3, 'mythic_void', 1.01, 0.17), sound(48, 'mythic_charge', 1.33, 0.15), sound(64, 'mythic_glass', 0.92, 0.33),
    wire(45, 18, '#DC2C30', 5, [-17, 7, 31], [-47, 21, 22], [-54, 53, 26], [-82, 71, 23]),
    wire(51, 15, '#E7332E', 6, [17, 7, 33], [27, -16, 24], [61, -33, 31], [87, -72, 39]),
    scatter(66, 'shard', [2, 7, 18], 94, '#92BFD9', 34, 178), pulse(69, [0, 8, 7], 112, '#E24429')),
};
