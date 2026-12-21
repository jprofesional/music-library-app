import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from './app-context';
import { AlbumView } from './components/library/AlbumView';
import { GClefIcon, ListIcon, PlusIcon, SearchIcon, SettingsIcon } from './components/icons';
import { PlayerBar } from './components/player/PlayerBar';
import { ProfileMenu } from './components/profiles/ProfileMenu';
import { PlaylistView } from './components/library/PlaylistView';
import { QueuePanel } from './components/player/QueuePanel';
import { ScanButton } from './components/library/ScanButton';
import { SearchView } from './components/search/SearchView';
import { SettingsView } from './components/settings/SettingsView';
import { RenameDialog } from './components/editing/RenameDialog';
import { TableEditor } from './components/editing/table-editor/TableEditor';
import { TagEditor } from './components/editing/tag-editor/TagEditor';
import { TrackInfo } from './components/library/TrackInfo';
import { api } from './api';
import { useNumberFormat } from './i18n/format';
import { goToSettingsSection, useSettingsNav } from './settings-nav';

export function App() {
  const { view, go, playlists, refreshPlaylists, toast, notify, editTrackIds, renameTrackIds, tableTrackIds } = useApp();
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const [queueOpen, setQueueOpen] = useState(false);
  const [newName, setNewName] = useState<string | null>(null);
  const settingsNav = useSettingsNav();

  return (
    <div className={`app ${queueOpen ? 'with-queue' : ''}`}>
      <nav className="sidebar">
        <div className="brand">
          <GClefIcon /> {t('app.name')}
        </div>
        <button className={`nav-item ${view.name === 'search' || view.name === 'album' ? 'on' : ''}`} onClick={() => go({ name: 'search' })}>
          <SearchIcon /> {t('nav.search')}
        </button>
        <button className={`nav-item ${view.name === 'settings' ? 'on' : ''}`} onClick={() => go({ name: 'settings' })}>
          <SettingsIcon /> {t('nav.settings')}
        </button>
        {view.name === 'settings' && settingsNav.sections.length > 0 && (
          <ul className="settings-nav" aria-label={t('nav.settingsSections')}>
            {settingsNav.sections.map((s) => (
              <li key={s.id}>
                <button
                  className={`nav-item sub ${settingsNav.current === s.id ? 'on' : ''}`}
                  aria-current={settingsNav.current === s.id ? 'location' : undefined}
                  onClick={() => goToSettingsSection(s.id)}
                  title={s.title}
                >
                  <span className="ellipsis">{s.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="nav-section">
          <span>{t('nav.playlists')}</span>
          <button className="icon-btn" aria-label={t('nav.newPlaylist')} title={t('nav.newPlaylist')} onClick={() => setNewName('')}>
            <PlusIcon />
          </button>
        </div>
        {newName !== null && (
          <form
            className="new-playlist"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return setNewName(null);
              const pl = await api.createPlaylist(newName);
              setNewName(null);
              await refreshPlaylists();
              go({ name: 'playlist', id: pl.id });
            }}
          >
            <input
              autoFocus
              placeholder={t('nav.playlistName')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onBlur={() => !newName.trim() && setNewName(null)}
              onKeyDown={(e) => e.key === 'Escape' && setNewName(null)}
            />
          </form>
        )}
        <div className="playlist-nav">
          {playlists.map((p) => (
            <button
              key={p.id}
              className={`nav-item small ${view.name === 'playlist' && view.id === p.id ? 'on' : ''}`}
              onClick={() => go({ name: 'playlist', id: p.id })}
              title={p.name}
            >
              <ListIcon /> <span className="ellipsis">{p.name}</span>
              <span className="muted small">{nf(p.track_count)}</span>
            </button>
          ))}
          {!playlists.length && newName === null && <div className="muted small pad-x">{t('nav.noPlaylists')}</div>}
        </div>
        <ScanButton />
        <ProfileMenu />
      </nav>

      <main className="main">
        {/* The search view stays mounted so its query, filters and results survive navigation. */}
        <div hidden={view.name !== 'search'}>
          <SearchView />
        </div>
        {view.name === 'album' && <AlbumView id={view.id} key={`a${view.id}`} />}
        {view.name === 'playlist' && <PlaylistView id={view.id} key={`p${view.id}`} />}
        {view.name === 'settings' && <SettingsView />}
      </main>

      {queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}
      <PlayerBar queueOpen={queueOpen} onToggleQueue={() => setQueueOpen((o) => !o)} />
      <TrackInfo />
      {editTrackIds && <TagEditor trackIds={editTrackIds} key={editTrackIds.join(',')} />}
      {renameTrackIds && <RenameDialog trackIds={renameTrackIds} key={renameTrackIds.join(',')} />}
      {tableTrackIds && <TableEditor trackIds={tableTrackIds} key={tableTrackIds.join(',')} />}
      {toast?.message && (
        <div className="toast" role="status">
          {toast.message}
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action!.run();
                notify('');
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
