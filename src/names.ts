/** The longest name that fits above a piece. */
export const LONGEST = 16;
/** What somebody is called who found a way to play without a name. */
const NAMELESS = 'Nameless';
/** Only what can be written above a piece and read aloud. */
export const asName = (typed: string): string => typed.normalize('NFC').replace(/[^\p{L}\p{M} '’-]/gu, '').replace(/\s+/g, ' ').replace(/^ ?king /i, '').trimStart().slice(0, LONGEST);
/** As it is shown and read aloud. Names that are typed in a hurry begin with a small letter. */
export const properName = (typed: string): string => { const name = asName(typed).trim() || NAMELESS; return name[0]!.toUpperCase() + name.slice(1); };
