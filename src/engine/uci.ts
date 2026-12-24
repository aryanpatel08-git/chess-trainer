/** Talks UCI to Stockfish. Works the same in a browser worker and in Node. */

export interface Score {
  kind: 'cp' | 'mate';
  /** Always from White's point of view. */
  value: number;
}

export interface EngineLine {
  uci: string;
  score: Score;
  pv: string[];
  depth: number;
}

export interface AnalyseOptions {
  depth: number;
  /** How many of the best moves to return. */
  multiPv?: number;
  /** Only look at these moves. */
  moves?: string[];
}

export interface Transport {
  send(command: string): void;
  onLine(callback: (line: string) => void): void;
}

export function parseInfo(line: string, turn: 'w' | 'b'): (EngineLine & { rank: number }) | null {
  if (!line.startsWith('info ') || /\b(lowerbound|upperbound)\b/.test(line)) return null;
  const score = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pv = line.match(/ pv (.+)$/)?.[1].trim().split(/\s+/);
  if (!score || !pv) return null;
  const raw = Number(score[2]);
  return {
    rank: Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1),
    depth: Number(line.match(/\bdepth (\d+)/)?.[1] ?? 0),
    uci: pv[0],
    pv,
    // UCI scores are from the side to move
    score: { kind: score[1] as Score['kind'], value: turn === 'w' ? raw : -raw }
  };
}

export class UciEngine {
  /** The engine's own name, from its "id name" line. */
  name = '';
  private transport: Transport;
  private listener: ((line: string) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(transport: Transport) {
    this.transport = transport;
    transport.onLine((line) => this.listener?.(line));
  }

  private until(commands: string[], done: (line: string) => boolean): Promise<void> {
    return new Promise((resolve) => {
      this.listener = (line) => {
        if (done(line)) {
          this.listener = null;
          resolve();
        }
      };
      for (const command of commands) this.transport.send(command);
    });
  }

  async init(): Promise<void> {
    await this.until(['uci'], (line) => {
      if (line.startsWith('id name ')) this.name = line.slice(8);
      return line === 'uciok';
    });
    await this.until(['isready'], (line) => line === 'readyok');
  }

  /** Best lines first. Searches run one at a time, in the order requested. */
  analyse(fen: string, options: AnalyseOptions): Promise<EngineLine[]> {
    const job = this.queue.then(() => this.search(fen, options));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async search(fen: string, { depth, multiPv = 1, moves }: AnalyseOptions): Promise<EngineLine[]> {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const found = new Map<number, EngineLine>();
    await this.until(
      [
        `setoption name MultiPV value ${multiPv}`,
        `position fen ${fen}`,
        `go depth ${depth}${moves ? ` searchmoves ${moves.join(' ')}` : ''}`
      ],
      (line) => {
        const info = parseInfo(line, turn);
        if (info) {
          const { rank, ...rest } = info;
          found.set(rank, rest);
        }
        return line.startsWith('bestmove');
      }
    );
    return [...found].sort(([a], [b]) => a - b).map(([, line]) => line);
  }
}
