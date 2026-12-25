// Shared formatting, download, and catalog helpers for Media Studio.

export const MEDIA_TOOLS = [
  {
    id: 'm_img_comp',
    n: 'Compress Image',
    short: 'Img Shrink',
    g: 'Media',
    k: 'shrink',
    accept: 'image/jpeg,image/png,image/webp,image/bmp,image/gif,image/avif,.jpg,.jpeg,.png,.webp,.bmp',
    multiple: true,
    sub: 'Shrink photo batches in browser RAM, optionally downscale, and download together as ZIP.',
  },
  {
    id: 'm_img_conv',
    n: 'Convert Image',
    short: 'Img Convert',
    g: 'Media',
    k: 'repeat',
    accept: 'image/jpeg,image/png,image/webp,image/bmp,image/gif,image/avif,.jpg,.jpeg,.png,.webp,.bmp',
    multiple: true,
    sub: 'Batch convert between WebP, JPEG, and PNG locally without uploading a single pixel.',
  },
  {
    id: 'm_vid_comp',
    n: 'Compress Video',
    short: 'Video Shrink',
    g: 'Media',
    k: 'film',
    accept: 'video/*,.mp4,.webm,.mov,.mkv,.avi',
    multiple: false,
    sub: 'Re-encode MP4 or WebM clips on-device by resolution, quality CRF, and FPS.',
  },
  {
    id: 'm_vid_aud',
    n: 'Video to Audio',
    short: 'Vid to Audio',
    g: 'Media',
    k: 'music',
    accept: 'video/*,.mp4,.webm,.mov,.mkv,.avi',
    multiple: false,
    sub: 'Pull a clean MP3, M4A, OGG, or WAV soundtrack directly out of a local video.',
  },
  {
    id: 'm_aud_comp',
    n: 'Compress Audio',
    short: 'Audio Shrink',
    g: 'Media',
    k: 'volume-2',
    accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.webm',
    multiple: false,
    sub: 'Trim heavy recordings using target bitrate, sample rate, and mono channel fold.',
  },
  {
    id: 'm_aud_clean',
    n: 'Clean Audio Noise',
    short: 'Noise Clean',
    g: 'Media',
    k: 'audio-lines',
    accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm,.flac',
    multiple: false,
    sub: 'Remove background static hiss, wind rumble, and 50/60Hz hum using local STFT DSP.',
  },
];

export const fmtBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`;
};

export const pctSaved = (orig, out) => {
  if (!orig || out == null) return 0;
  return Math.round(((orig - out) / orig) * 100);
};

export const baseName = (filename) => String(filename || 'file').replace(/\.[^.]+$/, '') || 'file';

export const extOf = (filename) => {
  const m = String(filename || '').match(/\.([^.]+)$/);
  return m ? m[1].toLowerCase() : '';
};

export const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};
