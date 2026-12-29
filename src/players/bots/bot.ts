import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { readLegalMove } from '../../chess/moves.ts';
import type { Player, Turn } from '../player.ts';
import { chooseMove, positionKey, type Choice, type HumanModel } from './choose.ts';
import type { Commander } from './commanders.ts';
import { seeded } from '../../random.ts';
import type { Stockfish } from './stockfish.ts';

export interface Engines {
  maia: HumanModel;
  stockfish: Stockfish;
}

/** How long to pause: longer when several moves look equally good, never risking the clock. */
export function thinkingTime(choice: Choice, seconds: number, turn: Turn, random: number, ply: number): number {
  if (choice.candidates.length === 1) return Math.min(400, turn.remainingMs * 0.02);
  const total = choice.candidates.reduce((sum, c) => sum + c.chance, 0);
  const spread = choice.candidates.reduce((sum, { chance }) => {
    const p = chance / total;
    return p > 0 ? sum - p * Math.log2(p) : sum;
  }, 0);
  const opening = ply < 8 ? 0.5 : 1;
  const wanted = seconds * 1000 * opening * (0.3 + 0.5 * spread) * (0.6 + 0.8 * random);
  return Math.min(wanted, turn.remainingMs * 0.03 + turn.incrementMs * 0.5);
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

/** A commander playing one game. */
export class BotPlayer implements Player {
  readonly commander: Commander;
  readonly level: number;
  /** How the latest move was chosen. For tuning only: the story must never see it. */
  lastChoice?: Choice;
  private engines: Engines;
  private seed: number;

  constructor(commander: Commander, level: number, seed: number, engines: Engines) {
    this.commander = commander;
    this.level = level;
    this.seed = seed;
    this.engines = engines;
  }

  async nextMove(fen: string, history: string[], turn?: Turn): Promise<string> {
    const started = performance.now();
    const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    // Tied to the seed and the move number, so the same game replays the same way.
    const random = seeded(Math.imul(this.seed, 7919) + history.length);
    this.lastChoice = await chooseMove(
      this.commander,
      { pos, history, seen: countPositions(history), level: this.level, random: random() },
      this.engines.maia,
      this.engines.stockfish,
    );
    turn?.signal?.throwIfAborted();
    if (turn) {
      const pause = thinkingTime(this.lastChoice, this.commander.thinking.seconds, turn, random(), history.length);
      await wait(Math.max(0, pause - (performance.now() - started)), turn.signal);
    }
    return this.lastChoice.uci;
  }
}

function countPositions(history: string[]): Map<string, number> {
  const pos = Chess.default();
  const seen = new Map([[positionKey(pos), 1]]);
  for (const uci of history) {
    const move = readLegalMove(pos, uci);
    if (!move) break; // a game that didn't begin from the usual start
    pos.play(move);
    const key = positionKey(pos);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return seen;
}
