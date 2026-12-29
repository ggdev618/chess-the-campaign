// What two browsers and the room between them say to each other.
import { z } from 'zod';
import { TIME_CONTROLS } from '../chess/clock.ts';
import type { Color } from 'chessops/types';
import type { GameEnd } from '../chess/game.ts';

const code = z.string().regex(/^[a-z0-9]{8}$/);
/** Made by the browser, and shown to nobody. Whoever has it is that player, so a lost connection can be picked up again. */
const key = z.string().regex(/^[0-9a-f]{32}$/);
const name = z.string().max(60);
const ply = z.number().int().min(0).max(2000);

/** From a browser to the room. */
export const Ask = z.discriminatedUnion('type', [
  z.object({ type: z.literal('create'), key, name, side: z.enum(['white', 'black', 'random']), control: z.number().int().min(0).max(TIME_CONTROLS.length - 1) }),
  /** Who is there? Asked before joining. */
  z.object({ type: z.literal('look'), code, key: key.optional() }),
  z.object({ type: z.literal('join'), code, key, name }),
  z.object({ type: z.literal('move'), ply, uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/) }),
  /** Everything up to this move has been shown, so the clock may run. */
  z.object({ type: z.literal('seen'), ply }),
  /**
   * How far this browser has come: ready for the scenes of a move, or done with them (see `Playing.meet`). `at` is its own
   * time, which comes back with the answer, and `lag` how long a message takes from here to the room, in milliseconds.
   */
  z.object({ type: z.literal('gate'), round: z.number().int(), gate: z.number().int().min(-1).max(5000), at: z.number(), lag: z.number().min(0) }),
  z.object({ type: z.enum(['resign', 'claim', 'again', 'leave', 'beat']) }),
]);
export type Ask = z.infer<typeof Ask>;

export type Refusal = 'gone' | 'full' | 'name' | 'busy';

/** Everything one player may know. All of it is sent after every change, so nothing can be missed. */
export interface RoomState {
  type: 'state';
  code: string;
  /** 1 for the first game in this room, 2 for the next. */
  round: number;
  seed: number;
  you: Color;
  /** What you are called. */
  name: string;
  /** The other player, once they have joined. */
  them?: { name: string; here: boolean; left: boolean };
  /** Which of TIME_CONTROLS. */
  control: number;
  moves: string[];
  /** Milliseconds left, or null without a clock. */
  clock: Record<Color, number | null> & { active?: Color | undefined; held: boolean };
  end?: GameEnd | undefined;
  /** The other player has been away so long that you may take the win. */
  canClaim: boolean;
  again: { you: boolean; them: boolean };
  /** How far each of you has come, the last `at` that you sent, and how long to wait so that a message reaches both at the same moment. */
  gates: { you: number; them: number; at: number; wait: number };
}
/** From the room to a browser. */
export type Answer =
  | RoomState
  | { type: 'room'; host: string; you: Color; control: number; seat: 'free' | 'full' | 'yours'; here: boolean }
  | { type: 'refused'; reason: Refusal }
  /** Only to show that the connection is alive. */
  | { type: 'beat' };
