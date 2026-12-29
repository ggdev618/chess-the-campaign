// Checks the parts of the screens that a full game may not reach.
//   npm run check-screens [-- screenshot-folder]
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { firefox, webkit, type Browser, type Page } from 'playwright';
import sharp from 'sharp';
import { createServer, preview } from 'vite';
import type { Match } from '../src/match.ts';
import { startRelay } from './relay.ts';
import { wav } from './voice-server.ts';

declare global { interface Window { match: Match } }
const shots = process.argv[2];
// In its own process, because building switches Vite into production mode.
execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit' });
execFileSync('npx', ['vite', 'build', '--mode', 'site', '--logLevel', 'error'], { stdio: 'inherit' });
const server = await (await createServer({ cacheDir: 'node_modules/.vite-checks', server: { port: 0 } })).listen();
const built = await preview({ preview: { port: 0 } });
const dev = server.resolvedUrls!.local[0]!;
const production = built.resolvedUrls!.local[0]!;
// The website, as GitHub shows it: in a folder, with nothing behind it but files.
const site = (await preview({ mode: 'site', base: '/the-campaign/', appType: 'mpa', build: { outDir: 'dist-site' }, preview: { port: 0 } })).resolvedUrls!.local[0]!;
/** Two relays of our own, so that a check needs no internet. One is slow, so everything comes twice, and out of order. */
const relays = [await startRelay(), await startRelay(400)];
const [fox, safari] = await Promise.all([
  // The narrator is really played, but nobody wants to hear it from a check.
  firefox.launch({ firefoxUserPrefs: { 'media.volume_scale': '0.0' } }), webkit.launch(),
]);

const problems: string[] = [];
/** The pages of the check that is running, to be closed when it is over: a page that is left open goes on drawing. */
const pages = new AsyncLocalStorage<Page[]>();
/** Without the narrator, unless a check is about him: making a voice is a lot of work. */
const mute = (page: Page) => page.route((address) => address.pathname === '/voice', (route) => route.fulfill({ status: 404 }));
async function open(browser: Browser, url: string, voice = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  pages.getStore()?.push(page);
  page.on('pageerror', (error) => problems.push(error.message));
  if (!voice) await mute(page);
  await page.goto(url);
  return page;
}
/** Most checks go without scenes, because ten windows drawing at once would swamp the computer. */
async function start(page: Page, name = 'Tobin', scenes = false, clock = '') {
  // The panel is made again once the engines are there, and a click at that moment would be lost.
  await page.getByRole('button', { name: `Play ${name}` }).waitFor({ timeout: 60_000 });
  if (clock) await page.getByText(clock, { exact: true }).click();
  const told = !(await page.getByRole('radio', { name: 'Off', exact: true }).isChecked());
  if (told && !scenes) await page.getByText('Text only', { exact: true }).click();
  await page.getByRole('button', { name: `Play ${name}` }).click({ timeout: 60_000 });
  if (told && !scenes) await page.getByRole('button', { name: 'Begin the battle' }).click();
  if (told && scenes) await skipIntro(page);
}
async function skipIntro(page: Page) {
  await page.locator('.window canvas:not(.dark)').waitFor({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Skip intro' }).click();
  await ready(page);
}
/** The board is large again, and it's your move. */
const ready = (page: Page) => page.waitForFunction(() => document.querySelector('.square.yours') && !document.querySelector('.cinema'), null, { timeout: 60_000 });
const inCinema = (page: Page) => page.evaluate(() => !!document.querySelector('.cinema'));
const square = (page: Page, name: string) => page.locator(`[data-square="${name}"]`);
const turn = (page: Page) => page.waitForFunction(() => window.match.yourTurn || window.match.game.end);
/** Their reply waits for your scenes, and you wait for theirs, which can take most of a minute, so skip them as a player would. */
async function reply(page: Page, moves: number, scenes: boolean) {
  for (const until = Date.now() + 40_000; await page.locator('.san').count() < moves || (scenes && await inCinema(page)); await page.waitForTimeout(400)) {
    assert.ok(Date.now() < until, `still waiting for move ${moves}`);
    if (scenes && await inCinema(page)) await page.locator('.window').click();
  }
}
/** Skips whatever is being shown until this many moves are on the board, and it is large again. */
async function through(page: Page, many: number) {
  // All of it at the same moment, because a game begins with a scene. And the board takes a moment to slide back.
  const there = () => page.evaluate((n) => { const table = document.querySelector('.game:not(.cinema, .showing, .intro) .table'); return !!table && !table.getAnimations().length && document.querySelectorAll('.san').length === n; }, many);
  for (const until = Date.now() + 45_000; !await there() || !(await page.waitForTimeout(250), await there()); await page.waitForTimeout(250)) {
    assert.ok(Date.now() < until, `still waiting for move ${many}`);
    if (await page.locator('.cinema .window canvas:not(.dark)').count()) await page.locator('.window').click({ timeout: 2_000 }).catch(() => {});
  }
}
/** Skips whatever is still being shown after the last move. */
const over = async (page: Page) => through(page, await page.locator('.san').count());
/** Made-up positions have pieces that are nobody in the story, so it must be off. */
const storyOff = (page: Page) => page.getByText('Off', { exact: true }).click();
async function setPosition(page: Page, fen: string) {
  await page.evaluate(async (position) => {
    const path = '/src/chess/game.ts';
    const { Game } = await import(/* @vite-ignore */ path);
    Object.assign(window.match, { game: new Game(position) });
    window.match.onChange();
  }, fen);
}

/** Notes down every line that is played, and when it ends. The music is much longer than any line. */
const listen = (page: Page) => page.addInitScript(() => {
  const heard: { ended: boolean; stopped: boolean; seconds: number }[] = [];
  Object.assign(window, { heard });
  const { start: begin, stop } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function (...when) {
    if (this.buffer!.duration < 60) {
      const one = { ended: false, stopped: false, seconds: this.buffer!.duration };
      heard.push(one);
      this.addEventListener('ended', () => { one.ended = !one.stopped; });
      this.stop = (...at) => { one.stopped = true; return stop.apply(this, at); };
    }
    return begin.apply(this, when);
  };
});
interface Heard { ended: boolean; stopped: boolean; seconds: number }

/** Run some of them: ONLY=scene npm run check-screens */
const only = process.env.ONLY ?? '';
const checks: Record<string, () => Promise<void>> = {
  async 'promotion can be cancelled, then chosen'() {
    const page = await open(fox, `${dev}?instant`);
    await storyOff(page);
    await start(page);
    await setPosition(page, '7k/P7/8/8/8/8/6PP/6K1 w - - 0 1');
    await square(page, 'a7').click();
    await square(page, 'a8').click();
    if (shots) await page.screenshot({ path: `${shots}/promotion.png` });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.promotion').count(), 0);
    assert.equal(await page.evaluate(() => window.match.game.moves.length), 0);
    await square(page, 'a7').dragTo(square(page, 'a8'));
    await page.getByRole('button', { name: 'Promote to knight' }).click();
    assert.equal(await page.evaluate(() => window.match.game.moves[0]!.uci), 'a7a8n');
  },
  async 'castling and check show on the board'() {
    const page = await open(fox, `${dev}?instant`);
    await storyOff(page);
    await start(page);
    await setPosition(page, '4k3/8/8/8/8/8/PPPP2PP/RNBQK2R w KQ - 0 1');
    await square(page, 'e1').dragTo(square(page, 'g1'));
    assert.equal(await page.evaluate(() => window.match.game.moves[0]!.san), 'O-O');
    await setPosition(page, '4k3/8/8/8/8/8/4q3/4K3 w - - 0 1');
    assert.match((await square(page, 'e1').getAttribute('class'))!, /check/);
    if (shots) await page.screenshot({ path: `${shots}/check.png` });
  },
  async 'there is no clock unless you choose one'() {
    const page = await open(fox, `${dev}?instant`);
    await start(page);
    const toMove = () => page.locator('.strip.active strong').allTextContents();
    assert.equal(await page.locator('.clock').count(), 0);
    assert.deepEqual(await toMove(), ['The king']);
    assert.ok(!/clock/i.test(await page.locator('.game').innerText()));
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await turn(page);
    assert.equal(await page.evaluate(() => window.match.clock.remaining('white')), Infinity);
    if (shots) await page.screenshot({ path: `${shots}/no-clock.png` });
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Yes, resign' }).click();
    await page.waitForFunction(() => !document.querySelector('.strip.active'));
  },
  async 'what has been taken, and by how much you lead'() {
    const page = await open(fox, `${dev}?instant`);
    await storyOff(page);
    await start(page);
    const [theirs, yours] = [page.locator('.strip .taken').first(), page.locator('.strip .taken').last()];
    assert.equal(await yours.textContent(), '');
    await page.evaluate(() => { const replies = ['d7d5', 'd8d5', 'd5g2']; Object.assign(window.match, { opponent: { nextMove: async () => replies.shift() } }); });
    for (const [n, from, to, score] of [[2, 'e2', 'e4', ''], [4, 'e4', 'd5', ''], [6, 'a2', 'a3', '−1']] as const) {
      await square(page, from).click();
      await square(page, to).click();
      await page.waitForFunction((moves) => window.match.game.moves.length === moves, n);
      assert.equal(await yours.textContent(), score);
    }
    assert.equal(await yours.locator('img').count(), 1);
    assert.equal(await theirs.locator('img').count(), 2);
    await square(page, 'f1').click();
    await square(page, 'g2').click();
    assert.equal(await yours.textContent(), '+8');
    if (shots) await page.screenshot({ path: `${shots}/taken.png` });
  },
  async 'keyboard only'() {
    const page = await open(fox, `${dev}?instant`);
    await start(page);
    await square(page, 'e2').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => window.match.game.moves[0]!.san), 'e4');
  },
  async 'dropping a piece on a bad square puts it back'() {
    const page = await open(fox, `${dev}?instant`);
    await start(page);
    await square(page, 'e2').dragTo(square(page, 'e6'));
    assert.equal(await page.evaluate(() => window.match.game.moves.length), 0);
    assert.equal(await page.locator('.dragging').count(), 0);
    await square(page, 'e4').click();
    // The reply may be there already.
    assert.equal(await page.evaluate(() => window.match.game.moves[0]!.san), 'e4');
  },
  async 'level limits, clock choice, resigning and playing again'() {
    const page = await open(fox, dev);
    const lower = page.getByRole('button', { name: 'Lower level' });
    await lower.click();
    assert.equal(await page.locator('output').textContent(), '600');
    assert.equal(await lower.getAttribute('aria-disabled'), 'true');
    await lower.click({ force: true });
    assert.equal(await page.locator('output').textContent(), '600');
    await page.getByText('5+3', { exact: true }).click();
    await start(page);
    assert.deepEqual(await page.locator('.clock').allTextContents(), ['5:00', '5:00']);
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Keep playing' }).click();
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Yes, resign' }).click();
    assert.equal(await page.locator('.result').textContent(), 'The king resigned. King Tobin wins.');
    if (shots) await page.screenshot({ path: `${shots}/ended.png` });
    await page.getByRole('button', { name: 'Play again' }).click();
    assert.equal(await page.locator('.san').count(), 0);
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Yes, resign' }).click();
    await page.getByRole('button', { name: 'Choose a commander' }).click();
    assert.equal(await page.locator('output').textContent(), '600');
  },
  async 'who a piece is, reading the story, and turning the story off'() {
    const page = await open(fox, `${dev}?instant`);
    const king = page.getByLabel('Your name');
    await king.fill('Tobin');
    await page.getByText('Text only', { exact: true }).click();
    await page.getByRole('button', { name: 'Play Tobin' }).click({ timeout: 60_000 });
    await page.getByText('Choose another name for yourself').waitFor();
    // Only the name itself is kept, and it is still there the next time.
    await king.fill('King Arthur <3');
    assert.equal(await king.inputValue(), 'Arthur ');
    await page.getByRole('button', { name: 'Play Tobin' }).click({ timeout: 60_000 });
    assert.match(await page.locator('.record').innerText(), /This is King Arthur of Arden, and this is his palace\.[^]*The crown belonged to his father, who was the closest friend of/);
    if (shots) await page.screenshot({ path: `${shots}/opening.png`, fullPage: true });
    await page.getByRole('button', { name: 'Begin the battle' }).click();
    await square(page, 'g1').hover();
    const about = page.locator('.about');
    assert.match(await about.innerText(), /^Knight \w+\s+One of the king's/);
    assert.match(await about.innerText(), /Hasn't moved yet/);
    // Everybody's name is above them, with what they are, and none is wider than its square by more than a little.
    const names = await page.locator('.piece .who').allTextContents();
    assert.equal(names.length, 32);
    assert.ok(names.includes('King Arthur') && names.includes('King Tobin') && names.includes('Queen Eleanor'));
    for (const name of names) assert.match(name, /^(Pawn|Knight|Bishop|Castle|Queen|King) \w+$/);
    const wide = await page.evaluate(() => Math.max(...[...document.querySelectorAll<HTMLElement>('.piece .who')].map((one) => one.scrollWidth / one.parentElement!.clientWidth)));
    assert.ok(wide <= 1.17, `a name is ${wide.toFixed(2)} squares wide`);
    // The card is beside the piece, and never outside the board.
    for (const name of ['a1', 'h1', 'a8', 'h8', 'e1']) {
      await square(page, name).hover();
      const [card, piece, all] = await Promise.all([about.boundingBox(), square(page, name).boundingBox(), page.locator('.board').boundingBox()]);
      assert.ok(card!.x >= all!.x && card!.x + card!.width <= all!.x + all!.width && card!.y >= all!.y - 1 && card!.y + card!.height <= all!.y + all!.height + 1, `the card is cut off at ${name}`);
      assert.ok(card!.x >= piece!.x + piece!.width || card!.x + card!.width <= piece!.x, `the card covers ${name}`);
    }
    await square(page, 'e4').hover();
    assert.ok(await about.isHidden());
    if (shots) await page.screenshot({ path: `${shots}/begun.png` });
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Yes, resign' }).click();
    await page.getByRole('button', { name: 'Read the story' }).click();
    assert.match(await page.locator('.record').innerText(), /The king lost against King Tobin/);
    await page.getByRole('button', { name: 'Back to the board' }).first().click();
    await page.getByRole('button', { name: 'Choose a commander' }).click();
    await page.getByText('Off', { exact: true }).click();
    await start(page);
    assert.equal(await page.locator('.tale').count(), 0);
  },
  async 'a scene fills the screen, and nobody can move until it is over'() {
    const page = await open(fox, `${dev}?instant`);
    await start(page, 'Tobin', true, '10+5');
    const wide = async (what: string) => (await page.locator(what).boundingBox())!.width;
    // It takes a moment to grow.
    await page.waitForTimeout(700);
    const [board, window_] = [await wide('.board'), await wide('.window')];
    assert.ok(board > 640 && window_ < board, `the board is ${board} wide and the window ${window_}`);
    await page.evaluate(() => { const replies = ['e7e5', 'b8c6']; Object.assign(window.match, { opponent: { nextMove: async () => replies.shift() } }); });
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await page.waitForFunction(() => document.querySelector('.cinema'));
    await page.waitForTimeout(800);
    assert.equal(await wide('.window'), 1280);
    assert.ok(await wide('.board') < board / 2);
    assert.ok(await page.evaluate(() => window.match.clock.remaining('black')) > 599_800);
    await page.locator('.window canvas:not(.dark)').waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => (document.querySelector('.caption')?.textContent ?? '').length > 10);
    if (shots) await page.screenshot({ path: `${shots}/scene.png` });
    // Their scene has only just begun. Neither the mouse nor the keyboard reaches the board.
    for (const until = Date.now() + 30_000; await page.evaluate(() => window.match.game.moves.length) < 2; await page.waitForTimeout(300)) {
      assert.ok(Date.now() < until);
      await page.keyboard.press('Space');
    }
    assert.ok(await inCinema(page));
    await page.evaluate(() => { const look = () => { if (window.match.yourTurn) return; Object.assign(window, { before: performance.now() }); setTimeout(look, 10); }; look(); });
    await page.evaluate(() => window.match.play('d2d4'));
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-square="d2"]')!.focus());
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.square), undefined);
    assert.equal(await page.evaluate(() => window.match.game.moves.length), 2);
    for (const until = Date.now() + 30_000; await inCinema(page); await page.waitForTimeout(400)) {
      assert.ok(Date.now() < until);
      await page.keyboard.press('Space');
    }
    // The scenes took far longer than this, and none of it came off the clock. It began to run after the last moment at which it wasn't your turn yet.
    const { left, since } = await page.evaluate(() => ({ left: window.match.clock.remaining('white'), since: performance.now() - (window as unknown as { before: number }).before }));
    assert.ok(await page.evaluate(() => window.match.yourTurn));
    assert.ok(600_000 - left < since + 50, `${left} left, ${since} after the last moment before the turn`);
    await page.waitForTimeout(700);
    assert.equal(Math.round(await wide('.board')), Math.round(board));
    if (shots) await page.screenshot({ path: `${shots}/your-turn.png` });
    await square(page, 'd2').click();
    await square(page, 'd4').click();
    // A small move may be answered at once.
    assert.ok(await page.evaluate(() => window.match.game.moves.length) >= 3);
  },
  async 'choosing a square never hides the piece on it'() {
    const page = await open(fox, `${dev}?instant`);
    await start(page);
    // A black piece that can't be moved, and a white one that can. How much of the square is black or white, before and after.
    for (const [name, isPiece] of [['b8', (x: number) => x < 25], ['b1', (x: number) => x > 235]] as const) {
      const share = async () => {
        const { data } = await sharp(await square(page, name).screenshot()).greyscale().raw().toBuffer({ resolveWithObject: true });
        return data.filter(isPiece).length / data.length;
      };
      const before = await share();
      await square(page, name).click();
      const after = await share();
      assert.ok(before > 0.08 && after > before * 0.8, `${name}: ${before.toFixed(3)} before, ${after.toFixed(3)} after`);
    }
  },
  async 'the narrator says every caption, and stops when told to'() {
    const page = await open(fox, 'about:blank', true);
    await listen(page);
    const heard = () => page.evaluate(() => (window as unknown as { heard: Heard[] }).heard);
    const playing = async (many: number) => { await page.waitForFunction((n) => (window as unknown as { heard: Heard[] }).heard.length >= n, many, { timeout: 30_000 }); };
    await page.goto(`${dev}?instant`);
    // Nobody is asked who should read.
    await page.getByRole('button', { name: 'Play Tobin' }).waitFor({ timeout: 60_000 });
    assert.equal(await page.getByText(/narrator|voice/i).count(), 0);
    await page.getByRole('button', { name: 'Play Tobin' }).click();
    // The opening is read from beginning to end if nobody skips it.
    await playing(2);
    const [first] = await heard();
    assert.ok(first!.ended && first!.seconds > 3, JSON.stringify(first));
    if (shots) await page.screenshot({ path: `${shots}/opening-scene.png` });
    await skipIntro(page);
    const before = (await heard()).length;
    // Nothing is still being said.
    assert.ok((await heard()).every(({ ended, stopped }) => ended || stopped), JSON.stringify(await heard()));
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await playing(before + 2);
    assert.ok((await heard()).at(-2)!.ended);
    if (shots) await page.screenshot({ path: `${shots}/narrated.png` });
    await page.locator('.window').click();
    await page.waitForFunction((n) => (window as unknown as { heard: Heard[] }).heard[n - 1]!.stopped, before + 2);
    await page.getByRole('button', { name: 'Voice on' }).click();
    const silent = (await heard()).length;
    await reply(page, 2, true);
    await page.waitForTimeout(1_500);
    assert.equal((await heard()).length, silent);
    await page.getByRole('button', { name: 'Voice off' }).click();
  },
  async 'every line of the story is shown and read aloud'() {
    const page = await open(fox, 'about:blank');
    // A quarter of a second of silence for each line, and one that fails the first time.
    const silence = wav(new Float32Array(6000), 24_000);
    let asked = 0;
    await page.route('**/voice?*', (route) => (asked++ === 3 ? route.fulfill({ status: 500 }) : route.fulfill({ body: silence, contentType: 'audio/wav' })));
    await listen(page);
    await page.addInitScript(() => {
      const shown: string[] = [];
      Object.assign(window, { shown });
      new MutationObserver(() => {
        const caption = document.querySelector('.caption')?.textContent;
        if (caption && shown.at(-1) !== caption) shown.push(caption);
      }).observe(document, { subtree: true, childList: true });
    });
    await page.goto(`${dev}?instant`);
    await start(page, 'Tobin', true);
    const count = () => page.evaluate(() => { const all = window as unknown as { heard: Heard[]; shown: string[] }; return [all.heard.length, all.shown.length] as const; });
    const [heard, shown] = await count();
    await page.evaluate(() => {
      const replies = ['d7d5', 'd8d5'];
      Object.assign(window.match, { opponent: { nextMove: async () => replies.shift() } });
    });
    for (const [n, from, to] of [[0, 'e2', 'e4'], [2, 'e4', 'd5']] as const) {
      await page.waitForFunction((moves) => window.match.game.moves.length === moves && window.match.yourTurn && !document.querySelector('.cinema'), n, { timeout: 90_000 });
      await square(page, from).click();
      await square(page, to).click();
    }
    await page.waitForFunction(() => window.match.game.moves.length === 4 && window.match.yourTurn, null, { timeout: 120_000 });
    const captions = await page.evaluate(() => (window as unknown as { shown: string[] }).shown);
    const told = await page.locator('.tale p:not(.opening)').allTextContents();
    assert.ok(told.length > 3);
    const said = captions.join(' ');
    for (const line of told) assert.ok(said.includes(line), `not shown: ${line}`);
    const [after, all] = await count();
    assert.equal(after - heard, all - shown);
  },
  async 'the game goes on without scenes if they fail'() {
    const page = await open(fox, 'about:blank');
    await page.route('**/scans/*', (route) => route.abort());
    await page.goto(`${dev}?instant`);
    await page.getByRole('button', { name: 'Play Tobin' }).click({ timeout: 60_000 });
    await page.getByText("The scenes couldn't be shown").waitFor({ timeout: 45_000 });
    await ready(page);
    assert.match(await page.locator('.tale').innerText(), /this is his palace/);
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await page.waitForFunction(() => window.match.game.moves.length === 2);
  },
  async 'two friends play through a link, drop out, come back and play again'() {
    // The built game, because that is what a friend will get. Two browsers that share nothing.
    const [one, two, three] = await Promise.all([fox, safari, fox].map(async (browser) => (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()));
    const [host, guest, late] = [one!, two!, three!];
    pages.getStore()?.push(host, guest, late);
    for (const page of [host, guest, late]) page.on('pageerror', (error) => problems.push(error.message));
    // The narrator has checks of its own.
    await Promise.all([host, guest].map(mute));
    // A connection that can be broken, and that can lose what is said just before.
    const wire = { deaf: false, cut: () => {} };
    await host.routeWebSocket(/\/room$/, (page) => {
      const room = page.connectToServer();
      page.onMessage((message) => { if (!wire.deaf) room.send(message); });
      wire.cut = () => { wire.deaf = false; void page.close(); void room.close(); };
    });
    await host.goto(production);
    await host.getByText('A friend', { exact: true }).click();
    await host.getByLabel('Your name').fill('Arthur');
    await host.getByText('5+3', { exact: true }).click();
    if (shots) await host.screenshot({ path: `${shots}/friend.png` });
    await host.getByRole('button', { name: 'Get a link' }).click();
    const link = await host.locator('#link').inputValue();
    assert.match(link, /\?room=[a-z0-9]{8}$/);
    if (shots) await host.screenshot({ path: `${shots}/link.png` });
    await guest.goto(link);
    await guest.getByText('King Arthur wants to play you').waitFor();
    assert.match(await guest.locator('.invite').innerText(), /You play Black\. The clock is 5\+3\./);
    await guest.getByLabel('Your name').fill('Arthur');
    await guest.getByRole('button', { name: 'Join the game' }).click();
    await guest.getByText('Your friend has that name already').waitFor();
    if (shots) await guest.screenshot({ path: `${shots}/join.png` });
    await guest.getByLabel('Your name').fill('Mira');
    await guest.getByRole('button', { name: 'Join the game' }).click();
    const moved = through;
    const play = async (page: Page, from: string, to: string, many: number) => {
      await square(page, `${from}`).and(page.locator('.yours')).click();
      await square(page, to).click();
      await Promise.all([moved(host, many), moved(guest, many)]);
    };
    await Promise.all([moved(host, 0), moved(guest, 0)]);
    assert.match((await host.locator('.strip').allTextContents()).join(), /King Mira/);
    // Black sits at the other side.
    assert.ok((await square(guest, 'a8').boundingBox())!.y > (await square(guest, 'a1').boundingBox())!.y);
    await play(host, 'f2', 'f3', 1);
    await play(guest, 'e7', 'e5', 2);
    if (shots) await guest.screenshot({ path: `${shots}/two-players.png` });
    // Nobody else gets in.
    await late.goto(link);
    await late.getByText('Two people are playing already').waitFor();
    // One reloads the page, and the other sees them go and come back.
    await guest.goto('about:blank');
    await host.getByText('They may come back').waitFor();
    await guest.goto(link);
    await Promise.all([moved(guest, 2), host.getByText('They may come back').waitFor({ state: 'hidden' })]);
    // The host's move is lost on the way, and then the connection breaks. It comes back by itself, and so does the move.
    wire.deaf = true;
    await square(host, 'g2').click();
    await square(host, 'g4').click();
    await moved(host, 3);
    await guest.waitForTimeout(500);
    assert.equal(await guest.locator('.san').count(), 2);
    wire.cut();
    await moved(guest, 3);
    await host.getByText('The connection is lost').waitFor({ state: 'hidden' });
    await play(guest, 'd8', 'h4', 4);
    assert.equal(await host.locator('.result').textContent(), 'Checkmate. King Mira wins.');
    assert.equal(await guest.locator('.result').textContent(), 'Checkmate. The king beat King Arthur.');
    await guest.getByRole('button', { name: 'Play again' }).click();
    await host.getByText('King Mira wants to play again').waitFor();
    if (shots) await host.screenshot({ path: `${shots}/again.png` });
    await host.getByRole('button', { name: 'Play again' }).click();
    await Promise.all([moved(host, 0), moved(guest, 0)]);
    await play(guest, 'e2', 'e4', 1);
    await host.getByRole('button', { name: 'Resign' }).click();
    await host.getByRole('button', { name: 'Yes, resign' }).click();
    await guest.locator('.result', { hasText: 'King Arthur resigned. The king wins.' }).waitFor();
    // The ending is longer than a click is willing to wait.
    await Promise.all([host, guest].map(over));
    await guest.getByRole('button', { name: 'Leave' }).click();
    await host.getByText('King Mira has left.').waitFor();
    assert.ok(!guest.url().includes('room='));
    // Without the page that belongs to it, nobody reaches the room.
    const { WebSocket } = await import('ws');
    const refused = await new Promise((done) => { new WebSocket(production.replace('http', 'ws') + 'room', { origin: 'https://example.com' }).on('error', ({ message }) => done(message)).on('open', () => done('let in')); });
    assert.match(String(refused), /403/);
  },
  async 'the website: two friends play through relays, one relay breaks, and either can reload'() {
    const [host, guest, late] = await Promise.all([1, 2, 3].map(async () => {
      const context = await fox.newContext({ viewport: { width: 1280, height: 800 } });
      // On a computer with one processor core there is no narrator. That has a check of its own.
      await context.addInitScript((urls) => { Object.assign(window, { relays: urls }); Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 }); }, relays.map(({ url }) => url));
      // Notes down every time the picture grows or the board does.
      await context.addInitScript(() => {
        const turns: { large: string; at: number }[] = [];
        Object.assign(window, { turns });
        new MutationObserver(() => {
          const game = document.querySelector('.game');
          const large = !game || game.matches('.intro') && !document.querySelector('.curtain.up') ? undefined : game.matches('.cinema') ? 'picture' : 'board';
          if (large && turns.at(-1)?.large !== large) turns.push({ large, at: Date.now() });
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      });
      const page = await context.newPage();
      pages.getStore()?.push(page);
      page.on('pageerror', (error) => problems.push(error.message));
      return page;
    })) as [Page, Page, Page];
    await host.goto(site);
    await host.getByText('A friend', { exact: true }).click();
    await host.getByLabel('Your name').fill('Arthur');
    await host.getByText('5+3', { exact: true }).click();
    await host.getByRole('button', { name: 'Get a link' }).click();
    const link = await host.locator('#link').inputValue();
    assert.ok(link.startsWith(`${site}?room=`), link);
    await guest.goto(link);
    await guest.getByLabel('Your name').fill('Mira');
    await guest.getByRole('button', { name: 'Join the game' }).click();
    const moved = through;
    const play = async (page: Page, from: string, to: string, many: number) => {
      await square(page, from).and(page.locator('.yours')).click();
      await square(page, to).click();
      await Promise.all([moved(host, many), moved(guest, many)]);
    };
    await Promise.all([through(host, 0), through(guest, 0)]);
    // Each of them is told about the other, by the name that was typed in, and both see the same moves.
    assert.deepEqual(await Promise.all([host, guest].map((page) => page.locator('.strip strong').allTextContents())), [['King Mira', 'King Arthur'], ['King Arthur', 'King Mira']]);
    await square(host, 'f2').and(host.locator('.yours')).click();
    await square(host, 'f3').click();
    // The host skips the scene and the guest watches it. The board comes back for both at once, and not before the guest has seen it.
    await through(host, 1);
    await through(guest, 1);
    const turns = await Promise.all([host, guest].map((page) => page.evaluate(() => (window as unknown as { turns: { large: string; at: number }[] }).turns)));
    assert.deepEqual(turns.map((all) => all.map(({ large }) => large).join()), Array(2).fill('picture,board,picture,board'));
    const apart = turns[0]!.map(({ at }, i) => Math.abs(at - turns[1]![i]!.at));
    console.log(`     picture and board change places ${apart.join(', ')} ms apart, and the scene took ${turns[1]![3]!.at - turns[1]![2]!.at} ms`);
    assert.ok(apart.every((ms) => ms < 500), apart.join());
    assert.ok(turns[0]![3]!.at - turns[0]![2]!.at > 6_000);
    const tales = await Promise.all([host, guest].map((page) => page.locator('.tale').textContent()));
    assert.match(tales[0]!, /This is King Arthur.*Carrow is ruled by King Mira/s);
    assert.match(tales[1]!, /This is King Mira.*Carrow is ruled by King Arthur/s);
    const pawns = await Promise.all([host, guest].map(async (page) => /Pawn \w+/.exec((await page.locator('.tale .move').textContent())!)?.[0]));
    assert.ok(pawns[0] && pawns[0] === pawns[1], pawns.join());
    // Nobody in between can read any of it.
    assert.ok(relays[0]!.seen.length > 5, `only ${relays[0]!.seen.length} letters`);
    assert.ok(!relays[0]!.seen.some((body) => /Arthur|Mira|e2e4|f2f3|moves/.test(body)));
    relays[0]!.stop();
    await play(guest, 'e7', 'e5', 2);
    await late.goto(link);
    await late.getByText('Two people are playing already').waitFor();
    await guest.reload();
    await moved(guest, 2);
    // The referee is in this one, so everything has to come back with it.
    await host.reload();
    await moved(host, 2);
    await play(host, 'g2', 'g4', 3);
    const clock = await guest.locator('.clock').allTextContents();
    assert.ok(clock.every((time) => /^(5:0\d|4:[2-5]\d)$/.test(time)), clock.join(' '));
    await play(guest, 'd8', 'h4', 4);
    await host.locator('.result', { hasText: 'Checkmate. King Mira wins.' }).waitFor();
    await Promise.all([host, guest].map((page) => page.getByRole('button', { name: 'Play again' }).click()));
    await play(guest, 'e2', 'e4', 1);
    await host.getByRole('button', { name: 'Resign' }).click();
    await host.getByRole('button', { name: 'Yes, resign' }).click();
    await guest.locator('.result', { hasText: 'King Arthur resigned. The king wins.' }).waitFor();
    // The ending is longer than a click is willing to wait.
    await Promise.all([host, guest].map(over));
    await host.getByRole('button', { name: 'Leave' }).click();
    await guest.getByText('King Arthur has left.').waitFor();
  },
  async 'the website: a commander, the scenes, and a narrator inside the browser'() {
    const page = await open(fox, 'about:blank');
    await listen(page);
    await page.goto(site);
    // The page has closed itself off, so that the voice may use more than one processor core.
    await page.waitForFunction(() => crossOriginIsolated, null, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Play Tobin' }).click({ timeout: 60_000 });
    await page.locator('.caption', { hasText: 'this is his palace' }).waitFor({ timeout: 60_000 });
    await page.waitForFunction(() => (window as unknown as { heard: Heard[] }).heard.some(({ ended, seconds }) => ended && seconds > 3), null, { timeout: 30_000 });
    await skipIntro(page);
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await reply(page, 2, true);
    if (shots) await page.screenshot({ path: `${shots}/site.png` });
  },
  async 'commanders pause before replying, Osmund longer than Tobin'() {
    const pause = async (name: string) => {
      const page = await open(fox, dev);
      await page.getByText(name, { exact: true }).first().click();
      await start(page, name);
      const times: number[] = [];
      for (const [from, to] of [['e2', 'e4'], ['a2', 'a3'], ['h2', 'h3'], ['b1', 'c3'], ['g1', 'f3']] as const) {
        const began = Date.now();
        await square(page, from).click();
        await square(page, to).click({ timeout: 2_000 });
        if (times.length === 0) assert.equal(await page.locator('.status').first().textContent(), 'Thinking…');
        await turn(page);
        times.push(Date.now() - began);
      }
      return times.reduce((a, b) => a + b, 0);
    };
    const [tobin, osmund] = await Promise.all([pause('Tobin'), pause('Osmund')]);
    console.log(`     five replies: Tobin ${tobin} ms, Osmund ${osmund} ms`);
    assert.ok(osmund > tobin * 1.5);
  },
  async 'missing engine files are explained, and can be retried'() {
    const page = await open(fox, 'about:blank');
    await page.route('**/*.onnx', (route) => route.fulfill({ status: 404 }));
    await page.goto(dev);
    await page.locator('.problem').waitFor();
    if (shots) await page.screenshot({ path: `${shots}/missing.png` });
    await page.unroute('**/*.onnx');
    await page.getByRole('button', { name: 'Try again' }).click();
    await start(page);
  },
  ...Object.fromEntries(([['Firefox', fox], ['Safari engine', safari]] as const).map(([name, browser]) =>
    [`production build in ${name}`, async () => {
      const page = await open(browser, production);
      await start(page, 'Tobin', name === 'Firefox');
      await square(page, 'e2').click();
      await square(page, 'e4').click();
      await reply(page, 2, name === 'Firefox');
      await square(page, 'a2').dragTo(square(page, 'a3'));
      await reply(page, 4, name === 'Firefox');
    }])),
};

let failed = 0;
const run = async ([name, check]: [string, () => Promise<void>]) => {
  const own: Page[] = [];
  try {
    await pages.run(own, check);
    console.log('PASS', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, (error as Error).message.slice(0, 600));
    // What there was to see at that moment.
    if (shots) await Promise.all(own.map((page, i) => page.screenshot({ path: `${shots}/fail-${failed}-${i}.png`, timeout: 5_000 }).catch(() => {})));
  }
  await Promise.all(own.map((page) => page.close().catch(() => {})));
};
const wanted = Object.entries(checks).filter(([name]) => name.includes(only));
/** How much of the computer a check needs. More at once would only wait for each other, and then nothing on the screen comes when it should. */
const ROOM = 6;
const needs = (name: string): number => (/^commanders pause|inside the browser/.test(name) ? ROOM : /friends/.test(name) ? 4 : /scene fills|narrator says|every line|Firefox/.test(name) ? 2 : 1);
// The large ones last: some of them measure time, or need nearly everything.
const waiting = [...wanted].sort(([a], [b]) => needs(a) - needs(b));
let free = ROOM;
await new Promise<void>((done) => {
  let running = 0;
  const next = () => {
    if (!waiting.length && !running) return done();
    while (waiting.length && needs(waiting[0]![0]) <= free) {
      const one = waiting.shift()!;
      free -= needs(one[0]);
      running++;
      void run(one).finally(() => { free += needs(one[0]); running--; next(); });
    }
  };
  next();
});
if (problems.length) {
  failed++;
  console.log('FAIL page errors:', problems.join('; '));
}
await Promise.all([fox.close(), safari.close()]);
await server.close();
process.exit(failed ? 1 : 0);
