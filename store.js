// 稿子库：本机存一份；连上 GitHub 私有仓库后，多台设备共用一份 scripts.json。每篇以最后修改的为准。
const Lib = (() => {
  const K = 'prompter-lib', KS = 'prompter-sync';
  const rd = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };
  let items = rd(K, []), sync = rd(KS, null), busy = null, again = false, timer, onchange = () => {};
  const keep = () => { try { localStorage[K] = JSON.stringify(items); } catch {} };
  const b64 = s => { const u = new TextEncoder().encode(s); let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); };
  const un64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
  function merge(a, b) {
    const m = new Map(a.map(x => [x.id, x]));
    for (const y of b) if (y && typeof y.id === 'string' && typeof y.text === 'string' && !(m.get(y.id)?.updated >= y.updated)) m.set(y.id, y);
    return [...m.values()];
  }
  async function api(method, body) {
    const r = await fetch(`https://api.github.com/repos/${sync.repo}/contents/scripts.json${method === 'GET' ? '?t=' + Date.now() : ''}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + sync.token, Accept: 'application/vnd.github+json' } });
    if (r.status === 404 && method === 'GET') return null;
    if (r.status === 409 || r.status === 422) return 'retry';
    if (!r.ok) throw Error(r.status === 401 ? '令牌不对或过期了' : r.status === 403 || r.status === 404 ? '令牌没有这个仓库的写入权限' : 'GitHub 返回 ' + r.status);
    return r.json();
  }
  async function once() {
    for (let i = 0; i < 4; i++) {
      const f = await api('GET'), remote = f ? JSON.parse(un64(f.content)).items || [] : [];
      items = merge(items, remote); keep(); onchange();
      const same = remote.length === items.length && items.every(x => remote.some(y => y.id === x.id && y.updated === x.updated));
      if (same) return;
      const r = await api('PUT', { message: '更新稿子', content: b64(JSON.stringify({ items }, null, 1)), ...(f && { sha: f.sha }) });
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
    connect(repo, token) { sync = repo ? { repo, token } : null; try { sync ? localStorage[KS] = JSON.stringify(sync) : localStorage.removeItem(KS); } catch {} },
    code: () => b64(JSON.stringify(sync)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    decode(s) { try { const o = JSON.parse(un64(s.trim().replace(/^.*#sync=/, '').replace(/-/g, '+').replace(/_/g, '/'))); return o.repo && o.token ? o : null; } catch { return null; } }
  };
})();
