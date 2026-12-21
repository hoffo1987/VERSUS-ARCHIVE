import type { SfxKey } from '../../config/sfxManifest';
import type { Game } from '../../game/modes';
import type { Played } from '../../game/modes/match';
import type { DisplayId } from './catalog';

interface Cue { key: SfxKey; rate: number; volume: number }
const cue = (key: SfxKey, rate = 1, volume = 0.53): Cue => ({ key, rate, volume });

/** An explicit spin plays the specimen's sound once. No sound is emitted by the
 * idle animation, by aiming the lamp, or by scrubbing the model with a finger. */
export const cabinetCue: Record<DisplayId, Cue> = {
  access: cue('ui_net_event', .89, .46),
  box: cue('card_draw', .89, .44),
  market: cue('mythic_coin', 1.12, .31),
  gift: cue('vfx_shadow', 1.26, .31),
  allin: cue('ui_reroll', .94, .46),
  comeback: cue('mythic_timestop', 1.19, .23),
  bank: cue('vfx_mech', 1.17, .29),
  pairs: cue('ui_net_event', 1.14, .36),
  thrones: cue('rarity_rare', .97, .35),
  auction: cue('card_place', .73, .52),
  king: cue('match_modifier', 1.02, .38),
  raid: cue('mythic_rumble', .9, .27),
  puzzle: cue('ui_swap', 1.12, .44),
  survival: cue('mythic_sword_draw', .91, .35),
};

/** Respond to a confirmed choice, including the other players' moves. Never sonify a secret pick. */
export function tableCue(g: Game, { move: m }: Played): Cue | null {
  switch (m.t) {
    case 'bid':
    case 'pass':
      if (g.kind === 'auction') {
        if (g.phase === 'award') return cue('stat_bonus', 0.88);
        return m.t === 'bid' ? cue('stat_tick', 0.84 + Math.min(g.price, 45) * .012) : cue('card_whoosh', 1.18, .24);
      }
      return null;
    case 'return': return cue('vfx_aura', 1.16, .43);
    case 'reroll': return cue('ui_reroll');
    case 'swap': return cue('ui_swap');
    case 'offer': return cue('ui_select_pick');
    case 'take': return cue('card_inspect_flip', .84);
    case 'recruit': return cue('card_draw');
    case 'hint': return cue('vfx_stealth', 1.1, .34);
    case 'bet': return cue('mythic_coin', 1.2, .34);
    case 'vote': return cue('ui_select_pick', 1.12, .38);
    case 'choose': return cue('card_whoosh', .86);
    case 'crown': return cue('rarity_rare');
    case 'attack': return cue('vfx_slash', .94, .36);
    case 'raise': return cue('vfx_flame', 1.17, .41);
    case 'call': return cue('clash_standoff', 1.12, .4);
    case 'fold': return cue('ui_denied', .91, .42);
    case 'fight': return cue('mythic_charge', 1.14, .3);
    case 'tag': return cue('synergy_link');
    case 'adopt':
    case 'recover':
    case 'train': return cue('stat_bonus');
    case 'refresh': return cue('ui_reroll');
    case 'reward': return cue('rarity_rare', 1.05, .43);
    case 'put':
      if (g.kind === 'thrones') return g.locked.size ? cue('ui_select_pick', 1, .35) : cue('card_whoosh');
      if (g.options.format === 'gift') return cue('vfx_shadow', 1.25, .29);
      if (g.options.format === 'market') return cue('mythic_coin', 1.08, .33);
      if (g.kind === 'raid' && g.goal === 7) return cue('stat_tick', .88 + (7 - g.hand.length) * .06);
      return cue('card_place', .96 + (g.step % 6) * .04);
    default: return null;
  }
}
