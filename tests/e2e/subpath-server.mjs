import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const port = 4173;
const prefix = '/markdown-notes/';
const root = path.resolve('dist');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json',
};

http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (!pathname.startsWith(prefix)) {
      response.writeHead(404); response.end('Not found'); return;
    }
    let relative = pathname.slice(prefix.length) || 'index.html';
    if (relative.endsWith('/')) relative += 'index.html';
    let file = path.resolve(root, relative);
    if (!file.startsWith(`${root}${path.sep}`) && file !== root) {
      response.writeHead(403); response.end('Forbidden'); return;
    }
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    } catch {
      file = path.join(root, 'index.html');
    }
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    response.writeHead(500); response.end(String(error));
  }
}).listen(port, '127.0.0.1', () => console.log(`Subpath fixture: http://127.0.0.1:${port}${prefix}`));
