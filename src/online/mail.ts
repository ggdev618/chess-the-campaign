// The little of MQTT that two chess players need: hear what is sent to one name, and send to another.
// The relays that speak it are free and public. They forget every message at once.
const utf8 = new TextEncoder();
const text = (value: string) => { const bytes = utf8.encode(value); return [bytes.length >> 8, bytes.length & 255, ...bytes]; };
function packet(head: number, body: Uint8Array | number[]): Uint8Array<ArrayBuffer> {
  const size: number[] = [];
  let rest = body.length;
  do {
    size.push((rest % 128) | (rest > 127 ? 128 : 0));
    rest = Math.floor(rest / 128);
  } while (rest);
  return Uint8Array.of(head, ...size, ...body);
}
const KIND = { connected: 2, message: 3, listening: 9 };
const ALIVE = 30;
const AGAIN = { first: 1_000, most: 60_000 };

export class Mail {
  /** Connected, and hearing. */
  ready = false;
  private socket: WebSocket | undefined;
  private closed = false;
  private wait = AGAIN.first;
  private readonly url: string;
  private readonly names: string[];
  private readonly heard: (body: Uint8Array<ArrayBuffer>) => void;
  private readonly changed: () => void;
  private pinging: ReturnType<typeof setInterval> | undefined;

  /** Hears everything that is sent to any of these names. `changed` is called when it is ready, and when it isn't any more. */
  constructor(url: string, names: string[], heard: (body: Uint8Array<ArrayBuffer>) => void, changed: () => void) {
    this.url = url;
    this.names = names;
    this.heard = heard;
    this.changed = changed;
    this.open();
  }

  send(to: string, body: Uint8Array): void {
    if (this.ready) this.socket!.send(packet(0x30, Uint8Array.of(...text(to), ...body)));
  }
  close(): void {
    this.closed = true;
    this.ready = false;
    clearInterval(this.pinging);
    this.socket?.close();
  }

  private open(): void {
    const socket = new WebSocket(this.url, 'mqtt');
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    const me = `chess${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('')}`;
    socket.onopen = () => socket.send(packet(0x10, [...text('MQTT'), 4, 2, 0, ALIVE * 2, ...text(me)]));
    socket.onmessage = ({ data }) => this.read(new Uint8Array(data as ArrayBuffer));
    socket.onclose = () => {
      if (this.closed || socket !== this.socket) return;
      clearInterval(this.pinging);
      const was = this.ready;
      this.ready = false;
      if (was) this.changed();
      setTimeout(() => { if (!this.closed) this.open(); }, this.wait);
      this.wait = Math.min(AGAIN.most, this.wait * 2);
    };
  }
  /** What has come in, but not all of it yet. */
  private rest = new Uint8Array(0);
  private read(more: Uint8Array): void {
    let bytes = Uint8Array.of(...this.rest, ...more);
    for (;;) {
      let [size, at] = [0, 1];
      for (; at < bytes.length; at++) {
        size += (bytes[at]! & 127) * 128 ** (at - 1);
        if (bytes[at]! < 128) break;
      }
      const end = at + 1 + size;
      if (at >= bytes.length || bytes.length < end) break;
      this.take(bytes[0]! >> 4, bytes[0]! & 15, bytes.slice(at + 1, end));
      bytes = bytes.slice(end);
    }
    this.rest = bytes;
  }
  private take(kind: number, flags: number, body: Uint8Array<ArrayBuffer>): void {
    const { socket } = this;
    if (kind === KIND.connected) {
      if (body[1]) return socket?.close();
      socket?.send(packet(0x82, [0, 1, ...this.names.flatMap((name) => [...text(name), 0])]));
      this.pinging = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send(packet(0xc0, [])); }, ALIVE * 1000);
    } else if (kind === KIND.listening) {
      if (body[2] === 0x80) return socket?.close();
      this.ready = true;
      this.wait = AGAIN.first;
      this.changed();
    } else if (kind === KIND.message) {
      const name = (body[0]! << 8) + body[1]!;
      this.heard(body.slice(2 + name + (flags & 6 ? 2 : 0)));
    }
  }
}
