// Pure in-browser Audio Noise Clearance engine using Web Audio API + STFT Wiener gating.
import { baseName, pctSaved } from './common.js';

const FFT_SIZE = 2048;
const HOP_SIZE = 512; // 75% overlap for smooth speech reconstruction

const STRENGTHS = {
  light: { alpha: 1.35, floor: 0.16, hpHz: 75, clarityDb: 1.8 },
  balanced: { alpha: 2.35, floor: 0.065, hpHz: 95, clarityDb: 2.6 },
  strong: { alpha: 3.6, floor: 0.025, hpHz: 120, clarityDb: 3.2 },
};

// Precompute root-Hann window once so overlap-add preserves flat gain across chunks.
const SQRT_HANN = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) SQRT_HANN[i] = Math.sin((Math.PI * i) / FFT_SIZE);

/**
 * In-place iterative radix-2 Cooley-Tukey FFT.
 */
function fft(re, im, invert = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (invert ? 1 : -1);
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  if (invert) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function estimateNoiseProfile(framesRe, framesIm) {
  const halfBins = FFT_SIZE / 2 + 1;
  const energies = framesRe.map((re, idx) => {
    const im = framesIm[idx];
    let e = 0;
    for (let k = 0; k < halfBins; k++) e += re[k] * re[k] + im[k] * im[k];
    return { idx, e };
  });

  // Skip exact digital zeros so dead padding doesn't hide true background hiss.
  const active = energies.filter((x) => x.e > 1e-10);
  const pool = (active.length >= 4 ? active : energies).sort((a, b) => a.e - b.e);
  const take = Math.max(1, Math.min(pool.length, Math.ceil(pool.length * 0.15)));

  const noiseMag = new Float32Array(halfBins);
  for (let p = 0; p < take; p++) {
    const f = pool[p].idx;
    const re = framesRe[f];
    const im = framesIm[f];
    for (let k = 0; k < halfBins; k++) noiseMag[k] += Math.hypot(re[k], im[k]);
  }
  for (let k = 0; k < halfBins; k++) noiseMag[k] /= take;
  return noiseMag;
}

function denoiseChannel(samples, preset) {
  const len = samples.length;
  if (len === 0) return new Float32Array(0);
  const numFrames = Math.max(1, Math.ceil(Math.max(0, len - FFT_SIZE) / HOP_SIZE) + 1);
  const paddedLen = Math.max(len, (numFrames - 1) * HOP_SIZE + FFT_SIZE);

  const framesRe = new Array(numFrames);
  const framesIm = new Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const offset = f * HOP_SIZE;
    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) {
      const s = offset + i < len ? samples[offset + i] : 0;
      re[i] = s * SQRT_HANN[i];
    }
    fft(re, im, false);
    framesRe[f] = re;
    framesIm[f] = im;
  }

  const noiseMag = estimateNoiseProfile(framesRe, framesIm);
  const halfBins = FFT_SIZE / 2 + 1;
  const prevGains = new Float32Array(halfBins).fill(1);
  const rawGains = new Float32Array(halfBins);

  const out = new Float32Array(paddedLen);
  const norm = new Float32Array(paddedLen);

  for (let f = 0; f < numFrames; f++) {
    const re = framesRe[f];
    const im = framesIm[f];
    for (let k = 0; k < halfBins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const ratio = (preset.alpha * noiseMag[k]) / (mag + 1e-9);
      rawGains[k] = Math.max(preset.floor, 1 - ratio * ratio);
    }

    // Frequency + temporal gain smoothing removes watery "musical noise" artifacts.
    for (let k = 0; k < halfBins; k++) {
      const left = k > 0 ? rawGains[k - 1] : rawGains[k];
      const right = k + 1 < halfBins ? rawGains[k + 1] : rawGains[k];
      const specSmooth = 0.2 * left + 0.6 * rawGains[k] + 0.2 * right;
      const g = 0.42 * prevGains[k] + 0.58 * specSmooth;
      prevGains[k] = g;
      re[k] *= g;
      im[k] *= g;
      if (k > 0 && k < FFT_SIZE / 2) {
        re[FFT_SIZE - k] *= g;
        im[FFT_SIZE - k] *= g;
      }
    }

    fft(re, im, true);
    const offset = f * HOP_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) {
      const w = SQRT_HANN[i];
      out[offset + i] += re[i] * w;
      norm[offset + i] += w * w;
    }
  }

  const clean = new Float32Array(len);
  for (let i = 0; i < len; i++) clean[i] = out[i] / Math.max(norm[i], 1e-6);
  return clean;
}

function encodeWavFromChannels(channels, sampleRate) {
  const numCh = channels.length;
  const numFrames = channels[0].length;
  const dataBytes = numFrames * numCh * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const writeStr = (pos, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, numCh, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numCh * 2, true);
  v.setUint16(32, numCh * 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, 'data');
  v.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Uint8Array(buf);
}

async function applyPrePostFilters(audioBuffer, setupNodes) {
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const offline = new OfflineCtx(audioBuffer.numberOfChannels, audioBuffer.length, audioBuffer.sampleRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  const last = setupNodes(offline, src);
  last.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

const rmsOf = (buf) => {
  let sum = 0;
  let count = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i += 4) {
      sum += ch[i] * ch[i];
      count++;
    }
  }
  return Math.sqrt(sum / Math.max(1, count));
};

/**
 * Removes background hiss, electrical hum, and wind rumble cleanly inside browser RAM.
 */
export async function cleanAudioNoise(file, opts = {}, onProgress) {
  const preset = STRENGTHS[opts.strength] || STRENGTHS.balanced;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API is not supported in this browser.');

  onProgress?.(0.1, 'Decoding audio samples...');
  const actx = new AudioCtx();
  let decoded;
  try {
    decoded = await actx.decodeAudioData(await file.arrayBuffer());
  } finally {
    await actx.close().catch(() => {});
  }

  onProgress?.(0.25, 'Filtering low-frequency rumble and mains hum...');
  const preFiltered = await applyPrePostFilters(decoded, (ctx, src) => {
    let head = src;
    if (opts.highPass !== false) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = preset.hpHz;
      hp.Q.value = 0.707;
      head.connect(hp);
      head = hp;
    }
    if (opts.removeHum !== false) {
      for (const hz of [50, 60]) {
        const notch = ctx.createBiquadFilter();
        notch.type = 'notch';
        notch.frequency.value = hz;
        notch.Q.value = 10;
        head.connect(notch);
        head = notch;
      }
    }
    return head;
  });

  onProgress?.(0.5, 'Running STFT spectral noise suppression...');
  const numCh = preFiltered.numberOfChannels;
  const workBuffer = new AudioBuffer({
    length: preFiltered.length,
    numberOfChannels: numCh,
    sampleRate: preFiltered.sampleRate,
  });

  for (let c = 0; c < numCh; c++) {
    const clean = denoiseChannel(preFiltered.getChannelData(c), preset);
    workBuffer.copyToChannel(clean, c);
    onProgress?.(0.5 + 0.25 * ((c + 1) / numCh), `Denoising channel ${c + 1}/${numCh}...`);
  }

  onProgress?.(0.8, 'Balancing speech presence and loudness...');
  const polished = await applyPrePostFilters(workBuffer, (ctx, src) => {
    let head = src;
    if (opts.voiceBoost !== false) {
      const voice = ctx.createBiquadFilter();
      voice.type = 'peaking';
      voice.frequency.value = 2900;
      voice.Q.value = 1.1;
      voice.gain.value = preset.clarityDb;
      head.connect(voice);
      head = voice;
    }
    if (opts.normalize !== false) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 12;
      comp.ratio.value = 2.8;
      comp.attack.value = 0.004;
      comp.release.value = 0.16;
      head.connect(comp);
      head = comp;
    }
    return head;
  });

  const outChannels = [];
  let peak = 0;
  for (let c = 0; c < numCh; c++) {
    const ch = polished.getChannelData(c);
    outChannels.push(ch);
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  }
  if (opts.normalize !== false && peak > 0.005) {
    const gain = Math.min(4, 0.891 / peak);
    for (let c = 0; c < numCh; c++) {
      const ch = outChannels[c];
      for (let i = 0; i < ch.length; i++) ch[i] *= gain;
    }
  }

  onProgress?.(0.92, 'Encoding cleaned WAV master...');
  const wavBytes = encodeWavFromChannels(outChannels, polished.sampleRate);
  let outBlob = new Blob([wavBytes], { type: 'audio/wav' });
  let ext = 'wav';

  if (opts.outputFormat === 'mp3') {
    onProgress?.(0.95, 'Encoding MP3 via FFmpeg...');
    const { encodeWavBytes } = await import('./ffmpegClient.js');
    const mp3 = await encodeWavBytes(wavBytes, { format: 'mp3', bitrate: '128k', mono: numCh === 1 }, onProgress);
    outBlob = mp3.blob;
    ext = 'mp3';
  }

  const origRms = rmsOf(decoded);
  const outRms = rmsOf(polished);
  onProgress?.(1, 'Noise clearance complete.');

  return {
    name: `${baseName(file.name)}-cleaned.${ext}`,
    origName: file.name,
    origSize: file.size,
    size: outBlob.size,
    savedPct: pctSaved(file.size, outBlob.size),
    sampleRate: polished.sampleRate,
    channels: numCh,
    duration: polished.duration,
    origRmsDb: origRms > 0 ? (20 * Math.log10(origRms)).toFixed(1) : '-inf',
    outRmsDb: outRms > 0 ? (20 * Math.log10(outRms)).toFixed(1) : '-inf',
    blob: outBlob,
    url: URL.createObjectURL(outBlob),
    origUrl: URL.createObjectURL(file),
    mime: outBlob.type,
  };
}
