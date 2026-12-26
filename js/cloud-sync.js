import { setSync, toast } from './utils.js';

// Only one write or refresh at a time for the current signed-in session.
// Signing out invalidates pending callbacks, including a later sign-in with the same ID.
export function createCloudSync(state) {
  let pending;
  return async function sync(label, request, apply, onError) {
    const user = state.user;
    if (!user) return;
    if (pending === user) {
      toast('正在同步，请稍后重试');
      return;
    }

    pending = user;
    setSync(label);
    try {
      const result = await request(user.id);
      if (state.user !== user) return;
      apply(result);
      setSync(`云端已同步 · ${user.email || ''}`, 'ok');
    } catch (error) {
      if (state.user !== user) return;
      console.error(error);
      setSync('同步失败', 'error');
      onError(error);
    } finally {
      if (pending === user) pending = null;
    }
  };
}
