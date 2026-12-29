// Proof that Maia-3 runs in the browser. Not part of the game.
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import type { Move } from 'chessops/types';
import { parseUci } from 'chessops/util';
import type { MoveChance } from '../players/bots/maia-format.ts';
import { Maia } from '../players/bots/maia.ts';
import { seeded } from '../random.ts';
import positions from '../../tests/fixtures/maia-positions.json';
import reference from '../../tests/fixtures/maia-reference.json';

const answers = reference as unknown as { chances: Record<string, Record<string, number>> }[];
const RATINGS = [700, 1300, 2200] as const;
const GLYPHS = { pawn: '♟', knight: '♞', bishop: '♝', rook: '♜', queen: '♛', king: '♚' };
const $ = (id: string) => document.getElementById(id)!;

function el(tag: string, className = '', text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function san(pos: Chess, uci: string): string {
  return makeSanAndPlay(pos.clone(), parseUci(uci) as Move);
}

function drawBoard(pos: Chess): HTMLElement {
  const board = el('div', 'board');
  for (let i = 0; i < 64; i++) {
    const square = pos.turn === 'white' ? i ^ 56 : i ^ 7;
    const piece = pos.board.get(square);
    const dark = ((square >> 3) + (square & 7)) % 2 === 0;
    const cell = el('span', `${dark ? 'dark' : ''} ${piece?.color ?? ''}`);
    if (piece) cell.textContent = GLYPHS[piece.role] + '\uFE0E';
    board.append(cell);
  }
  return board;
}

function pick(chances: MoveChance[], random: number): MoveChance {
  let left = random;
  for (const move of chances) if ((left -= move.chance) <= 0) return move;
  return chances[0]!;
}

export interface ProofResult {
  loadMs: number;
  medianMs: number;
  slowestMs: number;
  worstDifference: number;
  compared: number;
  games: { rating: number; plies: number; moves: string }[];
}

async function run(): Promise<ProofResult> {
  const maia = new Maia();
  await maia.load();
  const loadMs = maia.lastMs;
  const times: number[] = [];
  let worstDifference = 0;
  let compared = 0;

  async function ask(pos: Chess, rating: number): Promise<MoveChance[]> {
    const chances = await maia.predict(pos, rating, rating);
    times.push(maia.lastMs);
    return chances;
  }

  for (const [i, position] of positions.entries()) {
    $('status').textContent = `Checking position ${i + 1} of ${positions.length}…`;
    const pos = Chess.fromSetup(parseFen(position.fen).unwrap()).unwrap();
    const row = el('section', 'position');
    const info = el('div');
    info.append(el('h3', '', position.name), el('p', '', `Expect: ${position.look}`));
    const table = el('table');
    for (const rating of RATINGS) {
      const chances = await ask(pos, rating);
      const official = answers[i]!.chances[rating]!;
      if (chances.length !== Object.keys(official).length) {
        throw new Error(`${position.name}: legal moves differ from the official version`);
      }
      for (const { uci, chance } of chances) {
        const expected = official[uci];
        if (expected === undefined) throw new Error(`${position.name}: ${uci} is not an official move`);
        worstDifference = Math.max(worstDifference, Math.abs(chance - expected));
        compared++;
      }
      const line = el('tr');
      line.append(el('th', '', String(rating)));
      for (const { uci, chance } of chances.slice(0, 3)) {
        line.append(el('td', '', `${san(pos, uci)}  ${percent(chance)}`));
      }
      table.append(line);
    }
    info.append(table);
    row.append(drawBoard(pos), info);
    $('positions').append(row);
  }

  const games: ProofResult['games'] = [];
  for (const rating of RATINGS) {
    $('status').textContent = `Playing a game at ${rating}…`;
    const pos = Chess.default();
    const random = seeded(rating);
    let text = '';
    let plies = 0;
    while (plies < 120 && !pos.isEnd()) {
      const { uci } = pick(await ask(pos, rating), random());
      const move = parseUci(uci)!;
      if (!pos.isLegal(move)) throw new Error(`Illegal move ${uci}`);
      if (pos.turn === 'white') text += `${pos.fullmoves}. `;
      text += `${makeSanAndPlay(pos, move)} `;
      plies++;
    }
    const game = el('div', 'game');
    game.append(el('strong', '', `${rating}: ${plies} half-moves`), el('div', '', text));
    $('games').append(game);
    games.push({ rating, plies, moves: text.trim() });
  }
  maia.close();

  times.sort((a, b) => a - b);
  return {
    loadMs,
    medianMs: times[times.length >> 1]!,
    slowestMs: times.at(-1)!,
    worstDifference,
    compared,
    games,
  };
}

declare global {
  interface Window { proof?: ProofResult | { error: string } }
}

try {
  const result = await run();
  const matches = result.worstDifference < 0.005;
  $('status').textContent = matches
    ? 'Working. Maia-3 runs here and matches the official version.'
    : 'Maia-3 runs, but its answers differ from the official version.';
  $('status').className = matches ? 'pass' : 'fail';
  for (const line of [
    `Loaded in ${(result.loadMs / 1000).toFixed(1)} s. A typical move takes ${result.medianMs.toFixed(0)} ms, the slowest ${result.slowestMs.toFixed(0)} ms.`,
    `${result.compared} move chances compared with the official Python version. Largest difference: ${(result.worstDifference * 100).toFixed(2)} percentage points.`,
    'Maia-3 only ranks moves. Which moves are legal comes from chessops, as the official version does with its own rules library.',
  ]) $('summary').append(el('li', '', line));
  window.proof = result;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  $('status').textContent = `Failed: ${message}`;
  $('status').className = 'fail';
  window.proof = { error: message };
}
