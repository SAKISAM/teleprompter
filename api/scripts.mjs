// 稿子同步：浏览器只连本站，由这里读写 GitHub 私有仓库的 scripts.json。令牌只在服务器环境变量里。
import { createHash, timingSafeEqual } from 'node:crypto';
const h = s => createHash('sha256').update(s).digest();
const out = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function handle(req) {
  const { GITHUB_TOKEN: token, SCRIPTS_REPO: repo, SYNC_PASSWORD: pass = '', GITHUB_API: base = 'https://api.github.com' } = process.env;
  if (!token || !repo || pass.length < 10) return out(503, { error: '服务器还没配置好（口令至少 10 位）' });
  let got = ''; try { got = Buffer.from((req.headers.get('authorization') || '').replace(/^Bearer /, ''), 'base64').toString('utf8'); } catch {}
  if (!timingSafeEqual(h(got), h(pass))) { await new Promise(r => setTimeout(r, 1000)); return out(401, { error: '口令不对' }); }
  const url = `${base}/repos/${repo}/contents/scripts.json`, headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'teleprompter' };
  if (req.method === 'GET') {
    const r = await fetch(url, { headers, cache: 'no-store' });
    if (r.status === 404) return out(200, { items: [], sha: null });
    if (!r.ok) return out(502, { error: 'GitHub 返回 ' + r.status });
    const f = await r.json(); return out(200, { items: JSON.parse(Buffer.from(f.content, 'base64').toString('utf8')).items || [], sha: f.sha });
  }
  let b; try { b = await req.json(); } catch { return out(400, { error: '内容格式不对' }); }
  if (!Array.isArray(b.items) || !b.items.every(x => x && typeof x.id === 'string' && typeof x.text === 'string' && Number.isFinite(x.updated))) return out(400, { error: '内容格式不对' });
  const text = JSON.stringify({ items: b.items }, null, 1);
  if (text.length > 600000) return out(413, { error: '稿子总量太大，删掉一些旧的' });
  const r = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message: '更新稿子', content: Buffer.from(text).toString('base64'), ...(b.sha && { sha: b.sha }) }) });
  if (r.status === 409 || r.status === 422) return out(409, { error: '冲突' });
  return r.ok ? out(200, { ok: true }) : out(502, { error: r.status === 403 || r.status === 404 ? '令牌没有这个仓库的写入权限' : 'GitHub 返回 ' + r.status });
}
export const GET = handle, PUT = handle;
