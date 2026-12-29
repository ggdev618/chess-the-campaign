/** What a player may want to know about the clock. */
export interface Turn {
  remainingMs: number;
  incrementMs: number;
  /** Aborted when the move is no longer needed, for example after a resignation. */
  signal?: AbortSignal;
}

/** Anyone who can play: a commander now, Lichess or a friend later. */
export interface Player {
  nextMove(fen: string, history: string[], turn?: Turn): Promise<string>; // UCI, such as "e2e4"
}
