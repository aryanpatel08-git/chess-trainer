/**
 * Searches ordinary London positions for natural-looking Black moves that let
 * White win material, and prints them as candidates for vet-positions.ts.
 *   node scripts/find-positions.ts > candidates.txt
 */
import { cpus } from 'node:os';
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { UciEngine } from '../src/engine/uci.ts';
import { startNodeEngine } from './engine.ts';

const MAX_PLIES = 19;
const STARTS = [
  'd4 d5 Bf4', 'd4 Nf6 Bf4', 'd4 e6 Bf4', 'd4 d6 Bf4', 'd4 d5 Bf4 c5 e3', 'd4 d5 Bf4 Nf6 e3 c5 c3', 'd4 d5 Bf4 Nf6 e3 c5 Nf3',
  'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6', 'd4 d5 Bf4 Nf6 e3 e6 Nf3 Be7', 'd4 d5 Bf4 Nf6 e3 Bf5', 'd4 d5 Bf4 Nf6 e3 Bg4', 'd4 d5 Bf4 Nc6 e3', 'd4 d5 Bf4 c6 e3',
  'd4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O', 'd4 Nf6 Bf4 g6 Nc3 d5 e3', 'd4 Nf6 Bf4 e6 e3 c5', 'd4 Nf6 Bf4 b6 e3 Bb7', 'd4 Nf6 Bf4 c5 e3 Qb6', 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6',
  'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 Bf5', 'd4 d5 Bf4 Nf6 e3 c5 c3 Qb6 Qb3', 'd4 d5 Bf4 Nf6 e3 e6 Nd2 c5 c3 Nc6 Ngf3 Be7 Bd3 O-O'
];
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const HOME = ['b8', 'c8', 'f8', 'g8'];
const LONDON = /^(e3|c3|Nf3|Ngf3|N[bf]?d2|Bd3|Be2|O-O|h3|Bg3|Nc3|Qb3|Qc2|dxc5|exd4|cxd4|Ne5|Bxd6|Bh2|hxg3|Qxd3|Bxd3|Nxd4|Nb5|c4|Bxc4|axb3)$/;

/** Moves club players reach for: captures, threats, development, castling, chasing pieces. */
function isNatural(move: Move): boolean {
  if (move.captured || /^O-O/.test(move.san)) return true;
  if ((move.piece === 'n' || move.piece === 'b') && HOME.includes(move.from)) return !/^N[ah]6/.test(move.san);
  if (move.piece === 'p' && /^(c5|c4|e5|d6|e6|b6|a6|h6|g5|b5)$/.test(move.to)) return true;
  const after = new Chess(move.after);
  return after.board().flat().some((p) => p && p.color === 'w' && p.type !== 'k' && after.attackers(p.square, 'b').includes(move.to) && (VALUE[p.type] > VALUE[move.piece] || after.attackers(p.square, 'w').length === 0));
}

/** True when White just takes the piece that moved, for nothing: too easy to teach much. */
function justHangs(move: Move, best: string): boolean {
  return best.slice(2, 4) === move.to && !move.captured && VALUE[move.piece] >= 3 && new Chess(move.after).attackers(move.to, 'b').length === 0;
}

const whiteScore = (line: { score: { kind: string; value: number } }) =>
  line.score.kind === 'cp' ? line.score.value : line.score.value > 0 ? 10000 : -10000;

const visited = new Set<string>();
const queue: string[][] = STARTS.map((s) => s.split(' '));
const found = new Map<string, { sans: string[]; best: string }[]>();
const deadline = Date.now() + Number(process.argv[2] ?? 100) * 1000;

async function worker(engine: UciEngine): Promise<void> {
  while (Date.now() < deadline) {
    const sans = queue.shift();
    if (!sans) {
      await new Promise((r) => setTimeout(r, 50));
      if (!queue.length) return;
      continue;
    }
    const chess = new Chess();
    for (const san of sans) chess.move(san);
    const fen = chess.fen();
    const key = fen.split(' ').slice(0, 4).join(' ');
    if (visited.has(key) || chess.isGameOver() || sans.length > MAX_PLIES) continue;
    visited.add(key);

    if (chess.turn() === 'w') {
      const lines = await engine.analyse(fen, { depth: 11, multiPv: 5 });
      const options = lines.filter((l) => whiteScore(lines[0]) - whiteScore(l) < 40).map((l) => new Chess(fen).move({ from: l.uci.slice(0, 2), to: l.uci.slice(2, 4), promotion: l.uci[4] }).san);
      for (const san of options.filter((s) => LONDON.test(s)).slice(0, 2)) queue.push([...sans, san]);
      continue;
    }

    const lines = await engine.analyse(fen, { depth: 11, multiPv: 4 });
    const base = whiteScore(lines[0]);
    if (base > 80 || base < -120) continue;
    for (const move of chess.moves({ verbose: true }).filter(isNatural)) {
      const [reply] = await engine.analyse(move.after, { depth: 11 });
      if (!reply) continue;
      const score = whiteScore(reply);
      if (score - base < 40) {
        if (lines.some((l) => l.uci === move.lan)) queue.push([...sans, move.san]);
      } else if (score >= 130 && score - base >= 100 && !justHangs(move, reply.uci)) {
        const best = new Chess(move.after).move({ from: reply.uci.slice(0, 2), to: reply.uci.slice(2, 4), promotion: reply.uci[4] }).san;
        const idea = `${move.san} ${best}`;
        found.set(idea, [...(found.get(idea) ?? []), { sans: [...sans, move.san], best }]);
      }
    }
  }
}

const engines = await Promise.all(Array.from({ length: Math.max(2, Math.min(8, cpus().length - 2)) }, startNodeEngine));
await Promise.all(engines.map(({ engine }) => worker(engine)));
engines.forEach(({ stop }) => stop());

// The same trick shows up in many positions. Keep the earliest two of each.
let count = 0;
for (const [, list] of [...found].sort((a, b) => b[1].length - a[1].length)) {
  for (const { sans, best } of list.sort((a, b) => a.sans.length - b.sans.length).slice(0, 2)) {
    console.log(`${sans.at(-1)} allows ${best} (seen ${list.length}x) | ${sans.join(' ')} | ${best}`);
    count++;
  }
}
console.error(`${visited.size} positions searched, ${found.size} different tricks, ${count} candidates.`);
