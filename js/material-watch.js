import { needsMaterial } from './practice/mistakes.js';
import { rowToItem } from './questions.js';
import { refreshReviewMaterial } from './ui/render.js';

export function mergeMaterials(state, previous, rows) {
  const changed = [];
  for (const row of rows) {
    const entry = previous.get(row.id);
    if (!entry || row.user_id !== state.user?.id) continue;
    const index = state.items.indexOf(entry);
    if (index < 0) continue;
    const item = rowToItem(row);
    if (needsMaterial(item) || item.userAnswer !== entry.userAnswer ||
        item.correctAnswer !== entry.correctAnswer || item.number !== entry.number ||
        item.sourceExam !== entry.sourceExam || item.sourceNote !== entry.sourceNote) continue;
    state.items[index] = item;
    changed.push(item);
  }
  return changed;
}

// Only fetch newly completed items. No open socket, background requests,
// reloading a listening player, or resetting the learner's current selection.
export function watchMaterials(state, client, renderPanel) {
  let busy = false;
  let misses = 0;
  let timer;
  let offset = 0;
  async function poll() {
    clearTimeout(timer);
    const user = state.user;
    if (busy || document.hidden) return;
    try {
      if (!user || !state.initialized || state.activeTab === 'edit' || !navigator.onLine) return;
      const pending = state.items.filter(needsMaterial);
      if (!pending.length) { misses = 0; return; }
      busy = true;
      // Keep URLs short on mobile and always include the open question.
      offset %= pending.length;
      const batch = pending.slice(offset,offset + 32);
      offset += batch.length;
      const previous = new Map(batch.map(item => [item.id,item]));
      const open = pending.find(item => item.id === state.currentId);
      if (open) previous.set(open.id,open);
      const { data, error } = await client.from('wrong_answers').select('*')
        .eq('user_id',user.id).in('id',[...previous.keys()])
        .not('stem','like','問題 % · %（%）');
      if (error) { misses++; return; }
      if (state.user !== user || state.activeTab === 'edit') return;
      const updated = mergeMaterials(state, previous, data);
      misses = updated.length ? 0 : misses + 1;
      if (updated.length && state.activeTab==='all') renderPanel();
      const current = updated.find(item=>item.id===state.currentId);
      if (current && state.activeTab==='review') refreshReviewMaterial(current);
    } catch {
      // Leave the original card usable. Resume polling after transient failures.
      misses++;
    } finally {
      busy = false;
      if (!document.hidden) timer = setTimeout(poll, Math.min(60000, 5000 * (1 + Math.floor(misses / 8))));
    }
  }
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('online', poll);
  timer = setTimeout(poll, 5000);
}
