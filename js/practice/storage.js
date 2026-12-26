import { restoreAttempt, selectQuestions } from './model.js';

const prefix = 'n1-papers-v1:';
const memory = new Map();

function read(key) {
  try {
    return memory.get(key) ?? localStorage.getItem(prefix + key);
  } catch {
    document.getElementById('storageWarning').hidden = false;
    return null;
  }
}

export function write(key, value) {
  const raw = JSON.stringify(value);
  try {
    localStorage.setItem(prefix + key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
    document.getElementById('storageWarning').hidden = false;
  }
}

export function lastSelection() {
  try { return JSON.parse(read('selection')) || {}; }
  catch { return {}; }
}

export function load(exam, scope, retry = false) {
  const key = exam.id + ':' + scope + (retry ? ':retry' : '');
  let list = selectQuestions(exam, scope);
  try {
    const data = JSON.parse(read(key));
    if (retry && data?.ids) list = list.filter(q => data.ids.includes(q.id));
    return { key, list, a: restoreAttempt(data?.attempt, list) };
  } catch {
    return { key, list, a: null };
  }
}
