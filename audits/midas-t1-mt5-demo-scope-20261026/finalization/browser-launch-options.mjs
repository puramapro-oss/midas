// Matching browser revisions are resolved by the installed Playwright package.
// Only the local synthetic TLS certificate is trusted by Chromium.
export function localBrowserLaunchOptions(name, spki, parent = process.env) {
  if (!['chromium', 'webkit'].includes(name)) throw new Error('LOCAL_BROWSER_REQUIRED');
  if (typeof spki !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(spki)) throw new Error('LOCAL_TLS_SPKI_REQUIRED');
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL']
    .filter(key => typeof parent[key] === 'string').map(key => [key, parent[key]]));
  return name === 'chromium' ? { env, chromiumSandbox: true,
    args: [`--ignore-certificate-errors-spki-list=${spki}`] } : { env };
}
