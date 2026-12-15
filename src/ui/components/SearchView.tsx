import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type AlbumSortKey, type ResultType, type SearchResponse, type TagFilter, type TagKey } from '../api';
import { useApp } from '../app-context';
import { errorMessage } from '../i18n/errors';
import { useNumberFormat } from '../i18n/format';
import { usePlayer } from '../player';
import { AlbumGrid } from './AlbumGrid';
import { Empty } from './common';
import { FilterBar } from './FilterBar';
import { AddQueueIcon, PlayIcon, SearchIcon, TableIcon } from './icons';
import { SongTable } from './SongTable';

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
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const r = await api.search({ q, filters, types, sort, songSort, limit: PAGE });
        if (id === reqId.current) {
          setRes(r);
          setError(null);
        }
      } catch (e) {
        if (id === reqId.current) setError(e);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filters, types, sort, songSort.key, songSort.dir, libraryVersion]);

  const loadMore = async (type: ResultType) => {
    const offset = type === 'song' ? (res?.songs?.items.length ?? 0) : (res?.albums?.items.length ?? 0);
    const more = await api.search({ q, filters, types: [type], sort, songSort, limit: PAGE, offset });
    setRes((r) =>
      r && type === 'song'
        ? { ...r, songs: { total: more.songs!.total, items: [...r.songs!.items, ...more.songs!.items] } }
        : r && { ...r, albums: { total: more.albums!.total, items: [...r.albums!.items, ...more.albums!.items] } },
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
  const libraryEmpty = !tagKeys.length && !q && !filters.length && res?.songs?.total === 0;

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
      <FilterBar tagKeys={tagKeys} filterKeys={filterKeys} filters={filters} onFilters={setFilters} types={types} onTypes={setTypes} />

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
                  {t('search.albums')} <span className="count">{nf(res.albums.total)}</span>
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
              {res.albums.items.length < res.albums.total && (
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
                  {t('search.songs')} <span className="count">{nf(res.songs.total)}</span>
                </h2>
                {res.songs.total > 0 && (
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
              {res.songs.items.length < res.songs.total && (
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
