// Everything that has happened so far, in the order it happened, and what it left behind: who was looking
// after whom, who has done something for whom, and who has killed whom. Sentences get their reasons from here.
import type { Chess } from 'chessops/chess';
import type { Color, Role, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { Game, PieceId, PlayedMove } from '../chess/game.ts';
import { colorOf, firstRole, VALUE } from './facts.ts';
import { groundOf, type Ground } from './map.ts';
import { attackersOf, canTake, exchange } from './tactics.ts';

export interface Dead {
  id: PieceId; role: Role; by: PieceId; square: Square; ply: number;
  /** Who was looking after them when it happened, and who had nobody but them. */
  guards: PieceId[]; alone: PieceId[];
}
/** Somebody has been told to have guarded, or stood in front of, somebody else. */
export interface Help { by: PieceId; to: PieceId; ply: number }

/** The board at one moment, by person instead of by square. */
export class Field {
  readonly pos: Chess;
  readonly at = new Map<PieceId, Square>();
  readonly on: ReadonlyMap<Square, PieceId>;
  constructor(pos: Chess, on: ReadonlyMap<Square, PieceId>) {
    this.pos = pos;
    this.on = on;
    for (const [square, id] of on) this.at.set(id, square);
  }
  role(id: PieceId): Role { return this.pos.board.get(this.at.get(id)!)!.role; }
  has(id: PieceId): boolean { return this.at.has(id); }
  ids(color: Color): PieceId[] { return [...this.at.keys()].filter((id) => colorOf(id) === color); }
  /** Whoever could kill this person now, or, for a friend, strike back for them. The commanders only count as a last resort. */
  reaching(id: PieceId, by: Color): PieceId[] { return attackersOf(this.pos, this.at.get(id)!, by).map((square) => this.on.get(square)!); }
  guards(id: PieceId): PieceId[] { return this.reaching(id, colorOf(id)); }
  threats(id: PieceId): PieceId[] { return this.reaching(id, opposite(colorOf(id))); }
  /** What it would be worth to `by` to kill this person now, or nothing if they can't. */
  worth(by: PieceId, id: PieceId): number | undefined {
    const key = `${by} ${id}`;
    if (!this.known.has(key)) this.known.set(key, this.reaches(by, id) ? exchange(this.pos, this.at.get(by)!, this.at.get(id)!) : undefined);
    return this.known.get(key);
  }
  private readonly known = new Map<string, number | undefined>();
  /** Whoever would come out ahead by killing this person, the most dangerous first. Somebody who would only throw their own life away is no danger. */
  dangers(id: PieceId): PieceId[] {
    return this.threats(id).filter((by) => this.worth(by, id)! > 0).sort((a, b) => this.worth(b, id)! - this.worth(a, id)!);
  }
  reaches(by: PieceId, id: PieceId): boolean { return this.has(by) && this.has(id) && canTake(this.pos, this.at.get(by)!, this.at.get(id)!); }
}

/** Whoever is more than this many steps away is out of reach of a sword. They need a bow. */
export const FAR = 2;
export const steps = (a: Square, b: Square): number => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));

export class Chronicle {
  readonly dead: Dead[] = [];
  readonly helps: Help[] = [];
  readonly moved = new Set<PieceId>();
  /** Places where each side has been. */
  readonly been: Record<Color, Set<Ground>> = { white: new Set(), black: new Set() };
  readonly roles = new Map<PieceId, Role>();
  readonly you: Color;
  last?: PlayedMove;
  before: Field;
  now: Field;

  constructor(game: Game, you: Color) {
    this.you = you;
    this.now = this.before = new Field(game.position(), game.pieces());
    for (const id of this.now.at.keys()) this.roles.set(id, firstRole(id));
  }

  /** Takes in a move that has just been played. `last` is still the move before it. */
  read(game: Game, move: PlayedMove): void {
    this.before = this.now;
    this.now = new Field(game.position(), game.pieces());
    const { captured } = move;
    if (!captured) return;
    const { before, now } = this;
    const id = captured.piece;
    const mine = before.ids(colorOf(id)).filter((one) => one !== id && now.has(one) && now.role(one) !== 'king');
    this.dead.push({
      id, role: before.role(id), by: move.piece, square: captured.square, ply: move.ply,
      guards: before.guards(id).filter((one) => before.role(one) !== 'king'),
      alone: mine.filter((one) => now.guards(one).length === 0 && before.guards(one).length === 1 && before.reaches(id, one)).sort((a, b) => VALUE[now.role(b)] - VALUE[now.role(a)]),
    });
    this.roles.delete(id);
  }
  /** Called once everything about the move has been said. */
  close(move: PlayedMove): void {
    this.moved.add(move.piece);
    if (move.castled) this.moved.add(move.castled.rook);
    if (move.promotion) this.roles.set(move.piece, move.promotion);
    this.been[move.color].add(this.groundOf(move.to));
    this.last = move;
  }

  groundOf(square: Square): Ground { return groundOf(square, this.you); }
  ground(id: PieceId): Ground { return this.groundOf(this.now.at.get(id) ?? this.dead.findLast((d) => d.id === id)!.square); }
  alive(id: PieceId): boolean { return this.now.has(id); }
  death(id: PieceId): Dead | undefined { return this.dead.findLast((d) => d.id === id); }
  kills(id: PieceId): Dead[] { return this.dead.filter((d) => d.by === id); }
  roleOf(id: PieceId): Role { return this.roles.get(id) ?? this.death(id)!.role; }
  count(color: Color, role?: Role): number { return [...this.roles].filter(([id, r]) => colorOf(id) === color && (!role || r === role)).length; }
  lost(color: Color): number { return this.dead.filter((d) => colorOf(d.id) === color).length; }
  lead(color: Color): number { return [...this.roles].reduce((sum, [id, role]) => sum + (colorOf(id) === color ? VALUE[role] : -VALUE[role]), 0); }
}
