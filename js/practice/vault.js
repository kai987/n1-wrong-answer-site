// The URL fragment never forms part of an HTTP request. Clear it before routing.
// Persist a non-exportable CryptoKey rather than a plaintext copy of the link.
let key;
const encoder = new TextEncoder();
const storageId = 'n1-practice-media-v1';

function keyStore(action, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(storageId, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = open.onblocked = () => reject(new Error('Storage unavailable'));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys', action === 'get' ? 'readonly' : 'readwrite');
      tx.onabort = tx.onerror = () => reject(tx.error);
      const store = tx.objectStore('keys');
      try {
        const request = action === 'put' ? store.put(value, 'papers') : store[action]('papers');
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export async function importKey(code) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(code)) throw new Error('Invalid code');
  const bytes = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
}

export async function decryptFile(bytes, path, secret) {
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode('n1-v1/' + path),
  }, secret, bytes.subarray(12));
}

export async function fetchPrivate(path, signal, secret = key) {
  const response = await fetch('media-v1/' + path + '.bin', { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Resource unavailable');
  return decryptFile(new Uint8Array(await response.arrayBuffer()), path, secret);
}

export function unlocked() {
  return Boolean(key);
}

export async function unlock(input) {
  const code = input.trim().split('#unlock=').at(-1);
  const candidate = await importKey(code);
  const cards = await fetchPrivate('2026-12/cards.json', undefined, candidate);
  key = candidate;
  try {
    await keyStore('put', key);
    return { saved: true, cards };
  } catch {
    return { saved: false, cards };
  }
}

export async function restoreKey() {
  try { key = await keyStore('get'); } catch { key = undefined; }
}

export async function forgetKey() {
  await keyStore('delete');
  key = undefined;
}

export function takeCode() {
  if (!location.hash.startsWith('#unlock=')) return '';
  const code = location.hash.slice(8);
  history.replaceState(null, '', location.pathname + location.search);
  return code;
}
