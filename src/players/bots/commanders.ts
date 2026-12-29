// Commanders are data files in content/commanders. This checks and loads them.
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import type { NormalMove } from 'chessops/types';
import { z } from 'zod';
import aldith from '../../../content/commanders/aldith.json' with { type: 'json' };
import garrick from '../../../content/commanders/garrick.json' with { type: 'json' };
import isaude from '../../../content/commanders/isaude.json' with { type: 'json' };
import osmund from '../../../content/commanders/osmund.json' with { type: 'json' };
import ruark from '../../../content/commanders/ruark.json' with { type: 'json' };
import tobin from '../../../content/commanders/tobin.json' with { type: 'json' };
import { toUci } from '../../chess/moves.ts';

export const STYLE_TRAITS = [
  'check', 'queenMove', 'trade', 'queenTrade', 'sacrifice',
  'towardKing', 'retreat', 'closed', 'guardKing', 'quiet', 'castle',
] as const;
export type StyleTrait = (typeof STYLE_TRAITS)[number];

/** 1 is neutral, 2 is twice as likely, 0.5 is half as likely. */
const Style = z.partialRecord(z.enum(STYLE_TRAITS), z.number().positive().max(20));
export type Style = z.infer<typeof Style>;

const CommanderFile = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** Lichess blitz scale. */
  homeLevel: z.number().int(),
  /** Added to the rating Maia-3 is given, so style doesn't change strength. Set by tuning games. */
  ratingShift: z.number().int(),
  plays: z.string(),
  who: z.string(),
  style: Style,
  /** Extra style for a commander who changes with the game. */
  situations: z.array(z.strictObject({
    when: z.enum(['ahead', 'behind', 'endgame']),
    style: Style,
  })).default([]),
  /** How bad a stylish move may be before Stockfish rejects it. 1 is normal for the level. */
  risk: z.number().positive(),
  finishesWithStockfish: z.boolean().default(false),
  openings: z.array(z.string()).min(1),
  thinking: z.strictObject({ seconds: z.number().positive() }),
  mood: z.strictObject({ weather: z.string(), theme: z.string() }),
});

export type Commander = Omit<z.infer<typeof CommanderFile>, 'openings'> & {
  /** Each opening as UCI moves from the start. */
  openings: string[][];
};

/** Turns "1. e4 e5 2. Nf3" into UCI moves, checking that each is legal. */
export function readOpening(text: string): string[] {
  const pos = Chess.default();
  return text.split(/\s+/).filter((word) => !/^\d+\.$/.test(word)).map((san) => {
    const move = parseSan(pos, san) as NormalMove | undefined;
    if (!move) throw new Error(`"${san}" is not a legal move in the opening "${text}"`);
    const uci = toUci(pos, move);
    pos.play(move);
    return uci;
  });
}

export function readCommander(data: unknown): Commander {
  const file = CommanderFile.parse(data);
  return { ...file, openings: file.openings.map(readOpening) };
}

export const COMMANDERS: readonly Commander[] =
  [tobin, aldith, garrick, ruark, isaude, osmund].map(readCommander);

export const LOWEST_LEVEL = 600;
export const LEVEL_RANGE = 300;
export const LEVEL_STEP = 100;

export const lowestLevel = (c: Commander) => Math.max(LOWEST_LEVEL, c.homeLevel - LEVEL_RANGE);
export const highestLevel = (c: Commander) => c.homeLevel + LEVEL_RANGE;
