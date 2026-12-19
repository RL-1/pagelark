// A local stand-in for the parts of the GitHub REST API that the admin calls.
// It keeps a real little git object store in memory (blob SHAs are computed the
// way git does), so the admin's diff behaves exactly as against GitHub.
// Never used with a real token; it accepts any bearer token except "bad".

import http from 'node:http';
import { createHash } from 'node:crypto';

const sha1 = (buf) => createHash('sha1').update(buf).digest('hex');
const blobSha = (bytes) => sha1(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]));

export function createMockGitHub({ owner = 'owner', repo = 'pagelark', branch = 'main', files = new Map(), log = () => {}, delayMs = 0 } = {}) {
  const blobs = new Map(); // sha -> Buffer
  const trees = new Map(); // sha -> Map(path -> blobSha)   (flat, recursive view)
  const commits = new Map(); // sha -> { tree, parents, message }
  const refs = new Map(); // branch -> commit sha
  const history = []; // published commits, newest last
  let counter = 0;

  function putTree(map) {
    const sha = sha1(Buffer.from('tree:' + [...map].sort().map(([p, s]) => p + s).join('|') + ':' + counter++));
    trees.set(sha, new Map(map));
    return sha;
  }
  function putCommit(tree, parents, message) {
    const sha = sha1(Buffer.from(`commit:${tree}:${parents.join(',')}:${message}:${counter++}`));
    commits.set(sha, { tree, parents, message });
    return sha;
  }

  // Initial commit with the site files.
  const initial = new Map();
  for (const [path, bytes] of files) {
    const b = Buffer.from(bytes);
    const s = blobSha(b);
    blobs.set(s, b);
    initial.set(path, s);
  }
  refs.set(branch, putCommit(putTree(initial), [], 'Initial site'));

  const json = (res, status, body) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(body));
  };

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? JSON.parse(raw) : {};
  }

  async function handle(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, X-GitHub-Api-Version',
        'Access-Control-Max-Age': '600',
      });
      return res.end();
    }
    const url = new URL(req.url, 'http://mock');
    const path = url.pathname;
    log(req.method, path);
    if (delayMs && !path.startsWith('/__mock')) await new Promise((r) => setTimeout(r, delayMs));

    if (path === '/__mock/state') {
      const head = refs.get(branch);
      const tree = trees.get(commits.get(head).tree);
      return json(res, 200, { head, files: [...tree.keys()].sort(), commits: history });
    }
    if (path === '/__mock/file') {
      const head = refs.get(branch);
      const tree = trees.get(commits.get(head).tree);
      const s = tree.get(url.searchParams.get('path'));
      if (!s) return json(res, 404, { message: 'Not Found' });
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
      return res.end(blobs.get(s));
    }

    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ') || auth === 'Bearer bad') return json(res, 401, { message: 'Bad credentials' });

    const prefix = `/repos/${owner}/${repo}`;
    if (!path.startsWith(prefix)) return json(res, 404, { message: 'Not Found' });
    const p = path.slice(prefix.length);
    let m;

    if (req.method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
      const sha = refs.get(decodeURIComponent(m[1]));
      if (!sha) return json(res, 404, { message: 'Not Found' });
      return json(res, 200, { ref: `refs/heads/${m[1]}`, object: { sha, type: 'commit' } });
    }
    if (req.method === 'GET' && (m = /^\/git\/commits\/([0-9a-f]+)$/.exec(p))) {
      const c = commits.get(m[1]);
      if (!c) return json(res, 404, { message: 'Not Found' });
      return json(res, 200, { sha: m[1], tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })), message: c.message });
    }
    if (req.method === 'GET' && (m = /^\/git\/trees\/([0-9a-f]+)$/.exec(p))) {
      const t = trees.get(m[1]);
      if (!t) return json(res, 404, { message: 'Not Found' });
      const dirs = new Set();
      for (const fp of t.keys()) { const parts = fp.split('/'); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/')); }
      const tree = [
        ...[...dirs].map((d) => ({ path: d, mode: '040000', type: 'tree', sha: sha1(Buffer.from('dir:' + d)) })),
        ...[...t].map(([fp, s]) => ({ path: fp, mode: '100644', type: 'blob', sha: s, size: blobs.get(s).length })),
      ];
      return json(res, 200, { sha: m[1], tree, truncated: false });
    }
    if (req.method === 'POST' && p === '/git/blobs') {
      const body = await readBody(req);
      if (body.encoding !== 'base64' && body.encoding !== 'utf-8') return json(res, 422, { message: 'bad encoding' });
      const b = Buffer.from(body.content || '', body.encoding === 'base64' ? 'base64' : 'utf8');
      const s = blobSha(b);
      blobs.set(s, b);
      return json(res, 201, { sha: s, url: `${prefix}/git/blobs/${s}` });
    }
    if (req.method === 'POST' && p === '/git/trees') {
      const body = await readBody(req);
      const base = body.base_tree ? trees.get(body.base_tree) : new Map();
      if (body.base_tree && !base) return json(res, 422, { message: 'base_tree not found' });
      const next = new Map(base);
      for (const e of body.tree || []) {
        if (e.sha === null) { next.delete(e.path); continue; }
        if (!blobs.has(e.sha)) return json(res, 422, { message: `blob ${e.sha} not found` });
        next.set(e.path, e.sha);
      }
      return json(res, 201, { sha: putTree(next) });
    }
    if (req.method === 'POST' && p === '/git/commits') {
      const body = await readBody(req);
      if (!trees.has(body.tree)) return json(res, 422, { message: 'tree not found' });
      return json(res, 201, { sha: putCommit(body.tree, body.parents || [], body.message || '') });
    }
    if (req.method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      const body = await readBody(req);
      const b = decodeURIComponent(m[1]);
      const cur = refs.get(b);
      const c = commits.get(body.sha);
      if (!c) return json(res, 422, { message: 'commit not found' });
      if (!body.force && !c.parents.includes(cur)) return json(res, 422, { message: 'Update is not a fast forward' });
      const before = trees.get(commits.get(cur).tree);
      const after = trees.get(c.tree);
      const changed = [...after].filter(([fp, s]) => before.get(fp) !== s).map(([fp]) => fp);
      const deleted = [...before.keys()].filter((fp) => !after.has(fp));
      refs.set(b, body.sha);
      history.push({ sha: body.sha, message: c.message, changed, deleted });
      return json(res, 200, { ref: `refs/heads/${b}`, object: { sha: body.sha, type: 'commit' } });
    }
    return json(res, 404, { message: 'Not Found' });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => json(res, 500, { message: String(e) }));
  });
  return {
    server,
    history,
    listen: (port = 0, host = '127.0.0.1') => new Promise((r) => server.listen(port, host, () => r(server.address().port))),
    close: () => new Promise((r) => server.close(r)),
    /** For tests: simulate someone else pushing to the branch. */
    pushExternal(path, content) {
      const head = refs.get(branch);
      const t = new Map(trees.get(commits.get(head).tree));
      const b = Buffer.from(content);
      const s = blobSha(b);
      blobs.set(s, b);
      t.set(path, s);
      refs.set(branch, putCommit(putTree(t), [head], 'external'));
    },
  };
}
