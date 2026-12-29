// Maia-3's input and move list, following the official code:
//   https://github.com/CSSLab/maia3 (maia3/dataset.py, maia3/utils.py)
//   https://huggingface.co/bqrio/maia3-onnx (I/O contract)
//
// The model always sees the board as if White were to move. When Black is to
// move, ranks are flipped and colours swapped, and moves are flipped back.
import type { Chess } from 'chessops/chess';
import type { Role, Square } from 'chessops/types';
import { parseSquare } from 'chessops/util';
import { legalMoves } from '../../chess/moves.ts';

export const MAIA_TOKENS = 64 * 12;
export const MAIA_MOVES = 64 * 64 + 8 * 8 * 4;

const ROLE_INDEX: Record<Role, number> = {
  pawn: 0, knight: 1, bishop: 2, rook: 3, queen: 4, king: 5,
};
const PROMOTIONS: Role[] = ['queen', 'rook', 'bishop', 'knight'];

const flip = (square: Square): Square => square ^ 56;

/** One-hot pieces, [square][piece], a1 = 0. Own pieces 0-5, enemy pieces 6-11. */
export function encodeBoard(pos: Chess): Float32Array {
  const tokens = new Float32Array(MAIA_TOKENS);
  for (const [square, piece] of pos.board) {
    const seen = pos.turn === 'white' ? square : flip(square);
    const channel = ROLE_INDEX[piece.role] + (piece.color === pos.turn ? 0 : 6);
    tokens[seen * 12 + channel] = 1;
  }
  return tokens;
}

export interface IndexedMove {
  /** Standard UCI. Castling is the king's two-square move, such as e1g1. */
  uci: string;
  index: number;
}

/** Every legal move with its place in Maia's 4352-move list. */
export function legalMaiaMoves(pos: Chess): IndexedMove[] {
  return legalMoves(pos).map(({ uci, move }) => {
    // Maia's list holds both e1g1 and e1h1, so a castling move written the
    // wrong way would fail silently. Read the squares from the UCI text.
    let from = parseSquare(uci.slice(0, 2))!;
    let to = parseSquare(uci.slice(2, 4))!;
    if (pos.turn === 'black') [from, to] = [flip(from), flip(to)];
    const index = move.promotion
      ? 4096 + (from & 7) * 32 + (to & 7) * 4 + PROMOTIONS.indexOf(move.promotion)
      : from * 64 + to;
    return { uci, index };
  });
}

export interface MoveChance {
  uci: string;
  chance: number;
}

/** Turns raw scores into chances over legal moves only, most likely first. */
export function moveChances(logits: Float32Array, legal: IndexedMove[]): MoveChance[] {
  if (legal.length === 0) return [];
  const scores = legal.map((move) => logits[move.index]!);
  const top = Math.max(...scores);
  const weights = scores.map((score) => Math.exp(score - top));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return legal
    .map((move, i) => ({ uci: move.uci, chance: weights[i]! / total }))
    .sort((a, b) => b.chance - a.chance);
}
