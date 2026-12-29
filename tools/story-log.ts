// Prints the story of recorded games, to read lines in context after editing them.
//   npm run story-log [-- ruark]
import { readFileSync } from 'node:fs';
import { Game } from '../src/chess/game.ts';
import { COMMANDERS } from '../src/players/bots/commanders.ts';
import { Story } from '../src/story/director.ts';
import { makeRecord, recordText } from '../src/story/record.ts';
import { THE_VALLEY } from '../src/story/war.ts';

interface Recorded { commander: string; you: 'white' | 'black'; seed: number; moves: string }
const games = JSON.parse(readFileSync(new URL('../tests/fixtures/games.json', import.meta.url), 'utf8')) as Recorded[];
const only = process.argv[2];

for (const { commander, you, seed, moves } of games.filter((g) => !only || g.commander === only)) {
  const game = new Game();
  const enemy = COMMANDERS.find((c) => c.id === commander)!;
  const story = new Story({ war: THE_VALLEY, enemy, you, seed, game });
  story.open();
  for (const uci of moves.split(' ')) story.tell(game, game.play(uci));
  const told = game.moves.filter(({ ply }) => story.entries.some((entry) => entry.ply === ply && !entry.untold)).length;
  console.log(`${told} of ${game.moves.length} moves were worth telling\n`);
  console.log(`${recordText(makeRecord(story, game.moves.map((move) => move.san)))}\n\n${'='.repeat(70)}\n`);
}
