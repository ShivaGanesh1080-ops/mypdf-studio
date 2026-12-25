import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';

// Any page error or blocked resource fails the test that caused it.
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => /Content Security Policy|Refused to/.test(m.text()) && errors.push(m.text()));
    await use(page);
    expect(errors).toEqual([]);
  },
});

const pdf = async (n, text = (i) => `Page number ${i + 1}`) => {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) d.addPage([595, 842]).drawText(text(i), { x: 60, y: 700, size: 24, font: f });
  return Buffer.from(await d.save());
};
const file = (name, buffer, mimeType = 'application/pdf') => ({ name, buffer, mimeType });
const add = async (page, ...files) => page.setInputFiles('#pick', files);
const tool = async (page, group, id) => {
  await page.click(`[data-group=${group}]`);
  await page.click(`#kit [data-tool=${id}]`);
};
const exported = async (page, fmt) => {
  if (!(await page.isVisible('#pop'))) await page.click('#export');
  if (fmt) await page.click(`#pop [data-v=${fmt}]`);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]);
  return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) };
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('merges two files, reorders and exports', async ({ page }) => {
  await add(page, file('a.pdf', await pdf(3)), file('b.pdf', await pdf(2)));
  await expect(page.locator('.pg')).toHaveCount(5);
  await page
    .locator('.pg')
    .first()
    .dragTo(page.locator('.pg').nth(2), { targetPosition: { x: 180, y: 90 } });
  const out = await exported(page);
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(5);
  await page.click('[data-act=unpop]');
  const text = (await exported(page, 'txt')).bytes.toString();
  expect(text.indexOf('number 2')).toBeLessThan(text.indexOf('number 1'));
});

test('redacted text is gone from every export format', async ({ page }) => {
  await add(page, file('id.pdf', await pdf(2, (i) => (i ? 'Nothing private' : 'mail ravi@example.com'))));
  await expect(page.locator('.pg')).toHaveCount(2);
  await tool(page, 'Protect', 'redact');
  await page.click('[data-act=rpii]');
  await expect(page.locator('#toast')).toContainText('1 line covered');
  const txt = (await exported(page, 'txt')).bytes.toString();
  expect(txt).toContain('Nothing private');
  expect(txt).not.toContain('ravi');
  expect((await exported(page, 'md')).bytes.toString()).not.toContain('ravi');
  const out = await exported(page, 'pdf');
  await page.click('[data-act=unpop]');
  await page.reload();
  await page.evaluate(() => (location.hash = 'studio'));
  await add(page, file('again.pdf', out.bytes));
  await expect(page.locator('.pg')).toHaveCount(2);
  expect((await exported(page, 'txt')).bytes.toString()).not.toContain('ravi');
});

test('locks with a password, then unlocks with text intact', async ({ page }) => {
  await add(page, file('s.pdf', await pdf(1, () => 'Secret plan')));
  await expect(page.locator('.pg')).toHaveCount(1);
  await tool(page, 'Protect', 'protect');
  await page.fill('#pw', 'లేక్123');
  await page.fill('#pw', 'lake-123');
  const locked = (await exported(page)).bytes;
  await expect(PDFDocument.load(locked)).rejects.toThrow(/encrypted/);
  await page.click('[data-act=unpop]');
  await add(page, file('locked.pdf', locked));
  await page.fill('#upw', 'wrong');
  await page.click('[data-act=unlock]');
  await expect(page.locator('#toast')).toContainText('not right');
  await page.fill('#upw', 'lake-123');
  await page.click('[data-act=unlock]');
  await expect(page.locator('.pg')).toHaveCount(2);
  await tool(page, 'Protect', 'protect');
  await page.fill('#pw', '');
  expect((await exported(page, 'txt')).bytes.toString().match(/Secret plan/g)).toHaveLength(2);
});

test('opens images, text, Telugu, CSV and HTML, and survives junk', async ({ page }) => {
  const png = await readFile('public/icon-192.png');
  await add(
    page,
    file('p.png', png, 'image/png'),
    file('n.md', Buffer.from('# Notes\n\nHello'), 'text/markdown'),
    file('t.txt', Buffer.from('తెలుగు వచనం ₹500'), 'text/plain'),
    file('c.csv', Buffer.from('Item,Qty\nPen,2'), 'text/csv'),
    file('h.html', Buffer.from('<h1>Hi</h1><p>There</p>'), 'text/html'),
    file('bad.pdf', Buffer.from('not a pdf')),
  );
  await expect(page.locator('.pg')).toHaveCount(5);
  await expect(page.locator('#toast')).toContainText("bad.pdf can't be opened");
});

test('reads a scanned page with OCR', async ({ page }) => {
  await add(page, file('s.pdf', await pdf(1, () => 'Invoice total 4500')));
  await expect(page.locator('.pg')).toHaveCount(1);
  await tool(page, 'Shrink', 'gray');
  await page.check('#gray');
  const scan = (await exported(page)).bytes;
  await page.click('[data-act=unpop]');
  await page.click('[data-group=Arrange]');
  await page.click('[data-rmf]');
  await add(page, file('scan.pdf', scan));
  await expect(page.locator('.pg')).toHaveCount(1);
  await tool(page, 'Read', 'read');
  await page.click('[data-act=read]');
  await expect(page.locator('#out')).toHaveValue(/Invoice total 4500/, { timeout: 60_000 });
});

test('asks Gemini with the key in a header and falls back to another model', async ({ page }) => {
  const seen = [];
  await page.route('https://generativelanguage.googleapis.com/**', (r) => {
    seen.push([r.request().url(), r.request().headers()['x-goog-api-key'], r.request().postData()]);
    if (seen.length === 1) return r.fulfill({ status: 404, json: { error: { message: 'model not found' } } });
    return r.fulfill({ json: { candidates: [{ content: { parts: [{ text: 'A short summary.' }] } }] } });
  });
  await add(page, file('a.pdf', await pdf(1, () => 'Quarterly numbers for the shop')));
  await expect(page.locator('.pg')).toHaveCount(1);
  await tool(page, 'Read', 'ai');
  await expect(page.locator('#where2')).toContainText('sends text to Google');
  await page.fill('#key', 'test-key');
  await page.click('[data-act=ai]');
  await expect(page.locator('#out')).toHaveValue('A short summary.');
  expect(seen).toHaveLength(2);
  expect(seen[1][0]).not.toContain('test-key');
  expect(seen[1][1]).toBe('test-key');
  expect(seen[1][2]).toContain('Quarterly numbers');
  expect(await page.evaluate(() => localStorage.getItem('mypdf_gemini_key'))).toBeNull();
});

test('Word files explain what is missing when no converter runs', async ({ page }) => {
  await add(page, file('cv.docx', Buffer.from('PK')));
  await expect(page.locator('#toast')).toContainText("converter, which isn't running");
});

test('opens and exports with the network off after one visit', async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#nett')).toContainText('Unplugged');
  await add(page, file('a.pdf', await pdf(2)));
  await expect(page.locator('.pg')).toHaveCount(2);
  expect((await exported(page)).bytes.length).toBeGreaterThan(500);
});

test('a 400 page file stays responsive', async ({ page }) => {
  await add(page, file('big.pdf', await pdf(400)));
  await expect(page.locator('.pg')).toHaveCount(400, { timeout: 20_000 });
  const t = Date.now();
  await page.locator('.sheet').first().click();
  await expect(page.locator('#bar')).toBeVisible();
  expect(Date.now() - t).toBeLessThan(2500);
  const painted = await page.evaluate(() => [...document.querySelectorAll('.pg')].filter((e) => e._k).length);
  expect(painted).toBeLessThan(80);
});

test('shared fonts are not duplicated on export', async ({ page }) => {
  const src = await pdf(60);
  await add(page, file('f.pdf', src));
  await expect(page.locator('.pg')).toHaveCount(60);
  const doc = await PDFDocument.load((await exported(page)).bytes);
  const fonts = doc.context.enumerateIndirectObjects().filter(([, o]) => /\/Type \/Font\b/.test(String(o)));
  expect(fonts.length).toBeLessThan(6);
});

for (const scheme of ['light', 'dark'])
  test(`no accessibility violations, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const check = async () => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(
        r.violations.map(
          (v) =>
            `${v.id}: ${v.nodes
              .map((n) => n.target + ' ' + (n.any[0]?.message || ''))
              .slice(0, 4)
              .join(' | ')}`,
        ),
      ).toEqual([]);
    };
    await check();
    await page.click('#hero [data-act=sample]');
    await expect(page.locator('.pg')).toHaveCount(7);
    await expect(page.locator('#toast')).toBeHidden({ timeout: 9000 });
    for (const [g, t] of [
      ['Arrange', 'organize'],
      ['Edit', 'sign'],
      ['Edit', 'watermark'],
      ['Protect', 'redact'],
      ['Read', 'ai'],
    ]) {
      await tool(page, g, t);
      await check();
    }
  });

for (const [width, height] of [
  [360, 740],
  [768, 1024],
  [1024, 700],
])
  test(`nothing scrolls sideways at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await wide()).toBeLessThanOrEqual(0);
    await page.click('#hero [data-act=sample]');
    await expect(page.locator('.pg')).toHaveCount(7);
    expect(await wide()).toBeLessThanOrEqual(0);
  });

test('compresses 10 large ~4MB high-res photos far below raw upload size', async ({ page }, testInfo) => {
  const { writeFile } = await import('node:fs/promises');
  const zlib = await import('node:zlib');
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const mkChunk = (t, d) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length, 0);
    const tb = Buffer.from(t);
    const cb = Buffer.alloc(4);
    cb.writeUInt32BE(crc32(Buffer.concat([tb, d])), 0);
    return Buffer.concat([l, tb, d, cb]);
  };
  // 1800x1350 textured PNG (~4 MB each -> ~40 MB total across 10 images)
  const w = 1800,
    h = 1350,
    stride = 1 + w * 3,
    raw = Buffer.alloc(stride * h);
  let seed = 424242;
  for (let y = 0; y < h; y++) {
    const rs = y * stride;
    raw[rs] = 0;
    for (let x = 0; x < w; x++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const i = rs + 1 + x * 3;
      raw[i] = ((x >> 2) + ((seed >>> 20) & 31)) & 255;
      raw[i + 1] = ((y >> 2) + ((seed >>> 15) & 31)) & 255;
      raw[i + 2] = (140 + ((seed >>> 10) & 63)) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const pngBuf = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    mkChunk('IHDR', ihdr),
    mkChunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    mkChunk('IEND', Buffer.alloc(0)),
  ]);
  expect(pngBuf.length * 10).toBeGreaterThan(30 * 1024 * 1024);
  const paths = [];
  for (let i = 0; i < 10; i++) {
    const p = testInfo.outputPath(`photo_${i + 1}.png`);
    await writeFile(p, pngBuf);
    paths.push(p);
  }
  await page.setInputFiles('#pick', paths);
  await expect(page.locator('.pg')).toHaveCount(10, { timeout: 30_000 });
  const out = await exported(page);
  console.log(
    `IMAGE_COMPRESSION_BENCHMARK raw=${(pngBuf.length * 10 / 1e6).toFixed(1)}MB exported=${(out.bytes.length / 1e6).toFixed(2)}MB`,
  );
  expect(out.bytes.length).toBeLessThan(8 * 1024 * 1024);
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(10);
});

test('shows Create & Convert tools (JPG, Word/PPT/Excel, HTML, MD/TXT, CSV) and converts HTML to PDF', async ({
  page,
}) => {
  await expect(page.locator('#dir')).toContainText('Images to PDF');
  await expect(page.locator('#dir')).toContainText('Word, PPT & Excel');
  await expect(page.locator('#dir')).toContainText('HTML to PDF');
  await expect(page.locator('#dir')).toContainText('Text & Markdown');
  await expect(page.locator('#dir')).toContainText('CSV Table to PDF');
  await expect(page.locator('#dir')).toContainText('PDF to Word / Images');

  await page.click('#hcats [data-cat="Create"]');
  await expect(page.locator('#dir .tl')).toHaveCount(6);

  await page.click('[data-home="html2pdf"]');
  await expect(page.locator('#app')).toBeVisible();
  await page.fill('#htmlin', '<h1>Hello Studio</h1><p>Direct HTML conversion.</p>');
  await page.click('[data-act="mkhtml"]');
  await expect(page.locator('.pg')).toHaveCount(1);
  const txt = (await exported(page, 'txt')).bytes.toString();
  expect(txt).toContain('Hello Studio');
});

test('going back home and picking another tool clears the previous PDF', async ({ page }) => {
  await add(page, file('first.pdf', await pdf(2, () => 'First document')));
  await expect(page.locator('.pg')).toHaveCount(2);
  await page.click('#app [data-act="home"]');
  await expect(page.locator('#home')).toBeVisible();
  await page.click('#dir [data-home="split"]');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('.pg')).toHaveCount(0);
  await expect(page.locator('#empty')).toBeVisible();
});

const mkNoisyWav = (seconds = 1.6, sampleRate = 16000) => {
  const numSamples = Math.floor(seconds * sampleRate);
  const buf = Buffer.alloc(44 + numSamples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + numSamples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(numSamples * 2, 40);
  let seed = 1337;
  for (let i = 0; i < numSamples; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = ((seed >>> 16) / 32768 - 1) * 0.08;
    const hum = 0.06 * Math.sin((2 * Math.PI * 50 * i) / sampleRate);
    // Voice tone present between 0.5s and 1.1s; edges are pure static + hum
    const active = i > sampleRate * 0.5 && i < sampleRate * 1.1 ? 0.35 * Math.sin((2 * Math.PI * 440 * i) / sampleRate) : 0;
    const s = Math.max(-1, Math.min(1, white + hum + active));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
};

const mkSamplePng = async (w = 640, h = 480) => {
  const zlib = await import('node:zlib');
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const mkChunk = (t, d) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length, 0);
    const tb = Buffer.from(t);
    const cb = Buffer.alloc(4);
    cb.writeUInt32BE(crc32(Buffer.concat([tb, d])), 0);
    return Buffer.concat([l, tb, d, cb]);
  };
  const stride = 1 + w * 4;
  const raw = Buffer.alloc(stride * h);
  let seed = 98765;
  for (let y = 0; y < h; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < w; x++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const o = y * stride + 1 + x * 4;
      raw[o] = (x + (seed >>> 24)) & 255;
      raw[o + 1] = (y + (seed >>> 16)) & 255;
      raw[o + 2] = 180;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    mkChunk('IHDR', ihdr),
    mkChunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    mkChunk('IEND', Buffer.alloc(0)),
  ]);
};

test('Media Studio compresses and converts batch images with live savings and ZIP download', async ({ page }) => {
  await page.click('#hero [data-act="media"]');
  await expect(page.locator('#media')).toBeVisible();

  const imgA = await mkSamplePng(800, 600);
  const imgB = await mkSamplePng(800, 600);
  await page.setInputFiles('#m-file-in', [file('a.png', imgA, 'image/png'), file('b.png', imgB, 'image/png')]);
  await page.click('#m-run');
  await expect(page.locator('.m-img-item')).toHaveCount(2);
  await expect(page.locator('.m-pill.good').first()).toContainText('smaller');

  const [zipDl] = await Promise.all([page.waitForEvent('download'), page.click('#m-dl-zip')]);
  expect(zipDl.suggestedFilename()).toBe('mypdf-media-images.zip');
  const zipBytes = await readFile(await zipDl.path());
  expect(zipBytes.length).toBeLessThan(imgA.length);

  await page.click('[data-mtool="m_img_conv"]');
  await page.selectOption('#mo-conv-fmt', 'jpg');
  await page.click('#m-run');
  await expect(page.locator('.m-img-item')).toHaveCount(2);
  await expect(page.locator('.m-fname').first()).toContainText('.jpg');
});

test('Media Studio clears audio noise cleanly with A/B preview and measurable noise reduction', async ({ page }) => {
  await page.click('#dir [data-home="m_aud_clean"]');
  await expect(page.locator('#media')).toBeVisible();
  const noisyWav = mkNoisyWav(1.6, 16000);
  await page.setInputFiles('#m-file-in', file('hiss.wav', noisyWav, 'audio/wav'));
  await page.click('#m-run');

  await expect(page.locator('#media audio[src^="blob:"]')).toBeVisible();
  await page.click('[data-ab="orig"]');
  await expect(page.locator('#media audio[src^="blob:"]')).toBeVisible();
  await page.click('[data-ab="out"]');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  expect(dl.suggestedFilename()).toBe('hiss-cleaned.wav');
  const outWav = await readFile(await dl.path());
  expect(outWav.subarray(0, 4).toString()).toBe('RIFF');

  // Verify leading 0.25s noise-only segment amplitude dropped dramatically compared to input noise
  const rmsSeg = (buf, fromSample, count) => {
    let s = 0;
    for (let i = 0; i < count; i++) {
      const v = buf.readInt16LE(44 + (fromSample + i) * 2) / 32768;
      s += v * v;
    }
    return Math.sqrt(s / count);
  };
  const inNoiseRms = rmsSeg(noisyWav, 1000, 2000);
  const outNoiseRms = rmsSeg(outWav, 1000, 2000);
  expect(outNoiseRms).toBeLessThan(inNoiseRms * 0.45);
});

const mkSampleAvi = (w = 64, h = 48, fps = 16, seconds = 1) => {
  const frames = fps * seconds;
  const frameBytes = w * h * 3;
  const spf = 8000 / fps;
  const audChunkBytes = spf * 2;
  const fourcc = (s) => Buffer.from(s, 'ascii');
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0, 0);
    return b;
  };
  const u16 = (n) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(n & 0xffff, 0);
    return b;
  };
  const chunk = (id, payload) => Buffer.concat([fourcc(id), u32(payload.length), payload]);
  const list = (type, ...parts) => {
    const body = Buffer.concat([fourcc(type), ...parts]);
    return Buffer.concat([fourcc('LIST'), u32(body.length), body]);
  };

  // avih (56 bytes)
  const avih = Buffer.alloc(56);
  avih.writeUInt32LE(Math.round(1_000_000 / fps), 0); // dwMicroSecPerFrame
  avih.writeUInt32LE(frameBytes * fps + 16000, 4); // dwMaxBytesPerSec
  avih.writeUInt32LE(0x10, 12); // dwFlags
  avih.writeUInt32LE(frames, 16); // dwTotalFrames
  avih.writeUInt32LE(2, 24); // dwStreams
  avih.writeUInt32LE(frameBytes, 28); // dwSuggestedBufferSize
  avih.writeUInt32LE(w, 32);
  avih.writeUInt32LE(h, 36);

  // Video strh (56) + strf BITMAPINFOHEADER (40)
  const vStrh = Buffer.alloc(56);
  vStrh.write('vids', 0, 'ascii');
  vStrh.write('DIB ', 4, 'ascii');
  vStrh.writeUInt32LE(1, 20); // dwScale
  vStrh.writeUInt32LE(fps, 24); // dwRate
  vStrh.writeUInt32LE(frames, 32); // dwLength
  vStrh.writeUInt32LE(frameBytes, 36);
  vStrh.writeUInt16LE(w, 52);
  vStrh.writeUInt16LE(h, 54);
  const vStrf = Buffer.alloc(40);
  vStrf.writeUInt32LE(40, 0);
  vStrf.writeInt32LE(w, 4);
  vStrf.writeInt32LE(h, 8);
  vStrf.writeUInt16LE(1, 12);
  vStrf.writeUInt16LE(24, 14);
  vStrf.writeUInt32LE(frameBytes, 20);

  // Audio strh (56) + strf WAVEFORMATEX (18)
  const aStrh = Buffer.alloc(56);
  aStrh.write('auds', 0, 'ascii');
  aStrh.writeUInt32LE(2, 20); // dwScale = blockAlign
  aStrh.writeUInt32LE(16000, 24); // dwRate = nAvgBytesPerSec
  aStrh.writeUInt32LE(8000 * seconds, 32);
  aStrh.writeUInt32LE(audChunkBytes, 36);
  aStrh.writeUInt32LE(2, 44); // dwSampleSize
  const aStrf = Buffer.concat([u16(1), u16(1), u32(8000), u32(16000), u16(2), u16(16), u16(0)]);

  const hdrl = list('hdrl', chunk('avih', avih), list('strl', chunk('strh', vStrh), chunk('strf', vStrf)), list('strl', chunk('strh', aStrh), chunk('strf', aStrf)));
  const moviParts = [];
  let sampleIdx = 0;
  for (let f = 0; f < frames; f++) {
    const rgb = Buffer.alloc(frameBytes);
    const barX = (f * 4) % Math.max(8, w - 12);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        const box = x >= barX && x < barX + 12 && y >= 12 && y < h - 12;
        rgb[o] = box ? 255 : 27;
        rgb[o + 1] = box ? 255 : 20;
        rgb[o + 2] = box ? 255 : f % 2 ? 229 : 140;
      }
    }
    const pcm = Buffer.alloc(audChunkBytes);
    for (let s = 0; s < spf; s++, sampleIdx++) {
      pcm.writeInt16LE(Math.round(0.35 * Math.sin((2 * Math.PI * 440 * sampleIdx) / 8000) * 32767), s * 2);
    }
    moviParts.push(chunk('00dc', rgb), chunk('01wb', pcm));
  }
  const body = Buffer.concat([fourcc('AVI '), hdrl, list('movi', ...moviParts)]);
  return Buffer.concat([fourcc('RIFF'), u32(body.length), body]);
};

test('Media Studio compresses audio, compresses video, and extracts audio via local FFmpeg WASM', async ({
  page,
}) => {
  // 1) Audio compression WAV -> compact MP3 via FFmpeg WASM
  await page.click('#hcats [data-cat="Media"]');
  await page.click('[data-home="m_aud_comp"]');
  await expect(page.locator('#media')).toBeVisible();

  const wav = mkNoisyWav(1.5, 16000);
  await page.setInputFiles('#m-file-in', file('voice.wav', wav, 'audio/wav'));
  await page.selectOption('#mo-aud-fmt', 'mp3');
  await page.selectOption('#mo-aud-br', '64k');
  await page.click('#m-run');
  await expect(page.locator('#media audio[src^="blob:"]')).toBeVisible({ timeout: 60_000 });
  const [mp3Dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  expect(mp3Dl.suggestedFilename()).toBe('voice-compressed.mp3');
  const mp3Bytes = await readFile(await mp3Dl.path());
  expect(mp3Bytes.length).toBeLessThan(wav.length * 0.5);

  // 2) Compress an uncompressed AVI video+audio clip to MP4, then extract MP3 soundtrack
  const aviBuf = mkSampleAvi(64, 48, 16, 1);
  await page.click('[data-mtool="m_vid_comp"]');
  await page.setInputFiles('#m-file-in', file('clip.avi', aviBuf, 'video/x-msvideo'));
  await page.selectOption('#mo-vid-scale', 'keep');
  await page.click('#m-run');
  await expect(page.locator('#media video[src^="blob:"]')).toBeVisible({ timeout: 60_000 });
  const [mp4Dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  expect(mp4Dl.suggestedFilename()).toBe('clip-compressed.mp4');
  const mp4Bytes = await readFile(await mp4Dl.path());
  expect(mp4Bytes.length).toBeGreaterThan(500);
  expect(mp4Bytes.length).toBeLessThan(aviBuf.length * 0.35);

  await page.click('[data-mtool="m_vid_aud"]');
  await page.setInputFiles('#m-file-in', file('clip.mp4', mp4Bytes, 'video/mp4'));
  await page.click('#m-run');
  await expect(page.locator('#media audio[src^="blob:"]')).toBeVisible({ timeout: 60_000 });
  const [extDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  expect(extDl.suggestedFilename()).toBe('clip-audio.mp3');
  const extBytes = await readFile(await extDl.path());
  expect(extBytes.length).toBeGreaterThan(500);
});

for (const scheme of ['light', 'dark'])
  test(`Media Studio accessibility and Command Palette jump (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.click('#hero [data-act="enter"]');
    await page.keyboard.press('Control+k');
    await page.fill('#q', 'noise');
    await expect(page.locator('#hits')).toContainText('Clean Audio Noise');
    await page.click('#hits [data-hit="m_aud_clean"]');
    await expect(page.locator('#media')).toBeVisible();

    for (const tid of ['m_img_comp', 'm_img_conv', 'm_vid_comp', 'm_vid_aud', 'm_aud_comp', 'm_aud_clean']) {
      await page.click(`[data-mtool="${tid}"]`);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations).toEqual([]);
    }
  });

test('Media Studio has zero sideways scroll on 360px mobile and 768px tablet', async ({ page }) => {
  await page.click('#hero [data-act="media"]');
  await page.setInputFiles('#m-file-in', file('long-photo-filename-from-mobile-camera.png', await mkSamplePng(320, 240), 'image/png'));
  await page.click('#m-run');
  await expect(page.locator('.m-img-item')).toHaveCount(1);

  for (const [width, height] of [
    [360, 740],
    [768, 1024],
    [1024, 700],
  ]) {
    await page.setViewportSize({ width, height });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over).toBeLessThanOrEqual(0);
  }
});
