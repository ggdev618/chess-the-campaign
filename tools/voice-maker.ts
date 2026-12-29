// Makes the narrator's sentences, in a process of its own: the library behind it crashes whenever
// the program it is part of is told to exit, and this way that is never the game's server.
import { constants, setPriority } from 'node:os';
import { AutoTokenizer, env, StyleTextToSpeech2Model } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { clean } from '../src/voice/clean.ts';
import { VOICE } from '../src/ui/voices.ts';
import { SPEED } from '../src/voice/spoken.ts';
import { MODEL, VOICE_FOLDER, type Asked, type Made } from './voice-server.ts';

// Only what is already here. Nothing about a game ever leaves the computer.
env.allowRemoteModels = false;
env.localModelPath = VOICE_FOLDER;
// The line that is being heard must never stutter because the next one is being made.
setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const kokoro = Promise.all([
  StyleTextToSpeech2Model.from_pretrained(MODEL, { dtype: 'fp32', device: 'cpu', session_options: { intraOpNumThreads: 4 } }), AutoTokenizer.from_pretrained(MODEL, {}),
]).then(([model, tokenizer]) => new KokoroTTS(model as ConstructorParameters<typeof KokoroTTS>[0], tokenizer));

/** Whoever asked may be gone by the time it is made. */
const send = (made: Made) => { if (process.connected) process.send!(made, undefined, undefined, () => {}); };
process.on('message', async ({ id, text }: Asked) => {
  try {
    const { audio, sampling_rate } = await (await kokoro).generate(text, { voice: VOICE, speed: SPEED });
    send({ id, audio: clean(audio, sampling_rate), rate: sampling_rate });
  } catch (error) {
    send({ id, error: String(error) });
  }
});
// The server is gone. Leave without the library's own goodbye.
process.on('disconnect', () => process.kill(process.pid, 'SIGKILL'));
