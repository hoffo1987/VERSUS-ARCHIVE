/**
 * Short, dry sounds for the things the camera sees. A recording in the
 * archive can carry the room or the impact. This layer gives it a source,
 * e.g. the paper leaving the deck, the bowstring or the paw on the floor.
 * The notes of the playable instruments live in instruments.ts.
 */
export const SURFACES = [
  'paper', 'cloth', 'wing', 'gust', 'string', 'wood', 'hoof', 'knock', 'land',
  'rubble', 'steel', 'chain', 'hammer', 'glass', 'latch', 'engine', 'servo',
  'shot', 'ray', 'spark', 'chip', 'heart', 'surge', 'gong', 'choir', 'chime',
  'fire', 'drop', 'splash', 'ice', 'growl', 'spring', 'drum', 'pulse',
  'reed', 'whistle', 'ping', 'bite', 'burst', 'flurry', 'clap', 'spray', 'buckshot', 'pistol',
  'goose', 'duck', 'bray', 'roar', 'chainsaw', 'bike', 'jet', 'thunder', 'chant',
  'deal', 'slide', 'unlock', 'vault',
] as const;
export type Surface = typeof SURFACES[number];
