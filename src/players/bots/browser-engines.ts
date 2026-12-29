import type { Engines } from './bot.ts';
import { Maia } from './maia.ts';
import { Stockfish, type EnginePort } from './stockfish.ts';

function stockfishWorker(onError: (error: Error) => void): EnginePort {
  const worker = new Worker(`${import.meta.env.BASE_URL}engines/stockfish-19-lite-single.js`);
  worker.onerror = (event) => onError(new Error(event.message || 'Stockfish failed to start'));
  return {
    send: (command) => worker.postMessage(command),
    onLine: (listener) => { worker.onmessage = (event) => listener(String(event.data)); },
    close: () => worker.terminate(),
  };
}

/** Starts both engines in their own workers. */
export async function startEngines(): Promise<Engines> {
  const maia = new Maia();
  let failed: (error: Error) => void = () => {};
  const failure = new Promise<never>((_, reject) => { failed = reject; });
  const stockfish = new Stockfish(stockfishWorker((error) => failed(error)));
  try {
    await Promise.race([Promise.all([maia.load(), stockfish.ready()]), failure]);
    return { maia, stockfish };
  } catch (error) {
    maia.close();
    stockfish.close();
    throw error;
  }
}
