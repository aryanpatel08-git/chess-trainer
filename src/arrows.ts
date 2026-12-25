import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { playUci, targetsOf } from './coach/explain.ts';

/** Red arrows from a moved piece to whatever the explanation says it attacks. */
export function attackShapes(move: Move): DrawShape[] {
  return targetsOf(move).map((square) => ({ orig: move.to, dest: square, brush: 'red' }));
}

/** A green arrow for the move, plus red ones for what it attacks. */
export function moveShapes(move: Move): DrawShape[] {
  return [{ orig: move.from, dest: move.to, brush: 'green' }, ...attackShapes(move)];
}

export const uciShapes = (fen: string, uci: string) => moveShapes(playUci(new Chess(fen), uci));
