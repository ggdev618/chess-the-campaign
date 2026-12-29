import type { Chess } from 'chessops/chess';
import { encodeBoard, legalMaiaMoves, moveChances, type MoveChance } from './maia-format.ts';
import type { MaiaRequest, MaiaResponse } from './maia.worker.ts';

type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Asks Maia-3 what a human of a given rating would play. */
export class Maia {
  private worker = new Worker(new URL('./maia.worker.ts', import.meta.url), { type: 'module' });
  private waiting = new Map<number, { resolve(r: MaiaResponse): void; reject(e: Error): void }>();
  private nextId = 0;
  /** Time spent on the latest call inside the worker. */
  lastMs = 0;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<MaiaResponse>) => {
      const call = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.type === 'error') call?.reject(new Error(data.message));
      else call?.resolve(data);
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'The Maia-3 worker failed to start');
      for (const call of this.waiting.values()) call.reject(error);
      this.waiting.clear();
    };
  }

  private async send(request: Unsent<MaiaRequest>): Promise<MaiaResponse> {
    const id = this.nextId++;
    const response = await new Promise<MaiaResponse>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ ...request, id });
    });
    if (response.type !== 'error') this.lastMs = response.ms;
    return response;
  }

  async load(modelUrl = new URL(`${import.meta.env.BASE_URL}engines/maia3-5m.fp16.onnx`, document.baseURI).href): Promise<void> {
    await this.send({ type: 'load', modelUrl });
  }

  /** Legal moves with their chances, most likely first. */
  async predict(pos: Chess, selfRating: number, enemyRating: number): Promise<MoveChance[]> {
    const response = await this.send({
      type: 'run', tokens: encodeBoard(pos), selfRating, enemyRating,
    });
    if (response.type !== 'result') throw new Error('Unexpected reply from Maia-3');
    return moveChances(response.logits, legalMaiaMoves(pos));
  }

  close(): void {
    this.worker.terminate();
  }
}
