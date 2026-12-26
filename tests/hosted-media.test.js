import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, createCipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { importKey, decryptFile } from '../js/practice/vault.js';
import { exams } from '../js/practice/model.js';

test('encrypted release format interoperates with browser playback and binds to the original path', async () => {
  const raw = randomBytes(32);
  const iv = randomBytes(12);
  const path = '2018-12/listening.mp3';
  const sample = Buffer.from('example recording');
  const cipher = createCipheriv('aes-256-gcm', raw, iv);
  cipher.setAAD(Buffer.from('n1-v1/' + path));
  const file = Buffer.concat([iv, cipher.update(sample), cipher.final(), cipher.getAuthTag()]);
  const key = await importKey(raw.toString('base64url'));
  assert.equal(key.extractable, false);
  assert.deepEqual(Buffer.from(await decryptFile(file, path, key)), sample);
  await assert.rejects(decryptFile(file, '2023-07/listening.mp3', key));
});

test('Pages stages an explicit application root with an integrity-pinned archive for each exam', () => {
  const content = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const paths = content('scripts/paper-assets.sha256').trim().split('\n').map(s => {
    assert.match(s, /^[a-f0-9]{64}  \d{4}-\d\d\.tar$/);
    return s.slice(66,-4);
  });
  assert.deepEqual(paths, exams.map(e => e.id));
  const workflow = content('.github/workflows/deploy-pages.yml');
  assert.match(workflow, /sha256sum --strict --check/);
  assert.match(workflow, /path: public-site/);
  assert.doesNotMatch(workflow, /papers-local|papers-v1\.key/);
});
