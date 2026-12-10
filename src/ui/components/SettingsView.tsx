import { useEffect, useState } from 'react';
import { api, desktop, type Folder, type TagKey } from '../api';
import { useApp } from '../app-context';
import { FolderIcon, PlusIcon, TrashIcon } from './icons';
import { useScan } from './ScanButton';

export function SettingsView() {
  const { libraryVersion, bumpLibrary, notify } = useApp();
  const scan = useScan();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tagKeys, setTagKeys] = useState<TagKey[]>([]);
  const [filterKeys, setFilterKeys] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState('');

  const load = async () => {
    setFolders(await api.folders());
    const t = await api.tags();
    setTagKeys(t.keys);
    setFilterKeys(t.filterKeys);
  };
  useEffect(() => {
    void load();
  }, [libraryVersion]);

  const addFolder = async (p: string) => {
    setError(null);
    try {
      await api.addFolder(p);
      setPath('');
      await load();
      notify('Folder added. Scanning…');
      await scan.start(false);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const saveFilterKeys = async (keys: string[]) => {
    setFilterKeys(keys);
    await api.setFilterKeys(keys);
    bumpLibrary();
  };

  const known = new Set(tagKeys.map((k) => k.key));
  const visibleKeys = tagKeys.filter(
    (k) => !tagQuery || k.label.toLowerCase().includes(tagQuery.toLowerCase()) || k.key.toLowerCase().includes(tagQuery.toLowerCase()),
  );

  return (
    <div className="view settings">
      <h1>Settings</h1>

      <section className="card">
        <h2>Library folders</h2>
        <p className="muted">
          Folders are scanned recursively. To include Google Drive or OneDrive, add the folder their desktop app syncs to your
          computer (keep it available offline for best results).
        </p>
        <ul className="folder-list">
          {folders.map((f) => (
            <li key={f.id}>
              <FolderIcon />
              <span className="ellipsis" title={f.path}>
                {f.path}
              </span>
              <span className="muted small">{f.track_count.toLocaleString()} songs</span>
              <button
                className="icon-btn"
                aria-label={`Remove ${f.path}`}
                title="Remove from library (files are not deleted)"
                disabled={scan.status?.state === 'running'}
                onClick={async () => {
                  if (!confirm(`Remove "${f.path}" from the library?\nYour files are not deleted, but its songs leave playlists.`)) return;
                  await api.removeFolder(f.id);
                  await load();
                  bumpLibrary();
                }}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
          {!folders.length && <li className="muted">No folders yet.</li>}
        </ul>
        {desktop ? (
          <button
            className="btn primary"
            onClick={async () => {
              const picked = await desktop!.pickFolder();
              if (picked) await addFolder(picked);
            }}
          >
            <PlusIcon /> Add folder…
          </button>
        ) : (
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (path.trim()) void addFolder(path.trim());
            }}
          >
            <input placeholder="Folder path on the server, e.g. /music" value={path} onChange={(e) => setPath(e.target.value)} />
            <button className="btn primary" type="submit" disabled={!path.trim()}>
              <PlusIcon /> Add folder
            </button>
          </form>
        )}
        {error && <div className="error-box">{error}</div>}
      </section>

      <section className="card">
        <h2>Scanning</h2>
        <p className="muted">
          “Scan library” only reads new and changed files. A full rescan re-reads every file (slower); use it if tags were
          changed by a tool that keeps file dates.
        </p>
        <div className="row">
          <button className="btn" disabled={scan.status?.state === 'running'} onClick={() => scan.start(false)}>
            Scan library
          </button>
          <button className="btn" disabled={scan.status?.state === 'running'} onClick={() => scan.start(true)}>
            Full rescan
          </button>
        </div>
        {scan.status?.finishedAt && scan.status.state === 'idle' && (
          <div className="muted small scan-summary">
            Last scan: {new Date(scan.status.finishedAt).toLocaleString()} — {scan.status.added} added, {scan.status.updated} updated,{' '}
            {scan.status.removed} removed, {scan.status.unchanged} unchanged.
          </div>
        )}
        {!!scan.status?.errors.length && (
          <details className="scan-errors">
            <summary>{scan.status.errors.length} problem(s) during the last scan</summary>
            <ul>
              {scan.status.errors.map((e, i) => (
                <li key={i}>
                  <code>{e.path}</code>: {e.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2>Search filters</h2>
        <p className="muted">
          Choose which tags appear as filters on the search page. Every tag is always searchable with the search box.
        </p>
        <input className="filter-search" placeholder="Find a tag…" value={tagQuery} onChange={(e) => setTagQuery(e.target.value)} />
        <div className="tag-grid">
          {visibleKeys.map((k) => (
            <label key={k.key} className="value-item">
              <input
                type="checkbox"
                checked={filterKeys.includes(k.key)}
                onChange={(e) =>
                  saveFilterKeys(e.target.checked ? [...filterKeys, k.key] : filterKeys.filter((x) => x !== k.key))
                }
              />
              <span className="ellipsis" title={k.key}>
                {k.label}
              </span>
              <span className="muted small">{k.trackCount.toLocaleString()}</span>
            </label>
          ))}
          {!tagKeys.length && <div className="muted">Scan your library to see its tags.</div>}
        </div>
        {filterKeys.some((k) => !known.has(k)) && (
          <p className="muted small">Some selected filters ({filterKeys.filter((k) => !known.has(k)).join(', ')}) don’t appear in the library yet.</p>
        )}
      </section>
    </div>
  );
}
