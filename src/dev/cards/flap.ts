import { getCharacter } from '../../data/roster';
import { PEDESTAL, pedestalAnchor } from '../../engine/layout';
import { TITLE_SHOTS } from '../../game/attract';
import { FLAP_SECONDS, turnOver } from '../../vfx/cards/flap';
import type { LabFunction } from '../cardsLab';

/** scene:<from>+<to>[:<title shot>] — the card on the title's pedestal turns into another. */
export const lab: LabFunction = async ({ sm, vfx, factory }, args) => {
  const [who = 'goku+gojo-satoru', shot = '0'] = args.split(':');
  const cast = who.split('+').map((id) => getCharacter(id)!);
  await factory.preload(cast);
  const [a, b] = cast.map((c) => factory.create(c)) as [ReturnType<typeof factory.create>, ReturnType<typeof factory.create>];
  const eye = TITLE_SHOTS[Number(shot)]!.from;
  sm.rig.snap(eye);
  for (const s of [a, b]) {
    sm.slabRoot.add(s.group);
    pedestalAnchor(s.group.position);
    const [x, y, z] = eye.position;
    const flat = Math.hypot(x - PEDESTAL.x, z - PEDESTAL.z);
    s.group.rotation.set(-Math.atan2(y - PEDESTAL.slabY, flat), Math.atan2(x - PEDESTAL.x, z - PEDESTAL.z), 0, 'YXZ');
  }
  b.body.visible = false;
  const fx = vfx.scope();
  void turnOver(vfx, fx, a, b, { delay: 0.1 });
  return {
    duration: FLAP_SECONDS + 0.4,
    kind: 'flap',
    dispose: () => {
      fx.dispose();
      a.dispose();
      b.dispose();
    },
  };
};
