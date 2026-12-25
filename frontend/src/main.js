import { PDFDocument, StandardFonts, rgb, degrees, PDFName } from 'pdf-lib';
import './styles.css';
import { ic } from './icons.js';
import { gl, D } from './artwork.js';
import { frame, ap, inv, canvas, numText, numPos } from './geometry.js';
import { openWithPdfJs } from './services/pdfjs.js';
import { officeToPdf, pdfToWord, converterIsRemote, converterHost } from './office.js';
import { askGemini, savedKey, keyKept, rememberKey } from './gemini.js';
import { MEDIA_TOOLS } from './media/common.js';

const svc = () => import('./services/clientPdfService.js');

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const uid = () => Math.random().toString(36).slice(2, 9),
  plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const DOT = ['#f2b705', '#3f8cff', '#ff7a45', '#b36bff', '#ff6fa8', '#6ec6ff'];

/* Nothing leaves the device without a yes. A converter on this computer needs none. */
const okToSend = (name) =>
  new Promise((res) => {
    if (!converterIsRemote) return res(true);
    const d = $('#ask');
    $('#askt').textContent = `Send "${name}" to ${converterHost}?`;
    d.returnValue = '';
    d.showModal();
    d.onclose = () => res(d.returnValue === 'yes');
  });

/* ---------- State: files hold bytes, S holds every edit and is replaced, never mutated ---------- */
const files = new Map(),
  baseCache = new Map(),
  imgs = new Map();
let S = { pages: [], wm: null, num: null, gray: false, q: 'original', clean: false, pw: '' };
let dirty = false,
  past = [],
  next = [],
  lastKey = '',
  lastT = 0,
  sel = new Set(),
  anchor = null,
  tool = 'organize',
  view = 'board',
  cur = 0,
  pick = null,
  cmpDoc = null;
const set = {
  imgq: 'balanced',
  imgpg: 'a4',
  htmlin: '',
  txtin: '',
  csvin: '',
  mode: 'text',
  text: 'Reviewed',
  size: 14,
  color: '#1d3fae',
  stamp: 'APPROVED',
  sig: null,
  sigW: 150,
  split: 'n',
  n: 2,
  ranges: '1-3, 4-6',
  fmt: 'pdf',
  lang: 'eng',
  ai: 'summary',
  to: 'Telugu',
};
function commit(patch, key = '') {
  const t = Date.now();
  if (!(key && key === lastKey && t - lastT < 1200)) {
    past.push(S);
    if (past.length > 80) past.shift();
  }
  lastKey = key;
  lastT = t;
  next = [];
  S = { ...S, ...patch };
  dirty = S.pages.length > 0;
  draw();
}
function step(a, b) {
  if (!a.length) return;
  b.push(S);
  S = a.pop();
  lastKey = '';
  pick = null;
  sel = new Set([...sel].filter((i) => S.pages.some((p) => p.id === i)));
  draw();
  panel();
}
const target = () => (sel.size ? S.pages.filter((p) => sel.has(p.id)) : S.pages);
const mapT = (f) => {
  const ids = new Set(target().map((p) => p.id));
  return S.pages.map((p) => (ids.has(p.id) ? f(p) : p));
};
const say = (m, ms = 4200) => {
  const t = $('#toast');
  t.textContent = m;
  t.hidden = false;
  clearTimeout(say.t);
  say.t = setTimeout(() => (t.hidden = true), ms);
};

/* Rendered pages are kept only up to a pixel budget, so a 500 page scan can't exhaust a phone's memory. */
const BUDGET = (navigator.deviceMemory || 4) <= 4 ? 24e6 : 70e6;
let held = 0;
async function base(p, scale) {
  const k = p.file + ':' + p.i,
    h = baseCache.get(k);
  if (h && h.scale >= scale * 0.98) {
    baseCache.delete(k);
    baseCache.set(k, h);
    return h.c;
  }
  const pg = await files.get(p.file).js.getPage(p.i + 1),
    vp = pg.getViewport({ scale, rotation: 0 }),
    c = canvas(vp.width, vp.height),
    x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: x, canvas: null, viewport: vp }).promise;
  pg.cleanup();
  const px = c.width * c.height,
    was = baseCache.get(k);
  if (px < BUDGET / 4 && (!was || was.scale < scale)) {
    if (was) {
      held -= was.px;
      baseCache.delete(k);
    }
    baseCache.set(k, { scale, c, px });
    held += px;
    for (const [q, v] of baseCache) {
      if (held <= BUDGET) break;
      baseCache.delete(q);
      held -= v.px;
    }
  }
  return c;
}
const image = (src) => {
  if (!imgs.has(src))
    imgs.set(
      src,
      new Promise((r, j) => {
        const i = new Image();
        i.onload = () => r(i);
        i.onerror = j;
        i.src = src;
      }),
    );
  return imgs.get(src);
};
const FONT = 'Helvetica, Arial, "Noto Sans", sans-serif';
/* One painter for thumbnails, the large view and flattened export, so what is seen is what is saved. */
async function paint(p, scale, idx, total, s = S) {
  const f = frame(p),
    b = await base(p, scale),
    c = canvas(f.w * scale, f.h * scale),
    x = c.getContext('2d');
  const im = await Promise.all((p.marks || []).map((m) => (m.src ? image(m.src) : null)));
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.scale(scale, scale);
  x.save();
  x.transform(...inv(f.m));
  x.drawImage(b, 0, 0, p.W, p.H);
  (p.marks || []).forEach((m, i) => {
    x.save();
    x.transform(...m.m);
    if (m.k === 'redact') {
      x.fillStyle = '#000';
      x.fillRect(m.x, m.y, m.w, m.h);
    }
    if (m.k === 'highlight') {
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = '#ffe64d';
      x.fillRect(m.x, m.y, m.w, m.h);
    }
    if (m.k === 'text' || m.k === 'stamp') {
      x.fillStyle = x.strokeStyle = m.color;
      x.font = (m.k === 'stamp' ? 'bold ' : '') + m.size + 'px ' + FONT;
      if (m.k === 'stamp') {
        x.lineWidth = 2;
        x.strokeRect(m.x, m.y, m.w, m.h);
        x.fillText(m.text, m.x + m.size * 0.6, m.y + m.h / 2 + m.size * 0.35);
      } else x.fillText(m.text, m.x, m.y + m.size * 0.85);
    }
    if (m.k === 'ink') {
      x.strokeStyle = m.color;
      x.lineWidth = 2;
      x.lineCap = x.lineJoin = 'round';
      x.beginPath();
      m.pts.forEach((q) => x.lineTo(m.x + q[0], m.y + q[1]));
      x.stroke();
    }
    if (im[i]) x.drawImage(im[i], m.x, m.y, m.w, m.h);
    x.restore();
  });
  x.restore();
  if (s.wm?.text) {
    const w = s.wm;
    x.save();
    x.globalAlpha = w.op / 100;
    x.fillStyle = w.color;
    x.translate(f.w / 2, f.h / 2);
    x.rotate((-w.ang * Math.PI) / 180);
    x.font = 'bold ' + w.size + 'px ' + FONT;
    x.textAlign = 'center';
    x.fillText(w.text, 0, w.size * 0.35);
    x.restore();
  }
  if (s.num) {
    const t = numText(s.num, idx, total),
      o = numPos(s.num, f);
    x.fillStyle = '#222';
    x.font = '11px ' + FONT;
    x.textAlign = o.a;
    x.fillText(t, o.x, o.y);
  }
  if (s.gray) {
    x.globalCompositeOperation = 'saturation';
    x.fillStyle = '#808080';
    x.fillRect(0, 0, f.w, f.h);
  }
  return c;
}
/* ---------- Opening files ---------- */
async function openPdf(name, bytes, password) {
  const id = uid(),
    js = await openWithPdfJs(bytes, password);
  let lib = null;
  if (!password)
    try {
      lib = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch {}
  const meta = await js.getMetadata().catch(() => ({ info: {} }));
  files.set(id, {
    id,
    name,
    js,
    lib,
    info: meta.info || {},
    size: bytes.length,
    color: DOT[files.size % DOT.length],
  });
  const out = [];
  for (let i = 0; i < js.numPages; i++) {
    const g = await js.getPage(i + 1),
      v = g.view;
    out.push({
      id: uid(),
      file: id,
      i,
      W: v[2] - v[0],
      H: v[3] - v[1],
      x0: v[0],
      y1: v[3],
      rot: ((g.rotate % 360) + 360) % 360,
      crop: null,
      marks: [],
    });
  }
  return { pages: out, lib };
}
const IMG_Q = {
  small: { max: 1100, q: 0.62 },
  balanced: { max: 1600, q: 0.78 },
  high: { max: 2400, q: 0.88 },
  original: { max: Infinity, q: 0.94 },
};
async function fromImage(file) {
  let src,
    revoke = null;
  if (typeof createImageBitmap === 'function') {
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      try {
        src = await createImageBitmap(file);
      } catch {}
    }
  }
  if (!src) {
    revoke = URL.createObjectURL(file);
    src = await image(revoke);
  }
  try {
    const preset = IMG_Q[set.imgq] || IMG_Q.balanced,
      w0 = src.naturalWidth || src.width,
      h0 = src.naturalHeight || src.height,
      k0 = preset.max < Infinity ? Math.min(1, preset.max / Math.max(w0, h0)) : 1,
      c = canvas(w0 * k0, h0 * k0),
      x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', preset.q)),
      jpg = blob ? await blob.arrayBuffer() : c.toDataURL('image/jpeg', preset.q),
      d = await PDFDocument.create(),
      j = await d.embedJpg(jpg),
      land = j.width > j.height,
      sz = set.imgpg === 'letter' ? [612, 792] : [595, 842],
      W = set.imgpg === 'fit' ? Math.max(36, Math.round(j.width * 0.75)) : land ? sz[1] : sz[0],
      H = set.imgpg === 'fit' ? Math.max(36, Math.round(j.height * 0.75)) : land ? sz[0] : sz[1],
      k = Math.min(W / j.width, H / j.height),
      p = d.addPage([W, H]);
    p.drawImage(j, {
      x: (W - j.width * k) / 2,
      y: (H - j.height * k) / 2,
      width: j.width * k,
      height: j.height * k,
    });
    return d.save({ useObjectStreams: true });
  } finally {
    src.close?.();
    if (revoke) URL.revokeObjectURL(revoke);
  }
}
async function fromText(text, kind) {
  const d = await PDFDocument.create(),
    fo = {
      r: await d.embedFont(StandardFonts.Helvetica),
      b: await d.embedFont(StandardFonts.HelveticaBold),
      m: await d.embedFont(StandardFonts.Courier),
    };
  let pg,
    y = 0;
  const mx = canvas(1, 1).getContext('2d'),
    line = async (t, s, f) => {
      if (y < 60 + s) {
        pg = d.addPage([595, 842]);
        y = 782;
      }
      y -= s;
      if (t) await put(d, pg, fo[f], t, s, 56, y, 0, rgb(0.1, 0.1, 0.1), 1, f === 'b');
      y -= s * 0.5;
    };
  for (let raw of text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n')) {
    let s = 11,
      f = kind === 'csv' ? 'm' : 'r';
    if (kind === 'csv')
      raw = raw
        .split(',')
        .map((c) => c.trim().slice(0, 16).padEnd(17))
        .join('');
    if (kind === 'md') {
      const h = /^(#{1,6})\s+(.*)/.exec(raw);
      if (h) {
        raw = h[2];
        s = [24, 19, 15, 13, 12, 12][h[1].length - 1];
        f = 'b';
      }
      raw = raw.replace(/^\s*[-*]\s+/, '-  ').replace(/\*\*|__|`/g, '');
    }
    if (kind === 'csv') s = 8;
    mx.font = `${s}px ${f === 'm' ? 'Courier New, monospace' : FONT}`;
    let cur = '';
    for (const w of kind === 'csv' ? [raw] : raw.split(' ')) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && mx.measureText(t).width > 475) {
        await line(cur, s, f);
        cur = w;
      } else cur = t;
    }
    await line(cur, s, f);
  }
  return d.save();
}
/* The page engine lays out Latin text beautifully; other scripts (Telugu, Hindi) go through the image-backed path so no letter is lost. */
async function textFile(f, ext) {
  let t = await f.text();
  const latin = !/[^\u0000-\u024f\u2000-\u22ff]/.test(t),
    asBytes = async (b) => new Uint8Array(await b.arrayBuffer());
  if (ext === 'htm') ext = 'html';
  if (latin || (ext === 'html' && latin)) {
    const s = await svc();
    if (ext === 'html') return asBytes(await s.clientHtmlToPdf(f));
    if (ext === 'md') return asBytes(await s.clientMarkdownToPdf(f));
    if (ext === 'csv') return asBytes(await s.clientCsvToPdf(f));
  }
  if (ext === 'html') {
    const d = new DOMParser().parseFromString(t, 'text/html');
    d.querySelectorAll('script,style,noscript').forEach((e) => e.remove());
    t = d.body.textContent.replace(/\n\s*\n+/g, '\n\n');
  }
  return fromText(t, ext);
}
async function add(list) {
  if (!list.length) return;
  go2('studio');
  let fresh = [];
  for (const f of list) {
    const ext = f.name.split('.').pop().toLowerCase();
    try {
      if (/^(docx?|pptx?|xlsx?)$/.test(ext)) {
        if (!(await okToSend(f.name))) continue;
        say('Converting ' + f.name, 60000);
        fresh.push(...(await openPdf(f.name, await officeToPdf(f))).pages);
        say(f.name + ' converted and added');
        continue;
      }
      say('Opening ' + f.name, 20000);
      const by = /^(jpe?g|png|webp|bmp)$/.test(ext)
        ? await fromImage(f)
        : /^(txt|md|csv|html?)$/.test(ext)
          ? await textFile(f, ext)
          : new Uint8Array(await f.arrayBuffer());
      const r = await openPdf(f.name, by);
      fresh.push(...r.pages);
      say(
        r.lib
          ? `${f.name} added, ${plural(r.pages.length, 'page')}`
          : `${f.name} was damaged. ${plural(r.pages.length, 'page')} recovered; they export as images.`,
      );
    } catch (e) {
      if (e?.name === 'PasswordException') {
        locked = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
        tool = 'unlock';
        $('#toast').hidden = true;
        panel();
        rail();
      } else {
        console.warn(e);
        say(
          e?.friendly
            ? e.message
            : `${f.name} can't be opened. Check that it is a PDF, image, text, Markdown, CSV or HTML file.`,
          7000,
        );
      }
    }
  }
  if (fresh.length) {
    const was = S.pages.length;
    if (!was) $('#name').value = list[0].name.replace(/\.[^.]+$/, '');
    commit({ pages: [...S.pages, ...fresh] });
    view = 'board';
    draw();
    if (!$('#panel').contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') panel();
  }
}
let locked = null;
function clearWorkspace() {
  for (const f of files.values()) {
    try {
      f.js?.loadingTask?.destroy?.();
      f.js?.cleanup?.();
    } catch {}
  }
  files.clear();
  baseCache.clear();
  held = 0;
  locked = null;
  cmpDoc = null;
  pick = null;
  sel.clear();
  anchor = null;
  past = [];
  next = [];
  lastKey = '';
  popOn = false;
  dirty = false;
  S = { pages: [], wm: null, num: null, gray: false, q: 'original', clean: false, pw: '' };
  view = 'board';
  if ($('#name')) $('#name').value = 'Untitled';
  const b = $('#board');
  if (b) b.innerHTML = '';
  draw();
  panel();
}

/* ---------- Export ---------- */
async function put(d, pg, font, t, size, x, y, ang, color, op = 1, bold) {
  let ok = true;
  try {
    font.encodeText(t);
  } catch {
    ok = false;
  }
  if (ok) return pg.drawText(t, { x, y, size, font, color, opacity: op, rotate: degrees(ang) });
  /* Scripts the built-in PDF fonts lack (Telugu, Hindi, the rupee sign) go in as a sharp image. */
  const k = 4,
    m = canvas(1, 1).getContext('2d');
  m.font = (bold ? 'bold ' : '') + size * k + 'px ' + FONT;
  const c = canvas(m.measureText(t).width + 4, size * k * 1.7),
    z = c.getContext('2d');
  z.font = m.font;
  z.fillStyle = `rgb(${color.red * 255},${color.green * 255},${color.blue * 255})`;
  z.fillText(t, 0, size * k * 1.2);
  const a = (ang * Math.PI) / 180;
  pg.drawImage(await d.embedPng(c.toDataURL()), {
    x: x + Math.sin(a) * size * 0.5,
    y: y - Math.cos(a) * size * 0.5,
    width: c.width / k,
    height: size * 1.7,
    opacity: op,
    rotate: degrees(ang),
  });
}
const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
const flat = (p) =>
  S.gray || S.q !== 'original' || !files.get(p.file).lib || p.marks.some((m) => m.k === 'redact');
async function build(pages, tick = () => {}, plain = false) {
  const keep = S;
  if (plain) S = { ...S, wm: null, num: null, gray: false, q: 'original', pw: '' };
  try {
    return await buildNow(pages, tick);
  } finally {
    if (plain) S = keep;
  }
}
async function buildNow(pages, tick) {
  const d = await PDFDocument.create(),
    R = await d.embedFont(StandardFonts.Helvetica),
    B = await d.embedFont(StandardFonts.HelveticaBold),
    tot = S.pages.length;
  /* Copy each file's pages together so shared fonts and images are stored once, not once per page. */
  const got = new Map(),
    rounds = [];
  for (const p of pages)
    if (!flat(p)) {
      let n = 0;
      while (rounds[n]?.some((q) => q.file === p.file && q.i === p.i)) n++;
      (rounds[n] ??= []).push(p);
    }
  for (const round of rounds)
    for (const id of new Set(round.map((p) => p.file))) {
      const g = round.filter((p) => p.file === id),
        c = await d.copyPages(
          files.get(id).lib,
          g.map((p) => p.i),
        );
      g.forEach((p, n) => got.set(p.id, c[n]));
    }
  for (const p of pages) {
    const i = S.pages.indexOf(p),
      f = frame(p);
    tick();
    await new Promise((r) => setTimeout(r));
    if (flat(p)) {
      const dpi = { original: 170, balanced: 130, small: 90 }[S.q],
        c = await paint(p, dpi / 72, i, tot),
        j = await d.embedJpg(c.toDataURL('image/jpeg', S.q === 'small' ? 0.6 : 0.82));
      d.addPage([f.w, f.h]).drawImage(j, { x: 0, y: 0, width: f.w, height: f.h });
      continue;
    }
    const g = got.get(p.id);
    d.addPage(g);
    g.setRotation(degrees(p.rot));
    if (p.crop) g.setCropBox(p.x0 + p.crop.x, p.y1 - p.crop.y - p.crop.h, p.crop.w, p.crop.h);
    if (S.clean) for (const k of ['Metadata', 'PieceInfo', 'LastModified']) g.node.delete(PDFName.of(k));
    const at = (m, u, v) => {
      const [x, y] = ap(m, u, v);
      return { x: p.x0 + x, y: p.y1 - y };
    };
    for (const m of p.marks) {
      const o = at(m.m, m.x, m.y + (m.h || 0)),
        rot = degrees(m.R);
      if (m.k === 'highlight')
        g.drawRectangle({
          ...o,
          width: m.w,
          height: m.h,
          color: hex('#ffe64d'),
          rotate: rot,
          blendMode: 'Multiply',
        });
      if (m.src) g.drawImage(await d.embedPng(m.src), { ...o, width: m.w, height: m.h, rotate: rot });
      if (m.k === 'text') {
        const a = at(m.m, m.x, m.y + m.size * 0.85);
        await put(d, g, R, m.text, m.size, a.x, a.y, m.R, hex(m.color));
      }
      const seg = (q, color) =>
        q
          .slice(1)
          .forEach((e, n) =>
            g.drawLine({
              start: at(m.m, m.x + q[n][0], m.y + q[n][1]),
              end: at(m.m, m.x + e[0], m.y + e[1]),
              thickness: 2,
              color: hex(color),
              lineCap: 1,
            }),
          );
      if (m.k === 'ink') seg(m.pts, m.color);
      if (m.k === 'stamp') {
        seg(
          [
            [0, 0],
            [m.w, 0],
            [m.w, m.h],
            [0, m.h],
            [0, 0],
          ],
          m.color,
        );
        const a = at(m.m, m.x + m.size * 0.6, m.y + m.h / 2 + m.size * 0.35);
        await put(d, g, B, m.text, m.size, a.x, a.y, m.R, hex(m.color), 1, true);
      }
    }
    const mm = canvas(1, 1).getContext('2d'),
      wid = (fo, t, s, b) => {
        try {
          return fo.widthOfTextAtSize(t, s);
        } catch {
          mm.font = (b ? 'bold ' : '') + s + 'px ' + FONT;
          return mm.measureText(t).width;
        }
      };
    if (S.wm?.text) {
      const w = S.wm,
        a = (w.ang * Math.PI) / 180,
        l = wid(B, w.text, w.size, true),
        q = at(
          f.m,
          f.w / 2 - (Math.cos(a) * l) / 2 + Math.sin(a) * w.size * 0.35,
          f.h / 2 + (Math.sin(a) * l) / 2 + Math.cos(a) * w.size * 0.35,
        );
      await put(d, g, B, w.text, w.size, q.x, q.y, p.rot + w.ang, hex(w.color), w.op / 100, true);
    }
    if (S.num) {
      const t = numText(S.num, i, tot),
        o = numPos(S.num, f),
        l = wid(R, t, 11),
        q = at(f.m, o.x - (o.a === 'center' ? l / 2 : o.a === 'right' ? l : 0), o.y);
      await put(d, g, R, t, 11, q.x, q.y, p.rot, rgb(0.13, 0.13, 0.13));
    }
  }
  const src = pages.length && files.get(pages[0].file).info;
  if (!S.clean) {
    d.setTitle($('#name').value);
    if (src?.Author) d.setAuthor(src.Author);
  } else {
    d.setProducer('');
    d.setCreator('');
  }
  const out = await d.save({ useObjectStreams: true });
  if (!S.pw) return out;
  const { encryptPDF } = await import('@pdfsmaller/pdf-encrypt');
  return encryptPDF(out, S.pw, { ownerPassword: S.pw, algorithm: 'AES-256' });
}
async function save(filename, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 9000);
  return true;
}
const fname = () => ($('#name').value.trim() || 'Document').replace(/[\\/:*?"<>|]/g, ' ');
const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
async function work(btn, job) {
  const was = btn.innerHTML;
  btn.disabled = true;
  const prog = (t) => (btn.textContent = t);
  try {
    await job(prog);
  } catch (e) {
    console.error(e);
    say('That did not finish. ' + (e?.message || 'Try again with fewer pages.'));
  }
  btn.disabled = false;
  btn.innerHTML = was;
}
async function runExport(prog) {
  const ps = S.pages,
    n = fname();
  let k = 0;
  const tick = () => prog(`Page ${++k} of ${ps.length}`);
  let blob, ext;
  if (set.fmt === 'pdf') {
    blob = new Blob([await build(ps, tick)], { type: 'application/pdf' });
    ext = '.pdf';
  } else if (set.fmt === 'txt') {
    blob = new Blob([await textOf(ps)], { type: 'text/plain' });
    ext = '.txt';
  } else if (set.fmt === 'md' || set.fmt === 'csv') {
    const s = await svc(),
      f = new Blob([await build(ps, tick, true)]),
      md = set.fmt === 'md',
      o = md ? (await s.clientPdfToMarkdown(f)).markdown : (await s.clientPdfToCsv(f)).csvText;
    if (!o) return say('No readable text found. If these pages are scans, use Read text first.');
    blob = new Blob([md ? '' : '\ufeff', o], { type: md ? 'text/markdown' : 'text/csv' });
    ext = '.' + set.fmt;
  } else if (set.fmt === 'docx') {
    if (!(await okToSend(n))) return;
    const b = await build(ps, tick, true);
    prog('Converting');
    blob = await pdfToWord(new File([b], n + '.pdf', { type: 'application/pdf' }));
    ext = '.docx';
  } else {
    const JSZip = (await import('jszip')).default,
      z = new JSZip(),
      t = set.fmt === 'png' ? 'image/png' : 'image/jpeg';
    for (const p of ps) {
      tick();
      const c = await paint(p, 2, k - 1, ps.length);
      z.file(`${n} ${String(k).padStart(2, '0')}.${set.fmt}`, await new Promise((r) => c.toBlob(r, t, 0.9)));
    }
    blob = await z.generateAsync({ type: 'blob' });
    ext = '.zip';
  }
  if (await save(n + ext, blob)) {
    dirty = false;
    say(`Exported ${n + ext}, ${kb(blob.size)}`);
  }
}
async function runSplit(prog) {
  const P = S.pages;
  let g = [];
  if (set.split === 'sel') g = [P.filter((p) => sel.has(p.id))];
  else if (set.split === 'each') g = P.map((p) => [p]);
  else if (set.split === 'n') {
    const n = Math.max(1, +set.n || 1);
    for (let i = 0; i < P.length; i += n) g.push(P.slice(i, i + n));
  } else
    g = set.ranges.split(',').map((r) => {
      const [a, b = a] = r.split('-').map((v) => parseInt(v));
      return a ? P.slice(a - 1, b) : [];
    });
  g = g.filter((x) => x.length);
  if (!g.length)
    return say(
      set.split === 'sel'
        ? 'Select the pages to extract first.'
        : 'No pages match. Write ranges like 1-3, 5, 7-8.',
    );
  const n = fname(),
    o = [];
  for (const x of g) {
    prog(`File ${o.length + 1} of ${g.length}`);
    o.push(await build(x));
  }
  if (o.length === 1) {
    if (await save(n + ' extract.pdf', new Blob([o[0]], { type: 'application/pdf' }))) say('Exported 1 file');
  } else {
    const JSZip = (await import('jszip')).default,
      z = new JSZip();
    o.forEach((b, i) => z.file(`${n} part ${i + 1}.pdf`, b));
    if (await save(n + ' split.zip', await z.generateAsync({ type: 'blob' })))
      say(`Exported ${o.length} files in one zip`);
  }
}
async function textOf(ps) {
  const o = [];
  for (const p of ps) {
    const g = await files.get(p.file).js.getPage(p.i + 1),
      t = await g.getTextContent();
    /* Never leak text that sits under a redaction. */
    const red = p.marks
      .filter((m) => m.k === 'redact')
      .map((m) => {
        const a = ap(m.m, m.x, m.y),
          b = ap(m.m, m.x + m.w, m.y + m.h);
        return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      });
    o.push(
      t.items
        .filter((i) => {
          const x = i.transform[4] - p.x0,
            y = p.y1 - i.transform[5],
            w = i.width || 1,
            h = i.height || 8;
          return !red.some((r) => x < r[2] && x + w > r[0] && y - h < r[3] && y + 2 > r[1]);
        })
        .map((i) => i.str + (i.hasEOL ? '\n' : ''))
        .join('')
        .trim(),
    );
  }
  return o.join('\n\n');
}
async function readPages(ps, prog) {
  const out = [],
    scans = [];
  for (const p of ps) {
    const t = await textOf([p]);
    out.push(t);
    if (t.replace(/\s/g, '').length < 12) scans.push(p);
  }
  if (scans.length) {
    const { createReader } = await import('./ocr.js');
    prog('Loading the reader');
    const rd = await createReader(set.lang);
    try {
      let n = 0;
      for (const p of scans) {
        prog(`Scan ${++n} of ${scans.length}`);
        out[ps.indexOf(p)] =
          (await rd.read(
            await paint(p, Math.min(3, 3200 / Math.max(p.W, p.H)), S.pages.indexOf(p), S.pages.length, {}),
          )) || out[ps.indexOf(p)];
      }
    } finally {
      await rd.close();
    }
  }
  return out
    .map((t, i) => (ps.length > 1 ? `Page ${S.pages.indexOf(ps[i]) + 1}\n${t}` : t))
    .join('\n\n')
    .trim();
}
async function findRedact(q) {
  const pats = q
    ? [new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')]
    : [
        /[\w.+-]+@[\w-]+\.[\w.]+/,
        /(\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/,
        /\b\d{4}\s?\d{4}\s?\d{4}\b/,
        /\b[A-Z]{5}\d{4}[A-Z]\b/,
      ];
  let n = 0;
  const out = new Map();
  for (const p of target()) {
    const t = await (await files.get(p.file).js.getPage(p.i + 1)).getTextContent(),
      a = [];
    for (const i of t.items)
      if (pats.some((r) => r.test(i.str))) {
        n++;
        const h = i.height || 10;
        a.push({
          id: uid(),
          k: 'redact',
          m: [1, 0, 0, 1, 0, 0],
          R: 0,
          x: i.transform[4] - p.x0 - 2,
          y: p.y1 - i.transform[5] - h,
          w: i.width + 4,
          h: h * 1.35,
        });
      }
    if (a.length) out.set(p.id, a);
  }
  if (!n)
    return say(
      q
        ? `"${q}" isn't in the readable text. Scanned pages need boxes drawn by hand.`
        : 'No emails, phone numbers, Aadhaar or PAN patterns found.',
    );
  commit({
    pages: S.pages.map((p) => (out.has(p.id) ? { ...p, marks: [...p.marks, ...out.get(p.id)] } : p)),
  });
  say(
    `${plural(n, 'line')} covered on ${plural(out.size, 'page')}. Check each page before you export.`,
    6000,
  );
}

/* ---------- Tools ---------- */
const opts = (key, list, row) =>
  `<div class="opts ${row ? 'row' : ''}" data-set="${key}">${list.map(([v, t, s]) => `<button data-v="${v}" aria-pressed="${String(key === 'q' ? S.q : set[key]) === String(v)}">${t}${s ? `<small>${s}</small>` : ''}</button>`).join('')}</div>`;
const go = (act, t, c = '') => `<button class="go ${c}" data-act="${act}">${t}</button>`;
const scope = '<p class="ink scope"></p>',
  rng = (id, l, a, b, v, u = '') =>
    `<label for="${id}"><span>${l} <output>${v}${u}</output></span><input type="range" id="${id}" min="${a}" max="${b}" value="${v}" data-u="${u}"></label>`;
const wm = () => S.wm || { text: 'CONFIDENTIAL', size: 64, ang: 45, op: 18, color: '#dc2626' },
  nm = () => S.num || { fmt: 'of', pos: 'bottom-center', start: 1, prefix: 'DOC-' };
const sizes = [
  ['original', 'Original', 'Text stays selectable'],
  ['balanced', 'Balanced', '130 dpi, good for email'],
  ['small', 'Smallest', '90 dpi, for upload limits'],
];
const T = [
  [
    'Create',
    [
      [
        'img2pdf',
        'Images to PDF',
        'image',
        'jpg jpeg png webp bmp photo picture convert a4',
        () =>
          `<p>Add JPG, PNG or WebP photos. Smart Document shrinks 40 MB photo batches down to ~2–3 MB automatically.</p>` +
          opts('imgq', [
            ['balanced', 'Smart Document (Recommended)', '1600px, ~90% smaller'],
            ['small', 'Compact', '1100px, smallest upload'],
            ['high', 'HD Print', '2400px photo detail'],
            ['original', 'Original Pixels', 'Zero downscaling'],
          ]) +
          opts(
            'imgpg',
            [
              ['a4', 'A4'],
              ['letter', 'Letter'],
              ['fit', 'Fit Image'],
            ],
            1,
          ) +
          go('pickimg', ic('image') + 'Choose JPG / PNG photos', 'red'),
      ],
      [
        'office2pdf',
        'Word, PPT & Excel',
        'file-text',
        'docx doc pptx ppt xlsx xls powerpoint office convert',
        () =>
          `<p>Convert Microsoft Word (.docx), PowerPoint (.pptx) or Excel (.xlsx) decks directly into PDF pages.</p>${go('pickoffice', ic('file-text') + 'Choose Word / PPT / Excel', 'red')}<p>Requires the local MyPDF Python converter (<code style="font-size:13px">start.ps1</code>) or hosted backend URL.</p>`,
      ],
      [
        'html2pdf',
        'HTML to PDF',
        'code',
        'html htm webpage code markup convert',
        () =>
          go('pickhtml', ic('code') + 'Upload .html file', 'alt') +
          `<label for="htmlin">Or paste HTML markup<textarea id="htmlin" placeholder="<h1>Report</h1>&#10;<p>Paste HTML here...</p>">${esc(set.htmlin)}</textarea></label>` +
          go('mkhtml', 'Convert HTML to PDF', 'red'),
      ],
      [
        'text2pdf',
        'Text & Markdown',
        'type',
        'txt md markdown notes unicode plain text',
        () =>
          go('picktxt', ic('file-text') + 'Upload .txt or .md file', 'alt') +
          `<label for="txtin">Or type / paste text or Markdown<textarea id="txtin" placeholder="# Heading&#10;&#10;Write notes in any script (English, Telugu, Hindi)...">${esc(set.txtin)}</textarea></label>` +
          go('mktxt', 'Convert Notes to PDF', 'red'),
      ],
      [
        'csv2pdf',
        'CSV Table to PDF',
        'table',
        'csv spreadsheet table data rows',
        () =>
          go('pickcsv', ic('table') + 'Upload .csv file', 'alt') +
          `<label for="csvin">Or paste CSV rows<textarea id="csvin" placeholder="Item,Qty,Amount&#10;Notebook,2,240">${esc(set.csvin)}</textarea></label>` +
          go('mkcsv', 'Convert CSV to PDF', 'red'),
      ],
      [
        'pdf2other',
        'PDF to Word / Images',
        'download',
        'pdf to jpg png docx markdown csv txt extract convert',
        () =>
          `<p>${S.pages.length ? 'Choose an output format to export your open PDF right now:' : 'Open a PDF first, then convert it into JPG, PNG, Markdown, CSV, Text or Word:'}</p>` +
          `<div class="two">${go('exp_jpg', 'JPG Images', 'alt')}${go('exp_png', 'PNG Images', 'alt')}</div>` +
          `<div class="two">${go('exp_md', 'Markdown', 'alt')}${go('exp_csv', 'CSV Table', 'alt')}</div>` +
          `<div class="two">${go('exp_txt', 'Clean Text', 'alt')}${go('exp_docx', 'Word (.docx)', 'alt')}</div>` +
          (S.pages.length ? '' : go('pick', 'Choose PDF file', 'red')),
      ],
    ],
  ],
  [
    'Arrange',
    [
      [
        'organize',
        'Merge and order',
        'layout-grid',
        'merge combine reorder add join',
        () =>
          `<p>Drag pages to reorder them. Click to select, hold Shift for a range, double-click to open.</p><div>${[
            ...new Set(S.pages.map((p) => p.file)),
          ]
            .map((id, i, a) => {
              const f = files.get(id);
              return `<div class="li"><i style="background:${f.color}"></i><span>${esc(f.name)}</span><button class="ib" data-mv="${id}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Move ${esc(f.name)} earlier">${ic('chevron-left')}</button><button class="ib" data-mv="${id}" data-d="1" ${i < a.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(f.name)} later">${ic('chevron-right')}</button><button class="ib" data-rmf="${id}" aria-label="Remove ${esc(f.name)}">${ic('x')}</button></div>`;
            })
            .join('')}</div>${go('pick', ic('plus') + 'Add files to merge', 'alt')}`,
      ],
      [
        'split',
        'Split',
        'scissors',
        'separate ranges zip',
        () =>
          opts('split', [
            ['n', 'Every few pages'],
            ['ranges', 'Page ranges'],
            ['each', 'One file per page'],
            ['sel', 'Only the selected pages'],
          ]) +
          (set.split === 'n'
            ? `<label for="n">Pages in each file<input id="n" type="number" min="1" value="${esc(set.n)}"></label>`
            : set.split === 'ranges'
              ? `<label for="ranges">Ranges, one file each<input id="ranges" value="${esc(set.ranges)}"></label>`
              : '') +
          go('split', 'Split and export'),
      ],
      [
        'rotate',
        'Rotate',
        'rotate-cw',
        'turn sideways landscape',
        () =>
          scope +
          `<div class="two">${go('rotL', 'Left', 'alt')}${go('rotR', 'Right', 'alt')}</div>${go('rot2', 'Upside down', 'alt')}`,
      ],
      [
        'remove',
        'Remove',
        'trash-2',
        'delete strip',
        () =>
          `<p>Select the pages you don't need. Undo brings them back.</p>${go('del', 'Remove selected pages')}`,
      ],
    ],
  ],
  [
    'Edit',
    [
      [
        'sign',
        'Sign',
        'pen-tool',
        'signature esign',
        () =>
          `<p>Draw your signature, then click the page where it goes. Drag to move it.</p><canvas id="pad" aria-label="Signature pad"></canvas><div class="two">${go('padclear', 'Clear', 'alt')}${go('sigup', 'Use an image', 'alt')}</div><label for="sigt">Or type it<input id="sigt" placeholder="Your name"></label>${rng('sigW', 'Width', 60, 320, set.sigW, ' pt')}`,
        1,
      ],
      [
        'edit',
        'Text and marks',
        'type',
        'text highlight stamp draw ink',
        () =>
          opts(
            'mode',
            [
              ['text', 'Text'],
              ['highlight', 'Highlight'],
            ],
            1,
          ) +
          opts(
            'mode',
            [
              ['ink', 'Draw'],
              ['stamp', 'Stamp'],
            ],
            1,
          ) +
          (set.mode === 'text'
            ? `<label for="text">Text<input id="text" value="${esc(set.text)}"></label>${rng('size', 'Size', 8, 48, set.size, ' pt')}`
            : set.mode === 'stamp'
              ? `<label for="stamp">Stamp<select id="stamp">${['APPROVED', 'PAID', 'DRAFT', 'RECEIVED', 'URGENT'].map((s) => `<option ${s === set.stamp ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`
              : '') +
          (set.mode === 'highlight'
            ? ''
            : `<label for="color">Colour<input type="color" id="color" value="${set.color}"></label>`) +
          `<p>${{ text: 'Click the page to place the text.', highlight: 'Drag across the words to mark.', ink: 'Draw straight onto the page.', stamp: 'Click the page to stamp it.' }[set.mode]} Click a mark to move it, or press Delete to remove it.</p>`,
        1,
      ],
      [
        'crop',
        'Crop',
        'crop',
        'trim margins',
        () =>
          `<p>Drag a box on the page, or trim the same amount from every side.</p>${scope}${rng('trim', 'Trim all sides', 0, 20, 0, '%')}${go('uncrop', 'Reset crop', 'alt')}`,
        1,
      ],
      [
        'numbers',
        'Page numbers',
        'hash',
        'pagination bates',
        () => {
          const n = nm();
          return `<label class="ck"><input type="checkbox" id="numon" ${S.num ? 'checked' : ''}>Show page numbers</label><label for="nfmt">Format<select id="nfmt">${[
            ['n', '1'],
            ['of', 'Page 1 of 8'],
            ['bates', 'Bates, DOC-000001'],
          ]
            .map((o) => `<option value="${o[0]}" ${o[0] === n.fmt ? 'selected' : ''}>${o[1]}</option>`)
            .join(
              '',
            )}</select></label><label for="npos">Position<select id="npos">${['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].map((o) => `<option value="${o}" ${o === n.pos ? 'selected' : ''}>${o[0].toUpperCase() + o.slice(1).replace('-', ' ')}</option>`).join('')}</select></label><div class="two"><label for="nstart">Start at<input type="number" id="nstart" min="0" value="${n.start}"></label><label for="npre">Bates prefix<input id="npre" value="${esc(n.prefix)}"></label></div>`;
        },
      ],
      [
        'watermark',
        'Watermark',
        'stamp',
        'stamp confidential draft',
        () => {
          const w = wm();
          return `<label class="ck"><input type="checkbox" id="wmon" ${S.wm ? 'checked' : ''}>Show watermark</label><label for="wt">Text<input id="wt" value="${esc(w.text)}"></label>${rng('ws', 'Size', 16, 140, w.size, ' pt')}${rng('wa', 'Angle', -90, 90, w.ang, '°')}${rng('wo', 'Opacity', 5, 100, w.op, '%')}<label for="wc">Colour<input type="color" id="wc" value="${w.color}"></label>`;
        },
      ],
    ],
  ],
  [
    'Shrink',
    [
      [
        'compress',
        'Compress',
        'shrink',
        'reduce size optimize',
        () =>
          opts('q', sizes) +
          `<p>Balanced and Smallest turn pages into images, so their text can no longer be selected.</p>${go('est', 'Check the size', 'alt')}`,
      ],
      [
        'gray',
        'Grayscale',
        'sun',
        'ink saver black white print',
        () =>
          `<p>Drops the colour to save printer ink. Pages export as images.</p><label class="ck"><input type="checkbox" id="gray" ${S.gray ? 'checked' : ''}>Make all pages grayscale</label>`,
      ],
    ],
  ],
  [
    'Protect',
    [
      [
        'redact',
        'Redact',
        'eraser',
        'black out hide pii aadhaar pan',
        () =>
          `<p>Drag boxes over anything private. On export the page is flattened, so nothing stays underneath.</p><label for="rq">Find and cover a word<input id="rq" placeholder="Name, account, address"></label>${go('rfind', 'Cover matches')}${go('rpii', 'Cover emails, phones, Aadhaar, PAN', 'alt')}`,
        1,
      ],
      [
        'protect',
        'Password',
        'lock',
        'encrypt aes',
        () =>
          `<p>The exported PDF asks for this password. If it is lost, the file can't be opened.</p><label for="pw">Password<input id="pw" type="password" autocomplete="new-password" value="${esc(S.pw)}"></label><p id="pws">${S.pw ? 'Password is on for the next export.' : 'No password set.'}</p>`,
      ],
      [
        'unlock',
        'Unlock',
        'lock-open',
        'remove password decrypt',
        () =>
          locked
            ? `<p class="ink">${esc(locked.name)} is locked. Enter its password to add the pages here.</p><label for="upw">Password<input id="upw" type="password" autocomplete="off"></label>${go('unlock', 'Unlock and add')}`
            : `<p>Open a locked PDF that you have the password for. The copy you export won't ask for it.</p>${go('pick', 'Choose a locked PDF')}`,
      ],
      [
        'clean',
        'Hidden info',
        'shield-check',
        'sanitize metadata privacy',
        () =>
          `<p>Leaves out the author, title, editing software and page history stored inside the file.</p><label class="ck"><input type="checkbox" id="clean" ${S.clean ? 'checked' : ''}>Remove hidden info on export</label>`,
      ],
    ],
  ],
  [
    'Read',
    [
      [
        'info',
        'File details',
        'info',
        'inspect metadata properties',
        () => {
          const p = target()[0];
          if (!p) return '<p>Add a file to see its details.</p>';
          const f = files.get(p.file),
            d = (s) => {
              const m = /D:(\d{4})(\d\d)(\d\d)/.exec(s || '');
              return m ? `${m[3]}/${m[2]}/${m[1]}` : 'Not recorded';
            };
          return `<dl>${[
            ['File', f.name],
            ['Size', kb(f.size)],
            ['Pages', f.js.numPages],
            ['Title', f.info.Title || 'Not recorded'],
            ['Author', f.info.Author || 'Not recorded'],
            ['Made with', f.info.Producer || 'Not recorded'],
            ['Created', d(f.info.CreationDate)],
            ['PDF version', f.info.PDFFormatVersion || 'Unknown'],
          ]
            .map((r) => `<div><dt>${r[0]}</dt><dd>${esc(r[1])}</dd></div>`)
            .join('')}</dl>`;
        },
      ],
      [
        'compare',
        'Compare',
        'git-compare',
        'diff difference versions',
        () =>
          `<p>Choose another version. Pages are matched in order and every changed spot turns red.</p>${go('cmp', 'Choose the other PDF')}${cmpDoc ? go('board', 'Back to pages', 'alt') : ''}`,
      ],
      [
        'repair',
        'Repair',
        'wrench',
        'fix broken damaged corrupt',
        () =>
          `<p>Drop in a PDF that won't open elsewhere. Its page index is rebuilt and every readable page is recovered.</p>${go('pick', 'Choose a damaged PDF')}`,
      ],
      [
        'read',
        'Read text',
        'scan-text',
        'ocr extract copy scanned',
        () =>
          `${scope}<label for="lang">Language, for scans<select id="lang">${[
            ['eng', 'English'],
            ['hin', 'Hindi'],
            ['tel', 'Telugu'],
            ['spa', 'Spanish'],
            ['fra', 'French'],
            ['deu', 'German'],
            ['ita', 'Italian'],
          ]
            .map((l) => `<option value="${l[0]}" ${l[0] === set.lang ? 'selected' : ''}>${l[1]}</option>`)
            .join(
              '',
            )}</select></label>${go('read', 'Read the text')}<textarea id="out" aria-label="Text found" hidden readonly></textarea><div class="two" id="copy" hidden>${go('copy', 'Copy', 'alt')}${go('savetxt', 'Save as .txt', 'alt')}</div>`,
      ],
      [
        'ai',
        'Ask AI',
        'sparkles',
        'gemini summary chat table translate',
        () =>
          opts('ai', [
            ['summary', 'Summarise'],
            ['chat', 'Ask a question'],
            ['tables', 'Pull out tables'],
            ['translate', 'Translate'],
          ]) +
          (set.ai === 'chat'
            ? '<label for="aq">Question<input id="aq" placeholder="What does page 3 conclude?"></label>'
            : set.ai === 'translate'
              ? `<label for="to">Into<select id="to">${['Telugu', 'Hindi', 'Tamil', 'Kannada', 'Marathi', 'Bengali', 'English', 'Spanish', 'French', 'German'].map((l) => `<option ${l === set.to ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`
              : '') +
          `<p>Sends the text of ${sel.size ? 'the selected pages' : 'every page'} to Google. Redacted parts are left out.</p><label for="key"><span>Gemini key <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Get a free key</a></span><input id="key" type="password" autocomplete="off" value="${esc(savedKey())}"></label><label class="ck"><input type="checkbox" id="keep" ${keyKept() ? 'checked' : ''}>Remember on this device</label>${go('ai', 'Send to Gemini')}<textarea id="out" aria-label="Answer" hidden readonly></textarea><div class="two" id="copy" hidden>${go('copy', 'Copy', 'alt')}${go('savetxt', 'Save as .txt', 'alt')}</div>`,
      ],
    ],
  ],
];
const all = T.flatMap((g) => g[1]),
  SAVE = [
    'save',
    'Export',
    'download',
    'save download pdf jpg png convert word',
    () => {
      const ch = changes();
      return `<div>${opts(
        'fmt',
        [
          ['pdf', 'PDF'],
          ['jpg', 'JPG'],
          ['png', 'PNG'],
          ['docx', 'Word'],
        ],
        1,
      )}${opts(
        'fmt',
        [
          ['txt', 'Text'],
          ['md', 'Markdown'],
          ['csv', 'CSV'],
        ],
        1,
      )}</div>${set.fmt === 'pdf' ? opts('q', sizes) : `<p>${{ txt: 'The readable text of every page, in one file.', md: 'Headings and paragraphs, ready for notes or a README.', csv: 'Rows and columns found on the pages. Best for simple tables.', docx: 'Needs the MyPDF converter running. See the README.' }[set.fmt] || 'One image per page, in a zip.'}</p>`}${ch.length ? `<div>${ch.map((c) => `<div class="li"><span>${c[0]}</span><button class="ib" data-off="${c[1]}" aria-label="Remove ${c[0]}">${ic('x')}</button></div>`).join('')}</div>` : ''}${go('export', 'Export ' + plural(S.pages.length, 'page'), 'red')}`;
    },
  ];
const changes = () =>
  [
    S.wm && ['Watermark', 'wm'],
    S.num && ['Page numbers', 'num'],
    S.gray && ['Grayscale', 'gray'],
    S.clean && ['Hidden info removed', 'clean'],
    S.pw && ['Password', 'pw'],
  ].filter(Boolean);
const def = () => all.find((t) => t[0] === tool);
let popOn = false;

const groupOf = (id) => T.find((g) => g[1].some((t) => t[0] === id));

/* ---------- Drawing the interface ---------- */
function rail() {
  const g = groupOf(tool);
  $('#rail').innerHTML = T.map(
    (x) =>
      `<button data-group="${x[0]}" aria-pressed="${x === g}">${gl({ Create: 'create', Arrange: 'organize', Edit: 'edit', Shrink: 'compress', Protect: 'protect', Read: 'read' }[x[0]])}${x[0]}</button>`,
  ).join('');
  $('#kit').innerHTML = g[1]
    .map((t) => `<button data-tool="${t[0]}" aria-pressed="${t[0] === tool}">${gl(t[0])}${t[1]}</button>`)
    .join('');
}
const head = (t, a) =>
  `<div class="hd"><h2>${t}</h2><button class="ib" data-act="${a}" aria-label="Close">${ic('x')}</button></div>`;
function panel() {
  const d = def();
  $('#panel').innerHTML = head(d[1], 'shut') + d[4]();
  if (tool === 'sign') pad();
  pop();
  status();
}
function pop() {
  const p = $('#pop');
  p.hidden = !popOn;
  if (popOn) p.innerHTML = head('Export', 'unpop') + SAVE[4]();
}
function status() {
  const n = target().length;
  $$('.scope').forEach(
    (e) =>
      (e.textContent = sel.size
        ? `Applies to ${plural(n, 'selected page')}`
        : `Applies to all ${plural(n, 'page')}`),
  );
  const w = $('#where2'),
    out = tool === 'ai';
  w.className = out ? 'out' : '';
  w.innerHTML =
    ic(out ? 'cloud' : 'monitor') +
    (out ? 'This tool sends text to Google' : 'Your files stay on this device');
}
const EMPTY = {
  img2pdf: 'Drop JPG, PNG or WebP photos',
  office2pdf: 'Drop Word, PowerPoint or Excel files',
  html2pdf: 'Drop an .html file or paste HTML in the tool panel',
  text2pdf: 'Drop .txt / .md notes or write in the tool panel',
  csv2pdf: 'Drop a .csv file or paste table rows in the tool panel',
  pdf2other: 'Drop a PDF to export to JPG, Word, Markdown or CSV',
  organize: 'Drop files to merge',
  split: 'Drop a PDF to split',
  sign: 'Drop a PDF to sign',
  compress: 'Drop a PDF to shrink',
  redact: 'Drop a PDF to redact',
  protect: 'Drop a PDF to lock',
  unlock: 'Drop a locked PDF',
  repair: 'Drop a broken PDF',
  crop: 'Drop a PDF to crop',
  edit: 'Drop a PDF to mark up',
};
let gen = 0;
async function draw() {
  const g = ++gen,
    P = S.pages,
    ids = [...new Set(P.map((p) => p.file))];
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !next.length;
  $('#export').disabled = !P.length;
  $('#files').hidden = !P.length;
  $('#files').innerHTML =
    `<div class="fchips">${ids
      .map((id) => {
        const f = files.get(id);
        return `<button data-file="${id}" title="Select its pages"><i style="background:${f.color}"></i><span>${esc(f.name)}</span><small>${P.filter((p) => p.file === id).length}</small></button>`;
      })
      .join('')}</div><div class="factions"><button class="add" data-act="pick">${ic('plus')}Add</button><button class="add" data-act="clearall" title="Close all files">${ic('x')}Clear</button><button class="add m-tool" data-act="togglepanel" title="Show or hide tool options">${ic('sliders')}Tools</button><input type="range" id="zoom" min="110" max="340" value="${zoom}" aria-label="Page size" ${view === 'board' ? '' : 'hidden'}></div>`;
  if (!P.length) view = 'board';
  $('#empty').hidden = !!P.length;
  if (!P.length) {
    $('#eg').innerHTML = gl(tool);
    $('#et').textContent = EMPTY[tool] || 'Drop a PDF to start';
  }
  $('#board').hidden = !P.length || view !== 'board';
  $('#one').hidden = view !== 'one';
  $('#cmp').hidden = view !== 'cmp';
  bar();
  status();
  pop();
  if (tool === 'organize' || tool === 'info')
    if (!$('#panel').contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') panel();
  if (view === 'one') {
    strip();
    return big();
  }
  if (view !== 'board') return;
  const B = $('#board'),
    old = new Map([...B.children].map((e) => [e.dataset.id, e]));
  P.forEach((p, i) => {
    let e = old.get(p.id);
    if (!e) {
      e = document.createElement('div');
      e.className = 'pg';
      e.dataset.id = p.id;
      e.draggable = true;
      e.innerHTML = `<button class="sheet"><canvas></canvas></button><div class="q"><button data-q="rot" aria-label="Rotate page">${ic('rotate-cw')}</button><button data-q="open" aria-label="Open page">${ic('search')}</button><button data-q="del" aria-label="Remove page">${ic('trash-2')}</button></div><p><i style="background:${files.get(p.file).color}"></i><span></span></p>`;
      const f = frame(p),
        c = e.querySelector('canvas');
      c.width = f.w / 2;
      c.height = f.h / 2;
      fit(c);
    }
    old.delete(p.id);
    e.querySelector('span').textContent = i + 1;
    e.querySelector('.sheet').setAttribute('aria-label', 'Page ' + (i + 1));
    mark(e);
    if (B.children[i] !== e) B.insertBefore(e, B.children[i] || null);
  });
  old.forEach((e) => e.remove());
  for (const e of B.children) eye.observe(e);
  near.forEach((e) => (e.isConnected ? queue.add(e) : near.delete(e)));
  pump();
}
/* Only pages near the screen are painted, a few at a time. */
const near = new Set(),
  queue = new Set();
let busy = 0;
const eye = new IntersectionObserver(
  (L) => {
    for (const x of L)
      if (x.isIntersecting) {
        near.add(x.target);
        queue.add(x.target);
      } else {
        near.delete(x.target);
        queue.delete(x.target);
      }
    pump();
  },
  { root: $('#board'), rootMargin: '500px' },
);
async function pump() {
  while (busy < 2 && queue.size) {
    const e = queue.values().next().value;
    queue.delete(e);
    busy++;
    thumb(e)
      .catch((x) => console.warn(x))
      .finally(() => {
        busy--;
        pump();
      });
  }
}
async function thumb(e) {
  const i = S.pages.findIndex((p) => p.id === e.dataset.id),
    p = S.pages[i];
  if (!p) return;
  const key = JSON.stringify([
    p.rot,
    p.crop,
    p.marks.map((m) => [m.id, m.x, m.y, m.w, m.text, m.color, m.size]),
    S.wm,
    S.num && [S.num, i, S.pages.length],
    S.gray,
    zoom > 200,
  ]);
  if (e._k === key) return;
  const f = frame(p),
    c = await paint(p, (zoom > 200 ? 640 : 400) / Math.max(f.w, f.h), i, S.pages.length),
    t = e.querySelector('canvas');
  t.width = c.width;
  t.height = c.height;
  t.getContext('2d').drawImage(c, 0, 0);
  e._k = key;
  fit(t);
}
const fit = (t) => {
  const r = t.width / t.height;
  t.parentElement.style.width = r > 1 ? '100%' : Math.min(100, r * 132) + '%';
};
const mark = (e) => {
  const on = sel.has(e.dataset.id);
  e.classList.toggle('on', on);
  e.querySelector('.sheet').setAttribute('aria-pressed', on);
};
function bar() {
  const b = $('#bar');
  b.hidden = !sel.size || view !== 'board';
  if (!b.hidden)
    b.innerHTML =
      `<b>${sel.size} selected</b>` +
      [
        ['left', 'chevron-left', 'Move earlier'],
        ['right', 'chevron-right', 'Move later'],
        ['rotR', 'rotate-cw', 'Rotate'],
        ['dup', 'copy', 'Duplicate'],
        ['del', 'trash-2', 'Remove'],
        ['none', 'x', 'Clear selection'],
      ]
        .map(
          (a) =>
            `<button class="ib" data-act="${a[0]}" aria-label="${a[2]}" title="${a[2]}">${ic(a[1])}</button>`,
        )
        .join('');
}
function reselect() {
  $$('.pg').forEach(mark);
  bar();
  status();
  if (tool === 'info') panel();
}
let zoom = 190,
  bigScale = 1,
  live = null,
  bg = 0,
  bigBase = null;
let sg = 0;
async function strip() {
  const g = ++sg,
    P = S.pages,
    h = $('#strip');
  h.innerHTML = P.map(
    (p, i) =>
      `<button data-go="${i}" aria-label="Page ${i + 1}" ${i === cur ? 'aria-current="true"' : ''}><canvas></canvas></button>`,
  ).join('');
  const from = Math.max(0, cur - 30);
  h.children[cur]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  for (let i = from; i < Math.min(P.length, from + 60); i++) {
    const c = await paint(P[i], 130 / frame(P[i]).h, i, P.length);
    if (g !== sg || !h.children[i]) return;
    const t = h.children[i].firstChild;
    t.width = c.width;
    t.height = c.height;
    t.getContext('2d').drawImage(c, 0, 0);
  }
}
async function big() {
  const g = ++bg;
  cur = Math.max(0, Math.min(cur, S.pages.length - 1));
  const p = S.pages[cur];
  if (!p) return;
  const f = frame(p),
    st = $('#stage');
  $('#where').textContent = `${cur + 1} of ${S.pages.length}`;
  [...$('#strip').children].forEach((b, i) =>
    i === cur ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'),
  );
  const s = Math.min((st.clientWidth - 40) / f.w, (st.clientHeight - 30) / f.h, 2.2),
    d = Math.min(devicePixelRatio || 1, 2);
  const c = await paint(p, s * d, cur, S.pages.length);
  if (g !== bg) return;
  bigBase = c;
  bigScale = s;
  const b = $('#big');
  b.width = c.width;
  b.height = c.height;
  b.style.width = f.w * s + 'px';
  b.style.height = f.h * s + 'px';
  overlay();
}
function overlay() {
  const b = $('#big'),
    x = b.getContext('2d'),
    p = S.pages[cur];
  if (!bigBase || !p) return;
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.drawImage(bigBase, 0, 0);
  const k = b.width / frame(p).w;
  x.scale(k, k);
  const m = p.marks.find((m) => m.id === pick);
  if (m) {
    x.save();
    x.transform(...inv(frame(p).m));
    x.transform(...m.m);
    x.strokeStyle = '#dc2626';
    x.lineWidth = (1.5 / bigScale) * 1.3;
    const o = live?.move ? live.d : [0, 0];
    x.strokeRect(m.x - 4 + o[0], m.y - 4 + o[1], m.w + 8, m.h + 8);
    x.restore();
  }
  if (live?.r) {
    const r = live.r;
    if (tool === 'crop') {
      const f = frame(p);
      x.fillStyle = '#0f5753b0';
      x.beginPath();
      x.rect(0, 0, f.w, f.h);
      x.rect(r.x, r.y, r.w, r.h);
      x.fill('evenodd');
    } else {
      x.fillStyle = tool === 'redact' ? '#000c' : '#ffe64d99';
      x.fillRect(r.x, r.y, r.w, r.h);
    }
  }
  if (live?.pts) {
    x.strokeStyle = set.color;
    x.lineWidth = 2;
    x.lineCap = 'round';
    x.beginPath();
    live.pts.forEach((q) => x.lineTo(...q));
    x.stroke();
  }
}
const setTool = (id) => {
  if (id === 'save') {
    popOn = true;
    return pop();
  }
  tool = id;
  pick = null;
  popOn = false;
  $('#side').classList.remove('shut');
  const d = def();
  if (d[5] && S.pages.length) {
    if (view !== 'one' && sel.size) cur = S.pages.findIndex((p) => sel.has(p.id));
    view = 'one';
  } else if (!d[5] && view !== 'board') view = 'board';
  rail();
  panel();
  draw();
};

/* ---------- Drawing on a page ---------- */
const pt = (e) => {
  const r = $('#big').getBoundingClientRect(),
    f = frame(S.pages[cur]);
  return [((e.clientX - r.left) / r.width) * f.w, ((e.clientY - r.top) / r.height) * f.h];
};
const box = (a, b) => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  w: Math.abs(a[0] - b[0]),
  h: Math.abs(a[1] - b[1]),
});
const setMarks = (fn, key) => {
  const id = S.pages[cur].id;
  commit({ pages: S.pages.map((p) => (p.id === id ? { ...p, marks: fn(p.marks) } : p)) }, key);
};
const addMark = (m) => {
  const f = frame(S.pages[cur]);
  m = { id: uid(), m: f.m, R: f.R, ...m };
  pick = m.k === 'redact' || m.k === 'highlight' || m.k === 'ink' ? null : m.id;
  setMarks((a) => [...a, m]);
};
const B = $('#big');
B.onpointerdown = (e) => {
  const p = S.pages[cur],
    a = pt(e),
    bp = ap(frame(p).m, ...a);
  B.setPointerCapture(e.pointerId);
  const hit =
    tool === 'crop' || (tool === 'edit' && set.mode === 'ink')
      ? null
      : [...p.marks].reverse().find((m) => {
          const [u, v] = ap(inv(m.m), ...bp);
          return u > m.x - 5 && u < m.x + m.w + 5 && v > m.y - 5 && v < m.y + m.h + 5;
        });
  if (hit) {
    pick = hit.id;
    const o = ap(inv(hit.m), ...bp);
    live = { move: 1, o, d: [0, 0] };
    return overlay();
  }
  pick = null;
  if (tool === 'edit' && set.mode === 'ink') live = { pts: [a] };
  else if (tool === 'redact' || tool === 'crop' || (tool === 'edit' && set.mode === 'highlight'))
    live = { a, r: box(a, a) };
  else if (tool === 'edit') {
    const x = canvas(1, 1).getContext('2d');
    if (set.mode === 'text') {
      if (!set.text.trim()) return say('Type some text in the panel first.');
      x.font = set.size + 'px ' + FONT;
      addMark({
        k: 'text',
        text: set.text,
        size: +set.size,
        color: set.color,
        x: a[0],
        y: a[1] - set.size / 2,
        w: x.measureText(set.text).width,
        h: set.size * 1.15,
      });
    } else {
      x.font = 'bold 22px ' + FONT;
      const w = x.measureText(set.stamp).width + 26.4;
      addMark({
        k: 'stamp',
        text: set.stamp,
        size: 22,
        color: set.color,
        x: a[0] - w / 2,
        y: a[1] - 19,
        w,
        h: 38,
      });
    }
  } else if (tool === 'sign') {
    if (!set.sig) return say('Draw or type your signature in the panel first.');
    image(set.sig).then((i) => {
      const h = (set.sigW * i.height) / i.width;
      addMark({ k: 'sign', src: set.sig, x: a[0] - set.sigW / 2, y: a[1] - h / 2, w: +set.sigW, h });
    });
  }
  overlay();
};
B.onpointermove = (e) => {
  if (!live) return;
  const a = pt(e);
  if (live.move) {
    const p = S.pages[cur],
      m = p.marks.find((m) => m.id === pick),
      q = ap(inv(m.m), ...ap(frame(p).m, ...a));
    live.d = [q[0] - live.o[0], q[1] - live.o[1]];
  } else if (live.pts) live.pts.push(a);
  else live.r = box(live.a, a);
  overlay();
};
B.onpointerup = B.onpointercancel = () => {
  const l = live;
  live = null;
  if (!l) return;
  if (l.move) {
    if (Math.hypot(...l.d) > 2)
      setMarks((a) => a.map((m) => (m.id === pick ? { ...m, x: m.x + l.d[0], y: m.y + l.d[1] } : m)));
    return overlay();
  }
  if (l.pts) {
    if (l.pts.length < 2) return;
    const xs = l.pts.map((q) => q[0]),
      ys = l.pts.map((q) => q[1]),
      x = Math.min(...xs),
      y = Math.min(...ys);
    return addMark({
      k: 'ink',
      color: set.color,
      x,
      y,
      w: Math.max(...xs) - x,
      h: Math.max(...ys) - y,
      pts: l.pts.map((q) => [q[0] - x, q[1] - y]),
    });
  }
  if (l.r.w < 4 || l.r.h < 4) return overlay();
  if (tool === 'crop') {
    const p = S.pages[cur],
      f = frame(p),
      w = f.w,
      h = f.h,
      r = box(
        [Math.max(0, l.r.x), Math.max(0, l.r.y)],
        [Math.min(w, l.r.x + l.r.w), Math.min(h, l.r.y + l.r.h)],
      ),
      c = box(ap(f.m, r.x, r.y), ap(f.m, r.x + r.w, r.y + r.h));
    commit({ pages: S.pages.map((q) => (q.id === p.id ? { ...q, crop: c } : q)) });
  } else addMark({ k: tool === 'redact' ? 'redact' : 'highlight', ...l.r });
};
function pad() {
  const c = $('#pad'),
    r = c.getBoundingClientRect(),
    x = c.getContext('2d');
  c.width = r.width * 2;
  c.height = r.height * 2;
  x.scale(2, 2);
  x.lineWidth = 2.6;
  x.lineCap = x.lineJoin = 'round';
  x.strokeStyle = '#14248a';
  let on = 0;
  if (set.sig && set.sigKind === 'pad')
    image(set.sig).then((i) => {
      const k = Math.min(r.width / i.width, r.height / i.height, 0.5);
      x.drawImage(i, (r.width - i.width * k) / 2, (r.height - i.height * k) / 2, i.width * k, i.height * k);
    });
  const at = (e) => {
    const b = c.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  c.onpointerdown = (e) => {
    on = 1;
    c.setPointerCapture(e.pointerId);
    x.beginPath();
    x.moveTo(...at(e));
  };
  c.onpointermove = (e) => {
    if (on) {
      x.lineTo(...at(e));
      x.stroke();
    }
  };
  c.onpointerup = () => {
    on = 0;
    set.sig = trim(c);
    set.sigKind = 'pad';
  };
}
function trim(c) {
  const x = c.getContext('2d'),
    d = x.getImageData(0, 0, c.width, c.height).data;
  let a = c.width,
    b = c.height,
    r = 0,
    s = 0;
  for (let y = 0; y < c.height; y++)
    for (let i = 0; i < c.width; i++)
      if (d[(y * c.width + i) * 4 + 3] > 10) {
        a = Math.min(a, i);
        r = Math.max(r, i);
        b = Math.min(b, y);
        s = Math.max(s, y);
      }
  if (r <= a) return null;
  const o = canvas(r - a + 9, s - b + 9);
  o.getContext('2d').drawImage(c, a - 4, b - 4, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL();
}

/* ---------- Actions ---------- */
const spin = (d) => {
  commit({ pages: mapT((p) => ({ ...p, rot: (p.rot + d + 360) % 360 })) });
};
const move = (d) => {
  const P = [...S.pages],
    ix = P.map((p, i) => (sel.has(p.id) ? i : -1)).filter((i) => i >= 0);
  if (d < 0 ? ix[0] === 0 : ix.at(-1) === P.length - 1) return;
  (d < 0 ? ix : ix.reverse()).forEach((i) => ([P[i], P[i + d]] = [P[i + d], P[i]]));
  commit({ pages: P });
};
const show = (t) => {
  const o = $('#out');
  o.hidden = false;
  o.value = t;
  const c = $('#copy');
  if (c) c.hidden = false;
};
let mediaCtrl = null;
let mediaLoadPromise = null;
let pendingMediaTool = null;
const loadMediaCtrl = () => {
  if (mediaCtrl) return Promise.resolve(mediaCtrl);
  if (!mediaLoadPromise) {
    mediaLoadPromise = import('./mediaStudio.js').then(({ mountMediaStudio }) => {
      mediaCtrl = mountMediaStudio($('#media'), {
        onHome: () => {
          go2('hero');
          scrollTo(0, 0);
        },
        onPdfStudio: () => go2('studio'),
        onTheme: () => act.theme(),
      });
      return mediaCtrl;
    });
  }
  return mediaLoadPromise;
};
const openMedia = (toolId) => {
  pendingMediaTool = toolId || null;
  go2('media');
};
const go2 = (n) => {
  const mode = n === 'studio' || n === 'media' ? n : 'hero';
  $('#home').hidden = mode !== 'hero';
  $('#app').hidden = mode !== 'studio';
  $('#media').hidden = mode !== 'media';
  if (mode === 'studio') draw();
  if (mode === 'media') {
    loadMediaCtrl().then((c) => {
      const t = pendingMediaTool;
      pendingMediaTool = null;
      c.open(t);
    });
  }
  if (location.hash !== '#' + n)
    try {
      location.hash = n;
    } catch {}
};
addEventListener('hashchange', () => {
  const n = location.hash.slice(1),
    mode = n === 'studio' || n === 'media' ? n : 'hero';
  const curMode = !$('#app').hidden ? 'studio' : !$('#media').hidden ? 'media' : 'hero';
  if (curMode !== mode) {
    $('#home').hidden = mode !== 'hero';
    $('#app').hidden = mode !== 'studio';
    $('#media').hidden = mode !== 'media';
    if (mode === 'studio') draw();
    else if (mode === 'media') loadMediaCtrl().then((c) => c.open());
    else document.getElementById(n)?.scrollIntoView();
  }
});
const act = {
  pick: () => $('#pick').click(),
  pickimg: () => $('#pickimg').click(),
  pickoffice: () => $('#pickoffice').click(),
  pickhtml: () => $('#pickhtml').click(),
  picktxt: () => $('#picktxt').click(),
  pickcsv: () => $('#pickcsv').click(),
  mkhtml: () => {
    const val = set.htmlin.trim();
    if (!val) return say('Paste HTML markup in the box first.');
    add([new File([val], 'webpage.html', { type: 'text/html' })]);
  },
  mktxt: () => {
    const val = set.txtin.trim();
    if (!val) return say('Type or paste text/Markdown in the box first.');
    add([new File([val], 'notes.md', { type: 'text/markdown' })]);
  },
  mkcsv: () => {
    const val = set.csvin.trim();
    if (!val) return say('Paste CSV rows in the box first.');
    add([new File([val], 'table.csv', { type: 'text/csv' })]);
  },
  clearall: () => {
    clearWorkspace();
    say('Workspace cleared. Choose files for your next PDF.');
  },
  togglepanel: () => $('#side').classList.toggle('shut'),
  ...Object.fromEntries(
    ['jpg', 'png', 'md', 'csv', 'txt', 'docx'].map((fmt) => [
      `exp_${fmt}`,
      (btn) => {
        if (!S.pages.length) {
          say('Choose a PDF file first.');
          return $('#pick').click();
        }
        set.fmt = fmt;
        return work(btn, runExport);
      },
    ]),
  ),
  sample: () => {
    if (!S.pages.length) sample();
    go2('studio');
  },
  enter: () => go2('studio'),
  media: () => openMedia(),
  home: () => {
    go2('hero');
    scrollTo(0, 0);
  },
  top: () => scrollTo({ top: 0, behavior: 'smooth' }),
  unpop: () => {
    popOn = false;
    pop();
  },
  theme: () => {
    const e = document.documentElement,
      d = e.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
    e.dataset.theme = d === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('mypdf_theme', e.dataset.theme);
    } catch {}
    mediaCtrl?.syncTheme();
  },
  board: () => {
    view = 'board';
    if (def()[5]) tool = 'organize';
    rail();
    panel();
    draw();
  },
  prev: () => {
    if (cur > 0) {
      cur--;
      pick = null;
      big();
    }
  },
  next: () => {
    if (cur < S.pages.length - 1) {
      cur++;
      pick = null;
      big();
    }
  },
  rotL: () => spin(-90),
  rotR: () => spin(90),
  rot2: () => spin(180),
  left: () => move(-1),
  right: () => move(1),
  none: () => {
    sel.clear();
    reselect();
  },
  del: () => {
    if (!sel.size) return say('Select the pages to remove first.');
    const n = sel.size,
      k = S.pages.filter((p) => !sel.has(p.id));
    sel.clear();
    commit({ pages: k });
    say(`${plural(n, 'page')} removed. Undo brings ${n === 1 ? 'it' : 'them'} back.`);
  },
  dup: () => commit({ pages: S.pages.flatMap((p) => (sel.has(p.id) ? [p, { ...p, id: uid() }] : [p])) }),
  split: (b) => work(b, runSplit),
  export: (b) => work(b, runExport),
  est: (b) =>
    work(b, async (pr) => {
      let k = 0;
      const n = (await build(S.pages, () => pr(`Page ${++k} of ${S.pages.length}`))).length;
      say(`This would export at ${kb(n)}.`);
    }),
  shut: () => $('#side').classList.add('shut'),
  padclear: () => {
    set.sig = null;
    panel();
  },
  sigup: () => $('#pick3').click(),
  uncrop: () => {
    commit({ pages: mapT((p) => ({ ...p, crop: null })) });
    panel();
  },
  rfind: (b) => {
    const q = $('#rq').value.trim();
    q ? work(b, () => findRedact(q)) : say('Type the word to cover first.');
  },
  rpii: (b) => work(b, () => findRedact('')),
  unlock: (b) =>
    work(b, async () => {
      try {
        const pw = $('#upw').value;
        let r;
        try {
          const { decryptPDF } = await import('@pdfsmaller/pdf-decrypt');
          r = await openPdf(locked.name, new Uint8Array(await decryptPDF(locked.bytes, pw)));
        } catch {
          r = await openPdf(locked.name, locked.bytes, pw);
        }
        locked = null;
        tool = 'organize';
        commit({ pages: [...S.pages, ...r.pages] });
        rail();
        panel();
        say(plural(r.pages.length, 'page') + ' unlocked and added');
      } catch (e) {
        say(
          e?.name === 'PasswordException'
            ? 'That password is not right. Check capitals and try again.'
            : 'This file could not be unlocked.',
        );
      }
    }),
  cmp: () => $('#pick2').click(),
  copy: () =>
    navigator.clipboard.writeText($('#out').value).then(
      () => say('Text copied'),
      () => {
        $('#out').select();
        say('Press Ctrl+C to copy the selected text');
      },
    ),
  read: (b) =>
    work(b, async (pr) => {
      const t = await readPages(target(), pr);
      t.trim() ? show(t) : say('No text found on these pages.');
    }),
  savetxt: () =>
    save(
      fname() + (tool === 'ai' ? ' answer' : '') + '.txt',
      new Blob([$('#out').value], { type: 'text/plain' }),
    ),
  ai: (b) =>
    work(b, async (pr) => {
      const key = $('#key').value.trim();
      if (!key) {
        $('#key').focus();
        return say('Paste your Gemini key first. The link above the box gets you one.');
      }
      rememberKey(key, $('#keep').checked);
      const q = $('#aq')?.value.trim();
      if (set.ai === 'chat' && !q) return say('Type your question first.');
      const text = await readPages(target(), pr);
      if (!text.trim()) return say('No text found on these pages, so nothing was sent.');
      pr('Waiting for Gemini');
      const r = await askGemini({ key, mode: set.ai, question: q, text, to: set.to });
      show(r.text);
      if (r.cut)
        say(
          'This file is very long, so only the first part was sent. Select fewer pages for the rest.',
          7000,
        );
    }),
  install: async () => {
    if (installer) {
      installer.prompt();
      await installer.userChoice;
      installer = null;
      $('#install').hidden = true;
    } else say('On iPhone or iPad: tap Share, then Add to Home Screen.', 7000);
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.home) {
    if (d.home.startsWith('m_')) return openMedia(d.home);
    if (S.pages.length || locked || cmpDoc) clearWorkspace();
    setTool(d.home);
    go2('studio');
    if (innerWidth <= 1000 && groupOf(d.home)?.[0] !== 'Create') $('#side').classList.add('shut');
    return;
  }
  if (d.group) {
    const g = T.find((x) => x[0] === d.group),
      same = groupOf(tool) === g;
    if (same) return innerWidth <= 1000 ? $('#side').classList.toggle('shut') : 0;
    return setTool(g[1][0][0]);
  }
  if (d.go) {
    cur = +d.go;
    pick = null;
    return big();
  }
  if (d.tool) return setTool(d.tool);
  if (d.act) return act[d.act](b);
  if (d.v !== undefined) {
    const k = b.parentElement.dataset.set;
    set[k] = d.v;
    if (k === 'q') commit({ q: d.v });
    if (k === 'mode') pick = null;
    return panel();
  }
  if (d.off) {
    commit({ [d.off]: d.off === 'pw' ? '' : d.off === 'gray' || d.off === 'clean' ? false : null });
    return panel();
  }
  if (d.file) {
    const ids = S.pages.filter((p) => p.file === d.file).map((p) => p.id),
      allOn = ids.every((i) => sel.has(i));
    sel = new Set(allOn ? [] : ids);
    return reselect();
  }
  if (d.rmf) {
    commit({ pages: S.pages.filter((p) => p.file !== d.rmf) });
    sel.clear();
    return reselect();
  }
  if (d.mv) {
    const ids = [...new Set(S.pages.map((p) => p.file))],
      i = ids.indexOf(d.mv),
      j = i + +d.d;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return commit({ pages: ids.flatMap((f) => S.pages.filter((p) => p.file === f)) });
  }
  const g = b.closest('.pg');
  if (!g) return;
  const id = g.dataset.id,
    i = S.pages.findIndex((p) => p.id === id);
  if (d.q === 'rot')
    return commit({ pages: S.pages.map((p) => (p.id === id ? { ...p, rot: (p.rot + 90) % 360 } : p)) });
  if (d.q === 'del') {
    sel.delete(id);
    commit({ pages: S.pages.filter((p) => p.id !== id) });
    return say(`Page ${i + 1} removed. Undo brings it back.`);
  }
  if (d.q === 'open') {
    cur = i;
    view = 'one';
    return draw();
  }
  if (e.shiftKey && anchor !== null)
    for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) S.pages[k] && sel.add(S.pages[k].id);
  else {
    sel.has(id) ? sel.delete(id) : sel.add(id);
    anchor = i;
  }
  reselect();
});
$('#board').ondblclick = (e) => {
  const g = e.target.closest('.sheet')?.parentElement;
  if (g) {
    cur = S.pages.findIndex((p) => p.id === g.dataset.id);
    sel.clear();
    view = 'one';
    draw();
  }
};
$('#undo').onclick = () => step(past, next);
$('#redo').onclick = () => step(next, past);
$('#export').onclick = () => {
  popOn = !popOn;
  pop();
};
document.addEventListener('pointerdown', (e) => {
  if (popOn && !e.target.closest('#pop,#export,#toast')) {
    popOn = false;
    pop();
  }
});
$('[data-fan]').onclick = () => $('#pick').click();
$('#files').oninput = (e) => {
  zoom = +e.target.value;
  $('#board').style.setProperty('--z', zoom + 'px');
};
$('#files').onchange = () => draw();

/* Settings change the pages as they are typed */
$('#panel').addEventListener('input', (e) => {
  const i = e.target,
    v = i.value,
    o = i.closest('label')?.querySelector('output');
  if (o) o.textContent = v + (i.dataset.u || '');
  if (['text', 'size', 'color', 'stamp', 'n', 'ranges', 'lang', 'sigW', 'to', 'htmlin', 'txtin', 'csvin'].includes(i.id)) {
    set[i.id] = v;
    const m = pick && S.pages[cur]?.marks.find((m) => m.id === pick);
    if (m) {
      const x = canvas(1, 1).getContext('2d');
      let c = null;
      if (m.k === 'sign' && i.id === 'sigW') c = { h: (m.h * v) / m.w, w: +v };
      if (i.id === 'color' && m.color) c = { color: v };
      if (m.k === 'text' && (i.id === 'text' || i.id === 'size')) {
        const s = +set.size;
        x.font = s + 'px ' + FONT;
        c = { text: set.text, size: s, w: x.measureText(set.text).width, h: s * 1.15 };
      }
      if (c) setMarks((a) => a.map((q) => (q.id === pick ? { ...q, ...c } : q)), 'm' + pick + i.id);
    }
  }
  if (i.id === 'sigt') {
    if (!v.trim()) return (set.sig = null);
    const c = canvas(1400, 220),
      x = c.getContext('2d');
    x.font = 'italic 120px "Segoe Script","Snell Roundhand","Brush Script MT",cursive';
    x.fillStyle = '#14248a';
    x.fillText(v, 30, 150);
    set.sig = trim(c);
    set.sigKind = 'type';
  }
  if (/^w[tsaoc]$/.test(i.id) || i.id === 'wmon') {
    if (i.id !== 'wmon') $('#wmon').checked = true;
    commit(
      {
        wm: $('#wmon').checked
          ? {
              text: $('#wt').value,
              size: +$('#ws').value,
              ang: +$('#wa').value,
              op: +$('#wo').value,
              color: $('#wc').value,
            }
          : null,
      },
      'wm',
    );
  }
  if (/^n(fmt|pos|start|pre)$/.test(i.id) || i.id === 'numon') {
    if (i.id !== 'numon') $('#numon').checked = true;
    commit(
      {
        num: $('#numon').checked
          ? {
              fmt: $('#nfmt').value,
              pos: $('#npos').value,
              start: +$('#nstart').value || 0,
              prefix: $('#npre').value,
            }
          : null,
      },
      'num',
    );
  }
  if (i.id === 'gray' || i.id === 'clean') commit({ [i.id]: i.checked });
  if (i.id === 'pw') {
    commit({ pw: v }, 'pw');
    $('#pws').textContent = v ? 'Password is on for the next export.' : 'No password set.';
  }
  if (i.id === 'trim')
    commit(
      {
        pages: mapT((p) => ({
          ...p,
          crop: +v
            ? { x: (p.W * v) / 100, y: (p.H * v) / 100, w: p.W * (1 - v / 50), h: p.H * (1 - v / 50) }
            : null,
        })),
      },
      'trim',
    );
});
$('#pick').onchange = (e) => {
  add([...e.target.files]);
  e.target.value = '';
};
for (const pid of ['#pickimg', '#pickoffice', '#pickhtml', '#picktxt', '#pickcsv'])
  $(pid).onchange = (e) => {
    add([...e.target.files]);
    e.target.value = '';
  };
$('#pick3').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const i = await image(URL.createObjectURL(f)),
    k = Math.min(1, 900 / i.width),
    c = canvas(i.width * k, i.height * k);
  c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
  set.sig = c.toDataURL();
  set.sigKind = 'pad';
  panel();
  say('Signature ready. Click the page to place it.');
};
$('#pick2').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) compare(f.name, new Uint8Array(await f.arrayBuffer()));
};
async function compare(name, bytes) {
  try {
    cmpDoc = await openWithPdfJs(bytes);
  } catch {
    return say(name + " can't be opened. Choose an unlocked PDF.");
  }
  view = 'cmp';
  draw();
  panel();
  const C = $('#cmp');
  C.innerHTML = '';
  const n = Math.max(S.pages.length, cmpDoc.numPages);
  for (let i = 0; i < n; i++) {
    const p = S.pages[i],
      art = document.createElement('article'),
      h = document.createElement('h3');
    art.append(h);
    C.append(art);
    let a = p && (await paint(p, 1.2, i, S.pages.length)),
      b;
    if (i < cmpDoc.numPages) {
      const g = await cmpDoc.getPage(i + 1),
        v = g.getViewport({ scale: 1.2 });
      b = canvas(v.width, v.height);
      await g.render({ canvasContext: b.getContext('2d'), viewport: v }).promise;
    }
    if (a && b) {
      const x = a.getContext('2d'),
        y = b.getContext('2d'),
        w = Math.min(a.width, b.width),
        hh = Math.min(a.height, b.height),
        A = x.getImageData(0, 0, w, hh),
        D = y.getImageData(0, 0, w, hh);
      let ch = 0;
      const O = D.data.slice(),
        df = (k, j) =>
          Math.abs(A.data[k] - O[j]) +
          Math.abs(A.data[k + 1] - O[j + 1]) +
          Math.abs(A.data[k + 2] - O[j + 2]);
      /* a one pixel shift is only font smoothing */ for (let k = 0; k < A.data.length; k += 4) {
        let q = df(k, k);
        if (q > 90)
          for (const n of [-4, 4, -w * 4, w * 4, -w * 4 - 4, -w * 4 + 4, w * 4 - 4, w * 4 + 4])
            if (O[k + n + 3] !== undefined) q = Math.min(q, df(k, k + n));
        if (q > 90) {
          ch++;
          D.data[k] = 220;
          D.data[k + 1] = 38;
          D.data[k + 2] = 38;
        }
      }
      y.putImageData(D, 0, 0);
      h.textContent =
        `Page ${i + 1}: ` +
        (ch ? `${Math.max(0.1, (ch / (w * hh)) * 100).toFixed(1)}% changed` : 'no visible change');
    } else h.textContent = `Page ${i + 1}: only in ${a ? 'your file' : name}`;
    if (a) art.append(a);
    if (b) art.append(b);
  }
}

/* Drag to reorder, and drop files anywhere */
let dragId = null,
  over = null;
const BD = $('#board'),
  clr = () => {
    over?.classList.remove('before', 'after');
    over = null;
  };
BD.ondragstart = (e) => {
  const g = e.target.closest?.('.pg');
  if (!g) return;
  dragId = g.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'page');
  if (!sel.has(dragId)) {
    sel = new Set([dragId]);
    reselect();
  }
  setTimeout(() => $$('.pg.on').forEach((x) => x.classList.add('drag')));
};
BD.ondragover = (e) => {
  if (!dragId) return;
  e.preventDefault();
  const g = e.target.closest('.pg');
  if (!g) return;
  clr();
  over = g;
  const r = g.getBoundingClientRect();
  g.classList.add(e.clientX < r.left + r.width / 2 ? 'before' : 'after');
};
BD.ondrop = (e) => {
  if (!dragId || !over) return;
  e.preventDefault();
  const id = over.dataset.id,
    aft = over.classList.contains('after');
  if (!sel.has(id)) {
    const mv = S.pages.filter((p) => sel.has(p.id)),
      rest = S.pages.filter((p) => !sel.has(p.id));
    rest.splice(rest.findIndex((p) => p.id === id) + (aft ? 1 : 0), 0, ...mv);
    commit({ pages: rest });
  }
};
BD.ondragend = () => {
  dragId = null;
  clr();
  $$('.drag').forEach((x) => x.classList.remove('drag'));
};
const isF = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', (e) => {
  if (!$('#media').hidden) return;
  if (isF(e)) {
    e.preventDefault();
    $('#over').hidden = false;
  }
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#over').hidden = true;
});
addEventListener('drop', (e) => {
  $('#over').hidden = true;
  if (!$('#media').hidden) return;
  if (isF(e)) {
    e.preventDefault();
    add([...e.dataTransfer.files]);
  }
});

/* Keyboard and the tool finder */
const pal = $('#pal'),
  q = $('#q');
let hi = 0,
  hits = [];
const MEDIA_SEARCH_ENTRIES = MEDIA_TOOLS.map((m) => [
  m.id,
  m.n,
  m.k,
  `media ${m.n} ${m.short} ${m.sub} image compress convert video mp4 webm audio mp3 wav m4a noise`,
]);
const search = () => {
  const w = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  hits = [...all, SAVE, ...MEDIA_SEARCH_ENTRIES].filter((t) =>
    w.every((k) => (t[1] + ' ' + t[3]).toLowerCase().includes(k)),
  );
  hi = Math.min(hi, Math.max(0, hits.length - 1));
  $('#hits').innerHTML =
    hits
      .map(
        (t, i) =>
          `<button data-hit="${t[0]}" aria-selected="${i === hi}">${gl(t[0])}<b>${t[1]}</b><small>${D[t[0]] || 'PDF, JPG, PNG or text'}</small></button>`,
      )
      .join('') || '<p>No tool matches. Try merge, sign, video, audio or noise.</p>';
  $('#hits [aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
};
const openPal = () => {
  q.value = '';
  hi = 0;
  search();
  pal.showModal();
  q.focus();
};
$('#find').onclick = openPal;
q.oninput = () => {
  hi = 0;
  search();
};
const pickPalHit = (id) => {
  pal.close();
  if (id.startsWith('m_')) openMedia(id);
  else setTool(id);
};
$('#hits').onclick = (e) => {
  const h = e.target.closest('[data-hit]');
  if (h) pickPalHit(h.dataset.hit);
};
pal.onclick = (e) => {
  if (e.target === pal) pal.close();
};
q.onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);
    search();
  }
  if (e.key === 'Enter' && hits[hi]) pickPalHit(hits[hi][0]);
};
addEventListener('keydown', (e) => {
  const c = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if ($('#app').hidden) return;
  if (c && k === 'k') {
    e.preventDefault();
    return pal.open ? pal.close() : openPal();
  }
  if (pal.open || (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range')) return;
  if (c && k === 'z') {
    e.preventDefault();
    e.shiftKey ? step(next, past) : step(past, next);
  } else if (c && k === 'y') {
    e.preventDefault();
    step(next, past);
  } else if (c && k === 'a' && view === 'board') {
    e.preventDefault();
    sel = new Set(S.pages.map((p) => p.id));
    reselect();
  } else if (k === 'delete' || k === 'backspace') {
    if (view === 'one' && pick) {
      const id = pick;
      pick = null;
      setMarks((a) => a.filter((m) => m.id !== id));
    } else if (view === 'board' && sel.size) act.del();
  } else if (k === 'escape') {
    if (popOn) act.unpop();
    else if (view !== 'board') act.board();
    else act.none();
  } else if (view === 'one' && k === 'arrowleft') act.prev();
  else if (view === 'one' && k === 'arrowright') act.next();
  else if (view === 'board' && e.altKey && sel.size && /arrow(left|right)/.test(k)) {
    e.preventDefault();
    move(k === 'arrowleft' ? -1 : 1);
  }
});
const ro = new ResizeObserver(() => {
  if (view === 'one') big();
});
ro.observe($('#stage'));

async function sample() {
  const { buildSample } = await import('./sample.js');
  const P = [];
  for (const [n, b] of await buildSample()) P.push(...(await openPdf(n, b)).pages);
  past = [];
  next = [];
  S = { ...S, pages: P };
  dirty = false;
  $('#name').value = 'Lake survey';
  draw();
  panel();
  say('This is a sample. Drop your own files anywhere to begin.', 5000);
}

/* ---------- Start ---------- */
$$('[data-i]').forEach((e) => (e.outerHTML = ic(e.dataset.i)));
$('#undo').innerHTML = ic('undo-2');
$('#redo').innerHTML = ic('redo-2');
$('#one [data-act=prev]').innerHTML = ic('chevron-left');
$('#one [data-act=next]').innerHTML = ic('chevron-right');
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#find kbd').textContent = '⌘ K';
if (innerWidth <= 1000) $('#side').classList.add('shut');
let hcat = 'All';
const renderCats = () => {
  const c = $('#hcats');
  if (!c) return;
  const cats = ['All', ...T.map((g) => g[0]), 'Media'];
  c.innerHTML = cats
    .map(
      (name) =>
        `<button role="tab" data-cat="${name}" aria-selected="${hcat === name}">${name === 'Create' ? 'Create & Convert' : name === 'Media' ? 'Media Studio' : name}</button>`,
    )
    .join('');
};
$('#hcats')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  hcat = b.dataset.cat;
  renderCats();
  dir();
});
const HOME_GROUPS = [...T, ['Media', MEDIA_SEARCH_ENTRIES]];
const dir = () => {
  const w = $('#hq').value.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = hcat === 'All' ? HOME_GROUPS : HOME_GROUPS.filter((g) => g[0] === hcat);
  $('#dir').innerHTML =
    groups
      .map((g) => {
        const m = g[1].filter((t) =>
          w.every((k) => (t[1] + ' ' + t[3] + ' ' + D[t[0]]).toLowerCase().includes(k)),
        );
        return m.length
          ? `<div class="grp"><h3>${g[0] === 'Create' ? 'Create & Convert' : g[0] === 'Media' ? 'Media Studio (Images, Video & Audio)' : g[0]}</h3><div>${m.map((t) => `<button class="tl" data-home="${t[0]}">${gl(t[0])}<span><b>${t[1]}</b><small>${D[t[0]]}</small></span></button>`).join('')}</div></div>`
          : '';
      })
      .join('') || '<p>No tool matches. Try video, audio, noise, jpg, ppt, html, merge or sign.</p>';
};
$('#hq').oninput = dir;
renderCats();
dir();
const net = () => {
  const on = navigator.onLine;
  $('#net').className = on ? '' : 'off';
  $('#nett').textContent = on ? 'You are online right now' : 'Unplugged, and still working';
  $('#nets').textContent = on
    ? 'Switch off your Wi-Fi and watch this card.'
    : 'Go ahead, open the studio and export something.';
};
net();
addEventListener('online', net);
addEventListener('offline', net);
rail();
panel();
if (location.hash === '#studio') go2('studio');
else if (location.hash === '#media') go2('media');
document.documentElement.classList.remove('studio-first');

/* ---------- Leaving, failing, installing ---------- */
addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});
addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  say('Something went wrong. Your pages are still here, so try that again.');
});
addEventListener('vite:preloadError', () =>
  say('That tool could not load. Check your connection and try again.'),
);
let installer = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone,
  ios = /iPhone|iPad/.test(navigator.userAgent);
$('#install').hidden = !ios || standalone;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installer = e;
  $('#install').hidden = false;
});
addEventListener('appinstalled', () => ($('#install').hidden = true));
window.launchQueue?.setConsumer(async (p) => {
  if (p.files?.length) add(await Promise.all(p.files.map((h) => h.getFile())));
});
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
