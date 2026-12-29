import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/grenze/500.css';
import './ui/app.css';
import { TIME_CONTROLS } from './chess/clock.ts';
import { isolate } from './isolate.ts';
import { Match } from './match.ts';
import { BotPlayer, type Engines } from './players/bots/bot.ts';
import { startEngines } from './players/bots/browser-engines.ts';
import { SITE } from './site.ts';
import { Story } from './story/director.ts';
import { THE_VALLEY } from './story/war.ts';
import type { Stage } from './stage/stage.ts';
import { Music } from './ui/music.ts';
import { GameScreen } from './ui/game-screen.ts';
import { Narrator } from './ui/narrator.ts';
import { invited, OnlineGame, type Staging } from './ui/online.ts';
import { OpeningScreen } from './ui/opening-screen.ts';
import { RecordScreen } from './ui/record-screen.ts';
import { SelectScreen, type EngineState, type Setup } from './ui/select-screen.ts';

// The website has to be closed off before anything begins, because that loads the page again.
if (SITE) await isolate();
const app = document.getElementById('app')!;
let engines: Engines | undefined;
let state: EngineState = 'loading';
let select: SelectScreen | undefined;
/** The window into the war. Made once, the first time a game wants it, and used by every game after. */
let stage: Promise<Stage> | undefined;
function openStage(): Promise<Stage> {
  stage ??= import('./stage/stage.ts').then(({ Stage }) => Stage.open());
  // A failure is for the game screen to show. Next time it tries again.
  stage.catch(() => { stage = undefined; });
  return stage;
}

/** Whether it was turned off is kept from one game to the next. */
let recordings: Music | undefined;
/** For checks: replies at once, and nothing is loaded before it is needed. */
const instant = import.meta.env.DEV && new URLSearchParams(location.search).has('instant');

function load(): void {
  state = 'loading';
  select?.setEngines(state);
  startEngines().then(
    (started) => { engines = started; state = 'ready'; },
    (error: unknown) => { state = { failed: error instanceof Error ? error.message : String(error) }; },
  ).finally(() => {
    select?.setEngines(state);
    // The pictures take a while to load, so they begin while you are still choosing.
    if (state === 'ready' && !instant) openStage().catch(() => {});
  });
}

function showSelect(last?: Setup): void {
  select = new SelectScreen(last, play, load, invite);
  select.setEngines(state);
  app.replaceChildren(select.element);
}

const show = (element: HTMLElement) => app.replaceChildren(element);
const staging: Staging = { stage: openStage, music: () => (recordings ??= new Music()) };
function invite(setup: Setup): void {
  select = undefined;
  new OnlineGame({ name: setup.king, side: setup.side, control: TIME_CONTROLS.indexOf(setup.control) }, show, staging, () => showSelect(setup));
}

function play(setup: Setup, again = false): void {
  const { commander, level, control, side, king } = setup;
  select = undefined;
  const you = side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side;
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
  const match = new Match({
    opponent: new BotPlayer(commander, level, seed, engines!),
    you,
    control,
    instant,
  });
  if (import.meta.env.DEV) Object.assign(window, { match });
  // The story gets the commander's name, and nothing from the engines.
  const { id, name } = commander;
  const story = setup.story !== 'off'
    ? new Story({ war: THE_VALLEY, enemy: { id, name }, you, seed, game: match.game, king })
    : undefined;
  const opening = story?.open().entries ?? [];
  const narrator = setup.story === 'scenes' ? new Narrator() : undefined;
  const scenes = story && setup.story === 'scenes' ? { stage: openStage(), seed, narrator } : undefined;
  const music = story && (recordings ??= new Music());
  const playAgain = () => { screen.close(); play(setup, true); };
  const leave = () => { screen.close(); showSelect(setup); };
  const screen = new GameScreen(match, story ? `King ${name}` : name, `Level ${level}`, story, scenes, music, {
    again: playAgain,
    leave,
    read: () => {
      const record = new RecordScreen(story!, match.game, {
        again: playAgain, leave, back: () => app.replaceChildren(screen.element),
      });
      app.replaceChildren(record.element);
      window.scrollTo(0, 0);
    },
  });
  const begin = () => {
    app.replaceChildren(screen.element);
    // Nobody can follow the story without the beginning, but once is enough. No clock is running yet.
    void screen.begin(again || setup.story !== 'scenes' ? [] : opening);
  };
  if (setup.story === 'text' && !again) app.replaceChildren(new OpeningScreen(story!, begin, leave).element);
  else begin();
}

const code = invited();
// Whoever was sent a link needs no commanders until the game is over.
if (code) new OnlineGame(code, show, staging, () => { showSelect(); load(); });
else {
  showSelect();
  load();
}
