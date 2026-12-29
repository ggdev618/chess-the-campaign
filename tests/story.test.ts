import { readdirSync, readFileSync } from 'node:fs';
import type { Color } from 'chessops/types';
import { describe, expect, test } from 'vitest';
import { Game } from '../src/chess/game.ts';
import { COMMANDERS } from '../src/players/bots/commanders.ts';
import { seeded } from '../src/random.ts';
import type { Claim } from '../src/story/battle.ts';
import { FRIEND, Story, type Beat } from '../src/story/director.ts';
import { falsePictures } from './onlooker.ts';
import { FactReader, type Fact } from '../src/story/facts.ts';
import { PEOPLE, THREADS } from '../src/story/people.ts';
import { makeRecord, recordText } from '../src/story/record.ts';
import { ENDINGS, MOVES, readMoves, readWar, textProblems, THE_VALLEY as war, TURNS } from '../src/story/war.ts';
import moveTexts from '../content/moves.json';
import raw from '../content/wars/the-valley.json';
import games from './fixtures/games.json';
import { check } from './battles/check.ts';
import { falseClaims } from './witness.ts';

const enemy = (id: string) => COMMANDERS.find((c) => c.id === id)!;

function facts(moves: string, fen?: string): Fact[] {
  const game = new Game(fen);
  const reader = new FactReader(game);
  return moves.split(' ').flatMap((uci) => reader.read(game, game.play(uci)));
}

interface Options { you?: Color; commander?: string; seed?: number; king?: string }
function tell(moves: string, { you = 'white', commander = 'tobin', seed = 1, king }: Options = {}) {
  const game = new Game();
  const story = new Story({ war, enemy: enemy(commander), you, seed, game, ...(king && { king }) });
  const beats: Beat[] = [story.open()];
  for (const uci of moves.split(' ').filter(Boolean)) beats.push(story.tell(game, game.play(uci)));
  return { game, story, beats };
}
/** Nobody is ever called only by their name. */
const asKing = (text: string) => text.replaceAll('{enemy}', 'Tobin').replaceAll('{Y}', 'the king').replace(/^t/, 'T').replace(/(?<!King )\bTobin\b/g, 'King Tobin').replace(/(?<!Queen )\bEleanor\b/g, 'Queen Eleanor');
const record = ({ game, story }: ReturnType<typeof tell>) => recordText(makeRecord(story, game.moves.map((m) => m.san)));
const last = ({ beats }: ReturnType<typeof tell>) => beats.at(-1)!.entries.map((e) => e.text);

describe('facts', () => {
  test('captures, answers and people who never moved', () => {
    const all = facts('e2e4 d7d5 e4d5 d8d5 b1c3 a7a6 c3d5');
    const captures = all.filter((f) => f.kind === 'capture');
    expect(captures).toMatchObject([
      { by: 'white-e2', victim: 'black-d7', square: 'd5', waited: false },
      { by: 'black-d8', victim: 'white-e2', answers: 'black-d7' },
      { by: 'white-b1', victim: 'black-d8', waited: false },
    ]);
    expect(captures[2]).not.toHaveProperty('answers');
  });

  test('en passant and castling', () => {
    expect(facts('e2e4 a7a6 e4e5 d7d5 e5d6').at(-1)).toMatchObject({ kind: 'capture', enPassant: true, square: 'd5' });
    expect(facts('g1f3 a7a6 g2g3 a6a5 f1g2 a5a4 e1g1')).toContainEqual(
      { kind: 'castle', ply: 7, king: 'white-e1', rook: 'white-h1' });
  });

  test('a discovered check names the piece that gives it', () => {
    // The knight moves, the queen gives check.
    expect(facts('e2e4 e7e5 g1f3 g8f6 f3e5 f6e4 d1e2 e4f6 e5c6')).toContainEqual(
      { kind: 'check', ply: 9, by: ['white-d1'] });
  });

  test('a sacrifice is known only once it has not been won back', () => {
    const all = facts('e2e4 e7e5 f1c4 b8c6 c4f7 e8f7 g1f3 g8f6 b1c3 h7h6');
    expect(all.filter((f) => f.kind === 'sacrifice')).toEqual([
      { kind: 'sacrifice', ply: 9, side: 'white', lost: ['white-f1'] },
    ]);
    // An even trade is not one.
    expect(facts('e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 b1c3 f7f6 d2d3 c8g4').some((f) => f.kind === 'sacrifice')).toBe(false);
  });
});

describe('telling', () => {
  const kinds = ({ beats }: ReturnType<typeof tell>) => beats.at(-1)!.entries.flatMap((e) => e.claims ?? []).map(({ kind }) => kind);
  const line = (moves: string, options?: Options) => tell(moves, options).story.entries.filter((e) => e.kind === 'move').at(-1)!;

  test('every move says something, and what is captured is killed', () => {
    const { beats } = tell('d2d4 b8c6 e2e4 c6d4 d1d4');
    for (const { entries } of beats.slice(1)) expect(entries.some((e) => e.kind === 'move')).toBe(true);
    expect(beats[4]!.entries[0]!.text).toMatch(/killed/);
    // Then what it means, to you or to somebody who knew them, and nothing more.
    expect(beats[4]!.entries).toHaveLength(2);
    // Whoever did it is struck down in answer, and the words say so.
    expect(beats[5]!.entries[0]!.claims!.some(({ kind, who }) => kind === 'strikes back' && who.v === 'black-b8' && who.q === 'white-d2')).toBe(true);
  });
  test('a commander is seen to threaten, too', () => {
    // The computer's pawn attacks two of yours at once.
    const { claims, scene } = line('e2e4 a7a6 b1c3 a6a5 f1c4 d7d5');
    expect(claims!.some(({ kind }) => /^attacks/.test(kind))).toBe(true);
    expect(scene!.action).toBe('threaten');
  });
  test('there is a reason when there is one to give', () => {
    // The knight has killed one of yours, and is attacked, long afterwards.
    const why = (moves: string) => tell(moves).story.entries.flatMap((e) => e.claims ?? []).some(({ kind, who }) => kind === 'why: x killed' && who.x === 'black-g8');
    expect(why('e2e4 g8f6 b1c3 f6e4 d2d3 e4f6 a2a3 a7a6 b2b3 b7b6 c3b1 h7h6 b1c3 e7e6 h2h3 b6b5 g2g4 a6a5 g4g5')).toBe(true);
    // Attacked at once, everybody still knows what it has done.
    expect(why('e2e4 g8f6 b1c3 f6e4 d2d3')).toBe(false);
  });
  test('a piece is known by what it has done', () => {
    const { story } = tell('d2d4 b8c6 e2e4 c6d4');
    const about = (id: string) => { const { name, lines } = story.battle.describe(id); return [name, ...lines.map((one) => [one.about, one.text].filter(Boolean).join(' '))].join('. '); };
    expect(about('black-b8')).toMatch(/^Knight \w+\. One of King Tobin's\. .*Has killed Pawn \w+/);
    expect(about('black-b8')).toMatch(/Attacked by Queen Eleanor/);
    expect(about('white-a1')).toMatch(/^Castle \w+\. One of the king's\. .*(Protected by|Hasn't moved yet)/);
    expect(about('black-e8')).toMatch(/^King Tobin/);
    expect(about('white-e1')).toMatch(/^The king\b/);
    expect(tell('e2e4', { king: 'Arthur' }).story.battle.label('white-e1')).toBe('King Arthur');
  });
  test('the river is on your left with either colour', () => {
    expect(line('a2a4').scene!.ground).toBe('river');
    expect(line('a2a4', { you: 'black' }).scene!.ground).toBe('woods');
  });
  test('people who meet in the middle are in the same place', () => {
    // The pawn on e5 attacks the one on d4, whoever is on which side.
    for (const you of ['white', 'black'] as const) {
      const { scene } = line('d2d4 e7e5', { you });
      expect(scene).toMatchObject({ action: 'threaten', ground: 'wheat' });
      expect(scene).not.toHaveProperty('beyond');
    }
  });
  test('whoever acts from one place on another says so, and is seen to', () => {
    // From the village by the river, at a knight in the wheat.
    const { scene, text } = line('e2e4 b8c6 f1b5');
    expect(scene).toMatchObject({ ground: 'village', beyond: 'wheat' });
    expect(text).toMatch(/the wheat/);
    const told = tell('e2e4 b8c6 f1b5');
    expect(falsePictures(told.game, told.story, told.beats)).toEqual([]);
    delete told.beats.at(-1)!.entries.find(({ kind }) => kind === 'move')!.scene!.beyond;
    expect(falsePictures(told.game, told.story, told.beats).join()).toContain('wrong about reaching wheat');
  });
  test('an attack is never left out', () => {
    const { game, story } = tell('d2d4 e7e5');
    const entry = story.entries.filter(({ kind }) => kind === 'move').at(-1)!;
    entry.claims = [{ kind: 'frees', who: { a: 'black-e7', d: 'black-f8' } }];
    expect(falseClaims(game, story).join()).toContain('an attack on white-d2 is missing');
  });
  test('whoever strikes from far away has a bow, and nobody else', () => {
    // A bishop on g2, and a knight on c6.
    const across = line('g2g3 b8c6 f1g2 a7a6 b1a3 a6a5 g2c6');
    expect(across.scene!).toMatchObject({ action: 'kill', bow: 'white-f1' });
    const aimed = line('e2e4 b8c6 f1a6 h7h6 a6f1 h6h5 g2g3 h5h4 f1g2 h4h3 e4e5');
    expect(aimed.claims!.map(({ kind }) => kind)).toContain('opens the way');
    expect(aimed.scene).toMatchObject({ action: 'open', bow: 'white-f1' });
    expect(line('g2g3 b8c6 f1g2').text).toMatch(/\b(bow|arrow)\b/);
    // From the next square but one, with a sword.
    const close = line('e2e4 g8f6 d2d3 a7a6 c1g5');
    expect(close.scene).not.toHaveProperty('bow');
    expect(close.text).not.toMatch(/\b(bow|arrow)\b/);
  });
  test('nobody is protected who was never in danger', () => {
    const helps = /guards|why: p in danger/;
    // The queen looks at the pawn on d5, but another pawn is guarding it. She would only lose her life.
    expect(kinds(tell('d2d4 d7d5 c2c3 c7c6 d1b3 g8f6')).filter((kind) => helps.test(kind))).toEqual([]);
    // Here nobody is, and the pawn would be lost.
    expect(kinds(tell('e2e4 e7e5 g1f3 b8c6'))).toContain('guards someone in danger');
  });
  test('stopping a pawn is told as that', () => {
    const { claims, scene, text } = line('e2e4 a7a5 d2d4 a5a4 a2a3');
    expect(claims!.at(-1)).toMatchObject({ kind: 'blocks the road', who: { a: 'white-a2', x: 'black-a7' } });
    expect(scene!.action).toBe('block');
    expect(text).toMatch(/block the way|in (his|her) way|right in front of/);
  });
  test('the witness notices when a death is told again and again', () => {
    const { game, story } = tell('d2d4 b8c6 e2e4 c6d4 d1d4 a7a6 a2a3 a6a5');
    const known = { name: 'Hob', pronoun: 'he' as const };
    story.cast.named.set('white-d2', known);
    story.entries.unshift({ ply: 1, kind: 'move', text: '', claims: [{ kind: 'meet', who: { a: 'white-d2' } }] });
    for (const ply of [6, 7]) story.entries.push({ ply, kind: 'bond', text: 'Jory heard that Hob was dead.' });
    expect(falseClaims(game, story).join()).toContain('that Hob was killed is told again and again');
  });
  test('castling, en passant and promotion', () => {
    expect(line('g1f3 a7a6 g2g3 a6a5 f1g2 a5a4 e1g1').text).toMatch(/^It wasn't safe to stay in the open\. The king went behind the strongest wall of his palace/);
    expect(kinds(tell('e2e4 a7a6 e4e5 d7d5 e5d6'))).toContain('kills someone hurrying past');
    const crown = tell('e2e4 d7d5 e4d5 c7c6 d5c6 a7a6 c6b7 a6a5 b7a8q');
    expect(kinds(crown)).toContain('arrives');
    expect(line('e2e4 d7d5 e4d5 c7c6 d5c6 a7a6 c6b7 a6a5 b7a8q').text).toMatch(/killed.*Castle|Castle.*killed/);
  });
  test('a first check that also kills a queen says both', () => {
    expect(last(tell('e2e4 d7d5 e4d5 d8d5 g1f3 d5e5 f3e5 g8f6 d1e2 c8g4 e2g4 f6g4 f1b5'))).toContain(asKing(war.commanders.tobin!.turns['they are in danger']));
  });
  test('forks and lines are seen', () => {
    // Bb5 looks past the knight on c6, at the king, once the d-pawn has moved.
    expect(line('e2e4 e7e5 g1f3 b8c6 h2h3 d7d6 f1b5').claims!.map(({ kind }) => kind)).toContain('only one in between');
    // The queen's line is opened by the pawn.
    expect(kinds(tell('g1f3 d7d5 b1c3 d8d6 f3d4 d6h6 h2h3 a7a6 d2d3'))).toContain('opens the way');
    // A pawn attacks two pieces at once.
    expect(kinds(tell('d2d4 b8c6 a2a3 e7e5 b2b3 e5d4 h2h3 f8d6 g2g3 g8f6 h3h4 d6e5 a3a4 f6d5 e2e4')).some((kind) => /attacks|kills/.test(kind))).toBe(true);
  });
  test('a death leads somewhere', () => {
    // Over many games there are people who look for whoever did it, find them, lose them to somebody else, or die first.
    const found = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const random = seeded(seed);
      const game = new Game();
      const story = new Story({ war, enemy: enemy('ruark'), you: 'white', seed, game });
      while (!game.end && game.moves.length < 120) {
        const legal = game.legalMoves();
        story.tell(game, game.play(legal[Math.floor(random() * legal.length)]!.uci));
      }
      for (const { kind } of story.entries.flatMap((e) => e.claims ?? [])) found.add(kind);
      if (story.entries.some((e) => e.kind === 'memory')) found.add('memory');
    }
    for (const kind of ['vow', 'hunts', 'robbed', 'never reached', 'guard failed', 'memory', 'bond: bothDead']) expect(found).toContain(kind);
  });

  test('each way to end has its own ending', () => {
    const tobin = Object.fromEntries(Object.entries(war.commanders.tobin!.endings).map(([how, text]) => [how, asKing(text)]));
    const resigned = tell('e2e4');
    resigned.game.resign('white');
    expect(resigned.story.finish(resigned.game).entries.filter((e) => e.kind === 'ending').map((e) => e.text)).toEqual([asKing(war.results['you leave'].resign), tobin['you leave']]);
    const late = tell('e2e4');
    late.game.flag('black');
    expect(late.story.finish(late.game).entries[1]!.text).toBe(tobin['they leave']);
    const ending = (you: Color) => tell('f2f3 e7e5 g2g4 d8h4', { you }).beats.at(-1)!.entries.filter((e) => e.kind === 'ending').at(-1)!.text;
    expect(ending('white')).toBe(tobin.loss);
    expect(ending('black')).toBe(tobin.win);
  });
});

describe.each(games)('a real game against $commander as $you', ({ commander, you, seed, moves }) => {
  const options = { commander, you: you as Color, seed };
  const told = tell(moves, options);

  test('everything it says is true', () => check(told));
  test('the same moves and seed tell the same story', () => {
    expect(record(tell(moves, options))).toBe(record(told));
  });
  test('nothing depends on moves not yet played', () => {
    // Telling only the first half gives exactly the first half of the story.
    const half = moves.split(' ').slice(0, Math.floor(moves.split(' ').length / 2)).join(' ');
    expect(told.beats.slice(0, half.split(' ').length + 1)).toEqual(tell(half, options).beats);
  });
});

describe('the witness', () => {
  // A check that never fails proves nothing, so each kind of lie has to be caught.
  type Entry = ReturnType<typeof tell>['story']['entries'][number];
  const lie = (moves: string, change: (entry: Entry) => void) => {
    const told = tell(moves);
    change(told.story.entries.filter((e) => e.kind === 'move').at(-1)!);
    return falseClaims(told.game, told.story).join();
  };
  const words = (from: RegExp, to: string) => (entry: Entry) => { expect(entry.text).toMatch(from); entry.text = entry.text.replace(from, to); };
  const claims = (kind: string, who: Record<string, string>) => (entry: Entry) => { entry.claims = [{ kind, who } as Claim]; };
  test.each([
    ['a death left out', 'e2e4 d7d5 e4d5', claims('goes on', { a: 'white-e2' })],
    ['the wrong victim', 'e2e4 d7d5 e4d5', words(/Pawn (?=\w+\b[^P]*$)/, 'Knight ')],
    ['the wrong place', 'e2e4', words(/the wheat/, 'the river')],
    ['the wrong soldier', 'e2e4', words(/Pawn/, 'Knight')],
    ['somebody nobody knows', 'e2e4 e7e5', words(/Pawn \w+/, 'Pawn Nobody')],
    ['more than is claimed', 'e2e4', words(/$/, ' That put Tobin in danger.')],
    ['a past it does not have', 'e2e4 d7d5 e4d5', claims('kills a killer', { a: 'white-e2', v: 'black-d7', q: 'white-a2' })],
    ['an attack that is not there', 'g1f3', claims('attacks one', { a: 'white-g1', x: 'black-d8' })],
    ['a fork that is not there', 'e2e4 e7e5 f1c4 a7a6 d1h5', claims('attacks two', { a: 'white-d1', x: 'black-b8', y: 'black-h8' })],
    ['protecting nobody', 'b1a3', claims('guards', { a: 'white-b1', p: 'white-d1' })],
    ['blocking nothing', 'e2e4', claims('steps in between', { a: 'white-e2', e: 'black-d8', p: 'white-d1' })],
    ['an escape from nothing', 'g1f3', claims('gets away', { a: 'white-g1', e: 'black-d8' })],
    ['a line that is not there', 'e2e4 e7e5 f1c4', claims('only one in between', { a: 'white-f1', x: 'black-f7', y: 'black-d8' })],
    ['a way that did not open', 'g1f3', claims('opens the way', { a: 'white-g1', d: 'white-d1', x: 'black-d8' })],
    ['a bow from too near', 'e2e4 b7b5 f1b5 a7a6 b5a6', claims('kills from far', { a: 'white-f1', v: 'black-a7' })],
    ['an attack that would only lose', 'e2e4 e7e5 d1g4 d7d6 g4g5', claims('attacks one', { a: 'white-d1', x: 'black-e7' })],
    ['help for somebody in no danger', 'e2e4 e7e5 g1f3 b8c6 d2d3', claims('guards someone in danger', { a: 'white-d2', p: 'white-e2', e: 'black-b8' })],
    ['blocking nobody', 'e2e4', claims('blocks the road', { a: 'white-e2', x: 'black-e7' })],
    ['a grudge without a reason', 'g1f3 e7e5 f3e5', claims('why: x killed', { a: 'white-g1', x: 'black-e7', q: 'white-a2' })],
    ['help that was never given', 'e2e4 a7a6 d2d3', claims('why: owed', { a: 'white-d2', p: 'white-e2' })],
    ['a name without what they are', 'e2e4', words(/Pawn /, '')],
    ['an important move left untold', 'e2e4 d7d5 e4d5', (entry: Entry) => { entry.untold = true; }],
    ['a small move that was told all the same', 'e2e4 e7e5 h2h3 a7a6 a2a3 h7h6', (entry: Entry) => { if (entry.untold) delete entry.untold; else entry.rating = 10; }],
    ['two moves in a row without a word', 'e2e4 e7e5 h2h3 a7a6 a2a3 h7h6 b2b3', (entry: Entry) => { entry.untold = true; }],
    ['a hunt for nobody', 'e2e4 a7a6 b1c3', claims('hunts', { a: 'white-b1', k: 'black-d8', q: 'white-a2' })],
  ] as const)('catches %s', (_, moves, change) => {
    expect(lie(moves, change)).not.toBe('');
    expect(lie(moves, () => {})).toBe('');
  });
});

describe('the writing', () => {
  test('there is a full story about every commander', () => {
    expect(Object.keys(war.commanders).sort()).toEqual([...COMMANDERS.map((c) => c.id), FRIEND].sort());
    for (const [id, story] of Object.entries(war.commanders)) {
      expect(Object.keys(story.turns).sort()).toEqual([...TURNS].sort());
      expect(Object.keys(story.endings).sort()).toEqual([...ENDINGS].sort());
      // Nobody else's name or pronoun has slipped in.
      const text = JSON.stringify(story);
      for (const [other, { called }] of Object.entries(war.commanders)) if (other !== id) expect(text).not.toContain(called);
      if (id !== FRIEND) expect(enemy(id).name).toBe(story.called);
      // It could be anybody. "He" is only ever the other one.
      else for (const part of text.split('","')) if (!/the king/i.test(part)) for (const sentence of part.split(/(?<=[.?!"]) /)) if (/Rival/.test(sentence)) expect(sentence).not.toMatch(/\b(he|she|his|hers?|him)\b/i);
    }
  });
  test('the story is told about the king, and never says "you"', () => {
    const texts = (from: unknown): string[] => (typeof from === 'string' ? [from] : from && typeof from === 'object' ? Object.values(from).flatMap(texts) : []);
    const { yours, ...others } = PEOPLE;
    for (const text of [...texts(war), ...texts(moveTexts), ...texts(others), ...texts(yours), ...texts(THREADS)]) if (/[ .]/.test(text) && !/^(your|their|you|our) \w+$/.test(text)) expect(text.replace('said thank you', '')).not.toMatch(/\b(you|yours?|yourself)\b/i);
  });
  test('text rules', () => {
    expect(textProblems('The wheat was ready. Nobody had come to cut it.')).toEqual([]);
    expect(textProblems('One. Two. Three. Four. Five. Six. Seven.')).toHaveLength(1);
    expect(textProblems('He met his destiny.')).toHaveLength(1);
    expect(textProblems(Array(33).fill('word').join(' '))).toHaveLength(1);
  });
  test('a file with something missing or against the rules is refused', () => {
    expect(() => readWar({ ...raw, opening: [{ ...raw.opening[0], text: 'It was their destiny.' }] })).toThrow('banned');
    const { draw: _, ...endings } = raw.commanders.tobin.endings;
    expect(() => readWar({ ...raw, commanders: { ...raw.commanders, tobin: { ...raw.commanders.tobin, endings } } })).toThrow();
    const { kills: __, ...others } = moveTexts;
    expect(() => readMoves(others)).toThrow();
    expect(Object.keys(MOVES).length).toBeGreaterThan(30);
  });
});

test('the story never loads anything from the engines', () => {
  const folder = new URL('../src/story/', import.meta.url);
  for (const file of readdirSync(folder)) {
    const source = readFileSync(new URL(file, folder), 'utf8');
    for (const [, path] of source.matchAll(/from '([^']+)'/g)) {
      expect(path, file).not.toMatch(/players|stockfish|maia|onnx/);
    }
  }
});
