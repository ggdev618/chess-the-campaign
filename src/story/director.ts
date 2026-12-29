// Tells the battle between you and the enemy commander. It never changes the chess,
// only reacts to moves already played, and never sees an engine's opinion.
import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { Game, PieceId, PlayedMove } from '../chess/game.ts';
import { seeded } from '../random.ts';
import { Battle, type Claim } from './battle.ts';
import { colorOf, FactReader, firstRole, startKing, type Fact } from './facts.ts';
import type { Hunt } from './ideas.ts';
import type { Ground } from './map.ts';
import { Cast, THREADS, type Bond, type ThreadKind } from './people.ts';
import type { Action, Person, Scene } from './scene.ts';
import { BAR, EXTRAS, forQuiet } from './rating.ts';
import { MOVES, type CommanderStory, type Ending, type Shown, type Somebody, type Turn, type War, type When } from './war.ts';
import { fill, inWords, type Who } from './words.ts';

export interface Enemy { id: string; name: string }
/** The story about somebody who really plays, and isn't one of the commanders. */
export const FRIEND = 'friend';

export type Tier = 'quick' | 'strike' | 'scene';
export type Result = 'win' | 'loss' | 'draw';

export interface StoryEntry {
  ply: number;
  /**
   * "move" says what a move was and why, after "memory" if there is something to remember first. "bond" is about
   * people who belong together, and "death" about anybody else who has lost somebody. "turn" and "aside" are about
   * you and the commander, and "standing" says who holds the valley.
   */
  kind: 'opening' | 'memory' | 'move' | 'death' | 'bond' | 'turn' | 'aside' | 'standing' | 'ending' | 'after';
  text: string;
  /** What it looks like. */
  scene?: Scene;
  /** How many letters come before the thing itself happens. */
  setup?: number;
  /** What is being claimed, for whoever checks it. */
  claims?: Claim[];
  /** Not worth mentioning: nobody reads, hears or sees it. */
  untold?: true;
  /** Small, but the other player is being told something now, and nobody should be left waiting without a scene. */
  shared?: true;
  /** How much it matters, from 0 to about 100. */
  rating?: number;
}

export interface Beat {
  facts: Fact[];
  /** How big the moment is. Later this chooses the kind of shot. */
  tier: Tier;
  entries: StoryEntry[];
}

/** Everything about a move, before it is settled whether the move itself is told. */
interface Draft { facts: Fact[]; tier: Tier; entries: StoryEntry[]; ply: number; told: boolean; note(): void }
interface Said { text: string; claims: Claim[]; rating: number }
const NOTHING: Said = { text: '', claims: [], rating: 0 };

/** Moves between two things about the commander. */
const ASIDE_EVERY = 5;
const GAP = 3;
/** Moves between two quiet things about people who belong together, and between two introductions. */
const NEAR_EVERY = 7;
const BIND_EVERY = 6;
/** More than this at once is too much to follow. */
const MOST = 2;
/** Moves between two times when the story stops to say how things stand. */
const STOCK_EVERY = 16;
/** For this many moves after a death, nobody has to be told again how somebody took it. */
const SOON = 8;
/** Out of thirty-two, the commanders included. */
const FEW = 12;

export class Story {
  readonly war: War;
  readonly enemy: Enemy;
  readonly you: Color;
  readonly battle: Battle;
  readonly entries: StoryEntry[] = [];
  outcome?: Result;
  /** What you are called: "King" and the name that was typed in, if there was one. */
  readonly title: string;
  readonly cast: Cast;
  private commander: CommanderStory;
  private reader: FactReader;
  private turned = new Set<Turn>();
  private readonly asides: { when: When; text: string }[];
  private lastPersonal = 0;
  private lastAside = 0;
  private steady = false;
  private met = new Map<Bond, number>();
  private lastBond = 0;
  private lastIntro = -Infinity;
  private hunts: Hunt[] = [];
  private readonly usedThreads = new Map<string, number>();
  /** Apart from the one that picks sentences, so that a new sentence doesn't change who anybody is. */
  private random: () => number;
  /** What the other player is told about the same battle, from their side. Both computers work out both, so they always agree. */
  private readonly other?: Story;

  constructor(options: { war: War; enemy: Enemy; you: Color; seed: number; game: Game; king?: string; alone?: boolean }) {
    const { war, enemy, you, seed, game, king = '', alone = enemy.id !== FRIEND } = options;
    this.title = king ? `King ${king}` : 'the king';
    this.war = war;
    this.enemy = enemy;
    this.you = you;
    const commander = war.commanders[enemy.id];
    if (!commander) throw new Error(`The story has nothing about ${enemy.name}`);
    this.commander = commander;
    this.asides = [...commander.asides];
    const friend = enemy.id === FRIEND;
    this.cast = new Cast(you, seeded(seed ^ 0xca57), friend ? [king, enemy.name] : [king], friend);
    this.battle = new Battle({ you, yourName: king ? this.title : 'The king', cast: this.cast, enemy: { name: commander.called, shown: friend ? enemy.name : commander.called, pronoun: commander.pronoun }, texts: MOVES, random: seeded(seed), game });
    this.reader = new FactReader(game);
    this.random = seeded(seed ^ 0x5eed);
    if (!alone) this.other = new Story({ war, enemy: { id: FRIEND, name: king }, you: opposite(you), seed, game, king: enemy.name, alone: true });
  }

  /** What is told before the first move, each part with its own picture. */
  open(): Beat {
    const { war, commander, battle } = this;
    const entries = [...war.opening, ...commander.history, war.queen, war.closing].map(({ text, scene }): StoryEntry => ({
      ply: 0, kind: 'opening', text: battle.words.titled(this.cast.own(fill(text, { Y: this.title }))), scene: this.staged(scene),
    }));
    this.entries.push(...entries);
    return { facts: [], tier: 'scene', entries };
  }
  /** Finds or makes up the people in a picture of the opening. */
  private staged({ action, ground, actor, friends, foes, dead }: Shown['scene']): Scene {
    let extra = 0;
    const person = (who: Somebody): Person => {
      if (who === 'you' || who === 'them') return this.commanderOf(who === 'you' ? this.you : opposite(this.you));
      const [side, role] = who.split(' ') as ['our' | 'their', Person['role']];
      return { id: `${side === 'our' ? this.you : opposite(this.you)}-extra${extra++}`, role, yours: side === 'our' };
    };
    return { action, ground, actor: person(actor), friends: friends.map(person), foes: foes.map(person), ...(dead && { dead: person(dead) }) };
  }

  /** The last move that anything was said about, and the last one that mattered enough by itself. */
  private lastTold = 0;
  private lastMattered = 0;
  /** Call once after each move, before anything else happens in the game. */
  tell(game: Game, move: PlayedMove): Beat {
    const [mine, theirs] = [this.draft(game, move), this.other?.draft(game, move)];
    const loud = (draft?: Draft) => !!draft?.entries.some(({ untold }) => !untold);
    if (theirs) this.other!.settle(theirs, loud(mine) && !loud(theirs));
    return this.settle(mine, loud(theirs) && !loud(mine));
  }
  /** `along` is for a move that is told only because the other player is told something. */
  private settle({ facts, tier, entries, ply, told, note }: Draft, along: boolean): Beat {
    if (along) {
      for (const entry of entries) {
        delete entry.untold;
        entry.shared = true;
      }
    }
    if (told || along) note();
    this.entries.push(...entries);
    if (entries.some(({ untold }) => !untold)) this.lastTold = ply;
    if (entries.some(({ rating = 0 }) => rating >= BAR)) this.lastMattered = ply;
    return { facts, tier, entries };
  }
  private draft(game: Game, move: PlayedMove): Draft {
    const facts = this.reader.read(game, move);
    const { battle, you } = this;
    const { ply, piece, captured } = move;
    const quiet = ply - this.lastMattered - 1;
    const end = facts.find((f) => f.kind === 'end');
    const wasMoved = battle.past.moved.has(piece);
    // Whoever moves for the first time may turn out to belong to somebody.
    const bound = !end && !captured && !move.castled && !move.check && !wasMoved && ply - this.lastIntro >= BIND_EVERY && firstRole(piece) !== 'king'
      ? this.cast.bind(piece, battle.past) : undefined;
    const hunt = this.hunts.find((h) => h.by === piece);
    const said = battle.tell(game, move, quiet, ply - this.lastTold > 1, hunt);
    const told = said.told || !!end;
    const mark = (rating: number, worth = rating >= BAR) => ({ rating, ...(!worth && { untold: true as const }) });
    const entries: StoryEntry[] = [
      ...(said.memory ? [{ ply, kind: 'memory' as const, text: said.memory.text, scene: said.memory.scene, claims: [said.memory.claim], ...mark(said.rating, told) }] : []),
      { ply, kind: 'move', text: said.text, scene: said.scene, setup: said.setup, claims: said.claims, ...mark(said.rating, told) },
    ];
    const turns = end ? [] : this.turns(facts, move);

    // Whoever has lost somebody comes first, then you and the enemy.
    let close: StoryEntry | undefined;
    if (!end) {
      if (bound) {
        this.lastIntro = this.lastBond = ply;
        close = { ply, kind: 'bond', ...this.introduce(bound) };
      } else {
        const bond = this.bonds(move, quiet);
        // The death of a queen is told once, by itself.
        const queen = turns.some((turn) => turn.endsWith('queen dies'));
        close = bond ? { ply, kind: 'bond', ...bond } : captured && colorOf(captured.piece) === you && !queen ? this.mourn(move) : undefined;
      }
    }
    if (close) entries.push(close);
    for (const { kind, who } of close?.claims ?? []) battle.told.note(kind, who, ply);
    if (close && captured) battle.told.noteDeath(captured.piece, ply);
    const room = () => entries.filter(({ untold, kind }) => !untold && kind !== 'memory').length < MOST;
    const dead = { yourDead: inWords(battle.past.lost(you)), theirDead: inWords(battle.past.lost(opposite(you))) };
    for (const turn of turns) {
      // What isn't told now would not be the first time later.
      this.turned.add(turn);
      const rating = turn.endsWith('queen dies') ? EXTRAS['queen dies'] : /danger/.test(turn) ? EXTRAS['first danger'] : /kill first/.test(turn) ? EXTRAS['first death'] : EXTRAS['how it stands'];
      if (!room() && rating < EXTRAS['queen dies']) continue;
      this.lastPersonal = ply;
      entries.push({ ply, kind: 'turn', text: battle.words.titled(this.cast.own(fill(this.commander.turns[turn], dead))), scene: this.aboutCommander(game), rating });
    }
    if (!end && !turns.length && !close && room()) {
      const calm = !captured && !move.check;
      const stock = calm && EXTRAS['who holds what'] + forQuiet(quiet) >= BAR ? this.standing(ply) : undefined;
      if (stock) entries.push(stock);
      else {
        const rating = (captured ? EXTRAS['aside about a death'] : EXTRAS.aside) + forQuiet(quiet);
        const aside = rating >= BAR ? this.aside(move, said.scene.action) : undefined;
        if (aside) entries.push({ ply, kind: 'aside', text: aside, scene: this.aboutCommander(game), rating });
      }
    }
    if (end) entries.push(...this.end(end, game));
    return { facts, tier: end || turns.length || close ? 'scene' : captured ? 'strike' : 'quick', entries, ply, told, note: said.note };
  }

  /** Call if the game ended without a move, by time or resignation. */
  finish(game: Game): Beat {
    const facts = this.reader.finish(game);
    const entries = this.end(facts.find((f) => f.kind === 'end')!, game);
    this.entries.push(...entries);
    return { facts, tier: 'scene', entries };
  }

  /** Which ribbon everybody wears whose story you have been told. */
  ribbons(): Map<PieceId, number> {
    return new Map(this.cast.bonds.flatMap(({ a, b, ribbon }) => [[a, ribbon], [b, ribbon]] as const));
  }
  private commanderOf(color: Color): Person { return { id: startKing(color), role: 'king', yours: color === this.you }; }
  private groundOfKing(game: Game, color: Color): Ground { return this.battle.past.groundOf(game.position().board.kingOf(color)!); }
  /** The enemy commander, wherever they are. */
  private aboutCommander(game: Game): Scene {
    const color = opposite(this.you);
    return { action: 'commander', ground: this.groundOfKing(game, color), actor: this.commanderOf(color), friends: [], foes: [] };
  }

  private lastStock = 0;
  private lastHeld = '';
  /** Every now and then: who holds which part of the valley, and what it has cost. */
  private standing(ply: number): StoryEntry | undefined {
    if (ply - this.lastStock < STOCK_EVERY) return undefined;
    const { past } = this.battle;
    const parts = (['wheat', 'river', 'village', 'woods'] as const).map((ground) => {
      const many = (color: Color) => past.now.ids(color).filter((id) => past.now.role(id) !== 'king' && past.ground(id) === ground).length;
      const lead = many(this.you) - many(opposite(this.you));
      return { name: ground === 'village' ? 'the burned village' : `the ${ground}`, holder: lead > 0 ? 'you' as const : lead < 0 ? 'they' as const : undefined };
    });
    const list = (holder: 'you' | 'they') => { const names = parts.filter((one) => one.holder === holder).map(({ name }) => name); return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]; };
    const [yours, theirs] = [list('you'), list('they')];
    const held = `${yours} ${theirs}`;
    if ((!yours && !theirs) || held === this.lastHeld) return undefined;
    this.lastStock = ply;
    this.lastHeld = held;
    const { called } = this.commander;
    const who = yours && theirs ? `By now the king held ${yours}, and ${called} held ${theirs}.` : yours ? `By now the king held ${yours}.` : `By now ${called} held ${theirs}.`;
    const [lost, killed] = [past.lost(this.you), past.lost(opposite(this.you))];
    const cost = lost || killed ? ` The king ${lost ? `had lost ${inWords(lost)} of his people` : "hadn't lost anybody"}, and ${called} ${killed ? `had lost ${inWords(killed)}` : "hadn't lost anybody"}.` : ' Nobody had been killed yet.';
    return { ply, kind: 'standing', text: this.battle.words.titled(who + cost), scene: this.aboutYou(), rating: BAR };
  }

  /** Something about the commander that follows from what has just happened. */
  private aside(move: PlayedMove, action: Action): string | undefined {
    const { ply, captured } = move;
    if (ply < 4 || ply - Math.max(this.lastAside, this.lastPersonal) < ASIDE_EVERY) return undefined;
    const yours = move.color === this.you;
    const attack = /threaten|open/.test(action);
    const now: When | undefined = captured ? (colorOf(captured.piece) === this.you ? 'youLose' : 'theyLose')
      : move.castled ? (yours ? undefined : 'theyCastle') : attack ? (yours ? 'youAttack' : 'theyAttack') : /kill|cover|crown|mate|shield|escape/.test(action) || move.check ? undefined : 'quiet';
    const found = this.asides.findIndex(({ when }) => when === now);
    if (found < 0 || !now) return undefined;
    // The dead have just been spoken of, so there is no need to say again who it was.
    const v = captured ? this.cast.name(captured.piece) : '';
    this.lastAside = ply;
    return this.battle.words.titled(fill(this.asides.splice(found, 1)[0]!.text, { v }));
  }

  private sceneOf(action: Action, id: PieceId, more: Partial<Scene> = {}): Scene {
    const { battle } = this;
    const square = battle.past.now.at.get(id)!;
    const others = [...(more.friends ?? []), ...(more.foes ?? []), ...(more.dead ? [more.dead] : [])].map((one) => one.id);
    return { action, ground: battle.past.groundOf(square), actor: battle.person(id), friends: [], foes: [], around: battle.near(square, [id, ...others]), ...more };
  }
  /** One of the things that a death leads to, added to what has been said. */
  private thread(to: Said, kind: ThreadKind, who: Who, known: PieceId[]): Said {
    const { words } = this.battle;
    const options = THREADS[kind].flatMap((text) => { const said = words.tell(text, who, { E: this.commander.called }, known); return said ? [{ text, said }] : []; });
    if (!options.length) return to;
    const uses = ({ text }: { text: string }) => this.usedThreads.get(text) ?? 0;
    const fewest = Math.min(...options.map(uses));
    const fresh = options.filter((one) => uses(one) === fewest);
    const { text, said } = fresh[Math.floor(this.random() * fresh.length)]!;
    this.usedThreads.set(text, fewest + 1);
    return { ...to, text: `${to.text} ${words.tidy(said.text)}`.trim(), claims: [...to.claims, { kind, who }] };
  }

  private introduce({ a, b, across, texts }: Bond): Said & { scene: Scene } {
    const { battle } = this;
    const pair = across ? { friends: [], foes: [battle.person(b)] } : { friends: [battle.person(b)], foes: [] };
    return { text: battle.words.titled(fill(texts.intro, { A: texts.a.name, B: texts.b.name })), rating: EXTRAS.introduction, claims: [{ kind: 'bond: intro', who: { a, b } }], scene: { action: 'memory', ground: 'gate', actor: battle.person(a), ...pair } };
  }

  /** What this move means to people who belong together. */
  private bonds(move: PlayedMove, quiet: number): (Said & { scene: Scene }) | undefined {
    const { battle, cast } = this;
    const { past } = battle;
    const { ply, piece, captured } = move;
    const say = (bond: Bond, key: string, before = NOTHING, where = ''): Said => ({
      rating: EXTRAS['somebody close dies'], text: `${before.text} ${battle.words.titled(fill((bond.texts as unknown as Record<string, string>)[key]!, { where }))}`.trim(),
      claims: [...before.claims, { kind: `bond: ${key}`, who: { a: bond.a, b: bond.b } }],
    });
    if (captured) {
      const victim = captured.piece;
      const over = () => this.sceneOf('over', piece, { dead: battle.person(victim) });
      const bond = cast.bondOf(victim);
      const done = (said: Said, scene: Scene) => { this.lastBond = ply; return { ...said, scene }; };
      if (bond) {
        const [who, other] = bond.a === victim ? ['a', bond.b] as const : ['b', bond.a] as const;
        const lookedFor = this.hunts.find((h) => h.by === victim);
        this.hunts = this.hunts.filter((h) => h.by !== victim);
        if (!past.alive(other)) {
          const how = !lookedFor ? NOTHING : lookedFor.killer === piece ? this.thread(NOTHING, 'same killer', { k: piece }, [piece, victim, other])
            : past.alive(lookedFor.killer) ? this.thread(NOTHING, 'never reached', { s: victim, k: lookedFor.killer, q: other }, [victim, other]) : NOTHING;
          return done(say(bond, 'bothDead', how), { ...this.aboutYou(), action: 'commander' });
        }
        if (other === piece) return done(say(bond, who === 'a' ? 'bKills' : 'aKills'), over());
        const news = say(bond, `${who}Dies`, NOTHING, battle.whereIs(other));
        // Whoever is left wants a name.
        const vow = colorOf(piece) !== colorOf(other) && past.roleOf(piece) !== 'king' && !bond.across;
        if (vow) this.hunts.push({ by: other, for: victim, killer: piece });
        return done(vow ? this.thread(news, 'vow', { s: other, k: piece }, [other, victim]) : news, this.sceneOf('grieve', other));
      }
      const hunt = this.hunts.find((h) => h.killer === victim);
      if (hunt) {
        this.hunts = this.hunts.filter((h) => h !== hunt);
        const mine = cast.bondOf(hunt.by)!;
        // Struck down at once, or while everybody still has it in mind. It has been said how they took it.
        if (ply - past.death(hunt.for)!.ply <= SOON) return undefined;
        if (hunt.by === piece) return done(say(mine, mine.a === piece ? 'aAvenges' : 'bAvenges'), over());
        if (past.alive(hunt.by)) return done(this.thread({ ...NOTHING, rating: EXTRAS['somebody known dies'] }, 'robbed', { s: hunt.by, k: victim, g: piece, q: hunt.for }, [victim, piece]), this.sceneOf('grieve', hunt.by));
      }
      return undefined;
    }
    const bond = cast.bondOf(piece);
    if (!bond || move.check || move.promotion || move.castled || EXTRAS.together + forQuiet(quiet) < BAR) return undefined;
    const other = bond.a === piece ? bond.b : bond.a;
    const times = this.met.get(bond) ?? 0;
    if (!past.alive(other) || times >= 2 || ply - this.lastBond < NEAR_EVERY || past.ground(piece) !== past.ground(other)) return undefined;
    this.met.set(bond, times + 1);
    this.lastBond = ply;
    const partner = battle.person(other);
    return { text: battle.words.titled(bond.texts.near[times]!), rating: EXTRAS.together + forQuiet(quiet), claims: [{ kind: 'bond: near', who: { a: bond.a, b: bond.b } }], scene: bond.across ? this.sceneOf('across', piece, { foes: [partner] }) : this.sceneOf('together', piece, { friends: [partner] }) };
  }
  /** You, wherever you are. */
  private aboutYou(): Scene {
    const king = startKing(this.you);
    return { action: 'commander', ground: this.battle.past.ground(king), actor: this.battle.person(king), friends: [], foes: [] };
  }

  /** What one of yours meant to somebody who had looked after them, or been looked after, or to you. */
  private mourn(move: PlayedMove): StoryEntry | undefined {
    const { past } = this.battle;
    const { ply } = move;
    const victim = move.captured!.piece;
    const alive = (id: PieceId) => id !== victim && past.alive(id) && past.roleOf(id) !== 'king' && colorOf(id) === this.you;
    const failed = past.helps.findLast((h) => h.to === victim && alive(h.by));
    const saved = past.helps.findLast((h) => h.by === victim && alive(h.to));
    const [g, kind] = saved ? [saved.to, 'saved for this' as const] : failed ? [failed.by, 'guard failed' as const] : [];
    if (g && kind) {
      const said = this.thread({ ...NOTHING, rating: EXTRAS['somebody known dies'] }, kind, { g, v: victim }, [victim]);
      if (said.text) return { ply, kind: 'death', ...said, scene: this.sceneOf('grieve', g) };
    }
    const known = this.cast.named.get(victim);
    if (!known?.dead || !this.cast.knows(victim)) return undefined;
    return { ply, kind: 'death', rating: EXTRAS['somebody known dies'], text: this.battle.words.titled(known.dead), claims: [{ kind: 'dead', who: { v: victim } }], scene: this.aboutYou() };
  }

  /** What this move changed between you and the commander. Each is told once. */
  private turns(facts: Fact[], move: PlayedMove): Turn[] {
    const yours = move.color === this.you;
    const deaths = this.battle.past.dead.length;
    const now: Turn[] = [];
    if (move.captured) {
      if (deaths === 1) now.push(yours ? 'you kill first' : 'they kill first');
      // The queen they came with, not a pawn who was made one.
      if (firstRole(move.captured.piece) === 'queen') now.push(yours ? 'their queen dies' : 'your queen dies');
      if (deaths === 10) now.push('ten are dead');
    }
    if (move.check) now.push(yours ? 'they are in danger' : 'you are in danger');
    const untold = now.filter((turn) => !this.turned.has(turn));
    if (untold.length) return untold;

    // These stay true for a while, so they can wait for a gap. A lead counts once it
    // has lasted, so the middle of an exchange is not "winning".
    const lead = this.battle.past.lead(this.you);
    if (facts.some((f) => f.kind === 'lead')) this.steady = true;
    if (Math.abs(lead) < 5) this.steady = false;
    if (move.ply - this.lastPersonal < GAP) return [];
    const later: Turn[] = [
      ...(this.steady ? [lead > 0 ? 'you are winning' as const : 'you are losing' as const] : []),
      ...(32 - deaths <= FEW ? ['few are left' as const] : []),
    ];
    return later.filter((turn) => !this.turned.has(turn)).slice(0, 1);
  }

  private end({ ply, winner, how }: Extract<Fact, { kind: 'end' }>, game: Game): StoryEntry[] {
    this.outcome = !winner ? 'draw' : winner === this.you ? 'win' : 'loss';
    const mate = how === 'checkmate';
    const ending: Ending = this.outcome === 'draw' ? 'draw'
      : this.outcome === 'win' ? (mate ? 'win' : 'they leave') : mate ? 'loss' : 'you leave';
    const { results } = this.war;
    const result = ending === 'you leave' || ending === 'they leave' ? results[ending][how === 'time' ? 'time' : 'resign'] : results[ending];
    const loser = winner && opposite(winner);
    const kings = (action: Action, by: Color, ground: Ground): Scene => ({ action, ground, actor: this.commanderOf(by), friends: [], foes: [this.commanderOf(opposite(by))] });
    const { titled } = this.battle.words;
    const text = titled.call(this.battle.words, this.commander.endings[ending]);
    // One of the two kings dies, unless you got away or nobody won. Somebody who really plays is told the other side of it, so there nobody gets away.
    const killed = text.search(/[^.?!]*\bkilled (him|her|the king|King)\b/);
    const [before, after] = !loser ? [kings('truce', this.you, 'wheat'), kings('withdraw', this.you, 'wheat')]
      : ending === 'you leave' && killed < 0 ? [kings('withdraw', this.you, this.groundOfKing(game, this.you)), { ...this.aboutCommander(game), ground: 'theirPalace' as const }]
        : [kings('face', winner, this.groundOfKing(game, loser)), kings('kill', winner, this.groundOfKing(game, loser))];
    const entries: StoryEntry[] = [
      { ply, kind: 'ending', rating: 100, text: titled.call(this.battle.words, fill(result, { enemy: this.commander.called, Y: this.title })), scene: before },
      { ply, kind: 'ending', rating: 100, text, scene: after, ...(after.action === 'kill' && killed > 0 && { setup: killed }) },
    ];
    // What became of the people you know.
    for (const bond of this.cast.bonds) {
      const [a, b] = [bond.a, bond.b].map((id) => this.battle.past.alive(id));
      if (!a && !b) continue;
      const [one, two] = [this.battle.person(a ? bond.a : bond.b), this.battle.person(a ? bond.b : bond.a)];
      entries.push({ ply, kind: 'after', rating: 100, text: titled.call(this.battle.words, bond.texts[a && b ? 'bothLive' : a ? 'aLives' : 'bLives']),
        scene: a && b ? { action: 'home', ground: 'wheat', actor: one, friends: bond.across ? [] : [two], foes: bond.across ? [two] : [] } : { action: 'grave', ground: 'gate', actor: one, friends: [], foes: [], dead: two } });
    }
    return entries;
  }
}
