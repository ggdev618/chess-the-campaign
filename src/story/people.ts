// Who everybody is. All of them have a name, which is on the board above them. You are only told about a few of them: when
// somebody first moves, they may turn out to have a sister, or a husband on the other side.
import { z } from 'zod';
import type { Color, Role } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { PieceId } from '../chess/game.ts';
import file from '../../content/people.json' with { type: 'json' };
import threads from '../../content/threads.json' with { type: 'json' };
import type { Chronicle } from './chronicle.ts';
import { Text } from './war.ts';

const ROLE = z.enum(['pawn', 'knight', 'bishop', 'rook', 'queen']);
const Pronoun = z.enum(['he', 'she']);
const Known = z.strictObject({ name: z.string(), role: ROLE, pronoun: Pronoun });
const shared = {
  id: z.string(), a: Known, b: Known,
  /** "Wren and Isolde are ...": shown when you point at one of them. */
  are: z.string(),
  /** What `a` is to `b`, and the other way round: "her sister". */
  aIs: z.string(), bIs: z.string(),
  /** Everything that later lines rely on is set up here. */
  intro: Text, near: z.array(Text).length(2),
  /** Told about whoever is left. {where} is where they are. */
  aDies: Text, bDies: Text, bothDead: Text,
  bothLive: Text, aLives: Text, bLives: Text,
};
const Own = z.strictObject({
  ...shared, /** The survivor kills whoever did it. */ aAvenges: Text, bAvenges: Text,
  /** How `a` is once `b` is dead, and the other way round. */ aStill: Text, bStill: Text,
});
/** `a` is yours and `b` is the commander's. */
const Across = z.strictObject({ ...shared, aKills: Text, bKills: Text });
const Soldier = z.strictObject({ name: z.string(), pronoun: Pronoun, /** What you know about them. */ meet: Text, /** What it means once they are dead. Relies only on `meet`. */ dead: Text });
const PeopleFile = z.strictObject({
  bonds: z.array(Own), across: z.array(Across), yours: z.record(ROLE, z.array(Soldier)),
  theirs: z.record(ROLE, z.array(z.strictObject({ name: z.string(), pronoun: Pronoun }))),
});
type PeopleData = z.infer<typeof PeopleFile>;
export const readPeople = (data: unknown): PeopleData => PeopleFile.parse(data);
export const PEOPLE = readPeople(file);

/** What a death leads to for whoever is left: a name, a search, and how the search ends. */
const THREADS_KINDS = ['vow', 'robbed', 'same killer', 'never reached', 'guard failed', 'saved for this'] as const;
export type ThreadKind = (typeof THREADS_KINDS)[number];
export const THREADS = z.record(z.enum(THREADS_KINDS), z.array(Text).min(1)).parse(threads);

export interface Named { name: string; pronoun: 'he' | 'she'; meet?: string; dead?: string }
export interface Bond {
  /** Which ribbon the two of them wear. */
  ribbon: number;
  a: PieceId;
  b: PieceId;
  across: boolean;
  texts: z.infer<typeof Own> | z.infer<typeof Across>;
}

/** How many pairs you get to know, and how many there could be: which of them you meet depends on who moves. */
const OWN = { told: 2, ready: 4 };
const ACROSS = { told: 1, ready: 2 };
/** You can't care about many people at once, so you only learn something about a few of the others. */
const MOST_MET = 3;
/** Your queen is somebody you know before the battle begins: the opening says who she is. */
const YOUR_QUEEN = 'Eleanor';
const FILES = 'abcdefgh';
const FIRST: Role[] = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
/** Everybody on one side, whoever is nearest to the middle first: they are the likeliest to be seen. */
const everybody = (color: Color, role: Role): PieceId[] => [...FILES].flatMap((file, i) => (role === 'pawn' ? [`${color}-${file}${color === 'white' ? 2 : 7}`] : FIRST[i] === role ? [`${color}-${file}${color === 'white' ? 1 : 8}`] : []))
  .sort((a, b) => Math.abs(FILES.indexOf(a[6]!) - 3.6) - Math.abs(FILES.indexOf(b[6]!) - 3.6));

export class Cast {
  /** Everybody but the two kings has a name from the start. */
  readonly named = new Map<PieceId, Named>();
  /** The pairs you have been told about, and the ones you may still be. */
  readonly bonds: Bond[] = [];
  private readonly ready: Omit<Bond, 'ribbon'>[] = [];
  /** Whoever the story has told you something about. */
  private readonly known = new Set<PieceId>();
  private readonly random: () => number;
  private met = 0;
  private readonly queen: PieceId;

  /**
   * `taken` are names that nobody may have, because they belong to whoever plays. If two people play, everybody is called
   * the same on both screens (`shared`), and each of them gets to know people of their own.
   */
  constructor(you: Color, random: () => number, taken: readonly string[] = [], shared = false, data = PEOPLE) {
    this.random = random;
    const queenOf = (color: Color): PieceId => (color === 'white' ? 'white-d1' : 'black-d8');
    this.queen = queenOf(you);
    this.known.add(this.queen);
    const sides: Color[] = shared ? ['white', 'black'] : [you];
    const used = new Set(taken.flatMap((name) => name.toLowerCase().split(' ')));
    const free = (...names: string[]) => names.every((name) => !used.has(name.toLowerCase()));
    const mix = <T>(list: readonly T[]): T[] => { const left = [...list]; return Array.from(list, () => left.splice(Math.floor(random() * left.length), 1)[0]!); };
    const name = (id: PieceId, who: Named) => { this.named.set(id, who); used.add(who.name.toLowerCase()); };
    const open = (color: Color, role: Role) => everybody(color, role).filter((id) => !this.named.has(id));
    const queens = [{ name: YOUR_QUEEN, pronoun: 'she' as const }, ...(shared || !free(YOUR_QUEEN) ? mix(data.theirs.queen ?? []) : [])];
    for (const color of sides) name(queenOf(color), queens.find((one) => free(one.name))!);
    const pair = (own: Color, texts: Bond['texts'], across: boolean) => {
      const a = open(own, texts.a.role)[0];
      const b = open(across ? opposite(own) : own, texts.b.role).filter((id) => id !== a)[0];
      if (!a || !b || !free(texts.a.name, texts.b.name)) return false;
      name(a, { name: texts.a.name, pronoun: texts.a.pronoun });
      name(b, { name: texts.b.name, pronoun: texts.b.pronoun });
      if (own === you) this.ready.push({ a, b, across, texts });
      return true;
    };
    /** Whoever has the fewest pairs so far comes first. */
    const share = (list: readonly Bond['texts'][], most: number, across: boolean) => {
      const has = new Map(sides.map((color) => [color, 0]));
      for (const texts of mix(list)) {
        const own = sides.filter((color) => has.get(color)! < most).sort((a, b) => has.get(a)! - has.get(b)!).find((color) => pair(color, texts, across));
        if (own) has.set(own, has.get(own)! + 1);
      }
    };
    share(data.across, ACROSS.ready, true);
    share(data.bonds, OWN.ready, false);
    const halves = shared && new Map(ROLE.options.map((role) => [role, mix(data.yours[role] ?? [])]));
    for (const color of [sides[0]!, opposite(sides[0]!)]) {
      for (const role of ROLE.options) {
        const own: Named[] = halves ? halves.get(role)!.filter((_, i) => i % 2 === (color === 'white' ? 0 : 1)) : color === you ? data.yours[role] ?? [] : [];
        const names = [...mix(own), ...(halves || color !== you ? mix<Named>(data.theirs[role] ?? []) : [])].filter((one) => free(one.name));
        // If a list runs out, somebody from a pair that isn't in this battle will do.
        const spare = [...data.bonds, ...data.across].flatMap(({ a, b }) => [a, b]).filter((one) => one.role === role);
        for (const id of open(color, role)) {
          const who = names.shift() ?? spare.find((one) => free(one.name));
          if (!who) throw new Error(`Nobody left to be a ${role}`);
          name(id, { name: who.name, pronoun: who.pronoun, ...(color === you && 'meet' in who && { meet: who.meet!, dead: who.dead! }) });
        }
      }
    }
  }
  isYourQueen(id: PieceId): boolean { return id === this.queen; }
  /** What is written about your queen, with the name that she has in this battle. */
  own(text: string): string { return text.replace(new RegExp(`\\b${YOUR_QUEEN}\\b`, 'g'), this.name(this.queen)); }
  name(id: PieceId): string { return this.named.get(id)!.name; }
  pronoun(id: PieceId): 'he' | 'she' { return this.named.get(id)?.pronoun ?? 'he'; }
  /** Whether you have been told anything about this person, apart from their name. */
  knows(id: PieceId): boolean { return this.known.has(id); }
  bondOf(id: PieceId): Bond | undefined { return this.bonds.find(({ a, b }) => a === id || b === id); }
  partner(id: PieceId): PieceId | undefined { const bond = this.bondOf(id); return bond && (bond.a === id ? bond.b : bond.a); }

  /** Somebody moves for the first time. Perhaps there is somebody they belong to, and you are told about the two of them. */
  bind(mover: PieceId, past: Chronicle): Bond | undefined {
    const found = this.ready.find(({ a, b }) => a === mover || b === mover);
    if (!found || this.knows(found.a) || this.knows(found.b) || !past.alive(found.a) || !past.alive(found.b)) return undefined;
    if (this.bonds.filter(({ across }) => across === found.across).length >= (found.across ? ACROSS : OWN).told) return undefined;
    // Pawns move first in every game, so they would always be the ones.
    if (past.roleOf(mover) === 'pawn' && this.random() < (found.across ? 0.5 : 0.25)) return undefined;
    const bond = { ribbon: this.bonds.length, ...found };
    this.bonds.push(bond);
    this.known.add(bond.a).add(bond.b);
    return bond;
  }

  /** Whether there is something to tell about one of yours, and room for one more. */
  canMeet(id: PieceId, always = false): boolean {
    return !this.knows(id) && !!this.named.get(id)?.meet && (always || this.met < MOST_MET);
  }
  meet(id: PieceId): Named {
    this.known.add(id);
    this.met++;
    return this.named.get(id)!;
  }
}
