/**
 * Rewrites each line in src/openings/positions.json so it stops where the material is won for good.
 * White takes the material as soon as it is safe; Black always gets Stockfish's best defence.
 *   node scripts/cut-lines.ts
 * Run it after build-positions.ts. Progress is saved, so it can be stopped and run again.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { startNodeEngine } from './engine.ts';
import type { UciEngine } from '../src/engine/uci.ts';
import { materialBalance, pvToMoves, quietEnd } from '../src/coach/explain.ts';
import { winPercent } from '../src/coach/judge.ts';

const DEPTH = 18;
const MAX_WHITE_MOVES = 5;
const file = new URL('../src/openings/positions.json', import.meta.url);
const list = JSON.parse(readFileSync(file, 'utf8'));

/** How far ahead White stays, whatever Black does next. */
async function settled(engine: UciEngine, fen: string): Promise<number> {
  const now = materialBalance(fen, 'w');
  if (now < 1 || new Chess(fen).isGameOver()) return now;
  const [reply] = await engine.analyse(fen, { depth: DEPTH });
  const moves = pvToMoves(fen, reply.pv);
  return Math.min(now, ...moves.slice(0, quietEnd(moves)).map((move) => materialBalance(move.after, 'w')));
}

async function cut(engine: UciEngine, p: any): Promise<{ line: string[]; gain: number; mate: number | null }> {
  const chess = new Chess();
  for (const san of p.moves.split(' ')) chess.move(san);
  if (p.mate) {
    const [best] = await engine.analyse(chess.fen(), { depth: 28 });
    const line = pvToMoves(chess.fen(), best.pv).map((move) => move.san);
    if (!line.at(-1)!.endsWith('#')) throw new Error(`No full mate for ${p.name}`);
    return { line, gain: 0, mate: best.score.value };
  }
  const start = materialBalance(chess.fen(), 'w');
  const target = Math.min(p.gain, 3);
  const first = p.line.split(' ')[0];
  let early: { line: string[]; gain: number } | null = null;
  const line: string[] = [];
  for (let n = 1; n <= MAX_WHITE_MOVES; n++) {
    const fen = chess.fen();
    const options = await engine.analyse(fen, { depth: DEPTH, multiPv: 4 });
    const top = winPercent(options[0].score, 'w');
    let sans = options.filter((o) => top - winPercent(o.score, 'w') < 3).map((o) => pvToMoves(fen, o.pv, 1)[0].san);
    if (n === 1) sans = [first];
    for (const san of sans) {
      const move = new Chess(fen).move(san);
      const gain = await settled(engine, move.after);
      if (gain <= start || gain < 1) continue;
      if (gain >= target) return { line: [...line, san], gain, mate: null };
      if (san === sans[0]) early ??= { line: [...line, san], gain };
    }
    // A big win should come quickly; otherwise the first safe pawn is the lesson
    if (n >= 3 && early) return { ...early, mate: null };
    chess.move(sans[0]);
    line.push(sans[0]);
    if (chess.isGameOver()) break;
    const [reply] = await engine.analyse(chess.fen(), { depth: DEPTH });
    line.push(chess.move(pvToMoves(chess.fen(), reply.pv, 1)[0].san).san);
  }
  if (early) return { ...early, mate: null };
  // White is already ahead and the move simply keeps it
  if (start >= 1) return { line: [first], gain: start, mate: null };
  throw new Error(`No clean win: ${p.moves} | ${line.join(' ')}`);
}

/** For wins with a trade still going on: White is ahead after this move and after every later White move. */
function messy(p: any): { line: string[]; gain: number; mate: null } | null {
  const chess = new Chess();
  for (const san of p.moves.split(' ')) chess.move(san);
  const sans: string[] = p.line.split(' ');
  const ahead = sans.map((san) => materialBalance(chess.move(san).after, 'w')).filter((_, i) => i % 2 === 0);
  const at = ahead.findIndex((_, i) => ahead.slice(i).every((value) => value >= 1));
  return at < 0 ? null : { line: sans.slice(0, at * 2 + 1), gain: Math.min(...ahead.slice(at)), mate: null };
}

type Result = { line: string[]; gain: number; mate: number | null } | { error: string };
const saved = join(tmpdir(), 'chess-trainer-cut-lines.json');
const results: Record<string, Result> = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : {};
const key = (p: any) => `${p.moves}|${p.line}`;
const waiting = list.filter((p: any) => !results[key(p)]);

async function worker(): Promise<void> {
  const { engine, stop } = await startNodeEngine();
  for (let p = waiting.shift(); p; p = waiting.shift()) {
    results[key(p)] = await cut(engine, p).catch((error: Error) => ({ error: error.message }));
    writeFileSync(saved, JSON.stringify(results));
    console.log(`${Object.keys(results).length} of ${list.length}`);
  }
  stop();
}
await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 2)) }, worker));

const counts: Record<number, number> = {};
for (const p of list) {
  const found = results[key(p)];
  const result = 'error' in found ? messy(p) : found;
  if (result && 'error' in found) console.log(`Trade still going on: ${p.name} | ${result.line.join(' ')} | ${result.gain}`);
  if (!result) {
    console.log(`Left unchanged: ${(found as { error: string }).error}`);
    continue;
  }
  Object.assign(p, { line: result.line.join(' '), gain: result.gain, mate: result.mate });
  const n = (result.line.length + 1) / 2;
  counts[n] = (counts[n] ?? 0) + 1;
}
writeFileSync(file, `[\n${list.map((p: unknown) => '  ' + JSON.stringify(p)).join(',\n')}\n]\n`);
console.log('White moves needed:', counts);
