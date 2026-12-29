// Plays one full game against every commander by clicking the real board in
// Firefox, and checks the screen against a separate copy of the rules.
//   npm run play-all
import { firefox } from 'playwright';
import { parseSquare } from 'chessops/util';
import { createServer } from 'vite';
import { Game, type GameEnd } from '../src/chess/game.ts';
import type { Match } from '../src/match.ts';
import { COMMANDERS } from '../src/players/bots/commanders.ts';
import { nodeEngines } from './node-engines.ts';

declare global { interface Window { match: Match } }

const server = await (await createServer({ cacheDir: 'node_modules/.vite-checks', server: { port: 0 } })).listen();
const url = `${server.resolvedUrls!.local[0]}?instant`;
const engines = await nodeEngines();
const browser = await firefox.launch();
let failed = false;

await Promise.all(COMMANDERS.map(async (commander, i) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  // Half the games are played well and half badly, with both colours.
  const strong = i % 2 === 0;
  const you = i % 3 === 0 ? 'Black' : 'White';
  try {
    await page.goto(url);
    await page.getByText(commander.name, { exact: true }).first().click();
    await page.locator('.choices').getByText(you, { exact: true }).click();
    await page.getByRole('button', { name: `Play ${commander.name}` }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Begin the battle' }).click();

    const mirror = new Game();
    let end: GameEnd | undefined;
    while (true) {
      await page.waitForFunction(() => window.match.yourTurn || window.match.game.end || window.match.problem);
      const seen = await page.evaluate(() => ({
        history: window.match.game.history, fen: window.match.game.fen,
        end: window.match.game.end, problem: window.match.problem,
        people: [...window.match.game.pieces()],
      }));
      if (seen.problem) throw new Error(seen.problem);
      for (const uci of seen.history.slice(mirror.moves.length)) mirror.play(uci);
      if (mirror.fen !== seen.fen) throw new Error('the page and the rules disagree');
      if (JSON.stringify([...mirror.pieces()]) !== JSON.stringify(seen.people)) throw new Error('piece identities disagree');
      if (await page.locator('.piece').count() !== seen.people.length) throw new Error('wrong number of pieces on screen');
      if (await page.locator('.san').count() !== seen.history.length) throw new Error('the move list is incomplete');
      end = seen.end;
      if (end) break;

      let uci: string;
      if (strong) uci = await engines.stockfish.best(mirror.fen, 5_000);
      else {
        const chances = await engines.maia.predict(mirror.position(), 600, 600);
        uci = chances[Math.min(chances.length - 1, Math.floor(Math.random() ** 3 * 5))]!.uci;
      }
      const from = page.locator(`[data-square="${uci.slice(0, 2)}"]`);
      const to = page.locator(`[data-square="${uci.slice(2, 4)}"]`);
      if (mirror.moves.length % 4 < 2) {
        await from.click();
        await to.click();
      } else await from.dragTo(to); // every other move by dragging
      if (uci.length === 5) {
        const role = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[uci[4]!]!;
        await page.getByRole('button', { name: `Promote to ${role}` }).click();
      }
      const played = await page.evaluate((n) => window.match.game.history[n], mirror.moves.length);
      if (played !== uci) throw new Error(`clicked ${uci} but the page played ${played} (${parseSquare(uci.slice(0, 2))})`);
    }
    const result = await page.locator('.result').textContent();
    if (JSON.stringify(mirror.end) !== JSON.stringify(end)) throw new Error('the results disagree');
    // The story: shown beside the board, then readable from top to bottom.
    const told = await page.locator('.tale p').allTextContents();
    const spoken = await page.locator('.tale .move').count();
    if (spoken !== mirror.moves.length) throw new Error(`${mirror.moves.length} moves, but the story spoke about ${spoken}`);
    await page.getByRole('button', { name: 'Read the story' }).click();
    const read = await page.locator('.record').innerText();
    if (/undefined|NaN|\[object|[{}]/.test(read)) throw new Error('the story has a gap in it');
    if (told.some((text) => !read.includes(text))) throw new Error('the story on the board and the finished one differ');
    if (await page.locator('.record .ending p').count() !== 2) throw new Error('the story has no ending');
    if (problems.length) throw new Error(problems.join('; '));
    console.log(`PASS ${commander.name}: you as ${you}, ${Math.ceil(mirror.moves.length / 2)} moves. ${result}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL ${commander.name}: ${(error as Error).message} ${problems.join('; ')}`);
  } finally {
    await page.close();
  }
}));
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
