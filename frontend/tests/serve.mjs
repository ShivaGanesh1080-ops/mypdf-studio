// Serves dist with the headers from vercel.json, so tests run under the real security policy.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const { headers } = JSON.parse(await readFile('../vercel.json', 'utf8'));
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  for (const h of headers)
    if (new RegExp(`^${h.source}$`).test(path))
      for (const { key, value } of h.headers) res.setHeader(key, value);
  try {
    const body = await readFile(join('dist', normalize(path === '/' ? '/index.html' : path)));
    res.setHeader(
      'Content-Type',
      types[extname(path)] || (path === '/' ? 'text/html' : 'application/octet-stream'),
    );
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(4173);
