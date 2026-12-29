// Decides what is worth telling. Everything that could be said about a move gets points, and only what reaches the bar is
// told and shown. The points come from the rules of chess and from the story so far, never from an engine.
import type { Role } from 'chessops/types';
import { VALUE } from './facts.ts';
import type { Act } from './war.ts';

/** Fewer points than this, and it isn't mentioned. */
export const BAR = 40;
/** After a quiet stretch smaller things are worth a mention too, but nothing is told only to fill the silence. */
const PER_QUIET_MOVE = 3;
const MOST_FOR_QUIET = 15;

/** What a move is worth by itself. */
const ACTS: Record<Act, number> = {
  // It decides the battle, or could.
  'ends it': 100, arrives: 90, 'one step away': 76, 'attacks the commander and another': 74, 'attacks the commander with someone behind': 74, 'finds the killer': 70,
  'takes cover': 62, 'stands in the way': 60, 'attacks the commander': 58, 'two steps away': 58,
  // Somebody is in danger, or isn't any more.
  'attacks two': 62, 'steps in between': 60, 'attacks one with another behind': 58, 'gets away': 32, 'opens the way': 50, 'attacks someone bigger': 50, 'guards someone in danger': 36,
  'commander guards': 48, 'commander attacks': 45, 'commander goes out': 45, 'only one in between': 40, 'attacks one': 35, 'commander gets away': 34, 'commander alone': 33,
  // It means something to somebody, or changes who can go where.
  'free to run': 46, 'takes the tower': 45, 'goes back to the dead': 38, 'goes below': 44, hunts: 42, 'closes in': 40, 'blocks the road': 38, 'pulls back alone': 34, holds: 30,
  // Moves that only get ready for others.
  guards: 28, 'keeps out': 28, contests: 28, 'open road': 26, 'clears the way': 26, 'lines up': 26, 'commander moves': 24, 'comes out': 42, joins: 22, frees: 20, 'pulls back': 18, watches: 16, 'goes on': 12,
  // A death is always told. See `rate`.
  kills: 50, 'kills from far': 50, 'kills someone guarded': 50, 'kills someone alone': 50, 'kills a killer': 60, 'strikes back': 52, 'kills before being killed': 52, 'kills to save': 56,
  'kills after threatening': 52, 'a pawn kills a queen': 70, 'queens fight': 70, 'kills someone hurrying past': 55, 'commander kills': 60,
};
/** What else there may be to tell, besides the move. */
export const EXTRAS = {
  'queen dies': 95, 'somebody close dies': 80, 'first danger': 60, 'first death': 58, 'somebody known dies': 56, introduction: 48, 'how it stands': 44, 'aside about a death': 42, together: 36, aside: 34, 'who holds what': 30,
} as const;

export interface Moment {
  act: Act | undefined;
  /** The first move of the battle. */
  first: boolean;
  check: boolean;
  promotion: boolean;
  /** Who died, and whether the story has told you anything about them. */
  dead?: { role: Role; known: boolean } | undefined;
  /** What there is to win or to lose, in points: what an attack would win, or what somebody would have died for. */
  stake?: number | undefined;
  /** The same for an attack that is made while doing something else. */
  besides?: number | undefined;
  /** How far a pawn that is stopped had come, in rows. */
  stopped?: number | undefined;
  /** Whether the story knows whoever moves, and whether there is something in the past that led to this. */
  known: boolean;
  follows: boolean;
}

/** How much a move matters to the story, from 0 to about 100. */
export function rate({ act, first, check, promotion, dead, stake = 0, besides, stopped = 0, known, follows }: Moment): number {
  let points = act ? ACTS[act] : 0;
  if (dead) points += VALUE[dead.role] * 5 + (dead.known ? 12 : 0);
  points += Math.min(9, Math.max(0, stake)) * 3;
  points += Math.max(0, stopped - 3) * 6;
  if (besides !== undefined) points = Math.max(points, ACTS['attacks one'] + besides * 3);
  if (known) points += 4;
  if (follows) points += 6;
  // Nothing small ever happens to a king.
  if (check) points = Math.max(points, 58);
  if (promotion) points = Math.max(points, 90);
  if (first) points = Math.max(points, 60);
  return Math.min(100, points);
}
/** What a silence adds: `quiet` is how many moves have gone by since something mattered. */
export const forQuiet = (quiet: number): number => Math.min(MOST_FOR_QUIET, Math.max(0, quiet) * PER_QUIET_MOVE);
