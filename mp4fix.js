// Safari 录出的 mp4 偶尔有一帧时长写成 0xFFFFFFFF，相册播到那里画面就定住、声音照走。
// 这里只改那 4 个字节，不重新压缩；顺便量出画面和声音各有多长。
(function (root) {
  const cc = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  function* boxes(v, s, e) {
    while (s + 8 <= e) {
      let n = v.getUint32(s), h = 8; const t = cc(v, s + 4);
      if (n === 1) { n = Number(v.getBigUint64(s + 8)); h = 16; } else if (n === 0) n = e - s;
      if (n < h) return;
      yield [t, s + h, Math.min(e, s + n)]; s += n;
    }
  }
  const find = (v, s, e, name) => { for (const b of boxes(v, s, e)) if (b[0] === name) return b; };
  async function repair(blob) {
    const tr = {}, patch = []; let pos = 0, frag = false;
    while (pos + 8 <= blob.size) {
      const h = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
      let n = h.getUint32(0); const t = cc(h, 4);
      if (n === 1 && h.byteLength >= 16) n = Number(h.getBigUint64(8)); else if (n === 0) n = blob.size - pos;
      if (n < 8) break;
      if (t === 'moov' || t === 'moof') {
        const v = new DataView(await blob.slice(pos, pos + n).arrayBuffer()), L = v.byteLength;
        for (const [k, s, e] of boxes(v, 8, L)) {
          if (k === 'trak') {
            const tk = find(v, s, e, 'tkhd'), md = find(v, s, e, 'mdia'), mh = find(v, md[1], md[2], 'mdhd'), hd = find(v, md[1], md[2], 'hdlr');
            const x = tr[v.getUint32(tk[1] + (v.getUint8(tk[1]) ? 20 : 12))] = { kind: cc(v, hd[1] + 8), ts: v.getUint32(mh[1] + (v.getUint8(mh[1]) ? 20 : 12)), sum: 0, last: 0, bad: [] };
            const st = find(v, ...find(v, ...find(v, md[1], md[2], 'minf').slice(1), 'stbl').slice(1), 'stts');
            if (st) for (let i = 0, c = v.getUint32(st[1] + 4); i < c; i++) x.sum += v.getUint32(st[1] + 8 + i * 8) * v.getUint32(st[1] + 12 + i * 8);
          }
          if (k === 'traf') {
            frag = true; let x, def = 0;
            for (const [a, q] of boxes(v, s, e)) {
              const f = v.getUint32(q) & 0xffffff;
              if (a === 'tfhd') { x = tr[v.getUint32(q + 4)]; if (f & 8) def = v.getUint32(q + 8 + (f & 1 ? 8 : 0) + (f & 2 ? 4 : 0)); }
              if (a === 'trun' && x) {
                const c = v.getUint32(q + 4); let o = q + 8 + (f & 1 ? 4 : 0) + (f & 4 ? 4 : 0);
                if (!(f & 0x100)) { x.sum += c * def; continue; }
                const st = 4 * [0x100, 0x200, 0x400, 0x800].filter(b => f & b).length;
                for (let i = 0; i < c; i++, o += st) {
                  let d = v.getUint32(o);
                  if (d >= 0x80000000) { x.bad.push(x.sum / x.ts); d = x.last || Math.round(x.ts / 30); patch.push([pos + o, d]); }
                  x.last = d; x.sum += d;
                }
              }
            }
          }
        }
      }
      pos += n;
    }
    const parts = []; let from = 0;
    for (const [o, d] of patch) { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, d); parts.push(blob.slice(from, o), b.buffer); from = o + 4; }
    parts.push(blob.slice(from));
    const len = k => { const x = Object.values(tr).find(x => x.kind === k); return x ? x.sum / x.ts : 0; };
    return { blob: patch.length ? new Blob(parts, { type: blob.type }) : blob, fixed: patch.length, at: Object.values(tr).flatMap(x => x.bad), video: len('vide'), audio: len('soun'), frag };
  }
  root.repairMp4 = repair;
})(typeof self !== 'undefined' ? self : globalThis);
