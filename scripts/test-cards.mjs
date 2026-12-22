#!/usr/bin/env node
/**
 * Cards that come apart, without a GPU. Every cut must give back the whole slab, with no gap and no overlap; every
 * flight must leave from the card the player is looking at, put each piece exactly home, and place the pieces by the
 * clock alone: hit-stop, slow motion and a dropped frame may ask it for any instant, in any order. Then every nature is
 * flown for real to every slot, on a computer, on a phone held upright and just after an entrance, while the camera is
 * still coming back: it must stay in the picture, over the table, and leave the slab lying straight in its slot. In a
 * duel every way of breaking must start from the whole slab and give it back whole, in its seat; the final swap must
 * leave each card in the other's seat, and the reroll nothing.
 *
 *   node scripts/test-cards.mjs [flight...]
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const only = process.argv.slice(2);
const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (name) => server.ssrLoadModule('/src/' + name + '.ts');

/** Whatever a choreography asks of the effects: answers to every name, does nothing. */
const nothing = new Proxy(function () {}, {
  get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? function* () {} : key === 'then' ? undefined : nothing,
  set: () => true, apply: () => nothing, construct: () => nothing,
});
const partly = (real) => new Proxy(real, { get: (o, key) => key in o ? o[key] : key === 'then' ? undefined : nothing });
const uniform = (value) => ({ value });

try {
  const THREE = await server.ssrLoadModule('three/webgpu');
  const { cutOf, FRONT, BACK, MAX_PIECES, lineThrough } = await load('vfx/cards/cuts');
  const { Double, newFrame, copyFrame, lensFrame } = await load('vfx/cards/Double');
  const { slotCenter } = await load('engine/layout');
  const roster = JSON.parse(readFileSync(new URL('../src/data/roster.json', import.meta.url), 'utf8'));
  const people = Array.isArray(roster) ? roster : roster.characters ?? Object.values(roster);
  const natures = [...new Set(people.map((c) => c.vfx.archetype))];
  /** What a slab is to those who take it apart. */
  const slabOf = (spec) => ({
    spec, body: new THREE.Group(), group: new THREE.Group(), standIn: false,
    portraitNode: uniform(new THREE.Texture()), depthNode: uniform(new THREE.Texture()),
    prints: { plaque: new THREE.Texture(), footer: new THREE.Texture(), back: new THREE.Texture() },
    portraitRepeat: uniform(new THREE.Vector2(1, 1)), portraitOffset: uniform(new THREE.Vector2(0, 0)),
    portraitFill: uniform(0), portraitGlow: uniform(1), dim: uniform(0), caseLight: uniform(0.6), boost: uniform(1),
    setHover() {}, sweep() {}, pulse() {}, setDim() {},
  });

  /* ── cuts ───────────────────────────────────────────────────── */
  const solid = (geometry, count) => {
    const at = geometry.getAttribute('position');
    const own = geometry.getAttribute('piece');
    const index = geometry.getIndex();
    const total = new Float64Array(count);
    const n = index ? index.count : at.count;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let k = 0; k < n; k += 3) {
      const ids = [0, 1, 2].map((j) => index ? index.getX(k + j) : k + j);
      ids.forEach((id, j) => v[j].fromBufferAttribute(at, id));
      total[own.getX(ids[0])] += v[0].dot(v[1].cross(v[2])) / 6;
    }
    return total;
  };
  const cuts = [
    { kind: 'whole', count: 3 },
    { kind: 'tiles', cols: 1, rows: 26 }, { kind: 'tiles', cols: 8, rows: 13 }, { kind: 'tiles', cols: 16, rows: 26 },
    { kind: 'hex', size: 0.1 }, { kind: 'hex', size: 0.06 },
    { kind: 'chop', lines: [lineThrough([-0.5, -0.4], [0.5, 0.3])] },
    { kind: 'chop', lines: [lineThrough([-0.5, -0.4], [0.5, 0.3]), lineThrough([-0.5, 0.5], [0.5, -0.1]), lineThrough([0.1, -0.8], [0, 0.8])] },
    { kind: 'shards', at: [0.1, 0.2], spokes: 18, seed: 3 }, { kind: 'shards', at: [-0.48, -0.75], spokes: 26, seed: 11 },
  ];
  let checked = 0;
  for (const rarity of ['common', 'rare', 'epic', 'mythic']) {
    const whole = solid(cutOf(rarity, { kind: 'whole', count: 1 }).geometry, 1)[0];
    assert.ok(whole > 0, rarity + ': the whole slab is inside out');
    for (const spec of cuts) {
      const name = rarity + ' ' + JSON.stringify(spec);
      const cut = cutOf(rarity, spec);
      assert.ok(cut.pieces.length > 0 && cut.pieces.length <= MAX_PIECES, name + ': ' + cut.pieces.length + ' pieces');
      const each = solid(cut.geometry, cut.pieces.length);
      each.forEach((volume, i) => {
        const wanted = cut.pieces[i].area * (FRONT - BACK);
        assert.ok(volume > 0 && Math.abs(volume - wanted) < 1e-3 * whole, `${name}: piece ${i} is not closed (${volume} for ${wanted})`);
      });
      const copies = spec.kind === 'whole' ? spec.count : 1;
      const sum = each.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - whole * copies) < 2e-3 * whole, `${name}: the pieces make ${(sum / whole / copies).toFixed(4)} of the slab`);
      checked++;
    }
  }
  console.log('cuts', checked, 'closed and complete');

  /* ── flights ────────────────────────────────────────────────── */
  const dir = new URL('../src/vfx/cards/flights/', import.meta.url);
  const names = readdirSync(dir).map((f) => f.replace(/\.ts$/, '')).filter((n) => n !== 'kit' && n !== 'index' && (!only.length || only.includes(n)));
  if (!only.length) {
    const { flightOf } = await load('vfx/cards/flights/index');
    const known = new Set(natures.map(flightOf));
    assert.equal(known.size, natures.length, 'natures that share a flight: ' + natures.length + ' natures, ' + known.size + ' flights');
  }

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 120);
  camera.position.set(0, 10.9, 9.9);
  camera.lookAt(0, 0, 0.2);
  camera.updateMatrixWorld(true);
  const from = newFrame();
  from.p.set(0, 1.6, 0.1);
  from.q.setFromEuler(new THREE.Euler(-0.82, 0, 0));
  from.s = 1.48;
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const report = [];

  for (const name of names) {
    const module = await load('vfx/cards/flights/' + name);
    const flight = Object.values(module).find((v) => v && typeof v.pose === 'function' && typeof v.seconds === 'number');
    assert.ok(flight, name + ': no flight in the module');
    const row = { flight: name, seconds: flight.seconds, pieces: 0, 'ms a frame': 0, 'fastest (u/frame)': 0, 'lowest (u)': Infinity, 'highest (u)': 0 };
    assert.ok(flight.seconds >= 0.85 && flight.seconds <= 1.45, name + ': ' + flight.seconds + ' s');
    assert.ok(flight.launch >= 0 && flight.launch < flight.seconds, name + ': launch');
    assert.ok(flight.land === undefined || flight.land > flight.launch && flight.land <= flight.seconds, name + ': land');
    let spent = 0;
    let frames = 0;
    for (const rarity of ['common', 'rare', 'epic', 'mythic']) for (const [player, slot, near] of [[0, 0, false], [1, 6, false], [1, 0, true]]) {
      const who = people.find((c) => c.rarity === rarity && c.vfx.archetype === name) ?? people.find((c) => c.rarity === rarity);
      const where = `${name} (${rarity}, player ${player}, slot ${slot}${near ? ', low' : ''})`;
      const slab = slabOf(who);
      const d = new Double(new THREE.Group());
      const to = newFrame();
      slotCenter(player, slot, to.p);
      to.q.copy(flat);
      const lens = lensFrame(camera, 2, 0.6, 0.035);
      if (near) {
        lens.p.lerpVectors(from.p, to.p, 0.45).setY(from.p.y + 1.7);
        lens.s = 1.3;
      }
      const sm = partly({ rig: partly({ camera, calm: false }) });
      const c = {
        fx: nothing, vfx: partly({ camera, sm }), sm, slab: partly(slab), d, player, slot, near,
        from: copyFrame(from), to, lens, side: to.p.x >= from.p.x ? 1 : -1, pan: Math.sign(to.p.x) * 0.5,
        primary: who.vfx.primaryColor, secondary: who.vfx.secondaryColor, mark: '#E83828', heavy: rarity === 'mythic' ? 1.35 : 1,
        seconds: flight.seconds, follow: () => new THREE.Object3D(), room: () => 7,
      };
      const spec = flight.cut(c);
      d.dress(slab, spec, from);
      flight.stage?.(c, nothing);
      row.pieces = Math.max(row.pieces, d.count);

      const arrays = [d.at, d.rot, d.size, d.look, d.mood];
      const widths = [3, 4, 1, 4, 4];
      const copy = () => arrays.map((a, k) => a.slice(0, d.count * widths[k]));
      const shown = (i) => d.size[i] > 1e-3 && d.look[i * 4 + 3] < 1;
      const atHome = (f, when) => {
        const got = copy();
        const visible = Array.from({ length: d.count }, (_, i) => shown(i));
        d.assemble(f);
        let home = 0;
        for (let i = 0; i < d.count; i++) {
          if (!visible[i]) {
            assert.equal(spec.kind, 'whole', `${where}: piece ${i} is missing ${when}`);
            continue;
          }
          const off = Math.hypot(...[0, 1, 2].map((k) => got[0][i * 3 + k] - d.at[i * 3 + k]));
          const turned = q0.fromArray(got[1], i * 4).normalize().angleTo(q1.fromArray(d.rot, i * 4));
          const grown = Math.abs(got[2][i] / d.size[i] - 1);
          if (off < 0.02 && turned < 0.03 && grown < 0.02) home++;
          else assert.fail(`${where}: piece ${i} is ${off.toFixed(3)} u, ${turned.toFixed(3)} rad, ${(grown * 100).toFixed(1)} % away ${when}`);
        }
        assert.ok(home > 0, `${where}: nothing in sight ${when}`);
      };

      flight.pose(c, 0);
      atHome(from, 'at the click');
      const step = 1 / 60;
      const seen = new Map();
      let past = null;
      for (let t = 0; t <= flight.seconds + 1e-6; t += step) {
        const t0 = performance.now();
        flight.pose(c, t);
        d.commit();
        spent += performance.now() - t0;
        frames++;
        for (const [k, a] of arrays.entries()) for (let i = 0; i < d.count * widths[k]; i++) {
          assert.ok(Number.isFinite(a[i]), `${where}: ${['at', 'rot', 'size', 'look', 'mood'][k]}[${i}] is ${a[i]} at ${t.toFixed(3)} s`);
        }
        for (let i = 0; i < d.count; i++) {
          if (!shown(i)) continue;
          const y = d.at[i * 3 + 1];
          row['lowest (u)'] = Math.min(row['lowest (u)'], y);
          row['highest (u)'] = Math.max(row['highest (u)'], y);
          if (past && past.size[i] > 1e-3 && past.gone[i] < 1) {
            const v = Math.hypot(d.at[i * 3] - past.at[i * 3], y - past.at[i * 3 + 1], d.at[i * 3 + 2] - past.at[i * 3 + 2]);
            row['fastest (u/frame)'] = Math.max(row['fastest (u/frame)'], v);
          }
        }
        past = { at: d.at.slice(), size: d.size.slice(), gone: Float32Array.from({ length: d.count }, (_, i) => d.look[i * 4 + 3]) };
        if (Math.round(t / step) % 9 === 4) seen.set(t, copy());
      }
      // any instant, in any order
      for (const [t, before] of [...seen].reverse()) {
        flight.pose(c, t);
        const now = copy();
        for (const [k, a] of now.entries()) for (let i = 0; i < a.length; i++) {
          // what is out of sight may wear anything
          if (k !== 2 && !shown(Math.floor(i / widths[k])) && !(k === 3 && i % 4 === 3)) continue;
          assert.ok(Math.abs(a[i] - before[k][i]) < 1e-3, `${where}: ${['at', 'rot', 'size', 'look', 'mood'][k]}[${i}] at ${t.toFixed(3)} s remembers what came before it (${before[k][i]} then, ${a[i]} now)`);
        }
      }
      flight.pose(c, flight.seconds);
      atHome(to, 'at the landing');
      d.undress(true);
    }
    row['ms a frame'] = spent / frames;
    for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = Number(row[k].toFixed(k === 'ms a frame' ? 3 : 2));
    report.push(row);
  }
  console.table(report);

  /* ── in the picture ─────────────────────────────────────────── */
  const { default: gsap } = await server.ssrLoadModule('gsap');
  const { VFXManager } = await load('vfx/VFXManager');
  const { Doubles } = await load('vfx/cards/Doubles');
  const { CameraRig, fittedFov, resolvePose } = await load('engine/CameraRig');
  const { flyCard } = await load('vfx/cards/fly');
  const { PRESENT_SCALE, REST_TILT, pedestalAnchor, presentationPose } = await load('engine/layout');
  // (the modules above were loaded without a window; the rig asks for one when it is built)
  const page = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {}, location: { search: '' } };
  for (const [key, value] of Object.entries(page)) globalThis[key] ??= value;
  globalThis.window ??= globalThis;
  gsap.ticker.sleep();
  gsap.ticker.remove(gsap.updateRoot);
  let now = 0;

  /** The real runner, doubles, scopes, rig and clock on a table with nothing else on it. */
  const table = (aspect) => {
    const root = new THREE.Group();
    const rig = new CameraRig(aspect);
    const lamp = () => new THREE.PointLight('#fff', 0);
    const sm = partly({ rig, lensLights: { key: lamp(), rim: lamp(), fill: lamp() }, ambience: 1, setAmbience() {} });
    const vfx = Object.assign(Object.create(VFXManager.prototype), {
      root, sm, updatables: new Set(), slowables: new Map(), hitStopLeft: 0, hitStopScale: 1, warp: 1, timeScale: 1, density: 1,
      simTime: { value: 0 }, sim: null, pools: null, figures: null, flock: null, cracks: nothing, projected: new THREE.Vector3(),
      lights: partly({ flash: () => ({}), quench: () => () => {}, clear() {} }), audio: partly({ play: () => null }),
      rm: partly({ post: partly({ curtain: { value: 0 } }) }), doubles: new Doubles(root),
    });
    let clock = 0;
    const step = () => {
      now += 1 / 60;
      clock += 1 / 60;
      gsap.updateRoot(now);
      vfx.update(1 / 60, clock);
      rig.update(1 / 60, clock);
      rig.camera.updateMatrixWorld(true);
    };
    const card = (archetype) => {
      const slab = slabOf({ id: 'x', rarity: 'rare', vfx: { archetype, primaryColor: '#FF0000', secondaryColor: '#00FF00' } });
      slab.dispose = () => slab.group.removeFromParent();
      slab.group.add(slab.body);
      root.add(slab.group);
      return slab;
    };
    return { vfx, rig, step, card };
  };
  const base = presentationPose(false);
  const spot = new THREE.Vector3();
  // the phone's own pose; the rig, which takes this for a computer, would open the lens for a picture so narrow
  const UPRIGHT = 390 / 844;
  const { pose: phone } = resolvePose('idle', 'phone-portrait', UPRIGHT);
  const slope = (fov) => Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const opened = slope(fittedFov(5, 1, UPRIGHT)) / slope(5);
  const upright = { ...phone, fov: THREE.MathUtils.radToDeg(2 * Math.atan(slope(phone.fov) / opened)) };
  /** Flies one; the largest share of it out of the picture and under the table, and for how many frames more than `few`. */
  const watch = (t, slab, player, slot, few) => {
    assert.ok(flyCard(t.vfx, slab, player, slot, { mark: '#fff' }), 'no double for the flight');
    const d = [...t.vfx.doubles.held.keys()][0];
    const seen = { out: 0, outFor: 0, sunk: 0, sunkFor: 0 };
    for (let i = 0; i < 100 && d.count; i++) {
      t.step();
      let area = 0;
      let out = 0;
      let sunk = 0;
      for (let k = 0; k < d.count; k++) {
        if (d.size[k] <= 1e-3 || d.look[k * 4 + 3] >= 1) continue;
        const own = d.pieces[k].area;
        area += own;
        if (spot.fromArray(d.at, k * 3).y < -0.05) sunk += own;
        spot.project(t.rig.camera);
        if (Math.abs(spot.x) > 1 || Math.abs(spot.y) > 1 || spot.z > 1) out += own;
      }
      if (!area) continue;
      seen.out = Math.max(seen.out, out / area);
      seen.sunk = Math.max(seen.sunk, sunk / area);
      if (out / area > few) seen.outFor++;
      if (sunk / area > few) seen.sunkFor++;
    }
    assert.equal(d.count, 0, 'the double is still out');
    // (the weight it came down with)
    for (let i = 0; i < 60; i++) t.step();
    const { group: g, body } = slab;
    assert.ok(g.position.distanceTo(slotCenter(player, slot)) < 1e-3 && Math.abs(g.rotation.x + Math.PI / 2) < 1e-3 && Math.abs(g.scale.x - 1) < 1e-3, 'not in its slot');
    assert.ok(body.position.length() + Math.abs(body.rotation.x) + Math.abs(body.rotation.y) + Math.abs(body.rotation.z) + body.scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-2, 'crooked in its slot');
    return seen;
  };
  const views = [];
  for (const name of names) {
    const row = { flight: name };
    for (const [view, aspect, pose, allowed] of [['computer', 16 / 9, 'idle', 0.05], ['phone', UPRIGHT, upright, 0.15]]) {
      let worst = 0;
      for (const player of [0, 1]) for (let slot = 0; slot < 7; slot++) {
        const t = table(aspect);
        t.rig.snap(pose);
        t.step();
        const slab = t.card(name);
        slab.group.position.set(base.x, base.y, base.z);
        slab.group.rotation.set(base.rx, base.ry, base.rz);
        slab.group.scale.setScalar(PRESENT_SCALE);
        const { out } = watch(t, slab, player, slot, 0.1);
        assert.ok(out <= allowed, `${name}: ${Math.round(out * 100)} % of it out of the picture (${view}, player ${player}, slot ${slot})`);
        worst = Math.max(worst, out);
      }
      row[view + ', out (%)'] = Math.round(worst * 100);
    }
    // placed the instant the entrance is over, and a little later: the camera has the whole way to go
    for (const wait of [0, 0.15, 0.3]) for (const player of [0, 1]) {
      const t = table(16 / 9);
      t.rig.snap('reveal');
      t.step();
      const slab = t.card(name);
      const g = slab.group;
      pedestalAnchor(g.position);
      g.rotation.set(REST_TILT, 0, 0);
      void t.rig.goTo('idle', { duration: 0.9, ease: 'power3.inOut' });
      const rise = { duration: 0.6, ease: 'power2.out', overwrite: 'auto' };
      gsap.to(g.position, { x: base.x, y: base.y, z: base.z, ...rise });
      gsap.to(g.rotation, { x: base.rx, y: base.ry, z: base.rz, ...rise });
      gsap.to(g.scale, { x: PRESENT_SCALE, y: PRESENT_SCALE, z: PRESENT_SCALE, ...rise });
      for (let at = 0; at < wait; at += 1 / 60) t.step();
      const seen = watch(t, slab, player, 1, 0.1);
      const where = `${name}: placed ${wait} s after an entrance`;
      assert.ok(seen.sunkFor <= 3, `${where}, under the table for ${seen.sunkFor} frames`);
      assert.ok(seen.outFor <= 8 && seen.out < 0.5, `${where}, ${Math.round(seen.out * 100)} % of it out of the picture, for ${seen.outFor} frames`);
      row['after an entrance (%)'] = Math.max(row['after an entrance (%)'] ?? 0, Math.round(seen.out * 100));
    }
    views.push(row);
  }
  console.table(views);

  /* ── broken, and whole again ────────────────────────────────── */
  if (!only.length) {
    const { Shattered } = await load('vfx/cards/shatter');
    const { swapCards } = await load('vfx/cards/swap');
    const { swallowCard } = await load('vfx/cards/reroll');
    const { duelAnchor, FACE_YAW, LOSER_REST } = await load('engine/layout');
    const { facing, raining, looming, lensAt } = await load('game/duelShots');
    const lens = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 120);
    lens.position.set(0, 2.05, 6.1);
    lens.lookAt(0, 1.2, 0);
    lens.updateMatrixWorld(true);
    /** The piece furthest from where it would be in a slab, whole, at `f`. */
    const astray = (d, f) => {
      const [at, rot, size] = [d.at.slice(), d.rot.slice(), d.size.slice()];
      d.assemble(f);
      let most = 0;
      for (let i = 0; i < d.count; i++) {
        const away = Math.hypot(...[0, 1, 2].map((k) => at[i * 3 + k] - d.at[i * 3 + k]));
        const turned = 0.8 * q0.fromArray(rot, i * 4).normalize().angleTo(q1.fromArray(d.rot, i * 4));
        most = Math.max(most, away, turned, Math.abs(size[i] - d.size[i]));
      }
      return most;
    };
    const breaks = [];
    for (const by of natures) {
      const row = { broken: by, pieces: 0, 'ms a frame': 0, 'fastest home (u/frame)': 0 };
      let spent = 0;
      let frames = 0;
      for (const level of [0, 1]) for (const [loser, slot, rarity] of [[0, 0, 'mythic'], [1, 6, 'common'], [1, 3, 'rare']]) {
        const where = `broken by ${by} (level ${level}, player ${loser}, slot ${slot})`;
        const sign = loser === 1 ? 1 : -1;
        const slab = partly(slabOf(people.find((c) => c.rarity === rarity)));
        slab.group.add(slab.body);
        duelAnchor(loser, slab.group.position);
        slab.group.rotation.y = -sign * FACE_YAW;
        slab.group.updateMatrixWorld(true);
        const d = new Double(new THREE.Group());
        const vfx = partly({ camera: lens, sm: partly({ rig: partly({ camera: lens, calm: false }) }), doubles: { give() {} } });
        const s = new Shattered(vfx, partly({ isDisposed: false, vfx }), d, slab, {
          by, x: -sign * 0.27, y: 0.2, sign, level, color: '#fff', spot: lensAt(level ? raining(sign) : facing(sign)), giant: level ? looming(sign) : undefined,
        });
        const rest = newFrame();
        duelAnchor(loser, rest.p).add(spot.set(sign * LOSER_REST.x, LOSER_REST.y, LOSER_REST.z));
        s.strike(level ? undefined : rest);
        row.pieces = Math.max(row.pieces, d.count);
        const draw = (t) => {
          s.clock.t = t;
          const t0 = performance.now();
          s.place();
          spent += performance.now() - t0;
          frames++;
          for (const a of [d.at, d.rot, d.size, d.look, d.mood]) assert.ok(a.every(Number.isFinite), `${where}: not a number at ${t.toFixed(3)} s`);
        };
        let t = 0;
        for (; t < (level ? 1.9 : 0.92); t += 1 / 60) draw(t);
        void s.mend(loser, slot, () => {});
        const seconds = level ? 0.82 : 0.6;
        const since = s.clock.t;
        let past = null;
        for (let u = 0; u < seconds; u += 1 / 60) {
          draw(since + u);
          if (past) for (let i = 0; i < d.count; i++) {
            row['fastest home (u/frame)'] = Math.max(row['fastest home (u/frame)'], Math.hypot(...[0, 1, 2].map((k) => d.at[i * 3 + k] - past[i * 3 + k])));
          }
          past = d.at.slice();
        }
        draw(since + seconds);
        const home = newFrame();
        slotCenter(loser, slot, home.p);
        home.q.copy(flat);
        const off = astray(d, home);
        assert.ok(off < 0.02, `${where}: a piece is ${off.toFixed(3)} u away when it closes`);
      }
      row['ms a frame'] = spent / frames;
      for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = Number(row[k].toFixed(3));
      breaks.push(row);
    }
    console.table(breaks);

    // the promises of a choreography are kept between two frames
    const until = async (t, done, what) => {
      let over = false;
      void done.then(() => (over = true));
      for (let i = 0; i < 180 && !over; i++) {
        t.step();
        await Promise.resolve();
      }
      assert.ok(over, what + ' never ends');
    };
    for (const player of [0, 1]) for (const [a, b] of [[0, 1], [0, 6], [2, 4], [3, 5]]) {
      const t = table(16 / 9);
      t.rig.snap('idle');
      t.step();
      const ends = [a, b].map((slot) => {
        const slab = t.card('slash');
        slotCenter(player, slot, slab.group.position);
        slab.group.rotation.x = -Math.PI / 2;
        return { slab, slot };
      });
      const landed = [];
      const swapped = swapCards(t.vfx, ends[0], ends[1], player, { mark: '#fff', onLand: (slot) => landed.push(slot) });
      assert.ok(swapped, 'no doubles for the swap');
      await until(t, swapped, `the swap of ${a} and ${b}`);
      assert.deepEqual(landed.sort(), [a, b].sort(), 'the seats that were told of a landing');
      ends.forEach(({ slab }, k) => {
        const { group: g } = slab;
        const seat = slotCenter(player, ends[1 - k].slot);
        assert.ok(g.position.distanceTo(seat) < 0.1 && slab.body.visible && !slab.standIn, `player ${player}: the card of ${ends[k].slot} is not in ${ends[1 - k].slot}`);
      });
      assert.equal(t.vfx.doubles.held.size, 0, 'the swap keeps a double');
    }
    for (const nature of natures) {
      const t = table(16 / 9);
      t.rig.snap('idle');
      t.step();
      const slab = t.card(nature);
      slab.group.position.set(base.x, base.y, base.z);
      slab.group.rotation.set(base.rx, base.ry, base.rz);
      slab.group.scale.setScalar(PRESENT_SCALE);
      const gone = swallowCard(t.vfx, slab);
      assert.ok(gone, 'no double for the reroll');
      await until(t, gone, 'the reroll');
      assert.ok(!slab.group.parent && t.vfx.doubles.held.size === 0, 'the reroll leaves something behind');
    }
    console.log('swaps and rerolls: everything where it belongs');
  }
  // (every tween wakes the ticker, and an awake ticker keeps the process alive)
  gsap.globalTimeline.clear();
  gsap.ticker.sleep();
  console.log('PASS', { flights: names.length, cuts: checked });
} finally {
  await server.close();
}
