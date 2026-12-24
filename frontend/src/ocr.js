// Reads scanned pages with Tesseract, entirely on the device. Files come from /ocr on this site.
import { createWorker } from 'tesseract.js';

const at = (path) => new URL(`ocr/${path}`, document.baseURI).href;

export async function createReader(lang) {
  const worker = await createWorker(lang === 'eng' ? 'eng' : [lang, 'eng'], 1, {
    workerPath: at('worker.min.js'),
    corePath: at('core'),
    langPath: at('lang'),
    workerBlobURL: false,
    gzip: true,
  });
  return {
    read: async (canvas) => (await worker.recognize(canvas)).data.text.trim(),
    close: () => worker.terminate(),
  };
}
