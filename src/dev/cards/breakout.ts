import { ROSTER, getCharacter, type CharacterData } from '../../data/roster';
import { FACE_YAW, PRESENT_SCALE, REST_TILT, duelAnchor, pedestalAnchor, presentationPose } from '../../engine/layout';
import { SlabFactory, setSlabGlass, type Slab } from '../../engine/SlabFactory';
import { Figures } from '../../vfx/cards/Breakout';
import { easeInOut, mix, ramp } from '../../vfx/cards/motion';
import type { LabFunction } from '../cardsLab';

/**
 *   scene:pedestal@<id>[,<id>…][*<n>]  on the pedestal, as the players see it; a list goes by one every 1.5 s
 *   scene:near@<id>[~<degrees>][*<n>]  in front of the gallery's camera, turned by so much
 *   scene:duel@<a>+<b>[,<a>+<b>…]      face to face, before the charge; a list goes by one pair every 2 s
 *   scene:grid:<n>[@<first>]           `n` of them at once
 *
 * `*<n>`: seen from the same place through a lens `n` times as long. One alone comes out, looks right, looks left and goes back in at 2.6 s.
 */
const STAY = 1.5;
const BOUT = 2;

export const lab: LabFunction = async ({ sm, vfx, tableSlabs }, args) => {
  setSlabGlass('refract');
  const factory = new SlabFactory(16);
  const [, verb = 'near', rest = '', long = ''] = /^(\w+)[@:]?([^*]*)(?:\*([\d.]+))?$/.exec(args) ?? [];
  const lens = Number(long || 1);
  const fx = vfx.scope();
  const slabs: Slab[] = [];
  const shown = tableSlabs.map((s) => s.group.visible);
  const cast = (ids: string): CharacterData[] => ids.split(',').map((id) => getCharacter(id) ?? ROSTER[0]!);
  const make = (c: CharacterData): Slab => {
    const slab = factory.create(c);
    sm.slabRoot.add(slab.group);
    slabs.push(slab);
    return slab;
  };
  // somebody else in the same place, with nothing moving: the history of the frame must not hold on to the last one
  const history = (vfx.rm as unknown as { active: { taa?: { restart(): void } } | null }).active?.taa;
  let figures: Figures;
  let duration = 3;
  let step: (t: number) => void = () => {};

  if (verb === 'pedestal') {
    const people = cast(rest);
    await factory.preload(people);
    sm.rig.cut(lens > 1 ? { position: [0, 11, 10.45], target: [0, 1.62, 0.1], fov: 40 / lens } : 'idle');
    sm.pedestal.present(true);
    const pose = presentationPose(false);
    people.forEach((c) => {
      const slab = make(c);
      slab.group.position.set(pose.x, pose.y, pose.z);
      slab.group.rotation.set(pose.rx, pose.ry, pose.rz);
      slab.group.scale.setScalar(PRESENT_SCALE);
      slab.group.visible = false;
    });
    figures = new Figures(vfx.root, 1);
    duration = people.length > 1 ? people.length * STAY : 3;
    let on = -1;
    step = (t) => {
      const i = people.length > 1 ? Math.min(people.length - 1, Math.floor(t / STAY + 1e-4)) : 0;
      if (i !== on) {
        figures.clear();
        if (on >= 0) slabs[on]!.group.visible = false;
        slabs[i]!.group.visible = true;
        figures.out(slabs[i]!);
        history?.restart();
        on = i;
      }
      if (people.length === 1) alone(t, slabs[0]!);
    };
  } else if (verb === 'duel') {
    const pairs = rest.split(',').map((p) => cast(p.replace('+', ',')));
    await factory.preload(pairs.flat());
    sm.rig.cut('showdown');
    for (const pair of pairs) {
      pair.forEach((c, p) => {
        const slab = make(c);
        duelAnchor(p as 0 | 1, slab.group.position);
        slab.group.rotation.y = p ? -FACE_YAW : FACE_YAW;
        slab.group.visible = false;
      });
    }
    figures = new Figures(vfx.root, 2);
    duration = pairs.length * BOUT;
    let on = -1;
    let leant = false;
    const from = [0, 0];
    const to = [0, 0];
    step = (t) => {
      const i = Math.min(pairs.length - 1, Math.floor(t / BOUT + 1e-4));
      const slide = easeInOut(ramp(t - i * BOUT, 0.45, 1.05));
      if (leant) for (const p of [0, 1]) slabs[i * 2 + p]!.group.position.x = mix(from[p]!, to[p]!, slide);
      if (i !== on) {
        figures.clear();
        slabs.forEach((s, k) => (s.group.visible = k >> 1 === i));
        figures.out(slabs[i * 2]!);
        figures.out(slabs[i * 2 + 1]!);
        history?.restart();
        on = i;
        leant = false;
      }
      if (!leant && t - i * BOUT > 0.45) {
        const by = figures.face(slabs[i * 2]!, slabs[i * 2 + 1]!, 0.6);
        for (const p of [0, 1]) {
          from[p] = slabs[i * 2 + p]!.group.position.x;
          to[p] = from[p]! + by[p]!;
        }
        leant = true;
      }
    };
  } else if (verb === 'grid') {
    const [n = '24', first = '0'] = rest.split('@');
    const from = ROSTER.findIndex((c) => c.id === first);
    const people = Array.from({ length: Number(n) }, (_, i) => ROSTER[(Math.max(from, 0) + i * (from < 0 ? 25 : 1)) % ROSTER.length]!);
    await factory.preload(people);
    sm.rig.cut('gallery');
    const cols = Math.ceil(Math.sqrt(people.length * 2.6));
    const rows = Math.ceil(people.length / cols);
    const s = Math.min(4 / cols, 2.35 / (rows * 1.72));
    people.forEach((c, i) => {
      const slab = make(c);
      const x = (i % cols) - (cols - 1) / 2;
      const y = (rows - 1) / 2 - Math.floor(i / cols);
      slab.group.position.set(x * s * 1.12, 1.55 + y * s * 1.78, 0.2);
      slab.group.rotation.x = -0.34;
      slab.group.scale.setScalar(s);
    });
    figures = new Figures(vfx.root, people.length);
    let begun = false;
    step = () => {
      if (!begun) for (const slab of slabs) figures.out(slab);
      begun = true;
    };
  } else {
    const [id = 'guts', turn = '0'] = rest.split('~');
    const c = getCharacter(id) ?? ROSTER[0]!;
    await factory.preload([c]);
    const slab = make(c);
    pedestalAnchor(slab.group.position);
    slab.group.rotation.set(REST_TILT, (Number(turn) * Math.PI) / 180, 0);
    const at = slab.group.position;
    sm.rig.cut({ position: [0, 3.2, 5.4], target: [at.x, at.y + 0.05, at.z], fov: 28.5 / lens });
    figures = new Figures(vfx.root, 1);
    step = (t) => {
      if (t < 0.02) figures.out(slab);
      alone(t, slab);
    };
  }

  const alone = (t: number, slab: Slab): void => {
    const f = figures.of(slab);
    if (!f) return;
    if (t > 2.6) void f.back(0.24);
    else if (t > 1.9) f.look(-1, -0.4);
    else if (t > 1.2) f.look(1, 0.6);
  };
  for (const s of tableSlabs) s.group.visible = false;
  let t = 0;
  vfx.rm.setLens(sm.rig.focusDistance, 2, 1);
  fx.onUpdate((dt) => {
    vfx.rm.setLens(sm.rig.focusDistance, dt, sm.rig.aperture);
    step(t);
    figures.update(dt);
    t += dt;
  });
  return {
    duration,
    kind: `breakout ${verb}`,
    dispose() {
      figures.clear();
      for (const m of figures.meshes) {
        m.removeFromParent();
        m.geometry.dispose();
        (m.material as { dispose(): void }).dispose();
      }
      for (const s of slabs) s.dispose();
      tableSlabs.forEach((s, i) => (s.group.visible = shown[i]!));
      if (verb === 'pedestal') sm.pedestal.present(false);
      fx.dispose();
    },
  };
};
