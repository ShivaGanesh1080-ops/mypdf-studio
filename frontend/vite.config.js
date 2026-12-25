import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Writes sw.js with the exact files of this build, so the app opens offline after one visit.
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = ['./', './boot.js', './manifest.json', './favicon.svg', './icon-192.png'];
    for (const f of Object.keys(bundle)) if (/^assets\/.*\.(js|mjs|css|woff2)$/.test(f)) files.push(`./${f}`);
    const version = createHash('sha256').update(files.sort().join()).digest('hex').slice(0, 10);
    const source = readFileSync('src/sw.template.js', 'utf8')
      .replace('__VERSION__', version)
      .replace('__FILES__', JSON.stringify(files));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } } },
});
