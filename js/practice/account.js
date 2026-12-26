import { toast } from '../utils.js';
import { scopes } from './model.js';
import { createPracticeSync } from './sync.js';
import { slotInfo, useAccount } from './storage.js';

const $ = id => document.getElementById(id);
const messages = {
  guest: '仅保存在本机', busy: '正在同步…', pending: '等待同步…', saved: '已同步 · 错题自动收录',
  error: '同步未完成 · 已在本机暂存', conflict: '两台设备的进度不同', unavailable: '登录状态不可用 · 本机练习',
};
let sync;
let loaded = false;

function status(name) {
  $('cloudState').textContent = messages[name];
  $('syncNow').hidden = !['error', 'conflict', 'unavailable'].includes(name);
  $('syncNow').textContent = name === 'conflict' ? '选择进度' : '重试';
  $('loginSync').hidden = name !== 'guest';
  if (name === 'saved' || name === 'conflict') {
    loaded = true;
    showContinuation();
  }
}

export function showContinuation() {
  if (!sync) return;
  const { store } = sync;
  const link = $('resume');
  link.hidden = true;
  let mostRecent = '';
  for (const slot of store.slots()) {
    const row = store.get(slot);
    const { payload } = row;
    const attempt = payload?.[payload.active]?.attempt;
    if (!attempt || attempt.submitted || (row.updated_at || '') < mostRecent) continue;
    const { exam, scope } = slotInfo(slot);
    const retry = payload.active === 'retry';
    mostRecent = row.updated_at || '';
    link.href = '#' + exam.id + '/' + scope + (retry ? '/retry' : '');
    link.textContent = `继续 ${exam.title} · ${scopes[scope]}${retry ? '错题重练' : ''} · 第 ${attempt.current + 1} 题 →`;
    link.hidden = false;
  }
  const count = loaded ? store.importable().size : 0;
  $('importGuest').hidden = count === 0;
  $('importGuest').textContent = `导入本机进度（${count}）`;
}

function describe(payload) {
  const a = payload?.[payload.active]?.attempt;
  if (!a) return '已重置';
  const mode = payload.active === 'retry' ? '重练' : '答题';
  return mode + ' · 已答 ' + Object.keys(a.answers).length + ' 题 · ' + (a.submitted ? '已交卷' : '第 ' + (a.current + 1) + ' 题');
}

function resolveConflict() {
  const slot = sync.conflicts.keys().next().value;
  const { exam, scope } = slotInfo(slot);
  $('conflictTitle').textContent = exam.title + ' · ' + scopes[scope];
  $('remoteSummary').textContent = '云端 · ' + describe(sync.conflicts.get(slot).payload);
  $('localSummary').textContent = '本机 · ' + describe(sync.store.get(slot).payload);
  $('chooseProgress').returnValue = '';
  $('useRemote').onclick = () => $('chooseProgress').close('remote');
  $('useLocal').onclick = () => $('chooseProgress').close('local');
  $('decideLater').onclick = () => $('chooseProgress').close();
  $('chooseProgress').showModal();
  $('chooseProgress').onclose = () => {
    const value = $('chooseProgress').returnValue;
    if (value) void sync.resolve(slot, value === 'local');
  };
}

// Only signed-in browsers need the SDK. Load after removing the personal
// unlock fragment, with integrity pinned to the same release as the notebook.
async function clientForPractice(config) {
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.4';
    script.integrity = 'sha384-yiVMs0R/Jyz7OhoXa/DsEMUSBLjEhr/QJta2ONO+zB6I8/GmNg/7AUFrZmAJV7KV';
    script.crossOrigin = 'anonymous';
    const timeout = setTimeout(reject, 7000);
    script.onload = () => { clearTimeout(timeout); resolve(); };
    script.onerror = reject;
    document.head.append(script);
  });
  return window.supabase.createClient(config.url, config.key, { auth: { detectSessionInUrl: false } });
}

function reopenCatalog() {
  sync?.stop();
  history.replaceState(null, '', location.pathname);
  location.reload();
}

export async function connectAccount(changed) {
  $('syncNow').onclick = () => {
    if (!sync) location.reload();
    else if (sync.conflicts.size) resolveConflict();
    else void sync.flush(true);
  };
  try {
    const config = window.SUPABASE_CONFIG;
    const authKey = 'sb-' + new URL(config.url).hostname.split('.')[0] + '-auth-token';
    const hasLogin = Boolean(localStorage.getItem(authKey));
    if (!hasLogin) {
      window.addEventListener('storage', e => {
        if (e.key === authKey && e.newValue) reopenCatalog();
      });
      return status('guest');
    }
    const client = await clientForPractice(config);
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const user = data.session?.user;
    if (!user) return status('guest');
    sync = createPracticeSync(client, user.id, {
      status, changed, added: count => toast(`已加入错题本 · ${count} 题`),
    });
    useAccount(sync.store);
    client.auth.onAuthStateChange((event, session) => {
      if (session?.user?.id === user.id) return;
      reopenCatalog();
    });
    $('cloudState').title = user.email || '';
    $('importGuest').onclick = () => {
      const sheets = sync.store.importable();
      if (!sheets.size || !confirm(`把本浏览器的 ${sheets.size} 份练习导入 ${user.email || '当前账号'}？会收录已判分的错题，跳过云端已有或已重置的练习。本机记录将保留。`)) return;
      for (const [slot, payload] of sheets) sync.store.enqueue(slot, payload);
      changed();
      showContinuation();
      void sync.flush();
    };
    const refresh = () => sync.flush(true);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => sync.flush(!document.hidden));
    window.addEventListener('pagehide', () => sync.flush());
    setInterval(() => { if (!document.hidden) refresh(); }, 45000);
    $('notebook').onclick = async event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      await Promise.race([sync.flush(), new Promise(resolve => setTimeout(resolve, 2500))]);
      location.href = $('notebook').href;
    };
    await Promise.race([refresh(), new Promise(resolve => setTimeout(resolve, 6500))]);
  } catch {
    status('unavailable');
  }
}
