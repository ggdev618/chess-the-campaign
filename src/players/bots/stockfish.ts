// Talks to Stockfish. It scores moves the bots are considering, and can finish won games.

/** A running Stockfish, in a browser worker or in Node. */
export interface EnginePort {
  send(command: string): void;
  onLine(listener: (line: string) => void): void;
  close(): void;
}

export interface MoveScore {
  uci: string;
  /** Hundredths of a pawn for the side to move. Mates are near ±10000. */
  score: number;
}

const MATE = 10_000;

/** Reads one "info" line. Bounds are skipped because they aren't real scores. */
export function readInfo(line: string): MoveScore | undefined {
  if (!line.startsWith('info ') || /\b(lower|upper)bound\b/.test(line)) return undefined;
  const match = /\bscore (cp|mate) (-?\d+).*? pv (\S+)/.exec(line);
  if (!match) return undefined;
  const amount = Number(match[2]);
  const score = match[1] === 'cp' ? amount : amount > 0 ? MATE - amount : -MATE - amount;
  return { uci: match[3]!, score };
}

/** Chance of winning, 0 to 100, from a score. The formula Lichess uses. */
export const winChance = (score: number) => 100 / (1 + Math.exp(-0.00368208 * score));

export class Stockfish {
  private port: EnginePort;
  private listener: (line: string) => void = () => {};
  private queue: Promise<unknown>;

  constructor(port: EnginePort) {
    this.port = port;
    port.onLine((line) => this.listener(line));
    this.queue = this.until('uci', 'uciok').then(() => port.send('setoption name Hash value 16'));
  }

  ready(): Promise<unknown> { return this.queue; }

  /**
   * Scores each of these moves. Limited by positions searched, not by time, and
   * starting fresh each time, so the same question always gets the same answer.
   */
  score(fen: string, moves: string[], nodes = 20_000): Promise<Map<string, number>> {
    return this.ask(fen, nodes, moves.length, `searchmoves ${moves.join(' ')}`)
      .then(({ scores }) => scores);
  }

  best(fen: string, nodes = 200_000): Promise<string> {
    return this.ask(fen, nodes, 1, '').then(({ best }) => best);
  }

  close(): void { this.port.close(); }

  private ask(fen: string, nodes: number, lines: number, extra: string) {
    const task = this.queue.then(async () => {
      this.port.send('ucinewgame');
      this.port.send(`setoption name MultiPV value ${lines}`);
      await this.until('isready', 'readyok');
      this.port.send(`position fen ${fen}`);
      const scores = new Map<string, number>();
      const last = await this.until(`go nodes ${nodes} ${extra}`.trim(), 'bestmove', (line) => {
        const info = readInfo(line);
        if (info) scores.set(info.uci, info.score);
      });
      return { scores, best: last.split(' ')[1]! };
    });
    this.queue = task.catch(() => {});
    return task;
  }

  private until(command: string, reply: string, each?: (line: string) => void): Promise<string> {
    return new Promise((resolve) => {
      this.listener = (line) => {
        if (line.startsWith(reply)) resolve(line);
        else each?.(line);
      };
      this.port.send(command);
    });
  }
}
