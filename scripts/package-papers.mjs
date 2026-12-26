// Release only the authenticated ciphertext. Keep the key and originals outside Git.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { exams } from '../js/practice/model.js';

const destination = process.argv[2];
if (!destination) throw Error('Specify an empty output directory outside the repository');
const out = resolve(destination);
if (out === process.cwd() || out.startsWith(process.cwd() + '/')) throw Error('Use a directory outside the repository');
const privateDir = join(homedir(), '.local', 'share', 'n1-wrong-answer-site');
mkdirSync(privateDir, { mode: 0o700, recursive: true });
const keyPath = join(privateDir, 'papers-v1.key');
if (!existsSync(keyPath)) writeFileSync(keyPath, randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 });
const key = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'base64url');
const digests = [];
let total = 0;
let count = 0;
for (const exam of exams) {
  const folder = join(out, exam.id);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const first = exam.questions[0].pages[0];
  const last = exam.questions.at(-1).pages.at(-1);
  const names = Array.from({ length: last - first + 1 }, (_, i) => (first + i) + '.png');
  if (!exam.transcriptOnly) names.push('listening.mp3', 'transcript.pdf');
  if (!exam.transcriptOnly && exam.id !== '2026-07') names.push('notes.pdf');
  if (exam.id === '2026-12') names.push('cards.json');
  for (const name of names) {
    const path = exam.id + '/' + name;
    const original = readFileSync(join('papers-local', path));
    const iv = randomBytes(12);
    const context = Buffer.from('n1-v1/' + path);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(context);
    const sealed = Buffer.concat([iv, cipher.update(original), cipher.final(), cipher.getAuthTag()]);
    const check = createDecipheriv('aes-256-gcm', key, iv);
    check.setAAD(context);
    check.setAuthTag(sealed.subarray(-16));
    if (!Buffer.concat([check.update(sealed.subarray(12, -16)), check.final()]).equals(original)) throw Error(path);
    writeFileSync(join(folder, name + '.bin'), sealed, { flag: 'wx', mode: 0o644 });
    total += sealed.length;
    count++;
  }
  const file = exam.id + '.tar';
  execFileSync('tar', ['-cf', file, exam.id], { cwd: out, env: { ...process.env, COPYFILE_DISABLE: '1' } });
  digests.push(createHash('sha256').update(readFileSync(join(out, file))).digest('hex') + '  ' + file);
}
writeFileSync(join(out, 'paper-assets.sha256'), digests.join('\n') + '\n');
console.log(`${count} files verified, ${total} bytes, ${digests.length} archives`);
