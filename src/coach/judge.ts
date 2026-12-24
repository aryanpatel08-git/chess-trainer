import type { Score } from '../engine/uci.ts';

export type Color = 'w' | 'b';
export type Label = 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';

/** Chance of winning (0-100) for one side, using Lichess's published formula. */
export function winPercent(score: Score, color: Color): number {
  const white =
    score.kind === 'mate'
      ? score.value > 0
        ? 100
        : 0
      : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.value)) - 1);
  return color === 'w' ? white : 100 - white;
}

/** Move accuracy (0-100) from the winning chances given away, also Lichess's formula. */
export function accuracyFromLoss(loss: number): number {
  const raw = 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669;
  return Math.round(Math.min(100, Math.max(0, raw)));
}

export function labelFor(loss: number, isBest: boolean): Label {
  if (isBest) return 'Best';
  if (loss < 2) return 'Excellent';
  if (loss < 5) return 'Good';
  if (loss < 10) return 'Inaccuracy';
  if (loss < 15) return 'Mistake';
  return 'Blunder';
}

export function formatScore(score: Score): string {
  if (score.kind === 'mate') return `${score.value > 0 ? '+' : '-'}M${Math.abs(score.value)}`;
  return `${score.value >= 0 ? '+' : ''}${(score.value / 100).toFixed(2)}`;
}
