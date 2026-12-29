// The music. Two recordings of the same length play at once: one is always there, and the other, with the drums, comes
// in when somebody is in danger. `tools/make-music.ts` writes and plays both of them.
import type { StoryEntry } from '../story/director.ts';
import { ROUND, SPARE } from './music-loop.ts';
import { sound } from './sound.ts';

const LAYERS = ['calm', 'tense'] as const;
type Layer = (typeof LAYERS)[number];
/** How loud each may get. */
const LEVEL: Record<Layer, number> = { calm: 0.5, tense: 0.55 };
const FADE_IN = 5;

/** Where the circle begins and ends, in samples. */
const circle = ({ sampleRate }: AudioBuffer) => [Math.round(SPARE * sampleRate), Math.round(SPARE * sampleRate) + Math.round(ROUND * sampleRate)] as const;
/** The end becomes what comes just before the beginning, so that not even a tick is heard where they meet. */
function closed(recording: AudioBuffer): AudioBuffer {
  const [start, end] = circle(recording);
  const long = Math.round(recording.sampleRate * 0.06);
  for (let side = 0; side < recording.numberOfChannels; side++) {
    const sound = recording.getChannelData(side);
    for (let i = 1; i <= long; i++) {
      const old = (i - 1) / long;
      sound[end - i] = sound[end - i]! * old + sound[start - i]! * (1 - old);
    }
  }
  return recording;
}

export class Music {
  private readonly levels = {} as Record<Layer, GainNode>;
  private playing = false;
  private quiet: boolean;
  private tension = 0;
  private started = new Set<AudioBufferSourceNode>();
  private static loaded: Promise<Record<Layer, AudioBuffer>> | undefined;

  constructor(muted = false) { this.quiet = muted; }

  private static load(): Promise<Record<Layer, AudioBuffer>> {
    this.loaded ??= Promise.all(LAYERS.map(async (name) => {
      const answer = await fetch(`${import.meta.env.BASE_URL}music/${name}.m4a`);
      if (!answer.ok) throw new Error(`no music: ${answer.status}`);
      return [name, closed(await sound().context.decodeAudioData(await answer.arrayBuffer()))] as const;
    })).then((all) => Object.fromEntries(all) as Record<Layer, AudioBuffer>);
    this.loaded.catch(() => { this.loaded = undefined; });
    return this.loaded;
  }

  get muted(): boolean { return this.quiet; }
  set muted(quiet: boolean) {
    this.quiet = quiet;
    this.settle(quiet ? 0.4 : 1.5);
  }

  /** Begins softly, and goes on until it is stopped. */
  play(): void {
    if (this.playing) return;
    this.playing = true;
    // Without music everything else goes on.
    Music.load().then((recordings) => { if (this.playing) this.begin(recordings); }, (error: unknown) => console.warn('There is no music:', error));
  }
  private begin(recordings: Record<Layer, AudioBuffer>): void {
    const { context, music } = sound();
    for (const name of LAYERS) {
      const level = context.createGain();
      level.gain.value = 0;
      level.connect(music);
      this.levels[name] = level;
    }
    this.settle(FADE_IN / 3);
    const when = context.currentTime + 0.1;
    for (const name of LAYERS) {
      const source = context.createBufferSource();
      source.buffer = recordings[name];
      // Whoever plays the sound closes the circle, exactly, and not a timer.
      const [loopStart, loopEnd] = circle(recordings[name]).map((at) => at / recordings[name].sampleRate);
      Object.assign(source, { loop: true, loopStart, loopEnd });
      source.connect(this.levels[name]);
      source.onended = () => this.started.delete(source);
      this.started.add(source);
      source.start(when, SPARE);
    }
  }
  stop(): void {
    this.playing = false;
    if (!this.levels.calm) return;
    this.settle(0.5);
    const { currentTime } = sound().context;
    for (const source of this.started) source.stop(currentTime + 2.5);
  }

  /** The more a move matters, the closer the drums come. They go away again by themselves. */
  follow(entries: StoryEntry[], end: boolean): void {
    const most = Math.max(0, ...entries.map(({ rating }) => rating ?? 0));
    this.tension = end ? 0 : Math.max(this.tension * 0.72, Math.min(1, Math.max(0, (most - 42) / 38)));
    this.settle(2.2);
  }
  private settle(slowly: number): void {
    if (!this.levels.calm) return;
    const { currentTime } = sound().context;
    const on = this.playing && !this.quiet ? 1 : 0;
    this.levels.calm.gain.setTargetAtTime(on * LEVEL.calm, currentTime, slowly);
    this.levels.tense.gain.setTargetAtTime(on * LEVEL.tense * this.tension, currentTime, slowly);
  }
}
