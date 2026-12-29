import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { describe, expect, test } from 'vitest';
import { Game } from '../src/chess/game.ts';
import { readLegalMove } from '../src/chess/moves.ts';
import { BotPlayer, thinkingTime } from '../src/players/bots/bot.ts';
import { chooseMove, positionKey, type Choice } from '../src/players/bots/choose.ts';
import { COMMANDERS, highestLevel, lowestLevel, readCommander } from '../src/players/bots/commanders.ts';
import { readInfo, winChance } from '../src/players/bots/stockfish.ts';
import { nodeEngines } from '../tools/node-engines.ts';

const engines = await nodeEngines();
const commander = (id: string) => COMMANDERS.find((c) => c.id === id)!;
const load = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
const START = makeFen(Chess.default().toSetup());

describe('commander files', () => {
  test('all six, weakest first, with the right level ranges', () => {
    expect(COMMANDERS.map((c) => [c.name, lowestLevel(c), c.homeLevel, highestLevel(c)])).toEqual([
      ['Tobin', 600, 700, 1000],
      ['Aldith', 700, 1000, 1300],
      ['Garrick', 1000, 1300, 1600],
      ['Ruark', 1300, 1600, 1900],
      ['Isaude', 1600, 1900, 2200],
      ['Osmund', 1900, 2200, 2500],
    ]);
  });
  test('bad data is refused', () => {
    expect(() => readCommander({ id: 'x' })).toThrow();
  });
  test('each has openings for White and Black', () => {
    for (const { openings } of COMMANDERS) {
      expect(openings.length).toBeGreaterThanOrEqual(4);
    }
  });
});

test('reads Stockfish output', () => {
  expect(readInfo('info depth 9 multipv 2 score cp -76 nodes 1 pv f6e4 c4f7')).toEqual({ uci: 'f6e4', score: -76 });
  expect(readInfo('info depth 9 score mate 2 nodes 1 pv a1a2')).toEqual({ uci: 'a1a2', score: 9998 });
  expect(readInfo('info depth 9 score mate -3 nodes 1 pv a1a2')).toEqual({ uci: 'a1a2', score: -9997 });
  expect(readInfo('info depth 9 score cp 5 upperbound nodes 1 pv a1a2')).toBeUndefined();
  expect(winChance(0)).toBe(50);
});

describe('choosing', () => {
  const ask = (id: string, fen: string, extra = {}) => chooseMove(commander(id), {
    pos: load(fen), history: ['x'], seen: new Map(), level: commander(id).homeLevel, random: 0.5, ...extra,
  }, engines.maia, engines.stockfish);

  test('the same seed gives the same move', async () => {
    const moves = await Promise.all([1, 1, 2, 3, 4, 5, 6].map((seed) =>
      new BotPlayer(commander('osmund'), 2200, seed, engines).nextMove(START, [])));
    expect(moves[0]).toBe(moves[1]);
    expect(new Set(moves).size).toBeGreaterThan(1);
  });

  test('style moves the chances the right way', async () => {
    const share = (choice: Choice, uci: string) => {
      const total = choice.candidates.reduce((sum, c) => sum + c.weight, 0);
      return (choice.candidates.find((c) => c.uci === uci)?.weight ?? 0) / total;
    };
    // White can trade knights on d4... Aldith wants to, Isaude doesn't.
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq - 1 5';
    const at = { level: 1500 };
    expect(share(await ask('aldith', fen, at), 'c6d4')).toBeGreaterThan(share(await ask('isaude', fen, at), 'c6d4') * 2);
  });

  test('does not repeat a won position into a draw', async () => {
    const fen = '7k/8/8/8/8/8/5Q2/6K1 w - - 0 1';
    const favourite = (await ask('tobin', fen)).candidates[0]!.uci;
    const next = load(fen);
    next.play(readLegalMove(next, favourite)!);
    const again = await ask('tobin', fen, { seen: new Map([[positionKey(next), 2]]) });
    expect(again.candidates.length).toBeGreaterThan(0);
    expect(again.candidates.map((c) => c.uci)).not.toContain(favourite);
  });

  test.each(['isaude', 'osmund'])('%s finishes a simple win', async (id) => {
    const game = new Game('8/8/3k4/8/8/3K4/8/R7 w - - 0 1');
    const bot = new BotPlayer(commander(id), commander(id).homeLevel, 1, engines);
    while (!game.end) game.play(await bot.nextMove(game.fen, []));
    expect(game.end).toEqual({ winner: 'white', reason: 'checkmate' });
  }, 30_000);
});

test('thinking never risks the clock', () => {
  const choice: Choice = {
    uci: 'a', byStockfish: false,
    candidates: Array.from({ length: 8 }, (_, i) => ({ uci: `${i}`, chance: 0.12, weight: 1, signals: {}, loss: 0 })),
  };
  expect(thinkingTime(choice, 5, { remainingMs: 5_000, incrementMs: 0 }, 1, 40)).toBeLessThanOrEqual(150);
  expect(thinkingTime(choice, 5, { remainingMs: 600_000, incrementMs: 0 }, 0.5, 40)).toBeGreaterThan(3_000);
  // Without a clock they still take their time, and no longer than that.
  expect(thinkingTime(choice, 5, { remainingMs: Infinity, incrementMs: 0 }, 1, 40)).toBeLessThan(15_000);
});
