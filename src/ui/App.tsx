import { useState } from 'react';
import { useApp } from './app-context';
import { AlbumView } from './components/AlbumView';
import { ListIcon, MusicIcon, PlusIcon, SearchIcon, SettingsIcon } from './components/icons';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistView } from './components/PlaylistView';
import { QueuePanel } from './components/QueuePanel';
import { ScanButton } from './components/ScanButton';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { TrackInfo } from './components/TrackInfo';
import { api } from './api';

export function App() {
  const { view, go, playlists, refreshPlaylists, toast } = useApp();
  const [queueOpen, setQueueOpen] = useState(false);
  const [newName, setNewName] = useState<string | null>(null);

  return (
    <div className={`app ${queueOpen ? 'with-queue' : ''}`}>
      <nav className="sidebar">
        <div className="brand">
          <MusicIcon width={22} height={22} /> Music Library
        </div>
        <button className={`nav-item ${view.name === 'search' || view.name === 'album' ? 'on' : ''}`} onClick={() => go({ name: 'search' })}>
          <SearchIcon /> Search
        </button>
        <button className={`nav-item ${view.name === 'settings' ? 'on' : ''}`} onClick={() => go({ name: 'settings' })}>
          <SettingsIcon /> Settings
        </button>

        <div className="nav-section">
          <span>Playlists</span>
          <button className="icon-btn" aria-label="New playlist" title="New playlist" onClick={() => setNewName('')}>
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
              placeholder="Playlist name"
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
              <span className="muted small">{p.track_count}</span>
            </button>
          ))}
          {!playlists.length && newName === null && <div className="muted small pad-x">No playlists yet</div>}
        </div>
        <ScanButton />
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
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
