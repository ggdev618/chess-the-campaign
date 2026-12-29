// Puts the engine files in public/engines. Run with `npm run models`.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('public/engines/', root);

const MAIA = {
  file: 'maia3-5m.fp16.onnx',
  url: 'https://huggingface.co/bqrio/maia3-onnx/resolve/main/maia3-5m.fp16.onnx',
  sha256: 'ca22fc3031975932e693f9758149302efc177749165443ed52de828add8864fa',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

await mkdir(out, { recursive: true });

const target = new URL(MAIA.file, out);
const existing = await readFile(target).catch(() => null);
if (existing && sha256(existing) === MAIA.sha256) {
  console.log(`${MAIA.file} already present`);
} else {
  const response = await fetch(MAIA.url);
  if (!response.ok) throw new Error(`Maia-3 download failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== MAIA.sha256) throw new Error('Maia-3 download has the wrong checksum');
  await writeFile(target, bytes);
  console.log(`${MAIA.file} downloaded (${(bytes.length / 1e6).toFixed(1)} MB)`);
}

for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  await copyFile(new URL(`node_modules/stockfish/bin/${file}`, root), new URL(file, out));
  console.log(`${file} copied`);
}
