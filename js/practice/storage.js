import { exams, restoreAttempt, selectQuestions } from './model.js';

const prefix = 'n1-papers-v1:';
const memory = new Map();
const examById = new Map(exams.map(exam => [exam.id, exam]));
let account;

function warn() {
  const message = globalThis.document?.getElementById('storageWarning');
  if (message) message.hidden = false;
}

function readLocal(key) {
  if (memory.has(key)) return memory.get(key);
  try { return localStorage.getItem(prefix + key); }
  catch { warn(); return null; }
}

function parse(raw) {
  try { return JSON.parse(raw); }
  catch { return null; }
}

function putLocal(key, value) {
  const raw = value == null ? null : JSON.stringify(value);
  try {
    if (raw === null) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
    warn();
  }
  return raw;
}

function keys(namespace) {
  const names = new Set(memory.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name?.startsWith(prefix)) names.add(name.slice(prefix.length));
    }
  } catch { warn(); }
  return [...names].filter(k => k.startsWith(namespace)).map(k => k.slice(namespace.length));
}

export function slotInfo(key) {
  const match = /^(\d{4}-\d{2}):([0-4])(:retry)?$/.exec(key);
  const exam = match && examById.get(match[1]);
  if (exam) return {
    exam, scope: Number(match[2]), slot: match[1] + ':' + match[2],
    kind: match[3] ? 'retry' : 'base',
  };
}

function cleanAttempt(info, data, retry) {
  let list = selectQuestions(info.exam, info.scope);
  if (retry) {
    const ids = new Set(Array.isArray(data?.ids) ? data.ids : []);
    list = list.filter(q => ids.has(q.id));
  }
  const attempt = restoreAttempt(data?.attempt, list);
  return { list, attempt };
}

// Restore only known fields and canonical question order. PostgreSQL JSONB
// reorders object keys, which must not look like another tab changing an answer.
export function cleanSheet(slot, data) {
  const info = slotInfo(slot);
  if (!info || info.slot !== slot) return null;
  const { attempt } = cleanAttempt(info, data?.base, false);
  if (!attempt) return { active: 'base' };
  const result = { active: 'base', base: { attempt } };
  if (attempt.submitted && data.retry) {
    const retry = cleanAttempt(info, data.retry, true);
    if (retry.attempt) {
      result.retry = { attempt: retry.attempt, ids: retry.list.map(q => q.id) };
      if (data.active === 'retry') result.active = 'retry';
    }
  }
  return result;
}

// A single localStorage entry holds the acknowledged revision and outbox.
// The oldest request is immutable so we can retry it after losing a response.
export function createAccountStore(userId, onWrite) {
  const namespace = 'account:' + userId + '/';
  function get(slot) {
    const row = parse(readLocal(namespace + slot));
    if (Number.isSafeInteger(row?.revision) && Array.isArray(row.pending)) return row;
    return { revision: 0, pending: [] };
  }
  const set = (slot, value) => putLocal(namespace + slot, value);
  const slots = () => keys(namespace).filter(key => slotInfo(key)?.slot === key);
  function enqueue(slot, payload) {
    const row = get(slot);
    const last = row.pending.at(-1);
    // Coalesce navigation/audio changes while retaining a graded sheet before a reset.
    if (row.pending.length > 1 && !last.barrier && payload.base &&
        (!last.payload.retry || payload.retry) &&
        (!last.payload.base?.attempt.submitted || payload.base.attempt.submitted) &&
        (!last.payload.retry?.attempt.submitted || payload.retry?.attempt.submitted)) row.pending.pop();
    const mutation = { id: crypto.randomUUID(), payload };
    if (!payload.base) mutation.barrier = true;
    row.pending.push(mutation);
    row.payload = payload;
    set(slot, row);
    onWrite(slot);
  }
  function importable() {
    const found = new Map();
    for (const key of keys('')) {
      const info = slotInfo(key);
      if (!info || info.slot !== key || get(key).payload) continue;
      const payload = cleanSheet(key, { base: parse(readLocal(key)), retry: parse(readLocal(key + ':retry')) });
      if (payload?.base) found.set(key, payload);
    }
    return found;
  }
  return { namespace, userId, get, set, slots, enqueue, importable };
}

export function useAccount(store) {
  account = store;
}

function read(key) {
  if (!account) return readLocal(key);
  if (key === 'selection') return readLocal(account.namespace + key);
  const { slot, kind } = slotInfo(key);
  const value = account.get(slot).payload?.[kind];
  return value ? JSON.stringify(value) : null;
}

export function write(key, value) {
  if (!account) return putLocal(key, value);
  if (key === 'selection') return putLocal(account.namespace + key, value);
  const { slot, kind } = slotInfo(key);
  const previous = account.get(slot).payload;
  const payload = value ? { ...previous, [kind]: value, active: kind }
    : kind === 'base' ? { active: 'base' } : { active: 'base', base: previous?.base };
  account.enqueue(slot, payload);
  return value ? JSON.stringify(value) : null;
}

export function resetSheet(exam, scope, retryOnly) {
  if (!retryOnly) write(attemptKey(exam, scope), null);
  if (retryOnly || !account) write(attemptKey(exam, scope, true), null);
}

export function lastSelection() {
  return parse(read('selection')) || {};
}

export function attemptKey(exam, scope, retry = false) {
  return exam.id + ':' + scope + (retry ? ':retry' : '');
}

export function load(exam, scope, retry = false) {
  const key = attemptKey(exam, scope, retry);
  const raw = read(key);
  const { list, attempt: a } = cleanAttempt({ exam, scope }, parse(raw), retry && Boolean(raw));
  return { key, raw, list, a, retry };
}

export function saveSession(session) {
  const { key, raw, list, retry, a } = session;
  if (read(key) !== raw) return false;
  session.raw = write(key, { attempt: a, ids: retry ? list.map(q => q.id) : undefined });
  return true;
}

export function catalogProgress() {
  const names = account ? account.slots().flatMap(slot => [slot, slot + ':retry']) : keys('');
  const attempts = new Map();
  for (const key of names) {
    const info = slotInfo(key);
    if (!info) continue;
    const { a } = load(info.exam, info.scope, info.kind === 'retry');
    if (a) attempts.set(key, a);
  }
  return (exam, scope, retry) => attempts.get(attemptKey(exam, scope, retry));
}

export function isStale(session) {
  return session && read(session.key) !== session.raw;
}

export function affectsProgress(name, session) {
  if (name === null) return true;
  const base = prefix + (account?.namespace || '');
  if (!name.startsWith(base)) return false;
  if (session) return name === base + (account ? slotInfo(session.key).slot : session.key) && isStale(session);
  return Boolean(slotInfo(name.slice(base.length)));
}
