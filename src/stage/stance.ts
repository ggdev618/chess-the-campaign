// How people stand, fight and fall. A stance is a list of joint positions, so any two can be blended.
import type { Role } from 'chessops/types';

type Three = [number, number, number];
/** In metres and radians, as the person sees it: +y is up, +z is ahead, and +x is to their left. */
export interface Stance {
  hips: Three;
  hipsTurn: Three;
  /** Pitch, turn and lean of the chest and of the head. */
  chest: Three;
  head: Three;
  /** Where the right hand holds the weapon, and which way the weapon points. */
  grip: Three;
  aim: Three;
  /** The left hand: where the wrist is and which way the hand points, unless it is on the weapon. */
  left: Three;
  leftAim: Three;
  /** Where the right hand goes once it has let go of the weapon. */
  right: Three;
  /** How much the left hand is on the weapon (0 to 1), and how far along it. */
  both: [on: number, along: number];
  feet: [leftX: number, leftY: number, leftZ: number, rightX: number, rightY: number, rightZ: number];
  toes: [left: number, right: number];
  /** How far each heel is lifted: the foot points down (more than 0) or up (less). */
  heels: [left: number, right: number];
  /** Which way the shield faces: turned to the left, and tilted up. */
  shield: [turn: number, tilt: number];
  /** The whole body tipping over from the feet: forward, and to the left. */
  tip: [forward: number, sideways: number];
  /** How far the weapon has slipped out of the hand (0 to 1). Then it lies on the ground, and stays there whatever its owner does. */
  dropped: [number];
}

const EASY: Stance = {
  hips: [0.022, 0.93, 0], hipsTurn: [0.02, 0.1, -0.045], chest: [0.045, -0.07, 0.05], head: [0.16, 0.06, 0.02],
  grip: [-0.4, 1.17, 0.21], aim: [0.045, 1, -0.03], left: [0.3, 0.88, 0.09], leftAim: [-0.05, -1, 0.3], right: [-0.3, 0.88, 0.09], both: [0, 0],
  feet: [0.105, 0.095, -0.02, -0.17, 0.095, 0.12], toes: [0.2, -0.42], heels: [0, 0], shield: [1.1, 0], tip: [0, 0], dropped: [0],
};
const with_ = (from: Stance, change: Partial<Stance>): Stance => ({ ...from, ...change });
const WIDE = { hips: [0, 0.86, 0.02], hipsTurn: [0.06, -0.35, 0], feet: [0.13, 0.095, 0.26, -0.17, 0.095, -0.26], toes: [0.1, -0.75] } satisfies Partial<Stance>;
const LUNGE = { hips: [0, 0.76, 0.24], hipsTurn: [0.16, 0.25, 0], feet: [0.12, 0.095, -0.36, -0.13, 0.095, 0.56], toes: [0.7, 0] } satisfies Partial<Stance>;

export type StanceName = 'stand' | 'carry' | 'guard' | 'point' | 'wind' | 'strike' | 'after' | 'hit' | 'reel' | 'sag' | 'knees' | 'slump' | 'seat' | 'fallen' | 'prone' | 'aside' | 'kneel' | 'yield' | 'bow' | 'still'
  | 'sneak' | 'crouch' | 'draw' | 'lower' | 'light' | 'raise' | 'reach' | 'found' | 'look' | 'sit' | 'hoist' | 'give' | 'comfort' | 'pray' | 'plant';
type Arm = 'spear' | 'staff' | 'sword' | 'long' | 'mace';
export const ARMS: Record<Role, Arm> = { pawn: 'spear', knight: 'sword', bishop: 'staff', rook: 'mace', queen: 'long', king: 'long' };

const HIT = with_(EASY, {
  hips: [0, 0.8, -0.1], hipsTurn: [-0.1, 0, 0.05], chest: [-0.42, 0.3, 0.12], head: [-0.5, 0.2, 0.2],
  grip: [-0.52, 1.2, 0.12], aim: [-0.5, 0.75, 0.2], left: [0.46, 1.25, 0.2], leftAim: [0.5, 0.3, 0.5], feet: [0.13, 0.095, 0.14, -0.15, 0.095, -0.2], shield: [0.9, 0.5],
});
const KNEEL = { hips: [0, 0.53, -0.02], hipsTurn: [0.05, 0, 0], feet: [0.14, 0.095, 0.3, -0.13, 0.13, -0.4], toes: [0.05, -0.1] } satisfies Partial<Stance>;
/** Both knees on the ground. */
const YIELD = { hips: [0, 0.47, -0.05], hipsTurn: [0.05, 0, 0], feet: [0.14, 0.12, -0.43, -0.14, 0.12, -0.43], toes: [0, 0] } satisfies Partial<Stance>;

/** Dying takes a while: they stagger, their knees give way, and they go down in one of three ways. */
const WOUND = { left: [0.05, 1.06, 0.2], leftAim: [-0.9, -0.1, 0.1] } satisfies Partial<Stance>;
const KNEES = with_(EASY, { ...YIELD, chest: [-0.06, 0.1, 0.04], head: [-0.34, 0.1, 0.1], left: [0.04, 0.68, 0.19], leftAim: [-0.9, -0.2, 0.1], right: [-0.3, 0.42, 0.06], dropped: [1] });
const DYING = {
  reel: with_(EASY, { ...WIDE, ...WOUND, hips: [0.02, 0.82, -0.06], hipsTurn: [0.08, 0.15, 0.04], chest: [0.42, 0.12, 0.1], head: [0.3, 0.1, 0.1], grip: [-0.44, 0.84, 0.16], aim: [-0.35, 0.2, 0.9], feet: [0.15, 0.095, 0.18, -0.17, 0.095, -0.24] }),
  sag: with_(EASY, { hips: [0.03, 0.6, -0.1], hipsTurn: [0.15, 0.1, 0.06], chest: [0.5, 0.1, 0.12], head: [0.4, 0.2, 0.1], left: [0.05, 0.84, 0.16], leftAim: [-0.9, -0.2, 0.1], grip: [-0.44, 0.5, 0.16], aim: [-0.5, -0.12, 0.8], feet: [0.17, 0.095, 0.2, -0.18, 0.11, -0.22], toes: [0.3, -0.5], dropped: [0.25] }),
  knees: KNEES,
  slump: with_(KNEES, { hips: [0, 0.42, -0.12], chest: [0.5, 0.05, 0.08], head: [0.62, 0.1, 0.1], left: [0.12, 0.42, 0.2], right: [-0.26, 0.3, 0.2] }),
  // Sitting down hard, with a hand on the ground behind.
  seat: with_(EASY, { hips: [0, 0.17, -0.5], hipsTurn: [-0.35, 0, 0], chest: [-0.28, 0.15, 0.05], head: [0.4, 0.1, 0], left: [0.03, 0.5, -0.36], leftAim: [-0.9, -0.2, 0.1], right: [-0.36, 0.13, -0.82], grip: [-0.4, 0.2, -0.1], feet: [0.17, 0.095, 0.14, -0.15, 0.095, -0.03], toes: [0.35, -0.4], dropped: [1] }),
  // On the back: one knee up, one arm thrown out, and the other hand where it hurt.
  fallen: with_(EASY, { hips: [0, 0.9, 0], hipsTurn: [0, 0.12, 0.04], chest: [0.02, 0.1, 0.09], head: [0.02, 0.7, 0.1], left: [0.04, 1.08, 0.16], leftAim: [-0.9, 0.15, -0.1], right: [-0.62, 1.52, -0.05], feet: [0.2, 0.06, -0.07, -0.2, 0.38, -0.07], toes: [0.8, -0.5], shield: [0.1, 0.1], tip: [-1.52, 0.04], dropped: [1] }),
  // On the face, from the knees.
  prone: with_(EASY, { hips: [0, 0.45, 0], hipsTurn: [0, -0.06, 0], chest: [0.02, -0.1, -0.05], head: [-0.12, 0.95, 0.1], left: [0.42, 0.78, 0.02], leftAim: [0.3, 0.9, 0.05], right: [-0.36, 1.32, 0.02], feet: [0.17, -0.36, -0.08, -0.12, -0.38, -0.03], toes: [0.4, -0.2], tip: [1.5, 0.03], dropped: [1] }),
  // Curled up on one side, from the knees.
  aside: with_(EASY, { hips: [0, 0.44, 0], hipsTurn: [0.35, 0, 0], chest: [0.5, 0.05, 0], head: [0.35, 0.1, -0.1], left: [0.1, 0.78, 0.36], leftAim: [-0.6, 0.2, 0.5], right: [-0.04, 0.68, 0.34], feet: [0.12, 0.1, -0.36, -0.06, 0.16, -0.2], toes: [0.1, 0], tip: [0.04, -1.46], dropped: [1] }),
} satisfies Partial<Record<StanceName, Stance>>;

/** What everybody does the same way, whatever they fight with. */
const SIDE = { grip: [-0.34, 0.84, 0.12], aim: [-0.18, -0.85, 0.5], both: [0, 0] } satisfies Partial<Stance>;
const LOW = { hips: [0, 0.66, -0.04], hipsTurn: [0.2, 0, 0], chest: [0.62, 0, 0], head: [-0.5, 0, 0], feet: [0.13, 0.095, 0.24, -0.13, 0.095, -0.26], toes: [0.1, -0.3], grip: [-0.36, 0.66, 0.24], aim: [-0.06, -0.12, 1], both: [0, 0], left: [0.26, 0.72, 0.42], leftAim: [-0.2, -0.3, 0.9] } satisfies Partial<Stance>;
const SHARED = {
  ...DYING,
  sneak: with_(EASY, LOW),
  crouch: with_(EASY, { ...LOW, hips: [0, 0.48, -0.08], chest: [0.5, 0, 0], head: [-0.42, 0.1, 0], feet: [0.15, 0.095, 0.26, -0.14, 0.13, -0.34], grip: [-0.36, 0.5, 0.26], left: [0.24, 0.5, 0.4] }),
  draw: with_(EASY, { ...WIDE, hipsTurn: [0.02, -0.7, 0], chest: [0.0, -0.95, 0], head: [0.0, 0.92, 0], grip: [-0.1, 1.45, 0.13], aim: [0.1, 0.02, 1], both: [1, 0.58] }),
  lower: with_(EASY, { chest: [0.04, -0.4, 0], head: [0.05, 0.4, 0], grip: [-0.16, 1.05, 0.22], aim: [0.34, -0.62, 0.7], both: [1, 0.52] }),
  light: with_(EASY, { ...SIDE, left: [0.33, 1.02, 0.3], leftAim: [0, -1, 0.25], head: [0.05, 0.1, 0] }),
  raise: with_(EASY, { ...SIDE, left: [0.3, 1.5, 0.4], leftAim: [0, -0.9, 0.4], head: [-0.06, 0.3, 0], chest: [0.02, 0.15, 0] }),
  reach: with_(EASY, { ...KNEEL, ...SIDE, grip: [-0.36, 0.62, 0.0], aim: [-0.1, -0.35, 1], chest: [0.7, 0.1, 0], head: [0.3, 0, 0], left: [0.1, 0.17, 0.56], leftAim: [0, -1, 0.5] }),
  found: with_(EASY, { ...KNEEL, ...SIDE, grip: [-0.36, 0.62, 0.0], aim: [-0.1, -0.35, 1], chest: [0.16, 0, 0], head: [0.55, 0.15, 0], left: [0.1, 0.8, 0.5], leftAim: [-0.8, 0.05, 0.5] }),
  look: with_(EASY, { ...SIDE, left: [0.12, 1.66, 0.24], leftAim: [-1, 0.12, 0.1], head: [-0.04, 0.1, 0], chest: [-0.02, 0, 0] }),
  sit: with_(EASY, { ...SIDE, hips: [0, 0.2, -0.1], hipsTurn: [-0.15, 0, 0], chest: [0.22, 0, 0], head: [0.1, 0.1, 0], feet: [0.15, 0.095, 0.52, -0.13, 0.095, 0.42], toes: [0.25, -0.2], grip: [-0.44, 0.3, 0.2], aim: [-0.5, -0.12, 1], left: [0.2, 0.52, 0.36], leftAim: [-0.4, -0.4, 0.7] }),
  hoist: with_(EASY, { grip: [-0.3, 1.78, 0.08], aim: [0.95, 0.12, 0.5], both: [0, 0], left: [0.42, 1.2, 0.3], leftAim: [0.5, 0, 0.8], head: [0.1, 0, 0] }),
  give: with_(EASY, { ...SIDE, left: [0.1, 1.12, 0.52], leftAim: [-0.1, 0.1, 1], head: [0.2, 0, 0], chest: [0.12, -0.1, 0] }),
  comfort: with_(EASY, { ...SIDE, left: [0.16, 1.42, 0.5], leftAim: [0, 0.1, 1], head: [0.22, 0.1, 0], chest: [0.08, -0.2, 0] }),
  pray: with_(EASY, { ...KNEEL, chest: [0.24, 0, 0], head: [0.66, 0, 0], grip: [-0.02, 1.0, 0.36], aim: [0, 1, 0.02], both: [1, -0.09] }),
  plant: with_(EASY, { ...SIDE, left: [0.2, 1.35, 0.42], leftAim: [0, 0.2, 1], head: [-0.25, 0, 0], chest: [0, 0, 0] }),
} satisfies Partial<Record<StanceName, Stance>>;

const spear: Record<StanceName, Stance> = {
  ...SHARED,
  stand: EASY,
  still: with_(EASY, { head: [0.04, 0, 0] }),
  carry: with_(EASY, { grip: [-0.34, 1.04, 0.16], aim: [0.1, 1, 0.22], head: [0.06, 0, 0], chest: [0.08, 0, 0], hipsTurn: [0.04, 0, 0] }),
  guard: with_(EASY, { ...WIDE, chest: [0.16, -0.5, 0], head: [0.04, 0.35, 0], grip: [-0.24, 0.98, -0.02], aim: [0.18, 0.16, 1], both: [1, 0.52], shield: [0, 0] }),
  point: with_(EASY, { ...WIDE, chest: [0.12, -0.35, 0], head: [0.0, 0.25, 0], grip: [-0.2, 1.22, 0.1], aim: [0.12, 0.06, 1], both: [1, 0.5], shield: [0, 0] }),
  wind: with_(EASY, { ...WIDE, hips: [0, 0.84, -0.12], chest: [0.02, -0.75, 0], head: [0, 0.6, 0], grip: [-0.24, 1.2, -0.32], aim: [0.16, 0.02, 1], both: [1, 0.55], shield: [0.3, 0] }),
  strike: with_(EASY, { ...LUNGE, chest: [0.34, 0.1, 0], head: [-0.16, -0.05, 0], grip: [-0.08, 1.06, 0.62], aim: [0.04, -0.02, 1], both: [1, 0.36], shield: [0.8, 0] }),
  after: with_(EASY, { ...WIDE, chest: [0.3, -0.15, 0], head: [0.36, 0.1, 0], grip: [-0.22, 0.96, 0.2], aim: [0.12, -0.42, 1], both: [1, 0.42], shield: [0.8, 0] }),
  hit: HIT,
  kneel: with_(EASY, { ...KNEEL, chest: [0.18, 0, 0], head: [0.46, 0, 0], grip: [-0.34, 1.02, 0.26], aim: [0.04, 1, 0], left: [0.2, 0.66, 0.24], leftAim: [-0.3, -0.5, 0.8] }),
  yield: with_(EASY, { ...YIELD, chest: [0.3, 0, 0], head: [0.6, 0, 0], left: [0.24, 0.52, 0.22], right: [-0.24, 0.52, 0.22], leftAim: [0, -0.8, 0.5], dropped: [1] }),
  bow: with_(EASY, { chest: [0.16, 0, 0], head: [0.62, 0, 0] }),
};
const OUT = { left: [0.26, 0.92, 0.12], leftAim: [-0.05, -1, 0.35] } satisfies Partial<Stance>;
const sword: Record<StanceName, Stance> = {
  ...spear,
  stand: with_(EASY, { ...OUT, grip: [-0.33, 0.8, 0.12], aim: [-0.16, -0.94, 0.3] }),
  still: with_(EASY, { ...OUT, grip: [-0.33, 0.8, 0.12], aim: [-0.16, -0.94, 0.3], head: [0.02, 0, 0] }),
  carry: with_(EASY, { ...OUT, grip: [-0.34, 0.86, 0.12], aim: [-0.2, -0.75, 0.62], head: [0.06, 0, 0], chest: [0.08, 0, 0], hipsTurn: [0.04, 0, 0], shield: [0.8, 0] }),
  guard: with_(EASY, { ...WIDE, chest: [0.14, -0.3, 0], head: [0.02, 0.22, 0], grip: [-0.24, 1.06, 0.3], aim: [0.2, 0.82, 0.55], left: [0.2, 1.1, 0.36], leftAim: [-0.6, 0.1, 0.6], shield: [0.1, 0] }),
  point: with_(EASY, { ...WIDE, chest: [0.08, 0.15, 0], head: [0, -0.1, 0], grip: [-0.2, 1.26, 0.54], aim: [0.1, 0.03, 1], left: [0.27, 1.02, 0.2], leftAim: [-0.4, 0, 0.8], shield: [0.4, 0] }),
  wind: with_(EASY, { ...WIDE, hips: [0, 0.87, -0.05], chest: [-0.14, -0.45, 0], head: [0.05, 0.4, 0], grip: [-0.28, 1.62, -0.04], aim: [0.14, 0.62, -0.78], left: [0.22, 1.14, 0.34], leftAim: [-0.6, 0.1, 0.6], shield: [0.1, 0] }),
  strike: with_(EASY, { ...LUNGE, chest: [0.42, 0.35, 0], head: [-0.2, -0.25, 0], grip: [0.02, 0.98, 0.72], aim: [0.42, -0.3, 0.86], left: [0.34, 0.98, 0.1], leftAim: [0.3, -0.4, 0.4], shield: [0.7, 0] }),
  after: with_(EASY, { ...WIDE, ...OUT, chest: [0.18, 0.1, 0], head: [0.42, 0, 0], grip: [-0.24, 0.82, 0.28], aim: [0.1, -0.8, 0.6], shield: [0.7, 0] }),
  pray: with_(EASY, { ...KNEEL, chest: [0.24, 0, 0], head: [0.66, 0, 0], grip: [-0.02, 0.96, 0.36], aim: [0, -1, 0.02], both: [1, 0.03] }),
  kneel: with_(EASY, { ...KNEEL, chest: [0.2, 0, 0], head: [0.46, 0, 0], grip: [-0.12, 0.98, 0.34], aim: [0, -1, 0.05], left: [0.2, 0.66, 0.24], leftAim: [-0.3, -0.5, 0.8] }),
};
const long: Record<StanceName, Stance> = {
  ...sword,
  // Both hands on the pommel, the point on the ground.
  stand: with_(EASY, { grip: [-0.02, 1.06, 0.3], aim: [0.01, -1, 0.04], both: [1, -0.1], head: [0.1, 0.05, 0] }),
  still: with_(EASY, { grip: [-0.02, 1.06, 0.3], aim: [0.01, -1, 0.04], both: [1, -0.1], head: [0, 0, 0], chest: [0.0, 0, 0], hipsTurn: [0, 0, 0] }),
  bow: with_(EASY, { grip: [-0.02, 1.06, 0.3], aim: [0.01, -1, 0.04], both: [1, -0.1], head: [0.62, 0, 0], chest: [0.14, 0, 0] }),
  guard: with_(EASY, { ...WIDE, chest: [0.12, -0.3, 0], head: [0.02, 0.22, 0], grip: [-0.1, 1.04, 0.36], aim: [0.14, 0.8, 0.6], both: [1, -0.13] }),
  point: with_(EASY, { ...WIDE, chest: [0.12, 0.05, 0], head: [0, 0, 0], grip: [-0.06, 1.2, 0.46], aim: [0.05, 0.05, 1], both: [1, -0.13] }),
  wind: with_(EASY, { ...WIDE, hips: [0, 0.88, -0.05], chest: [-0.18, -0.3, 0], head: [0.1, 0.25, 0], grip: [-0.12, 1.66, 0.02], aim: [0.12, 0.5, -0.86], both: [1, -0.13] }),
  strike: with_(EASY, { ...LUNGE, chest: [0.5, 0.15, 0], head: [-0.24, -0.1, 0], grip: [0.02, 0.92, 0.68], aim: [0.2, -0.28, 0.94], both: [1, -0.13] }),
  after: with_(EASY, { ...WIDE, chest: [0.2, 0, 0], head: [0.42, 0, 0], grip: [-0.12, 0.86, 0.36], aim: [0.12, -0.8, 0.6], both: [1, -0.13] }),
};
// A tower shield rests on the ground beside its owner, or stands in front.
const mace: Record<StanceName, Stance> = Object.fromEntries(Object.entries(sword).map(([name, one]) => [name, with_(one, {
  ...(['stand', 'still', 'bow', 'carry'].includes(name) && { left: [0.3, 0.9, 0.24], leftAim: [-0.2, -0.3, 0.9], shield: [0.5, 0] }),
  ...(['guard', 'point', 'wind'].includes(name) && { left: [0.16, 0.98, 0.4], leftAim: [-0.5, 0, 0.8], shield: [0, 0] }),
})])) as Record<StanceName, Stance>;

export const STANCES: Record<Arm, Record<StanceName, Stance>> = { spear, staff: spear, sword, long, mace };

// In the saddle. The legs are long and nearly straight, the reins are in the left hand, and a blow comes from above.
const SEAT = with_(EASY, {
  hips: [0, 1.5, -0.13], hipsTurn: [0, 0, 0], chest: [0.02, 0, 0], head: [0.05, 0, 0], grip: [-0.36, 1.58, 0.26], aim: [-0.06, 1, 0.16], left: [0.17, 1.56, 0.3], leftAim: [-0.5, -0.25, 0.9],
  feet: [0.42, 0.79, 0.1, -0.42, 0.79, 0.1], toes: [0.35, -0.35], heels: [-0.12, -0.12], shield: [1.25, 0.05],
});
const FORWARD = { hips: [0, 1.54, -0.06], chest: [0.3, -0.12, 0], head: [-0.18, 0.1, 0], left: [0.15, 1.6, 0.42] } satisfies Partial<Stance>;
const saddle: Record<StanceName, Stance> = {
  ...sword,
  stand: SEAT, still: with_(SEAT, { head: [0.02, 0, 0] }), bow: with_(SEAT, { chest: [0.16, 0, 0], head: [0.6, 0, 0], grip: [-0.36, 1.5, 0.22] }), look: with_(SEAT, { head: [-0.05, 0.4, 0], chest: [0, 0.2, 0] }),
  carry: with_(SEAT, { ...FORWARD, chest: [0.16, -0.05, 0], head: [-0.06, 0.05, 0] }),
  point: with_(SEAT, { ...FORWARD, grip: [-0.34, 1.86, 0.5], aim: [0.05, 0.02, 1] }),
  guard: with_(SEAT, { chest: [0.06, -0.15, 0], head: [0.02, 0.15, 0], grip: [-0.36, 1.86, 0.24], aim: [0.14, 0.9, 0.3], left: [0.2, 1.68, 0.34], shield: [0.7, 0] }),
  wind: with_(SEAT, { chest: [-0.1, -0.35, 0.06], head: [0.12, 0.1, 0], grip: [-0.44, 2.2, -0.04], aim: [-0.05, 0.62, -0.72] }),
  strike: with_(SEAT, { hips: [-0.04, 1.49, -0.08], chest: [0.42, 0.3, -0.22], head: [0.12, -0.45, -0.1], grip: [-0.52, 1.5, 0.5], aim: [-0.34, -0.42, 0.82] }),
  after: with_(SEAT, { chest: [0.14, -0.1, -0.05], head: [0.3, -0.3, 0], grip: [-0.46, 1.4, 0.14], aim: [-0.12, -0.8, 0.45] }),
  hit: with_(SEAT, { hips: [0.02, 1.52, -0.17], chest: [-0.5, 0.25, 0.2], head: [-0.4, 0.2, 0.2], grip: [-0.62, 1.8, 0.0], aim: [-0.6, 0.6, 0.1], left: [0.5, 1.9, 0.2], leftAim: [0.6, 0.4, 0.4], shield: [0.9, 0.5] }),
};
/** `left` is for an enemy on the other side of the horse, where a blow has to come across its neck. */
export const RIDING: Record<'right' | 'left', Record<StanceName, Stance>> = {
  right: saddle,
  left: {
    ...saddle,
    wind: with_(saddle.wind, { chest: [-0.06, 0.1, 0.02], head: [0.12, 0.35, 0], grip: [-0.2, 2.22, 0.06], aim: [-0.35, 0.72, -0.5] }),
    strike: with_(saddle.strike, { hips: [0.03, 1.49, -0.08], chest: [0.42, 0.55, 0.2], head: [0.12, 0.1, 0.1], grip: [0.24, 1.58, 0.6], aim: [0.55, -0.42, 0.7], left: [0.3, 1.5, 0.12] }),
  },
};
/** Fighting somebody on a horse from the ground, everything points up. */
export const upward = (stance: Stance): Stance => with_(stance, {
  grip: [stance.grip[0], stance.grip[1] + 0.14, stance.grip[2] - 0.06], aim: [stance.aim[0], stance.aim[1] + 0.62 * Math.max(0, stance.aim[2]), stance.aim[2]], head: [stance.head[0] - 0.3, stance.head[1], stance.head[2]],
});
