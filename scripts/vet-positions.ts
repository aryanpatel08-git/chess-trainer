/**
 * Checks candidate positions with Stockfish and keeps the ones where White
 * really wins material or mates.
 *   node scripts/vet-positions.ts candidates.txt > report.json
 * One candidate per line: name | moves ending with Black's mistake | (rest ignored)
 */
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { startNodeEngine } from './engine.ts';
import { vetPosition } from './vet.ts';

const { engine, stop } = await startNodeEngine();
const seen = new Set<string>();
const kept = [];
const rejected: Record<string, number> = {};
const notes: string[] = [];

for (const row of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!row.includes('|')) continue;
  const [name, moves] = row.split('|').map((part) => part.trim());
  const result = await vetPosition(engine, moves.replace(/\d+\.+/g, ' ').split(/\s+/).filter(Boolean));
  let reason = 'reason' in result ? result.reason : '';
  if ('position' in result) {
    const key = new Chess(result.position.fen).fen().split(' ').slice(0, 4).join(' ');
    if (seen.has(key)) reason = 'duplicate';
    else {
      seen.add(key);
      kept.push({ name, ...result.position });
    }
  }
  if (reason) {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
    notes.push(`${reason}: ${name}`);
  }
}
stop();
console.error(`Kept ${kept.length}. Rejected: ${JSON.stringify(rejected)}`);
console.log(JSON.stringify({ kept, notes }, null, 1));
