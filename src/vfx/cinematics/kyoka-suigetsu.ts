import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle } from '../choreo';

/** SPECCHIO E LUNA NELL'ACQUA — placeholder (to be choreographed). */
const kyokaSuigetsu: CinematicDef = {
  id: 'kyoka-suigetsu',
  title: "SPECCHIO E LUNA NELL'ACQUA",
  subtitle: "Aizen — era tutto un'illusione",
  fn: (ctx, tl) => {
    tl.call(() => ctx.fx.sfx(ctx.character.vfx.sfxKey), [], 0);
    reveal(ctx, tl, 0.2);
    enterFrom(ctx, tl, 0.2, { offset: [0, 2, 0], scale: 0.6, duration: 1.4 });
    settle(ctx, tl, 2.2, 0.2);
  },
};

export default kyokaSuigetsu;
