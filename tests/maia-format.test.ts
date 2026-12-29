import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { describe, expect, test } from 'vitest';
import { encodeBoard, legalMaiaMoves, MAIA_MOVES } from '../src/players/bots/maia-format.ts';
import reference from './fixtures/maia-reference.json';

const load = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
const sq = (name: string) => name.charCodeAt(0) - 97 + (Number(name[1]) - 1) * 8;

describe('Maia-3 move list', () => {
  test.each(reference)('$name: same legal moves as the official version', ({ fen, chances }) => {
    const moves = legalMaiaMoves(load(fen));
    expect(moves.map((m) => m.uci).sort()).toEqual(Object.keys(chances[1300]).sort());
    expect(new Set(moves.map((m) => m.index)).size).toBe(moves.length);
    expect(Math.max(...moves.map((m) => m.index))).toBeLessThan(MAIA_MOVES);
  });

  // Indexes read from the official all_moves_maia3.json.
  test.each([
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1', 262],
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1c1', 258],
    ['r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8g8', 262],
    ['8/P6k/8/8/8/8/6K1/8 w - - 0 1', 'a7a8q', 4096],
    ['8/6k1/8/8/8/8/p5K1/8 b - - 0 1', 'a2a1q', 4096],
  ])('%s %s has index %i', (fen, uci, index) => {
    expect(legalMaiaMoves(load(fen)).find((m) => m.uci === uci)?.index).toBe(index);
  });
});

test('Black sees the board flipped, with its own pieces first', () => {
  const tokens = encodeBoard(load('4k3/8/8/8/8/8/P7/4K3 b - - 0 1'));
  expect(tokens.reduce((a, b) => a + b)).toBe(3);
  expect(tokens[sq('e1') * 12 + 5]).toBe(1); // own king
  expect(tokens[sq('e8') * 12 + 11]).toBe(1); // enemy king
  expect(tokens[sq('a7') * 12 + 6]).toBe(1); // enemy pawn
});
