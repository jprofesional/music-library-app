// The tag editor's cover art (FR-43): shows the current, new or removed front cover, and lets the user pick a new image
// (JPEG or PNG, up to 10 MB), remove the cover or go back to the one in the files.
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../../api';
import { AlbumIcon } from '../../icons';

export type CoverState = { action: 'keep' } | { action: 'remove' } | { action: 'replace'; mime: string; data: string; preview: string };

const MAX_COVER_BYTES = 10 * 1024 * 1024;

export function CoverEditor({
  cover,
  onChange,
  currentTrack,
  mixed,
  version,
  disabled,
  error,
  onError,
}: {
  cover: CoverState;
  onChange(cover: CoverState): void;
  /** A song whose cover is shown as the current one, or null when none of the songs has one. */
  currentTrack: number | null;
  /** The songs have different covers. */
  mixed: boolean;
  /** Library version, so a cover changed by a save is loaded again. */
  version: number;
  disabled: boolean;
  error: string | null;
  onError(message: string | null): void;
}) {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);

  const pick = (file: File | undefined) => {
    onError(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) return onError(t('editor.cover.badType'));
    if (file.size > MAX_COVER_BYTES) return onError(t('editor.cover.tooBig'));
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      onChange({ action: 'replace', mime: file.type, data: url.slice(url.indexOf(',') + 1), preview: url });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="edit-cover">
      {cover.action === 'replace' ? (
        <img className="cover" src={cover.preview} alt="" width={140} height={140} />
      ) : cover.action === 'remove' || currentTrack == null ? (
        <div className="cover placeholder" style={{ width: 140, height: 140 }}>
          <AlbumIcon width={56} height={56} />
        </div>
      ) : (
        <img className="cover" src={api.coverUrl(currentTrack, version)} alt="" width={140} height={140} />
      )}
      <div className="small muted">
        {cover.action === 'replace' ? t('editor.cover.new') : cover.action === 'remove' ? t('editor.cover.willRemove') : mixed ? t('editor.cover.several') : currentTrack == null ? t('editor.cover.none') : ''}
      </div>
      <div className="row wrap">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => pick(e.target.files?.[0])} />
        <button className="btn small" onClick={() => fileInput.current?.click()} disabled={disabled}>
          {currentTrack == null && cover.action === 'keep' ? t('editor.cover.add') : t('editor.cover.replace')}
        </button>
        {cover.action !== 'keep' ? (
          <button className="btn small" onClick={() => onChange({ action: 'keep' })} disabled={disabled}>
            {t('editor.reset')}
          </button>
        ) : (
          currentTrack != null && (
            <button className="btn small" onClick={() => onChange({ action: 'remove' })} disabled={disabled}>
              {t('editor.cover.remove')}
            </button>
          )
        )}
      </div>
      {error && <div className="small error-text">{error}</div>}
    </div>
  );
}
