// What a move does, and why anyone would do it. Every idea is something the rules of chess, or the story so far,
// say is true. Nothing here knows whether it was a good move.
import { attacks } from 'chessops/attacks';
import type { Color, Role, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { Game, PieceId, PlayedMove } from '../chess/game.ts';
import { FAR, steps, type Chronicle } from './chronicle.ts';
import { startKing, startOf, VALUE } from './facts.ts';
import { columnOf, isTower, ownerOf, rowOf, words, type Ground } from './map.ts';
import type { Cast } from './people.ts';
import { look } from './tactics.ts';
import type { Who } from './words.ts';
import type { Act, Why } from './war.ts';

export interface Idea<K> {
  kind: K;
  score: number;
  who: Who;
  values?: Record<string, string>;
  /** Who is in the picture besides the one who moves. */
  friends?: PieceId[];
  foes?: PieceId[];
}
/** Somebody looking for whoever killed the one they belonged to. */
export interface Hunt { by: PieceId; for: PieceId; killer: PieceId }

export const SLIDES: Role[] = ['bishop', 'rook', 'queen'];
const OPEN: Ground[] = ['wheat', 'village', 'river', 'woods'];
const KNOWN = 8;

export class Ideas {
  private readonly past: Chronicle;
  private readonly cast: Cast;
  private readonly you: Color;
  /** Slow pieces that have been let out, and places whose use has been explained. */
  private readonly freed = new Set<PieceId>();
  private readonly explained = new Set<Ground>();
  private readonly below = new Set<Color>();
  private readonly out = new Set<Color>();
  /** The board after each side's own last move. */
  private readonly own: { [C in Color]?: Chronicle['now'] } = {};

  constructor(past: Chronicle, cast: Cast, you: Color) {
    this.past = past;
    this.cast = cast;
    this.you = you;
  }
  close(move: PlayedMove, act: Idea<Act>, why: Idea<Why> | undefined): void {
    this.own[move.color] = this.past.now;
    if (act.kind === 'frees') this.freed.add(act.who.d!);
    if (act.kind === 'commander goes out') this.out.add(move.color);
    if (act.kind === 'goes below') this.below.add(move.color);
    if (why?.kind.startsWith('why: place')) this.explained.add(this.past.groundOf(move.to));
  }

  /** What a move is when somebody dies. */
  kills(move: PlayedMove, role: Role, hunt: Hunt | undefined): Idea<Act>[] {
    const { past } = this;
    const { before, now } = past;
    const { piece: a, captured } = move;
    const v = captured!.piece;
    const found: Idea<Act>[] = [];
    const add = (kind: Act, score: number, more: Who = {}) => { found.push({ kind, score, who: { a, v, ...more }, foes: [v] }); };
    if (role === 'king') { add('commander kills', 100); return found; }
    const victim = before.role(v);
    const kills = past.kills(v);
    const far = SLIDES.includes(role) && steps(move.from, captured!.square) > FAR;
    if (captured!.square !== move.to) add('kills someone hurrying past', 100);
    if (role === 'queen' && victim === 'queen') add('queens fight', 95);
    if (role === 'pawn' && victim === 'queen') add('a pawn kills a queen', 96);
    if (hunt && hunt.killer === v) add('kills a killer', 94, { q: hunt.for });
    if (far) add('kills from far', 58);
    // If the two of them belong together, that is told by itself.
    const last = kills.filter((d) => this.cast.partner(d.id) !== v).at(-1);
    if (last && last.ply === move.ply - 1 && last.square === captured!.square) add('strikes back', 90, { q: last.id });
    const known = kills.findLast((d) => this.cast.knows(d.id) && this.cast.partner(d.id) !== v) ?? last;
    if (known) add('kills a killer', this.cast.knows(known.id) ? 78 : 66, { q: known.id });
    if ((before.worth(v, a) ?? 0) > 0) add('kills before being killed', 60);
    const saved = before.ids(move.color).filter((id) => id !== a && past.alive(id) && before.role(id) !== 'king' && (before.worth(v, id) ?? 0) > 0)
      .sort((x, y) => this.care(y) - this.care(x))[0];
    if (saved) add('kills to save', 64, { p: saved });
    if (this.own[move.color]?.reaches(a, v) && this.own[move.color]!.at.get(v) === captured!.square) add('kills after threatening', 54);
    if (before.guards(v).length === 0) add('kills someone alone', 50);
    const answer = now.threats(a).find((id) => now.role(id) !== 'king');
    if (answer) add('kills someone guarded', 48, { w: answer });
    add('kills', 40);
    return found;
  }

  /** How much it matters who this is: people you know first, then the strongest. */
  care(id: PieceId): number {
    const { past, cast } = this;
    return VALUE[past.roleOf(id)] + (cast.bondOf(id) ? KNOWN : cast.knows(id) ? KNOWN / 2 : 0) + (past.kills(id).length ? 3 : 0);
  }

  /** What a move is when nobody dies. */
  quiet(game: Game, move: PlayedMove, role: Role, wasInCheck: boolean, hunt: Hunt | undefined): Idea<Act>[] {
    const { past, cast, you } = this;
    const { before, now } = past;
    const { piece: a, color, from, to } = move;
    const foe = opposite(color);
    const id = (square: Square) => now.on.get(square)!;
    const found: Idea<Act>[] = [];
    const add = (kind: Act, score: number, who: Who = {}, people: Pick<Idea<Act>, 'friends' | 'foes'> = {}, values?: Record<string, string>) => {
      found.push({ kind, score, who: { a, ...who }, ...people, ...(values && { values }) });
    };
    const ground = past.groundOf(to);
    const arrives = past.groundOf(from) !== ground;
    const [ownKing, foeKing] = [startKing(color), startKing(foe)];
    const seen = look(before.pos, now.pos, from, to);
    const reached = seen.reaches.map(id).filter((one) => one !== foeKing);
    const fresh = seen.threatens.map(id).filter((one) => one !== foeKing);
    const guarded = now.ids(color).filter((p) => p !== a && p !== ownKing && now.reaches(a, p) && !before.reaches(a, p));
    // Nobody needs looking after who would only have cost their killer more, and nobody has been helped who is still in danger.
    const saved = (p: PieceId) => (before.has(p) && now.dangers(p).length === 0 ? before.dangers(p).find((e) => now.has(e)) : undefined);
    const alone = (p: PieceId) => before.guards(p).length === 0;
    /** Going for somebody only counts if it would pay to kill them. */
    const real = (x: PieceId) => (now.worth(a, x) ?? -1) >= 0;
    const best = (list: PieceId[], score: (one: PieceId) => number) => list.map((one) => ({ one, score: score(one) })).sort((x, y) => y.score - x.score)[0];

    if (game.end?.reason === 'checkmate') add('ends it', 300, { f: foeKing }, { foes: [foeKing] });
    if (role === 'king') {
      if (wasInCheck) add('commander gets away', 100);
      const target = best(fresh.filter(real), (x) => this.care(x));
      if (target) add('commander attacks', 44, { x: target.one }, { foes: [target.one] });
      const friend = best(guarded.filter(saved), (p) => this.care(p));
      if (friend) add('commander guards', 50, { p: friend.one }, { friends: [friend.one] });
      if (past.count(color) === 1) add('commander alone', 60);
      if (past.count(color) > 1 && past.count(color) <= 6 && rowOf(to, color) >= 3 && !this.out.has(color)) add('commander goes out', 42);
      add('commander moves', 20);
      return found;
    }

    // Commanders in danger.
    if (wasInCheck) {
      const attacker = before.pos.ctx().checkers.first();
      const e = attacker === undefined ? undefined : before.on.get(attacker);
      add('stands in the way', 100, { ...(e && { e }) }, { friends: [ownKing], foes: e && now.has(e) ? [e] : [] });
    }
    if (seen.reaches.map(id).includes(foeKing)) {
      const behind = seen.skewer && id(seen.skewer.front) === foeKing ? id(seen.skewer.back) : undefined;
      const other = reached.find((one) => now.role(one) !== 'pawn');
      if (behind) add('attacks the commander with someone behind', 112, { f: foeKing, x: behind }, { foes: [foeKing, behind] });
      else if (other) add('attacks the commander and another', 111, { f: foeKing, x: other }, { foes: [foeKing, other] });
      add('attacks the commander', 105, { f: foeKing }, { foes: [foeKing] });
    }
    // Looking for one particular person.
    if (hunt && past.alive(hunt.killer)) {
      const who = { k: hunt.killer, q: hunt.for };
      if (fresh.includes(hunt.killer)) add('finds the killer', 98, who, { foes: [hunt.killer] });
      else if (steps(to, now.at.get(hunt.killer)!) < steps(from, now.at.get(hunt.killer)!)) add('hunts', 50, who);
    }

    // Attacks.
    const target = (x: PieceId): number => {
      return 46 + now.worth(a, x)! * 5 + (now.worth(a, x)! > 1 ? 12 : 0) + (past.kills(x).length ? 6 : 0) + (cast.knows(x) ? 4 : 0) + (past.last?.piece === x ? 6 : 0);
    };
    const pair = reached.filter((x) => (now.worth(a, x) ?? 0) > 0).sort((x, y) => target(y) - target(x)).slice(0, 2);
    if (pair.length === 2 && pair.some((x) => fresh.includes(x)) && pair.some((x) => now.role(x) !== 'pawn')) {
      add('attacks two', pair.every((x) => now.role(x) !== 'pawn') ? 72 : 64, { x: pair[0], y: pair[1] }, { foes: pair });
    }
    if (seen.skewer && id(seen.skewer.front) !== foeKing && now.role(id(seen.skewer.front)) !== 'pawn' && real(id(seen.skewer.front))) {
      const [x, y] = [id(seen.skewer.front), id(seen.skewer.back)];
      add('attacks one with another behind', 74, { x, y }, { foes: [x, y] });
    }
    if (seen.opens && (now.worth(id(seen.opens.by), id(seen.opens.target)) ?? -1) >= 0) {
      const [d, x] = [id(seen.opens.by), id(seen.opens.target)];
      add('opens the way', 62, { d, x }, { friends: [d], foes: [x] });
    }
    if (seen.pin && now.role(id(seen.pin.front)) !== 'pawn') {
      const [x, y] = [id(seen.pin.front), id(seen.pin.back)];
      add('only one in between', 60, { x, y }, { foes: [x, y] });
    }
    const one = best(fresh.filter(real), target);
    if (one) add(role === 'pawn' && now.role(one.one) !== 'pawn' ? 'attacks someone bigger' : 'attacks one', one.score, { x: one.one }, { foes: [one.one] });

    // Looking after each other.
    if (seen.blocks) {
      const [e, p] = [id(seen.blocks.enemy), id(seen.blocks.friend)];
      if (saved(p) && before.worth(e, p)! > 0) add('steps in between', 70, { e, p }, { friends: [p], foes: [e] });
    }
    const hunter = before.dangers(a).find((e) => e !== foeKing && now.has(e) && !now.reaches(e, a));
    if (hunter && !now.dangers(a).length) add('gets away', 64, { e: hunter }, { foes: [hunter] });
    const friend = best(guarded.filter(saved), (p) => this.care(p));
    if (friend) add('guards someone in danger', 62 + Math.min(8, VALUE[now.role(friend.one)]), { p: friend.one, e: saved(friend.one)! }, { friends: [friend.one] });
    // Without any danger, it is only worth saying about somebody who really was by themselves out there.
    const lonely = best(guarded.filter((p) => alone(p) && !now.dangers(p).length && (now.role(p) !== 'pawn' || rowOf(now.at.get(p)!, color) >= 4)), (p) => this.care(p));
    if (lonely && lonely.one !== friend?.one) add('guards', 27 + Math.min(8, lonely.score), { p: lonely.one }, { friends: [lonely.one] });

    // Foot soldiers on their way.
    const row = rowOf(to, color);
    if (role === 'pawn' && row === 6) add('two steps away', 56);
    if (role === 'pawn' && row === 7) add('one step away', 76);
    const pawns = (c: Color) => now.pos.board.pieces(c, 'pawn');
    /** Nobody of the same kind can stop this one any more. */
    const passed = (square: Square, c: Color) => ![...pawns(opposite(c))].some((s) => Math.abs((s & 7) - (square & 7)) <= 1 && rowOf(s, c) > rowOf(square, c));
    if (role === 'pawn' && row >= 4 && row < 6 && passed(to, color)) add('free to run', 46);

    // Standing in somebody's way.
    const ahead = to + (color === 'white' ? 8 : -8);
    if (now.pos.board.pieces(foe, 'pawn').has(ahead)) {
      const come = rowOf(ahead, foe);
      if (come >= 3) add('blocks the road', (come >= 6 ? 66 : come === 5 ? 60 : come === 4 ? 47 : 34) + (passed(ahead, foe) ? 8 : 0) - (role === 'pawn' ? 0 : 12), { x: id(ahead) }, { foes: [id(ahead)] });
    }
    // Shutting a way that somebody could have come by.
    if (role === 'pawn') {
      const shut = [...attacks({ role: 'pawn', color }, to, now.pos.board.occupied)].filter((s) => !now.pos.board.occupied.has(s) && !before.pos.board.occupied.has(s) && rowOf(s, color) <= 5);
      const kept = now.ids(foe).filter((m) => ['knight', 'bishop', 'queen'].includes(now.role(m)) && shut.some((s) => {
        const at = now.at.get(m)!;
        if (rowOf(s, color) >= rowOf(at, color) || !attacks(before.pos.board.get(at)!, at, before.pos.board.occupied).has(s) || !attacks(now.pos.board.get(at)!, at, now.pos.board.occupied).has(s)) return false;
        // There has to have been something for them to do there.
        const there = attacks(now.pos.board.get(at)!, s, now.pos.board.occupied.without(at));
        return now.ids(color).some((p) => p !== a && now.role(p) !== 'pawn' && there.has(now.at.get(p)!));
      })).sort((x, y) => this.care(y) - this.care(x))[0];
      if (kept) add('keeps out', 40, { m: kept }, { foes: [kept] });
    }
    // Lines to the other side.
    if ((role === 'rook' || role === 'queen') && columnOf(from, color) !== columnOf(to, color)) {
      const sees = [...attacks(now.pos.board.get(to)!, to, now.pos.board.occupied)].some((s) => (s & 7) === (to & 7) && rowOf(s, color) === 8);
      if (sees && row < 8) add('open road', 42);
    }
    if (seen.linesUp !== undefined) add('lines up', 41, { p: id(seen.linesUp) }, { friends: [id(seen.linesUp)] });
    if ((role === 'knight' || role === 'bishop' || role === 'queen') && !past.moved.has(a) && rowOf(from, color) === 1 && row > 1) add('comes out', 33);

    // What it does to the field.
    const farthest = this.farthest(a);
    if (role === 'bishop' && arrives && isTower(ground) && ownerOf(ground) === (color === you ? 'you' : 'them') && farthest) {
      add('takes the tower', 58, {}, {}, { m: words(farthest).place });
    }
    const room = (d: PieceId, field: typeof now) => attacks(field.pos.board.get(field.at.get(d)!)!, field.at.get(d)!, field.pos.board.occupied).diff(field.pos.board[color]).size();
    const freed = now.ids(color).filter((d) => d !== a && !this.freed.has(d) && !past.moved.has(d) && SLIDES.includes(now.role(d)) && now.at.get(d) === startOf(d) && room(d, before) <= 1 && room(d, now) >= 3)
      .sort((x, y) => room(y, now) - room(x, now))[0];
    if (freed) add('frees', past.dead.length ? 32 : 37, { d: freed });
    const side = 'h';
    const rook = now.pos.castles.rook[color][side];
    if (rook !== undefined && now.pos.castles.path[color][side].intersect(now.pos.board.occupied).isEmpty() && !before.pos.castles.path[color][side].intersect(before.pos.board.occupied).isEmpty()) add('clears the way', 44);

    const others = (c: Color) => now.ids(c).filter((m) => m !== a && now.role(m) !== 'king' && past.ground(m) === ground).sort((x, y) => this.care(y) - this.care(x));
    const [mates, rivals] = [others(color), others(foe)];
    if (arrives && OPEN.includes(ground)) {
      if (rivals[0]) add('contests', 31, { m: rivals[0] }, { foes: [rivals[0]] });
      else if (!mates.length) add('holds', past.been[color].has(ground) ? 27 : 43);
      if (mates[0]) add('joins', 28 + (cast.knows(mates[0]) ? 5 : 0), { m: mates[0] }, { friends: [mates[0]] });
    }
    const died = past.dead.findLast((d) => d.square === to && d.id.startsWith(color));
    if (died && cast.knows(died.id)) add('goes back to the dead', 40, { q: died.id });
    const near = (square: Square) => steps(square, now.at.get(foeKing)!);
    if (near(to) <= 3 && near(from) > 3 && row >= 5) add('closes in', 47, { f: foeKing });
    if (row >= 7 && arrives && !this.below.has(color) && ['pawn', 'knight', 'bishop'].includes(role)) add('goes below', 53, { f: foeKing });
    if (role !== 'pawn' && row < rowOf(from, color)) add(rowOf(from, color) >= 5 && before.guards(a).length === 0 ? 'pulls back alone' : 'pulls back', 30);
    const watch = this.watched(a, ground);
    if (watch) {
      const there = now.ids(foe).filter((m) => now.role(m) !== 'king' && past.ground(m) === watch).sort((x, y) => this.care(y) - this.care(x))[0];
      add('watches', 24, { ...(there && { m: there }) }, {}, { watch: words(watch).place });
    }
    add('goes on', 16);
    return found;
  }

  /** Another place where this person could be in one move, the open field first. */
  private watched(a: PieceId, ground: Ground): Ground | undefined {
    const { now } = this.past;
    const square = now.at.get(a)!;
    const seen = [...attacks(now.pos.board.get(square)!, square, now.pos.board.occupied)].map((s) => this.past.groundOf(s)).filter((g) => g !== ground && OPEN.includes(g));
    return seen.sort((x, y) => seen.filter((g) => g === y).length - seen.filter((g) => g === x).length)[0];
  }
  /** The far end of the longest line from here. */
  private farthest(a: PieceId): Ground | undefined {
    const { now } = this.past;
    const square = now.at.get(a)!;
    const end = [...attacks(now.pos.board.get(square)!, square, now.pos.board.occupied)].sort((x, y) => steps(y, square) - steps(x, square))[0];
    return end === undefined || steps(end, square) < 2 ? undefined : this.past.groundOf(end);
  }

  /** Why: the people it is about have a past, or are in trouble. */
  reasons(move: PlayedMove, act: Idea<Act>, wasInCheck: boolean): Idea<Why>[] {
    const { past, cast } = this;
    const { before, now } = past;
    const { piece: a, color } = move;
    const { x, v, p, e, q } = act.who;
    const found: Idea<Why>[] = [];
    const add = (kind: Why, score: number, who: Who, values?: Record<string, string>) => { found.push({ kind, score, who: { a, ...who }, ...(values && { values }) }); };
    const mine = (id: PieceId) => id.startsWith(color);
    if (move.ply === 1) add('why: first move', 100, {});
    const against = x ?? v;
    if (against && !q && act.kind !== 'only one in between' && past.roleOf(against) !== 'king') {
      const kill = past.kills(against).filter((d) => mine(d.id) && d.ply < move.ply - 1).sort((m, n) => this.care(n.id) - this.care(m.id) || n.ply - m.ply)[0];
      if (kill) add('why: x killed', cast.knows(kill.id) ? 85 : kill.role === 'pawn' ? 48 : 60, { x: against, q: kill.id });
      const guardless = (x ? now : before).guards(against).length === 0;
      const guard = past.dead.findLast((d) => d.ply < move.ply && d.id !== against && d.alone.includes(against));
      if (guard && guardless && act.kind !== 'blocks the road') add('why: x lost a guard', 54, { x: against, q: guard.id });
      if (x && past.last?.piece === x && act.kind !== 'blocks the road') add('why: x just came', 44, { x });
      if (!['kills to save', 'kills before being killed', 'blocks the road'].includes(act.kind)) {
        const threatened = before.ids(color).filter((y) => y !== a && past.alive(y) && before.role(y) !== 'king' && (before.worth(against, y) ?? 0) > 0).sort((m, n) => this.care(n) - this.care(m))[0];
        if (threatened) add('why: x threatens', 46, { x: against, y: threatened });
      }
      if (guardless && act.kind !== 'kills someone alone' && act.kind !== 'blocks the road') add('why: x alone', 38, { x: against });
    }
    if (v) {
      const k = cast.partner(v);
      const bond = cast.bondOf(v);
      if (k && !bond!.across && past.alive(k) && before.threats(k).length === 0) {
        const done = past.kills(k).sort((m, n) => VALUE[n.role] - VALUE[m.role])[0];
        if (done) add('why: partner of a killer', 88, { v, k, q: done.id });
      }
    }
    if (p) {
      const help = past.helps.findLast((h) => h.by === p && h.to === a);
      if (help) add('why: owed', 57, { p });
      if (e && act.kind === 'guards someone in danger') add('why: p in danger', 59, { p, e });
      const guard = past.dead.findLast((d) => d.ply < move.ply && d.alone.includes(p) && past.alive(p));
      if (guard && before.guards(p).length === 0 && act.kind !== 'guards someone in danger') add('why: p lost a guard', 56, { p, q: guard.id });
    }
    if (act.kind === 'gets away' && e) {
      const kill = past.kills(e).filter((d) => mine(d.id)).at(-1);
      if (kill) add('why: a in danger from a killer', 62, { e, q: kill.id });
      add('why: a in danger', 36, { e });
    }
    const ground = past.groundOf(move.to);
    if (act.kind === 'holds' && !this.explained.has(ground)) add(`why: place/${ground as 'wheat'}`, 55, {});
    if (act.kind === 'commander goes out' && !wasInCheck) add('why: few left', 60, {});
    return found.filter(({ who }) => Object.values(who).every((id) => id !== undefined));
  }
}
