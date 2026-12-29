import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { expect, test } from 'vitest';
import { legalMoves } from '../src/chess/moves.ts';

function count(pos: Chess, depth: number): number {
  const moves = legalMoves(pos);
  if (depth === 1) return moves.length;
  return moves.reduce((sum, { move }) => {
    const next = pos.clone();
    next.play(move);
    return sum + count(next, depth - 1);
  }, 0);
}

// Known values from https://www.chessprogramming.org/Perft_Results
test.each([
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['more promotions', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
])('move counts: %s', (_name, fen, counts) => {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  expect(counts.map((_, i) => count(pos, i + 1))).toEqual(counts);
});
