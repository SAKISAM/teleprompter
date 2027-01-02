const $ = i => document.getElementById(i), LS = 'prompter';
const SAMPLE = '大家好，这是一段示例稿子，点这里可以换成你自己的。\n\n你正常说话就行，念到哪里，字就跟到哪里。说快说慢都没有关系，停下来想一想，它也会停下来等你。\n\n如果有一句话说卡壳了，直接从那句话的开头重新念一遍，提词器会自己滚回去。\n\n录完之后，每一次重念的时间点都会列出来，剪辑的时候照着找就可以了。';
let cfg = { script: SAMPLE, size: 30, every: '60', goal: '0', mode: 'follow' };
try { cfg = { ...cfg, ...JSON.parse(localStorage[LS] || '{}') }; } catch {}
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let tk, sents = [], stream, ctx, worker, ready = false, mr, t0 = 0, recording = false, counting = false;
let manual = false, touchUntil = 0, goalY = 0, retakes = [], segs = [], files = [], still = 0, reviving = false, nextTip = 0, warned = {}, url, heard = '', lock, autoPos = 0, pace0 = 0;

function save() { try { localStorage[LS] = JSON.stringify(cfg); } catch {} }
function stat() {
  const n = promptUnits(cfg.script).length;
  $('stat').textContent = n ? `${n} 字，正常语速约 ${fmt(n / 4.3)}` : '还没有稿子';
}
for (const k of ['script', 'size', 'every', 'goal', 'mode']) {
  $(k).value = cfg[k];
  $(k).addEventListener('input', () => { cfg[k] = $(k).value; save(); if (k === 'script') { stat(); edited(); } });
}
stat();
function say(t) { $('msg').textContent = t; $('msg').hidden = !t; }
let tt; function toast(t, ms = 2200) { $('toast').textContent = t; $('toast').classList.add('show'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('show'), ms); }

function startWorker() {
  if (worker) return;
  worker = new Worker('asr-worker.js');
  worker.onmessage = ({ data: d }) => {
    if (d.type === 'progress') $('heard').textContent = `正在加载语音模型 ${Math.round(d.v * 100)}%（只有第一次要等）`;
    if (d.type === 'ready') { ready = true; $('heard').textContent = '可以开始念了'; }
    if (d.type === 'error') asrFail(d.msg);
    if (d.type === 'text') onText(d.add);
  };
  worker.onerror = e => asrFail(e.message);
}
function asrFail(m) { console.error('asr', m); worker = null; ready = false; cfg.mode = 'auto'; $('mode').value = 'auto'; $('heard').textContent = '语音识别没启动成功，已改成匀速滚动'; }

function onText(add) {
  if (cfg.mode !== 'follow' || counting) return;
  heard = (heard + add).slice(-18); $('heard').textContent = '听到：' + heard;
  const r = tk.feed(add); if (!r) return;
  if (r.back) {
    const u = tk.u[Math.max(0, r.pos)], s = sents.find(s => u.start < s.end) || sents[0];
    const line = cfg.script.slice(s.start, s.end).trim().slice(0, 14);
    toast('已滚回：' + line);
    if (recording) retakes.push([Math.max(0, (performance.now() - t0) / 1000 - 2), line]);
  }
  paint();
}

function build() {
  const text = cfg.script, box = $('text'); box.textContent = ''; sents = [];
  const re = /[^。！？!?；;\n]*[。！？!?；;\n]+|[^。！？!?；;\n]+$/g; let m;
  while ((m = re.exec(text))) {
    const el = document.createElement('span'); el.textContent = m[0]; box.append(el);
    const s = { start: m.index, end: m.index + m[0].length, el }; sents.push(s);
    el.onclick = () => { manual = true; touchUntil = 0; jump(tk.unitAt(s.start) - 1); toast('从这句开始'); };
  }
  tk = new Tracker(text);
}
function jump(pos) { tk.set(pos); autoPos = pos; heard = ''; worker && ready && worker.postMessage({ reset: 1 }); paint(); }
function paint() {
  const next = tk.u[tk.pos + 1], done = tk.pos < 0 ? 0 : tk.u[tk.pos].end, at = next ? next.start : cfg.script.length;
  let cur;
  for (const s of sents) {
    const on = s.start <= at && at < s.end, txt = cfg.script.slice(s.start, s.end);
    if (on) {
      cur = s; const a = Math.max(0, Math.min(done, s.end) - s.start), b = at - s.start, e = next.end - s.start;
      s.el.className = 'on'; s.el.textContent = '';
      for (const [c, t] of [['done', txt.slice(0, Math.max(a, b))], ['at', txt.slice(b, e)], ['', txt.slice(e)]]) if (t) { const x = document.createElement('span'); x.className = c; x.textContent = t; s.el.append(x); }
      s.live = true;
    } else { if (s.live) { s.el.textContent = txt; s.live = false; } s.el.className = s.end <= at ? 'done' : ''; }
  }
  const mark = $('text').querySelector('.at');
  if (mark) goalY = Math.max(0, mark.getBoundingClientRect().top - $('view').getBoundingClientRect().top + $('view').scrollTop - parseFloat(getComputedStyle($('text')).paddingTop));
  $('prog').firstElementChild.style.width = (tk.pos + 1) / Math.max(1, tk.u.length) * 100 + '%';
}

let lastT = 0;
function loop(now) {
  if ($('stage').hidden) return;
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (cfg.mode === 'auto' && recording) { const p = Math.floor(autoPos += dt * 4.3); if (p !== tk.pos && p < tk.u.length) { tk.pos = p; paint(); } }
  const v = $('view');
  if (now > touchUntil) { const d = goalY - v.scrollTop; if (Math.abs(d) > 1) v.scrollTop += Math.sign(d) * Math.max(1, Math.abs(d) * Math.min(1, dt * 6)); }
  still += dt; if (recording && !reviving && still > 2.5) revive();
  if (recording) {
    const s = (now - t0) / 1000, every = +cfg.every, goal = +cfg.goal;
    $('time').textContent = fmt(Math.max(0, s));
    const said = tk.pos + 1 - pace0, rest = tk.u.length - tk.pos - 1;
    $('left').textContent = (goal ? (s > goal ? `超时 ${fmt(s - goal)}` : `目标剩 ${fmt(goal - s)}`) + ' · ' : '') + `稿子剩约 ${fmt(rest / (s > 15 && said > 40 ? Math.min(8, Math.max(2, said / s)) : 4.3))}`;
    if (every && s >= nextTip) { toast(`已录制 ${nextTip >= 60 ? Math.floor(nextTip / 60) + ' 分' : ''}${nextTip % 60 ? nextTip % 60 + ' 秒' : nextTip >= 60 ? '钟' : ''}`); nextTip += every; }
    if (goal && !warned.a && s >= goal - 15) { warned.a = 1; toast('离目标时长还有 15 秒', 3000); }
    if (goal && !warned.b && s >= goal) { warned.b = 1; toast('到目标时长了', 3000); }
  }
  requestAnimationFrame(loop);
}
for (const e of ['touchstart', 'touchmove', 'wheel']) $('view').addEventListener(e, () => touchUntil = performance.now() + 2500, { passive: true });

// 横屏时前置摄像头在左还是在右，看手机往哪边转
let wide;
function orient() {
  const a = screen.orientation?.angle ?? window.orientation ?? 0, w = innerWidth > innerHeight;
  $('stage').classList.toggle('cam-right', a === 270 || a === -90);
  if (wide !== undefined && w !== wide && recording) toast('录制中别转手机，画面方向可能会乱', 4000);
  wide = w; if (tk && !$('stage').hidden) paint();
}
const turned = () => { orient(); setTimeout(orient, 350); };
addEventListener('resize', turned); addEventListener('orientationchange', turned); screen.orientation?.addEventListener?.('change', turned); orient();

async function openStream() {
  ctx = ctx || new (window.AudioContext || webkitAudioContext)(); ctx.resume();
  const st = stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true }
  });
  // 只开一次麦克风：录像和识别共用这一路
  await ctx.audioWorklet.addModule('mic-worklet.js');
  const src = ctx.createMediaStreamSource(st), node = new AudioWorkletNode(ctx, 'mic'), mute = ctx.createGain();
  mute.gain.value = 0; src.connect(node).connect(mute).connect(ctx.destination);
  let quiet = 0;
  node.port.onmessage = ({ data }) => { quiet = data.some(x => x) ? 0 : quiet + 1; if (quiet === 40) toast('麦克风没有声音，退出重开一次试试', 4000); if (ready && cfg.mode === 'follow') worker.postMessage({ pcm: data, rate: ctx.sampleRate }, [data.buffer]); };
  st._nodes = [src, node, mute];
  st.getTracks().forEach(t => t.onended = () => { if (recording && st === stream) revive(); });
  const v = $('cam'); v.srcObject = st; v.play().catch(() => {}); still = 0;
  // 每来一帧画面就清零；loop 里超过 2.5 秒没新画面就当摄像头断了
  const tick = () => { still = 0; if (stream === st) v.requestVideoFrameCallback(tick); };
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else st._noTick = setInterval(() => still = 0, 500);
}
function dropStream() {
  if (!stream) return;
  clearInterval(stream._noTick); stream._nodes?.forEach(n => n.disconnect()); stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null;
}
async function open() {
  if (!promptUnits(cfg.script).length) return say('先把逐字稿粘贴进来');
  if (!navigator.mediaDevices?.getUserMedia) return say('摄像头打不开：要用 https 开头的地址，在 Safari 里打开');
  say(''); $('go').disabled = true;
  try { await openStream(); } catch (e) {
    close(); $('go').disabled = false;
    return say(e.name === 'NotAllowedError' ? '没有摄像头或麦克风权限：点地址栏左边的图标，在网站设置里改成允许' : '摄像头打不开：' + (e.message || e.name));
  }
  $('go').disabled = false; $('home').hidden = true; $('stage').hidden = false;
  document.documentElement.style.setProperty('--fs', cfg.size + 'px');
  build(); manual = false; $('view').scrollTop = 0; $('time').textContent = '00:00'; $('left').textContent = ''; paint();
  if (cfg.mode === 'follow') { $('heard').textContent = ready ? '可以开始念了' : '正在加载语音模型…'; startWorker(); } else $('heard').textContent = '匀速滚动，按录制后开始';
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  lastT = performance.now(); requestAnimationFrame(loop);
}
function close() {
  dropStream();
  $('cam').srcObject = null; lock?.release?.(); lock = null; $('stage').hidden = true;
}

async function record() {
  if (counting) return;
  if (recording) return stop();
  if (cfg.mode === 'follow' && !ready) return toast('语音模型还在加载，稍等一下');
  counting = true;
  for (const n of [3, 2, 1]) { $('count').textContent = n; await new Promise(r => setTimeout(r, 800)); }
  $('count').textContent = ''; counting = false;
  if (!stream) return;
  jump(manual ? tk.pos : -1); pace0 = tk.pos + 1; retakes = []; warned = {}; nextTip = +cfg.every; segs = []; reviving = false;
  try { roll(); } catch (e) { return toast('这台手机录不了：' + e.message, 5000); }
  t0 = performance.now(); recording = true; $('stage').classList.add('rec');
}
function roll() {
  const type = ['video/mp4', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t)), parts = [];
  const m = mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6, audioBitsPerSecond: 128000 });
  m.ondataavailable = e => e.data.size && parts.push(e.data);
  m.ended = new Promise(r => m.onstop = () => { if (parts.length) segs.push(new Blob(parts, { type: (m.mimeType || type).split(';')[0] })); r(); });
  m.start();
}
async function endRoll() { const m = mr; if (m.state !== 'inactive') m.stop(); await m.ended; }
// 画面断了：先把已录的收好，重新打开摄像头，接着录下一段
async function revive() {
  if (reviving || !recording) return;
  reviving = true; toast('画面断了，正在自动接上…', 4000);
  const at = (performance.now() - t0) / 1000;
  try {
    await endRoll(); dropStream(); if (!recording) return;
    await openStream(); if (!recording) return;
    roll(); retakes.push([at, `画面断过，从这里起是第 ${segs.length + 1} 段`]); toast('接上了，从这句重新念', 3500);
  } catch (e) { toast('摄像头接不上，已保存前面的内容', 4000); if (recording) { recording = false; $('stage').classList.remove('rec'); finish(); } }
  finally { reviving = false; if (!recording && $('done').hidden) finish(); }
}
async function stop() {
  if (!recording) return;
  recording = false; $('stage').classList.remove('rec');
  if (reviving) return; // revive 收尾时会处理
  await endRoll(); finish();
}
let finishing = false;
async function finish() {
  if (finishing) return; finishing = true;
  close(); await show(segs, '录好了', retakes); segs = []; finishing = false;
}
async function show(blobs, title, marks) {
  const d = new Date(), p = n => String(n).padStart(2, '0'), base = `提词_${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`, notes = [];
  files = [];
  for (const [i, b] of blobs.entries()) {
    let out = b, tag = blobs.length > 1 ? `第 ${i + 1} 段：` : '';
    if (!b.type.includes('webm')) try {
      const r = await repairMp4(b); out = r.blob;
      if (r.fixed) notes.push(`${tag}修好了 ${r.fixed} 处坏帧（在 ${r.at.map(fmt).join('、')}）`);
      if (r.video && r.audio - r.video > 2) notes.push(`${tag}注意：画面只有 ${fmt(r.video)}，声音有 ${fmt(r.audio)}，画面中途停了`);
      if (!marks && !r.fixed && r.audio - r.video <= 2) notes.push(`没发现坏帧，画面 ${fmt(r.video)}，声音 ${fmt(r.audio)}`);
    } catch (e) { console.warn('mp4', e); if (!marks) notes.push('这个文件读不懂，没有改动'); }
    files.push(new File([out], `${base}${blobs.length > 1 ? '_' + (i + 1) : ''}.${b.type.includes('webm') ? 'webm' : 'mp4'}`, { type: b.type || 'video/mp4' }));
  }
  if (url) URL.revokeObjectURL(url); url = files[0] ? URL.createObjectURL(files[0]) : ''; $('play').src = url;
  $('dh').textContent = title; $('dm').textContent = notes.join('\n'); $('dm').hidden = !notes.length;
  const r = $('retakes'); r.textContent = '';
  if (marks) {
    const h = document.createElement('p'); h.textContent = marks.length ? '重念和中断的位置，剪辑时看这些时间点：' : '一次都没有重念。'; r.append(h);
    const ul = document.createElement('ul');
    for (const [s, t] of marks) { const li = document.createElement('li'), b = document.createElement('b'), x = document.createElement('span'); b.textContent = fmt(s); x.textContent = t; li.append(b, x); ul.append(li); }
    r.append(ul);
  }
  $('again').textContent = marks ? '再录一条' : '返回'; $('again').onclick = () => { $('play').pause(); $('done').hidden = true; if (marks) open(); };
  $('done').hidden = false;
}
$('fix').onclick = () => $('fixf').click();
$('fixf').onchange = async () => { const f = $('fixf').files[0]; $('fixf').value = ''; if (f) { say('正在检查…'); await show([f], '检查完了', null); say(''); } };
$('go').onclick = open;
$('rec').onclick = record;
$('back').onclick = () => { if (recording || counting) return toast('先停止录制'); close(); $('home').hidden = false; };
$('top').onclick = () => { if (counting) return; manual = false; touchUntil = 0; jump(-1); };
$('save').onclick = async () => {
  if (navigator.canShare?.({ files })) { try { await navigator.share({ files }); } catch (e) { if (e.name !== 'AbortError') dl(); } } else dl();
};
function dl() { for (const f of files) { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); } }
document.addEventListener('visibilitychange', () => { if (document.hidden && recording) stop(); });
navigator.serviceWorker?.register('sw.js').catch(() => {});

// ---- 稿子库 ----
function edited() { cfg.id = Lib.put(cfg.id, cfg.script); save(); if (Lib.sync) { status('正在同步…'); Lib.later(status); } }
function use(it) { cfg.id = it.id; cfg.script = $('script').value = it.text; save(); stat(); }
function status(e) { $('sy').textContent = e?.message ? '没同步上：' + e.message + '。稿子已存在本机' : typeof e === 'string' ? e : Lib.sync ? '已同步 ' + new Date().toTimeString().slice(0, 5) : '还没连接，稿子只存在这台设备'; }
const syncNow = () => { if (Lib.sync) status('正在同步…'); return Lib.run().then(() => status(), status); };
Lib.onchange = () => {
  const it = Lib.get(cfg.id);
  if (it && it.text !== cfg.script && $('stage').hidden) use(it);
  if (!$('lib').hidden) drawLib();
};
function drawLib() {
  const box = $('list'); box.textContent = '';
  for (const it of Lib.list) {
    const row = document.createElement('div'), a = document.createElement('button'), x = document.createElement('button'), b = document.createElement('b'), m = document.createElement('small'), d = new Date(it.updated);
    row.className = 'it' + (it.id === cfg.id ? ' cur' : ''); b.textContent = it.text.trim().split('\n')[0].slice(0, 40) || '空白稿子';
    m.textContent = `${promptUnits(it.text).length} 字 · ${d.getMonth() + 1}月${d.getDate()}日 ${d.toTimeString().slice(0, 5)}`;
    a.append(b, m); a.onclick = () => { use(it); $('lib').hidden = true; };
    x.className = 'x'; x.textContent = '删除';
    x.onclick = () => { if (x.textContent === '删除') { x.textContent = '确定删除？'; setTimeout(() => x.textContent = '删除', 3000); return; } Lib.del(it.id); if (cfg.id === it.id) { const n = Lib.list[0]; if (n) use(n); else { cfg.id = ''; cfg.script = $('script').value = ''; save(); stat(); } } drawLib(); syncNow(); };
    row.append(a, x); box.append(row);
  }
  $('conn').hidden = !!Lib.sync; $('linked').hidden = !Lib.sync;
}
$('libgo').onclick = () => { $('lib').hidden = false; $('qrbox').hidden = true; drawLib(); syncNow(); };
$('libx').onclick = () => $('lib').hidden = true;
$('new').onclick = () => { cfg.id = ''; cfg.script = $('script').value = ''; save(); stat(); $('lib').hidden = true; $('script').focus(); };
async function connect(repo, token) {
  Lib.connect(repo, token); status('正在连接…');
  try { await Lib.run(); } catch (e) { Lib.connect(); drawLib(); return status('连不上：' + e.message); }
  const first = Lib.list[0]; if (!Lib.get(cfg.id) && first) use(first);
  $('token').value = ''; drawLib(); status();
}
$('link').onclick = () => { const t = $('token').value.trim(), c = Lib.decode(t), repo = $('repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$|\.git$/, ''); if (c) return connect(c.repo, c.token); if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !t) return status('仓库写成「用户名/仓库名」，令牌也要填'); connect(repo, t); };
$('now').onclick = syncNow; $('unlink').onclick = () => { Lib.connect(); drawLib(); status(); };
$('qrgo').onclick = () => { const q = qrcode(0, 'L'); q.addData(location.href.split('#')[0] + '#sync=' + Lib.code()); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); $('qrbox').hidden = false; };
$('cp').onclick = () => navigator.clipboard.writeText(Lib.code()).then(() => $('cp').textContent = '已复制', () => $('cp').textContent = '复制失败');
if (!cfg.id && cfg.script.trim() && cfg.script !== SAMPLE) { cfg.id = Lib.put('', cfg.script); save(); }
if (location.hash.startsWith('#sync=')) { const c = Lib.decode(location.hash); history.replaceState(null, '', location.pathname); $('lib').hidden = false; drawLib(); c ? connect(c.repo, c.token) : status('这个同步码不对'); } else syncNow();
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('stage').hidden) syncNow(); });
