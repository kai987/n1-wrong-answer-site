import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSync } from '../js/cloud-sync.js';

const calls = [];
let results = [];
const client = {
  from() {
    const call = { filters: [] };
    calls.push(call);
    return {
      select() { return this; },
      eq(key, value) { call.filters.push([key, value]); return this; },
      update(data) { call.patch = data; return this; },
      order() { return this; },
      range(first, last) { call.range = [first, last]; return results.shift(); },
      single() { return results.shift(); },
    };
  },
};
globalThis.window = { supabase: { createClient: () => client } };
const { saveReview, saveQuestion, loadQuestions } = await import('../js/repository.js');
delete globalThis.window;

test('paging uses the number returned by the server and fails on an incomplete result', async () => {
  calls.length = 0;
  const rows = Array.from({ length: 5 }, (_, i) => ({ id: String(i) }));
  results = [
    { count: 5, data: rows.slice(0, 2) },
    { data: rows.slice(2, 4) },
    { data: rows.slice(4) },
  ];
  const load = () => loadQuestions('learner', { ensureDefault: false });
  assert.deepEqual((await load()).map(q => q.id), rows.map(row => row.id));
  assert.deepEqual(calls.map(c => c.range[0]), [0,2,4]);
  assert.ok(calls.every(c => c.filters[0][1] === 'learner'));
  results = [{ count: 5, data: rows.slice(0, 2) }, { data: [] }];
  await assert.rejects(load(), /重新加载/);
});

test('changing the review schedule and editing content update disjoint columns', async () => {
  calls.length = 0;
  const question = { id: 'q', passage: 'x'.repeat(100000), reviewStep: 1, reviewCount: 5, nextReview: '2027-01-02', mastered: false, lastResult: 'known' };
  results = [{ data: {} }, { data: {} }];
  await saveReview(question, 'a');
  await saveQuestion(question, 'a');
  const [review, edit] = calls.map(c => c.patch);
  assert.equal(edit.passage, question.passage);
  assert.equal(review.review_count, 5);
  assert.ok(JSON.stringify(review).length < 250);
  assert.ok(Object.keys(review).every(k => !(k in edit)));
  for (const c of calls) assert.deepEqual(c.filters, [['id','q'], ['user_id','a']]);
});

test('late callbacks cannot overwrite a new session and duplicate writes are ignored', async t => {
  globalThis.document = { getElementById() { return null; } };
  t.after(() => { delete globalThis.document; });
  const state = { user: { id: 'a' } };
  const sync = createCloudSync(state);
  const completed = [];
  let finish, writes = 0;
  const task = () => sync('saving', () => {
    writes++;
    return new Promise(resolve => { finish = resolve; });
  }, result => completed.push(result), assert.fail);
  const pending = task();
  await task();
  assert.equal(writes, 1);
  const old = finish;
  state.user = { id: 'b' };
  const other = task();
  old('a');
  await pending;
  await task();
  assert.equal(writes, 2);
  finish('b');
  await other;
  assert.deepEqual(completed, ['b']);
});

test('editing a stale practice card cannot overwrite later automatic explanations', async () => {
  calls.length = 0;
  const question = { id: 'card', updatedAt: '2026-12-26T10:21:03.342001Z', options: [] };
  results = [{ error: { code: 'PGRST116' } }];
  await assert.rejects(saveQuestion(question, 'owner'), e => e.code === 'PGRST116');
  assert.deepEqual(calls[0].filters, [
    ['id','card'], ['user_id','owner'], ['updated_at', question.updatedAt],
  ]);
  assert.equal(Object.hasOwn(calls[0].patch, 'updated_at'), false);
});
