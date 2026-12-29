// Move helpers shared by the game, the bots and the board.
import type { Position } from 'chessops/chess';
import type { NormalMove, Role } from 'chessops/types';
import { makeSquare, parseUci, roleToChar } from 'chessops/util';

export interface LegalMove {
  /** Standard UCI. Castling is the king's two-square move, such as e1g1. */
  uci: string;
  move: NormalMove;
}

export const PROMOTION_ROLES = ['queen', 'rook', 'bishop', 'knight'] as const satisfies Role[];

/**
 * chessops writes castling as "king takes own rook" (e1h1). Everything else,
 * including both engines, uses the king's real destination (e1g1).
 */
export function toUci(pos: Position, move: NormalMove): string {
  let { to } = move;
  if (pos.board.king.has(move.from) && pos.board[pos.turn].has(to)) {
    to = (move.from & 56) | (to > move.from ? 6 : 2);
  }
  return makeSquare(move.from) + makeSquare(to) + (move.promotion ? roleToChar(move.promotion) : '');
}

export function legalMoves(pos: Position): LegalMove[] {
  const moves: LegalMove[] = [];
  const add = (move: NormalMove) => moves.push({ uci: toUci(pos, move), move });
  for (const [from, dests] of pos.allDests()) {
    const pawn = pos.board.pawn.has(from);
    for (const to of dests) {
      if (pawn && (to < 8 || to >= 56)) {
        for (const promotion of PROMOTION_ROLES) add({ from, to, promotion });
      } else {
        add({ from, to });
      }
    }
  }
  return moves;
}

/** Reads a UCI move and returns it only if it is legal here. */
export function readLegalMove(pos: Position, uci: string): NormalMove | undefined {
  const move = parseUci(uci);
  if (!move || !('from' in move) || !pos.isLegal(move)) return undefined;
  const lastRank = move.to < 8 || move.to >= 56;
  const promotes = lastRank && pos.board.pawn.has(move.from);
  if (promotes !== (move.promotion !== undefined)) return undefined;
  return move;
}
