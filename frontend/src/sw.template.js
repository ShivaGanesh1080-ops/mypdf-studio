const SHELL = 'mypdf-shell-__VERSION__';
const EXTRAS = 'mypdf-extras-1'; // pdf.js fonts and OCR languages, kept after first use
const FILES = __FILES__;

self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((n) => n !== SHELL && n !== EXTRAS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  // Pages: newest version when online, saved copy when not.
  if (e.request.mode === 'navigate')
    return e.respondWith(fetch(e.request).catch(() => caches.match('./', { ignoreSearch: true })));
  // Built files never change under the same name, so the saved copy is always right.
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok && /\/(pdfjs|ocr|ffmpeg)\//.test(url.pathname)) {
            const copy = res.clone();
            e.waitUntil(caches.open(EXTRAS).then((c) => c.put(e.request, copy)));
          }
          return res;
        }),
    ),
  );
});
