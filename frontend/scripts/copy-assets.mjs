// Copies pdf.js, OCR, and FFmpeg WebAssembly support files out of node_modules, so the site hosts them itself.
import { cpSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
const nm = 'node_modules/';
for (const d of ['public/pdfjs', 'public/ocr', 'public/ffmpeg']) rmSync(d, { recursive: true, force: true });
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
  cpSync(`${nm}pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true });
mkdirSync('public/ocr/core', { recursive: true });
mkdirSync('public/ocr/lang', { recursive: true });
cpSync(`${nm}tesseract.js/dist/worker.min.js`, 'public/ocr/worker.min.js');
for (const f of readdirSync(`${nm}tesseract.js-core`))
  if (/lstm\.wasm\.js$/.test(f)) cpSync(`${nm}tesseract.js-core/${f}`, `public/ocr/core/${f}`);
for (const l of ['eng', 'hin', 'tel', 'spa', 'fra', 'deu', 'ita'])
  cpSync(
    `${nm}@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`,
    `public/ocr/lang/${l}.traineddata.gz`,
  );
mkdirSync('public/ffmpeg/worker', { recursive: true });
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm'])
  cpSync(`${nm}@ffmpeg/core/dist/esm/${f}`, `public/ffmpeg/${f}`);
for (const f of ['worker.js', 'const.js', 'utils.js', 'errors.js'])
  cpSync(`${nm}@ffmpeg/ffmpeg/dist/esm/${f}`, `public/ffmpeg/worker/${f}`);
