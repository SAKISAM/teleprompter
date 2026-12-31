// 本地语音识别：只收声音，只吐文字，声音不出手机
let rec, st, last = '';
self.Module = {
  locateFile: p => 'engine/' + p,
  setStatus: s => { const m = /\((\d+)\/(\d+)\)/.exec(s || ''); if (m) postMessage({ type: 'progress', v: m[1] / m[2] }); },
  onRuntimeInitialized() {
    try { rec = createOnlineRecognizer(self.Module); st = rec.createStream(); postMessage({ type: 'ready' }); }
    catch (e) { postMessage({ type: 'error', msg: String(e && e.message || e) }); }
  },
  onAbort: e => postMessage({ type: 'error', msg: String(e) })
};
onmessage = ({ data }) => {
  if (!rec) return;
  if (data.reset) { st.free(); st = rec.createStream(); last = ''; return; }
  st.acceptWaveform(data.rate, data.pcm);
  while (rec.isReady(st)) rec.decode(st);
  const t = rec.getResult(st).text;
  if (t.length > last.length) postMessage({ type: 'text', add: t.slice(last.length) });
  last = t;
  if (rec.isEndpoint(st)) { rec.reset(st); last = ''; }
};
importScripts('engine/sherpa-onnx-asr.js', 'engine/sherpa-onnx-wasm-main-asr.js');
