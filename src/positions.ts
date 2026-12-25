import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import data from './openings/positions.json';
import type { DrawShape } from 'chessground/draw';
import { attackShapes, moveShapes } from './arrows.ts';
import { describeMaterial, explainGood, numberedLine, pvToMoves } from './coach/explain.ts';
import { reviewMove } from './coach/review.ts';
import type { Analyse, Review } from './coach/review.ts';
import { cutAtWin } from './coach/win.ts';
import { button, el } from './dom.ts';

type Position = (typeof data)[number];
type State = 'arriving' | 'asking' | 'checking' | 'wrong' | 'replying' | 'solved' | 'shown';

const STORE = 'chess-trainer-positions-solved';
const ALL = 'All positions';

interface Host {
  analyse: Analyse;
  engineReady: () => boolean;
  refresh: () => void;
  explore: (moves: string[]) => void;
}

/** How long White's move and its arrows stay up before Black answers. */
const REPLY_DELAY = 1100;

/** Practice mode: Black has just gone wrong, and White plays on until the material is won. */
export class PositionTrainer {
  private host: Host;
  private theme = ALL;
  private list: Position[] = data;
  private index = 0;
  private state: State = 'arriving';
  /** The line being followed, ending with the move that wins the material. */
  private line: string[] = [];
  private gain = 0;
  /** Moves of that line on the board. */
  private played: string[] = [];
  /** A different move, on the board while Stockfish checks it. */
  private attempt = '';
  private problem = '';
  private alternatives: string[] = [];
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

  chess(): Chess {
    const chess = new Chess();
    const base = this.state === 'arriving' ? this.moves.slice(0, -1) : this.moves;
    for (const san of [...base, ...this.played, ...(this.attempt ? [this.attempt] : [])]) chess.move(san);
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
    this.played = [];
    this.attempt = '';
    this.problem = '';
    this.alternatives = [];
    this.hint = false;
    this.line = this.position.line.split(' ');
    this.gain = this.position.gain;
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
    if (move.san === this.line[this.played.length]) {
      this.accept(move.san);
      return;
    }
    this.attempt = move.san;
    this.problem = '';
    this.state = 'checking';
    this.host.refresh();
    let review: Review | null = null;
    try {
      if (this.host.engineReady()) review = await reviewMove(this.host.analyse, move.before, move.lan);
    } catch {
      // The banner under the board already says the engine stopped
    }
    if (token !== this.token) return;
    this.attempt = '';
    if (review && ['Best', 'Excellent', 'Good'].includes(review.label)) {
      if (this.follow(review, move.before)) {
        this.alternatives.push(move.san);
        this.accept(move.san);
        return;
      }
      this.problem = `${move.san} is a good move, but ${this.position.mate ? 'White can force checkmate here' : "it doesn't win as much"}. Keep looking.`;
    } else {
      this.problem = review
        ? `${review.san} isn't it (${review.accuracy}% accuracy). ${review.explanation}`
        : "That isn't Stockfish's first choice, and the engine isn't ready to check it. Try another move.";
    }
    this.state = 'wrong';
    this.host.refresh();
  }

  /** Switches to Stockfish's line for a different good move, if it wins about as much. */
  private follow(review: Review, fen: string): boolean {
    const rest = pvToMoves(fen, review.pv).map((move) => move.san);
    const sans = [...this.played, ...rest];
    const win = this.position.mate
      ? sans.at(-1)!.endsWith('#') && sans.length % 2 === 1 && { line: sans, gain: 0 }
      : cutAtWin(this.fenAfterMistake(), sans, Math.max(1, this.gain - 1), this.played.length);
    if (!win) return false;
    this.line = win.line;
    this.gain = win.gain;
    return true;
  }

  /** White's move is right: finish, or let Black answer and carry on. */
  private accept(san: string): void {
    const token = ++this.token;
    this.played.push(san);
    this.problem = '';
    this.hint = false;
    if (this.played.length >= this.line.length) {
      this.finish();
      return;
    }
    this.state = 'replying';
    this.host.refresh();
    window.setTimeout(() => {
      if (token !== this.token) return;
      this.played.push(this.line[this.played.length]);
      this.state = 'asking';
      this.host.refresh();
    }, REPLY_DELAY);
  }

  private finish(): void {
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
    this.state = 'shown';
    this.attempt = '';
    this.playLine(this.played.length);
  }

  /** Plays the line on the board by itself, from a given move to the win. */
  private playLine(from = 0): void {
    const token = ++this.token;
    this.played = this.line.slice(0, from);
    this.host.refresh();
    const next = () => {
      if (token !== this.token || this.played.length >= this.line.length) return;
      this.played = this.line.slice(0, this.played.length + 1);
      this.host.refresh();
      window.setTimeout(next, REPLY_DELAY);
    };
    window.setTimeout(next, 500);
  }

  /** The line's moves so far, or all of it. */
  private lineMoves(sans = this.played): Move[] {
    const chess = new Chess(this.fenAfterMistake());
    return sans.map((san) => chess.move(san));
  }

  /** Never gives the answer away: attacks appear once a move is played, a circle once a hint is asked for. */
  shapes(): DrawShape[] {
    const last = this.lineMoves().at(-1);
    if (this.state === 'replying' && last) return attackShapes(last);
    if ((this.state === 'solved' || this.state === 'shown') && last?.color === 'w') return moveShapes(last);
    if (this.hint && this.canMove()) return [{ orig: this.expected().from, brush: 'green' }];
    return [];
  }

  private expected(): Move {
    return this.lineMoves(this.line.slice(0, this.played.length + 1)).at(-1)!;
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

    const total = (this.line.length + 1) / 2;
    const step = Math.floor(this.played.length / 2) + 1;
    const moves = this.lineMoves();
    if (this.state === 'replying') {
      box.classList.add('is-best');
      box.append(el('h2', '', 'Right'), el('p', '', this.why(moves.at(-1)!)), el('p', 'muted', 'Black is about to answer...'));
      return;
    }
    const goal = this.position.mate ? 'How does White force mate?' : 'How does White win material?';
    if (moves.length) {
      const [white, black] = moves.slice(-2);
      box.append(
        el('h2', '', `Keep going: move ${step} of ${total}`),
        el('p', '', `${this.why(white)} Black answered ${black.san}. What now?`)
      );
    } else {
      box.append(
        el('h2', '', goal),
        el('p', '', `Black just played ${this.mistake()}. Find White's best move on the board.`),
        el('p', 'muted', total === 1 ? 'One move is enough.' : `It takes ${total} moves${this.position.mate ? '' : ' to win it for good'}.`)
      );
    }
    if (this.state === 'checking') {
      box.append(el('p', 'muted', 'Stockfish is checking your move...'));
      return;
    }
    if (this.problem) box.append(el('p', 'notice', this.problem));
    const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    if (this.hint) {
      const { piece, from } = this.expected();
      box.append(el('p', 'notice', `Look at the ${names[piece]} on ${from}.`));
    }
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

  private why(move: Move): string {
    return explainGood(move.before, { uci: move.lan, pv: [move.lan], score: { kind: 'cp', value: 0 }, depth: 0 }, false);
  }

  private fenAfterMistake(): string {
    const chess = new Chess();
    for (const san of this.moves) chess.move(san);
    return chess.fen();
  }

  private renderAnswer(box: HTMLElement): void {
    const { name, mate, blackBetter } = this.position;
    const moves = this.lineMoves(this.line);
    const who = this.state === 'solved' ? 'You' : 'White';
    const outcome = mate ? `${who} forced checkmate.` : `${who === 'You' ? "You're" : 'White is'} ahead by ${describeMaterial(this.gain)}.`;

    if (this.state === 'solved') box.classList.add('is-best');
    const title = el('h2', '', name);
    title.append(el('span', 'badge', this.state === 'solved' ? 'Solved' : 'Answer'));
    box.append(title);
    const first = this.position.line.split(' ')[0];
    if (this.alternatives.length) {
      const other = this.alternatives.includes(this.line[0]) ? ` Stockfish's first choice was ${first}.` : '';
      box.append(el('p', '', `You found your own way with ${this.alternatives.join(' and ')}.${other}`));
    }
    box.append(
      el('p', 'outcome', outcome),
      el('p', '', this.why(moves[0])),
      el('p', 'muted', `Winning line: ${numberedLine(this.fenAfterMistake(), moves)}`),
      el('p', 'muted', `Black should have played ${blackBetter} instead.`)
    );
    const row = el('div', 'row');
    row.append(
      button('Next position', () => this.open(this.index + 1), 'primary'),
      button('Watch it again', () => this.playLine()),
      button('Explore from here', () => this.host.explore(this.moves))
    );
    box.append(row);
  }
}
