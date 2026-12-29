// How a commander picks a move. Every move comes from Maia-3 or Stockfish:
// this only filters and reweights what they suggest.
import type { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { legalMoves } from '../../chess/moves.ts';
import type { Commander, Style } from './commanders.ts';
import type { MoveChance } from './maia-format.ts';
import { winChance, type Stockfish } from './stockfish.ts';
import { describeMove, PIECE_VALUE, styleFactor, type Signals } from './style.ts';

export interface HumanModel {
  predict(pos: Chess, selfRating: number, enemyRating: number): Promise<MoveChance[]>;
}

export interface Candidate {
  uci: string;
  /** Maia-3's chance for this move. */
  chance: number;
  /** The chance after style, before it is scaled to add up to 1. */
  weight: number;
  signals: Signals;
  /** Winning chance given up against the best candidate, in percentage points. */
  loss: number;
}

export interface Choice {
  uci: string;
  candidates: Candidate[];
  byStockfish: boolean;
}

export interface Question {
  pos: Chess;
  history: string[];
  /** How often each position key has been reached. See `positionKey`. */
  seen: ReadonlyMap<string, number>;
  level: number;
  random: number;
}

const VERY_UNLIKELY = 0.01;
const MOST_CANDIDATES = 12;
const OPENING_BOOST = 8;

export const positionKey = (pos: Chess) => makeFen(pos.toSetup()).split(' ').slice(0, 4).join(' ');

/** How much winning chance a stylish move may give up: 35 points at 700, 12 at 2200. */
export function allowedLoss(level: number, risk: number): number {
  const t = Math.min(1, Math.max(0, (level - 700) / 1500));
  return (35 - 23 * t) * risk;
}

const pieceCount = (pos: Chess) =>
  pos.board.occupied.diff(pos.board.pawn).diff(pos.board.king).size();

/** Few pieces left and the enemy has at most one minor piece: a win to be finished off. */
function isSimpleWin(pos: Chess, bestScore: number): boolean {
  if (bestScore < 500 || pieceCount(pos) > 4) return false;
  let enemy = 0;
  for (const square of pos.board[pos.turn === 'white' ? 'black' : 'white']) {
    const role = pos.board.getRole(square)!;
    if (role !== 'king' && role !== 'pawn') enemy += PIECE_VALUE[role];
  }
  return enemy <= 3;
}

function openingMoves(commander: Commander, history: string[]): Set<string> {
  const next = new Set<string>();
  for (const line of commander.openings) {
    if (line.length > history.length && history.every((uci, i) => line[i] === uci)) {
      next.add(line[history.length]!);
    }
  }
  return next;
}

function pick(candidates: Candidate[], random: number): Candidate {
  const total = candidates.reduce((sum, c) => sum + c.weight, 0);
  let left = random * total;
  for (const candidate of candidates) if ((left -= candidate.weight) < 0) return candidate;
  return candidates.at(-1)!;
}

export async function chooseMove(
  commander: Commander, question: Question, maia: HumanModel, stockfish: Stockfish,
): Promise<Choice> {
  const { pos, history, seen, level, random } = question;

  // 1. What would a human of this rating play?
  const predicted = await maia.predict(pos, level + commander.ratingShift, level);

  // 2. Drop very unlikely moves.
  const likely = predicted
    .filter((move, i) => i === 0 || move.chance >= VERY_UNLIKELY)
    .slice(0, MOST_CANDIDATES);

  if (likely.length === 1 && !commander.finishesWithStockfish) {
    const only = { ...likely[0]!, weight: 1, signals: {}, loss: 0 };
    return { uci: only.uci, candidates: [only], byStockfish: false };
  }

  const fen = makeFen(pos.toSetup());
  const scores = await stockfish.score(fen, likely.map((move) => move.uci));
  const best = Math.max(...scores.values());

  // 3. Raise or lower each chance to fit the commander.
  const styles: Style[] = [commander.style];
  for (const { when, style } of commander.situations) {
    if (when === 'ahead' && best >= 150) styles.push(style);
    if (when === 'behind' && best <= -150) styles.push(style);
    if (when === 'endgame' && pieceCount(pos) <= 6) styles.push(style);
  }
  const favourites = openingMoves(commander, history);
  const legal = new Map(legalMoves(pos).map((entry) => [entry.uci, entry.move]));
  const limit = allowedLoss(level, commander.risk);

  let candidates = likely.map(({ uci, chance }): Candidate => {
    const signals = describeMove(pos, legal.get(uci)!, uci);
    let weight = styles.reduce((sum, style) => sum * styleFactor(signals, style), chance);
    if (favourites.has(uci)) weight *= OPENING_BOOST;
    const loss = winChance(best) - winChance(scores.get(uci) ?? best);
    // 4. A move that is far too weak gets no help from style. It keeps only
    // the chance a normal player of this level would have of playing it.
    if (loss > limit) weight = Math.min(weight, chance);
    return { uci, chance, weight, signals, loss };
  });

  if (commander.finishesWithStockfish && isSimpleWin(pos, best)) {
    return { uci: await stockfish.best(fen), candidates, byStockfish: true };
  }

  // Maia-3 can't see that a position is repeating, so don't let it throw away
  // a better position by accident.
  if (best >= 100) {
    const fresh = candidates.filter(({ uci }) => {
      const next = pos.clone();
      next.play(legal.get(uci)!);
      return (seen.get(positionKey(next)) ?? 0) < 2;
    });
    if (fresh.length > 0) candidates = fresh;
  }

  // 5. Pick one at random, using those chances.
  return { uci: pick(candidates, random).uci, candidates, byStockfish: false };
}
