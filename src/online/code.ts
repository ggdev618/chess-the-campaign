/** Without letters and numbers that look alike. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** The name of a room, which nobody can guess. */
export const newCode = (): string => {
  let code = '';
  // Numbers past the last whole round would make some letters likelier than others.
  while (code.length < 8) for (const n of crypto.getRandomValues(new Uint8Array(16))) if (n < 248 && code.length < 8) code += LETTERS[n % LETTERS.length];
  return code;
};
