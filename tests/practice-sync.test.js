import test from 'node:test';
import assert from 'node:assert/strict';
import { exams, newAttempt } from '../js/practice/model.js';
import { cleanSheet, createAccountStore, isStale, load, resetSheet, saveSession, useAccount } from '../js/practice/storage.js';
import { gradedMistakes, practiceRef, questionLabel } from '../js/practice/mistakes.js';
import { createPracticeSync } from '../js/practice/sync.js';
import { itemToRow, rowToItem } from '../js/questions.js';
import { normalizeImportItems } from '../js/validator.js';

const exam = exams[0];
const slot = exam.id + ':0';
function device(t) {
  const data = new Map();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return data.size; }, key: i => [...data.keys()][i],
    getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k),
  } });
  t.after(() => {
    useAccount(null);
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else delete globalThis.localStorage;
  });
}

function connect(t, rpc, rows = []) {
  const states = [];
  const client = {
    rpc,
    from(name) {
      assert.equal(name, 'practice_progress');
      return { select() { return this; }, eq(column, id) {
        assert.equal(column, 'user_id');
        assert.equal(id, 'owner');
        return { data: rows };
      } };
    },
  };
  const sync = createPracticeSync(client, 'owner', {
    status: state => states.push(state), changed() {}, added() {},
  });
  useAccount(sync.store);
  t.after(sync.stop);
  return { sync, states };
}

test('only final errors or instant errors are collected, with no private material', async () => {
  const a = newAttempt();
  a.answers = { Q1: 2, Q2: exam.questions[1].answer, invalid: 1 };
  a.privateFile = 'cards.json';
  a.unlock = 'not-for-sync';
  const payload = cleanSheet(slot, { base: { attempt: a } });
  assert.doesNotMatch(JSON.stringify(payload), /privateFile|invalid|unlock|cards.json/);
  assert.deepEqual(await gradedMistakes(slot, payload), []);
  payload.base.attempt.instant = true;
  const misses = await gradedMistakes(slot, payload);
  assert.deepEqual(misses.map(m => m.id), ['Q1']);
  assert.match(misses[0].explanation, /培う/);
  payload.base.attempt.instant = false;
  payload.base.attempt.submitted = true;
  assert.deepEqual(await gradedMistakes(slot, payload), misses);
  payload.base.attempt.answers.Q1 = exam.questions[0].answer;
  assert.deepEqual(await gradedMistakes(slot, payload), []);
});

test('all slots have valid mistake metadata and unique notebook keys, including listening', async () => {
  let count = 0;
  for (const paper of exams) {
    const a = newAttempt(true);
    for (const q of paper.questions) a.answers[q.id] = q.answer === 1 ? 2 : 1;
    const misses = await gradedMistakes(paper.id + ':0', { base: { attempt: a } });
    assert.equal(misses.length, paper.questions.length);
    const items = normalizeImportItems(misses.map(m => ({
      sourceExam: paper.id, number: Number(m.id.slice(1)) + (m.id.startsWith('L') ? 100 : 0),
      sourceNote: '真题练习 · ' + m.id, category: m.category, stem: m.stem,
      explanation: m.explanation, wrongReason: 'test', page: m.page, userAnswer: a.answers[m.id],
      correctAnswer: m.answer, options: Array(m.choices).fill('test'),
    })));
    items.forEach((item, i) => {
      const result = rowToItem(itemToRow(item));
      assert.equal(result.optionExplanations.length, misses[i].choices);
      assert.equal(questionLabel(result), misses[i].id);
      assert.equal(practiceRef(result).exam.id, paper.id);
    });
    count += items.length;
  }
  assert.equal(count, 2120);
});

test('guest progress requires explicit import, stays separate and cannot undo a synced reset', t => {
  device(t);
  const guest = load(exam, 0);
  guest.a = newAttempt(true);
  guest.a.answers.Q1 = 2;
  assert.ok(saveSession(guest));
  const first = createAccountStore('first', () => {});
  useAccount(first);
  assert.equal(load(exam, 0).a, null);
  for (const [key, payload] of first.importable()) first.enqueue(key, payload);
  assert.equal(load(exam, 0).a.answers.Q1, 2);
  useAccount(createAccountStore('second', () => {}));
  assert.equal(load(exam, 0).a, null);
  useAccount(first);
  resetSheet(exam, 0, false);
  assert.equal(first.importable().size, 0);
  assert.equal(load(exam, 0).a, null);
  useAccount(null);
  assert.equal(load(exam, 0).a.answers.Q1, 2);
});

test('reload retries the exact mutation after failure, preserving new answers typed during upload', async t => {
  device(t);
  let first;
  const offline = connect(t, async (name, args) => {
    first = args;
    throw new Error('offline');
  });
  const sheet = load(exam, 0);
  sheet.a = newAttempt(true);
  sheet.a.answers.Q1 = 2;
  saveSession(sheet);
  await offline.sync.flush();
  assert.equal(offline.states.at(-1), 'error');
  offline.sync.stop();
  const writes = [];
  const { sync, states } = connect(t, async (name, args) => {
    writes.push(args);
    if (writes.length === 1) {
      const next = load(exam, 0);
      next.a.current = 1;
      next.a.flags.push('Q2');
      next.a.audioTime = 71.5;
      assert.ok(saveSession(next));
    }
    return { data: { revision: args.p_revision + 1, added: 0 } };
  });
  await sync.flush(true);
  assert.deepEqual(writes[0], first);
  assert.equal(writes[1].p_revision, 1);
  assert.equal(writes[1].p_owner, 'owner');
  assert.equal(writes[1].p_payload.base.attempt.audioTime, 71.5);
  assert.deepEqual(writes[1].p_payload.base.attempt.flags, ['Q2']);
  assert.equal(sync.store.get(slot).pending.length, 0);
  assert.equal(states.at(-1), 'saved');
});

test('a second device restores the retry list, grading mode, bookmarks and position, then honors a reset', async t => {
  device(t);
  const base = newAttempt();
  base.submitted = true;
  const retry = newAttempt(true);
  retry.current = 1;
  retry.flags = ['L1'];
  retry.audioTime = 65;
  const rows = [{ slot, revision: 3, payload: { active: 'retry', base: { attempt: base },
    retry: { ids: ['Q1', 'L1'], attempt: retry } } }];
  const { sync } = connect(t, null, rows);
  await sync.flush(true);
  const local = load(exam, 0, true);
  assert.deepEqual(local.a, retry);
  assert.deepEqual(local.list.map(q => q.id), ['Q1','L1']);
  rows[0] = { slot, revision: 4, payload: { active: 'base' } };
  await sync.flush(true);
  assert.ok(isStale(local));
  assert.equal(saveSession(local), false);
  assert.equal(load(exam, 0, true).a, null);
  assert.equal(load(exam, 0).a, null);
});

for (const keep of [true, false]) {
  test('a competing edit waits for explicit resolution, keep ' + (keep ? 'local' : 'remote'), async t => {
    device(t);
    const remote = newAttempt();
    remote.current = 4;
    const { sync, states } = connect(t, async (name, args) => {
      if (!args.p_revision) return { data: { conflict: true, revision: 3, payload: { base: { attempt: remote } } } };
      assert.equal(args.p_revision, 3);
      assert.equal(args.p_payload.base.attempt.current, 1);
      return { data: { revision: 4, added: 0 } };
    });
    const local = load(exam, 0);
    local.a = newAttempt();
    local.a.current = 1;
    saveSession(local);
    await sync.flush();
    assert.equal(states.at(-1), 'conflict');
    assert.equal(load(exam, 0).a.current, 1);
    await sync.resolve(slot, keep);
    assert.equal(load(exam, 0).a.current, keep ? 1 : 4);
    assert.equal(sync.store.get(slot).revision, keep ? 4 : 3);
  });
}
