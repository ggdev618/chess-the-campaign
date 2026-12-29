// Plays one person's part in a shot.
import type { Part } from './shots.ts';
import type { Soldier } from './soldier.ts';
import { alive, blend, Body, paceOf, walking } from './motion.ts';
import { Matrix4, Vector3 } from 'three/webgpu';
import { strideOf } from './horse.ts';
import { ARMS, RIDING, STANCES, upward, type Stance } from './stance.ts';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
/** Quickly up to speed, then steady, then quickly to a stop. */
const travel = (much: number) => {
  const p = clamp(much);
  const a = 0.16;
  const top = 1 / (1 - a);
  if (p < a) return (top * p * p) / (2 * a);
  if (p > 1 - a) return 1 - (top * (1 - p) ** 2) / (2 * a);
  return top * (p - a / 2);
};
/** The short way round. */
const turnTo = (from: number, to: number, share: number) => from + (Math.atan2(Math.sin(to - from), Math.cos(to - from))) * share;

/** What somebody on foot does upward, against somebody on a horse. */
const AIMED = new Set(['guard', 'point', 'wind', 'strike']);
const TICK = 1 / 60;
/** Nobody starts or stops at once: where they are is evened out over this long, in seconds. */
const GIVE = 0.13;
/** A turn on the spot is made of steps too: one radian counts as this many metres. */
const PIVOT = 0.4;

export class Actor {
  readonly soldier: Soldier;
  readonly part: Part;
  private readonly floor: (x: number, z: number) => number;
  private readonly stances: (typeof STANCES)['spear'];
  private readonly own: number;
  private readonly body = new Body();
  /** How far through their steps they are at every moment from the start, `TICK` apart. */
  private readonly steps: number[] = [0];
  /** When they are put somewhere else, hidden by a cut. */
  private readonly jumps: number[];

  constructor(soldier: Soldier, part: Part, floor: (x: number, z: number) => number, own: number) {
    this.soldier = soldier;
    this.part = part;
    this.floor = floor;
    this.own = own;
    this.stances = STANCES[ARMS[part.person.role]];
    this.jumps = part.steps.flatMap(({ jump, from }) => (jump ? [from] : []));
    soldier.wear(part.person.ribbon);
  }

  private planned(time: number): [x: number, z: number] {
    const { part } = this;
    let [x, z] = part.at;
    for (const { from, over, to, steady, jump } of part.steps) {
      if (!to || time <= from) continue;
      if (jump) { [x, z] = to; continue; }
      const share = (steady ? clamp : travel)((time - from) / over);
      [x, z] = [x + (to[0] - x) * share, z + (to[1] - z) * share];
    }
    return [x, z];
  }
  private where(time: number): { x: number; z: number } {
    // Never evened out across a cut.
    const reach = Math.max(0, Math.min(GIVE, ...this.jumps.map((jump) => (time > jump ? time - jump - 1e-4 : jump - time))));
    let [x, z, all] = [0, 0, 0];
    for (let i = -3; i <= 3; i++) {
      const [a, b] = this.planned(time + (reach * i) / 3);
      const much = 4 - Math.abs(i);
      x += a * much; z += b * much; all += much;
    }
    return { x: x / all, z: z / all };
  }
  private facing(time: number): number {
    let { face } = this.part;
    for (const step of this.part.steps) if (step.face !== undefined && time > step.from) face = turnTo(face, step.face, smooth(clamp((time - step.from) / step.over)));
    return face;
  }
  private stance(time: number): Stance {
    const { rides, thrown = Infinity, up } = this.part;
    // Whatever begins before they lose the saddle is done in the saddle.
    const from = (step: number) => (rides && step < thrown ? RIDING[rides] : this.stances);
    const lifted = (stance: Stance) => (up ? upward(stance) : stance);
    let stance = from(-1)[this.part.stance];
    for (const step of this.part.steps) {
      if (time <= step.from || !step.stance) continue;
      const p = clamp((time - step.from) / step.over);
      const next = from(step.from)[step.stance];
      stance = blend(stance, up && AIMED.has(step.stance) ? lifted(next) : next, step.hard ? p * p : smooth(p));
    }
    return stance;
  }
  /** How fast they go, how fast they turn, and whether they are going backwards. */
  private pace(time: number): { speed: number; turning: number; back: boolean } {
    let [from, to] = [time - 1 / 20, time + 1 / 20];
    // Somebody who has just been put somewhere else is judged by where they go next.
    for (const jump of this.jumps) if (jump >= from && jump < to) { if (time > jump) from = jump + 1e-3; else to = jump; }
    const [a, b, long] = [this.where(from), this.where(to), Math.max(1e-3, to - from)];
    const face = this.facing(time);
    const [x, z] = [(b.x - a.x) / long, (b.z - a.z) / long];
    return { speed: Math.hypot(x, z), turning: Math.abs(this.facing(to) - this.facing(from)) / long, back: x * Math.sin(face) + z * Math.cos(face) < -0.05 };
  }
  /** How hard the air pulls at somebody's clothes: from the front, and round them as they turn. */
  private pull(time: number): [ahead: number, aside: number] {
    const { speed, back } = this.pace(time);
    return [back ? 0 : speed, Math.max(-0.7, Math.min(0.7, ((this.facing(time - 0.08) - this.facing(time + 0.08)) / 0.16) * 0.3))];
  }
  /** Steps are counted by how far somebody has really gone, so that a foot on the ground stays where it is. */
  private phase(time: number): number {
    const { steps } = this;
    const at = clamp(time / 600) * 600 / TICK;
    while (steps.length <= at + 1) {
      const { speed, turning, back } = this.pace((steps.length - 0.5) * TICK);
      const going = speed + (speed < 0.5 ? turning * PIVOT : 0);
      const ridden = this.mounted((steps.length - 0.5) * TICK);
      steps.push(steps.at(-1)! + ((back ? -1 : 1) * going * TICK) / (ridden ? strideOf(going) : paceOf(going).stride));
    }
    const i = Math.floor(at);
    return steps[i]! + (steps[i + 1]! - steps[i]!) * (at - i) + this.own * 0.37;
  }

  private mounted(time: number): boolean { return !!this.part.rides && time < (this.part.thrown ?? Infinity); }
  private readonly seat = new Matrix4();
  private readonly hand = new Vector3();
  /** The horse goes where its rider goes. Once it has lost them it rears, and runs. One that waits only stands there. */
  private ride(time: number, beat: number): void {
    const { part, soldier: { horse } } = this;
    if (!horse) return;
    horse.visible = !!(part.rides || part.waits);
    if (!horse.visible) return;
    const own = beat + this.own * 3;
    if (part.waits) {
      const [x, z] = part.waits.at;
      horse.position.set(x, this.floor(x, z), z);
      horse.rotation.y = part.waits.face;
      horse.go({ phase: 0, speed: 0, time: own, rear: 0 });
      horse.rein();
      return;
    }
    const { thrown = Infinity } = part;
    const since = time - thrown;
    const held = Math.min(time, thrown);
    let { x, z } = this.where(held);
    let face = this.facing(held);
    let { speed, turning, back } = this.pace(Math.min(held, thrown - 0.06));
    let phase = this.phase(held);
    let rear = 0;
    if (since > 0) {
      rear = smooth(clamp(since / 0.45)) * (1 - smooth(clamp((since - 0.75) / 0.6)));
      // Then it bolts: round, and away the way it came.
      const run = Math.max(0, since - 1.25);
      const far = Math.min(run * run * 2.2, 2.6 + Math.max(0, run - 1.05) * 5);
      face = turnTo(face, part.bolts ?? face + Math.PI, smooth(clamp(run / 0.9)));
      const way = part.bolts ?? face;
      x += Math.sin(way) * far; z += Math.cos(way) * far;
      [speed, turning, back] = [Math.min(5, run * 4.4), 0, false];
      phase += far / 3.2;
      if (far > 16) horse.visible = false;
    }
    horse.position.set(x, this.floor(x, z), z);
    horse.rotation.y = face;
    const going = speed + (speed < 0.5 ? turning * PIVOT : 0);
    horse.go({ phase, speed: back ? -going : going, time: own, rear });
    this.seat.copy(horse.saddle);
  }

  play(time: number, beat: number): void {
    const { part, soldier } = this;
    soldier.visible = time >= (part.since ?? -1) && time < (part.until ?? Infinity);
    if (soldier.horse) soldier.horse.visible = false;
    if (!soldier.visible) return;
    this.ride(Math.min(time, 600), beat);
    let carry = part.carry ?? 'own';
    for (const step of part.steps) if (step.carry && time > step.from) carry = step.carry;
    soldier.carry(carry);
    soldier.hold(part.holds && time >= part.holds.since ? part.holds.item : undefined);
    // Long after the end nothing changes any more.
    const moment = Math.min(time, 600);
    const stance = this.body.at(moment, (when) => this.stance(when));
    const { x, z } = this.where(moment);
    const { speed, turning, back } = this.pace(moment);
    const down = clamp(Math.max(Math.abs(stance.tip[0]), Math.abs(stance.tip[1])) * 5 + stance.dropped[0] * 2);
    const going = speed + (speed < 0.5 ? turning * PIVOT : 0);
    const mounted = this.mounted(moment);
    const much = mounted ? 0 : smooth(clamp(going / 0.55)) * (1 - down);
    soldier.position.set(x, this.floor(x, z), z);
    soldier.rotation.y = this.facing(moment);
    const awake = (1 - much) * (1 - down);
    const living = alive(stance, beat, this.own, awake);
    // Cloth is late: it fills after they have set off, and swings on when they stop.
    const [was, is] = [this.pull(moment - 0.32), this.pull(moment - 0.12)];
    soldier.take(walking(living, { phase: this.phase(moment), much, speed: going, back }), beat + this.own, is[0] + (is[0] - was[0]) * 0.55, is[1] + (is[1] - was[1]) * 0.5, mounted ? this.seat : undefined);
    if (part.rides && soldier.horse) soldier.horse.rein(mounted ? soldier.reinHand(this.hand) : undefined);
  }
}
