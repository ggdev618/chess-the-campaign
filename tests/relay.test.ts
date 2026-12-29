import { expect, test, vi } from 'vitest';
import { Desk } from '../src/online/desk.ts';
import type { Answer } from '../src/online/messages.ts';
import { Inbox, secrets } from '../src/online/relay.ts';
import { Room } from '../src/online/room.ts';

const [A, B] = ['a'.repeat(32), 'b'.repeat(32)] as const;

test('letters that come twice, too early or not at all are read once and in order', () => {
  vi.useFakeTimers();
  const read: string[] = [];
  const inbox = new Inbox(({ text }) => { read.push(text!); });
  const put = (...many: number[]) => { for (const n of many) inbox.put({ from: 'x', n, kind: 'text', text: String(n) }); };
  put(0, 0, 2, 1, 1, 0);
  expect(read).toEqual(['0', '1', '2']);
  // Number 3 never comes.
  put(5, 4);
  expect(read).toHaveLength(3);
  vi.advanceTimersByTime(1_600);
  put(3, 6);
  expect(read).toEqual(['0', '1', '2', '4', '5', '6']);
  vi.useRealTimers();
});

test('the same link leads to the same place, and another one elsewhere', async () => {
  const [one, same, other] = await Promise.all(['abcdefgh', 'abcdefgh', 'abcdefgj'].map(secrets));
  expect(one!.place).toBe(same!.place);
  expect(one!.place).not.toBe(other!.place);
  expect(one!.place).not.toContain('abcdefgh');
});

test('a game goes on after the page with the referee was reloaded', () => {
  let time = 0;
  const now = () => time;
  const before = new Room({ code: 'abcdefgh', key: A, name: 'Arthur', side: 'black', control: 2, now });
  before.enter(A, '', () => {});
  before.enter(B, 'Mira', () => {});
  before.move(B, 1, 'e2e4');
  before.seen(A, 1);
  time += 10_000;
  before.move(A, 2, 'e7e5');
  const saved = JSON.parse(JSON.stringify(before.save()));
  time += 60_000;
  const after = Room.restore(saved, now);
  const heard: Answer[] = [];
  after.enter(A, '', (answer) => { heard.push(answer); });
  expect(heard.at(-1)).toMatchObject({ you: 'black', moves: ['e2e4', 'e7e5'], them: { name: 'Mira', here: false }, clock: { white: 300_000, black: 293_000, held: true } });
  expect(after.look(B)).toMatchObject({ seat: 'yours' });
  // Without a clock, "for ever" has to survive being written down.
  const free = new Room({ code: 'abcdefgh', key: A, name: '', side: 'white', control: 0 });
  expect(Room.restore(JSON.parse(JSON.stringify(free.save()))).save().left).toEqual({ white: null, black: null });
});

test('a friend cannot open rooms in your browser, and nonsense ends the call', () => {
  const desk = new Desk({ most: 1, newCode: () => 'abcdefgh' });
  const close = vi.fn();
  const call = () => desk.answer({ send: () => {}, close }, false);
  call().hear(JSON.stringify({ type: 'create', key: A, name: '', side: 'white', control: 0 }));
  call().hear('{');
  call().hear('x'.repeat(5_000));
  expect(close).toHaveBeenCalledTimes(3);
  desk.close();
});
