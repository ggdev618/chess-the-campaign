// A small relay for the checks, which speaks as much MQTT as src/online/mail.ts. The real ones are public.
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';

/** `late` holds every message back for so many milliseconds. */
export async function startRelay(late = 0): Promise<{ url: string; seen: string[]; stop: () => void }> {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => 'mqtt' });
  await new Promise((done) => { server.once('listening', done); });
  const seen: string[] = [];
  const listening = new Map<string, Set<WebSocket>>();
  server.on('connection', (socket) => {
    socket.on('message', (data: Buffer) => {
      let at = 1;
      while (data[at]! > 127) at++;
      const body = data.subarray(at + 1);
      const name = (from: number) => body.subarray(from + 2, from + 2 + body.readUInt16BE(from)).toString();
      const kind = data[0]! >> 4;
      if (kind === 1) socket.send(Buffer.from([0x20, 2, 0, 0]));
      if (kind === 8) {
        let many = 0;
        for (let from = 2; from < body.length; from += 3 + body.readUInt16BE(from), many++) {
          const topic = name(from);
          listening.set(topic, (listening.get(topic) ?? new Set()).add(socket));
        }
        socket.send(Buffer.from([0x90, 2 + many, body[0]!, body[1]!, ...Array<number>(many).fill(0)]));
      }
      if (kind === 12) socket.send(Buffer.from([0xd0, 0]));
      if (kind !== 3) return;
      seen.push(body.toString('latin1'));
      setTimeout(() => { for (const one of listening.get(name(0)) ?? []) if (one.readyState === one.OPEN) one.send(data); }, late * (0.5 + Math.random() / 2));
    });
    socket.on('close', () => { for (const all of listening.values()) all.delete(socket); });
  });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, seen, stop: () => { for (const one of server.clients) one.terminate(); server.close(); } };
}
