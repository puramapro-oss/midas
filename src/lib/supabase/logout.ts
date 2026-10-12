'use client';

import { createClient } from './client';

let logoutRequested = false;
let pendingLogout: Promise<void> | null = null;
let logoutGeneration = 0;
const logoutListeners = new Set<() => void>();

export function subscribeToLocalLogout(listener: () => void): () => void {
  logoutListeners.add(listener);
  return () => { logoutListeners.delete(listener); };
}

/** Shared by every useAuth instance, including when browser storage is unavailable. */
export function isLocalLogoutRequested(): boolean {
  if (logoutRequested) return true;
  try { return localStorage.getItem('midas_forced_logout') === 'true'; } catch { return false; }
}

/** A new explicit login must not race the previous session's final cleanup. */
export async function beginLocalAuthentication(): Promise<boolean> {
  const revision = logoutGeneration;
  const previousLogout = pendingLogout;
  // Login prepares these before calling the hook; old cleanup must not erase them.
  let remember: string | null = null, sessionValid: string | null = null;
  try { remember = localStorage.getItem('midas_remember'); } catch { /* storage unavailable */ }
  try { sessionValid = sessionStorage.getItem('midas_session_valid'); } catch { /* storage unavailable */ }
  await previousLogout;
  if (logoutGeneration !== revision || pendingLogout) return false;
  logoutRequested = false;
  try { localStorage.removeItem('midas_forced_logout'); } catch { /* storage unavailable */ }
  if (previousLogout) {
    try { if (remember !== null) localStorage.setItem('midas_remember', remember); } catch { /* storage unavailable */ }
    try { if (sessionValid !== null) sessionStorage.setItem('midas_session_valid', sessionValid); } catch { /* storage unavailable */ }
  }
  return true;
}

/** Local denial is guaranteed; successful server revocation is NOT inferred here. */
export function signOutAndClearLocalSession(): Promise<void> {
  logoutGeneration++;
  logoutRequested = true;
  try { localStorage.setItem('midas_forced_logout', 'true'); } catch { /* storage unavailable */ }
  for (const listener of logoutListeners) listener();
  if (pendingLogout) return pendingLogout;

  pendingLogout = (async () => {
    try {
      // The SDK can read chunked cookies asynchronously. Keep them until it settles.
      await createClient().auth.signOut({ scope: 'local' });
    } catch {
      // Offline/expired sessions must still be denied locally. No revocation claim.
    } finally {
      try {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('sb-') || key.startsWith('supabase')) localStorage.removeItem(key);
        }
        localStorage.removeItem('midas_remember');
      } catch { /* each storage surface is independent */ }
      try { sessionStorage.removeItem('midas_session_valid'); } catch { /* storage unavailable */ }
      try {
        for (const cookie of document.cookie.split(';')) {
          const name = cookie.trim().split('=')[0];
          if (/^sb-.+-auth-token(?:-(?:code-verifier|flow-.+-code-verifier|flows-code-verifier))?(?:\.\d+)?$/.test(name) || name.startsWith('supabase')) {
            document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
          }
        }
      } catch { /* cookies unavailable */ }
    }
  })().finally(() => { pendingLogout = null; });
  return pendingLogout;
}
