import { practiceRef } from '../practice/mistakes.js';
import { findLocalPapers, hasPaper, media, privateUrl, readCards, getCard } from '../practice/media.js';
import { restoreKey } from '../practice/vault.js';
import { esc } from '../utils.js';

let request;
let player;

export function closePaper() {
  player?.pause();
  player = null;
  request?.abort();
  request = null;
}

export function paperPlaceholder(item) {
  if (!practiceRef(item)) return '';
  return '<section class="review-paper" aria-label="真题材料"><p class="muted">正在读取原题…</p></section>';
}

// Keep decrypted content in the active review only. It must never be copied
// into the editor, an exported JSON backup or a Supabase row.
export async function openPaper(item, container) {
  const target = container.querySelector('.review-paper');
  if (!target) return;
  const { exam, q } = practiceRef(item);
  request = new AbortController();
  const { signal } = request;
  const source = async (name, type) => {
    const local = media(exam.id, name);
    if (local) return local;
    const url = await privateUrl(exam.id, name, type, signal);
    if (signal.aborted) URL.revokeObjectURL(url);
    else signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true });
    return url;
  };
  await Promise.all([findLocalPapers(), restoreKey()]);
  if (signal.aborted) return;
  if (!hasPaper(exam)) {
    target.innerHTML = '<p>请对照纸质试卷作答，或在本设备<a href="practice.html">解锁真题</a>后返回复习。</p>';
    return;
  }
  await readCards(exam);
  if (signal.aborted) return;
  const card = getCard(exam, q);
  if (card) {
    target.innerHTML = '<p lang="ja">' + esc(card.stem).replace(/\[([^\]]+)\]/g, '<u>$1</u>') + '</p>';
    // Update only the text nodes, so a fast reveal cannot lose its answer tags.
    container.querySelectorAll('.option').forEach((el, i) => {
      if (item.options[i] === '选项 ' + (i + 1)) el.lastElementChild.firstChild.textContent = card.options[i];
    });
    return;
  }
  target.replaceChildren();
  if (q.audio && !exam.transcriptOnly) {
    const load = document.createElement('button');
    load.className = 'btn';
    load.textContent = '加载本场听力';
    load.onclick = async () => {
      load.disabled = true;
      load.textContent = '正在加载…';
      try {
        const src = await source('listening.mp3', 'audio/mpeg');
        if (signal.aborted) return;
        player = document.createElement('audio');
        player.controls = true;
        player.src = src;
        load.replaceWith(player);
      } catch {
        load.disabled = false;
        load.textContent = '重新加载听力';
      }
    };
    target.append(load);
  }
  const pages = document.createElement('div');
  pages.className = 'review-pages';
  target.append(pages);
  for (const number of q.pages) {
    const image = document.createElement('img');
    image.alt = '原卷第 ' + number + ' 页';
    pages.append(image);
    const retry = () => {
      if (signal.aborted) return;
      const button = document.createElement('button');
      button.className = 'btn';
      button.textContent = '重新读取第 ' + number + ' 页';
      button.onclick = () => { closePaper(); void openPaper(item, container); };
      image.replaceWith(button);
    };
    image.onerror = retry;
    source(number + '.png', 'image/png').then(url => {
      if (!signal.aborted) image.src = url;
    }, retry);
  }
}
