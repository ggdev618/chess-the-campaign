// Two browsers that play each other with no server of ours. Whoever hosts the game has the referee in their own tab, and what the
// two say to each other goes through public relays. Only the link has the key, so the relays can't read any of it.
import type { Channel } from './channel.ts';
import { Desk, type Heard } from './desk.ts';
import { Mail } from './mail.ts';
import { Room, type SavedRoom } from './room.ts';

/** All of them are used at once, so the game goes on as long as one of them works. */
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt', 'wss://mqtt-dashboard.com:8884/mqtt'];
/** The checks use relays of their own. */
const relays = (): string[] => (globalThis as { relays?: string[] }).relays ?? RELAYS;
/** Room for both players, and for a few who come too late and are told so. */
const MOST_CALLERS = 8;
const KNOCK = 1_500;
/** A message that overtakes another one waits for it this long. */
const GAP = 1_500;
/** Time for the last words to arrive before everything is closed. */
const LAST_WORDS = 800;

interface Letter { from: string; n: number; kind: 'hi' | 'text' | 'bye' | 'here'; text?: string }
const HOST = 'host';
/** Where every guest listens too. The host says `here` when their page opens, and whoever was talking to an older page begins again. */
const ALL = 'all';
const newName = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');

/** From the code in the link come the place where the two meet, and the key. It is slow on purpose, so that nobody can try all codes. */
export async function secrets(code: string): Promise<{ place: string; key: CryptoKey }> {
  const bytes = new TextEncoder();
  const from = await crypto.subtle.importKey('raw', bytes.encode(code), 'PBKDF2', false, ['deriveBits']);
  const made = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes.encode('chess-the-campaign'), iterations: 200_000 }, from, 384));
  return {
    place: `chess-the-campaign/${Array.from(made.slice(0, 16), (n) => n.toString(16).padStart(2, '0')).join('')}`,
    key: await crypto.subtle.importKey('raw', made.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}

/** Puts letters back in order. Each comes once from every relay, and a slow one may be overtaken. */
export class Inbox {
  private next: number | undefined;
  private readonly early = new Map<number, Letter>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly read: (letter: Letter) => void;
  constructor(read: (letter: Letter) => void) { this.read = read; }
  put(letter: Letter): void {
    this.next ??= letter.n;
    if (letter.n < this.next) return;
    this.early.set(letter.n, letter);
    this.flush();
  }
  private flush(): void {
    clearTimeout(this.timer);
    for (let letter = this.early.get(this.next!); letter; letter = this.early.get(this.next!)) {
      this.early.delete(this.next!++);
      this.read(letter);
    }
    if (this.early.size) this.timer = setTimeout(() => { this.next = Math.min(...this.early.keys()); this.flush(); }, GAP);
  }
  close(): void { clearTimeout(this.timer); }
}

/** Sends and hears letters through all relays at once. */
class Post {
  readonly me = newName();
  private readonly mails: Mail[] = [];
  private key: CryptoKey | undefined;
  private place = '';
  private closed = false;
  /** One letter after the other, because locking them takes longer for some than for others. */
  private line: Promise<unknown> = Promise.resolve();

  /** `box` is where letters for this browser arrive. `changed` says whether any relay works. */
  constructor(code: string, box: 'host' | 'own', heard: (letter: Letter) => void, changed: (ready: boolean) => void) {
    void secrets(code).then(({ key, place }) => {
      if (this.closed) return;
      Object.assign(this, { key, place });
      let was = false;
      const look = () => { if (this.ready !== was) changed(was = this.ready); };
      const open = async (body: Uint8Array<ArrayBuffer>) => {
        let letter: Letter;
        // Anybody can send anything to a public relay. What isn't locked with the key isn't read.
        try { letter = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.slice(0, 12) }, key, body.slice(12)))) as Letter; } catch { return; }
        if (!this.closed) heard(letter);
      };
      for (const url of relays()) this.mails.push(new Mail(url, (box === 'host' ? [HOST] : [this.me, ALL]).map((name) => `${place}/${name}`), (body) => void open(body), look));
    });
  }
  get ready(): boolean { return this.mails.some((mail) => mail.ready); }

  async lock(letter: Omit<Letter, 'from'>): Promise<Uint8Array> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key!, new TextEncoder().encode(JSON.stringify({ from: this.me, ...letter })));
    return Uint8Array.of(...iv, ...new Uint8Array(locked));
  }
  drop(to: string, locked: Uint8Array): void { for (const mail of this.mails) mail.send(`${this.place}/${to}`, locked); }
  send(to: string, letter: Omit<Letter, 'from'>): void {
    this.line = this.line.then(async () => { const locked = await this.lock(letter); if (!this.closed) this.drop(to, locked); });
  }
  close(): void {
    this.closed = true;
    for (const mail of this.mails) mail.close();
  }
}

/** One of the two sides of a conversation: numbers what it says, and says goodbye even if the page is closed. */
class Talk {
  private n = 0;
  private goodbye: Uint8Array | undefined;
  private readonly post: Post;
  private readonly to: string;
  constructor(post: Post, to: string) {
    this.post = post;
    this.to = to;
    // Locked beforehand, because a page that is closing has no time for it.
    void post.lock({ n: 0, kind: 'bye' }).then((locked) => { this.goodbye = locked; });
  }
  say(kind: 'hi' | 'text' | 'here', text?: string): void { this.post.send(this.to, { n: this.n++, kind, ...(text !== undefined && { text }) }); }
  bye(): void { if (this.goodbye) this.post.drop(this.to, this.goodbye); }
}

/** The game is remembered in this tab, so that the host can reload the page. */
const KEPT = (code: string) => `hosting ${code}`;
export function hosted(code: string): SavedRoom | undefined {
  try { return JSON.parse(sessionStorage.getItem(KEPT(code)) ?? 'null') as SavedRoom ?? undefined; } catch { return undefined; }
}
export function forgetHosted(code: string): void { try { sessionStorage.removeItem(KEPT(code)); } catch { /* Nothing was kept. */ } }

/** Has the room in this tab. Gives back the way to it for the host. */
export function hosting(code: string, saved?: SavedRoom): { open: () => Channel; close: () => void } {
  let closed = false;
  const desk = new Desk({
    most: 1, newCode: () => code,
    changed: (room) => { if (!closed) try { sessionStorage.setItem(KEPT(code), JSON.stringify(room.save())); } catch { /* Then a reload ends the game. */ } },
  });
  if (saved) desk.add(Room.restore(saved));
  let there: () => void = () => {};
  /** Once friends can find this room. */
  const found = new Promise<void>((done) => { there = done; });
  const friends = new Map<string, { talk: Talk; inbox: Inbox; heard: Heard }>();

  const drop = (from: string) => {
    const friend = friends.get(from);
    if (!friend) return;
    friends.delete(from);
    friend.inbox.close();
    friend.heard.gone();
  };
  let everybody: Talk | undefined;
  const post = new Post(code, 'host', (letter) => {
    const { from, kind } = letter;
    if (typeof from !== 'string' || !/^[0-9a-f]{16}$/.test(from)) return;
    if (kind === 'bye') return drop(from);
    if (!friends.has(from)) {
      // Somebody who was talking to an older page has to begin again.
      if (kind !== 'hi') return everybody?.say('here');
      if (friends.size >= MOST_CALLERS) return;
      const talk = new Talk(post, from);
      const heard = desk.answer({ send: (text) => talk.say('text', text), close: () => { talk.bye(); drop(from); } }, false);
      friends.set(from, { talk, heard, inbox: new Inbox((next) => { if (next.kind === 'text') heard.hear(next.text ?? ''); else talk.say('hi'); }) });
    }
    friends.get(from)!.inbox.put(letter);
  }, (ready) => {
    if (!ready) return;
    everybody ??= new Talk(post, ALL);
    everybody.say('here');
    there();
  });
  const goodbye = () => { for (const { talk } of friends.values()) talk.bye(); };
  addEventListener('pagehide', goodbye);

  return {
    open: () => {
      let open = true;
      const channel: Channel = { onopen: null, onmessage: null, onclose: null, send: (text) => here.hear(text), close: () => { open = false; here.gone(); } };
      const here = desk.answer({ send: (text) => queueMicrotask(() => { if (open) channel.onmessage?.({ data: text }); }), close: () => { open = false; channel.onclose?.(); } });
      void found.then(() => { if (open) channel.onopen?.(); });
      return channel;
    },
    close: () => {
      closed = true;
      removeEventListener('pagehide', goodbye);
      setTimeout(() => { desk.close(); post.close(); }, LAST_WORDS);
    },
  };
}

/** To the room in a friend's browser. */
export function toFriend(code: string): Channel {
  let talk: Talk | undefined;
  /** Which page of the host's answered. After a reload it is another one, and then this conversation is over. */
  let host: string | undefined;
  /** Pages that are gone. A slow relay may still bring something from them. */
  const left = new Set<string>();
  let newest: string | undefined;
  let closed = false;
  let knocking: ReturnType<typeof setInterval> | undefined;
  const goodbye = () => talk?.bye();
  const end = (after: number) => {
    closed = true;
    clearInterval(knocking);
    inbox.close();
    removeEventListener('pagehide', goodbye);
    setTimeout(() => post.close(), after);
  };
  const lost = () => {
    if (closed) return;
    end(0);
    channel.onclose?.();
  };
  const inbox = new Inbox(({ kind, text }) => { if (kind === 'text' && !closed) channel.onmessage?.({ data: text }); });
  const channel: Channel = {
    onopen: null, onmessage: null, onclose: null,
    send: (text) => { if (post.ready) talk?.say('text', text); else lost(); },
    close: () => {
      if (closed) return;
      goodbye();
      end(LAST_WORDS);
    },
  };
  const post: Post = new Post(code, 'own', (letter) => {
    if (closed) return;
    if (letter.kind === 'here') {
      if (left.has(letter.from)) return;
      newest = letter.from;
      if (host && host !== newest) lost();
      return;
    }
    if (letter.kind === 'bye') {
      left.add(letter.from);
      if (letter.from === host) lost();
      return;
    }
    // The answer of an older page can come after the news that there is another one.
    if (left.has(letter.from) || (newest && letter.from !== newest)) return;
    host ??= letter.from;
    if (letter.from !== host) return;
    clearInterval(knocking);
    const first = !channelOpen;
    channelOpen = true;
    if (first) channel.onopen?.();
    inbox.put(letter);
  }, (ready) => {
    if (closed) return;
    if (!ready) return lost();
    talk ??= new Talk(post, HOST);
    talk.say('hi');
    knocking = setInterval(() => talk!.say('hi'), KNOCK);
  });
  let channelOpen = false;
  addEventListener('pagehide', goodbye);
  return channel;
}
