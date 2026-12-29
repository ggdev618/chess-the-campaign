// Replays a finished game and reports any picture that is false, or that doesn't fit its sentence.
// It uses the rules of chess, the map and the list of names, and nothing else from the story.
import type { Color, Role } from 'chessops/types';
import { Game, type PieceId } from '../src/chess/game.ts';
import type { Beat, Story } from '../src/story/director.ts';
import { columnOf, groundOf, rowOf } from '../src/story/map.ts';
import type { Person, Scene } from '../src/story/scene.ts';

const side = (id: PieceId): Color => (id.startsWith('white') ? 'white' : 'black');
const everyoneIn = (scene: Scene): Person[] => [scene.actor, ...scene.friends, ...scene.foes, ...(scene.dead ? [scene.dead] : [])];
/** Not here and now. */
const ELSEWHERE = /memory|home|grave/;

export function falsePictures(played: Game, story: Story, beats: Beat[]): string[] {
  const wrong: string[] = [];
  const game = new Game();
  const killed = new Map<PieceId, { square: number; role: Role }>();
  /** Whose ribbon can be seen by now. */
  const tied = new Set<PieceId>();
  const name = (id: PieceId) => story.cast.named.get(id)?.name;
  played.moves.forEach((move, i) => {
    const before = game.position().clone();
    const were = new Map([...game.pieces()].map(([square, id]) => [id, before.board.get(square)!.role]));
    const squares = new Map([...game.pieces()].map(([square, id]) => [id, square]));
    game.play(move.uci);
    const after = game.position();
    const are = new Map([...game.pieces()].map(([square, id]) => [id, { square, role: after.board.get(square)!.role }]));
    if (move.captured) killed.set(move.captured.piece, { square: move.captured.square, role: were.get(move.captured.piece)! });
    const isVictim = ({ id }: Person) => id === move.captured?.piece;
    const { entries } = beats[i + 1]!;
    const main = entries.findIndex((e) => e.kind === 'move');
    for (const { kind, who } of entries.flatMap((e) => e.claims ?? [])) {
      if (kind === 'bond: intro') for (const id of [who.a!, who.b!]) tied.add(id);
    }

    entries.forEach(({ text, scene, kind }, nth) => {
      const say = (what: string) => wrong.push(`${move.ply}. ${move.san} (${kind}, ${scene?.action}): ${what}. "${text}"`);
      if (!scene) return say('there is no picture');
      const everyone = everyoneIn(scene);
      if ((kind === 'memory') !== !!scene.past) say('wrong about when it happens');
      if (kind === 'memory') {
        const [killer, victim] = [scene.actor.id, scene.action === 'kill' ? scene.foes[0]?.id : scene.dead?.id];
        const real = played.moves.find((m) => m.captured?.piece === victim);
        if (!victim || real?.piece !== killer || real.ply >= move.ply) say('it never happened');
        if (!text.includes(name(killer)!)) say(`${killer} isn't mentioned`);
        return;
      }
      if (new Set(everyone.map(({ id }) => id)).size !== everyone.length) say('somebody is there twice');
      if (everyone.length > 4) say('too many people');
      for (const { id, role, yours, ribbon } of everyone) {
        if (yours !== (side(id) === story.you)) say(`${id} is on the wrong side`);
        const known = are.get(id)?.role ?? killed.get(id)?.role;
        const was = nth === main && id === move.piece ? were.get(id) : known;
        if (was !== role) say(`${id} is a ${was}, not a ${role}`);
        const pair = story.cast.bonds.find(({ a, b }) => a === id || b === id);
        if (ribbon !== (tied.has(id) ? pair?.ribbon : undefined)) say(`${id} wears the wrong ribbon`);
      }
      // Whoever has been killed isn't walking about.
      if (nth > main) {
        for (const one of everyone) if (killed.has(one.id) !== (one === scene.dead)) say(`${one.id} is ${killed.has(one.id) ? 'dead' : 'alive'}`);
      }
      if (!ELSEWHERE.test(scene.action) && !['truce', 'leave'].includes(scene.action) && kind !== 'ending') {
        const at = are.get(scene.actor.id)?.square ?? killed.get(scene.actor.id)?.square;
        if (at !== undefined && scene.ground !== groundOf(at, story.you)) say(`it doesn't happen at the ${scene.ground}`);
        // Everybody in the background is really there, or really died there.
        for (const { person, ahead, right, dead } of scene.around ?? []) {
          const real = dead ? killed.get(person.id) : are.get(person.id);
          if (!real || (!dead && killed.has(person.id))) { say(`${person.id} isn't there`); continue; }
          if (everyone.some(({ id }) => id === person.id)) say(`${person.id} is there twice`);
          if (rowOf(real.square, story.you) - rowOf(at!, story.you) !== ahead || columnOf(real.square, story.you) - columnOf(at!, story.you) !== right) say(`${person.id} is somewhere else`);
          if (groundOf(real.square, story.you) !== scene.ground) say(`${person.id} is in another place`);
          if (real.role !== person.role) say(`${person.id} is a ${real.role}`);
        }
      }
      if (nth === main) {
        // If it reaches into another place, one of them is there, and otherwise they are all here.
        const elsewhere = [...scene.foes, ...scene.friends].filter(({ id }) => are.has(id)).map(({ id }) => groundOf(are.get(id)!.square, story.you)).filter((ground) => ground !== scene.ground);
        if (scene.beyond ? !elsewhere.includes(scene.beyond) : elsewhere.length && !/kill|crown|cover|truce/.test(scene.action)) say(`wrong about reaching ${scene.beyond ?? elsewhere[0]}`);
        return;
      }
      // Somebody in every other picture is who the words are about.
      if (kind === 'bond' && !/bothDead/.test(kind)) {
        const pair = story.cast.bonds.find(({ a, b }) => everyone.some(({ id }) => id === a || id === b));
        if (!pair && scene.actor.role !== 'king') say('neither of them is there');
      }
    });

    // The picture of the move itself.
    const { scene, text, claims = [] } = entries[main]!;
    if (!scene) return;
    const say = (what: string) => wrong.push(`${move.ply}. ${move.san} (${scene.action}): ${what}. "${text}"`);
    for (const person of everyoneIn(scene)) {
      const { id, role } = person;
      const standing = person !== scene.dead && !isVictim(person);
      if (standing && !are.has(id)) say(`${id} is dead`);
      if (person === scene.dead && !killed.has(id)) say(`${id} is alive`);
      // Nobody turns up without being mentioned, except whoever is held off when somebody protects a commander.
      const heldOff = scene.action === 'shield' && scene.friends[0]?.role === 'king';
      const mentioned = text.includes(name(id) ?? '?');
      if (!heldOff && role !== 'king' && person !== scene.actor && !/kill|open|mate|crown/.test(scene.action) && !mentioned) say(`${role} isn't mentioned`);
    }
    if (name(scene.actor.id) && scene.action !== 'truce' && scene.actor.role !== 'king' && !text.includes(name(scene.actor.id)!)) say(`${name(scene.actor.id)} isn't mentioned`);
    if (scene.friends.some(({ id }) => side(id) !== side(scene.actor.id))) say('a friend is an enemy');
    if (scene.foes.some(({ id }) => side(id) === side(scene.actor.id))) say('an enemy is a friend');
    if (scene.action !== 'truce' && scene.actor.id !== move.piece) say('somebody else moved');
    if (move.captured) {
      const shown = scene.action === 'kill' ? scene.foes[0] : scene.action === 'truce' ? undefined : scene.dead;
      if (scene.action !== 'truce' && (!shown || !isVictim(shown))) say('the one who was killed is missing');
    } else if (scene.action === 'kill') say('nobody was killed');
    const king = [...are].find(([id, { role }]) => role === 'king' && side(id) !== move.color)![0];
    if (move.check && !['shield', 'cover'].includes(scene.action) && !scene.foes.some(({ id }) => id === king)) say('the commander in danger is missing');
    if ((scene.action === 'mate') !== (game.end?.reason === 'checkmate')) say('wrong about mate');
    if (scene.action !== 'truce' && scene.becomes !== move.promotion) say('wrong about promotion');
    // A bow is for whoever is out of reach of a sword, and for nobody else.
    if (scene.bow && !claims.some(({ kind }) => kind === 'takes the tower')) {
      const target = scene.action === 'shield' ? scene.friends[0]! : scene.action === 'escape' ? scene.actor : (scene.action === 'mate' && scene.dead) || scene.foes[0]!;
      const then = scene.action === 'shield' || scene.action === 'escape' || !are.has(target.id) ? squares : new Map([...are].map(([id, { square }]) => [id, square]));
      const [from, to] = [then.get(scene.bow)!, then.get(target.id)!];
      if (Math.max(Math.abs((from & 7) - (to & 7)), Math.abs((from >> 3) - (to >> 3))) <= 2) say('a bow for somebody close by');
      if (!/bishop|rook|queen/.test(were.get(scene.bow)!)) say(`a bow for a ${were.get(scene.bow)}`);
    } else if (!scene.bow && ['kill', 'threaten'].includes(scene.action) && scene.steps! > 2 && /bishop|rook|queen/.test(scene.actor.role)) say('too far away for a sword');
    if (scene.steps !== undefined && scene.steps < 1) say('no distance at all');
    if (/\b(bow|arrow|took aim|clear shot)\b/.test(text) && scene.action !== 'tower' && !scene.bow) say('too close for a bow');
  });
  return wrong;
}
