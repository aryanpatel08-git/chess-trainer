import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pkgRoot = path.join(root, 'node_modules', 'stockfish');
const outDir = path.join(root, 'public', 'stockfish');

const candidateDirs = [path.join(pkgRoot, 'bin'), path.join(pkgRoot, 'src')];

let sourceDir = null;
let jsFile = null;

for (const dir of candidateDirs) {
  if (!fs.existsSync(dir)) continue;
  const files = fs.readdirSync(dir);
  const match = files.find((f) => /^stockfish-.*-lite-single.*\.js$/.test(f));
  if (match) {
    sourceDir = dir;
    jsFile = match;
    break;
  }
}

if (!sourceDir || !jsFile) {
  console.error('Could not find stockfish-*-lite-single*.js in node_modules/stockfish/bin or src.');
  process.exit(1);
}

const wasmFile = jsFile.replace(/\.js$/, '.wasm');
const jsSrc = path.join(sourceDir, jsFile);
const wasmSrc = path.join(sourceDir, wasmFile);

if (!fs.existsSync(wasmSrc)) {
  console.error(`Expected matching WASM file not found: ${wasmSrc}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(jsSrc, path.join(outDir, jsFile));
fs.copyFileSync(wasmSrc, path.join(outDir, wasmFile));

const manifest = {
  worker: `/stockfish/${jsFile}`,
  wasm: `/stockfish/${wasmFile}`
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(`Copied Stockfish lite-single build to public/stockfish/: ${jsFile}, ${wasmFile}`);
