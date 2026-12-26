import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PAPERS } from '../js/data/papers.js';
import { DECEMBER_NOTES } from '../js/data/notes-2026-12.js';
import { SEED_QUESTIONS } from '../js/data/seed-data.js';
import { choose, exams, newAttempt, restoreAttempt, selectQuestions, stats, verdict } from '../js/practice/model.js';
import { grid, controls, report } from '../js/practice/view.js';

const sources = JSON.parse(readFileSync(new URL('../scripts/sources.json', import.meta.url)));
const newest = exams[0];
const [first, second] = newest.questions;

test('one paper per sitting for 2017–26 except July 2020, plus two 2016 papers', () => {
  const ids = Array.from({ length: 11 }, (_, i) => 2026 - i)
    .flatMap(year => [year + '-12',year + '-07']).filter(id => id !== '2020-07');
  assert.deepEqual(exams.map(e => e.id), ids);
  assert.deepEqual(Object.keys(sources).reverse(), ids);
  assert.equal(exams.flatMap(e => e.questions).length, 2120);
  assert.equal(exams.slice(0,19).flatMap(e => e.questions).length, 1906);
  assert.deepEqual(exams.filter(e => e.transcriptOnly).map(e => e.id), ['2026-12']);
});

test('all answer keys, listening choices, original page ranges and sections agree', () => {
  for (const [index, e] of exams.entries()) {
    const data = PAPERS[index];
    const source = sources[e.id];
    const questions = e.questions;
    assert.equal(data.written.split(' ').length, 13);
    assert.equal(data.listening.split(' ').length, 5);
    assert.equal(selectQuestions(e, 1).length, 25);
    assert.equal(new Set(questions.map(q => q.id)).size, questions.length);
    assert.equal(selectQuestions(e, 4).length, e.id >= '2022-12' ? 30 : e.id < '2017' ? 37 : 35);
    for (const q of questions) {
      assert.equal(q.choices, q.audio && q.part === 4 ? 3 : 4);
      assert.ok(q.type && q.answer >= 1 && q.answer <= q.choices, e.id + q.id);
      assert.ok(q.pages?.length && q.pages.every(p => p >= source.first && p <= source.last), e.id + q.id);
    }
    assert.equal(questions[0].pages[0], source.first);
    assert.equal(questions.at(-1).pages.at(-1), source.last);
    assert.equal(questions.at(-1).label.endsWith('質問 2'), true);
    assert.equal(questions.at(-2).label.endsWith('質問 1'), true);
  }
  assert.deepEqual(newest.questions[64].pages, [31,32]);
  assert.deepEqual(newest.questions.at(-1).pages, [57]);
  assert.ok(newest.questions.every(q => DECEMBER_NOTES[q.id]?.length > 5));
});

test('2025-12 matches all 35 previously verified wrong-answer keys', () => {
  const exam = exams.find(e => e.id === '2025-12');
  for (const q of SEED_QUESTIONS) {
    assert.equal(exam.questions[q.number-1].answer, q.correctAnswer, 'Q' + q.number);
  }
});

test('exam mode permits a change or deselection and withholds feedback until submitted', () => {
  const a = newAttempt();
  const list = [first,second];
  choose(a, first, 3);
  assert.equal(verdict(a,first), 'answered');
  assert.doesNotMatch(controls(list, a, { explanation: 'hidden' }), /正确|参考答案|hidden/);
  assert.doesNotMatch(grid(list, a, true), /right|wrong/);
  choose(a, first, 3);
  assert.equal(stats(a, list).blank, 2);
  choose(a, first, 4);
  choose(a, first, first.answer);
  a.submitted = true;
  choose(a, second, 1);
  assert.deepEqual(stats(a,list), { total: 2, right: 1, wrong: 0, blank: 1, answered: 0, done: 1 });
  assert.match(report(newest, list, a, false), /50%/);
  assert.match(controls(list, a), /参考答案/);
});

test('instant mode locks answers and keeps listening separate from written questions', () => {
  const a = newAttempt(true);
  const listen = selectQuestions(newest, 4);
  const short = listen.find(q => q.part === 4);
  choose(a, short, 4);
  assert.equal(verdict(a, short), 'blank');
  choose(a, first, 4);
  choose(a, first, first.answer);
  choose(a, listen[0], listen[0].answer);
  assert.equal(verdict(a,first), 'wrong');
  assert.equal(verdict(a,listen[0]), 'right');
  assert.equal(stats(a, listen).done, 1);
  assert.match(controls([first], a, { explanation: '<img>' }), /&lt;img&gt;/);
});

test('restored progress drops invalid choices and unknown IDs', () => {
  const a = newAttempt();
  a.current = 1;
  a.audioTime = 112;
  a.flags = ['Q1','Q99'];
  a.answers = { Q1: 1, Q2: 7, L1: 4 };
  const clean = restoreAttempt(a, [first,second]);
  assert.deepEqual(clean.flags, ['Q1']);
  assert.deepEqual(clean.answers, { Q1: 1 });
  assert.equal(clean.current, 1);
  assert.equal(clean.audioTime, 112);
  assert.equal(restoreAttempt(a, [first]), null);
});

test('local materials stay out of Git and practice restricts API and SDK access', () => {
  const html = readFileSync(new URL('../practice.html', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../.gitignore', import.meta.url), 'utf8'), /papers-local\//);
  assert.doesNotMatch(html, /unsafe-inline|<iframe/i);
  assert.match(html, /connect-src 'self' https:\/\/flpmblfscgcbrprwwckz\.supabase\.co;/);
  assert.match(html, /script-src 'self' https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.112\.4;/);
  assert.match(html, /media-src 'self' blob:/);
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /href="practice.html"/);
});

test('locally installed sets contain all referenced files', {
  skip: !existsSync(new URL('../papers-local/',import.meta.url)),
}, () => {
  for (const e of exams) {
    const dir = new URL('../papers-local/' + e.id + '/',import.meta.url);
    if (!existsSync(dir)) continue;
    const files = new Set(e.questions.flatMap(q => q.pages.map(n => n + '.png')));
    if (!e.transcriptOnly) files.add('listening.mp3');
    if (sources[e.id].notes) files.add('notes.pdf');
    if (sources[e.id].transcript) files.add('transcript.pdf');
    for (const name of files) assert.ok(existsSync(new URL(name, dir)), e.id + '/' + name);
  }
});

test('saved exam and retry round-trip through browser storage without double decoding', async () => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem: (key,value) => store.set(key,value), getItem: key => store.get(key) ?? null,
    removeItem: key => store.delete(key),
  } });
  try {
    const { load, write } = await import('../js/practice/storage.js');
    const base = load(newest, 0);
    const attempt = { ...newAttempt(), current: 1, flags: [first.id], answers: { Q1: 2 }, submitted: true };
    write(base.key, { attempt });
    const retry = load(newest, 0, true);
    write(retry.key, { ids: ['Q1'], attempt: newAttempt(true) });
    assert.deepEqual(load(newest, 0).a, attempt);
    assert.deepEqual(load(newest, 0, true).list, [first]);
    assert.equal(load(newest, 1).a, null);
    assert.equal(load(exams[1], 0).a, null);
    write(base.key, null);
    assert.equal(load(newest, 0).a, null);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
