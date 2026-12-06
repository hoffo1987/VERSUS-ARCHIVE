import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** GIGA TRIVELLA — placeholder (to be choreographed). */
const gigaDrill: CinematicDef = {
  id: 'giga-drill',
  title: "GIGA TRIVELLA",
  subtitle: "Simon — buca il cielo, poi il soffitto",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default gigaDrill;
