import { UciEngine } from './uci.ts';

/** Starts the real Stockfish build in a Web Worker. Rejects if it can't load. */
export async function startBrowserEngine(onCrash: (message: string) => void): Promise<UciEngine> {
  const folder = `${import.meta.env.BASE_URL}stockfish/`;
  const res = await fetch(`${folder}manifest.json`);
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    throw new Error('Engine files not found. Run "npm run copy-stockfish", then reload.');
  }
  const { worker: file } = (await res.json()) as { worker: string };
  const worker = new Worker(folder + file);
  const engine = new UciEngine({
    send: (command) => worker.postMessage(command),
    onLine: (callback) => {
      worker.onmessage = (event) => callback(String(event.data));
    }
  });

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('No reply within 30 seconds.')), 30_000);
    worker.onerror = (event) => {
      const message = event.message || 'could not load the engine files';
      window.clearTimeout(timer);
      reject(new Error(message));
      onCrash(message);
    };
    engine.init().then(() => {
      window.clearTimeout(timer);
      resolve();
    }, reject);
  });
  return engine;
}
