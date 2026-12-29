// The narrator, inside the browser. Only for the website: at home a program of its own does it (tools/voice-maker.ts), and does it better.
import * as ort from 'onnxruntime-web/wasm';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { KokoroTTS } from 'kokoro-js';
import { VOICE } from '../ui/voices.ts';
import { clean } from './clean.ts';
import { SPEED, spoken } from './spoken.ts';

/** `folder` is the address of the voice's files, and `bytes` the size of the largest of them. */
export type VoiceAsk = { type: 'load'; folder: string; bytes: number; threads: number } | { type: 'say'; id: number; text: string } | { type: 'drop'; id: number };
export type VoiceAnswer = { type: 'progress'; share: number } | { type: 'ready' } | { type: 'failed'; why: string } | { type: 'said'; id: number; audio?: Float32Array };

const RATE = 24_000;
/** How fast it has to be, where 1 is as fast as speaking. A little slower is still fine: lines are made ahead, and a picture waits for its first one. */
const FAST = 0.7;
const TRIES = 4;
/** The name of the store has to change with the model. */
const STORE = 'narrator-1';
const send = (answer: VoiceAnswer) => postMessage(answer);

/** Kept by the browser, so that it is only downloaded once. */
async function fetchModel(address: string, bytes: number): Promise<ArrayBuffer> {
  const store = await caches.open(STORE).catch(() => undefined);
  const kept = await store?.match(address).then((one) => one?.arrayBuffer());
  if (kept?.byteLength === bytes) return kept;
  const answer = await fetch(address);
  if (!answer.ok || !answer.body) throw new Error(`the voice isn't there (HTTP ${answer.status})`);
  const whole = new Uint8Array(bytes);
  let at = 0;
  for (const reader = answer.body.getReader();;) {
    const { done, value } = await reader.read();
    if (done) break;
    whole.set(value, at);
    at += value.length;
    send({ type: 'progress', share: at / bytes });
  }
  if (at !== bytes) throw new Error('the voice came incomplete');
  // Without room for it, it is downloaded again next time.
  await store?.put(address, new Response(whole)).catch(() => {});
  return whole.buffer;
}

let say: ((text: string) => Promise<Float32Array>) | undefined;
async function load({ folder, bytes, threads }: Extract<VoiceAsk, { type: 'load' }>): Promise<void> {
  ort.env.wasm.wasmPaths = { mjs: new URL(mjs, self.location.href).href, wasm: new URL(wasm, self.location.href).href };
  ort.env.wasm.numThreads = threads;
  const [model, sounds] = await Promise.all([
    fetchModel(`${folder}model.onnx`, bytes),
    fetch(`${folder}tokenizer.json`).then((answer) => answer.json()) as Promise<{ model: { vocab: Record<string, number> } }>,
  ]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const style = await fetch(`${folder}${VOICE}.bin`).then(async (answer) => new Float32Array(await answer.arrayBuffer()));
  // The library turns letters into sounds, and the rest is done here.
  const { vocab } = sounds.model;
  const tokens = (written: string) => ({ input_ids: [0, ...[...written].flatMap((sound) => vocab[sound] ?? []), 0] });
  const reader = new KokoroTTS(undefined as never, tokens as never);
  Object.assign(reader, { generate_from_ids: async (ids: number[]) => {
    const at = 256 * Math.min(ids.length - 2, 509);
    const made = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      style: new ort.Tensor('float32', style.slice(at, at + 256), [1, 256]),
      speed: new ort.Tensor('float32', [SPEED], [1]),
    });
    return new Float32Array(made.waveform!.data as Float32Array);
  } });
  const make = (text: string) => reader.generate(spoken(text), { voice: VOICE }) as unknown as Promise<Float32Array>;
  // The first sentence always takes longer, and the computer may be busy with the pictures for a moment, so the best one counts.
  await make('Ready.');
  let speed = 0;
  for (let tries = 0; tries < TRIES && speed < FAST; tries++) {
    const began = performance.now();
    const seconds = (await make('Nobody had moved since it got light.')).length / RATE;
    speed = Math.max(speed, seconds / ((performance.now() - began) / 1000));
  }
  if (speed < FAST) throw new Error(`this computer is too slow for it (${speed.toFixed(1)})`);
  say = make;
}

const waiting: Extract<VoiceAsk, { type: 'say' }>[] = [];
let busy = false;
/** One at a time, in the order they are wanted. */
async function work(): Promise<void> {
  if (busy) return;
  busy = true;
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { id, text } = next;
    const audio = await say?.(text).then((raw) => clean(raw, RATE), (error: unknown) => { console.error('The narrator could not say this:', text, error); return undefined; });
    postMessage({ type: 'said', id, ...(audio && { audio }) } satisfies VoiceAnswer, { transfer: audio ? [audio.buffer] : [] });
    // Lets in what has come meanwhile: some of it may not be wanted any more.
    await new Promise((done) => { setTimeout(done, 0); });
  }
  busy = false;
}
addEventListener('message', ({ data }: MessageEvent<VoiceAsk>) => {
  if (data.type === 'load') load(data).then(() => send({ type: 'ready' }), (error: unknown) => send({ type: 'failed', why: error instanceof Error ? error.message : String(error) }));
  else if (data.type === 'say') { waiting.push(data); void work(); }
  else { const at = waiting.findIndex(({ id }) => id === data.id); if (at >= 0) waiting.splice(at, 1); }
});
