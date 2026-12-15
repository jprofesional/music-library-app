// Tag editor for one song or many (FR-40 to FR-43). Fields use TagLib names (TITLE, ARTIST, custom names…).
// With several songs, a field whose values differ shows "several values" and is left alone unless changed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditableFile, type EditStatus, type FieldMap, type TagEditRequest } from '../api';
import { useApp } from '../app-context';
import { runEditJob } from '../edit-job';
import { errorMessage } from '../i18n/errors';
import { fieldLabel, joinValues, KNOWN_FIELDS, LONG_FIELDS, splitValues } from '../i18n/fieldLabel';
import { leadingNumber } from '../lookup-model';
import { EditErrors, ProgressBar, useEditDoneToast } from './edit-common';
import { AlbumIcon, CloseIcon, PlusIcon, TrashIcon, UndoIcon } from './icons';
import { LookupDialog, type LookupDialogGroup, type LookupFill } from './LookupDialog';

type FieldState = { mode: 'set'; text: string } | { mode: 'remove' };
type CoverState = { action: 'keep' } | { action: 'remove' } | { action: 'replace'; mime: string; data: string; preview: string };

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const FIELD_NAME = /^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$/;

interface FieldSummary {
  /** Text shown when unchanged: the shared value, or "" when values differ. */
  text: string;
  mixed: boolean;
  present: boolean;
}

function summarize(files: EditableFile[], field: string): FieldSummary {
  const values = files.map((f) => joinValues(f.fields[field] ?? []));
  const mixed = values.some((v) => v !== values[0]);
  return { text: mixed ? '' : (values[0] ?? ''), mixed, present: values.some(Boolean) };
}

export function TagEditor({ trackIds }: { trackIds: number[] }) {
  const { t } = useTranslation();
  const { openEditor, bumpLibrary, libraryVersion, editing, ui } = useApp();
  const [tab, setTab] = useState<'main' | 'more'>('main');
  const doneToast = useEditDoneToast();
  const [files, setFiles] = useState<EditableFile[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [form, setForm] = useState<Record<string, FieldState>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [newField, setNewField] = useState('');
  const [cover, setCover] = useState<CoverState>({ action: 'keep' });
  const [coverError, setCoverError] = useState<string | null>(null);
  const [status, setStatus] = useState<EditStatus | null>(null);
  const [finished, setFinished] = useState<EditStatus | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Online lookup for a single song (FR-55): fills the fields as unsaved changes.
  const [lookupGroup, setLookupGroup] = useState<LookupDialogGroup | null>(null);
  const [lookupNote, setLookupNote] = useState<string | null>(null);

  useEffect(() => {
    api.readForEdit(trackIds).then((r) => setFiles(r.files), setLoadError);
  }, [trackIds]);

  const editable = useMemo(() => files?.filter((f) => !f.error) ?? [], [files]);
  const unreadable = useMemo(() => files?.filter((f) => f.error) ?? [], [files]);
  const running = status?.state === 'running';
  const close = () => !running && openEditor(null);

  // Escape closes the dialog (the lookup window, when open, handles it first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !lookupGroup && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // First tab: the tags chosen in Settings. Second tab: every other known tag, plus custom tags found in the files
  // (sorted by name), then custom tags added here.
  const fields = useMemo(() => {
    const main = ui.editorFields;
    const present = new Set(editable.flatMap((f) => Object.keys(f.fields)));
    const others = [...new Set([...KNOWN_FIELDS, ...present])]
      .filter((k) => !main.includes(k))
      .sort((a, b) => fieldLabel(a).localeCompare(fieldLabel(b)));
    return { main, others: [...others, ...added.filter((k) => !others.includes(k) && !main.includes(k))] };
  }, [editable, added, ui.editorFields]);

  const summaries = useMemo(() => {
    const out: Record<string, FieldSummary> = {};
    for (const key of [...fields.main, ...fields.others]) out[key] = summarize(editable, key);
    return out;
  }, [editable, fields]);

  const setText = (key: string, text: string) =>
    setForm((f) => {
      const next = { ...f };
      const s = summaries[key];
      if (!s.mixed && text === s.text) delete next[key]; // back to the original value
      else next[key] = { mode: 'set', text };
      return next;
    });
  const removeField = (key: string) => setForm((f) => ({ ...f, [key]: { mode: 'remove' } }));
  const resetField = (key: string) =>
    setForm((f) => {
      const next = { ...f };
      delete next[key];
      return next;
    });

  const addField = () => {
    const key = newField.trim().toUpperCase();
    if (!FIELD_NAME.test(key)) return;
    if (!fields.main.includes(key) && !fields.others.includes(key)) setAdded((a) => [...a, key]);
    setNewField('');
    setTab(fields.main.includes(key) ? 'main' : 'more');
    setTimeout(() => document.getElementById(`field-${key}`)?.focus());
  };

  const pickCover = (file: File | undefined) => {
    setCoverError(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) return setCoverError(t('editor.cover.badType'));
    if (file.size > MAX_COVER_BYTES) return setCoverError(t('editor.cover.tooBig'));
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      setCover({ action: 'replace', mime: file.type, data: url.slice(url.indexOf(',') + 1), preview: url });
    };
    reader.readAsDataURL(file);
  };

  // --- Online lookup (single song) ---
  const sources = editing?.sources ?? [];
  const canLookup = editable.length === 1 && sources.length > 0 && !!editing?.editing;
  /** What the field shows now: the typed value, or the file's. */
  const currentText = (key: string) => {
    const state = form[key];
    return state?.mode === 'set' ? state.text : state?.mode === 'remove' ? '' : summarize(editable, key).text;
  };
  const openLookup = () => {
    const file = editable[0];
    if (!file) return;
    setLookupNote(null);
    setLookupGroup({
      key: String(file.trackId),
      album: currentText('ALBUM'),
      artist: currentText('ALBUMARTIST') || currentText('ARTIST'),
      rows: [],
      songs: [{
        trackId: file.trackId,
        name: file.path.split(/[\\/]/).pop() ?? file.path,
        title: currentText('TITLE'),
        track: leadingNumber(currentText('TRACKNUMBER')),
        disc: leadingNumber(currentText('DISCNUMBER')),
        hasCover: !!file.cover,
      }],
    });
  };
  const fillFromLookup = (_group: LookupDialogGroup, fill: LookupFill) => {
    const file = editable[0];
    const i = fill.match[file.trackId];
    const track = i == null ? undefined : fill.release.tracks[i];
    let changed = 0;
    if (track) {
      const values = { ...fill.release.fields, ...track.fields };
      const next = { ...form };
      const newKeys: string[] = [];
      for (const [key, list] of Object.entries(values)) {
        const text = joinValues(list);
        if (!text || text === currentText(key)) continue;
        if (!fields.main.includes(key) && !fields.others.includes(key)) newKeys.push(key);
        next[key] = { mode: 'set', text };
        changed++;
      }
      setForm(next);
      if (newKeys.length) setAdded((a) => [...a, ...newKeys]);
    }
    if (fill.useCover) {
      setCoverError(null);
      fetch(api.lookupCoverUrl({ source: fill.source, releaseId: fill.release.id }))
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
        .then(
          (blob) => {
            const reader = new FileReader();
            reader.onload = () => {
              const url = String(reader.result);
              setCover({ action: 'replace', mime: blob.type === 'image/png' ? 'image/png' : 'image/jpeg', data: url.slice(url.indexOf(',') + 1), preview: url });
            };
            reader.readAsDataURL(blob);
          },
          () => setCoverError(t('lookup.coverFailed')),
        );
    }
    setLookupNote(track || fill.useCover ? t('lookup.filledEditor', { count: changed }) : t('lookup.noTrackChosen'));
  };

  const request = (): TagEditRequest | null => {
    const set: FieldMap = {};
    const remove: string[] = [];
    for (const [key, state] of Object.entries(form)) {
      if (state.mode === 'remove') {
        if (summaries[key]?.present) remove.push(key);
      } else {
        set[key] = splitValues(state.text, key); // empty = remove the field
      }
    }
    const req: TagEditRequest = { trackIds: editable.map((f) => f.trackId) };
    if (Object.keys(set).length) req.set = set;
    if (remove.length) req.remove = remove;
    if (cover.action === 'replace') req.cover = { action: 'replace', mime: cover.mime, data: cover.data };
    if (cover.action === 'remove') req.cover = { action: 'remove' };
    return req.set || req.remove || req.cover ? req : null;
  };
  const changes = request();

  const save = async () => {
    if (!changes) return;
    if (editable.length > 1 && !confirm(t('editor.confirmBatch', { count: editable.length }))) return;
    setSaveError(null);
    try {
      const final = await runEditJob(() => api.saveTags(changes), setStatus);
      bumpLibrary();
      const saved = final.done - final.failed;
      if (final.failed) {
        setFinished(final);
      } else {
        openEditor(null);
      }
      if (saved) doneToast(final, t('editor.saved', { count: saved }));
    } catch (e) {
      setSaveError(e);
      setStatus(null);
    }
  };

  // --- Cover summary ---
  const covers = editable.map((f) => (f.cover ? `${f.cover.mime}:${f.cover.size}` : ''));
  const coverMixed = covers.some((c) => c !== covers[0]);
  const coverTrack = editable.find((f) => f.cover)?.trackId ?? null;

  const renderField = (key: string) => {
    const s = summaries[key];
    const state = form[key];
    const long = LONG_FIELDS.has(key);
    const label = fieldLabel(key);
    const common = {
      id: `field-${key}`,
      value: state?.mode === 'set' ? state.text : state?.mode === 'remove' ? '' : s.text,
      placeholder: state?.mode === 'remove' ? t('editor.willRemove') : s.mixed ? t('editor.severalValues') : '',
      disabled: state?.mode === 'remove' || running,
      onChange: (e: { target: { value: string } }) => setText(key, e.target.value),
    };
    return (
      <div key={key} className={`edit-field ${state ? 'changed' : ''} ${state?.mode === 'remove' ? 'removed' : ''}`}>
        <label htmlFor={`field-${key}`} title={key}>
          {label}
          {label.toUpperCase() !== key && !fields.main.includes(key) && <span className="muted small"> {key}</span>}
        </label>
        {long ? <textarea rows={key === 'LYRICS' ? 5 : 2} {...common} /> : <input type="text" {...common} />}
        <div className="edit-field-actions">
          {state ? (
            <button className="icon-btn" title={t('editor.reset')} aria-label={t('editor.resetField', { field: label })} onClick={() => resetField(key)} disabled={running}>
              <UndoIcon />
            </button>
          ) : (
            (s.present || s.mixed) && (
              <button className="icon-btn" title={t('editor.removeField')} aria-label={t('editor.removeFieldNamed', { field: label })} onClick={() => removeField(key)} disabled={running}>
                <TrashIcon />
              </button>
            )
          )}
        </div>
      </div>
    );
  };

  const moreFilled = fields.others.filter((k) => summaries[k]?.present).length;
  const moreChanged = fields.others.some((k) => form[k]);
  const mainChanged = fields.main.some((k) => form[k]) || cover.action !== 'keep';

  const title = editable.length === 1 ? (editable[0].title ?? editable[0].path.split(/[\\/]/).pop()) : t('editor.titleMany', { count: editable.length });

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal tag-editor" role="dialog" aria-modal="true" aria-label={t('editor.label')}>
        <div className="modal-head">
          <div className="ellipsis">
            <div className="muted small upper">{t('editor.label')}</div>
            <h2 className="ellipsis">{files ? title : t('common.loading')}</h2>
            {editable.length === 1 && <div className="muted small mono ellipsis">{editable[0].path}</div>}
          </div>
          <div className="row">
            {canLookup && (
              <button className="btn small" onClick={openLookup} disabled={running} title={t('lookup.openHintOne')}>
                {t('lookup.open')}
              </button>
            )}
            <button className="icon-btn" onClick={close} aria-label={t('common.close')} disabled={running}>
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {lookupNote && (
            <div className="info-box small" role="status">
              {lookupNote}
            </div>
          )}
          {loadError != null && <div className="error-box">{errorMessage(loadError)}</div>}
          {editing && !editing.editing && <div className="error-box">{t('errors.READ_ONLY')}</div>}
          {unreadable.length > 0 && (
            <div className="error-box">
              {t('editor.unreadable', { count: unreadable.length })}
              <ul className="edit-errors">
                {unreadable.map((f) => (
                  <li key={f.trackId}>
                    <code>{f.path}</code> — {t(`editor.errors.${f.error!.code}` as 'editor.errors.EDIT_FAILED', { message: f.error!.message, defaultValue: f.error!.message })}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {editable.length > 0 && (
            <>
              <div className="tabs" role="tablist">
                <button role="tab" aria-selected={tab === 'main'} className={tab === 'main' ? 'on' : ''} onClick={() => setTab('main')}>
                  {t('editor.tabMain')}
                  {mainChanged && <span className="tab-dot" title={t('editor.tabMoreChanged')} />}
                </button>
                <button role="tab" aria-selected={tab === 'more'} className={tab === 'more' ? 'on' : ''} onClick={() => setTab('more')}>
                  {moreFilled ? t('editor.tabMoreFilled', { count: moreFilled }) : t('editor.tabMore')}
                  {moreChanged && <span className="tab-dot" title={t('editor.tabMoreChanged')} />}
                </button>
              </div>
              <div className="edit-top" hidden={tab !== 'main'}>
                <div className="edit-cover">
                  {cover.action === 'replace' ? (
                    <img className="cover" src={cover.preview} alt="" width={140} height={140} />
                  ) : cover.action === 'remove' || coverTrack == null ? (
                    <div className="cover placeholder" style={{ width: 140, height: 140 }}>
                      <AlbumIcon width={56} height={56} />
                    </div>
                  ) : (
                    <img className="cover" src={api.coverUrl(coverTrack, libraryVersion)} alt="" width={140} height={140} />
                  )}
                  <div className="small muted">
                    {cover.action === 'replace' ? t('editor.cover.new') : cover.action === 'remove' ? t('editor.cover.willRemove') : coverMixed ? t('editor.cover.several') : coverTrack == null ? t('editor.cover.none') : ''}
                  </div>
                  <div className="row wrap">
                    <input ref={fileInput} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => pickCover(e.target.files?.[0])} />
                    <button className="btn small" onClick={() => fileInput.current?.click()} disabled={running}>
                      {coverTrack == null && cover.action === 'keep' ? t('editor.cover.add') : t('editor.cover.replace')}
                    </button>
                    {cover.action !== 'keep' ? (
                      <button className="btn small" onClick={() => setCover({ action: 'keep' })} disabled={running}>
                        {t('editor.reset')}
                      </button>
                    ) : (
                      coverTrack != null && (
                        <button className="btn small" onClick={() => setCover({ action: 'remove' })} disabled={running}>
                          {t('editor.cover.remove')}
                        </button>
                      )
                    )}
                  </div>
                  {coverError && <div className="small error-text">{coverError}</div>}
                </div>
                <div className="edit-fields">{fields.main.map(renderField)}</div>
              </div>

              <div className="edit-more" hidden={tab !== 'more'}>
                <div className="edit-fields">{fields.others.map(renderField)}</div>
                <form
                  className="inline-form add-field"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addField();
                  }}
                >
                  <input
                    placeholder={t('editor.addFieldPlaceholder')}
                    value={newField}
                    onChange={(e) => setNewField(e.target.value.toUpperCase())}
                    aria-label={t('editor.addField')}
                    disabled={running}
                  />
                  <button className="btn" type="submit" disabled={!FIELD_NAME.test(newField.trim()) || running}>
                    <PlusIcon /> {t('editor.addField')}
                  </button>
                </form>
              </div>
              <p className="muted small">{editable.length > 1 ? t('editor.hintMany') : t('editor.hintOne')}</p>
            </>
          )}
          {saveError != null && <div className="error-box">{errorMessage(saveError)}</div>}
          {finished && <EditErrors status={finished} />}
        </div>

        <div className="modal-foot">
          <ProgressBar status={status} />
          <div className="row">
            {finished ? (
              <button className="btn primary" onClick={() => openEditor(null)}>
                {t('common.close')}
              </button>
            ) : (
              <>
                <button className="btn" onClick={close} disabled={running}>
                  {t('common.cancel')}
                </button>
                <button className="btn primary" onClick={save} disabled={!changes || running || !editing?.editing}>
                  {editable.length > 1 ? t('editor.saveMany', { count: editable.length }) : t('common.save')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {lookupGroup && <LookupDialog groups={[lookupGroup]} sources={sources} onFill={fillFromLookup} onClose={() => setLookupGroup(null)} />}
    </div>
  );
}
