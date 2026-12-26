import { SEED_QUESTIONS } from '../data/seed-data.js';
import { DECEMBER_NOTES } from '../data/notes-2026-12.js';
import { toast } from '../utils.js';
import { exams, scopes, newAttempt, stats, choose } from './model.js';
import { forgetKey, restoreKey, takeCode, unlock, unlocked } from './vault.js';
import { attachDirectory, findLocalPapers, hasPaper, readCards, privateUrl } from './media.js';
import { settings, yearList, modeHint, controls, grid, report } from './view.js';
import { showMaterial, stopReader, turnPage } from './reader.js';
import { load, write, lastSelection } from './storage.js';

const $ = id => document.getElementById(id);
const modal = $('modal');
const last = lastSelection();
let exam = exams.find(e => e.id === last.id) || exams[0];
let scope = Number.isInteger(last.scope) && scopes[last.scope] ? last.scope : 0;
let instant = false;
let session;

function show(id) {
  for (const name of ['catalog', 'desk', 'report']) $(name).hidden = id !== name;
  $('back').hidden = id === 'catalog';
  document.body.classList.toggle('studying', id === 'desk');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function save() {
  const { a, key, list, retry } = session;
  write(key, { attempt: a, ids: retry ? list.map(q => q.id) : undefined });
}

function progress(paper) {
  let submitted = false;
  for (let i = 0; i < scopes.length; i++) {
    const { a } = load(paper, i);
    if (a && !a.submitted) return '进行中';
    if (a?.submitted) submitted = true;
  }
  return submitted ? '有成绩' : '';
}

function setup() {
  $('unlock').hidden = !unlocked() && exams.every(hasPaper);
  $('unlock').textContent = unlocked() ? '已解锁 · 锁定' : '解锁真题';
  $('years').innerHTML = yearList(exam, progress);
  $('setup').innerHTML = settings(exam, scope, i => load(exam, i).a, instant, load(exam, scope, true).a);
  write('selection', { id: exam.id, scope });
}

function catalog() {
  stopReader();
  session = null;
  const count = exams.reduce((n, e) => n + e.questions.length, 0);
  $('summary').textContent = `${exams.at(-1).id.slice(0,4)}–${exams[0].id.slice(0,4)}　·　${exams.length} 套试卷　·　${count.toLocaleString('en-US')} 题`;
  show('catalog');
  setup();
}

function start(retry = false) {
  stopReader();
  const base = load(exam, scope);
  session = retry ? load(exam, scope, true) : base;
  session.retry = retry;
  if (retry && !session.a) {
    const from = base.a;
    session.list = base.list.filter(q => from?.answers[q.id] && from.answers[q.id] !== q.answer);
    if (!session.list.length) { location.replace('#papers'); return; }
    session.a = null;
  }
  session.a ??= newAttempt(retry || instant);
  save();
  if (session.a.submitted) showReport();
  else {
    show('desk');
    renderQuestion();
  }
}

function renderQuestion() {
  const { list, a, retry } = session;
  const q = list[a.current];
  const detail = exam.id === '2026-12' ? { explanation: DECEMBER_NOTES[q.id] }
    : exam.id === '2025-12' && !q.audio && SEED_QUESTIONS.find(item => item.number === q.number);
  const count = stats(a, list);
  $('deskTitle').textContent = exam.title + ' · ' + (retry ? '错题重练' : scopes[scope]);
  const mode = a.submitted ? '回看' : a.instant ? '逐题判分' : '交卷判分';
  $('mode').textContent = `${mode}　·　已答 ${count.done} / ${count.total}　·　标记 ${a.flags.length}`;
  $('finish').textContent = a.submitted ? '成绩' : '交卷';
  $('controls').innerHTML = controls(list, a, detail);
  $('quick').innerHTML = grid(list, a, false) +
    '<button class="text-button" data-action="sheet">全部题号 →</button>';
  showMaterial(exam, q, a, save);
}

function jump(index) {
  if (!session.list[index]) return;
  modal.close();
  if ($('desk').hidden) show('desk');
  session.a.current = index;
  save();
  renderQuestion();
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
  stopReader();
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
      save();
      renderQuestion();
      break;
    }
    case 'submit':
      modal.close();
      session.a.submitted = true;
      save();
      showReport();
      break;
    case 'retry':
      if (session?.retry) {
        session.list = session.list.filter(q => session.a.answers[q.id] && session.a.answers[q.id] !== q.answer);
        session.a = newAttempt(true);
        save();
        show('desk');
        renderQuestion();
      } else location.hash = exam.id + '/' + scope + '/retry';
      break;
    case 'reset': reset(); break;
    case 'confirm-reset':
      modal.close();
      stopReader();
      if (!session?.retry) write(exam.id + ':' + scope, null);
      write(exam.id + ':' + scope + ':retry', null);
      if (session?.retry) start(true);
      else if (session) location.hash = 'papers';
      else catalog();
      break;
  }
}

function answer(value) {
  const { a, list } = session;
  choose(a, list[a.current], value);
  save();
  renderQuestion();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.doc) return void downloadMaterial(button);
  if (data.paper) {
    exam = exams.find(e => e.id === data.paper);
    setup();
    if (matchMedia('(max-width: 740px)').matches) $('setup').scrollIntoView({ block: 'start' });
  } else if (data.scope) {
    scope = Number(data.scope);
    setup();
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
    await Promise.all(full.map(readCards));
    if (!hasPaper(exam) && full.length) exam = full[0];
    setup();
    toast(`本机已就绪 ${full.length} 套完整资料`);
  } else toast('未识别试卷，请选择生成的 papers-local 资料夹。');
};
$('openSheet').onclick = sheet;
$('finish').onclick = finish;
$('closeModal').onclick = () => modal.close();
document.addEventListener('keydown', event => {
  if ($('desk').hidden || modal.open || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest('audio, input, select, #viewport')) return;
  if (/^[1-4]$/.test(event.key)) answer(Number(event.key));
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

async function downloadMaterial(button) {
  if (!session || !['notes.pdf','transcript.pdf'].includes(button.dataset.doc)) return;
  const label = button.textContent;
  const id = exam.id;
  button.disabled = true;
  button.textContent = '正在加载…';
  try {
    const link = document.createElement('a');
    link.download = id + '-' + button.dataset.doc;
    link.href = await privateUrl(id, button.dataset.doc, 'application/pdf');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch {
    toast('下载失败，请检查网络后重试。');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function status(message) {
  $('keyStatus').textContent = message;
  $('keyStatus').hidden = !message;
}

async function activate(code) {
  status('正在验证个人链接…');
  try {
    const saved = await unlock(code);
    status(saved ? '' : '本次已解锁。浏览器未能保存访问权限，下次请再次扫码。');
    await Promise.all(exams.map(readCards));
  } catch {
    status('无法解锁，请检查网络和个人链接后重试。');
  }
}

$('unlock').onclick = () => {
  if (unlocked()) {
    dialog('锁定此浏览器', '<p>将清除此浏览器保存的真题访问权限，保留答题进度。下次需重新扫码。</p><button class="btn primary" id="lock">确认锁定</button>');
    $('lock').onclick = async () => {
      try { await forgetKey(); location.reload(); }
      catch { toast('无法清除权限，请检查浏览器存储设置。'); }
    };
  } else {
    dialog('解锁真题', '<p>用手机相机扫描个人二维码，或在这里粘贴完整的个人链接。只在自己的设备上解锁。</p><input class="control" id="code" type="password" autocomplete="off" aria-label="个人链接"><button class="btn primary launch" id="apply">解锁</button>');
    $('apply').onclick = async () => {
      const code = $('code').value;
      $('code').value = '';
      modal.close();
      await activate(code);
      setup();
    };
  }
};

const incoming = takeCode();
await Promise.all([findLocalPapers(), restoreKey()]);
if (incoming) await activate(incoming);
else await Promise.all(exams.map(readCards));
window.addEventListener('hashchange', async () => {
  const code = takeCode();
  if (code) await activate(code);
  route();
});
route();
