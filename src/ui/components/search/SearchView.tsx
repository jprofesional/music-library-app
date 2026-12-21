import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isAborted, type AlbumSortKey, type ResultType, type SearchResponse, type TagFilter, type TagKey } from '../../api';
import { useApp } from '../../app-context';
import { errorMessage } from '../../i18n/errors';
import { useNumberFormat } from '../../i18n/format';
import { usePlayer } from '../../player';
import { AlbumGrid } from './AlbumGrid';
import { Empty, Spinner } from '../common';
import { FilterBar } from './FilterBar';
import { AddQueueIcon, PlayIcon, SearchIcon, TableIcon } from '../icons';
import { SongTable } from '../song-table/SongTable';

const PAGE = 60;
const ALBUM_SORTS: AlbumSortKey[] = ['artist', 'album', 'year', 'recent'];

export function SearchView() {
  const { libraryVersion, go, editing, openTable, notify, ui, saveUi } = useApp();
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const player = usePlayer();
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<TagFilter[]>([]);
  const [types, setTypes] = useState<ResultType[]>(['album', 'song']);
  // Songs are sorted by clicking a column header (BL-5); albums have their own small menu. Both are remembered.
  const songSort = ui.songSort;
  const sort = ui.albumSort;
  const [res, setRes] = useState<SearchResponse | null>(null);
  // The totals come in a second request, so results show without waiting for them (null while counting).
  const [counts, setCounts] = useState<{ songs?: number; albums?: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [tagKeys, setTagKeys] = useState<TagKey[]>([]);
  const [filterKeys, setFilterKeys] = useState<string[]>([]);
  const reqId = useRef(0);

  useEffect(() => {
    void api.tags().then((tags) => {
      setTagKeys(tags.keys);
      setFilterKeys(tags.filterKeys);
    });
  }, [libraryVersion]);

  useEffect(() => {
    const id = ++reqId.current;
    // Typing or changing a filter cancels the requests of the previous search, so the core drops that work.
    const outdated = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const r = await api.search({ q, filters, types, sort, songSort, limit: PAGE, counts: false }, outdated.signal);
        if (id !== reqId.current) return;
        setRes(r);
        setCounts(null);
        setError(null);
        setLoading(false);
        const c = await api.searchCounts({ q, filters, types }, outdated.signal);
        if (id === reqId.current) setCounts(c);
      } catch (e) {
        if (id === reqId.current && !isAborted(e)) {
          setError(e);
          setLoading(false);
        }
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      outdated.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filters, types, sort, songSort.key, songSort.dir, libraryVersion]);

  const loadMore = async (type: ResultType) => {
    const offset = type === 'song' ? (res?.songs?.items.length ?? 0) : (res?.albums?.items.length ?? 0);
    const more = await api.search({ q, filters, types: [type], sort, songSort, limit: PAGE, offset, counts: false });
    setRes((r) =>
      r && type === 'song'
        ? { ...r, songs: { ...more.songs!, items: [...r.songs!.items, ...more.songs!.items] } }
        : r && { ...r, albums: { ...more.albums!, items: [...r.albums!.items, ...more.albums!.items] } },
    );
  };

  const allMatchingSongs = async () => (await api.search({ q, filters, types: ['song'], songSort, limit: 500 })).songs!.items;
  // Opens every matching song (up to the edit limit) in the table editor.
  const editAllInTable = async () => {
    try {
      const { ids, total } = await api.searchIds({ q, filters, songSort });
      if (total > ids.length) notify(t('tableEditor.tooMany', { count: ids.length, total }));
      if (ids.length) openTable(ids);
    } catch (e) {
      notify(errorMessage(e));
    }
  };
  const libraryEmpty = !tagKeys.length && !q && !filters.length && res?.songs?.items.length === 0;
  const count = (n: number | undefined) => (n == null ? <Spinner /> : nf(n));

  return (
    <div className="view search-view">
      <div className="search-head">
        <div className="search-box">
          <SearchIcon />
          <input
            type="search"
            placeholder={t('search.placeholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
            aria-label={t('search.label')}
          />
          {loading && <span className="spinner" aria-label={t('search.searching')} />}
        </div>
      </div>
      <FilterBar
        tagKeys={tagKeys}
        filterKeys={filterKeys}
        q={q}
        filters={filters}
        onFilters={setFilters}
        types={types}
        onTypes={setTypes}
      />

      {error != null && <div className="error-box">{errorMessage(error)}</div>}

      {libraryEmpty ? (
        <Empty>
          <h2>{t('search.emptyTitle')}</h2>
          <p>{t('search.emptyText')}</p>
          <button className="btn primary" onClick={() => go({ name: 'settings' })}>
            {t('search.addFolders')}
          </button>
        </Empty>
      ) : (
        <>
          {res?.albums && types.includes('album') && (
            <section>
              <div className="section-head">
                <h2>
                  {t('search.albums')} <span className="count">{count(counts?.albums)}</span>
                </h2>
                <label className="sort">
                  {t('search.sortBy')}
                  <select value={sort} onChange={(e) => saveUi({ albumSort: e.target.value as AlbumSortKey })}>
                    {ALBUM_SORTS.map((key) => (
                      <option key={key} value={key}>
                        {t(`search.sort.${key}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {res.albums.items.length ? <AlbumGrid albums={res.albums.items} /> : <div className="muted pad">{t('search.noAlbums')}</div>}
              {res.albums.more && (
                <button className="btn more" onClick={() => loadMore('album')}>
                  {t('search.moreAlbums')}
                </button>
              )}
            </section>
          )}
          {res?.songs && types.includes('song') && (
            <section>
              <div className="section-head">
                <h2>
                  {t('search.songs')} <span className="count">{count(counts?.songs)}</span>
                </h2>
                {res.songs.items.length > 0 && (
                  <div className="section-actions">
                    <button className="btn" onClick={async () => player.playNow(await allMatchingSongs())}>
                      <PlayIcon /> {t('search.playAll')}
                    </button>
                    <button className="btn" onClick={async () => player.enqueue(await allMatchingSongs())}>
                      <AddQueueIcon /> {t('search.addAllToQueue')}
                    </button>
                    {editing?.editing && (
                      <button className="btn" onClick={editAllInTable}>
                        <TableIcon /> {t('tableEditor.openAll')}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {res.songs.items.length ? (
                <SongTable tracks={res.songs.items} sort={songSort} onSort={(s) => saveUi({ songSort: s })} />
              ) : (
                <div className="muted pad">{t('search.noSongs')}</div>
              )}
              {res.songs.more && (
                <button className="btn more" onClick={() => loadMore('song')}>
                  {t('search.moreSongs')}
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
