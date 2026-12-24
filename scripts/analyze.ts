/**
 * Grades moves with Stockfish from the command line.
 *   node scripts/analyze.ts "1. d4 d5 2. Bf4 c5"          last move
 *   node scripts/analyze.ts --all "1. d4 d5 2. Bf4 c5"    every move
 */
import { Chess } from 'chess.js';
import { startNodeEngine } from './engine.ts';
import { formatScore } from '../src/coach/judge.ts';
import { DEPTH, IDEAS, reviewMove, toIdeas } from '../src/coach/review.ts';

const args = process.argv.slice(2);
const all = args.includes('--all');
const text = args.filter((arg) => arg !== '--all').join(' ');
const sans = text.replace(/\d+\.+/g, ' ').replace(/\.{2,}/g, ' ').split(/\s+/).filter(Boolean);

if (sans.length === 0) {
  console.error('Usage: node scripts/analyze.ts [--all] "1. d4 d5 2. Bf4 c5"');
  process.exit(1);
}

const chess = new Chess();
for (const san of sans) {
  try {
    chess.move(san);
  } catch {
    console.error(`Illegal or unreadable move: ${san} (position: ${chess.fen()})`);
    process.exit(1);
  }
}

const { engine, stop } = await startNodeEngine();
const analyse = engine.analyse.bind(engine);
const history = chess.history({ verbose: true });
const reviews = [];
for (const move of all ? history : history.slice(-1)) {
  const review = await reviewMove(analyse, move.before, move.lan);
  reviews.push({
    ...review,
    score: formatScore(review.score),
    better: review.better && { ...review.better, score: formatScore(review.better.score) }
  });
}
const ideas = chess.isGameOver()
  ? []
  : toIdeas(chess.fen(), await analyse(chess.fen(), { depth: DEPTH, multiPv: IDEAS }));

console.log(
  JSON.stringify(
    {
      engine: engine.name,
      depth: DEPTH,
      fen: chess.fen(),
      sideToMove: chess.turn() === 'w' ? 'White' : 'Black',
      reviews,
      nextIdeas: ideas.map((idea) => ({ ...idea, score: formatScore(idea.score) }))
    },
    null,
    2
  )
);
stop();
