'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { beginLocalAuthentication, isLocalLogoutRequested, signOutAndClearLocalSession, subscribeToLocalLogout } from '@/lib/supabase/logout';
import { SUPER_ADMIN_EMAIL } from '@/types/database';
import type { Profile } from '@/types/database';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

interface UseAuthReturn {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  plan: Profile['plan'] | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  refetch: () => Promise<void>;
}

export function useAuth(): UseAuthReturn {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const generation = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const mounted = useRef(false);
  const legalAcceptanceSync = useRef<Promise<void> | null>(null);

  const supabase = useMemo(() => createClient(), []);

  /**
   * Consomme le flag posé par /register (`midas_pending_legal_accept`) dès qu'une session
   * authentifiée existe. Nécessaire quand la confirmation email est active : au moment du
   * signUp() la session n'existe pas encore, donc POST /api/legal/accept répond 401 (best-effort,
   * ignoré) — ce flag garantit que l'acceptation CGU/CGV/confidentialité est bien enregistrée
   * dès la première session authentifiée (email confirmé + connexion, ou OAuth). Idempotent :
   * /api/legal/accept fait un upsert sur (user_id, doc_type).
   */
  const syncPendingLegalAcceptance = useCallback(() => {
    try {
      if (localStorage.getItem('midas_pending_legal_accept') !== 'true') return;
    } catch {
      return;
    }

    if (legalAcceptanceSync.current) return;

    const pending = Promise.all(
      (['cgu', 'cgv', 'confidentialite'] as const).map(async (docType) => {
        const response = await fetch('/api/legal/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ docType }),
        });
        if (!response.ok) throw new Error('legal_acceptance_sync_failed');
      })
    )
      .then(() => {
        try {
          localStorage.removeItem('midas_pending_legal_accept');
        } catch {
          // Une prochaine session retentera si le stockage redevient disponible.
        }
      })
      .catch(() => {
        // Conserver le flag : un prochain événement de session retentera la série complète.
      })
      .finally(() => {
        if (legalAcceptanceSync.current === pending) legalAcceptanceSync.current = null;
      });

    legalAcceptanceSync.current = pending;
  }, []);

  const fetchProfile = useCallback(
    async (userId: string, revision: number) => {
      try {
        const { data, error } = await supabase
          .from('profiles').select('*').eq('id', userId).single();
        if (mounted.current && generation.current === revision && activeUserId.current === userId && !isLocalLogoutRequested()) {
          setProfile(!error && data?.id === userId ? data as Profile : null);
        }
      } catch {
        if (mounted.current && generation.current === revision) setProfile(null);
      }
    },
    [supabase]
  );

  const applySession = useCallback((currentSession: Session | null) => {
    if (isLocalLogoutRequested()) currentSession = null;
    const revision = ++generation.current;
    const id = currentSession?.user.id ?? null;
    if (activeUserId.current !== id || !id) setProfile(null);
    activeUserId.current = id;
    setSession(currentSession);
    setUser(currentSession?.user ?? null);
    setLoading(false);
    if (id) {
      syncPendingLegalAcceptance();
      return fetchProfile(id, revision);
    }
    return Promise.resolve();
  }, [fetchProfile, syncPendingLegalAcceptance]);

  const refetch = useCallback(async () => {
    const revision = ++generation.current;
    try {
      const { data: { session: currentSession }, error } = await supabase.auth.getSession();
      if (mounted.current && generation.current === revision) {
        await applySession(error ? null : currentSession);
      }
    } catch {
      if (mounted.current && generation.current === revision) await applySession(null);
    }
  }, [supabase, applySession]);

  useEffect(() => {
    mounted.current = true;
    const authGeneration = generation;
    const unsubscribeLogout = subscribeToLocalLogout(() => { void applySession(null); });
    const initAuth = async () => {
      try {
        // Check if user explicitly logged out
        if (isLocalLogoutRequested()) {
          // User explicitly signed out — do not restore session
          try {
            await signOutAndClearLocalSession();
          } catch { /* ignore */ }
          setLoading(false);
          return;
        }

        // Check if session should be temporary (browser was closed without "remember me")
        const rememberMe = localStorage.getItem('midas_remember');
        const sessionValid = sessionStorage.getItem('midas_session_valid');
        if (rememberMe === 'false' && !sessionValid) {
          // Browser was closed and user didn't check "remember me" — clear session
          try {
            await signOutAndClearLocalSession();
          } catch { /* ignore */ }
          setLoading(false);
          return;
        }

        await refetch();
        if (activeUserId.current) {
          try { sessionStorage.setItem('midas_session_valid', 'true'); } catch { /* storage unavailable */ }
        }
      } catch {
        // Storage restrictions must not leave stale identity or an unhandled rejection.
        if (mounted.current) await applySession(null);
      } finally {
        if (mounted.current) setLoading(false);
      }
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, newSession: Session | null) => {
      // Do not await Supabase queries while its auth callback holds the auth lock.
      if (mounted.current) void applySession(event === 'SIGNED_OUT' ? null : newSession);
    });

    return () => {
      mounted.current = false;
      unsubscribeLogout();
      authGeneration.current++;
      subscription.unsubscribe();
    };
  }, [supabase, refetch, applySession]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!(await beginLocalAuthentication()) || isLocalLogoutRequested()) return { error: 'Connexion annulée par une déconnexion.' };
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (isLocalLogoutRequested()) {
        await signOutAndClearLocalSession();
        return { error: 'Connexion annulée par une déconnexion.' };
      }

      if (error) {
        return { error: error.message };
      }
      return { error: null };
    },
    [supabase]
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      fullName: string
    ): Promise<{ error: string | null }> => {
      if (!(await beginLocalAuthentication()) || isLocalLogoutRequested()) return { error: 'Connexion annulée par une déconnexion.' };
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
        },
      });

      if (isLocalLogoutRequested()) {
        await signOutAndClearLocalSession();
        return { error: 'Connexion annulée par une déconnexion.' };
      }

      if (error) {
        return { error: error.message };
      }
      return { error: null };
    },
    [supabase]
  );

  const signInWithGoogle = useCallback(async (): Promise<{ error: string | null }> => {
    if (!(await beginLocalAuthentication()) || isLocalLogoutRequested()) return { error: 'Connexion annulée par une déconnexion.' };
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/api/auth/callback?next=/dashboard/settings`,
      },
    });

    if (isLocalLogoutRequested()) {
      await signOutAndClearLocalSession();
      return { error: 'Connexion annulée par une déconnexion.' };
    }

    if (error) {
      return { error: error.message };
    }
    return { error: null };
  }, [supabase]);

  const signOut = useCallback(async () => {
    generation.current++;
    activeUserId.current = null;
    setLoading(false);
    // Clear state immediately — don't wait for the network call
    setUser(null);
    setProfile(null);
    setSession(null);

    await signOutAndClearLocalSession();
  }, []);

  const resetPassword = useCallback(async (email: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/api/auth/callback?next=/dashboard/settings`,
    });

    if (error) {
      return { error: error.message };
    }
    return { error: null };
  }, [supabase]);

  const updatePassword = useCallback(async (password: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      return { error: error.message };
    }
    return { error: null };
  }, [supabase]);

  const isSuperAdmin = user?.email === SUPER_ADMIN_EMAIL;
  const isAdmin =
    isSuperAdmin || profile?.role === 'admin' || profile?.role === 'super_admin';

  return {
    user,
    profile,
    session,
    loading,
    isAuthenticated: !!user,
    isSuperAdmin,
    isAdmin,
    plan: profile?.plan ?? null,
    signIn,
    signUp,
    signInWithGoogle,
    signOut,
    resetPassword,
    updatePassword,
    refetch,
  };
}
