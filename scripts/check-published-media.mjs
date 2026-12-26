import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { exams } from '../js/practice/model.js';

const folder = process.argv[2];
const required = new Set();
for (const exam of exams) {
  for (let n = exam.questions[0].pages[0]; n <= exam.questions.at(-1).pages.at(-1); n++) {
    required.add(exam.id + '/' + n + '.png.bin');
  }
  if (!exam.transcriptOnly) {
    required.add(exam.id + '/listening.mp3.bin');
    required.add(exam.id + '/transcript.pdf.bin');
  }
  if (exam.id < '2026-07') required.add(exam.id + '/notes.pdf.bin');
  if (exam.id === '2026-12') required.add(exam.id + '/cards.json.bin');
}
let bytes = 0;
for (const name of readdirSync(folder, { recursive: true })) {
  const stat = statSync(join(folder, name));
  if (stat.isDirectory()) continue;
  assert(required.delete(name) && stat.isFile() && stat.size > 28, 'Invalid material: ' + name);
  bytes += stat.size;
}
assert.equal(required.size, 0, 'Missing: ' + [...required].join(', '));
assert(bytes < 990000000, 'Reserve room for the Pages application');
console.log('All encrypted files present:', bytes, 'bytes');
