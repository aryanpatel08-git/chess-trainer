import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Chess } from 'chess.js';
import { startNodeEngine } from '../scripts/engine.ts';
import { parseInfo } from '../src/engine/uci.ts';
import { accuracyFromLoss, labelFor, winPercent } from '../src/coach/judge.ts';
import { materialBalance, materialSwing, targetsOf } from '../src/coach/explain.ts';
import { cutAtWin } from '../src/coach/win.ts';
import { reviewMove, toIdeas } from '../src/coach/review.ts';

let started: Awaited<ReturnType<typeof startNodeEngine>>;
before(async () => { started = await startNodeEngine(); });
after(() => started.stop());

function review(moves: string) {
  const chess = new Chess();
  for (const san of moves.split(' ')) chess.move(san);
  const last = chess.history({ verbose: true }).at(-1)!;
  return reviewMove(started.engine.analyse.bind(started.engine), last.before, last.lan);
}

test('the engine is Stockfish', () => assert.match(started.engine.name, /^Stockfish/));

test('every Black setup is legal with the four London moves', () => {
  const london = JSON.parse(readFileSync(new URL('../src/openings/london.json', import.meta.url), 'utf8'));
  assert.equal(london.steps.length, 4);
  for (const setup of london.setups) {
    const chess = new Chess();
    london.steps.forEach((step: { san: string }, i: number) => {
      chess.move(step.san);
      if (setup.replies[i]) chess.move(setup.replies[i]);
    });
    assert.equal(chess.history().length, 7, setup.id);
  }
});

test('scores are converted to White\'s view, and partial scores are ignored', () => {
  const info = 'info depth 9 multipv 2 score cp 40 nodes 1 pv e7e5 g1f3';
  assert.equal(parseInfo(info, 'b')!.score.value, -40);
  assert.equal(parseInfo(info, 'w')!.score.value, 40);
  assert.equal(parseInfo(info, 'w')!.rank, 2);
  assert.equal(parseInfo('info depth 9 score cp 40 lowerbound pv e7e5', 'w'), null);
});

test('accuracy and labels follow winning chances', () => {
  assert.equal(accuracyFromLoss(0), 100);
  assert.ok(accuracyFromLoss(20) < 50);
  assert.equal(labelFor(0, true), 'Best');
  assert.equal(labelFor(30, false), 'Blunder');
  assert.equal(winPercent({ kind: 'mate', value: -2 }, 'b'), 100);
  assert.equal(Math.round(winPercent({ kind: 'cp', value: 0 }, 'w')), 50);
});

test('an even trade is not counted as losing material', () => {
  const chess = new Chess();
  for (const san of ['e4', 'd5']) chess.move(san);
  assert.equal(materialSwing(chess.fen(), ['e4d5', 'd8d5', 'b1c3', 'd5a5']), 0);
  assert.equal(materialSwing(chess.fen(), ['e4d5', 'd8d5']), 0);
});

test('hanging the London bishop is a blunder, explained as lost material', async () => {
  const r = await review('d4 d5 Bf4 Nf6 e3 e6 Nf3 c5 Bh6');
  assert.equal(r.label, 'Blunder');
  assert.match(r.explanation, /loses/);
  assert.ok(r.better);
  assert.ok(r.accuracy < 50);
});

test('Black moves are graded from Black\'s side', async () => {
  const good = await review('d4 d5 Bf4 Nf6 e3 e6 Nf3 c5');
  assert.ok(good.accuracy >= 85, String(good.accuracy));
  assert.match(good.explanation, /main counter/);
  const bad = await review('d4 d5 Bf4 Nf6 e3 e6 Nf3 Qd6');
  assert.equal(bad.label, 'Blunder');
});

test('mate in one is spotted', async () => {
  const r = await review('f3 e5 g4');
  assert.equal(r.label, 'Blunder');
  assert.match(r.explanation, /checkmate in 1, starting with Qh4#/);
});

test('ideas come back with reasons', async () => {
  const chess = new Chess();
  for (const san of ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3']) chess.move(san);
  const ideas = toIdeas(chess.fen(), await started.engine.analyse(chess.fen(), { depth: 12, multiPv: 3 }));
  assert.equal(ideas.length, 3);
  for (const idea of ideas) assert.ok(idea.why.startsWith(idea.san));
});

test('explanations only claim what is true on the board', async () => {
  const g4 = await review('d4 d5 Bf4 Nf6 e3 e6 Nf3 Be7 g4');
  assert.doesNotMatch(g4.explanation, /opens a path/); // e3 already freed the bishop
  const e3 = await review('d4 d5 Bf4 Nf6 e3');
  assert.match(e3.explanation, /opens a path for the f1 bishop/);
  const bg3 = await review('d4 d5 Bf4 Nf6 e3 e6 Nf3 Nh5 Bg3');
  assert.doesNotMatch(bg3.explanation, /follow up with hxg3/);
});

test('every practice position is legal, distinct and winnable on paper', () => {
  const list = JSON.parse(readFileSync(new URL('../src/openings/positions.json', import.meta.url), 'utf8'));
  assert.ok(list.length >= 100, `only ${list.length} positions`);
  const seen = new Set<string>();
  for (const p of list) {
    const chess = new Chess();
    for (const san of p.moves.split(' ')) chess.move(san);
    assert.equal(chess.turn(), 'w', p.name);
    const key = chess.fen().split(' ').slice(0, 4).join(' ');
    assert.ok(!seen.has(key), `duplicate: ${p.name}`);
    seen.add(key);
    const line = p.line.split(' ');
    for (const san of line) chess.move(san);
    assert.equal(line.length % 2, 1, `${p.name} must end on a White move`);
    if (p.mate) {
      assert.ok(chess.isCheckmate(), p.name);
    } else {
      assert.ok(line.length <= 9, `${p.name} takes too long`);
      assert.ok(p.gain >= 1 && materialBalance(chess.fen(), 'w') >= p.gain, p.name);
    }
  }
});

test('a safe double attack is called a fork', async () => {
  const chess = new Chess();
  for (const san of 'd4 d5 Bf4 c5 e3 Nc6 Nc3 Nf6 Nb5 cxd4'.split(' ')) chess.move(san);
  const [idea] = toIdeas(chess.fen(), await started.engine.analyse(chess.fen(), { depth: 14, multiPv: 1 }));
  assert.equal(idea.san, 'Nc7+');
  assert.match(idea.why, /forks the king and the rook on a8/);
});

test('a line stops once the material is won, not when it is first grabbed', () => {
  const chess = new Chess();
  for (const san of 'd4 d5 Bf4 c5 e3 Nc6 Nc3 Nf6 Nb5 e6'.split(' ')) chess.move(san);
  const line = 'Nc7+ Kd7 Nxa8 c4 Nf3 Bd6 Bxd6 Kxd6'.split(' ');
  assert.deepEqual(cutAtWin(chess.fen(), line, 3), { line: ['Nc7+', 'Kd7', 'Nxa8'], gain: 5 });
  // An even trade never counts
  assert.equal(cutAtWin(new Chess().fen(), ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5'], 1), null);
});

test('arrows point at the pieces the explanation names', () => {
  const chess = new Chess();
  for (const san of 'd4 d5 Bf4 c5 e3 Nc6 Nc3 Nf6 Nb5 cxd4'.split(' ')) chess.move(san);
  assert.deepEqual(targetsOf(chess.move('Nc7+')), ['e8', 'a8']);
});

test('grabbing the rook too early is explained by what Black gets, not by knight habits', async () => {
  const r = await review('d4 d5 Bf4 c5 e3 Nc6 Nc3 Nf6 Nb5 cxd4 Nc7+ Kd7 Nxa8');
  assert.match(r.explanation, /^Taking the rook is too soon, because Black wins material back/);
  assert.match(r.explanation, /e5/);
});
