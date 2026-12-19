// Publishing to GitHub with the Git Data API: every changed file lands in ONE commit.
//   1. GET  /repos/{o}/{r}/git/ref/heads/{branch}     current commit
//   2. GET  /repos/{o}/{r}/git/commits/{sha}           its tree
//   3. GET  /repos/{o}/{r}/git/trees/{tree}?recursive=1  what is there now
//   4. diff locally by git blob SHA (nothing is uploaded for unchanged files)
//   5. POST /git/blobs for each changed file
//   6. POST /git/trees  (base_tree + changed entries + deletions as sha:null)
//   7. POST /git/commits
//   8. PATCH /git/refs/heads/{branch}
// Only paths under MANAGED_PREFIXES (data/, media/) are ever added or deleted;
// the site code in the repo is left alone.

import { gitBlobSha, toBase64 } from './bytes.js';
import { MANAGED_PREFIXES } from './sitebuild.js';

export class GitHubError extends Error {
  constructor(status, message, step) {
    super(message);
    this.status = status;
    this.step = step;
  }
}

export function pagesUrl(owner, repo) {
  const o = String(owner || '').toLowerCase();
  const r = String(repo || '');
  if (r.toLowerCase() === `${o}.github.io`) return `https://${o}.github.io/`;
  return `https://${o}.github.io/${r}/`;
}

export function createGitHubClient({ owner, repo, token, apiBase = 'https://api.github.com', fetchImpl = globalThis.fetch }) {
  const base = `${apiBase.replace(/\/+$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  async function request(method, path, body, step) {
    let res;
    try {
      res = await fetchImpl(base + path, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError(0, 'network', step);
    }
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch { /* empty */ }
      throw new GitHubError(res.status, msg || res.statusText, step);
    }
    return res.status === 204 ? null : res.json();
  }
  return { request, owner, repo };
}

/** Maps an error to an i18n key `publish.err.<code>`. */
export function errorCode(err) {
  if (!(err instanceof GitHubError)) return 'unknown';
  if (err.status === 0) return 'network';
  if (err.status === 401) return 'token';
  if (err.status === 403) return 'forbidden';
  if (err.status === 404) return err.step === 'ref' ? 'notFound' : 'forbidden';
  if (err.status === 409 && err.step === 'ref') return 'emptyRepo';
  if (err.status === 422 && err.step === 'update') return 'conflict';
  return 'unknown';
}

export function isManaged(path) {
  return MANAGED_PREFIXES.some((p) => path.startsWith(p));
}

/** Pure diff: files is Map<path, Uint8Array>, remote is [{path, sha, type}]. */
export async function planChanges(files, remote) {
  const remoteBlobs = new Map(remote.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
  const changes = [];
  let unchanged = 0;
  for (const [path, bytes] of files) {
    const sha = await gitBlobSha(bytes);
    const was = remoteBlobs.get(path);
    if (was === sha) unchanged++;
    else changes.push({ path, kind: was ? 'update' : 'add', size: bytes.length, sha, bytes });
  }
  const deletions = [...remoteBlobs.keys()].filter((p) => isManaged(p) && !files.has(p)).sort();
  changes.sort((a, b) => a.path.localeCompare(b.path));
  return { changes, deletions, unchanged };
}

/** Reads the branch head and its full tree. */
export async function readRemote(client, branch) {
  const ref = await client.request('GET', `/git/ref/heads/${encodeURIComponent(branch)}`, null, 'ref');
  const headSha = ref.object.sha;
  const commit = await client.request('GET', `/git/commits/${headSha}`, null, 'tree');
  const tree = await client.request('GET', `/git/trees/${commit.tree.sha}?recursive=1`, null, 'tree');
  return { headSha, treeSha: commit.tree.sha, entries: tree.tree || [], truncated: Boolean(tree.truncated) };
}

/**
 * Full flow. onProgress({ step, done, total }) where step is one of
 * 'ref' | 'diff' | 'blobs' | 'tree' | 'commit' | 'update' | 'done'.
 * Returns { nothing: true } when the site already matches.
 */
export async function publish({ client, branch, files, message, onProgress = () => {}, plan }) {
  onProgress({ step: 'ref' });
  const remote = await readRemote(client, branch);
  if (remote.truncated) throw new GitHubError(0, 'tree truncated', 'tree');

  onProgress({ step: 'diff' });
  const p = plan ?? (await planChanges(files, remote.entries));
  if (!p.changes.length && !p.deletions.length) {
    onProgress({ step: 'done' });
    return { nothing: true, headSha: remote.headSha, unchanged: p.unchanged };
  }

  const entries = [];
  let done = 0;
  onProgress({ step: 'blobs', done, total: p.changes.length });
  for (const c of p.changes) {
    const blob = await client.request('POST', '/git/blobs', { content: toBase64(c.bytes), encoding: 'base64' }, 'blobs');
    entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
    onProgress({ step: 'blobs', done: ++done, total: p.changes.length });
  }
  for (const path of p.deletions) entries.push({ path, mode: '100644', type: 'blob', sha: null });

  onProgress({ step: 'tree' });
  const tree = await client.request('POST', '/git/trees', { base_tree: remote.treeSha, tree: entries }, 'tree');

  onProgress({ step: 'commit' });
  const commit = await client.request(
    'POST',
    '/git/commits',
    { message: message || 'Publish stories', tree: tree.sha, parents: [remote.headSha] },
    'commit',
  );

  onProgress({ step: 'update' });
  await client.request('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false }, 'update');

  onProgress({ step: 'done' });
  return {
    commitSha: commit.sha,
    added: p.changes.filter((c) => c.kind === 'add').length,
    updated: p.changes.filter((c) => c.kind === 'update').length,
    deleted: p.deletions.length,
    unchanged: p.unchanged,
  };
}

export function commitMessage(changes, deletions) {
  const slugs = new Set();
  for (const c of [...changes.map((c) => c.path), ...deletions]) {
    const m = /^data\/stories\/(.+)\.json$/.exec(c);
    if (m) slugs.add(m[1]);
  }
  const list = [...slugs].slice(0, 6).join(', ');
  return `Pagelark: publish ${changes.length} file(s), remove ${deletions.length}` + (list ? ` (${list})` : '');
}
