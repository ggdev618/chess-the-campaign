// Checks and loads everything that is written: the war, and the sentences for moves.
import { z } from 'zod';
import moves from '../../content/moves.json' with { type: 'json' };
import valley from '../../content/wars/the-valley.json' with { type: 'json' };

const BANNED = /\b(destiny|darkness|honou?r|legend(s|ary)?)\b/i;
const MOST_SENTENCES = 6;
const MOST_WORDS = 32;

/** What is wrong with a piece of story text, going by length and banned words. */
export function textProblems(text: string): string[] {
  const sentences = text.split(/(?<=[.?!])\s+/);
  const problems: string[] = [];
  if (sentences.length > MOST_SENTENCES) problems.push(`more than ${MOST_SENTENCES} sentences`);
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/).length;
    if (words > MOST_WORDS) problems.push(`${words} words in one sentence`);
  }
  if (BANNED.test(text)) problems.push('uses a banned word');
  return problems;
}

export const Text = z.string().min(1).superRefine((text, context) => {
  for (const message of textProblems(text)) context.addIssue({ code: 'custom', message: `"${text}": ${message}` });
});

/** Things in the battle that mean something between you and the commander. Each is told once. */
export const TURNS = [
  'you kill first', 'they kill first', 'they are in danger', 'you are in danger',
  'their queen dies', 'your queen dies', 'ten are dead',
  'you are winning', 'you are losing', 'few are left',
] as const;
export type Turn = (typeof TURNS)[number];

/** "they leave" and "you leave" are for time and resignation: nobody was surrounded. */
export const ENDINGS = ['win', 'they leave', 'loss', 'you leave', 'draw'] as const;
export type Ending = (typeof ENDINGS)[number];

/** What has to have just happened for the story to turn to the commander. {v} is whoever has just died. */
export const WHENS = ['theyLose', 'youLose', 'theyAttack', 'youAttack', 'theyCastle', 'quiet'] as const;
export type When = (typeof WHENS)[number];

/** Who is in a picture of the opening: you, them, or anybody of either side. */
const Somebody = z.enum(['you', 'them', ...(['our', 'their'] as const).flatMap((side) => (['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] as const).map((role) => `${side} ${role}` as const))]);
export type Somebody = z.infer<typeof Somebody>;
/** One part of the opening: what is said, and what is seen while it is. */
const Shown = z.strictObject({
  text: Text,
  scene: z.strictObject({
    action: z.enum(['vista', 'stand', 'commander', 'over', 'watch', 'ford', 'kill', 'grave', 'withdraw', 'walk', 'memory', 'meet']),
    ground: z.enum(['yourPalace', 'theirPalace', 'gate', 'camp', 'wheat', 'river', 'village', 'woods']),
    actor: Somebody, friends: z.array(Somebody).default([]), foes: z.array(Somebody).default([]), dead: Somebody.optional(),
  }),
});
export type Shown = z.infer<typeof Shown>;

const Commander = z.strictObject({
  /** What the battle calls them, once their full name has been read. */
  called: z.string(),
  pronoun: z.enum(['he', 'she', 'they']),
  /** What is between you and them. Read before the first move. */
  history: z.array(Shown).min(1),
  /** Each follows from something that has just happened. They may rely on `history`, and on nothing else. */
  asides: z.array(z.strictObject({ when: z.enum(WHENS), text: Text })).min(1),
  turns: z.record(z.enum(TURNS), Text),
  endings: z.record(z.enum(ENDINGS), Text),
});
export type CommanderStory = z.infer<typeof Commander>;

const WarFile = z.strictObject({
  id: z.string(),
  title: z.string(),
  /** {Y} is the player's king: "King" and the name that was typed in, or "the king". First the two kingdoms, then who the enemy is, then your queen, then the start. */
  opening: z.array(Shown).min(1),
  queen: Shown,
  closing: Shown,
  commanders: z.record(z.string(), Commander),
  results: z.strictObject({
    win: Text, 'they leave': z.strictObject({ time: Text, resign: Text }), loss: Text, 'you leave': z.strictObject({ time: Text, resign: Text }), draw: Text,
  }),
});
export type War = z.infer<typeof WarFile>;

/** What a move does. `ideas.ts` says when each is true, and `tests/witness.ts` checks it. */
export const ACTS = [
  'attacks one', 'attacks someone bigger', 'attacks two', 'attacks the commander', 'attacks the commander and another',
  'attacks the commander with someone behind', 'attacks one with another behind', 'only one in between', 'opens the way', 'hunts', 'finds the killer',
  'guards', 'guards someone in danger', 'steps in between', 'stands in the way', 'gets away', 'takes the tower', 'frees', 'clears the way',
  'holds', 'joins', 'contests', 'watches', 'closes in', 'goes below', 'pulls back', 'pulls back alone', 'goes back to the dead',
  'two steps away', 'one step away', 'free to run', 'blocks the road', 'keeps out', 'open road', 'lines up', 'comes out', 'goes on', 'arrives', 'takes cover',
  'commander gets away', 'commander goes out', 'commander moves', 'commander alone', 'commander guards', 'commander attacks',
  'kills', 'kills from far', 'kills someone guarded', 'kills someone alone', 'kills a killer', 'strikes back', 'kills before being killed', 'kills to save',
  'kills after threatening', 'a pawn kills a queen', 'queens fight', 'kills someone hurrying past', 'commander kills', 'ends it',
] as const;
/** Why it is done. Always something that has really happened, or how things really stand. */
export const WHYS = [
  'why: first move', 'why: x killed', 'why: x just came', 'why: x lost a guard', 'why: x alone', 'why: x threatens', 'why: owed',
  'why: p in danger', 'why: p lost a guard', 'why: a in danger', 'why: a in danger from a killer', 'why: partner of a killer', 'why: few left',
  'why: place/wheat', 'why: place/village', 'why: place/river', 'why: place/woods',
] as const;
/** What else it does, and what it leaves behind. */
export const AFTERS = [
  'also: guards', 'also: attacks', 'after: in danger', 'after: safe again', 'after: none left', 'after: left alone', 'after: next', 'after: kills again',
] as const;
export type Act = (typeof ACTS)[number];
export type Why = (typeof WHYS)[number];
export type After = (typeof AFTERS)[number];
export type Kind = Act | Why | After;

const PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen'] as const;
/**
 * Some sentences say exactly what is done, so they decide what the scene shows. Others are only right if the two they are
 * about are in the same place, or aren't, or if one is far enough from the other to need a bow, or isn't.
 */
const Line = z.union([Text, z.strictObject({ text: Text, act: z.enum(['tower', 'plant', 'walk', 'watch', 'sneak', 'dungeon']).optional(), role: z.array(z.enum(PIECES)).optional(), where: z.enum(['together', 'apart']).optional(), range: z.enum(['near', 'far']).optional() })])
  .transform((line): Line => (typeof line === 'string' ? { text: line } : line));
export interface Line { text: string; act?: 'tower' | 'plant' | 'walk' | 'watch' | 'sneak' | 'dungeon' | undefined; role?: (typeof PIECES)[number][] | undefined; where?: 'together' | 'apart' | undefined; range?: 'near' | 'far' | undefined }
const MovesFile = z.record(z.enum([...ACTS, ...WHYS, ...AFTERS]), z.array(Line).min(1));
export type MoveTexts = Record<Kind, Line[]>;

export const readWar = (data: unknown): War => WarFile.parse(data);
export const readMoves = (data: unknown): MoveTexts => MovesFile.parse(data) as MoveTexts;
export const THE_VALLEY: War = readWar(valley);
export const MOVES: MoveTexts = readMoves(moves);
