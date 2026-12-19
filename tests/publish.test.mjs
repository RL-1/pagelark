import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockGitHub } from '../dev/mock-github.mjs';
import { createGitHubClient, publish, planChanges, readRemote, errorCode, pagesUrl, commitMessage } from '../js/core/publish.js';
import { gitBlobSha, utf8 } from '../js/core/bytes.js';
import { buildSiteFiles } from '../js/core/sitebuild.js';

const enc = (s) => utf8(s);

async function withMock(initial, fn) {
  const mock = createMockGitHub({ owner: 'me', repo: 'tales', files: new Map(Object.entries(initial).map(([k, v]) => [k, enc(v)])) });
  const port = await mock.listen(0);
  const calls = [];
  const fetchImpl = (url, init) => { calls.push(`${init?.method || 'GET'} ${new URL(url).pathname}`); return fetch(url, init); };
  const client = createGitHubClient({ owner: 'me', repo: 'tales', token: 'test-token', apiBase: `http://127.0.0.1:${port}`, fetchImpl });
  try { await fn({ mock, client, calls, port }); } finally { await mock.close(); }
}

test('git blob sha matches git', async () => {
  // `printf 'hello\n' | git hash-object --stdin`
  assert.equal(await gitBlobSha(enc('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
});

test('diff: unchanged files are skipped, managed stale files deleted, site code untouched', async () => {
  const files = new Map([['data/a.json', enc('A')], ['media/new.webp', enc('N')]]);
  const remote = [
    { path: 'data', type: 'tree', sha: 'x' },
    { path: 'data/a.json', type: 'blob', sha: await gitBlobSha(enc('A')) },
    { path: 'data/stories/old.json', type: 'blob', sha: '1' },
    { path: 'index.html', type: 'blob', sha: '2' },
  ];
  const plan = await planChanges(files, remote);
  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.changes.map((c) => [c.path, c.kind]), [['media/new.webp', 'add']]);
  assert.deepEqual(plan.deletions, ['data/stories/old.json']);
});

test('publish makes exactly one commit with all changes, then nothing on a re-run', async () => {
  await withMock({ 'index.html': '<!doctype html>', 'data/catalog.json': '{}', 'data/stories/gone.json': '{}' }, async ({ mock, client, calls }) => {
    const stories = [{ id: '1', slug: 'tale', title: 'Tale', lang: 'en', genre: 'drama', price: 5, freeUntil: 1, status: 'published', cover: 'media/c.webp', updatedAt: 9, pages: [{ text: 'one' }, { text: 'two' }] }];
    const { files } = await buildSiteFiles({ stories, getMedia: async () => new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 1, 2, 255]) });
    const steps = [];
    const res = await publish({ client, branch: 'main', files, message: 'test publish', onProgress: (p) => steps.push(p.step) });
    assert.equal(res.added, 2, 'story json + cover');
    assert.equal(res.updated, 1, 'catalog');
    assert.equal(res.deleted, 1, 'gone.json');
    assert.equal(mock.history.length, 1, 'one commit');
    const c = mock.history[0];
    assert.equal(c.message, 'test publish');
    assert.deepEqual(c.changed.sort(), ['data/catalog.json', 'data/stories/tale.json', 'media/c.webp']);
    assert.deepEqual(c.deleted, ['data/stories/gone.json']);
    assert.deepEqual([...new Set(steps)], ['ref', 'diff', 'blobs', 'tree', 'commit', 'update', 'done']);
    assert.deepEqual(calls.filter((x) => x.startsWith('POST') || x.startsWith('PATCH')), [
      'POST /repos/me/tales/git/blobs', 'POST /repos/me/tales/git/blobs', 'POST /repos/me/tales/git/blobs',
      'POST /repos/me/tales/git/trees', 'POST /repos/me/tales/git/commits', 'PATCH /repos/me/tales/git/refs/heads/main',
    ]);
    // binary survives the base64 round trip
    const remote = await readRemote(client, 'main');
    const cover = remote.entries.find((e) => e.path === 'media/c.webp');
    assert.equal(cover.sha, await gitBlobSha(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 1, 2, 255])));
    assert.ok(remote.entries.some((e) => e.path === 'index.html'), 'site code kept');

    const again = await publish({ client, branch: 'main', files });
    assert.equal(again.nothing, true);
    assert.equal(mock.history.length, 1, 'no empty commit');
  });
});

test('errors map to plain messages: bad token, missing branch, moved branch', async () => {
  await withMock({ 'index.html': 'x' }, async ({ mock, client, port }) => {
    const bad = createGitHubClient({ owner: 'me', repo: 'tales', token: 'bad', apiBase: `http://127.0.0.1:${port}` });
    await assert.rejects(readRemote(bad, 'main'), (e) => errorCode(e) === 'token');
    await assert.rejects(readRemote(client, 'nope'), (e) => errorCode(e) === 'notFound');
    const wrongRepo = createGitHubClient({ owner: 'me', repo: 'other', token: 't', apiBase: `http://127.0.0.1:${port}` });
    await assert.rejects(readRemote(wrongRepo, 'main'), (e) => errorCode(e) === 'notFound');

    // Someone pushes between our read and our ref update: we must not overwrite it.
    const files = new Map([['data/catalog.json', enc('{"x":1}')]]);
    const racing = {
      ...client,
      request: async (method, path, body, step) => {
        if (step === 'update') mock.pushExternal('README.md', 'other change');
        return client.request(method, path, body, step);
      },
    };
    await assert.rejects(publish({ client: racing, branch: 'main', files }), (e) => errorCode(e) === 'conflict');
  });
  const offline = createGitHubClient({ owner: 'a', repo: 'b', token: 't', apiBase: 'http://127.0.0.1:9', fetchImpl: () => Promise.reject(new TypeError('fetch failed')) });
  await assert.rejects(readRemote(offline, 'main'), (e) => errorCode(e) === 'network');
});

test('pages url and commit message', () => {
  assert.equal(pagesUrl('Owner', 'tales'), 'https://owner.github.io/tales/');
  assert.equal(pagesUrl('owner', 'owner.github.io'), 'https://owner.github.io/');
  assert.equal(commitMessage([{ path: 'data/stories/a.json' }, { path: 'media/x.webp' }], ['data/stories/b.json']), 'Pagelark: publish 2 file(s), remove 1 (a, b)');
});
