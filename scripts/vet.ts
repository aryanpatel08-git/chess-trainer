import { Chess } from 'chess.js';
import type { UciEngine } from '../src/engine/uci.ts';
import { materialBalance, pvToMoves, quietEnd } from '../src/coach/explain.ts';

export interface VettedPosition {
  moves: string[];
  fen: string;
  best: string;
  /** The winning line in SAN, up to the point where the material is settled. */
  line: string[];
  /** Material White ends up ahead, in pawns. 0 when White mates instead. */
  gain: number;
  mate: number | null;
  score: number;
  /** What Black should have played. */
  blackBetter: string;
  /** Eval swing caused by Black's last move, in pawns. */
  swing: number;
}

export async function vetPosition(
  engine: UciEngine,
  sans: string[],
  depth = 18
): Promise<{ position: VettedPosition } | { reason: string }> {
  const chess = new Chess();
  try {
    for (const san of sans) chess.move(san);
  } catch {
    return { reason: 'illegal move' };
  }
  const white = chess.history().filter((_, i) => i % 2 === 0).slice(0, 3);
  if (!white.includes('d4') || !white.some((san) => /^Bf4/.test(san))) return { reason: 'not a London' };
  if (chess.turn() !== 'w') return { reason: "not White's turn" };
  if (chess.isGameOver()) return { reason: 'game over' };

  const fen = chess.fen();
  const [best] = await engine.analyse(fen, { depth });
  const mate = best.score.kind === 'mate' && best.score.value > 0 ? best.score.value : null;
  const line = pvToMoves(fen, best.pv);
  const end = quietEnd(line);
  const gain = end ? materialBalance(line[end - 1].after, 'w') : materialBalance(fen, 'w');
  const score = best.score.kind === 'cp' ? best.score.value / 100 : best.score.value > 0 ? 99 : -99;

  if (!mate && gain < 1) return { reason: 'no material won' };
  if (!mate && score < 1) return { reason: 'White is not clearly better' };

  const last = chess.history({ verbose: true }).at(-1)!;
  const [before] = await engine.analyse(last.before, { depth: depth - 2 });
  const previous = before.score.kind === 'cp' ? before.score.value / 100 : before.score.value > 0 ? 99 : -99;
  const swing = score - previous;
  if (swing < 0.7) return { reason: 'Black was already losing before the last move' };

  return {
    position: {
      moves: chess.history(),
      fen,
      best: line[0].san,
      line: line.slice(0, Math.max(1, end)).map((move) => move.san),
      gain: mate ? 0 : gain,
      mate,
      score,
      blackBetter: pvToMoves(last.before, before.pv, 1)[0].san,
      swing: Math.round(swing * 100) / 100
    }
  };
}
