import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import data from './openings/positions.json';
import { describeMaterial, explainGood, numberedLine } from './coach/explain.ts';
import { reviewMove } from './coach/review.ts';
import type { Analyse, Review } from './coach/review.ts';
import { button, el } from './dom.ts';

type Position = (typeof data)[number];
type State = 'arriving' | 'asking' | 'checking' | 'wrong' | 'solved' | 'shown';

const STORE = 'chess-trainer-positions-solved';
const ALL = 'All positions';

interface Host {
  analyse: Analyse;
  engineReady: () => boolean;
  refresh: () => void;
  explore: (moves: string[]) => void;
}

/** Practice mode: Black has just gone wrong, and White has to win material. */
export class PositionTrainer {
  private host: Host;
  private theme = ALL;
  private list: Position[] = data;
  private index = 0;
  private state: State = 'arriving';
  /** Moves on the board beyond Black's mistake: an attempt, or the winning line. */
  private extra: string[] = [];
  private review: Review | null = null;
  private alternative = '';
  private hint = false;
  private solved: Set<string>;
  private token = 0;

  constructor(host: Host) {
    this.host = host;
    try {
      this.solved = new Set(JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[]);
    } catch {
      this.solved = new Set();
    }
  }

  private get position(): Position {
    return this.list[this.index];
  }

  private get moves(): string[] {
    return this.position.moves.split(' ');
  }

  private get line(): string[] {
    return this.position.line.split(' ');
  }

  chess(): Chess {
    const chess = new Chess();
    const base = this.state === 'arriving' ? this.moves.slice(0, -1) : this.moves;
    for (const san of [...base, ...this.extra]) chess.move(san);
    return chess;
  }

  canMove(): boolean {
    return this.state === 'asking' || this.state === 'wrong';
  }

  start(): void {
    const firstOpen = this.list.findIndex((p) => !this.solved.has(p.id));
    this.open(Math.max(0, firstOpen));
  }

  private open(index: number): void {
    this.index = (index + this.list.length) % this.list.length;
    this.state = 'arriving';
    this.extra = [];
    this.review = null;
    this.alternative = '';
    this.hint = false;
    const token = ++this.token;
    this.host.refresh();
    window.setTimeout(() => {
      if (token !== this.token) return;
      this.state = 'asking';
      this.host.refresh();
    }, 700);
  }

  leave(): void {
    this.token++;
  }

  async play(move: Move): Promise<void> {
    const token = ++this.token;
    if (move.san === this.line[0]) {
      this.finish(move.san);
      return;
    }
    this.extra = [move.san];
    this.review = null;
    this.state = 'checking';
    this.host.refresh();
    try {
      if (!this.host.engineReady()) throw new Error('not ready');
      const review = await reviewMove(this.host.analyse, move.before, move.lan);
      if (token !== this.token) return;
      if (['Best', 'Excellent', 'Good'].includes(review.label)) {
        this.finish(move.san);
        return;
      }
      this.review = review;
    } catch {
      if (token !== this.token) return;
    }
    this.extra = [];
    this.state = 'wrong';
    this.host.refresh();
  }

  private finish(san: string): void {
    this.alternative = san === this.line[0] ? '' : san;
    this.extra = [san];
    this.state = 'solved';
    this.solved.add(this.position.id);
    try {
      localStorage.setItem(STORE, JSON.stringify([...this.solved]));
    } catch {
      // Private browsing: progress lasts until the page closes
    }
    this.host.refresh();
  }

  private showAnswer(): void {
    this.token++;
    this.extra = [this.line[0]];
    this.state = 'shown';
    this.host.refresh();
  }

  private playLine(): void {
    const token = ++this.token;
    this.extra = [];
    this.host.refresh();
    const next = () => {
      if (token !== this.token || this.extra.length >= this.line.length) return;
      this.extra = this.line.slice(0, this.extra.length + 1);
      this.host.refresh();
      window.setTimeout(next, 900);
    };
    window.setTimeout(next, 500);
  }

  // ---------- Drawing ----------

  renderFilter(box: HTMLElement): void {
    const themes = [ALL, ...new Set(data.map((p) => p.theme))];
    const select = document.createElement('select');
    select.id = 'theme';
    for (const theme of themes) {
      const count = theme === ALL ? data.length : data.filter((p) => p.theme === theme).length;
      select.add(new Option(`${theme} (${count})`, theme, false, theme === this.theme));
    }
    select.addEventListener('change', () => {
      this.theme = select.value;
      this.list = this.theme === ALL ? data : data.filter((p) => p.theme === this.theme);
      this.start();
    });
    const label = el('label', 'muted', "Black's setup");
    label.setAttribute('for', 'theme');
    const solved = this.list.filter((p) => this.solved.has(p.id)).length;
    const row = el('div', 'row between');
    row.append(
      el('span', 'muted', `Position ${this.index + 1} of ${this.list.length}, ${solved} solved`),
      button('Previous', () => this.open(this.index - 1), 'small'),
      button('Next', () => this.open(this.index + 1), 'small')
    );
    box.replaceChildren(label, select, row);
  }

  private mistake(): string {
    const chess = new Chess();
    for (const san of this.moves) chess.move(san);
    const last = chess.history({ verbose: true }).at(-1)!;
    return numberedLine(last.before, [last]);
  }

  renderCoach(box: HTMLElement): void {
    box.className = 'coach';
    box.replaceChildren();
    if (this.state === 'arriving') {
      box.append(el('p', 'muted', 'Black is about to move...'));
      return;
    }

    if (this.state === 'solved' || this.state === 'shown') {
      this.renderAnswer(box);
      return;
    }

    const title = this.position.mate ? 'How does White force mate?' : 'How does White win material?';
    box.append(el('h2', '', title));
    box.append(el('p', '', `Black just played ${this.mistake()}. Find White's best move on the board.`));
    if (this.state === 'checking') {
      box.append(el('p', 'muted', 'Stockfish is checking your move...'));
      return;
    }
    if (this.state === 'wrong') {
      box.append(
        el(
          'p',
          'notice',
          this.review
            ? `${this.review.san} isn't it (${this.review.accuracy}% accuracy). ${this.review.explanation}`
            : "That isn't Stockfish's first choice, and the engine isn't ready to check it. Try another move."
        )
      );
    }
    const best = new Chess(this.fenAfterMistake()).move(this.line[0]);
    const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    if (this.hint) box.append(el('p', 'notice', `Look at the ${names[best.piece]} on ${best.from}.`));
    const row = el('div', 'row');
    if (!this.hint) {
      row.append(
        button('Hint', () => {
          this.hint = true;
          this.host.refresh();
        })
      );
    }
    row.append(button('Show the answer', () => this.showAnswer()));
    box.append(row);
  }

  private fenAfterMistake(): string {
    const chess = new Chess();
    for (const san of this.moves) chess.move(san);
    return chess.fen();
  }

  private renderAnswer(box: HTMLElement): void {
    const { name, gain, mate, blackBetter } = this.position;
    const fen = this.fenAfterMistake();
    const chess = new Chess(fen);
    const moves = this.line.map((san) => chess.move(san));
    const best = this.line[0];
    const outcome = mate ? `${best} forces checkmate in ${mate}.` : `${best} puts White ahead by ${describeMaterial(gain)}.`;
    const why = explainGood(fen, { uci: moves[0].lan, pv: moves.map((m) => m.lan), score: { kind: 'cp', value: 0 }, depth: 0 }, false);

    if (this.state === 'solved') box.classList.add('is-best');
    const title = el('h2', '', name);
    title.append(el('span', 'badge', this.state === 'solved' ? 'Solved' : 'Answer'));
    box.append(title);
    if (this.alternative) box.append(el('p', '', `${this.alternative} works too. Stockfish's first choice is ${best}.`));
    box.append(
      el('p', 'outcome', outcome),
      el('p', '', why),
      el('p', 'muted', `Winning line: ${numberedLine(fen, moves)}`),
      el('p', 'muted', `Black should have played ${blackBetter} instead.`)
    );
    const row = el('div', 'row');
    row.append(
      button('Next position', () => this.open(this.index + 1), 'primary'),
      button('Play out the line', () => this.playLine()),
      button('Explore from here', () => this.host.explore(this.moves))
    );
    box.append(row);
  }
}
