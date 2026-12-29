import names from '../../content/pronounce.json' with { type: 'json' };

const SAID: Record<string, string> = names;
/** Spells names the way they sound. */
export const spoken = (text: string): string => text.replace(new RegExp(`\\b(${Object.keys(SAID).join('|')})\\b`, 'g'), (name) => SAID[name]!);
/** A little slower than talking, as somebody reads to a child. */
export const SPEED = 0.92;
