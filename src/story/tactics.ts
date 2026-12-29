// Sees what a move does to the pieces around it: who it threatens, protects,
// blocks or escapes. Only what the rules allow, never whether it is a good idea.
import { attacks, between, ray } from 'chessops/attacks';
import type { Chess } from 'chessops/chess';
import type { Color, Role, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import { VALUE } from './facts.ts';

/** A king is worth more than anything when deciding who is the bigger target. */
export const weight = (role: Role): number => (role === 'king' ? 100 : VALUE[role]);
const SLIDES: Role[] = ['bishop', 'rook', 'queen'];

/** Could the piece on `from` take whatever stands on `to`, if it were that side's turn? */
export function canTake(pos: Chess, from: Square, to: Square): boolean {
  const piece = pos.board.get(from);
  if (!piece || !attacks(piece, from, pos.board.occupied).has(to)) return false;
  const next = pos.clone();
  // For protecting: imagine that an enemy has just taken what stands there.
  const target = next.board.get(to);
  if (target && target.color === piece.color) next.board.set(to, { role: 'knight', color: opposite(piece.color) });
  next.turn = piece.color;
  next.epSquare = undefined;
  return next.dests(from).has(to);
}

export const threatsFrom = (pos: Chess, from: Square): Square[] => {
  const piece = pos.board.get(from)!;
  return [...attacks(piece, from, pos.board.occupied).intersect(pos.board[opposite(piece.color)])].filter((to) => canTake(pos, from, to));
};
export const attackersOf = (pos: Chess, square: Square, by: Color): Square[] =>
  [...pos.board[by]].filter((from) => canTake(pos, from, square));

/**
 * What taking on `to` with the piece on `from` wins or loses in points, if both sides then take back there for as long
 * as it pays, always with their weakest piece first. A foot soldier with a guard is worth -8 to a queen.
 */
export function exchange(pos: Chess, from: Square, to: Square): number {
  const piece = pos.board.get(from)!;
  const target = pos.board.get(to);
  const next = pos.clone();
  next.turn = piece.color;
  next.epSquare = undefined;
  next.play({ from, to, ...(piece.role === 'pawn' && (to < 8 || to > 55) && { promotion: 'queen' as const }) });
  const takers = attackersOf(next, to, opposite(piece.color));
  const least = Math.min(...takers.map((square) => weight(next.board.get(square)!.role)));
  // Nobody has to take back.
  const answer = Math.max(0, ...takers.filter((square) => weight(next.board.get(square)!.role) === least).map((square) => exchange(next, square, to)));
  return (target ? VALUE[target.role] : 0) - answer;
}

/** The first two enemies in a row along a line this piece can move on. */
function lines(pos: Chess, from: Square): [front: Square, back: Square][] {
  const piece = pos.board.get(from)!;
  if (!SLIDES.includes(piece.role)) return [];
  const foes = pos.board[opposite(piece.color)];
  return threatsFrom(pos, from).flatMap((front): [Square, Square][] => {
    const behind = attacks(piece, from, pos.board.occupied.without(front)).intersect(ray(from, front)).without(front);
    const back = [...behind.intersect(foes)].find((square) => between(from, square).has(front));
    return back === undefined ? [] : [[front, back]];
  });
}

export interface Seen {
  /** Enemies this piece can take now and couldn't before, the biggest first. The king is one of them when it is check. */
  threatens: Square[];
  /** Everything it can take now, new or not. */
  reaches: Square[];
  /** Another piece can now take someone, because this one is out of the way. */
  opens?: { by: Square; target: Square };
  /** Someone smaller stands in front of someone bigger, or the other way round. */
  pin?: { front: Square; back: Square };
  skewer?: { front: Square; back: Square };
  /** Behind or in front of a friend who moves along the same line. */
  linesUp?: Square;
  protects?: { friend: Square; wasAlone: boolean };
  /** Stands between an enemy and the friend that enemy could have taken. */
  blocks?: { enemy: Square; friend: Square };
  /** Could have been taken by this enemy, and now can't be taken by anyone. */
  escapes?: Square;
}

export function look(before: Chess, after: Chess, from: Square, to: Square): Seen {
  const piece = after.board.get(to)!;
  const { color } = piece;
  const foe = opposite(color);
  const role = (square: Square) => after.board.get(square)!.role;
  const biggest = (a: Square, b: Square) => weight(role(b)) - weight(role(a));

  const had = new Set(threatsFrom(before, from));
  const reaches = threatsFrom(after, to).sort(biggest);
  const seen: Seen = { reaches, threatens: reaches.filter((square) => !had.has(square)) };

  for (const by of after.board[color].without(to)) {
    if (!SLIDES.includes(role(by))) continue;
    const target = threatsFrom(after, by).filter((t) => between(by, t).has(from) && role(t) !== 'pawn' && !canTake(before, by, t)).sort(biggest)[0];
    if (target !== undefined && (!seen.opens || biggest(target, seen.opens.target) < 0)) seen.opens = { by, target };
  }

  const same = (pairs: [Square, Square][], [front, back]: [Square, Square]) => pairs.some(([a, b]) => a === front && b === back);
  const old = lines(before, from);
  for (const pair of lines(after, to).filter((p) => !same(old, p))) {
    const [front, back] = pair;
    if (role(back) === 'pawn') continue;
    if (weight(role(front)) > weight(role(back))) seen.skewer = { front, back };
    else if (weight(role(back)) >= 5 && weight(role(back)) > weight(role(front))) seen.pin = { front, back };
  }

  if (SLIDES.includes(piece.role)) {
    seen.linesUp = [...attacks(piece, to, after.board.occupied).intersect(after.board[color])].find((friend) => {
      const other = after.board.get(friend)!;
      const sideways = friend >> 3 === to >> 3;
      return !sideways && SLIDES.includes(other.role) && attacks(other, friend, after.board.occupied).has(to)
        && !attacks(piece, from, before.board.occupied).has(friend);
    });
  }

  if (piece.role !== 'king') {
    const friends = [...attacks(piece, to, after.board.occupied).intersect(after.board[color])]
      .filter((friend) => role(friend) !== 'king' && !attacks(piece, from, before.board.occupied).has(friend) && canTake(after, to, friend))
      .map((friend) => ({ friend, wasAlone: attackersOf(before, friend, color).length === 0 }))
      .sort((a, b) => Number(b.wasAlone) - Number(a.wasAlone) || biggest(a.friend, b.friend));
    if (friends[0]) seen.protects = friends[0];

    for (const friend of after.board[color].without(to)) {
      if (role(friend) === 'king' || role(friend) === 'pawn') continue;
      const enemy = [...after.board[foe]].find((e) => between(e, friend).has(to) && canTake(before, e, friend) && !canTake(after, e, friend));
      if (enemy !== undefined && (!seen.blocks || biggest(friend, seen.blocks.friend) < 0)) seen.blocks = { enemy, friend };
    }

    if (piece.role !== 'pawn') {
      const danger = attackersOf(before, from, foe).sort((a, b) => weight(before.board.get(a)!.role) - weight(before.board.get(b)!.role));
      if (danger.length && attackersOf(after, to, foe).length === 0) seen.escapes = danger[0]!;
    }
  }
  return seen;
}
