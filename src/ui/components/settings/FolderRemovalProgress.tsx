// Progress of removing a library folder (BL-31): its songs are already hidden, and are taken out of the library in the
// background. Shown below the folder list while that runs, also when it carries on after the app was restarted.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type FolderRemovalStatus } from '../../api';

const POLL_MS = 1000;

/**
 * @param started changes each time a folder is removed, to start following again
 * @param onDone called when the background removal has finished (totals and filter counts are final then)
 */
export function FolderRemovalProgress({ started, onDone }: { started: number; onDone: () => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<FolderRemovalStatus | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wasRunning = false;
    const poll = async () => {
      const s = await api.folderRemoval().catch(() => null);
      if (stop) return;
      setStatus(s);
      if (s?.state === 'running') {
        wasRunning = true;
        timer = setTimeout(() => void poll(), POLL_MS);
      } else if (wasRunning) {
        onDone();
      }
    };
    void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [started]);

  if (status?.state !== 'running') return null;
  return (
    <p className="muted small" role="status">
      {t('settings.folders.removing', { path: status.folder, removed: status.removed, total: status.total })}
    </p>
  );
}
