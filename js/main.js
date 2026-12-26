import { watchMaterials } from './material-watch.js';
import { createCloudSync } from './cloud-sync.js';
import { DEFAULT_SOURCE_EXAM } from './constants.js';
import {
  initializeAuth,
  requestPasswordReset,
  signIn,
  signOut,
  signUp,
} from './auth.js';
import { downloadQuestions, readImportFile } from './io.js';
import { createPasswordRecoveryHandlers } from './password-recovery.js';
import {
  deleteQuestion,
  loadQuestions,
  replaceAllQuestions,
  resetProgress,
  restoreDefaultExam,
  saveQuestion,
  saveReview,
} from './repository.js';
import { applyReviewResult } from './review.js';
import { supabase } from './supabase.js';
import {
  authMessage,
  isDuplicateError,
  setAppVisible,
  toast,
} from './utils.js';
import { showLoginMode } from './ui/auth-view.js';
import { clearEditor, fillEditor, readEditor, setupOptionEditor } from './ui/editor.js';
import { bindStaticEvents } from './ui/events.js';
import {
  clearDashboard,
  readFilters,
  refreshSourceFilter,
  renderList,
  renderReview,
  renderStats,
  switchTab,
} from './ui/render.js';

const state = {
  items: [],
  currentId: null,
  activeTab: 'review',
  user: null,
  initialized: false,
};

const sync = createCloudSync(state);

function resetSessionState() {
  state.user = null;
  state.items = [];
  state.currentId = null;
  state.initialized = false;
  state.activeTab = 'review';
  clearEditor();
  clearDashboard();
}

const passwordRecovery = createPasswordRecoveryHandlers({ resetSessionState });

function renderActivePanel() {
  const currentFilters = readFilters();
  if (state.activeTab === 'review') {
    renderReview({
      state,
      items: state.items,
      filters: currentFilters,
      onReviewResult: handleReviewResult,
      onEdit: openEditor,
    });
    return;
  }

  if (state.activeTab === 'all') {
    renderList({
      items: state.items,
      filters: currentFilters,
      onReview: openReview,
      onEdit: openEditor,
      onDelete: handleDelete,
    });
  }
}

function renderDashboard({ refreshSources = false } = {}) {
  if (refreshSources) refreshSourceFilter(state.items);
  renderStats(state.items, readFilters());
  renderActivePanel();
}

function activateTab(tab) {
  state.activeTab = tab;
  switchTab(tab);
  renderActivePanel();
}

function openReview(id) {
  state.currentId = id;
  activateTab('review');
}

function openEditor(id = null) {
  state.activeTab = 'edit';
  switchTab('edit');
  const question = id ? state.items.find(item => item.id === id) : null;
  question ? fillEditor(question) : clearEditor();
}

function acceptQuestions(items) {
  if (location.search === '?practice') return location.replace('practice.html');
  state.items = items;
  state.initialized = true;
  state.currentId = null;
  renderDashboard({ refreshSources: true });
}

function handleReviewResult(question, known) {
  return sync('正在保存复习结果…',
    userId => saveReview(applyReviewResult(question, known), userId),
    saved => {
      state.items = state.items.map(item => item.id === saved.id ? saved : item);
      if (state.currentId === saved.id) state.currentId = null;
      renderDashboard();
      toast(known ? '下次复习 ' + saved.nextReview : '明天再次复习');
    },
    () => toast('保存失败'));
}

function handleDelete(id) {
  if (!state.user || !window.confirm('确认删除这道错题？')) return;
  return sync('正在删除…', userId => deleteQuestion(id, userId), () => {
    state.items = state.items.filter(question => question.id !== id);
    if (state.currentId === id) state.currentId = null;
    renderDashboard({ refreshSources: true });
    toast('已从云端删除');
  }, () => toast('删除失败'));
}

function handleEditorSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('editId').value;
  const existing = state.items.find(question => question.id === id);
  if (id && !existing) return toast('题目已变更，请重新选择。');
  return sync('正在保存…', userId => saveQuestion(readEditor(existing), userId), saved => {
    if (existing) state.items = state.items.map(item => item.id === saved.id ? saved : item);
    else state.items.push(saved);
    toast(existing ? '已更新错题' : '已添加错题');
    clearEditor();
    state.activeTab = 'all';
    switchTab('all');
    renderDashboard({ refreshSources: true });
  }, error => toast(isDuplicateError(error) ? '题号重复' : '保存失败，请刷新后重试'));
}

// A failed read cannot undo a committed RPC.
function replaceAndReload(label, mutate, message) {
  const user = state.user;
  let committed = false;
  return sync(label, async userId => {
    const count = await mutate(userId);
    committed = true;
    if (state.user !== user) return;
    const items = await loadQuestions(userId, { ensureDefault: false });
    return { items, count };
  }, ({ items, count }) => {
    if (mutate !== resetProgress) clearEditor();
    acceptQuestions(items);
    toast(message(count));
  }, () => toast(committed ? '云端已更新，重新读取失败，请刷新页面。' : '云端操作失败，请检查连接。'));
}

async function handleImport(file) {
  const user = state.user;
  if (!user) return;
  let normalized;
  try {
    normalized = await readImportFile(file);
  } catch (error) {
    if (user === state.user) window.alert(`导入失败：${error?.message || '无法识别该 JSON 文件'}`);
    return;
  }
  if (user !== state.user || !normalized.length) return;
  if (!window.confirm(`导入将用 ${normalized.length} 道题替换当前账号的全部云端错题。导入为事务操作，失败时原数据不会变化。继续吗？`)) return;
  return replaceAndReload('正在安全导入云端…', () => replaceAllQuestions(normalized),
    count => `已安全导入 ${count} 道错题`);
}

function handleResetProgress() {
  if (!state.user || !window.confirm('只重置复习进度，保留所有来源的题目与编辑内容？')) return;
  return replaceAndReload('正在重置进度…', resetProgress, () => '复习进度已重置');
}

function handleRestoreDefault() {
  if (!state.user || !window.confirm(`只恢复 ${DEFAULT_SOURCE_EXAM} 的初始35道错题。其他来源的错题不会删除。继续吗？`)) return;
  return replaceAndReload('正在恢复初始题库…', restoreDefaultExam,
    count => `已事务恢复 ${DEFAULT_SOURCE_EXAM} 初始 ${count} 题`);
}

function handleSession(session) {
  const user = session?.user;
  if (!user || state.user?.id !== user.id) resetSessionState();
  setAppVisible(Boolean(user));
  if (!user) {
    showLoginMode();
    authMessage('首次使用请注册；已有账号可直接登录。');
    return;
  }
  state.user ??= { id: user.id, email: user.email };
  return sync('正在同步…',
    userId => loadQuestions(userId, { ensureDefault: !state.initialized }),
    acceptQuestions,
    () => toast('Supabase 数据表尚未配置或连接失败'));
}

function bindEvents() {
  bindStaticEvents({
    onSignIn: ({ email, password }) => void signIn(email, password),
    onSignUp: ({ email, password }) => void signUp(email, password),
    onForgotPassword: ({ email }) => void requestPasswordReset(email),
    onRecoverySubmit: passwordRecovery.onRecoverySubmit,
    onCancelRecovery: () => void passwordRecovery.onCancelRecovery(),
    onSignOut: () => void signOut(),
    onTab: activateTab,
    onSourceFilter: () => {
      renderStats(state.items, readFilters());
      renderActivePanel();
    },
    onCategoryFilter: renderActivePanel,
    onSearch: renderActivePanel,
    onAdd: () => openEditor(),
    onCancelEdit: clearEditor,
    onEditorSubmit: handleEditorSubmit,
    onExport: () => downloadQuestions(state.items),
    onImport: handleImport,
    onResetProgress: () => void handleResetProgress(),
    onRestoreDefault: () => void handleRestoreDefault(),
  });
}

async function bootstrap() {
  setupOptionEditor();
  clearEditor();
  switchTab('review');
  bindEvents();

  if (!supabase) {
    authMessage('Supabase 客户端未加载，请检查网络或 config.js。', true);
    return;
  }

  watchMaterials(state, supabase, renderActivePanel);
  try {
    await initializeAuth({
      onSession: handleSession,
      onPasswordRecovery: passwordRecovery.onPasswordRecovery,
    });
  } catch (error) {
    console.error(error);
    authMessage('无法读取登录状态，请刷新页面后重试。', true);
  }
}

void bootstrap();
