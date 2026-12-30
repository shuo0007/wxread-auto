const http = require('http');
const { createVmEnvRuntime } = require('./vm_env_builder');

const PORT = Number(process.env.WRPA_PORT ?? 28765);
const HOST = process.env.WRPA_HOST || '127.0.0.1';
const runtimes = new Map();
const pending = new Map();

async function getRuntime(envProfile) {
  const key = `${envProfile.profileId || 'default'}::${envProfile.userAgent || ''}`;
  if (runtimes.has(key)) return runtimes.get(key);
  if (pending.has(key)) return pending.get(key);
  const p = createVmEnvRuntime(envProfile).then((rt) => {
    runtimes.set(key, rt);
    pending.delete(key);
    return rt;
  }).catch((err) => {
    pending.delete(key);
    throw err;
  });
  pending.set(key, p);
  return p;
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, runtimes: runtimes.size }));
  }
  if (req.method === 'POST' && req.url === '/warmup') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(raw || '{}');
        await getRuntime(body.envProfile || {});
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, runtimes: runtimes.size }));
      } catch (err) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: err && err.message ? err.message : String(err) }));
      }
    });
    return;
  }
  if (req.method !== 'POST' || req.url !== '/sign') {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Not found' }));
  }
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', async () => {
    try {
      const body = JSON.parse(raw || '{}');
      const envProfile = body.envProfile || {};
      const rt = await getRuntime(envProfile);
      const header = await rt.sign({
        payload: body.payload || {},
        cookie: body.cookie || '',
        pageUrl: body.pageUrl || 'https://weread.qq.com/web/shelf',
        referrer: body.referrer || 'https://weread.qq.com/',
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ header }));
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: err && err.message ? err.message : String(err) }));
    }
  });
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, HOST, () => {
  console.log(`WRPA sidecar listening on http://${HOST}:${PORT}`);
});
