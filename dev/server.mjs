// Local development: serves the site and a mock of the GitHub API.
//   node dev/server.mjs            site on :4817, mock GitHub on :4818
//   PORT=5000 MOCK_PORT=5001 node dev/server.mjs
// In the admin, open Publish and set "API address" to http://127.0.0.1:4818,
// owner "owner", repo "pagelark", branch "main", any token (e.g. "test").

import http from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockGitHub } from './mock-github.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.PORT || 4817);
const MOCK_PORT = Number(process.env.MOCK_PORT || 4818);
const QUIET = process.env.QUIET === '1';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

export function startStatic(port = PORT, root = ROOT) {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = normalize(join(root, p));
      if (relative(root, file).startsWith('..') || /(^|\/)(node_modules|\.git)(\/|$)/.test(p)) { res.writeHead(403); return res.end(); }
      const s = await stat(file).catch(() => null);
      if (!s || !s.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(await readFile(file));
    } catch (e) {
      res.writeHead(500); res.end(String(e));
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}

/** The files a freshly pushed repo would hold: everything except dev tooling. */
export async function repoFiles(root = ROOT) {
  const out = new Map();
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', '.impeccable', 'tests', 'dev'].includes(e.name) || e.name.startsWith('.DS')) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else out.set(relative(root, full).split('\\').join('/'), await readFile(full));
    }
  }
  await walk(root);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const site = await startStatic(PORT);
  const mock = createMockGitHub({ files: await repoFiles(), log: QUIET ? () => {} : (...a) => console.log('[mock-github]', ...a) });
  await mock.listen(MOCK_PORT);
  console.log(`Pagelark site:   http://127.0.0.1:${PORT}/`);
  console.log(`Pagelark admin:  http://127.0.0.1:${PORT}/admin/`);
  console.log(`Mock GitHub API: http://127.0.0.1:${MOCK_PORT}  (owner/pagelark, branch main, any token)`);
  const stop = () => { site.close(); mock.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
