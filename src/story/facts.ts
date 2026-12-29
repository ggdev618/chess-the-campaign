// Turns moves that have been played into plain facts. Nothing here knows what
// could happen next, and no engine opinion ever gets in.
import type { Color, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare } from 'chessops/util';
import type { EndReason, Game, PieceId, PlayedMove } from '../chess/game.ts';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export type Fact =
  | { kind: 'move'; ply: number; piece: PieceId; from: string; to: string; first: boolean }
  | {
    kind: 'capture'; ply: number; by: PieceId; victim: PieceId; square: string;
    enPassant: boolean;
    /** The victim had never moved. */
    waited: boolean;
    /** The victim captured this person here one move ago. */
    answers?: PieceId;
  }
  | { kind: 'check'; ply: number; by: PieceId[] }
  | { kind: 'castle'; ply: number; king: PieceId; rook: PieceId }
  | { kind: 'promotion'; ply: number; piece: PieceId; to: Role }
  /** Material given up and not won back within two moves each. Known only afterwards. */
  | { kind: 'sacrifice'; ply: number; side: Color; lost: PieceId[] }
  | { kind: 'phase'; ply: number; phase: Phase }
  /** Someone has been clearly ahead in pieces for a while. */
  | { kind: 'lead'; ply: number; side: Color }
  /** Two pairs of pawns stand head to head. */
  | { kind: 'locked'; ply: number }
  | { kind: 'end'; ply: number; winner?: Color; how: EndReason };

export const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const HOME: Role[] = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];

export const colorOf = (id: PieceId): Color => (id.startsWith('white') ? 'white' : 'black');
export const startKing = (color: Color): PieceId => (color === 'white' ? 'white-e1' : 'black-e8');
export const startOf = (id: PieceId): Square => parseSquare(id.slice(6))!;
/** The role a piece began with. */
export function firstRole(id: PieceId): Role {
  const square = startOf(id);
  const rank = square >> 3;
  return rank === 1 || rank === 6 ? 'pawn' : HOME[square & 7]!;
}

const LEAD = 5;
const LEAD_PLIES = 6;

export class FactReader {
  private roles = new Map<PieceId, Role>();
  private moved = new Set<PieceId>();
  private moves: PlayedMove[] = [];
  /** White's material minus Black's, after each ply. */
  private balance = [0];
  private phase: Phase = 'opening';
  private leading?: { side: Color; plies: number };
  private locked = false;

  constructor(game: Game) {
    for (const id of game.pieces().values()) this.roles.set(id, firstRole(id));
  }

  /** Call once after each move. */
  read(game: Game, move: PlayedMove): Fact[] {
    const { ply, piece, color } = move;
    const facts: Fact[] = [{
      kind: 'move', ply, piece, from: makeSquare(move.from), to: makeSquare(move.to), first: !this.moved.has(piece),
    }];
    let change = 0;

    if (move.captured) {
      const victim = move.captured.piece;
      const previous = this.moves.at(-1);
      const answers = previous?.piece === victim ? previous.captured?.piece : undefined;
      facts.push({
        kind: 'capture', ply, by: piece, victim, square: makeSquare(move.captured.square),
        enPassant: move.captured.square !== move.to,
        waited: !this.moved.has(victim),
        ...(answers && { answers }),
      });
      change += VALUE[this.roles.get(victim)!];
      this.roles.delete(victim);
    }
    if (move.castled) facts.push({ kind: 'castle', ply, king: piece, rook: move.castled.rook });
    if (move.promotion) {
      facts.push({ kind: 'promotion', ply, piece, to: move.promotion });
      change += VALUE[move.promotion] - VALUE.pawn;
      this.roles.set(piece, move.promotion);
    }
    if (move.check) {
      const by = [...game.position().ctx().checkers].map((square) => game.pieceAt(square)!);
      facts.push({ kind: 'check', ply, by });
    }
    this.moved.add(piece);
    if (move.castled) this.moved.add(move.castled.rook);
    this.moves.push(move);
    this.balance.push(this.balance.at(-1)! + (color === 'white' ? change : -change));

    this.addSacrifice(facts, ply - 4, ply);
    this.addPhase(facts, ply);
    this.addLead(facts, ply);
    this.addLocked(facts, game, ply);
    if (game.end) this.addEnd(facts, game);
    return facts;
  }

  /** For endings that aren't a move: time, resignation. */
  finish(game: Game): Fact[] {
    const facts: Fact[] = [];
    this.addEnd(facts, game);
    return facts;
  }

  private addEnd(facts: Fact[], game: Game): void {
    const { winner, reason } = game.end!;
    const ply = this.moves.length;
    // Giving up a piece and mating before it could be won back counts too.
    if (reason === 'checkmate') {
      for (let given = Math.max(1, ply - 3); given < ply; given++) {
        if (this.moves[given - 1]!.color === winner) this.addSacrifice(facts, given, ply);
      }
    }
    facts.push({ kind: 'end', ply, how: reason, ...(winner && { winner }) });
  }

  private addSacrifice(facts: Fact[], given: number, now: number): void {
    const move = this.moves[given - 1];
    if (given < 1 || !move) return;
    const sign = move.color === 'white' ? 1 : -1;
    const before = this.balance[given - 1]! * sign;
    if (this.balance[given + 1]! * sign > before - 2 || this.balance[now]! * sign > before - 2) return;
    const lost = this.moves.slice(given, now)
      .filter((m) => m.color !== move.color && m.captured).map((m) => m.captured!.piece);
    facts.push({ kind: 'sacrifice', ply: now, side: move.color, lost });
  }

  private addPhase(facts: Fact[], ply: number): void {
    const pieces = [...this.roles.values()].filter((role) => role !== 'pawn' && role !== 'king').length;
    const next: Phase = pieces <= 6 ? 'endgame' : pieces <= 12 || this.phase === 'middlegame' ? 'middlegame' : 'opening';
    if (next === this.phase || this.phase === 'endgame') return;
    this.phase = next;
    facts.push({ kind: 'phase', ply, phase: next });
  }

  private addLead(facts: Fact[], ply: number): void {
    const balance = this.balance.at(-1)!;
    const side: Color = balance > 0 ? 'white' : 'black';
    if (Math.abs(balance) < LEAD) this.leading = undefined;
    else if (this.leading?.side !== side) this.leading = { side, plies: 1 };
    else if (++this.leading.plies === LEAD_PLIES) facts.push({ kind: 'lead', ply, side });
  }

  private addLocked(facts: Fact[], game: Game, ply: number): void {
    if (this.locked) return;
    const { board } = game.position();
    let pairs = 0;
    for (const square of board.pawn.intersect(board.white)) {
      if (board.pawn.intersect(board.black).has(square + 8)) pairs++;
    }
    if (pairs < 2) return;
    this.locked = true;
    facts.push({ kind: 'locked', ply });
  }
}
