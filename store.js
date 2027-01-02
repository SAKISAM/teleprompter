// 稿子库：本机存一份；用口令连上本站服务器后，多台设备共用一份（存在 GitHub 私有仓库）。每篇以最后修改的为准。
const Lib = (() => {
  const K = 'prompter-lib', KS = 'prompter-sync';
  const rd = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };
  let items = rd(K, []), sync = rd(KS, null)?.pass ? rd(KS) : null, busy = null, again = false, timer, onchange = () => {};
  const keep = () => { try { localStorage[K] = JSON.stringify(items); } catch {} };
  const b64 = s => { const u = new TextEncoder().encode(s); let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); };
  function merge(a, b) {
    const m = new Map(a.map(x => [x.id, x]));
    for (const y of b) if (y && typeof y.id === 'string' && typeof y.text === 'string' && !(m.get(y.id)?.updated >= y.updated)) m.set(y.id, y);
    return [...m.values()];
  }
  async function api(method, body) {
    const r = await fetch('api/scripts', { method, cache: 'no-store', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + b64(sync.pass), 'Content-Type': 'application/json' } });
    if (r.status === 409) return 'retry';
    const j = await r.json().catch(() => null);
    if (!j) throw Error('这个网址不支持同步，请用 prompter.imachuan.com');
    if (!r.ok) throw Error(j.error || '服务器返回 ' + r.status);
    return j;
  }
  async function once() {
    for (let i = 0; i < 4; i++) {
      const f = await api('GET'), remote = f.items;
      items = merge(items, remote); keep(); onchange();
      const same = remote.length === items.length && items.every(x => remote.some(y => y.id === x.id && y.updated === x.updated));
      if (same) return;
      const r = await api('PUT', { items, sha: f.sha });
      if (r !== 'retry') return;
    }
    throw Error('同步一直冲突，稍后再试');
  }
  function run() {
    if (!sync) return Promise.resolve();
    if (busy) { again = true; return busy; }
    return busy = (async () => { do { again = false; await once(); } while (again); })().finally(() => busy = null);
  }
  return {
    get list() { return items.filter(x => !x.deleted).sort((a, b) => b.updated - a.updated); },
    get sync() { return sync; }, set onchange(f) { onchange = f; }, run, get: id => items.find(x => x.id === id && !x.deleted),
    put(id, text) {
      id = id || Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      items = merge(items.filter(x => x.id !== id), [{ id, text, updated: Date.now() }]); keep(); return id;
    },
    del(id) { items = items.map(x => x.id === id ? { id, text: '', deleted: true, updated: Date.now() } : x); keep(); },
    later(cb) { clearTimeout(timer); timer = setTimeout(() => run().then(() => cb(), cb), 1500); },
    connect(pass) { sync = pass ? { pass } : null; try { sync ? localStorage[KS] = JSON.stringify(sync) : localStorage.removeItem(KS); } catch {} }
  };
})();
