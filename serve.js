// 本机 https 服务：bun serve.js，手机连同一个 Wi-Fi 打开打印出来的地址
import { networkInterfaces, homedir } from 'os';
import { existsSync, mkdirSync } from 'fs';
const ip = Object.values(networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';
const dir = homedir() + '/.teleprompter-cert', port = +(process.env.PORT || 8443); // 证书放在网页目录外面，不会被访问到
mkdirSync(dir, { recursive: true, mode: 0o700 });
const c = `${dir}/${ip}`;
if (!existsSync(c + '.crt')) {
  await Bun.write(c + '.cnf', `[req]\ndistinguished_name=d\nx509_extensions=v\nprompt=no\n[d]\nCN=teleprompter\n[v]\nsubjectAltName=IP:${ip},IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n`);
  Bun.spawnSync(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-keyout', c + '.key', '-out', c + '.crt', '-config', c + '.cnf']);
}
const ok = /^\/(index\.html|app\.js|align\.js|store\.js|mp4fix\.js|asr-worker\.js|mic-worklet\.js|sw\.js|engine\/[\w.-]+)$/;
Bun.serve({ port, hostname: '0.0.0.0', tls: { key: Bun.file(c + '.key'), cert: Bun.file(c + '.crt') },
  fetch(q) {
    let p = new URL(q.url).pathname; if (p === '/') p = '/index.html';
    if (!ok.test(p)) return new Response('404', { status: 404 });
    return new Response(Bun.file(import.meta.dir + p), { headers: { 'Cache-Control': p.startsWith('/engine/') ? 'max-age=31536000' : 'no-cache' } });
  } });
console.log(`https://${ip}:${port}`);
