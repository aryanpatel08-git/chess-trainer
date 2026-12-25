import { Chess } from 'chess.js';
import type { Move, PieceSymbol, Square } from 'chess.js';
import type { EngineLine } from '../engine/uci.ts';
import { findNote } from './notes.ts';

const NAMES: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const HOME_MINORS = { w: ['b1', 'c1', 'f1', 'g1'], b: ['b8', 'c8', 'f8', 'g8'] } as const;
const sideName = (color: 'w' | 'b') => (color === 'w' ? 'White' : 'Black');
const other = (color: 'w' | 'b') => (color === 'w' ? 'b' : 'w');
const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

export function playUci(chess: Chess, uci: string): Move {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function pvToMoves(fen: string, pv: string[], limit = pv.length): Move[] {
  const chess = new Chess(fen);
  return pv.slice(0, limit).map((uci) => playUci(chess, uci));
}

/** "5. c3 Nc6 6. Nbd2" */
export function numberedLine(fen: string, moves: Move[]): string {
  let number = Number(fen.split(' ')[5]);
  return moves
    .map((move, i) => {
      const prefix = move.color === 'w' ? `${number}. ` : i === 0 ? `${number}... ` : '';
      if (move.color === 'b') number++;
      return prefix + move.san;
    })
    .join(' ');
}

export function materialBalance(fen: string, color: 'w' | 'b'): number {
  let total = 0;
  for (const row of new Chess(fen).board()) {
    for (const piece of row) if (piece) total += piece.color === color ? VALUES[piece.type] : -VALUES[piece.type];
  }
  return total;
}

/** How far into a line the material count is settled: never halfway through a trade. */
export function quietEnd(moves: Move[]): number {
  let end = Math.min(moves.length, 8);
  while (end < moves.length && moves[end].captured) end++;
  // The line stops mid-trade, so go back to before the trade started
  if (end === moves.length) while (end > 0 && moves[end - 1].captured) end--;
  return end;
}

/** Material the mover wins (+) or loses (-) along Stockfish's line. */
export function materialSwing(fen: string, pv: string[]): number {
  const moves = pvToMoves(fen, pv);
  const end = quietEnd(moves);
  if (end === 0) return 0;
  const mover = moves[0].color;
  return materialBalance(moves[end - 1].after, mover) - materialBalance(fen, mover);
}

export function describeMaterial(points: number): string {
  if (points === 1) return 'a pawn';
  if (points === 2) return 'two pawns or the equivalent';
  if (points === 3) return 'a piece or the equivalent';
  if (points === 5) return 'a rook or the equivalent';
  if (points === 9) return 'a queen or the equivalent';
  return `material worth about ${points} pawns`;
}

interface Target {
  square: Square;
  type: PieceSymbol;
}

/** Enemy pieces the moved piece now hits that matter: the king, loose ones, or more valuable ones. */
function hits(move: Move): Target[] {
  const after = new Chess(move.after);
  const enemy = other(move.color);
  const out: Target[] = [];
  for (const row of after.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== enemy) continue;
      const { square, type } = piece;
      if (!after.attackers(square, move.color).includes(move.to)) continue;
      if (type === 'k') out.unshift({ square, type });
      else if (VALUES[type] > VALUES[move.piece] || after.attackers(square, enemy).length === 0) out.push({ square, type });
    }
  }
  return out;
}

/** Two targets at once, from a square where the piece can safely stay. */
function forked(move: Move): Target[] | null {
  const after = new Chess(move.after);
  const takers = after.attackers(move.to, other(move.color)).map((square) => after.get(square)!.type);
  const guarded = after.attackers(move.to, move.color).length > 0;
  // Nobody can take it, or only a more valuable piece could and we'd take back
  const safe = takers.every((type) => guarded && type !== 'k' && VALUES[type] > VALUES[move.piece]) || (guarded && takers.every((type) => type === 'k'));
  const real = hits(move).filter((target) => target.type !== 'p');
  return safe && real.length >= 2 ? real.slice(0, 2) : null;
}

/** The squares the explanation of this move names as attacked, for drawing arrows. */
export function targetsOf(move: Move): Square[] {
  if (new Chess(move.after).isCheckmate()) return hits(move).slice(0, 1).map((target) => target.square);
  const named = (forked(move) ?? hits(move).filter((target) => target.type !== 'k').slice(0, 2)).map((target) => target.square);
  if (move.piece !== 'p') return named;
  // Pawns that challenge a defended pawn, like ...c5 against d4
  const after = new Chess(move.after);
  const challenged = after
    .findPiece({ type: 'p', color: other(move.color) })
    .filter((square) => after.attackers(square, move.color).includes(move.to));
  return [...new Set([...named, ...challenged])];
}

/** Things the move visibly does on the board. */
export function purposes(fen: string, move: Move): string[] {
  const before = new Chess(fen);
  const after = new Chess(move.after);
  const enemy = other(move.color);
  const out: string[] = [];
  const to = move.to;

  if (after.isCheckmate()) return ['is checkmate'];
  if (move.captured) out.push(`takes the ${NAMES[move.captured]} on ${to}`);
  if (after.isCheck()) out.push('gives check');

  const wasHit = before.attackers(move.from, enemy).length > 0;
  if (wasHit && !move.captured && move.piece !== 'p' && after.attackers(to, enemy).length === 0) {
    out.push(`moves the ${NAMES[move.piece]} out of attack`);
  }

  for (const row of after.board()) {
    for (const piece of row) {
      if (!piece || piece.type === 'k') continue;
      const square = piece.square as Square;
      if (!after.attackers(square, move.color).includes(to)) continue;
      if (piece.color === enemy) {
        const loose = after.attackers(square, enemy).length === 0;
        if (!loose && VALUES[piece.type] <= VALUES[move.piece] && move.piece === 'p' && piece.type === 'p') {
          out.push(`challenges the pawn on ${square}`);
        }
      } else {
        const attackers = before.attackers(square, enemy).length;
        const guards = before.attackers(square, move.color);
        if (attackers > 0 && guards.length < attackers + 1 && !guards.includes(move.from)) {
          out.push(`protects the ${NAMES[piece.type]} on ${square}`);
        }
      }
    }
  }

  const name = ({ type, square }: Target) => (type === 'k' ? 'king' : `${NAMES[type]} on ${square}`);
  const fork = forked(move);
  if (fork) {
    const check = out.indexOf('gives check');
    if (check >= 0) out.splice(check, 1);
    out.unshift(`forks the ${name(fork[0])} and the ${name(fork[1])}`);
  } else {
    const hit = hits(move).filter((target) => target.type !== 'k').slice(0, 2).map(name);
    if (hit.length) out.push(`attacks the ${hit.join(' and the ')}`);
  }

  if ((HOME_MINORS[move.color] as readonly string[]).includes(move.from) && (move.piece === 'n' || move.piece === 'b')) {
    out.push(`develops the ${NAMES[move.piece]}`);
  }
  if (move.piece === 'p') {
    if (['d4', 'e4', 'd5', 'e5'].includes(to)) out.push('takes space in the centre');
    const rank = move.color === 'w' ? '1' : '8';
    const bishopHomes: Record<string, string[]> = { b: ['c'], d: ['c'], e: ['f'], g: ['f'] };
    for (const file of bishopHomes[move.from[0]] ?? []) {
      const piece = before.get((file + rank) as Square);
      const exits = file === 'c' ? ['b', 'd'] : ['e', 'g'];
      const exitRank = move.color === 'w' ? '2' : '7';
      const shutIn = exits.every((exit) => before.get((exit + exitRank) as Square));
      if (piece?.type === 'b' && piece.color === move.color && shutIn) out.push(`opens a path for the ${file}${rank} bishop`);
    }
  }
  return [...new Set(out)];
}

/** What the moved piece would do next if the other side ignored it. */
function threat(move: Move): string | null {
  const after = new Chess(move.after);
  if (after.isCheck() || after.isGameOver()) return null;
  const fields = move.after.split(' ');
  fields[1] = move.color;
  fields[3] = '-';
  const next = new Chess(fields.join(' '), { skipValidation: true });
  for (const follow of next.moves({ square: move.to, verbose: true })) {
    const what = purposes(fields.join(' '), follow).find((fact) => /^(is checkmate|forks)/.test(fact));
    if (what) return `threatens ${follow.san}, which ${what}`;
  }
  return null;
}

/** Why a sound move is worth playing, as a full sentence. `notes` allows the written London ideas. */
export function explainGood(fen: string, line: EngineLine, notes = true): string {
  const chess = new Chess(fen);
  const moves = pvToMoves(fen, line.pv, 3);
  const move = moves[0];
  const note = notes ? findNote(chess, move) : null;
  if (note) return `${move.san} ${note}.`;
  const facts = purposes(fen, move).slice(0, 2);
  const next = threat(move);
  if (next && !facts.some((fact) => /^(forks|takes)/.test(fact))) facts.splice(1, 1, next);
  if (facts.length) return `${move.san} ${facts.join(' and ')}.`;
  const [, reply, follow] = moves;
  if (reply?.captured && follow?.to === reply.to) {
    return `${move.san} allows ${reply.san}, planning to take back with ${follow.san}.`;
  }
  return follow && !follow.captured
    ? `${move.san} is a quiet move. Stockfish's idea is to follow up with ${follow.san}.`
    : `${move.san} is a quiet move that keeps the position under control.`;
}

/** Visible habits that often explain a lower score when nothing is lost by force. */
function habit(fen: string, move: Move): string | null {
  const before = new Chess(fen);
  const side = sideName(move.color);
  const undeveloped = HOME_MINORS[move.color].filter((square) => {
    const piece = before.get(square);
    return piece?.color === move.color && (piece.type === 'n' || piece.type === 'b');
  }).length;
  const castling = fen.split(' ')[2];
  const canCastle = move.color === 'w' ? /[KQ]/.test(castling) : /[kq]/.test(castling);

  if (move.piece === 'k' && canCastle && !/^O-O/.test(move.san)) return `It moves the king, so ${side} can no longer castle.`;
  if (move.captured) return `Taking the ${NAMES[move.captured]} right away is tempting, but it gives ${sideName(other(move.color))} time for something stronger.`;
  if (move.piece === 'p' && move.from[0] === 'f') return `Moving the f-pawn opens lines toward ${side}'s own king.`;
  if (move.piece === 'q' && undeveloped >= 2) return `It moves the queen while ${undeveloped} of ${side}'s knights and bishops are still at home.`;
  if (move.piece === 'n' && 'ah'.includes(move.to[0])) return 'A knight on the edge of the board controls fewer squares.';
  if (move.piece === 'p' && 'abgh'.includes(move.from[0]) && undeveloped >= 2) return `It spends a move on the side of the board while ${undeveloped} of ${side}'s knights and bishops are still at home.`;
  if ((move.piece === 'n' || move.piece === 'b') && !move.captured && undeveloped >= 2 && !(HOME_MINORS[move.color] as readonly string[]).includes(move.from)) {
    return `It moves the same ${NAMES[move.piece]} again while ${undeveloped} of ${side}'s knights and bishops are still at home.`;
  }
  return null;
}

/** What goes wrong after a weaker move, taken from Stockfish's own lines. */
export function explainBad(fen: string, played: EngineLine, best: EngineLine): string {
  const moves = pvToMoves(fen, played.pv, 6);
  const [move, reply] = moves;
  const side = sideName(move.color);
  const opponent = sideName(other(move.color));
  const forMover = (line: EngineLine) => (move.color === 'w' ? line.score.value : -line.score.value);

  if (played.score.kind === 'mate' && forMover(played) < 0 && reply) {
    return `This lets ${opponent} force checkmate in ${Math.abs(played.score.value)}, starting with ${reply.san}.`;
  }
  if (best.score.kind === 'mate' && forMover(best) > 0) {
    return `This misses a forced checkmate in ${Math.abs(best.score.value)}.`;
  }

  const lost = materialSwing(fen, played.pv);
  const possible = materialSwing(fen, best.pv);
  const line = reply ? numberedLine(move.after, moves.slice(1, 5)) : '';
  if (reply && lost <= -1 && possible - lost >= 1) {
    return `This loses ${describeMaterial(-lost)}. The line to watch is ${line}.`;
  }
  if (move.captured && reply && VALUES[move.captured] - lost >= 1) {
    return `Taking the ${NAMES[move.captured]} is too soon, because ${opponent} wins material back. The line to watch is ${line}.`;
  }
  if (possible >= 1 && possible - lost >= 1) {
    return `This misses a chance to win ${describeMaterial(possible)}.`;
  }

  const reason = habit(fen, move);
  if (!reply) return reason ?? `${side} had something stronger here.`;
  const replyLine: EngineLine = { ...played, uci: played.pv[1], pv: played.pv.slice(1) };
  const answer = `${opponent}'s best answer is ${reply.san}: ${lowerFirstWord(explainGood(move.after, replyLine), reply.san)}`;
  return `${reason ?? 'No material is lost by force, but the position gets worse.'} ${answer}`;
}

/** Turns "c5 hits d4." into "it hits d4." so the move isn't named twice. */
function lowerFirstWord(sentence: string, san: string): string {
  return sentence.startsWith(san) ? `it${sentence.slice(san.length)}` : capitalize(sentence);
}
