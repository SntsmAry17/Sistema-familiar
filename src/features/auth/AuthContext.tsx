import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  clearAuthStorageMode,
  clearSupabaseAuthTokens,
  isSupabaseConfigured,
  supabase,
} from '../../lib/supabase';
import { fetchAccessContext } from '../../services/accessService';
import type { AccessData, AuthContextValue } from '../../types';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [accessData, setAccessData] = useState<AccessData | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [refreshIndex, setRefreshIndex] = useState(0);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let active = true;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession);
    });

    void supabase.auth
      .getSession()
      .then(({ data: sessionData }) => {
        if (active) setSession(sessionData.session);
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!supabase || !userId) {
      setAccessData(null);
      setContextLoading(false);
      setContextError(null);
      return;
    }

    let active = true;
    setContextLoading(true);
    setContextError(null);

    void fetchAccessContext(supabase, userId)
      .then((data) => {
        if (active) setAccessData(data);
      })
      .catch((error: unknown) => {
        if (active) {
          setAccessData(null);
          setContextError(error instanceof Error ? error.message : 'No se pudo cargar el acceso.');
        }
      })
      .finally(() => {
        if (active) setContextLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, refreshIndex]);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    clearSupabaseAuthTokens();
    clearAuthStorageMode();
    setAccessData(null);
    setSession(null);
  }, []);

  const refreshContext = useCallback(async () => {
    setRefreshIndex((value) => value + 1);
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const contextPending = Boolean(session) && !accessData && !contextError;

    return {
      configured: isSupabaseConfigured,
      user: session?.user ?? null,
      session,
      profile: accessData?.profile ?? null,
      householdMemberships: accessData?.householdMemberships ?? [],
      workspaceMemberships: accessData?.workspaceMemberships ?? [],
      workspaces: accessData?.workspaces ?? [],
      loading: authLoading || contextLoading || contextPending,
      contextLoading,
      contextError,
      signOut,
      refreshContext,
    };
  }, [
    session,
    authLoading,
    contextLoading,
    contextError,
    accessData,
    signOut,
    refreshContext,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe utilizarse dentro de AuthProvider.');
  return context;
}

