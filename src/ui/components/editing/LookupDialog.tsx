// Online tag lookup (FR-55 to FR-59), opened from the table editor. For each album in the selection: search the
// source, pick the right release, check which song is which track, then fill the table with suggestions to review.
// Nothing is written here; the table's Save does that.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type LookupSource, type ReleaseCandidate, type ReleaseDetails } from '../../api';
import { useApp } from '../../app-context';
import { errorMessage } from '../../i18n/errors';
import { useNumberFormat } from '../../i18n/format';
import { formatLength, type LookupGroup } from '../../lookup-model';
import { CloseIcon } from '../icons';

export interface LookupSong {
  trackId: number;
  name: string;
  title: string;
  track: number | null;
  disc: number | null;
  hasCover: boolean;
}

export type LookupDialogGroup = LookupGroup & { songs: LookupSong[] };

export interface LookupFill {
  source: string;
  release: ReleaseDetails;
  match: Record<number, number | null>;
  useCover: boolean;
}

interface GroupState {
  album: string;
  artist: string;
  /** Single songs only: searched when there is no album. */
  title: string;
  results?: ReleaseCandidate[];
  searched?: string;
  release?: { details: ReleaseDetails; match: Record<number, number | null>; useCover: boolean };
  filled?: boolean;
  /** The last search or release request of this album failed. */
  error?: unknown;
}

const hasTerms = (st: { album: string; artist: string; title: string }) => !!(st.album.trim() || st.artist.trim() || st.title.trim());

export function LookupDialog({
  groups,
  sources,
  onFill,
  onClose,
}: {
  groups: LookupDialogGroup[];
  sources: LookupSource[];
  onFill(group: LookupDialogGroup, fill: LookupFill): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const { ui, saveUi } = useApp();
  const [enabled, setEnabled] = useState(ui.onlineLookup);
  const [source, setSource] = useState(sources[0]?.id ?? '');
  const [current, setCurrent] = useState(0);
  const [state, setState] = useState<Record<string, GroupState>>(() =>
    Object.fromEntries(groups.map((g) => [g.key, { album: g.album, artist: g.artist, title: g.songs.length === 1 ? g.songs[0].title : '' }])),
  );
  // One request at a time (MusicBrainz takes one per second anyway); `key` is the album it is for.
  const [busy, setBusy] = useState<{ kind: 'search' | 'release'; key: string } | null>(null);
  // Errors that belong to no album (turning lookups on).
  const [error, setError] = useState<unknown>(null);

  const group = groups[current];
  const gs = group ? state[group.key] : undefined;
  const sourceName = sources.find((s) => s.id === source)?.name ?? source;
  const patch = (key: string, p: Partial<GroupState>) => setState((s) => ({ ...s, [key]: { ...s[key], ...p } }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async <T,>(kind: 'search' | 'release', key: string, task: () => Promise<T>): Promise<T | undefined> => {
    setBusy({ kind, key });
    patch(key, { error: undefined });
    try {
      return await task();
    } catch (e) {
      patch(key, { error: e });
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const search = async (g = group, st = gs) => {
    if (!g || !st || !hasTerms(st)) return;
    const searched = `${source}\u0000${st.album}\u0000${st.artist}\u0000${st.title}`;
    const res = await run('search', g.key, () =>
      api.lookupSearch(source, { album: st.album, artist: st.artist, title: st.title || undefined, trackCount: g.songs.length }),
    );
    patch(g.key, res ? { results: res.releases, searched, release: undefined } : { searched });
  };

  // Each album is searched as soon as it is shown (once lookups are on), with the names from the table. An album
  // shown while another request runs is searched when that one ends.
  useEffect(() => {
    if (enabled && group && gs && !gs.searched && !busy && hasTerms(gs)) void search(group, gs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, current, source, busy]);

  const pick = async (c: ReleaseCandidate) => {
    if (!group) return;
    const songs = group.songs.map((s) => ({ trackId: s.trackId, title: s.title || undefined, track: s.track, disc: s.disc }));
    const res = await run('release', group.key, () => api.lookupRelease(source, c.id, songs));
    if (res) {
      const useCover = res.release.hasCover && !group.songs.some((s) => s.hasCover);
      patch(group.key, { release: { details: res.release, match: res.match, useCover } });
    }
  };

  const setMatch = (trackId: number, index: number | null) => {
    if (!group || !gs?.release) return;
    const match = { ...gs.release.match };
    // A track belongs to one song: giving it to this song takes it from any other.
    if (index !== null) for (const id of Object.keys(match)) if (match[Number(id)] === index) match[Number(id)] = null;
    match[trackId] = index;
    patch(group.key, { release: { ...gs.release, match } });
  };

  const fill = () => {
    if (!group || !gs?.release) return;
    onFill(group, { source, release: gs.release.details, match: gs.release.match, useCover: gs.release.useCover });
    patch(group.key, { filled: true });
    const next = groups.findIndex((g, i) => i !== current && !state[g.key].filled);
    if (next < 0) onClose();
    else setCurrent(next);
  };

  const turnOn = async () => {
    try {
      await api.saveUiSettings({ onlineLookup: true });
      saveUi({ onlineLookup: true });
      setEnabled(true);
    } catch (e) {
      setError(e);
    }
  };

  const meta = (c: ReleaseCandidate) =>
    [
      c.date?.slice(0, 4),
      c.country,
      c.format,
      t('lookup.tracks', { count: c.trackCount }),
      c.label,
      c.catalogNumber && t('lookup.catalogNumber', { value: c.catalogNumber }),
      c.barcode && t('lookup.barcode', { value: c.barcode }),
    ]
      .filter(Boolean)
      .join(' · ');
  const busyHere = busy && group && busy.key === group.key ? busy.kind : null;
  const matched = gs?.release ? Object.values(gs.release.match).filter((i) => i !== null).length : 0;
  const manyDiscs = gs?.release ? new Set(gs.release.details.tracks.map((tr) => tr.disc)).size > 1 : false;
  const trackLabel = (i: number) => {
    const tr = gs!.release!.details.tracks[i];
    const len = formatLength(tr.length);
    return `${manyDiscs ? `${tr.disc}-` : ''}${tr.number}. ${tr.title}${len ? ` (${len})` : ''}`;
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal lookup-dialog" role="dialog" aria-modal="true" aria-label={t('lookup.title')}>
        <div className="modal-head">
          <div>
            <div className="muted small upper">{t('lookup.title')}</div>
            <h2>
              {groups.length === 1 && groups[0].songs.length === 1
                ? groups[0].songs[0].title || groups[0].songs[0].name
                : t('lookup.albums', { count: groups.length, songs: nf(groups.reduce((n, g) => n + g.songs.length, 0)) })}
            </h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
            <CloseIcon />
          </button>
        </div>

        {!enabled ? (
          <div className="modal-body lookup-notice">
            <p>{t('lookup.notice.intro', { source: sourceName })}</p>
            <ul>
              <li>{t('lookup.notice.sent')}</li>
              <li>{t('lookup.notice.notSent')}</li>
              <li>{t('lookup.notice.review')}</li>
            </ul>
            <p className="muted small">
              {t('lookup.notice.settings')}{' '}
              {sources.map((s) => (
                <a key={s.id} href={s.homepage} target="_blank" rel="noreferrer">
                  {s.name}
                </a>
              ))}
            </p>
            {error != null && <div className="error-box">{errorMessage(error)}</div>}
          </div>
        ) : (
          <div className="lookup-body">
            {groups.length > 1 && (
              <ol className="lookup-groups" aria-label={t('lookup.albumList')}>
                {groups.map((g, i) => (
                  <li key={g.key}>
                    <button className={`lookup-group ${i === current ? 'on' : ''}`} onClick={() => setCurrent(i)} aria-current={i === current}>
                      <span className="ellipsis">{g.album || t('lookup.noAlbum')}</span>
                      <span className="muted small ellipsis">
                        {state[g.key].filled ? `✓ ${t('lookup.filled')}` : g.artist || '–'} · {t('common.songCount', { count: g.songs.length })}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {group && gs && (
              <div className="lookup-main">
                {!gs.release ? (
                  <>
                    <form
                      className="inline-form lookup-search"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void search();
                      }}
                    >
                      <input value={gs.album} onChange={(e) => patch(group.key, { album: e.target.value })} placeholder={t('lookup.album')} aria-label={t('lookup.album')} />
                      <input value={gs.artist} onChange={(e) => patch(group.key, { artist: e.target.value })} placeholder={t('lookup.artist')} aria-label={t('lookup.artist')} />
                      {group.songs.length === 1 && (
                        <input value={gs.title} onChange={(e) => patch(group.key, { title: e.target.value })} placeholder={t('lookup.songTitle')} aria-label={t('lookup.songTitle')} title={t('lookup.songTitleHint')} />
                      )}
                      {sources.length > 1 && (
                        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label={t('lookup.source')}>
                          {sources.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button className="btn" type="submit" disabled={busy !== null || !hasTerms(gs)}>
                        {t('lookup.search')}
                      </button>
                    </form>
                    {!hasTerms(gs) && !gs.results && <p className="muted">{t('lookup.needNames')}</p>}
                    {busyHere === 'search' && <p className="muted">{t('lookup.searching', { source: sourceName })}</p>}
                    {busyHere === 'release' && <p className="muted">{t('lookup.loadingRelease')}</p>}
                    {busy && !busyHere && <p className="muted">{t('lookup.waiting')}</p>}
                    {gs.error != null && !busyHere && <div className="error-box">{errorMessage(gs.error)}</div>}
                    {gs.results && !busyHere && (
                      gs.results.length ? (
                        <ul className="lookup-results" aria-label={t('lookup.results')}>
                          {gs.results.map((c) => (
                            <li key={c.id}>
                              <button className="lookup-result" onClick={() => void pick(c)} disabled={busy !== null}>
                                <span className="ellipsis">
                                  <strong>{c.title}</strong> — {c.artist}
                                  {c.disambiguation && <span className="muted"> ({c.disambiguation})</span>}
                                </span>
                                <span className={`small ellipsis ${c.trackCount === group.songs.length ? 'lookup-same' : 'muted'}`}>{meta(c)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted">{t('lookup.noResults')}</p>
                      )
                    )}
                  </>
                ) : (
                  <>
                    <div className="lookup-release">
                      {gs.release.details.hasCover && (
                        <img className="lookup-cover" src={api.lookupCoverUrl({ source, releaseId: gs.release.details.id })} alt={t('lookup.coverAlt')} />
                      )}
                      <div className="ellipsis">
                        <div className="ellipsis">
                          <strong>{gs.release.details.title}</strong> — {gs.release.details.artist}
                        </div>
                        <div className="muted small ellipsis">{meta(gs.release.details)}</div>
                        <a className="small" href={gs.release.details.url} target="_blank" rel="noreferrer">
                          {t('lookup.openAt', { source: sourceName })}
                        </a>
                        {gs.release.details.hasCover && (
                          <label className="check-row small">
                            <input type="checkbox" checked={gs.release.useCover} onChange={(e) => patch(group.key, { release: { ...gs.release!, useCover: e.target.checked } })} />
                            {t('lookup.useCover', { count: group.songs.length })}
                          </label>
                        )}
                      </div>
                    </div>
                    <p className="muted small">{t('lookup.matchHint', { matched: nf(matched), count: group.songs.length })}</p>
                    <table className="lookup-match">
                      <thead>
                        <tr>
                          <th>{t('lookup.song')}</th>
                          <th>{t('lookup.track')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.songs.map((s) => (
                          <tr key={s.trackId} className={gs.release!.match[s.trackId] == null ? 'unmatched' : ''}>
                            <td className="ellipsis" title={s.name}>
                              {s.title || s.name}
                              {s.title && <span className="muted small"> · {s.name}</span>}
                            </td>
                            <td>
                              <select
                                value={gs.release!.match[s.trackId] ?? ''}
                                onChange={(e) => setMatch(s.trackId, e.target.value === '' ? null : Number(e.target.value))}
                                aria-label={t('lookup.trackFor', { song: s.title || s.name })}
                              >
                                <option value="">{t('lookup.noTrack')}</option>
                                {gs.release!.details.tracks.map((_, i) => (
                                  <option key={i} value={i}>
                                    {trackLabel(i)}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div className="modal-foot">
          {enabled && gs?.release && (
            <button className="btn" onClick={() => patch(group.key, { release: undefined })}>
              {t('lookup.back')}
            </button>
          )}
          <div className="row">
            <button className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            {!enabled ? (
              <button className="btn primary" onClick={() => void turnOn()}>
                {t('lookup.notice.turnOn')}
              </button>
            ) : (
              <button className="btn primary" onClick={fill} disabled={!gs?.release || (!matched && !gs.release.useCover)}>
                {t('lookup.fill')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
