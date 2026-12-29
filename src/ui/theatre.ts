// The window into the war: plays scenes one after the other, with their words under the picture and read aloud.
import type { Stage } from '../stage/stage.ts';
import type { StoryEntry } from '../story/director.ts';
import { words } from '../story/map.ts';
import type { Scene } from '../story/scene.ts';
import { el } from './dom.ts';
import { hasVoice, sentences, type Narrator } from './narrator.ts';

/** `act` marks the part where it happens, after the reason for it. */
export interface Caption { text: string; seconds: number; act?: true }
/** A pause after each caption, in seconds: longer for somebody who has to read it. */
const PAUSE = { read: 2.2, heard: 0.6 };
/** Splits what is told into pieces short enough to read under a picture, and gives each of them enough time. */
export function captions(text: string, setup = 0, pause = PAUSE.read): Caption[] {
  if (setup > 0 && setup < text.length) return [...captions(text.slice(0, setup).trim(), 0, pause), ...captions(text.slice(setup).trim(), 0, pause).map((one) => ({ ...one, act: true as const }))];
  const pieces: string[] = [];
  for (const sentence of sentences(text)) {
    const last = pieces.at(-1);
    if (last !== undefined && last.length + sentence.length < 130) pieces[pieces.length - 1] = `${last} ${sentence}`;
    else pieces.push(sentence);
  }
  return pieces.map((piece) => ({ text: piece, seconds: pause + piece.length / 14 }));
}

/** The silence between two captions that are read aloud, in seconds. */
const BREATH = 0.5;
/** A moment to take it in before the next thing, in seconds. */
const REST = 0.9;
/** The picture comes first, and then the voice. */
const LOOK = 0.35;
/** How long a picture waits for its voice, in seconds. */
const PATIENCE = 5;
const pause = (seconds: number) => new Promise<void>((done) => { setTimeout(done, seconds * 1000); });

/** What the place is called on the screen, if it isn't here and now. */
const ELSEWHERE: Partial<Record<Scene['action'], string>> = { memory: 'Before today', home: 'That night', grave: 'Afterwards' };

export interface Scenes { stage: Promise<Stage>; seed: number; narrator?: Narrator | undefined }

export class Theatre {
  readonly element = el('figure', { class: 'window' });
  /** Resolves to false if there is nothing to show scenes with. */
  readonly ready: Promise<boolean>;
  /** Called when a scene begins. */
  onScene: (scene: Scene, entry: StoryEntry) => void = () => {};
  private readonly narrator: Narrator | undefined;
  private stage?: Stage;
  /** Ends the scene that is playing, and what is being said. */
  private end: () => void = () => {};
  private rest = false;
  private closed = false;
  private readonly label = el('p', { class: 'where' });
  private readonly card = el('p', { class: 'card', ariaHidden: 'true' });
  private readonly caption = el('figcaption', { class: 'caption' });
  private readonly curtain: HTMLElement;

  constructor({ stage, seed, narrator }: Scenes, title: string) {
    this.narrator = narrator;
    this.curtain = el('div', { class: 'curtain' }, el('p', { class: 'title' }, title), el('p', { class: 'wait' }, 'Setting the scene…'));
    this.element.append(this.curtain);
    this.element.addEventListener('click', () => this.skip());
    const wait = this.curtain.lastElementChild!;
    this.ready = stage.then(async (ready) => {
      if (narrator) {
        // Whoever doesn't want to wait for the voice can go on without it. It joins in when it is there.
        const voice = hasVoice((share) => { wait.textContent = share > 0 && share < 1 ? `Downloading the narrator's voice, only this once: ${Math.floor(share * 100)}%. Click to begin without it.` : 'Setting the scene…'; });
        await Promise.race([voice, new Promise<void>((done) => { this.end = done; })]);
      }
      if (this.closed) return false;
      ready.begin(seed);
      this.stage = ready;
      // For people who can't see it, the sentence already says what happens.
      ready.canvas.setAttribute('aria-hidden', 'true');
      this.element.prepend(ready.canvas, this.card, this.label, this.caption);
      wait.textContent = '';
      return true;
    }, (error: unknown) => {
      console.error(error);
      this.curtain.lastElementChild!.textContent = "The scenes couldn't be shown on this computer. The game and the story go on without them.";
      return false;
    });
  }

  /** Has the voice made ready, so that the first word is there when the picture is. */
  prepare(entries: StoryEntry[]): void { this.narrator?.prepare(entries.flatMap(({ text, setup }) => captions(text, setup).map((one) => one.text))); }

  /** Ends when the first words can be heard, so that a picture never waits for its voice. */
  async voiced([entry]: StoryEntry[]): Promise<void> {
    const text = entry && captions(entry.text, entry.setup)[0]?.text;
    if (text && this.narrator) await Promise.race([this.narrator.ready(text), pause(PATIENCE)]);
  }

  /** One scene for each thing that is told. Ends when all of them have been seen, or skipped. */
  async play(entries: StoryEntry[]): Promise<void> {
    const { narrator, stage } = this;
    if (!stage) return;
    this.rest = false;
    const heard = narrator && !narrator.silent;
    this.prepare(entries);
    let seen = () => {};
    for (const entry of entries) {
      const scene = entry.scene!;
      if (!this.closed && !this.rest) {
        // The last picture stays until the next words are ready. A click still goes on.
        await Promise.race([this.voiced([entry]), new Promise<void>((done) => { this.end = done; })]);
      }
      const parts = captions(entry.text, entry.setup, heard ? PAUSE.heard : PAUSE.read).map((part) => {
        const known = heard ? narrator.seconds(part.text) : undefined;
        return known === undefined ? part : { ...part, seconds: known + BREATH };
      });
      if (this.closed || this.rest) { narrator?.forget(parts.map(({ text }) => text)); continue; }
      const time = (some: Caption[]) => some.reduce((sum, part) => sum + part.seconds, 0);
      const reason = parts.some(({ act }) => act) ? time(parts.filter(({ act }) => !act)) : 0;
      const lead = reason && LOOK + reason;
      this.curtain.classList.add('up');
      const there = new Promise<void>((done) => { seen = done; });
      const playing = stage.show(scene, LOOK + time(parts) + REST, lead, () => seen());
      this.name(scene);
      this.onScene(scene, entry);
      let over = false;
      const skipped = new Promise<void>((done) => {
        this.end = () => { over = true; narrator?.silence(); narrator?.forget(parts.map(({ text }) => text)); stage.skip(); done(); };
      });
      this.caption.replaceChildren();
      // A page that nobody is looking at draws nothing, and the story goes on all the same.
      const spoken = this.speak(parts, Promise.race([there, pause(2.5)]), () => !over && !this.closed);
      await playing;
      // A voice may take a little longer than the picture.
      await Promise.race([spoken, skipped]);
    }
    this.end = () => {};
  }
  private async speak(parts: Caption[], there: Promise<void>, still: () => boolean): Promise<void> {
    await there;
    await pause(LOOK);
    for (const { text, seconds } of parts) {
      if (!still()) return;
      this.caption.replaceChildren(el('span', {}, text));
      const { narrator } = this;
      // Read aloud, a caption lasts as long as the voice needs. Otherwise it lasts as long as it takes to read.
      if (narrator && !narrator.silent) {
        const least = pause(Math.min(seconds, 2));
        await narrator.say(text);
        await Promise.all([least, pause(BREATH)]);
        // If there turned out to be no sound, there is still time to read it.
        if (!narrator.spoke && still()) await pause(seconds);
      } else await pause(seconds);
    }
  }

  /** Says what everything is waiting for: under the last picture, or on the curtain before the first one. */
  wait(text: string): void {
    if (this.curtain.classList.contains('up')) this.caption.replaceChildren(...(text ? [el('span', { class: 'waiting' }, text)] : []));
    else this.curtain.lastElementChild!.textContent = text;
  }

  /** On to the next scene. */
  skip(): void { this.end(); }
  /** On to the game. */
  skipAll(): void { this.rest = true; this.end(); }
  close(): void { this.closed = true; this.skipAll(); this.narrator?.hush(); }
  /** Nothing is being told any more. The last picture stays. */
  settle(): void { this.caption.replaceChildren(); }

  private name({ action, ground, beyond, past }: Scene): void {
    const { place } = words(ground);
    const title = past ? 'Earlier that day' : ELSEWHERE[action] ?? place[0]!.toUpperCase() + place.slice(1) + (beyond ? `, facing ${words(beyond).place}` : '');
    if (this.label.textContent === title) return;
    // Between two places there is a moment of black, and the name of the next one.
    this.label.textContent = this.card.textContent = title;
    this.card.classList.remove('on');
    void this.card.offsetWidth;
    this.card.classList.add('on');
  }
}
export const isElsewhere = ({ action, past }: Scene): boolean => !past && (action in ELSEWHERE || action === 'meet');
