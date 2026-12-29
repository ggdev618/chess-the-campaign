// Watches a game on a board of its own, then reads what the story said and reports everything that isn't true.
// Every sentence comes with what it claims. The witness proves each claim itself, and then writes the sentence
// again from what it knows, to see that the words really say that, and nothing else.
import type { Color, Role } from 'chessops/types';
import type { Game, PieceId, PlayedMove } from '../src/chess/game.ts';
import type { Claim } from '../src/story/battle.ts';
import type { Story } from '../src/story/director.ts';
import { THREADS } from '../src/story/people.ts';
import { MOVES } from '../src/story/war.ts';

const TITLE: Record<Role, string> = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'castle', queen: 'queen', king: 'commander' };
const WORTH: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'];
const PRONOUNS = { he: { he: 'he', his: 'his', him: 'him', self: 'himself' }, she: { he: 'she', his: 'her', him: 'her', self: 'herself' }, they: { he: 'they', his: 'their', him: 'them', self: 'themself' } };
const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');
const side = (id: string): Color => (id.startsWith('white') ? 'white' : 'black');
const far = (a: number, b: number) => Math.max(Math.abs((a % 8) - (b % 8)), Math.abs(Math.floor(a / 8) - Math.floor(b / 8)));
const row = (square: number, you: Color) => (you === 'white' ? Math.floor(square / 8) + 1 : 8 - Math.floor(square / 8));
const plain = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PLACES = ['the river', 'the woods', 'the wheat', 'the burned village', 'the old gate', "Carrow's camp"];
const AT: Record<string, [string, string, string]> = {
  'the river': ['by', 'to', 'along'], 'the woods': ['in', 'into', 'through'], 'the wheat': ['in', 'into', 'through'], 'the burned village': ['in', 'into', 'through'],
  'the old gate': ['at', 'to', 'along the wall by'], "Carrow's camp": ['in', 'into', 'through'],
  'your palace': ['at', 'to', 'through the courts of'], "Carrow's palace": ['at', 'to', 'through the courts of'],
};
/** What a place is called, worked out from the square. */
function placeOf(square: number, you: Color): string {
  const column = you === 'white' ? square % 8 : 7 - (square % 8);
  const tower = column <= 1 ? 'river tower' : column >= 6 ? 'forest tower' : '';
  const ahead = row(square, you);
  if (ahead === 1) return 'your palace';
  if (ahead === 8) return "Carrow's palace";
  if (ahead === 2) return tower ? `your ${tower}` : 'the old gate';
  if (ahead === 7) return tower ? `Carrow's ${tower}` : "Carrow's camp";
  return column >= 6 ? 'the woods' : column > 1 ? 'the wheat' : ahead <= 4 ? 'the river' : 'the burned village';
}
const atPlace = (place: string) => `${AT[place]?.[0] ?? 'at'} ${place}`;

/** Who stands where, and what that lets them do. Lines are walked square by square. */
class Board {
  readonly where: Map<string, number>;
  readonly roles: Map<string, Role>;
  constructor(where: Map<string, number>, roles: Map<string, Role>) { this.where = where; this.roles = roles; }
  copy(): Board { return new Board(new Map(this.where), new Map(this.roles)); }
  has(id: string): boolean { return this.where.has(id); }
  ids(color: Color): string[] { return [...this.where.keys()].filter((id) => side(id) === color); }
  king(color: Color): string { return `${color}-e${color === 'white' ? 1 : 8}`; }
  count(color: Color, role?: Role): number { return this.ids(color).filter((id) => !role || this.roles.get(id) === role).length; }
  sees(id: string, target: number): boolean {
    const from = this.where.get(id)!;
    const [dx, dy] = [(target % 8) - (from % 8), Math.floor(target / 8) - Math.floor(from / 8)];
    const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
    if (ax + ay === 0) return false;
    switch (this.roles.get(id)!) {
      case 'pawn': return ax === 1 && dy === (side(id) === 'white' ? 1 : -1);
      case 'knight': return ax * ay === 2;
      case 'king': return Math.max(ax, ay) === 1;
      case 'bishop': if (ax !== ay) return false; break;
      case 'rook': if (ax && ay) return false; break;
      case 'queen': if (ax !== ay && ax && ay) return false;
    }
    const step = Math.sign(dx) + 8 * Math.sign(dy);
    const taken = new Set(this.where.values());
    for (let square = from + step; square !== target; square += step) if (taken.has(square)) return false;
    return true;
  }
  /** Could kill this person, or strike back for them, without giving up their own commander. */
  reaches(id: string, target: string): boolean {
    if (!this.has(id) || !this.has(target) || !this.sees(id, this.where.get(target)!)) return false;
    const then = this.copy();
    then.where.delete(target);
    then.where.set(id, this.where.get(target)!);
    const king = then.where.get(this.king(side(id)))!;
    return !then.ids(other(side(id))).some((e) => then.sees(e, king));
  }
  guards(id: string): string[] { return this.ids(side(id)).filter((one) => one !== id && this.reaches(one, id)); }
  threats(id: string): string[] { return this.ids(other(side(id))).filter((one) => this.reaches(one, id)); }
  /** What killing this person comes to, if everybody then strikes back for as long as it pays, the weakest first. */
  gain(by: string, target: string): number {
    const prize = WORTH[this.roles.get(target)!];
    const square = this.where.get(target)!;
    const then = this.copy();
    then.where.delete(target);
    then.where.set(by, square);
    if (this.roles.get(by) === 'pawn' && (square < 8 || square > 55)) then.roles.set(by, 'queen');
    const answers = then.threats(by).sort((one, two) => (WORTH[then.roles.get(one)!] || 100) - (WORTH[then.roles.get(two)!] || 100));
    const weakest = answers.filter((one) => then.roles.get(one) === then.roles.get(answers[0]!) || WORTH[then.roles.get(one)!] === WORTH[then.roles.get(answers[0]!)!]);
    return prize - Math.max(0, ...weakest.map((one) => then.gain(one, by)));
  }
  /** Whoever would really come out ahead by killing this person. */
  dangers(id: string): string[] { return this.threats(id).filter((by) => this.gain(by, id) > 0); }
  /** Further along the same line, once x is out of the way. */
  behind(id: string, x: string, y: string): boolean {
    if (!this.sees(id, this.where.get(x)!) || this.sees(id, this.where.get(y)!)) return false;
    const without = this.copy();
    without.where.delete(x);
    return without.sees(id, this.where.get(y)!);
  }
  room(id: string): number { return Array.from({ length: 64 }, (_, s) => s).filter((s) => this.sees(id, s) && !this.ids(side(id)).some((one) => this.where.get(one) === s)).length; }
}

interface Death { id: string; by: string; role: Role; square: number; ply: number; before: Board }

export function falseClaims(game: Game, story: Story): string[] {
  const wrong: string[] = [];
  const { you } = story;
  const enemy = story.war.commanders[story.enemy.id]!;
  /** Everybody has a name from the start, and it is nobody else's. */
  const people = story.cast.named;
  const byName = new Map([...people].map(([id, { name }]) => [name, id as string]));
  if (people.size !== 30 || byName.size !== 30) wrong.push('somebody has no name, or somebody else\'s');
  const NAMES = [...byName.keys()].map(plain).join('|');
  const TITLES = 'Pawn|Knight|Bishop|Castle|Queen|King';
  /** Takes away what everybody is in front of their name, and says who was called something else. */
  const bare = (text: string, role: (id: string) => Role[], say: (what: string) => void): string => text
    .replace(new RegExp(`(?:\\b(${TITLES}) )?\\b(${NAMES}|${enemy.called})\\b`, 'g'), (_, title: string | undefined, name: string) => {
      const right = name === enemy.called && !byName.has(name) ? ['King'] : role(byName.get(name)!).map((one) => TITLE[one][0]!.toUpperCase() + TITLE[one].slice(1));
      if (!title || !right.includes(title)) say(`${name} is called ${title ?? 'nothing'}, not ${right.join(' or ')}`);
      return name;
    });

  const start = new Board(new Map(), new Map());
  const back: Role[] = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
  for (let file = 0; file < 8; file++) {
    for (const [color, rank, role] of [['white', 0, back[file]!], ['white', 1, 'pawn'], ['black', 6, 'pawn'], ['black', 7, back[file]!]] as const) {
      const id = `${color}-${'abcdefgh'[file]}${rank + 1}`;
      start.roles.set(id, role);
      start.where.set(id, rank * 8 + file);
    }
  }
  let now = start;
  const deaths: Death[] = [];
  const moved = new Set<string>();
  const been: Record<Color, Set<string>> = { white: new Set(), black: new Set() };
  const helped: [by: string, to: string][] = [];
  const own: Record<Color, Board> = { white: start, black: start };
  const checked = new Set<Color>();
  let inCheck = false;
  let previous: PlayedMove | undefined;

  for (const move of game.moves) {
    const { ply, piece: a, color, from, to, captured } = move;
    const foe = other(color);
    const mine = color === you;
    const old = now;
    const next = old.copy();
    if (captured) next.where.delete(captured.piece);
    next.where.set(a, to);
    if (move.castled) next.where.set(move.castled.rook, to + (to > from ? -1 : 1));
    if (captured) deaths.push({ id: captured.piece, by: a, role: old.roles.get(captured.piece)!, square: captured.square, ply, before: old });
    const role = old.roles.get(a)!;
    /** Whoever has got across is somebody else from now on. */
    const settled = next.copy();
    if (move.promotion) settled.roles.set(a, move.promotion);
    const mate = game.end?.reason === 'checkmate' && ply === game.moves.length;
    const over = !!game.end && ply === game.moves.length && story.entries.some((e) => e.kind === 'ending') && !/time|resign/.test(game.end.reason);

    const alive = (id: string) => next.has(id);
    const death = (id: string) => deaths.find((d) => d.id === id);
    const place = (id: string) => placeOf(next.where.get(id) ?? death(id)!.square, you);
    const isKing = (id: string) => id === next.king(side(id));
    const kills = (id: string) => deaths.filter((d) => d.by === id);
    const roleNow = (id: string): Role[] => { const role_ = next.roles.get(id) ?? death(id)?.role; return [...(role_ ? [role_] : []), ...(id === a && move.promotion ? [move.promotion] : [])]; };
    const said = story.entries.filter((e) => e.ply === ply).map((e) => {
      const complain = (what: string) => wrong.push(`${ply}. ${move.san}: ${what} ("${e.text}")`);
      // Whose side somebody is on is said the first time, unless they are yours.
      if (e.kind === 'move') for (const id of byName.values()) {
        const first = e.text.search(new RegExp(`\\b${people.get(id)!.name}\\b`));
        if (first >= 0 && side(id) !== you && !/Carrow's \w+ $/.test(e.text.slice(0, first))) complain(`it isn't said whose ${people.get(id)!.name} is`);
      }
      return { ...e, text: bare(e.text, roleNow, complain) };
    });

    /** Every way in which it would be right to speak of this person. */
    const called = (id: string): string => (isKing(id) ? (side(id) === you ? 'you' : enemy.called) : `${side(id) === you ? '' : "(?:Carrow's )?"}${plain(people.get(id)!.name)}`);

    for (const entry of said) {
      const say = (what: string) => wrong.push(`${ply}. ${move.san}: ${what} ("${entry.text}")`);
      const claims = entry.claims ?? [];
      if (['move', 'memory', 'bond', 'death'].includes(entry.kind) && !claims.length) say('nothing is claimed');

      // Every claim is true.
      for (const { kind, who, values = {} } of claims) {
        const claim = (ok: boolean, what: string) => { if (!ok) say(`${kind}: ${what}`); };
        const missing = Object.values(who).some((id) => !id || (!next.has(id) && !death(id)));
        if (missing) { say(`${kind}: somebody who doesn't exist`); continue; }
        const { x, y, p, e, q, v, m, d, f, k, w, g, s } = who as Record<string, string>;
        const friend = (id: string) => side(id) === color && id !== a;
        const rival = (id: string) => side(id) === foe;
        const living = (...ids: string[]) => ids.every(alive);
        const can = (by: string, id: string) => next.reaches(by, id);
        const could = (by: string, id: string) => old.reaches(by, id);
        const newly = (by: string, id: string) => can(by, id) && !could(by, id);
        /** Not an empty threat: it would pay, or at least cost nothing. */
        const comes = (by: string, id: string) => can(by, id) && next.gain(by, id) >= 0;
        const wasAfter = (by: string, id: string) => could(by, id) && old.gain(by, id) > 0;
        const safe = (id: string) => next.dangers(id).length === 0;
        const killed = (by: string, id: string) => death(id)?.by === by;
        const arrives = placeOf(from, you) !== placeOf(to, you);
        const ahead = row(to, color);
        const kill = !!captured && v === captured.piece;
        const free = (id: string) => (captured ? old : next).guards(id).length === 0;
        /** Was the only one looking after them. */
        const sole = (dead: string, id: string) => { const then = death(dead); return !!then && side(dead) === side(id) && then.before.reaches(dead, id) && then.before.guards(id).length === 1; };
        const nobody = (id: string) => old.guards(id).length === 0;
        switch (kind) {
          case 'meet': claim(who.a === a && mine && !!people.get(a)?.meet, 'that is not who moved'); break;
          case 'dead': claim(v === captured?.piece && !mine, 'that is not who died'); break;
          case 'attacks one': claim(newly(a, x!) && rival(x!) && comes(a, x!), 'cannot reach them, or could before, or would only lose by it'); break;
          case 'attacks someone bigger': claim(newly(a, x!) && rival(x!) && comes(a, x!) && role === 'pawn' && next.roles.get(x!) !== 'pawn', 'not somebody bigger'); break;
          case 'attacks two': claim(x !== y && can(a, x!) && can(a, y!) && next.gain(a, x!) > 0 && next.gain(a, y!) > 0 && (newly(a, x!) || newly(a, y!)), 'does not reach both'); break;
          case 'attacks the commander': claim(move.check && f === next.king(foe) && next.sees(a, next.where.get(f)!), 'the commander is not in danger'); break;
          case 'attacks the commander and another': claim(move.check && f === next.king(foe) && next.sees(a, next.where.get(f)!) && can(a, x!), 'does not reach both'); break;
          case 'attacks the commander with someone behind': claim(move.check && f === next.king(foe) && next.behind(a, f!, x!), 'nobody is behind'); break;
          case 'attacks one with another behind': case 'only one in between': claim(rival(x!) && rival(y!) && next.behind(a, x!, y!) && !(old.behind(a, x!, y!) && from === to), 'they are not in line'); break;
          case 'opens the way': claim(friend(d!) && newly(d!, x!) && comes(d!, x!), 'nothing was opened'); break;
          case 'hunts': claim(living(k!) && killed(k!, q!) && story.cast.partner(a as PieceId) === q && far(to, next.where.get(k!)!) < far(from, next.where.get(k!)!), 'is not hunting them'); break;
          case 'finds the killer': claim(killed(k!, q!) && story.cast.partner(a as PieceId) === q && newly(a, k!), 'has not found them'); break;
          case 'guards': claim(friend(p!) && newly(a, p!) && nobody(p!) && safe(p!), 'guards nobody who needed it'); break;
          case 'guards someone in danger': claim(friend(p!) && newly(a, p!) && wasAfter(e!, p!) && alive(e!) && safe(p!), 'nobody was in danger, or somebody still is'); break;
          case 'steps in between': claim(friend(p!) && wasAfter(e!, p!) && !can(e!, p!) && safe(p!) && !captured, 'stopped nothing'); break;
          case 'stands in the way': claim(inCheck && role !== 'king' && !captured, 'nobody was in danger'); break;
          case 'gets away': claim(wasAfter(e!, a) && !can(e!, a) && safe(a), 'did not get away'); break;
          case 'takes the tower': claim(role === 'bishop' && arrives && placeOf(to, you).endsWith('tower') && ahead === 2, 'not at the top of a tower'); break;
          case 'frees': claim(friend(d!) && !moved.has(d!) && old.room(d!) <= 1 && next.room(d!) >= 3, 'was not shut in'); break;
          case 'clears the way': {
            const [king, rook] = [next.king(color), `${color}-h${color === 'white' ? 1 : 8}`];
            claim(![king, rook].some((id) => moved.has(id) || !alive(id)) && next.sees(rook, next.where.get(king)!) && !old.sees(rook, old.where.get(king)!), 'the way was not cleared');
            break;
          }
          case 'holds': claim(arrives && ![...next.where].some(([id, square]) => id !== a && !isKing(id) && placeOf(square, you) === placeOf(to, you)), 'somebody is there already'); break;
          case 'joins': claim(arrives && friend(m!) && place(m!) === placeOf(to, you), 'they are not there'); break;
          case 'contests': claim(arrives && rival(m!) && place(m!) === placeOf(to, you), 'they are not there'); break;
          case 'watches': {
            claim(PLACES.includes(values.watch!) && values.watch !== placeOf(to, you) && Array.from({ length: 64 }, (_, n) => n).some((n) => placeOf(n, you) === values.watch && next.sees(a, n)), 'cannot see that');
            if (m) claim(rival(m) && place(m) === values.watch, 'they are not there');
            break;
          }
          case 'closes in': claim(f === next.king(foe) && far(to, next.where.get(f)!) <= 3 && far(from, next.where.get(f)!) > 3, 'is not close'); break;
          case 'goes below': claim(ahead >= 7 && arrives, 'is not behind the lines'); break;
          case 'pulls back': claim(ahead < row(from, color), 'did not go back'); break;
          case 'pulls back alone': claim(ahead < row(from, color) && row(from, color) >= 5 && old.guards(a).length === 0, 'was not alone'); break;
          case 'goes back to the dead': claim(side(q!) === color && death(q!)?.square === to, 'nobody died there'); break;
          case 'two steps away': claim(role === 'pawn' && ahead === 6, 'is not two steps away'); break;
          case 'one step away': claim(role === 'pawn' && ahead === 7, 'is not one step away'); break;
          case 'free to run': claim(role === 'pawn' && ahead >= 4 && ahead < 6 && !next.ids(foe).some((id) => next.roles.get(id) === 'pawn' && Math.abs(next.where.get(id)! % 8 - to % 8) <= 1 && row(next.where.get(id)!, color) > ahead), 'somebody can still stop them'); break;
          case 'blocks the road': claim(rival(x!) && next.roles.get(x!) === 'pawn' && next.where.get(x!) === to + (color === 'white' ? 8 : -8), 'is not in their way'); break;
          case 'keeps out': claim(role === 'pawn' && rival(m!) && Array.from({ length: 64 }, (_, n) => n).some((n) => next.sees(a, n) && next.sees(m!, n) && ![...next.where.values()].includes(n) && row(n, color) < row(next.where.get(m!)!, color)), 'nobody could have come that way'); break;
          case 'open road': claim(/rook|queen/.test(role) && ahead < 8 && next.sees(a, (color === 'white' ? 56 : 0) + to % 8), 'the way is not clear'); break;
          case 'lines up': claim(friend(p!) && next.sees(a, next.where.get(p!)!) && next.sees(p!, to), 'they are not in line'); break;
          case 'comes out': claim(!moved.has(a) && row(from, color) === 1 && ahead > 1, 'did not come out of the palace'); break;
          case 'goes on': claim(!captured && role !== 'king', 'did something else'); break;
          case 'arrives': claim(!!move.promotion && values.new === TITLE[move.promotion], 'did not get across'); break;
          case 'takes cover': claim(!!move.castled && who.a === move.castled.rook, 'did not take cover'); break;
          case 'commander gets away': claim(role === 'king' && inCheck, 'was not in danger'); break;
          case 'commander goes out': claim(role === 'king' && ahead >= 3 && next.count(color) > 1, 'did not go out'); break;
          case 'commander moves': claim(role === 'king' && !captured && next.count(color) >= 1, 'did not move'); break;
          case 'commander alone': claim(role === 'king' && next.count(color) === 1, 'is not alone'); break;
          case 'commander guards': claim(role === 'king' && friend(p!) && newly(a, p!) && old.dangers(p!).length > 0 && safe(p!), 'guards nobody'); break;
          case 'commander attacks': claim(role === 'king' && newly(a, x!) && comes(a, x!), 'attacks nobody'); break;
          case 'ends it': claim(mate && f === next.king(foe), 'it is not over'); break;
          case 'kills': claim(kill, 'that is not who died'); break;
          case 'kills from far': claim(kill && /bishop|rook|queen/.test(role) && far(from, captured.square) > 2, 'was too close for a bow'); break;
          case 'kills someone guarded': claim(kill && side(w!) === foe && can(w!, a), 'nobody could strike back'); break;
          case 'kills someone alone': claim(kill && old.guards(v!).length === 0, 'was not alone'); break;
          case 'kills a killer': claim(kill && killed(v!, q!) && side(q!) === color, 'did not kill them'); break;
          case 'strikes back': claim(kill && killed(v!, q!) && death(q!)!.ply === ply - 1 && death(q!)!.square === captured.square, 'had not just done it'); break;
          case 'kills before being killed': claim(kill && wasAfter(v!, a), 'was in no danger from them'); break;
          case 'kills to save': claim(kill && friend(p!) && alive(p!) && wasAfter(v!, p!), 'nobody was in danger'); break;
          case 'kills after threatening': claim(kill && own[color].reaches(a, v!) && own[color].where.get(v!) === captured.square, 'had not been threatening them'); break;
          case 'a pawn kills a queen': claim(kill && role === 'pawn' && death(v!)!.role === 'queen', 'not those two'); break;
          case 'queens fight': claim(kill && role === 'queen' && death(v!)!.role === 'queen', 'not two queens'); break;
          case 'kills someone hurrying past': claim(kill && captured.square !== to, 'nobody hurried past'); break;
          case 'commander kills': claim(kill && role === 'king', 'that was not the commander'); break;
          case 'why: first move': claim(ply === 1, 'not the first move'); break;
          case 'why: x killed': claim(killed(x!, q!) && death(q!)!.ply < ply - 1, 'did not kill them'); break;
          case 'why: x just came': claim(previous?.piece === x, 'did not just come'); break;
          case 'why: x lost a guard': claim(rival(x!) && sole(q!, x!) && free(x!), 'was not left alone by that'); break;
          case 'why: x alone': claim(rival(x!) && free(x!), 'is not alone'); break;
          case 'why: x threatens': claim(rival(x!) && side(y!) === color && alive(y!) && wasAfter(x!, y!), 'threatens nobody'); break;
          case 'why: owed': claim(helped.some(([by, id]) => by === p && id === a), 'never helped'); break;
          case 'why: p in danger': claim(friend(p!) && rival(e!) && wasAfter(e!, p!), 'was not in danger'); break;
          case 'why: p lost a guard': claim(friend(p!) && sole(q!, p!) && nobody(p!), 'was not left alone by that'); break;
          case 'why: a in danger': claim(wasAfter(e!, a), 'is not in danger'); break;
          case 'why: a in danger from a killer': claim(wasAfter(e!, a) && killed(e!, q!) && side(q!) === color, 'not from a killer'); break;
          case 'why: partner of a killer': claim(kill && story.cast.partner(v as PieceId) === k && living(k!) && killed(k!, q!) && old.threats(k!).length === 0, 'that is not why'); break;
          case 'why: few left': claim(next.count(color) <= 6, 'there are many left'); break;
          case 'why: place/wheat': case 'why: place/village': case 'why: place/river': case 'why: place/woods': claim(placeOf(to, you).endsWith(kind.slice(11)), 'went somewhere else'); break;
          case 'also: guards': claim(friend(p!) && newly(a, p!) && old.dangers(p!).length > 0 && safe(p!), 'guards nobody'); break;
          case 'also: attacks': claim(rival(x!) && newly(a, x!) && comes(a, x!), 'reaches nobody'); break;
          case 'after: in danger': claim(move.check, 'nobody is in danger'); break;
          case 'after: safe again': claim(inCheck, 'was not in danger'); break;
          case 'after: none left': claim(!!captured && next.count(foe, death(captured.piece)!.role) === 0 && values.vt === TITLE[death(captured.piece)!.role], 'some are left'); break;
          case 'after: left alone': claim(kill && alive(y!) && sole(v!, y!) && settled.guards(y!).length === 0, 'is not alone'); break;
          case 'after: next': claim(rival(x!) && newly(a, x!) && next.gain(a, x!) > 0, 'cannot reach them'); break;
          case 'after: kills again': claim(values.n === NUMBERS[kills(a).length], 'that is not how many'); break;
          // What a death leads to.
          case 'vow': claim(!!captured && k === a && story.cast.partner(s as PieceId) === captured.piece && alive(s!), 'nobody to ask'); break;
          case 'robbed': claim(kill || (!!captured && k === captured.piece && g === a && s !== a && living(s!) && killed(k, q!) && story.cast.partner(s as PieceId) === q), 'that is not what happened'); break;
          case 'same killer': claim(k === a && kills(a).some((one) => one.id === captured?.piece) && kills(a).some((one) => one.id === story.cast.partner(captured!.piece)), 'did not kill both'); break;
          case 'never reached': claim(s === captured?.piece && living(k!) && killed(k!, q!) && story.cast.partner(s as PieceId) === q, 'was not looking for them'); break;
          case 'guard failed': claim(v === captured?.piece && living(g!) && helped.some(([by, id]) => by === g && id === v), 'never looked after them'); break;
          case 'saved for this': claim(v === captured?.piece && living(g!) && helped.some(([by, id]) => by === v && id === g), 'never helped them'); break;
          default: {
            const key = kind.slice(6);
            const [one, two] = [who.a!, who.b!];
            const died = (id: string) => !alive(id);
            claim(story.cast.partner(one) === two, 'they do not belong together');
            if (key === 'intro') claim(living(one, two) && [one, two].includes(a as PieceId) && !captured, 'neither of them moved');
            else if (key === 'near') claim(living(one, two) && [one, two].includes(a as PieceId) && place(one) === place(two), 'they are not together');
            else if (key === 'aDies') claim(captured?.piece === one && alive(two), 'that is not who died');
            else if (key === 'bDies') claim(captured?.piece === two && alive(one), 'that is not who died');
            else if (key === 'bothDead') claim(died(one) && died(two) && [one, two].includes(captured!.piece), 'they are not both dead');
            else if (key === 'aKills') claim(a === one && captured?.piece === two, 'that is not who did it');
            else if (key === 'bKills') claim(a === two && captured?.piece === one, 'that is not who did it');
            else if (key === 'aAvenges') claim(a === one && !!captured && killed(captured.piece, two), 'that is not who did it');
            else if (key === 'bAvenges') claim(a === two && !!captured && killed(captured.piece, one), 'that is not who did it');
            else claim(false, 'nobody knows what that means');
          }
        }
      }

      // The words say what is claimed, about the right people, and nothing more.
      if (claims.length) {
        const pronoun = PRONOUNS[enemy.pronoun];
        const [S, F] = [mine ? 'you' : enemy.called, mine ? enemy.called : 'you'];
        const mover = placeOf(to, you);
        const going = placeOf(from, you) === mover ? (AT[mover]?.[2] ?? 'along the wall of') : (AT[mover]?.[1] ?? 'to');
        const left = next.count(color);
        const words: Record<string, string> = {
          s: S, S: mine ? 'your' : `(?:${enemy.called}'s|${pronoun.his})`, his: mine ? 'your' : pronoun.his, he: mine ? 'you' : pronoun.he, him: mine ? 'you' : pronoun.him,
          self: mine ? 'yourself' : pronoun.self, swas: mine ? 'were' : 'was', k: S, f: F, was: mine ? 'was' : 'were', foes: mine ? `(?:${enemy.called}'s|${pronoun.his})` : 'your', E: enemy.called, home: mine ? "Carrow's palace" : 'your palace',
          place: mover, at: atPlace(mover), to: `${going} ${mover}`, ...(left > 2 && { left: NUMBERS[left - 1]! }),
        };
        const parts = claims.map(({ kind, who, values = {} }) => {
          const bond = story.cast.bonds.find((one) => one.a === who.a && one.b === who.b);
          const texts = kind === 'meet' ? [people.get(who.a!)?.meet ?? '-'] : kind === 'dead' ? [people.get(who.v!)?.dead ?? '-'] : kind === 'bond: near' ? bond?.texts.near ?? ['-'] : kind.startsWith('bond: ') ? [(bond?.texts as unknown as Record<string, string>)?.[kind.slice(6)] ?? '-']
            : (THREADS as Record<string, string[]>)[kind] ?? MOVES[kind as 'kills'].filter(({ where, range }) => {
              // Some sentences are only right if the two of them are in the same place, or aren't.
              const whom = who.x ?? who.k ?? who.p;
              if (where && (!whom || (where === 'apart') !== (place(whom) !== mover))) return false;
              // A bow for whoever is out of reach of a sword, and never for anybody else.
              const target = who.v ?? who.f ?? who.x ?? who.k;
              const then = target && alive(target) ? next : old;
              const bow = !!target && !!who.a && /bishop|rook|queen/.test(role) && far(then.where.get(who.a)!, then.where.get(target)!) > 2;
              return !range || (range === 'far') === bow;
            }).map(({ text }) => text);
          const written = texts.map((text) => plain(text).replace(/\\\{(\w+)(?:\\\.(\w+))?\\\}/g, (_, key: string, part?: string) => {
            if (kind === 'bond: intro' && 'AB'.includes(key)) return plain(bond!.texts[key.toLowerCase() as 'a'].name);
            if (kind === 'meet') return called(who.a!);
            if (key === 'where') return plain(atPlace(place(alive(who.a!) ? who.a! : who.b!)));
            if (key === 'still') {
              const tie = story.cast.bondOf(who.a as PieceId);
              const { aStill, bStill } = { aStill: '(?!)', bStill: '(?!)', ...tie?.texts };
              return tie && !alive(story.cast.partner(who.a as PieceId)!) ? plain(tie.a === who.a ? aStill : bStill) : '(?!)';
            }
            const id = (who as Record<string, string | undefined>)[key];
            if (id === undefined) return `(?:${words[key] ?? (values[key] === undefined ? '(?!)' : plain(values[key]))})`;
            if (part === 'at') return plain(atPlace(place(id)));
            if (part === 'place') return plain(place(id));
            // These may only be written when they are true.
            if (part === 'came') return previous?.piece === id && entry.kind === 'move' ? 'had come for' : '(?!)';
            if (part === 'only') return old.guards(id).length === 0 ? 'had nobody else' : '(?!)';
            if (part === 'partner') { const tie = story.cast.bondOf(id as PieceId); return tie ? plain(tie.a === id ? tie.texts.bIs : tie.texts.aIs) : '(?!)'; }
            if (part) return isKing(id) && side(id) === you ? '(?!)' : PRONOUNS[isKing(id) ? enemy.pronoun : people.get(id)!.pronoun][part.toLowerCase() as 'he'];
            return called(id);
          }).replace(/,/g, ',?').replace(/\b(they\)? )(\(\?:)?was\b/gi, enemy.pronoun === 'they' ? '$1$2were' : '$&'));
          return `(?:${written.join('|')})`;
        });
        const match = entry.text.match(new RegExp(`^${parts.join(' ')}$`, 'i'));
        if (!match) say(`the words don't fit ${claims.map(({ kind }) => kind).join(' + ')}`);
        for (const [name] of entry.text.matchAll(new RegExp(NAMES, 'g'))) {
          if (!claims.some(({ who }) => Object.values(who).some((id) => id && (people.get(id)?.name === name || people.get(story.cast.partner(id)!)?.name === name || kills(id).some((one) => people.get(one.id)?.name === name))))) say(`${name} has nothing to do with it`);
        }
      }
      if (/undefined|[{}]/.test(entry.text)) say('something is missing');
      // Only what reaches the bar is told, and nothing that reaches it is kept back. After a silent move the next one is always told.
      const turnToTalk = ['move', 'memory'].includes(entry.kind) && ply > 1 && !story.entries.some((e) => e.ply === ply - 1 && !e.untold);
      if (!entry.untold !== ((entry.rating ?? 0) >= 40 || turnToTalk || !!entry.shared) && !(entry.kind === 'move' && over)) say(`rated ${entry.rating}, and ${entry.untold ? 'not ' : ''}told`);
    }

    if (ply > 1 && ![ply, ply - 1].some((n) => story.entries.some((e) => e.ply === n && !e.untold))) wrong.push(`${ply}. ${move.san}: two moves in a row without a word`);
    // Everything that happened has been told.
    const told = said.find((e) => e.kind === 'move');
    const heard = said.filter((e) => !e.untold);
    if (heard.filter((e) => ['move', 'bond', 'death', 'aside', 'standing', 'turn'].includes(e.kind) && !/queen dies/.test(Object.entries(enemy.turns).find(([, text]) => story.cast.own(bare(text, roleNow, () => {})) === e.text)?.[0] ?? '')).length > 2) wrong.push(`${ply}. ${move.san}: too much at once`);
    const say = (what: string) => wrong.push(`${ply}. ${move.san}: ${what} ("${told?.text}")`);
    if (!told) { say('nothing was said'); continue; }
    const kinds: Claim['kind'][] = (told.claims ?? []).map(({ kind }) => kind);
    const acts = kinds.filter((kind) => !/^(why|also|after)|meet/.test(kind));
    if (!acts.length) say('it is not said what happened');
    if (captured && !(told.claims ?? []).some(({ kind, who }) => /kill|strikes|queens/.test(kind) && !kind.startsWith('why') && who.v === captured.piece)) say('a death is missing');
    // Coming for somebody is never left out, unless it would only have cost them their own life.
    const cameFor = captured || move.check || move.promotion || move.castled || role === 'king' || over ? [] : next.ids(foe).filter((id) => !isKing(id) && next.reaches(a, id) && !old.reaches(a, id) && next.gain(a, id) >= 0);
    if (cameFor.length && !(told.claims ?? []).some(({ kind, who }) => /attacks|finds the killer|only one in between|opens the way/.test(kind) && Object.values(who).some((id) => side(id!) === foe))) say(`an attack on ${cameFor.join(' and ')} is missing`);
    const threat = !captured && role !== 'king' && next.ids(foe).some((id) => !isKing(id) && next.reaches(a, id) && !old.reaches(a, id) && next.gain(a, id) > 1);
    if (told.untold && (captured || move.check || move.promotion || move.castled || threat || over || ply === 1)) say('that was too important to leave out');
    if (move.promotion && !kinds.includes('arrives')) say('the promotion is missing');
    if (move.castled && !kinds.includes('takes cover')) say('castling is missing');
    if (move.check && !kinds.some((kind) => /attacks the commander|ends it|after: in danger/.test(kind) || kind === 'opens the way')) say('the danger is missing');
    if (mate && !captured && !move.promotion && !move.castled && !kinds.includes('ends it')) say('the last move is not told as the last');
    // Somebody of yours who has died is remembered if you knew them.
    if (captured && !over && people.has(captured.piece) && story.cast.bondOf(captured.piece) && !said.some((e) => e.kind === 'bond')) say('nobody says what the death meant');

    for (const { kind, who } of told.claims ?? []) if (['guards', 'guards someone in danger', 'steps in between', 'kills to save'].includes(kind)) helped.push([who.a!, who.p!]);
    if (move.promotion) next.roles.set(a, move.promotion);
    moved.add(a);
    if (move.castled) moved.add(move.castled.rook);
    been[color].add(placeOf(to, you));

    // Between you and the commander.
    for (const { kind, text } of said) {
      const claim = (ok: boolean, what: string) => { if (!ok) wrong.push(`${ply}. ${move.san}: ${what} ("${text}")`); };
      if (kind === 'turn') {
        if (/first time that day/.test(text)) claim(move.check && !checked.has(foe) && /your own life/.test(text) === !mine, 'not the first danger');
        if (/first death of the day/.test(text)) claim(deaths.length === 1 && !!captured && /one of yours/.test(text) === !mine, 'not the first death');
        const lost = (who: Color) => NUMBERS[deaths.filter((one) => side(one.id) === who).length];
        const ten = text.match(/Ten soldiers were dead now, (\w+) of yours and (\w+) of/);
        if (ten) claim(deaths.length === 10 && ten[1] === lost(you) && ten[2] === lost(other(you)), 'the count is wrong');
        const lead = [...next.where.keys()].reduce((n, id) => n + (side(id) === you ? 1 : -1) * WORTH[next.roles.get(id)!], 0);
        const about = (turn: 'their queen dies' | 'your queen dies') => text === story.cast.own(bare(enemy.turns[turn], () => [], () => {}));
        if (about('their queen dies') || about('your queen dies')) claim(!!captured && captured.piece[6] === 'd' && /[18]$/.test(captured.piece) && about('their queen dies') === mine, 'that is not who died');
        if (/^You were winning/.test(text)) claim(lead >= 5, 'you are not winning');
        if (/^You were losing/.test(text)) claim(lead <= -5, 'you are not losing');
        if (/weren't many left/.test(text)) claim(next.where.size <= 12, 'there are many left');
      }
      if (kind === 'standing') {
        const held = (who: 'you' | 'they') => ['the wheat', 'the river', 'the burned village', 'the woods'].filter((name) => {
          const many = (color_: Color) => next.ids(color_).filter((id) => !isKing(id) && placeOf(next.where.get(id)!, you) === name).length;
          return who === 'you' ? many(you) > many(other(you)) : many(you) < many(other(you));
        });
        const listed = (part: string | undefined) => ['the wheat', 'the river', 'the burned village', 'the woods'].filter((name) => part?.includes(name));
        const parts = [text.match(/you held (.+?)(?:, and \w+ held|\.)/)?.[1], text.match(new RegExp(`${enemy.called} held (.+?)\\.`))?.[1]];
        claim(listed(parts[0]).join() === held('you').join() && listed(parts[1]).join() === held('they').join(), 'that is not who holds what');
        const lost = (who: Color) => NUMBERS[deaths.filter((one) => side(one.id) === who).length];
        const cost = text.match(/You (?:had lost (\w+) of your people|hadn't lost anybody), and \w+ (?:had lost (\w+)|hadn't lost anybody)\./);
        claim(cost ? (cost[1] ?? 'none') === lost(you) && (cost[2] ?? 'none') === lost(other(you)) : /Nobody had been killed yet/.test(text) && !deaths.length, 'the count is wrong');
      }
      if (kind === 'aside') {
        const found = enemy.asides.find((one) => new RegExp(`^${plain(one.text).replaceAll('\\{v\\}', '(.+?)')}$`, 'i').test(text));
        claim(!!found, 'nobody wrote that');
        const victim = found?.text.includes('{v}') && text.match(new RegExp(`^${plain(found.text).replaceAll('\\{v\\}', '(.+?)')}$`, 'i'))![1]!;
        if (victim) claim(!!captured && victim === people.get(captured.piece)!.name, 'that is not who died');
        if (/youLose|theyLose/.test(found?.when ?? '')) claim(!!captured && (found!.when === 'youLose') === !mine, 'the other side lost somebody');
        if (/Attack/.test(found?.when ?? '')) claim(!captured && (found!.when === 'youAttack') === mine, 'the other side attacked');
        if (found?.when === 'theyCastle') claim(!!move.castled && !mine, 'nobody went behind the wall');
        if (found?.when === 'quiet') claim(!captured && !move.check, 'it was not quiet');
      }
      if (/was surrounded|were surrounded/.test(text)) claim(mate, 'nobody was surrounded');
    }
    if (move.check) checked.add(foe);
    inCheck = move.check;
    now = own[color] = next;
    previous = move;
  }

  // Nothing is told again while everybody still knows it. This only reads the words.
  for (const dead of deaths) {
    const name = people.get(dead.id)?.name;
    if (!name) continue;
    const again = story.entries.filter((e) => !e.untold && e.ply > dead.ply && e.ply <= dead.ply + 10 && !['ending', 'after'].includes(e.kind)
      && e.text.split(/(?<=[.?!]) /).some((sentence) => sentence.includes(name) && /\b(killed|died|dead|death)\b/.test(sentence) && !/were both dead/.test(sentence)));
    if (again.length > 1) wrong.push(`${dead.ply}: that ${name} was killed is told again and again: ${again.map((e) => `"${e.text}"`).join(' ... ')}`);
  }

  // What became of them.
  const inTheEnd = (id: string): Role[] => [now.roles.get(id)!, deaths.find((d) => d.id === id)?.role].flatMap((role) => role ?? []);
  for (const entry of story.entries.filter((e) => ['ending', 'after'].includes(e.kind))) {
    const text = bare(entry.text, inTheEnd, (what) => wrong.push(`the end: ${what} ("${entry.text}")`));
    if (entry.kind === 'ending') continue;
    const bond = story.cast.bonds.find(({ texts }) => [texts.bothLive, texts.aLives, texts.bLives].includes(text));
    const lives = (id: string) => now.has(id);
    const right = bond && text === (lives(bond.a) && lives(bond.b) ? bond.texts.bothLive : lives(bond.a) ? bond.texts.aLives : bond.texts.bLives);
    if (!right) wrong.push(`the end: that is not what became of them ("${text}")`);
  }
  return wrong;
}
