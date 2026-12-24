/* ---------- Tool artwork: a page doing the thing. .a is the part that moves on hover ---------- */
const sh = (x, y, w, h) => `<rect class="s" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>`,
  ln = (...a) => `<path class="l" d="${a.map((l) => `M${l[0]} ${l[1]}h${l[2]}`).join('')}"/>`,
  an = (h, s) => `<g class="a" style="--h:${h}">${s}</g>`,
  rs = (d) => `<path class="rs" d="${d}"/>`,
  pgl = sh(14, 5, 36, 50),
  disc = (s) => `<circle class="r" cx="47" cy="47" r="13"/>${s}`;
const G = {
  create:
    pgl +
    ln([21, 14, 22], [21, 21, 14]) +
    an('scale(1.1)', disc('<path class="w" d="M47 41v12M41 47h12"/>')),
  img2pdf:
    sh(8, 12, 34, 40) +
    '<circle class="r" cx="20" cy="24" r="4"/>' +
    an(
      'translate(4px,-2px)',
      '<path class="rs" d="M12 44l9-10 6 6 5-5 6 9"/>' +
        sh(28, 8, 28, 36) +
        ln([34, 18, 16], [34, 25, 16]),
    ),
  office2pdf:
    an('translate(-3px,0)', sh(8, 10, 28, 42) + '<path class="rs" d="M15 24l4 10 3-6 3 6 4-10"/>') +
    an('translate(4px,2px)', sh(28, 14, 28, 42) + ln([34, 24, 16], [34, 31, 16], [34, 38, 10])),
  html2pdf:
    pgl +
    an('scale(1.08)', '<path class="rs" d="M25 26l-5 5 5 5M39 26l5 5-5 5M34 23l-4 16"/>'),
  text2pdf:
    pgl +
    ln([21, 16, 22], [21, 23, 22], [21, 30, 16]) +
    an('translate(3px,-2px)', '<path class="rs" d="M22 44h20M32 36v14"/>'),
  csv2pdf:
    pgl +
    an(
      'translate(0,-2px)',
      '<path class="rs" d="M19 20h26v24H19zM19 28h26M19 36h26M29 20v24"/>',
    ),
  pdf2other:
    an('translate(-4px,0)', sh(8, 10, 28, 42) + ln([14, 20, 16], [14, 27, 16])) +
    an('translate(4px,0)', disc('<path class="w" d="M42 47h10M48 43l4 4-4 4"/>')),
  organize:
    an('translate(-5px,-3px)', sh(8, 6, 30, 42)) +
    an(
      'translate(4px,3px)',
      sh(25, 16, 30, 42) + ln([32, 26, 16], [32, 33, 16]) + rs('M40 41v11M34.500 46.500h11'),
    ),
  split:
    an('translate(0,-5px)', sh(14, 4, 36, 24) + ln([21, 13, 20], [21, 20, 14])) +
    an('translate(0,5px)', sh(14, 37, 36, 24) + ln([21, 46, 20], [21, 53, 12])) +
    '<path class="rs" stroke-dasharray="5 6" d="M6 32.500h52"/>',
  rotate:
    an('rotate(90deg)', sh(18, 10, 28, 40) + ln([25, 20, 14], [25, 27, 10])) +
    rs('M52 12a26 26 0 0 1 6 20M58 32l-6-5M58 32l5-6'),
  remove:
    sh(8, 8, 32, 44) +
    ln([15, 18, 18], [15, 25, 18]) +
    an('translate(7px,5px) rotate(12deg)', sh(26, 16, 30, 42) + rs('M34 30l14 14M48 30l-14 14')),
  sign:
    pgl +
    ln([21, 15, 22], [21, 22, 16]) +
    an('translate(5px,-2px)', rs('M20 46c4-16 10-16 9-6s-6 8-2 0 8-6 9 0 5 2 8-2 4 3 14-3')),
  edit: pgl + ln([21, 42, 22], [21, 48, 14]) + an('scale(1.15)', rs('M23 17v-4h18v4M32 13v20')),
  crop: '<g opacity=".45">' + pgl + '</g>' + an('scale(.86)', rs('M8 16h40v40M16 8v40h40')),
  numbers:
    pgl +
    ln([21, 14, 22], [21, 21, 22]) +
    an('translate(0,-4px)', '<text x="32" y="49" text-anchor="middle">12</text>'),
  watermark:
    pgl +
    ln([21, 14, 22], [21, 48, 14]) +
    an(
      'rotate(-8deg)',
      '<text x="32" y="38" text-anchor="middle" transform="rotate(-40 32 32)" style="font-size:14px">COPY</text>',
    ),
  compress:
    '<rect class="l" x="8" y="5" width="48" height="54" rx="3" stroke-dasharray="4 5"/>' +
    an('scale(.78)', sh(20, 17, 24, 30) + ln([26, 25, 12], [26, 31, 12])) +
    rs('M7 58l9-9M16 55v-6h-6M57 6l-9 9M48 9v6h6'),
  gray:
    pgl +
    an(
      'rotate(180deg)',
      '<circle class="s" cx="32" cy="30" r="11"/><path class="k" d="M32 19a11 11 0 0 1 0 22z"/>',
    ),
  redact:
    pgl +
    ln([21, 14, 22], [21, 46, 16]) +
    an('translate(4px,0)', '<path class="k" d="M20 20h20v6H20zM20 31h26v6H20z"/>'),
  protect:
    pgl +
    ln([21, 15, 22], [21, 22, 22], [21, 29, 12]) +
    an(
      'translate(0,-3px)',
      disc(
        '<path class="w" d="M43 46v-3a4 4 0 0 1 8 0v3"/><rect x="41" y="46" width="12" height="8" rx="1.500" fill="#fff"/>',
      ),
    ),
  unlock:
    pgl +
    ln([21, 15, 22], [21, 22, 22], [21, 29, 12]) +
    an(
      'translate(0,-3px)',
      disc(
        '<path class="w" d="M43 46v-5a4 4 0 0 1 7.500-2"/><rect x="41" y="46" width="12" height="8" rx="1.500" fill="#fff"/>',
      ),
    ),
  clean:
    pgl +
    ln([21, 15, 22], [21, 22, 16]) +
    an(
      'translate(8px,6px) rotate(10deg)',
      '<path class="r" d="M24 36h22l9 9-9 9H24z"/><circle cx="46" cy="45" r="2.600" fill="#fff"/>',
    ),
  info:
    pgl +
    ln([21, 15, 22], [21, 22, 22], [21, 29, 12]) +
    an('scale(1.08)', disc('<path class="w" d="M47 46v7M47 40.500v.1"/>')),
  compare:
    an('translate(-4px,0)', sh(5, 10, 25, 38) + ln([10, 19, 15], [10, 26, 15], [10, 33, 15])) +
    an('translate(4px,0)', sh(34, 16, 25, 38) + ln([39, 25, 15], [39, 39, 15]) + rs('M39 32h14')),
  repair:
    an(
      'translate(-3px,0) rotate(-3deg)',
      '<path class="s" d="M17 5h16l-5 14 9 10-8 12 4 14H17a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z"/>',
    ) +
    an(
      'translate(3px,0) rotate(3deg)',
      '<path class="s" d="M38 5h9a3 3 0 0 1 3 3v44a3 3 0 0 1-3 3h-9l-4-14 8-12-9-10z"/>',
    ) +
    rs('M35 6l-5 13 9 10-8 12 5 13'),
  read:
    pgl +
    ln([21, 15, 22], [21, 22, 22], [21, 41, 22], [21, 48, 14]) +
    an('translate(0,12px)', rs('M6 32h52')),
  ai:
    pgl +
    ln([21, 14, 22], [21, 21, 16]) +
    an(
      'translate(2px,-3px)',
      '<path class="r" d="M30 29h24a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H42l-8 8v-8h-4a5 5 0 0 1-5-5V34a5 5 0 0 1 5-5z"/><path class="w" d="M32 37h20M32 44h12"/>',
    ),
  save: pgl + rs('M32 16v22M23 30l9 9 9-9'),
};
export const gl = (id) => `<svg class="g" viewBox="0 0 64 64" aria-hidden="true">${G[id]}</svg>`;
export const D = {
  img2pdf: 'Combine JPG, PNG or WebP photos cleanly without bloat',
  office2pdf: 'Convert Word, PowerPoint or Excel decks to PDF',
  html2pdf: 'Turn .html files or pasted markup into PDF',
  text2pdf: 'Turn Markdown or plain text notes into PDF',
  csv2pdf: 'Format CSV rows into clean PDF tables',
  pdf2other: 'Export PDF pages to JPG, PNG, Word, Markdown or CSV',
  organize: 'Join files and drag pages into order',
  split: 'Cut one file into several',
  rotate: 'Turn sideways pages upright',
  remove: "Take out pages you don't need",
  sign: 'Draw, type or upload a signature',
  edit: 'Add text, highlights, ink and stamps',
  crop: 'Trim margins or keep one area',
  numbers: 'Page 1 of 8, or Bates numbers',
  watermark: 'Mark every page as yours',
  compress: 'Fit email and upload limits',
  gray: 'Save colour ink when printing',
  redact: 'Black out private details for good',
  protect: 'Lock it with AES encryption',
  unlock: 'Drop a password you know',
  clean: 'Strip author, dates and history',
  info: 'See who made it, when and how',
  compare: 'Spot what changed between versions',
  repair: 'Rescue pages from a broken file',
  read: 'Copy out the text of any page',
  ai: 'Summarise, question or translate',
};
