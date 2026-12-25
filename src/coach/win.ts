import { Chess } from 'chess.js';
import { materialBalance, quietEnd } from './explain.ts';

export interface Win {
  /** Moves up to and including the one that wins the material, as SAN. */
  line: string[];
  /** How far ahead White stays, in pawns. 0 for checkmate. */
  gain: number;
}

/**
 * Finds the first White move, from index `from` on, that puts White at least `target` pawns ahead
 * for the rest of Stockfish's line. Everything after it is cut.
 */
export function cutAtWin(fen: string, sans: string[], target: number, from = 0): Win | null {
  const chess = new Chess(fen);
  const moves = sans.map((san) => chess.move(san));
  const end = quietEnd(moves);
  const ahead = moves.slice(0, end).map((move) => materialBalance(move.after, 'w'));
  for (let i = from + (from % 2); i < end; i += 2) {
    const gain = Math.min(...ahead.slice(i));
    if (gain >= target) return { line: sans.slice(0, i + 1), gain };
  }
  return null;
}
