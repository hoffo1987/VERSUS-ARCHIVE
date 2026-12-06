import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** DECRETO LATVERIANO — placeholder (to be choreographed). */
const latverianDecree: CinematicDef = {
  id: 'latverian-decree',
  title: "DECRETO LATVERIANO",
  subtitle: "Doctor Doom — Destino non chiede, ordina",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default latverianDecree;
