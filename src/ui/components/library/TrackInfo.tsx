import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tagLabel } from '../../i18n/tagLabel';
import { api, displayTitle, formatDuration, type Track } from '../../api';
import { useApp } from '../../app-context';
import { CloseIcon } from '../icons';

type Detail = Track & { tags: { key: string; label: string; value: string }[] };

/** Side drawer listing every tag stored for a track. */
export function TrackInfo() {
  const { infoTrackId, showInfo } = useApp();
  const { t } = useTranslation();
  const [track, setTrack] = useState<Detail | null>(null);

  useEffect(() => {
    setTrack(null);
    if (infoTrackId != null) void api.track(infoTrackId).then(setTrack);
  }, [infoTrackId]);

  if (infoTrackId == null) return null;
  return (
    <div className="drawer-backdrop" onClick={() => showInfo(null)}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label={t('trackInfo.label')}>
        <div className="panel-head">
          <h2 className="ellipsis">{track ? displayTitle(track) : t('common.loading')}</h2>
          <button className="icon-btn" onClick={() => showInfo(null)} aria-label={t('common.close')}>
            <CloseIcon />
          </button>
        </div>
        {track && (
          <>
            <dl className="tag-table">
              <dt>{t('trackInfo.file')}</dt>
              <dd className="mono">{track.path}</dd>
              <dt>{t('trackInfo.format')}</dt>
              <dd>
                {[track.format, track.bitrate ? t('trackInfo.bitrate', { value: Math.round(track.bitrate / 1000) }) : null, formatDuration(track.duration)]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
            </dl>
            <h3>{t('trackInfo.tags')}</h3>
            <dl className="tag-table">
              {track.tags.map((tag, i) => (
                <div key={i} className="tag-row">
                  <dt title={tag.key}>{tagLabel(tag.key, tag.label)}</dt>
                  <dd>{tag.value}</dd>
                </div>
              ))}
              {!track.tags.length && <div className="muted">{t('trackInfo.noTags')}</div>}
            </dl>
          </>
        )}
      </aside>
    </div>
  );
}
