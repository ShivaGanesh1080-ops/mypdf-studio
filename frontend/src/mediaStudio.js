// Dedicated Media Studio view controller for Images, Video, Audio, and Noise Clearance.
import { ic } from './icons.js';
import { gl } from './artwork.js';
import { MEDIA_TOOLS, fmtBytes, pctSaved, downloadBlob } from './media/common.js';
import { processImages, bundleImagesZip } from './media/imageTools.js';
import { cleanAudioNoise } from './media/audioNoise.js';

export { MEDIA_TOOLS };

const byId = (id) => MEDIA_TOOLS.find((t) => t.id === id) || MEDIA_TOOLS[0];
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const PEN_NIB_MARK =
  '<svg class="brand-mark" viewBox="0 0 28 34" aria-hidden="true">' +
  '<path d="M0 4A4 4 0 0 1 4 0h13.5L28 10.5v7C28 23.7 23 29.5 14.85 33.8V20.46a2.6 2.6 0 1 0-1.7 0V33.8C5 29.5 0 23.7 0 17.5Z" fill="#fff"/>' +
  '<path d="M17.5 0 28 10.5H20a2.5 2.5 0 0 1-2.5-2.5Z" fill="#ffb3ae"/>' +
  '</svg>';

const IMG_PRESETS = {
  balanced: { quality: 80, maxEdge: '1920' },
  web: { quality: 70, maxEdge: '1440' },
  tiny: { quality: 55, maxEdge: '1080' },
};

export function mountMediaStudio(root, hooks) {
  const state = {
    tool: 'm_img_comp',
    files: [],
    busy: false,
    progress: 0,
    statusText: '',
    error: '',
    results: null,
    abMode: 'out',
    // Settings
    imgPreset: 'balanced',
    imgOutFmt: 'smart',
    imgQuality: 80,
    imgMaxEdge: '1920',
    convFmt: 'webp',
    convQuality: 85,
    convMaxEdge: '0',
    vidPreset: 'balanced',
    vidScale: '720',
    vidFormat: 'mp4',
    vidFps: 'keep',
    vidMute: false,
    vaFormat: 'mp3',
    vaBitrate: '128k',
    vaMono: false,
    audFormat: 'mp3',
    audBitrate: '96k',
    audSampleRate: 'keep',
    audMono: false,
    cleanStrength: 'balanced',
    cleanOutFmt: 'wav',
    cleanHighPass: true,
    cleanHum: true,
    cleanVoiceBoost: true,
  };

  let wired = false;

  function revokeUrls() {
    if (!state.results) return;
    for (const r of state.results.items) {
      if (r.url) URL.revokeObjectURL(r.url);
      if (r.origUrl) URL.revokeObjectURL(r.origUrl);
    }
    state.results = null;
  }

  function setFiles(list) {
    revokeUrls();
    state.files = [...list];
    state.error = '';
    state.abMode = 'out';
    render();
  }

  function currentThemeDark() {
    return document.documentElement.dataset.theme === 'dark';
  }

  function renderOptions(t) {
    if (t.id === 'm_img_comp') {
      return `
        <div class="m-field">
          <label for="mo-img-preset">Compression Preset</label>
          <select id="mo-img-preset" data-bind="imgPreset">
            <option value="balanced" ${state.imgPreset === 'balanced' ? 'selected' : ''}>Balanced (80% · Max 1920px)</option>
            <option value="web" ${state.imgPreset === 'web' ? 'selected' : ''}>Web &amp; Email (70% · Max 1440px)</option>
            <option value="tiny" ${state.imgPreset === 'tiny' ? 'selected' : ''}>Max Shrink (55% · Max 1080px)</option>
            <option value="custom" ${state.imgPreset === 'custom' ? 'selected' : ''}>Custom</option>
          </select>
        </div>
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-img-fmt">Output Format</label>
            <select id="mo-img-fmt" data-bind="imgOutFmt">
              <option value="smart" ${state.imgOutFmt === 'smart' ? 'selected' : ''}>Smart (WebP / JPG)</option>
              <option value="auto" ${state.imgOutFmt === 'auto' ? 'selected' : ''}>Keep Original</option>
              <option value="webp" ${state.imgOutFmt === 'webp' ? 'selected' : ''}>WebP (Smallest)</option>
              <option value="jpg" ${state.imgOutFmt === 'jpg' ? 'selected' : ''}>JPEG</option>
              <option value="png" ${state.imgOutFmt === 'png' ? 'selected' : ''}>PNG</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-img-edge">Max Longest Side</label>
            <select id="mo-img-edge" data-bind="imgMaxEdge">
              <option value="0" ${state.imgMaxEdge === '0' ? 'selected' : ''}>Original Dimensions</option>
              <option value="1920" ${state.imgMaxEdge === '1920' ? 'selected' : ''}>1920 px (HD)</option>
              <option value="1440" ${state.imgMaxEdge === '1440' ? 'selected' : ''}>1440 px</option>
              <option value="1080" ${state.imgMaxEdge === '1080' ? 'selected' : ''}>1080 px</option>
              <option value="800" ${state.imgMaxEdge === '800' ? 'selected' : ''}>800 px</option>
            </select>
          </div>
        </div>
        <div class="m-field">
          <label for="mo-img-q">Quality <span class="m-val">${state.imgQuality}%</span></label>
          <input id="mo-img-q" type="range" min="20" max="95" step="5" value="${state.imgQuality}" data-bind="imgQuality" />
        </div>`;
    }

    if (t.id === 'm_img_conv') {
      return `
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-conv-fmt">Convert To</label>
            <select id="mo-conv-fmt" data-bind="convFmt">
              <option value="webp" ${state.convFmt === 'webp' ? 'selected' : ''}>WebP</option>
              <option value="jpg" ${state.convFmt === 'jpg' ? 'selected' : ''}>JPEG (.jpg)</option>
              <option value="png" ${state.convFmt === 'png' ? 'selected' : ''}>PNG (Lossless)</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-conv-edge">Resize Longest Side</label>
            <select id="mo-conv-edge" data-bind="convMaxEdge">
              <option value="0" ${state.convMaxEdge === '0' ? 'selected' : ''}>Keep Original</option>
              <option value="1920" ${state.convMaxEdge === '1920' ? 'selected' : ''}>1920 px</option>
              <option value="1440" ${state.convMaxEdge === '1440' ? 'selected' : ''}>1440 px</option>
              <option value="1080" ${state.convMaxEdge === '1080' ? 'selected' : ''}>1080 px</option>
            </select>
          </div>
        </div>
        <div class="m-field">
          <label for="mo-conv-q">Encoding Quality <span class="m-val">${state.convFmt === 'png' ? 'Lossless' : `${state.convQuality}%`}</span></label>
          <input id="mo-conv-q" type="range" min="30" max="98" step="2" value="${state.convQuality}" data-bind="convQuality" ${state.convFmt === 'png' ? 'disabled' : ''} />
        </div>`;
    }

    if (t.id === 'm_vid_comp') {
      return `
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-vid-preset">Compression Level</label>
            <select id="mo-vid-preset" data-bind="vidPreset">
              <option value="balanced" ${state.vidPreset === 'balanced' ? 'selected' : ''}>Balanced (CRF 27)</option>
              <option value="compact" ${state.vidPreset === 'compact' ? 'selected' : ''}>Compact (CRF 31)</option>
              <option value="max" ${state.vidPreset === 'max' ? 'selected' : ''}>Max Shrink (CRF 35)</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-vid-scale">Resolution</label>
            <select id="mo-vid-scale" data-bind="vidScale">
              <option value="keep" ${state.vidScale === 'keep' ? 'selected' : ''}>Keep Original</option>
              <option value="1080" ${state.vidScale === '1080' ? 'selected' : ''}>1080p HD</option>
              <option value="720" ${state.vidScale === '720' ? 'selected' : ''}>720p (Recommended)</option>
              <option value="480" ${state.vidScale === '480' ? 'selected' : ''}>480p SD</option>
              <option value="360" ${state.vidScale === '360' ? 'selected' : ''}>360p Compact</option>
            </select>
          </div>
        </div>
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-vid-fmt">Output Container</label>
            <select id="mo-vid-fmt" data-bind="vidFormat">
              <option value="mp4" ${state.vidFormat === 'mp4' ? 'selected' : ''}>MP4 (H.264 + AAC)</option>
              <option value="webm" ${state.vidFormat === 'webm' ? 'selected' : ''}>WebM (VP8 + Vorbis)</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-vid-fps">Frame Rate</label>
            <select id="mo-vid-fps" data-bind="vidFps">
              <option value="keep" ${state.vidFps === 'keep' ? 'selected' : ''}>Keep Original</option>
              <option value="30" ${state.vidFps === '30' ? 'selected' : ''}>30 fps</option>
              <option value="24" ${state.vidFps === '24' ? 'selected' : ''}>24 fps</option>
            </select>
          </div>
        </div>
        <label class="m-check"><input type="checkbox" data-check="vidMute" ${state.vidMute ? 'checked' : ''} /> Remove audio track (-an) for smallest file</label>
        <p class="m-note">Processed in browser RAM via local FFmpeg WebAssembly (~35 MB engine cached after first run). Recommended for clips up to ~150 MB.</p>`;
    }

    if (t.id === 'm_vid_aud') {
      return `
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-va-fmt">Audio Format</label>
            <select id="mo-va-fmt" data-bind="vaFormat">
              <option value="mp3" ${state.vaFormat === 'mp3' ? 'selected' : ''}>MP3 (.mp3)</option>
              <option value="m4a" ${state.vaFormat === 'm4a' ? 'selected' : ''}>M4A / AAC (.m4a)</option>
              <option value="ogg" ${state.vaFormat === 'ogg' ? 'selected' : ''}>OGG Vorbis (.ogg)</option>
              <option value="wav" ${state.vaFormat === 'wav' ? 'selected' : ''}>WAV Lossless (.wav)</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-va-br">Bitrate</label>
            <select id="mo-va-br" data-bind="vaBitrate" ${state.vaFormat === 'wav' ? 'disabled' : ''}>
              <option value="192k" ${state.vaBitrate === '192k' ? 'selected' : ''}>192 kbps (High)</option>
              <option value="128k" ${state.vaBitrate === '128k' ? 'selected' : ''}>128 kbps (Standard)</option>
              <option value="96k" ${state.vaBitrate === '96k' ? 'selected' : ''}>96 kbps (Compact)</option>
              <option value="64k" ${state.vaBitrate === '64k' ? 'selected' : ''}>64 kbps (Voice)</option>
            </select>
          </div>
        </div>
        <label class="m-check"><input type="checkbox" data-check="vaMono" ${state.vaMono ? 'checked' : ''} /> Mix down to mono channel</label>`;
    }

    if (t.id === 'm_aud_comp') {
      return `
        <div class="m-row2">
          <div class="m-field">
            <label for="mo-aud-fmt">Output Format</label>
            <select id="mo-aud-fmt" data-bind="audFormat">
              <option value="mp3" ${state.audFormat === 'mp3' ? 'selected' : ''}>MP3 (.mp3)</option>
              <option value="m4a" ${state.audFormat === 'm4a' ? 'selected' : ''}>M4A / AAC (.m4a)</option>
              <option value="ogg" ${state.audFormat === 'ogg' ? 'selected' : ''}>OGG Vorbis (.ogg)</option>
            </select>
          </div>
          <div class="m-field">
            <label for="mo-aud-br">Target Bitrate</label>
            <select id="mo-aud-br" data-bind="audBitrate">
              <option value="192k" ${state.audBitrate === '192k' ? 'selected' : ''}>192 kbps</option>
              <option value="128k" ${state.audBitrate === '128k' ? 'selected' : ''}>128 kbps</option>
              <option value="96k" ${state.audBitrate === '96k' ? 'selected' : ''}>96 kbps (Recommended)</option>
              <option value="64k" ${state.audBitrate === '64k' ? 'selected' : ''}>64 kbps (Voice)</option>
              <option value="48k" ${state.audBitrate === '48k' ? 'selected' : ''}>48 kbps (Ultra small)</option>
              <option value="32k" ${state.audBitrate === '32k' ? 'selected' : ''}>32 kbps (Tiny speech)</option>
            </select>
          </div>
        </div>
        <div class="m-field">
          <label for="mo-aud-sr">Sample Rate</label>
          <select id="mo-aud-sr" data-bind="audSampleRate">
            <option value="keep" ${state.audSampleRate === 'keep' ? 'selected' : ''}>Keep Original</option>
            <option value="44100" ${state.audSampleRate === '44100' ? 'selected' : ''}>44.1 kHz (Music)</option>
            <option value="22050" ${state.audSampleRate === '22050' ? 'selected' : ''}>22.05 kHz (Speech / Lecture)</option>
          </select>
        </div>
        <label class="m-check"><input type="checkbox" data-check="audMono" ${state.audMono ? 'checked' : ''} /> Fold stereo into mono (cuts speech bitrate need in half)</label>`;
    }

    // m_aud_clean
    return `
      <div class="m-row2">
        <div class="m-field">
          <label for="mo-cl-str">Noise Suppression</label>
          <select id="mo-cl-str" data-bind="cleanStrength">
            <option value="light" ${state.cleanStrength === 'light' ? 'selected' : ''}>Light (Ambient)</option>
            <option value="balanced" ${state.cleanStrength === 'balanced' ? 'selected' : ''}>Balanced (Fan &amp; hiss)</option>
            <option value="strong" ${state.cleanStrength === 'strong' ? 'selected' : ''}>Strong (Heavy hiss)</option>
          </select>
        </div>
        <div class="m-field">
          <label for="mo-cl-fmt">Export Format</label>
          <select id="mo-cl-fmt" data-bind="cleanOutFmt">
            <option value="wav" ${state.cleanOutFmt === 'wav' ? 'selected' : ''}>WAV (Lossless)</option>
            <option value="mp3" ${state.cleanOutFmt === 'mp3' ? 'selected' : ''}>MP3 (Compact)</option>
          </select>
        </div>
      </div>
      <div class="m-checks">
        <label class="m-check"><input type="checkbox" data-check="cleanHighPass" ${state.cleanHighPass ? 'checked' : ''} /> Cut low rumble &amp; wind (&lt;95 Hz high-pass)</label>
        <label class="m-check"><input type="checkbox" data-check="cleanHum" ${state.cleanHum ? 'checked' : ''} /> Notch out 50Hz / 60Hz electrical AC hum</label>
        <label class="m-check"><input type="checkbox" data-check="cleanVoiceBoost" ${state.cleanVoiceBoost ? 'checked' : ''} /> Enhance vocal presence &amp; level peaks (-1 dBFS)</label>
      </div>`;
  }

  function renderPreview(t) {
    if (!state.results) {
      return `
        <div class="m-empty">
          <div class="m-art">${gl(t.id)}</div>
          <h3>${esc(t.n)}</h3>
          <p>${esc(t.sub)}</p>
          <ul class="m-bullets">
            <li>100% browser processing — files never leave your device</li>
            <li>Compare before &amp; after size and preview right here</li>
          </ul>
        </div>`;
    }

    const { items, totalOrig, totalOut } = state.results;
    const saved = pctSaved(totalOrig, totalOut);
    const badge = saved >= 0 ? `${saved}% smaller` : `${Math.abs(saved)}% larger`;
    const isImg = t.id === 'm_img_comp' || t.id === 'm_img_conv';

    if (isImg) {
      return `
        <div class="m-res-top">
          <div>
            <div class="m-stats-line">
              <span>${fmtBytes(totalOrig)}</span>
              <span aria-hidden="true">→</span>
              <strong>${fmtBytes(totalOut)}</strong>
              <span class="m-pill ${saved > 0 ? 'good' : ''}">${badge}</span>
            </div>
            <p class="m-sub">${items.length} ${items.length === 1 ? 'image' : 'images'} processed locally</p>
          </div>
          ${
            items.length > 1
              ? `<button class="m-btn p" type="button" id="m-dl-zip">${ic('download')} Download All (ZIP)</button>`
              : `<button class="m-btn p" type="button" data-dl="0">${ic('download')} Download</button>`
          }
        </div>
        <div class="m-img-list">
          ${items
            .map(
              (item, idx) => `
              <div class="m-img-item">
                <img src="${item.url}" alt="${esc(item.name)}" />
                <div class="m-img-meta">
                  <strong class="m-fname">${esc(item.name)}</strong>
                  <span class="m-dims">${item.outWidth}×${item.outHeight}${item.outWidth !== item.width ? ` (from ${item.width}×${item.height})` : ''}</span>
                  <div class="m-stats-line small">
                    <span>${fmtBytes(item.origSize)} → ${fmtBytes(item.size)}</span>
                    <span class="m-pill ${item.savedPct > 0 ? 'good' : ''}">${item.savedPct >= 0 ? `-${item.savedPct}%` : `+${Math.abs(item.savedPct)}%`}</span>
                  </div>
                </div>
                <button class="m-btn s" type="button" data-dl="${idx}">${ic('download')} Save</button>
              </div>`,
            )
            .join('')}
        </div>`;
    }

    const item = items[0];
    const isVideoOut = t.id === 'm_vid_comp';
    const showOrig = state.abMode === 'orig' && item.origUrl;

    return `
      <div class="m-res-top">
        <div>
          <div class="m-stats-line">
            <span>${fmtBytes(item.origSize)}</span>
            <span aria-hidden="true">→</span>
            <strong>${fmtBytes(item.size)}</strong>
            <span class="m-pill ${item.savedPct > 0 ? 'good' : ''}">${item.savedPct >= 0 ? `${item.savedPct}% smaller` : `${Math.abs(item.savedPct)}% larger`}</span>
          </div>
          <p class="m-sub">${esc(item.name)}${item.sampleRate ? ` · ${(item.sampleRate / 1000).toFixed(1)} kHz · ${item.channels === 1 ? 'Mono' : 'Stereo'}` : ''}</p>
        </div>
        <button class="m-btn p" type="button" data-dl="0">${ic('download')} Download</button>
      </div>
      ${
        item.origUrl
          ? `<div class="m-ab" role="group" aria-label="Before and after comparison">
              <button type="button" class="${state.abMode === 'out' ? 'on' : ''}" data-ab="out">Processed Result</button>
              <button type="button" class="${state.abMode === 'orig' ? 'on' : ''}" data-ab="orig">Original Input</button>
            </div>`
          : ''
      }
      <div class="m-player">
        ${
          isVideoOut
            ? `<video controls playsinline preload="metadata" src="${showOrig ? item.origUrl : item.url}"></video>`
            : t.id === 'm_vid_aud' && showOrig
              ? `<video controls playsinline preload="metadata" src="${item.origUrl}"></video>`
              : `<audio controls preload="metadata" src="${showOrig ? item.origUrl : item.url}"></audio>`
        }
      </div>`;
  }

  function render() {
    const t = byId(state.tool);
    const totalInBytes = state.files.reduce((a, f) => a + f.size, 0);
    const dark = currentThemeDark();
    const runLabel =
      t.id === 'm_img_comp'
        ? 'Compress Images'
        : t.id === 'm_img_conv'
          ? 'Convert Images'
          : t.id === 'm_vid_comp'
            ? 'Compress Video'
            : t.id === 'm_vid_aud'
              ? 'Extract Audio'
              : t.id === 'm_aud_comp'
                ? 'Compress Audio'
                : 'Clean Audio Noise';

    root.innerHTML = `
      <header class="m-head">
        <button type="button" class="brand" data-mact="home" aria-label="MyPDF Studio Home">
          ${PEN_NIB_MARK}
          <span class="brand-name">MyPDF <span class="word-studio">Studio</span></span>
          <span class="m-badge">Media</span>
        </button>
        <div class="m-head-actions">
          <button type="button" class="m-btn s" data-mact="pdf">${ic('file-text')} PDF Studio</button>
          <button type="button" class="m-ico" data-mact="theme" aria-label="${dark ? 'Switch to light mode' : 'Switch to dark mode'}">${ic('sun')}</button>
        </div>
      </header>
      <main class="m-main">
        <div class="m-title-row">
          <div>
            <h1>Media Studio</h1>
            <p>${esc(t.sub)}</p>
          </div>
        </div>
        <div class="m-tabs" role="tablist" aria-label="Media tools">
          ${MEDIA_TOOLS.map(
            (x) => `
            <button type="button" role="tab" aria-selected="${x.id === t.id ? 'true' : 'false'}" class="m-tab ${x.id === t.id ? 'on' : ''}" data-mtool="${x.id}">
              ${ic(x.k)} <span>${esc(x.n)}</span>
            </button>`,
          ).join('')}
        </div>
        <div class="m-grid">
          <section class="m-card" aria-label="Input and settings">
            <div class="m-drop ${state.files.length ? 'has' : ''}" id="m-drop">
              <input id="m-file-in" type="file" aria-label="Choose ${t.multiple ? 'files' : 'a file'}" accept="${t.accept}" ${t.multiple ? 'multiple' : ''} class="sr-only" />
              <div class="m-drop-inner">
                ${
                  state.files.length
                    ? `<strong>${state.files.length} ${state.files.length === 1 ? 'file' : 'files'} ready (${fmtBytes(totalInBytes)})</strong>
                       <span class="m-flist">${esc(state.files.slice(0, 3).map((f) => f.name).join(', '))}${state.files.length > 3 ? ` +${state.files.length - 3} more` : ''}</span>`
                    : `<strong>Drop ${t.multiple ? 'files' : 'a file'} here</strong>
                       <span>${t.id.startsWith('m_img') ? 'JPG, PNG, WebP, BMP, AVIF' : t.id.startsWith('m_vid') ? 'MP4, WebM, MOV, MKV' : 'MP3, WAV, M4A, OGG, FLAC'} · 100% private</span>`
                }
                <div class="m-drop-btns">
                  <button type="button" class="m-btn s" id="m-pick">${state.files.length ? 'Change files' : 'Choose files'}</button>
                  ${state.files.length ? `<button type="button" class="m-btn g" id="m-clear">Clear</button>` : ''}
                </div>
              </div>
            </div>
            <div class="m-opts">${renderOptions(t)}</div>
            <div class="m-actions">
              <button type="button" class="m-btn p" id="m-run" ${!state.files.length || state.busy ? 'disabled' : ''}>${state.busy ? 'Processing...' : runLabel}</button>
              ${state.busy ? `<button type="button" class="m-btn s" id="m-cancel">Cancel</button>` : ''}
            </div>
            <div class="m-prog" ${state.busy || state.progress > 0 ? '' : 'hidden'}>
              <div class="m-bar"><span style="width:${Math.round(state.progress * 100)}%"></span></div>
              <p role="status" aria-live="polite">${esc(state.statusText || 'Ready')}</p>
            </div>
            <p class="m-err" id="m-err" role="alert" ${state.error ? '' : 'hidden'}>${esc(state.error)}</p>
          </section>
          <section class="m-card m-preview" aria-label="Output and preview">
            ${renderPreview(t)}
          </section>
        </div>
      </main>`;
  }

  async function runActiveTool() {
    if (!state.files.length || state.busy) return;
    revokeUrls();
    state.busy = true;
    state.error = '';
    state.progress = 0.04;
    state.statusText = 'Starting local engine...';
    render();

    const onProg = (p, msg) => {
      state.progress = Math.max(0, Math.min(1, p));
      if (msg) state.statusText = msg;
      const bar = root.querySelector('.m-bar > span');
      const st = root.querySelector('.m-prog p');
      if (bar) bar.style.width = `${Math.round(state.progress * 100)}%`;
      if (st && msg) st.textContent = msg;
    };

    try {
      let items;
      if (state.tool === 'm_img_comp') {
        items = await processImages(
          state.files,
          'compress',
          { outputFormat: state.imgOutFmt, quality: state.imgQuality / 100, maxEdge: state.imgMaxEdge },
          onProg,
        );
      } else if (state.tool === 'm_img_conv') {
        items = await processImages(
          state.files,
          'convert',
          { targetExt: state.convFmt, quality: state.convQuality / 100, maxEdge: state.convMaxEdge },
          onProg,
        );
      } else if (state.tool === 'm_vid_comp') {
        const { compressVideo } = await import('./media/ffmpegClient.js');
        items = [
          await compressVideo(
            state.files[0],
            {
              preset: state.vidPreset,
              scale: state.vidScale,
              format: state.vidFormat,
              fps: state.vidFps,
              mute: state.vidMute,
            },
            onProg,
          ),
        ];
      } else if (state.tool === 'm_vid_aud') {
        const { extractAudioFromVideo } = await import('./media/ffmpegClient.js');
        items = [
          await extractAudioFromVideo(
            state.files[0],
            { format: state.vaFormat, bitrate: state.vaBitrate, mono: state.vaMono },
            onProg,
          ),
        ];
      } else if (state.tool === 'm_aud_comp') {
        const { compressAudio } = await import('./media/ffmpegClient.js');
        items = [
          await compressAudio(
            state.files[0],
            {
              format: state.audFormat,
              bitrate: state.audBitrate,
              sampleRate: state.audSampleRate,
              mono: state.audMono,
            },
            onProg,
          ),
        ];
      } else {
        items = [
          await cleanAudioNoise(
            state.files[0],
            {
              strength: state.cleanStrength,
              outputFormat: state.cleanOutFmt,
              highPass: state.cleanHighPass,
              removeHum: state.cleanHum,
              voiceBoost: state.cleanVoiceBoost,
            },
            onProg,
          ),
        ];
      }

      const totalOrig = items.reduce((a, r) => a + r.origSize, 0);
      const totalOut = items.reduce((a, r) => a + r.size, 0);
      state.results = { items, totalOrig, totalOut };
      state.abMode = 'out';
      state.progress = 1;
    } catch (err) {
      state.error = err?.message || String(err);
      state.progress = 0;
    } finally {
      state.busy = false;
      render();
    }
  }

  function wire() {
    if (wired) return;
    wired = true;

    root.addEventListener('click', async (e) => {
      const target = e.target;
      if (target.closest('[data-mact="home"]')) return hooks.onHome();
      if (target.closest('[data-mact="pdf"]')) return hooks.onPdfStudio();
      if (target.closest('[data-mact="theme"]')) {
        hooks.onTheme();
        render();
        return;
      }

      const tab = target.closest('[data-mtool]');
      if (tab && !state.busy) {
        const nextId = tab.dataset.mtool;
        if (nextId !== state.tool) {
          const prevFamily = state.tool.split('_')[1];
          const nextFamily = nextId.split('_')[1];
          state.tool = nextId;
          // Keep files when switching between Image Compress <-> Image Convert or Audio tools; clear across distinct media types.
          if (prevFamily !== nextFamily) state.files = [];
          revokeUrls();
          state.error = '';
          state.progress = 0;
          hooks.onToolChange?.(nextId);
          render();
        }
        return;
      }

      if (target.closest('#m-pick') || target.closest('#m-drop .m-drop-inner strong')) {
        root.querySelector('#m-file-in')?.click();
        return;
      }
      if (target.closest('#m-clear')) {
        setFiles([]);
        return;
      }
      if (target.closest('#m-run')) {
        await runActiveTool();
        return;
      }
      if (target.closest('#m-cancel')) {
        const { abortFFmpeg } = await import('./media/ffmpegClient.js');
        abortFFmpeg();
        state.busy = false;
        state.progress = 0;
        state.error = 'Cancelled locally.';
        render();
        return;
      }
      const ab = target.closest('[data-ab]');
      if (ab) {
        state.abMode = ab.dataset.ab;
        render();
        return;
      }
      const dl = target.closest('[data-dl]');
      if (dl && state.results) {
        const item = state.results.items[Number(dl.dataset.dl)];
        if (item) downloadBlob(item.blob, item.name);
        return;
      }
      if (target.closest('#m-dl-zip') && state.results) {
        const blob = await bundleImagesZip(state.results.items);
        downloadBlob(blob, 'mypdf-media-images.zip');
      }
    });

    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.id === 'm-file-in' && el.files?.length) {
        setFiles(el.files);
        return;
      }
      if (el.dataset.bind) {
        const k = el.dataset.bind;
        state[k] = el.type === 'range' ? Number(el.value) : el.value;
        if (k === 'imgPreset' && IMG_PRESETS[state.imgPreset]) {
          state.imgQuality = IMG_PRESETS[state.imgPreset].quality;
          state.imgMaxEdge = IMG_PRESETS[state.imgPreset].maxEdge;
        } else if (k === 'imgQuality' || k === 'imgMaxEdge') {
          state.imgPreset = 'custom';
        }
        render();
        return;
      }
      if (el.dataset.check) {
        state[el.dataset.check] = Boolean(el.checked);
      }
    });

    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.type === 'range' && el.dataset.bind) {
        state[el.dataset.bind] = Number(el.value);
        if (el.dataset.bind === 'imgQuality') state.imgPreset = 'custom';
        const valSpan = el.closest('.m-field')?.querySelector('.m-val');
        if (valSpan) valSpan.textContent = `${el.value}%`;
      }
    });

    root.addEventListener('dragover', (e) => {
      const drop = e.target.closest('#m-drop');
      if (!drop) return;
      e.preventDefault();
      drop.classList.add('drag');
    });

    root.addEventListener('dragleave', (e) => {
      const drop = e.target.closest('#m-drop');
      if (drop) drop.classList.remove('drag');
    });

    root.addEventListener('drop', (e) => {
      const drop = e.target.closest('#m-drop');
      if (!drop) return;
      e.preventDefault();
      drop.classList.remove('drag');
      if (e.dataTransfer?.files?.length) setFiles(e.dataTransfer.files);
    });
  }

  return {
    open(toolId) {
      if (toolId && MEDIA_TOOLS.some((t) => t.id === toolId)) state.tool = toolId;
      wire();
      render();
    },
    syncTheme() {
      if (wired && !root.hidden) render();
    },
  };
}
