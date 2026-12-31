// 跟读定位：把识别出的字逐个喂进来，实时算出「现在念到稿子哪里」。
// 每个字都有四种可能：顺着念、漏念、加词、跳到别处（重念/跳段），取总分最高的。
(function (root) {
  const HAN = /[\u3400-\u9fff]/;
  const D = '零一二三四五六七八九';
  function num(s) {
    let n = parseInt(s, 10);
    if (s.length > 8 || (s.length > 1 && s[0] === '0')) return [...s].map(c => D[c]).join('');
    if (n === 0) return '零';
    const sec = n => {
      let r = '', z = false;
      [[1000, '千'], [100, '百'], [10, '十'], [1, '']].forEach(([u, w]) => {
        const d = Math.floor(n / u); n %= u;
        if (d) { r += (z && r ? '零' : '') + D[d] + w; z = false; } else z = true;
      });
      return r;
    };
    const w = Math.floor(n / 10000), l = n % 10000;
    let r = (w ? sec(w) + '万' + (l && l < 1000 ? '零' : '') : '') + (l ? sec(l) : '');
    return r.replace(/^一十/, '十');
  }
  const fuzzy = p => p.replace(/^([zcs])h/, '$1').replace(/^l/, 'n').replace(/ng$/, 'n');
  function keys(str) {
    const a = root.pinyinPro.pinyin(str, { toneType: 'none', type: 'array', v: true });
    return [...str].map((c, i) => ({ c, p: a[i] || c, f: fuzzy(a[i] || c) }));
  }
  // 稿子 → 单元。soft = 英文等模型听不懂的词，跳过不扣分
  function units(text) {
    const parts = [], re = /\d+(?:\.\d+)?%?|[A-Za-z][A-Za-z'’\-]*|[\u3400-\u9fff]/g;
    let m, spoken = '';
    while ((m = re.exec(text))) {
      const t = m[0], s = m.index, e = s + t.length;
      if (HAN.test(t)) { parts.push([s, e, spoken.length]); spoken += t; }
      else if (/\d/.test(t)) {
        const pct = t.endsWith('%'), [a, b] = t.replace('%', '').split('.');
        const year = a.length === 4 && text[e] === '年';
        const say = (pct ? '百分之' : '') + (year ? [...a].map(c => D[c]).join('') : num(a)) + (b ? '点' + [...b].map(c => D[c]).join('') : '');
        [...say].forEach((_, i) => parts.push([s, e, spoken.length + i]));
        spoken += say;
      } else parts.push([s, e, -1]);
    }
    const k = keys(spoken);
    return parts.map(([start, end, i]) => i < 0 ? { start, end, soft: true } : { start, end, ...k[i] });
  }
  class Tracker {
    constructor(text) { this.u = units(text); this.tail = ''; this.set(-1); }
    // pos = 已念完的最后一个单元；-1 = 还没开始
    set(pos) {
      this.pos = pos; const n = this.u.length;
      this.s = new Float32Array(n + 1).fill(-40); this.s[pos + 1] = 0; this.tail = '';
    }
    em(x, y) {
      if (x.soft) return -0.8;
      return x.c === y.c || x.p === y.p ? 2 : x.f === y.f ? 1.6 : -1;
    }
    feed(str) {
      const han = [...str].filter(c => HAN.test(c)).join('');
      if (!han) return null;
      const ctx = this.tail + han, ks = keys(ctx).slice(-han.length);
      this.tail = ctx.slice(-12);
      const from = this.pos;
      for (const y of ks) this.step(y);
      return { from, pos: this.pos, back: this.pos < from - 3 };
    }
    step(y) {
      const { s, u } = this, n = u.length, t = new Float32Array(n + 1), cur = this.pos + 1;
      let mx = -1e9; for (const v of s) if (v > mx) mx = v;
      t[0] = s[0] - 0.6;
      for (let j = 1; j <= n; j++) {
        const x = u[j - 1], e = this.em(x, y), d = j - cur;
        // 往回跳比往前跳便宜：卡壳重念很常见，跳段少见；越远越贵，避免重复句子认错
        const J = d <= 0 ? 10.5 + Math.min(4, -d / 60) : 15 + Math.min(5, d / 40);
        t[j] = Math.max(s[j - 1] + e, s[j] - 0.6, t[j - 1] - (x.soft ? 0.05 : 0.8), mx - J + e);
      }
      let b = cur, bv = t[cur] + 1; // 领先够多才换位置，防抖
      for (let j = 0; j <= n; j++) if (t[j] > bv || (t[j] === bv && Math.abs(j - cur) < Math.abs(b - cur))) { bv = t[j]; b = j; }
      let top = -1e9; for (const v of t) if (v > top) top = v;
      for (let j = 0; j <= n; j++) t[j] = Math.max(t[j] - top, -40);
      this.s = t; this.pos = b - 1;
    }
    unitAt(ch) { let i = this.u.findIndex(x => x.end > ch); return i < 0 ? this.u.length : i; }
  }
  root.Tracker = Tracker; root.promptUnits = units;
})(typeof self !== 'undefined' ? self : globalThis);
