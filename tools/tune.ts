// Plays commanders against plain Maia-3 at the same level, and measures style.
//
//   npm run tune -- [--games 200] [--only ruark,tobin] [--jobs 8] [--shift 50] [--json file]
//
// Each commander should score 43% to 57%. If not, change "ratingShift" in its
// data file, never its style. --shift overrides that value for one run.
import { fork } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { Color } from 'chessops/types';
import { Game } from '../src/chess/game.ts';
import { BotPlayer, type Engines } from '../src/players/bots/bot.ts';
import { COMMANDERS, type Commander } from '../src/players/bots/commanders.ts';
import { seeded } from '../src/random.ts';
import { PIECE_VALUE } from '../src/players/bots/style.ts';
import { nodeEngines } from './node-engines.ts';

interface Job { id: string; styled: boolean; index: number; shift?: number }

/** What one side did in one game. */
interface Side {
  score: number; // 1 win, 0.5 draw, 0 loss
  moves: number;
  checks: number;
  earlyQueen: number; // queen moves in the first 12
  sacrifices: number; // material given up and not won back within two moves each
  blocked: number; // average blocked pawn pairs, moves 10 to 20
  endgameAt: number | null; // move at which six or fewer pieces are left, not counting kings and pawns
  castled: boolean;
  bigErrors: number; // moves giving up 30 or more points of winning chance
}
interface Result { job: Job; sides: Side[]; plies: number; reason: string; ms: number }

const MAX_PLIES = 400;
const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

async function playGame(job: Job, engines: Engines): Promise<Result> {
  const started = performance.now();
  const file = COMMANDERS.find((c) => c.id === job.id)!;
  const commander: Commander = { ...file, ratingShift: job.shift ?? file.ratingShift };
  const level = commander.homeLevel;
  const bot = job.styled ? new BotPlayer(commander, level, job.index + 1, engines) : undefined;
  const botColor: Color = job.index % 2 === 0 ? 'white' : 'black';
  const random = seeded(job.index * 1009 + level);
  const game = new Game();
  const balances: number[] = [0]; // White's material minus Black's, after each ply
  const blocked: number[] = [];
  let endgameAt: number | null = null;
  let bigErrors = 0;

  while (!game.end && game.moves.length < MAX_PLIES) {
    let uci: string;
    if (bot && game.turn === botColor) {
      uci = await bot.nextMove(game.fen, game.history);
      const { candidates } = bot.lastChoice!;
      if ((candidates.find((c) => c.uci === uci)?.loss ?? 0) >= 30) bigErrors++;
    } else {
      const chances = await engines.maia.predict(game.position(), level, level);
      let left = random();
      uci = (chances.find((c) => (left -= c.chance) < 0) ?? chances[0]!).uci;
    }
    game.play(uci);

    const { board } = game.position();
    let balance = 0;
    let pieces = 0;
    for (const [, piece] of board) {
      if (piece.role === 'king') continue;
      balance += PIECE_VALUE[piece.role] * (piece.color === 'white' ? 1 : -1);
      if (piece.role !== 'pawn') pieces++;
    }
    balances.push(balance);
    const move = Math.ceil(game.moves.length / 2);
    if (pieces <= 6) endgameAt ??= move;
    if (move >= 10 && move <= 20) {
      let pairs = 0;
      for (const square of board.pawn.intersect(board.white)) {
        if (board.pawn.intersect(board.black).has(square + 8)) pairs++;
      }
      blocked.push(pairs);
    }
  }

  const describe = (color: Color): Side => {
    const mine = game.moves.filter((m) => m.color === color);
    const sign = color === 'white' ? 1 : -1;
    let sacrifices = 0;
    for (const { ply } of mine) {
      const before = balances[ply - 1]! * sign;
      const reply = balances[ply + 1];
      const later = balances[ply + 4];
      if (reply === undefined || later === undefined) continue;
      if (reply * sign <= before - 2 && later * sign <= before - 2) sacrifices++;
    }
    return {
      score: !game.end?.winner ? 0.5 : game.end.winner === color ? 1 : 0,
      moves: mine.length,
      checks: mine.filter((m) => m.check).length,
      earlyQueen: mine.slice(0, 12).filter((m) => m.piece === (color === 'white' ? 'white-d1' : 'black-d8')).length,
      sacrifices,
      blocked: blocked.length ? blocked.reduce((a, b) => a + b, 0) / blocked.length : 0,
      endgameAt,
      castled: mine.some((m) => m.castled),
      bigErrors,
    };
  };
  return {
    job,
    // For a plain game both sides count, so it takes half as many games.
    sides: job.styled ? [describe(botColor)] : [describe('white'), describe(other('white'))],
    plies: game.moves.length,
    reason: game.end?.reason ?? 'too long',
    ms: performance.now() - started,
  };
}

async function child(): Promise<void> {
  const engines = await nodeEngines();
  process.on('message', async (job: Job) => process.send!(await playGame(job, engines)));
  process.on('disconnect', () => process.exit());
  process.send!('ready');
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);

function summarise(results: Result[]) {
  const sides = results.flatMap((r) => r.sides);
  const moves = sides.reduce((sum, s) => sum + s.moves, 0);
  const scores = sides.map((s) => s.score);
  const average = mean(scores);
  const spread = Math.sqrt(mean(scores.map((s) => (s - average) ** 2)) / scores.length);
  const reached = sides.flatMap((s) => (s.endgameAt === null ? [] : [s.endgameAt]));
  return {
    games: results.length,
    'score %': +(average * 100).toFixed(1),
    '± %': +(spread * 100).toFixed(1),
    'checks/100': +((sides.reduce((n, s) => n + s.checks, 0) / moves) * 100).toFixed(1),
    'early queen': +mean(sides.map((s) => s.earlyQueen)).toFixed(2),
    'gives up/game': +mean(sides.map((s) => s.sacrifices)).toFixed(2),
    blocked: +mean(sides.map((s) => s.blocked)).toFixed(2),
    'endgame move': +mean(reached).toFixed(1),
    'castles %': +(mean(sides.map((s) => +s.castled)) * 100).toFixed(0),
    'big errors/100': results[0]?.job.styled
      ? +((sides.reduce((n, s) => n + s.bigErrors, 0) / moves) * 100).toFixed(1) : null,
    'moves/game': +(mean(results.map((r) => r.plies)) / 2).toFixed(0),
  };
}

async function main(): Promise<void> {
  const option = (name: string) => {
    const at = process.argv.indexOf(`--${name}`);
    return at < 0 ? undefined : process.argv[at + 1];
  };
  const games = Number(option('games') ?? 200);
  const only = option('only')?.split(',') ?? COMMANDERS.map((c) => c.id);
  const jobsAtOnce = Number(option('jobs') ?? Math.max(1, availableParallelism() - 2));
  const shift = option('shift') === undefined ? undefined : Number(option('shift'));

  const queue: Job[] = [];
  for (let index = 0; index < games; index++) {
    for (const id of only) {
      queue.push({ id, styled: true, index, ...(shift === undefined ? {} : { shift }) });
      if (!process.argv.includes('--no-plain') && index % 2 === 0) queue.push({ id, styled: false, index });
    }
  }
  const total = queue.length;
  const results: Result[] = [];
  const started = performance.now();
  await Promise.all(Array.from({ length: Math.min(jobsAtOnce, total) }, () => new Promise<void>((resolve, reject) => {
    const worker = fork(fileURLToPath(import.meta.url), ['--child'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    let done = false;
    const next = () => {
      const job = queue.shift();
      if (job) worker.send(job);
      else { done = true; worker.disconnect(); }
    };
    worker.on('message', (message: 'ready' | Result) => {
      if (message !== 'ready') {
        results.push(message);
        if (results.length % 100 === 0) console.log(`${results.length} of ${total} games`);
      }
      next();
    });
    worker.on('exit', (code) => (done ? resolve() : reject(new Error(`A tuning process stopped (code ${code})`))));
  })));

  const rows = Object.fromEntries(only.flatMap((id) => {
    const mine = results.filter((r) => r.job.id === id);
    const styled = mine.filter((r) => r.job.styled);
    const plain = mine.filter((r) => !r.job.styled);
    return [[id, summarise(styled)], ...(plain.length ? [[`  plain ${COMMANDERS.find((c) => c.id === id)!.homeLevel}`, summarise(plain)]] : [])];
  }));
  console.table(rows);
  const reasons: Record<string, number> = {};
  for (const r of results) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  console.log('How games ended:', reasons);
  console.log(`${total} games in ${((performance.now() - started) / 1000).toFixed(0)} s`);
  const file = option('json');
  if (file) await writeFile(file, JSON.stringify(rows, null, 2));
}

await (process.argv.includes('--child') ? child() : main());
