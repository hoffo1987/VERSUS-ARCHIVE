import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** STRAPPA E LACERA — placeholder (to be choreographed). */
const ripAndTear: CinematicDef = {
  id: 'rip-and-tear',
  title: "STRAPPA E LACERA",
  subtitle: "Doom Slayer — l'inferno ha bussato",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default ripAndTear;
