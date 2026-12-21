import * as T from 'three/webgpu';
import { Workshop, box, disc, drum, group, hoop, lathe, lozenge, mesh, pi, repeat, rim, sides, tau, wave } from './Workshop';
import { rivet } from './hardware';
import { preferences } from '../../../engine/preferences';

/** An alcove just inside the archive door. A broad instrument dial behind the pedestal
 * keeps its silhouette even when a phone narrows the lens. Sizes are in cabinet units. */
export function rotunda(k: Workshop) {
  const door = group(k.root, 0, -.415, -2.36);
  const casing = k.alloy('#11161c', .66, .56);
  const edge = k.alloy('#5d4b38', .85, .56);
  const dark = k.alloy('#090e14', .46, .63);
  const moon = k.flat(k.light, .73);
  const glass = k.flat(k.shade, .25);
  // Raked brass pilasters flank a recessed, tinted disc.
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const col = group(door, s * (2.76 + i * .62), 0, -.27);
      box(col, dark, .616, 12, .33);
      box(col, casing, .581, 12, .495);
      box(col, edge, .035, 12, .52, -s * .246);
      box(col, casing, .041, 12, .531, -s * .192);
      for (let j = 0; j < 10; j++) {
        const y = (j - 4) * .64;
        box(col, dark, .496, .565, .064, .035 * s, y, .263, 0);
        box(col, casing, .48, .546, .064, .035 * s, y, .276, .01);
        box(col, edge, .261, .063, .065, .035 * s, y + .026, .32, .01);
        box(col, dark, .186, .037, .021, .035 * s, y + .026, .355, 0);
      }
    }
  }
  disc(door, dark, 2.77, .122, 0, 0, -.09, 112);
  disc(door, glass, 2.34, .08, 0, 0, .001, 128);
  const halo = k.wash(door, k.light, 5.02, 0, 0, .13, .61);
  const dial = k.pivot(k.root, 0, -.415, -2.36);
  for (const [r, t, f] of [
    [2.77, .072, edge], [2.67, .07, casing], [2.59, .019, k.bronze],
    [2.476, .086, casing], [2.35, .034, edge], [2.29, .018, k.gold], [2.23, .013, moon],
    [2.06, .009, k.gold], [1.996, .032, casing], [1.912, .009, edge], [1.866, .008, k.bronze],
  ] as const) hoop(door, f, r, t, 0, 0, .114);
  repeat(120, (a, i) => {
    const major = i % 5 === 0, tick = major ? .098 : .048;
    box(dial, major ? k.bright : edge, major ? .028 : .014, tick, .018, -2.145 * Math.sin(a), 2.145 * Math.cos(a), .148, 0).rotation.z = a;
  });
  repeat(12, (a, i) => {
    const collar = group(door);
    collar.rotation.z = a;
    const slit = hoop(collar, moon, 2.403, .021, 0, 0, .174, pi / 8);
    slit.rotation.z = .066;
    box(collar, edge, .195, .267, .137, 0, 2.482, .163, .026);
    box(collar, casing, .159, .248, .149, 0, 2.482, .18, .014);
    rivet(k, collar, 0, 2.5, .257, .048);
    const guide = group(dial);
    guide.rotation.z = a;
    lozenge(guide, i % 3 === 0 ? k.bright : k.bronze, .04, .078, 0, 1.976, .187);
  });
  for (const s of sides) {
    const arc = hoop(door, moon, 1.759, .008, 0, 0, .183, 1.5);
    arc.rotation.z = s * pi / 2 - .75;
    lozenge(door, k.bright, .058, .103, 1.751 * s, 0, .197);
  }
  const lamp = k.wash(door, k.light, 3.8, 0, 1.76, .352, .22);
  lamp.scale.y = .39;
  // A pair of narrow, diffused beams through the opening at the top of the case.
  const mask = k.canvas(256, 256, g => {
    const ramp = g.createLinearGradient(0, 0, 0, 256);
    ramp.addColorStop(0, '#ffffff00');
    ramp.addColorStop(.105, '#ffffff72');
    ramp.addColorStop(.46, '#ffffff3d');
    ramp.addColorStop(1, '#ffffff00');
    g.fillStyle = ramp;
    for (let i = 0; i < 80; i++) {
      const start = 128 + 36 * Math.sin(i * 2.441), step = i / 80;
      g.beginPath();
      g.globalAlpha = .25 + .22 * Math.cos(i * 17);
      g.moveTo(start, 0);
      g.lineTo(step * 256, 256);
      g.lineTo(step * 256 + 8, 256);
      g.lineTo(start + 3, 0);
      g.fill();
    }
  });
  const shafts = k.keep(new T.MeshBasicMaterial({
    map: mask, color: k.light, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
  }));
  const air = k.pivot(k.root, 0, 1.77, -1.546);
  for (const s of sides) {
    const beam = mesh(air, shafts, new T.PlaneGeometry(1.09, 3.04), s * .55, -1.43);
    beam.rotation.z = .18 * s;
  }
  const light = k.wash(door, k.light, 3.2, 0, -1.035, .373, .84);
  light.scale.y = .55;
  const tint = (ink: string, beam: string) => {
    k.lacquer.color.set(ink).multiplyScalar(.31);
    k.lamp.color.set(beam).multiplyScalar(2.1);
    moon.color.set(beam).multiplyScalar(.73);
    shafts.color.set(beam);
    glass.color.set(ink).multiplyScalar(.25);
    for (const plane of [halo, lamp, light, pool]) plane.material.color.set(beam);
    mote.color.set(beam);
  };
  k.animate((t, move, arrival) => {
    dial.rotation.z = .133 * Math.sin(t * .23) + (1 - arrival) * .34 + move * .09;
    halo.material.opacity = .43 + .08 * wave(t * 1.72) + .11 * move;
    air.rotation.z = -.12 + .053 * Math.sin(t * .66) + .099 * move;
    shafts.opacity = .24 + move * .14 + .21 * (1 - arrival);
  });

  // Grooved circular plinth. The narrow lips catch the same soft boxes as the menu keys.
  const table = group(k.root, 0, -1.222);
  drum(table, dark, 1.906, .19, 0, -.461, 0, 1.87, 112);
  lathe(table, casing, [[1.89, -.416], [1.94, -.39], [1.94, -.338], [1.93, -.33], [1.82, -.283], [1.723, -.253], [1.723, -.17], [1.61, -.14]], 0, 0, 0, 112);
  drum(table, k.bronze, 1.789, .063, 0, -.182, 0, 1.81, 112);
  drum(table, k.black, 1.802, .126, 0, -.105, 0, 1.769, 112);
  drum(table, edge, 1.749, .043, 0, -.045, 0, 1.722, 112);
  drum(table, k.lacquer, 1.679, .041, 0, -.02, 0, 1.625, 112);
  rim(table, k.bronze, 1.916, .021, -.389);
  rim(table, k.gold, 1.802, .017, -.19);
  rim(table, k.bright, 1.753, .016, -.022);
  rim(table, k.lamp, 1.684, .011, -.014);
  rim(table, k.bronze, 1.594, .009, .001);
  rim(table, k.gold, 1.456, .01, .001);
  repeat(96, (a, i) => {
    const col = group(table);
    col.rotation.y = a;
    box(col, i % 8 === 0 ? k.bronze : casing, .056, .073, .034, 0, -.104, 1.785, 0);
    box(col, i % 4 === 0 ? k.bright : k.bronze, .019, .008, .062, 0, 0, 1.531, 0);
    if (i % 8 === 0) {
      box(col, k.bronze, .132, .178, .117, 0, -.118, 1.797, .02);
      rivet(k, col, 0, -.112, 1.859, .036);
    }
  });
  const shadow = k.wash(table, '#000000', 3.3, 0, .008, 0, 1, true);
  shadow.rotation.x = -pi / 2;
  shadow.scale.y = .79;
  const pool = k.wash(table, k.light, 3.02, 0, .005, -.89, .5);
  pool.rotation.x = -pi / 2;
  pool.scale.y = .33;

  // Sparse drifting motes facing the lens, in a single draw.
  const star = k.canvas(32, 32, ctx => {
    const radial = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    radial.addColorStop(0, '#fff'); radial.addColorStop(.24, '#ffffffaa'); radial.addColorStop(1, '#ffffff00');
    ctx.fillStyle = radial; ctx.fillRect(0, 0, 32, 32);
  });
  const mote = k.keep(new T.MeshBasicMaterial({ map: star, color: k.light, transparent: true, opacity: .88, depthWrite: false, blending: T.AdditiveBlending }));
  const cloud = k.pivot(k.root, 0, 0, -.25);
  const noise = (v: number) => .5 + .5 * Math.sin(v * 47.73 + Math.cos(v) * 16.86);
  repeat(84, (a, i) => {
    const r = 1 + 1.93 * noise(i), w = .01 + .042 * noise(i + 7) ** 3;
    mesh(cloud, mote, new T.PlaneGeometry(w, w), r * Math.sin(a), r * Math.cos(a), noise(i + 33) * 1.76 - 1.11);
  });
  k.animate(t => {
    cloud.rotation.z = t * tau / 126;
    cloud.position.y = .163 * Math.sin(t * .66);
    mote.opacity = .88 * preferences.graphics.particles / 100;
  });
  return tint;
}
