import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type ScanStatus } from '../api';
import { useApp } from '../app-context';
import { RefreshIcon } from './icons';

interface ScanApi {
  status: ScanStatus | null;
  start(full: boolean): Promise<void>;
}

const ScanContext = createContext<ScanApi | null>(null);

/** Tracks scan progress (polling while a scan runs) and refreshes the views when it finishes. */
export function ScanProvider({ children }: { children: ReactNode }) {
  const { bumpLibrary, notify } = useApp();
  const [status, setStatus] = useState<ScanStatus | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const poll = useCallback(async () => {
    clearTimeout(timer.current);
    const s = await api.scanStatus();
    setStatus(s);
    if (s.state === 'running') {
      timer.current = setTimeout(poll, 700);
    } else if (s.finishedAt) {
      bumpLibrary();
      const changes = s.added + s.updated + s.removed;
      notify(changes ? `Scan finished: ${s.added} added, ${s.updated} updated, ${s.removed} removed` : 'Scan finished: no changes');
    }
  }, [bumpLibrary, notify]);

  useEffect(() => {
    void api.scanStatus().then((s) => {
      setStatus(s);
      if (s.state === 'running') void poll();
    });
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback(
    async (full: boolean) => {
      setStatus(await api.scan(full));
      timer.current = setTimeout(poll, 300);
    },
    [poll],
  );

  return <ScanContext.Provider value={{ status, start }}>{children}</ScanContext.Provider>;
}

export function useScan(): ScanApi {
  const ctx = useContext(ScanContext);
  if (!ctx) throw new Error('useScan must be used inside ScanProvider');
  return ctx;
}

export function ScanButton() {
  const { status, start } = useScan();
  const running = status?.state === 'running';
  return (
    <div className="scan-box">
      <button className="btn primary block" onClick={() => start(false)} disabled={running}>
        <RefreshIcon className={running ? 'spin' : ''} /> {running ? 'Scanning…' : 'Scan library'}
      </button>
      {running && status && (
        <div className="scan-progress">
          <div className="small">{status.processed.toLocaleString()} files checked</div>
          <div className="muted small ellipsis" title={status.phase}>
            {status.added} new · {status.updated} updated
          </div>
        </div>
      )}
    </div>
  );
}
