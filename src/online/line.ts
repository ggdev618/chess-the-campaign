// The connection to the room. If it breaks, it is made again, and says the same thing first.
import type { Channel } from './channel.ts';
import type { Answer, Ask } from './messages.ts';

/** The room says something at least every ten seconds. After this long without a word, the connection is dead. */
const SILENCE = 25_000;
const AGAIN = { first: 500, most: 5_000 };

export class Line {
  onAnswer: (answer: Answer) => void = () => {};
  onConnected: (connected: boolean) => void = () => {};
  /** What to say every time a connection is made. */
  hello: Ask;
  connected = false;
  private socket: Channel | undefined;
  private readonly dial: () => Channel;
  private closed = false;
  private wait = AGAIN.first;
  private silence: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;

  /** `dial` makes a connection, to a server or to a friend. */
  constructor(hello: Ask, dial: () => Channel) {
    this.dial = dial;
    this.hello = hello;
    this.open();
  }

  /** Anything said while there is no connection is lost. Whoever uses this looks at the next state, and says it again. */
  send(ask: Ask): void { if (this.connected) this.socket?.send(JSON.stringify(ask)); }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    clearTimeout(this.silence);
    this.socket?.close();
  }

  private open(): void {
    const socket = this.dial();
    this.socket = socket;
    this.listen(socket);
    socket.onopen = () => {
      if (this.closed) return socket.close();
      this.wait = AGAIN.first;
      this.connected = true;
      this.send(this.hello);
      this.onConnected(true);
    };
    socket.onmessage = ({ data }) => {
      if (this.closed || socket !== this.socket) return;
      this.listen(socket);
      const answer = JSON.parse(String(data)) as Answer;
      if (answer.type === 'beat') this.send({ type: 'beat' }); else this.onAnswer(answer);
    };
    socket.onclose = () => this.lost(socket);
  }
  private listen(socket: Channel): void {
    clearTimeout(this.silence);
    // A dead connection can take minutes to close, so nobody waits for that.
    this.silence = setTimeout(() => { socket.close(); this.lost(socket); }, SILENCE);
  }
  private lost(socket: Channel): void {
    if (this.closed || socket !== this.socket) return;
    this.socket = undefined;
    clearTimeout(this.silence);
    this.connected = false;
    this.onConnected(false);
    this.retry = setTimeout(() => this.open(), this.wait);
    this.wait = Math.min(AGAIN.most, this.wait * 2);
  }
}
