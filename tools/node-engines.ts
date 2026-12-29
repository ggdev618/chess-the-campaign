// Runs the same two engines in Node, for tests and tuning games.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Chess } from 'chessops/chess';
import * as ort from 'onnxruntime-node';
import type { Engines } from '../src/players/bots/bot.ts';
import { encodeBoard, legalMaiaMoves, moveChances } from '../src/players/bots/maia-format.ts';
import { Stockfish, type EnginePort } from '../src/players/bots/stockfish.ts';

const MODEL = fileURLToPath(new URL('../public/engines/maia3-5m.fp16.onnx', import.meta.url));

function stockfishPort(): EnginePort {
  let listener = (_line: string) => {};
  const start = createRequire(import.meta.url)('stockfish') as (
    engine: string, onLine: (line: string) => void,
  ) => { processCommand(command: string): void; terminate?(): void };
  const engine = start('lite-single', (line) => listener(line));
  return {
    send: (command) => engine.processCommand(command),
    onLine: (next) => { listener = next; },
    close: () => engine.terminate?.(),
  };
}

export async function nodeEngines(): Promise<Engines> {
  const session = await ort.InferenceSession.create(MODEL, {
    graphOptimizationLevel: 'basic', intraOpNumThreads: 1, interOpNumThreads: 1,
  });
  const maia = {
    async predict(pos: Chess, selfRating: number, enemyRating: number) {
      const output = await session.run({
        tokens: new ort.Tensor('float32', encodeBoard(pos), [1, 64, 12]),
        elo_self: new ort.Tensor('float32', Float32Array.of(selfRating), [1]),
        elo_oppo: new ort.Tensor('float32', Float32Array.of(enemyRating), [1]),
      });
      return moveChances(output.logits_move!.data as Float32Array, legalMaiaMoves(pos));
    },
  };
  const stockfish = new Stockfish(stockfishPort());
  await stockfish.ready();
  return { maia, stockfish };
}
