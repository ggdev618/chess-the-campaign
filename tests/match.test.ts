import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Match } from '../src/match.ts';
import type { Player } from '../src/players/player.ts';

const control = { minutes: 5, increment: 0 };
const script = (...moves: string[]): Player => ({ nextMove: async () => moves.shift()! });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test('plays both sides and ignores moves out of turn', async () => {
  const match = new Match({ opponent: script('e7e5', 'd8h4'), you: 'white', control });
  match.start();
  match.play('f2f3');
  match.play('g2g4'); // not your turn yet
  await vi.advanceTimersByTimeAsync(0);
  expect(match.game.history).toEqual(['f2f3', 'e7e5']);
  match.play('g2g4');
  await vi.advanceTimersByTimeAsync(0);
  expect(match.game.end).toEqual({ winner: 'black', reason: 'checkmate' });
  expect(match.clock.active).toBeUndefined();
});

test('the opponent opens when you are Black', async () => {
  const match = new Match({ opponent: script('e2e4'), you: 'black', control });
  match.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(match.yourTurn).toBe(true);
  match.close();
});

test('running out of time ends the game', async () => {
  const match = new Match({ opponent: script('e7e5'), you: 'white', control });
  match.start();
  match.play('e2e4');
  await vi.advanceTimersByTimeAsync(300_100);
  expect(match.game.end).toEqual({ winner: 'black', reason: 'time' });
});

test('resigning cancels the move being thought about', async () => {
  let signal: AbortSignal | undefined;
  const opponent: Player = { nextMove: (_fen, _history, turn) => { signal = turn!.signal; return new Promise(() => {}); } };
  const match = new Match({ opponent, you: 'white', control });
  match.start();
  match.play('e2e4');
  match.resign();
  expect(match.game.end).toEqual({ winner: 'black', reason: 'resignation' });
  expect(signal!.aborted).toBe(true);
});

test('a failed move stops the clocks and can be tried again', async () => {
  let fail = true;
  const opponent: Player = { nextMove: async () => { if (fail) throw new Error('broken'); return 'e7e5'; } };
  const match = new Match({ opponent, you: 'white', control });
  match.start();
  match.play('e2e4');
  await vi.advanceTimersByTimeAsync(0);
  expect(match.problem).toBe('broken');
  await vi.advanceTimersByTimeAsync(400_000);
  expect(match.game.end).toBeUndefined();
  fail = false;
  match.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(match.yourTurn).toBe(true);
  match.close();
});

test('nobody can move while a scene plays, and the clocks wait for it', async () => {
  const match = new Match({ opponent: script('e7e5', 'b8c6'), you: 'white', control: { minutes: 5, increment: 3 } });
  const scenes: (() => void)[] = [];
  match.onChange = (move) => (move ? new Promise<void>((done) => scenes.push(done)) : undefined);
  // Not before the battle has begun, either.
  match.play('e2e4');
  expect(match.game.history).toEqual([]);
  match.start();
  match.play('e2e4');
  await vi.advanceTimersByTimeAsync(4_000);
  expect(match.game.history).toEqual(['e2e4']);
  expect(match.clock.remaining('black')).toBe(300_000);
  scenes[0]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(match.game.history).toEqual(['e2e4', 'e7e5']);
  // Their scene is still playing, so it isn't your turn yet, and your clock hasn't started.
  await vi.advanceTimersByTimeAsync(2_000);
  match.play('g1f3');
  expect(match.yourTurn).toBe(false);
  expect(match.game.history).toHaveLength(2);
  scenes[1]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(match.yourTurn).toBe(true);
  expect(match.clock.remaining('white')).toBe(300_000);
  match.play('g1f3');
  await vi.advanceTimersByTimeAsync(5_000);
  expect(match.clock.remaining('black')).toBe(303_000);
  scenes[2]!();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(match.game.history).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  match.close();
});
