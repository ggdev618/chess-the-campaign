// Describes what kind of move a move is, so a commander can prefer some kinds.
// These are plain facts about one move. Nothing here searches ahead or judges
// who is winning: Maia-3 and Stockfish do that.
import type { Chess } from 'chessops/chess';
import {
  attacks, bishopAttacks, kingAttacks, knightAttacks, pawnAttacks, rookAttacks,
} from 'chessops/attacks';
import type { Board } from 'chessops/board';
import type { Color, NormalMove, Role, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { SquareSet } from 'chessops/squareSet';
import type { Style, StyleTrait } from './commanders.ts';

/** How strongly a move shows each trait, from -1 (the opposite) to 1. */
export type Signals = Partial<Record<StyleTrait, number>>;

export const PIECE_VALUE: Record<Role, number> = {
  pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100,
};

const distance = (a: Square, b: Square) =>
  Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));

/** Rank counted from this side's back row: 0 is home, 7 is the far end. */
const rankFor = (color: Color, square: Square) => (color === 'white' ? square >> 3 : 7 - (square >> 3));

function attackersOf(board: Board, square: Square, by: Color): SquareSet {
  const { occupied } = board;
  return board[by].intersect(
    pawnAttacks(opposite(by), square).intersect(board.pawn)
      .union(knightAttacks(square).intersect(board.knight))
      .union(kingAttacks(square).intersect(board.king))
      .union(bishopAttacks(square, occupied).intersect(board.bishop.union(board.queen)))
      .union(rookAttacks(square, occupied).intersect(board.rook.union(board.queen))),
  );
}

export function describeMove(pos: Chess, move: NormalMove, uci: string): Signals {
  const me = pos.turn;
  const them = opposite(me);
  const { from } = move;
  const role = pos.board.getRole(from)!;

  const after = pos.clone();
  after.play(move);
  const board = after.board;

  if (role === 'king' && pos.board[me].has(move.to)) {
    return { castle: 1, quiet: after.isCheck() ? 0 : 1, check: after.isCheck() ? 1 : 0 };
  }

  const { to } = move;
  const enPassant = role === 'pawn' && (from & 7) !== (to & 7) && !pos.board.occupied.has(to);
  const captured: Role | undefined = enPassant ? 'pawn' : pos.board.getRole(to);
  const gained = captured ? PIECE_VALUE[captured] : 0;
  const nowRole = board.getRole(to)!;
  const value = PIECE_VALUE[nowRole];
  const check = after.isCheck();
  const signals: Signals = {};

  // What the enemy could take back on this square, at face value.
  const attackers = attackersOf(board, to, them);
  const defended = attackersOf(board, to, me).nonEmpty();
  let cheapest = Infinity;
  for (const square of attackers) {
    const attacker = board.getRole(square)!;
    if (attacker === 'king' && defended) continue;
    cheapest = Math.min(cheapest, PIECE_VALUE[attacker]);
  }
  const canBeTaken = cheapest < Infinity;

  if (role !== 'king') {
    const lost = !canBeTaken ? 0 : defended ? Math.max(0, value - cheapest) : value;
    const offered = lost - gained;
    if (offered >= 2) signals.sacrifice = 1;
    else if (offered >= 1) signals.sacrifice = 0.5;
  }

  const reach = attacks({ role: nowRole, color: me }, to, board.occupied).intersect(board[them]);
  let threat = false;
  let offersTrade = false;
  for (const square of reach) {
    const target = board.getRole(square)!;
    if (target === 'king' || target === 'pawn') continue;
    if (PIECE_VALUE[target] > value || attackersOf(board, square, them).isEmpty()) threat = true;
    else if (PIECE_VALUE[target] === value && defended) offersTrade = true;
  }

  if (role === 'queen') signals.queenMove = 1;
  if (check) signals.check = 1;

  if (captured && canBeTaken && Math.abs(gained - PIECE_VALUE[role]) <= 0) {
    signals.trade = captured === 'pawn' ? 0.5 : 1;
  } else if (offersTrade) {
    signals.trade = 0.5;
  }
  if (role === 'queen') {
    if (captured === 'queen' && canBeTaken) signals.queenTrade = 1;
    else if (defended && attackers.intersect(board.queen).nonEmpty()) signals.queenTrade = 1;
  }

  const enemyKing = board.kingOf(them)!;
  if (role === 'pawn') {
    if (rankFor(me, to) >= 4 && Math.abs((to & 7) - (enemyKing & 7)) <= 1) signals.towardKing = 0.5;
  } else if (role !== 'king') {
    const ring = kingAttacks(enemyKing).with(enemyKing);
    const before = attacks({ role, color: me }, from, pos.board.occupied).intersect(ring).size();
    const now = attacks({ role, color: me }, to, board.occupied).intersect(ring).size();
    if (now > before || ring.has(to)) signals.towardKing = 1;
    else if (distance(to, enemyKing) < distance(from, enemyKing) && distance(to, enemyKing) <= 3) {
      signals.towardKing = 0.5;
    }
    if (!captured && rankFor(me, to) < rankFor(me, from)) signals.retreat = 1;
  }

  const myKing = board.kingOf(me)!;
  if (role === 'pawn') {
    const ahead = me === 'white' ? to + 8 : to - 8;
    if (captured) signals.closed = -1;
    else if (board.pawn.has(ahead) && board[them].has(ahead)) signals.closed = 1;
    else if (pawnAttacks(me, to).intersect(board.pawn).intersect(board[them]).nonEmpty()) signals.closed = -0.5;
    // Pawns in front of a castled king are the wall. Moving them opens it.
    const file = myKing & 7;
    const castled = rankFor(me, myKing) === 0 && (file <= 2 || file >= 6);
    if (castled && Math.abs(file - (from & 7)) <= 1) signals.guardKing = -1;
  } else if (role !== 'king' && !captured) {
    const near = distance(to, myKing) <= 2;
    const wasNear = distance(from, myKing) <= 2;
    if (near && !wasNear) signals.guardKing = 1;
    else if (wasNear && !near && rankFor(me, from) > 0) signals.guardKing = -0.5;
  }

  if (!captured && !check && !threat && !move.promotion && uci.length === 4) signals.quiet = 1;
  return signals;
}

/** The multiplier a style gives a move. 1 means no opinion. */
export function styleFactor(signals: Signals, style: Style): number {
  let factor = 1;
  for (const [trait, strength] of Object.entries(style) as [StyleTrait, number][]) {
    factor *= strength ** (signals[trait] ?? 0);
  }
  return factor;
}
