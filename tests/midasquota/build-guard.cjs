// Defence in depth for this Node process, not an OS sandbox for native children.
const fs = require('node:fs');
const path = require('node:path');
function protectedPath(file) {
  const value = file instanceof URL ? decodeURIComponent(file.pathname)
    : Buffer.isBuffer(file) ? file.toString('utf8') : file;
  return typeof value === 'string' && path.basename(value).toLowerCase().startsWith('.env');
}
function denied() {
  const error = new Error('Environment file access disabled for local proof');
  error.code = 'ENOENT';
  return error;
}
for (const name of ['readFileSync', 'openSync', 'createReadStream']) {
  const original = fs[name];
  if (original) fs[name] = function(file, ...args) {
    if (protectedPath(file)) throw denied();
    return original.call(this, file, ...args);
  };
}
for (const name of ['readFile', 'open']) {
  const original = fs[name];
  if (original) fs[name] = function(file, ...args) {
    if (protectedPath(file)) {
      const callback = args.at(-1);
      if (typeof callback === 'function') return callback(denied());
      throw denied();
    }
    return original.call(this, file, ...args);
  };
}
for (const name of ['readFile', 'open']) {
  const original = fs.promises[name];
  if (original) fs.promises[name] = async function(file, ...args) {
    if (protectedPath(file)) throw denied();
    return original.call(this, file, ...args);
  };
}
function allowedAddress(host, port) {
  return (['localhost', '127.0.0.1', '::1'].includes(host) && Number(port) === 4611)
    || (typeof process !== 'undefined' && process.env.MIDAS_LOCAL_AUTH === '1'
      && host === '127.0.0.1' && Number(port) === 4612)
    || (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(host) && Number(port) === 443);
}
const originalFetch = globalThis.fetch;
globalThis.fetch = async function(input, init) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  // Explicit test-only redirection of read-only raw-data paths. All other
  // provider traffic remains denied; no business response is intercepted.
  const fixturePath = url.origin === 'https://api.kraken.com' && ['/0/public/OHLC', '/0/public/Trades'].includes(url.pathname)
    ? '/market-fixture/kraken' + url.pathname + url.search
    : url.origin === 'https://api.binance.com' && ['/api/v3/aggTrades', '/api/v3/klines'].includes(url.pathname)
      ? '/market-fixture' + url.pathname + url.search : null;
  if (typeof process !== 'undefined' && process.env.MIDAS_LOCAL_AUTH === '1' && process.env.MIDAS_LOCAL_MARKET_FIXTURES === '1'
      && fixturePath && !url.username && !url.password
      && ['GET', undefined].includes(init?.method ?? (typeof input === 'object' ? input.method : undefined))) {
    return originalFetch('https://127.0.0.1:4612' + fixturePath, { ...init, redirect: 'error' });
  }
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !allowedAddress(url.hostname, port)) {
    throw new Error('External fetch disabled for local proof');
  }
  return originalFetch(input, { ...init, redirect: 'error' });
};
const net = require('node:net');
const connect = net.Socket.prototype.connect;
// Turbopack's PostCSS worker receives its single parent IPC port in argv[2].
// This does not authorize fetch, arbitrary Node children, or other loopback ports.
const workerArgs = typeof process === 'undefined' ? [] : process.argv;
const workerMode = typeof process === 'undefined' ? null : process.env.MIDAS_LOCAL_BUILD_IPC;
const workerDirectory = typeof __dirname === 'undefined' ? null : path.resolve(__dirname,
  workerMode === 'dev' ? '../../.next/dev/build/chunks' : '../../.next/build/chunks');
const workerScript = workerArgs[1] && path.resolve(workerArgs[1]);
let ipcPort = ['1', 'dev'].includes(workerMode)
  && workerArgs.length === 3 && workerDirectory && workerScript
  && path.dirname(workerScript) === workerDirectory
  && /^pool_entry-\[turbopack-node\]_transforms_postcss_ts_[a-zA-Z0-9_-]+\._\.js$/.test(path.basename(workerScript))
  && /^[1-9][0-9]{3,4}$/.test(workerArgs[2]) && Number(workerArgs[2]) <= 65535
  ? Number(workerArgs[2]) : null;
net.Socket.prototype.connect = function(...args) {
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const first = normalized[0];
  const options = first && typeof first === 'object' ? first : { port: first, host: normalized[1] };
  const parentIpc = ipcPort !== null && options.host === '127.0.0.1' && Number(options.port) === ipcPort;
  if (options.path || (!parentIpc && !allowedAddress(options.host, options.port))) throw new Error('External socket disabled for local proof');
  if (parentIpc) ipcPort = null;
  return connect.apply(this, args);
};
