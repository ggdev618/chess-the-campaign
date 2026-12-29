// Turns a scene into a few shots: where everyone stands, what they do and when, and where the camera is.
// You always come from the left and the commander from the right, so it is clear at a glance whose move it was.
import type { Role } from 'chessops/types';
import type { Item } from '../story/scene.ts';
import { isTower } from '../story/map.ts';
import type { Person, Scene } from '../story/scene.ts';
import type { SetName } from './places.ts';
import type { Carried } from './soldier.ts';
import type { StanceName } from './stance.ts';

type Spot = [x: number, z: number];
type Three = [number, number, number];
export interface Step {
  from: number;
  over: number;
  to?: Spot;
  /** At full speed from the first moment to the last, so that a camera can keep up. */
  steady?: boolean;
  /** Is there at once. Hidden by a cut. */
  jump?: boolean;
  face?: number;
  stance?: StanceName;
  /** A blow lands: it starts slowly and ends fast. */
  hard?: boolean;
  /** Changes what they hold. Hidden by a cut. */
  carry?: Carried;
}
export interface Part {
  person: Person;
  /** Drawn as something other than what they were when the move began. */
  as?: Role;
  at: Spot;
  face: number;
  stance: StanceName;
  steps: Step[];
  carry?: Carried;
  /** Something small in the left hand, from this moment. */
  holds?: { item: Item; since: number };
  /** Carries the lantern. */
  lit?: boolean;
  /** Only there from, or until, this moment. */
  since?: number;
  until?: number;
}
export interface View { from: Three; at: Three; fov: number }
/** Begins at a moment, and moves slowly from one view to the other until the next cut. */
export type Cut = [since: number, start: View, end: View];
export type Prop =
  | { what: 'grave'; black: boolean; at: Spot; since?: number }
  | { what: 'standard'; black: boolean; at: Spot; since?: number }
  /** Comes down in the gateway. */
  | { what: 'portcullis'; black: boolean; at: Spot; since: number; over: number }
  | { what: 'arrow'; black: boolean; from: Three; to: Three; since: number; over: number; until?: number };
export interface Shot {
  parts: Part[];
  cuts: Cut[];
  props?: Prop[];
  /** Seconds until it settles. After that it holds. */
  length: number;
  /** The picture goes dark for a moment, to hide a change. */
  dip?: number;
  /** Where to come in when it is remembered: just before the blow. */
  blow?: number;
  /** When the thing itself happens: the blow lands, or they get there. */
  deed?: number;
  /** Nobody else is shown, because this isn't here and now. */
  alone?: boolean;
}

/** Which of the built places a scene uses. The same ground is always the same place. */
export function setOf({ ground, action }: Pick<Scene, 'ground' | 'action'>): SetName {
  if (action === 'dungeon') return 'dungeon';
  return isTower(ground) ? 'tower' : (ground as SetName);
}

/** Which way to face to look along (x, z). */
const toward = (x: number, z: number) => Math.atan2(x, z);
const ease = (v: View, by: Three, closer = 1): View => ({
  from: v.from.map((n, i) => v.at[i]! + (n - v.at[i]!) * closer + by[i]!) as Three,
  at: v.at, fov: v.fov,
});
/** In a long cloak, somebody lying curled up is only a heap of cloth. */
const CLOAKED: ReadonlySet<Role> = new Set(['king', 'queen', 'bishop']);
const REACH: Record<Role, number> = { pawn: 1.6, knight: 1.3, bishop: 1.6, rook: 1.2, queen: 1.45, king: 1.45 };
/** Most scenes begin far off, for this long, while whoever it is about comes into view. */
const FAR = 2.6;

/** Where people can run a long way from left to right without running into anything, if a place doesn't say. */
export const LANE = 1.7;
/** How long after its first word a sentence says what is done, in seconds. */
const WORDS = 2.4;
/**
 * Where to come into a scene, so that nobody is said to be dead while the other one is still far away: at the start, or at a
 * later picture if the deed would come too long after its words.
 */
export function comeIn({ deed = 0, cuts }: Shot, lead: number): number {
  const late = Math.min(2.4, deed - lead - WORDS);
  return Math.max(0, ...cuts.map(([since]) => since).filter((since) => since <= late));
}
/** `lead` is how long it takes to say why, before anything is done, and `lane` how near to the camera people run. */
export function shoot(scene: Scene, random: () => number, wides: View[], lead = 0, floor: (x: number, z: number) => number = () => 0, lane = LANE): Shot {
  const told = direct(scene, random, wides, lane, setOf(scene) === 'tower', floor);
  // Whoever has a long way to run sets out while the reason is still being told, so that the deed comes with its words.
  const shot = wait(told, scene, wides, told.deed ? Math.max(0, lead + WORDS - told.deed) : lead, floor);
  if (setOf(scene) !== 'tower') return shot;
  // Nobody walks off the edge.
  const inside = ([x, z]: Spot): Spot => { const far = Math.hypot(x, z); return far > 3.7 ? [(x / far) * 3.7, (z / far) * 3.7] : [x, z]; };
  for (const part of shot.parts) {
    part.at = inside(part.at);
    for (const step of part.steps) if (step.to) step.to = inside(step.to);
  }
  return shot;
}

/** While the reason is told, you see the place, then whoever it is about, then the one who is going to act. */
function wait(shot: Shot, { actor, foes, friends }: Scene, wides: View[], lead: number, floor: (x: number, z: number) => number): Shot {
  if (lead < 1.2 || shot.alone) return shot;
  const s = actor.yours ? -1 : 1;
  const wide = wides.at(-1)!;
  const first = s < 0 ? wide : { from: [-wide.from[0], wide.from[1], wide.from[2]] as Three, at: [-wide.at[0], wide.at[1], wide.at[2]] as Three, fov: wide.fov };
  const cuts: Cut[] = [[0, first, ease(first, [0, 0, 0], 0.93)]];
  const seen = [foes[0], friends[0], actor].flatMap((one) => shot.parts.find(({ person }) => person.id === one?.id) ?? []).slice(0, Math.max(0, Math.floor((lead - 2.4) / 2.6)));
  seen.forEach(({ at: [x, z], face, person }, i) => {
    const turn = Math.sin(face) * 0.9;
    const high = floor(x, z) + (person.role === 'king' ? 1.6 : 1.54);
    const view: View = { from: [x + turn, high, z + 2.3], at: [x, high - 0.1, z], fov: 34 };
    cuts.push([2.4 + (i * (lead - 2.4)) / seen.length, view, ease(view, [0, 0, 0], 0.88)]);
  });
  return {
    ...shot, length: shot.length + lead, ...(shot.deed && { deed: shot.deed + lead }), ...(shot.dip && { dip: shot.dip + lead }), ...(shot.blow && { blow: shot.blow + lead }),
    cuts: [...cuts, ...shot.cuts.map(([since, ...views]): Cut => [since + lead, ...views])],
    parts: shot.parts.map((one) => ({
      ...one, ...(one.stance === 'carry' && { stance: 'stand' as const }),
      steps: [...(one.stance === 'carry' ? [{ from: lead - 0.3, over: 0.4, stance: 'carry' as const }] : []), ...one.steps.map((step) => ({ ...step, from: step.from + lead }))],
      ...(one.since && { since: one.since + lead }), ...(one.until && { until: one.until + lead }), ...(one.holds && { holds: { ...one.holds, since: one.holds.since + lead } }),
    })),
    ...(shot.props && { props: shot.props.map((prop) => ({ ...prop, ...(prop.since !== undefined && { since: prop.since + lead }), ...('until' in prop && prop.until !== undefined && { until: prop.until + lead }) }) as Prop) }),
  };
}

function direct(scene: Scene, random: () => number, wides: View[], lane: number, high: boolean, floor: (x: number, z: number) => number): Shot {
  const { actor, friends, foes, dead } = scene;
  /** The side the actor belongs to: -1 is the left. */
  const s = actor.yours ? -1 : 1;
  const pick = <T>(...options: T[]): T => options[Math.floor(random() * options.length)]!;
  const between = (low: number, high: number) => low + (high - low) * random();
  /** Across the picture toward the enemy, turned a little to the camera. */
  const ahead = toward(-s, 0.42);
  const back = toward(s, 0.42);
  const look = (from: Spot, to: Spot) => toward(to[0] - from[0], to[1] - from[1]);
  /** Aims at somebody a long way off, from this moment on. */
  const aims = (from: number): Step[] => [{ from, over: 0.9, stance: 'draw' }];

  /** From the side: both of them in full. */
  const side = (x = 0, far = 5.1, up = 1.35): View => ({ from: [x + s * between(-0.5, 0.9), up, far], at: [x, 1.02, 0], fov: 35 });
  /** From behind the actor's shoulder, looking at whoever they are up against. */
  const over = (x = 0): View => ({ from: [x + s * 2.5, 1.75, 3.1], at: [x - s * 0.55, 1.05, -0.25], fov: 36 });
  /** From near the ground, looking up. */
  const low = (x = 0): View => ({ from: [x - s * 0.9, 0.42, 4.1], at: [x + s * 0.1, 1.18, 0], fov: 37 });
  const cut = (since: number, view: View, closer = 0.93): Cut => [since, view, ease(view, [0, 0, 0], closer)];
  const push = (view: View, closer = 0.93): Cut[] => [cut(0, view, closer)];
  /** The whole place, with people small in it. */
  const mirror = (v: View): View => (s < 0 ? v : { from: [-v.from[0], v.from[1], v.from[2]], at: [-v.at[0], v.at[1], v.at[2]], fov: v.fov });
  const wide = (since = 0): Cut => cut(since, mirror(pick(...wides)), 0.9);
  /** Head and shoulders, from a little in front. */
  const close = ([x, z]: Spot, up = 1.5, turn = -s * 0.7): View => ({ from: [x + turn, up + 0.04, z + 1.95], at: [x, up - 0.04, z], fov: 33 });

  const part = (person: Person, at: Spot, face: number, stance: StanceName, steps: Step[] = [], more: Partial<Part> = {}): Part => ({ person, at, face, stance, steps, ...more });
  /** Whoever is watching from farther back. */
  const watcher = (person: Person, x = -s * 2.2, z = -1.35): Part => part(person, [x, z], toward(person.yours ? 1 : -1, 0.7), 'still');
  const body = (person: Person, at: Spot): Part => part(person, at, toward(between(-1, 1), 1), person.role === 'rook' ? 'fallen' : CLOAKED.has(person.role) ? pick('fallen', 'prone') : pick('fallen', 'prone', 'aside'));
  /** How somebody dies who is struck at `t`, and goes back from there. A big shield only leaves one way to fall. */
  const DEATH = 3.3;
  const dies = (t: number, { role }: Person, [x, z]: Spot): Step[] => {
    const start: Step[] = [{ from: t, over: 0.14, stance: 'hit', hard: true }, { from: t, over: 0.55, to: [x - s * 0.4, z] }, { from: t + 0.32, over: 0.4, stance: 'reel' }, { from: t + 0.75, over: 0.6, to: [x - s * 0.55, z + 0.08] }];
    switch (role === 'rook' ? 'back' : CLOAKED.has(role) ? pick('back', 'front') : pick('back', 'front', 'aside')) {
      case 'back': return [...start, { from: t + 1.15, over: 0.55, stance: 'sag' }, { from: t + 1.7, over: 0.4, stance: 'seat', hard: true }, { from: t + 2.5, over: 0.8, stance: 'fallen' }];
      case 'front': return [...start, { from: t + 1.2, over: 0.45, stance: 'knees', hard: true }, { from: t + 1.9, over: 0.6, stance: 'slump' }, { from: t + 2.6, over: 0.55, stance: 'prone', hard: true }];
      default: return [...start, { from: t + 1.05, over: 0.5, stance: 'sag' }, { from: t + 1.5, over: 0.4, stance: 'knees', hard: true }, { from: t + 2.2, over: 0.4, stance: 'slump' }, { from: t + 2.55, over: 0.65, stance: 'aside', hard: true }];
    }
  };
  /** Comes a long way across the picture, and is there at `when`. */
  const comes = (to: Spot, when: number, far = 5.6): { at: Spot; steps: Step[] } => ({ at: [to[0] + s * far, to[1] + 0.3], steps: [{ from: 0, over: when, to }] });
  /** A camera that runs beside somebody. `lead` is how far ahead of them it is. */
  const follow = (since: number, [ax, az]: Spot, [bx, bz]: Spot, { lead = 1.5, far = 3.9, up = 0.95, fov = 40 } = {}): Cut => {
    const way = Math.sign(bx - ax);
    const view = (x: number, z: number): View => {
      const ground = floor(x, z);
      return { from: [x + way * lead, ground + up, z + far], at: [x + way * (lead - 1.15), ground + 1.02, z], fov };
    };
    return [since, view(ax, az), view(bx, bz)];
  };
  /** How long the run before a shot takes, and where it goes: across the whole place, and then beside the camera. */
  const RUSH = 3.3;
  const rush = (to: Spot, stance?: StanceName): { at: Spot; steps: Step[]; cuts: Cut[] } => {
    // The top of a tower is only a few steps wide.
    if (high) return { at: [s * 3.6, 0.9], steps: [{ from: 0.9, over: RUSH - 0.9, to: [s * 2.9, 0.5] }, { from: RUSH, over: 0.01, to, jump: true }], cuts: [wide()] };
    const [far, near, start, end]: Spot[] = [[s * 8.4, lane], [s * 0.4, lane], [s * 7.6, lane], [-s * 1.6, lane]];
    const turn = 1.55;
    return {
      at: far!,
      steps: [
        { from: 0, over: 0.01, face: toward(-s, 0) }, ...(stance ? [{ from: turn + 0.1, over: 0.4, stance }] : []),
        { from: 0.1, over: turn - 0.1, to: near!, steady: true }, { from: turn, over: 0.01, to: start!, jump: true }, { from: turn, over: RUSH - turn, to: end!, steady: true },
        { from: RUSH, over: 0.01, to, jump: true }, { from: RUSH, over: 0.01, face: ahead },
      ],
      cuts: [wide(), follow(turn, start!, end!)],
    };
  };
  /** Puts a long run in front of a shot, for whoever the scene is about. Everybody else waits. */
  const after = (shot: Shot, charge?: StanceName): Shot => {
    const me = shot.parts.find(({ person, stance }) => person.id === actor.id && stance === 'carry');
    const by = me ? RUSH : FAR;
    const run = me && rush(me.at, charge);
    return {
      ...shot, length: shot.length + by, deed: by + 1, ...(shot.dip && { dip: shot.dip + by }),
      cuts: [...(run ? run.cuts : [wide()]), ...shot.cuts.map(([since, ...views]): Cut => [since + by, ...views])],
      parts: shot.parts.map((one) => {
        const steps = one.steps.map((step) => ({ ...step, from: step.from + by }));
        return {
          ...one, ...(one === me && { at: run!.at }), steps: one === me ? [...run!.steps, ...steps] : steps,
          ...(one.since && { since: one.since + by }), ...(one.until && { until: one.until + by }),
        };
      }),
      ...(shot.props && { props: shot.props.map((prop) => ({ ...prop, ...(prop.since !== undefined && { since: prop.since + by }), ...('until' in prop && prop.until !== undefined && { until: prop.until + by }) }) as Prop) }),
    };
  };

  /** One person doing one thing. `there` is when they arrive. */
  const alone = (to: Spot, then: Step[], cuts: Cut[], length: number, more: Partial<Part> = {}, there = 3.6, far = 5.6): Shot => {
    const { at, steps } = comes(to, there, far);
    return { parts: [part(actor, at, ahead, 'carry', [...steps, ...then], more)], cuts, length };
  };

  switch (scene.action) {
    // Before the battle.
    case 'vista': {
      // A whole place, seen slowly from two sides, with whoever lives there.
      const places: Spot[] = [[-1.5, -0.35], [1.6, -0.45], [-2.7, -1.0], [2.8, -1.1]];
      const [one, two] = [wides[0]!, wides[1] ?? wides[0]!];
      const glide = (since: number, view: View, by: Three): Cut => [since, ease(view, by, 1.16), ease(view, [0, 0, 0], 0.78)];
      return {
        parts: [part(actor, [0.05, 0.35], toward(-s * 0.35, 1), 'still'), ...friends.slice(0, 4).map((who, i) => part(who, places[i]!, toward(-s * 0.35, 1), who.role === 'queen' ? 'still' : 'stand'))],
        cuts: [glide(0, one, [s * 1.6, 1.8, 0]), glide(5, two, [0, 0.5, 0])], length: 9, alone: true,
      };
    }
    case 'stand': {
      const [here, beside]: Spot[] = [[s * 0.35, 0.3], [-s * 0.75, -0.1]];
      return {
        parts: [part(actor, here!, toward(-s * 0.3, 1), 'still', [{ from: 3.4, over: 1, face: ahead }]), ...friends.slice(0, 1).map((who) => part(who, beside!, toward(-s * 0.2, 1), 'still', [{ from: 3.8, over: 1, face: ahead }]))],
        cuts: [cut(0, close(here!, 1.58)), cut(3.6, { from: [-s * 2.6, 1.0, 4.3], at: [-s * 0.1, 1.2, 0], fov: 38 })], length: 7, alone: true,
      };
    }
    case 'walk': {
      const stop: Spot = [s * 0.4, 0.1];
      const run = rush([s * 4.2, 0.6]);
      const there = RUSH + (high ? 1.2 : 0.8);
      return {
        parts: [part(actor, run.at, ahead, 'carry', [...run.steps, { from: RUSH, over: there - RUSH + 0.2, to: stop }, { from: there, over: 0.7, stance: 'stand' }, { from: there + 1.1, over: 1.4, face: toward(-s, -0.25) }])],
        cuts: [...run.cuts, cut(RUSH, pick(low(stop[0]), side(stop[0], 4.4), { from: [s * 2.6, 1.7, 3.4], at: [-s * 1.2, 1.3, -1.5], fov: 42 })), cut(there + 2, close(stop))], length: there + 3.2,
      };
    }
    case 'watch': {
      const stop: Spot = [s * 0.7, -0.2];
      return alone(stop, [{ from: 3.3, over: 0.8, stance: 'stand', face: toward(-s, -0.35) }, { from: 4.6, over: 0.8, stance: 'look' }, { from: 7.4, over: 0.8, stance: 'stand' }],
        [cut(0, side(s * 1.2, 5.4)), cut(3.2, { from: [s * 3.4, 1.9, 3.2], at: [-s * 3, 1.5, -5], fov: 46 }, 0.88), cut(6.6, close(stop, 1.55))], 8, { carry: 'free' }, 3.4, 3.2);
    }
    case 'lantern': {
      const stop: Spot = [s * 0.3, 0];
      const { at } = comes(stop, 4.2);
      return {
        parts: [part(actor, at, ahead, 'light', [{ from: 0, over: 4.2, to: stop }, { from: 4.5, over: 1.0, stance: 'raise', face: toward(-s, 0.75) }, { from: 6.6, over: 1.4, face: toward(-s * 0.2, 1) }], { lit: true, carry: 'free' })],
        cuts: [wide(), cut(3.7, low(stop[0])), cut(6.5, close(stop, 1.55, s * 0.5))], length: 8,
      };
    }
    case 'find': {
      const stop: Spot = [s * 0.25, 0.25];
      if (!scene.item) {
        return alone(stop, [{ from: 3.4, over: 0.7, stance: 'stand', face: toward(-s * 0.7, 1) }, { from: 4.4, over: 1.0, stance: 'reach' }, { from: 7, over: 1.1, stance: 'kneel' }],
          [wide(), cut(3.0, side(stop[0], 4.4, 1.2)), cut(6.6, close(stop, 1.02, s * 0.9))], 9, { carry: 'free' }, 3.4);
      }
      return alone(stop, [{ from: 3.4, over: 0.7, stance: 'stand', face: toward(-s * 0.7, 1) }, { from: 4.4, over: 1.0, stance: 'reach' }, { from: 6.2, over: 1.0, stance: 'found' }],
        [wide(), cut(3.0, side(stop[0], 4.4, 1.2)), cut(5.9, { from: [stop[0] - s * 0.95, 1.5, 2.35], at: [stop[0], 0.86, 0.45], fov: 28 })], 9, { carry: 'free', holds: { item: scene.item, since: 5.4 } }, 3.4);
    }
    case 'plant': {
      const stop: Spot = [s * 0.35, 0];
      const shot = alone(stop, [{ from: 3.5, over: 0.1, stance: 'plant', face: toward(-s, 0.7) }, { from: 6.2, over: 0.9, stance: 'still' }],
        [cut(0, side(s * 1.4, 5.6)), cut(3.6, { from: [stop[0] - s * 1.6, 0.5, 4.6], at: [stop[0] - s * 0.1, 1.75, 0], fov: 42 }), wide(6.4)], 9, { carry: 'free' }, 3.5, 3.6);
      return { ...shot, props: [{ what: 'standard', black: !actor.yours, at: [stop[0] - s * 0.36, 0.36], since: 3.6 }] };
    }
    case 'pray': {
      const stop: Spot = [s * 0.3, 0.1];
      return alone(stop, [{ from: 3.2, over: 0.5, stance: 'stand', face: toward(-s, 0.6) }, { from: 3.9, over: 1.2, stance: 'pray' }],
        [cut(0, side(s * 0.9, 5.2)), cut(3.4, close(stop, 1.02)), wide(6.2)], 9, {}, 3.2, 3);
    }
    case 'rest': {
      const stop: Spot = [s * 0.35, 0.2];
      return alone(stop, [{ from: 3.2, over: 0.5, face: toward(-s * 0.7, 1), stance: 'stand' }, { from: 3.9, over: 1.3, stance: 'sit' }],
        [cut(0, side(s * 0.9, 5)), cut(3.6, { from: [stop[0] - s * 1.2, 0.85, 3.4], at: [stop[0], 0.62, 0.2], fov: 35 }), wide(6.6)], 9, { carry: 'free' }, 3.2, 3);
    }
    case 'sneak': {
      const [a, b, c]: Spot[] = [[s * 3.9, -0.5], [s * 1.7, -0.9], [-s * 0.2, -0.3]];
      return {
        parts: [part(actor, a!, ahead, 'crouch', [
          { from: 0.7, over: 0.3, stance: 'sneak' }, { from: 0.8, over: 2.2, to: b! }, { from: 2.9, over: 0.4, stance: 'crouch' },
          { from: 3.4, over: 0.5, face: toward(s * 0.3, 1) }, { from: 4.4, over: 0.4, face: ahead }, { from: 4.7, over: 0.3, stance: 'sneak' }, { from: 4.8, over: 2.2, to: c! }, { from: 6.9, over: 0.5, stance: 'crouch' },
        ], { carry: 'free' })],
        cuts: [wide(), cut(2.6, { from: [b![0] - s * 1.3, 0.7, 2.4], at: [b![0], 0.86, -0.9], fov: 35 }), cut(4.7, { from: [s * 2.6, 1.5, 3.6], at: [-s * 1.6, 1, -1.4], fov: 42 })],
        length: 8,
      };
    }
    case 'ford': {
      const [bank, deep]: Spot[] = [[s * 1.9, -0.7], [-s * 0.4, -3.5]];
      return {
        parts: [part(actor, [s * 4.6, 0.6], ahead, 'carry', [
          { from: 0, over: 2.2, to: bank! }, { from: 2.2, over: 0.7, stance: 'hoist', face: look(bank!, deep!) }, { from: 2.8, over: 3.8, to: deep! }, { from: 6.8, over: 1, face: toward(-s, 0.5) },
        ], { carry: 'free' })],
        cuts: [cut(0, side(s * 1.8, 5.4)), cut(2.9, { from: [s * 2.8, 1.8, 2.8], at: [-s * 0.8, 0.5, -4], fov: 40 }), wide(6)], length: 9,
      };
    }
    case 'tower': {
      const [edge, start]: Spot[] = [[-s * 1.5, -0.3], [s * 2.1, -1.5]];
      return {
        parts: [part(actor, start!, ahead, 'carry', [
          { from: 0.4, over: 3.2, to: edge! }, { from: 3.7, over: 0.1, stance: 'lower', carry: 'bow', face: toward(-s, -0.45) }, { from: 5, over: 1.1, stance: 'draw' }, { from: 8.2, over: 1.4, face: toward(-s, 0.3) },
        ])],
        // The tower from outside, then what can be seen from it, then the one who is looking.
        cuts: [wide(), cut(3.75, { from: [edge![0] + s * 1.5, 1.95, 1.9], at: [edge![0] - s * 2.2, 1.0, -3.2], fov: 50 }), cut(7.6, close(edge!, 1.55, -s * 1.15))], length: 10,
      };
    }
    case 'dungeon': {
      const [far, stop, end]: Spot[] = [[s * 0.3, -15], [-s * 0.2, -5], [s * 1.2, -1.2]];
      return {
        parts: [part(actor, far!, toward(0, 1), 'light', [
          { from: 0, over: 5.8, to: stop! }, { from: 6, over: 0.7, stance: 'raise' }, { from: 6.9, over: 1, face: toward(s, 0.4) }, { from: 8.2, over: 0.5, stance: 'light', face: look(stop!, end!) }, { from: 8.6, over: 2.6, to: end! }, { from: 11.2, over: 0.9, stance: 'raise', face: toward(s, 0.35) },
        ], { lit: true, carry: 'free' })],
        cuts: [cut(0, mirror(pick(...wides)), 0.86), cut(5.7, { from: [-s * 1.7, 1.1, -1.7], at: [-s * 0.1, 1.45, -5], fov: 40 }), cut(8.6, { from: [-s * 1.9, 1.4, 2.6], at: [s * 1.2, 1.5, -1.6], fov: 42 })],
        length: 12,
      };
    }

    // People who belong together.
    case 'memory': {
      const other = friends[0] ?? { ...foes[0]!, yours: true };
      const [one, two]: Spot[] = [[-0.62, 0.35], [0.62, 0.3]];
      return {
        parts: [
          part({ ...actor, yours: true }, one!, toward(0.55, 1), 'sit', [{ from: 3.4, over: 1.2, face: toward(1, 0.55) }], { carry: 'nothing' }),
          part(other, two!, toward(-0.55, 1), 'sit', [{ from: 5.0, over: 1.2, face: toward(-1, 0.55) }], { carry: 'nothing' }),
        ],
        cuts: [wide(), cut(2.8, { from: [-2.3, 1.15, 4.0], at: [0.12, 0.66, 0.2], fov: 34 }, 0.84)], length: 7.5, alone: true,
      };
    }
    case 'together': {
      const [here, beside]: Spot[] = [[s * 0.62, 0.05], [-s * 0.42, 0]];
      return {
        parts: [
          part(actor, [s * 2.6, 0.4], ahead, 'carry', [{ from: 0, over: 1.9, to: here! }, { from: 1.8, over: 0.6, stance: 'stand', face: look(here!, beside!) }, { from: 3, over: 0.8, stance: pick('give', 'comfort') }, { from: 5.6, over: 0.9, stance: 'still' }, { from: 6, over: 1, face: ahead }], { carry: 'free' }),
          part(friends[0]!, beside!, ahead, 'stand', [{ from: 1.6, over: 0.9, face: look(beside!, here!) }, { from: 3.9, over: 0.8, stance: 'give' }, { from: 5.4, over: 0.9, stance: 'still' }], { carry: 'free' }),
        ],
        cuts: [cut(0, side(s * 0.3, 4.6)), cut(2.6, { from: [-s * 0.2, 1.5, 2.9], at: [s * 0.1, 1.32, 0], fov: 34 }, 0.88), wide(6.2)], length: 8.5,
      };
    }
    case 'across': {
      const [here, there]: Spot[] = [[s * 3.4, 0.5], [-s * 3.4, -0.6]];
      return {
        parts: [
          part(actor, [s * 5.6, 0.8], ahead, 'carry', [{ from: 0, over: 1.7, to: here! }, { from: 1.6, over: 0.7, stance: 'stand' }, { from: 5.4, over: 0.9, stance: 'raise' }, { from: 7.4, over: 1, stance: 'still' }], { carry: 'free' }),
          part(foes[0]!, there!, back, 'stand', [{ from: 2.4, over: 0.9, face: look(there!, here!) }, { from: 3.6, over: 0.8, stance: 'still' }], { carry: 'free' }),
        ],
        cuts: [wide(), cut(2.4, { from: [there![0] + s * 0.9, 1.6, 1.6], at: [there![0], 1.42, there![1]], fov: 35 }), cut(5, { from: [s * 6.3, 1.95, 2.3], at: [-s * 2.4, 1.1, -0.5], fov: 34 })], length: 8.5,
      };
    }
    // After a death.
    case 'grieve': {
      const stop: Spot = [s * 0.2, 0.1];
      return {
        parts: [part(actor, stop, toward(-s * 0.7, 1), 'stand', [{ from: 1.6, over: 0.9, stance: 'still' }, { from: 3.4, over: 1.6, stance: 'yield' }], { carry: 'free' })],
        cuts: [cut(0, close(stop, 1.55)), cut(3.2, { from: [stop[0] - s * 1.2, 0.95, 4.2], at: [stop[0], 0.75, 0], fov: 36 }), wide(6)], length: 9.5,
      };
    }
    case 'over': {
      // A king who has killed for a crown doesn't kneel.
      const cold = actor.role === 'king';
      const lying: Spot = [-s * 0.55, 0.5];
      const by: Spot = [s * 0.35, -0.15];
      return {
        parts: [body(dead!, lying), part(actor, by, look(by, lying), 'after', [{ from: 1.4, over: 1, stance: 'still' }, ...(cold ? [{ from: 3.2, over: 1.4, face: toward(-s * 0.15, 1) }] : [{ from: 2.8, over: 1.3, stance: 'pray' as const }])])],
        cuts: [cut(0, { from: [s * 0.8, 1.6, 4.6], at: [-s * 0.1, 0.72, 0], fov: 35 }, 0.86), cut(4.4, close(by, cold ? 1.6 : 1.02, -s * (cold ? 0.4 : 0.9)))], length: 8,
      };
    }
    // A commander, by themselves.
    case 'commander': {
      const at: Spot = [s * 0.85, 0.1];
      return {
        parts: [part(actor, at, ahead, 'still', [{ from: 2.8, over: 1.2, face: toward(-s * 0.4, 1) }, { from: 4.6, over: 1.4, stance: 'bow' }, { from: 7, over: 1.2, stance: 'still' }])],
        cuts: [wide(), cut(2.6, side(at[0] * 0.6, 4.6, 1.2)), cut(5.4, close(at, 1.62))], length: 8.5,
      };
    }
    // Afterwards.
    case 'home': {
      const other = friends[0] ?? foes[0]!;
      return {
        parts: [
          part(actor, [-0.75, 3.4], toward(0.05, -1), 'carry', [{ from: 0, over: 7, to: [-0.4, -2.3] }], { carry: 'free' }),
          part(other, [0.35, 3.1], toward(0, -1), 'carry', [{ from: 0, over: 7, to: [0.5, -2.6] }, { from: 2.5, over: 0.8, face: toward(-0.8, -1) }, { from: 4.5, over: 0.8, face: toward(0, -1) }], { carry: 'free' }),
        ],
        cuts: [cut(0, { from: [-1.6, 1.6, 7.4], at: [0.2, 1.4, -2], fov: 40 }, 1.08), cut(4.2, { from: [1.5, 3.4, 12], at: [0, 2.6, -8], fov: 40 }, 1.08)], length: 8, alone: true,
      };
    }
    case 'grave': {
      const at: Spot = [0.1, 0.15];
      return {
        parts: [part(actor, [s * 2.9, 0.5], ahead, 'carry', [{ from: 0, over: 2.3, to: [s * 0.95, 0.35] }, { from: 2.2, over: 0.6, stance: 'still', face: toward(-s, 0.2) }, { from: 3.6, over: 1.4, stance: 'pray' }], {})],
        props: [{ what: 'grave', black: !dead!.yours, at }],
        cuts: [cut(0, side(0, 4.8)), cut(3.4, { from: [-s * 1.1, 0.9, 3], at: [s * 0.35, 0.72, 0.2], fov: 35 }), wide(6)], length: 8.5, alone: true,
      };
    }

    case 'kill': {
      const [victim, ...others] = foes;
      if (scene.bow === actor.id) {
        // From a long way off, with a bow.
        const [here, there]: Spot[] = [[s * 4.6, -0.2], [-s * 1.2, 0.35]];
        const shot = 5.0;
        const aim = look(here!, there!);
        return {
          parts: [
            part(actor, [s * 9.5, lane], aim, 'lower', [{ from: 0, over: 1.9, to: here!, steady: true }, { from: 1.9, over: 1.1, stance: 'draw' }, { from: shot + 0.05, over: 0.4, stance: 'lower' }], { carry: 'bow' }),
            part(victim!, there!, back, 'stand', [{ from: 1.6, over: 1, face: toward(s * 0.2, 1) }, { from: 3.6, over: 0.6, face: look(there!, here!) }, ...dies(shot + 0.32, victim!, there!)]),
            ...others.map((one) => watcher(one, -s * 3.6)),
          ],
          props: [{ what: 'arrow', black: !actor.yours, from: [here![0] - s * 0.9, 1.5, here![1]], to: [there![0], 1.32, there![1]], since: shot, over: 0.32, until: shot + 0.4 }],
          cuts: [wide(), cut(2.4, close(here!, 1.55, -s * 1.1)), cut(4.0, { from: [here![0] + s * 1.5, 1.9, 1.7], at: [there![0], 1.05, there![1]], fov: 34 }), cut(shot + 0.55, { from: [there![0] - s * 0.5, 0.95, 4.7], at: [there![0] - s * 0.85, 0.72, 0.2], fov: 39 })],
          length: shot + 0.32 + DEATH + 1.4, blow: shot - 2.2, deed: shot + 0.3,
        };
      }
      const reach = REACH[actor.role] + (victim!.role === 'rook' || victim!.role === 'knight' ? 0.15 : 0);
      const at: Spot = [-s * 0.45, 0];
      const near: Spot = [at[0] + s * reach, 0.05];
      // They meet, each of them strikes once, and then it is over.
      const [met, first, answer, hit] = [4.4, 5.1, 6.1, 7.4];
      const start = rush([s * 6, 0.7], 'point');
      const away = (from: Spot, by: number): Spot => [from[0] + by, from[1]];
      return {
        parts: [
          part(actor, start.at, ahead, 'carry', [
            ...start.steps, { from: RUSH, over: met - RUSH, to: away(near, s * 0.45), face: toward(-s, 0.12) }, { from: met - 0.5, over: 0.45, stance: 'guard' },
            { from: first - 0.45, over: 0.35, stance: 'wind' }, { from: first - 0.2, over: 0.3, to: near }, { from: first - 0.05, over: 0.2, stance: 'strike', hard: true }, { from: first + 0.35, over: 0.35, stance: 'guard' },
            { from: answer, over: 0.25, to: away(near, s * 0.4) },
            { from: hit - 0.6, over: 0.4, stance: 'wind' }, { from: hit - 0.3, over: 0.32, to: near }, { from: hit - 0.15, over: 0.2, stance: 'strike', hard: true },
            { from: hit + 0.8, over: 0.9, stance: 'after' }, { from: hit + DEATH + 0.2, over: 1.1, stance: 'still' },
          ]),
          part(victim!, at, back, 'stand', [
            { from: met - 1.4, over: 0.45, stance: 'guard', face: toward(s, 0.15) },
            { from: first, over: 0.2, to: away(at, -s * 0.35) }, { from: answer - 0.5, over: 0.35, stance: 'wind' }, { from: answer - 0.2, over: 0.25, to: at }, { from: answer - 0.1, over: 0.2, stance: 'strike', hard: true }, { from: answer + 0.3, over: 0.35, stance: 'guard' },
            ...dies(hit, victim!, at),
          ]),
          ...others.map((one) => watcher(one)),
        ],
        cuts: [...start.cuts, cut(RUSH, side(0, 4.9)), cut(first + 0.55, pick(over(s * 0.2), { from: [-s * 0.7, 0.62, 4.5], at: [0, 0.98, 0], fov: 36 })), cut(hit + 0.6, { from: [-s * 1.7, 0.95, 4.6], at: [-s * 0.85, 0.72, 0], fov: 39 }, 0.9)],
        length: hit + DEATH + 1.6, blow: hit - 2.4, deed: hit,
      };
    }
    case 'withdraw': {
      // Turns round, and runs all the way back.
      const [from, back_, off]: Spot[] = [[-s * 1.2, 0.2], [s * 0.6, lane], [s * 8.6, lane]];
      if (high) return after({ parts: [part(actor, [-s * 2.4, 0.1], ahead, 'guard', [{ from: 0.2, over: 0.4, face: toward(s, -0.3), stance: 'carry' }, { from: 0.5, over: 1.8, to: [s * 1.6, -0.4] }, { from: 2.2, over: 0.6, face: toward(-s, 0.55), stance: 'still' }])], cuts: push(side(0, 5.4), 0.96), length: 3 });
      return {
        parts: [part(actor, from!, ahead, 'guard', [
          { from: 1.3, over: 0.35, face: toward(s, 0.15), stance: 'carry' }, { from: 1.6, over: 0.9, to: back_! }, { from: 2.5, over: 0.01, to: [-s * 0.4, lane], jump: true }, { from: 2.5, over: 1.6, to: off!, steady: true },
          { from: 4.1, over: 0.01, to: [-s * 2.6, 0.5], jump: true }, { from: 4.1, over: 0.9, to: [s * 1.1, -0.3] }, { from: 5, over: 0.7, face: toward(-s, 0.45), stance: 'guard' },
        ])],
        cuts: [cut(0, side(-s * 0.4, 4.8)), follow(2.5, [-s * 0.4, lane], off!), cut(4.1, side(s * 0.4, 5.2), 0.96)], length: 6.4,
      };
    }
    case 'face':
      return after({
        parts: [
          part(actor, [s * 6, 0.5], ahead, 'carry', [{ from: 0, over: 1.4, to: [s * 0.8, 0] }, { from: 1.2, over: 0.4, stance: 'guard' }]),
          part(foes[0]!, [-s * 0.95, -0.05], back, 'stand', [{ from: 0.9, over: 0.5, stance: 'guard' }]),
        ],
        cuts: push(side(0, 5)), length: 2.3,
      });
    case 'mourn':
      return after({
        parts: [
          body(dead!, [-s * 0.55, 0.5]),
          part(actor, [s * 2.5, -0.4], ahead, 'carry', [{ from: 0, over: 1.6, to: [s * 0.3, -0.35] }, { from: 1.5, over: 0.6, stance: 'stand', face: toward(-s * 0.7, 0.6) }, { from: 2.0, over: 0.8, stance: 'bow' }]),
        ],
        cuts: push({ from: [-s * 1.1, 1.5, 4.7], at: [0, 0.78, 0], fov: 35 }, 0.9), length: 3,
      });
    case 'join':
      return after({
        parts: [
          part(friends[0]!, [s * 0.75, -0.35], ahead, 'still'),
          part(actor, [s * 6.4, 0.9], ahead, 'carry', [{ from: 0, over: 1.6, to: [-s * 0.4, 0.25] }, { from: 1.5, over: 0.6, stance: 'stand' }]),
        ],
        cuts: push(side(s * 0.1, 4.9)), length: 3,
      });
    case 'guard':
      return after({
        parts: [
          part(friends[0]!, [s * 0.95, -0.25], ahead, 'stand', [{ from: 0.4, over: 0.6, face: toward(s, 0.4) }, { from: 1.7, over: 0.6, face: ahead }]),
          part(actor, [s * 6.4, 0.9], ahead, 'carry', [{ from: 0, over: 1.35, to: [-s * 0.4, 0.3] }, { from: 1.15, over: 0.3, stance: 'guard', hard: true }]),
        ],
        cuts: push(pick(side(s * 0.2, 5), { from: [-s * 1.9, 1.05, 4.2], at: [s * 0.2, 1.05, 0], fov: 36 })), length: 3,
      });
    case 'block':
      // One of them is on the way, at a run, and the other gets there first.
      return after({
        parts: [
          part(foes[0]!, [-s * 7.4, 0.2], back, 'carry', [{ from: 0, over: 1.9, to: [-s * 0.75, 0] }, { from: 1.75, over: 0.25, stance: 'hit', hard: true }, { from: 1.95, over: 0.5, to: [-s * 1.35, 0] }, { from: 2.3, over: 0.5, stance: 'guard' }]),
          part(actor, [s * 6.2, 1.1], ahead, 'carry', [{ from: 0, over: 1.35, to: [s * 0.35, 0.05] }, { from: 1.15, over: 0.3, stance: 'guard', hard: true }, { from: 4.2, over: 0.9, stance: 'stand' }]),
        ],
        cuts: [cut(0, side(-s * 0.1, 5.6)), cut(2.4, { from: [-s * 2.9, 1.7, 2.9], at: [s * 0.4, 1.1, 0], fov: 36 })], length: 5.4,
      });
    case 'shield': {
      const foe = foes[0];
      if (foe && scene.bow === foe.id) {
        // The arrow was meant for somebody else.
        return after({
          parts: [
            part(friends[0]!, [s * 1.6, -0.15], ahead, friends[0]!.role === 'king' ? 'still' : 'stand', [{ from: 0.6, over: 0.4, stance: 'guard' }]),
            part(foe, [-s * 4.4, -0.1], back, 'lower', [...aims(0), { from: 3.4, over: 0.9, stance: 'lower' }], { carry: 'bow' }),
            part(actor, [s * 6.2, 1.4], ahead, 'carry', [{ from: 0.3, over: 1.4, to: [s * 0.35, 0.2] }, { from: 1.5, over: 0.3, stance: 'guard', hard: true }]),
          ],
          cuts: [cut(0, close([-s * 4.4, -0.1], 1.55, s * 1.1)), cut(1.3, { from: [s * 3.4, 1.8, 2.7], at: [-s * 2.2, 1.05, -0.2], fov: 36 })], length: 4.6,
        });
      }
      return after({
        parts: [
          part(friends[0]!, [s * 1.35, -0.15], ahead, friends[0]!.role === 'king' ? 'still' : 'stand', [{ from: 0.4, over: 0.4, stance: 'guard' }]),
          ...(foe ? [part(foe, [-s * 6.6, 0], back, 'point', [{ from: 0, over: 1.3, to: [-s * 1.2, 0] }, { from: 0.8, over: 0.4, stance: 'wind' }, { from: 1.45, over: 0.2, stance: 'strike', hard: true }, { from: 1.75, over: 0.3, stance: 'hit' }, { from: 1.75, over: 0.7, to: [-s * 1.95, 0] }, { from: 2.3, over: 0.5, stance: 'guard' }])] : []),
          part(actor, [s * 5.8, 1.5], ahead, 'carry', [{ from: 0, over: 1.3, to: [s * 0.1, 0.15] }, { from: 1.1, over: 0.25, stance: 'guard', hard: true }]),
        ],
        cuts: push(side(0, 5.3)), length: 3.4,
      });
    }
    case 'escape': {
      const [foe] = foes;
      const shoots = scene.bow === foe!.id;
      if (high) {
        return after({
          parts: [
            part(foe!, [-s * 2.3, -0.1], back, shoots ? 'draw' : 'point', [{ from: 1.6, over: 0.8, stance: shoots ? 'lower' : 'guard' }], shoots ? { carry: 'bow' } : {}),
            part(actor, [-s * 0.8, 0.1], ahead, 'guard', [{ from: 0.2, over: 0.3, face: toward(s, 0.1), stance: 'carry' }, { from: 0.4, over: 1.2, to: [s * 2.1, 0.3] }, { from: 1.7, over: 0.5, face: ahead, stance: 'guard' }]),
          ],
          cuts: push(side(0, 6.6), 0.97), length: 3,
        });
      }
      // The blow misses, or the arrow does. Then they run for it, as far as they can.
      const [blow, turn, flat, gone] = [1.7, 2.0, 2.9, 4.7];
      const [there, off]: Spot[] = [[-s * 0.1, 0.1], [s * 9, lane]];
      const at: Spot = shoots ? [-s * 4.6, -0.1] : [-s * 1.35, 0];
      const arrow = (since: number, [x, z]: Spot): Prop => ({ what: 'arrow', black: !foe!.yours, from: [at[0] + s * 0.9, 1.5, at[1]], to: [x, 0.12, z], since, over: 0.36, until: since + 1.1 });
      return {
        parts: [
          part(foe!, shoots ? at : [-s * 6.8, 0.2], back, shoots ? 'lower' : 'point', shoots
            ? [{ from: 0.3, over: 0.9, stance: 'draw' }, { from: gone, over: 0.7, stance: 'lower' }]
            : [{ from: 0, over: blow - 0.4, to: at }, { from: blow - 0.7, over: 0.4, stance: 'wind' }, { from: blow - 0.15, over: 0.2, stance: 'strike', hard: true }, { from: blow + 0.5, over: 0.4, stance: 'carry' },
              // Goes after them for a while, and gives up.
              { from: flat, over: 0.01, to: [-s * 3.3, lane - 0.2], jump: true }, { from: flat, over: gone - flat, to: [s * 6, lane - 0.2], steady: true }, { from: gone, over: 0.01, to: [-s * 1.2, lane], jump: true }, { from: gone, over: 0.5, to: [-s * 0.4, lane] }, { from: gone + 0.3, over: 0.6, stance: 'guard' }, { from: gone + 1.3, over: 0.7, stance: 'stand' }], shoots ? { carry: 'bow' } : {}),
          part(actor, there!, ahead, 'guard', [
            { from: blow - 0.25, over: 0.3, to: [s * 0.55, 0.45] }, { from: turn - 0.1, over: 0.25, face: toward(s, 0.12), stance: 'carry' }, { from: turn, over: flat - turn, to: [s * 4.6, lane] },
            { from: flat, over: 0.01, to: [-s * 1, lane], jump: true }, { from: flat, over: gone - flat, to: off!, steady: true },
            { from: gone, over: 0.01, to: [s * 2.6, lane], jump: true }, { from: gone, over: 2.3, to: [s * 13.5, lane - 0.6], steady: true },
          ]),
        ],
        ...(shoots && { props: [arrow(blow, [s * 0.1, -0.2]), arrow(flat + 0.55, [s * 0.9, lane - 0.5]), arrow(flat + 1.25, [s * 4.1, lane + 0.3])] }),
        cuts: [cut(0, side(shoots ? -s * 1.4 : -s * 0.3, shoots ? 6.4 : 5.4)), follow(flat, [-s * 1, lane], off!, { lead: -0.1, far: 5.2 }), cut(gone, { from: [-s * 2.9, 1.65, lane + 1.5], at: [s * 4, 1.0, lane - 0.4], fov: 38 }, 0.97)], length: gone + 2.4, deed: turn + 0.6,
      };
    }
    case 'threaten': {
      if (scene.bow === actor.id && foes[0]) {
        // With a bow, from where nobody has seen him yet.
        const [here, there]: Spot[] = [[s * 4.2, -0.3], [-s * 2.5, 0.1]];
        return {
          parts: [
            part(actor, [s * 13, lane], ahead, 'lower', [{ from: 0, over: 2, to: here!, steady: true }, { from: 1.9, over: 0.5, face: look(here!, there!) }, { from: 2.3, over: 1.1, stance: 'draw' }], { carry: 'bow' }),
            part(foes[0], there!, back, foes[0].role === 'king' ? 'still' : 'stand', [{ from: 2.6, over: 1.2, face: toward(s * 0.1, 1) }, { from: 6.2, over: 0.6, face: look(there!, here!) }]),
            ...(foes[1] ? [part(foes[1], scene.inLine ? [-s * 3.9, 0.3] : [-s * 2.9, -1.5], back, 'stand', [{ from: 4, over: 1, face: toward(-s * 0.3, 1) }])] : []),
          ],
          cuts: [wide(), cut(2.6, close(here!, 1.55, -s * 1.1)), cut(5, { from: [here![0] + s * 1.5, 1.9, 1.7], at: [there![0], 1.05, there![1]], fov: 34 })], length: 8,
        };
      }
      const [first, second] = foes;
      // Side by side, or one behind the other.
      const one: Spot = second ? (scene.inLine ? [-s * 0.95, 0.15] : [-s * 1.3, 0.75]) : [-s * 1.15, 0];
      const two: Spot = scene.inLine ? [-s * 2.15, -0.45] : [-s * 1.25, -1.0];
      const stand: Spot = [s * 0.85, 0];
      const arrive = 1.0;
      const startled = (at: Spot, wait: number): Step[] => [{ from: arrive + wait, over: 0.4, stance: 'guard' }, { from: arrive + wait, over: 0.5, to: [at[0] - s * 0.55, at[1]] }];
      return after({
        parts: [
          // Straight at them, and stops with the point at their chest.
          part(actor, [s * 6.2, 0.7], ahead, 'carry', [
            { from: 0, over: arrive + 0.1, to: stand }, { from: 0, over: 0.3, stance: 'point' }, { from: arrive - 0.15, over: 0.4, face: look(stand, one) + s * 0.12 },
            ...(second && !scene.inLine ? [{ from: arrive + 0.75, over: 0.45, face: look(stand, two) + s * 0.05 }] : []),
          ]),
          part(first!, one, back, first!.role === 'king' ? 'still' : 'stand', startled(one, 0.1)),
          ...(second ? [part(second, two, back, 'stand', scene.inLine ? [] : startled(two, 0.8))] : []),
        ],
        cuts: push(second ? { from: [s * 1.5, 1.6, 4.9], at: [-s * 0.3, 1.0, -0.1], fov: 36 } : pick(side(0, 5), over())), length: arrive + (second ? 2.2 : 1.7),
      }, 'point');
    }
    case 'open': {
      const [behind] = friends;
      const [target] = foes;
      if (scene.bow === behind!.id) {
        const [from, there]: Spot[] = [[s * 2.6, 0.15], [-s * 2.6, 0]];
        return after({
          parts: [
            part(actor, [s * 0.6, 0], ahead, 'stand', [{ from: 0.2, over: 1.2, to: [s * 0.8, -1.8], face: toward(s * 0.1, -1), stance: 'carry' }, { from: 1.35, over: 0.5, stance: 'stand', face: ahead }]),
            part(behind!, from!, look(from!, there!), 'lower', aims(1.3), { carry: 'bow' }),
            part(target!, there!, back, target!.role === 'king' ? 'still' : 'stand', [{ from: 2.6, over: 0.4, stance: 'guard' }]),
          ],
          cuts: [cut(0, side(s * 0.8, 5.4)), cut(2.3, { from: [from![0] + s * 1.5, 1.9, 1.8], at: [there![0], 1.05, there![1]], fov: 36 })], length: 4.6,
        });
      }
      return after({
        parts: [
          part(actor, [s * 0.35, 0], ahead, 'stand', [{ from: 0.2, over: 1.2, to: [s * 0.55, -1.7], face: toward(s * 0.1, -1), stance: 'carry' }, { from: 1.35, over: 0.5, stance: 'stand', face: ahead }]),
          part(behind!, [s * 1.35, 0.15], ahead, 'stand', [{ from: 1.1, over: 0.45, stance: 'point' }]),
          part(target!, [-s * 1.45, 0], back, target!.role === 'king' ? 'still' : 'stand', [{ from: 1.5, over: 0.4, stance: 'guard' }, { from: 1.5, over: 0.6, to: [-s * 1.65, 0] }]),
        ],
        cuts: push(side(0, 5.4)), length: 2.5,
      });
    }
    case 'cover': {
      // In through the gateway. The gate comes down, and somebody stands in front of it.
      const [door, inside, post]: Spot[] = [[s * 0.25, -1.3], [0, -5.1], [-s * 0.1, -1.7]];
      const falls = 6.6;
      return {
        parts: [
          part(actor, [s * 5.2, 1.0], ahead, 'carry', [
            { from: 0, over: 3.4, to: door! }, { from: 3.1, over: 0.6, face: Math.PI * (s < 0 ? 1 : -1) }, { from: 3.4, over: 1.9, to: inside! }, { from: 5.4, over: 0.9, face: 0, stance: 'still' },
            { from: 10.2, over: 1.2, to: [0, -4.4] },
          ]),
          part(friends[0]!, [s * 6.4, 1.7], ahead, 'carry', [{ from: 3.4, over: 4.2, to: post! }, { from: 7.4, over: 0.7, face: 0, stance: 'stand' }, { from: 8.6, over: 0.35, stance: 'guard', hard: true }]),
        ],
        props: [{ what: 'portcullis', black: false, at: [0, -3.72], since: falls, over: 0.55 }],
        cuts: [
          wide(), cut(3.5, { from: [s * 1.7, 1.6, 2.6], at: [0, 1.5, -4], fov: 44 }), cut(falls - 0.5, { from: [-s * 1.05, 0.55, -0.9], at: [0.05, 1.65, -3.8], fov: 58 }, 1),
          cut(falls + 1.5, { from: [-s * 1.5, 0.75, 1.9], at: [post![0], 1.2, post![1]], fov: 40 }), cut(11, { from: [s * 0.75, 1.75, -7.4], at: [-s * 0.1, 1.35, -2.5], fov: 44 }, 0.9),
        ],
        length: 14, alone: true,
      };
    }
    case 'crown':
      return after({
        parts: [
          ...(dead ? [body(dead, [-s * 1.3, 0.5])] : []),
          part(actor, [s * 5.4, 0.4], ahead, 'carry', [{ from: 0, over: 1.4, to: [0, 0] }, { from: 1.3, over: 0.6, stance: 'kneel', face: toward(-s * 0.5, 1) }], { until: 2.5 }),
          part({ ...actor, role: scene.becomes! }, [0, 0], toward(-s * 0.5, 1), 'kneel', [{ from: 2.8, over: 0.9, stance: 'still' }], { since: 2.5 }),
          ...foes.map((one) => watcher(one)),
        ],
        cuts: push({ from: [-s * 0.8, 0.95, 4.7], at: [0, 1.05, 0], fov: 35 }, 0.88), length: 4, dip: 2.5,
      });
    case 'mate': {
      const [king] = foes;
      const own = friends[0];
      return after({
        parts: [
          part(own ?? actor, [s * 2.8, 0.45], ahead, 'carry', [{ from: 0.5, over: 1.9, to: [s * 1.75, 0.3] }, { from: 2.0, over: 0.6, stance: 'still' }]),
          ...(own ? [part(scene.becomes ? { ...actor, role: scene.becomes } : actor, [s * 0.45, -0.95], look([s * 0.45, -0.95], [-s * 0.95, 0]), 'guard', [{ from: 0.2, over: 0.4, stance: scene.bow === actor.id ? 'draw' : 'point' }], scene.bow === actor.id ? { carry: 'bow' } : {})] : []),
          part(king!, [-s * 0.95, 0.05], back, 'guard', [{ from: 1.2, over: 0.7, stance: 'still' }, { from: 2.5, over: 0.8, stance: 'yield' }]),
          ...(dead ? [body(dead, [-s * 2.2, 0.8])] : []),
        ],
        cuts: push({ from: [s * 0.5, 1.5, 5.4], at: [s * 0.3, 0.98, -0.1], fov: 36 }, 0.88), length: 4.2,
      });
    }
    case 'leave': {
      // Past the winner's shoulder, watching the other one go.
      const w = -s;
      return {
        parts: [
          part(foes[0]!, [w * 0.75, 1.5], toward(-w * 0.5, -1), 'still'),
          part(actor, [-w * 0.5, 0.4], toward(w * 0.35, 1), 'still', [
            { from: 0.7, over: 0.7, stance: 'bow' }, { from: 1.5, over: 0.7, face: toward(-w * 0.4, -1), stance: 'carry' }, { from: 1.9, over: 2.4, to: [-w * 1.1, -1.7] }, { from: 4.1, over: 0.5, stance: 'bow' },
          ]),
        ],
        cuts: push({ from: [w * 1.3, 1.75, 5.4], at: [-w * 0.15, 1.1, -0.4], fov: 35 }, 0.95), length: 4.6,
      };
    }
    case 'truce':
      return {
        parts: [
          part(actor, [s * 1.5, 0.1], ahead, 'guard', [{ from: 0.4, over: 0.9, stance: 'still' }, { from: 1.7, over: 0.9, stance: 'bow' }]),
          part(foes[0]!, [-s * 1.5, 0.1], back, 'guard', [{ from: 0.6, over: 0.9, stance: 'still' }, { from: 2.0, over: 0.9, stance: 'bow' }]),
        ],
        cuts: push(side(0, 5.4), 0.94), length: 3.2,
      };
    case 'meet':
      return {
        parts: [part(actor, [s * 1.75, 0.75], toward(-s, -0.25), 'still', [{ from: 6, over: 1.2, face: toward(-s * 0.7, 1) }]), part(foes[0]!, [-s * 1.65, -0.4], toward(s, 0.6), 'still')],
        cuts: [[0, { from: [4, 7.5, 24], at: [0, 3.4, -8], fov: 40 }, { from: [3, 4, 16], at: [0, 2.2, -5], fov: 40 }], cut(4.2, { from: [s * 3.6, 1.9, 4.2], at: [-s * 1.2, 1.25, -0.4], fov: 38 }), cut(7.6, close([-s * 1.65, -0.4], 1.62, s * 0.9))], length: 10,
      };
  }
}
