// Local preview: serves the static site and the API like Vercel does.
// Usage: DATABASE_URL=postgres://... node dev-server.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import handler from './api/index.js';

// Apply the same response headers as vercel.json (CSP etc.) so local testing matches production.
const vercelHeaders = JSON.parse(await fs.readFile(new URL('./vercel.json', import.meta.url), 'utf8')).headers
  .map((h) => ({ re: new RegExp(`^${h.source.replace(/\/\(\.\*\)/, '/.*')}$`), headers: h.headers }));

const root = path.join(path.dirname(new URL(import.meta.url).pathname), 'public');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain',
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  for (const h of vercelHeaders) if (h.re.test(url.pathname)) for (const { key, value } of h.headers) if (key !== 'Strict-Transport-Security') res.setHeader(key, value);
  if (url.pathname.startsWith('/api/')) return handler(req, res);
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  let file = path.join(root, p);
  if (!path.extname(file)) file += '.html';
  if (!file.startsWith(root)) { res.statusCode = 404; return res.end('Not found'); }
  try {
    const data = await fs.readFile(file);
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
}).listen(process.env.PORT || 3000, () => console.log(`http://localhost:${process.env.PORT || 3000}`));
