// How people move from one stance to the next: with real steps, and with weight.
import gaits from './gaits.json' with { type: 'json' };
import type { Stance } from './stance.ts';

const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
type Three = [number, number, number];

// Steps. Each gait is one whole cycle of somebody who was recorded (tools/fetch-motion.ts), from slow to fast.
const LONGEST = 1.3;
/** Which two gaits are nearest to this speed, how far from the first to the second, and how long a whole cycle is, in metres. */
export function paceOf(speed: number): { slow: number; quick: number; share: number; stretch: number; stride: number } {
  const last = gaits.length - 1;
  let quick = gaits.findIndex((one) => one.speed > speed);
  if (quick < 0) quick = last;
  const slow = Math.max(0, quick - 1);
  const [a, b] = [gaits[slow]!, gaits[quick]!];
  const share = a === b ? 0 : clamp((speed - a.speed) / (b.speed - a.speed));
  // Slower than the slowest are shorter steps, and faster than the fastest are longer ones.
  const stretch = speed < gaits[0]!.speed ? mix(0.5, 1, clamp(speed / gaits[0]!.speed)) : clamp(1 + (speed / gaits[last]!.speed - 1) * 0.6, 1, LONGEST);
  return { slow, quick, share, stretch, stride: mix(a.stride, b.stride, share) * stretch };
}
function sample(gait: number, phase: number): number[] {
  const { rows } = gaits[gait]!;
  const at = (((phase % 1) + 1) % 1) * rows.length;
  const i = Math.floor(at);
  const t = at - i;
  const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => rows[(i + k + rows.length) % rows.length]!) as [number[], number[], number[], number[]];
  // A curve through all four, so that nothing changes direction with a jerk.
  return p1.map((b, k) => { const [a, c, d] = [p0[k]!, p2[k]!, p3[k]!]; return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); });
}

export interface Walk { phase: number; /** How fully they are on the move, from 0 to 1. */ much: number; speed: number; /** Going backwards. */ back?: boolean }
/** Puts somebody through their steps, and keeps what their stance says about their arms and how low they are. */
export function walking(stance: Stance, { phase, much, speed, back = false }: Walk): Stance {
  if (much <= 0) return stance;
  const { slow, quick, share, stretch } = paceOf(speed);
  const [a, b] = [sample(slow, phase), sample(quick, phase)];
  const row = a.map((n, k) => mix(n, b[k]!, share));
  const at = (k: number) => row[k]!;
  const [low, bent] = [Math.max(0, 0.84 - stance.hips[1]), smooth((0.84 - stance.hips[1]) / 0.14)];
  const running = smooth((speed - 1.7) / 1.5);
  const way = back ? -1 : 1;
  /** Bent low, the feet don't come up as far. */
  const lift = 1 - bent * 0.35;
  const foot = (k: number): Three => [at(k) * 1.12, 0.095 + Math.max(0, at(k + 1) - 0.095) * lift, at(k + 2) * stretch * way];
  const [left, right] = [foot(12), foot(15)];
  // Armour is heavy and stiff: less sway than in a track suit, and the weapon arm is held.
  const swing = (k: number, free: number): Three => [0, (at(k + 1) + 0.47) * 0.35 * free, at(k + 2) * free * way];
  const [leftArm, rightArm] = [swing(22, 0.8), swing(25, 0.35)];
  const onFoot: Stance = {
    ...stance,
    // The knees never lock.
    hips: [at(0) * 0.8, Math.min(0.925, at(1) - 0.055) - low, at(2)],
    hipsTurn: [at(3) * 0.7 + 0.02 + running * 0.05 + bent * stance.hipsTurn[0], at(4), at(5) * 0.8],
    chest: [mix(stance.chest[0] * 0.5, stance.chest[0], bent) + at(6) + 0.03 + running * 0.05, stance.chest[1] * 0.6 + at(7) * way, at(8) * 0.7],
    head: [stance.head[0] - (at(6) + running * 0.05) * 0.5, stance.head[1] * 0.8 - at(7) * way * 0.7, -at(8) * 0.4],
    feet: [...left, ...right], toes: [at(18) * 0.6, at(19) * 0.6], heels: [at(20) * way, at(21) * way],
    left: stance.left.map((n, i) => n + leftArm[i]!) as Three,
    grip: stance.grip.map((n, i) => n + rightArm[i]! + (i === 1 ? (at(1) - 0.98) * 0.8 : 0)) as Three,
    // Nobody runs with the point of their sword on the ground.
    aim: stance.aim[1] < -0.3 ? stance.aim.map((n, i) => mix(n, [-0.32, -0.3, 0.9][i]!, running * 0.85)) as Three : stance.aim,
  };
  return blend(stance, onFoot, much);
}

export function blend(from: Stance, to: Stance, share: number): Stance {
  if (share <= 0) return from;
  if (share >= 1) return to;
  const mixed: Record<string, number[]> = {};
  for (const key of Object.keys(from) as (keyof Stance)[]) mixed[key] = from[key].map((n, i) => n + ((to[key] as number[])[i]! - n) * share);
  return mixed as unknown as Stance;
}

// Weight. Every part of the body is drawn to where the stance wants it, some quickly and some late, the way a push travels
// from the hips to the hands. `quick` is how often it could swing in a second, and `calm` how little it swings past (1 is not at all).
const PULL: Record<keyof Stance, [quick: number, calm: number]> = {
  hips: [2.7, 0.92], hipsTurn: [2.7, 0.9], chest: [2.4, 0.78], head: [1.9, 0.8],
  grip: [3.1, 0.74], aim: [2.7, 0.62], left: [2.5, 0.72], leftAim: [2.4, 0.75], right: [2.4, 0.75], both: [5, 1],
  feet: [3.6, 1], toes: [3, 1], heels: [4, 1], shield: [2.6, 0.72], tip: [4.2, 1], dropped: [9, 1],
};
const KEYS = Object.keys(PULL) as (keyof Stance)[];
/** Everything arrives a little late, so everything is asked for this much earlier. A blow still lands when it is said to. */
export const EARLY = 0.085;
const STEP = 1 / 120;
/** The left foot goes first, and the right one follows. */
const SECOND = 0.45;

export class Body {
  private readonly now: Record<string, number[]> = {};
  private readonly rate: Record<string, number[]> = {};
  private time: number | undefined;

  /** Where they are at this moment, when `wanted` says where they should be at any other. */
  at(time: number, wanted: (time: number) => Stance): Stance {
    const since = this.time === undefined ? Infinity : time - this.time;
    if (since < 0 || since > 0.4) {
      // Somewhere else in the scene: as they would be if it had been playing for a while.
      this.settle(wanted(time - 1.5 + EARLY));
      for (let t = time - 1.5; t < time; t += STEP) this.move(wanted(t + EARLY), STEP);
    } else {
      const steps = Math.max(1, Math.round(since / STEP));
      for (let i = 1; i <= steps && since > 0; i++) this.move(wanted(this.time! + (since * i) / steps + EARLY), since / steps);
    }
    this.time = time;
    return this.stance();
  }
  private settle(stance: Stance): void {
    for (const key of KEYS) { this.now[key] = [...stance[key]]; this.rate[key] = stance[key].map(() => 0); }
  }
  private move(to: Stance, dt: number): void {
    for (const key of KEYS) {
      const [quick, calm] = PULL[key];
      const [now, rate, goal] = [this.now[key]!, this.rate[key]!, to[key] as number[]];
      for (let i = 0; i < now.length; i++) {
        const late = (key === 'feet' && i > 2) || ((key === 'toes' || key === 'heels') && i > 0);
        const w = 2 * Math.PI * quick * (late ? 1 - SECOND * 0.5 : 1);
        rate[i] = (rate[i]! + (goal[i]! - now[i]!) * w * w * dt) / (1 + 2 * calm * w * dt);
        now[i] = now[i]! + rate[i]! * dt;
      }
    }
  }
  private stance(): Stance {
    const now = Object.fromEntries(KEYS.map((key) => [key, [...this.now[key]!]])) as unknown as Stance;
    const flat = 1 - clamp((Math.abs(now.tip[0]) + Math.abs(now.tip[1])) * 4);
    // A foot that goes somewhere else is picked up, and not pushed along the ground.
    for (const k of [0, 3]) {
      const pace = Math.hypot(this.rate.feet![k]!, this.rate.feet![k + 2]!);
      const lift = smooth(pace / 1.1) * 0.075 * flat;
      now.feet[k + 1] = Math.max(now.feet[k + 1]!, 0.095 * flat + lift);
      now.heels[k / 3] = now.heels[k / 3]! + lift * 3.2;
    }
    now.dropped[0] = clamp(now.dropped[0]);
    now.both[0] = clamp(now.both[0]);
    return now;
  }
}

/** Nobody stands quite still: they shift their weight, breathe, and look about. No two of them do it together. */
export function alive(stance: Stance, time: number, own: number, much: number): Stance {
  if (much <= 0) return stance;
  const wave = (every: number, k: number) => Math.sin((time * 2 * Math.PI) / every + own * (3.1 + k) + k * 1.7);
  const lean = (wave(7.3, 1) * 0.6 + wave(11.9, 2) * 0.4) * much;
  const drift = (wave(5.1, 3) * 0.5 + wave(8.7, 4) * 0.5) * much;
  const breath = wave(4.1, 5) * much;
  // Looking somewhere else for a while, and back again.
  const glance = (smooth(wave(13.7, 6) * 3 - 1.6) - smooth(wave(17.3, 7) * 3 - 1.7)) * much;
  const add = <T extends number[]>(to: T, ...by: number[]) => to.map((n, i) => n + (by[i] ?? 0)) as T;
  return {
    ...stance,
    hips: add(stance.hips, lean * 0.02, -Math.abs(lean) * 0.005, drift * 0.01),
    hipsTurn: add(stance.hipsTurn, 0, drift * 0.03, lean * 0.03),
    chest: add(stance.chest, breath * 0.012 + drift * 0.012, drift * 0.035, -lean * 0.026),
    head: add(stance.head, breath * -0.008 + glance * 0.03, glance * 0.34 + drift * 0.03, -lean * 0.02),
    grip: add(stance.grip, lean * 0.006, breath * 0.005, 0),
    aim: add(stance.aim, lean * 0.012, 0, drift * 0.012),
    left: add(stance.left, lean * 0.008, breath * 0.006, drift * 0.012),
  };
}
