import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './styles.css';

import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import { Chessground } from 'chessground';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';

import london from './openings/london.json';
import { startBrowserEngine } from './engine/browser.ts';
import type { AnalyseOptions, EngineLine, Score, UciEngine } from './engine/uci.ts';
import { playUci } from './coach/explain.ts';
import { formatScore, winPercent } from './coach/judge.ts';
import { DEPTH, IDEAS, reviewMove, toIdeas } from './coach/review.ts';
import type { Review } from './coach/review.ts';
import { uciShapes } from './arrows.ts';
import { button, el } from './dom.ts';
import { PositionTrainer } from './positions.ts';
import positions from './openings/positions.json';

interface Ply {
  move: Move;
  /** Set for the four London moves and Black's replies to them. */
  lesson?: string;
  review?: Review;
}

type Screen = 'menu' | 'learn' | 'positions';

const DONE_KEY = 'chess-trainer-london-learned';
const BASE_PLIES = london.steps.length * 2 - 1;

let screen: Screen = 'menu';
let plies: Ply[] = [];
/** How many plies are on the board. Can be less than plies.length when looking back. */
let cursor = 0;
let learning = true;
let session = 0;
let notice = '';
let ideasShown = false;
/** Which suggested move has its arrows on the board. */
let ideaOnBoard = 0;
let orientation: 'white' | 'black' = 'white';
let engine: UciEngine | null = null;
let engineError = '';
let working = false;
const cache = new Map<string, EngineLine[]>();

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

byId('app').innerHTML = `
  <main id="menu" class="menu">
    <div class="menu-text">
      <h1>Learn the London System</h1>
      <p>Play d4 and Bf4, know why each move works, and punish Black's typical mistakes. Stockfish checks every move you play.</p>
      <nav>
        <a href="#learn" class="choice">
          <strong>Learn and practice</strong>
          <span>Learn the four London moves, then explore for both sides while Stockfish grades each move.</span>
        </a>
        <a href="#positions" class="choice">
          <strong>Win material</strong>
          <span>${positions.length} positions where a natural Black reply goes wrong. Punish it, and keep going until the material is yours.</span>
        </a>
      </nav>
      <p class="credit"><a href="https://github.com/aryanpatel08-git/chess-trainer">Source code on GitHub</a>. The engine is <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a>, free software under GPL-3.0.</p>
    </div>
    <div class="menu-board"><div id="menu-board"></div></div>
  </main>
  <main id="trainer" class="layout" hidden>
    <section class="board-column">
      <div id="engine-error" class="error-banner" role="alert" hidden></div>
      <div class="board-wrap"><div id="board"></div></div>
      <div class="eval-row learn-only">
        <div class="eval-track"><div id="eval-fill"></div></div>
        <span id="eval-label"></span>
      </div>
      <div class="row">
        <button id="undo" class="learn-only">Take back</button>
        <button id="flip">Flip board</button>
        <button id="base" class="learn-only">Back to move 4</button>
        <button id="restart" class="learn-only">Start over</button>
      </div>
      <p id="arrow-key" class="muted" hidden><span class="key-move">Green</span>: the move to play.<span id="attack-key"> <span class="key-attack">Red</span>: what it attacks.</span></p>
      <p id="engine-name" class="muted"></p>
    </section>
    <section class="panel">
      <header>
        <a href="#">Back to menu</a>
        <h1 id="mode-title"></h1>
      </header>
      <div id="setup-box" class="filter learn-only">
        <label class="muted" for="setup">Black's setup</label>
        <select id="setup"></select>
      </div>
      <div id="filter" class="filter positions-only"></div>
      <ol id="steps" class="steps learn-only"></ol>
      <div id="coach" class="coach" aria-live="polite"></div>
      <div id="ideas" class="learn-only"></div>
      <div id="history" class="learn-only">
        <p class="muted" id="averages"></p>
        <div id="moves" class="moves"></div>
      </div>
    </section>
  </main>
`;

const setupEl = byId<HTMLSelectElement>('setup');
for (const setup of london.setups) setupEl.add(new Option(setup.name, setup.id));

function learnedBefore(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return false;
  }
}

const fenAt = (count: number) => plies[count - 1]?.move.after ?? new Chess().fen();
const currentFen = () => fenAt(cursor);
const sideName = (color: string) => (color === 'w' ? 'White' : 'Black');
const plyLabel = (index: number) => `${Math.floor(index / 2) + 1}${index % 2 ? '...' : '.'} ${plies[index].move.san}`;

// ---------- Playing moves ----------

function addMove(san: string, lesson?: string): void {
  const move = new Chess(currentFen()).move(san);
  plies = plies.slice(0, cursor);
  plies.push({ move, lesson });
  cursor++;
  ideasShown = false;
  notice = '';
}

function replies(): string[] {
  return london.setups.find((s) => s.id === setupEl.value)!.replies;
}

function finishLearning(): void {
  learning = false;
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    // Private browsing: the skip button just won't be remembered
  }
}

function playLesson(san: string): void {
  const stepIndex = cursor / 2;
  const step = london.steps[stepIndex];
  if (san !== step.san) {
    notice = `${san} isn't the next London move. ${step.hint}`;
    render();
    return;
  }
  addMove(san, step.why);
  if (stepIndex === london.steps.length - 1) {
    finishLearning();
  } else {
    const mySession = session;
    window.setTimeout(() => {
      if (mySession !== session) return;
      addMove(replies()[stepIndex], `Black answers with ${replies()[stepIndex]}.`);
      render();
    }, 400);
  }
  render();
}

function jumpToBase(): void {
  session++;
  plies = [];
  cursor = 0;
  london.steps.forEach((step, i) => {
    addMove(step.san, step.why);
    if (replies()[i]) addMove(replies()[i], `Black answers with ${replies()[i]}.`);
  });
  learning = false;
  render();
}

function restart(): void {
  session++;
  plies = [];
  cursor = 0;
  learning = true;
  notice = '';
  ideasShown = false;
  render();
}

function goTo(count: number): void {
  cursor = count;
  notice = '';
  ideasShown = false;
  render();
}

function explore(uci: string): void {
  addMove(playUci(new Chess(currentFen()), uci).san);
  render();
}

// ---------- Stockfish ----------

async function analyse(fen: string, options: AnalyseOptions): Promise<EngineLine[]> {
  const key = `${fen}|${options.moves ?? ''}`;
  const known = cache.get(key);
  if (known) return known;
  const lines = await engine!.analyse(fen, options);
  cache.set(key, lines);
  return lines;
}

const knownLines = (fen: string) => cache.get(`${fen}|`);

/** Grades waiting moves, the one on screen first, then studies the current position. */
async function work(): Promise<void> {
  if (!engine || working || screen !== 'learn') return;
  working = true;
  try {
    for (;;) {
      const waiting = (ply: Ply | undefined) => ply && !ply.lesson && !ply.review;
      const ply = waiting(plies[cursor - 1]) ? plies[cursor - 1] : plies.find(waiting);
      const fen = currentFen();
      if (ply) {
        ply.review = await reviewMove(analyse, ply.move.before, ply.move.lan);
      } else if (!knownLines(fen) && !new Chess(fen).isGameOver()) {
        await analyse(fen, { depth: DEPTH, multiPv: IDEAS });
      } else {
        break;
      }
      renderPanel();
    }
  } catch (error) {
    engineError = `Stockfish stopped working. ${error instanceof Error ? error.message : error}`;
    engine = null;
    renderPanel();
  } finally {
    working = false;
  }
}

// ---------- Screens ----------

const trainer = new PositionTrainer({
  analyse: (fen, options) => analyse(fen, options),
  engineReady: () => engine !== null,
  refresh: () => render(),
  explore: (moves) => {
    session++;
    plies = [];
    cursor = 0;
    learning = false;
    for (const san of moves) addMove(san, 'Part of the practice position. Move for either side to explore from here.');
    location.hash = 'learn';
  }
});

function showScreen(): void {
  const wanted = location.hash.slice(1);
  screen = wanted === 'learn' || wanted === 'positions' ? wanted : 'menu';
  byId('menu').hidden = screen !== 'menu';
  byId('trainer').hidden = screen === 'menu';
  byId('trainer').dataset.mode = screen;
  byId('mode-title').textContent = screen === 'positions' ? 'Win material' : 'Learn and practice';
  if (screen === 'positions') trainer.start();
  else trainer.leave();
  window.scrollTo(0, 0);
  render();
  // The board measures itself, so redraw it once it is visible
  if (screen !== 'menu') ground.redrawAll();
}

// ---------- Drawing ----------

const ground = Chessground(byId('board'), {
  drawable: {
    brushes: {
      green: { key: 'g', color: '#1f9d4d', opacity: 0.9, lineWidth: 11 },
      red: { key: 'r', color: '#e03e3e', opacity: 0.85, lineWidth: 9 },
      blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 10 },
      yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 10 }
    }
  },
  movable: {
    free: false,
    events: {
      after: (from, to) => {
        if (screen === 'positions') {
          void trainer.play(trainer.chess().move({ from, to, promotion: 'q' }));
          return;
        }
        const move = new Chess(currentFen()).move({ from, to, promotion: 'q' });
        if (learning) playLesson(move.san);
        else explore(move.lan);
      }
    }
  }
});

function renderBoard(): void {
  const practising = screen === 'positions';
  const chess = practising ? trainer.chess() : new Chess(currentFen());
  const canMove = practising ? trainer.canMove() : !learning || chess.turn() === 'w';
  const dests = new Map<Key, Key[]>();
  if (canMove) {
    for (const move of chess.moves({ verbose: true })) {
      dests.set(move.from, [...(dests.get(move.from) ?? []), move.to]);
    }
  }
  const last = practising ? chess.history({ verbose: true }).at(-1) : plies[cursor - 1]?.move;
  const turn = chess.turn() === 'w' ? 'white' : 'black';
  ground.set({
    fen: chess.fen(),
    orientation,
    turnColor: turn,
    check: chess.isCheck(),
    lastMove: last ? [last.from, last.to] : [],
    movable: { color: canMove ? turn : undefined, dests }
  });
}

function renderCoach(): void {
  const box = byId('coach');
  box.className = 'coach';
  box.replaceChildren();
  const ply = plies[cursor - 1];

  if (learning) {
    const step = london.steps[Math.ceil(cursor / 2)];
    const lastWhite = plies[cursor % 2 ? cursor - 1 : cursor - 2];
    if (lastWhite) box.append(el('p', '', `${lastWhite.move.san}: ${lastWhite.lesson}`));
    if (cursor % 2 === 0) {
      box.append(el('h2', '', `Step ${cursor / 2 + 1} of ${london.steps.length}: play ${step.san}`));
      box.append(el('p', '', step.why));
      if (notice) box.append(el('p', 'notice', notice));
      if (learnedBefore()) box.append(button('Skip to move 4', jumpToBase));
    }
    return;
  }

  if (!ply) {
    box.append(el('p', '', 'Play any move for White. Stockfish will grade it.'));
    return;
  }
  if (ply.lesson) {
    box.append(el('h2', '', plyLabel(cursor - 1)), el('p', '', ply.lesson));
    if (cursor === BASE_PLIES) {
      box.append(el('p', '', 'Now explore. Move for both sides, starting with Black, and Stockfish will grade every move.'));
    }
    return;
  }

  const title = el('h2', '', plyLabel(cursor - 1));
  box.append(title);
  const review = ply.review;
  if (!review) {
    box.append(el('p', 'muted', engine ? 'Stockfish is checking this move...' : 'Waiting for Stockfish...'));
    return;
  }
  box.classList.add(`is-${review.label.toLowerCase()}`);
  title.append(el('span', 'badge', review.label));
  box.append(el('p', 'accuracy', `${review.accuracy}% accuracy`));
  box.append(el('p', '', review.explanation));

  const better = review.better;
  if (better) {
    const close = review.label === 'Excellent' || review.label === 'Good';
    const card = el('div', 'better');
    card.append(
      el('h3', '', `${close ? "Stockfish's first choice" : 'Better move'}: ${better.san}`),
      el('p', '', better.why),
      el('p', 'muted', `${better.san} scores ${formatScore(better.score)}, ${review.san} scores ${formatScore(review.score)}. Line: ${better.line}`),
      button(`Try ${better.san} instead`, () => {
        cursor--;
        explore(better.uci);
      })
    );
    box.append(card);
  }
}

function renderIdeas(): void {
  const box = byId('ideas');
  box.replaceChildren();
  if (learning) return;
  const fen = currentFen();
  const chess = new Chess(fen);
  if (chess.isGameOver()) {
    box.append(el('p', '', chess.isCheckmate() ? 'Checkmate.' : 'The game is drawn.'));
    return;
  }
  const side = sideName(chess.turn());
  if (!ideasShown) {
    box.append(button(`Show good moves for ${side}`, () => { ideasShown = true; ideaOnBoard = 0; renderPanel(); }, 'wide'));
    return;
  }
  const lines = knownLines(fen);
  box.append(el('h3', '', `Good moves for ${side}`));
  if (!lines) {
    box.append(el('p', 'muted', 'Stockfish is thinking...'));
    return;
  }
  toIdeas(fen, lines).forEach((idea, i) => {
    const item = button('', () => explore(idea.uci), 'idea');
    const point = () => {
      ideaOnBoard = i;
      renderArrows();
    };
    item.addEventListener('mouseenter', point);
    item.addEventListener('focus', point);
    item.append(el('strong', '', `${idea.san}  ${formatScore(idea.score)}`), el('span', '', idea.why));
    box.append(item);
  });
}

function renderMoves(): void {
  const box = byId('moves');
  box.replaceChildren();
  if (!plies.length) box.append(el('span', 'muted', 'No moves yet.'));
  plies.forEach((ply, i) => {
    if (i % 2 === 0) box.append(el('span', 'muted', `${i / 2 + 1}.`));
    const text = ply.review ? `${ply.move.san} ${ply.review.accuracy}%` : ply.move.san;
    const item = button(text, () => goTo(i + 1), `move${ply.review ? ` is-${ply.review.label.toLowerCase()}` : ''}`);
    if (i === cursor - 1) item.setAttribute('aria-current', 'true');
    (item as HTMLButtonElement).disabled = learning;
    box.append(item);
  });

  const average = (color: string) => {
    const scores = plies.flatMap((p) => (p.review && p.move.color === color ? [p.review.accuracy] : []));
    return scores.length ? `${sideName(color)} ${Math.round(scores.reduce((a, b) => a + b) / scores.length)}%` : '';
  };
  const parts = [average('w'), average('b')].filter(Boolean);
  byId('averages').textContent = parts.length ? `Moves. Average accuracy: ${parts.join(', ')}` : 'Moves';
}

function renderEval(): void {
  const score: Score | undefined = plies[cursor - 1]?.review?.score ?? knownLines(currentFen())?.[0]?.score;
  byId('eval-label').textContent = score ? formatScore(score) : '...';
  byId('eval-fill').style.width = `${score ? winPercent(score, 'w') : 50}%`;
}

/** Suggested moves when they are open, otherwise the better move from the last review. */
function learnShapes(): DrawShape[] {
  if (learning) return [];
  const fen = currentFen();
  if (ideasShown) {
    const idea = knownLines(fen)?.[ideaOnBoard];
    return idea ? uciShapes(fen, idea.uci) : [];
  }
  const ply = plies[cursor - 1];
  return ply?.review?.better ? uciShapes(ply.move.before, ply.review.better.uci) : [];
}

function renderArrows(): void {
  const shapes = screen === 'positions' ? trainer.shapes() : learnShapes();
  ground.setAutoShapes(shapes);
  byId('arrow-key').hidden = !shapes.some((shape) => shape.dest && shape.brush === 'green');
  byId('attack-key').hidden = !shapes.some((shape) => shape.brush === 'red');
}

function renderPanel(): void {
  renderArrows();
  const errorEl = byId('engine-error');
  errorEl.hidden = !engineError;
  errorEl.textContent = engineError;
  byId('engine-name').textContent = engine ? `Engine: ${engine.name}` : engineError ? 'Engine: not running' : 'Engine: loading...';

  if (screen === 'positions') {
    trainer.renderFilter(byId('filter'));
    trainer.renderCoach(byId('coach'));
    return;
  }

  const stepsEl = byId('steps');
  stepsEl.replaceChildren(
    ...london.steps.map((step, i) => {
      const done = !learning || i < Math.ceil(cursor / 2);
      return el('li', done ? 'done' : i === cursor / 2 ? 'now' : '', step.san);
    })
  );
  byId<HTMLButtonElement>('undo').disabled = learning || cursor === 0;
  byId<HTMLButtonElement>('base').disabled = learning;
  renderCoach();
  renderIdeas();
  renderMoves();
  renderEval();
}

function render(): void {
  if (screen === 'menu') return;
  renderBoard();
  renderPanel();
  void work();
}

Chessground(byId('menu-board'), {
  fen: 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P1B2/4PN2/PPP2PPP/RN1QKB1R b KQkq - 0 4',
  viewOnly: true,
  coordinates: false
});

window.addEventListener('hashchange', showScreen);
byId('undo').addEventListener('click', () => goTo(cursor - 1));
byId('flip').addEventListener('click', () => {
  orientation = orientation === 'white' ? 'black' : 'white';
  renderBoard();
});
byId('base').addEventListener('click', jumpToBase);
byId('restart').addEventListener('click', restart);
setupEl.addEventListener('change', () => (learning ? restart() : jumpToBase()));

showScreen();

startBrowserEngine((message) => {
  engine = null;
  engineError = `Stockfish stopped working. ${message}`;
  renderPanel();
}).then(
  (started) => {
    engine = started;
    render();
  },
  (error: unknown) => {
    engineError = `Stockfish failed to load. ${error instanceof Error ? error.message : error}`;
    renderPanel();
  }
);
