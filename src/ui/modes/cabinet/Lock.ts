import { Workshop, box, cut, disc, drum, ease, group, hoop, lozenge, pi, repeat, sides, tau } from './Workshop';

/** The invitation lock belongs to the archive, before the room has a format.
 * Only the number of characters is sent to the dial. Five lights mean the
 * visitor can try the combination. Only the server can admit a seat. */
export function lock(k: Workshop) {
  const block = group(k.root, 0, -.37);
  k.foot(k.root, 3.48, 1.65);
  box(block, k.bronze, 2.48, 1.68, .908, 0, 0, 0, .147);
  box(block, k.gold, 2.46, 1.657, .961, 0, 0, 0, .136);
  box(block, k.lacquer, 2.308, 1.533, 1.005, 0, 0, 0, .122);
  box(block, k.bright, 2.171, 1.424, 1.024, 0, 0, 0, .097);
  box(block, k.tone, 2.135, 1.39, 1.038, 0, 0, 0, .091);

  // The shackle is continuous steel, with collars sunk into the brass housing.
  const shackle = k.pivot(k.root, 0, .873);
  hoop(shackle, k.steel, .672, .167, 0, 0, 0, pi);
  for (const s of sides) {
    const x = .672 * s;
    drum(shackle, k.steel, .167, .487, x, -.2435);
    for (const y of [-.182, -.216]) drum(shackle, k.iron, .169, .014, x, y);
    drum(k.root, k.bronze, .288, .08, x, .474);
    drum(k.root, k.bright, .253, .045, x, .529);
    drum(k.root, k.black, .212, .032, x, .555);
    for (const y of [-.525, .525]) {
      const pin = group(block, s * .907, y, .527);
      disc(pin, k.bronze, .081, .023);
      disc(pin, k.bright, .063, .031, 0, 0, .012);
      box(pin, k.bronze, .096, .018, .008, 0, 0, .028, .003).rotation.z = s * .54;
    }
    for (let i = 0; i < 3; i++) {
      box(block, k.bronze, .396 - .072 * i, .044, .017, .804 * s, .23 - .118 * i, .526, .007);
      box(block, k.bright, .396 - .072 * i, .018, .015, .804 * s, .23 - .118 * i, .535, .004);
    }
    lozenge(block, k.gold, .059, .082, .804 * s, -.161, .53);
    // The archive slashes are visible through a full turn.
    box(block, k.bright, .118, .578, .041, s * .126, 0, -.539, .012).rotation.z = .31;
  }
  hoop(block, k.gold, .515, .023, 0, 0, -.535);

  const hub = group(block, 0, .121, .536);
  disc(hub, k.black, .573, .096);
  hoop(hub, k.bright, .555, .026, 0, 0, .048);
  const dial = k.pivot(hub, 0, 0, .071);
  disc(dial, k.gold, .517, .079);
  disc(dial, k.lacquer, .496, .084);
  repeat(40, (angle, i) => {
    const notch = group(dial);
    notch.rotation.z = angle;
    const major = i % 4 === 0;
    box(notch, major ? k.bright : k.gold, major ? .031 : .01, major ? .088 : .048, .012,
      0, major ? .438 : .45, .05, .003);
  });
  lozenge(dial, k.lamp, .035, .06, 0, .437, .065);
  disc(hub, k.bright, .371, .08, 0, 0, .124);
  hoop(hub, k.bronze, .321, .011, 0, 0, .166);
  disc(hub, k.black, .134, .027, 0, .079, .168);
  cut(hub, k.black, [[-.057, .028], [-.119, -.209], [.119, -.209], [.057, .028]], .012, 0, 0, .174, .003);
  k.glint(hub, .219, .288, .184, .347, 1.01);
  k.glint(shackle, -.396, .48, .135, .37, 3.29);

  box(block, k.black, 1.416, .209, .044, 0, -.539, .535, .046);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * .267;
    box(block, k.gold, .191, .128, .02, x, -.539, .565, .025);
    box(block, k.iron, .16, .096, .02, x, -.539, .572, .017);
    const pin = k.pivot(block, x, -.539, .588);
    box(pin, k.lamp, .158, .098, .017, 0, 0, 0, .014);
    k.wash(pin, k.light, .45, 0, 0, .023, .34);
    k.animate(() => { pin.visible = i < (k.result ?? 0); });
  }

  let previous = 0, position = 0;
  k.animate((t, engage, arrival, action) => {
    const target = k.result ?? 0;
    const elapsed = t - previous;
    previous = t;
    position += (target - position) * (elapsed > 0 && arrival >= 1 ? 1 - Math.exp(-14 * elapsed) : 1);
    dial.rotation.z = -position * tau / 10 + tau * ease(action) + (1 - arrival) * 1.14;
    shackle.position.y = .873 + .027 * engage + .081 * Math.sin(ease(action) * pi) ** 2;
  });
}
