import { fetchPrivate, unlocked } from './vault.js';

// Prefer locally installed files, then a selected folder, then the private Pages collection.
const files = new Map();
const urls = new Map();
const installed = new Map();

export async function findLocalPapers() {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
  try {
    const response = await fetch('papers-local/catalog.json', { cache: 'no-store' });
    if (response.ok) for (const entry of await response.json()) installed.set(entry.id, entry);
  } catch {
    // An ordinary static server can still use the folder picker.
  }
}

export function attachDirectory(selection) {
  const next = new Map();
  for (const file of selection) {
    const match = file.webkitRelativePath.match(/(?:^|\/)(\d{4}-(?:07|12))\/(\d+\.png|listening\.mp3|notes\.pdf|cards\.json|transcript\.pdf)$/);
    if (match && file.size > 0) next.set(match[1] + '/' + match[2], file);
  }
  if (!next.size) return false;
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  cards.clear();
  for (const [key, file] of next) files.set(key, file);
  return true;
}

export function hasPaper(exam) {
  return installed.has(exam.id) || unlocked() || (
    (exam.transcriptOnly || files.has(exam.id + '/listening.mp3')) &&
    exam.questions.every(q => q.pages.every(p => files.has(exam.id + '/' + p + '.png')))
  );
}

export function media(id, name) {
  const key = id + '/' + name;
  if (installed.has(id)) return 'papers-local/' + key;
  if (!files.has(key)) return '';
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(files.get(key)));
  return urls.get(key);
}

export async function privateUrl(id, name, type, signal) {
  const bytes = await fetchPrivate(id + '/' + name, signal);
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  return URL.createObjectURL(new Blob([bytes], { type }));
}

const cards = new Map();

export async function readCards(exam, verified) {
  if (cards.has(exam.id)) return;
  const file = files.get(exam.id + '/cards.json');
  const hosted = unlocked() && exam.id === '2026-12' && !installed.get(exam.id)?.cards && !file;
  if (!hosted && !installed.get(exam.id)?.cards && !file) return;
  try {
    const data = hosted ? JSON.parse(new TextDecoder().decode(verified ?? await fetchPrivate(exam.id + '/cards.json')))
      : file ? JSON.parse(await file.text()) : await (await fetch(media(exam.id, 'cards.json'))).json();
    const rows = new Map();
    for (const q of exam.questions) {
      const card = data[q.id];
      if (typeof card?.stem === 'string' && Array.isArray(card.options) &&
          card.options.length === q.choices && card.options.every(opt => typeof opt === 'string')) {
        rows.set(q.id, card);
      }
    }
    cards.set(exam.id, rows);
  } catch {
    // The paper is still usable without the optional typeset questions.
  }
}

export const getCard = (exam, q) => cards.get(exam.id)?.get(q.id);
