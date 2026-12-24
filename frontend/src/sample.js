import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
/* Made-up sample files for the Try a sample button. */
export async function buildSample() {
  const mk = async () => {
      const d = await PDFDocument.create();
      return {
        d,
        r: await d.embedFont(StandardFonts.Helvetica),
        b: await d.embedFont(StandardFonts.HelveticaBold),
      };
    },
    C = hex;
  const A = await mk(),
    para = (o, pg, t, x, y, w, s = 11, ld = 17) => {
      let l = '';
      const out = [];
      for (const k of t.split(' ')) {
        const n = l ? l + ' ' + k : k;
        if (o.r.widthOfTextAtSize(n, s) > w) {
          out.push(l);
          l = k;
        } else l = n;
      }
      out.push(l);
      out.forEach((q, i) => pg.drawText(q, { x, y: y - i * ld, size: s, font: o.r, color: C('#2b2b2b') }));
      return y - out.length * ld - 10;
    };
  const P = (o, w = 595, h = 842) => o.d.addPage([w, h]),
    H = (o, pg, t, y, s = 26) => pg.drawText(t, { x: 56, y, size: s, font: o.b, color: C('#12324a') });
  const wave = (pg, y, c, a, w = 595) =>
    pg.drawSvgPath(
      `M0 0 C ${w * 0.2} ${-a} ${w * 0.35} ${a} ${w * 0.55} 0 S ${w * 0.85} ${-a} ${w} 0 L ${w} 900 L 0 900 Z`,
      { x: 0, y, color: C(c) },
    );
  let p = P(A);
  p.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: C('#ffc94d') });
  p.drawCircle({ x: 430, y: 520, size: 92, color: C('#ff6a3d') });
  wave(p, 430, '#2f8fb5', 50);
  wave(p, 340, '#1c6d96', 42);
  wave(p, 230, '#12496e', 46);
  wave(p, 120, '#0b2f4d', 30);
  p.drawText('Lake survey', { x: 50, y: 730, size: 64, font: A.b, color: C('#0b2f4d') });
  p.drawText('Water levels after the monsoon', { x: 54, y: 696, size: 20, font: A.r, color: C('#0b2f4d') });
  p.drawText('Sample report', { x: 54, y: 46, size: 14, font: A.r, color: C('#ffffff') });
  p = P(A);
  H(A, p, 'What we measured', 760);
  let y = para(
    A,
    p,
    'Six gauges were read every morning for ten weeks. The lake rose 1.8 metres between the first and seventh week, then held steady. The north inlet filled first because its channel was cleared in May.',
    56,
    722,
    480,
  );
  y = para(
    A,
    p,
    'Two gauges went under water in week six and were read by boat until the level dropped. Those readings are marked in the table on page 4 and should be treated as approximate.',
    56,
    y,
    480,
  );
  p.drawRectangle({ x: 56, y: y - 230, width: 483, height: 220, color: C('#d9edf4') });
  [40, 95, 70, 150, 185, 165].forEach((h, i) =>
    p.drawRectangle({
      x: 86 + i * 75,
      y: y - 230,
      width: 46,
      height: h,
      color: C(i === 4 ? '#ff6a3d' : '#1c6d96'),
    }),
  );
  para(A, p, 'Highest reading at each gauge. Gauge 5 sits beside the spillway.', 56, y - 256, 480, 10);
  p = P(A);
  H(A, p, 'Level by week', 760);
  const pts = [20, 48, 90, 150, 210, 262, 300, 298, 292, 290];
  p.drawRectangle({ x: 56, y: 350, width: 483, height: 360, color: C('#f3f7f9') });
  for (let i = 1; i < 10; i++)
    p.drawLine({
      start: { x: 70 + (i - 1) * 50, y: 365 + pts[i - 1] },
      end: { x: 70 + i * 50, y: 365 + pts[i] },
      thickness: 5,
      color: C('#ff6a3d'),
    });
  pts.forEach((v, i) => {
    p.drawCircle({ x: 70 + i * 50, y: 365 + v, size: 6, color: C('#12324a') });
    p.drawText(String(i + 1), { x: 67 + i * 50, y: 330, size: 11, font: A.r });
  });
  para(
    A,
    p,
    'The lake gained most of its water between weeks three and seven. After that the spillway carried the extra flow away and the level stayed within ten centimetres.',
    56,
    290,
    480,
  );
  p = P(A);
  H(A, p, 'Gauge readings', 760);
  ['Gauge', 'Week 1', 'Week 4', 'Week 7', 'Week 10'].forEach((t, c) =>
    p.drawText(t, { x: 56 + c * 98, y: 732, size: 12, font: A.b }),
  );
  [
    ['North inlet', '0.4', '1.1', '1.9', '1.8'],
    ['East bank', '0.3', '0.9', '1.8', '1.7'],
    ['Temple steps', '0.2', '0.8', '1.7', '1.7'],
    ['South bund', '0.5', '1.2', '2.1', '2.0'],
    ['Spillway', '0.6', '1.4', '2.3', '2.1'],
    ['Island', '0.3', '1.0', '1.9*', '1.8'],
  ].forEach((r, i) => {
    if (i % 2 === 0) p.drawRectangle({ x: 48, y: 684 - i * 36, width: 500, height: 36, color: C('#e6f1f5') });
    r.forEach((t, c) => p.drawText(t, { x: 56 + c * 98, y: 697 - i * 36, size: 12, font: A.r }));
  });
  para(A, p, 'Metres above the dry season mark. * Read by boat.', 56, 452, 480, 10);
  p = P(A);
  H(A, p, 'Contacts', 760);
  [
    ['Survey lead', 'A. Example'],
    ['Email', 'survey@example.com'],
    ['Phone', '98765 43210'],
    ['Office', 'Lake Road, Block 4'],
  ].forEach((r, i) => {
    p.drawText(r[0], { x: 56, y: 710 - i * 34, size: 12, font: A.b });
    p.drawText(r[1], { x: 190, y: 710 - i * 34, size: 12, font: A.r });
  });
  H(A, p, 'Sign-off', 520, 20);
  para(A, p, 'I have checked these readings against the field book.', 56, 488, 480);
  p.drawLine({ start: { x: 56, y: 390 }, end: { x: 290, y: 390 }, thickness: 1 });
  p.drawText('Signature', { x: 56, y: 372, size: 11, font: A.r });
  p.drawLine({ start: { x: 350, y: 390 }, end: { x: 539, y: 390 }, thickness: 1 });
  p.drawText('Date', { x: 350, y: 372, size: 11, font: A.r });
  A.d.setTitle('Lake survey');
  A.d.setAuthor('Sample author');
  const Z = await mk();
  p = P(Z, 842, 595);
  p.drawRectangle({ x: 0, y: 0, width: 842, height: 595, color: C('#9bd0c0') });
  p.drawSvgPath('M140 330 C 120 160 330 90 470 130 S 760 180 720 350 S 480 520 330 480 S 160 470 140 330 Z', {
    x: 0,
    y: 595,
    color: C('#1c6d96'),
  });
  p.drawSvgPath(
    'M220 320 C 220 210 360 170 470 200 S 650 250 620 340 S 460 440 360 420 S 230 410 220 320 Z',
    { x: 0, y: 595, color: C('#12496e') },
  );
  p.drawEllipse({ x: 450, y: 300, xScale: 52, yScale: 28, color: C('#e8c26a') });
  [
    [180, 390],
    [470, 475],
    [715, 330],
    [560, 115],
    [250, 130],
    [450, 300],
  ].forEach((c, i) => {
    p.drawCircle({ x: c[0], y: c[1], size: 16, color: C('#ff6a3d') });
    p.drawText(String(i + 1), { x: c[0] - 5, y: c[1] - 6, size: 17, font: Z.b, color: C('#ffffff') });
  });
  p.drawText('Where the gauges are', { x: 36, y: 540, size: 28, font: Z.b, color: C('#0b2f4d') });
  p = P(Z, 842, 595);
  p.drawRectangle({ x: 0, y: 0, width: 842, height: 595, color: C('#ff8a5c') });
  p.drawCircle({ x: 620, y: 330, size: 70, color: C('#fff0c2') });
  p.drawSvgPath('M0 300 L 180 170 L 330 290 L 480 200 L 842 330 L 842 600 L 0 600 Z', {
    x: 0,
    y: 595,
    color: C('#8a3b52'),
  });
  wave(p, 240, '#3b2a57', 18, 842);
  wave(p, 130, '#241a3d', 14, 842);
  p.drawText('Spillway, week seven', { x: 36, y: 36, size: 24, font: Z.b, color: C('#ffffff') });

  return [
    ['Lake survey.pdf', await A.d.save()],
    ['Maps and views.pdf', await Z.d.save()],
  ];
}
