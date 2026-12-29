// Shows any one scene, for checking how it looks. For example:
//   scene-test.html?scene=kill&actor=knight&foes=pawn&time=6.5&place=woods&seed=3
// `lead=8` leaves eight seconds to say why, `steps=1` puts them side by side on the board, and `past` remembers it.
// `theirs` makes the commander's side act. Without `time` it plays, and a click plays it again.
import '../ui/app.css';
import type { Role } from 'chessops/types';
import { PLACES, type SetName } from '../stage/places.ts';
import { Stage } from '../stage/stage.ts';
import type { Ground } from '../story/map.ts';
import type { Action, Near, Person, Scene } from '../story/scene.ts';

const asked = new URLSearchParams(location.search);
const yours = !asked.has('theirs');
const people = (name: string, side: boolean): Person[] => (asked.get(name) ?? '').split(',').filter(Boolean)
  .map((role, i) => ({ id: `${name}${i}`, role: role as Role, yours: side, ...(asked.has('ribbon') && { ribbon: Number(asked.get('ribbon')) }) }));
const [actor = { id: 'a', role: 'knight' as Role, yours }] = people('actor', yours);
const [dead] = people('dead', !yours);
// `around=pawn:1:0,knight:0:-1,pawn:2:1:theirs,pawn:0:2:dead`: who else is there, counted in squares.
const around: Near[] = (asked.get('around') ?? '').split(',').filter(Boolean).map((one, i) => {
  const [role, ahead, right, ...more] = one.split(':');
  return { person: { id: `n${i}`, role: role as Role, yours: !more.includes('theirs') }, ahead: Number(ahead), right: Number(right), ...(more.includes('dead') && { dead: true as const }) };
});
const scene: Scene = {
  around,
  action: (asked.get('scene') ?? 'walk') as Action, ground: (asked.get('ground') ?? 'wheat') as Ground, actor, friends: people('friends', yours), foes: people('foes', !yours),
  ...(asked.has('item') && { item: asked.get('item') as 'shoe' }),
  ...(asked.has('steps') && { steps: Number(asked.get('steps')) }), ...(asked.has('past') && { past: true }),
  ...(asked.has('bow') && { bow: asked.get('bow')! as Scene['actor']['id'] }), ...(asked.has('line') && { inLine: true }), ...(dead && { dead }), ...(asked.has('becomes') && { becomes: asked.get('becomes') as Role }),
};
const place = asked.get('place');
const stage = await Stage.open({
  webgl: asked.has('webgl'), ...(asked.has('time') && { heldAt: Number(asked.get('time')) }), ...(place && place in PLACES && { place: place as SetName }),
});
Object.assign(stage.canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%' });
document.body.append(stage.canvas);
Object.assign(window, { stage });
const play = () => { stage.begin(Number(asked.get('seed') ?? 1)); void stage.show(scene, 0, Number(asked.get('lead') ?? 0)); };
play();
onclick = play;
