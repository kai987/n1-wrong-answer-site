import { detailFor, loadDetails } from './details.js';
import { toast } from '../utils.js';
import { exams, scopes, newAttempt, stats, choose, wrongQuestions } from './model.js';
import { activate, bindAccess, downloadMaterial } from './access.js';
import { restoreKey, takeCode, unlocked } from './vault.js';
import { attachDirectory, findLocalPapers, hasPaper, readCards } from './media.js';
import { settings, yearList, modeHint, controls, grid, report } from './view.js';
import { showMaterial, stopReader, turnPage } from './reader.js';
import { connectAccount, showContinuation } from './account.js';
import { affectsProgress, isStale, resetSheet, catalogProgress, lastSelection, load, saveSession, write } from './storage.js';

const $ = id => document.getElementById(id);
const modal = $('modal');
let exam;
let scope;
let instant = false;
let session;
let snapshot;
const mobile = matchMedia('(max-width: 740px)');
const total = exams.reduce((n, e) => n + e.questions.length, 0);

function show(id) {
  for (const name of ['catalog', 'loading', 'desk', 'report']) $(name).hidden = id !== name;
  $('back').hidden = id === 'catalog';
  document.body.classList.toggle('studying', id === 'desk');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function leaveStaleSession() {
  stopReader({ persist: false });
  session = null;
  modal.close();
  location.replace('#papers');
  toast('其他设备或窗口已更新进度，请重新打开这套题。');
}

function save() {
  if (saveSession(session)) return true;
  const stale = session;
  queueMicrotask(() => {
    if (session === stale) leaveStaleSession();
  });
  return false;
}

function progress(paper) {
  let submitted = false;
  for (let i = 0; i < scopes.length; i++) {
    const a = snapshot(paper, i);
    if (a && !a.submitted) return '进行中';
    if (a?.submitted) submitted = true;
  }
  return submitted ? '有成绩' : '';
}

function renderSettings() {
  $('setup').innerHTML = settings(exam, scope, i => snapshot(exam, i), instant, snapshot(exam, scope, true));
}

function setup() {
  snapshot = catalogProgress();
  showContinuation();
  $('unlock').hidden = !unlocked() && exams.every(hasPaper);
  $('unlock').textContent = unlocked() ? '已解锁 · 锁定' : '解锁真题';
  $('years').innerHTML = yearList(exam, progress);
  renderSettings();
}

function catalog() {
  stopReader();
  session = null;
  $('summary').textContent = `${exams.at(-1).id.slice(0,4)}–${exams[0].id.slice(0,4)}　·　${exams.length} 套试卷　·　${total.toLocaleString('en-US')} 题`;
  show('catalog');
  setup();
}

async function start(retry = false) {
  stopReader({ keepMedia: session?.examId === exam.id });
  write('selection', { id: exam.id, scope });
  const next = load(exam, scope, retry);
  next.examId = exam.id;
  session = next;
  if (!next.a) {
    if (retry) {
      const base = load(exam, scope);
      next.list = wrongQuestions(base.a, base.list);
      if (!next.list.length) { location.replace('#papers'); return; }
    }
    next.a = newAttempt(retry || instant);
    if (!save()) return;
  }
  const pending = [loadDetails(exam, scope)];
  if (scope !== 4) pending.push(readCards(exam));
  // Don't block the original paper on optional text or explanations.
  function openDesk() {
    if (session !== next || next.a.submitted) return;
    show('desk');
    renderQuestion();
  }
  if (next.a.submitted) showReport();
  else show('loading');
  const fallback = setTimeout(openDesk, 350);
  await Promise.allSettled(pending);
  clearTimeout(fallback);
  if (session !== next) return;
  if (!$('loading').hidden) openDesk();
  else if (!$('desk').hidden) renderQuestion();
}

function renderQuick() {
  $('quick').innerHTML = mobile.matches ? '' : grid(session.list, session.a, false) +
    '<button class="text-button" data-action="sheet">全部题号 →</button>';
}

mobile.addEventListener('change', () => {
  if (!$('desk').hidden) renderQuick();
});

function renderQuestion() {
  const { list, a, retry } = session;
  const q = list[a.current];
  const detail = detailFor(exam, q);
  const count = stats(a, list);
  $('deskTitle').textContent = exam.title + ' · ' + (retry ? '错题重练' : scopes[scope]);
  const mode = a.submitted ? '回看' : a.instant ? '逐题判分' : '交卷判分';
  $('mode').textContent = `${mode}　·　已答 ${count.done} / ${count.total}　·　标记 ${a.flags.length}`;
  $('finish').textContent = a.submitted ? '成绩' : '交卷';
  $('controls').innerHTML = controls(list, a, detail);
  renderQuick();
  showMaterial(exam, q, a, save);
}

function jump(index) {
  if (!session.list[index]) return;
  modal.close();
  if ($('desk').hidden) show('desk');
  else if (session.a.current === index) return;
  session.a.current = index;
  if (save()) renderQuestion();
}

function dialog(title, body) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = body;
  modal.showModal();
  modal.scrollTop = 0;
}

function sheet() {
  const { list, a } = session;
  const blank = list.findIndex(q => !a.answers[q.id]);
  const mark = list.findIndex(q => a.flags.includes(q.id));
  dialog('答题卡', `<div class="tools">
    ${blank < 0 ? '' : `<button class="btn" data-jump="${blank}">首个未答题</button>`}
    ${mark < 0 ? '' : `<button class="btn" data-jump="${mark}">首个标记题</button>`}
    </div>${grid(list, a, true)}`);
}

function finish() {
  const { a, list } = session;
  if (a.submitted) return showReport();
  const s = stats(a, list);
  const blank = list.findIndex(q => !a.answers[q.id]);
  dialog('确认交卷', `<p>已答 ${s.done} 题，未答 ${s.blank} 题，标记 ${a.flags.length} 题。交卷后不能修改本次答案。</p>
    <div class="tools"><button class="btn" data-action="close">继续答题</button>
    ${blank < 0 ? '' : `<button class="btn" data-jump="${blank}">前往未答题</button>`}
    <button class="btn primary" data-action="submit">确认交卷</button></div>`);
}

function showReport() {
  stopReader({ keepMedia: true });
  const { a, list, retry } = session;
  $('report').innerHTML = report(exam, list, a, retry, load(exam, scope, true).a);
  show('report');
}

function reset() {
  const retry = session?.retry;
  dialog('重新开始', `<p>清除 ${exam.title} ${retry ? '本次错题重练的进度和成绩' : scopes[scope] + '的进度、成绩和对应的重练记录'}，其他练习不受影响。</p>
    <div class="tools"><button class="btn" data-action="close">取消</button>
    <button class="btn primary" data-action="confirm-reset">确认重置</button></div>`);
}

function action(name) {
  switch (name) {
    case 'start': location.hash = exam.id + '/' + scope; break;
    case 'sheet': sheet(); break;
    case 'pages': {
      const first = exam.questions[0].pages[0];
      const end = exam.questions.at(-1).pages.at(-1);
      const buttons = Array.from({ length: end - first + 1 }, (_, i) =>
        `<button data-page="${first + i}">${first + i}</button>`);
      dialog('浏览原卷', `<button class="btn" data-page="0">回到题目页</button><div class="numbers">${buttons.join('')}</div>`);
      break;
    }
    case 'finish': finish(); break;
    case 'close': modal.close(); break;
    case 'flag': {
      const { a, list } = session;
      const { id } = list[a.current];
      a.flags = a.flags.includes(id) ? a.flags.filter(k => k !== id) : [...a.flags, id];
      if (save()) renderQuestion();
      break;
    }
    case 'submit':
      modal.close();
      session.a.submitted = true;
      if (save()) showReport();
      break;
    case 'retry':
      if (session?.retry) {
        session.list = wrongQuestions(session.a, session.list);
        session.a = newAttempt(true);
        if (!save()) return;
        show('desk');
        renderQuestion();
      } else location.hash = exam.id + '/' + scope + '/retry';
      break;
    case 'reset': reset(); break;
    case 'confirm-reset':
      modal.close();
      stopReader();
      resetSheet(exam, scope, session?.retry);
      if (session?.retry) start(true);
      else if (session) location.hash = 'papers';
      else catalog();
      break;
  }
}

function answer(value) {
  const { a, list } = session;
  if (choose(a, list[a.current], value) && save()) renderQuestion();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.doc && session) return void downloadMaterial(exam.id, button);
  if (data.paper) {
    exam = exams.find(e => e.id === data.paper);
    $('years').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    write('selection', { id: exam.id, scope });
    renderSettings();
    if (mobile.matches) $('setup').scrollIntoView({ block: 'start' });
  } else if (data.scope) {
    scope = Number(data.scope);
    write('selection', { id: exam.id, scope });
    renderSettings();
    $('setup').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
  } else if (data.action) action(data.action);
  else if (data.page) { modal.close(); turnPage(Number(data.page)); }
  else if (data.choice) answer(Number(data.choice));
  else if (data.move) jump(session.a.current + Number(data.move));
  else if (data.jump) jump(Number(data.jump));
});

$('setup').addEventListener('change', event => {
  if (event.target.id === 'instant') {
    instant = event.target.checked;
    $('instantHint').textContent = modeHint(instant);
  }
});
$('attach').onclick = () => $('folder').click();
$('folder').onchange = async event => {
  const ok = attachDirectory(event.target.files);
  event.target.value = '';
  if (ok) {
    const full = exams.filter(hasPaper);
    if (!hasPaper(exam) && full.length) exam = full[0];
    setup();
    toast(`本机已就绪 ${full.length} 套完整资料`);
  } else toast('未识别试卷，请选择生成的 papers-local 资料夹。');
};
$('openSheet').onclick = sheet;
$('finish').onclick = finish;
$('closeModal').onclick = () => modal.close();
document.addEventListener('keydown', event => {
  if ($('desk').hidden || modal.open || $('chooseProgress').open || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest('audio, input, select, #viewport')) return;
  if (!event.repeat && /^[1-4]$/.test(event.key)) answer(Number(event.key));
  if (event.key === 'ArrowLeft') jump(session.a.current - 1);
  if (event.key === 'ArrowRight') jump(session.a.current + 1);
});

function route() {
  modal.close();
  const match = location.hash.match(/^#(\d{4}-\d\d)\/([0-4])(\/retry)?$/);
  const target = match && exams.find(e => e.id === match[1]);
  if (!target) return catalog();
  exam = target;
  scope = Number(match[2]);
  start(Boolean(match[3]));
}

bindAccess(dialog, setup);
const incoming = takeCode();
await Promise.all([findLocalPapers(), restoreKey(), connectAccount(() => {
  if (isStale(session)) leaveStaleSession();
  else if (exam && !session) setup();
})]);
const last = lastSelection();
exam = exams.find(e => e.id === last.id) || exams[0];
scope = Number.isInteger(last.scope) && scopes[last.scope] ? last.scope : 0;
if (incoming) await activate(incoming);
window.addEventListener('storage', event => {
  if (!affectsProgress(event.key, session)) return;
  if (session) leaveStaleSession();
  else setup();
});
window.addEventListener('hashchange', async () => {
  const code = takeCode();
  if (code) await activate(code);
  route();
});
route();
