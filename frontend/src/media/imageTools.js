// Browser-native image compression and format conversion using Canvas + JSZip.
import JSZip from 'jszip';
import { baseName, extOf, pctSaved } from './common.js';

const MIME_MAP = {
  jpg: { mime: 'image/jpeg', ext: 'jpg' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  webp: { mime: 'image/webp', ext: 'webp' },
  png: { mime: 'image/png', ext: 'png' },
};

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Fallback below for SVGs or formats createImageBitmap rejects.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error(`Could not read image "${file.name}".`));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function hasTransparency(ctx, w, h) {
  // Sample alpha channel cleanly without excessive allocations on huge photos.
  const stepX = Math.max(1, Math.floor(w / 128));
  const stepY = Math.max(1, Math.floor(h / 128));
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y += stepY) {
    for (let x = 0; x < w; x += stepX) {
      if (data[(y * w + x) * 4 + 3] < 250) return true;
    }
  }
  return false;
}

function quantizeCanvasPng(ctx, w, h, levels) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const step = Math.max(2, Math.round(255 / Math.max(4, levels)));
  const inv = 1 / step;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    d[i] = Math.min(255, Math.round(d[i] * inv) * step);
    d[i + 1] = Math.min(255, Math.round(d[i + 1] * inv) * step);
    d[i + 2] = Math.min(255, Math.round(d[i + 2] * inv) * step);
  }
  ctx.putImageData(imgData, 0, 0);
}

const canvasToBlob = (canvas, mime, quality) =>
  new Promise((res, rej) => {
    canvas.toBlob(
      (b) => (b ? res(b) : rej(new Error(`Browser failed to encode ${mime}.`))),
      mime,
      mime === 'image/png' ? undefined : quality,
    );
  });

function resolveTarget(file, mode, opts, alpha) {
  if (mode === 'convert') return MIME_MAP[opts.targetExt] || MIME_MAP.webp;
  const srcMime = (file.type || '').toLowerCase();
  const fmt = opts.outputFormat || 'smart';
  if (fmt !== 'auto' && fmt !== 'smart' && MIME_MAP[fmt]) return MIME_MAP[fmt];
  if (fmt === 'smart') {
    // WebP preserves alpha cleanly with dramatic size reduction; opaque PNGs compress best as JPEG/WebP.
    return alpha ? MIME_MAP.webp : MIME_MAP.jpeg;
  }
  if (srcMime === 'image/png' || extOf(file.name) === 'png') return MIME_MAP.png;
  if (srcMime === 'image/webp' || extOf(file.name) === 'webp') return MIME_MAP.webp;
  return MIME_MAP.jpeg;
}

/**
 * Compresses or converts a batch of image files strictly in browser Canvas memory.
 */
export async function processImages(files, mode, opts, onProgress) {
  const results = [];
  const total = files.length;
  for (let i = 0; i < total; i++) {
    const file = files[i];
    onProgress?.(i / Math.max(1, total), `Processing ${file.name} (${i + 1}/${total})...`);
    const bmp = await decodeImage(file);
    const origW = bmp.width || bmp.naturalWidth;
    const origH = bmp.height || bmp.naturalHeight;
    if (!origW || !origH) throw new Error(`Invalid dimensions in "${file.name}".`);

    const maxEdge = Number(opts.maxEdge) || 0;
    const scale = maxEdge > 0 && Math.max(origW, origH) > maxEdge ? maxEdge / Math.max(origW, origH) : 1;
    const outW = Math.max(1, Math.round(origW * scale));
    const outH = Math.max(1, Math.round(origH * scale));

    const cvs = document.createElement('canvas');
    cvs.width = outW;
    cvs.height = outH;
    const ctx = cvs.getContext('2d');
    ctx.drawImage(bmp, 0, 0, outW, outH);
    if (typeof bmp.close === 'function') bmp.close();

    const alpha = hasTransparency(ctx, outW, outH);
    const target = resolveTarget(file, mode, opts, alpha);

    // JPEG has no alpha channel: flatten transparent regions onto white (or chosen matte) instead of black.
    if (target.mime === 'image/jpeg' && alpha) {
      const flat = document.createElement('canvas');
      flat.width = outW;
      flat.height = outH;
      const fctx = flat.getContext('2d');
      fctx.fillStyle = opts.matte || '#ffffff';
      fctx.fillRect(0, 0, outW, outH);
      fctx.drawImage(cvs, 0, 0);
      cvs.width = outW;
      ctx.drawImage(flat, 0, 0);
    }

    const q = Math.min(0.98, Math.max(0.15, Number(opts.quality) || 0.8));
    if (mode === 'compress' && target.mime === 'image/png' && q < 0.95) {
      // Lossless PNG ignores Canvas quality; mild color quantization cuts PNG weight reliably.
      const levels = Math.round(8 + q * 48);
      quantizeCanvasPng(ctx, outW, outH, levels);
    }

    let blob = await canvasToBlob(cvs, target.mime, q);
    let keptOriginal = false;

    // In pure compression mode, never return a bloated re-encode matching the input MIME.
    if (
      mode === 'compress' &&
      blob.size >= file.size &&
      (file.type === target.mime || extOf(file.name) === target.ext) &&
      scale === 1
    ) {
      blob = file;
      keptOriginal = true;
    }

    const outName = keptOriginal ? file.name : `${baseName(file.name)}.${target.ext}`;
    results.push({
      name: outName,
      origName: file.name,
      origSize: file.size,
      size: blob.size,
      savedPct: pctSaved(file.size, blob.size),
      width: origW,
      height: origH,
      outWidth: outW,
      outHeight: outH,
      mime: blob.type || target.mime,
      blob,
      url: URL.createObjectURL(blob),
      origUrl: URL.createObjectURL(file),
      keptOriginal,
    });
  }
  onProgress?.(1, `Done (${total} ${total === 1 ? 'image' : 'images'}).`);
  return results;
}

export async function bundleImagesZip(items) {
  const zip = new JSZip();
  const seen = new Map();
  for (const item of items) {
    let name = item.name;
    const count = (seen.get(name) || 0) + 1;
    seen.set(name, count);
    if (count > 1) name = `${baseName(name)}-${count}.${extOf(name) || 'bin'}`;
    zip.file(name, item.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
