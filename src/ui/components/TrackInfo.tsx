import { useEffect, useState } from 'react';
import { api, displayTitle, formatDuration, type Track } from '../api';
import { useApp } from '../app-context';
import { CloseIcon } from './icons';

type Detail = Track & { tags: { key: string; label: string; value: string }[] };

/** Side drawer listing every tag stored for a track. */
export function TrackInfo() {
  const { infoTrackId, showInfo } = useApp();
  const [track, setTrack] = useState<Detail | null>(null);

  useEffect(() => {
    setTrack(null);
    if (infoTrackId != null) void api.track(infoTrackId).then(setTrack);
  }, [infoTrackId]);

  if (infoTrackId == null) return null;
  return (
    <div className="drawer-backdrop" onClick={() => showInfo(null)}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Song details">
        <div className="panel-head">
          <h2 className="ellipsis">{track ? displayTitle(track) : 'Loading…'}</h2>
          <button className="icon-btn" onClick={() => showInfo(null)} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        {track && (
          <>
            <dl className="tag-table">
              <dt>File</dt>
              <dd className="mono">{track.path}</dd>
              <dt>Format</dt>
              <dd>
                {[track.format, track.bitrate ? `${Math.round(track.bitrate / 1000)} kbps` : null, formatDuration(track.duration)]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
            </dl>
            <h3>Tags</h3>
            <dl className="tag-table">
              {track.tags.map((t, i) => (
                <div key={i} className="tag-row">
                  <dt title={t.key}>{t.label}</dt>
                  <dd>{t.value}</dd>
                </div>
              ))}
              {!track.tags.length && <div className="muted">This file has no tags.</div>}
            </dl>
          </>
        )}
      </aside>
    </div>
  );
}
