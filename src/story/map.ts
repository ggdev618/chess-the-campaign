// Which place each square of the board is. It never changes during a game: the river is on your
// left and the woods on your right, your palace is along the bottom and the other one along the top,
// and every square has one place. The middle is all one place, because that is where most people meet.
import type { Color, Square } from 'chessops/types';

export type Ground =
  | 'yourPalace' | 'yourRiverTower' | 'gate' | 'yourForestTower'
  | 'river' | 'wheat' | 'village' | 'woods'
  | 'theirRiverTower' | 'camp' | 'theirForestTower' | 'theirPalace';

/** 1 is this side's back row, 8 is the other's. */
export const rowOf = (square: Square, color: Color): number => (color === 'white' ? (square >> 3) + 1 : 8 - (square >> 3));
/** 0 is on this side's left. */
export const columnOf = (square: Square, color: Color): number => (color === 'white' ? square & 7 : 7 - (square & 7));

export function groundOf(square: Square, you: Color): Ground {
  const [row, column] = [rowOf(square, you), columnOf(square, you)];
  if (row === 1) return 'yourPalace';
  if (row === 8) return 'theirPalace';
  const side = column < 2 ? 'left' : column > 5 ? 'right' : 'middle';
  if (row === 2) return side === 'left' ? 'yourRiverTower' : side === 'right' ? 'yourForestTower' : 'gate';
  if (row === 7) return side === 'left' ? 'theirRiverTower' : side === 'right' ? 'theirForestTower' : 'camp';
  if (side === 'left') return row <= 4 ? 'river' : 'village';
  return side === 'right' ? 'woods' : 'wheat';
}

export const isTower = (ground: Ground): boolean => ground.endsWith('Tower');
/** Whose side of the field it is, for the places that belong to somebody. */
export const ownerOf = (ground: Ground): 'you' | 'them' | undefined =>
  (ground === 'gate' || ground.startsWith('your') ? 'you' : ground === 'camp' || ground.startsWith('their') ? 'them' : undefined);

/** The other kingdom. */
export const THEIR_KINGDOM = 'Carrow';
export const YOUR_KINGDOM = 'Arden';

/** What the words call each place: the place itself, being there, going there, and moving about in it. */
export function words(ground: Ground): { place: string; at: string; to: string; along: string } {
  const tower = (place: string) => ({ place, at: `at ${place}`, to: `to ${place}`, along: `along the wall of ${place}` });
  const palace = (place: string) => ({ place, at: `at ${place}`, to: `to ${place}`, along: `through the courts of ${place}` });
  switch (ground) {
    case 'yourPalace': return palace("the king's palace");
    case 'theirPalace': return palace(`${THEIR_KINGDOM}'s palace`);
    case 'yourRiverTower': return tower("the king's river tower");
    case 'yourForestTower': return tower("the king's forest tower");
    case 'theirRiverTower': return tower(`${THEIR_KINGDOM}'s river tower`);
    case 'theirForestTower': return tower(`${THEIR_KINGDOM}'s forest tower`);
    case 'gate': return { place: 'the old gate', at: 'at the old gate', to: 'to the old gate', along: 'along the wall by the old gate' };
    case 'camp': return { place: `${THEIR_KINGDOM}'s camp`, at: `in ${THEIR_KINGDOM}'s camp`, to: `into ${THEIR_KINGDOM}'s camp`, along: `through ${THEIR_KINGDOM}'s camp` };
    case 'river': return { place: 'the river', at: 'by the river', to: 'to the river', along: 'along the river' };
    case 'woods': return { place: 'the woods', at: 'in the woods', to: 'into the woods', along: 'through the woods' };
    case 'wheat': return { place: 'the wheat', at: 'in the wheat', to: 'into the wheat', along: 'through the wheat' };
    case 'village': return { place: 'the burned village', at: 'in the burned village', to: 'into the burned village', along: 'through the burned village' };
  }
}
