// Runs Maia-3 off the main thread.
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { MAIA_MOVES } from './maia-format.ts';

export type MaiaRequest =
  | { type: 'load'; id: number; modelUrl: string }
  | { type: 'run'; id: number; tokens: Float32Array; selfRating: number; enemyRating: number };

export type MaiaResponse =
  | { type: 'loaded'; id: number; ms: number }
  | { type: 'result'; id: number; logits: Float32Array; ms: number }
  | { type: 'error'; id: number; message: string };

ort.env.wasm.wasmPaths = { wasm: wasmUrl };
ort.env.wasm.numThreads = 1; // more threads would need special server headers

let session: ort.InferenceSession | undefined;

async function handle(request: MaiaRequest): Promise<MaiaResponse> {
  const started = performance.now();
  if (request.type === 'load') {
    const response = await fetch(request.modelUrl);
    if (!response.ok) throw new Error(`Maia-3 model not found (HTTP ${response.status})`);
    session = await ort.InferenceSession.create(await response.arrayBuffer(), {
      executionProviders: ['wasm'],
      // Higher levels hit a known fp16 bug, per the model's documentation.
      graphOptimizationLevel: 'basic',
    });
    return { type: 'loaded', id: request.id, ms: performance.now() - started };
  }
  if (!session) throw new Error('Maia-3 is not loaded');
  const output = await session.run({
    tokens: new ort.Tensor('float32', request.tokens, [1, 64, 12]),
    elo_self: new ort.Tensor('float32', Float32Array.of(request.selfRating), [1]),
    elo_oppo: new ort.Tensor('float32', Float32Array.of(request.enemyRating), [1]),
  });
  const logits = new Float32Array(output.logits_move!.data as Float32Array);
  if (logits.length !== MAIA_MOVES) throw new Error(`Unexpected output size ${logits.length}`);
  return { type: 'result', id: request.id, logits, ms: performance.now() - started };
}

// Sessions can't run two positions at once, so requests wait their turn.
let queue: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<MaiaRequest>) => {
  const request = event.data;
  queue = queue.then(async () => {
    try {
      self.postMessage(await handle(request));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      self.postMessage({ type: 'error', id: request.id, message } satisfies MaiaResponse);
    }
  });
};
