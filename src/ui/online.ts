// A game with a friend from beginning to end: the link, joining, every game you play in the same room, and leaving.
import { toServer, type Channel } from '../online/channel.ts';
import { newCode } from '../online/code.ts';
import { forgetHosted, hosted, hosting, toFriend } from '../online/relay.ts';
import { Line } from '../online/line.ts';
import type { Answer, Ask, Refusal, RoomState } from '../online/messages.ts';
import { OnlineMatch } from '../online/online-match.ts';
import { Game } from '../chess/game.ts';
import { SITE } from '../site.ts';
import type { Stage } from '../stage/stage.ts';
import { FRIEND, Story, type StoryEntry } from '../story/director.ts';
import { THE_VALLEY } from '../story/war.ts';
import { GameScreen } from './game-screen.ts';
import { connectingScreen, JoinScreen, noticeScreen, waitingScreen } from './invite-screens.ts';
import type { Music } from './music.ts';
import { hasVoice, Narrator } from './narrator.ts';
import { RecordScreen } from './record-screen.ts';

/** Which player this browser is. In the tab for reloading it, and in the browser for coming back through the link. */
const KEY = (code: string) => `room ${code}`;
const read = (store: () => Storage, code: string): string | undefined => { try { return store().getItem(KEY(code)) ?? undefined; } catch { return undefined; } };
const tab = () => sessionStorage;
const browser = () => localStorage;
function keep(code: string, key: string): void { for (const store of [tab, browser]) try { store().setItem(KEY(code), key); } catch { /* Then a reload loses your seat. */ } }
function forget(code: string): void {
  forgetHosted(code);
  for (const store of [tab, browser]) try { store().removeItem(KEY(code)); } catch { /* Nothing was kept. */ }
}
const newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** The room in the address of this page, if there is one. */
export const invited = (): string | undefined => /^[a-z0-9]{8}$/.exec(new URLSearchParams(location.search).get('room') ?? '')?.[0];
function setAddress(code?: string): void {
  const address = new URL(location.href);
  if (code) address.searchParams.set('room', code); else address.searchParams.delete('room');
  history.replaceState(null, '', address);
}

const REFUSED: Record<Refusal, [title: string, text: string]> = {
  gone: ['This game is over', 'Nobody is there any more. Ask your friend for a new link.'],
  full: ['Two people are playing already', 'Only the first person who opens a link can join. Ask your friend for a new one.'],
  busy: ['There are too many games', 'Try again in a little while.'],
  name: ['Choose another name', 'You both have the same one.'],
};

/** What a game needs to be shown and heard. Each player has their own. */
export interface Staging { stage(): Promise<Stage>; music(): Music }

/** The story of this game so far. Everything played before this page was opened has been told already. */
function storyOf({ seed, you, name, them, moves, end }: RoomState): { story: Story; opening: StoryEntry[] } {
  const game = new Game();
  const story = new Story({ war: THE_VALLEY, enemy: { id: FRIEND, name: them!.name }, you, seed, game, king: name });
  const opening = story.open().entries;
  for (const uci of moves) story.tell(game, game.play(uci));
  if (end && !game.end) {
    game.end = end;
    story.finish(game);
  }
  return { story, opening };
}

export interface Invitation { name: string; side: 'white' | 'black' | 'random'; control: number }

export class OnlineGame {
  private readonly line: Line;
  private readonly show: (element: HTMLElement) => void;
  private readonly done: () => void;
  private readonly staging: Staging;
  private code: string | undefined;
  private key = newKey();
  private join: JoinScreen | undefined;
  private match: OnlineMatch | undefined;
  private screen: GameScreen | undefined;
  /** The room, if it is in this tab. */
  private room: ReturnType<typeof hosting> | undefined;

  /** Either makes a room, or goes to the one with this code. */
  constructor(what: Invitation | string, show: (element: HTMLElement) => void, staging: Staging, done: () => void) {
    this.show = show;
    this.staging = staging;
    // While the link is on its way.
    void hasVoice();
    staging.stage().catch(() => { /* The game says so, and goes on in words. */ });
    this.done = done;
    let hello: Ask;
    if (typeof what === 'string') {
      this.code = what;
      hello = this.look(what);
    } else hello = { type: 'create', key: this.key, ...what };
    show(connectingScreen(SITE));
    this.line = new Line(hello, this.way(what));
    this.line.onAnswer = (answer) => this.hear(answer);
    this.line.onConnected = (connected) => this.match?.setConnected(connected);
  }

  /** How to get to the room. On the website there is no server, so it is in the browser of whoever made it. */
  private way(what: Invitation | string): () => Channel {
    if (!SITE) return toServer;
    const saved = typeof what === 'string' ? hosted(what) : undefined;
    if (typeof what === 'string' && !saved) return () => toFriend(what);
    this.room = hosting(saved?.code ?? newCode(), saved);
    return this.room.open;
  }

  private look(code: string): Ask {
    const own = read(tab, code) ?? read(browser, code);
    if (own) this.key = own;
    return { type: 'look', code, key: this.key };
  }

  private hear(answer: Answer): void {
    if (answer.type === 'state') return this.follow(answer);
    if (answer.type === 'refused') {
      if (answer.reason === 'name' && this.join) return this.join.problem('Your friend has that name already. Choose another one.');
      return this.stop(...REFUSED[answer.reason]);
    }
    if (answer.type !== 'room') return;
    const code = this.code!;
    // Another tab of the same browser is somebody else, as long as the first one is still playing.
    if (answer.seat === 'yours' && (read(tab, code) || !answer.here)) return this.enter('');
    if (answer.seat === 'yours') {
      this.key = newKey();
      this.line.hello = { type: 'look', code, key: this.key };
      return this.line.send(this.line.hello);
    }
    if (answer.seat === 'full') return this.stop(...REFUSED.full);
    if (this.join) return;
    this.join = new JoinScreen(answer, (name) => this.enter(name), () => this.leave());
    this.show(this.join.element);
  }
  private enter(name: string): void {
    const ask: Ask = { type: 'join', code: this.code!, key: this.key, name };
    this.line.send(ask);
  }

  private follow(state: RoomState): void {
    const { code } = state;
    if (this.line.hello.type !== 'join') {
      this.code = code;
      keep(code, this.key);
      setAddress(code);
      // From now on a new connection leads straight back here.
      this.line.hello = { type: 'join', code, key: this.key, name: '' };
    }
    if (!state.them) return this.show(waitingScreen(location.href, () => this.leave()));
    if (this.match?.round === state.round) return this.match.follow(state);
    this.begin(state);
  }

  private begin(state: RoomState): void {
    this.close();
    const match = new OnlineMatch(state, (ask) => this.line.send(ask));
    this.match = match;
    if (import.meta.env.DEV) Object.assign(window, { match });
    const { story, opening } = storyOf(state);
    const { stage, music } = this.staging;
    const [again, leave] = [() => this.line.send({ type: 'again' }), () => this.leave()];
    const screen = new GameScreen(match, `King ${state.them!.name}`, 'Online', story, { stage: stage(), seed: state.seed, narrator: new Narrator() }, music(), {
      again, leave,
      read: () => {
        const back = () => this.show(screen.element);
        this.show(new RecordScreen(story, match.game, { again: () => { again(); back(); }, leave, back }, 'Leave').element);
        window.scrollTo(0, 0);
      },
    });
    this.screen = screen;
    this.show(screen.element);
    // Once is enough: not after a reload, and not when you play again.
    void screen.begin(state.round === 1 && !state.moves.length ? opening : []);
  }

  private close(): void {
    this.screen?.close();
    this.screen = undefined;
    this.match = undefined;
  }
  private stop(title: string, text: string): void {
    this.close();
    this.line.close();
    this.room?.close();
    if (this.code) forget(this.code);
    this.show(noticeScreen(title, text, () => { setAddress(); this.done(); }));
  }
  private leave(): void {
    this.close();
    if (this.line.hello.type === 'join') this.line.send({ type: 'leave' });
    this.line.close();
    this.room?.close();
    if (this.code) forget(this.code);
    setAddress();
    this.done();
  }
}
