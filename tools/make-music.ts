// Writes the music and plays it into two recordings of the same length: `calm` (a low drone, a choir, a cello and a
// bell) and `tense` (drums, short low strings and horns). The game mixes them. Every sound is worked out here, so
// there is nothing to buy and nobody to ask.
//   npm run music        needs macOS, for the program that packs the sound
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { seeded } from '../src/random.ts';
import { ROUND, SPARE } from '../src/ui/music-loop.ts';

const RATE = 44_100;
const BEAT = 60 / 56;
const BAR = BEAT * 4;
const TAU = Math.PI * 2;

/** One bar each: the lowest note, and the notes of the choir, counted in half steps from the A at 440. */
const D = -19;
const CHORDS = {
  Dm: { root: D, notes: [D + 7, D + 12, D + 15, D + 19] }, Bb: { root: D - 4, notes: [D + 8, D + 12, D + 15, D + 20] }, Gm: { root: D - 7, notes: [D + 5, D + 12, D + 17, D + 20] },
  F: { root: D + 3 - 12, notes: [D + 3, D + 10, D + 15, D + 19] }, C: { root: D - 2, notes: [D + 5, D + 10, D + 14, D + 17] }, Eb: { root: D + 1, notes: [D + 5, D + 8, D + 13, D + 17] },
  Asus: { root: D - 5, notes: [D + 7, D + 12, D + 14, D + 19] }, A: { root: D - 5, notes: [D + 7, D + 11, D + 14, D + 19] },
};
type Chord = keyof typeof CHORDS;
const SONG = `Dm Dm Bb Bb Gm Gm Asus A  Dm F C Gm Bb Gm Asus A  Gm Dm Eb Eb Gm Dm Asus A  Dm Dm Bb Bb Gm Eb Asus A  Dm Bb Gm A`.split(/\s+/) as Chord[];
/** The end leads back into the beginning, because it goes round for ever. The cello: bar, beat, how many beats, and the note in half steps above the D below middle C. */
const TUNE: [bar: number, beat: number, long: number, note: number][] = [
  [0, 0, 7, 0], [2, 0, 3, 5], [2, 3, 1, 3], [3, 0, 4, 2], [4, 0, 5, 7], [5, 1, 2, 5], [5, 3, 1, 3], [6, 0, 6, 2],
  [8, 0, 3, 12], [8, 3, 1, 10], [9, 0, 3, 7], [9, 3, 1, 8], [10, 0, 4, 10], [11, 0, 2, 8], [11, 2, 2, 7], [12, 0, 5, 3], [13, 1, 1, 5], [13, 2, 2, 7], [14, 0, 7, 2],
  [16, 0, 3, 15], [16, 3, 1, 14], [17, 0, 4, 12], [18, 0, 3, 13], [18, 3, 1, 12], [19, 0, 3, 8], [20, 0, 3, 10], [20, 3, 1, 8], [21, 0, 4, 7], [22, 0, 4, 5], [23, 0, 5, -1],
  [28, 0, 3, 7], [28, 3, 1, 8], [29, 0, 4, 5], [30, 0, 3, 2], [31, 0, 4, -1], [32, 0, 5, 0], [33, 1, 3, 2], [34, 0, 3, 5], [34, 3, 1, 3], [35, 0, 3, 2], [35, 3, 1, -1],
];
const BARS = SONG.length;
const LENGTH = Math.round(BARS * BAR * RATE);
if (Math.abs(BARS * BAR - ROUND) > 1e-6) throw new Error('src/ui/music-loop.ts has another length');
const hertz = (note: number) => 440 * 2 ** (note / 12);

/** Two sides, and what goes to the hall. It is a circle: whatever rings on after the last bar is heard under the first one. */
class Room {
  readonly left = new Float32Array(LENGTH);
  readonly right = new Float32Array(LENGTH);
  readonly hall = new Float32Array(LENGTH);
  add(when: number, sound: number, pan: number, far: number): void {
    const i = when % LENGTH;
    this.left[i]! += sound * Math.cos((pan + 1) * Math.PI / 4) * (1 - far * 0.6);
    this.right[i]! += sound * Math.sin((pan + 1) * Math.PI / 4) * (1 - far * 0.6);
    this.hall[i]! += sound * far;
  }
}

/** One turn of a sound whose overtones are as loud as `shape` says, given the number of the overtone and its pitch. */
function wave(pitch: number, shape: (n: number, hertz: number) => number): Float32Array {
  const size = 2048;
  const table = new Float32Array(size + 1);
  let power = 0;
  for (let n = 1; n * pitch < 7500 && n <= 60; n++) {
    const loud = shape(n, n * pitch);
    power += loud * loud;
    const phase = (n * n * 1.7) % TAU;
    for (let i = 0; i <= size; i++) table[i]! += loud * Math.sin((TAU * n * i) / size + phase);
  }
  return table.map((x) => x / Math.sqrt(power / 2 || 1));
}
const read = (table: Float32Array, turn: number) => {
  const at = (turn - Math.floor(turn)) * 2048;
  const i = Math.floor(at);
  return table[i]! + (table[i + 1]! - table[i]!) * (at - i);
};
/** Loud around `at`, and quieter away from it. */
const around = (f: number, at: number, wide: number) => Math.exp(-(((f - at) / wide) ** 2));
const smooth = (x: number) => { const p = Math.min(1, Math.max(0, x)); return p * p * (3 - 2 * p); };

/** Many players on one long note, none of them quite together. */
function ensemble(room: Room, random: () => number, table: Float32Array, pitch: number, from: number, long: number, { loud, rise, fall, many = 5, spread = 0.004, pan = 0, wide = 0.5, far = 0.6, swell = 0 }: { loud: number; rise: number; fall: number; many?: number; spread?: number; pan?: number; wide?: number; far?: number; swell?: number }) {
  const [start, end] = [Math.round(from * RATE), Math.round((from + long + fall) * RATE)];
  for (let player = 0; player < many; player++) {
    const tune = 1 + spread * (random() * 2 - 1);
    const [drift, speed, late] = [random() * TAU, 0.11 + random() * 0.2, random() * 0.12];
    const side = pan + wide * (many > 1 ? (player / (many - 1)) * 2 - 1 : 0);
    let turn = random();
    for (let i = start; i < end; i++) {
      const t = (i - start) / RATE - late;
      turn += (pitch * tune * (1 + 0.0016 * Math.sin(TAU * speed * t * 9 + drift))) / RATE;
      if (t < 0) continue;
      const shape = smooth(t / rise) * smooth((long + fall - late - t) / fall) * (1 + swell * Math.sin(Math.PI * Math.min(1, t / long)) + 0.12 * Math.sin(TAU * speed * t + drift));
      room.add(i, (read(table, turn) * shape * loud) / Math.sqrt(many), side, far);
    }
  }
}
/** One long note that is there the whole time. It goes round a whole number of times, so it has no beginning and no end. */
function drone(room: Room, random: () => number, pitch: number, loud: number, far: number, many = 4) {
  const table = strings(pitch);
  const seconds = LENGTH / RATE;
  for (let player = 0; player < many; player++) {
    const rounds = Math.round(pitch * (1 + 0.004 * (random() * 2 - 1)) * seconds);
    const [slow, trembles, drift, begin] = [Math.round((0.11 + random() * 0.2) * seconds), Math.round((1 + random() * 1.8) * seconds), random() * TAU, random()];
    for (let i = 0; i < LENGTH; i++) {
      const share = i / LENGTH;
      const turn = begin + rounds * share + 0.02 * Math.sin(TAU * trembles * share + drift);
      room.add(i, (read(table, turn) * loud * (1 + 0.12 * Math.sin(TAU * slow * share + drift))) / Math.sqrt(many), (player / (many - 1)) - 0.5, far);
    }
  }
}
/** One player, who slides a little into each note and lets it tremble once it has settled. */
function cello(room: Room, random: () => number, pitch: number, last: number, from: number, long: number, loud: number) {
  const body = wave(pitch, (n, f) => (1 / n) * (0.25 + 1.1 * around(f, 240, 130) + 0.8 * around(f, 480, 170) + 0.42 * around(f, 1300, 500)) * (f > 3800 ? 0.25 : 1));
  const fall = 0.7;
  const start = Math.round(from * RATE);
  let turn = random();
  let bow = 0;
  for (let i = start; i < start + (long + fall) * RATE; i++) {
    const t = (i - start) / RATE;
    const slide = last ? 1 + (last / pitch - 1) * Math.exp(-t * 26) : 1;
    turn += (pitch * slide * (1 + 0.0055 * smooth((t - 0.35) / 0.9) * Math.sin(TAU * 5.1 * t))) / RATE;
    bow += (random() * 2 - 1 - bow) * 0.12;
    const shape = smooth(t / 0.22) * smooth((long + fall - t) / fall) * (0.72 + 0.28 * Math.sin(Math.PI * Math.min(1, t / long)));
    room.add(i, (read(body, turn) + bow * 0.05) * shape * loud, -0.18, 0.5);
  }
}
function bell(room: Room, pitch: number, from: number, loud: number) {
  const parts: [number, number, number][] = [[0.5, 0.5, 6], [1, 0.8, 4.4], [1.19, 0.5, 3.4], [1.5, 0.25, 2.6], [2, 0.42, 2.2], [2.52, 0.16, 1.5], [3.01, 0.12, 1.1]];
  const start = Math.round(from * RATE);
  for (let i = start; i < start + 9 * RATE; i++) {
    const t = (i - start) / RATE;
    const sum = parts.reduce((all, [times, much, lasts]) => all + much * Math.exp((-t * 3) / lasts) * Math.sin(TAU * pitch * times * t), 0);
    room.add(i, sum * loud * smooth(t / 0.012) * smooth((9 - t) / 2), 0.3, 0.85);
  }
}
function drum(room: Room, random: () => number, from: number, loud: number, pan = 0, deep = 1) {
  const start = Math.round(from * RATE);
  let [skin, turn] = [0, 0];
  for (let i = start; i < start + 1.6 * RATE; i++) {
    const t = (i - start) / RATE;
    turn += (deep * (61 + 52 * Math.exp(-t * 24))) / RATE;
    skin += (random() * 2 - 1 - skin) * 0.09;
    const sound = Math.sin(TAU * turn) * Math.exp(-t * 4.2) + skin * 2.2 * Math.exp(-t * 34) + 0.4 * Math.sin(TAU * turn * 1.59) * Math.exp(-t * 11);
    room.add(i, sound * loud * smooth(t / 0.004) * smooth((1.6 - t) / 0.3), pan, 0.45);
  }
}

/** A large stone hall: eight echoes that feed each other, and lose their brightness first. */
function hall(room: Room, much: number, seconds: number): void {
  const lines = [1759, 2017, 2309, 2647, 2969, 3323, 3709, 4099].map((long) => ({ long, past: new Float32Array(long), at: 0, dull: 0, keep: 10 ** ((-3 * long) / RATE / seconds) }));
  const before = new Float32Array(Math.round(0.032 * RATE));
  const heard = new Float32Array(8);
  // Once round without listening, so that the first bar already has the echo of the last one.
  for (let n = -LENGTH; n < LENGTH; n++) {
    const i = (n + LENGTH) % LENGTH;
    const slot = i % before.length;
    const sound = before[slot]!;
    before[slot] = room.hall[i]!;
    let sum = 0;
    lines.forEach((line, n) => {
      line.dull += (line.past[line.at]! - line.dull) * 0.42;
      heard[n] = line.dull * line.keep;
      sum += heard[n]!;
    });
    let [l, r] = [0, 0];
    lines.forEach((line, n) => {
      line.past[line.at] = sound * 0.35 + heard[n]! - sum / 4;
      line.at = (line.at + 1) % line.long;
      if (n % 2) r += heard[n]! * (n % 4 === 1 ? 1 : -1); else l += heard[n]! * (n % 4 ? -1 : 1);
    });
    if (n < 0) continue;
    room.left[i]! += l * much;
    room.right[i]! += r * much;
  }
}

const strings = (pitch: number) => wave(pitch, (n, f) => (1 / n) * Math.exp(-f / 1100));
const choir = (pitch: number) => wave(pitch, (n, f) => (1 / n ** 0.6) * (0.06 + around(f, 420, 190) + 0.5 * around(f, 830, 210) + 0.12 * around(f, 2500, 420)));
const horns = (pitch: number) => wave(pitch, (n, f) => (1 / n ** 0.8) * Math.exp(-f / 700));

function calm(room: Room): void {
  const random = seeded(1066);
  // Under everything, the whole time, so that there is never a hole.
  drone(room, random, hertz(D - 24), 0.022, 0.3);
  drone(room, random, hertz(D - 12), 0.05, 0.5);
  SONG.forEach((name, bar) => {
    const { root, notes } = CHORDS[name];
    const from = bar * BAR;
    if (name !== SONG[bar - 1]) {
      let bars = 1;
      while (SONG[bar + bars] === name) bars++;
      ensemble(room, random, strings(hertz(root - 12)), hertz(root - 12), from, bars * BAR - 0.4, { loud: 0.03, rise: 1.3, fall: 1.7, wide: 0.2 });
      ensemble(room, random, strings(hertz(root)), hertz(root), from, bars * BAR - 0.4, { loud: 0.075, rise: 1.3, fall: 1.7, swell: 0.3, pan: 0.25, wide: 0.3 });
      const there = bar >= 16 && bar < 24 ? 1.15 : 0.85;
      notes.forEach((note, n) => ensemble(room, random, choir(hertz(note)), hertz(note), from + n * 0.05, bars * BAR - 0.5, { loud: 0.052 * there, rise: 1.7, fall: 2.1, swell: 0.45, pan: (n - 1.5) * 0.35, wide: 0.3, spread: 0.006, far: 0.85 }));
    }
    if (bar % 8 === 0) bell(room, hertz(D), from, 0.055);
  });
  let last = 0;
  for (const [bar, beat, long, note] of TUNE) {
    const pitch = hertz(D + note);
    cello(room, random, pitch, beat || last ? last : 0, bar * BAR + beat * BEAT, long * BEAT - 0.12, 0.13);
    last = pitch;
  }
  hall(room, 0.85, 4.2);
}

function tense(room: Room): void {
  const random = seeded(1415);
  SONG.forEach((name, bar) => {
    const { root } = CHORDS[name];
    const from = bar * BAR;
    const last = bar % 4 === 3;
    const hits: [number, number, number][] = last ? [[0, 1, 1], [1.5, 0.5, 1.3], [2, 0.8, 1], [3, 0.55, 1.3], [3.25, 0.4, 1.3], [3.5, 0.65, 1.3], [3.75, 0.5, 1.3]] : bar % 2 ? [[0, 0.95, 1], [1.5, 0.45, 1.3], [2.5, 0.75, 1]] : [[0, 1, 1], [0.5, 0.35, 1.3], [2, 0.7, 1], [3.5, 0.4, 1.3]];
    for (const [beat, loud, deep] of hits) drum(room, random, from + beat * BEAT + random() * 0.008, loud * 0.27, deep > 1 ? 0.35 : -0.1, deep);
    // Short notes, eight to a bar, that never quite come to rest.
    const low = strings(hertz(root));
    [0, 0, 7, 0, 3, 0, name === 'A' || name === 'Asus' ? 1 : 2, 0].forEach((step, n) => {
      const pitch = hertz(root + step);
      ensemble(room, random, step ? strings(pitch) : low, pitch, from + (n * BEAT) / 2, 0.13, { loud: 0.17 * (n % 4 ? 0.72 : 1), rise: 0.02, fall: 0.2, many: 4, spread: 0.005, pan: -0.3, wide: 0.25, far: 0.35 });
    });
    if (bar % 4 === 2) for (const step of [-12, -5, 0]) {
      const pitch = hertz(root + step);
      ensemble(room, random, horns(pitch), pitch, from, BAR * 1.7, { loud: 0.075, rise: BAR * 1.4, fall: 1.1, many: 3, pan: 0.45, wide: 0.2, far: 0.65 });
    }
  });
  hall(room, 0.6, 3.4);
}

/** Both sides, as loud as the recording may be, with nothing cut off. */
function save({ left, right }: Room, name: string, folder: string): string {
  let power = 0;
  for (let i = 0; i < LENGTH; i++) power += left[i]! ** 2 + right[i]! ** 2;
  const loud = 0.115 / Math.sqrt(power / (2 * LENGTH));
  const before = SPARE * RATE;
  const all = LENGTH + 2 * before;
  const file = Buffer.alloc(44 + all * 4);
  file.write('RIFF', 0); file.writeUInt32LE(36 + all * 4, 4); file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(2, 22); file.writeUInt32LE(RATE, 24); file.writeUInt32LE(RATE * 4, 28); file.writeUInt16LE(4, 32); file.writeUInt16LE(16, 34);
  file.write('data', 36); file.writeUInt32LE(all * 4, 40);
  for (let i = 0; i < all; i++) {
    const from = (i - before + LENGTH) % LENGTH;
    [left, right].forEach((side, n) => file.writeInt16LE(Math.round(Math.tanh(side[from]! * loud * 1.1) * 0.86 * 32767), 44 + i * 4 + n * 2));
  }
  const path = `${folder}/${name}.wav`;
  writeFileSync(path, file);
  return path;
}

const PARTS = { calm, tense };
if (isMainThread) {
  const folder = mkdtempSync(`${tmpdir()}/music-`);
  await Promise.all(Object.keys(PARTS).map((name) => new Promise<void>((done, failed) => {
    new Worker(new URL(import.meta.url), { workerData: { name, folder } }).once('error', failed).once('exit', (code) => {
      if (code) return failed(new Error(`${name} stopped`));
      const out = fileURLToPath(new URL(`../public/music/${name}.m4a`, import.meta.url));
      execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '112000', '-q', '127', `${folder}/${name}.wav`, out]);
      done();
    });
  })));
  if (process.argv[2]) console.log(folder); else rmSync(folder, { recursive: true });
} else {
  const { name, folder } = workerData as { name: keyof typeof PARTS; folder: string };
  const room = new Room();
  PARTS[name](room);
  save(room, name, folder);
}
