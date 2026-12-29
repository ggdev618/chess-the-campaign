import { defineConfig } from 'vite';
import { roomServer } from './tools/room-server.ts';
import { fileURLToPath } from 'node:url';
import { voiceForSite, voiceServer } from './tools/voice-server.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  // The public website is only files, in a folder of somebody else's address.
  const site = mode === 'site';
  return {
    base: site ? './' : '/',
    plugins: site ? [voiceForSite()] : [voiceServer(), roomServer()],
    // The narrator's library, without the much larger one that it is built on.
    resolve: { alias: { '@huggingface/transformers': here('src/voice/no-transformers.ts') } },
    // Building the game is no reason to load a page again that somebody is playing on.
    server: { watch: { ignored: ['**/dist/**', '**/dist-site/**'] } },
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['onnxruntime-web', 'kokoro-js'] },
    build: { target: 'es2022', outDir: site ? 'dist-site' : 'dist', rollupOptions: { input: site ? ['index.html'] : ['index.html', 'maia-proof.html', 'look-test.html', 'scene-test.html'] } },
  };
});
