// Says what each move was, and why, in a few true sentences. The reasons come from `ideas.ts`, the memory from
// `chronicle.ts` and the wording from `words.ts`. Here the best of them are put together, with a picture to match.
import type { Color, Role, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import type { Game, PieceId, PlayedMove } from '../chess/game.ts';
import { Chronicle, FAR, steps } from './chronicle.ts';
import { colorOf, startKing, VALUE } from './facts.ts';
import { Ideas, SLIDES, type Hunt, type Idea } from './ideas.ts';
import { columnOf, rowOf, words } from './map.ts';
import type { Cast, ThreadKind } from './people.ts';
import { ACTION, PLAIN, type Action, type Near, type Person, type Scene } from './scene.ts';
import { Told } from './told.ts';
import { BAR, forQuiet, rate } from './rating.ts';
import { called, inWords, KING, TITLE, Words, type Foe, type Who } from './words.ts';
import type { Act, After, Kind, Line, MoveTexts, Why } from './war.ts';

/** One thing that a passage says, for whoever checks it. */
export interface Claim { kind: Kind | ThreadKind | `bond: ${string}` | 'meet' | 'dead'; who: Who; values?: Record<string, string> }
export interface Passage {
  text: string;
  /** How much of the text comes before the thing itself: why it happens. */
  setup: number;
  claims: Claim[];
  scene: Scene;
  /** An earlier death that explains this, to be seen again first. */
  memory?: { text: string; scene: Scene; claim: Claim };
  /** How much it matters, and whether that is enough to tell it. */
  rating: number;
  told: boolean;
  /** Call this if it really is told, so that it isn't said again too soon. */
  note(): void;
}

/** The most people and graves shown around a scene. */
const NEARBY = 5;
const GRAVES = 4;
/** Points off for a kind of sentence that was used a moment ago, or a lot. */
const JUST_USED = 9;
const RECENT = 5;
const EACH_USE = 2;
/** Points off for doing something about what was said a moment ago already. It can't always be helped. */
const AGAIN = 30;
/** A memory isn't shown again until this many moves have passed. */
const REMEMBER_AGAIN = 12;
/** Nor while everybody still has it in front of them. */
const FRESH = 12;
/** Someone new is introduced at most this often. */
const MEET_EVERY = 5;
/** What it adds to a move that you learn something about whoever makes it. */
const FOR_MEETING = 12;

/** What is done about something that has just been said. */
const URGENT: ReadonlySet<Kind> = new Set<Kind>(['steps in between', 'guards someone in danger', 'strikes back', 'finds the killer']);
/** Times when it is worth saying how many somebody has killed. */
const COUNTED = [3, 5, 8];

export class Battle {
  readonly past: Chronicle;
  readonly cast: Cast;
  readonly words: Words;
  readonly told = new Told();
  private readonly ideas: Ideas;
  private readonly you: Color;
  private readonly yourName: string;
  private readonly texts: MoveTexts;
  private readonly random: () => number;
  private readonly used = new Map<string, number>();
  private readonly usedAt = new Map<Kind, number>();
  private readonly deaths = new Map<PieceId, Scene>();
  private readonly recalled = new Map<PieceId, number>();
  private lastMeet = 0;
  private inCheck = false;

  constructor(options: { you: Color; yourName: string; enemy: Foe; cast: Cast; texts: MoveTexts; random: () => number; game: Game }) {
    this.past = new Chronicle(options.game, options.you);
    this.cast = options.cast;
    this.you = options.you;
    this.yourName = options.yourName;
    this.texts = options.texts;
    this.random = options.random;
    this.words = new Words(this.past, this.cast, this.you, options.enemy);
    this.ideas = new Ideas(this.past, this.cast, this.you);
  }

  /**
   * Call once after each move. `quiet` is how many moves have gone by since something mattered. If nothing was said about the last
   * move (`silent`), something is said about this one, however small it is.
   */
  tell(game: Game, move: PlayedMove, quiet: number, silent: boolean, hunt?: Hunt): Passage {
    const { past, cast, ideas } = this;
    past.read(game, move);
    const { piece, color, ply, captured } = move;
    const role = past.roles.get(piece)!;
    const wasInCheck = this.inCheck;
    const ground = past.groundOf(move.to);
    const place = words(ground);
    const base = {
      ...this.words.sides(color), at: place.at, to: past.groundOf(move.from) === ground ? place.along : place.to, place: place.place,
      n: inWords(past.count(color)), ...(past.count(color) > 2 && { left: inWords(past.count(color) - 1) }),
    };

    const choices: Idea<Act>[] = move.castled ? [{ kind: 'takes cover', score: 100, who: { a: move.castled.rook }, friends: [move.castled.rook] }]
      : captured ? ideas.kills(move, role, hunt)
        : move.promotion ? [] : ideas.quiet(game, move, role, wasInCheck, hunt);
    const ranked = this.rank(choices, ply);
    const act = ranked[0];
    const known_ = act && (cast.knows(piece) || Object.values(act.who).some((id) => id && id !== captured?.piece && cast.knows(id)));

    // Why comes first, unless you have only just been told. If it is about a death you saw, you see it again.
    const reasons = act ? this.rank(ideas.reasons(move, act, wasInCheck).filter(({ kind, who }) => !this.told.stale(kind, who, ply)), ply) : [];
    let why = reasons.find((one) => one.score >= 34);
    const claims: Claim[] = [];
    let setup = 0;
    const known: PieceId[] = [];
    const parts: string[] = [];
    const say = <K extends Kind>(idea: Idea<K>): Line | undefined => {
      const said = this.write(idea, { ...base, ...idea.values }, ply, known, role, parts.join(' '));
      if (!said) return undefined;
      parts.push(said.text);
      known.push(...said.people);
      claims.push({ kind: idea.kind, who: idea.who, values: { ...base, ...idea.values } });
      return said.line;
    };
    let memory: Passage['memory'];
    const killer = act && (why?.kind === 'why: x killed' ? why.who.x : act.kind === 'finds the killer' ? act.who.k : act.kind === 'kills a killer' ? act.who.v : undefined);
    const lost = why?.kind === 'why: x killed' ? why.who.q : act?.who.q;
    if (killer && lost && past.death(lost)?.by === killer && past.death(lost)!.ply < ply - FRESH && this.deaths.has(lost) && cast.knows(lost) && ply - (this.recalled.get(lost) ?? -Infinity) > REMEMBER_AGAIN) {
      const claim: Idea<Why> = { kind: 'why: x killed', score: 0, who: { x: killer, q: lost } };
      const said = this.write(claim, base, ply, [], role);
      if (said) {
        memory = { text: this.words.tidy(said.text), scene: { ...this.deaths.get(lost)!, past: true }, claim: { ...claim, values: base } };
        this.recalled.set(lost, ply);
        this.told.noteDeath(lost, ply);
        if (why?.kind === 'why: x killed') why = undefined;
      }
    }
    // How much it matters. A move that gets one of yours killed, saved or into danger does, and one that only gets ready doesn't.
    const target = act?.who.x;
    const helped = act?.kind === 'gets away' ? piece : act?.kind === 'guards someone in danger' ? act.who.p : undefined;
    const besides = captured ? undefined : choices.find(({ kind }) => kind === 'attacks one' || kind === 'attacks someone bigger')?.who.x;
    let rating = rate({
      act: act?.kind, first: ply === 1, check: move.check, promotion: !!move.promotion, known: !!known_, follows: !!why?.kind.includes('kill') || !!memory,
      ...(captured && { dead: { role: past.dead.at(-1)!.role, known: cast.knows(captured.piece) } }),
      ...(target && act.kind.startsWith('attacks') && { stake: past.now.worth(piece, target) ?? 0 }),
      ...(besides && { besides: past.now.worth(piece, besides) ?? 0 }),
      ...(helped && { stake: VALUE[past.roleOf(helped)] }),
      ...(target && act.kind === 'blocks the road' && { stopped: rowOf(past.now.at.get(target)!, colorOf(target)) }),
    }) + forQuiet(quiet);
    // Somebody new, if there is nothing more pressing to explain. A pawn who is nearly across is somebody you should know.
    const nearly = role === 'pawn' && rowOf(move.to, color) >= 6;
    const meets = (!why || nearly) && !memory && color === this.you && role !== 'king' && !move.castled && (nearly || ply - this.lastMeet >= MEET_EVERY) && ply > 1
      && rating + FOR_MEETING >= BAR && cast.canMeet(piece, nearly) ? cast.meet(piece) : undefined;
    if (meets) {
      this.lastMeet = ply;
      rating += FOR_MEETING;
      parts.push(meets.meet!.replace('{A}', meets.name));
      known.push(piece);
      claims.push({ kind: 'meet', who: { a: piece } });
    }
    const told = rating >= BAR || silent;
    // Some reasons leave no way to say clearly who did what. Then they are left out.
    const [first, already] = [parts.length, known.length];
    let line: Line | undefined;
    for (const idea of ranked) {
      for (const reason of why && idea === act ? [why, undefined] : [undefined]) {
        if (reason && !say(reason)) continue;
        setup = this.words.tidy(parts.join(' ')).length;
        line = say(idea);
        if (line) break;
        parts.length = first;
        known.length = already;
        claims.length = first;
      }
      if (line) break;
    }
    if (ranked.length && !line) throw new Error(`Nothing to say about ${move.san}`);
    const last = claims.at(-1);
    const done = ranked.find((one) => one.kind === last?.kind);

    if (move.promotion) {
      say<Act>({ kind: 'arrives', score: 0, who: { a: piece }, values: { new: TITLE[move.promotion] } });
    }
    this.remember(done, move);
    for (const idea of this.afterwards(move, done, choices, ranked, role, wasInCheck)) say(idea);
    const attacked = claims.find(({ kind }) => kind === 'also: attacks')?.who.x;

    const usual: Action = move.promotion ? 'crown' : line?.act ?? (done ? ACTION[done.kind] : 'walk');
    // Somebody going somewhere is less to look at than the one they have come for.
    const action: Action = attacked ? 'threaten' : usual;
    const scene = this.picture(game, move, role, action, action === usual ? done : { kind: 'attacks one', score: 0, who: { a: piece, x: attacked }, foes: [attacked!] }, done?.kind === 'takes the tower');
    if (captured) this.deaths.set(captured.piece, scene);
    this.inCheck = move.check;
    if (done) ideas.close(move, done, why);
    past.close(move);
    const text = this.words.tidy(parts.join(' '));
    return {
      text, setup: Math.min(setup, text.length), claims, scene, rating, told, ...(memory && { memory }),
      // Only what has really been said counts, not what was tried or left out.
      note: () => { for (const { kind, who } of claims) this.told.note(kind, who, ply); },
    };
  }

  /** Whoever has helped somebody is remembered for it. */
  private remember(act: Idea<Act> | undefined, { piece, ply }: PlayedMove): void {
    const p = act?.who.p;
    if (p && ['guards', 'guards someone in danger', 'steps in between', 'kills to save'].includes(act.kind)) this.past.helps.push({ by: piece, to: p, ply });
  }

  /** What else it does, or what it leaves behind: one thing, besides the danger to a commander. More than that is hard to follow. */
  private afterwards(move: PlayedMove, act: Idea<Act> | undefined, choices: Idea<Act>[], ranked: Idea<Act>[], role: Role, wasInCheck: boolean): Idea<After>[] {
    const { past } = this;
    const { piece: a, color, captured } = move;
    const foe = opposite(color);
    const found: Idea<After>[] = [];
    const danger = move.check && !(act?.kind.startsWith('attacks the commander') || act?.kind === 'ends it' || (act?.kind === 'opens the way' && past.roleOf(act.who.x!) === 'king'));
    if (danger) found.push({ kind: 'after: in danger', score: 100, who: {} });
    if (captured) {
      const v = captured.piece;
      const dead = past.dead.at(-1)!;
      const kills = past.kills(a).length;
      if (COUNTED.includes(kills) && role !== 'king') found.push({ kind: 'after: kills again', score: 60, who: { a }, values: { n: inWords(kills) } });
      const alone = dead.alone.find((id) => past.now.role(id) !== 'pawn');
      if (alone) found.push({ kind: 'after: left alone', score: 70, who: { v, y: alone } });
      if (dead.role !== 'queen' && past.count(foe, dead.role) === 0) found.push({ kind: 'after: none left', score: 55, who: {}, values: { vt: TITLE[dead.role] } });
      const next = past.now.ids(foe).filter((id) => past.now.role(id) !== 'king' && past.now.role(id) !== 'pawn' && (past.now.worth(a, id) ?? 0) > 0 && !past.before.reaches(a, id)).sort((x, y) => this.ideas.care(y) - this.ideas.care(x))[0];
      if (next && !move.check && role !== 'king' && !move.promotion) found.push({ kind: 'after: next', score: 50, who: { a, x: next } });
      if (wasInCheck && role !== 'king') found.push({ kind: 'after: safe again', score: 45, who: {} });
    } else if (act && role !== 'king' && !move.check) {
      // The next best thing about the same move, if it is of another sort.
      // An attack is always told, however often there has been one.
      const attack = choices.find((one) => ['attacks one', 'attacks someone bigger'].includes(one.kind));
      const guard = ranked.find((one) => one.kind === 'guards someone in danger');
      const attacking = /attacks|finds|opens|only one/.test(act.kind);
      const guarding = /guards|steps in/.test(act.kind);
      if (attack && !attacking && (act.who.x !== attack.who.x || act.kind === 'blocks the road')) found.push({ kind: 'also: attacks', score: 50, who: { a, x: attack.who.x }, foes: [attack.who.x!] });
      else if (guard && !guarding && act.who.p !== guard.who.p) found.push({ kind: 'also: guards', score: 40, who: { a, p: guard.who.p } });
    }
    const best = found.filter(({ kind, who }) => kind === 'also: attacks' || !this.told.stale(kind, who, move.ply)).sort((x, y) => y.score - x.score);
    return best.slice(0, best[0]?.kind === 'after: in danger' ? 2 : 1);
  }

  /** The best thing to say, a little less often if it has just been said. */
  private rank<K extends Kind>(ideas: Idea<K>[], ply: number): Idea<K>[] {
    return ideas.map((idea) => {
      const uses = this.texts[idea.kind].reduce((sum, { text }) => sum + (this.used.get(text) ?? 0), 0) / this.texts[idea.kind].length;
      const recent = !/^attacks (one|someone)/.test(idea.kind) && ply - (this.usedAt.get(idea.kind) ?? -Infinity) <= RECENT;
      const again = !idea.kind.startsWith('attacks') && this.told.stale(idea.kind, idea.who, ply);
      return { ...idea, score: idea.score - uses * EACH_USE - (recent ? JUST_USED : 0) - (again && !URGENT.has(idea.kind) ? AGAIN : 0) };
    }).sort((a, b) => b.score - a.score);
  }
  private write<K extends Kind>(idea: Idea<K>, values: Record<string, string>, ply: number, known: PieceId[], role: Role, before = ''): { text: string; people: PieceId[]; line: Line } | undefined {
    const still = this.still(idea.who);
    const { past } = this;
    const { a, x, k, p, v, f } = idea.who;
    const other = x ?? k ?? p;
    const where = a && other && past.ground(a) !== past.ground(other) ? 'apart' : 'together';
    const target = v ?? f ?? x ?? k;
    const range = a && target && this.farOff(a, target) ? 'far' : 'near';
    const possible = this.texts[idea.kind].filter((line) => (!line.role || line.role.includes(role as 'pawn')) && (!line.where || line.where === where) && (!line.range || line.range === range)).flatMap((line) => {
      const said = this.words.tell(line.text, idea.who, { ...values, ...(still && { still }) }, known);
      return said ? [{ ...said, line }] : [];
    });
    if (!possible.length) return undefined;
    // If somebody acts from one place on another, it is said, unless the reason has said it already.
    const told = other && before.includes(this.words.at(other));
    const crossing = where === 'apart' ? possible.filter(({ line }) => line.where && !(told && line.text.includes('.at}'))) : [];
    const plain = possible.filter(({ line }) => !line.where);
    const fitting = crossing.length ? crossing : where === 'apart' && plain.length ? plain : possible;
    // If it takes a bow, that is said.
    const aimed = range === 'far' ? fitting.filter(({ line }) => line.range) : [];
    const options = aimed.length ? aimed : fitting;
    const uses = ({ line }: { line: Line }) => this.used.get(line.text) ?? 0;
    const fewest = Math.min(...options.map(uses));
    const fresh = options.filter((one) => uses(one) === fewest);
    const chosen = fresh[Math.floor(this.random() * fresh.length)]!;
    this.used.set(chosen.line.text, fewest + 1);
    this.usedAt.set(idea.kind, ply);
    return chosen;
  }
  /** Whether one can only strike at the other with a bow. Whoever is killed was struck at from where the move began. */
  private farOff(a: PieceId, target: PieceId): boolean {
    const { before, now } = this.past;
    const [from, to] = now.has(target) ? [now.at.get(a), now.at.get(target)] : [before.at.get(a), before.at.get(target)];
    return from !== undefined && to !== undefined && SLIDES.includes(before.has(a) ? before.role(a) : now.role(a)) && steps(from, to) > FAR;
  }
  /** How somebody is who has lost the one they belonged to. */
  private still({ a }: Who): string | undefined {
    const bond = a && this.cast.bondOf(a);
    if (!bond || bond.across) return undefined;
    const texts = bond.texts as { aStill: string; bStill: string };
    const other = bond.a === a ? bond.b : bond.a;
    return this.past.alive(other) ? undefined : bond.a === a ? texts.aStill : texts.bStill;
  }

  // What it looks like.
  private picture(game: Game, move: PlayedMove, role: Role, action: Action, act: Idea<Act> | undefined, up: boolean): Scene {
    const { past } = this;
    const square = move.to;
    const scene = { ...this.staged(game, move, role, action, act), ground: past.groundOf(square) };
    const shown = [scene.actor, ...scene.friends, ...scene.foes, ...(scene.dead ? [scene.dead] : [])].map(({ id }) => id);
    const target = scene.foes[0] && (past.now.at.get(scene.foes[0].id) ?? past.before.at.get(scene.foes[0].id));
    const apart = target === undefined ? undefined : move.captured ? steps(move.from, move.captured.square) : steps(square, target);
    // Where the other one is, if that isn't here. Whoever is killed has been gone to.
    const met = ['kill', 'crown', 'cover', 'truce'].includes(scene.action) ? undefined : [...scene.foes, ...scene.friends].find(({ id }) => past.alive(id) && past.ground(id) !== scene.ground);
    const bow = this.archer(move, scene, up);
    return { ...scene, around: this.near(square, shown), ...(apart !== undefined && { steps: apart }), ...(bow && { bow }), ...(met && { beyond: past.ground(met.id) }) };
  }
  /** Who in this scene strikes, or would, from too far away for a sword. */
  private archer(move: PlayedMove, { action, actor, foes, friends }: Omit<Scene, 'ground'>, up: boolean): PieceId | undefined {
    const [by, target] = action === 'open' ? [friends[0]?.id, foes[0]?.id] : action === 'shield' || action === 'escape' ? [foes[0]?.id, action === 'shield' ? friends[0]?.id : actor.id]
      : ['kill', 'threaten', 'mate'].includes(action) ? [actor.id, (action === 'mate' && move.captured?.piece) || foes[0]?.id] : [];
    if (!by || !target) return undefined;
    // Whoever has just gone up a tower with a bow uses it.
    if (up) return by;
    // Whoever is held off or left behind was after them before this move.
    const { before, now } = this.past;
    const field = action === 'shield' || action === 'escape' ? before : now;
    if (field.has(by) && field.has(target) && field === before) return SLIDES.includes(before.role(by)) && steps(before.at.get(by)!, before.at.get(target)!) > FAR ? by : undefined;
    // A pawn who has just become a queen hasn't got one yet.
    return !move.promotion && this.farOff(by, target) ? by : undefined;
  }
  /** "in the wheat" */
  whereIs(id: PieceId): string { return this.words.at(id); }
  /** Whoever else is in the same place as this square, and the graves there. */
  near(square: Square, but: PieceId[]): Near[] {
    const { you, past } = this;
    const ground = past.groundOf(square);
    const from = (other: Square) => ({ ahead: rowOf(other, you) - rowOf(square, you), right: columnOf(other, you) - columnOf(square, you) });
    const far = (one: Near) => Math.hypot(one.ahead, one.right);
    const closest = (list: Near[], most: number) => list.sort((a, b) => far(a) - far(b)).slice(0, most);
    const living = [...past.now.at].filter(([id, at]) => at !== square && !but.includes(id) && past.groundOf(at) === ground)
      .map(([id, at]): Near => ({ person: this.person(id), ...from(at) }));
    const graves = past.dead.filter((d) => d.square !== square && !but.includes(d.id) && past.groundOf(d.square) === ground)
      .map((d): Near => ({ person: this.person(d.id), ...from(d.square), dead: true }));
    return [...closest(living, NEARBY), ...closest(graves, GRAVES)];
  }
  private staged(game: Game, move: PlayedMove, role: Role, action: Action, act: Idea<Act> | undefined): Omit<Scene, 'ground'> {
    const foe = this.person(startKing(opposite(move.color)));
    const own = this.person(startKing(move.color));
    const actor = { ...this.person(move.piece), role };
    const friends = (act?.friends ?? []).map((id) => this.person(id));
    let foes = (act?.foes ?? []).filter((id) => this.past.alive(id) || id === move.captured?.piece).map((id) => this.person(id));
    const inLine = act && ['attacks the commander with someone behind', 'attacks one with another behind', 'only one in between'].includes(act.kind) ? { inLine: true } : {};
    if (game.end) {
      const dead = move.captured ? { dead: this.person(move.captured.piece) } : {};
      if (game.end.reason === 'checkmate') return { action: 'mate', actor, friends: role === 'king' ? [] : [own], foes: [foe], ...dead, ...(move.promotion && { becomes: move.promotion }) };
      return { action: 'truce', actor: own, friends: [], foes: [foe] };
    }
    if (action === 'crown') return { action, actor, friends: [], foes: move.check ? [foe] : [], becomes: move.promotion!, ...(move.captured && { dead: this.person(move.captured.piece) }) };
    if (move.check && PLAIN.has(action)) return { action: 'threaten', actor, friends: [], foes: [foe] };
    if (move.check && !foes.some(({ id }) => id === foe.id)) foes = [...foes.slice(0, 1), foe];
    if (action === 'mourn') return { action, actor, friends: [], foes: [], dead: this.person(act!.who.q!) };
    // Whoever the act isn't about stays out of the picture.
    if (['walk', 'watch', 'plant', 'sneak', 'tower', 'dungeon', 'withdraw'].includes(action)) return { action, actor, friends: [], foes: [] };
    return { action, actor, friends, foes, ...inLine };
  }
  person(id: PieceId): Person {
    const bond = this.cast.bondOf(id);
    return { id, role: this.past.roleOf(id), yours: colorOf(id) === this.you, ...(bond && { ribbon: bond.ribbon }) };
  }

  /** What there is to know about whoever the player points at: who they are, what they have done, and how they stand now. */
  describe(id: PieceId): { name: string; lines: { about?: string; text: string }[] } {
    const { past, cast, words } = this;
    const { enemy } = words;
    const yours = colorOf(id) === this.you;
    const role = past.roleOf(id);
    const lines: { about?: string; text: string }[] = [];
    if (role !== 'king') lines.push({ text: yours ? "One of the king's" : `One of ${enemy.name}'s` });
    const partner = cast.partner(id);
    if (partner) {
      const { across, texts } = cast.bondOf(id)!;
      lines.push({ text: `${texts.a.name} and ${texts.b.name} are ${texts.are}${across ? ', on different sides' : ''}.${past.alive(partner) ? '' : ` ${cast.name(partner)} is dead.`}` });
    } else if (cast.knows(id) && cast.named.get(id)?.meet) lines.push({ text: cast.named.get(id)!.meet!.replace('{A}', cast.name(id)) });
    const kills = past.kills(id);
    if (kills.length) lines.push({ about: 'Has killed', text: this.list(kills.map((d) => d.id)) });
    const { now } = past;
    for (const [about, who] of [
      ['Attacking', now.ids(opposite(colorOf(id))).filter((one) => now.reaches(id, one))], ['Attacked by', now.threats(id)], ['Protected by', role === 'king' ? [] : now.guards(id)],
    ] as const) if (who.length) lines.push({ about, text: this.list(who) });
    if (!kills.length && !past.moved.has(id)) lines.push({ text: "Hasn't moved yet." });
    return { name: role === 'king' ? this.kingName(yours) : called(role, cast.name(id)), lines: lines.map((one) => ({ ...one, text: words.titled(one.text) })) };
  }
  /** What is written above a piece on the board. */
  label(id: PieceId): string {
    const role = this.past.roleOf(id);
    if (role !== 'king') return called(role, this.cast.name(id));
    const name = this.kingName(colorOf(id) === this.you);
    return name === 'The king' ? 'King' : name;
  }
  private kingName(yours: boolean): string { return yours ? this.yourName : called('king', this.words.enemy.shown); }
  /** "Pawn Edda, Queen Eleanor and Knight Corin" */
  private list(ids: PieceId[]): string {
    const names = ids.map((id) => (this.past.roleOf(id) === 'king' && colorOf(id) === this.you ? KING : this.label(id)));
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!;
  }
}
