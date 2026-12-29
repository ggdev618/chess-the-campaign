// Lets two people play each other. Part of the server that `npm run dev` starts, on /room.
// It only carries messages: who answers them is in src/online/desk.ts, and the rules are in src/online/room.ts.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { newCode } from '../src/online/code.ts';
import { Desk } from '../src/online/desk.ts';

/** Nobody needs more on one computer. */
const MOST = 50;

type Upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
interface Listening { on(event: 'upgrade', heard: Upgrade): unknown; on(event: 'close', heard: () => void): unknown }

export function serveRooms(http: Listening): void {
  const desk = new Desk({ most: MOST, newCode });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  http.on('upgrade', (request, socket, head) => {
    if (new URL(request.url ?? '', 'http://localhost').pathname !== '/room') return;
    // Only the game's own page may talk to it, and not another page that somebody has open.
    let from = '';
    try { from = new URL(request.headers.origin ?? '').host; } catch { /* Then it isn't a page at all. */ }
    if (!from || from !== request.headers.host) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    sockets.handleUpgrade(request, socket, head, (one) => {
      const { hear, gone } = desk.answer({ send: (text) => { if (one.readyState === WebSocket.OPEN) one.send(text); }, close: () => one.terminate() });
      one.on('message', (data) => hear(String(data)));
      one.on('close', gone);
      one.on('error', () => one.terminate());
    });
  });
  http.on('close', () => desk.close());
}

export function roomServer(): Plugin {
  const use = ({ httpServer }: { httpServer: unknown }) => { if (httpServer) serveRooms(httpServer as Listening); };
  return { name: 'rooms', configureServer: use, configurePreviewServer: use };
}
