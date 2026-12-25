import { Chess } from 'chess.js';
import type { AnalyseOptions, EngineLine, Score } from '../engine/uci.ts';
import { explainBad, explainGood, numberedLine, playUci, pvToMoves } from './explain.ts';
import { accuracyFromLoss, labelFor, winPercent } from './judge.ts';
import type { Color, Label } from './judge.ts';

export const DEPTH = 15;
export const IDEAS = 3;

export type Analyse = (fen: string, options: AnalyseOptions) => Promise<EngineLine[]>;

export interface Review {
  san: string;
  color: Color;
  label: Label;
  accuracy: number;
  score: Score;
  explanation: string;
  /** Stockfish's line starting with the move played. */
  pv: string[];
  /** Null when the move played was Stockfish's first choice. */
  better: { san: string; uci: string; score: Score; why: string; line: string } | null;
}

export interface Idea {
  san: string;
  uci: string;
  score: Score;
  why: string;
}

/** Grades one move against Stockfish's best, searching both to the same depth. */
export async function reviewMove(analyse: Analyse, fen: string, uci: string, depth = DEPTH): Promise<Review> {
  const lines = await analyse(fen, { depth, multiPv: IDEAS });
  const best = lines[0];
  const played = lines.find((line) => line.uci === uci) ?? (await analyse(fen, { depth, moves: [uci] }))[0];
  if (!best || !played) throw new Error('Stockfish returned no analysis for this move.');

  const move = playUci(new Chess(fen), uci);
  const isBest = best.uci === uci;
  const loss = Math.max(0, winPercent(best.score, move.color) - winPercent(played.score, move.color));
  const bestMoves = pvToMoves(fen, best.pv, 5);

  return {
    san: move.san,
    color: move.color,
    label: labelFor(loss, isBest),
    accuracy: isBest ? 100 : accuracyFromLoss(loss),
    score: played.score,
    explanation: loss < 5 ? explainGood(fen, played) : explainBad(fen, played, best),
    pv: played.pv,
    better: isBest
      ? null
      : {
          san: bestMoves[0].san,
          uci: best.uci,
          score: best.score,
          why: explainGood(fen, best),
          line: numberedLine(fen, bestMoves)
        }
  };
}

export function toIdeas(fen: string, lines: EngineLine[]): Idea[] {
  return lines.map((line) => ({
    san: pvToMoves(fen, line.pv, 1)[0].san,
    uci: line.uci,
    score: line.score,
    why: explainGood(fen, line)
  }));
}
