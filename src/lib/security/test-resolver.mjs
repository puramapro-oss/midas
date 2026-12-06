import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const src = new URL('../../', import.meta.url);
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server' || specifier === 'next/headers') return nextResolve(`${specifier}.js`, context);
  if (specifier.startsWith('@/')) return nextResolve(new URL(`${specifier.slice(2)}.ts`, src).href, context);
  if (specifier.startsWith('.') && context.parentURL?.startsWith(src.href)) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
}
