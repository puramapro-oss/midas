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
    || (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(host) && Number(port) === 443);
}
const originalFetch = globalThis.fetch;
globalThis.fetch = async function(input, init) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !allowedAddress(url.hostname, port)) {
    throw new Error('External fetch disabled for local proof');
  }
  return originalFetch(input, { ...init, redirect: 'error' });
};
const net = require('node:net');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const first = normalized[0];
  const options = first && typeof first === 'object' ? first : { port: first, host: normalized[1] };
  if (options.path || !allowedAddress(options.host, options.port)) throw new Error('External socket disabled for local proof');
  return connect.apply(this, args);
};
