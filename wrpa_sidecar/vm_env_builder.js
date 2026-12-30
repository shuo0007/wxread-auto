const vm = require('vm');
const fs = require('fs');
const path = require('path');

const ASSETS_DIR = path.join(__dirname, 'assets');
const WPA_SOURCE = fs.readFileSync(path.join(ASSETS_DIR, 'wpa-1.0.5.js'), 'utf8');
const WASM_BYTES = fs.readFileSync(path.join(ASSETS_DIR, 'wpa-1.0.1.min.wasm'));

function buildStorage() {
  const store = Object.create(null);
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[String(k)] = String(v); },
    removeItem: (k) => { delete store[String(k)]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
  };
}

function buildSandboxGlobals(profile) {
  const locationObj = {
    href: profile.pageUrl || 'https://weread.qq.com/web/shelf',
    origin: 'https://weread.qq.com',
    protocol: 'https:',
    host: 'weread.qq.com',
    hostname: 'weread.qq.com',
    pathname: '/web/shelf',
    search: '',
    hash: '',
  };
  const docObj = {
    readyState: 'complete',
    cookie: profile.cookie || '',
    referrer: profile.referrer || 'https://weread.qq.com/',
    URL: locationObj.href,
    domain: 'weread.qq.com',
    currentScript: { src: 'https://cdn.weread.qq.com/web/wpa-1.0.5.js' },
    documentElement: {
      clientWidth: profile.innerWidth || 1536,
      clientHeight: profile.innerHeight || 735,
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    createElement: () => ({ getContext: () => ({}) }),
    getElementsByTagName: () => [],
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  return { locationObj, docObj };
}

async function createVmEnvRuntime(profile) {
  const { locationObj, docObj } = buildSandboxGlobals(profile);
  const startTime = Date.now();
  const perfObj = {
    timeOrigin: startTime,
    now: () => Date.now() - startTime,
    timing: { navigationStart: startTime },
    markResourceTiming: () => {},
    getEntriesByType: (t) => (t === 'resource' ? [
      { name: 'https://cdn.weread.qq.com/web/wpa-1.0.5.js', initiatorType: 'script', duration: 14.5 },
      { name: 'https://cdn.weread.qq.com/web/wrpa/wasm/wpa-1.0.1.min.wasm', initiatorType: 'fetch', duration: 11.2 },
    ] : []),
    getEntries: () => [],
  };
  const navObj = {
    userAgent: profile.userAgent,
    language: profile.language || 'zh-CN',
    languages: profile.languages || ['zh-CN', 'zh', 'en'],
    platform: profile.platform || 'Win32',
    hardwareConcurrency: profile.hardwareConcurrency || 8,
    deviceMemory: profile.deviceMemory || 8,
    webdriver: false,
    plugins: { length: 5 },
    vendor: profile.vendor || 'Google Inc.',
  };
  const context = vm.createContext({
    console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    addEventListener: () => {}, removeEventListener: () => {},
    screen: {
      width: profile.screenWidth || 1536,
      height: profile.screenHeight || 864,
      availWidth: profile.availWidth || 1536,
      availHeight: profile.availHeight || 816,
      colorDepth: 24,
      pixelDepth: 24,
    },
    location: locationObj,
    document: docObj,
    localStorage: buildStorage(),
    sessionStorage: buildStorage(),
    innerWidth: profile.innerWidth || 1536,
    innerHeight: profile.innerHeight || 735,
    outerWidth: profile.screenWidth || 1536,
    outerHeight: profile.availHeight || 816,
    devicePixelRatio: profile.devicePixelRatio || 1.25,
    chrome: { runtime: {} },
    __wasmHex__: WASM_BYTES.toString('hex'),
  });
  context.window = context;
  context.self = context;
  context.top = context;
  context.parent = context;
  Object.defineProperty(context, 'navigator', { value: navObj, configurable: true, writable: true });
  Object.defineProperty(context, 'performance', { value: perfObj, configurable: true, writable: true });
  vm.runInContext(`
    (function() {
      const hex = __wasmHex__;
      delete globalThis.__wasmHex__;
      const wasmU8 = new Uint8Array(hex.length / 2);
      for (let i = 0; i < wasmU8.length; i++) wasmU8[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      class MockResponse {
        constructor(bytes) { this._b = bytes; this.status = 200; this.ok = true; }
        async arrayBuffer() { return this._b.buffer.slice(0); }
      }
      globalThis.Response = MockResponse;
      globalThis.fetch = async (url) => {
        if (String(url).includes('wpa-1.0.1.min.wasm')) return new MockResponse(wasmU8);
        throw new Error('Blocked fetch: ' + url);
      };
      WebAssembly.instantiateStreaming = async (rp, imp) => {
        const r = await rp;
        return WebAssembly.instantiate(await r.arrayBuffer(), imp);
      };
    })();
  `, context, { filename: 'vm-bootstrap.js' });
  vm.runInContext(WPA_SOURCE, context, { filename: 'wpa-1.0.5.js' });
  await new Promise((r) => setTimeout(r, 150));
  if (!context.__WRPA__ || typeof context.__WRPA__.sr !== 'function') {
    throw new Error('WRPA failed to initialize inside isolated VM');
  }
  return {
    sign: async ({ payload, cookie, pageUrl, referrer }) => {
      if (typeof cookie === 'string') docObj.cookie = cookie;
      if (pageUrl) {
        try {
          const u = new URL(pageUrl);
          locationObj.href = u.href;
          locationObj.pathname = u.pathname;
          locationObj.search = u.search;
          locationObj.hash = u.hash;
          docObj.URL = u.href;
        } catch (_) {
          locationObj.href = pageUrl;
          docObj.URL = pageUrl;
        }
      }
      if (referrer) docObj.referrer = referrer;
      const arr = await context.__WRPA__.sr(payload);
      return Array.isArray(arr) ? arr.join(',') : String(arr);
    },
  };
}

module.exports = { createVmEnvRuntime };
