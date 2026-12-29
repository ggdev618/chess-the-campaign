/** One connection, whatever carries it. A WebSocket is one already. */
export interface Channel {
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(text: string): void;
  close(): void;
}

/** To the server that this page came from. */
export function toServer(): Channel {
  const address = new URL('/room', location.href);
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(address) as unknown as Channel;
}
