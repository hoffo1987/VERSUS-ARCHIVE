import { view, foley, silk, wire, blade, vapor, scatter, pulse, sound } from '../score';
import { act, type Openings } from './rig';

export const shadows: Openings = {
  'kisuke-urahara': act(96, view(0, 27, -19, 26, 4, 17, -23), ({ model, group, move, turn, spark, trail, floor }) => {
    // Inside the candy shop the jars hide a single jewel. The noren lifts
    // in successive folds and exposes a hidden chamber under the counter.
    const counter = model(0, 169, [-42, floor - 51, -54], [0, -33, 0], 24, 39);
    for (const x of [-43, 43]) counter.contact([x, 0, 0], 89, 66, 0.8);
    counter.box('#73462E', [0, 29, 0], [168, 61, 58]);
    counter.box('#99633B', [0, 58, 0], [188, 9, 64]);
    counter.box('#4E3528', [0, 192, 0], [186, 9, 61]);
    for (const s of [-1, 1]) counter.box('#533527', [s * 84, 121, -17], [9, 143, 9]);
    const drawer = group(counter.root, [0, 31, 30]);
    counter.box('#A56B42', [0, 0, -14], [96, 29, 36], drawer);
    counter.ring('*#D6A75E', [0, 0, 7], 7, 2, drawer);
    move(drawer, 39, 19, [0, 31, 66], 'back.out(1.47)');
    for (let i = -3; i <= 3; i++) {
      const curtain = group(counter.root, [24 * i, 189, 24]);
      counter.box(i % 2 ? '#17523D' : '#F6E4BD', [0, -32, 0], [23, 64, 3], curtain);
      counter.box(i % 2 ? '#EFE5BB' : '#1E5B49', [0, -56, 1], [23, 4, 2], curtain);
      turn(curtain, 16 + 4 * (i + 3), 34, [-67, i * 11, 0]);
      const jar = group(counter.root, [i * 22, 64, 4]);
      counter.rod(i % 2 ? '#D89343' : '#C55557', [0, 0, 0], [0, 28, 0], 9, 7, jar);
      counter.rod('*#B68D49', [0, 28, 0], [0, 32, 0], 10, 10, jar);
      counter.box('#FFE7BC', [0, 16, 8], [11, 13, 2], jar);
    }
    move(counter.mount, 4, 33, [0, floor, -39]);
    turn(counter.mount, 0, 57, [3, 5, 0]);
    move(counter.mount, 73, 42, [203, floor - 55, -171], 'power2.in');
    const orb = model(54, 166, [5, -63, 28], [0, 0, 0], 18, 35);
    orb.ball('*#30255E', [0, 0, 0], [17, 17, 17]);
    orb.gem('+#A79AFF', [0, 0, 17], [4, 8, 3]);
    move(orb.mount, 51, 29, [0, 25, 16], 'power2.out');
    spark(orb.root, 79, [0, 3, 19], '#AC6FFF', 0.73);
    move(orb.mount, 83, 49, [-119, 68, -31]);
    trail(orb.root, 59, 139, '#B34077', 6);
  },
    foley(14, 'cloth', -6, 0.28, 0.29, -0.31), foley(39, 'glass', 4, 0.24, -0.31), foley(61, 'glass', 8, 0.16, 0.26),
    sound(25, 'mythic_wings', 1.53, 0.21), sound(48, 'mythic_coin', 1.21), sound(78, 'mythic_portal', 1.48),
    pulse(78, [0, 21, -32], 96, '#A688ED'), scatter(83, 'dot', [2, 41], 169, '#E7CA7E', 17, 120)),

  'toji-fushiguro': act(77, view(0, -26, -17, 24, -4, -26, -11), ({ model, group, move, turn, spark, trail, narrow }) => {
    const curse = model(0, 155, [-140, -23, -73], [0, 41, 12], 17, 34);
    for (let j = 0; j < 17; j++) {
      const t = j * 2, r = 28 - j * 0.69;
      const segment = group(curse.root, [-j * 18, 0, 0]);
      curse.ball(j % 2 ? '#5B406F' : '#755484', [0, 0, 0], [r * 0.78, r, r], segment);
      move(segment, t, 31, [-j * 18, 24 * Math.sin(j * 0.47), 13 * Math.sin(j)], 'power2.out');
      move(segment, 34 + t, 39, [-j * 18, 19 * Math.cos(j * 0.52), -13 * Math.sin(j)]);
    }
    const head = group(curse.root);
    curse.ball('#865E87', [14, 17, 3], [36, 34, 33], head);
    const jaw = group(head, [25, 16, 6]);
    curse.ball('#301A31', [39, 12, 14], [13, 13, 23], head);
    curse.ball('#7D507A', [13, -11, 8], [19, 9, 24], jaw);
    curse.ball('#502444', [15, -6, 9], [17, 5, 21], jaw);
    for (const s of [-1, 1]) {
      curse.ball('#140F19', [39, 27, s * 12 + 9], [6, 4, 4], head);
      curse.ball('+#FFCE7A', [44, 27, s * 12 + 10], [1.7, 2.8, 2.3], head);
      curse.rod('#EADEB7', [44, 18, s * 11 + 12], [49, 7, s * 9 + 12], 4, 0.6, head);
      curse.rod('#EDD9BE', [26, -9, s * 15 + 9], [27, -1, s * 14 + 9], 3, 0.5, jaw);
    }
    turn(jaw, 21, 18, [0, 0, -42]);
    turn(jaw, 52, 11, [0, 0, 4], 'power3.in');
    turn(jaw, 63, 9, [0, 0, -7]);
    turn(head, 19, 28, [0, -31, 11]);
    move(curse.mount, 0, 37, [-42, 0, -17], 'power1.out');
    turn(curse.mount, 2, 42, [12, -15, 0]);
    move(curse.mount, 52, 57, [-186, 63, -61]);
    const blade = model(39, 117, [0, 23, 7], [0, 8, 0], 11, 26);
    blade.rod('#312121', [-28, 0, 0], [0, 0, 0], 5);
    blade.rod('*#D4A153', [0, -14, 0], [0, 14, 0], 3);
    for (let i = 0; i < 4; i++) blade.rod('*#956040', [-27 + 6 * i, 0, 0], [-24 + 6 * i, 0, 0], 5.3);
    blade.cut('*#AEC6D1', [42, 0, 0], [[0, 9], [49, 12], [62, 25], [61, 11], [89, 11], [65, -6], [0, -11]], 4);
    blade.rod('*#EEF3F2', [2, -15, 2], [62, -10, 2], 1.7, 0.6);
    blade.ring('*#D1AF70', [-32, 0, 0], 5, 1.4);
    move(blade.mount, 39, 32, [84 - narrow * 22, 4, 28]);
    turn(blade.mount, 48, 47, [3, -11, -268], 'power1.inOut');
    move(blade.mount, 72, 36, [154, 77, -47]);
    trail(group(blade.root, [81, 6, 0]), 57, 98, '#C0E6F3', 5);
    spark(blade.root, 57, [49, 9, 4], '#B8F4FC', 0.52);
  },
    foley(11, 'growl', -6, 0.24, 0.26), foley(41, 'chain', -2, 0.3, 0.27, -0.32), foley(55, 'steel', -3, 0.26),
    sound(9, 'vfx_shadow', 1.51), sound(44, 'mythic_sword_draw', 1.36), vapor(21, 43, '#73478C', 42, [-218, 9], [-102, -7], [-32, 28]),
    scatter(54, 'shard', [2, 16], 21, '#835B92', 12, 88)),

  'albert-wesker': act(85, view(0, 21, -12, 37, 5, 14, 12, 49), ({ model, group, move, turn, spark, trail }) => {
    const watch = model(0, 149, [0, -6, -23], [-23, 68, 51], 17, 43);
    watch.rod('*#282C30', [0, 0, -13], [0, 0, 8], 51, 51);
    watch.ring('*#B2A990', [0, 0, 10], 49, 4);
    for (const s of [-1, 1]) {
      const strap = group(watch.root, [0, s * 43, 0], [s * 63, 0, 0]);
      for (let j = 0; j < 6; j++) watch.box('*#383B41', [0, s * (10 + 16 * j), 0], [51, 14, 12], strap);
      turn(strap, 14, 38, [s * -27, 0, 0]);
    }
    for (let i = 0; i < 12; i++) {
      const mark = group(watch.root, [0, 0, 9], [0, 0, i * 30]);
      watch.box(i % 3 ? '*#CEB580' : '+#FDB535', [0, 39, 1], [4, i % 3 ? 6 : 11, 2], mark);
    }
    watch.print((c, w, h) => {
      c.fillStyle = '#FFBC33';
      c.font = 'bold 84px monospace';
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      c.fillText('07:00', w / 2, h / 2, w * 0.98);
    }, [0, -3, 11], 65, 27);
    const hand = group(watch.root, [0, 0, 14], [0, 0, 138]);
    watch.rod('#F92615', [0, -6, 0], [0, 42, 0], 2, 0.5, hand);
    turn(hand, 21, 26, [0, 0, 0], 'back.out(1.11)');
    turn(hand, 47, 21, [0, 0, -120], 'power2.in');
    turn(watch.mount, 1, 36, [-4, -11, -1]);
    spark(hand, 48, [0, 42, 1], '#FF8229', 0.56);
    trail(group(hand, [0, 39, 1]), 49, 93, '#E62816', 3);
    move(watch.mount, 59, 39, [152, 17, -118], 'power2.inOut');
    turn(watch.mount, 61, 52, [76, 33, 66]);
  },
    foley(17, 'latch', 5, 0.19), foley(33, 'latch', 1, 0.24), foley(54, 'heart', 7, 0.24),
    sound(12, 'mythic_snap', 0.74), sound(46, 'mythic_snap', 1.25), sound(64, 'vfx_stealth', 1.22),
    wire(61, 16, '#F5B126', 5, [-215, -3], [187, 14]), scatter(75, 'spark', [91, 13], 14, '#F9B131', 13, 53)),

  // The loaded umbrella opens on its axle. Three strikes run down the
  // canopy before the ribs reverse and fold into the prosthesis.
  sekiro: act(86, view(0, -23, -9, 26, -4, -26, 19), ({ model, group, move, turn, spark, trail }) => {
    const guard = model(0, 157, [-67, -39, -33], [37, 46, -23], 14, 33);
    guard.rod('#67231F', [0, 0, -93], [0, 0, 18], 6, 4);
    guard.rod('*#B88649', [0, 0, 6], [0, 0, 26], 13, 3);
    guard.ring('*#DABE85', [0, 0, 12], 17, 3);
    for (let i = 0; i < 16; i++) {
      const spoke = group(guard.root, [0, 0, 0], [0, 0, i * 22.5]);
      const rib = group(spoke, [0, 0, 1], [-86, 0, 0]);
      guard.cut(i % 2 ? '*#903224' : '*#572B26', [0, 42, 0], [[0, 0], [17, 79], [0, 86], [-17, 79]], 4, rib);
      guard.rod('*#D2A977', [0, 0, 4], [16, 79, 4], 1, 2, rib);
      guard.gem('*#EDC487', [0, 71, 4], [3, 5, 2], rib);
      turn(rib, 14, 16, [-21, 0, 0], 'back.out(1.02)');
      turn(rib, 68 + i % 4, 25, [-88, 0, 3]);
      if (i % 5 === 0) trail(group(rib, [0, 83, 4]), 26, 84, '#DB581E', 3);
    }
    move(guard.mount, 0, 31, [0, 12, 14], 'power2.out');
    turn(guard.mount, 0, 33, [9, 12, 0]);
    turn(guard.root, 18, 57, [0, 0, 234], 'none');
    for (const t of [31, 48, 62]) spark(guard.root, t, [0, 71, 0], '#FFAD27', 0.65);
    move(guard.mount, 67, 43, [-122, -46, -37]);
    turn(guard.mount, 67, 49, [23, -51, 42]);
  },
    foley(13, 'servo', 3, 0.29), foley(31, 'steel', 6, 0.29, -0.21), foley(44, 'steel', 3, 0.24, 0.24), foley(58, 'steel', 8, 0.28),
    sound(17, 'mythic_wings', 1.5), sound(32, 'mythic_sword_draw', 1.58), sound(58, 'mythic_coin', 1.48),
    blade(21, 14, '#F5DBB8', 9, [160, 108], [48, 38]), scatter(31, 'spark', [51, 39], 58, '#FFA921', 15, 103),
    blade(42, 14, '#CCCDD4', 9, [-182, 38], [-53, -7]), scatter(49, 'spark', [-68, -3], 153, '#FE7E24', 18, 73),
    scatter(63, 'spark', [21, 88], 99, 'gold', 13, 96)),

  batman: act(92, view(0, -11, -7, 33, -4, 4, -41, 32), ({ model, group, move, turn, spark, trail, floor, size }) => {
    const car = model(0, 137, [-126, floor + 24, -207], [0, 124, 0], 14, 18);
    car.contact([0, -13, 0], 129, 83, 0.9);
    car.box('*#151A26', [0, 3, 0], [164, 32, 81]);
    car.ball('*#273045', [-11, 23, 0], [49, 23, 36]);
    car.ball('*#070B14', [-9, 24, 0], [44, 25, 32]);
    car.rod('*#424953', [76, 8, 0], [101, 8, 0], 19, 16);
    car.rod('#091019', [100, 8, 0], [103, 8, 0], 13, 13);
    const intake = group(car.root, [104, 8, 0], [0, 90, 0]);
    car.ring('*#8A94A8', [0, 0, 0], 14, 1.5, intake);
    car.rod('*#6A798D', [0, 0, 0], [0, 0, 9], 6, 1, intake);
    for (let i = 0; i < 8; i++) {
      const vane = group(intake, [0, 0, 0], [0, 0, 45 * i]);
      car.box('*#667687', [0, 9, 0], [2, 9, 2], vane).rotation.z = 0.26;
    }
    turn(intake, 0, 97, [0, 90, -915], 'power1.in');
    car.tube('*#68788E', 1.5, [[-7, 22, 34], [2, 42, 18], [6, 48, 0], [2, 42, -18], [-7, 22, -34]]);
    for (const s of [-1, 1]) {
      const flank = group(car.root, [0, 0, 40 * s]);
      car.cut('*#202839', [-5, 8, 0], [[-94, 24], [-3, 17], [66, 29], [96, 7], [79, -16], [-88, -16]], 23, flank);
      car.cut('*#2D3547', [-69, 34, 0], [[-49, 63], [7, 41], [40, 4], [5, 14], [-33, 2], [-18, 26]], 7, flank).rotation.x = s * 0.22;
      car.tube('*#7485A2', 1.06, [[-112, 69, s * 9], [-68, 43, s * 4], [-39, 23, s * 2], [2, 21, s * 9], [65, 29, s * 10], [89, 12, s * 8]], flank);
      for (let k = 0; k < 5; k++) car.box('*#526579', [4 + 6 * k, 5, s * 12], [2.4, 17, 3], flank).rotation.z = -0.31;
      car.box('+#DB271B', [-95, 10, s * 6], [9, 4, 14], flank);
      const light = car.box('+#FFE08A', [88, 11, 0], [8, 6, 21], flank);
      const beam = group(flank, [90, 11, 0]);
      car.rod('+#FFE8A2', [0, 0, 0], [68, -2, 0], 2.1, 0.22, beam);
      beam.scale.setScalar(0.001);
      size(beam, 35, 6, 1);
      size(beam, 44, 17, [1, 0.01, 0.01]);
      spark(light, 39 + s * 3, [8, 1, 0], '#FFDE9A', 0.77);
      for (const j of [-1, 1]) {
        const wheel = group(flank, [j * 59, 0, s * 9]);
        car.contact([j * 59, -24, s * 9], 29, 19, 0.93, flank);
        car.ring('#13151B', [0, 0, 0], 17, 7, wheel);
        car.rod('*#343947', [0, 0, 0], [0, 0, 7 * s], 14, 14, wheel);
        car.ring('*#78818D', [0, 0, s * 8], 13, 1.4, wheel);
        car.box('*#78818D', [0, 0, 8 * s], [23, 4, 2], wheel);
        turn(wheel, 1, 121, [0, 0, -687], 'none');
      }
    }
    const exhaust = car.rod('+#F78E38', [-81, 5, 0], [-131, 7, 0], 13, 0.4);
    move(car.mount, 1, 43, [-7, floor + 24, 10], 'power1.out');
    turn(car.mount, 0, 44, [0, 281, 1], 'power2.out');
    turn(car.mount, 44, 29, [2, 373, 0], 'power2.out');
    move(car.mount, 58, 46, [321, floor + 24, -55], 'power2.in');
    trail(exhaust, 57, 108, '#FF9930', 13);
  },
    foley(7, 'engine', -4, 0.37, -0.47, 0.24), foley(48, 'servo', 2, 0.24, 0.21), foley(72, 'gust', 3, 0.27, 0.17, 0.46),
    sound(12, 'mythic_drill', 0.59, 0.28), sound(55, 'vfx_mech', 0.79),
    vapor(50, 37, '#7F8899', 44, [-44, -81, 7], [-87, -62], [-151, -67]), scatter(57, 'spark', [34, -93], 147, 'gold', 11, 76),
    wire(65, 27, '#FFBB44', 4, [-159, -76], [232, -76])),

  'martian-manhunter': act(96, view(0, 13, -13, 27, 4, 12, 31), ({ model, group, move, turn, size, spark, trail }) => {
    const hat = model(0, 133, [0, 119, -21], [-22, -38, 17], 12, 23);
    hat.ball('#665140', [0, 0, 0], [78, 6, 57]);
    hat.rod('#715743', [0, 0, 0], [0, 33, 0], 47, 39).scale.z = 0.77;
    hat.rod('#231E20', [0, 1, 0], [0, 14, 0], 49, 46).scale.z = 0.79;
    hat.ball('#3F312C', [0, 33, 0], [28, 4, 7]);
    hat.gem('#993737', [41, 19, 21], [4, 26, 5]).rotation.z = -0.5;
    move(hat.mount, 7, 37, [0, 46, -1], 'power2.out');
    turn(hat.mount, 3, 42, [12, 15, -12]);
    const walls = model(12, 178, [0, -23, -89], [0, -17, 0], 22, 38);
    for (let j = 0; j < 5; j++) {
      const row = group(walls.root, [0, 20 * j - 48, 0]);
      for (let i = -3; i <= 3; i++) walls.box(j % 2 ? '#6A3834' : '#783D37', [42 * i + j % 2 * 18, 0, 0], [40, 18, 22], row);
      move(row, 62 + j * 5, 43, [j % 2 ? 319 : -319, 20 * j - 48, 0], 'power2.in');
    }
    const eyes = model(29, 152, [0, 19, -139], [0, -11, 0], 22, 43);
    for (const s of [-1, 1]) {
      const eye = eyes.gem('+#FA1122', [s * 24, 0, 0], [16, 5, 5]);
      eye.rotation.z = s * 0.24;
      trail(eye, 37, 97, '#68DE66', 7);
      spark(eye, 57, [0, 0, 5], '#F90D17', 0.47);
    }
    move(eyes.mount, 34, 31, [0, 18, 21]);
    move(eyes.mount, 73, 50, [0, 132, -68]);
    size(hat.root, 64, 34, [0.09, 2.8, 0.11], 'power2.in');
    move(hat.mount, 62, 46, [0, -41, -119]);
  },
    foley(15, 'cloth', 2, 0.28, 0.31, 0.11), foley(38, 'rubble', -8, 0.16, -0.24, 0.24), foley(55, 'choir', -9, 0.24),
    sound(29, 'vfx_stealth', 0.83), sound(53, 'mythic_portal', 0.88),
    pulse(49, [0, 12, -79], 101, '#61F18C'), pulse(69, [0, 12, -37], 131, '#4DAA95'),
    scatter(81, 'dot', [0, 22], 90, '#5AF599', 24, 228)),

  'the-boss': act(104, view(0, -13, -18, 36, 1, -6, 19, 44), ({ model, group, move, turn, spark, trail }) => {
    // Mementos at the end of the mission. Two tags catch on the same
    // chain and twist past one another before the white field returns.
    const chain = model(0, 181, [0, 163, -5], [0, 11, 0], 29, 49);
    for (const s of [-1, 1]) {
      const string = group(chain.root, [s * 31, 0, 0], [0, 0, s * 19]);
      for (let j = 0; j < 16; j++) chain.ball('*#B2AEA3', [0, -8 * j, 0], [3.7, 3.7, 3.7], string);
      const tag = group(string, [0, -153, 0], [0, s * 49, 0]);
      chain.cut('*#B2B0AA', [0, 0, 0], [[-16, 34], [17, 34], [23, 26], [23, -28], [15, -35], [-16, -35], [-22, -28], [-22, 27]], 4, tag);
      chain.ring('#474945', [0, 26, 3], 4, 1.4, tag);
      chain.print((c, w, h) => {
        c.textAlign = 'center';
        c.font = 'bold 69px monospace';
        c.fillStyle = '#36362E';
        c.fillText(s > 0 ? '1964' : 'THE', w / 2, h * 0.37);
        c.fillText(s > 0 ? 'CQC' : 'BOSS', w / 2, h * 0.68);
        c.fillRect(22, h * 0.8, w - 44, 6);
      }, [0, -4, 2.8], 41, 48, tag);
      turn(string, 0, 44, [s * 3, 0, -s * 4]);
      turn(tag, 4, 49, [3, s * 4, -s * 9]);
      turn(string, 46, 67, [0, 0, s * 32]);
      spark(tag, 46, [-s * 22, -17, 3], '#FDDEC7', 0.39);
      move(string, 78, 71, [s * 93, 154, -45]);
    }
    const petal = model(39, 183, [-139, -26, 11], [14, -43, 41], 14, 35);
    petal.cut('#B3212F', [0, 0, 0], [[0, -19], [14, 7], [11, 19], [1, 14], [-12, 17], [-15, 5]], 1);
    move(petal.mount, 39, 44, [12, 14, 24]);
    move(petal.mount, 83, 73, [92, -79, 34]);
    turn(petal.mount, 41, 99, [37, 415, -41]);
    trail(petal.root, 53, 141, '#A22839', 3);
  },
    foley(17, 'chain', -1, 0.29, 0.17, -0.19), foley(45, 'steel', 7, 0.29), foley(72, 'cloth', -3, 0.21, -0.31, 0.26),
    sound(44, 'mythic_coin', 0.67, 0.26), sound(74, 'mythic_wings', 0.86, 0.22),
    scatter(60, 'feather', [-119, -36, 4], 17, '#FFFAE5', 22, 87), silk(76, 54, '#EEE3D2', 7, [-137, 8], [-12, 23, -16], [137, -16], [189, 39])),
};
