import * as THREE from 'three/webgpu';
import { starShape } from '../../signatures/kit';
import { view, foley, silk, wire, blade, vapor, fire, scatter, shock, pulse, sound, fan, fracture, discharge } from '../score';
import { act, type Openings } from './rig';

export const overture: Openings = {
  // A Plant's containment bulb fractures into two banks of organ pipes.
  // The cut faces become the roots of the wings when the glass separates.
  'millions-knives': act(76, view(0, -26, -8, 39, -4, 0, 3, 26), ({ model, group, move, turn, size, spark, trail }) => {
    const pod = model(0, 115, [0, -6, -6], [0, -37, 0], 24, 23);
    const seed = pod.gem('+#B6DBFF', [0, 0, 2], [15, 54, 15]);
    for (const z of [-19, 19]) pod.ring('*#C2B8AD', [0, 0, z], 47, 2).scale.x = 0.6;
    for (const sign of [-1, 1]) {
      const shutter = group(pod.root);
      for (let i = 0; i < 6; i++) {
        const height = 88 - i * 7;
        const x = sign * (8 + 7 * i);
        const pipe = group(shutter, [x, 0, 15 - i * 3]);
        pod.rod('*#B8C0D2', [0, -height, 0], [0, height, 0], 2.92, 3.2, pipe);
        pod.box('#1D2038', [0, height - 19, 3.15], [3, 12, 1], pipe);
        pod.box('+#D4E9FF', [0, -26, 3.1], [1, 45, 1], pipe);
        move(pipe, 12 + i * 5, 23, [x, sign * (14 - i * 3), 15 - i * 3], 'power3.out');
        turn(pipe, 50 + i * 3, 29, [i * 3, 0, -sign * (16 + i * 4)], 'power3.in');
      }
      move(shutter, 44, 49, [sign * 139, 5, -63], 'power3.inOut');
      spark(shutter, 63, [sign * 14, 45, 17], '#A8D9FF');
      trail(group(shutter, [sign * 7, 62, 16]), 48, 96, '#B4DFFF', 4);
    }
    turn(pod.mount, 5, 50, [0, 4, 0]);
    turn(seed, 6, 62, [0, 347, 0]);
    size(seed, 53, 24, [1.5, 134, 1.5], 'power3.in');
  },
    foley(12, 'chant', -5, 0.262), foley(62, 'ice', 3, 0.21),
    sound(17, 'mythic_charge', 0.89), wire(39, 27, 'ice', 5, [-215, -2], [213, -2]),
    pulse(66, [0, -2, 12], 106, '#ABDDFE'), scatter(71, 'shard', [2, 16], 90, 'light', 17, 174)),

  // The observatory's storybook opens on a brass spine. A single star lifts off
  // the binding and traces the first arc of the little constellation.
  rosalina: act(83, view(0, 12, -9, 36, 5, -9, -8, 27), ({ model, group, move, turn, size, spark, trail }) => {
    const book = model(1, 134, [0, -26, 8], [-15, -29, -5], 29, 37);
    book.rod('*#D6A745', [0, -51, 0], [0, 51, 0], 4);
    for (const sign of [-1, 1]) {
      const cover = group(book.root, [0, 0, 0], [0, -sign * 83, 0]);
      const x = 36 * sign;
      book.box('#126879', [x, 0, -4], [72, 101, 6], cover);
      book.box('*#E9B356', [x, 0, -0.5], [68, 96, 2], cover);
      book.box('#C39457', [x, 0, 3], [65, 93, 7], cover);
      book.print((c, w, h) => {
        const paper = c.createLinearGradient(0, 0, w, 0);
        paper.addColorStop(0, sign < 0 ? '#EECD93' : '#A46734');
        paper.addColorStop(0.5, '#F1DDA6');
        paper.addColorStop(1, sign > 0 ? '#EDCC8A' : '#AC7642');
        c.fillStyle = paper; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#76401C'; c.lineWidth = 3;
        c.strokeRect(10, 10, w - 20, h - 20); c.strokeRect(16, 16, w - 32, h - 32);
        for (const x of [19, w - 19]) for (const y of [19, h - 19]) {
          c.beginPath(); c.arc(x, y, 13, 0, 6.29); c.stroke();
        }
        c.fillStyle = '#663D21';
        for (let i = 0; i < 6; i++) c.fillRect(40, 211 + i * 18, 110 + (i * 17) % 70, 5);
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8;
          c.beginPath(); c.arc(128 + 93 * Math.cos(a), 116 + 82 * Math.sin(a), i % 2 ? 2 : 5, 0, 6.29); c.fill();
        }
      }, [x, 0, 7], 61, 90, cover);
      if (sign > 0) {
        book.ball('#006986', [x, 17, 8], [12, 12, 3], cover);
        book.ring('*#E19937', [x, 17, 12], 19, 1.5, cover).scale.y = 0.32;
      } else book.cut('#B57115', [x, 17, 8], starShape(17, 8), 1.2, cover);
      turn(cover, 14, 48, [0, -sign * 12, 0], 'power2.inOut');
    }
    for (let i = 0; i < 3; i++) {
      const leaf = group(book.root, [0, 0, 8], [0, -74, 0]);
      book.box('#FFF2C9', [32, 0, 0], [63, 90, 0.7], leaf);
      turn(leaf, 23 + i * 7, 34, [0, -164, 0]);
      size(leaf, 51 + i * 7, 11, 0.001);
    }
    turn(book.mount, 8, 76, [-16, 5, 3]);
    move(book.mount, 57, 55, [21, -47, -58]);
    turn(book.root, 77, 41, [-43, 0, 0]);
    const star = model(39, 125, [-5, -10, 28], [0, 0, 14], 20);
    star.cut('*#FFDC54', [0, 0, 0], starShape(19, 10), 8);
    star.cut('+#FFF08A', [0, 0, 5], starShape(13, 6), 1.4);
    move(star.mount, 43, 31, [-21, 64, 13], 'power2.out');
    move(star.mount, 74, 39, [-104, 49, -68], 'power1.in');
    turn(star.root, 42, 59, [0, 360, 43]);
    trail(star.root, 52, 109, '#FFE78B', 5);
    spark(star.root, 68, [1, 0, 9], '#FFE48E', 0.7);
  },
    foley(28, 'paper', -2, 0.3), foley(55, 'glass', 5, 0.19, 0.24),
    sound(19, 'card_inspect_open', 0.83), sound(51, 'mythic_star', 1.07),
    scatter(54, 'star', [1, 22, 38], 83, '#FFE788', 13, 144), silk(68, 34, 'ice', 7, [1, 28], [-83, 81], [-174, 76], [-196, 25])),

  // The two halves of the gold helm lock round an empty, star-lit gaze.
  // Its ridge becomes the apex of the triangle the card draws on the way in.
  'doctor-fate': act(82, view(0, -22, -13, 37, 2, 2, 7, 31), ({ model, group, move, turn, size, spark }) => {
    const helm = model(0, 145, [0, 8, -15], [-3, 48, -9], 22, 24);
    helm.ball('*#B77916', [0, 16, -12], [46, 47, 34]);
    helm.ball('#081333', [0, -7, -4], [38, 48, 27]);
    for (const sign of [-1, 1]) {
      const shell = group(helm.root, [sign * 72, -21, 0], [0, sign * 18, -sign * 24]);
      const gold = sign > 0 ? '*#E29925' : '*#EBB13E';
      helm.cut(gold, [sign * 25, 30, 21], [[0, 2], [0, 55], [25 * sign, 52], [43 * sign, 33], [48 * sign, 15], [42 * sign, 18], [14 * sign, 2]], 13, shell);
      helm.cut(gold, [sign * 25, -24, 20], [[0, -60], [5 * sign, -8], [36 * sign, 10], [46 * sign, 15], [50 * sign, -19], [46 * sign, -60], [23 * sign, -44]], 12, shell);
      helm.rod('+#B2F7FF', [sign * 9, 2, 23], [sign * 34, 12, 25], 2.9, 0.7, shell);
      helm.rod('*#FFE592', [sign * 46, 12, 22], [sign * 42, -55, 25], 3.8, 1, shell);
      helm.tube('*#926017', 0.95, [[sign * 6, 12, 28], [sign * 30, 25, 28], [sign * 42, 30, 28]], shell);
      helm.tube('*#FFE78A', 1.15, [[sign * 14, 53, 28], [sign * 23, 38, 28], [sign * 44, 27, 28]], shell);
      helm.tube('*#895718', 1.2, [[sign * 8, -16, 27], [sign * 28, -6, 27], [sign * 43, 3, 27]], shell);
      helm.cut('*#C68818', [sign * 33, -29, 27], [[0, 22], [15 * sign, 30], [14 * sign, -27], [-9 * sign, -8]], 1.4, shell);
      for (let j = 0; j < 3; j++) helm.rod('*#87501B', [sign * (12 + j * 4), -15 - j, 28], [sign * (11 + j * 4), -37 + 3 * j, 28], 0.82, 0.27, shell);
      move(shell, sign > 0 ? 9 : 14, 36, [0, 0, 0], 'power3.inOut');
      turn(shell, 12, 38, [0, 0, 0]);
      spark(shell, 53, [sign * 16, 5, 30], '#83C8FF', 0.37);
    }
    const ridge = helm.gem('*#FFDC63', [0, 8, 30], [8, 78, 14]);
    size(ridge, 29, 22, [6, 66, 11]);
    turn(helm.mount, 8, 51, [-8, 0, 0]);
    move(helm.mount, 61, 54, [0, 96, -52]);
    size(helm.root, 57, 62, 0.41);
    turn(helm.root, 64, 67, [0, -182, 0]);
  },
    foley(25, 'steel', -9, 0.26, -0.28, 0.08), foley(49, 'latch', -4, 0.31),
    sound(19, 'mythic_portal', 0.71), sound(49, 'clash_hit', 1.42),
    wire(3, 42, 'gold', 6, [-129, -58, -45], [0, 114, -45], [129, -58, -45], [-129, -58, -45]),
    pulse(51, [0, 18, -61], 154, '#FFD864'), scatter(72, 'star', [0, 66, -13], 112, 'gold', 17, 137)),

  // A pair of paper lanterns swing out of phase. The flame inside the second
  // goes out and the first crescent shears the line between their hooks.
  'benimaru-shinmon': act(73, view(0, 23, -8, 33, -4, 17, 15), ({ model, group, move, turn, spark, trail }) => {
    for (const sign of [-1, 1]) {
      const lamp = model(sign < 0 ? 0 : 7, sign < 0 ? 111 : 102, [sign * 61, 171, -14], [0, 0, sign * 24], 17, 23);
      const body = group(lamp.root, [0, -148, 0]);
      const cord = lamp.rod('#1E1620', [0, 0, 0], [0, -93, 0], 1.5);
      lamp.ball('#EE381B', [0, 0, 0], [33, 56, 33], body);
      for (let j = -4; j <= 4; j++) {
        const r = 33 * Math.sqrt(1 - (j * 10 / 56) ** 2);
        lamp.ring('#841F16', [0, j * 10, 0], r, 1.3, body).rotation.x = 1.571;
      }
      for (const j of [-1, 1]) lamp.rod('*#35202A', [0, j * 47, 0], [0, j * 55, 0], 23, 22, body);
      lamp.rod('+#FF9B1C', [0, -49, 0], [0, -74, 0], 2, 6, body);
      lamp.print((c, w, h) => {
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 216px serif';
        c.fillStyle = '#FFE4A9'; c.fillText(sign < 0 ? '浅' : '草', w / 2, h / 2);
      }, [0, 0, 34], 48, 48, body);
      turn(lamp.mount, sign < 0 ? 2 : 10, 42, [0, 0, sign * -9], 'power2.out');
      turn(lamp.mount, 47, 38, [0, 0, sign * 21], 'power2.in');
      spark(body, 52, [0, -36, 18], '#FFA037');
      const release = sign < 0 ? 67 : 59;
      move(cord, release, 24, [0, 57, 0], 'power3.in');
      move(body, release, 42, [sign * 31, -271, -26], 'power1.in');
      turn(body, release, 43, [38, sign * 82, sign * 118]);
      trail(body, release, 101, '#FF391A', 9);
    }
    const moon = model(22, 107, [0, 29, -70], [0, 64, -35], 37);
    moon.ring('+#E92D14', [0, 0, 0], 75, 2.7);
    moon.ball('#B91A22', [0, 0, 0], [72, 72, 3]);
    moon.ball('#4E1018', [-17, 7, 3.2], [57, 60, 2]);
    moon.tube('+#F45623', 1.1, [[-19, 63, 5], [27, 45, 5], [43, 13, 5], [30, -34, 5], [-8, -54, 5]]);
    turn(moon.mount, 22, 37, [0, 0, 19]);
    move(moon.mount, 55, 44, [122, 102, -85]);
  },
    foley(13, 'paper', -7, 0.26, -0.31), foley(39, 'fire', 4, 0.21, 0.29),
    sound(11, 'mythic_rumble', 0.69, 0.22), sound(51, 'vfx_slash', 1.11),
    blade(47, 23, '#FFB444', 23, [209, 98], [0, 112], [-221, 88]), scatter(61, 'ember', [74, 43], 107, 'gold', 29, 61),
    fire(52, 34, '#FF2A19', 29, [45, 99], [64, -7], [-9, -42], [-74, 11], [-44, 91])),

  // The patterned tie unknots. Three soap bubbles stop, then retrace the
  // exact path of the knot as the watch starts running backwards.
  'yoshikage-kira': act(78, view(0, 17, -9, 41, 5, 0, -4, 16), ({ model, group, move, turn, size, spark }) => {
    const suit = model(0, 120, [0, 11, -23], [-4, -15, 11], 21);
    for (const side of [-1, 1]) {
      const lapel = group(suit.root, [side * 48, 7, -4]);
      suit.cut('#825C9A', [0, 0, 0], [[-side * 43, -80], [side * 36, 20], [side * 20, 33], [side * 47, 38], [side * 18, 83], [-side * 10, 74]], 5, lapel);
      suit.rod('*#CFAD92', [-side * 42, -80, 4], [side * 32, 24, 4], 1, 1, lapel);
      suit.rod('#4F2C62', [side * 12, 21, 4], [side * 39, 39, 4], 1.4, 1.4, lapel);
      for (let j = 0; j < 5; j++) suit.rod('#754778', [side * (j * 6 - 12), 21, 3], [side * (j * 9 - 41), j * 13 - 74, 3], 0.62, 0.62, lapel);
      suit.cut('#F8E9CC', [-side * 19, 46, 6], [[-side * 27, 24], [side * 22, 57], [side * 5, -47]], 4, lapel);
      move(lapel, 39, 43, [side * 183, -58, -66], 'power3.in');
      turn(lapel, 47, 39, [31, side * 72, -side * 46]);
    }
    const knot = group(suit.root, [0, 44, 8]);
    suit.cut('#413769', [0, -65, 1], [[-7, 57], [7, 57], [20, -35], [0, -57], [-20, -35]], 5, knot);
    suit.cut('#3F3C81', [0, 1, 3], [[-20, 12], [20, 12], [11, -16], [-11, -16]], 9, knot);
    for (let i = 0; i < 3; i++) {
      const y = -30 - i * 31;
      const pin = group(knot, [0, y, 4], [0, 0, i % 2 ? 11 : -9]);
      suit.cut('*#E9D270', [0, 0, 0], [[-9, 10], [0, 6], [9, 10], [8, -3], [4, -5], [4, -9], [-4, -9], [-4, -5], [-8, -3]], 2, pin);
      for (const j of [-1, 1]) suit.ball('#241731', [j * 4, 1, 1.4], [2.4, 3, 1], pin);
    }
    turn(suit.mount, 9, 54, [-5, 8, -4]);
    turn(knot, 42, 42, [0, 26, -71]);
    size(knot, 49, 37, 0.06, 'steps(9)');
    for (let i = 0; i < 3; i++) {
      const bubble = model(35 + i * 9, 148 - i * 11, [0, 49, 19], [0, 0, -16], 13);
      const r = 18 - 3 * i;
      bubble.ring('+#F9ADE5', [0, 0, 0], r, 0.8);
      bubble.ball('+#FDFFFE', [-r * 0.53, r * 0.63, 1], [r * 0.23, r * 0.12, 1]);
      move(bubble.mount, 46 + i * 7, 41, [i % 2 ? 111 : -98 - i * 22, i * 38 - 39, 4], 'power2.out');
      spark(bubble.root, 89 + i * 3, [0, r, 0], '#FF9DDD', 0.73);
      move(bubble.mount, 101, 29, [-83, 24, -45], 'power2.in');
    }
  },
    foley(9, 'cloth', 3, 0.19), foley(43, 'drop', 6, 0.16, 0.26), foley(57, 'drop', 1, 0.11, -0.22),
    sound(16, 'stat_tick', 1.1), sound(37, 'stat_tick', 0.91), sound(63, 'mythic_snap', 0.9),
    silk(53, 49, '#DEB0FF', 7, [1, 55], [-91, -15], [-112, 62], [-47, 71], [-21, 21], [-85, -8])),

  // A crown of hammered gold sinks onto a cold bonfire. Its leaves detach
  // one by one and become the sparks which catch on the falling sword.
  gwyn: act(96, view(0, -17, -4, 33, -3, 0, -21, 18), ({ model, group, floor, move, turn, spark, trail }) => {
    const crown = model(1, 146, [0, 59, -17], [-31, 0, 15], 27, 34);
    crown.contact([0, -13, 0], 81, 81, 0.75);
    for (const h of [-9, 7]) crown.ring('*#C8833A', [0, h, 0], 49, 3.3).rotation.x = 1.571;
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const arch = group(crown.root, [49 * Math.sin(a), 0, 49 * Math.cos(a)], [0, i * 30, 0]);
      const fin = group(arch);
      const h = 16 + 19 * (i % 2);
      crown.cut('*#E0A14C', [0, h / 2, 0], [[-11, -9], [11, -9], [9, 12], [0, h + 8], [-9, 12]], 3, fin);
      crown.gem(i % 2 ? '+#FF9922' : '#922418', [0, 8, 2], [4, 10, 3], fin);
      move(fin, 65 + i * 2, 45, [0, 98 + (i % 3) * 26, 82], 'power2.in');
      turn(fin, 67 + i * 2, 46, [83, i * 47, 30]);
      if (i % 2) trail(fin, 79 + i * 2, 121, '#EE6813', 5);
    }
    turn(crown.mount, 0, 79, [0, 99, -4]);
    move(crown.mount, 25, 50, [0, floor + 15, 9], 'power2.in');
    spark(crown.root, 75, [0, 0, 47], '#F4A354', 1.15);
    const pyre = model(6, 192, [0, floor + 1, 3], [0, 0, 0], 43, 61);
    for (let i = 0; i < 9; i++) {
      const log = group(pyre.root, [0, 3 + 3 * i, 0], [0, 63 * i, i % 2 ? -3 : 3]);
      pyre.rod('#302125', [-37, 0, 0], [34, 0, 0], 5, 4, log);
      pyre.rod('+#D04D0D', [-36, 4, 0], [31, 4, 1], 0.9, 0.56, log);
    }
  },
    foley(49, 'chain', -8, 0.22, 0.23, -0.12), foley(73, 'fire', -4, 0.32),
    sound(33, 'mythic_void', 1.28, 0.23), sound(74, 'clash_crack', 0.67), shock(75, 0.89, '#FF9220'),
    scatter(76, 'ember', [0, -86, 21], 91, '#ED801B', 39, 112),
    fire(74, 42, '#F08722', 46, [-5, -97], [19, -43], [-24, -7], [9, 44], [-8, 121])),

  // An iron nib scratches a binding rune into the air. When the contract
  // opens it comes back to sign the last line, just before the wax drops.
  malebolgia: act(84, view(0, -12, -22, 38, 6, 8, 2), ({ model, move, turn, trail, size, spark }) => {
    const quill = model(0, 229, [99, -32, 8], [0, -19, -36], 20, 19);
    quill.root.scale.setScalar(0.79);
    quill.rod('*#B9974F', [0, 0, 1], [0, 161, 1], 3.1, 0.6);
    quill.cut('*#CBB365', [0, 10, 0], [[0, 0], [-8, 13], [-5, 23], [5, 23], [8, 13]], 5);
    quill.rod('#20141A', [0, 1, 3], [0, 12, 3], 0.7);
    const bead = quill.ball('+#98FF48', [0, 0, 1], [3, 5, 3]);
    quill.cut('#5C1024', [-3, 99, -1], [[-1, 157], [-36, 124], [-31, 90], [-16, 97], [-30, 82], [-23, 52], [0, 39], [19, 62], [22, 108], [13, 101], [23, 121]], 2);
    for (let j = 0; j < 8; j++) for (const sign of [-1, 1]) {
      const y = 44 + j * 13, w = (j > 5 ? 26 - 5 * (j - 5) : 14 + j * 3);
      quill.rod(j % 2 ? '#A92C38' : '*#773349', [0, y, 0], [w * sign, y + 22, -1], 3.5, 0.1);
    }
    move(quill.mount, 7, 18, [-69, 37, 10], 'power3.out');
    move(quill.mount, 25, 16, [49, -42, 9], 'power1.inOut');
    move(quill.mount, 41, 12, [-16, 55, 9], 'power1.inOut');
    move(quill.mount, 53, 14, [-82, -49, 9], 'power1.inOut');
    turn(quill.mount, 18, 59, [-16, 21, -31]);
    trail(bead, 23, 72, '#9CFF44', 4);
    move(quill.mount, 70, 38, [-176, -38, -41]);
    size(quill.root, 66, 31, 0.46);
    move(quill.mount, 172, 28, [-129, -18, 27]);
    move(quill.mount, 200, 19, [-85, -28, 29], 'power2.out');
    trail(bead, 199, 222, '#CEF73E', 2);
    spark(bead, 220, [0, 0, 1], '#BFF446');
  },
    foley(14, 'paper', -6, 0.21, 0.19, -0.34), foley(33, 'paper', 1, 0.17, -0.34, 0.16),
    sound(21, 'vfx_shadow', 0.82), sound(65, 'mythic_snap', 0.67),
    wire(24, 43, '#8CBF3D', 8, [-69, 37, 9], [49, -42, 9], [-16, 55, 9], [-82, -49, 9]),
    wire(46, 28, '#DD3A24', 7, [79, 24], [-87, 21], [45, -41]), pulse(68, [-2, -2, -24], 131, '#95F246')),

  // A war table. Two shield walls clash before a single spear appears.
  ares: act(86, view(0, 5, -31, 37, -2, 0, -38, 31), ({ model, move, turn, floor, spark, group }) => {
    for (const side of [-1, 1]) {
      const rank = model(side > 0 ? 6 : 0, 144, [side * 165, floor + 48, 0], [0, -side * 56, 0], 16, 26);
      for (let j = -1; j <= 1; j++) {
        const shield = group(rank.root, [Math.abs(j) * side * 46, j ? -8 : 13, j * 69], [0, j * 21, 0]);
        rank.rod('*#A9692D', [0, 0, -4], [0, 0, 4], 39, 39, shield);
        rank.ball(side > 0 ? '#7C1114' : '#203251', [0, 0, 1], [36, 36, 12], shield);
        rank.ring('*#FFC36D', [0, 0, 9], 33, 2, shield);
        rank.ring('*#D69B50', [0, 0, 11], 27, 1, shield);
        rank.ball('*#D69A57', [0, 0, 13], [11, 11, 8], shield);
        for (const sign of [-1, 1]) {
          rank.rod('*#FFE09D', [0, sign * 11, 14], [0, sign * 26, 13], 4, 0.3, shield);
          rank.rod('*#FFE09D', [sign * 11, 0, 14], [sign * 26, 0, 13], 4, 0.3, shield);
        }
        turn(shield, 54 + Math.abs(j) * 4, 24, [j * 18, j * 57, -side * 27], 'power2.out');
        move(shield, 68 + Math.abs(j) * 3, 35, [side * 35, -5 - j * 4, j * 75], 'power2.in');
      }
      move(rank.mount, 4, 33, [side * 88, -19, -13], 'power2.out');
      move(rank.mount, 37, 18, [side * 34, -6, -8], 'power2.in');
      turn(rank.mount, 12, 43, [0, side * 12, side * 23]);
      spark(rank.root, 55, [-side * 33, 14, 16], '#FFDD83');
      move(rank.mount, 56, 51, [side * 114, -61, -42], 'power3.out');
    }
  },
    foley(13, 'drum', -4, 0.28, -0.23), foley(31, 'drum', 1, 0.29, 0.26), foley(55, 'hammer', -5, 0.39),
    sound(10, 'mythic_rumble', 0.73, 0.21), sound(55, 'clash_hit', 0.66),
    scatter(54, 'spark', [0, 1, 14], 91, 'gold', 26, 102), shock(57, 0.84, '#D39B4D'),
    blade(56, 19, '#FFBC58', 9, [0, -111], [0, 143])),

  // A thorned iron wheel closes around the red stone. Its disordered face
  // aligns and the wheel splits, leaving the stone on the side of the sword.
  'skull-knight': act(89, view(0, -16, -12, 41, -2, -7, -1, 37), ({ model, move, turn, group, spark, size, trail }) => {
    const egg = model(3, 183, [0, 87, 9], [-12, 148, 18], 18, 23);
    egg.ball('#991526', [0, 0, 0], [31, 42, 30]);
    const brow = group(egg.root, [0, 6, 27], [0, 0, 111]);
    for (const sign of [-1, 1]) {
      const eye = group(brow, [12 * sign, 0, -1], [0, sign * 14, sign * 19]);
      egg.ball('#36101B', [0, 0, 0], [9, 8, 3], eye);
      egg.ball('#EBB9A1', [0, 0, 2], [7, 4, 2], eye);
      egg.ball('#28111B', [0, 0, 4], [2, 4, 1], eye);
      size(eye, 37, 9, [1, 0.03, 1]); size(eye, 56, 11, 1);
    }
    egg.gem('#7C091D', [1, -3, 32], [4, 6, 3]);
    for (const sign of [-1, 1]) {
      egg.tube('#7B1017', 1.15, [[sign * 18, 15, 22], [sign * 21, 8, 24], [sign * 17, -10, 25], [sign * 18, -14, 23]]);
      egg.tube('*#5D0913', 0.83, [[sign * 19, -7, 25], [sign * 12, -14, 26], [sign * 9, -23, 24]]);
    }
    const lips = egg.ball('#240B1B', [0, -15, 27], [9, 2, 2]);
    size(lips, 49, 21, [9, 12, 3]);
    move(egg.mount, 0, 36, [1, 0, 11], 'power3.out');
    turn(egg.mount, 1, 35, [-12, 0, 0], 'power3.out');
    turn(brow, 36, 21, [0, 0, 0], 'power4.inOut');
    for (const sign of [-1, 1]) {
      const wheel = model(7, 119, [sign * 105, 0, -23], [0, 0, sign < 0 ? 93 : -89]);
      wheel.part(new THREE.TorusGeometry(67, 3, 8, 46, Math.PI), '*#756568', [0, 0, 0]);
      for (let i = 0; i < 10; i++) {
        const a = i * 0.314 + 0.08;
        const barb = group(wheel.root, [67 * Math.cos(a), 67 * Math.sin(a), 0], [0, 0, a * 57.3 - 79]);
        wheel.rod('*#C0AF92', [0, -2, 0], [-11, -23, 3], 5.2, 0, barb);
        wheel.rod('*#AF9376', [2, 0, 0], [19, 14, 0], 4, 0, barb);
      }
      move(wheel.mount, 14, 35, [0, 0, -19], 'power2.in');
      move(wheel.mount, 73, 38, [sign * 164, 0, -36], 'power3.in');
      turn(wheel.root, 13, 90, [0, 0, 162]);
    }
    spark(egg.root, 62, [0, 4, 31], '#FF5138');
    trail(egg.root, 71, 154, '#C62236', 6);
    size(egg.root, 71, 49, 0.26);
    move(egg.mount, 67, 64, [-139, -14, -31]);
    move(egg.mount, 131, 43, [-94, 29, 2]);
  },
    foley(11, 'chain', -5, 0.35), foley(51, 'heart', -7, 0.25),
    sound(17, 'vfx_shadow', 0.73), sound(48, 'clash_crack', 0.9), sound(68, 'mythic_void', 1.46, 0.22),
    pulse(66, [0, 0, -55], 98, '#E61C2B'), blade(72, 22, 'light', 11, [-115, -114], [112, 142])),

  // A living edge with six independent lids. It twists out of the scabbard
  // and sheds a row of smaller crescent blades along the length of the cut.
  kokushibo: act(82, view(0, -15, -13, 39, 3, 0, 3, 29), ({ model, group, move, turn, size, spark, trail }) => {
    const sword = model(0, 133, [-28, -78, 4], [-7, 61, -9], 18, 19);
    sword.cut('*#801F50', [5, 85, 0], [[-15, 0], [-13, 129], [-6, 153], [15, 179], [11, 141], [13, 0]], 6);
    sword.tube('+#DBB860', 1.7, [[-10, 0, 3], [-9, 123, 3], [-4, 146, 3], [19, 174, 3]]);
    sword.rod('#3C2351', [0, -34, 0], [0, 0, 0], 5);
    for (const sign of [-1, 1]) {
      sword.ring('*#BC7E48', [sign * 10, 0, 0], 11, 3).scale.y = 0.6;
      for (let j = 0; j < 3; j++) {
        const hinge = group(sword.root, [3, 25 + j * 38 + 18 * sign, -2], [0, 0, -sign * 5]);
        sword.cut('*#C05183', [0, 18, 0], [[-5, -2], [-3, 24], [5, 43], [4, 13], [11, 1]], 3, hinge);
        turn(hinge, 22 + 7 * j, 20, [0, sign * 2, -sign * 58], 'back.out(1.6)');
        move(hinge, 63 + 4 * j, 33, [sign * 124, 81 + j * 36, -44], 'power2.in');
        trail(hinge, 69 + j * 4, 102, '#ED8CCD', 3);
      }
    }
    for (let i = 0; i < 6; i++) {
      const lid = group(sword.root, [4, 17 + 22 * i, 4]);
      sword.ball('#FFDD86', [0, 0, 0], [9, 5, 2], lid);
      sword.ball('#5A0F30', [0, 0, 2], [2, 4, 1], lid);
      lid.scale.y = 0.001;
      size(lid, 19 + 5 * i, 11, 1);
    }
    move(sword.mount, 0, 45, [0, -82, 17], 'power2.out');
    turn(sword.mount, 6, 42, [0, 0, 4]);
    spark(sword.root, 50, [8, 118, 5], '#F3A719', 0.63);
    turn(sword.mount, 56, 31, [0, 19, -112], 'power3.inOut');
    move(sword.mount, 53, 38, [-89, 46, -93], 'power2.in');
    move(sword.mount, 91, 33, [142, -9, -157], 'power3.in');
  },
    foley(22, 'heart', 4, 0.24), foley(58, 'steel', -1, 0.3, 0.25, -0.23),
    sound(18, 'vfx_shadow', 0.85), sound(64, 'mythic_sword_draw', 0.82),
    blade(61, 28, '#BD65FB', 19, [-178, 59, -35], [16, 143], [101, 69], [122, -36]),
    scatter(81, 'star', [94, 72], 147, 'gold', 13, 61)),

  // The barrel tracks the target. An impossibly fine line runs through the
  // turret and the two halves of the tank continue on separate trajectories.
  'king-bradley': act(79, view(0, -29, -7, 36, 1, -3, -36), ({ model, group, move, turn, floor, spark }) => {
    for (const sign of [-1, 1]) {
      const tank = model(0, 131, [94, floor + 22, -9], [0, -13, 0], 12, 21);
      const steel = '*#566656';
      const x = sign * 39;
      tank.box('#272B25', [x, 0, 0], [76, 35, 54]);
      tank.contact([x, -21, 0], 70, 63, 0.89);
      tank.cut(steel, [x, 27, 0], [[0, 0], [77 * sign, 0], [66 * sign, 24], [0, 24]], 55);
      tank.box('*#333E37', [x, 16, 0], [77, 5, 62]);
      for (let i = 0; i < 3; i++) {
        const hub = group(tank.root, [sign * (12 + i * 25), -2, 29]);
        tank.rod('*#737D5E', [0, 0, -2], [0, 0, 2], 11, 11, hub);
        tank.box('#202C25', [0, 0, 3], [18, 3, 2], hub);
        tank.rod('*#B5B79C', [0, 0, 3], [0, 0, 4], 4, 4, hub);
        turn(hub, 0, 50, [0, 0, 420], 'power2.out');
      }
      const turret = group(tank.root, [sign * 21, 54, 0]);
      tank.box(steel, [0, 0, 0], [41, 31, 44], turret);
      tank.box('*#3C473C', [0, 18, 0], [36, 6, 39], turret);
      if (sign < 0) {
        const barrel = group(turret, [-19, -1, 0], [0, 0, 4]);
        tank.rod(steel, [0, 0, 0], [-72, 0, 0], 8, 5, barrel);
        tank.rod('#2E342F', [-71, 0, 0], [-88, 0, 0], 8, 8, barrel);
        turn(barrel, 17, 27, [0, 21, -19]);
      } else {
        tank.rod('#242A28', [7, 20, 0], [17, 91, 0], 1, 0.4, turret);
        tank.box('#D5CAA0', [1, 0, 23], [19, 4, 1], turret);
      }
      move(tank.mount, 0, 43, [2, floor + 22, 6], 'power2.out');
      move(tank.mount, 58, 45, [sign * 147, floor + 26, -61], 'power2.inOut');
      turn(tank.mount, 58, 42, [14, -sign * 34, -sign * 26]);
      spark(turret, 56, [-sign * 19, 10, 24], '#F9E6BA', 0.76);
    }
  },
    foley(4, 'engine', -9, 0.18), foley(21, 'servo', -7, 0.34, 0.22, 0.02), foley(66, 'hammer', -7, 0.24),
    sound(9, 'vfx_mech', 0.69, 0.31), sound(47, 'vfx_slash', 1.4),
    blade(45, 13, '#FFF5CB', 11, [0, 196, 39], [0, -114, 39]), fracture(57, [0, 32], 63, '#E7CA76'),
    scatter(57, 'spark', [0, -53, 42], 100, 'gold', 24, 132), vapor(61, 42, '#6F7672', 54, [-87, -72], [-124, -22], [-149, 39])),

  // The nail releases the rose window from its lead ribs. Each shard of
  // stained glass falls away from the cross and catches the light separately.
  'alexander-anderson': act(87, view(0, -16, -9, 32, -4, 8, 24), ({ model, group, move, turn, spark, trail }) => {
    const rose = model(0, 147, [0, 19, -46], [0, 49, 18], 31, 51);
    for (const r of [78, 82, 91]) rose.ring('*#86602D', [0, 0, r % 2], r, 2.2);
    for (let i = 0; i < 12; i++) {
      const t = i * Math.PI / 6;
      const frame = group(rose.root, [0, 0, 0], [0, 0, i * 30]);
      const pane = group(frame, [0, 46, 0]);
      const glass = i % 3 === 0 ? '#A11C2C' : i % 3 === 1 ? '#173E94' : '#3185A6';
      rose.cut(glass, [0, 0, 0], [[0, -35], [14, 6], [12, 21], [0, 33], [-12, 21], [-14, 6]], 3, pane);
      rose.ring('*#F3B857', [0, 7, 3], 12, 1.7, pane).scale.y = 1.7;
      rose.gem('+#FFA93B', [0, 9, 3], [4, 11, 3], pane);
      move(pane, 66, 45, [Math.cos(t) * 55, 187 - Math.sin(t) * 37, 34 + 15 * (i % 3)], 'power3.out');
      turn(pane, 66, 53, [i * 21, i * 48, 91]);
    }
    rose.box('*#E4AD49', [0, 11, 11], [88, 10, 8]);
    rose.box('*#FADC86', [0, -4, 12], [11, 113, 9]);
    turn(rose.mount, 7, 54, [-7, 0, 0]);
    move(rose.mount, 68, 61, [0, 81, -109]);
    const nail = model(20, 98, [137, 124, 69], [0, 0, -51], 12);
    nail.rod('*#B8B8BD', [0, 25, 0], [0, -54, 0], 5.2, 0.08);
    nail.box('*#6A6263', [0, 27, 0], [19, 8, 14]);
    move(nail.mount, 28, 37, [42, 59, -21], 'power3.in');
    trail(nail.root, 31, 68, '#FFF5CB', 8);
    spark(rose.root, 66, [0, 10, 19], '#FFD98B');
  },
    foley(19, 'chant', 4, 0.251), foley(56, 'hammer', 6, 0.28, 0.05),
    sound(12, 'mythic_charge', 1.12, 0.22), sound(65, 'mythic_glass', 0.86),
    scatter(66, 'shard', [2, 34, -26], 92, '#69B9E0', 23, 249), pulse(67, [0, 30, -61], 133, '#FFEAB5')),

  // Seven nested soul vessels separate on seven different planes. The
  // empty sockets close and send a single shaft of light to the sword.
  'lay-glanzudlii': act(88, view(0, -13, -17, 35, 3, -17, 6, 33), ({ model, group, move, turn, spark, trail }) => {
    const crown = model(1, 150, [0, 4, -26], [18, -50, 0], 22, 38);
    for (let i = 0; i < 7; i++) {
      const joint = group(crown.root, [0, 0, 0], [0, 0, i * 360 / 7]);
      const well = group(joint, [0, 7, 0]);
      crown.ring('*#CFAC57', [0, 0, 0], 17, 2.2, well).scale.y = 1.33;
      crown.rod('*#F4D084', [0, 21, 0], [0, 44, -3], 6, 0.01, well);
      const gem = crown.gem(i % 2 ? '+#FFD683' : '+#5B9DF8', [0, 0, 0], [9, 16, 8], well);
      move(well, 4 + 5 * i, 27, [0, 56, 6], 'back.out(1.7)');
      turn(gem, 12 + i * 4, 43, [0, 274, 0]);
      move(gem, 53 + i * 3, 31, [0, -56, 7], 'power2.in');
      trail(gem, 54 + i * 3, 85 + i * 3, '#ABC8FF', 2);
      move(well, 79 + i * 3, 35, [0, 145, -64], 'power2.in');
    }
    turn(crown.mount, 0, 56, [-7, 4, 97], 'power2.out');
    turn(crown.root, 45, 70, [0, -22, 134]);
    spark(crown.root, 89, [0, 0, 31], '#FFDF65');
  },
    foley(17, 'glass', -4, 0.22, -0.26), foley(34, 'glass', 3, 0.19, 0.33), foley(51, 'glass', 8, 0.16),
    sound(19, 'mythic_star', 1.14), sound(63, 'synergy_link', 0.8), sound(90, 'mythic_sword_draw', 1.17),
    pulse(70, [0, 1, -52], 122, '#5F87FD'), blade(86, 23, 'gold', 13, [-207, 48], [5, 0], [174, -47])),

  // The empty chair rolls into moonlight. The wheels keep going for one
  // more turn after the seat dissolves into white flowers.
  gehrman: act(103, view(0, -32, -12, 35, -2, -33, -36, 27), ({ model, group, floor, move, turn, size, spark }) => {
    const chair = model(0, 184, [-135, floor + 1, -42], [0, 41, 0], 7, 41);
    const seat = group(chair.root);
    const oak = '*#70452E', trim = '*#C3A06B';
    chair.box('#4D2920', [0, 44, 1], [61, 8, 52], seat);
    const back = group(seat, [0, 42, -22], [-13, 0, 0]);
    chair.box('#683423', [0, 33, 0], [58, 64, 5], back);
    chair.cut(oak, [0, 66, 0], [[-31, -8], [-32, 0], [-9, 13], [0, 15], [12, 11], [32, 0], [30, -8]], 6, back);
    for (const side of [-1, 1]) {
      const s = 28 * side;
      chair.rod(oak, [s, 0, 2], [s, 77, 2], 3.5, 2.2, back);
      chair.ball(trim, [s, 76, 2], [3, 5, 3], back);
      chair.rod(trim, [s, 21, 1], [s, 58, 19], 1.8, 2.6, seat);
      chair.rod(oak, [s, 60, -26], [s, 60, 28], 3.2, 3.2, seat);
      chair.rod(oak, [s, 44, 11], [s, 11, 41], 2.2, 2.6, seat);
      chair.box('#241C1E', [s * 0.73, 10, 40], [18, 3, 21], seat);
      chair.rod('*#453737', [s, 9, 39], [s + side * 4, 9, 39], 8, 8, seat);
      const fork = group(chair.root, [side * 37, 37, -4], [0, 90, 0]);
      chair.contact([side * 37, -1, -4], 18, 39, 0.93);
      chair.contact([s + side * 2, 0, 39], 12, 17, 0.84, seat);
      const wheel = group(fork);
      chair.ring('#241F25', [0, 0, 0], 35, 2.8, wheel);
      chair.ring('*#BA9658', [0, 0, side * 2], 31.7, 1.25, wheel);
      chair.rod(trim, [0, 0, -7], [0, 0, 7], 4, 4, wheel);
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 8, x = 33 * Math.cos(a), y = 33 * Math.sin(a);
        chair.rod(j % 2 ? oak : trim, [-x, -y, 0], [x, y, 0], 0.63, 0.63, wheel);
      }
      turn(wheel, 1, 68, [0, 0, -213], 'power2.out');
      turn(wheel, 87, 67, [0, 0, -490], 'power1.inOut');
      move(fork, 92, 63, [side * 129, 44, 21], 'power2.in');
      turn(fork, 99, 67, [0, 11, 0]);
    }
    move(chair.mount, 0, 64, [0, floor + 1, 11], 'power2.out');
    turn(chair.mount, 9, 77, [0, -23, 0]);
    spark(back, 72, [-28, 76, 2], '#D6EBFF', 0.66);
    size(seat, 80, 31, 0.001, 'power2.in');
  },
    foley(18, 'wood', -8, 0.39, 0.27), foley(39, 'wood', -7, 0.28, 0.21), foley(62, 'wood', -10, 0.26, 0.12),
    sound(23, 'card_inspect_flip', 0.56, 0.27), sound(79, 'vfx_shadow', 0.72),
    vapor(1, 78, '#DCE4E6', 41, [-155, -95], [3, -99], [168, -92]), fan(88, 'petal', [1, -68, 12], 90, 131, 171, '#F1EEEA', 19),
    scatter(94, 'feather', [-41, -21], 142, '#BBC9D9', 10, 109)),

  // A silver visor drops between two folded sections of cape. The cape
  // opens as a pair of articulated wings and carries the visor out of shot.
  'meta-knight': act(76, view(0, -19, -6, 33, 5, -12, 4), ({ model, group, move, turn, size, spark }) => {
    const insignia = model(0, 115, [0, 148, -12], [0, 30, 13], 12, 20);
    const mask = group(insignia.root);
    insignia.ball('#110F27', [0, 0, 0], [52, 48, 21], mask);
    for (const sign of [-1, 1]) {
      const metal = sign > 0 ? '*#CFD3E5' : '*#ADBED8';
      insignia.cut(metal, [sign * 27, 24, 17], [[0, 48], [31 * sign, 41], [53 * sign, 17], [51 * sign, 7], [0, -3]], 9, mask);
      insignia.cut(metal, [sign * 27, -25, 16], [[0, -57], [41 * sign, -31], [54 * sign, -3], [3 * sign, -16]], 8, mask);
      insignia.ball('+#FFDC29', [sign * 18, -5, 23], [4, 9, 2], mask);
      const wing = group(insignia.root, [sign * 36, 0, -11], [0, sign * 71, -sign * 58]);
      const edge = [[4, 20], [56, 68], [124, 84], [88, 52], [124, -22], [83, -5], [61, -33], [31, -22], [0, -45]];
      insignia.cut('#33258B', [sign * 61, 20, 2], edge.map(([x, y]) => [sign * x, y]), 4, wing);
      for (const [x, y] of [[121, -17], [59, -35], [5, -44]]) {
        insignia.tube('*#8A73CC', 2, [[sign * 83, 53, 5], [sign * x, 12, 7], [sign * x, y, 4]], wing);
      }
      insignia.gem('*#FFBB4E', [sign * 88, 54, 4], [9, 13, 6], wing);
      turn(wing, 24, 29, [0, sign * 7, sign * 9], 'back.out(1.38)');
      turn(wing, 58, 21, [0, sign * 23, -sign * 37], 'power3.in');
      spark(wing, 51, [sign * 88, 51, 10], '#FFC95D', 0.53);
    }
    insignia.gem('*#ECE9FA', [0, -2, 24], [5, 54, 7], mask);
    move(insignia.mount, 0, 32, [0, -8, 0], 'power3.out');
    turn(insignia.mount, 5, 45, [-5, -9, 0]);
    move(insignia.mount, 58, 37, [121, 145, -121], 'power3.in');
    size(insignia.root, 64, 34, 0.4, 'power2.in');
  },
    foley(23, 'latch', 2, 0.28), foley(46, 'wing', -4, 0.3, 0.22, -0.14),
    sound(24, 'card_place', 0.87), sound(40, 'mythic_wings', 1.15), scatter(72, 'feather', [-41, 12], -132, '#9995E5', 13, 82),
    silk(60, 32, '#F5D385', 13, [-123, -17], [-43, -49], [65, 17], [136, 158])),

  // A swallow flying through three slivers of different skies. Copper,
  // snow and the green light of Elder Blood meet at the edge of its wing.
  ciri: act(75, view(0, 23, -13, 22, -4, 29, -7, 27), ({ model, group, move, turn, trail, spark }) => {
    const bird = model(0, 113, [158, -58, -35], [0, 8, 27], 13, 13);
    bird.cut('*#ECDFD1', [0, 0, 2], [[-54, 5], [-39, 17], [-11, 12], [53, -8], [23, -13], [54, -32], [-31, -3]], 5);
    bird.ball('#0C2326', [-33, 11, 6], [3, 3, 2]);
    for (const sign of [-1, 1]) {
      const wing = group(bird.root, [-3, 3, 0]);
      bird.cut(sign > 0 ? '*#CBEADF' : '#688F8A', [16, 34, sign * 3], [[-24, 0], [-9, 44], [57, 91], [18, 30], [33, 32], [8, 0]], 3, wing);
      for (let j = 0; j < 3; j++) {
        const a = 12 + j * 22;
        turn(wing, a - 11, 11, [-sign * 62, sign * 13, 9], 'sine.in');
        turn(wing, a, 11, [-sign * 133, sign * 6, 21], 'sine.out');
      }
    }
    trail(bird.root, 12, 83, '#BCFCDB', 4);
    move(bird.mount, 0, 35, [29, 21, 21], 'power1.out');
    turn(bird.mount, 7, 39, [37, 0, -15]);
    move(bird.mount, 35, 40, [-182, 38, -63], 'power2.in');
    for (let i = 0; i < 3; i++) {
      const x = 119 - i * 118;
      const shard = model(i * 11, 91 + i * 13, [x, 0, -69], [-6, 73, -13 + i * 6]);
      shard.cut(['#D5824B', '#6B97BC', '#167C65'][i], [0, 0, 0], [[-33, -94], [-22, 89], [36, 109], [24, -77]], 4);
      shard.gem(i === 0 ? '+#FFF3BA' : '+#C8F6FB', [0, 19, 3], [15, 15, 3]);
      for (let j = 0; j < 3; j++) shard.gem('#122332', [12 * j - 12, -42, 4], [13, 38 + 17 * (j % 2), 1]);
      turn(shard.mount, i * 12, 21, [0, -5, -14 + i * 6]);
      turn(shard.root, 32 + i * 15, 25, [0, -91, 0]);
      spark(shard.root, 35 + i * 14, [0, 25, 6], '#83EFCB', 0.67);
    }
  },
    foley(11, 'wing', 4, 0.3, -0.37), foley(29, 'wing', 6, 0.23, 0.22), foley(56, 'ice', 7, 0.14),
    sound(17, 'mythic_wings', 1.38), sound(46, 'mythic_portal', 1.31),
    wire(35, 25, '#AFEBD7', 4, [164, -106], [122, 33], [23, 28], [-98, 21], [-138, -88]),
    scatter(63, 'feather', [-75, 37], 178, '#B6F4DB', 13, 48)),

  // Two pans of a balanced scale. The counter-rotation at each suspension
  // lets the load remain horizontal as the beam tips to opposite verdicts.
  gabriel: act(93, view(0, 12, -9, 28, -2, 5, 26, 19), ({ model, group, turn, move, spark }) => {
    const judge = model(0, 149, [0, 39, -22], [-7, 12, 0], 24, 38);
    judge.ring('*#FFDD6F', [0, 39, 0], 19, 3);
    judge.rod('*#BF8C3A', [0, -121, 0], [0, 33, 0], 4, 2);
    judge.rod('*#AF7133', [-33, 13, 3], [33, 13, 3], 3.2);
    judge.gem('+#FFE38B', [0, -118, 0], [9, 17, 7]);
    const beam = group(judge.root, [0, 0, 0], [0, 0, -5]);
    judge.rod('*#F7C752', [-112, 0, 0], [112, 0, 0], 3.6, 3.6, beam);
    for (const side of [-1, 1]) {
      const pan = group(beam, [side * 95, 0, 0], [0, 0, 5]);
      judge.ring('*#FFE182', [0, 0, 1], 9, 2, pan);
      for (let i = 0; i < 3; i++) {
        const a = Math.PI * 2 * i / 3;
        judge.rod('*#DABE8A', [0, 0, 0], [31 * Math.cos(a), -77, 31 * Math.sin(a)], 0.95, 0.95, pan);
      }
      judge.rod('*#EDB94C', [0, -87, 0], [0, -77, 0], 18, 32, pan);
      const load = judge.gem(side < 0 ? '+#EE242D' : '+#1972FB', [0, -65, 0], [9, 16, 9], pan);
      turn(pan, 15, 37, [0, 0, -22]); turn(pan, 52, 31, [0, 0, 18]);
      turn(load, 6, 72, [0, side * 331, 0]);
      spark(load, side < 0 ? 48 : 79, [0, 0, 7], side < 0 ? '#F35A5A' : '#70BCFF');
      move(load, 79, 45, [0, -259, -15], 'power2.in');
    }
    turn(beam, 15, 37, [0, 0, 22]); turn(beam, 52, 31, [0, 0, -18]);
    move(judge.mount, 84, 37, [0, 243, -65], 'power2.in');
  },
    foley(12, 'chain', -4, 0.23, -0.3), foley(27, 'chain', 1, 0.21, 0.3), foley(69, 'gong', 6, 0.28),
    sound(23, 'clash_standoff', 1.27), sound(73, 'synergy_link', 0.72),
    blade(52, 23, '#FF5846', 13, [-112, -94], [-125, 62], [-62, 131]),
    blade(75, 18, '#60C5FF', 15, [122, -97], [135, 49], [58, 141])),

  // A hovering practice remote checks the first two shots. The last bolt
  // is guided past it. It powers down over the sand as the hilt is cast away.
  'luke-skywalker': act(96, view(0, 16, -14, 33, -2, 24, 4), ({ model, group, move, turn, spark, trail, floor }) => {
    const remote = model(0, 255, [24, 7, 42], [0, -49, -19], 21, 33);
    remote.contact([0, -27, 0], 49, 49, 0.79, remote.mount);
    remote.ball('*#B5B8B8', [0, 0, 0], [27, 27, 27]);
    remote.ring('#4C4D55', [0, 0, 0], 26, 2.3).rotation.x = 1.57;
    const gimbal = group(remote.root);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const gun = group(gimbal, [26 * Math.sin(a), i % 2 ? -7 : 7, 26 * Math.cos(a)], [0, i * 60, 0]);
      remote.rod('#404450', [0, 0, -3], [0, 0, 4], 9, 8, gun);
      remote.ring('*#D6BA83', [0, 0, 4], 6, 1, gun);
      remote.ball('+#F02A1A', [0, 0, 5], [3, 3, 1.5], gun);
    }
    for (const sign of [-1, 1]) remote.rod('*#A19382', [0, sign * 21, 0], [0, sign * 27, 0], 16, 11);
    move(remote.mount, 7, 29, [93, 34, 3], 'power2.out');
    turn(remote.mount, 18, 19, [-4, -78, 4]);
    turn(gimbal, 5, 68, [0, 347, 0]);
    move(remote.mount, 39, 26, [115, -33, -11]);
    move(remote.mount, 68, 29, [89, 39, -33], 'power3.out');
    move(remote.mount, 108, 76, [104, 7, -39]);
    move(remote.mount, 207, 32, [99, floor + 27, 3], 'bounce.out');
    turn(remote.root, 193, 39, [30, 66, -41]);
    for (const t of [33, 62, 86]) spark(gimbal, t, [-9, 4, 18], '#FF3A19', 0.63);
    const pebble = model(35, 183, [-77, floor + 5, -24], [0, 0, 0], 12, 31);
    pebble.contact([0, -12, 0], 32, 28, 0.84, pebble.mount);
    pebble.part(new THREE.DodecahedronGeometry(17), '#996343', [0, 0, 0]).scale.y = 0.75;
    move(pebble.mount, 41, 31, [-71, 3, 3], 'power2.out');
    move(pebble.mount, 78, 28, [-88, 52, -13]);
    turn(pebble.root, 36, 82, [95, 231, 49]);
    move(pebble.mount, 126, 46, [-78, floor, 12], 'power2.in');
    trail(pebble.root, 66, 118, '#53EDB3', 3);
  },
    foley(12, 'servo', 4, 0.23, 0.28), foley(47, 'spark', -3, 0.12, -0.2), foley(75, 'spark', 3, 0.15, 0.21),
    sound(33, 'mythic_laser', 1.64), sound(62, 'mythic_laser', 1.39), sound(86, 'mythic_laser', 1.58),
    wire(35, 9, '#FF2D19', 6, [79, 32], [-166, -27]), wire(62, 11, '#FF5935', 6, [91, -29], [-75, 4], [-178, 113]),
    wire(87, 13, '#F0461C', 7, [88, 38], [-81, 44], [128, 119]), scatter(92, 'spark', [-83, 47, -24], 31, '#7CFF8A', 11, 76)),

  // The purple crystal holds the floor-to-ceiling windows together until
  // lightning finds the edges. Each panel separates on a different hinge.
  'mace-windu': act(81, view(0, -21, -6, 24, 3, -19, 17), ({ model, group, turn, move, size, spark, trail }) => {
    const window = model(0, 127, [0, 0, -63], [0, 21, -3], 12, 28);
    // Each face tiles a real pane. The fissures propagate outwards before
    // the same faces separate, tumble, and let the skyline through.
    const glass = ['#7B8FB0', '#786C99', '#A8A2C0'].map(color => {
      const mat = window.surface(color, { rough: 0.13, metal: 0.34, opacity: 0.29, emissive: '#453B73', emissiveIntensity: 0.35 });
      mat.depthWrite = false;
      return mat;
    });
    for (let j = -3; j <= 3; j++) {
      const frame = group(window.root, [51 * j, 0, j * j * 2], [0, -j * 6, 0]);
      window.box('*#685768', [-25, 0, 0], [3, 276, 5], frame);
      window.box('*#56415A', [0, -64, 0], [51, 4, 4], frame);
      window.box('*#8C6455', [0, 75, 0], [51, 3, 4], frame);
      for (const y of [-102, 106]) {
        window.part(new THREE.PlaneGeometry(50, 64), glass[0]!, [0, y, -1], frame);
      }
      const x0 = Math.sin(j * 7) * 13, y0 = 11 + Math.sin(j * 4) * 27;
      const rim: [number, number][] = [[-25, -64], [25, -64], [25, 8 - 7 * j], [25, 75], [-25, 75], [-25, 15 + j * 6]];
      const failure = 55 + Math.abs(j) * 3;
      for (let i = 0; i < rim.length; i++) {
        const [x1, y1] = rim[i]!, [x2, y2] = rim[(i + 1) % rim.length]!;
        const x = (x0 + x1 + x2) / 3, y = (y0 + y1 + y2) / 3;
        const panel = group(frame, [x, y, -1]);
        const vertices = [x0 - x, y0 - y, 0, x1 - x, y1 - y, 0, x2 - x, y2 - y, 0];
        const triangle = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        triangle.computeVertexNormals();
        window.part(triangle, glass[(i + j + 3) % 3]!, [0, 0, 0], panel);
        const edge = group(panel, [x0 - x, y0 - y, 0.6]);
        edge.scale.setScalar(0.001);
        window.rod('+#B19BE3', [0, 0, 0], [x1 - x0, y1 - y0, 0], 0.74, 0.25, edge);
        size(edge, failure - 13 + (i % 3), 9, 1, 'power1.in');
        const t = failure + (i % 2 ? 3 : 0);
        move(panel, t, 49, [j * 21 + x * 3, y * 3, -154 - 71 * Math.cos(i * 5 + j * 7)], 'power2.out');
        turn(panel, t, 47, [73 + 47 * j, 71 + 67 * i, i % 2 ? -131 : 169]);
      }
      move(frame, 62, 42, [j * 74, -71, -47], 'power2.in');
    }
    turn(window.mount, 6, 59, [-4, -4, 0]);

    // A six-sided quartz with a point at either end. Each sector lifts
    // away from the core under charge, then locks back around the light.
    const crystal = model(2, 108, [0, -17, 26], [3, 0, 16], 14, 23);
    const hues = ['#7443C8', '#421387', '#A269EA'];
    const facets = hues.map(color => crystal.surface(color, {
      metal: 0.23, rough: 0.13, opacity: 0.94, emissive: color, emissiveIntensity: 0.61,
    }));
    for (let i = 0; i < 6; i++) {
      const side = group(crystal.root, [0, 0, 0], [0, i * 60, 0]);
      const petal = group(side);
      const h = 22 + (i % 2) * 8, k = 30 - (i % 2) * 8;
      const a = [-14, -25, 24.25], b = [14, -25, 24.25], c = [14, k, 24.25], d = [-14, h, 24.25];
      const faces = [...a, ...b, ...c, ...c, ...d, ...a, ...d, ...c, 0, 57, 0, ...b, ...a, 0, -49, 0];
      const shell = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
      shell.computeVertexNormals();
      crystal.part(shell, facets[i % 3]!, [0, 0, 0], petal);
      crystal.rod('+#BC88F9', [-14, -25, 24.25], [-14, h, 24.25], 0.57, 0.94, petal);
      crystal.rod('+#EDD5FF', [-14, h, 24.25], [0, 57, 0], 0.92, 0.18, petal);
      const tilt = i % 2 ? -6 : 6;
      move(petal, 23 + i, 19, [0, tilt, 15]);
      turn(petal, 23 + i, 19, [tilt, 0, 0]);
      move(petal, 47, 9, [0, 0, 0], 'power3.in');
      turn(petal, 47, 9, [0, 0, 0], 'power3.in');
    }
    crystal.gem('+#D9AAFF', [0, 0, 0], [11, 42, 11]);
    crystal.gem('+#F9E8FC', [0, 0, 0], [5, 37, 5]);
    turn(crystal.root, 2, 57, [14, 233, -36]);
    move(crystal.mount, 12, 39, [0, 14, 23]);
    spark(crystal.root, 55, [0, 41, 5], '#CCA2FF', 0.83);
    size(crystal.root, 57, 18, 0.44);
    move(crystal.mount, 60, 41, [126, 23, -83], 'power3.inOut');
    trail(crystal.root, 56, 103, '#BD65FF', 7);
  },
    foley(17, 'glass', -5, 0.28), foley(35, 'spark', 5, 0.27, 0.32, -0.25), foley(57, 'glass', 5, 0.3),
    ...discharge(17, 9, '#B27FFC', 0.85, [[-205, 103, 0], [-131, 77, 9], [-136, 55, 9], [-69, 61], [-27, 31, 14]],
      [1, [-98, 109], [-53, 117]], [2, [-144, 33], [-121, -5]]),
    ...discharge(35, 10, '#CD86FB', 1.07, [[188, -65], [121, -33], [111, -58], [71, -11], [32, -19, 13]],
      [1, [140, 8], [103, 35]], [3, [58, 25], [67, 55]]),
    sound(24, 'mythic_thunder', 1.4, 0.26), sound(58, 'mythic_glass', 0.95),
    pulse(58, [0, 23, -11], 134, '#933EE8'), scatter(63, 'shard', [15, 41], 165, 'ice', 16, 179)),
};
