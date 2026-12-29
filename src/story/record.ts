// The finished story, to read from top to bottom.
import type { Story, StoryEntry } from './director.ts';

export interface BattleRecord {
  title: string;
  subtitle: string;
  opening: string[];
  /** One for each pair of moves: "14. Nxd5 Qxd5", and what happened. */
  moments: { move: string; entries: StoryEntry[] }[];
  ending: string[];
}

export function makeRecord(story: Story, sans: string[]): BattleRecord {
  if (!story.outcome) throw new Error('The battle is not over');
  const texts = (kind: string) => story.entries.filter((e) => e.kind === kind).map((e) => e.text);
  const how = { win: 'The king won', loss: 'The king lost', draw: 'A draw' }[story.outcome];
  const moments: BattleRecord['moments'] = [];
  for (const entry of story.entries) {
    if (entry.untold || ['opening', 'ending', 'after'].includes(entry.kind)) continue;
    const number = Math.ceil(entry.ply / 2);
    moments[number - 1] ??= { move: `${number}. ${sans.slice(number * 2 - 2, number * 2).join(' ')}`, entries: [] };
    moments[number - 1]!.entries.push(entry);
  }
  return {
    title: story.war.title,
    subtitle: `${how} against King ${story.enemy.name}. Arden played ${story.you === 'white' ? 'White' : 'Black'}.`,
    opening: texts('opening'), moments: moments.filter(Boolean), ending: [...texts('ending'), ...texts('after')],
  };
}

/** Each move is a paragraph. What is between you and the commander, or between people, is set apart. */
export function paragraphs(entries: StoryEntry[]): { personal: boolean; text: string }[] {
  return entries.map(({ kind, text }) => ({ personal: kind !== 'move', text }));
}

/** The record as plain text. */
export function recordText({ title, subtitle, opening, moments, ending }: BattleRecord): string {
  return [
    title.toUpperCase(), subtitle, ...opening,
    ...moments.map(({ move, entries }) => [`[${move}]`, ...paragraphs(entries).map((p) => (p.personal ? `    ${p.text}` : p.text))].join('\n')),
    ...ending,
  ].join('\n\n');
}
