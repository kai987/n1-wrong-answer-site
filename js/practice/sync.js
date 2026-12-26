import { cleanSheet, createAccountStore, slotInfo } from './storage.js';
import { gradedMistakes } from './mistakes.js';

export function createPracticeSync(client, userId, { status, changed, added }) {
  const dirty = new Set();
  const conflicts = new Map();
  let stopped = false;
  let running;
  let pull = false;
  let timer;
  const store = createAccountStore(userId, slot => {
    dirty.add(slot);
    status('pending');
    clearTimeout(timer);
    timer = setTimeout(() => flush(), 250);
  });

  function accept(remote) {
    const { slot, revision, updated_at } = remote;
    if (slotInfo(slot)?.slot !== slot || !Number.isSafeInteger(revision)) return;
    const row = store.get(slot);
    if (row.pending.length || revision <= row.revision) return;
    const payload = cleanSheet(slot, remote.payload);
    store.set(slot, { revision, payload, updated_at, pending: [] });
    return true;
  }

  async function send(slot) {
    const { revision, pending } = store.get(slot);
    const next = pending[0];
    if (!next) return;
    const payload = cleanSheet(slot, next.payload);
    const mistakes = await gradedMistakes(slot, payload);
    if (stopped) return;
    const { data, error } = await client.rpc('sync_practice_progress', {
      p_owner: userId, p_slot: slot, p_revision: revision, p_mutation: next.id,
      p_payload: payload, p_mistakes: mistakes,
    });
    if (error) throw error;
    if (stopped) return;
    // New answers may already be queued. A second tab may also have sent
    // this mutation. Only acknowledge the specific snapshot we sent.
    const current = store.get(slot);
    if (current.pending[0]?.id !== next.id || current.revision !== revision) return;
    if (data.conflict) {
      conflicts.set(slot, { revision: data.revision, payload: cleanSheet(slot, data.payload), updated_at: data.updated_at });
      return;
    }
    if (data.revision !== revision + 1) throw new Error('Invalid revision');
    current.pending.shift();
    current.revision = data.revision;
    current.updated_at = data.updated_at;
    store.set(slot, current);
    if (data.added) added(data.added);
    if (current.pending.length) dirty.add(slot);
  }

  async function sync() {
    status('busy');
    try {
      while (!stopped && (dirty.size || pull)) {
        if (dirty.size) {
          const slot = dirty.values().next().value;
          dirty.delete(slot);
          if (!conflicts.has(slot)) await send(slot);
          continue;
        }
        pull = false;
        const { data, error } = await client.from('practice_progress')
          .select('slot,revision,updated_at,payload').eq('user_id', userId);
        if (error) throw error;
        if (stopped) return;
        let updated = false;
        for (const row of data) if (accept(row)) updated = true;
        if (updated) changed();
      }
      if (!stopped) status(conflicts.size ? 'conflict' : 'saved');
    } catch {
      if (!stopped) status('error');
    }
  }

  function flush(refresh = false) {
    if (stopped) return;
    clearTimeout(timer);
    if (refresh || !running) {
      for (const slot of store.slots()) {
        if (store.get(slot).pending.length) dirty.add(slot);
        else conflicts.delete(slot);
      }
    }
    pull ||= refresh;
    if (!pull && !dirty.size) return running;
    running ??= sync().finally(() => { running = null; });
    return running;
  }

  function resolve(slot, keepLocal) {
    const remote = conflicts.get(slot);
    if (!remote) return;
    const row = store.get(slot);
    conflicts.delete(slot);
    if (row.pending.length) {
      if (keepLocal) {
        row.revision = remote.revision;
        store.set(slot, row);
      } else {
        store.set(slot, { ...remote, pending: [] });
        changed(slot);
      }
    }
    return flush(true);
  }

  return { store, flush, resolve, conflicts, stop() { stopped = true; clearTimeout(timer); } };
}
