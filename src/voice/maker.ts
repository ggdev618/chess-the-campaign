// Where the narrator's voice comes from: a program on this computer (tools/voice-server.ts), or on the website the browser itself.
import { SITE } from '../site.ts';
import { sound } from '../ui/sound.ts';
import { VOICE_BYTES } from './size.ts';
import type { VoiceAnswer, VoiceAsk } from './voice.worker.ts';

export interface Maker {
  /** Gets it ready. Ends with whether there is a voice at all, and can be asked again and again. */
  load(progress?: (share: number) => void): Promise<boolean>;
  readonly loaded: boolean;
  make(text: string, signal: AbortSignal): Promise<AudioBuffer | undefined>;
}

const atHome: Maker = {
  loaded: true,
  // Asking also gets it ready.
  load: () => fetch('/voice').then(({ status }) => status === 204, () => false),
  async make(text, signal) {
    // Twice, because a voice that has stopped is started again by the next request.
    for (let tries = 0; tries < 2 && !signal.aborted; tries++) {
      try {
        const answer = await fetch(`/voice?${new URLSearchParams({ text })}`, { signal });
        if (answer.ok) return await sound().context.decodeAudioData(await answer.arrayBuffer());
      } catch { /* Not wanted any more, or the server didn't answer. */ }
    }
    return undefined;
  },
};

/** Fewer than this many at work, and it can't keep up. */
const FEWEST = 2;
const MOST = 6;
class InBrowser implements Maker {
  loaded = false;
  private loading: Promise<boolean> | undefined;
  private worker: Worker | undefined;
  private share = 0;
  private readonly watching = new Set<(share: number) => void>();
  private readonly wanted = new Map<number, (audio?: Float32Array) => void>();
  private asked = 0;

  load(progress?: (share: number) => void): Promise<boolean> {
    if (progress) {
      this.watching.add(progress);
      progress(this.share);
    }
    return (this.loading ??= this.start());
  }
  private start(): Promise<boolean> {
    // Two are left for the pictures and everything else.
    const threads = Math.min(MOST, (navigator.hardwareConcurrency || 2) - 2);
    if (!globalThis.crossOriginIsolated || threads < FEWEST) return Promise.resolve(false);
    const worker = new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    return new Promise((done) => {
      const fail = (why: string) => {
        console.warn('The story goes on without a narrator:', why);
        this.loaded = false;
        worker.terminate();
        for (const hear of this.wanted.values()) hear();
        this.wanted.clear();
        done(false);
      };
      worker.onerror = ({ message }) => fail(message);
      worker.onmessage = ({ data }: MessageEvent<VoiceAnswer>) => {
        if (data.type === 'progress') { this.share = data.share; for (const tell of this.watching) tell(data.share); }
        else if (data.type === 'said') { this.wanted.get(data.id)?.(data.audio); this.wanted.delete(data.id); }
        else if (data.type === 'failed') fail(data.why);
        else { this.loaded = true; done(true); }
      };
      this.ask({ type: 'load', folder: new URL('voice/', document.baseURI).href, bytes: VOICE_BYTES, threads });
    });
  }
  private ask(ask: VoiceAsk): void { this.worker!.postMessage(ask); }

  async make(text: string, signal: AbortSignal): Promise<AudioBuffer | undefined> {
    if (!await this.load() || !this.loaded || signal.aborted) return undefined;
    const id = ++this.asked;
    const audio = await new Promise<Float32Array | undefined>((done) => {
      this.wanted.set(id, done);
      signal.addEventListener('abort', () => { this.ask({ type: 'drop', id }); this.wanted.delete(id); done(undefined); }, { once: true });
      this.ask({ type: 'say', id, text });
    });
    if (!audio?.length) return undefined;
    const line = sound().context.createBuffer(1, audio.length, 24_000);
    line.getChannelData(0).set(audio);
    return line;
  }
}

export const MAKER: Maker = SITE ? new InBrowser() : atHome;
