import type { EntranceFn } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** LIGHTNING — placeholder (to be choreographed). */
const lightning: EntranceFn = (ctx, tl) => {
  tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey || 'vfx_lightning'), [], 0);
  reveal(ctx, tl, 0);
  enterFrom(ctx, tl, 0, { offset: [0, -0.6, 0], scale: 0.85, duration: 0.6 });
  settle(ctx, tl, 0.8, 0.15);
};

export default lightning;
