import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { claimLegacyRows, deleteUserLocalData, repairRoutineTargetDefaults } from '../db/queries';
import { getCurrentUserId, setCurrentUserId } from '../db/user-scope';
import { clearLastIdentity, readLastIdentity, writeLastIdentity } from '../auth/last-identity';
import { LocalizedAuthError } from '../auth/auth-error-message';
import { User, Session } from '@supabase/supabase-js';

// expo-web-browser is a native module — only available in dev builds, not Expo Go
// Google Sign-In is deferred to the Supabase migration week (Sept 8)
let WebBrowser: typeof import('expo-web-browser') | null = null;
try {
  WebBrowser = require('expo-web-browser');
  WebBrowser?.maybeCompleteAuthSession();
} catch {
  // Running in Expo Go — WebBrowser not available
}

// This is the Supabase callback URL - it will redirect back to the app
const REDIRECT_URL = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/callback`;

// The account whose legacy rows this app session has already claimed. The
// backfill is idempotent, but this avoids a needless scan on every remount.
let backfilledUserId: string | null = null;

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [hasLocalIdentity, setHasLocalIdentity] = useState(false);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();
  const localIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const applySession = async (nextSession: Session | null) => {
      const userId = nextSession?.user?.id ?? null;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (userId) {
        // Mirror the id before any query can run, then adopt pre-auth rows so the
        // user's own existing data stays visible. Holding `loading` until the
        // backfill finishes is what guarantees that ordering — the root layout
        // gates every screen on `loading`. The per-account routine repair runs
        // here too, for the same reason: only now is the scope mirror set.
        localIdentityRef.current = userId;
        setCurrentUserId(userId);
        if (!cancelled) setHasLocalIdentity(true);
        try {
          await writeLastIdentity(userId);
        } catch (err) {
          if (__DEV__) console.error('Failed to persist last identity:', err);
        }
        if (backfilledUserId !== userId) {
          try {
            await claimLegacyRows();
          } catch (err) {
            if (__DEV__) console.error('Failed to claim legacy rows:', err);
          }
          try {
            await repairRoutineTargetDefaults();
          } catch (err) {
            if (__DEV__) console.error('Failed to repair routine target defaults:', err);
          }
          backfilledUserId = userId;
        }
      } else if (!localIdentityRef.current) {
        // No cached identity: a fresh install or an already signed-out account.
        // Keep the scope mirror empty so no query runs unscoped (S4).
        setCurrentUserId(null);
      }
      // When there is a cached identity and no live session, keep the mirror,
      // the cache and the cached identity in place: the app stays usable (S2).

      if (!cancelled) setLoading(false);
    };

    const bootstrap = async () => {
      // Seed the scope mirror from the cached identity BEFORE getSession(), and
      // keep `loading` true until that mirror is set, so no query can run
      // unscoped while the session is being checked (S5).
      let cachedIdentity: string | null = null;
      try {
        cachedIdentity = await readLastIdentity();
      } catch (err) {
        if (__DEV__) console.error('Failed to read last identity:', err);
      }
      if (cancelled) return;

      if (cachedIdentity) {
        localIdentityRef.current = cachedIdentity;
        setCurrentUserId(cachedIdentity);
        setHasLocalIdentity(true);
      } else {
        localIdentityRef.current = null;
        setCurrentUserId(null);
      }

      // Get initial session. A failed or unavailable session must not log the
      // person out: applySession(null) preserves the cached identity, mirror and
      // query cache, and still drops `loading` so the app opens (S1/S2).
      try {
        const { data: { session } } = await supabase.auth.getSession();
        await applySession(session);
      } catch (err) {
        if (__DEV__) console.error('Failed to restore session:', err);
        await applySession(null);
      }
    };

    bootstrap();

    // Listen for auth changes. A null session here is not an explicit sign-out
    // and must not clear the cached identity either.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  const signInWithGoogle = async () => {
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: REDIRECT_URL,
          skipBrowserRedirect: true,
        },
      });

      if (error) throw error;

      if (data?.url) {
        // Open the OAuth URL in the browser
        if (!WebBrowser) {
          return { error: new LocalizedAuthError('auth.errors.googleRequiresDevBuild') };
        }
        const result = await WebBrowser.openAuthSessionAsync(
          data.url,
          REDIRECT_URL
        );

        if (result.type === 'success') {
          // The session will be set via onAuthStateChange
          return { error: null };
        } else {
          return { error: new LocalizedAuthError('auth.errors.loginCancelled') };
        }
      }

      return { error: new LocalizedAuthError('auth.errors.noOAuthUrl') };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error(String(err)) };
    }
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    // Explicit sign-out is the person's decision, not the network's: the local
    // clean-up runs whether or not the remote revocation succeeded. The ref goes
    // first so a SIGNED_OUT event raised by the fallback below cannot re-adopt the
    // cached identity (applySession keeps it only while the ref is set). Local
    // rows stay owned by their account (S3).
    localIdentityRef.current = null;
    setHasLocalIdentity(false);
    setUser(null);
    setSession(null);
    setCurrentUserId(null);
    queryClient.clear();
    try {
      await clearLastIdentity();
    } catch (err) {
      if (__DEV__) console.error('Failed to clear last identity:', err);
    }
    if (error) {
      // The API call failed (offline). Drop the stored Supabase session without
      // it, or the next getSession() restores the session and writes the cached
      // identity again.
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // The local clean-up already happened; the caller gets the original error.
      }
    }
    return { error };
  };

  const deleteAccount = async () => {
    try {
      // Read the active id BEFORE signing out: signing out clears the scope mirror.
      const userId = getCurrentUserId();
      const { error } = await supabase.rpc('delete_user_account');
      if (error) throw error;

      // Wipe this account's local rows and photo files. Signing out must not
      // delete rows, but deleting the account must.
      if (userId) {
        const photoUris = await deleteUserLocalData(userId);
        if (photoUris.length > 0) {
          const { File } = await import('expo-file-system');
          for (const uri of photoUris) {
            try {
              new File(uri).delete();
            } catch {
              // File already gone (cache eviction) — nothing to clean up
            }
          }
        }
      }

      await supabase.auth.signOut();
      // Account deletion clears the cached identity along with the local rows (S6).
      localIdentityRef.current = null;
      setHasLocalIdentity(false);
      setUser(null);
      setSession(null);
      setCurrentUserId(null);
      queryClient.clear();
      try {
        await clearLastIdentity();
      } catch (err) {
        if (__DEV__) console.error('Failed to clear last identity:', err);
      }
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error(String(err)) };
    }
  };

  return {
    user,
    session,
    loading,
    hasLocalIdentity,
    signInWithGoogle,
    signOut,
    deleteAccount,
  };
}
