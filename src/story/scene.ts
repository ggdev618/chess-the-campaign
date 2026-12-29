// What a sentence looks like: who is there, where, and what they do. Made from the same choice as
// the sentence, so the picture and the words can't disagree. Nothing here draws.
import type { Role } from 'chessops/types';
import type { PieceId } from '../chess/game.ts';
import type { Ground } from './map.ts';
import type { Act } from './war.ts';

export const ITEMS = ['shoe', 'horse', 'helmet'] as const;
export type Item = (typeof ITEMS)[number];

export type Action =
  /** One person doing one thing. */
  | 'walk' | 'watch' | 'lantern' | 'find' | 'plant' | 'pray' | 'rest' | 'sneak' | 'ford' | 'tower' | 'dungeon'
  | 'withdraw' | 'face' | 'mourn' | 'join' | 'guard' | 'shield' | 'block' | 'escape' | 'threaten' | 'open' | 'kill' | 'cover' | 'crown' | 'mate' | 'leave' | 'truce' | 'meet'
  /** Two people who belong together: how it was before, together now, or in sight of each other from both sides. */
  | 'memory' | 'together' | 'across'
  /** After a death: the news, or somebody beside the body. */
  | 'grieve' | 'over'
  /** A commander by themselves. */
  | 'commander'
  /** Before the battle: a whole place, with whoever lives there, and two people side by side. */
  | 'vista' | 'stand'
  /** After the battle: going home, or at a grave. */
  | 'home' | 'grave';

export interface Person { id: PieceId; role: Role; yours: boolean; /** The colour that ties them to somebody. */ ribbon?: number }
/** Somebody else who really is there, or who died there. Counted in squares: toward the commander, and to your right. */
export interface Near { person: Person; ahead: number; right: number; dead?: true }
export interface Scene {
  action: Action;
  ground: Ground;
  /** Where the other one is, if they are in another place: this reaches from one to the other. */
  beyond?: Ground;
  /** Whoever the sentence is about. For `leave`, whoever gives up the field. */
  actor: Person;
  /** On the actor's side: the one guarded, protected, joined or standing by. */
  friends: Person[];
  /** On the other side: the one killed, threatened or in the way. */
  foes: Person[];
  /** The foes stand one behind the other, not side by side. */
  inLine?: boolean;
  /** Already lying there when the scene begins. */
  dead?: Person;
  /** What a pawn has just become. */
  becomes?: Role;
  /** What they have in their hand. */
  item?: Item;
  /** Whoever else stands nearby on the board, and graves. */
  around?: Near[];
  /** How many steps on the board there are between whoever strikes and whoever is struck. From far away it takes a bow, and nobody uses one on somebody beside them. */
  steps?: number;
  /** Whoever strikes, or would, from too far away for a sword. They have a bow. */
  bow?: PieceId;
  /** Something that has happened before, remembered. */
  past?: true;
}

export const ACTION: Record<Act, Action> = {
  'attacks one': 'threaten', 'attacks someone bigger': 'threaten', 'attacks two': 'threaten', 'attacks the commander': 'threaten',
  'attacks the commander and another': 'threaten', 'attacks the commander with someone behind': 'threaten', 'attacks one with another behind': 'threaten',
  'only one in between': 'threaten', 'opens the way': 'open', hunts: 'walk', 'finds the killer': 'threaten',
  guards: 'guard', 'guards someone in danger': 'guard', 'steps in between': 'shield', 'stands in the way': 'shield', 'gets away': 'escape',
  'takes the tower': 'tower', frees: 'walk', 'clears the way': 'walk', holds: 'walk', joins: 'join', contests: 'face', watches: 'watch',
  'closes in': 'sneak', 'goes below': 'dungeon', 'pulls back': 'withdraw', 'pulls back alone': 'withdraw', 'goes back to the dead': 'mourn',
  'two steps away': 'sneak', 'one step away': 'sneak', 'free to run': 'walk', 'blocks the road': 'block', 'keeps out': 'block', 'open road': 'watch', 'lines up': 'join', 'comes out': 'walk', 'goes on': 'walk', arrives: 'crown', 'takes cover': 'cover',
  'commander gets away': 'withdraw', 'commander goes out': 'walk', 'commander moves': 'walk', 'commander alone': 'walk', 'commander guards': 'guard', 'commander attacks': 'threaten',
  kills: 'kill', 'kills from far': 'kill', 'kills someone guarded': 'kill', 'kills someone alone': 'kill', 'kills a killer': 'kill', 'strikes back': 'kill',
  'kills before being killed': 'kill', 'kills to save': 'kill', 'kills after threatening': 'kill', 'a pawn kills a queen': 'kill',
  'queens fight': 'kill', 'kills someone hurrying past': 'kill', 'commander kills': 'kill', 'ends it': 'mate',
};
/** If one of these also puts the commander in danger, that is the thing to show. */
export const PLAIN: ReadonlySet<Action> = new Set([
  'walk', 'watch', 'lantern', 'plant', 'sneak', 'tower', 'dungeon', 'withdraw', 'face', 'mourn', 'join', 'guard', 'escape', 'block',
]);
