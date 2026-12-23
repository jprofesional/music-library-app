import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ALBUM_FILTER_KEY, api, desktop, FOLDER_FILTER_KEY, type Folder, type TagKey, type UpdatesInfo } from '../../api';
import { useApp } from '../../app-context';
import { systemLanguage } from '../../i18n/index';
import { errorMessage } from '../../i18n/errors';
import { useNumberFormat } from '../../i18n/format';
import { LANGUAGES, type LanguagePreference } from '../../i18n/languages';
import { tagLabel } from '../../i18n/tagLabel';
import { AppearanceSettings } from './AppearanceSettings';
import { FolderIcon, PlusIcon, TrashIcon } from '../icons';
import { EditHistory } from './EditHistory';
import { FolderRemovalProgress } from './FolderRemovalProgress';
import { EditorFieldsSettings, OnlineLookupSettings, FilterSortSettings } from './SettingsExtras';
import { useScan } from '../library/ScanButton';
import { DataSettings } from '../profiles/DataSettings';
import { ProfileSettings } from '../profiles/ProfileSettings';
import { trackSettingsPage } from '../../settings-nav';

export function SettingsView() {
  const { libraryVersion, bumpLibrary, notify, languagePreference, setLanguagePreference, editing } = useApp();
  const { t, i18n } = useTranslation();
  const nf = useNumberFormat();
  const scan = useScan();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [path, setPath] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [tagKeys, setTagKeys] = useState<TagKey[]>([]);
  const [filterKeys, setFilterKeys] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState('');
  const [updates, setUpdates] = useState<UpdatesInfo | null>(null);
  const [autoUpdate, setAutoUpdate] = useState(true);
  const [removals, setRemovals] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);

  // Lists this page's sections in the sidebar and follows the one in view (BL-9).
  useEffect(() => (pageRef.current ? trackSettingsPage(pageRef.current) : undefined), []);

  useEffect(() => {
    if (!desktop) return;
    void desktop.updatesInfo().then(setUpdates);
    void api.uiSettings().then((s) => setAutoUpdate(s.autoUpdate));
  }, []);

  const saveAutoUpdate = async (enabled: boolean) => {
    setAutoUpdate(enabled);
    try {
      await api.saveUiSettings({ autoUpdate: enabled });
      desktop?.setAutoUpdate(enabled);
    } catch (e) {
      setAutoUpdate(!enabled);
      notify(errorMessage(e));
    }
  };

  const load = async () => {
    setFolders(await api.folders());
    const tags = await api.tags();
    setTagKeys(tags.keys);
    setFilterKeys(tags.filterKeys);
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
      notify(t('scan.folderAdded'));
      await scan.start(false);
    } catch (e) {
      setError(e);
    }
  };

  const saveFilterKeys = async (keys: string[]) => {
    setFilterKeys(keys);
    await api.setFilterKeys(keys);
    bumpLibrary();
  };

  // Tag names are translated, so the list is filtered and sorted by the translated label.
  // The filters that aren't tags (FR-18, FR-89) are listed first, with every song in the library as their count.
  const notTags: TagKey[] = [FOLDER_FILTER_KEY, ALBUM_FILTER_KEY].map((key) => ({
    key,
    label: tagLabel(key),
    trackCount: folders.reduce((n, f) => n + f.track_count, 0),
    numeric: false,
  }));
  const labelled = [...notTags, ...tagKeys.map((k) => ({ ...k, label: tagLabel(k.key, k.label) }))];
  const known = new Set([...notTags, ...tagKeys].map((k) => k.key));
  const query = tagQuery.toLocaleLowerCase(i18n.language);
  const visibleKeys = labelled.filter(
    (k) => !query || k.label.toLocaleLowerCase(i18n.language).includes(query) || k.key.toLowerCase().includes(query),
  );
  const systemName = LANGUAGES.find((l) => l.code === systemLanguage())?.nativeName ?? '';
  const running = scan.status?.state === 'running';

  return (
    <div className="view settings" ref={pageRef}>
      <h1>{t('settings.title')}</h1>

      <section className="card" id="settings-language">
        <h2>{t('settings.language.title')}</h2>
        <p className="muted">{t('settings.language.description')}</p>
        <select
          aria-label={t('settings.language.title')}
          value={languagePreference}
          onChange={(e) => void setLanguagePreference(e.target.value as LanguagePreference)}
        >
          <option value="system">{t('settings.language.system', { language: systemName })}</option>
          {LANGUAGES.map((l) => (
            // Each language is shown in its own name, so users can find theirs whatever the current language.
            <option key={l.code} value={l.code} lang={l.code}>
              {l.nativeName}
            </option>
          ))}
        </select>
      </section>

      <AppearanceSettings />

      <ProfileSettings />

      <DataSettings />

      <section className="card" id="settings-folders">
        <h2>{t('settings.folders.title')}</h2>
        <p className="muted">{t('settings.folders.description')}</p>
        <ul className="folder-list">
          {folders.map((f) => (
            <li key={f.id}>
              <FolderIcon />
              <span className="ellipsis" title={f.path}>
                {f.path}
              </span>
              <span className="muted small">{t('settings.folders.songs', { count: f.track_count })}</span>
              <button
                className="icon-btn"
                aria-label={t('settings.folders.remove', { path: f.path })}
                title={t('settings.folders.removeHint')}
                disabled={running}
                onClick={async () => {
                  if (!confirm(t('settings.folders.removeConfirm', { path: f.path }))) return;
                  await api.removeFolder(f.id);
                  setRemovals((n) => n + 1);
                  await load();
                  bumpLibrary();
                }}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
          {!folders.length && <li className="muted">{t('settings.folders.none')}</li>}
        </ul>
        <FolderRemovalProgress started={removals} onDone={bumpLibrary} />
        {desktop ? (
          <button
            className="btn primary"
            onClick={async () => {
              const picked = await desktop!.pickFolder(t('settings.folders.pickTitle'));
              if (picked) await addFolder(picked);
            }}
          >
            <PlusIcon /> {t('settings.folders.add')}
          </button>
        ) : (
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (path.trim()) void addFolder(path.trim());
            }}
          >
            <input placeholder={t('settings.folders.pathPlaceholder')} value={path} onChange={(e) => setPath(e.target.value)} />
            <button className="btn primary" type="submit" disabled={!path.trim()}>
              <PlusIcon /> {t('settings.folders.addButton')}
            </button>
          </form>
        )}
        {error != null && <div className="error-box">{errorMessage(error)}</div>}
      </section>

      <section className="card" id="settings-scanning">
        <h2>{t('settings.scanning.title')}</h2>
        <p className="muted">{t('settings.scanning.description')}</p>
        <div className="row">
          <button className="btn" disabled={running} onClick={() => scan.start(false)}>
            {t('settings.scanning.scan')}
          </button>
          <button className="btn" disabled={running} onClick={() => scan.start(true)}>
            {t('settings.scanning.fullRescan')}
          </button>
        </div>
        {scan.status?.finishedAt && scan.status.state === 'idle' && (
          <div className="muted small scan-summary">
            {t('settings.scanning.lastScan', {
              date: new Date(scan.status.finishedAt),
              added: scan.status.added,
              updated: scan.status.updated,
              removed: scan.status.removed,
              unchanged: scan.status.unchanged,
              formatParams: { date: { dateStyle: 'medium', timeStyle: 'short' } },
            })}
          </div>
        )}
        {!!scan.status?.errors.length && (
          <details className="scan-errors">
            <summary>{t('settings.scanning.problems', { count: scan.status.errors.length })}</summary>
            <ul>
              {scan.status.errors.map((e, i) => (
                <li key={i}>
                  {e.path && <code>{e.path}</code>} {t(`scan.errors.${e.code}`, { message: e.message })}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {editing?.editing && <EditorFieldsSettings />}
      {editing?.editing && <OnlineLookupSettings />}
      {editing?.editing && <EditHistory />}
      {editing && !editing.editing && (
        <section className="card" id="settings-history">
          <h2>{t('history.title')}</h2>
          <p className="muted">{t('history.disabled')}</p>
        </section>
      )}

      {desktop && updates && (
        <section className="card" id="settings-updates">
          <h2>{t('settings.updates.title')}</h2>
          <p className="muted">{t('settings.updates.description')}</p>
          <label className="check-row">
            <input
              type="checkbox"
              checked={updates.supported && autoUpdate}
              disabled={!updates.supported}
              onChange={(e) => void saveAutoUpdate(e.target.checked)}
            />
            {t('settings.updates.auto')}
          </label>
          <p className="muted small">
            {t('settings.updates.version', { version: updates.version })}
            {updates.reason === 'dev' && <> · {t('settings.updates.unavailableDev')}</>}
            {updates.reason === 'env' && <> · {t('settings.updates.unavailableEnv')}</>}
            {updates.supported && !autoUpdate && (
              <>
                {' · '}
                {t('settings.updates.manual')}{' '}
                <a href="https://github.com/jprofesional/music-library-app/releases" target="_blank" rel="noreferrer">
                  {t('settings.updates.releases')}
                </a>
              </>
            )}
          </p>
        </section>
      )}

      <section className="card" id="settings-filters">
        <h2>{t('settings.filters.title')}</h2>
        <p className="muted">{t('settings.filters.description')}</p>
        <input className="filter-search" placeholder={t('settings.filters.find')} value={tagQuery} onChange={(e) => setTagQuery(e.target.value)} />
        <div className="tag-grid">
          {visibleKeys.map((k) => (
            <label key={k.key} className="value-item">
              <input
                type="checkbox"
                checked={filterKeys.includes(k.key)}
                onChange={(e) => saveFilterKeys(e.target.checked ? [...filterKeys, k.key] : filterKeys.filter((x) => x !== k.key))}
              />
              <span className="ellipsis" title={k.key}>
                {k.label}
              </span>
              <span className="muted small">{nf(k.trackCount)}</span>
            </label>
          ))}
          {!tagKeys.length && <div className="muted">{t('settings.filters.empty')}</div>}
        </div>
        {filterKeys.some((k) => !known.has(k)) && (
          <p className="muted small">
            {t('settings.filters.missing', {
              keys: filterKeys
                .filter((k) => !known.has(k))
                .map((k) => tagLabel(k))
                .join(', '),
            })}
          </p>
        )}
        <FilterSortSettings />
      </section>
    </div>
  );
}
