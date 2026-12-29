// Turns a line with gaps into sentences: who is called what.
import type { Color, Role } from 'chessops/types';
import type { PieceId } from '../chess/game.ts';
import type { Chronicle } from './chronicle.ts';
import { colorOf } from './facts.ts';
import { THEIR_KINGDOM, words } from './map.ts';
import type { Cast } from './people.ts';

export const TITLE: Record<Role, string> = {
  pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'castle', queen: 'queen', king: 'commander',
};
const NUMBER = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'];
export const inWords = (n: number): string => NUMBER[n]!;
/** Your own king. The story never says "you": it is told about a king, and the other one always has a name. */
export const KING = 'the king';
export type Who = Record<string, PieceId | undefined>;
const capital = (word: string): string => word[0]!.toUpperCase() + word.slice(1);
/** What somebody is called: always what they are, and then their name. */
export const called = (role: Role, name: string): string => `${role === 'king' ? 'King' : capital(TITLE[role])} ${name}`;

/** Each sentence starts with a capital, whatever was put into it. */
const sentences = (text: string): string => text.replace(/(^|[.?!]"? "?)([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
export function fill(text: string, values: Record<string, string>): string {
  return sentences(text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`Nothing to put in {${key}} in "${text}"`);
    return value;
  }));
}

const THEY = {
  he: { he: 'he', his: 'his', him: 'him', self: 'himself' }, she: { he: 'she', his: 'her', him: 'her', self: 'herself' },
  they: { he: 'they', his: 'their', him: 'them', self: 'themself' },
};
/** The other king. The texts say `name`, and `shown` is what is told: for somebody who really plays, whatever they typed in. */
export interface Foe { name: string; shown: string; pronoun: keyof typeof THEY }

export class Words {
  private readonly past: Chronicle;
  private readonly cast: Cast;
  private readonly you: Color;
  readonly enemy: Foe;

  constructor(past: Chronicle, cast: Cast, you: Color, enemy: Foe) {
    this.past = past;
    this.cast = cast;
    this.you = you;
    this.enemy = enemy;
  }

  whose(color: Color): string { return color === this.you ? `${KING}'s` : `${this.enemy.name}'s`; }
  /** What a line may call the two sides. `color` is whoever has just moved. */
  sides(color: Color): Record<string, string> {
    const yours = color === this.you;
    const { name } = this.enemy;
    const [s, f] = yours ? [KING, name] : [name, KING];
    const { his, he, him, self } = THEY[yours ? 'he' : this.enemy.pronoun];
    return {
      s, S: `${s}'s`, his, he, him, self, swas: 'was', k: s, f, was: 'was', foes: `${f}'s`, E: name,
      home: words(yours ? 'theirPalace' : 'yourPalace').place,
    };
  }
  /** Everything known about where a person is, or where they died. */
  at(id: PieceId): string { return words(this.past.ground(id)).at; }

  /** "the wheat", for wherever this person is. */
  private place(id: PieceId): string { return words(this.past.ground(id)).place; }

  /** The first time in a passage it is said which side somebody is on, unless they are yours. */
  private full(id: PieceId): string {
    const mine = colorOf(id) === this.you;
    if (this.past.roleOf(id) === 'king') return mine ? KING : this.enemy.name;
    return `${mine ? '' : `${THEIR_KINGDOM}'s `}${this.cast.name(id)}`;
  }

  /**
   * Puts what somebody is in front of their name, wherever it is written: "Bishop Ursula", never only "Ursula". This is the
   * last thing that happens to anything that is told, so nobody who writes a line has to think of it.
   */
  titled(text: string): string {
    const { past, cast, enemy } = this;
    const people = new Map<string, string>([[enemy.name, called('king', enemy.shown)], ...[...cast.named].map(([id, { name }]) => [name, called(past.roleOf(id), name)] as const)]);
    return text.replace(new RegExp(`(?<!\\b(?:${Object.values(TITLE).map(capital).join('|')}|King) )\\b(?:${[...people.keys()].join('|')})\\b`, 'g'), (name) => people.get(name)!);
  }

  /**
   * Fills in {a}, {a.his}, {a.at} and so on for people, and {place} and so on from `values`. `known` are the people
   * this passage has mentioned already. Gives nothing if something is missing, or if it wouldn't be clear who is meant.
   */
  tell(text: string, who: Who, values: Record<string, string>, known: readonly PieceId[] = []): { text: string; people: PieceId[] } | undefined {
    const seen = new Set<PieceId>(known);
    let clear = true;
    const written = text.replace(/\{(\w+)(?:\.(\w+))?\}/g, (_, key: string, part?: string) => {
      const id = who[key];
      if (id === undefined) {
        const value = part ? undefined : values[key];
        if (value === undefined) clear = false;
        return value ?? '';
      }
      const king = this.past.roleOf(id) === 'king';
      if (part === 'at') return this.at(id);
      if (part === 'place') return this.place(id);
      // Two things that have to be true before they can be said.
      if (part === 'came') { if (this.past.last?.piece !== id) clear = false; return 'had come for'; }
      if (part === 'only') { if (this.past.before.guards(id).length) clear = false; return 'had nobody else'; }
      if (part === 'partner') {
        const bond = this.cast.bondOf(id);
        if (!bond) clear = false;
        return bond ? (bond.a === id ? bond.texts.bIs : bond.texts.aIs) : '';
      }
      if (part) {
        // Nobody is "her" before we know who she is.
        if (!seen.has(id)) clear = false;
        return THEY[king ? (colorOf(id) === this.you ? 'he' : this.enemy.pronoun) : this.cast.pronoun(id)][part.toLowerCase() as 'he'];
      }
      if (seen.has(id)) return king ? this.full(id) : this.cast.name(id);
      seen.add(id);
      return this.full(id);
    });
    if (!clear) return undefined;
    return { text: written, people: [...seen].filter((id) => !known.includes(id)) };
  }

  /** A whole passage, ready to read. */
  tidy(text: string): string {
    const { name, pronoun } = this.enemy;
    if (pronoun === 'they') text = text.replace(/\b(they) was\b/gi, '$1 were');
    // "Tobin sent one of Tobin's knights" becomes "Tobin sent one of his knights", unless "his" could mean the other king.
    const once = (sentence: string, who: string, other: string, his: string): string => {
      const first = sentence.search(new RegExp(`\\b${who}\\b(?!'s)`, 'i'));
      if (first < 0) return sentence;
      const end = first + who.length;
      const rival = sentence.search(new RegExp(`\\b${other}\\b`, 'i'));
      const until = rival < 0 ? sentence.length : rival < end ? end : rival;
      return sentence.slice(0, end) + sentence.slice(end, until).replaceAll(`${who}'s`, his) + sentence.slice(until);
    };
    return this.titled(sentences(text).split(/(?<=[.?!] )/)
      .map((sentence) => once(once(sentence, name, KING, THEY[pronoun].his), KING, name, THEY.he.his)).join(''));
  }
}
