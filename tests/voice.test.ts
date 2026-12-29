import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { COMMANDERS } from '../src/players/bots/commanders.ts';
import { spoken } from '../src/voice/spoken.ts';
import { wav } from '../tools/voice-server.ts';

const read = (file: string) => readFileSync(new URL(`../content/${file}`, import.meta.url), 'utf8');

test('names are said the way they sound, and nothing else is touched', () => {
  expect(spoken("Eleanor went to Tobin's camp.")).toBe("Ellanor went to Toebin's camp.");
  expect(spoken('Tobinson')).toBe('Tobinson');
  // A name that nobody has any more would be a leftover.
  const names = `${read('people.json')} ${read('wars/the-valley.json')} ${COMMANDERS.map(({ name }) => name).join(' ')}`;
  for (const name of Object.keys(JSON.parse(read('pronounce.json')))) expect(names).toContain(name);
});

test('sound becomes a 16-bit WAV file, and never wraps round', () => {
  const file = wav(new Float32Array([0, 1, -1, 2]), 24_000);
  expect(file.length).toBe(44 + 8);
  expect(file.toString('latin1', 0, 4) + file.toString('latin1', 8, 12)).toBe('RIFFWAVE');
  expect(file.readUInt32LE(24)).toBe(24_000);
  expect([44, 46, 48, 50].map((at) => file.readInt16LE(at))).toEqual([0, 32767, -32767, 32767]);
});
