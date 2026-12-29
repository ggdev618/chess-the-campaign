// The light and colour of every place. Every material reads these, so one change moves the whole picture.
// It is always day: a warm sun, blue light from the sky, and whatever the ground throws back.
import { Color, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { SkyName } from './sky.ts';

const COLORS = ['sun', 'fromSky', 'fromGround', 'haze', 'grassRoot', 'grassMiddle', 'grassTip'] as const;
const NUMBERS = ['sunPower', 'skyPower', 'lantern', 'hazeDepth', 'exposure', 'open', 'outdoors'] as const;

/** `open` is how much sun comes through: 1 is all of it, and less leaves patches of shade. `outdoors` is 1 wherever there is a sky. */
type Mood = Record<(typeof COLORS)[number], string> & Record<(typeof NUMBERS)[number], number> & {
  /** Which way the sun is: degrees to the right of straight ahead, and degrees up. Near to where it is in the photograph. */
  sunAt: [around: number, up: number];
  sky?: SkyName;
  /** How far from the middle things still throw a shadow, in metres. */
  reach: number;
};

const DAY = {
  sun: '#fff0d8', fromSky: '#a9c4ea', fromGround: '#6b6046', haze: '#b9c8d6',
  grassRoot: '#2b3410', grassMiddle: '#6d7c30', grassTip: '#b4b566',
  sunPower: 5.2, skyPower: 1.05, lantern: 0, hazeDepth: 520, exposure: 1, open: 1, outdoors: 1, reach: 12,
};

export const MOODS = {
  /** The ruined gate. */
  gate: { ...DAY, sky: 'gate', sun: '#ffe6c2', sunAt: [-122, 34] },
  // Under the trees: patches of sun on the leaves.
  woods: { ...DAY, sky: 'woods', fromSky: '#a8c0c4', fromGround: '#54502c', sunPower: 6.4, skyPower: 1.0, open: 0, hazeDepth: 190, exposure: 1.15, sunAt: [146, 48] },
  river: { ...DAY, sky: 'river', sunAt: [138, 38] },
  // Open country, with the wheat ripe.
  field: { ...DAY, sky: 'wheat', sun: '#ffe2b4', fromGround: '#8a6c34', grassRoot: '#3a2a0c', grassMiddle: '#a3813f', grassTip: '#dfc68b', sunAt: [-138, 30] },
  camp: { ...DAY, sky: 'camp', sunAt: [-124, 38] },
  village: { ...DAY, sky: 'wheat', sun: '#ffe9c6', fromGround: '#6a5c48', hazeDepth: 620, sunAt: [140, 36] },
  // High up: nothing but wind and distance.
  tower: { ...DAY, sky: 'tower', hazeDepth: 1100, sunAt: [-130, 42] },
  arden: { ...DAY, sky: 'arden', fromGround: '#8a7a5e', sunAt: [140, 44], reach: 24 },
  carrow: { ...DAY, sky: 'carrow', sun: '#fff4e4', fromGround: '#6e675c', sunAt: [-134, 40], reach: 24 },
  // Underground: one shaft of daylight, and whatever light somebody brings.
  dungeon: {
    ...DAY, sun: '#dfe8f4', fromSky: '#5a6472', fromGround: '#1c1814', haze: '#1b2026', grassRoot: '#010101', grassMiddle: '#080a0c', grassTip: '#1c2226',
    sunPower: 5, skyPower: 0.32, lantern: 58, hazeDepth: 22, exposure: 1.15, open: 0, outdoors: 0, sunAt: [126, 51], reach: 9,
  },
} satisfies Record<string, Mood>;
export type MoodName = keyof typeof MOODS;

const START: Mood = MOODS.field;
const color = (name: (typeof COLORS)[number]) => uniform(new Color(START[name]));
const number = (name: (typeof NUMBERS)[number]) => uniform(START[name]);

export const light = {
  sun: color('sun'), fromSky: color('fromSky'), fromGround: color('fromGround'), haze: color('haze'),
  grassRoot: color('grassRoot'), grassMiddle: color('grassMiddle'), grassTip: color('grassTip'),
  sunPower: number('sunPower'), skyPower: number('skyPower'), lantern: number('lantern'), hazeDepth: number('hazeDepth'),
  exposure: number('exposure'), open: number('open'), outdoors: number('outdoors'),
  sunFrom: uniform(new Vector3(0, 1, 0)),
};

/** Seconds, but moving twelve times a second once a scene is holding. */
export const beat = uniform(0);
export const BEATS_PER_SECOND = 12;

export function setLight(name: MoodName): void {
  const mood: Mood = MOODS[name];
  for (const key of COLORS) light[key].value.set(mood[key]);
  for (const key of NUMBERS) light[key].value = mood[key];
  const [around, up] = mood.sunAt.map((degrees) => (degrees * Math.PI) / 180) as [number, number];
  light.sunFrom.value.set(Math.cos(up) * Math.sin(around), Math.sin(up), -Math.cos(up) * Math.cos(around));
}
