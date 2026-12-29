import { expect, test } from 'vitest';
import { TIME_CONTROLS } from '../src/chess/clock.ts';
import type { PlayedMove } from '../src/chess/game.ts';
import { Ask, type Answer, type RoomState } from '../src/online/messages.ts';
import { OnlineMatch } from '../src/online/online-match.ts';
import { AWAY, Room } from '../src/online/room.ts';

const [A, B, C] = ['a', 'b', 'c'].map((letter) => letter.repeat(32)) as [string, string, string];
const FIVE = TIME_CONTROLS.findIndex(({ minutes, increment }) => minutes === 5 && increment === 3);
const settle = () => new Promise((done) => { setTimeout(done, 0); });

/** A room, and two browsers that hear from it. */
function table(control = 0, names = ['Arthur', 'Mira']) {
  let time = 0;
  const room = new Room({ code: 'abcdefgh', key: A, name: names[0]!, side: 'white', control, now: () => time, random: () => 0.3 });
  const heard: Record<string, RoomState[]> = { [A]: [], [B]: [] };
  const ears = Object.fromEntries([A, B].map((key) => [key, (answer: Answer) => { if (answer.type === 'state') heard[key]!.push(answer); }]));
  const enter = (key: string) => room.enter(key, key === A ? names[0]! : names[1]!, ears[key]!);
  enter(A);
  enter(B);
  return { room, ears, enter, last: (key: string) => heard[key]!.at(-1)!, now: () => time, pass: (ms: number) => { for (const until = time + ms; time < until;) { time = Math.min(until, time + 200); room.tick(); } } };
}
const play = (room: Room, ...moves: string[]) => moves.forEach((uci, i) => room.move(i % 2 ? B : A, i + 1, uci));

test('the first who comes gets the other colour, and nobody else gets in', () => {
  const { room, last } = table();
  expect([last(A).you, last(B).you]).toEqual(['white', 'black']);
  expect([last(A).them!.name, last(B).them!.name]).toEqual(['Mira', 'Arthur']);
  expect(room.enter(C, 'Osric', () => {})).toBe('full');
  expect(room.look(C)).toMatchObject({ seat: 'full' });
  expect(room.look(B)).toMatchObject({ seat: 'yours', here: true });
});

test('two people with the same name are told apart before they begin', () => {
  const room = new Room({ code: 'abcdefgh', key: A, name: 'Arthur', side: 'white', control: 0 });
  expect(room.enter(B, 'King arthur', () => {})).toBe('name');
  expect(room.enter(B, 'Mira', () => {})).toBeUndefined();
});

test('only legal moves count, only in turn, and only once', () => {
  const { room, last } = table();
  room.move(B, 1, 'e7e5');
  room.move(A, 1, 'e2e5');
  room.move(A, 2, 'e2e4');
  expect(last(A).moves).toEqual([]);
  play(room, 'e2e4');
  room.move(A, 1, 'e2e4');
  room.move(A, 2, 'd2d4');
  room.move(C, 2, 'e7e5');
  expect(last(B).moves).toEqual(['e2e4']);
});

test('nobody learns the key of the other player', () => {
  const { room, last } = table();
  play(room, 'e2e4', 'e7e5');
  expect(JSON.stringify([last(A), room.look(C)])).not.toContain(B);
  expect(JSON.stringify([last(B), room.look(C)])).not.toContain(A);
});

test('the clock waits until you have seen their move, but not for ever', () => {
  const { room, last, pass } = table(FIVE);
  play(room, 'e2e4');
  pass(20_000);
  expect(last(B).clock).toMatchObject({ black: 300_000, held: true });
  // The one who moved can't start the other's clock.
  room.seen(A, 1);
  expect(last(B).clock.held).toBe(true);
  room.seen(B, 1);
  pass(10_000);
  room.move(B, 2, 'e7e5');
  expect(last(A).clock).toMatchObject({ white: 300_000, black: 293_000, held: true });
  // White never says that they have seen it. After a while their clock runs anyway.
  pass(151_000 + 301_000);
  expect(last(A).end).toEqual({ winner: 'black', reason: 'time' });
});

test('mate, giving up, and playing again with the colours changed', () => {
  const { room, last } = table();
  play(room, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  expect(last(A).end).toEqual({ winner: 'black', reason: 'checkmate' });
  room.again(A);
  expect(last(B)).toMatchObject({ round: 1, again: { you: false, them: true } });
  room.again(B);
  expect(last(A)).toMatchObject({ round: 2, you: 'black', moves: [], again: { you: false, them: false } });
  expect(last(A).end).toBeUndefined();
  room.resign(A);
  expect(last(B).end).toEqual({ winner: 'white', reason: 'resignation' });
});

test('somebody who drops out can come back, and the other may take the win if they do not', () => {
  const { room, ears, enter, last, pass } = table();
  play(room, 'e2e4');
  room.lose(B, ears[B]!);
  expect(last(A).them!.here).toBe(false);
  room.claim(A);
  pass(AWAY - 1_000);
  expect(last(A).canClaim).toBe(false);
  enter(B);
  expect(last(B).moves).toEqual(['e2e4']);
  room.lose(B, ears[B]!);
  pass(AWAY + 400);
  expect(last(A).canClaim).toBe(true);
  room.claim(A);
  expect(last(A).end).toEqual({ winner: 'white', reason: 'left' });
});

test('an old connection that closes late does not throw out the new one', () => {
  const { room, last } = table();
  const old = () => {};
  room.enter(B, '', old);
  room.enter(B, '', () => {});
  room.lose(B, old);
  expect(last(A).them!.here).toBe(true);
});

test('an empty room is not kept', () => {
  const { room, ears, pass } = table();
  room.lose(A, ears[A]!);
  room.lose(B, ears[B]!);
  pass(59 * 60_000);
  expect(room.over).toBe(false);
  pass(2 * 60_000);
  expect(room.over).toBe(true);
});

test('nonsense is refused', () => {
  for (const ask of [{ type: 'move', ply: 1, uci: 'e2e9' }, { type: 'move', ply: -1, uci: 'e2e4' }, { type: 'create', key: A, name: 'x', side: 'white', control: 99 },
    { type: 'join', code: '../../etc', key: A, name: '' }, { type: 'join', code: 'abcdefgh', key: 'short', name: '' }, { type: 'win' }, 5]) expect(Ask.safeParse(ask).success).toBe(false);
});

/** Two real matches at one room. `lost` swallows what somebody says. */
function linked(control = 0) {
  const t = table(control);
  const lost = new Set<string>();
  const tell = (key: string) => (ask: Ask) => {
    if (lost.has(key)) return;
    const one = Ask.parse(ask);
    if (one.type === 'move') t.room.move(key, one.ply, one.uci);
    else if (one.type === 'seen') t.room.seen(key, one.ply);
    else if (one.type === 'gate') t.room.pass(key, one);
    else if (one.type === 'resign') t.room.resign(key);
  };
  const open = (key: string) => {
    const match = new OnlineMatch(t.last(key), tell(key), t.now);
    t.room.lose(key, t.ears[key]!);
    const note = t.ears[key]!;
    t.ears[key] = (answer) => {
      note(answer);
      if (answer.type === 'state' && !lost.has(key)) match.follow(answer);
    };
    t.room.enter(key, '', t.ears[key]!);
    return match;
  };
  return { ...t, lost, open };
}

test('both browsers show the same game', async () => {
  const { open } = linked();
  const [white, black] = [open(A), open(B)];
  white.start();
  black.start();
  for (const [i, uci] of ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'].entries()) {
    const [mover, other] = i % 2 ? [black, white] : [white, black];
    other.play(uci);
    expect(mover.yourTurn).toBe(true);
    mover.play(uci);
    await settle();
  }
  for (const one of [white, black]) {
    expect(one.game.moves.at(-1)!.san).toBe('Qxf7#');
    expect(one.game.end).toEqual({ winner: 'white', reason: 'checkmate' });
  }
});

test('their move waits for your scene, and your clock for theirs', async () => {
  const { open, last } = linked(FIVE);
  const [white, black] = [open(A), open(B)];
  const over: (() => void)[] = [];
  const seen: PlayedMove[] = [];
  white.onChange = (move) => (move ? (seen.push(move), new Promise<void>((done) => { over.push(done); })) : undefined);
  white.start();
  black.start();
  white.play('e2e4');
  await settle();
  black.play('e7e5');
  await settle();
  // Still watching what came of their own move.
  expect(seen.map(({ uci }) => uci)).toEqual(['e2e4']);
  over.shift()!();
  await settle();
  expect(seen.map(({ uci }) => uci)).toEqual(['e2e4', 'e7e5']);
  expect([white.yourTurn, last(A).clock.held]).toEqual([false, true]);
  over.shift()!();
  await settle();
  expect([white.yourTurn, last(A).clock.held]).toEqual([true, false]);
});

test('the scenes begin and end for both at the same time', async () => {
  const { open, room, ears } = linked();
  const [white, black] = [open(A), open(B)];
  const told: string[] = [];
  const meet = (name: string, match: OnlineMatch, move: number, when: 'begin' | 'end') => { void match.meet(move, when).then(() => told.push(`${name} ${when} ${move}`)); };
  const soon = () => new Promise((done) => { setTimeout(done, 20); });
  meet('white', white, 0, 'begin');
  await soon();
  expect(told).toEqual([]);
  meet('black', black, 0, 'begin');
  await soon();
  expect(told.splice(0).sort()).toEqual(['black begin 0', 'white begin 0']);
  // Whoever skips the scene waits for the other one.
  meet('black', black, 0, 'end');
  await soon();
  expect(told).toEqual([]);
  meet('white', white, 0, 'end');
  await soon();
  expect(told.splice(0)).toHaveLength(2);
  // Nobody waits for somebody who isn't there, or for a page that has been opened again and has seen it all.
  meet('white', white, 1, 'begin');
  room.lose(B, ears[B]!);
  await soon();
  expect(told.splice(0)).toEqual(['white begin 1']);
  room.enter(B, '', ears[B]!);
  white.start();
  white.play('e2e4');
  meet('white', white, 1, 'end');
  await soon();
  expect(told).toEqual([]);
  open(B);
  await soon();
  expect(told).toEqual(['white end 1']);
  for (const one of [white, black]) one.close();
});

test('whoever has the quicker connection is held back a little', () => {
  const { room, last } = table();
  const pass = (key: string, lag: number) => room.pass(key, { round: 1, gate: 0, at: 5, lag });
  pass(A, 0);
  pass(B, 400);
  expect([last(A).gates, last(B).gates]).toEqual([{ you: 0, them: 0, at: 5, wait: 400 }, { you: 0, them: 0, at: 5, wait: 0 }]);
  // Something said about the last game doesn't count in this one.
  room.pass(A, { round: 7, gate: 9, at: 6, lag: 0 });
  expect(last(A).gates.you).toBe(0);
});

test('a move that got lost on the way is sent again', async () => {
  const { open, room, ears, lost, last } = linked();
  const [white, black] = [open(A), open(B)];
  white.start();
  black.start();
  lost.add(A);
  white.play('e2e4');
  white.setConnected(false);
  room.lose(A, ears[A]!);
  await settle();
  expect([white.game.moves.length, last(B).moves.length, white.yourTurn]).toEqual([1, 0, false]);
  lost.delete(A);
  white.setConnected(true);
  room.enter(A, '', ears[A]!);
  await settle();
  expect(black.game.history).toEqual(['e2e4']);
});

test('a page that is opened again goes on where it was', async () => {
  const { open } = linked();
  const [white, black] = [open(A), open(B)];
  white.start();
  black.start();
  white.play('e2e4');
  await settle();
  black.play('c7c5');
  await settle();
  const again = open(A);
  const shown: PlayedMove[] = [];
  again.onChange = (move) => { if (move) shown.push(move); };
  again.start();
  await settle();
  expect(again.game.history).toEqual(['e2e4', 'c7c5']);
  expect(shown).toEqual([]);
  expect(again.yourTurn).toBe(true);
  black.resign();
  await settle();
  expect(again.game.end).toEqual({ winner: 'white', reason: 'resignation' });
});
