// Blob URLs live only while a single paper is open, including its score report.
// Keep at most one recording and a few pages, enough for adjacent passages.
export function createMediaCache(load, release = URL.revokeObjectURL) {
  const pages = new Map();
  const audio = new Map();

  function remove(cache, path) {
    if (cache.has(path)) release(cache.get(path));
    cache.delete(path);
  }

  async function get(id, name, type, signal, refresh = false) {
    const isAudio = type === 'audio/mpeg';
    const cache = isAudio ? audio : pages;
    const path = id + '/' + name;
    if (refresh) remove(cache, path);
    if (cache.has(path)) {
      const url = cache.get(path);
      cache.delete(path);
      cache.set(path, url);
      return url;
    }

    const url = await load(id, name, type, signal);
    if (signal.aborted || cache.has(path)) {
      release(url);
      signal.throwIfAborted();
      return cache.get(path);
    }
    cache.set(path, url);
    if (cache.size > (isAudio ? 1 : 6)) remove(cache, cache.keys().next().value);
    return url;
  }

  function clear() {
    for (const cache of [pages, audio]) {
      for (const path of cache.keys()) remove(cache, path);
    }
  }

  return { get, clear };
}
