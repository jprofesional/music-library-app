// Folder filter (FR-18): a folder tree with song counts, a search box that finds folders at any depth, and an
// "Include subfolders" option. The filter's values are folder paths; several folders are OR-ed. Folders can also be
// excluded (FR-90), e.g. one inside an included folder.
// The counts follow the search (FR-19): only songs matching the search text and the other filters are counted, and
// folders with none are left out (except the chosen ones and the folders that lead to them).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, FOLDER_FILTER_KEY, isAborted, type FolderNode, type SearchScope, type TagFilter } from '../../api';
import { useNumberFormat } from '../../i18n/format';
import { Spinner } from '../common';
import { DownIcon } from '../icons';
import { FilterRow, toggled, without } from './FilterRow';

/**
 * The folders shown last time, by parent ('' for the library folders). The tree has the same folders whatever the
 * search, so they show at once when the filter opens, with a loading symbol in place of their counts until the new
 * ones arrive.
 */
const lastShown = new Map<string, FolderNode[]>();
const ROOTS = '';

/** Last part of a folder path, for the filter chip. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

interface Props {
  label: string;
  value?: TagFilter;
  /** The search text and filters: only their songs are counted (the folder filter's own selection is left out). */
  scope: SearchScope;
  onChange(f: TagFilter | null): void;
  close(): void;
}

export function FolderFilterEditor({ label, value, scope, onChange, close }: Props) {
  const { t, i18n } = useTranslation();
  const nf = useNumberFormat();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FolderNode[] | null>(null);
  const [findingFolders, setFindingFolders] = useState(false);
  // Folders by parent (ROOTS for the library folders), and the parents whose counts are still being fetched.
  const [lists, setLists] = useState<Record<string, FolderNode[]>>(() => ({ [ROOTS]: lastShown.get(ROOTS) ?? [] }));
  const [counting, setCounting] = useState<Set<string>>(() => new Set([ROOTS]));
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Requests still running are dropped when the filter closes.
  const pending = useRef(new Set<AbortController>());
  useEffect(() => () => pending.current.forEach((c) => c.abort()), []);
  const roots = lists[ROOTS] ?? [];
  // Remembered here while nothing is picked; once folders are picked, the filter carries it.
  const [subfoldersDraft, setSubfoldersDraft] = useState(true);
  const selected = new Set(value?.values ?? []);
  const excluded = new Set(value?.exclude ?? []);
  const subfolders = selected.size || excluded.size ? value?.subfolders !== false : subfoldersDraft;

  /** Runs a request that is dropped if the filter closes first; aborted requests resolve to null. */
  async function fetchOrDrop<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const controller = new AbortController();
    pending.current.add(controller);
    try {
      return await run(controller.signal);
    } catch (e) {
      if (isAborted(e)) return null;
      throw e;
    } finally {
      pending.current.delete(controller);
    }
  }

  /** Fetches the folders inside `parent` (or the library folders) with counts within the search. */
  async function load(parent: string) {
    setCounting((prev) => new Set(prev).add(parent));
    const r = await fetchOrDrop((signal) => api.folderTree(parent === ROOTS ? undefined : parent, scope, signal));
    if (!r) return;
    lastShown.set(parent, r.folders);
    setLists((prev) => ({ ...prev, [parent]: r.folders }));
    setCounting((prev) => {
      const next = new Set(prev);
      next.delete(parent);
      return next;
    });
    return r.folders;
  }

  useEffect(() => {
    void load(ROOTS).then((folders) => {
      // With a single library folder, show what is inside it right away.
      if (folders?.length === 1 && folders[0].hasChildren) void expand(folders[0].path);
    });
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setFound(null);
      return;
    }
    const timer = setTimeout(() => {
      setFindingFolders(true);
      void fetchOrDrop((signal) => api.findFolders(query, scope, signal)).then((r) => {
        if (!r) return;
        setFound(r.folders);
        setFindingFolders(false);
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  async function expand(path: string) {
    setOpen((prev) => new Set(prev).add(path));
    if (!lists[path]) {
      setLists((prev) => ({ ...prev, [path]: lastShown.get(path) ?? [] }));
      await load(path);
    }
  }
  const collapse = (path: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      next.delete(path);
      return next;
    });

  const update = (paths: Set<string>, leftOut: Set<string>, withSubfolders: boolean) => {
    const next: TagFilter = { key: FOLDER_FILTER_KEY };
    if (paths.size) next.values = [...paths];
    if (leftOut.size) next.exclude = [...leftOut];
    if (!withSubfolders) next.subfolders = false;
    onChange(paths.size || leftOut.size ? next : null);
  };
  const include = (path: string) => update(toggled(selected, path), without(excluded, path), subfolders);
  const exclude = (path: string) => update(without(selected, path), toggled(excluded, path), subfolders);
  const setSubfolders = (on: boolean) => {
    setSubfoldersDraft(on);
    if (selected.size || excluded.size) update(selected, excluded, on);
  };

  // Folders without songs in the search are left out, unless included, excluded or on the way to one that is.
  const leadsToChosen = (path: string) =>
    [...selected, ...excluded].some((s) => s === path || s.startsWith(path + '/') || s.startsWith(path + '\\'));
  const visible = (nodes: FolderNode[], fresh: boolean) => (fresh ? nodes.filter((n) => n.songs > 0 || leadsToChosen(n.path)) : nodes);

  const row = (node: FolderNode, depth: number, showRel: boolean, waiting: boolean) => {
    const isOpen = open.has(node.path);
    const count = subfolders ? node.songs : node.own;
    return (
      <div key={node.path} className="folder-row" style={{ paddingLeft: depth * 16 }}>
        {node.hasChildren && !showRel ? (
          <button
            className={`folder-twisty ${isOpen ? 'open' : ''}`}
            aria-expanded={isOpen}
            aria-label={t(isOpen ? 'filters.folder.collapse' : 'filters.folder.expand', { name: node.name })}
            onClick={() => (isOpen ? collapse(node.path) : void expand(node.path))}
          >
            <DownIcon width={16} height={16} />
          </button>
        ) : (
          <span className="folder-twisty" />
        )}
        <FilterRow
          name={node.name}
          title={node.path}
          count={<span className={`muted small ${count || waiting ? '' : 'zero'}`}>{waiting ? <Spinner /> : nf(count)}</span>}
          included={selected.has(node.path)}
          excluded={excluded.has(node.path)}
          onInclude={() => include(node.path)}
          onExclude={() => exclude(node.path)}
        >
          {node.name}
          {showRel && node.rel !== node.name && <span className="muted small"> · {node.rel}</span>}
        </FilterRow>
      </div>
    );
  };

  const tree = (parent: string, depth: number): ReactNode[] => {
    const waiting = counting.has(parent);
    const nodes = visible(lists[parent] ?? [], !waiting);
    if (waiting && !nodes.length) return [<div key={`${parent}-loading`} className="muted small pad" style={{ paddingLeft: depth * 16 }}><Spinner /></div>];
    return nodes.flatMap((n) => [row(n, depth, false, waiting), ...(open.has(n.path) && lists[n.path] ? tree(n.path, depth + 1) : [])]);
  };
  const foundShown = found && visible(found, true);

  return (
    <div className="filter-editor folder-editor">
      <div className="menu-title">{label}</div>
      <label className="check-row">
        <input type="checkbox" checked={subfolders} onChange={(e) => setSubfolders(e.target.checked)} />
        {t('filters.folder.subfolders')}
      </label>
      <input
        className="filter-search"
        placeholder={t('filters.find', { label: label.toLocaleLowerCase(i18n.language) })}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
      />
      <div className="value-list">
        {foundShown ? foundShown.map((n) => row(n, 0, true, false)) : tree(ROOTS, 0)}
        {findingFolders && !foundShown && (
          <div className="muted small pad">
            <Spinner />
          </div>
        )}
        {(foundShown ? !foundShown.length : !counting.has(ROOTS) && !visible(roots, true).length) && (
          <div className="muted small pad">
            {t(foundShown ? 'filters.folder.noMatch' : roots.length ? 'filters.folder.noSongs' : 'filters.folder.none')}
          </div>
        )}
      </div>
      <div className="editor-foot">
        <button className="link-btn" onClick={() => onChange(null)}>
          {t('common.clear')}
        </button>
        <button className="btn small" onClick={close}>
          {t('common.done')}
        </button>
      </div>
    </div>
  );
}
