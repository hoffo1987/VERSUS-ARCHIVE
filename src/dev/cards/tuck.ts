import { getCharacter } from '../../data/roster';
import { pedestalAnchor, REST_TILT } from '../../engine/layout';
import { tuckAway, windOut } from '../../vfx/cards/tuck';
import type { LabFunction } from '../cardsLab';

/** scene:<id>[:<seconds>][:out] — a card winds down the archive's pedestal (`out`: it winds out of it). */
export const lab: LabFunction = async ({ sm, vfx, factory }, args) => {
  const [who = 'guts', seconds = '0.42', way] = args.split(':');
  const c = getCharacter(who)!;
  await factory.preload([c]);
  const slab = factory.create(c);
  sm.slabRoot.add(slab.group);
  pedestalAnchor(slab.group.position);
  slab.group.rotation.set(REST_TILT, 0, 0);
  sm.rig.snap('gallery');
  const run = (way ? windOut : tuckAway)(vfx, slab, Number(seconds), 1, () => {});
  return { duration: Number(seconds) + 0.2, kind: 'tuck', dispose: () => { run?.stop(); slab.dispose(); } };
};
