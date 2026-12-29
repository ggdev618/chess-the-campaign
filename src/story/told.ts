// What the reader has been told already. Every sentence is about a few points, such as "this one killed that one", and a
// point that was made a moment ago isn't made again.
import type { PieceId } from '../chess/game.ts';
import type { Who } from './words.ts';

/** For this many moves a point is still fresh in everybody's mind. */
const FRESH = 12;

/** The points that a sentence of this kind makes. */
export function points(kind: string, who: Who): string[] {
  const { a, e, g, k, p, q, s, v, x, y } = who as Record<string, PieceId>;
  const danger = (by: PieceId | undefined, of: PieceId | undefined) => (by && of ? [`${by} is after ${of}`] : []);
  switch (kind) {
    case 'why: x killed': case 'why: partner of a killer': case 'why: a in danger from a killer': case 'finds the killer': case 'kills a killer':
    case 'strikes back': case 'hunts': case 'goes back to the dead': case 'never reached': case 'same killer': return [`${q} is dead`];
    // How somebody takes it that this person has been killed.
    case 'guard failed': case 'saved for this': case 'dead': return [`${v} is dead`];
    case 'robbed': return [`${q} is dead`, `${s} knows about ${k} and ${g}`];
    case 'vow': return [`${s} wants ${k}`];
    case 'attacks one': case 'attacks someone bigger': case 'also: attacks': case 'after: next': return danger(a, x);
    case 'attacks two': return [...danger(a, x), ...danger(a, y)];
    case 'why: x threatens': return danger(x, y);
    case 'why: p in danger': case 'steps in between': return danger(e, p);
    case 'why: a in danger': return danger(e, a);
    case 'why: x lost a guard': case 'why: p lost a guard': return [`${q} is dead`, `${x ?? p} is alone`];
    case 'after: left alone': return [`${y} is alone`];
    case 'why: x alone': return [`${x} is alone`];
    case 'why: owed': case 'guards': case 'guards someone in danger': case 'also: guards': return [`${a} and ${p} help each other`];
    case 'bond: aAvenges': return [`${who.b} is dead`];
    case 'bond: bAvenges': return [`${who.a} is dead`];
    default: return [];
  }
}

export class Told {
  private readonly at = new Map<string, number>();
  note(kind: string, who: Who, ply: number): void { for (const point of points(kind, who)) this.at.set(point, ply); }
  /** Somebody's death has been told, and how it was taken. */
  noteDeath(id: PieceId, ply: number): void { this.at.set(`${id} is dead`, ply); }
  /** Whether this would only say again what has just been said. */
  stale(kind: string, who: Who, ply: number): boolean { return points(kind, who).some((point) => ply - (this.at.get(point) ?? -Infinity) <= FRESH); }
}
