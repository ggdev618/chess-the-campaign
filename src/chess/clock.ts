import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';

export interface TimeControl {
  minutes: number;
  increment: number;
}

/** Time that never runs out. */
export const NO_CLOCK: TimeControl = { minutes: Infinity, increment: 0 };
export const TIME_CONTROLS: readonly TimeControl[] = [
  NO_CLOCK,
  { minutes: 5, increment: 0 },
  { minutes: 5, increment: 3 },
  { minutes: 10, increment: 0 },
  { minutes: 10, increment: 5 },
  { minutes: 15, increment: 10 },
];
export const DEFAULT_TIME_CONTROL = NO_CLOCK;

export const timeControlName = ({ minutes, increment }: TimeControl): string =>
  minutes === Infinity ? 'None' : increment ? `${minutes}+${increment}` : `${minutes} min`;

/** Two clocks. Neither runs until White has made the first move. */
export class Clock {
  private left: Record<Color, number>;
  private running?: Color;
  private since = 0;
  private heldAt?: number;
  readonly control: TimeControl;
  private time: () => number;

  constructor(control: TimeControl, now: () => number = () => performance.now()) {
    this.control = control;
    this.time = now;
    const ms = control.minutes * 60_000;
    this.left = { white: ms, black: ms };
  }

  /** Stands still while the clocks are held. */
  private now(): number { return this.heldAt ?? this.time(); }

  /** Freezes both clocks while a scene plays. Whose turn it is doesn't change. */
  hold(): void { this.heldAt ??= this.time(); }
  release(): void {
    if (this.heldAt === undefined) return;
    this.since += this.time() - this.heldAt;
    this.heldAt = undefined;
  }

  remaining(color: Color): number {
    const used = this.running === color ? this.now() - this.since : 0;
    return Math.max(0, this.left[color] - used);
  }

  /** Call when a side has moved: adds their increment and starts the other clock. */
  moved(color: Color): void {
    const wasRunning = this.running === color;
    this.stop();
    if (wasRunning) this.left[color] += this.control.increment * 1000;
    this.running = opposite(color);
    this.since = this.now();
  }

  /** Holds both clocks. `resume` starts the same one again. */
  stop(): void {
    if (this.running) this.left[this.running] = this.remaining(this.running);
    this.running = undefined;
  }

  resume(color: Color): void {
    if (this.running) return;
    this.running = color;
    this.since = this.now();
  }

  /** Goes on with what was left on both clocks. Neither runs yet. */
  restore(left: Record<Color, number>): void { this.left = { ...left }; }

  get active(): Color | undefined { return this.running; }

  /** The side that has run out of time, if any. */
  flagged(): Color | undefined {
    return this.running && this.remaining(this.running) === 0 ? this.running : undefined;
  }
}

export function formatClock(ms: number): string {
  if (ms < 10_000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`;
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
