// Runs one game between the person at the board and another player.
// Knows nothing about how it is shown.
import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';
import { Clock, type TimeControl } from './chess/clock.ts';
import { Game, type PlayedMove } from './chess/game.ts';
import type { Player } from './players/player.ts';

export interface MatchOptions {
  opponent: Player;
  you: Color;
  control: TimeControl;
  /** Reply at once, with no thinking pause. For automatic checks. */
  instant?: boolean;
}

/** Another person, somewhere else. */
export interface Company {
  /** Whether you are connected yourself. */
  readonly connected: boolean;
  /** Whether they are. */
  readonly here: boolean;
  /** They are still being shown what has just happened. */
  readonly watching: boolean;
  /** They went for good. */
  readonly left: boolean;
  /** They have been away so long that you may take the win. */
  readonly canClaim: boolean;
  /** Who wants to play again. */
  readonly again: { readonly you: boolean; readonly them: boolean };
  claim(): void;
}

/** A game that can be shown and played, whoever the opponent is. */
export interface Playing {
  readonly game: Game;
  readonly clock: Pick<Clock, 'control' | 'remaining' | 'active'>;
  readonly you: Color;
  onChange: (move?: PlayedMove) => void | Promise<void>;
  /** Called when something about the other person changes, and nothing on the board. */
  onCompany?: () => void;
  readonly problem?: string | undefined;
  readonly company?: Company;
  readonly yourTurn: boolean;
  /**
   * Two people see everything at the same time. Ends when the other one is also ready for the scenes of this move ("begin"), or
   * done with them ("end"). Move 0 is the opening. Doesn't wait for somebody who isn't there.
   */
  meet?(move: number, when: 'begin' | 'end'): Promise<void>;
  start(): void;
  play(uci: string): void;
  resign(): void;
  retry(): void;
  close(): void;
}

export class Match implements Playing {
  readonly game = new Game();
  readonly clock: Clock;
  readonly you: Color;
  /**
   * Called after anything changes, with the move if there was one. If showing the move takes
   * a while, return a promise: the clocks wait for it, and so does whoever moves next.
   */
  onChange: (move?: PlayedMove) => void | Promise<void> = () => {};
  private showing: Promise<void> | undefined;
  private started = false;
  /** Set when the opponent couldn't produce a move. Both clocks stop until `retry`. */
  problem?: string;
  private opponent: Player;
  private instant: boolean;
  private leaving = new AbortController();
  private timer: ReturnType<typeof setInterval>;

  constructor({ opponent, you, control, instant = false }: MatchOptions) {
    this.opponent = opponent;
    this.you = you;
    this.instant = instant;
    this.clock = new Clock(control);
    this.timer = setInterval(() => this.checkTime(), 50);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.onChange();
    void this.askOpponent();
  }

  get yourTurn(): boolean {
    return this.started && !this.showing && !this.game.end && !this.problem && this.game.turn === this.you;
  }

  play(uci: string): void {
    if (!this.yourTurn) return;
    this.checkTime();
    if (this.game.end) return;
    this.commit(uci);
    void this.askOpponent();
  }

  resign(): void {
    if (this.game.end) return;
    this.game.resign(this.you);
    this.finish();
    this.onChange();
  }

  retry(): void {
    if (!this.problem) return;
    this.problem = undefined;
    if (this.game.moves.length > 0) this.clock.resume(this.game.turn);
    this.onChange();
    void this.askOpponent();
  }

  /** Leave the game for good. */
  close(): void {
    this.finish();
    this.onChange = () => {};
  }

  private commit(uci: string): void {
    const move = this.game.play(uci);
    this.clock.moved(move.color);
    if (this.game.end) this.finish();
    const showing = this.onChange(move) ?? undefined;
    this.showing = showing;
    if (!showing) return this.clock.release();
    this.clock.hold();
    void showing.finally(() => {
      this.showing = undefined;
      this.clock.release();
      // Now it can be your turn.
      this.onChange();
    });
  }

  private async askOpponent(): Promise<void> {
    if (this.game.end || this.game.turn === this.you) return;
    const { signal } = this.leaving;
    const turn = {
      remainingMs: this.clock.remaining(opposite(this.you)),
      incrementMs: this.clock.control.increment * 1000,
      signal,
    };
    try {
      const uci = await this.opponent.nextMove(this.game.fen, this.game.history, this.instant ? undefined : turn);
      await this.showing;
      this.checkTime();
      if (!signal.aborted && !this.game.end) this.commit(uci);
    } catch (error) {
      if (signal.aborted) return;
      this.clock.stop();
      this.problem = error instanceof Error ? error.message : String(error);
      this.onChange();
    }
  }

  private checkTime(): void {
    const late = this.clock.flagged();
    if (!late || this.game.end) return;
    this.game.flag(late);
    this.finish();
    this.onChange();
  }

  private finish(): void {
    this.clock.stop();
    clearInterval(this.timer);
    this.leaving.abort();
  }
}
