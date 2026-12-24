// One place that configures pdf.js. The legacy build keeps older Android phones working,
// and every support file is served from this site, so nothing is fetched from a CDN.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export { pdfjsLib };
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
const dir = (name) => new URL(`pdfjs/${name}/`, document.baseURI).href;
export const pdfjsAssets = {
  cMapUrl: dir('cmaps'),
  cMapPacked: true,
  standardFontDataUrl: dir('standard_fonts'),
  wasmUrl: dir('wasm'), // JPEG 2000 and JBIG2, common in scanned documents
  iccUrl: dir('iccs'),
};

// Started while the page is idle, so files still open if the connection drops later.
let worker;
const getWorker = () => (worker ??= new pdfjsLib.PDFWorker());
(window.requestIdleCallback || setTimeout)(getWorker);

export const openWithPdfJs = (bytes, password) =>
  pdfjsLib.getDocument({ data: bytes.slice(), password, worker: getWorker(), ...pdfjsAssets }).promise;
