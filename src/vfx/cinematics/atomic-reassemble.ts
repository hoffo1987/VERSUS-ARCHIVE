import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** RICOMPOSIZIONE ATOMICA — placeholder (to be choreographed). */
const atomicReassemble: CinematicDef = {
  id: 'atomic-reassemble',
  title: "RICOMPOSIZIONE ATOMICA",
  subtitle: "Dr. Manhattan — ogni atomo al suo posto",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default atomicReassemble;
