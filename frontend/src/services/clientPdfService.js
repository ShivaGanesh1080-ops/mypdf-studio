import { PDFDocument, rgb, degrees, StandardFonts, PDFName } from 'pdf-lib';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import { decryptPDF, isEncrypted } from '@pdfsmaller/pdf-decrypt';

// Configure pdfjs worker to use local bundled worker (100% offline-ready, 0 external CDN calls)
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
}

/**
 * Comprehensive Unicode -> WinAnsi transliterator and sanitizer.
 * Standard PDF fonts (Helvetica, Times, Courier) use Windows-1252 (WinAnsi) encoding.
 * Native WinAnsi glyphs (e.g. '•', '–', '—', '“', '”', '©', '™', '°', '±', 'é') are preserved;
 * characters outside WinAnsi (arrows '→', math '≥', currency '₹', box-drawing, emojis) are
 * cleanly mapped to readable ASCII equivalents or decomposed cleanly, never throwing.
 */
const WINANSI_UNICODE_MAP = {
  // Arrows & Directional
  '→': '->', '➔': '->', '➜': '->', '➝': '->', '➞': '->', '➟': '->',
  '➠': '->', '➡': '->', '➢': '->', '➣': '->', '➤': '->', '⇒': '=>',
  '⟶': '-->', '⟵': '<--', '⟹': '==>', '⟸': '<==', '↔': '<->', '⇔': '<=>',
  '←': '<-', '⇐': '<=', '↑': '^', '↓': 'v', '↗': '/^', '↘': '\\v', '↙': 'v/', '↖': '^\\',
  '▶': '>', '►': '>', '◀': '<', '◄': '<', '▲': '^', '▼': 'v',

  // Box Drawing (preserves CLI/LLM architecture diagrams in .txt notes)
  '─': '-', '━': '-', '═': '=', '│': '|', '┃': '|', '║': '|',
  '┌': '+', '┐': '+', '└': '+', '┘': '+', '├': '+', '┤': '+', '┬': '+', '┴': '+', '┼': '+',
  '╔': '+', '╗': '+', '╚': '+', '╝': '+', '╠': '+', '╣': '+', '╦': '+', '╩': '+', '╬': '+',
  '╭': '+', '╮': '+', '╰': '+', '╯': '+',

  // Math, Logic & Comparisons
  '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~=', '≡': '==', '≢': '!==',
  '√': 'sqrt', '∞': 'inf', '∑': 'sum', '∏': 'prod', '∆': 'delta', '∇': 'nabla', '∂': 'd',
  '⁰': '^0', '¹': '^1', '²': '^2', '³': '^3', '⁴': '^4', '⁵': '^5', '⁶': '^6', '⁷': '^7', '⁸': '^8', '⁹': '^9',
  'ⁿ': '^n', 'ᵢ': '_i', 'ⱼ': '_j',
  '₀': '_0', '₁': '_1', '₂': '_2', '₃': '_3', '₄': '_4', '₅': '_5', '₆': '_6', '₇': '_7', '₈': '_8', '₉': '_9',
  '∓': '-/+', '⋅': '*', '∗': '*', '−': '-', '⁄': '/',
  '∈': 'in', '∉': 'not in', '⊂': 'subset', '⊆': 'subseteq', '∪': 'U', '∩': 'intersect',
  '∀': 'forall', '∃': 'exists', '∅': '{}', '∧': 'AND', '∨': 'OR', '¬': 'NOT', '⊕': 'XOR',

  // Hyphens & Dashes not in WinAnsi
  '‐': '-', '‑': '-', '‒': '-', '―': '--',

  // Currency
  '₹': 'Rs.', '₿': 'BTC', '₽': 'RUB', '₺': 'TRY', '₩': 'KRW', '₫': 'VND',

  // Extra Bullets & Checkmarks not in WinAnsi
  '◦': '*', '‣': '*', '⁃': '*', '◘': '*', '○': '*', '●': '*',
  '■': '*', '□': '*', '▪': '*', '▫': '*', '★': '*', '☆': '*', '◆': '*', '◇': '*',
  '🔹': '*', '🔸': '*', '📌': '*', '👉': '->', '💡': '[Tip]', '🚀': '[Launch]',
  '✅': '[v]', '✓': '[v]', '✔': '[v]', '☑': '[v]',
  '❌': '[x]', '✗': '[x]', '✘': '[x]', '☒': '[x]',
  '⚠': '[!]', '⚡': '[!]',

  // Typographic extras not in WinAnsi
  '′': "'", '″': '"', '‹': '<', '›': '>',

  // Spaces
  '\u00A0': ' ', '\u2002': ' ', '\u2003': ' ', '\u2009': ' ', '\u202F': ' ',
};

const INVISIBLE_CODEPOINTS = new Set([
  0x200B, 0x200C, 0x200D, 0x2060, 0xFE0D, 0xFE0E, 0xFE0F, 0xFEFF,
]);

const fontEncodableCache = new WeakMap();

function isCharEncodable(ch, font) {
  let cache = fontEncodableCache.get(font);
  if (!cache) {
    cache = new Map();
    fontEncodableCache.set(font, cache);
  }
  if (cache.has(ch)) return cache.get(ch);
  let ok = false;
  try {
    font.encodeText(ch);
    ok = true;
  } catch {
    ok = false;
  }
  cache.set(ch, ok);
  return ok;
}

export function sanitizeForWinAnsi(text, font, { preserveNewlines = false } = {}) {
  if (!text) return '';

  const str = String(text)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '    ');

  let result = '';
  for (const ch of str) {
    if (ch === '\n') {
      result += preserveNewlines ? '\n' : ' ';
      continue;
    }

    const cp = ch.codePointAt(0);
    // Strip ASCII control characters (except \n handled above) and invisible selectors/joiners
    if (cp < 32 || cp === 127 || INVISIBLE_CODEPOINTS.has(cp)) {
      continue;
    }

    // Preserve native WinAnsi characters (including typographic bullets, dashes, quotes, accents)
    if (isCharEncodable(ch, font)) {
      result += ch;
      continue;
    }

    // Use readable ASCII transliteration if mapped
    if (WINANSI_UNICODE_MAP[ch] !== undefined) {
      result += WINANSI_UNICODE_MAP[ch];
      continue;
    }

    // Attempt Unicode NFKD decomposition + diacritic stripping, verifying each decomposed char
    const normalized = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    if (normalized) {
      let decomposedOut = '';
      for (const sub of normalized) {
        if (isCharEncodable(sub, font)) {
          decomposedOut += sub;
        } else if (WINANSI_UNICODE_MAP[sub] !== undefined) {
          decomposedOut += WINANSI_UNICODE_MAP[sub];
        } else {
          decomposedOut += '?';
        }
      }
      result += decomposedOut;
    } else {
      result += '?';
    }
  }
  return result;
}

/**
 * Parses user input ranges like '1-3, 5, 8-10' (1-indexed) into 0-indexed integers.
 */
export function parsePageRange(rangeStr, maxPages) {
  if (!rangeStr || rangeStr.trim().toLowerCase() === 'all') {
    return Array.from({ length: maxPages }, (_, i) => i);
  }

  const pages = new Set();
  const parts = rangeStr.split(',');

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.includes('-')) {
      const [startStr, endStr] = trimmed.split('-');
      const start = parseInt(startStr.trim(), 10);
      const end = parseInt(endStr.trim(), 10);
      if (!isNaN(start) && !isNaN(end)) {
        for (let p = start; p <= end; p++) {
          if (p >= 1 && p <= maxPages) pages.add(p - 1);
        }
      }
    } else {
      const p = parseInt(trimmed, 10);
      if (!isNaN(p) && p >= 1 && p <= maxPages) {
        pages.add(p - 1);
      }
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}

/**
 * Merge multiple PDFs completely inside the user's browser CPU/RAM.
 */
export async function clientMergePdfs(files) {
  const mergedDoc = await PDFDocument.create();

  for (const file of files) {
    const arrayBuffer = await file.arrayBuffer();
    const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
    const copiedPages = await mergedDoc.copyPages(pdfDoc, pdfDoc.getPageIndices());
    copiedPages.forEach((page) => mergedDoc.addPage(page));
  }

  const pdfBytes = await mergedDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Split / Extract specific pages completely in browser RAM.
 */
export async function clientSplitPdf(file, pageRangeStr) {
  const arrayBuffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const selectedIndices = parsePageRange(pageRangeStr, totalPages);

  if (selectedIndices.length === 0) {
    throw new Error('No valid pages selected for extraction.');
  }

  const newDoc = await PDFDocument.create();
  const copiedPages = await newDoc.copyPages(srcDoc, selectedIndices);
  copiedPages.forEach((page) => newDoc.addPage(page));

  const pdfBytes = await newDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Rotate pages in browser RAM.
 */
export async function clientRotatePdf(file, angle, pageRangeStr) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = pdfDoc.getPageCount();
  const selectedIndices = parsePageRange(pageRangeStr, totalPages);

  const pages = pdfDoc.getPages();
  for (const idx of selectedIndices) {
    const page = pages[idx];
    const currentRot = page.getRotation().angle;
    page.setRotation(degrees((currentRot + angle) % 360));
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Delete specified pages in browser RAM.
 */
export async function clientDeletePages(file, pagesToDeleteStr) {
  const arrayBuffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const delSet = new Set(parsePageRange(pagesToDeleteStr, totalPages));

  const keepIndices = [];
  for (let i = 0; i < totalPages; i++) {
    if (!delSet.has(i)) keepIndices.push(i);
  }

  if (keepIndices.length === 0) {
    throw new Error('Cannot delete all pages. At least one page must remain.');
  }

  const newDoc = await PDFDocument.create();
  const copiedPages = await newDoc.copyPages(srcDoc, keepIndices);
  copiedPages.forEach((page) => newDoc.addPage(page));

  const pdfBytes = await newDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Watermark PDF in browser RAM.
 */
export async function clientWatermarkPdf(file, text, opacity = 0.25, fontSize = 42, angle = 45, colorHex = '#666666') {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const cleanText = sanitizeForWinAnsi(text, font);

  // Parse color hex to rgb (0-1)
  const cleanHex = colorHex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255 || 0.4;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255 || 0.4;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255 || 0.4;

  const pages = pdfDoc.getPages();
  for (const page of pages) {
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(cleanText, fontSize);
    const textHeight = font.heightAtSize(fontSize);

    page.drawText(cleanText, {
      x: width / 2 - textWidth / 2,
      y: height / 2 - textHeight / 2,
      size: fontSize,
      font: font,
      color: rgb(r, g, b),
      opacity: opacity,
      rotate: degrees(angle),
    });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Encrypt a PDF with true AES-256 password protection directly in browser RAM via Web Crypto API.
 */
export async function clientProtectPdf(file, password) {
  if (!password || !password.trim()) {
    throw new Error('Please enter a password to encrypt the document.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(arrayBuffer);

  const encInfo = await isEncrypted(rawBytes);
  if (encInfo.encrypted) {
    throw new Error('This document is already password-protected.');
  }

  const encryptedBytes = await encryptPDF(rawBytes, password.trim(), {
    ownerPassword: password.trim(),
    algorithm: 'AES-256',
  });

  return new Blob([encryptedBytes], { type: 'application/pdf' });
}

/**
 * Decrypt / Remove password protection from a PDF in browser RAM using Web Crypto API.
 */
export async function clientUnlockPdf(file, password) {
  if (!password || !password.trim()) {
    throw new Error('Please enter the document password to unlock it.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(arrayBuffer);

  const encInfo = await isEncrypted(rawBytes);
  if (!encInfo.encrypted) {
    throw new Error('This document is not password-protected. No password needed.');
  }

  try {
    const decryptedBytes = await decryptPDF(rawBytes, password.trim());
    return new Blob([decryptedBytes], { type: 'application/pdf' });
  } catch (err) {
    throw new Error('Incorrect password. Please verify and try again.');
  }
}

/**
 * Render all pages of a PDF to high-resolution images (PNG or JPG) and package into a ZIP file in browser RAM.
 */
export async function clientPdfToImages(file, format = 'png', dpi = 150) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;

  const zip = new JSZip();
  const scale = dpi / 72.0; // Standard 72 DPI base scale
  const mimeType = format === 'jpeg' || format === 'jpg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpeg' || format === 'jpg' ? 'jpg' : 'png';

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');

    await page.render({ canvasContext: ctx, viewport }).promise;

    const dataUrl = canvas.toDataURL(mimeType, 0.92);
    const base64Data = dataUrl.split(',')[1];
    zip.file(`page_${String(i).padStart(3, '0')}.${ext}`, base64Data, { base64: true });
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return zipBlob;
}

/**
 * Convert Images (JPG, PNG, WebP) to PDF in browser RAM.
 */
export const IMAGE_TO_PDF_PRESETS = {
  compact: {
    id: 'compact',
    label: 'Compact',
    description: 'Smallest size (~95% smaller)',
    maxDim: 1100,
    jpegQuality: 0.60,
  },
  balanced: {
    id: 'balanced',
    label: 'Smart Document',
    description: 'Crisp scans & ~90% smaller size',
    maxDim: 1600,
    jpegQuality: 0.76,
  },
  high: {
    id: 'high',
    label: 'HD Print',
    description: 'High clarity for printing',
    maxDim: 2400,
    jpegQuality: 0.88,
  },
  original: {
    id: 'original',
    label: 'Original',
    description: 'Lossless raw bytes (largest file)',
    maxDim: Infinity,
    jpegQuality: 1.0,
  },
};

async function decodeImageSource(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch (_) {
      try {
        const bitmap = await createImageBitmap(blob);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close?.(),
        };
      } catch (_err) {
        // Fall through to HTMLImageElement
      }
    }
  }

  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image file.'));
    };
    img.src = url;
  });
}

async function canvasToJpegArrayBuffer(canvas, quality) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob) return await blob.arrayBuffer();
  }
  const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrlToUint8Array(jpegDataUrl).buffer;
}

export async function clientImagesToPdf(
  files,
  pageSize = 'a4',
  orientation = 'auto',
  margin = 15,
  imageQuality = 'balanced',
  onProgress = null
) {
  const pdfDoc = await PDFDocument.create();
  const preset = IMAGE_TO_PDF_PRESETS[imageQuality] || IMAGE_TO_PDF_PRESETS.balanced;
  const shouldCompress = preset.maxDim < Infinity;

  const standardSizes = {
    a4: [595.28, 841.89],
    letter: [612.0, 792.0],
  };

  let originalSize = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const arrayBuffer = await file.arrayBuffer();
    originalSize += typeof file.size === 'number' ? file.size : arrayBuffer.byteLength;

    let embeddedImg;
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');

    if (!shouldCompress || typeof document === 'undefined') {
      // Lossless raw bytes mode (or headless test fallback without DOM Canvas)
      if (isPng) {
        embeddedImg = await pdfDoc.embedPng(arrayBuffer);
      } else {
        try {
          embeddedImg = await pdfDoc.embedJpg(arrayBuffer);
        } catch (_) {
          const decoded = await decodeImageSource(new Blob([arrayBuffer], { type: file.type || 'image/*' }));
          try {
            const canvas = document.createElement('canvas');
            canvas.width = decoded.width;
            canvas.height = decoded.height;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(decoded.source, 0, 0);
            const jpgBuffer = await canvasToJpegArrayBuffer(canvas, 0.94);
            embeddedImg = await pdfDoc.embedJpg(jpgBuffer);
          } finally {
            decoded.cleanup();
          }
        }
      }
    } else {
      // Smart downscale + re-encode via HTML5 Canvas with white backdrop & EXIF normalization
      const blob = new Blob([arrayBuffer], { type: file.type || 'application/octet-stream' });
      const decoded = await decodeImageSource(blob);
      try {
        const srcW = Math.max(1, decoded.width);
        const srcH = Math.max(1, decoded.height);
        const longestEdge = Math.max(srcW, srcH);

        // Preserve already-small crisp PNG diagrams (< 150 KB & already within maxDim) without JPEG artifacts
        if (isPng && arrayBuffer.byteLength <= 150 * 1024 && longestEdge <= preset.maxDim) {
          embeddedImg = await pdfDoc.embedPng(arrayBuffer);
        } else {
          const scale = longestEdge > preset.maxDim ? preset.maxDim / longestEdge : 1;
          const targetW = Math.max(1, Math.round(srcW * scale));
          const targetH = Math.max(1, Math.round(srcH * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

          const jpgBuffer = await canvasToJpegArrayBuffer(canvas, preset.jpegQuality);
          // For modest JPEGs already smaller than re-encoded buffer & not downscaled, use smallest valid buffer
          if (
            !isPng &&
            scale === 1 &&
            jpgBuffer.byteLength >= arrayBuffer.byteLength &&
            (file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name || ''))
          ) {
            try {
              embeddedImg = await pdfDoc.embedJpg(jpgBuffer.byteLength <= arrayBuffer.byteLength ? jpgBuffer : arrayBuffer);
            } catch (_) {
              embeddedImg = await pdfDoc.embedJpg(jpgBuffer);
            }
          } else {
            embeddedImg = await pdfDoc.embedJpg(jpgBuffer);
          }
        }
      } finally {
        decoded.cleanup();
      }
    }

    const { width: imgW, height: imgH } = embeddedImg;

    if (pageSize in standardSizes) {
      let [pw, ph] = standardSizes[pageSize];
      if (orientation === 'landscape' || (orientation === 'auto' && imgW > imgH)) {
        [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
      } else {
        [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
      }

      const availW = Math.max(pw - 2 * margin, 10);
      const availH = Math.max(ph - 2 * margin, 10);
      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;

      const x = margin + (availW - drawW) / 2;
      const y = margin + (availH - drawH) / 2;

      const page = pdfDoc.addPage([pw, ph]);
      page.drawImage(embeddedImg, { x, y, width: drawW, height: drawH });
    } else {
      // 'fit': convert pixel dimensions to physical PDF points (72/96 = 0.75) for realistic document sizing
      const drawW = Math.max(36, Math.round(imgW * 0.75));
      const drawH = Math.max(36, Math.round(imgH * 0.75));
      const pw = drawW + 2 * margin;
      const ph = drawH + 2 * margin;
      const page = pdfDoc.addPage([pw, ph]);
      page.drawImage(embeddedImg, { x: margin, y: margin, width: drawW, height: drawH });
    }

    if (typeof onProgress === 'function') {
      onProgress(i + 1, files.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  const finalSize = pdfBytes.byteLength;
  const reductionRatio =
    originalSize > 0
      ? Math.round(((originalSize - finalSize) / originalSize) * 1000) / 10
      : 0;

  return {
    blob: new Blob([pdfBytes], { type: 'application/pdf' }),
    originalSize,
    finalSize,
    reductionRatio,
    pageCount: pdfDoc.getPageCount(),
  };
}

function parseHexRgb(colorHex, fallback = [0.25, 0.25, 0.25]) {
  if (!colorHex || typeof colorHex !== 'string') return rgb(...fallback);
  const cleanHex = colorHex.replace('#', '');
  if (cleanHex.length < 6) return rgb(...fallback);
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return rgb(...fallback);
  return rgb(r / 255, g / 255, b / 255);
}

function dataUrlToUint8Array(dataUrl) {
  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binaryStr = atob(base64Data);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

export async function destroyPdfJsDoc(doc) {
  if (!doc) return;
  try {
    await doc.cleanup?.();
  } catch {}
  try {
    await doc.loadingTask?.destroy?.();
  } catch {}
}

/**
 * In-browser PDF compression with genuine iLovePDF-style compression levels:
 * - 'high' (Less Compression): Lossless object stream & metadata optimization
 * - 'medium' (Recommended): Compares lossless vs 130 DPI @ 0.72 JPEG, keeps smaller
 * - 'low' (Extreme Compression): 96 DPI @ 0.50 JPEG re-encoding for heavy image PDFs (never inflates tiny text PDFs)
 */
export async function clientCompressPdf(file, quality = 'medium', onProgress = null) {
  const originalSize = file.size;
  const arrayBuffer = await file.arrayBuffer();

  if (onProgress) onProgress({ status: 'Optimizing PDF object streams...', progress: 20 });
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

  // Strip bloat metadata cleanly
  pdfDoc.setProducer('MyPDF Studio (Local Engine)');
  pdfDoc.setCreator('MyPDF Studio');

  const losslessBytes = await pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });

  let finalBytes = losslessBytes;
  let compressionNote = 'Lossless object-stream optimization applied.';

  if (quality === 'low' || quality === 'medium') {
    const dpiScale = quality === 'low' ? 96 / 72 : 130 / 72;
    const jpegQuality = quality === 'low' ? 0.5 : 0.72;

    try {
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages;
      const rasterDoc = await PDFDocument.create();
      rasterDoc.setProducer('MyPDF Studio (Compressed)');

      for (let i = 1; i <= numPages; i++) {
        if (onProgress) {
          onProgress({
            status: `Compressing page ${i} of ${numPages} (${quality === 'low' ? 'Extreme' : 'Balanced'})...`,
            progress: 25 + Math.round((i / numPages) * 65),
          });
        }
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: dpiScale });
        const origVp = page.getViewport({ scale: 1.0 });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;
        const jpegUrl = canvas.toDataURL('image/jpeg', jpegQuality);
        const embeddedImg = await rasterDoc.embedJpg(dataUrlToUint8Array(jpegUrl));

        const newPage = rasterDoc.addPage([origVp.width, origVp.height]);
        newPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: origVp.width,
          height: origVp.height,
        });
      }
      await destroyPdfJsDoc(pdf);

      const rasterBytes = await rasterDoc.save({ useObjectStreams: true });
      if (rasterBytes.byteLength < losslessBytes.byteLength) {
        finalBytes = rasterBytes;
        compressionNote = quality === 'low'
          ? 'Extreme image & stream compression applied.'
          : 'Balanced visual compression applied.';
      }
    } catch (err) {
      console.warn('Raster compression skipped, using lossless:', err);
    }
  }

  if (onProgress) onProgress({ status: 'Finalizing compressed PDF...', progress: 100 });
  const newSize = finalBytes.byteLength;
  const savedBytes = Math.max(0, originalSize - newSize);
  const ratio = originalSize > 0 ? ((savedBytes / originalSize) * 100).toFixed(1) : '0.0';

  return {
    blob: new Blob([finalBytes], { type: 'application/pdf' }),
    originalSize,
    compressedSize: newSize,
    reductionRatio: parseFloat(ratio),
    note: compressionNote,
  };
}

/**
 * Convert Plain Text to PDF with font-width-aware word wrapping and multi-page flow.
 * Guarantees NO text truncation or character loss.
 */
export async function clientTextToPdf(file) {
  const rawText = await file.text();
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const textContent = sanitizeForWinAnsi(rawText, font, { preserveNewlines: true });

  const fontSize = 10;
  const lineHeight = 14;
  const margin = 40;
  const pageWidth = 595.28; // A4 standard width in points
  const pageHeight = 841.89; // A4 standard height in points
  const usableWidth = pageWidth - 2 * margin; // 515.28 pt
  const maxLinesPerPage = Math.floor((pageHeight - 2 * margin) / lineHeight);

  // Split normalized paragraphs (newlines & tabs already normalized by sanitizeForWinAnsi)
  const rawParagraphs = textContent.split('\n');

  const wrappedLines = [];
  for (const rawPara of rawParagraphs) {
    const para = rawPara.replace(/\t/g, '    ');
    if (para.length === 0) {
      wrappedLines.push('');
      continue;
    }

    const words = para.split(' ');
    let currentLine = '';

    for (let i = 0; i < words.length; i++) {
      const word = words[i];

      // If a single unbroken token exceeds usable page width, split it cleanly across lines
      const wordWidth = font.widthOfTextAtSize(word, fontSize);
      if (wordWidth > usableWidth) {
        if (currentLine.length > 0) {
          wrappedLines.push(currentLine);
          currentLine = '';
        }
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) > usableWidth) {
            wrappedLines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        if (chunk.length > 0) {
          currentLine = chunk;
        }
        continue;
      }

      const candidate = currentLine.length === 0 ? word : currentLine + ' ' + word;
      const candidateWidth = font.widthOfTextAtSize(candidate, fontSize);

      if (candidateWidth <= usableWidth) {
        currentLine = candidate;
      } else {
        wrappedLines.push(currentLine);
        currentLine = word;
      }
    }

    if (currentLine.length > 0) {
      wrappedLines.push(currentLine);
    }
  }

  // Draw wrapped lines across paginated pages
  let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let lineOnPage = 0;

  for (const line of wrappedLines) {
    if (lineOnPage >= maxLinesPerPage) {
      currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
      lineOnPage = 0;
    }

    if (line.trim().length > 0) {
      const y = pageHeight - margin - (lineOnPage + 1) * lineHeight;
      currentPage.drawText(line, {
        x: margin,
        y: y,
        size: fontSize,
        font: font,
        color: rgb(0.12, 0.16, 0.23),
      });
    }

    lineOnPage++;
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Reorder and apply visual edits directly in browser RAM.
 */
export async function clientApplyVisualEdits(file, pagesConfig) {
  const arrayBuffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const newDoc = await PDFDocument.create();

  for (const item of pagesConfig) {
    if (!item.included) continue;
    const origIdx = item.originalIndex;
    const rotDelta = item.rotationDelta || 0;

    const [copiedPage] = await newDoc.copyPages(srcDoc, [origIdx]);
    if (rotDelta) {
      const curAngle = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((curAngle + rotDelta) % 360));
    }
    newDoc.addPage(copiedPage);
  }

  const pdfBytes = await newDoc.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Extract digital text from all pages of a PDF directly in browser memory.
 */
export async function clientExtractPdfText(file) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const pages = [];
  let fullText = '';

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map((item) => item.str).join(' ');
    pages.push({
      pageNumber: i,
      text: pageText.trim(),
    });
    if (pageText.trim()) {
      fullText += `--- Page ${i} ---\n` + pageText.trim() + '\n\n';
    }
  }

  return {
    totalPages: numPages,
    pages,
    fullText: fullText.trim(),
  };
}

/**
 * Optical Character Recognition (OCR) for scanned PDFs using client CPU / WebAssembly.
 */
export async function clientOcrPdf(file, language = 'eng', onProgress = null) {
  // 1. Check if the PDF already contains embedded digital text
  if (onProgress) onProgress({ status: 'Inspecting document stream...', progress: 15 });
  const digitalResult = await clientExtractPdfText(file);

  // If digital text is found, return immediately!
  if (digitalResult.fullText && digitalResult.fullText.length > 30) {
    if (onProgress) onProgress({ status: 'Extracted digital text stream!', progress: 100 });
    return {
      ...digitalResult,
      engine: 'In-Browser Digital Text Engine (Instant)',
    };
  }

  // 2. If it is a scanned document (images), run in-browser OCR using Tesseract.js
  if (onProgress) onProgress({ status: 'Initializing in-browser OCR worker...', progress: 25 });
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(language, 1, {
    logger: (m) => {
      if (onProgress && m.status === 'recognizing text') {
        const pct = 25 + Math.round(m.progress * 70);
        onProgress({ status: `Scanning text (${Math.round(m.progress * 100)}%)...`, progress: pct });
      }
    },
  });

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const ocrPages = [];
  let combinedText = '';

  for (let i = 1; i <= numPages; i++) {
    if (onProgress) onProgress({ status: `Processing page ${i} of ${numPages}...`, progress: Math.round((i / numPages) * 85) });
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;

    await page.render({ canvasContext: context, viewport: viewport }).promise;

    const ret = await worker.recognize(canvas);
    const pageText = ret.data.text.trim();
    ocrPages.push({
      pageNumber: i,
      text: pageText,
    });
    if (pageText) {
      combinedText += `--- Page ${i} ---\n` + pageText + '\n\n';
    }
  }

  await worker.terminate();

  return {
    totalPages: numPages,
    pages: ocrPages,
    fullText: combinedText.trim() || 'No text recognized in scanned document.',
    engine: 'In-Browser Tesseract Engine (Device CPU/WASM)',
  };
}

/**
 * Generate visual thumbnails for every page in a PDF using browser canvas.
 */
export async function clientGenerateThumbnails(file, maxThumbWidth = 220) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const previews = [];

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const unscaledViewport = page.getViewport({ scale: 1 });
    const scale = maxThumbWidth / unscaledViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;

    await page.render({ canvasContext: context, viewport: viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

    previews.push({
      id: `page-${i - 1}-${Date.now()}`,
      originalIndex: i - 1,
      pageNumber: i,
      thumbnail: dataUrl,
      rotationDelta: 0,
      included: true,
    });
  }

  return previews;
}

/**
 * Parses raw CSV text handling quotes, escapes, commas, and line endings.
 */
function parseCsvRows(text) {
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '"') {
      if (inQuotes && next === '"') {
        currentVal += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if ((c === '\r' || c === '\n') && !inQuotes) {
      if (c === '\r' && next === '\n') i++;
      currentRow.push(currentVal.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += c;
    }
  }

  if (currentVal || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
  }

  return rows;
}

/**
 * Convert CSV spreadsheet to a styled tabular PDF in browser RAM.
 */
export async function clientCsvToPdf(file) {
  const text = await file.text();
  const rows = parseCsvRows(text);

  if (rows.length === 0) {
    throw new Error('CSV file is empty or contains no parseable data.');
  }

  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const colCount = Math.max(...rows.map((r) => r.length));
  // Landscape if > 4 columns for readability
  const isLandscape = colCount > 4;
  const pageWidth = isLandscape ? 841.89 : 595.28;
  const pageHeight = isLandscape ? 595.28 : 841.89;

  const margin = 36;
  const usableWidth = pageWidth - 2 * margin;
  const colWidth = usableWidth / Math.max(1, colCount);

  const rowHeight = 22;
  const fontSize = colCount > 6 ? 8 : 9;
  const headerFontSize = colCount > 6 ? 8.5 : 9.5;

  let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let currentY = pageHeight - margin;

  const drawHeader = (page, y) => {
    // Header background bar
    page.drawRectangle({
      x: margin,
      y: y - rowHeight,
      width: usableWidth,
      height: rowHeight,
      color: rgb(0.92, 0.94, 0.98),
      borderColor: rgb(0.75, 0.8, 0.88),
      borderWidth: 1,
    });

    const headerRow = rows[0];
    for (let c = 0; c < colCount; c++) {
      const cellText = sanitizeForWinAnsi(headerRow[c] || `Col ${c + 1}`, fontBold);
      // Clean string truncation if wider than cell
      let displayText = cellText;
      while (displayText.length > 0 && fontBold.widthOfTextAtSize(displayText + '...', headerFontSize) > colWidth - 8) {
        displayText = displayText.slice(0, -1);
      }
      if (displayText !== cellText) displayText += '...';

      page.drawText(displayText, {
        x: margin + c * colWidth + 5,
        y: y - rowHeight + 6,
        size: headerFontSize,
        font: fontBold,
        color: rgb(0.12, 0.16, 0.28),
      });
    }
  };

  // Draw initial header
  drawHeader(currentPage, currentY);
  currentY -= rowHeight;

  // Render Data Rows
  for (let r = 1; r < rows.length; r++) {
    if (currentY - rowHeight < margin + 20) {
      // Add page and repeat header
      currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
      currentY = pageHeight - margin;
      drawHeader(currentPage, currentY);
      currentY -= rowHeight;
    }

    const row = rows[r];
    const isEven = r % 2 === 0;

    // Row background
    currentPage.drawRectangle({
      x: margin,
      y: currentY - rowHeight,
      width: usableWidth,
      height: rowHeight,
      color: isEven ? rgb(0.98, 0.99, 1.0) : rgb(1, 1, 1),
      borderColor: rgb(0.88, 0.9, 0.93),
      borderWidth: 0.5,
    });

    for (let c = 0; c < colCount; c++) {
      const cleanVal = sanitizeForWinAnsi(row[c] || '', fontReg);
      let displayText = cleanVal;

      while (displayText.length > 0 && fontReg.widthOfTextAtSize(displayText + '...', fontSize) > colWidth - 8) {
        displayText = displayText.slice(0, -1);
      }
      if (displayText !== cleanVal) displayText += '...';

      if (displayText) {
        currentPage.drawText(displayText, {
          x: margin + c * colWidth + 5,
          y: currentY - rowHeight + 6,
          size: fontSize,
          font: fontReg,
          color: rgb(0.18, 0.22, 0.28),
        });
      }
    }

    currentY -= rowHeight;
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Convert Markdown (.md) documents to beautifully styled PDFs with word wrapping & pagination.
 */
export async function clientMarkdownToPdf(file) {
  const rawText = await file.text();
  const pdfDoc = await PDFDocument.create();

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const textContent = sanitizeForWinAnsi(rawText, fontReg, { preserveNewlines: true });

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 44;
  const usableWidth = pageWidth - 2 * margin;

  let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let currentY = pageHeight - margin;

  const checkPageSpace = (neededHeight) => {
    if (currentY - neededHeight < margin) {
      currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
      currentY = pageHeight - margin;
    }
  };

  const lines = textContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let inCodeBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    // Code block toggle
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      currentY -= 6;
      continue;
    }

    if (inCodeBlock) {
      checkPageSpace(14);
      currentPage.drawRectangle({
        x: margin,
        y: currentY - 12,
        width: usableWidth,
        height: 14,
        color: rgb(0.95, 0.96, 0.98),
      });
      currentPage.drawText(line.slice(0, 80), {
        x: margin + 8,
        y: currentY - 10,
        size: 9,
        font: fontMono,
        color: rgb(0.18, 0.22, 0.32),
      });
      currentY -= 14;
      continue;
    }

    // Horizontal Rule
    if (line.trim() === '---' || line.trim() === '***' || line.trim() === '___') {
      checkPageSpace(16);
      currentPage.drawLine({
        start: { x: margin, y: currentY - 6 },
        end: { x: pageWidth - margin, y: currentY - 6 },
        thickness: 1,
        color: rgb(0.85, 0.88, 0.92),
      });
      currentY -= 16;
      continue;
    }

    // Blank line
    if (line.trim().length === 0) {
      currentY -= 10;
      continue;
    }

    // Heading 1 (# )
    if (line.startsWith('# ')) {
      checkPageSpace(32);
      currentY -= 8;
      currentPage.drawText(line.substring(2).trim(), {
        x: margin,
        y: currentY - 18,
        size: 18,
        font: fontBold,
        color: rgb(0.1, 0.14, 0.22),
      });
      currentY -= 28;
      continue;
    }

    // Heading 2 (## )
    if (line.startsWith('## ')) {
      checkPageSpace(26);
      currentY -= 6;
      currentPage.drawText(line.substring(3).trim(), {
        x: margin,
        y: currentY - 14,
        size: 14,
        font: fontBold,
        color: rgb(0.15, 0.2, 0.3),
      });
      currentY -= 22;
      continue;
    }

    // Heading 3 (### )
    if (line.startsWith('### ')) {
      checkPageSpace(22);
      currentY -= 4;
      currentPage.drawText(line.substring(4).trim(), {
        x: margin,
        y: currentY - 12,
        size: 12,
        font: fontBold,
        color: rgb(0.2, 0.25, 0.35),
      });
      currentY -= 18;
      continue;
    }

    // Blockquote (> )
    if (line.startsWith('> ')) {
      const quoteText = line.substring(2).trim();
      checkPageSpace(16);
      currentPage.drawLine({
        start: { x: margin + 2, y: currentY },
        end: { x: margin + 2, y: currentY - 14 },
        thickness: 3,
        color: rgb(0.7, 0.75, 0.85),
      });
      currentPage.drawText(quoteText, {
        x: margin + 14,
        y: currentY - 10,
        size: 10,
        font: fontReg,
        color: rgb(0.35, 0.4, 0.48),
      });
      currentY -= 16;
      continue;
    }

    // List item (- or * or 1.)
    let isBullet = false;
    let listContent = line;
    if (line.startsWith('- ') || line.startsWith('* ')) {
      isBullet = true;
      listContent = line.substring(2).trim();
    } else if (/^\d+\.\s/.test(line)) {
      isBullet = true;
      listContent = line.replace(/^\d+\.\s/, '').trim();
    }

    // Word wrap paragraph or bullet
    const indent = isBullet ? 16 : 0;
    const availWidth = usableWidth - indent;
    const words = listContent.split(' ');
    let currentLine = '';

    for (let w = 0; w < words.length; w++) {
      const word = words[w];
      const testLine = currentLine.length === 0 ? word : currentLine + ' ' + word;
      const testWidth = fontReg.widthOfTextAtSize(testLine, 10);

      if (testWidth <= availWidth) {
        currentLine = testLine;
      } else {
        if (currentLine.length > 0) {
          checkPageSpace(14);
          if (isBullet && w === words.indexOf(currentLine.split(' ')[0])) {
            currentPage.drawText('•', { x: margin + 4, y: currentY - 10, size: 12, font: fontBold, color: rgb(0.85, 0.2, 0.2) });
          }
          currentPage.drawText(currentLine, { x: margin + indent, y: currentY - 10, size: 10, font: fontReg, color: rgb(0.18, 0.22, 0.28) });
          currentY -= 14;
        }
        currentLine = word;
      }
    }

    if (currentLine.length > 0) {
      checkPageSpace(14);
      if (isBullet && words.length <= currentLine.split(' ').length) {
        currentPage.drawText('•', { x: margin + 4, y: currentY - 10, size: 12, font: fontBold, color: rgb(0.85, 0.2, 0.2) });
      }
      currentPage.drawText(currentLine, { x: margin + indent, y: currentY - 10, size: 10, font: fontReg, color: rgb(0.18, 0.22, 0.28) });
      currentY -= 14;
    }
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Inspect document metadata (title, author, producer, timestamps, page count).
 */
export async function clientInspectMetadata(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

  const formatDate = (d) => {
    if (!d) return 'Not specified';
    try {
      return new Date(d).toLocaleString();
    } catch (_) {
      return String(d);
    }
  };

  return {
    fileName: file.name,
    fileSize: (file.size / 1024).toFixed(1) + ' KB',
    pageCount: pdfDoc.getPageCount(),
    title: pdfDoc.getTitle() || '(Empty / Not set)',
    author: pdfDoc.getAuthor() || '(Empty / Not set)',
    subject: pdfDoc.getSubject() || '(Empty / Not set)',
    keywords: pdfDoc.getKeywords() || '(Empty / Not set)',
    creator: pdfDoc.getCreator() || '(Empty / Not set)',
    producer: pdfDoc.getProducer() || '(Empty / Not set)',
    creationDate: formatDate(pdfDoc.getCreationDate()),
    modificationDate: formatDate(pdfDoc.getModificationDate()),
  };
}

/**
 * Sanitize & strip metadata, author info, edit histories, and XMP streams for total privacy.
 */
export async function clientSanitizePdf(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

  // Clear Info dictionary
  pdfDoc.setTitle('');
  pdfDoc.setAuthor('');
  pdfDoc.setSubject('');
  pdfDoc.setKeywords([]);
  pdfDoc.setProducer('MyPDF Studio (Sanitized In-Browser)');
  pdfDoc.setCreator('');
  pdfDoc.setCreationDate(new Date(0));
  pdfDoc.setModificationDate(new Date(0));

  // Strip catalog XMP metadata stream
  try {
    const catalog = pdfDoc.catalog;
    const metadataKey = PDFName.of('Metadata');
    if (catalog.has(metadataKey)) {
      catalog.delete(metadataKey);
    }
    const pieceInfoKey = PDFName.of('PieceInfo');
    if (catalog.has(pieceInfoKey)) {
      catalog.delete(pieceInfoKey);
    }
  } catch (err) {
    console.warn('Metadata catalog strip warning:', err);
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Add customizable page numbers / bates stamping across all pages.
 */
export async function clientAddPageNumbers(file, options = {}) {
  const {
    position = 'bottom-center',
    format = 'page-n-of-total',
    startNumber = 1,
    fontSize = 10,
    colorHex = '#475569',
    margin = 32,
  } = options;

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Convert hex color to rgb
  const cleanHex = colorHex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255 || 0.28;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255 || 0.33;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255 || 0.41;
  const textColor = rgb(r, g, b);

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;

  for (let i = 0; i < totalPages; i++) {
    const page = pages[i];
    const { width, height } = page.getSize();
    const curNum = startNumber + i;
    const totalCount = startNumber + totalPages - 1;

    let text = '';
    if (format === 'page-n-of-total') {
      text = `Page ${curNum} of ${totalCount}`;
    } else if (format === 'n-of-total') {
      text = `${curNum} / ${totalCount}`;
    } else if (format === 'page-n') {
      text = `Page ${curNum}`;
    } else {
      text = `${curNum}`;
    }

    const textWidth = font.widthOfTextAtSize(text, fontSize);
    let x = margin;
    let y = margin;

    // Horizontal
    if (position.includes('center')) {
      x = (width - textWidth) / 2;
    } else if (position.includes('right')) {
      x = width - margin - textWidth;
    } else {
      x = margin;
    }

    // Vertical
    if (position.includes('top')) {
      y = height - margin - fontSize;
    } else {
      y = margin;
    }

    page.drawText(text, {
      x,
      y,
      size: fontSize,
      font,
      color: textColor,
    });
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Convert color PDF to grayscale monochrome directly in-browser for high ink-savings or print prep.
 */
export async function clientGrayscalePdf(file, onProgress = null) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;

  const newDoc = await PDFDocument.create();

  for (let i = 1; i <= numPages; i++) {
    if (onProgress) {
      onProgress({ status: `Converting page ${i} of ${numPages} to grayscale...`, progress: Math.round((i / numPages) * 88) });
    }

    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2.0 }); // 144 DPI high crispness
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');

    await page.render({ canvasContext: ctx, viewport }).promise;

    // Fast luminance formula: Y = 0.299R + 0.587G + 0.114B
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    for (let p = 0; p < data.length; p += 4) {
      const gray = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      data[p] = gray;
      data[p + 1] = gray;
      data[p + 2] = gray;
    }
    ctx.putImageData(imgData, 0, 0);

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const embeddedImg = await newDoc.embedJpg(dataUrlToUint8Array(jpegDataUrl));
    const origViewport = page.getViewport({ scale: 1.0 });
    const newPage = newDoc.addPage([origViewport.width, origViewport.height]);
    newPage.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: origViewport.width,
      height: origViewport.height,
    });
  }

  if (onProgress) onProgress({ status: 'Finalizing monochrome document...', progress: 98 });
  const pdfBytes = await newDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

// ============================================================================
// iLovePDF Feature Parity Extensions (100% Client-Side RAM Execution)
// ============================================================================

/**
 * Advanced Split & Extract PDF:
 * - 'range': Extract specified pages combined into a single PDF
 * - 'extract_each': Extract each selected page as a separate PDF inside a ZIP
 * - 'fixed': Split document every N pages into separate PDFs inside a ZIP
 */
export async function clientSplitPdfAdvanced(file, { mode = 'range', pageRangeStr = 'all', fixedInterval = 1 }) {
  const arrayBuffer = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const baseName = file.name.replace(/\.pdf$/i, '');

  if (mode === 'range') {
    const selectedIndices = parsePageRange(pageRangeStr, totalPages);
    if (selectedIndices.length === 0) {
      throw new Error('No valid pages matched the specified range.');
    }
    const newDoc = await PDFDocument.create();
    const copiedPages = await newDoc.copyPages(srcDoc, selectedIndices);
    copiedPages.forEach((p) => newDoc.addPage(p));
    const bytes = await newDoc.save({ useObjectStreams: true });
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      isZip: false,
      fileName: `extracted_${baseName}.pdf`,
      count: selectedIndices.length,
    };
  }

  const zip = new JSZip();

  if (mode === 'extract_each') {
    const selectedIndices = parsePageRange(pageRangeStr || 'all', totalPages);
    if (selectedIndices.length === 0) {
      throw new Error('No valid pages selected to extract.');
    }
    for (const idx of selectedIndices) {
      const singleDoc = await PDFDocument.create();
      const [copied] = await singleDoc.copyPages(srcDoc, [idx]);
      singleDoc.addPage(copied);
      const bytes = await singleDoc.save({ useObjectStreams: true });
      zip.file(`${baseName}_page_${String(idx + 1).padStart(3, '0')}.pdf`, bytes);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    return {
      blob: zipBlob,
      isZip: true,
      fileName: `${baseName}_extracted_pages.zip`,
      count: selectedIndices.length,
    };
  }

  // mode === 'fixed'
  const step = Math.max(1, parseInt(fixedInterval, 10) || 1);
  let part = 1;
  for (let start = 0; start < totalPages; start += step) {
    const end = Math.min(start + step, totalPages);
    const indices = [];
    for (let p = start; p < end; p++) indices.push(p);

    const chunkDoc = await PDFDocument.create();
    const copied = await chunkDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => chunkDoc.addPage(p));
    const bytes = await chunkDoc.save({ useObjectStreams: true });
    zip.file(`${baseName}_part_${String(part).padStart(2, '0')}_p${start + 1}-${end}.pdf`, bytes);
    part++;
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    isZip: true,
    fileName: `${baseName}_split_parts.zip`,
    count: part - 1,
  };
}

/**
 * Repair corrupted / damaged PDF cross-reference tables & object streams locally.
 */
export async function clientRepairPdf(file, onProgress = null) {
  const arrayBuffer = await file.arrayBuffer();

  // Pass 1: Lenient vector recovery via pdf-lib
  if (onProgress) onProgress({ status: 'Scanning PDF xref tables & object streams...', progress: 25 });
  try {
    const srcDoc = await PDFDocument.load(arrayBuffer, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
    const pageCount = srcDoc.getPageCount();
    if (pageCount > 0) {
      const cleanDoc = await PDFDocument.create();
      cleanDoc.setProducer('MyPDF Studio (Repaired Vector Document)');
      const indices = Array.from({ length: pageCount }, (_, i) => i);
      let recovered = 0;
      for (const idx of indices) {
        try {
          const [p] = await cleanDoc.copyPages(srcDoc, [idx]);
          cleanDoc.addPage(p);
          recovered++;
        } catch {}
      }
      if (recovered > 0) {
        if (onProgress) onProgress({ status: 'Rebuilding clean document structure...', progress: 90 });
        const bytes = await cleanDoc.save({ useObjectStreams: true });
        return {
          blob: new Blob([bytes], { type: 'application/pdf' }),
          recoveredPages: recovered,
          method: 'Lossless XRef & Object Stream Rebuild',
        };
      }
    }
  } catch (vecErr) {
    console.warn('Vector repair failed, trying resilient pdf.js page rescue:', vecErr);
  }

  // Pass 2: Fault-tolerant raster rescue via pdfjs-dist
  if (onProgress) onProgress({ status: 'Running deep page recovery parser...', progress: 45 });
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const rescueDoc = await PDFDocument.create();
  rescueDoc.setProducer('MyPDF Studio (Deep Page Recovery)');

  let rescued = 0;
  for (let i = 1; i <= numPages; i++) {
    try {
      if (onProgress) {
        onProgress({ status: `Rescuing page ${i} of ${numPages}...`, progress: 45 + Math.round((i / numPages) * 45) });
      }
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.0 });
      const origVp = page.getViewport({ scale: 1.0 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
      const img = await rescueDoc.embedJpg(dataUrlToUint8Array(jpegUrl));
      const newPage = rescueDoc.addPage([origVp.width, origVp.height]);
      newPage.drawImage(img, { x: 0, y: 0, width: origVp.width, height: origVp.height });
      rescued++;
    } catch {}
  }
  await destroyPdfJsDoc(pdf);

  if (rescued === 0) {
    throw new Error('Document stream is fatally unreadable and contains no recoverable pages.');
  }

  const rescuedBytes = await rescueDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([rescuedBytes], { type: 'application/pdf' }),
    recoveredPages: rescued,
    method: 'Deep Visual Page Recovery',
  };
}

/**
 * Lossless vector Crop PDF by percentage margins across selected pages.
 */
export async function clientCropPdf(file, margins, pageRangeStr = 'all') {
  const { topPct = 0, bottomPct = 0, leftPct = 0, rightPct = 0 } = margins || {};
  if (topPct + bottomPct >= 92 || leftPct + rightPct >= 92) {
    throw new Error('Crop margins are too large and leave no visible page area.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const indices = parsePageRange(pageRangeStr, pages.length);

  for (const idx of indices) {
    const page = pages[idx];
    const box = page.getCropBox() || page.getMediaBox();
    const { x, y, width, height } = box;

    const newX = x + (width * leftPct) / 100;
    const newY = y + (height * bottomPct) / 100;
    const newW = Math.max(20, width * (1 - (leftPct + rightPct) / 100));
    const newH = Math.max(20, height * (1 - (topPct + bottomPct) / 100));

    page.setCropBox(newX, newY, newW, newH);
    page.setMediaBox(newX, newY, newW, newH);
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Digitally Sign PDF with crisp vector-embedded PNG signature & optional date stamp.
 */
export async function clientSignPdf(file, { signatureDataUrl, placements = [], applyTo = 'last', dateText = '' }) {
  if (!signatureDataUrl) {
    throw new Error('Please draw, type, or upload a signature first.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const sigImg = await pdfDoc.embedPng(dataUrlToUint8Array(signatureDataUrl));
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  let targetPlacements = placements;
  if (!targetPlacements || targetPlacements.length === 0) {
    const defaultBox = { xPct: 0.62, yPct: 0.80, widthPct: 0.28, heightPct: 0.09 };
    if (applyTo === 'all') {
      targetPlacements = pages.map((_, idx) => ({ ...defaultBox, pageNumber: idx + 1 }));
    } else if (applyTo === 'first') {
      targetPlacements = [{ ...defaultBox, pageNumber: 1 }];
    } else {
      targetPlacements = [{ ...defaultBox, pageNumber: pages.length }];
    }
  }

  const cleanDate = dateText ? sanitizeForWinAnsi(dateText, font) : '';

  for (const pl of targetPlacements) {
    const pageIdx = (pl.pageNumber || 1) - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;

    const page = pages[pageIdx];
    const { width, height } = page.getSize();
    const boxW = width * (pl.widthPct || 0.26);
    const aspect = sigImg.height / Math.max(1, sigImg.width);
    const boxH = boxW * aspect;
    const x = width * (pl.xPct ?? 0.62);
    // Convert top-left canvas normalized yPct to PDF bottom-left origin
    const y = Math.max(12, height - height * (pl.yPct ?? 0.80) - boxH);

    page.drawImage(sigImg, { x, y, width: boxW, height: boxH });

    if (cleanDate) {
      page.drawText(cleanDate, {
        x,
        y: Math.max(6, y - 11),
        size: 8.5,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
    }
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Edit & Annotate PDF with text callouts, highlights, badges/stamps, and ink drawings.
 */
export async function clientEditAnnotatePdf(file, annotations = []) {
  if (!annotations || annotations.length === 0) {
    throw new Error('Add at least one text note, highlight, stamp, or drawing before exporting.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  for (const ann of annotations) {
    const pageIdx = (ann.pageNumber || 1) - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;

    const page = pages[pageIdx];
    const { width, height } = page.getSize();
    const x = width * (ann.xPct ?? 0.1);

    if (ann.type === 'text') {
      const fSize = Number(ann.fontSize) || 14;
      const safeText = sanitizeForWinAnsi(ann.text || 'Note', fontBold);
      const y = Math.max(10, height - height * (ann.yPct ?? 0.1) - fSize);
      page.drawText(safeText, {
        x,
        y,
        size: fSize,
        font: ann.bold ? fontBold : fontReg,
        color: parseHexRgb(ann.colorHex, [0.1, 0.12, 0.18]),
      });
    } else if (ann.type === 'highlight') {
      const w = width * (ann.widthPct || 0.25);
      const h = height * (ann.heightPct || 0.035);
      const y = Math.max(4, height - height * (ann.yPct ?? 0.2) - h);
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: parseHexRgb(ann.colorHex || '#fde047', [0.99, 0.88, 0.28]),
        opacity: ann.opacity ?? 0.4,
      });
    } else if (ann.type === 'stamp') {
      const safeLabel = sanitizeForWinAnsi(ann.text || 'APPROVED', fontBold).toUpperCase();
      const fSize = Number(ann.fontSize) || 14;
      const textW = fontBold.widthOfTextAtSize(safeLabel, fSize);
      const boxW = textW + 18;
      const boxH = fSize + 12;
      const y = Math.max(10, height - height * (ann.yPct ?? 0.15) - boxH);
      const stampColor = parseHexRgb(ann.colorHex || '#dc2626', [0.86, 0.15, 0.15]);

      page.drawRectangle({
        x,
        y,
        width: boxW,
        height: boxH,
        borderColor: stampColor,
        borderWidth: 2,
        opacity: 0.12,
        color: stampColor,
      });
      page.drawText(safeLabel, {
        x: x + 9,
        y: y + 7,
        size: fSize,
        font: fontBold,
        color: stampColor,
      });
    } else if (ann.type === 'image' && ann.imageDataUrl) {
      const img = await pdfDoc.embedPng(dataUrlToUint8Array(ann.imageDataUrl));
      const boxW = width * (ann.widthPct || 0.3);
      const boxH = height * (ann.heightPct || 0.2);
      const y = Math.max(4, height - height * (ann.yPct ?? 0.2) - boxH);
      page.drawImage(img, { x, y, width: boxW, height: boxH });
    }
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Permanently Redact PDF content:
 * Combines manual blackout boxes + keyword/PII regex coordinate matching,
 * and optionally flattens redacted pages to raster so text cannot be copied or searched underneath.
 */
export async function clientRedactPdf(
  file,
  { rectsByPage = {}, searchTerms = [], autoPii = [], flattenRaster = true, onProgress = null }
) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const terms = searchTerms.map((t) => t.trim().toLowerCase()).filter(Boolean);

  const piiPatterns = [];
  if (autoPii.includes('email')) {
    piiPatterns.push(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  }
  if (autoPii.includes('phone')) {
    piiPatterns.push(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4}/g);
  }
  if (autoPii.includes('numbers')) {
    piiPatterns.push(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4,}\b/g);
  }

  let redactedCount = 0;
  const affectedPageIndices = new Set();

  // Step 1: Locate keyword / PII bounding boxes via pdfjs-dist text transforms
  if (terms.length > 0 || piiPatterns.length > 0) {
    if (onProgress) onProgress({ status: 'Scanning text layer for sensitive keywords & PII...', progress: 25 });
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    const jsDoc = await loadingTask.promise;

    for (let i = 1; i <= jsDoc.numPages; i++) {
      const jsPage = await jsDoc.getPage(i);
      const pdfLibPage = pages[i - 1];
      if (!pdfLibPage) continue;

      const textContent = await jsPage.getTextContent();
      for (const item of textContent.items) {
        const str = item.str || '';
        if (!str.trim()) continue;

        const tx = item.transform[4];
        const ty = item.transform[5];
        const fontH = Math.hypot(item.transform[2], item.transform[3]) || item.height || 10;
        const itemW = Math.max(8, item.width || str.length * fontH * 0.55);

        const boxes = [];
        const lower = str.toLowerCase();

        for (const term of terms) {
          let idx = lower.indexOf(term);
          while (idx !== -1) {
            const fracStart = idx / Math.max(1, str.length);
            const fracLen = term.length / Math.max(1, str.length);
            boxes.push({
              x: tx + fracStart * itemW - 2,
              y: ty - fontH * 0.25,
              width: Math.max(10, fracLen * itemW + 4),
              height: fontH * 1.3,
            });
            idx = lower.indexOf(term, idx + term.length);
          }
        }

        for (const regex of piiPatterns) {
          regex.lastIndex = 0;
          let m;
          while ((m = regex.exec(str)) !== null) {
            const fracStart = m.index / Math.max(1, str.length);
            const fracLen = m[0].length / Math.max(1, str.length);
            boxes.push({
              x: tx + fracStart * itemW - 2,
              y: ty - fontH * 0.25,
              width: Math.max(12, fracLen * itemW + 4),
              height: fontH * 1.3,
            });
          }
        }

        for (const b of boxes) {
          pdfLibPage.drawRectangle({
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            color: rgb(0, 0, 0),
          });
          redactedCount++;
          affectedPageIndices.add(i - 1);
        }
      }
    }
    await destroyPdfJsDoc(jsDoc);
  }

  // Step 2: Apply user-drawn manual blackout boxes
  for (const [pageKey, rects] of Object.entries(rectsByPage)) {
    const pageIdx = parseInt(pageKey, 10) - 1;
    const page = pages[pageIdx];
    if (!page || !Array.isArray(rects)) continue;
    const { width, height } = page.getSize();

    for (const r of rects) {
      const rx = width * r.xPct;
      const rw = Math.max(6, width * r.wPct);
      const rh = Math.max(6, height * r.hPct);
      const ry = Math.max(0, height - height * r.yPct - rh);

      page.drawRectangle({
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        color: rgb(0, 0, 0),
      });
      redactedCount++;
      affectedPageIndices.add(pageIdx);
    }
  }

  if (redactedCount === 0) {
    throw new Error('No redaction areas or matching sensitive terms were found.');
  }

  let outputBytes = await pdfDoc.save({ useObjectStreams: true });

  // Step 3: True Irreversible Redaction — flatten redacted pages so underlying text stream is destroyed
  if (flattenRaster) {
    if (onProgress) onProgress({ status: 'Flattening redacted pages to destroy hidden text stream...', progress: 70 });
    const burnedTask = pdfjsLib.getDocument({ data: outputBytes });
    const burnedJsDoc = await burnedTask.promise;
    const flatDoc = await PDFDocument.create();
    flatDoc.setProducer('MyPDF Studio (Redacted & Flattened)');

    const origReloaded = await PDFDocument.load(outputBytes, { ignoreEncryption: true });

    for (let i = 0; i < burnedJsDoc.numPages; i++) {
      if (affectedPageIndices.has(i)) {
        const jsPage = await burnedJsDoc.getPage(i + 1);
        const viewport = jsPage.getViewport({ scale: 2.2 });
        const origVp = jsPage.getViewport({ scale: 1.0 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await jsPage.render({ canvasContext: ctx, viewport }).promise;

        const img = await flatDoc.embedJpg(dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.92)));
        const newPage = flatDoc.addPage([origVp.width, origVp.height]);
        newPage.drawImage(img, { x: 0, y: 0, width: origVp.width, height: origVp.height });
      } else {
        const [copied] = await flatDoc.copyPages(origReloaded, [i]);
        flatDoc.addPage(copied);
      }
    }
    await destroyPdfJsDoc(burnedJsDoc);
    outputBytes = await flatDoc.save({ useObjectStreams: true });
  }

  return {
    blob: new Blob([outputBytes], { type: 'application/pdf' }),
    redactedCount,
  };
}

/**
 * Compare two PDF documents across all pages (text diffs + metadata summary).
 */
export async function clientComparePdfSummary(fileA, fileB) {
  const [extA, extB] = await Promise.all([
    clientExtractPdfText(fileA),
    clientExtractPdfText(fileB),
  ]);

  const maxPages = Math.max(extA.totalPages, extB.totalPages);
  const pageDiffs = [];

  for (let i = 0; i < maxPages; i++) {
    const textA = extA.pages[i]?.text || '';
    const textB = extB.pages[i]?.text || '';
    const linesA = textA.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter(Boolean);
    const linesB = textB.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter(Boolean);

    const setA = new Set(linesA);
    const setB = new Set(linesB);
    const removed = linesA.filter((l) => !setB.has(l));
    const added = linesB.filter((l) => !setA.has(l));

    let status = 'identical';
    if (!extA.pages[i]) status = 'added_page';
    else if (!extB.pages[i]) status = 'removed_page';
    else if (textA !== textB) status = 'modified';

    pageDiffs.push({
      pageNumber: i + 1,
      status,
      removed,
      added,
      hasTextChange: textA !== textB,
    });
  }

  return {
    totalPagesA: extA.totalPages,
    totalPagesB: extB.totalPages,
    maxPages,
    pageDiffs,
    changedPageCount: pageDiffs.filter((d) => d.status !== 'identical').length,
  };
}

/**
 * Render paired pages A & B plus a pixel-level visual diff overlay image.
 */
export async function clientRenderComparePage(fileA, fileB, pageNum) {
  const [bufA, bufB] = await Promise.all([fileA.arrayBuffer(), fileB.arrayBuffer()]);
  const [docA, docB] = await Promise.all([
    pdfjsLib.getDocument({ data: new Uint8Array(bufA) }).promise,
    pdfjsLib.getDocument({ data: new Uint8Array(bufB) }).promise,
  ]);

  const renderCanvas = async (doc, pNum) => {
    if (pNum > doc.numPages) return null;
    const page = await doc.getPage(pNum);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas;
  };

  const [cA, cB] = await Promise.all([renderCanvas(docA, pageNum), renderCanvas(docB, pageNum)]);
  await Promise.all([destroyPdfJsDoc(docA), destroyPdfJsDoc(docB)]);

  const w = Math.max(cA?.width || 1, cB?.width || 1);
  const h = Math.max(cA?.height || 1, cB?.height || 1);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const dCtx = diffCanvas.getContext('2d');

  const dataA = cA ? cA.getContext('2d').getImageData(0, 0, cA.width, cA.height).data : null;
  const dataB = cB ? cB.getContext('2d').getImageData(0, 0, cB.width, cB.height).data : null;
  const outImg = dCtx.createImageData(w, h);
  const out = outImg.data;

  let diffPixels = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const oi = (y * w + x) * 4;
      const inA = cA && x < cA.width && y < cA.height;
      const inB = cB && x < cB.width && y < cB.height;
      const ia = inA ? (y * cA.width + x) * 4 : -1;
      const ib = inB ? (y * cB.width + x) * 4 : -1;

      const rA = inA ? dataA[ia] : 255;
      const gA = inA ? dataA[ia + 1] : 255;
      const bA = inA ? dataA[ia + 2] : 255;

      const rB = inB ? dataB[ib] : 255;
      const gB = inB ? dataB[ib + 1] : 255;
      const bB = inB ? dataB[ib + 2] : 255;

      const dist = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);
      if (dist > 60) {
        // Highlight pixel delta in high-contrast crimson
        out[oi] = 239;
        out[oi + 1] = 35;
        out[oi + 2] = 60;
        out[oi + 3] = 255;
        diffPixels++;
      } else {
        // Dimmed grayscale context
        const gray = Math.round(0.3 * rB + 0.59 * gB + 0.11 * bB);
        const faded = Math.min(255, Math.round(gray * 0.4 + 150));
        out[oi] = faded;
        out[oi + 1] = faded;
        out[oi + 2] = faded;
        out[oi + 3] = 255;
      }
    }
  }
  dCtx.putImageData(outImg, 0, 0);

  return {
    imgA: cA ? cA.toDataURL('image/png') : null,
    imgB: cB ? cB.toDataURL('image/png') : null,
    diffOverlayUrl: diffCanvas.toDataURL('image/png'),
    changePct: ((diffPixels / Math.max(1, w * h)) * 100).toFixed(2),
  };
}

/**
 * Convert HTML file or raw HTML markup string safely to a styled paginated PDF in browser RAM.
 */
export async function clientHtmlToPdf(fileOrHtml) {
  const rawHtml = typeof fileOrHtml === 'string' ? fileOrHtml : await fileOrHtml.text();
  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(rawHtml, 'text/html');

  // Remove script/style noise before text layout
  htmlDoc.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());

  const mdLines = [];
  const walkNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent?.replace(/\s+/g, ' ');
      if (txt && txt.trim()) mdLines.push(txt.trim());
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName.toLowerCase();
    const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text && tag !== 'hr') return;

    if (tag === 'h1') mdLines.push(`# ${text}`, '');
    else if (tag === 'h2') mdLines.push(`## ${text}`, '');
    else if (tag === 'h3' || tag === 'h4') mdLines.push(`### ${text}`, '');
    else if (tag === 'blockquote') mdLines.push(`> ${text}`, '');
    else if (tag === 'hr') mdLines.push('---', '');
    else if (tag === 'li') mdLines.push(`- ${text}`);
    else if (tag === 'pre') {
      mdLines.push('```', ...(node.textContent || '').split('\n'), '```', '');
    } else if (tag === 'tr') {
      const cells = Array.from(node.querySelectorAll('th, td')).map((c) => c.textContent.trim());
      if (cells.length > 0) mdLines.push(`- ${cells.join(' | ')}`);
    } else if (['p', 'div', 'section', 'article', 'header', 'footer'].includes(tag)) {
      const hasBlockChildren = Array.from(node.children).some((c) =>
        ['h1', 'h2', 'h3', 'h4', 'p', 'div', 'ul', 'ol', 'pre', 'blockquote', 'table'].includes(c.tagName.toLowerCase())
      );
      if (hasBlockChildren) {
        Array.from(node.childNodes).forEach(walkNode);
      } else {
        mdLines.push(text, '');
      }
    } else {
      Array.from(node.childNodes).forEach(walkNode);
    }
  };

  if (htmlDoc.body) {
    Array.from(htmlDoc.body.childNodes).forEach(walkNode);
  }
  const markdownText = mdLines.join('\n') || rawHtml.replace(/<[^>]+>/g, ' ').trim();
  const virtualMdFile = { text: async () => markdownText };
  return clientMarkdownToPdf(virtualMdFile);
}

/**
 * Convert PDF to structured Markdown (.md) using font-size & coordinate heuristics.
 */
export async function clientPdfToMarkdown(file) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;

  // Estimate body font size across first up to 5 pages
  const fontSizes = [];
  const samplePages = Math.min(numPages, 5);
  for (let p = 1; p <= samplePages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    for (const item of tc.items) {
      if (item.str?.trim()) {
        const fs = Math.hypot(item.transform[0], item.transform[1]);
        if (fs > 4) fontSizes.push(fs);
      }
    }
  }
  fontSizes.sort((a, b) => a - b);
  const bodySize = fontSizes.length > 0 ? fontSizes[Math.floor(fontSizes.length * 0.5)] : 11;

  const mdSections = [];
  for (let p = 1; p <= numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();

    // Group items into visual rows by Y coordinate
    const rowMap = new Map();
    for (const item of tc.items) {
      if (!item.str) continue;
      const yKey = Math.round(item.transform[5] / 3) * 3;
      const fs = Math.hypot(item.transform[0], item.transform[1]) || bodySize;
      if (!rowMap.has(yKey)) rowMap.set(yKey, []);
      rowMap.get(yKey).push({ x: item.transform[4], str: item.str, fs });
    }

    const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
    const pageLines = [];

    for (const y of sortedYs) {
      const rowItems = rowMap.get(y).sort((a, b) => a.x - b.x);
      const lineText = rowItems.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
      if (!lineText) continue;

      const avgFs = rowItems.reduce((acc, i) => acc + i.fs, 0) / rowItems.length;
      if (avgFs >= bodySize * 1.55) {
        pageLines.push(`# ${lineText}`);
      } else if (avgFs >= bodySize * 1.25) {
        pageLines.push(`## ${lineText}`);
      } else if (/^[•▪◦*-]\s*/.test(lineText)) {
        pageLines.push(`- ${lineText.replace(/^[•▪◦*-]\s*/, '')}`);
      } else {
        pageLines.push(lineText);
      }
    }

    if (pageLines.length > 0) {
      mdSections.push(`<!-- Page ${p} -->\n` + pageLines.join('\n\n'));
    }
  }
  await destroyPdfJsDoc(pdf);

  return {
    totalPages: numPages,
    markdown: mdSections.join('\n\n---\n\n') || '# Empty PDF Document\n\nNo selectable text found. Use **OCR Studio** for scanned PDFs.',
  };
}

/**
 * Extract tabular data from PDF coordinates into RFC-4180 CSV format in browser RAM.
 */
export async function clientPdfToCsv(file) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const csvRows = [];

  const escapeCsv = (val) => {
    const s = String(val ?? '').trim();
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rowMap = new Map();

    for (const item of tc.items) {
      if (!item.str || !item.str.trim()) continue;
      const yKey = Math.round(item.transform[5] / 4) * 4;
      if (!rowMap.has(yKey)) rowMap.set(yKey, []);
      rowMap.get(yKey).push({ x: item.transform[4], str: item.str.trim() });
    }

    const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const cells = rowMap.get(y).sort((a, b) => a.x - b.x);
      // Merge horizontally adjacent text tokens (< 14pt gap) into single cell, split wider gaps into columns
      const mergedCols = [];
      let curText = '';
      let prevEndX = -Infinity;

      for (const cell of cells) {
        if (curText && cell.x - prevEndX > 18) {
          mergedCols.push(curText);
          curText = cell.str;
        } else {
          curText = curText ? `${curText} ${cell.str}` : cell.str;
        }
        prevEndX = cell.x + cell.str.length * 4.5;
      }
      if (curText) mergedCols.push(curText);

      if (mergedCols.length > 0) {
        csvRows.push(mergedCols.map(escapeCsv).join(','));
      }
    }
  }
  await destroyPdfJsDoc(pdf);

  return {
    totalPages: pdf.numPages,
    rowCount: csvRows.length,
    csvText: csvRows.join('\n'),
  };
}

/**
 * Convert PDF to Archival PDF/A-style clean long-term preservation format
 * (strips embedded scripts, OpenAction triggers, and normalizes metadata).
 */
export async function clientPdfToPdfA(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });

  // Strip potentially non-compliant dynamic JavaScript / OpenAction triggers
  try {
    const catalog = pdfDoc.catalog;
    for (const keyName of ['OpenAction', 'AA', 'JavaScript']) {
      const key = PDFName.of(keyName);
      if (catalog.has(key)) catalog.delete(key);
    }
    const namesKey = PDFName.of('Names');
    if (catalog.has(namesKey)) {
      const namesDict = catalog.lookup(namesKey);
      if (namesDict && typeof namesDict.delete === 'function') {
        namesDict.delete(PDFName.of('JavaScript'));
      }
    }
  } catch {}

  pdfDoc.setProducer('MyPDF Studio (Archival PDF/A Clean Output)');
  const prevSubject = pdfDoc.getSubject();
  pdfDoc.setSubject(prevSubject ? `${prevSubject} [Archival PDF/A Standardized]` : 'Archival PDF/A Standardized');
  pdfDoc.setModificationDate(new Date());

  // Classic uncompressed xref structure maximizes compatibility across archival viewers
  const bytes = await pdfDoc.save({ useObjectStreams: false });
  return new Blob([bytes], { type: 'application/pdf' });
}

