const assert = require('assert');
const { createVmEnvRuntime } = require('./vm_env_builder');

(async () => {
  const rt = await createVmEnvRuntime({
    profileId: 'win11_edge_131',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    language: 'zh-CN',
    languages: ['zh-CN', 'zh', 'en'],
    platform: 'Win32',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    vendor: 'Google Inc.',
    screenWidth: 1536,
    screenHeight: 864,
    availWidth: 1536,
    availHeight: 816,
    innerWidth: 1536,
    innerHeight: 735,
    devicePixelRatio: 1.25,
    cookie: 'wr_vid=100000001; wr_fp=3278368774',
    pageUrl: 'https://weread.qq.com/web/reader/66532cd071e9a26f665462b',
    referrer: 'https://weread.qq.com/web/shelf',
  });
  const postSig = await rt.sign({ payload: { body: { bookIds: ['32088687'] } } });
  const getSig = await rt.sign({ payload: { query: { userVid: '100000001' } } });
  const pParts = postSig.split(',');
  const gParts = getSig.split(',');
  assert.strictEqual(pParts.length, 3);
  assert.strictEqual(pParts[0].length, 128);
  assert.strictEqual(pParts[1].length, 512);
  assert.strictEqual(gParts.length, 3);
  assert.strictEqual(gParts[0].length, 128);
  console.log('VM WRPA sidecar self-test passed:', {
    post: pParts.map((x) => x.length),
    get: gParts.map((x) => x.length),
  });
})();
