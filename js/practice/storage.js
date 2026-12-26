import { exams, restoreAttempt, selectQuestions } from './model.js';

const prefix = 'n1-papers-v1:';
const memory = new Map();
const examById = new Map(exams.map(exam => [exam.id, exam]));

function warn() {
  const message = globalThis.document?.getElementById('storageWarning');
  if (message) message.hidden = false;
}

function read(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    return localStorage.getItem(prefix + key);
  } catch {
    warn();
    return null;
  }
}

export function write(key, value) {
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

export function lastSelection() {
  try { return JSON.parse(read('selection')) || {}; }
  catch { return {}; }
}

export function attemptKey(exam, scope, retry = false) {
  return exam.id + ':' + scope + (retry ? ':retry' : '');
}

export function load(exam, scope, retry = false) {
  const key = attemptKey(exam, scope, retry);
  const raw = read(key);
  let list = selectQuestions(exam, scope);
  let a = null;
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (retry) {
        const ids = new Set(Array.isArray(data?.ids) ? data.ids : []);
        list = list.filter(q => ids.has(q.id));
      }
      a = restoreAttempt(data?.attempt, list);
    } catch {
      // Invalid JSON in one slot should not hide progress on the other papers.
    }
  }
  return { key, raw, list, a, retry };
}

// A background tab must not put old answers back after a submission or reset.
export function saveSession(session) {
  const { key, raw, list, retry, a } = session;
  if (read(key) !== raw) return false;
  session.raw = write(key, { attempt: a, ids: retry ? list.map(q => q.id) : undefined });
  return true;
}

// Only read populated slots when entering the catalog. Switching exam/scope reuses
// the same snapshot. No separate index to migrate or keep in sync with old clients.
export function catalogProgress() {
  const keys = new Set(memory.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name?.startsWith(prefix)) keys.add(name.slice(prefix.length));
    }
  } catch {
    warn();
  }
  const attempts = new Map();
  for (const key of keys) {
    const match = /^(\d{4}-\d{2}):([0-4])(:retry)?$/.exec(key);
    const exam = match && examById.get(match[1]);
    if (!exam) continue;
    const { a } = load(exam, Number(match[2]), Boolean(match[3]));
    if (a) attempts.set(key, a);
  }
  return (exam, scope, retry) => attempts.get(attemptKey(exam, scope, retry));
}

export function affectsProgress(name, session) {
  if (name === null) return true;
  if (session) return name === prefix + session.key && read(session.key) !== session.raw;
  return name.startsWith(prefix) && name !== prefix + 'selection';
}
