// The light and colour of the battlefield. Every material reads these, so one change moves the whole picture.
import { Color, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';

const COLORS = [
  'skyHigh', 'skyLow', 'glow', 'cloudLit', 'cloudDark', 'sun', 'fromSky', 'fromGround', 'haze',
  'grassRoot', 'grassMiddle', 'grassTip', 'shadows', 'highlights',
] as const;
const NUMBERS = ['sunPower', 'skyPower', 'clouds', 'lantern', 'hazeDepth', 'exposure', 'open'] as const;

/** `open` is how much moonlight falls outside the pool in the middle. */
type Mood = Record<(typeof COLORS)[number], string> & Record<(typeof NUMBERS)[number], number> & {
  /** Which way the main light comes from: right, up, toward the camera's usual side. */
  sunFrom: [number, number, number];
};

export const MOODS = {
  storm: {
    skyHigh: '#0e1d30', skyLow: '#2b4c60', glow: '#7f9ca3', cloudLit: '#a7bfc6', cloudDark: '#1b3143',
    sun: '#fff3d8', fromSky: '#6d93ad', fromGround: '#4f5423', haze: '#3f5d6d',
    grassRoot: '#141707', grassMiddle: '#6a6a24', grassTip: '#d0bd6c', shadows: '#0b1a2b', highlights: '#fff6df',
    sunPower: 3.4, skyPower: 1.1, clouds: 0.5, lantern: 3.5, hazeDepth: 230, exposure: 1, open: 0,
    sunFrom: [-0.62, 0.62, 0.5],
  },
  dawn: {
    skyHigh: '#2f4f86', skyLow: '#b98a86', glow: '#ffcf86', cloudLit: '#ffd6a6', cloudDark: '#6f6089',
    sun: '#ffc98a', fromSky: '#8a94c4', fromGround: '#7a5a20', haze: '#a98593',
    grassRoot: '#33230a', grassMiddle: '#a87c24', grassTip: '#ffd673', shadows: '#241c3d', highlights: '#fff0c8',
    sunPower: 4.2, skyPower: 1.35, clouds: 0.46, lantern: 3, hazeDepth: 300, exposure: 1, open: 0,
    sunFrom: [0.72, 0.3, -0.42],
  },
  dusk: {
    skyHigh: '#0b1445', skyLow: '#2f3a8c', glow: '#e8806a', cloudLit: '#a98fc0', cloudDark: '#171c4d',
    sun: '#9da6ff', fromSky: '#4a4fa8', fromGround: '#1c1a3c', haze: '#2f3478',
    grassRoot: '#07081a', grassMiddle: '#343a6b', grassTip: '#8f86b0', shadows: '#0c0b33', highlights: '#ffe9d0',
    sunPower: 1.9, skyPower: 0.85, clouds: 0.5, lantern: 17, hazeDepth: 170, exposure: 1.1, open: 0,
    sunFrom: [-0.6, 0.7, -0.25],
  },
  // Moonlight and one lantern: true black, violet stone, and very little that is bright.
  night: {
    skyHigh: '#0a0d2c', skyLow: '#2b2f6e', glow: '#5a5cae', cloudLit: '#7f86d6', cloudDark: '#0e1030',
    sun: '#8f98ff', fromSky: '#4d4fb4', fromGround: '#120c1c', haze: '#34377e',
    grassRoot: '#010203', grassMiddle: '#0b1713', grassTip: '#33503f', shadows: '#000000', highlights: '#ffffff',
    sunPower: 11, skyPower: 0.4, clouds: 0.4, lantern: 40, hazeDepth: 42, exposure: 1, open: 0,
    sunFrom: [-0.5, 0.72, 0.52],
  },
  // Under the trees: colder and greener, with mist close behind.
  woods: {
    skyHigh: '#0b1a30', skyLow: '#2c4f6e', glow: '#4f7f98', cloudLit: '#86a9c4', cloudDark: '#0e1c2e',
    sun: '#a3bdf5', fromSky: '#46669c', fromGround: '#0f1410', haze: '#2c4a66',
    grassRoot: '#010302', grassMiddle: '#0b1713', grassTip: '#33503f', shadows: '#000000', highlights: '#ffffff',
    sunPower: 10, skyPower: 0.42, clouds: -0.6, lantern: 40, hazeDepth: 20, exposure: 1.05, open: 0,
    sunFrom: [0.42, 0.75, 0.55],
  },
  // By the water: the brightest and bluest.
  river: {
    skyHigh: '#0a1230', skyLow: '#35487c', glow: '#7f93cc', cloudLit: '#a3b2e2', cloudDark: '#121a3c',
    sun: '#a9b6ff', fromSky: '#5463b0', fromGround: '#10111c', haze: '#4a5c94',
    grassRoot: '#010203', grassMiddle: '#0b1713', grassTip: '#33503f', shadows: '#000000', highlights: '#ffffff',
    sunPower: 10, skyPower: 0.45, clouds: 0.36, lantern: 38, hazeDepth: 48, exposure: 1.05, open: 0,
    sunFrom: [-0.55, 0.66, 0.5],
  },
  // Open country, with the wheat pale under the moon.
  field: {
    skyHigh: '#0c0e30', skyLow: '#3d3a78', glow: '#8a78b8', cloudLit: '#a09ae0', cloudDark: '#131232',
    sun: '#a8a6ff', fromSky: '#5552b4', fromGround: '#1a1216', haze: '#47437f',
    grassRoot: '#060403', grassMiddle: '#4e3d1e', grassTip: '#c9a865', shadows: '#000000', highlights: '#ffffff',
    sunPower: 9, skyPower: 0.45, clouds: 0.46, lantern: 38, hazeDepth: 95, exposure: 1, open: 0,
    sunFrom: [-0.6, 0.6, 0.5],
  },
  // The commander's camp: hardly any moon, and a fire.
  camp: {
    skyHigh: '#07091c', skyLow: '#23264e', glow: '#3d3f72', cloudLit: '#5c5f94', cloudDark: '#0b0c20',
    sun: '#8b93dd', fromSky: '#3f4480', fromGround: '#1a0f0c', haze: '#26284a',
    grassRoot: '#020202', grassMiddle: '#0c0c10', grassTip: '#2c2c36', shadows: '#000000', highlights: '#ffffff',
    sunPower: 12, skyPower: 0.6, clouds: 0.34, lantern: 40, hazeDepth: 34, exposure: 1.05, open: 0,
    sunFrom: [0.25, 0.6, 0.76],
  },
  // Where the houses were burned: smoky violet, with something still glowing.
  village: {
    skyHigh: '#0d0c2a', skyLow: '#45366a', glow: '#8a5f8f', cloudLit: '#9a86c8', cloudDark: '#141030',
    sun: '#a9a2f5', fromSky: '#524aa0', fromGround: '#1e1213', haze: '#4a3b6c',
    grassRoot: '#040303', grassMiddle: '#17141a', grassTip: '#3a3440', shadows: '#000000', highlights: '#ffffff',
    sunPower: 11, skyPower: 0.5, clouds: 0.42, lantern: 40, hazeDepth: 36, exposure: 1.05, open: 0,
    sunFrom: [-0.55, 0.62, 0.55],
  },
  // High up: nothing but moon, wind and distance.
  tower: {
    skyHigh: '#090d2e', skyLow: '#3b4384', glow: '#8d83c4', cloudLit: '#a5a8ea', cloudDark: '#121436',
    sun: '#aeb2ff', fromSky: '#5a5cc0', fromGround: '#141022', haze: '#454a8c',
    grassRoot: '#020303', grassMiddle: '#1c2322', grassTip: '#4d5a4e', shadows: '#000000', highlights: '#ffffff',
    sunPower: 12, skyPower: 0.5, clouds: 0.46, lantern: 38, hazeDepth: 120, exposure: 1.05, open: 0,
    sunFrom: [-0.5, 0.6, 0.62],
  },
  // The palace of Arden: moonlight on pale stone, and gold in every window.
  arden: {
    skyHigh: '#0b0e30', skyLow: '#3d3f80', glow: '#8f82c0', cloudLit: '#a5a2e4', cloudDark: '#121334',
    sun: '#b3b4ff', fromSky: '#5d5dbc', fromGround: '#2a1d18', haze: '#3f4286',
    grassRoot: '#020303', grassMiddle: '#141a1c', grassTip: '#39473f', shadows: '#000000', highlights: '#ffffff',
    sunPower: 8, skyPower: 0.5, clouds: 0.4, lantern: 34, hazeDepth: 75, exposure: 1.05, open: 0.75,
    sunFrom: [-0.52, 0.62, 0.6],
  },
  // The palace of Carrow: black stone with a cold edge, and open fires.
  carrow: {
    skyHigh: '#070a1e', skyLow: '#2a3058', glow: '#565c8c', cloudLit: '#7d84b4', cloudDark: '#0b0d22',
    sun: '#a5b0ee', fromSky: '#4a5290', fromGround: '#24150d', haze: '#2b3158',
    grassRoot: '#020202', grassMiddle: '#0c0c10', grassTip: '#2c2c36', shadows: '#000000', highlights: '#ffffff',
    sunPower: 13, skyPower: 0.7, clouds: 0.36, lantern: 46, hazeDepth: 62, exposure: 1.1, open: 0.75,
    sunFrom: [0.5, 0.6, 0.62],
  },
  // Underground: one shaft of moonlight, and whatever light you bring.
  dungeon: {
    skyHigh: '#02030a', skyLow: '#0a1020', glow: '#101a30', cloudLit: '#6f86b8', cloudDark: '#03040a',
    sun: '#7fa0ea', fromSky: '#34508c', fromGround: '#0a0c14', haze: '#101c34',
    grassRoot: '#010101', grassMiddle: '#080a0c', grassTip: '#1c2226', shadows: '#000000', highlights: '#ffffff',
    sunPower: 6, skyPower: 0.42, clouds: -1, lantern: 58, hazeDepth: 15, exposure: 1.1, open: 0,
    sunFrom: [0.5, 0.78, 0.36],
  },
} satisfies Record<string, Mood>;
export type MoodName = keyof typeof MOODS;

const START: Mood = MOODS.storm;
const color = (name: (typeof COLORS)[number]) => uniform(new Color(START[name]));
const number = (name: (typeof NUMBERS)[number]) => uniform(START[name]);

export const light = {
  skyHigh: color('skyHigh'), skyLow: color('skyLow'), glow: color('glow'),
  cloudLit: color('cloudLit'), cloudDark: color('cloudDark'), sun: color('sun'),
  fromSky: color('fromSky'), fromGround: color('fromGround'), haze: color('haze'),
  grassRoot: color('grassRoot'), grassMiddle: color('grassMiddle'), grassTip: color('grassTip'),
  shadows: color('shadows'), highlights: color('highlights'),
  sunPower: number('sunPower'), skyPower: number('skyPower'), clouds: number('clouds'),
  lantern: number('lantern'), hazeDepth: number('hazeDepth'), exposure: number('exposure'), open: number('open'),
  sunFrom: uniform(new Vector3(...START.sunFrom).normalize()),
};

/** Seconds, but moving twelve times a second, so the world moves like drawn animation. */
export const beat = uniform(0);
export const BEATS_PER_SECOND = 12;

const target = new Color();
const from = new Vector3();
/** Moves the light toward a mood. `share` of 1 goes all the way at once. */
export function moveLight(name: MoodName, share = 1): void {
  const mood: Mood = MOODS[name];
  for (const key of COLORS) light[key].value.lerp(target.set(mood[key]), share);
  for (const key of NUMBERS) light[key].value += (mood[key] - light[key].value) * share;
  light.sunFrom.value.lerp(from.set(...mood.sunFrom).normalize(), share).normalize();
}
