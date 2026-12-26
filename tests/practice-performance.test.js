import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaCache } from '../js/practice/media-cache.js';
import { exams, choose, newAttempt, wrongQuestions } from '../js/practice/model.js';
import { grid } from '../js/practice/view.js';
import { affectsProgress, catalogProgress, load, saveSession, write } from '../js/practice/storage.js';

test('catalog reads only stored attempts and never re-reads on selection', t => {
  const data = new Map([['other', 'text'], ['n1-papers-v1:selection', '{}']]);
  let reads = 0;
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return data.size; },
    key: i => [...data.keys()][i],
    getItem(key) { reads++; return data.get(key) ?? null; },
    setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const exam = exams[0];
  const session = load(exam, 0);
  session.a = newAttempt();
  choose(session.a, session.list[0], 2);
  assert.ok(saveSession(session));
  data.set('n1-papers-v1:2016-07:0','{');
  reads = 0;
  const snapshot = catalogProgress();
  assert.equal(reads, 2);
  assert.equal(snapshot(exam, 0).answers.Q1, 2);
  for (const paper of exams) for (let i = 0; i <= 4; i++) snapshot(paper, i);
  assert.equal(reads, 2);

  const older = load(exam, 0);
  const key = 'n1-papers-v1:' + session.key;
  assert.equal(affectsProgress(key, session), false);
  session.a.submitted = true;
  assert.ok(saveSession(session));
  assert.equal(affectsProgress(key, older), true);
  assert.equal(saveSession(older), false);
  assert.equal(load(exam, 0).a.submitted, true);
  write(session.key, null);
  assert.equal(saveSession(older), false);
  assert.equal(load(exam, 0).a, null);
});

test('instant feedback and wrong-question retries preserve original question IDs and local indices', () => {
  const list = exams[0].questions;
  const a = newAttempt(true);
  assert.equal(choose(a, list[0], 3), true);
  assert.equal(choose(a, list[0], 4), false);
  choose(a, list.at(-1), 1);
  assert.deepEqual(wrongQuestions(a, list), []);
  a.submitted = true;
  const retry = wrongQuestions(a, list);
  assert.deepEqual(retry.map(q => q.id), ['Q1','L30']);
  const html = grid(retry, newAttempt(), true);
  assert.match(html, /data-jump="1"[^>]*aria-label="L30 未答"/);
});

test('media cache reuses the recording across grading, bounds page URLs and releases on retry or exit', async () => {
  let requests = 0;
  const released = [];
  const cache = createMediaCache(async () => 'url' + ++requests, url => released.push(url));
  const get = (name, refresh = false) =>
    cache.get('test', name, name.endsWith('mp3') ? 'audio/mpeg' : 'image/png', new AbortController().signal, refresh);
  const recording = await get('listening.mp3');
  const page = await get('1.png');
  for (let i = 2; i <= 6; i++) await get(i + '.png');
  assert.equal(await get('1.png'), page);
  await get('7.png');
  assert.deepEqual(released, ['url3']);
  assert.equal(await get('listening.mp3'), recording);
  assert.equal(requests, 8);
  assert.notEqual(await get('listening.mp3', true), recording);
  assert.ok(released.includes(recording));
  cache.clear();
  assert.equal(new Set(released).size, requests);
  assert.equal(released.length, requests);
});

test('late page downloads cannot populate cache after cancellation', async () => {
  const released = [];
  const cache = createMediaCache(async () => 'late', url => released.push(url));
  const request = new AbortController();
  const pending = cache.get('test','1.png','image/png',request.signal);
  request.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  cache.clear();
  assert.deepEqual(released, ['late']);
});
