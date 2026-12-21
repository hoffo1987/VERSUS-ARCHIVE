import * as T from 'three/webgpu';
import { type Workshop, type XY, ball, box, cut, disc, drum, ease, group, hoop, horn, lozenge, mesh, pi, pipe, repeat, rim, rod, sides, tau, wave } from './Workshop';
import { preferences } from '../../../engine/preferences';
import { keyhole, rivet, tiers } from './hardware';

// Enamel and visor light for each boss. Keys survive a change of menu order.
const colours: Record<string, readonly [number, number]> = {
  saitama: [0xd69427, 0xffb534],
  'dio-brando': [0x568b50, 0xaaff69],
  thanos: [0x835aa9, 0xff4ede],
  'madara-uchiha': [0x9b2844, 0xff3229],
  goku: [0x375ca1, 0xff7528],
  sans: [0x4387ae, 0x54f2ff],
};

/** An empty sentinel's helm. The charcoal visor is made from fluted cheek guards
 * over a single eye slit. The two horns curve back behind the brow. */
export function warden(k: Workshop) {
  const b = k.root;
  const dusk = k.alloy('#272335', .78, .317);
  const blade = k.alloy('#835aa9', .798, .275);
  const fire = k.flat('#ff4ede', 4.38);
  let enamel: string | null = null;
  const eyes: T.MeshBasicMaterial[] = [];
  const bone = k.alloy('#ead6ac', .282, .332);
  tiers(k, b, .817, -1.216);
  // Seven sockets in the front edge mark the number of allies already placed.
  for (let i = 0; i < 7; i++) {
    const angle = (i - 3) * .278;
    const jewel = k.pivot(b, .785 * Math.sin(angle), -1.087, .785 * Math.cos(angle));
    jewel.rotation.y = angle;
    lozenge(jewel, fire, .055, .052, 0, 0, .002);
    k.animate(() => { jewel.visible = k.result !== null && i < k.result; });
  }
  drum(b, k.black, .371, .442, 0, -.8, 0, .264);
  const helm = k.pivot();
  ball(helm, dusk, .874, 0, .097, 0, 1.095, .888);
  pipe(helm, k.gold, .035, [[0, .315, .771], [0, .709, .62], [0, 1.026, .236], [0, 1.045, -.192], [0, .72, -.61], [0, .234, -.773]]);
  const nape = group(helm, 0, .163, -.771);
  nape.rotation.y = pi;
  disc(nape, k.bronze, .311, .097);
  disc(nape, dusk, .263, .102);
  lozenge(nape, k.gold, .117, .244, 0, 0, .061);
  lozenge(nape, blade, .091, .198, 0, 0, .089);
  lozenge(nape, fire, .03, .084, 0, 0, .114);
  const band = group(helm, 0, .208);
  band.scale.z = .924;
  rim(band, k.bronze, .869, .042, 0);
  rim(band, k.gold, .868, .019, .106);
  for (const s of sides) {
    const pauldron = group(helm);
    pauldron.rotation.y = s * pi / 2;
    disc(pauldron, k.gold, .357, .115, 0, .145, .839);
    disc(pauldron, blade, .303, .128, 0, .145, .86);
    horn(helm, bone, [[.878 * s, .144, 0], [1.176 * s, .278, 0], [1.35 * s, .683, -.045], [1.238 * s, 1.105, -.145], [1.093 * s, 1.408, -.096]], [.253, .203, .149, .061, .003]);
    rod(helm, k.gold, .256, [.927 * s, .154, 0], [1.037 * s, .205, .003], .228, 32);
    rod(helm, k.bronze, .225, [1.073 * s, .217, 0], [1.103 * s, .24, 0], .213, 32);
    rod(helm, k.gold, .178, [1.293 * s, .47, -.021], [1.307 * s, .504, -.023], .169, 32);
    const side = group(helm, .045 * s, .019, .863);
    side.rotation.y = s * .298;
    const plate = (f: T.Material, pts: XY[], z: number, d = .069) => cut(side, f, pts.map(([x, y]) => [x * s, y]), d, 0, 0, z, .016);
    plate(k.black, [[0, -.281], [.683, -.13], [.786, .283], [0, .285]], -.031);
    plate(fire, [[.059, -.039], [.565, .119], [.471, .001], [.154, -.095]], .037, .018);
    plate(blade, [[0, .03], [.099, .288], [.821, .305], [.615, .147]], .063);
    plate(k.gold, [[.01, .035], [.809, .266], [.674, .194], [.064, .016]], .126, .013);
    plate(dusk, [[.089, -.146], [.589, -.053], [.671, .08], [.699, -.432], [.424, -.875], [.121, -.685]], .014);
    plate(blade, [[.155, -.197], [.582, -.102], [.458, -.684], [.223, -.609]], .077);
    for (let i = 0; i < 3; i++) {
      const x = .237 + i * .122;
      plate(k.black, [[x, -.26 + i * .012], [x + .046, -.25 + i * .012], [x + .023, -.449 - i * .061], [x - .014, -.427 - i * .054]], .119, .012);
    }
    pipe(side, k.gold, .021, [[s * .708, .149, .028], [s * .707, -.429, .04], [s * .428, -.867, .043]]);
    rivet(k, side, s * .64, .232, .13, .033);
    const glare = k.wash(helm, '#ff1ba4', .762, .396 * s, .031, 1.018, 1.09);
    eyes.push(glare.material);
    glare.scale.y = .206;
    glare.rotation.z = s * .286;
    k.animate((t, m, _, action) => {
      const gaze = Math.sin(pi * ease((action - .27) / .61));
      glare.material.opacity = .412 + .57 * wave(t * 3.54) + .74 * m + 1.53 * gaze * preferences.graphics.flashes / 100;
    });
    for (let i = 0; i < 3; i++) {
      const fluke = group(helm, .622 * s, -.193 - i * .193, -.03 - i * .044);
      fluke.rotation.z = .297 * s;
      cut(fluke, i % 2 ? blade : dusk, [[0, 0], [.318 * s, .027], [.501 * s, -.556], [0, -.394]], .412);
      pipe(fluke, k.bronze, .018, [[.318 * s, .042, .225], [.408 * s, -.231, .225], [.508 * s, -.546, .225]]);
    }
  }
  cut(helm, k.gold, [[0, 1.144], [-.143, .211], [-.064, -.288], [-.108, -.498], [0, -.638], [.108, -.498], [.064, -.288], [.143, .211]], .125, 0, 0, .953);
  lozenge(helm, k.black, .178, .349, 0, .36, 1.041);
  lozenge(helm, blade, .141, .295, 0, .36, 1.068);
  lozenge(helm, fire, .055, .162, 0, .36, 1.089);
  k.glint(helm, -.099, .461, 1.101, .438, 1.741);
  k.animate((t, m, _, action) => {
    if (k.boss !== enamel) {
      enamel = k.boss;
      const [paint, light] = colours[enamel ?? 'thanos'] ?? colours.thanos!;
      blade.color.setHex(paint);
      fire.color.setHex(light).multiplyScalar(4.38);
      for (const eye of eyes) eye.color.setHex(light);
    }
    const wake = ease((action - .088) / .31) - ease((action - .405) / .35);
    helm.position.y = .054 * Math.sin(t * 1.783) + m * .117 - .106 * wake;
    helm.rotation.set(-.095 + .046 * Math.cos(t * 1.66) + m * .117 + .351 * wake, .083 + .125 * Math.sin(t * 1.164), 0);
  });
}

/** Three independent turntables. The middle ring aligns its lock under the illuminated key. */
export function cipher(k: Workshop) {
  const b = k.root;
  const enamel = k.alloy('#0e6f80', .564, .293);
  const stand = k.pivot();
  tiers(k, b, .846, -1.216);
  rim(b, k.lamp, .614, .015, -.977);
  for (let i = 0; i < 7; i++) {
    const socket = group(b);
    socket.rotation.y = (i - 3) * .286;
    disc(socket, k.gold, .075, .09, 0, -1.079, .803);
    disc(socket, k.black, .064, .095, 0, -1.079, .818);
    const light = k.pivot(socket, 0, -1.079, .864);
    ball(light, k.lamp, .048, 0, 0, 0, 1, .54);
    k.animate((t, _, __, action) => {
      light.visible = k.result === null ? i < 1 + (t * 1.96 + 7 * ease(action)) % 8 : i < k.result;
    });
  }
  for (let j = -1; j <= 1; j++) {
    const layer = k.pivot(stand, 0, .568 * j, 0);
    for (let i = -1; i <= 1; i++) for (let z = -1; z <= 1; z++) {
      const tile = group(layer, i * .568, 0, z * .568);
      box(tile, k.black, .559, .557, .558, 0, 0, 0, .056);
      for (const s of sides) for (let d = 0; d < 3; d++) {
        const axis = [i, j, z][d];
        if (axis !== s) continue;
        const face = group(tile);
        if (d === 0) face.rotation.y = s * pi / 2;
        if (d === 1) face.rotation.x = -s * pi / 2;
        if (d === 2 && s < 0) face.rotation.y = pi;
        box(face, k.gold, .508, .508, .041, 0, 0, .285, .017);
        box(face, (i + j + z) % 2 === 0 ? k.lacquer : enamel, .462, .462, .048, 0, 0, .291, .018);
        if (j === 0 && (d === 2 ? i : z) === 0 && d !== 1) keyhole(k, face, .194, 0, 0, .323);
        else if (i === 0 || j === 0 || z === 0) {
          lozenge(face, k.bright, .111, .154, 0, 0, .326, .012);
          lozenge(face, k.lamp, .073, .112, 0, 0, .341, .012);
        } else {
          hoop(face, k.bright, .114, .009, 0, 0, .321);
          disc(face, k.jewel, .079, .014, 0, 0, .325, 8);
        }
      }
    }
    k.animate((t, m, _, action) => {
      const u = t / 4.36 + (j + 1) * .331;
      const step = Math.floor(u) + ease((u % 1) * 4.66);
      const open = ease((action - .129 - .056 * j) / .258) - ease((action - .668) / .32);
      layer.rotation.y = (j === 0 ? -1 : 1) * (step * (1 - open) + Math.round(step) * open) * pi / 2 + (j === 0 ? m * pi / 2 : 0);
      layer.position.y = j * (.568 + .163 * open);
    });
  }
  const keylight = k.wash(stand, k.light, 1.02, 0, 0, .986);
  k.animate((t, m, _, action) => {
    const unlock = Math.sin(pi * ease((action - .2) / .71));
    keylight.material.opacity = unlock * .986 * preferences.graphics.flashes / 100;
    stand.position.y = .207 + .074 * Math.sin(t * 1.917) + .092 * m;
    stand.rotation.set(.157 - .14 * unlock, .017, -.082 + .052 * Math.sin(t * .953));
  });
}

/** A miniature landscape and an armillary showing the three lives. */
export function odyssey(k: Workshop) {
  const b = k.root;
  const basalt = k.alloy('#21212c', .41, .648);
  const lava = k.flat('#ff5328', 3.04);
  const blade = k.alloy('#e8efff', .884, .201);
  k.foot(b, 3.051, 3.056);
  for (let i = 0; i < 2; i++) {
    const path = k.pivot(b, 0, -.061, -.237);
    const r = 1.392 - i * .156;
    hoop(path, i ? k.gold : k.bronze, r, i ? .028 : .049);
    hoop(path, i ? k.bronze : k.bright, r - .061, .011);
    repeat(24, (a, n) => {
      const tick = group(path);
      tick.rotation.z = a;
      if (n % 4 === 0) {
        disc(tick, k.bronze, .081, .094, 0, r);
        ball(tick, i === 1 ? k.bright : lava, .045, 0, r, .051);
      } else box(tick, k.gold, .024, .141, .018, 0, r - .024, 0, .003);
    });
    k.animate((t, m, _, action) => {
      const spin = m + tau * ease((action - .074 * i) / .85);
      path.rotation.set(i ? -.323 : .124, (i ? .607 : -.425) + .094 * Math.sin(t * 1.392), t * (i ? .137 : -.118) + (i ? spin : -spin));
    });
  }
  const ridge = group(b);
  drum(ridge, k.bronze, 1.21, .094, 0, -1.162, 0, 1.17);
  drum(ridge, basalt, 1.173, .157, 0, -1.067, 0, .881);
  rim(ridge, k.gold, 1.193, .018, -1.136);
  for (let i = 0; i < 29; i++) {
    const a = 2.39996 * i, d = Math.sqrt(i / 28) * .989;
    const ore = mesh(ridge, i % 4 === 1 ? k.iron : basalt, new T.DodecahedronGeometry(.224 + (1 - d) * .283), Math.sin(a) * d, -.963 + Math.cos(i * 13.53) * .044, Math.cos(a) * d);
    ore.rotation.set(i * .411, i * .493, i * .154);
    ore.scale.y = .7 + 1.285 * (1 - d);
  }
  for (const s of sides) {
    pipe(ridge, lava, .018, [[.058 * s, -.211, .113], [.325 * s, -.63, .346], [.283 * s, -.707, .686], [.677 * s, -.903, .803]]);
    const gleam = k.wash(ridge, '#ff4a14', .973, .367 * s, -.731, .781, .819);
    gleam.scale.y = .46;
  }
  const sword = k.pivot(b, -.054, -.346, .044);
  sword.rotation.set(.016, .143, -.178);
  cut(sword, blade, [[-.106, -.153], [-.128, .896], [-.176, 1.092], [.176, 1.092], [.128, .896], [.106, -.153]], .065);
  cut(sword, k.iron, [[0, -.16], [-.093, .912], [0, 1.051], [.093, .912]], .021, 0, 0, .054);
  lozenge(sword, lava, .022, .458, 0, .485, .08);
  cut(sword, k.gold, [[-.563, 1.17], [-.226, 1.078], [0, 1.123], [.226, 1.078], [.563, 1.17], [.475, 1.027], [.173, .982], [0, .873], [-.173, .982], [-.475, 1.027]], .121);
  drum(sword, k.lacquer, .062, .509, 0, 1.352);
  for (let i = 0; i < 6; i++) rim(sword, k.gold, .067, .012, 1.153 + i * .076).rotation.y = .234;
  ball(sword, k.gold, .108, 0, 1.611);
  lozenge(sword, k.bronze, .119, .182, 0, 1.044, .096);
  lozenge(sword, lava, .073, .121, 0, 1.044, .125);
  k.glint(sword, -.359, 1.119, .095, .517, 2.38);
  for (let i = -1; i < 2; i++) {
    const gem = group(b, .272 * i, -1.056, 1.121 - .033 * Math.abs(i));
    disc(gem, k.gold, .104, .11);
    disc(gem, k.lacquer, .078, .115);
    const life = k.pivot(gem, 0, 0, .062);
    ball(life, lava, .071, 0, 0, 0, .985, .486);
    k.animate(() => { life.visible = k.result === null || k.result >= i + 2; });
  }
  const flare = k.wash(b, '#ff7b32', 1.936, 0, -.19, .079, .808);
  for (let i = 0; i < 11; i++) {
    const spark = k.pivot(b, Math.sin(i * 2.7) * 1.038, 0, Math.cos(i * 1.7) * .423);
    const ember = mesh(spark, lava, new T.OctahedronGeometry(.018 + (i % 3) * .008));
    ember.scale.y = 1.722;
    k.animate((t, _, __, action) => {
      const phase = (t * .176 + i * .197 + ease((action - .244) / .759)) % 1;
      spark.visible = i < 11 * preferences.graphics.particles / 100;
      spark.position.y = -.792 + phase * 1.86;
      spark.position.x = Math.sin(i * 2.7) * 1.038 + .13 * Math.cos(t * 1.957 + i);
      spark.scale.setScalar(Math.sin(phase * pi));
    });
  }
  k.animate((t, m, _, action) => {
    const lift = ease((action - .197) / .307) - ease((action - .554) / .277);
    sword.position.set(-.054 + .042 * lift, -.346 + .234 * lift, .044);
    sword.rotation.z = -.178 + .077 * lift;
    flare.material.opacity = .692 + .174 * wave(t * 4.13) + m * .286 + lift * .877 * preferences.graphics.flashes / 100;
  });
}
