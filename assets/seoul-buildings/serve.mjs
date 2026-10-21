// Local, read-only review server. No dependencies beyond Node and the project's Three.js.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const threeRoot = path.resolve(root, '../../frontend/node_modules/three');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.blend': 'application/octet-stream', '.md': 'text/plain; charset=utf-8' };
const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    const route = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const isVendor = route.startsWith('/vendor/');
    const base = isVendor ? threeRoot : root;
    const rel = isVendor ? route.slice(8) : route === '/' ? 'viewer.html' : route.slice(1);
    const file = path.resolve(base, rel);
    const within = path.relative(base, file);
    if (within.startsWith('..') || path.isAbsolute(within)) { res.writeHead(403).end(); return; }
    if (!isVendor && !/^(viewer\.html|exports[/\\]|sources[/\\]|renders[/\\]|reports[/\\]validation\.json|README\.md)/.test(rel)) {
      res.writeHead(404).end(); return;
    }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : await readFile(file));
  } catch { res.writeHead(404).end('Not found'); }
});
server.listen(Number(process.env.PORT || 4186), '127.0.0.1', () => {
  console.log('Asset review: http://127.0.0.1:' + server.address().port);
});
