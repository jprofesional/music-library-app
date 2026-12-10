import { useEffect, useRef, useState } from 'react';
import { api, type ResultType, type SearchResponse, type SortKey, type TagFilter, type TagKey } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { AlbumGrid } from './AlbumGrid';
import { Empty } from './common';
import { FilterBar } from './FilterBar';
import { AddQueueIcon, PlayIcon, SearchIcon } from './icons';
import { SongTable } from './SongTable';

const PAGE = 60;

export function SearchView() {
  const { libraryVersion, go } = useApp();
  const player = usePlayer();
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<TagFilter[]>([]);
  const [types, setTypes] = useState<ResultType[]>(['album', 'song']);
  const [sort, setSort] = useState<SortKey>('artist');
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tagKeys, setTagKeys] = useState<TagKey[]>([]);
  const [filterKeys, setFilterKeys] = useState<string[]>([]);
  const reqId = useRef(0);

  useEffect(() => {
    void api.tags().then((t) => {
      setTagKeys(t.keys);
      setFilterKeys(t.filterKeys);
    });
  }, [libraryVersion]);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await api.search({ q, filters, types, sort, limit: PAGE });
        if (id === reqId.current) {
          setRes(r);
          setError(null);
        }
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, filters, types, sort, libraryVersion]);

  const loadMore = async (type: ResultType) => {
    const offset = type === 'song' ? (res?.songs?.items.length ?? 0) : (res?.albums?.items.length ?? 0);
    const more = await api.search({ q, filters, types: [type], sort, limit: PAGE, offset });
    setRes((r) =>
      r && type === 'song'
        ? { ...r, songs: { total: more.songs!.total, items: [...r.songs!.items, ...more.songs!.items] } }
        : r && { ...r, albums: { total: more.albums!.total, items: [...r.albums!.items, ...more.albums!.items] } },
    );
  };

  const allMatchingSongs = async () => (await api.search({ q, filters, types: ['song'], sort, limit: 500 })).songs!.items;
  const libraryEmpty = !tagKeys.length && !q && !filters.length && res?.songs?.total === 0;

  return (
    <div className="view search-view">
      <div className="search-head">
        <div className="search-box">
          <SearchIcon />
          <input
            type="search"
            placeholder="Search by title, artist, album, file name, comments, lyrics, any tag…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
            aria-label="Search"
          />
          {loading && <span className="spinner" aria-label="Searching" />}
        </div>
        <label className="sort">
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="artist">Artist</option>
            <option value="album">Album</option>
            <option value="title">Title</option>
            <option value="year">Year</option>
            <option value="recent">Recently added</option>
          </select>
        </label>
      </div>
      <FilterBar tagKeys={tagKeys} filterKeys={filterKeys} filters={filters} onFilters={setFilters} types={types} onTypes={setTypes} />

      {error && <div className="error-box">{error}</div>}

      {libraryEmpty ? (
        <Empty>
          <h2>Your library is empty</h2>
          <p>Add one or more music folders, then scan the library.</p>
          <button className="btn primary" onClick={() => go({ name: 'settings' })}>
            Add music folders
          </button>
        </Empty>
      ) : (
        <>
          {res?.albums && types.includes('album') && (
            <section>
              <div className="section-head">
                <h2>
                  Albums <span className="count">{res.albums.total.toLocaleString()}</span>
                </h2>
              </div>
              {res.albums.items.length ? <AlbumGrid albums={res.albums.items} /> : <div className="muted pad">No matching albums</div>}
              {res.albums.items.length < res.albums.total && (
                <button className="btn more" onClick={() => loadMore('album')}>
                  Show more albums
                </button>
              )}
            </section>
          )}
          {res?.songs && types.includes('song') && (
            <section>
              <div className="section-head">
                <h2>
                  Songs <span className="count">{res.songs.total.toLocaleString()}</span>
                </h2>
                {res.songs.total > 0 && (
                  <div className="section-actions">
                    <button className="btn" onClick={async () => player.playNow(await allMatchingSongs())}>
                      <PlayIcon /> Play all
                    </button>
                    <button className="btn" onClick={async () => player.enqueue(await allMatchingSongs())}>
                      <AddQueueIcon /> Add all to queue
                    </button>
                  </div>
                )}
              </div>
              {res.songs.items.length ? <SongTable tracks={res.songs.items} /> : <div className="muted pad">No matching songs</div>}
              {res.songs.items.length < res.songs.total && (
                <button className="btn more" onClick={() => loadMore('song')}>
                  Show more songs
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
