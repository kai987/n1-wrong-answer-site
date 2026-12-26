import { unlocked } from './vault.js';
import { hasPaper, media, getCard, privateUrl } from './media.js';
import { scopes, verdict } from './model.js';
import { esc } from '../utils.js';

const $ = id => document.getElementById(id);
const player = $('player');
const pages = $('pages');
let zoom = matchMedia('(max-width: 580px)').matches ? 175 : 100;
let preferPaper = false;
let active;
let lastCard;
let extraAudio = '';
let current;
let lastGroup;
let manualPage;
let lastSaved = 0;
let pageRequest;
const pageUrls = new Set();

function releasePages() {
  pageRequest?.abort();
  for (const url of pageUrls) URL.revokeObjectURL(url);
  pageUrls.clear();
}

async function loadPage(image, exam, number, signal) {
  const name = number + '.png';
  const local = media(exam.id, name);
  const retry = () => {
    if (signal.aborted) return;
    const button = document.createElement('button');
    button.className = 'btn reload-page';
    button.textContent = `第 ${number} 页加载失败，点击重试`;
    button.onclick = () => {
      button.replaceWith(image);
      loadPage(image, exam, number, signal);
    };
    image.replaceWith(button);
  };
  image.onerror = retry;
  try {
    if (local) image.src = local;
    else {
      const url = await privateUrl(exam.id, name, 'image/png', signal);
      if (signal.aborted) return URL.revokeObjectURL(url);
      pageUrls.add(url);
      image.src = url;
    }
  } catch {
    retry();
  }
}

function resize(n) {
  zoom = Math.max(100, Math.min(225, n));
  pages.dataset.zoom = zoom;
  $('fit').textContent = zoom + '%';
  $('zoomIn').disabled = zoom === 225;
  $('zoomOut').disabled = zoom === 100;
}
$('zoomIn').onclick = () => resize(zoom + 25);
$('zoomOut').onclick = () => resize(zoom - 25);
$('fit').onclick = () => resize(100);
resize(zoom);

function remember(force) {
  if (!current || !player.readyState) return;
  const time = player.currentTime;
  if (force || Math.abs(time - lastSaved) >= 5) {
    current.a.audioTime = lastSaved = time;
    current.save();
  }
}

export function stopReader() {
  remember(true);
  releasePages();
  current?.controller?.abort();
  if (current?.url) URL.revokeObjectURL(current.url);
  current = null;
  player.pause();
  player.removeAttribute('src');
  player.load();
  active = lastCard = lastGroup = manualPage = null;
  $('typeset').replaceChildren();
  pages.replaceChildren();
}

player.ontimeupdate = () => remember(false);
player.onpause = () => remember(true);
player.onloadedmetadata = () => {
  if (current && current.a.audioTime < player.duration) player.currentTime = current.a.audioTime;
};
player.onerror = () => { $('soundError').hidden = false; };
window.addEventListener('pagehide', () => remember(true));

$('addAudio').onclick = () => $('audioFile').click();
$('audioFile').onchange = event => {
  const file = event.target.files[0];
  if (!file || !current || !active?.[1].audio) return;
  if (extraAudio) URL.revokeObjectURL(extraAudio);
  extraAudio = URL.createObjectURL(file);
  $('soundError').hidden = true;
  $('sound').hidden = false;
  current.a.audioTime = lastSaved = 0;
  player.src = extraAudio;
  event.target.value = '';
};

function displayPages(exam, q) {
  const group = manualPage ? [manualPage] : q.pages;
  const first = group[0], last = group.at(-1);
  $('pageLabel').textContent = scopes[q.section] + '　·　第 ' + first + (first === last ? '' : '–' + last) + ' 页 ▾';
  if (lastGroup === (manualPage || q.pages)) return;
  lastGroup = manualPage || q.pages;
  $('viewport').scrollTo(0, 0);
  if (zoom > 100) $('viewport').scrollLeft = $('viewport').clientWidth * zoom * 0.00085;
  releasePages();
  pageRequest = new AbortController();
  pages.replaceChildren();
  if (!hasPaper(exam)) {
    const text = document.createElement('p');
    text.className = 'alert';
    text.textContent = '答题卡模式。请对照 ' + exam.title + ' 的试卷作答，或返回选卷页解锁真题或选择本机资料夹。';
    pages.append(text);
    return;
  }
  for (const number of group) {
    const image = document.createElement('img');
    image.alt = '正在加载试卷…';
    image.onload = () => { image.alt = `${exam.title} N1 试卷第 ${number} 页`; };
    pages.append(image);
    void loadPage(image, exam, number, pageRequest.signal);
  }
}

function showQuestion(exam, q, a) {
  const card = getCard(exam, q);
  const text = card && !preferPaper;
  const box = $('typeset');
  $('changeView').hidden = !card;
  $('changeView').textContent = text ? '查看原卷' : '单题';
  for (const id of ['zoomIn', 'zoomOut', 'fit']) $(id).hidden = Boolean(text);
  $('pageLabel').disabled = !!text || !hasPaper(exam);
  box.hidden = !text;
  pages.hidden = Boolean(text);
  if (!text) {
    lastCard = null;
    displayPages(exam, q);
    return;
  }
  releasePages();
  lastGroup = null;
  $('pageLabel').textContent = scopes[q.section] + '　·　单题';
  const hint = ['下線部の読み方を選んでください。','（　）に入る言葉を選んでください。','下線部に最も近い意味を選んでください。',
    'この言葉の使い方として最もよいものを選んでください。','（　）に入る表現を選んでください。','★ に入るものを選んでください。'];
  const state = verdict(a, q);
  const revealed = a.submitted || (a.instant && a.answers[q.id]);
  const stem = esc(card.stem).replace(/\[([^\]]+)\]/g, '<u>$1</u>');
  box.innerHTML = `<p>${hint[q.part - 1] || q.type}</p><h3>${stem}</h3>` + card.options.map((opt, i) => {
    const selected = a.answers[q.id] === i + 1;
    const result = revealed && (q.answer === i + 1 ? 'right' : selected ? state : '');
    return `<button data-choice="${i + 1}" aria-pressed="${selected}" class="${result || ''}" ${revealed ? 'disabled' : ''}>
      <span>${i + 1}</span>${esc(opt)}</button>`;
  }).join('');
  if (lastCard !== q) $('viewport').scrollTo(0, 0);
  lastCard = q;
}

export function turnPage(number) {
  manualPage = number;
  displayPages(...active);
}

$('changeView').onclick = () => {
  manualPage = null;
  preferPaper = !preferPaper;
  showQuestion(...active);
};

async function loadRecording(target) {
  target.controller?.abort();
  const controller = new AbortController();
  target.controller = controller;
  $('audioLoading').hidden = false;
  $('soundError').hidden = true;
  player.hidden = true;
  try {
    const url = await privateUrl(target.exam.id, 'listening.mp3', 'audio/mpeg', controller.signal);
    if (target !== current || controller.signal.aborted) return URL.revokeObjectURL(url);
    if (target.url) URL.revokeObjectURL(target.url);
    target.url = url;
    player.src = url;
    player.hidden = false;
  } catch {
    if (!controller.signal.aborted) $('soundError').hidden = false;
  } finally {
    if (!controller.signal.aborted) $('audioLoading').hidden = true;
  }
}

$('audioRetry').onclick = () => {
  if (current?.remote) void loadRecording(current);
  else { $('soundError').hidden = true; player.load(); }
};

export function showMaterial(exam, q, a, save) {
  if (active?.[1] !== q) manualPage = null;
  active = [exam, q, a];
  showQuestion(exam, q, a);
  $('attachAudio').hidden = !(q.audio && exam.transcriptOnly);
  const src = q.audio && (exam.transcriptOnly ? extraAudio : media(exam.id, 'listening.mp3'));
  const remote = q.audio && !exam.transcriptOnly && !src && unlocked();
  $('sound').hidden = !q.audio || (!src && !remote);
  if (!q.audio) {
    player.pause();
    return;
  }
  if (current?.a === a) return;
  current = { a, save, exam, remote };
  $('audioLoading').hidden = true;
  player.hidden = false;
  lastSaved = a.audioTime;
  $('soundError').hidden = true;
  if (src) player.src = src;
  else if (remote) void loadRecording(current);
}
