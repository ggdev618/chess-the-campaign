// Everything that can be heard goes through here, so that the music can make room for the narrator.

interface Sound { context: AudioContext; voice: GainNode; music: GainNode }
let made: Sound | undefined;

/** Made when it is first needed, which has to be after somebody has clicked on the page. */
export function sound(): Sound {
  if (!made) {
    // A larger buffer: nothing here has to be heard at once, and it must never crackle while a scene is being drawn.
    const context = new AudioContext({ latencyHint: 'playback' });
    const [voice, music] = [context.createGain(), context.createGain()];
    voice.connect(context.destination);
    music.connect(context.destination);
    made = { context, voice, music };
  }
  if (made.context.state === 'suspended') void made.context.resume();
  return made;
}

/** How loud the music is while somebody is speaking. */
const UNDER = 0.42;
/** Turns the music down under the voice, and slowly up again. */
export function makeRoom(speaking: boolean): void {
  if (!made) return;
  made.music.gain.setTargetAtTime(speaking ? UNDER : 1, made.context.currentTime, speaking ? 0.2 : 0.9);
}
