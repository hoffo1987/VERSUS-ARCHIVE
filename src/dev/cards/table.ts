import * as THREE from 'three/webgpu';
import { getCharacter } from '../../data/roster';
import { PRESENT_SCALE, presentationPose, slotCenter, type PlayerId } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { landingFx, snapToSlot } from '../../game/tableFx';
import { swallowCard } from '../../vfx/cards/reroll';
import { swapCards } from '../../vfx/cards/swap';
import type { FxScope } from '../../vfx/VFXManager';
import type { LabFunction, LabScene, LabStage } from '../cardsLab';

/**
 * What cards do on the table outside their placement:
 *
 *   scene:swap:<player><slot><slot>[:<character>+<character>]   the final swap
 *   scene:reroll@<character>                                    the reroll
 */
const GOLD = '#E6B84C';

/** Set the camera on a pose at once, and pull its focus as the game does. */
function look({ sm, vfx }: LabStage, pose: 'swap' | 'idle'): FxScope {
  sm.rig.cut(pose);
  sm.rig.update(0, 0);
  const fx = vfx.scope();
  vfx.rm.setLens(sm.rig.focusDistance, 2, 1);
  fx.onUpdate((dt) => vfx.rm.setLens(sm.rig.focusDistance, dt, sm.rig.aperture));
  return fx;
}

async function reroll(stage: LabStage, who: string): Promise<LabScene> {
  const { sm, vfx, factory } = stage;
  const c = getCharacter(who || 'frieren')!;
  await factory.preload([c]);
  const slab = factory.create(c);
  sm.slabRoot.add(slab.group);
  const pose = presentationPose(false);
  slab.group.position.set(pose.x, pose.y, pose.z);
  slab.group.rotation.set(pose.rx, pose.ry, pose.rz);
  slab.group.scale.setScalar(PRESENT_SCALE);
  sm.pedestal.present(true);
  const eye = look(stage, 'idle');
  const done = swallowCard(vfx, slab);
  return {
    duration: 1.2,
    kind: done ? 'reroll' : 'no reroll',
    dispose() {
      vfx.doubles?.clear();
      eye.dispose();
      slab.dispose();
      sm.pedestal.present(false);
    },
  };
}

async function swap(stage: LabStage, args: string): Promise<LabScene> {
  const { sm, vfx, factory, tableSlabs } = stage;
  const [seats = '003', who = 'frieren+guts'] = args.split(':');
  const player = Number(seats[0]) as PlayerId;
  const a = Number(seats[1]);
  const b = Number(seats[2]);
  const pair = who.split('+').map((id) => getCharacter(id)!);
  // the front rows are full at the end of a draft: more faces for the empty seats
  const extra = ['akame', 'spike-spiegel', 'aloy', 'cuphead', 'gon-freecss', 'chun-li'].map((id) => getCharacter(id)).filter((c) => !!c);
  await factory.preload([...pair, ...extra]);
  const at = new THREE.Vector3();
  const guests: Slab[] = [];
  const hidden = tableSlabs.filter((s) => [a, b].some((i) => s.group.position.distanceTo(slotCenter(player, i, at)) < 0.3));
  for (const s of hidden) s.group.visible = false;
  let n = 0;
  for (const p of [0, 1] as PlayerId[]) for (const i of [4, 5, 6]) {
    if (p === player && (i === a || i === b)) continue;
    const c = extra[n++ % extra.length]!;
    const s = factory.create(c);
    sm.slabRoot.add(s.group);
    snapToSlot(s, p, i);
    guests.push(s);
  }
  const [sa, sb] = [factory.create(pair[0]), factory.create(pair[1])];
  for (const [s, i] of [[sa, a], [sb, b]] as const) {
    sm.slabRoot.add(s.group);
    snapToSlot(s, player, i);
  }
  for (const p of [0, 1] as PlayerId[]) sm.slots[p].forEach((s, i) => {
    s.setState(p === player ? 'filled' : 'locked');
    sm.dock(p, i, GOLD, 0);
  });
  // the arch is laid in the picture the camera has now
  const eye = look(stage, 'swap');
  const done = swapCards(vfx, { slab: sa, slot: a }, { slab: sb, slot: b }, player, {
    mark: GOLD,
    onLand: (slot) => landingFx(vfx, player, slot, GOLD, 0.8),
  });
  return {
    duration: 1.3,
    kind: done ? 'swap' : 'no swap',
    dispose() {
      vfx.doubles?.clear();
      eye.dispose();
      for (const s of [sa, sb, ...guests]) s.dispose();
      for (const s of hidden) s.group.visible = true;
      for (const p of [0, 1] as PlayerId[]) sm.slots[p].forEach((s, i) => {
        s.setState(i < 4 ? 'filled' : 'idle');
        if (i > 3) s.release();
      });
    },
  };
}

export const lab: LabFunction = (stage, args) => {
  const [head = ''] = args.split(/[:@]/, 1);
  if (head === 'swap') return swap(stage, args.slice(5));
  if (head === 'reroll') return reroll(stage, args.slice(7));
  throw new Error(`table: ${args}?`);
};
