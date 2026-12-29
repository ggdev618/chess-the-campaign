// The room where two people play. It is the referee: it checks every move and keeps the clock.
// Knows nothing about connections or the story, so it can run on any server.
import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';
import { Clock, NO_CLOCK, TIME_CONTROLS } from '../chess/clock.ts';
import { Game, type GameEnd } from '../chess/game.ts';
import { readLegalMove } from '../chess/moves.ts';
import { properName } from '../names.ts';
import type { Answer, Refusal, RoomState } from './messages.ts';

type Send = (answer: Answer) => void;
interface Seat {
  readonly key: string;
  readonly name: string;
  color: Color;
  send?: Send | undefined;
  awaySince: number;
  /** Went for good. */
  left: boolean;
  again: boolean;
  /** How far they have come with what is being shown. Not kept after a reload: whoever comes back says it again. */
  gate: number;
  at: number;
  lag: number;
}
/** The most that one player's picture is held back for the other's slower connection, in milliseconds. */
const MOST_LAG = 1500;

/** How long the clock waits for somebody who is still watching, in milliseconds. Before the first move there is a whole opening to see, and perhaps a voice to load. */
const WATCHING = { first: 400_000, later: 150_000 };
/** After this long away, the other player may take the win. */
export const AWAY = 120_000;
/** A room that nobody is in is kept this long. */
const KEPT = 60 * 60_000;

export interface RoomOptions { code: string; key: string; name: string; side: Color | 'random'; control: number; now?: () => number; random?: () => number }

/** Everything about a room, so that it can go on after a reload. */
export interface SavedRoom {
  code: string; control: number; round: number; seed: number;
  /** The host first. */
  seats: { key: string; name: string; color: Color; left: boolean; again: boolean }[];
  moves: string[];
  left: Record<Color, number | null>;
  end?: GameEnd | undefined;
}
const written = (ms: number) => (ms === Infinity ? null : ms);

export class Room {
  onChange: () => void = () => {};
  readonly code: string;
  private readonly control: number;
  private readonly now: () => number;
  private readonly random: () => number;
  private host: Seat;
  private guest?: Seat;
  private game = new Game();
  private clock: Clock;
  private round = 1;
  private seed: number;
  private heldSince: number | undefined;
  private claimable: Color | undefined;

  constructor({ code, key, name, side, control, now = () => performance.now(), random = Math.random }: RoomOptions) {
    this.code = code;
    this.control = control;
    this.now = now;
    this.random = random;
    this.clock = this.newClock();
    this.seed = this.newSeed();
    this.host = this.seat(key, name, side === 'random' ? (random() < 0.5 ? 'white' : 'black') : side);
  }

  save(): SavedRoom {
    const { code, control, round, seed, game, clock } = this;
    return {
      code, control, round, seed, moves: game.history, end: game.end, left: { white: written(clock.remaining('white')), black: written(clock.remaining('black')) },
      seats: this.seats.map(({ key, name, color, left, again }) => ({ key, name, color, left, again })),
    };
  }
  /** Nobody is there yet, and no time is lost until they are. */
  static restore(saved: SavedRoom, now?: () => number): Room {
    const [host, guest] = saved.seats;
    const room = new Room({ code: saved.code, key: host!.key, name: host!.name, side: host!.color, control: saved.control, ...(now && { now }) });
    const seat = (one: SavedRoom['seats'][number]): Seat => ({ ...one, awaySince: room.now(), gate: -1, at: 0, lag: 0 });
    room.host = seat(host!);
    if (guest) room.guest = seat(guest);
    Object.assign(room, { round: saved.round, seed: saved.seed });
    for (const uci of saved.moves) room.game.play(uci);
    room.game.end ??= saved.end;
    room.clock.restore({ white: saved.left.white ?? Infinity, black: saved.left.black ?? Infinity });
    if (saved.moves.length && !room.game.end) {
      room.clock.resume(room.game.turn);
      room.clock.hold();
      room.heldSince = room.now();
    }
    return room;
  }

  private newClock(): Clock { return new Clock(TIME_CONTROLS[this.control] ?? NO_CLOCK, this.now); }
  private newSeed(): number { return Math.floor(this.random() * 2 ** 32); }
  private seat(key: string, name: string, color: Color): Seat { return { key, name: properName(name), color, awaySince: this.now(), left: false, again: false, gate: -1, at: 0, lag: 0 }; }
  private get seats(): Seat[] { return this.guest ? [this.host, this.guest] : [this.host]; }
  has(key: string): boolean { return !!this.find(key); }
  private find(key: string | undefined): Seat | undefined { return this.seats.find((seat) => seat.key === key); }
  private other(seat: Seat): Seat | undefined { return seat === this.host ? this.guest : this.host; }

  /** Nobody will come back here. */
  get over(): boolean {
    if (this.host.left && !this.guest) return true;
    return this.seats.every(({ left, send, awaySince }) => left || (!send && this.now() - awaySince > KEPT));
  }

  look(key?: string): Answer {
    const seat = this.find(key);
    return {
      type: 'room', host: this.host.name, control: this.control, you: seat?.color ?? opposite(this.host.color),
      seat: seat && !seat.left ? 'yours' : this.guest ? 'full' : 'free', here: !!seat?.send,
    };
  }

  /** Takes the free seat, or comes back to your own. Says why not, if it can't be done. */
  enter(key: string, name: string, send: Send): Refusal | undefined {
    let seat = this.find(key);
    if (seat?.left || this.host.left && !this.guest) return 'gone';
    if (!seat) {
      if (this.guest) return 'full';
      seat = this.seat(key, name, opposite(this.host.color));
      if (seat.name.toLowerCase() === this.host.name.toLowerCase()) return 'name';
      this.guest = seat;
    }
    seat.send = send;
    this.tellAll();
    return undefined;
  }

  /** The connection was lost. An older connection of somebody who is back already doesn't count. */
  lose(key: string, send: Send): void {
    const seat = this.find(key);
    if (!seat || seat.send !== send) return;
    seat.send = undefined;
    seat.awaySince = this.now();
    this.tellAll();
  }

  move(key: string, ply: number, uci: string): void {
    const seat = this.find(key);
    const { game } = this;
    // One that is known already is sent again after a lost connection.
    if (!seat || !this.guest || game.end || seat.color !== game.turn || ply !== game.moves.length + 1) return;
    if (!readLegalMove(game.position(), uci)) return;
    // Whoever moves has seen enough.
    this.release();
    if (!this.checkTime()) {
      game.play(uci);
      this.clock.moved(seat.color);
      if (game.end) this.clock.stop();
      else {
        this.clock.hold();
        this.heldSince = this.now();
      }
    }
    this.tellAll();
  }

  seen(key: string, ply: number): void {
    if (this.heldSince === undefined || this.find(key)?.color !== this.game.turn || ply !== this.game.moves.length) return;
    this.release();
    this.tellAll();
  }

  /** Somebody is ready for the next scenes, or done with the last ones. Both are told at once. */
  pass(key: string, { round, gate, at, lag }: { round: number; gate: number; at: number; lag: number }): void {
    const seat = this.find(key);
    if (!seat || round !== this.round) return;
    Object.assign(seat, { gate: Math.max(seat.gate, gate), at, lag: Math.min(lag, MOST_LAG) });
    this.tellAll();
  }

  resign(key: string): void {
    const seat = this.find(key);
    if (!seat || !this.guest || this.game.end) return;
    this.game.resign(seat.color);
    this.finish();
    this.tellAll();
  }

  claim(key: string): void {
    const seat = this.find(key);
    if (!seat || this.claimable !== seat.color || this.game.end) return;
    this.game.abandon(opposite(seat.color));
    this.finish();
    this.tellAll();
  }

  /** Once both want to, another game begins, with the colours the other way round. */
  again(key: string): void {
    const seat = this.find(key);
    if (!seat || !this.game.end) return;
    seat.again = true;
    if (this.guest && this.seats.every(({ again, left }) => again && !left)) {
      this.round++;
      this.game = new Game();
      this.clock = this.newClock();
      this.seed = this.newSeed();
      this.heldSince = undefined;
      for (const one of this.seats) {
        one.color = opposite(one.color);
        one.again = false;
        one.gate = -1;
      }
    }
    this.tellAll();
  }

  /** Goes for good. In the middle of a game that is giving up. */
  leave(key: string): void {
    const seat = this.find(key);
    if (!seat) return;
    this.resign(key);
    seat.left = true;
    seat.send = undefined;
    this.tellAll();
  }

  /** Call this a few times a second. */
  tick(): void {
    if (this.game.end || !this.guest) return;
    const watching = this.game.moves.length <= 1 ? WATCHING.first : WATCHING.later;
    const waited = this.heldSince !== undefined && this.now() - this.heldSince > watching;
    if (waited) this.release();
    const late = this.checkTime();
    // If both are away, there is nobody to tell.
    const claimable = this.game.end ? undefined : this.seats.find((seat) => { const other = this.other(seat)!; return seat.send && !other.send && this.now() - other.awaySince >= AWAY; })?.color;
    const changed = claimable !== this.claimable;
    this.claimable = claimable;
    if (waited || late || changed) this.tellAll();
  }

  private release(): void {
    this.clock.release();
    this.heldSince = undefined;
  }
  private checkTime(): boolean {
    const late = this.clock.flagged();
    if (!late || this.game.end) return false;
    this.game.flag(late);
    this.finish();
    return true;
  }
  private finish(): void {
    this.clock.stop();
    this.release();
    this.claimable = undefined;
  }

  private tellAll(): void {
    for (const seat of this.seats) seat.send?.(this.state(seat));
    this.onChange();
  }
  private state(seat: Seat): RoomState {
    const them = this.other(seat);
    const { clock, game } = this;
    return {
      type: 'state', code: this.code, round: this.round, seed: this.seed, you: seat.color, name: seat.name, control: this.control, moves: game.history,
      ...(them && { them: { name: them.name, here: !!them.send, left: them.left } }),
      clock: { white: written(clock.remaining('white')), black: written(clock.remaining('black')), active: clock.active, held: this.heldSince !== undefined },
      ...(game.end && { end: game.end }),
      canClaim: this.claimable === seat.color,
      again: { you: seat.again, them: !!them?.again },
      gates: { you: seat.gate, them: them?.gate ?? -1, at: seat.at, wait: Math.max(0, (them?.lag ?? 0) - seat.lag) },
    };
  }
}
