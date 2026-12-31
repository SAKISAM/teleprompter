const $ = i => document.getElementById(i), LS = 'prompter';
const SAMPLE = '大家好，这是一段示例稿子，点这里可以换成你自己的。\n\n你正常说话就行，念到哪里，字就跟到哪里。说快说慢都没有关系，停下来想一想，它也会停下来等你。\n\n如果有一句话说卡壳了，直接从那句话的开头重新念一遍，提词器会自己滚回去。\n\n录完之后，每一次重念的时间点都会列出来，剪辑的时候照着找就可以了。';
let cfg = { script: SAMPLE, size: 30, every: '60', goal: '0', mode: 'follow' };
try { cfg = { ...cfg, ...JSON.parse(localStorage[LS] || '{}') }; } catch {}
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let tk, sents = [], stream, ctx, worker, ready = false, mr, chunks = [], t0 = 0, recording = false, counting = false;
let manual = false, touchUntil = 0, goalY = 0, retakes = [], nextTip = 0, warned = {}, file, url, heard = '', lock, autoPos = 0, pace0 = 0;

function save() { try { localStorage[LS] = JSON.stringify(cfg); } catch {} }
function stat() {
  const n = promptUnits(cfg.script).length;
  $('stat').textContent = n ? `${n} 字，正常语速约 ${fmt(n / 4.3)}` : '还没有稿子';
}
for (const k of ['script', 'size', 'every', 'goal', 'mode']) {
  $(k).value = cfg[k];
  $(k).addEventListener('input', () => { cfg[k] = $(k).value; save(); if (k === 'script') stat(); });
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
  if (mark) goalY = Math.max(0, mark.getBoundingClientRect().top - $('view').getBoundingClientRect().top + $('view').scrollTop - 56);
  $('prog').firstElementChild.style.width = (tk.pos + 1) / Math.max(1, tk.u.length) * 100 + '%';
}

let lastT = 0;
function loop(now) {
  if ($('stage').hidden) return;
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (cfg.mode === 'auto' && recording) { const p = Math.floor(autoPos += dt * 4.3); if (p !== tk.pos && p < tk.u.length) { tk.pos = p; paint(); } }
  const v = $('view');
  if (now > touchUntil) { const d = goalY - v.scrollTop; if (Math.abs(d) > 1) v.scrollTop += Math.sign(d) * Math.max(1, Math.abs(d) * Math.min(1, dt * 6)); }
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

async function open() {
  if (!promptUnits(cfg.script).length) return say('先把逐字稿粘贴进来');
  if (!navigator.mediaDevices?.getUserMedia) return say('摄像头打不开：要用 https 开头的地址，在 Safari 里打开');
  say(''); $('go').disabled = true;
  try {
    ctx = ctx || new (window.AudioContext || webkitAudioContext)(); ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true }
    });
    // 只开一次麦克风：录像和识别共用这一路
    await ctx.audioWorklet.addModule('mic-worklet.js');
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'mic'), mute = ctx.createGain();
    mute.gain.value = 0; src.connect(node).connect(mute).connect(ctx.destination);
    let quiet = 0;
    node.port.onmessage = ({ data }) => { quiet = data.some(x => x) ? 0 : quiet + 1; if (quiet === 40) toast('麦克风没有声音，退出重开一次试试', 4000); if (ready && cfg.mode === 'follow') worker.postMessage({ pcm: data, rate: ctx.sampleRate }, [data.buffer]); };
    stream._nodes = [src, node, mute];
    stream.getTracks().forEach(t => t.onended = () => { if (recording) { stop(); } });
  } catch (e) {
    close(); $('go').disabled = false;
    return say(e.name === 'NotAllowedError' ? '没有摄像头或麦克风权限：点地址栏左边的图标，在网站设置里改成允许' : '摄像头打不开：' + (e.message || e.name));
  }
  $('go').disabled = false; $('home').hidden = true; $('stage').hidden = false;
  document.documentElement.style.setProperty('--fs', cfg.size + 'px');
  $('cam').srcObject = stream; $('cam').play().catch(() => {});
  build(); manual = false; $('view').scrollTop = 0; $('time').textContent = '00:00'; $('left').textContent = ''; paint();
  if (cfg.mode === 'follow') { $('heard').textContent = ready ? '可以开始念了' : '正在加载语音模型…'; startWorker(); } else $('heard').textContent = '匀速滚动，按录制后开始';
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  lastT = performance.now(); requestAnimationFrame(loop);
}
function close() {
  if (stream) { stream._nodes?.forEach(n => n.disconnect()); stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; }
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
  jump(manual ? tk.pos : -1); pace0 = tk.pos + 1; retakes = []; warned = {}; nextTip = +cfg.every; chunks = [];
  const type = ['video/mp4', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t));
  try { mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6, audioBitsPerSecond: 128000 }); } catch (e) { return toast('这台手机录不了：' + e.message, 5000); }
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  mr.onstop = finish; mr.start();
  t0 = performance.now(); recording = true; $('stage').classList.add('rec');
}
function stop() { recording = false; $('stage').classList.remove('rec'); if (mr?.state !== 'inactive') mr.stop(); }
function finish() {
  const type = (mr.mimeType || 'video/mp4').split(';')[0], d = new Date(), p = n => String(n).padStart(2, '0');
  file = new File(chunks, `提词_${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type });
  chunks = []; close(); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(file); $('play').src = url;
  const r = $('retakes'); r.textContent = '';
  const h = document.createElement('p'); h.textContent = retakes.length ? `重念了 ${retakes.length} 次，剪辑时看这些时间点：` : '一次都没有重念。'; r.append(h);
  const ul = document.createElement('ul');
  for (const [s, t] of retakes) { const li = document.createElement('li'), b = document.createElement('b'), x = document.createElement('span'); b.textContent = fmt(s); x.textContent = t; li.append(b, x); ul.append(li); }
  r.append(ul); $('done').hidden = false;
}
$('go').onclick = open;
$('rec').onclick = record;
$('back').onclick = () => { if (recording || counting) return toast('先停止录制'); close(); $('home').hidden = false; };
$('top').onclick = () => { if (counting) return; manual = false; touchUntil = 0; jump(-1); };
$('save').onclick = async () => {
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') dl(); } } else dl();
};
function dl() { const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); }
$('again').onclick = () => { $('play').pause(); $('done').hidden = true; open(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && recording) stop(); });
navigator.serviceWorker?.register('sw.js').catch(() => {});
