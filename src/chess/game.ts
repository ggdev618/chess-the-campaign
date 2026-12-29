// One game of standard chess, and who every piece is.
import { Chess, castlingSide, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import type { Color, NormalMove, Role, Square } from 'chessops/types';
import { kingCastlesTo, makeSquare, opposite, rookCastlesTo } from 'chessops/util';
import { legalMoves, readLegalMove, toUci, type LegalMove } from './moves.ts';

/** Stays with a person all game, even after promotion. Named for their first square: "white-e2". */
export type PieceId = string;

export interface PlayedMove {
  /** 1 for White's first move, 2 for Black's reply, and so on. */
  ply: number;
  color: Color;
  uci: string;
  san: string;
  from: Square;
  /** Where the piece landed. For castling, the king's square. */
  to: Square;
  piece: PieceId;
  captured?: { piece: PieceId; square: Square; role: Role };
  castled?: { rook: PieceId; from: Square; to: Square };
  promotion?: Role;
  check: boolean;
}

export type EndReason =
  | 'checkmate' | 'resignation' | 'time' | 'left'
  | 'stalemate' | 'repetition' | 'fifty moves' | 'not enough pieces' | 'time, but no mate possible';

export interface GameEnd {
  /** Undefined for a draw. */
  winner?: Color;
  reason: EndReason;
}

const positionKey = (pos: Chess) => makeFen(pos.toSetup()).split(' ').slice(0, 4).join(' ');

export class Game {
  readonly startFen: string;
  private pos: Chess;
  private people = new Map<Square, PieceId>();
  private seen = new Map<string, number>();
  readonly moves: PlayedMove[] = [];
  end?: GameEnd;

  constructor(fen?: string) {
    this.pos = fen ? Chess.fromSetup(parseFen(fen).unwrap()).unwrap() : Chess.default();
    this.startFen = makeFen(this.pos.toSetup());
    for (const [square, piece] of this.pos.board) {
      this.people.set(square, `${piece.color}-${makeSquare(square)}`);
    }
    this.notePosition();
  }

  get turn(): Color { return this.pos.turn; }
  get fen(): string { return makeFen(this.pos.toSetup()); }
  get history(): string[] { return this.moves.map((move) => move.uci); }
  get inCheck(): boolean { return this.pos.isCheck(); }

  /** A copy, so nothing outside can change the game. */
  position(): Chess { return this.pos.clone(); }

  legalMoves(): LegalMove[] { return this.end ? [] : legalMoves(this.pos); }
  pieceAt(square: Square): PieceId | undefined { return this.people.get(square); }
  pieces(): ReadonlyMap<Square, PieceId> { return new Map(this.people); }

  play(uci: string): PlayedMove {
    if (this.end) throw new Error('The game is over');
    const legal = readLegalMove(this.pos, uci);
    if (!legal) throw new Error(`Illegal move ${uci} in ${this.fen}`);
    const move = normalizeMove(this.pos, legal) as NormalMove;
    const color = this.pos.turn;
    const { from } = move;
    const side = castlingSide(this.pos, move);
    const record: PlayedMove = {
      ply: this.moves.length + 1,
      color,
      uci: toUci(this.pos, move),
      san: '',
      from,
      to: side ? kingCastlesTo(color, side) : move.to,
      piece: this.people.get(from)!,
      check: false,
    };

    if (side) {
      const rookTo = rookCastlesTo(color, side);
      record.castled = { rook: this.people.get(move.to)!, from: move.to, to: rookTo };
      this.people.delete(from);
      this.people.delete(move.to);
      this.people.set(rookTo, record.castled.rook);
    } else {
      const enPassant = this.pos.board.pawn.has(from)
        && (from & 7) !== (move.to & 7) && !this.pos.board.occupied.has(move.to);
      const square = enPassant ? (from & 56) | (move.to & 7) : move.to;
      const victim = this.people.get(square);
      if (victim) record.captured = { piece: victim, square, role: this.pos.board.get(square)!.role };
      this.people.delete(square);
      this.people.delete(from);
    }
    this.people.set(record.to, record.piece);
    if (move.promotion) record.promotion = move.promotion;

    record.san = makeSanAndPlay(this.pos, move);
    record.check = this.pos.isCheck();
    this.moves.push(record);
    this.notePosition();
    return record;
  }

  resign(color: Color): void {
    this.end ??= { winner: opposite(color), reason: 'resignation' };
  }

  /** Somebody went away and didn't come back. */
  abandon(color: Color): void {
    this.end ??= { winner: opposite(color), reason: 'left' };
  }

  /** Running out of time is a draw if the other side could never mate. */
  flag(color: Color): void {
    const other = opposite(color);
    this.end ??= this.pos.hasInsufficientMaterial(other)
      ? { reason: 'time, but no mate possible' }
      : { winner: other, reason: 'time' };
  }

  private notePosition(): void {
    const key = positionKey(this.pos);
    const times = (this.seen.get(key) ?? 0) + 1;
    this.seen.set(key, times);
    if (this.pos.isCheckmate()) this.end = { winner: opposite(this.pos.turn), reason: 'checkmate' };
    else if (this.pos.isStalemate()) this.end = { reason: 'stalemate' };
    else if (this.pos.isInsufficientMaterial()) this.end = { reason: 'not enough pieces' };
    else if (times >= 3) this.end = { reason: 'repetition' };
    else if (this.pos.halfmoves >= 100) this.end = { reason: 'fifty moves' };
  }
}
