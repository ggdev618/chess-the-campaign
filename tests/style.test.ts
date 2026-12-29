import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { expect, test } from 'vitest';
import { readLegalMove } from '../src/chess/moves.ts';
import { describeMove, styleFactor, type Signals } from '../src/players/bots/style.ts';

function signals(fen: string, uci: string): Signals {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  const move = readLegalMove(pos, uci)!;
  // chessops' own form of castling, as the bots pass it
  if (uci === 'e1g1') move.to = 7;
  return describeMove(pos, move, uci);
}
const ITALIAN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

test.each<[string, string, string, Signals]>([
  ['castling', ITALIAN, 'e1g1', { castle: 1, quiet: 1 }],
  ['bishop takes f7 is a check and a sacrifice', ITALIAN, 'c4f7', { check: 1, sacrifice: 1, towardKing: 1 }],
  ['a quiet pawn move', ITALIAN, 'd2d3', { quiet: 1 }],
  ['early queen', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1h5', { queenMove: 1, towardKing: 1 }],
  ['knight for knight', 'r1bqkbnr/pppp1ppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq - 0 4', 'c6d4', { trade: 1 }],
  ['taking a free knight is not a trade', '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', 'c3d5', {}],
  ['queen trade', '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1d8', { queenTrade: 1, trade: 1, check: 1 }],
  ['closing the centre', 'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'e4e5', { closed: 1 }],
  ['opening the centre', 'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'e4d5', { closed: -1, trade: 0.5 }],
  ['moving the king\'s wall', '6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', 'g2g4', { guardKing: -1 }],
  ['a rook comes home', '6k1/8/8/8/5R2/8/6PP/6K1 w - - 0 1', 'f4f1', { retreat: 1, guardKing: 1 }],
])('%s', (_name, fen, uci, expected) => {
  expect(signals(fen, uci)).toMatchObject(expected);
});

test('absent traits', () => {
  expect(signals(ITALIAN, 'd2d3').sacrifice).toBeUndefined();
  expect(signals(ITALIAN, 'c4f7').quiet).toBeUndefined();
  expect(signals('4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', 'c3d5').trade).toBeUndefined();
});

test('style multiplies chances', () => {
  expect(styleFactor({ check: 1, quiet: 0 }, { check: 4, quiet: 0.5 })).toBe(4);
  expect(styleFactor({ closed: -1 }, { closed: 2 })).toBe(0.5);
  expect(styleFactor({}, { check: 4 })).toBe(1);
});
