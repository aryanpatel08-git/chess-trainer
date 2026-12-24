import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { UciEngine } from '../src/engine/uci.ts';

/** Starts the same Stockfish build from the command line. */
export async function startNodeEngine(): Promise<{ engine: UciEngine; stop: () => void }> {
  const require = createRequire(import.meta.url);
  const enginePath: string = require('stockfish').findEngine('lite-single');
  const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const engine = new UciEngine({
    send: (command) => child.stdin.write(command + '\n'),
    onLine: (callback) => lines.on('line', (line) => callback(line.trim()))
  });
  await engine.init();
  return { engine, stop: () => child.kill() };
}
