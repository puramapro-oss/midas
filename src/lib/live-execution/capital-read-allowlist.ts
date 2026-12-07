/** Read routes of the existing Capital diagnostic. No socket, host, or credential. */

export const CAPITAL_FINANCIAL_AUTHORITY = false as const;
export const CAPITAL_ORDER_TRANSPORT_ALLOWED = false as const;

const MARKET = /^\/markets\/[A-Za-z0-9._-]{1,64}$/;
const SEARCH = /^\/markets\?searchTerm=[A-Za-z0-9._-]{1,32}$/;
const READ_PATHS = new Set([
  '/session/encryptionKey',
  '/accounts',
  '/accounts/preferences',
  '/positions',
  '/workingorders',
]);

export function classifyCapitalRoute(method: string, path: string): 'session' | 'read' {
  if (method === 'POST' && path === '/session') return 'session';
  if (method !== 'GET') throw new Error('CAPITAL_ORDER_FORBIDDEN');
  if (READ_PATHS.has(path) || MARKET.test(path) || SEARCH.test(path)) return 'read';
  throw new Error('CAPITAL_ROUTE_NOT_ALLOWLISTED');
}
