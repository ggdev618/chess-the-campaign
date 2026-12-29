// One game against somebody in another browser. The room is the referee, and this follows it.
// The same as src/match.ts for whoever shows it.
import type { Color } from 'chessops/types';
import { NO_CLOCK, TIME_CONTROLS, type TimeControl } from '../chess/clock.ts';
import { Game, type PlayedMove } from '../chess/game.ts';
import type { Company, Playing } from '../match.ts';
import type { Ask, RoomState } from './messages.ts';

/** Shows the room's clock, and counts on by itself until the room says more. */
class FarClock {
  readonly control: TimeControl;
  private state: RoomState['clock'];
  private since = 0;
  private readonly now: () => number;
  constructor(state: RoomState, now: () => number) {
    this.control = TIME_CONTROLS[state.control] ?? NO_CLOCK;
    this.now = now;
    this.state = state.clock;
    this.set(state.clock);
  }
  set(state: RoomState['clock']): void {
    this.state = state;
    this.since = this.now();
  }
  get active(): Color | undefined { return this.state.active; }
  remaining(color: Color): number {
    const left = this.state[color];
    if (left === null) return Infinity;
    return Math.max(0, left - (this.state.active === color && !this.state.held ? this.now() - this.since : 0));
  }
}

/** How long to wait for the room to answer a move, in milliseconds. */
const UNHEARD = 4_000;
/** The same for how far you have come. It matters more that this is quick, and saying it twice does no harm. */
const UNPASSED = 1_500;
/** How long somebody waits who is ready for a scene, or done with it, before they go on alone, in milliseconds. The first scene may have to wait for a voice to be downloaded. */
const PATIENCE = { opening: 180_000, begin: 15_000, end: 90_000 };

export class OnlineMatch implements Playing {
  readonly game = new Game();
  readonly clock: FarClock;
  readonly you: Color;
  readonly round: number;
  onChange: (move?: PlayedMove) => void | Promise<void> = () => {};
  onCompany: () => void = () => {};
  private state: RoomState;
  private readonly send: (ask: Ask) => void;
  private connected = true;
  private started = false;
  private closed = false;
  private showing: Promise<void> | undefined;
  private following = false;
  /** Set after a lost connection: the last move may never have arrived. */
  private unsure = false;
  private again: ReturnType<typeof setTimeout> | undefined;
  /** How far you have come, how long a message takes to the room, and what to do when the room says more. */
  private gate = -1;
  private lag: number | undefined;
  private passing: ReturnType<typeof setTimeout> | undefined;
  private readonly waiting = new Set<() => void>();

  private readonly now: () => number;

  constructor(state: RoomState, send: (ask: Ask) => void, now: () => number = () => performance.now()) {
    this.now = now;
    this.state = state;
    this.send = send;
    this.you = state.you;
    this.round = state.round;
    this.clock = new FarClock(state, now);
    // What was played before this page was opened isn't shown again.
    for (const uci of state.moves) this.game.play(uci);
    this.game.end ??= state.end;
    // Whoever is watching it needn't wait for you.
    if (state.moves.length) this.gate = 2 * (state.moves.length + (state.end ? 1 : 0)) + 1;
    this.pass();
  }

  /** Says how far you have come, until the room knows it. */
  private pass(): void {
    clearTimeout(this.passing);
    if (this.closed) return;
    this.send({ type: 'gate', round: this.round, gate: this.gate, at: Math.round(this.now()), lag: Math.round(this.lag ?? 0) });
    this.passing = setTimeout(() => { if (this.state.gates.you < this.gate || this.lag === undefined) this.pass(); }, UNPASSED);
  }
  meet(move: number, when: 'begin' | 'end'): Promise<void> {
    const gate = 2 * move + (when === 'end' ? 1 : 0);
    this.gate = Math.max(this.gate, gate);
    this.pass();
    return new Promise((done) => {
      const go = () => {
        this.waiting.delete(look);
        clearTimeout(late);
        done();
      };
      const late = setTimeout(go, move === 0 && when === 'begin' ? PATIENCE.opening : PATIENCE[when]);
      const look = () => {
        const { state: { gates, them }, connected, closed } = this;
        if (closed || !connected || !them?.here || them.left) return go();
        if (gates.them < gate || gates.you < gate) return;
        this.waiting.delete(look);
        // The other one hears of it a little later than you do.
        setTimeout(go, gates.wait);
      };
      this.waiting.add(look);
      look();
    });
  }

  get company(): Company {
    const { state: { them, canClaim, again, clock, end }, connected, game, you } = this;
    return { connected, watching: clock.held && !end && game.turn !== you, here: them?.here ?? false, left: them?.left ?? false, canClaim, again, claim: () => this.send({ type: 'claim' }) };
  }
  get yourTurn(): boolean {
    return this.started && this.connected && !this.showing && !this.game.end && !this.state.end && this.game.turn === this.you && this.state.moves.length <= this.game.moves.length;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.onChange();
    void this.catchUp();
  }

  play(uci: string): void {
    if (!this.yourTurn) return;
    this.commit(uci);
    this.sendLast();
  }

  resign(): void { if (!this.game.end) this.send({ type: 'resign' }); }
  /** The connection comes back by itself. */
  retry(): void {}

  close(): void {
    this.closed = true;
    clearTimeout(this.passing);
    for (const look of [...this.waiting]) look();
    this.onChange = () => {};
    this.onCompany = () => {};
  }

  /** The room has something new. */
  follow(state: RoomState): void {
    const { gates } = state;
    if (gates.at && gates.at !== this.state.gates.at) {
      const [before, lag] = [this.lag, (this.now() - gates.at) / 2];
      this.lag = before === undefined ? lag : before * 0.6 + lag * 0.4;
      // The first time, the room should know before it matters.
      if (before === undefined) this.pass();
    }
    // The referee has been away, and has forgotten.
    if (gates.you < this.gate && this.state.gates.you >= this.gate) this.pass();
    this.state = state;
    this.clock.set(state.clock);
    for (const look of [...this.waiting]) look();
    this.onCompany();
    void this.catchUp();
  }
  setConnected(connected: boolean): void {
    if (this.connected === connected) return;
    this.connected = connected;
    if (!connected) this.unsure = true;
    for (const look of [...this.waiting]) look();
    // Whether you can move depends on it.
    this.onChange();
  }

  private sendLast(): void {
    const { moves } = this.game;
    const last = moves.at(-1);
    if (!last) return;
    this.send({ type: 'move', ply: moves.length, uci: last.uci });
    // Said again until the room has it. It counts only once.
    clearTimeout(this.again);
    this.again = setTimeout(() => { if (!this.closed && !this.game.end && !this.state.end && this.state.moves.length < this.game.moves.length) this.sendLast(); }, UNHEARD);
  }

  private commit(uci: string): void {
    const move = this.game.play(uci);
    const showing = this.onChange(move) ?? undefined;
    this.showing = showing;
    void showing?.finally(() => {
      this.showing = undefined;
      // Now it can be your turn.
      this.onChange();
      this.tellSeen();
    });
  }

  /** Plays what the room has and this page hasn't, one move after the other. */
  private async catchUp(): Promise<void> {
    if (!this.started || this.following) return;
    this.following = true;
    for (;;) {
      await this.showing;
      if (this.closed) return;
      const next = this.state.moves[this.game.moves.length];
      if (next === undefined || this.game.end) break;
      this.commit(next);
    }
    this.following = false;
    const { state, game } = this;
    if (state.end && !game.end) {
      game.end = state.end;
      this.onChange();
    } else if (this.unsure && this.connected && !state.end) {
      this.unsure = false;
      if (state.moves.length < game.moves.length) this.sendLast();
    }
    this.tellSeen();
  }

  /** Lets your clock run, once you have seen their move. */
  private tellSeen(): void {
    const { state, game } = this;
    if (this.started && !this.closed && !this.showing && !game.end && state.clock.held && game.turn === this.you && state.moves.length === game.moves.length) this.send({ type: 'seen', ply: game.moves.length });
  }
}
