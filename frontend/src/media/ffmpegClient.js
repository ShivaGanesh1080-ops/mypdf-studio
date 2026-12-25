// Lazy same-origin FFmpeg WebAssembly runner for Video Compression, Video->Audio, and Audio Compression.
import { baseName, extOf, pctSaved } from './common.js';

let ff = null;
let loadPromise = null;

async function getFFmpeg(onProgress) {
  if (ff?.loaded) return ff;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    onProgress?.(0.05, 'Loading local FFmpeg WebAssembly engine (once per session)...');
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const instance = new FFmpeg();
    const base = document.baseURI;
    await instance.load({
      classWorkerURL: new URL('ffmpeg/worker/worker.js', base).href,
      coreURL: new URL('ffmpeg/ffmpeg-core.js', base).href,
      wasmURL: new URL('ffmpeg/ffmpeg-core.wasm', base).href,
    });
    ff = instance;
    return ff;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    ff = null;
    throw err;
  }
}

export function abortFFmpeg() {
  try {
    ff?.terminate();
  } catch {
    // Ignore worker cleanup errors.
  }
  ff = null;
  loadPromise = null;
}

async function runJob({ inputName, inputData, outputName, mime, args, origName, origSize }, onProgress) {
  const instance = await getFFmpeg(onProgress);
  const logs = [];
  const onLog = ({ message }) => {
    if (message) logs.push(message);
    if (logs.length > 24) logs.shift();
  };
  const onProg = ({ progress }) => {
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    onProgress?.(0.12 + p * 0.85, `Encoding locally... ${Math.round(p * 100)}%`);
  };

  instance.on('log', onLog);
  instance.on('progress', onProg);
  try {
    onProgress?.(0.1, 'Preparing media stream...');
    await instance.writeFile(inputName, inputData);
    const code = await instance.exec(args);
    if (code !== 0) {
      const hint = logs.slice(-3).join(' | ') || `Exit code ${code}`;
      throw new Error(`FFmpeg encoding failed: ${hint}`);
    }
    const outData = await instance.readFile(outputName);
    const blob = new Blob([outData], { type: mime });
    onProgress?.(1, 'Completed.');
    return {
      name: `${baseName(origName)}-studio.${extOf(outputName)}`,
      origName,
      origSize,
      size: blob.size,
      savedPct: pctSaved(origSize, blob.size),
      blob,
      url: URL.createObjectURL(blob),
      origUrl: inputData instanceof File ? URL.createObjectURL(inputData) : null,
      mime,
    };
  } finally {
    instance.off('log', onLog);
    instance.off('progress', onProg);
    await instance.deleteFile(inputName).catch(() => {});
    await instance.deleteFile(outputName).catch(() => {});
  }
}

const VIDEO_PRESETS = {
  balanced: { crf: '27', x264: 'veryfast', webmCrf: '33', aBitrate: '128k' },
  compact: { crf: '31', x264: 'veryfast', webmCrf: '36', aBitrate: '96k' },
  max: { crf: '35', x264: 'ultrafast', webmCrf: '40', aBitrate: '64k' },
};

const AUDIO_CODECS = {
  mp3: { ext: 'mp3', mime: 'audio/mpeg', codec: 'libmp3lame' },
  m4a: { ext: 'm4a', mime: 'audio/mp4', codec: 'aac' },
  ogg: { ext: 'ogg', mime: 'audio/ogg', codec: 'libvorbis' },
  wav: { ext: 'wav', mime: 'audio/wav', codec: 'pcm_s16le' },
};

const asBytes = async (fileOrBytes) =>
  fileOrBytes instanceof Uint8Array ? fileOrBytes : new Uint8Array(await fileOrBytes.arrayBuffer());

export async function compressVideo(file, opts = {}, onProgress) {
  const preset = VIDEO_PRESETS[opts.preset] || VIDEO_PRESETS.balanced;
  const format = opts.format === 'webm' ? 'webm' : 'mp4';
  const inExt = extOf(file.name) || 'mp4';
  const inputName = `in_vid.${inExt}`;
  const outputName = `out_vid.${format}`;

  const filters = [];
  if (opts.scale && opts.scale !== 'keep') {
    const h = Number(opts.scale);
    filters.push(`scale='if(gt(ih,${h}),-2,trunc(iw/2)*2)':'if(gt(ih,${h}),${h},trunc(ih/2)*2)'`);
  } else {
    filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }
  if (opts.fps && opts.fps !== 'keep') filters.push(`fps=${Number(opts.fps)}`);

  const args = ['-i', inputName, '-vf', filters.join(',')];
  if (format === 'mp4') {
    args.push('-c:v', 'libx264', '-crf', preset.crf, '-preset', preset.x264, '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
    if (opts.mute) args.push('-an');
    else args.push('-c:a', 'aac', '-b:a', preset.aBitrate);
  } else {
    args.push('-c:v', 'libvpx', '-crf', preset.webmCrf, '-b:v', '0');
    if (opts.mute) args.push('-an');
    else args.push('-c:a', 'libvorbis', '-b:a', preset.aBitrate);
  }
  args.push(outputName);

  const res = await runJob(
    {
      inputName,
      inputData: await asBytes(file),
      outputName,
      mime: format === 'mp4' ? 'video/mp4' : 'video/webm',
      args,
      origName: file.name,
      origSize: file.size,
    },
    onProgress,
  );
  res.origUrl = URL.createObjectURL(file);
  res.name = `${baseName(file.name)}-compressed.${format}`;
  return res;
}

export async function extractAudioFromVideo(file, opts = {}, onProgress) {
  const cfg = AUDIO_CODECS[opts.format] || AUDIO_CODECS.mp3;
  const inExt = extOf(file.name) || 'mp4';
  const inputName = `in_va.${inExt}`;
  const outputName = `out_va.${cfg.ext}`;

  const args = ['-i', inputName, '-vn', '-c:a', cfg.codec];
  if (cfg.ext !== 'wav') args.push('-b:a', opts.bitrate || '128k');
  if (opts.mono) args.push('-ac', '1');
  args.push(outputName);

  const res = await runJob(
    {
      inputName,
      inputData: await asBytes(file),
      outputName,
      mime: cfg.mime,
      args,
      origName: file.name,
      origSize: file.size,
    },
    onProgress,
  );
  res.origUrl = URL.createObjectURL(file);
  res.name = `${baseName(file.name)}-audio.${cfg.ext}`;
  return res;
}

export async function compressAudio(file, opts = {}, onProgress) {
  const cfg = AUDIO_CODECS[opts.format] || AUDIO_CODECS.mp3;
  const inExt = extOf(file.name) || 'wav';
  const inputName = `in_aud.${inExt}`;
  const outputName = `out_aud.${cfg.ext}`;

  const args = ['-i', inputName, '-vn', '-c:a', cfg.codec];
  if (cfg.ext !== 'wav') args.push('-b:a', opts.bitrate || '96k');
  if (opts.sampleRate && opts.sampleRate !== 'keep') args.push('-ar', String(opts.sampleRate));
  if (opts.mono) args.push('-ac', '1');
  args.push(outputName);

  const res = await runJob(
    {
      inputName,
      inputData: await asBytes(file),
      outputName,
      mime: cfg.mime,
      args,
      origName: file.name,
      origSize: file.size,
    },
    onProgress,
  );
  res.origUrl = URL.createObjectURL(file);
  res.name = `${baseName(file.name)}-compressed.${cfg.ext}`;
  return res;
}

export async function encodeWavBytes(wavBytes, opts = {}, onProgress) {
  const cfg = AUDIO_CODECS[opts.format] || AUDIO_CODECS.mp3;
  const inputName = 'clean_in.wav';
  const outputName = `clean_out.${cfg.ext}`;
  const args = ['-i', inputName, '-c:a', cfg.codec, '-b:a', opts.bitrate || '128k'];
  if (opts.mono) args.push('-ac', '1');
  args.push(outputName);

  return runJob(
    {
      inputName,
      inputData: wavBytes,
      outputName,
      mime: cfg.mime,
      args,
      origName: 'cleaned.wav',
      origSize: wavBytes.byteLength,
    },
    onProgress,
  );
}
