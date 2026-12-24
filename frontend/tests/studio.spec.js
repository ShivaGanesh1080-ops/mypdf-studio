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
