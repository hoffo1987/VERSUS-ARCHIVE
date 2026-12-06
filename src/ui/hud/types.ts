import type { PlayerId } from '../../engine/layout';
import type { Rarity } from '../../config/rarity';
import type { MatchMode, ModifierId } from '../../game/types';

/**
 * Plain data the HUD components receive (docs/UI-DESIGN.md §8.2). `HUDController` translates the game state
 * into these shapes; the components never read `GameState`, `rules.ts` or the roster themselves.
 * All user-facing strings are Italian and already final (no codes to translate in the components).
 */

/* ──────────────────────────────────────────────────────────────
   Phases
   ────────────────────────────────────────────────────────────── */
/**
 * What the HUD is showing, finer than the game `Phase`: it decides the protected targets of the ZoneSolver
 * (§3.3) and which panels may be visible (§1).
 */
export type HudPhase =
  /** title screen, lobby inside it */
  | 'title'
  /** match modifier sheet (before the first draw) */
  | 'modifier'
  /** turn announcement in the Targa (≤ 600 ms), DRAFT_DRAW */
  | 'turn'
  /** standard reveal: one line in the low band, the entrance on the pedestal */
  | 'reveal'
  /** mythic cinematic: cinema mode, Masthead / Scheda / ticker hidden */
  | 'mythic'
  /** placement decision, CPU or remote thinking, online sending */
  | 'place'
  /** FINAL SWAP, every sub-phase */
  | 'swap'
  /** showdown rounds and sudden death */
  | 'showdown'
  /** victory board */
  | 'victory'
  /** archive gallery */
  | 'gallery'
  /** pause / notice sheet over the match (input blocked) */
  | 'pause';

/** Every HudPhase, in match order. */
export const HUD_PHASES: readonly HudPhase[] = [
  'title',
  'modifier',
  'turn',
  'reveal',
  'mythic',
  'place',
  'swap',
  'showdown',
  'victory',
  'gallery',
  'pause',
];

/* ──────────────────────────────────────────────────────────────
   Targa (zone G): exclusive occupancy of the high band
   ────────────────────────────────────────────────────────────── */
/** Occupants of the Targa. */
export type TargaKind =
  /** turn banner («TOCCA A ■ P1»), ≤ 600 ms then FLIP into the active seat */
  | 'banner'
  /** Slate: FINAL SWAP (1.2 s), SHOWDOWN (1.3 s), round plate (until clearDuel), sudden death */
  | 'plate'
  /** mythic title (kicker «MYTHIC · OVR 86 · NAME» + sequence title) */
  | 'mythic'
  /** match modifier (2.8 s or until dismissed), then FLIP into the MOD chip */
  | 'modifier'
  /** victory head («VINCE ■ ALFA» + «4 — 3») */
  | 'victoryHead';

/**
 * Claim priority: a claim finishes (`finish()`) the current occupant when that occupant's priority is ≤ the new
 * one; a lower-priority claim while a higher one is showing waits or is dropped (the Targa decides).
 */
export const PRIORITY: Readonly<Record<TargaKind, number>> = {
  banner: 1,
  plate: 2,
  modifier: 3,
  victoryHead: 3,
  mythic: 4,
};

/**
 * Targa level from the available height `--targa-h` (§3.6.2), written as `data-level`:
 * 1 = kicker + title on two lines (description only if it fits); 2 = «kicker · title» on one line;
 * 3 = no Targa: the text becomes the Masthead rail label.
 */
export type TargaLevel = 1 | 2 | 3;

/** Releases a Targa claim (idempotent). Resolves when the occupant has left (FLIP included). */
export type Release = () => Promise<void>;

export interface TargaClaimOptions {
  /** seconds the occupant stays before collapsing (banner ≤ 0.6, FINAL SWAP 1.2, SHOWDOWN 1.3, modifier 2.8); omitted = until released */
  hold?: number;
  /** destination rectangle of the visual FLIP when the occupant leaves (seat, MOD chip, rail label); omitted = fade */
  collapseTo?: () => DOMRect;
}

/* ──────────────────────────────────────────────────────────────
   Categories
   ────────────────────────────────────────────────────────────── */
/**
 * Category words as shown in the HUD (index = slot = round): the `label` of categories.ts without the code prefix
 * («HAX / ABILITÀ» → «ABILITÀ»). Codes (PWR…CAP) appear only small, next to the key («[3] HAX»).
 */
export const CATEGORY_WORDS: readonly string[] = [
  'POTENZA',
  'VELOCITÀ',
  'ABILITÀ',
  'RESISTENZA',
  'INTELLIGENZA',
  'MAESTRIA',
  'CAPITANO',
];

/* ──────────────────────────────────────────────────────────────
   Scheda (zone S): reveal / place / watch / sending / swap
   ────────────────────────────────────────────────────────────── */
/** One synergy the drawn character would light up, as shown in the identity row («CONSIGLIO DEL MALE 2→3»). */
export interface SynergyChip {
  /** synergy label, uppercase as in categories.ts */
  label: string;
  /** slabs linked by this synergy before the placement */
  from: number;
  /** slabs linked after the placement */
  to: number;
}

/** The drawn character, for the reveal line and the identity block of the Scheda. */
export interface Identity {
  /** roster id (also the key for the FLIP reveal line → identity) */
  id: string;
  /** full name; the Scheda fits it down to 18 px, then 2 lines (never an ellipsis) */
  name: string;
  /** short name (≤ 14 characters) for swap columns and the Squadra; absent when `name` is already ≤ 14 */
  short?: string;
  /** series, shown under the name when there is room */
  series: string;
  /** rarity: drives `data-rarity` (badge colour, never text colour) */
  rarity: Rarity;
  /** OVERALL shown as «MYTHIC · OVR 86» */
  overall: number;
  /** motto (≤ 90 characters): one line in the reveal, dropped if it does not fit */
  tagline: string;
  /** who drew it (seat seal ■ / ●) */
  side: PlayerId;
  /** synergies it would light: at most 2 are shown with their label, then «+n» */
  synergies: readonly SynergyChip[];
  /** title of the mythic sequence (for the Targa in cinema mode), when it has one */
  cinematic?: string;
}

/** One of the 7 columns of the Scheda in place / watch / sending modes (§8.2). */
export interface PlaceCol {
  /** 1-based key, as pressed («[3]») */
  key: number;
  /** category code, small next to the key («HAX») */
  code: string;
  /** category word («ABILITÀ») */
  word: string;
  /**
   * free = the slot is empty (projection shown); taken = occupied (current value, «occupato»);
   * locked = not selectable now (watch modes, read-only); sent = the choice went out online (needs `sending(seat, action)`)
   */
  state: 'free' | 'taken' | 'locked' | 'sent';
  /** CAP under OVERDRIVE: the column carries «×2» */
  x2: boolean;
  /** projected total if placed here (free) or current total (taken) */
  total: number;
  /** synergy + captain + modifier part of `total` («+15» in gold) */
  bonus: number;
  /** base stat part of `total` (the bar shows base + bonus) */
  base: number;
  /** the opponent's value in this category NOW; `null` = their slot is empty («vs libero», no ▲▼) */
  vs: number | null;
  /** `total − vs`, `null` with `vs === null` */
  margin: number | null;
  /** name of the character in the slot (taken), written in the prompt on hover / focus / tap */
  occupant?: string;
}

/** One of the 7 columns of the Scheda in swap mode. */
export interface SwapCol {
  /** 1-based key */
  key: number;
  /** category code */
  code: string;
  /** category word */
  word: string;
  /** `short ?? name` of the character in the slot */
  name: string;
  /** current total */
  total: number;
  /** total after the chosen swap (shown as «107 → 114» once 2 columns are picked) */
  next?: number;
  /** the opponent's current value (they may still swap); `null` = empty */
  vs: number | null;
  /** 0 = not picked, 1 / 2 = first / second pick (2 px border + «1» / «2») */
  picked: 0 | 1 | 2;
  /** CAP under OVERDRIVE */
  x2: boolean;
}

/** Head of the swap mode: only «2 ⇄ 5», never an aggregate balance (§0.5). */
export interface SwapHead {
  /** 1-based keys of the picked columns, in pick order */
  picks: [a?: number, b?: number];
}

/** Tone of the prompt line (drives its glyph and `aria-live` politeness). */
export type PromptTone =
  /** the local player must decide */
  | 'decide'
  /** progressive hint (first 2 decisions of each kind) */
  | 'hint'
  /** someone else is deciding (CPU, remote, the other local player during swap) */
  | 'watch'
  /** online: the choice was sent, waiting for the table */
  | 'sending'
  /** neutral information (occupant on hover, captain note) */
  | 'info';

/** The prompt line of the Scheda. */
export interface Prompt {
  /** the sentence, sentence case, ≤ 72 characters where possible (hints up to ≈ 95, wrapping allowed) */
  text: string;
  /** tone */
  tone: PromptTone;
  /** seal shown before the text (■ / ●) when the sentence is about a player («● La CPU sta scegliendo…») */
  side?: PlayerId;
  /** `performance.now()` when the wait started, for the «· 12 s» counter */
  since?: number;
  /** seconds after `since` before the counter appears (remote 10, sending 1.5); omitted = no counter */
  counterAfter?: number;
}

/** State of one persistent action button (the node never changes, only state and label). */
export interface ActionState {
  /** visible at all (hidden buttons are `inert`) */
  shown: boolean;
  /** enabled; a disabled button keeps its place with a dashed border */
  enabled: boolean;
  /** label override («Accetta la rivincita»); omitted = the default label */
  label?: string;
  /** why it is disabled, shown next to it and in its accessible name («Scegli prima 2 slot») */
  reason?: string;
}

/** The action row of the Scheda. Omitted entries are hidden. */
export interface Actions {
  /** Reroll [R] (place mode) */
  reroll?: ActionState;
  /** Scambia [Invio] (swap mode) */
  confirm?: ActionState;
  /** Passa [P] (swap mode) */
  pass?: ActionState;
}

/* ──────────────────────────────────────────────────────────────
   Sheets (zone S + scrim)
   ────────────────────────────────────────────────────────────── */
/** Contents of the pause / quit sheet (§1 «Abbandono»). */
export interface PauseInfo {
  /** online match: title «Menu · la partita continua per <opponent>», never «pausa» */
  online: boolean;
  /** opponent's display name (online wording) */
  opponent: string;
  /** match mode */
  mode: MatchMode;
  /** human label of the mode («Due giocatori», «Contro la CPU», «Online») */
  modeLabel: string;
  /** archive seed, shown as «archivio #seed» */
  seed: number | string;
  /** online room code, `null` offline */
  room: string | null;
}

/** A blocking notice with one `[data-ok]` button («PARTITA INTERROTTA» + «Torna al titolo»). */
export interface NoticeInfo {
  /** title, uppercase label */
  title: string;
  /** one-sentence reason */
  body: string;
  /** button label */
  action: string;
}

/** The match modifier, as the modifier sheet shows it. */
export interface ModifierInfo {
  /** modifier id (`standard` never gets a MOD chip) */
  id: ModifierId;
  /** label («OVERDRIVE FINALE»), never the code */
  label: string;
  /** effect in one sentence */
  blurb: string;
  /** accent colour, used only for marks (bar, pedestal), never for text */
  color: string;
  /** archive seed (moved to the pause sheet afterwards) */
  seed: number | string;
}

/* ──────────────────────────────────────────────────────────────
   Masthead, net line, ticker, team sheet, system corner, victory
   ────────────────────────────────────────────────────────────── */
/** One seat of the Masthead. */
export interface SeatInfo {
  /** seat */
  side: PlayerId;
  /** player name (≤ 16), fitted once in matchStart down to 12 px */
  name: string;
  /** tag after the name: «TU» (online, local seat), «CPU», or none */
  tag: 'TU' | 'CPU' | null;
  /** reroll still available (status chip) */
  reroll: boolean;
  /** final swap still available (status chip) */
  swap: boolean;
  /** score, shown only from SHOWDOWN (`null` in the draft) */
  score: number | null;
}

/** Masthead mode: draft (label + 14 ticks) or showdown (7-cell strip). */
export type MastMode = 'draft' | 'showdown';

/** One cell of the showdown strip / the victory strip. */
export interface RoundCell {
  /** category word */
  word: string;
  /** winner of the round (`null` = tie), `undefined` = not played yet */
  winner?: PlayerId | null;
  /** totals P1 / P2 once played */
  totals?: [number, number];
}

/** Network line tone (§1 «Rete»). */
export type NetTone = 'ok' | 'warn' | 'bad';
/** Which seat the network line sits under: the local player or the opponent. */
export type NetSide = 'me' | 'opp';

/** One message of the ticker (low band, one at a time, queue ≤ 3, dropped after 3 s). */
export interface TickerItem {
  /** parsed content (see `parseToast`) or plain text */
  content: DocumentFragment | string;
  /** seal of the player it concerns, if any (never coloured text) */
  side?: PlayerId;
  /** ms on screen (default HOLD.ticker) */
  hold?: number;
}

/** One column of the Squadra · S table. */
export interface TeamCol {
  /** category word */
  word: string;
  /** P1 / P2 short names (`null` = empty slot, shown as «—») */
  names: [string | null, string | null];
  /** P1 / P2 totals (`null` = empty) */
  totals: [number | null, number | null];
  /** who is ahead now (`null` = tie or both empty) */
  ahead: PlayerId | null;
}

/** Synergy count line of the Squadra («■ 6 · +41 · aura +5»). */
export interface TeamCounts {
  /** linked slabs */
  links: number;
  /** total synergy bonus */
  bonus: number;
  /** captain aura */
  aura: number;
  /** detail lines shown on focus («CONSIGLIO DEL MALE · 2, 5 · +8») */
  detail: readonly string[];
}

/** An award of the victory foot (MVP / Clutch), rebuilt from the round index with the category word. */
export interface Award {
  /** «MVP» / «CLUTCH» */
  title: string;
  /** character name */
  name: string;
  /** seat */
  side: PlayerId;
  /** «+27 in Intelligenza» */
  line: string;
}

/** How the match was decided. */
export type DecidedBy = 'points' | 'sudden' | 'coin';

/** Victory board data. */
export interface VictoryInfo {
  /** winner seat */
  winner: PlayerId;
  /** winner display name */
  name: string;
  /** final score [P1, P2] */
  score: [number, number];
  /** how it was decided */
  decided: DecidedBy;
  /** the 7 rounds */
  rounds: readonly RoundCell[];
  /** MVP and Clutch */
  awards: readonly Award[];
}

/** Rematch line state (online): drives `[data-rematch]` and `[data-rematch-line]`. */
export interface RematchInfo {
  /** button label («Rivincita», «Accetta la rivincita», «Rivincita · in attesa…») */
  label: string;
  /** button enabled */
  enabled: boolean;
  /** status sentence («Beta vuole la rivincita»), `null` = empty */
  line: string | null;
}

/* ──────────────────────────────────────────────────────────────
   Component interfaces (implemented in step 3; `Api` suffix avoids clashing with the classes)
   ────────────────────────────────────────────────────────────── */
/** Targa.ts: exclusive occupancy manager of zone G (not a container). */
export interface TargaApi {
  /** Put `el` in the Targa; finishes an occupant of priority ≤. Returns its release. */
  claim(kind: TargaKind, el: HTMLElement, opts?: TargaClaimOptions): Release;
  /** Bring the occupant to its final (collapsed) state without animation; also called on every Scheda mode change. */
  finish(): void;
  /** Current occupant kind, `null` when empty. */
  readonly occupant: TargaKind | null;
}

/** Scheda.ts: the decision panel of zone S. */
export interface SchedaApi {
  /** one-line reveal («Satoru Gojo · MYTHIC · OVR 86 · motto») */
  reveal(id: Identity): void;
  /** decision / watch / sending (the prompt tone tells which) */
  place(id: Identity, cols: readonly PlaceCol[], prompt: Prompt, actions: Actions): void;
  /** final swap */
  swap(cols: readonly SwapCol[], head: SwapHead, prompt: Prompt, actions: Actions): void;
  /** highlight a column (0-based, `null` = none); on a taken column the occupant goes into the prompt */
  hover(i: number | null): void;
  /** replace the prompt line */
  setPrompt(p: Prompt): void;
  /** update the persistent action buttons */
  setActions(a: Actions): void;
  /** hide (between phases) */
  hide(): void;
}

/** Sheet.ts: modal sheets (`.va-modal > .va-card[data-kind]`) with focus trap and input block. */
export interface SheetApi {
  /** modifier in the Targa; click / Enter / Space anywhere or 2.8 s closes it */
  modifier(def: ModifierInfo): Promise<void>;
  /** pause / quit sheet; resolves `true` to leave the match */
  pause(info: PauseInfo): Promise<boolean>;
  /** blocking notice with one `[data-ok]` button */
  notice(n: NoticeInfo): Promise<void>;
  /** close whatever is open (resolving pause as `false`, the others as dismissed) */
  close(): void;
  /** a sheet is open (input to the game is blocked) */
  readonly open: boolean;
}

/** Masthead.ts: seats ×2 + rail. */
export interface MastheadApi {
  setPlayers(seats: readonly [SeatInfo, SeatInfo]): void;
  setActive(p: PlayerId | null): void;
  mode(m: MastMode): void;
  /** draft progress: picks done (0–14) */
  setProgress(done: number, total: number): void;
  /** rail label («ESTRAZIONE 03/14», «SCAMBIO FINALE · ■ P1») */
  setLabel(text: string, side?: PlayerId): void;
  /** MOD chip (`null` = STANDARD, no chip) */
  setModifier(label: string | null): void;
  /** showdown strip */
  setRounds(cells: readonly RoundCell[], current: number | null): void;
  /** rectangle of a FLIP destination */
  rectOf(target: 'seat0' | 'seat1' | 'label' | 'mod'): DOMRect;
  show(on: boolean): void;
}

/** NetLine.ts: the network line under the seat concerned. */
export interface NetLineApi {
  set(text: string | null, tone: NetTone, side: NetSide): void;
  clear(): void;
}

/** Ticker.ts: low band, one message at a time. */
export interface TickerApi {
  push(item: TickerItem): void;
  clear(): void;
}

/** TeamSheet.ts: Squadra · S. */
export interface TeamSheetApi {
  /** variant: band (on request, replaces the Scheda) or lanes (21:9 persistent) */
  readonly variant: 'band' | 'lanes';
  set(cols: readonly TeamCol[], counts: readonly [TeamCounts, TeamCounts]): void;
  toggle(on?: boolean): void;
  readonly open: boolean;
}

/** SystemCorner.ts: «Esc · menu» / «Spazio · salta». */
export interface SystemCornerApi {
  set(kind: 'menu' | 'skip' | null): void;
}

/** VictoryBoard.ts: head (G) + foot (S). */
export interface VictoryBoardApi {
  show(v: VictoryInfo): void;
  /** the foot enters after the LED wave */
  showFoot(): void;
  rematch(r: RematchInfo): void;
  hide(): void;
}

/* ──────────────────────────────────────────────────────────────
   Ports
   ────────────────────────────────────────────────────────────── */
/**
 * Diegetic table port (implemented by SceneManager; `attach({ rig, table })`).
 * Kept structurally compatible with SceneManager and with the current HUDController's TablePort.
 */
export interface TablePort {
  /** engrave the player names on the side decals (`null` clears them); `localSeat` adds «TU» */
  setSideLabels(names: readonly [string, string] | null, localSeat?: PlayerId | null): void;
  /** light the engravings of a category (`null` = none) */
  highlightCategory(i: number | null): void;
  /** duration in seconds of the victory LED wave with `laps` laps */
  scoreWaveDuration(laps: number): number;
  /** echo of the HUD numbers on a well floor (`?diegetic=wells` only; no-op otherwise) */
  setEcho?(player: PlayerId, slot: number, text: string | null): void;
}
