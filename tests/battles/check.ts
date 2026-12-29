// What has to be true of any story, and a hundred games of random moves against one commander to try it on.
// Each commander has a file of their own, so that they can be checked at the same time.
import { expect, test } from 'vitest';
import { Game } from '../../src/chess/game.ts';
import { shoot } from '../../src/stage/shots.ts';
import { COMMANDERS } from '../../src/players/bots/commanders.ts';
import { seeded } from '../../src/random.ts';
import { FRIEND, Story, type Beat } from '../../src/story/director.ts';
import { THE_VALLEY as war } from '../../src/story/war.ts';
import { falsePictures } from '../onlooker.ts';
import { falseClaims } from '../witness.ts';

/** Every scene a game asks for can be filmed: whoever it is about is in it, and nothing is nowhere. */
function unfilmable(beats: Beat[]): string[] {
  const view = { from: [0, 2, 12] as [number, number, number], at: [0, 2, 0] as [number, number, number], fov: 40 };
  return beats.flatMap((beat) => beat.entries).flatMap(({ scene, text }, i) => {
    if (!scene) return [];
    const shot = shoot(scene, seeded(i), [view, view], (i % 4) * 3);
    const starts = shot.cuts.map(([since]) => since);
    const numbers = JSON.stringify(shot, (_, value) => (typeof value === 'number' && !Number.isFinite(value) ? 'nowhere' : value));
    const fine = !numbers.includes('nowhere') && shot.parts.some(({ person }) => person.id === scene.actor.id)
      && starts[0] === 0 && starts.every((since, n) => since < (starts[n + 1] ?? shot.length));
    return fine ? [] : [`${scene.action}: ${text}`];
  });
}

/** A game of random moves, and whoever hears of it. */
function play(seed: number, stories: (game: Game) => Story[]): { game: Game; told: { story: Story; beats: Beat[] }[] } {
  const random = seeded(seed);
  const game = new Game();
  const told = stories(game).map((story) => ({ story, beats: [story.open()] }));
  while (!game.end && game.moves.length < 200) {
    const legal = game.legalMoves();
    // Nobody castles by chance very often.
    const castling = legal.find(({ uci }) => /^e[18][cg]/.test(uci) && game.pieces().get(uci[1] === '1' ? 4 : 60)?.endsWith(`e${uci[1]}`));
    const move = game.play((castling ?? legal[Math.floor(random() * legal.length)]!).uci);
    for (const { story, beats } of told) beats.push(story.tell(game, move));
  }
  if (!game.end) {
    if (random() < 0.5) game.resign(game.turn); else game.flag(game.turn);
    for (const { story, beats } of told) beats.push(story.finish(game));
  }
  return { game, told };
}
/** Everything written about one of them has been told, or it never will be. */
function complete(id: string, used: Set<string>): void {
  const { called, asides, turns, endings } = war.commanders[id]!;
  const titled = (text: string) => text.replace(new RegExp(`\\b${called}\\b`, 'g'), `King ${called}`).replace(/\bEleanor\b/g, 'Queen Eleanor');
  for (const text of [...asides.map((one) => one.text), ...Object.values(turns), ...Object.values(endings)]) if (!text.includes('{')) expect(used).toContain(titled(text));
}

/** Everything that has to hold in any game at all. */
export function check({ game, story, beats }: { game: Game; story: Story; beats: Beat[] }): void {
  expect(falseClaims(game, story)).toEqual([]);
  expect(falsePictures(game, story, beats)).toEqual([]);
  expect(beats.slice(1, game.moves.length + 1).every((b) => b.entries.some((e) => e.kind === 'move'))).toBe(true);
  expect(unfilmable(beats)).toEqual([]);
  const broken = /undefined|NaN|\[object|[{}]|  |(?<!with )[Yy]ou was\b|\b(\w+) \1\b(?<!had had|round and round|again and again)/;
  expect(story.entries.map((e) => e.text).filter((text) => broken.test(text))).toEqual([]);
  // Nothing personal is said twice.
  const personal = story.entries.filter((e) => ['turn', 'aside', 'ending', 'after'].includes(e.kind) || e.claims?.some(({ kind }) => kind.startsWith('bond'))).map((e) => e.text);
  expect(personal.filter((text, i) => personal.indexOf(text) !== i)).toEqual([]);
}

const GAMES = 100;
const spoken = (story: Story) => story.entries.filter(({ untold }) => !untold);
export function randomGames(id: string): void {
  const nth = COMMANDERS.findIndex((c) => c.id === id);
  test(`everything said in ${GAMES} games of random moves against ${id} is true`, () => {
    const used = new Set<string>();
    for (let i = 0; i < GAMES; i++) {
      const seed = i * COMMANDERS.length + nth;
      const { game, told: [one] } = play(seed, (on) => [new Story({ war, enemy: COMMANDERS[nth]!, you: i % 4 < 2 ? 'white' : 'black', seed, game: on, king: i % 3 ? 'Wren' : '' })]);
      check({ game, ...one! });
      for (const { text } of spoken(one!.story)) used.add(text);
    }
    complete(id, used);
  }, 60_000);
}

/** Two people play. Each of them is told the story on their own computer, which knows nothing of the other one but the name. */
export function friendlyGames(from: number, many: number, used: Set<string>): void {
  for (let seed = from; seed < from + many; seed++) {
    // The truth is checked with the name that is in the texts, for each of them in turn.
    const names = seed % 2 ? { white: 'Rival', black: 'Wren' } : { white: 'Wren', black: 'Rival' };
    const { game, told } = play(seed, (on) => (['white', 'black'] as const).map((you) => new Story({ war, enemy: { id: FRIEND, name: names[you === 'white' ? 'black' : 'white'] }, you, seed, game: on, king: names[you] })));
    const [white, black] = told as [typeof told[0], typeof told[0]];
    const whole = told.find(({ story }) => story.enemy.name === 'Rival')!;
    check({ game, ...whole });
    for (const { text } of spoken(whole.story)) used.add(text);
    // Everybody is called the same on both screens, and nobody has the name of a player.
    const called = ({ story }: { story: Story }) => [...story.cast.named].map(([id, { name }]) => `${id} ${name}`).sort();
    expect(called(white)).toEqual(called(black));
    expect(called(white).join()).not.toMatch(/Wren|Rival/);
    // Whenever one of them sees a scene, so does the other.
    const seen = ({ story }: { story: Story }) => game.moves.map(({ ply }) => story.entries.some((entry) => entry.ply === ply && !entry.untold));
    expect(seen(white)).toEqual(seen(black));
  }
}
export { complete };
