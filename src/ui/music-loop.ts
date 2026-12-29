/** The music goes round for ever. A recording holds one whole round, in seconds, */
export const ROUND = 36 * 4 * (60 / 56);
/** and a little of the same music before and after it, so that packing the sound can't leave a gap where the round closes. */
export const SPARE = 1;
