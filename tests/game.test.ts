import { parseSquare } from 'chessops/util';
import { describe, expect, test } from 'vitest';
import { Game } from '../src/chess/game.ts';

const sq = (name: string) => parseSquare(name)!;
function play(moves: string, fen?: string): Game {
  const game = new Game(fen);
  for (const uci of moves.split(' ').filter(Boolean)) game.play(uci);
  return game;
}
const who = (game: Game, square: string) => game.pieceAt(sq(square));

/** Every occupied square has one person of the right colour, and nobody appears twice. */
function checkPeople(game: Game) {
  const pos = game.position();
  const people = game.pieces();
  expect([...people.keys()].sort()).toEqual([...pos.board.occupied].sort());
  expect(new Set(people.values()).size).toBe(people.size);
  for (const [square, id] of people) {
    expect(id.startsWith(`${pos.board.get(square)!.color}-`)).toBe(true);
  }
}

describe('piece identity', () => {
  test.each([
    ['e1g1', 'g1', 'white-e1', 'f1', 'white-h1', 'O-O'],
    ['e1c1', 'c1', 'white-e1', 'd1', 'white-a1', 'O-O-O'],
  ])('White castles %s', (uci, kingSquare, king, rookSquare, rook, san) => {
    const game = play(uci, 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(who(game, kingSquare)).toBe(king);
    expect(who(game, rookSquare)).toBe(rook);
    expect(game.moves[0]).toMatchObject({ uci, san, piece: king, castled: { rook } });
    expect(game.moves[0]!.captured).toBeUndefined();
    checkPeople(game);
  });

  test.each([
    ['e8g8', 'g8', 'f8', 'black-h8'],
    ['e8c8', 'c8', 'd8', 'black-a8'],
  ])('Black castles %s', (uci, kingSquare, rookSquare, rook) => {
    const game = play(uci, 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
    expect(who(game, kingSquare)).toBe('black-e8');
    expect(who(game, rookSquare)).toBe(rook);
    checkPeople(game);
  });

  test('castling written as king takes rook is stored the standard way', () => {
    const game = play('e1h1', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(game.history).toEqual(['e1g1']);
    expect(who(game, 'g1')).toBe('white-e1');
  });

  test('en passant, both colours', () => {
    const white = play('e2e4 a7a6 e4e5 d7d5 e5d6');
    expect(white.moves.at(-1)).toMatchObject({
      piece: 'white-e2', captured: { piece: 'black-d7', square: sq('d5'), role: 'pawn' },
    });
    expect(who(white, 'd6')).toBe('white-e2');
    expect(who(white, 'd5')).toBeUndefined();
    checkPeople(white);

    const black = play('a2a3 d7d5 a3a4 d5d4 e2e4 d4e3');
    expect(black.moves.at(-1)!.captured).toEqual({ piece: 'white-e2', square: sq('e4'), role: 'pawn' });
    checkPeople(black);
  });

  test('a promoted pawn is still the same person', () => {
    const game = play('a7b8n g7f7 b8d7', '1r6/P5k1/8/8/8/8/6KP/8 w - - 0 1');
    expect(game.moves[0]).toMatchObject({
      piece: 'white-a7', promotion: 'knight', captured: { piece: 'black-b8' },
    });
    expect(who(game, 'd7')).toBe('white-a7');
    expect(game.position().board.get(sq('d7'))!.role).toBe('knight');
    checkPeople(game);
  });

  test('stays right through 60 random games', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
      const game = new Game();
      let alive = 32;
      while (!game.end && game.moves.length < 200) {
        const moves = game.legalMoves();
        const { captured } = game.play(moves[Math.floor(random() * moves.length)]!.uci);
        if (captured) alive--;
        expect(game.pieces().size).toBe(alive);
      }
      checkPeople(game);
    }
  });
});

describe('rules', () => {
  test('rejects illegal and incomplete moves', () => {
    expect(() => play('e2e5')).toThrow('Illegal');
    expect(() => play('a7a8', '8/P5k1/8/8/8/8/6K1/8 w - - 0 1')).toThrow('Illegal');
    expect(() => play('e2e4q')).toThrow('Illegal');
  });

  test.each([
    ['checkmate', 'f2f3 e7e5 g2g4 d8h4', undefined, 'black'],
    ['stalemate', 'f1f7', '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', undefined],
    ['repetition', 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8', undefined, undefined],
    ['fifty moves', 'a1a2', '7k/8/8/8/8/8/5K2/R7 w - - 99 80', undefined],
    ['not enough pieces', 'g1h2', '7k/8/8/8/8/8/7r/6K1 w - - 0 1', undefined],
  ])('%s', (reason, moves, fen, winner) => {
    expect(play(moves, fen).end).toEqual(winner ? { winner, reason } : { reason });
  });

  test('time and resignation', () => {
    const game = play('e2e4');
    game.flag('black');
    expect(game.end).toEqual({ winner: 'white', reason: 'time' });
    game.resign('white');
    expect(game.end!.winner).toBe('white');
    const bare = new Game('7k/8/8/8/8/8/5K1p/8 w - - 0 1');
    bare.flag('black');
    expect(bare.end).toEqual({ reason: 'time, but no mate possible' });
  });
});
