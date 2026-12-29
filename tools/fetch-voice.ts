// Puts the narrator's voice (Kokoro, Apache 2.0) in .voice: the large one for this computer (326 MB) with `npm run voice`,
// and the small one that goes with the website (92 MB) with `npm run voice:site`.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MODEL, VOICE_FOLDER } from './voice-server.ts';

const FROM = `https://huggingface.co/${MODEL}/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231`;
const FILES = {
  'config.json': 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f',
  'tokenizer.json': '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
  'tokenizer_config.json': 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
  ...(process.argv.includes('site')
    ? { 'onnx/model_quantized.onnx': 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' }
    : { 'onnx/model.onnx': '8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb' }),
};
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

for (const [file, sum] of Object.entries(FILES)) {
  const target = join(VOICE_FOLDER, MODEL, file);
  const existing = await readFile(target).catch(() => undefined);
  if (existing && sha256(existing) === sum) { console.log(`${file} already present`); continue; }
  const response = await fetch(`${FROM}/${file}`);
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256(bytes) !== sum) throw new Error(`${file} has the wrong checksum`);
  await mkdir(dirname(target), { recursive: true });
  // Under another name until it is complete, so that a broken download is never used.
  await writeFile(`${target}.part`, bytes);
  await rename(`${target}.part`, target);
  console.log(`${file} downloaded (${(bytes.length / 1e6).toFixed(1)} MB)`);
}
