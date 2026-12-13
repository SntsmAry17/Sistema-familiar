import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchCashAccounts,
  fetchCashDayState,
  fetchCashRegisters,
  fetchCashSessions,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import { isSupabaseConfigured } from '../../lib/supabase';
import type {
  CashAccount,
  CashDayState,
  CashRegisterOverview,
  CashSessionWithAccount,
  Workspace,
  WorkspaceRole,
} from '../../types';
import { useAuth } from '../auth/AuthContext';

interface StoreCashContextValue {
  userId: string | null;
  userName: string;
  accounts: CashAccount[];
  registers: CashRegisterOverview[];
  sessions: CashSessionWithAccount[];
  ownSessions: CashSessionWithAccount[];
  activeSession: CashSessionWithAccount | null;
  dayState: CashDayState | null;
  dayOpen: boolean;
  sharedAccount: CashAccount | null;
  loading: boolean;
  error: string | null;
  selectSession: (sessionId: string) => void;
  refresh: () => Promise<void>;
}

const StoreCashContext = createContext<StoreCashContextValue | null>(null);

function sessionOperatorId(session: CashSessionWithAccount): string | null {
  return session.controlled_by === undefined ? session.opened_by : session.controlled_by;
}

function selectedSessionKey(workspaceId: string, userId: string | null): string {
  return `gestion-integral-cash-session:${workspaceId}:${userId ?? 'anonymous'}`;
}

export function StoreCashProvider({
  workspace,
  role,
  children,
}: {
  workspace: Workspace;
  role: WorkspaceRole;
  children: ReactNode;
}) {
  const { user, profile } = useAuth();
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [registers, setRegisters] = useState<CashRegisterOverview[]>([]);
  const [sessions, setSessions] = useState<CashSessionWithAccount[]>([]);
  const [dayState, setDayState] = useState<CashDayState | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAccounts([]);
      setRegisters([]);
      setSessions([]);
      setDayState(null);
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [accountRows, registerRows, sessionRows, state] = await Promise.all([
        fetchCashAccounts(workspace.id),
        fetchCashRegisters(workspace.id),
        fetchCashSessions(workspace.id, true),
        fetchCashDayState(workspace.id).catch(() => null),
      ]);
      setAccounts(accountRows);
      setRegisters(registerRows);
      setSessions(sessionRows);
      setDayState(state);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  const ownSessions = useMemo(
    () => sessions.filter((session) => sessionOperatorId(session) === user?.id),
    [sessions, user?.id],
  );

  useEffect(() => {
    if (!user?.id) return;
    try {
      const stored = window.localStorage.getItem(selectedSessionKey(workspace.id, user.id));
      if (stored) setSelectedSessionId(stored);
    } catch {
      setSelectedSessionId('');
    }
  }, [user?.id, workspace.id]);

  const activeSession = useMemo(() => {
    return ownSessions.find((session) => session.id === selectedSessionId) ?? ownSessions[0] ?? null;
  }, [ownSessions, selectedSessionId]);

  const sharedAccount = useMemo(
    () => accounts.find((account) => account.is_shared_cash) ?? null,
    [accounts],
  );
  const dayOpen = dayState?.day != null;

  const selectSession = useCallback((sessionId: string) => {
    setSelectedSessionId(sessionId);
    if (user?.id) {
      try {
        window.localStorage.setItem(selectedSessionKey(workspace.id, user.id), sessionId);
      } catch {
        // El almacenamiento local es solo una preferencia de navegación.
      }
    }
  }, [user?.id, workspace.id]);

  const value = useMemo<StoreCashContextValue>(() => ({
    userId: user?.id ?? null,
    userName: profile?.display_name ?? user?.email ?? 'Operador',
    accounts,
    registers,
    sessions,
    ownSessions,
    activeSession,
    dayState,
    dayOpen,
    sharedAccount,
    loading,
    error,
    selectSession,
    refresh,
  }), [
    user?.id,
    user?.email,
    profile?.display_name,
    accounts,
    registers,
    sessions,
    ownSessions,
    activeSession,
    dayState,
    dayOpen,
    sharedAccount,
    loading,
    error,
    selectSession,
    refresh,
  ]);

  return (
    <StoreCashContext.Provider value={value} key={`${workspace.id}:${role}`}>
      {children}
    </StoreCashContext.Provider>
  );
}

export function useStoreCash(): StoreCashContextValue {
  const context = useContext(StoreCashContext);
  if (!context) {
    return {
      userId: null,
      userName: 'Operador',
      accounts: [],
      registers: [],
      sessions: [],
      ownSessions: [],
      activeSession: null,
      dayState: null,
      dayOpen: false,
      sharedAccount: null,
      loading: false,
      error: null,
      selectSession: () => undefined,
      refresh: async () => undefined,
    };
  }
  return context;
}
