// Materials stay local. Remote static sites can use a folder picked for this tab.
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
  for (const [key, file] of next) files.set(key, file);
  return true;
}

export function hasPaper(exam) {
  return installed.has(exam.id) || (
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

const cards = new Map();

export async function readCards(exam) {
  const file = files.get(exam.id + '/cards.json');
  if (!installed.get(exam.id)?.cards && !file) return;
  try {
    const data = file ? JSON.parse(await file.text()) : await (await fetch(media(exam.id, 'cards.json'))).json();
    for (const q of exam.questions) {
      const card = data[q.id];
      if (typeof card?.stem === 'string' && Array.isArray(card.options) &&
          card.options.length === q.choices && card.options.every(opt => typeof opt === 'string')) {
        cards.set(exam.id + q.id, card);
      }
    }
  } catch {
    // The paper is still usable without the optional typeset questions.
  }
}

export const getCard = (exam, q) => cards.get(exam.id + q.id);
