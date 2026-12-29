// Reads aloud what is told. Without a voice, or if one fails, everything goes on in silence.
import { MAKER } from '../voice/maker.ts';
import { makeRoom, sound } from './sound.ts';

/** How long to wait for a voice before going on without it, in milliseconds. A line that comes late is better than one that is missing. */
const PATIENCE = 30_000;
/** How long a line that is cut short takes to fade, in seconds. Stopping at once would click. */
const FADE = 0.12;

/** Whether there is a voice here. Asking also gets it ready. */
export const hasVoice = (progress?: (share: number) => void): Promise<boolean> => MAKER.load(progress);

export const sentences = (text: string): string[] => text.split(/(?<=[.?!]"?)\s+(?=["A-Z])/);

interface Line { sound: Promise<AudioBuffer | undefined>; seconds?: number; drop: AbortController }

export class Narrator {
  private lines = new Map<string, Line>();
  private stop: () => void = () => {};
  private quiet = false;
  /** Whether the last line could be heard, or was cut short on purpose. */
  spoke = true;

  /** Whether it says nothing now: it has been turned off, or isn't there yet. */
  get silent(): boolean { return this.quiet || !MAKER.loaded; }
  get muted(): boolean { return this.quiet; }
  set muted(quiet: boolean) {
    this.quiet = quiet;
    if (quiet) this.hush();
  }

  /** Starts making these, in this order, so that they are there in time. */
  prepare(texts: string[]): void {
    if (this.silent) return;
    for (const text of texts) if (!this.lines.has(text)) this.lines.set(text, this.make(text));
  }
  /** These won't be needed after all. */
  forget(texts: string[]): void {
    for (const text of texts) {
      this.lines.get(text)?.drop.abort();
      this.lines.delete(text);
    }
  }
  /** Ends when a line can be said without waiting, or never will be. */
  async ready(text: string): Promise<void> {
    if (this.silent) return;
    this.prepare([text]);
    await this.lines.get(text)!.sound;
  }
  /** How long a line lasts, in seconds, if it is there already. */
  seconds(text: string): number | undefined { return this.lines.get(text)?.seconds; }

  /** Ends when it has been said, or cut short. */
  async say(text: string): Promise<void> {
    this.stop();
    if (this.silent) return;
    let stopped = false;
    let stop: () => void = () => {};
    const over = new Promise<undefined>((done) => { stop = () => { stopped = true; done(undefined); }; });
    this.stop = stop;
    this.prepare([text]);
    const late = new Promise<undefined>((done) => { setTimeout(() => done(undefined), PATIENCE); });
    const heard = await Promise.race([this.lines.get(text)!.sound, over, late]);
    this.forget([text]);
    this.spoke = !!heard || stopped || this.quiet;
    if (heard && !stopped && !this.quiet) await play(heard, over);
  }

  /** Stops talking. Whatever has been prepared is kept. */
  silence(): void { this.stop(); }
  /** Stops talking, and forgets whatever was still to come. */
  hush(): void {
    this.stop();
    this.forget([...this.lines.keys()]);
  }

  private make(text: string): Line {
    const drop = new AbortController();
    const line: Line = { drop, sound: this.fetch(text, drop.signal) };
    void line.sound.then((made) => { if (made) line.seconds = made.duration; });
    return line;
  }
  private async fetch(text: string, signal: AbortSignal): Promise<AudioBuffer | undefined> {
    const made = await MAKER.make(text, signal);
    if (made) return made;
    if (!signal.aborted) console.error('The narrator has no voice for this:', text);
    return undefined;
  }
}

/** Ends when it has been heard, or when `over` does. */
async function play(line: AudioBuffer, over: Promise<unknown>): Promise<void> {
  const { context, voice } = sound();
  const [source, level] = [context.createBufferSource(), context.createGain()];
  source.buffer = line;
  source.connect(level).connect(voice);
  makeRoom(true);
  let heard = false;
  let watch: ReturnType<typeof setInterval> | undefined;
  await Promise.race([over, new Promise<void>((done) => {
    source.onended = () => { heard = true; done(); };
    // By the clock of the sound itself, which can start late. Without a click on the page it never starts, and nothing ends either.
    let silent = 0;
    watch = setInterval(() => {
      silent = context.state === 'running' ? 0 : silent + 0.25;
      if (silent > line.duration + 1) done();
    }, 250);
    source.start();
  })]);
  clearInterval(watch);
  if (!heard) {
    level.gain.setTargetAtTime(0, context.currentTime, FADE / 3);
    source.stop(context.currentTime + FADE);
  }
  makeRoom(false);
}
