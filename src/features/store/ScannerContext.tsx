import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DEFAULT_SCANNER_SETTINGS,
  processScannerKey,
  scannerSettingsStorageKey,
  type ScannerBufferState,
  type ScannerSettings,
} from '../../lib/pos';
import type { Workspace, WorkspaceRole } from '../../types';

interface StoreScannerContextValue {
  enabled: boolean;
  settings: ScannerSettings;
  lastCode: string | null;
  pendingCode: string | null;
  setEnabled: (enabled: boolean) => void;
  saveSettings: (settings: ScannerSettings) => void;
  consumePendingScan: () => string | null;
  registerScan: (code: string) => void;
}

const StoreScannerContext = createContext<StoreScannerContextValue | null>(null);

function loadSettings(): ScannerSettings {
  try {
    const stored = window.localStorage.getItem(scannerSettingsStorageKey());
    return stored ? { ...DEFAULT_SCANNER_SETTINGS, ...JSON.parse(stored) } : DEFAULT_SCANNER_SETTINGS;
  } catch {
    return DEFAULT_SCANNER_SETTINGS;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [data-disable-global-scanner="true"]'),
  );
}

export function StoreScannerProvider({
  workspace,
  role,
  children,
}: {
  workspace: Workspace;
  role: WorkspaceRole;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [settings, setSettings] = useState<ScannerSettings>(loadSettings);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const buffer = useRef<ScannerBufferState>({ value: '', lastAt: 0 });
  const salesAllowed = role === 'store_admin' || role === 'store_manager' || role === 'store_cashier';
  const protectedFormRoute = /\/catalogo\/(nuevo|[^/]+\/editar)$/.test(location.pathname);

  const saveSettings = useCallback((next: ScannerSettings) => {
    setSettings(next);
    window.localStorage.setItem(scannerSettingsStorageKey(), JSON.stringify(next));
  }, []);

  const setEnabled = useCallback((enabled: boolean) => {
    setSettings((current) => {
      const next = { ...current, enabled };
      window.localStorage.setItem(scannerSettingsStorageKey(), JSON.stringify(next));
      return next;
    });
  }, []);

  const registerScan = useCallback((code: string) => {
    if (!salesAllowed) return;
    setLastCode(code);
    if (location.pathname === '/app/tienda/venta') {
      setPendingCode(code);
      return;
    }
    setPendingCode(code);
    navigate('/app/tienda/venta');
  }, [location.pathname, navigate, salesAllowed]);

  useEffect(() => {
    if (!settings.enabled || !salesAllowed || protectedFormRoute) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        isEditableTarget(event.target)
        || document.querySelector('.modal-backdrop, [data-scanner-dirty="true"]')
      ) {
        buffer.current = { value: '', lastAt: 0 };
        return;
      }

      const result = processScannerKey(buffer.current, event.key, Date.now(), settings);
      buffer.current = result.state;
      if (!result.code) return;

      event.preventDefault();
      registerScan(result.code);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [protectedFormRoute, registerScan, salesAllowed, settings]);

  const consumePendingScan = useCallback(() => {
    const code = pendingCode;
    if (code) setPendingCode(null);
    return code;
  }, [pendingCode]);

  const value = useMemo<StoreScannerContextValue>(() => ({
    enabled: settings.enabled,
    settings,
    lastCode,
    pendingCode,
    setEnabled,
    saveSettings,
    consumePendingScan,
    registerScan,
  }), [consumePendingScan, lastCode, pendingCode, registerScan, saveSettings, setEnabled, settings]);

  return (
    <StoreScannerContext.Provider value={value} key={workspace.id}>
      {children}
    </StoreScannerContext.Provider>
  );
}

export function useStoreScanner(): StoreScannerContextValue {
  const context = useContext(StoreScannerContext);
  if (!context) {
    return {
      enabled: false,
      settings: DEFAULT_SCANNER_SETTINGS,
      lastCode: null,
      pendingCode: null,
      setEnabled: () => undefined,
      saveSettings: () => undefined,
      consumePendingScan: () => null,
      registerScan: () => undefined,
    };
  }
  return context;
}
