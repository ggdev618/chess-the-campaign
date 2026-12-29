// A knight's horse: how it stands, walks, canters, gallops and rears. What it looks like is in person.ts.
import { CylinderGeometry, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { harnessed, type Air, type People } from './person.ts';
import { clothesOf } from './gear.ts';

const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const turns = (x: number) => ((x % 1) + 1) % 1;
const TAU = Math.PI * 2;

const LEGS = ['hindLeft', 'frontLeft', 'hindRight', 'frontRight'] as const;
/** When each foot comes down, as a share of a whole cycle: at a walk, at a trot and at a gallop. In the order of LEGS. */
const FALLS = [[0, 0.25, 0.5, 0.75], [0, 0.5, 0.5, 1], [0, 0.42, 0.14, 0.56]] as const;
/** From one gait to the next at these speeds, in metres a second. */
const [TROT, GALLOP] = [2.4, 4.6];

/** How far a horse gets in one whole cycle, at this speed. */
export const strideOf = (speed: number) => clamp(1.15 + speed * 0.46, 1.25, 4.9);

export interface Going {
  phase: number;
  /** Metres a second, and less than 0 for going backwards. */
  speed: number;
  /** Seconds, for whatever it does when it stands still. */
  time: number;
  /** How far it is up on its hind legs, from 0 to 1. */
  rear: number;
}

export class Horse extends Group {
  private readonly part: Record<string, Group> = {};
  private readonly rest: Record<string, Vector3>;
  private readonly bit: Vector3[];
  private readonly reins: Mesh[];
  private readonly air: Air = { flow: 0, aside: 0, pushed: 0, up: 1, legs: Array.from({ length: 12 }, () => new Vector3()) };
  /** Where the saddle is now, against where it is when the horse stands still. */
  readonly saddle = new Matrix4();

  constructor(people: People, black: boolean) {
    super();
    this.rest = Object.fromEntries(Object.entries(people.horse.joints).map(([name, at]) => [name, new Vector3(...at)]));
    this.bit = people.horse.bit.map((at) => new Vector3(...at));
    for (const name of people.horse.bones) this.add(this.part[name] = new Group());
    this.reins = [0, 1].map(() => {
      const rein = new Mesh(new CylinderGeometry(0.0065, 0.0065, 1, 6).translate(0, 0.5, 0), clothesOf(black).leather);
      rein.castShadow = true;
      this.add(rein);
      return rein;
    });
    this.add(...harnessed(people, black, this.part, this.air));
    this.go({ phase: 0, speed: 0, time: 0, rear: 0 });
  }

  /** Puts every part where it belongs at this moment. */
  go({ phase, speed: way, time, rear }: Going): void {
    const { rest, part } = this;
    const speed = Math.abs(way);
    const moving = smooth(speed / 0.5) * (1 - rear);
    const gait = speed < TROT ? smooth((speed - 1.7) / (TROT - 1.7)) : 1 + smooth((speed - 3.1) / (GALLOP - 3.1));
    const of = (walk: number, trot: number, gallop: number) => (gait < 1 ? mix(walk, trot, gait) : mix(trot, gallop, gait - 1));
    const stride = strideOf(speed);
    const on = of(0.62, 0.46, 0.29);
    const lift = of(0.1, 0.16, 0.27);
    // A run is a rocking of the whole body, up in front as the hind legs come down.
    const rock = Math.cos(TAU * (phase - 0.03));
    const alone = 1 - moving;
    const breath = Math.sin(time * 1.35);
    const pitch = (-rock * of(0.008, 0.012, 0.075) + Math.sin(TAU * 2 * phase) * of(0.012, 0.004, 0)) * moving - rear * 0.72;
    const heave = (Math.cos(TAU * (phase - 0.86)) * of(0, 0, 0.055) + Math.cos(TAU * 2 * (phase - 0.18)) * of(0.012, 0.03, 0)) * moving - of(0.012, 0.02, 0.045) * moving + breath * 0.003 * alone;
    const roll = Math.sin(TAU * phase) * of(0.018, 0.006, 0.01) * moving + Math.sin(time * 0.37) * 0.008 * alone;

    // On its hind legs it turns about its hips.
    const barrel = part.barrel!;
    barrel.quaternion.setFromAxisAngle(ACROSS, pitch).multiply(spare.setFromAxisAngle(AHEAD, roll));
    const hips = new Vector3(0, rest.hindLeftUpper!.y - 0.1, rest.hindLeftUpper!.z);
    barrel.position.copy(rest.barrel!).sub(hips).applyQuaternion(barrel.quaternion).add(hips).add(new Vector3(0, heave - rear * 0.1, rear * 0.12));
    const body = new Matrix4().compose(barrel.position, barrel.quaternion, ONE);
    const placed = (name: string) => rest[name]!.clone().sub(rest.barrel!).applyMatrix4(body);
    this.saddle.copy(body).multiply(new Matrix4().makeTranslation(-rest.barrel!.x, -rest.barrel!.y, -rest.barrel!.z));

    // The neck does the opposite of the body, and reaches forward at speed. A horse that waits looks about, and now and then down.
    const graze = smooth(Math.sin(time * 0.21 + 0.6) * 3 - 1.9) * alone * (1 - rear);
    const nod = Math.sin(TAU * 2 * phase + 0.6) * of(0.045, 0.02, 0) * moving + Math.cos(TAU * (phase - 0.4)) * of(0, 0, 0.085) * moving;
    const bend = -pitch * 0.75 + nod + of(0.03, -0.04, 0.17) * moving + graze * 0.34 + breath * 0.008 * alone - rear * 0.3;
    const look = (Math.sin(time * 0.43) * 0.5 + Math.sin(time * 0.29 + 2) * 0.5) * 0.2 * alone;
    const chain = (name: string, from: string, x: number, y: number) => {
      const [parent, own] = [part[from]!, part[name]!];
      own.position.copy(rest[name]!).sub(rest[from]!).applyQuaternion(parent.quaternion).add(parent.position);
      own.quaternion.copy(parent.quaternion).multiply(spare.setFromAxisAngle(ACROSS, x)).multiply(other.setFromAxisAngle(UP, y));
    };
    chain('neck', 'barrel', bend * 0.55, look * 0.4);
    chain('nape', 'neck', bend * 0.5, look * 0.5);
    chain('head', 'nape', -bend * 0.45 + of(0, 0, -0.12) * moving + rear * 0.35 + Math.max(0, Math.sin(time * 0.9) - 0.96) * 4 * alone, look * 0.4);
    const swish = Math.sin(time * 1.1) * Math.max(0, Math.sin(time * 0.31)) * 0.3 * alone + Math.sin(TAU * phase) * 0.06 * moving;
    const streams = of(0.03, 0.12, 0.62) * moving + rear * 0.3;
    chain('dock', 'barrel', streams * 0.6, swish * 0.4);
    chain('tail', 'dock', streams * 0.5 + Math.sin(TAU * phase - 1) * of(0.01, 0.03, 0.1) * moving, swish);

    LEGS.forEach((leg, i) => {
      const front = i % 2 === 1;
      const out = i < 2 ? 1 : -1;
      const [U, M, C, H] = ['Upper', 'Middle', 'Cannon', 'Hoof'].map((name) => rest[leg + name]!) as [Vector3, Vector3, Vector3, Vector3];
      const falls = gait < 1 ? mix(FALLS[0][i]!, FALLS[1][i]!, gait) : mix(FALLS[1][i]!, FALLS[2][i]!, gait - 1);
      const p = turns(phase - falls);
      const far = stride * on;
      let [z, y, curl] = [0, 0, 0];
      if (p < on) {
        // On the ground a foot stays where it is while the horse goes over it.
        const t = p / on;
        z = far * (0.5 - t);
        curl = smooth((t - 0.72) / 0.28) * 0.5;
        y = smooth((t - 0.72) / 0.28) * 0.035;
      } else {
        const t = (p - on) / (1 - on);
        z = far * (mix(t, smooth(t), 0.75) - 0.5) + Math.sin(t * Math.PI) * far * 0.05;
        y = Math.sin(Math.PI * t ** 0.82) * lift * (front ? 1 : 0.8) + (1 - t) * 0.035;
        curl = (1 - smooth(t / 0.9)) * 0.5 + Math.sin(Math.PI * t ** 0.7) * of(0.55, 0.8, 1.15);
      }
      // Standing, one hind foot rests on its toe for a while.
      const easy = !front ? smooth(Math.sin(time * 0.17 + out * 1.6) * 4 - 2.4) * alone * (1 - rear) : 0;
      const goal = new Vector3(H.x, H.y + y * moving + easy * 0.02, H.z + z * moving + easy * 0.09);
      let turn = curl * moving + easy * 0.4;
      const upper = placed(`${leg}Upper`);
      if (rear > 0 && front) {
        // In the air, the front legs are drawn up and strike out.
        const paw = Math.sin(time * 7 + i) * 0.09;
        const up = new Vector3(H.x, 1.12 + paw, U.z + 0.36 - paw).sub(rest.barrel!).applyMatrix4(body);
        goal.lerp(up, smooth(rear * 1.4));
        turn = mix(turn, 1.1, rear);
      }
      // The shoulder or the haunch goes with the leg part of the way, and then the two long bones reach for the foot.
      const [zeroed, swung] = [ang(U, H), ang(upper, goal)];
      const swing = (swung - zeroed) * (front ? 0.5 : 0.62) + (front ? 0.3 : 0.16) * clamp((goal.y - H.y) / 0.3) * (1 - rear * 0.5);
      const middle = M.clone().sub(U).applyAxisAngle(ACROSS, -swing).add(upper);
      const [long, short] = [flat(M, C), flat(C, H)];
      const line = Math.hypot(goal.y - middle.y, goal.z - middle.z);
      const whole = Math.min(line, (long + short) * 0.9995);
      const aim = ang(middle, goal);
      const corner = Math.acos(clamp((long * long + whole * whole - short * short) / (2 * long * whole), -1, 1));
      // A knee bends forward and a hock bends back.
      const first = aim + (front ? corner : -corner);
      const knee = new Vector3(mix(M.x, C.x, 1) - U.x + upper.x, middle.y - Math.cos(first) * long, middle.z + Math.sin(first) * long);
      const second = ang(knee, goal);
      const foot = new Vector3(H.x - U.x + upper.x, knee.y - Math.cos(second) * short, knee.z + Math.sin(second) * short);
      const set = (name: string, at: Vector3, angle: number) => { const one = part[leg + name]!; one.position.copy(at); one.quaternion.setFromAxisAngle(ACROSS, -angle); };
      set('Upper', upper, swing + pitch * -0.0);
      set('Middle', middle, first - ang(M, C));
      set('Cannon', knee, second - ang(C, H));
      set('Hoof', foot, -turn);
      const k = i * 3;
      this.air.legs[k]!.copy(middle);
      this.air.legs[k + 1]!.copy(knee);
      this.air.legs[k + 2]!.copy(foot);
    });
    this.air.flow = clamp(speed / 7) * 0.75;
  }

  /** The reins go to this place, in the horse's own space: to a hand, or to the front of the saddle. */
  rein(to?: Vector3): void {
    const head = this.part.head!;
    const end = to ?? new Vector3(0, 1.58, 0.28).applyMatrix4(this.saddle);
    this.reins.forEach((rein, i) => {
      const from = this.bit[i]!.clone().sub(this.rest.head!).applyQuaternion(head.quaternion).add(head.position);
      const line = end.clone().sub(from);
      rein.position.copy(from);
      rein.scale.set(1, line.length(), 1);
      rein.quaternion.setFromUnitVectors(UP, line.normalize());
    });
  }
}

const [ACROSS, UP, AHEAD, ONE] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 1, 1)];
const [spare, other] = [new Quaternion(), new Quaternion()];
/** Which way a bone lies, seen from the side: 0 is straight down, and more is forward. */
const ang = (from: Vector3, to: Vector3) => Math.atan2(to.z - from.z, from.y - to.y);
const flat = (from: Vector3, to: Vector3) => Math.hypot(to.y - from.y, to.z - from.z);
