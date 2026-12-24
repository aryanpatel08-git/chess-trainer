/**
 * Merges reports from vet-positions.ts into src/openings/positions.json.
 *   node scripts/build-positions.ts report1.json report2.json ...
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { VettedPosition } from './vet.ts';

type Kept = VettedPosition & { name: string };

function themeOf(sans: string[]): string {
  const black = sans.filter((_, i) => i % 2 === 1);
  const has = (pattern: RegExp) => black.some((san) => pattern.test(san));
  if (has(/^g6$/) && has(/^Bg7$/)) return "King's Indian and Pirc setups";
  if (has(/^Nh5$/) && has(/^(g5|f6)$/)) return 'Chasing the bishop with ...Nh5 and ...g5';
  if (has(/^Bf5$/) || has(/^Bg4$/)) return 'Early ...Bf5 and ...Bg4';
  if (has(/^Qb6$/) || has(/^Qxb2$/)) return '...Qb6 and the b2 pawn';
  if (has(/^Bd6$/) || has(/^Be7$/) || has(/^O-O$/)) return 'Solid ...e6 setups';
  if (has(/^c5$/)) return 'The ...c5 challenge';
  return 'Other replies';
}

const seen = new Set<string>();
const positions = process.argv
  .slice(2)
  .flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).kept as Kept[])
  .filter(({ fen }) => {
    const key = fen.split(' ').slice(0, 4).join(' ');
    return !seen.has(key) && seen.add(key);
  })
  .sort((a, b) => a.moves.length - b.moves.length)
  .map(({ name, moves, line, gain, mate, blackBetter }) => ({
    id: moves.join('-'),
    name,
    theme: themeOf(moves),
    moves: moves.join(' '),
    line: line.join(' '),
    gain,
    mate,
    blackBetter
  }));

const out = new URL('../src/openings/positions.json', import.meta.url);
writeFileSync(out, `[\n${positions.map((p) => '  ' + JSON.stringify(p)).join(',\n')}\n]\n`);
const counts: Record<string, number> = {};
for (const { theme } of positions) counts[theme] = (counts[theme] ?? 0) + 1;
console.log(`${positions.length} positions`, counts);
