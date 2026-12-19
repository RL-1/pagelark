import test from 'node:test';
import assert from 'node:assert/strict';
import { createZip, readZip, crc32 } from '../js/core/zip.js';
import { exportJson, exportZip, importBackup } from '../js/core/backup.js';
import { deflateRawSync } from 'node:zlib';

const stories = [{ id: '1', slug: 'a', title: 'Драфт', status: 'draft', pages: [{ text: 'x' }] }];
const media = new Map([['media/a.webp', new Uint8Array([1, 2, 3, 250])]]);

test('crc32 known value', () => {
  assert.equal(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

test('JSON and ZIP backups round-trip drafts and images', async () => {
  for (const bytes of [exportJson(stories, media), exportZip(stories, media)]) {
    const back = await importBackup(bytes);
    assert.deepEqual(back.stories, stories);
    assert.deepEqual([...back.media.get('media/a.webp')], [1, 2, 3, 250]);
  }
});

test('reads deflated zips made by other tools', async () => {
  const data = new TextEncoder().encode('hello hello hello hello');
  const comp = deflateRawSync(data);
  const stored = createZip([{ path: 'x.txt', bytes: comp }]);
  // patch method to deflate (8) and sizes in local + central headers
  const v = new DataView(stored.buffer);
  v.setUint16(8, 8, true); v.setUint32(14, crc32(data), true); v.setUint32(22, data.length, true);
  const cd = stored.length - 22 - (46 + 5);
  v.setUint16(cd + 10, 8, true); v.setUint32(cd + 16, crc32(data), true); v.setUint32(cd + 24, data.length, true);
  const [f] = await readZip(stored);
  assert.equal(new TextDecoder().decode(f.bytes), 'hello hello hello hello');
});

test('rejects files that are not backups', async () => {
  await assert.rejects(importBackup(new TextEncoder().encode('{"format":"other"}')));
  await assert.rejects(importBackup(createZip([{ path: 'x', bytes: new Uint8Array(1) }])));
});
