const fs = require('node:fs');
const path = require('node:path');
const originalRead = fs.readFileSync;
fs.readFileSync = function(file, ...args) {
  if ((typeof file === 'string' || file instanceof URL) && path.basename(String(file)).startsWith('.env')) {
    const error = new Error('Environment file access disabled for local proof'); error.code='ENOENT'; throw error;
  }
  return originalRead.call(this,file,...args);
};
const originalFetch=globalThis.fetch;
globalThis.fetch=async function(input,init) {
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  if (!['fonts.googleapis.com','fonts.gstatic.com','127.0.0.1','localhost'].includes(url.hostname)) throw new Error('External fetch disabled for local proof');
  return originalFetch(input,init);
};
const net=require('node:net'); const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args) {
  let options=args[0]; if(Array.isArray(options)) options=options[0];
  const host=typeof options==='object'?options.host:typeof args[1]==='string'?args[1]:undefined;
  if(host && !['localhost','127.0.0.1','::1','fonts.googleapis.com','fonts.gstatic.com'].includes(host)) throw new Error('External socket disabled for local proof');
  return connect.apply(this,args);
};
