// Reads the story aloud, on this computer. Part of the server that `npm run dev` starts, because in the
// browser the same voice takes as long to make a sentence as to say it, and here about a fifth of that.
//   GET /voice                      204 if there is a voice, 404 if it hasn't been downloaded
//   GET /voice?text=  a few sentences, as a WAV file
import { fork, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { VOICE } from '../src/ui/voices.ts';
import { spoken } from '../src/voice/spoken.ts';

export const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const VOICE_FOLDER = fileURLToPath(new URL('../.voice/', import.meta.url));
/** The longest caption is about 250 letters. */
const LONGEST = 500;

/** 16-bit sound, which every browser plays. */
export function wav(samples: Float32Array, rate: number): Buffer {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0); file.writeUInt32LE(36 + samples.length * 2, 4); file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34);
  file.write('data', 36); file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, i) => file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), 44 + i * 2));
  return file;
}

export interface Asked { id: number; text: string }
export type Made = { id: number; audio: Float32Array; rate: number } | { id: number; error: string };

let maker: ChildProcess | undefined;
let asked = 0;
/** Starts the process that makes the voice. If it ever stops, the next sentence starts another. */
function start(): ChildProcess {
  if (maker) return maker;
  const child = fork(fileURLToPath(new URL('voice-maker.ts', import.meta.url)), { serialization: 'advanced' });
  child.once('exit', () => { if (maker === child) maker = undefined; });
  child.once('error', () => { if (maker === child) maker = undefined; });
  maker = child;
  return child;
}
function make(text: string): Promise<Buffer> {
  const child = start();
  const id = ++asked;
  return new Promise((resolve, reject) => {
    const done = () => { child.off('message', hear); child.off('exit', lost); };
    const lost = () => { done(); reject(new Error('the voice stopped')); };
    const hear = (made: Made) => {
      if (made.id !== id) return;
      done();
      if ('error' in made) reject(new Error(made.error)); else resolve(wav(made.audio, made.rate));
    };
    child.on('message', hear);
    child.once('exit', lost);
    child.send({ id, text } satisfies Asked);
  });
}

const present = () => existsSync(`${VOICE_FOLDER}${MODEL}/onnx/model.onnx`);
/** One at a time, in the order they are wanted. */
let queue: Promise<unknown> = Promise.resolve();

async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const asked = new URL(request.url ?? '', 'http://localhost').searchParams;
  const end = (status: number) => { response.statusCode = status; response.end(); };
  if (!present()) return end(404);
  const text = asked.get('text');
  if (text === null) {
    // Whoever asks will want it soon.
    start();
    return end(204);
  }
  if (!text.trim() || text.length > LONGEST) return end(400);
  const made = queue.then(async () => {
    // Skipped before its turn came.
    if (response.destroyed) return undefined;
    return make(spoken(text));
  });
  queue = made.catch(() => {});
  try {
    const file = await made;
    if (!file || response.destroyed) return;
    response.setHeader('content-type', 'audio/wav');
    response.setHeader('content-length', file.length);
    response.end(file);
  } catch (error) {
    console.error('The narrator could not say this:', text, error);
    end(500);
  }
}

export function voiceServer(): Plugin {
  const use = (server: { middlewares: { use(path: string, handler: (request: IncomingMessage, response: ServerResponse) => void): unknown } }) => {
    server.middlewares.use('/voice', (request, response) => void answer(request, response));
  };
  return { name: 'narrator', configureServer: use, configurePreviewServer: use, closeBundle: () => { maker?.kill('SIGKILL'); } };
}

/** The website has no server, so the voice goes with it, and runs in the browser (src/voice/voice.worker.ts). */
export function voiceForSite(): Plugin {
  let out = '';
  return {
    name: 'narrator for the website', apply: 'build',
    configResolved: ({ root, build }) => { out = `${root}/${build.outDir}/voice/`; },
    closeBundle() {
      const from = `${VOICE_FOLDER}${MODEL}/`;
      if (!existsSync(`${from}onnx/model_quantized.onnx`)) throw new Error('The website needs the narrator\'s voice. Run "npm run voice:site" once.');
      mkdirSync(out, { recursive: true });
      copyFileSync(`${from}onnx/model_quantized.onnx`, `${out}model.onnx`);
      copyFileSync(`${from}tokenizer.json`, `${out}tokenizer.json`);
      copyFileSync(fileURLToPath(new URL(`../node_modules/kokoro-js/voices/${VOICE}.bin`, import.meta.url)), `${out}${VOICE}.bin`);
    },
  };
}
