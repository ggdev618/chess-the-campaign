// Turns recordings of real people walking and running into the steps that everybody in the scenes takes.
//   npm run motion
// The recordings are from the motion capture library of Carnegie Mellon University (mocap.cs.cmu.edu), which is free for any use.
// One whole step cycle is cut out of each, from one landing of the left foot to the next, and saved in src/stage/gaits.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const FROM = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data';
const CACHE = new URL('../.motion-cache/', import.meta.url);
/** From slow to fast. */
const TAKES = (process.argv[2] ?? '07_04,07_01,35_17,35_22').split(',');
const SAMPLES = 32;
/** How far the ankle is below the hip when somebody stands, here and in the scenes. */
const LEG = 0.84;
const ANKLE = 0.095;

interface Joint { name: string; offset: Vector3; channels: string[]; parent?: Joint; at: number; world: Matrix4 }
function read(text: string): { joints: Joint[]; frames: number[][]; seconds: number } {
  const joints: Joint[] = [];
  const stack: (Joint | undefined)[] = [];
  let [next, channel] = [undefined as Joint | undefined, 0];
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  let row = 0;
  for (; !lines[row]!.startsWith('MOTION'); row++) {
    const [word, ...rest] = lines[row]!.split(/\s+/);
    if (word === 'ROOT' || word === 'JOINT') joints.push(next = { name: rest[0]!, offset: new Vector3(), channels: [], at: 0, world: new Matrix4(), ...(stack.at(-1) && { parent: stack.at(-1)! }) });
    else if (word === 'End') next = undefined;
    else if (word === '{') stack.push(next);
    else if (word === '}') stack.pop();
    else if (word === 'OFFSET') next?.offset.set(...(rest.map(Number) as [number, number, number]));
    else if (word === 'CHANNELS' && next) { next.channels = rest.slice(1); next.at = channel; channel += next.channels.length; }
  }
  const seconds = Number(lines[row + 2]!.split(/\s+/).at(-1));
  return { joints, seconds, frames: lines.slice(row + 3).filter(Boolean).map((line) => line.split(/\s+/).map(Number)) };
}
const AXES = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
function place(joints: Joint[], frame: number[]): void {
  for (const { offset, channels, at, parent, world } of joints) {
    const [spot, turn] = [offset.clone(), new Quaternion()];
    channels.forEach((name, i) => {
      const [axis, value] = [name[0] as 'X' | 'Y' | 'Z', frame[at + i]!];
      if (name.endsWith('position')) spot.addScaledVector(AXES[axis], value);
      else turn.multiply(new Quaternion().setFromAxisAngle(AXES[axis], (value * Math.PI) / 180));
    });
    world.compose(spot, turn, new Vector3(1, 1, 1));
    if (parent) world.premultiply(parent.world);
  }
}

async function gait(take: string) {
  const file = new URL(`${take}.bvh`, CACHE);
  const text = await readFile(file, 'utf8').catch(async () => {
    const answer = await fetch(`${FROM}/${take.split('_')[0]!.padStart(3, '0')}/${take}.bvh`);
    if (!answer.ok) throw new Error(`${take}: HTTP ${answer.status}`);
    const got = await answer.text();
    await mkdir(CACHE, { recursive: true });
    await writeFile(file, got);
    return got;
  });
  const { joints, frames, seconds } = read(text);
  const named = (name: string) => joints.find((one) => one.name === name)!;
  const spot = (name: string) => new Vector3().setFromMatrixPosition(named(name).world);
  // The first picture is not from the recording: arms out, legs straight.
  place(joints, frames[0]!.map((n, i) => (i < 3 ? n : 0)));
  const scale = LEG / (spot('LeftUpLeg').y - spot('LeftFoot').y);
  const rest = { foot: spot('LeftToeBase').sub(spot('LeftFoot')) };
  const parts = { hips: 'Hips', chest: 'Spine1', head: 'Head' };
  const all = frames.slice(1).map((frame) => {
    place(joints, frame);
    const points = Object.fromEntries(['Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftArm', 'RightArm', 'LeftHand', 'RightHand'].map((name) => [name, spot(name).multiplyScalar(scale)]));
    const turns = Object.fromEntries(Object.entries(parts).map(([key, name]) => [key, new Quaternion().setFromRotationMatrix(named(name).world)]));
    return { points: points as Record<string, Vector3>, turns: turns as Record<keyof typeof parts, Quaternion> };
  });
  // Every landing: the moment the left foot is farthest ahead of the hips.
  const way = all.at(-1)!.points.Hips!.clone().sub(all[0]!.points.Hips!).setY(0).normalize();
  const ahead = all.map(({ points }) => points.LeftFoot!.clone().sub(points.Hips!).dot(way));
  const near = Math.round(0.1 / seconds);
  const landings = ahead.flatMap((n, i) => (i > near && i < ahead.length - near && n > 0.12 && n === Math.max(...ahead.slice(i - near, i + near + 1)) ? [i] : []));
  if (landings.length < 2) throw new Error(`${take}: no whole step`);
  const middle = Math.max(0, Math.floor(landings.length / 2) - 1);
  const [from, to] = [landings[middle]!, landings[middle + 1]!];
  const [start, end] = [all[from]!.points.Hips!, all[to]!.points.Hips!];
  const travel = end.clone().sub(start).setY(0);
  const heading = new Quaternion().setFromAxisAngle(AXES.Y, -Math.atan2(travel.x, travel.z));
  const stride = travel.length();
  // The ground is where the ankle is lowest.
  const ground = Math.min(...all.slice(from, to).flatMap(({ points }) => [points.LeftFoot!.y, points.RightFoot!.y])) - ANKLE;
  const middleOf = (() => { const xs = all.slice(from, to).map(({ points }) => points.Hips!.clone().sub(start).applyQuaternion(heading).x); return xs.reduce((a, b) => a + b, 0) / xs.length; })();
  const slant = -Math.atan2(rest.foot.y, Math.hypot(rest.foot.x, rest.foot.z));
  const lead = (() => { let sum = 0; for (let i = from; i < to; i++) sum += all[i]!.points.Hips!.clone().sub(start).applyQuaternion(heading).z - (stride * (i - from)) / (to - from); return sum / (to - from); })();
  const row = (share: number): number[] => {
    const exact = from + share * (to - from);
    const one = all[Math.min(to, Math.floor(exact))]!, two = all[Math.min(to, Math.floor(exact) + 1)]!;
    const part = exact % 1;
    const point = (name: string) => { const p = one.points[name]!.clone().lerp(two.points[name]!, part).sub(start).applyQuaternion(heading); return p.set(p.x - middleOf, p.y + start.y - ground, p.z - stride * share - lead); };
    const turn = (name: keyof typeof parts) => { const e = new Euler().setFromQuaternion(heading.clone().multiply(one.turns[name].clone().slerp(two.turns[name], part)), 'XYZ'); return [e.x, e.y, e.z]; };
    const hips = point('Hips');
    // Our own hips are measured from the top of the legs.
    const top = point('LeftUpLeg').add(point('RightUpLeg')).multiplyScalar(0.5);
    const foot = (side: 'Left' | 'Right') => {
      const [ankle, toe] = [point(`${side}Foot`), point(`${side}ToeBase`)];
      const along = toe.clone().sub(ankle);
      return { ankle, pitch: -Math.atan2(along.y, Math.hypot(along.x, along.z)) - slant, yaw: Math.atan2(along.x, along.z) };
    };
    const [left, right] = [foot('Left'), foot('Right')];
    const hand = (side: 'Left' | 'Right') => point(`${side}Hand`).sub(point(`${side}Arm`)).toArray();
    return [hips.x, top.y + 0.03, hips.z, ...turn('hips'), ...turn('chest'), ...turn('head'), ...left.ankle.toArray(), ...right.ankle.toArray(), left.yaw, right.yaw, left.pitch, right.pitch, ...hand('Left'), ...hand('Right')];
  };
  const rows = Array.from({ length: SAMPLES + 1 }, (_, i) => row(i / SAMPLES));
  // Nobody takes the same step twice, so the end is led back to the beginning over the whole cycle.
  const gap = rows[SAMPLES]!.map((n, k) => n - rows[0]![k]!);
  const closed = rows.slice(0, SAMPLES).map((values, i) => values.map((n, k) => Number((n - gap[k]! * (i / SAMPLES - 0.5)).toFixed(4))));
  return { take, stride: Number(stride.toFixed(3)), speed: Number((stride / ((to - from) * seconds)).toFixed(2)), rows: closed };
}

const gaits = (await Promise.all(TAKES.map(gait))).sort((a, b) => a.speed - b.speed);
for (const { take, stride, speed, rows } of gaits) {
  const span = (k: number) => `${Math.min(...rows.map((r) => r[k]!)).toFixed(2)}..${Math.max(...rows.map((r) => r[k]!)).toFixed(2)}`;
  console.log(take, `${speed} m/s, ${stride} m`, 'hip height', span(1), 'left foot x', span(12), 'y', span(13), 'z', span(14), 'pitch', span(20), 'hips turn', span(3), span(4), span(5), 'chest', span(6), span(7), span(8), 'head', span(9), 'left hand', span(22), span(23), span(24));
}
if (!process.argv[2]) await writeFile(new URL('../src/stage/gaits.json', import.meta.url), `${JSON.stringify(gaits)}\n`);
