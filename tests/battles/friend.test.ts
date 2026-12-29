import { expect, test } from 'vitest';
import { Game } from '../../src/chess/game.ts';
import { FRIEND, Story } from '../../src/story/director.ts';
import { THE_VALLEY as war } from '../../src/story/war.ts';
import { complete, friendlyGames } from './check.ts';

test('everything that two people are told in 100 games of random moves is true, and the same for both', () => {
  const used = new Set<string>();
  friendlyGames(0, 100, used);
  // Whoever gives up is dead on both screens.
  const { endings } = war.commanders[FRIEND]!;
  expect([endings['they leave'], endings['you leave']].map((text) => /The king killed Rival|Rival killed the king/.exec(text)?.[0])).toEqual(['The king killed Rival', 'Rival killed the king']);
  // Black's queen has another name, so what is said about yours is looked for as White hears it.
  complete(FRIEND, used);
}, 90_000);

test.each(['Mia', 'Will', 'the', 'Mary Ann', "O'Neil", 'Élodie', 'Rival', 'Queen', 'Wat', 'Eleanor', 'Jean-Luc'])('a player can be called %s', (name) => {
  const moves = 'e2e4 d7d5 e4d5 d8d5 b1c3 d5e5 f1e2 c8g4 d2d4 g4e2 g1e2 e5a5'.split(' ');
  const tell = (enemy: string) => {
    const game = new Game();
    const story = new Story({ war, enemy: { id: FRIEND, name: enemy }, you: 'white', seed: 5, game, king: 'Sam' });
    story.open();
    for (const uci of moves) story.tell(game, game.play(uci));
    game.resign('black');
    story.finish(game);
    return story;
  };
  // Nothing but the name is different, and it is always there.
  const story = tell(name);
  expect(story.entries.find(({ kind }) => kind === 'ending')!.text).toBe(`King ${name} gave the order to retreat. Carrow's army turned, and ran from King Sam.`);
  const texts = story.entries.map(({ text }) => text);
  expect(texts.join(' ')).toContain(`King ${name}`);
  expect(texts.join(' ').replaceAll(`King ${name}`, '')).not.toMatch(/Rival|King (?!Sam)/);
  expect(story.battle.label('black-e8')).toBe(`King ${name}`);
  expect(story.battle.label('white-e1')).toBe('King Sam');
  for (const { text, setup = 0 } of story.entries) expect(setup === 0 || setup === text.length || /[.?!]"?\s*$/.test(text.slice(0, setup)) || /^\s/.test(text.slice(setup))).toBe(true);
  if (!['Wat', 'Eleanor'].includes(name)) expect(texts).toEqual(tell('Mia').entries.map(({ text }) => text.replaceAll('King Mia', `King ${name}`)));
});
