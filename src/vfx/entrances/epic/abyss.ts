import * as THREE from 'three/webgpu';
import { view, foley, silk, blade, vapor, fire, orbit, scatter, pulse, sound, dial, fan } from '../score';
import { act, type Openings } from './rig';

export const abyss: Openings = {
  kenjaku: act(103, view(0, -21, -22, 38, 6, 9, 5), ({ model, group, move, turn, size, spark, trail }) => {
    // The seams of the Prison Realm fly apart. Six watching lids follow the prisoner back inside.
    const cube = model(0, 144, [0, -21, -131], [-31, -124, -38], 17, 29);
    cube.box('#251320', [0, 0, 0], [62, 62, 62]);
    const inmate = group(cube.root, [0, 0, 0]);
    cube.ball('+#75B1CF', [0, 0, 0], [22, 22, 22], inmate);
    move(inmate, 24, 21, [0, 0, 91]);
    move(inmate, 58, 18, [0, 0, 0], 'power3.in');
    trail(inmate, 57, 78, '#67ADFF', 18);
    for (let j = 0; j < 6; j++) {
      const pivot = group(cube.root, [0, 0, 0], [j < 4 ? 0 : j === 4 ? 90 : -90, j < 4 ? j * 90 : 0, 0]);
      const wall = group(pivot, [0, 0, 34]);
      cube.box('#793B42', [0, 0, 0], [71, 71, 9], wall);
      const lid = group(wall, [0, 0, 5]);
      cube.ball('#472535', [0, 0, 0], [32, 24, 8], lid);
      cube.ball('#E7B8A7', [0, 0, 4], [28, 17, 7], lid);
      cube.ball('#912131', [0, 0, 11], [14, 15, 2], lid);
      cube.ball('#1C1723', [0, 0, 13], [7, 11, 2], lid);
      cube.ball('+#FFDACA', [-4, 5, 15], [2, 2, 1], lid);
      lid.scale.y = 0.02;
      for (const s of [-1, 1])
        cube.tube('#B16C65', 2, [[-33, s * 12, 4], [-17, s * 23, 6], [12, s * 28, 5], [34, s * 14, 4]], wall);
      size(lid, 12 + j * 3, 11, 1);
      size(lid, 64 + j, 9, [1, 0.03, 1], 'power3.in');
      size(lid, 80 + j, 12, [1, 0.74, 1]);
      if (j === 0) {
        move(wall, 23, 23, [0, 91, 56]);
        turn(wall, 23, 23, [-73, 1, 4]);
        turn(wall, 63, 16, [0, 0, 0], 'power2.in');
      } else {
        move(wall, 25, 23, [0, 0, 97]);
        cube.cable('#C58D8C', 0.93, wall, inmate, 71, 7);
      }
      move(wall, 62, 17, [0, 0, 34], 'power3.in');
    }
    move(cube.mount, 0, 36, [3, 0, -16], 'power2.out');
    turn(cube.mount, 1, 44, [11, -7, 12], 'power2.out');
    turn(cube.mount, 44, 43, [7, 31, -5]);
    spark(cube.root, 80, [0, 0, 41], '#FFC9C6');
    turn(cube.mount, 83, 45, [21, 232, -189], 'power2.in');
    move(cube.mount, 83, 44, [49, 21, -233], 'power2.in');
    size(cube.root, 83, 37, 0.03, 'power2.in');
  },
    foley(20, 'wood', -4, 0.36, 0.16), foley(36, 'latch', -6, 0.31, -0.19), foley(61, 'heart', 3, 0.27),
    foley(80, 'knock', -6, 0.34),
    sound(19, 'ui_panel_open', 0.82, 0.3), sound(45, 'mythic_void', 1.15), sound(79, 'clash_crack', 0.74),
    dial(20, 'seal', [0, 1, -115], 213, '#BD6157', 78), pulse(79, [0, 11, -23], 147, '#CC8474'),
    scatter(81, 'spark', [5, 14, 16], 90, '#E2AA9A', 19, 336)),

  barbanera: act(107, view(0, -19, -13, 23, 6, -32, 1), ({ model, group, move, turn, trail, spark }) => {
    // A broadside under two square sails. The ship rolls to port, then slips beneath its own wake.
    const ship = model(0, 159, [-157, -24, -77], [-3, -29, -17], 23, 32);
    const tar = '#2B1821', oak = '#6C3821', copper = '*#C7874A';
    ship.cut(oak, [0, -29, 0], [[-90, 29], [-53, 26], [-49, 14], [44, 13], [54, 22], [95, 29],
      [77, -8], [46, -26], [-61, -29], [-81, -12]], 52);
    ship.rod(tar, [70, -16, 0], [127, 26, 0], 4, 1.4);
    for (const s of [-1, 1]) {
      ship.tube(copper, 2, [[-85, -16, 27 * s], [-49, -30, 27 * s], [31, -31, 27 * s], [81, -19, 27 * s]]);
      ship.rod(tar, [s * 81, -6, 25], [s * 39, 73, 0], 0.96);
    }
    for (let j = 0; j < 6; j++) {
      const x = (j - 2.5) * 21;
      ship.ring(copper, [x, -41, 28], 5.3, 1.3);
      ship.rod(tar, [x, -41, 22], [x, -41, 32], 4.3);
      if (j % 2 === 0) spark(ship.root, 48 + j * 4, [x, -41, 33], '#FFA965', 1.12);
    }
    for (const s of [-1, 1]) {
      const mast = group(ship.root, [40 * s, -5, 0]);
      const yard = group(mast, [0, 73 - 9 * s, 0], [0, -63, 0]);
      ship.rod(tar, [0, -13, 0], [0, 91 - 9 * s, 0], 3.9, 1.8, mast);
      ship.rod(oak, [-39, 0, 0], [39, 0, 0], 2.4, 2.4, yard);
      ship.cloth((c, w, h) => {
        c.fillStyle = s > 0 ? '#3A1D3E' : '#1E1728';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#E1C6AF';
        c.lineWidth = 6;
        c.strokeRect(8, 8, w - 16, h - 16);
        c.beginPath();
        c.moveTo(w * 0.14, h * 0.75); c.lineTo(w * 0.86, h * 0.25);
        c.moveTo(w * 0.14, h * 0.25); c.lineTo(w * 0.86, h * 0.75);
        c.stroke();
        for (const k of [-1, 1, 0]) {
          const x = w * (0.5 + 0.22 * k), y = h * (k ? 0.43 : 0.56);
          c.fillStyle = '#EFE0CA';
          c.beginPath(); c.arc(x, y, w * 0.124, 0, Math.PI * 2); c.fill();
          c.fillRect(x - w * 0.07, y, w * 0.14, h * 0.19);
          c.fillStyle = '#211730';
          for (const f of [-1, 1]) {
            c.beginPath(); c.arc(x + w * f * 0.048, y, w * 0.033, 0, Math.PI * 2); c.fill();
          }
        }
      }, [0, 0, 3], 70, 63 - 8 * s, -0.46, 1, yard);
      for (const side of [-1, 1]) ship.cable('#C1A694', 0.71, group(yard, [side * 38, 0, 0]), group(mast, [side * 17, -9, 24]), 117);
      turn(yard, 7 + s * 4, 32, [0, 16, 0], 'power2.out');
      turn(yard, 67, 45, [0, -52, -7]);
    }
    move(ship.mount, 0, 42, [0, 3, 1], 'power2.out');
    turn(ship.mount, 4, 33, [-5, 14, 11]);
    move(ship.mount, 42, 27, [27, -16, -24]);
    turn(ship.mount, 37, 31, [13, -7, -13]);
    trail(group(ship.root, [-81, -43, 9]), 13, 79, '#C7B1E4', 9);
    move(ship.mount, 69, 49, [-31, -173, -137], 'power2.in');
    turn(ship.mount, 70, 52, [46, -37, 62], 'power2.in');
  },
    foley(4, 'splash', -4, 0.26, 0.29, -0.31), foley(21, 'cloth', -7, 0.33, -0.27), foley(47, 'shot', -10, 0.35, -0.32),
    foley(60, 'shot', -8, 0.32, -0.04), foley(72, 'shot', -6, 0.31, 0.23), foley(82, 'splash', -6, 0.29),
    sound(22, 'mythic_wings', 0.61, 0.2), sound(48, 'mythic_explosion', 1.16, 0.24), sound(63, 'clash_hit', 0.81, 0.23),
    silk(18, 54, '#BAAAD6', 13, [-211, -94], [-92, -46, 25], [-16, -61, 42], [86, -43], [207, -89]),
    orbit(58, 61, '#7040AC', 17, 119, -49, -43, -191, 426, 11), scatter(81, 'shard', [-83, -61], 62, '#BED6FF', 18, 118)),

  'shalltear-bloodfallen': act(100, view(0, -27, -16, 29, -7, 0, 0), ({ model, group, move, turn, spark, size, trail }) => {
    // The runner lifts the parasol ribs. A ring of cut garnets swings out as the canopy turns.
    const parasol = model(0, 147, [-93, 82, -71], [6, 9, 74], 14, 33);
    const gold = '*#E2BD7B', lace = '#21142B';
    parasol.rod(gold, [0, -64, 0], [0, 82, 0], 2.4);
    parasol.tube(lace, 4, [[0, -44, 0], [0, -67, 0], [11, -78, 0], [22, -72, 0], [24, -61, 0]]);
    parasol.gem(gold, [0, 85, 0], [5, 14, 5]);
    const runner = parasol.rod('*#963855', [0, -33, 0], [0, -14, 0], 6);
    move(runner, 21, 21, [0, 14, 0], 'power3.out');
    const canopy = group(parasol.root, [0, 70, 0]);
    canopy.scale.set(0.13, 1.87, 0.13);
    const span = 2 * Math.PI / 10;
    for (let j = 0; j < 10; j++) {
      const petal = group(canopy, [0, 0, 0], [0, j * 36, 0]);
      const panel = parasol.part(new THREE.SphereGeometry(98, 9, 9, 0, span, 0, 1.28), j % 2 ? '#771433' : '#3D1536', [0, -67, 0], petal);
      panel.scale.y = 67 / 98;
      parasol.tube(lace, 1.86, [[0, 0, 0], [-43, -6, 0], [-76, -25, 0], [-95, -49, 0]], petal);
      parasol.tube('#E1C0C9', 1.07, [[-95, -48, 0], [-93, -55, 13], [-90, -49, 29], [-84, -55, 43], [-76, -48, 55]], petal);
      const rib = group(petal, [-37, -8, 0]);
      parasol.cable(gold, 0.85, runner, rib, 116);
      const pin = group(petal, [-94, -49, 0]);
      parasol.rod(gold, [0, 0, 0], [0, -13, 0], 0.93, 0.93, pin);
      parasol.gem('*#FF2245', [0, -17, 0], [4, 9, 4], pin);
      turn(pin, 24 + j * 0.9, 26, [0, 0, -63]);
      turn(pin, 55 + j * 0.7, 29, [0, 0, 21]);
      if (j % 3 === 0) trail(pin, 31, 81, '#ED325B', 5);
    }
    move(parasol.mount, 0, 32, [0, -5, -12], 'power2.out');
    turn(parasol.mount, 0, 42, [27, 24, 11], 'power2.out');
    size(canopy, 19, 26, 1, 'back.out(1.45)');
    turn(canopy, 27, 61, [0, 209, 0]);
    spark(parasol.root, 48, [0, 85, 0], '#FF80B2');
    turn(parasol.mount, 42, 49, [69, 0, -26]);
    move(parasol.mount, 64, 49, [19, 195, 86], 'power2.in');
  },
    foley(17, 'latch', 5, 0.21, 0.13), foley(27, 'cloth', 1, 0.31, -0.12, 0.21), foley(45, 'chain', 6, 0.18, 0.36, -0.32),
    sound(24, 'card_inspect_open', 1.1), sound(45, 'mythic_glass', 1.39, 0.2), sound(78, 'mythic_wings', 1.12, 0.32),
    fan(34, 'petal', [1, 26, -71], -106, 325, 142, '#B0274E', 17), orbit(50, 48, '#DF537E', 7, 117, -31, 105, -75, 265, -52),
    scatter(81, 'dot', [14, 31], -96, '#D8234D', 24, 118)),

  beru: act(98, view(0, -19, -25, 30, -5, -12, -14), ({ model, group, move, turn, spark, trail, size }) => {
    // Shed the carapace plate by plate. A pair of nested sickles unfold from the base of each mandible.
    const carapace = model(0, 268, [0, -95, -78], [57, 48, 9], 22, 27);
    const black = '*#201B36', violet = '*#473371';
    carapace.ball(black, [0, 8, 0], [41, 47, 42]);
    carapace.gem(violet, [0, 47, 13], [14, 53, 14]).rotation.x = -0.5;
    carapace.gem('+#915EF1', [0, 27, 38], [4, 17, 1]);
    for (const s of [-1, 1]) {
      carapace.gem(violet, [s * 31, 31, 4], [11, 48, 14]).rotation.z = -s * 0.39;
      const eye = carapace.gem('+#A985FF', [s * 19, 8, 40], [16, 0.1, 3]);
      eye.rotation.z = s * 0.55;
      size(eye, 27, 14, [17, 7, 3]);
      spark(eye, 44 + s * 3, [0, 0, 0], '#B797FF', 0.64);
      const jaw = group(carapace.root, [s * 33, -11, 17], [0, 0, -s * 26]);
      carapace.rod(violet, [0, 0, 0], [s * 12, -32, 6], 12, 8, jaw);
      const hook = group(jaw, [s * 12, -32, 6]);
      carapace.tube(black, 5, [[0, 0, 0], [-4 * s, -13, 9], [-18 * s, -23, 16]], hook);
      carapace.rod('*#B8A0DD', [-17 * s, -23, 16], [-45 * s, -19, 32], 5.2, 0, hook);
      for (let j = 0; j < 3; j++) {
        const plate = group(carapace.root, [s * 36, 1 - j * 18, -6], [0, 0, 13 * s]);
        carapace.gem(black, [s * 18, -7, 0], [24, 23, 23], plate);
        carapace.gem(violet, [s * 21, -6, 14], [16, 14, 9], plate);
        const t = 21 + j * 6;
        turn(plate, t, 23, [0, s * 35, 83 * s]);
        move(plate, t, 53, [s * (121 + j * 22), -154 + j * 28, -45], 'power1.in');
        trail(plate, t + 5, t + 44, '#714CB3', 7);
        size(plate, t + 36, 16, 0.001, 'power2.in');
      }
      turn(jaw, 25, 26, [0, 0, s * 51]);
      turn(hook, 33, 22, [-8, -s * 11, s * 34]);
      turn(jaw, 54, 15, [6, 0, 0], 'power3.in');
      turn(hook, 53, 17, [2, s * 17, 0], 'power3.in');
      trail(group(hook, [-45 * s, -19, 32]), 49, 74, '#C1ABFF', 8);
      size(eye, 190, 9, [21, 7, 4]);
      turn(jaw, 182, 26, [0, 0, s * 24]);
      turn(jaw, 209, 11, [6, 0, 0]);
    }
    move(carapace.mount, 0, 36, [0, 3, -18], 'power2.out');
    turn(carapace.mount, 0, 42, [5, -4, 0]);
    turn(carapace.mount, 45, 37, [25, 11, -7]);
    move(carapace.mount, 69, 43, [0, -163, -68], 'power2.in');
    // Keep the chitin and moving jaws for the smaller apparition above the card.
    size(carapace.root, 89, 19, 0.001, 'power2.in');
    move(carapace.mount, 117, 44, [0, 96, -71]);
    turn(carapace.mount, 114, 39, [2, -13, -5]);
    size(carapace.root, 179, 23, 0.43);
    move(carapace.mount, 178, 23, [0, 122, -67], 'power2.out');
    turn(carapace.mount, 178, 41, [14, 17, 7]);
    move(carapace.mount, 221, 37, [0, 99, -134]);
  },
    foley(14, 'wood', -9, 0.32), foley(30, 'latch', -5, 0.31, -0.26), foley(45, 'latch', -2, 0.31, 0.25),
    foley(58, 'steel', -5, 0.34, 0.24, -0.38),
    sound(25, 'mythic_glass', 0.65, 0.24), sound(55, 'card_whoosh', 1.16), sound(69, 'clash_hit', 1.32),
    fan(35, 'crystal', [0, -73, -64], 96, 167, 146, '#644599', 14), pulse(70, [0, -62, 18], 79, '#8367E4'),
    scatter(72, 'shard', [2, -54, 14], 83, '#DBD4FF', 24, 148)),

  meliodas: act(94, view(0, 27, -16, 29, 1, -28, -7), ({ model, group, move, turn, spark, trail, size }) => {
    // At the Boar Hat the tankard catches on a knothole. Foam keeps moving, then lands back on the rim.
    const bar = model(0, 138, [0, -63, -13], [0, 9, 0], 16, 22);
    for (let j = -1; j <= 1; j++) {
      bar.box(j ? '#784527' : '#643725', [0, 0, j * 38], [372, 15, 37]);
      for (const s of [-1, 1]) bar.rod('*#B88A49', [s * 147, 6, j * 38], [s * 147, 9, j * 38], 3);
    }
    const mug = group(bar.root, [-198, 9, 0], [0, -63, 0]);
    bar.rod('#A9622E', [0, 0, 0], [0, 86, 0], 40, 35, mug);
    for (let j = 0; j < 12; j++) {
      const slat = group(mug, [0, 0, 0], [0, j * 30, 0]);
      bar.rod('#603522', [0, 0, 40], [0, 86, 35], 1, 0.7, slat);
    }
    for (const y of [5, 73, 84]) bar.rod('*#DFAB58', [0, y - 4, 0], [0, y + 4, 0], 42 - y / 16, 42 - y / 16, mug);
    bar.tube('*#DAA85F', 6, [[35, 18, 0], [61, 29, 0], [61, 66, 0], [34, 66, 0]], mug);
    bar.ring('*#EBC05F', [0, 39, 39], 22, 2.8, mug);
    bar.ball('#ECA390', [0, 39, 40], [17, 15, 6], mug);
    bar.ball('#DC7373', [0, 34, 47], [10, 6, 3], mug);
    for (const s of [-1, 1]) {
      bar.gem('#ED9381', [s * 13, 51, 40], [6, 9, 4], mug).rotation.z = -s * 0.6;
      bar.ball('#291C2B', [s * 8, 41, 46], [2, 2, 2], mug);
      bar.ball('#522334', [s * 4, 35, 50], [1.1, 2, 0.8], mug);
    }
    const foam = group(mug, [0, 88, 0]);
    bar.ball('#FFF5CC', [0, 0, 0], [36, 11, 37], foam);
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4, x = 26 * Math.cos(a), z = 29 * Math.sin(a);
      const bubble = bar.ball('#F7E6BC', [x, j % 4, z], [11, 8 + j % 5, 12], foam);
      if (j % 2) {
        move(bubble, 37, 17 + j, [x + 31, 26 + j * 2, z + 4], 'power1.out');
        move(bubble, 54 + j, 19, [x + 5, 6, z], 'power1.in');
        size(bubble, 37, 19, 4 + j / 3);
      }
    }
    move(mug, 0, 37, [0, 9, 0], 'power1.out');
    turn(mug, 0, 37, [0, -4, 0]);
    turn(mug, 37, 13, [1, 0, -18], 'power2.out');
    move(mug, 37, 13, [0, 21, 0], 'power2.out');
    turn(mug, 50, 16, [0, -7, 0], 'power1.in');
    move(mug, 50, 16, [0, 9, 0], 'power1.in');
    spark(mug, 66, [-29, 3, 26], '#FDD895', 0.85);
    move(mug, 71, 41, [185, 9, 0], 'power2.in');
    turn(mug, 71, 41, [0, 95, 0]);
    trail(foam, 76, 109, '#E0A951', 7);
    move(bar.mount, 91, 39, [0, -147, -45], 'power2.in');
  },
    foley(22, 'wood', -2, 0.28, 0.36, 0.04), foley(36, 'knock', 4, 0.32), foley(41, 'splash', 0, 0.26, 0.09, -0.21),
    foley(62, 'wood', -8, 0.39), foley(70, 'drop', -2, 0.17, 0.21),
    sound(9, 'card_whoosh', 0.74), sound(36, 'ui_click', 0.8), sound(66, 'card_place', 0.74, 0.53),
    scatter(36, 'dot', [3, 31, 12], 57, '#FFE0B5', 21, 54), scatter(67, 'spark', [0, -48, 23], 127, 'gold', 13, 166),
    silk(71, 31, '#E6B466', 7, [-24, -45, 37], [18, -52, 48], [84, -28], [171, -64])),

  'alucard-castlevania': act(109, view(0, 20, -18, 25, -5, 13, -17), ({ model, group, move, turn, size, spark, trail }) => {
    // Two keeps in opposing gravity. The bridge drops toward the viewer, then the inverted castle takes over.
    const keep = model(0, 167, [0, -51, -67], [3, -54, -13], 19, 29);
    for (const s of [-1, 1]) {
      const half = group(keep.root, [0, s * 3, 0], [0, 0, s < 0 ? 180 : 0]);
      const wall = s > 0 ? '#6A5564' : '#3C354D';
      keep.box(wall, [0, 16, -9], [166, 31, 42], half);
      keep.box('*#C2A17D', [0, 3, -9], [173, 5, 48], half);
      for (let j = -2; j <= 2; j++) {
        const h = [49, 56, 76, 38, 51][j + 2]!, r = j ? 13 : 21;
        const x = j * 37, z = (j % 2) * 11;
        keep.rod(wall, [x, 0, z], [x, h, z], r, r, half);
        keep.rod('*#998582', [x, h - 4, z], [x, h, z], r + 2, r + 4, half);
        keep.rod('#241834', [x, h, z], [x, h + 27 + r / 2, z], r + 6, 0, half);
        keep.rod('*#E3B570', [x, h + 23, z], [x, h + 38, z], 1.1, 0.6, half);
        for (const k of [-1, 1]) {
          const slit = keep.gem(s > 0 ? '+#FFCC72' : '+#CD243C', [x + k * 5, h - 13, z + r], [2, 0.03, 1.2], half);
          size(slit, 16 + (s > 0 ? j + 2 : 27 - j) * 2, 9, [2, 7, 1.2]);
        }
      }
      const gate = group(half, [0, 0, 23]);
      keep.box('#150F22', [0, 17, 22], [24, 34, 2], half);
      keep.box('*#AF9066', [0, 18, 0], [23, 36, 3], gate);
      for (let j = -2; j <= 2; j++) keep.box('#593A3F', [j * 4, 18, 2], [3, 34, 1.4], gate);
      for (const k of [-1, 1])
        keep.cable('#C1A571', 0.92, group(half, [k * 13, 41, 24]), group(gate, [k * 11, 34, 1]), 118);
      if (s > 0) {
        turn(gate, 26, 29, [82, 0, 0], 'power1.in');
        spark(gate, 55, [0, 33, 1], '#FFE8BA');
      } else {
        half.scale.y = 0.001;
        size(half, 36, 31, 1);
      }
      move(half, 84, 48, [0, s * 162, -11], 'power2.in');
      trail(group(half, [s * 69, 61, 4]), 54, 124, s > 0 ? '#F3D0A0' : '#AA1440', 6);
    }
    move(keep.mount, 0, 48, [0, 6, -53]);
    turn(keep.mount, 0, 43, [4, 7, 0], 'power2.out');
    turn(keep.mount, 56, 48, [-4, -26, 180], 'power3.inOut');
  },
    foley(22, 'rubble', -7, 0.21), foley(47, 'chain', -8, 0.31, 0.27, -0.26), foley(56, 'wood', -11, 0.43),
    foley(74, 'chant', -5, 0.229),
    sound(22, 'mythic_rumble', 0.83, 0.19), sound(55, 'card_place', 0.57), sound(71, 'mythic_void', 1.04, 0.3),
    blade(34, 34, '#D7CAC3', 7, [-173, 0], [0, -3, 31], [178, -2]),
    vapor(47, 59, '#8D7994', 39, [142, -7], [58, -31, 21], [-82, -17, 27], [-181, 21]),
    scatter(81, 'feather', [0, -16, 17], 114, '#1F112C', 22, 210)),

  maliketh: act(107, view(0, -17, -10, 32, -4, -19, 3), ({ model, group, move, turn, size, trail, spark }) => {
    // The broken blade sits sealed inside a bracer. The claws draw back before the hilt springs free.
    const seal = model(0, 157, [-122, -77, -34], [-13, 69, -51], 19, 37);
    const bronze = '*#B9864C';
    seal.rod('*#352B29', [0, -109, -16], [0, 27, -16], 41, 28);
    for (const y of [-56, -44, 8, 24]) seal.rod(bronze, [0, y - 3, -16], [0, y + 3, -16], 34 - y * 0.1);
    seal.rod('*#262020', [0, 0, 19], [0, 0, 30], 35, 29);
    seal.ring(bronze, [0, 0, 26], 34, 3);
    seal.ring('*#221A21', [0, 0, 31], 23, 3);
    seal.gem('+#CA0E25', [0, 0, 32], [18, 27, 8]);
    for (let j = 0; j < 5; j++) {
      const swivel = group(seal.root, [0, 0, 0], [0, 0, (j - 2) * 26]);
      const nail = group(swivel, [0, 37, 13], [14, 0, 0]);
      seal.tube('*#584235', 7, [[0, 0, -21], [0, 14, 7], [0, 4, 23], [0, -12, 31]], nail);
      seal.rod(bronze, [0, -12, 31], [0, -31, 33], 6.7, 0, nail);
      turn(nail, 26 + 3 * j, 19, [-91, (j - 2) * 6, 0], 'power2.out');
    }
    const sword = model(37, 264, [1, -8, 32], [73, -4, -26], 21, 17);
    const hilt = group(sword.root, [0, -22, 0]);
    sword.rod('*#442E22', [0, -45, 0], [0, 0, 0], 5, 6, hilt);
    sword.gem(bronze, [0, -48, 0], [10, 16, 8], hilt);
    sword.cut('*#18131D', [1, 58, 0], [[-13, 1], [-27, 44], [-18, 43], [-21, 73], [-6, 122], [17, 81], [14, 66],
      [25, 82], [17, 35], [24, 38], [11, 0]], 11, hilt);
    sword.tube('+#E3212D', 1.7, [[0, 4, 7], [11, 37, 7], [-8, 57, 7], [0, 83, 7], [-7, 114, 7]], hilt);
    for (const s of [-1, 1]) {
      sword.tube(bronze, 3.2, [[s * 2, 15, 7], [s * 18, 0, 5], [s * 38, 6, 0], [s * 23, 12, 5]], hilt);
      sword.gem('*#5D4C42', [s * 14, 33, 5], [7, 35, 5], hilt).rotation.z = -s * 0.22;
    }
    move(seal.mount, 0, 37, [0, -22, -9], 'power3.out');
    turn(seal.mount, 0, 39, [1, 11, -21]);
    spark(seal.root, 43, [0, 0, 38], '#FC2334');
    move(seal.mount, 53, 48, [-94, -159, -39], 'power2.in');
    turn(sword.mount, 39, 38, [4, -23, 29], 'power2.out');
    move(sword.mount, 41, 37, [15, 11, 8]);
    turn(sword.mount, 78, 35, [-21, 29, -157], 'power2.in');
    move(sword.mount, 80, 46, [113, -105, 46], 'power1.in');
    size(sword.root, 76, 29, 1.36);
    const tip = group(hilt, [-6, 115, 3]);
    trail(tip, 62, 115, '#E31A38', 19);
    // Bring the same sword back in the opposite direction. Its red
    // fissure releases the three afterimages from the broken edge.
    size(sword.root, 128, 17, 0.001, 'power2.in');
    move(sword.mount, 149, 32, [-87, -4, -26]);
    turn(sword.mount, 148, 32, [8, 24, 126]);
    size(sword.root, 183, 21, 1.126);
    move(sword.mount, 185, 19, [-64, -28, 6], 'power1.in');
    turn(sword.mount, 189, 14, [11, -13, 69]);
    move(sword.mount, 204, 22, [78, 17, -31], 'sine.inOut');
    turn(sword.mount, 204, 22, [-17, 3, -63]);
    trail(tip, 198, 227, '#D72338', 11);
    move(sword.mount, 226, 31, [104, 13, -32]);
    turn(sword.mount, 226, 29, [-8, 51, -5]);
    for (let j = 0; j < 3; j++) {
      const t = 213 + 5 * j;
      const socket = group(hilt, [0, 51 + 14 * j, 9]);
      sword.gem('+#F52342', [0, 0, 0], [5, 28, 5], socket);
      socket.scale.setScalar(0.001);
      size(socket, t - 8, 8, 1);
      spark(socket, t, [0, 0, 0], '#ED2841', 0.44);
      move(socket, t, 14, [18 - 24 * j, 126, -19]);
      size(socket, t, 13, 0.001, 'power2.in');
    }
  },
    foley(19, 'roar', -4, 0.207), foley(37, 'latch', -6, 0.29), foley(49, 'steel', -8, 0.36, 0.12, 0.31),
    foley(89, 'fire', 6, 0.22),
    sound(21, 'mythic_charge', 0.68, 0.22), sound(47, 'mythic_sword_draw', 0.57), sound(91, 'vfx_slash', 0.86),
    fan(46, 'steel', [0, -16, -24], 99, 245, 131, '#D7A364', 16),
    fire(75, 38, '#B51A29', 19, [-61, 105], [18, 152], [149, 83], [179, -67]),
    scatter(95, 'ember', [43, 62], 131, '#EA1632', 21, 139)),

  ade: act(107, view(0, -16, -24, 33, -5, -12, 8), ({ model, group, move, turn, size, spark, trail }) => {
    // The Lord of the Dead has one response to an escape petition. Wax spreads out under the signet.
    const writ = model(0, 153, [-26, -19, -67], [-42, -21, 21], 14, 33);
    const page = group(writ.root);
    writ.box('#D5BC8A', [0, 0, 0], [119, 151, 2], page);
    writ.print((c, w, h) => {
      c.lineWidth = 3;
      c.strokeStyle = '#92512B';
      c.strokeRect(12, 13, w - 24, h - 26);
      c.strokeRect(18, 19, w - 36, h - 38);
      c.fillStyle = '#532528';
      c.textAlign = 'center';
      c.font = 'bold 36px serif';
      c.fillText('STIGE', w / 2, 67, w - 46);
      c.fillRect(38, 77, w - 76, 4);
      for (let j = 0; j < 11; j++) {
        c.fillStyle = j % 3 ? '#9D754B' : '#855535';
        c.fillRect(34, 96 + j * 13, w - (j % 4 === 3 ? 113 : 75 + (j % 5) * 4), 5);
      }
    }, [0, 0, 1.4], 119, 151, page);
    page.scale.y = 0.02;
    size(page, 5, 28, 1);
    const bronze = '*#BD8338';
    for (const s of [-1, 1]) {
      const pin = group(writ.root, [0, s * 3, 5]);
      writ.rod('#DCBB80', [-61, 0, 0], [61, 0, 0], 9, 9, pin);
      for (const k of [-1, 1]) writ.rod(bronze, [k * 60, 0, 0], [k * 71, 0, 0], 12, 7, pin);
      move(pin, 5, 28, [0, s * 73, 5], 'power2.out');
      turn(pin, 5, 28, [s * 148, 0, 0]);
    }
    const wax = group(writ.root, [18, -38, 3]);
    writ.rod('#BD151D', [0, 0, -1], [0, 0, 2], 27, 24, wax);
    writ.ring('#F43A21', [0, 0, 2], 22, 2, wax);
    for (const s of [-1, 1]) {
      writ.rod('*#F3B742', [s * 7, 14, 3], [s * 7, -6, 3], 1.6, 2.8, wax);
      writ.rod('*#F3B742', [s * 7, -6, 3], [0, 0, 3], 2.6, 1.8, wax);
    }
    writ.box('*#F3B742', [0, -7, 3], [4, 17, 3], wax);
    wax.scale.setScalar(0.01);
    size(wax, 55, 13, 1, 'back.out(2.4)');
    const stamp = group(writ.root, [-123, 81, 135], [-73, -71, 0]);
    writ.rod(bronze, [0, 0, 0], [0, 0, 19], 24, 17, stamp);
    writ.rod('#581723', [0, 0, 18], [0, 0, 62], 8, 15, stamp);
    writ.ball(bronze, [0, 0, 63], [16, 16, 12], stamp);
    move(stamp, 23, 33, [18, -38, 5], 'power3.in');
    turn(stamp, 22, 34, [0, 0, 11]);
    spark(wax, 60, [14, -8, 5], '#FF822C');
    move(stamp, 62, 33, [138, 29, 136], 'power2.in');
    turn(stamp, 62, 33, [-37, 48, 41]);
    trail(stamp, 61, 92, '#F2AA40', 8);
    turn(writ.mount, 0, 53, [-12, 14, -6]);
    move(writ.mount, 0, 46, [0, 6, 0]);
    turn(writ.mount, 71, 56, [57, 48, 61]);
    move(writ.mount, 78, 47, [82, 171, -74], 'power3.in');
  },
    foley(14, 'paper', -5, 0.31, -0.22, 0.27), foley(54, 'wood', -8, 0.39), foley(58, 'knock', -4, 0.27),
    foley(66, 'fire', 6, 0.22),
    sound(11, 'card_draw', 0.71), sound(56, 'clash_hit', 0.84, 0.45), sound(69, 'vfx_flame', 1.24, 0.21),
    pulse(57, [15, -32, 8], 81, '#BC2716'), scatter(57, 'ember', [15, -32, 8], 84, '#FA7933', 17, 247),
    fire(77, 42, '#F75222', 13, [-81, -51], [-77, 31], [-9, 88], [91, 147])),

  aku: act(103, view(0, -18, -15, 23, 8, -27, -16), ({ model, group, move, turn, size, trail, spark }) => {
    // A calligrapher's brush paints one stroke. The stroke grows talons and seizes the brush.
    const brush = model(0, 144, [-143, -51, 26], [13, -9, -35], 12, 31);
    brush.rod('#912923', [0, 32, 0], [0, 161, 0], 7, 5);
    for (const y of [29, 48, 57, 146]) brush.rod('*#B88A49', [0, y, 0], [0, y + 6, 0], 8);
    brush.rod('#E9D1A9', [0, 36, 0], [0, 14, 0], 9, 12);
    brush.rod('#160F1B', [0, 19, 0], [-4, 0, 0], 13, 1);
    brush.tube('#2A1520', 2, [[0, 156, 0], [-7, 167, 0], [2, 185, 0], [7, 167, 0], [0, 156, 0]]);
    move(brush.mount, 0, 16, [-89, -29, 15], 'power1.in');
    move(brush.mount, 16, 29, [94, 19, 16], 'power2.out');
    turn(brush.mount, 7, 38, [0, 7, 21]);
    trail(brush.mount, 9, 51, '#14111A', 22);
    const ink = model(11, 157, [0, -6, -12], [0, 5, 14], 11, 41);
    const stroke = group(ink.root, [-106, 0, 0]);
    ink.ball('#120E17', [105, 0, 0], [109, 13, 18], stroke);
    stroke.scale.x = 0.02;
    size(stroke, 14, 29, 1);
    for (const s of [-1, 1]) {
      for (let j = -1; j <= 1; j++) {
        const elbow = group(ink.root, [s * 43, 0, 0], [0, 0, -s * (101 - 17 * j)]);
        const tip = group(elbow, [s * 17, 61, 0], [0, 0, -s * 66]);
        ink.rod('#130E16', [0, 0, 0], [s * 17, 61, 0], 13, 7, elbow);
        ink.rod('#130E16', [0, 0, 0], [s * 11, 47, 21], 8, 0, tip);
        elbow.scale.y = 0.001;
        size(elbow, 27 + 5 * j, 26, 1);
        turn(elbow, 31 + 5 * j, 31, [-7, 0, s * (-19 + j * 26)]);
        turn(tip, 53 + j * 4, 21, [0, -s * 24, s * 31]);
        turn(elbow, 69, 25, [6, 0, s * (5 + j * 11)]);
        trail(tip, 51, 86, '#35843D', 4);
      }
      const eye = group(ink.root, [s * 24, 6, 19], [0, 0, s * 19]);
      ink.gem('+#F62821', [0, 0, 0], [22, 7, 4], eye);
      ink.gem('#14131A', [0, 0, 4], [2, 7, 2], eye);
      eye.scale.y = 0.01;
      size(eye, 43, 13, 1);
      spark(eye, 58, [0, 0, 0], '#DC2921', 0.48);
    }
    move(brush.mount, 45, 28, [64, -21, 21]);
    turn(brush.mount, 45, 27, [9, 0, -15]);
    move(brush.mount, 74, 34, [-67, 109, -33], 'power2.in');
    turn(brush.mount, 75, 35, [17, -31, 159], 'power2.in');
    size(ink.root, 48, 33, [1.09, 1.49, 1]);
    turn(ink.mount, 49, 33, [-5, -12, -9]);
    move(ink.mount, 83, 39, [0, -139, -107], 'power3.in');
  },
    foley(17, 'paper', -4, 0.31, -0.39, 0.31), foley(34, 'splash', -4, 0.17, 0.28), foley(48, 'growl', -6, 0.27),
    foley(73, 'wood', -6, 0.36),
    sound(15, 'card_whoosh', 0.73), sound(45, 'vfx_shadow', 1.17), sound(73, 'clash_crack', 0.88, 0.25),
    scatter(36, 'dot', [68, 6, 16], 23, '#19121A', 24, 91), fire(50, 37, '#53C950', 17, [96, 7], [47, 36], [99, 64], [73, 132]),
    fire(55, 37, '#5AB934', 21, [-93, 5], [-64, 34], [-114, 78], [-65, 112])),

  raven: act(111, view(0, 25, -12, 35, 1, 12, 7), ({ model, group, move, turn, size, trail, spark }) => {
    // Three facets orbit the meditation mirror. Each reflection locks into the frame and summons a pair of eyes.
    const mirror = model(0, 156, [0, 3, -102], [-9, -86, -34], 25, 29);
    const brass = '*#DEA654';
    mirror.rod('*#191632', [0, 0, -8], [0, 0, 0], 60, 59);
    mirror.ring(brass, [0, 0, 0], 61, 5);
    mirror.ring('*#4B379E', [0, 0, 3], 54, 2.6);
    mirror.ring('+#7C53C7', [0, 0, 4], 50, 0.95);
    const mist = group(mirror.root);
    for (let j = 0; j < 5; j++) {
      const arm = group(mist, [0, 0, 0], [0, 0, j * 72]);
      mirror.tube(j % 2 ? '#513689' : '#372967', 3.4, [[0, 1, 4], [12, 9, 4], [34, 3, 5], [41, -21, 6]], arm);
    }
    turn(mist, 13, 88, [0, 0, -263]);
    mirror.gem('*#591533', [0, 4, 8], [27, 38, 6]);
    for (let j = 0; j < 3; j++) {
      const spoke = group(mirror.root, [0, 0, 0], [0, 0, 121 * j - 157]);
      const stone = group(spoke, [0, 93, -23], [0, -42, 0]);
      const t = 31 + j * 15;
      mirror.ring(brass, [0, 0, 2], 12, 2, stone);
      mirror.ball('*#B3154D', [0, 0, 2], [11, 11, 9], stone);
      mirror.gem('+#FF656B', [-2, 2, 10], [3, 6, 2], stone);
      turn(spoke, 11, t + 8, [0, 0, 120 * j], 'power2.inOut');
      turn(stone, t - 8, 27, [0, 0, 0]);
      move(stone, t, 19, [0, 61, 7], 'power2.in');
      trail(stone, 16, t + 19, '#CA397E', 6);
      spark(stone, t + 19, [0, 0, 8], '#DD85E1', 0.82);
      for (const s of [-1, 1]) {
        const eye = mirror.gem('+#FB383F', [s * (18 + 5 * j), 16 - j * 13, 14], [10, 0.1, 2]);
        eye.rotation.z = s * 0.34;
        size(eye, t + 19, 12, [12, 4, 2]);
      }
    }
    turn(mirror.mount, 0, 49, [0, 13, 0], 'power2.out');
    move(mirror.mount, 0, 49, [0, 6, 2], 'power2.out');
    turn(mirror.mount, 49, 41, [0, -12, 2]);
    size(mirror.root, 83, 18, 1.24);
    turn(mirror.mount, 94, 39, [48, 114, -21], 'power2.in');
    move(mirror.mount, 94, 43, [0, 1, -251], 'power2.in');
    size(mirror.root, 101, 28, 0.01, 'power2.in');
  },
    foley(17, 'chant', -4, 0.185), foley(47, 'glass', -5, 0.25, -0.31), foley(63, 'glass', 2, 0.23, 0.31),
    foley(78, 'glass', 7, 0.21), foley(92, 'wing', -7, 0.31),
    sound(26, 'mythic_void', 0.91, 0.2), sound(50, 'mythic_star', 0.79, 0.19), sound(65, 'mythic_star', 0.94, 0.2),
    sound(80, 'mythic_star', 1.18, 0.22), sound(97, 'mythic_portal', 0.67, 0.23),
    orbit(16, 71, '#6453D1', 6, 116, -81, 163, -129, 421, 57), pulse(81, [0, 1, -39], 182, '#713FBE'),
    fan(99, 'quill', [0, 12, -17], 87, 332, 148, '#1D1246', 16)),
};
