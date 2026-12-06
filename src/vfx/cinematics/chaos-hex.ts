import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** ESAGONO DEL CAOS — placeholder (to be choreographed). */
const chaosHex: CinematicDef = {
  id: 'chaos-hex',
  title: "ESAGONO DEL CAOS",
  subtitle: "Scarlet Witch — la realtà cambia idea",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default chaosHex;
