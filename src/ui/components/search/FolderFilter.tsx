// Folder filter (FR-18): a folder tree with song counts, a search box that finds folders at any depth, and an
// "Include subfolders" option. The filter's values are folder paths; several folders are OR-ed.
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, FOLDER_FILTER_KEY, type FolderNode, type TagFilter } from '../../api';
import { useNumberFormat } from '../../i18n/format';
import { DownIcon } from '../icons';

/** Last part of a folder path, for the filter chip. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

interface Props {
  label: string;
  value?: TagFilter;
  onChange(f: TagFilter | null): void;
  close(): void;
}

export function FolderFilterEditor({ label, value, onChange, close }: Props) {
  const { t, i18n } = useTranslation();
  const nf = useNumberFormat();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FolderNode[] | null>(null);
  const [roots, setRoots] = useState<FolderNode[]>([]);
  const [children, setChildren] = useState<Record<string, FolderNode[]>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Remembered here while nothing is picked; once folders are picked, the filter carries it.
  const [subfoldersDraft, setSubfoldersDraft] = useState(true);
  const selected = new Set(value?.values ?? []);
  const subfolders = selected.size ? value?.subfolders !== false : subfoldersDraft;

  useEffect(() => {
    void api.folderTree().then((r) => {
      setRoots(r.folders);
      // With a single library folder, show what is inside it right away.
      if (r.folders.length === 1 && r.folders[0].hasChildren) void expand(r.folders[0].path);
    });
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setFound(null);
      return;
    }
    const timer = setTimeout(() => void api.findFolders(query).then((r) => setFound(r.folders)), 150);
    return () => clearTimeout(timer);
  }, [query]);

  async function expand(path: string) {
    setOpen((prev) => new Set(prev).add(path));
    if (!children[path]) {
      const r = await api.folderTree(path);
      setChildren((prev) => ({ ...prev, [path]: r.folders }));
    }
  }
  const collapse = (path: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      next.delete(path);
      return next;
    });

  const update = (paths: Set<string>, withSubfolders: boolean) =>
    onChange(paths.size ? { key: FOLDER_FILTER_KEY, values: [...paths], ...(withSubfolders ? {} : { subfolders: false }) } : null);
  const toggle = (path: string) => {
    const next = new Set(selected);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    update(next, subfolders);
  };
  const setSubfolders = (on: boolean) => {
    setSubfoldersDraft(on);
    if (selected.size) update(selected, on);
  };

  const row = (node: FolderNode, depth: number, showRel: boolean) => {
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
        <label className="value-item" title={node.path}>
          <input type="checkbox" checked={selected.has(node.path)} onChange={() => toggle(node.path)} />
          <span className="ellipsis">
            {node.name}
            {showRel && node.rel !== node.name && <span className="muted small"> · {node.rel}</span>}
          </span>
          <span className={`muted small ${count ? '' : 'zero'}`}>{nf(count)}</span>
        </label>
      </div>
    );
  };

  const tree = (nodes: FolderNode[], depth: number): ReactNode[] =>
    nodes.flatMap((n) => [row(n, depth, false), ...(open.has(n.path) && children[n.path] ? tree(children[n.path], depth + 1) : [])]);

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
        {found ? found.map((n) => row(n, 0, true)) : tree(roots, 0)}
        {(found ? !found.length : !roots.length) && (
          <div className="muted small pad">{t(found ? 'filters.folder.noMatch' : 'filters.folder.none')}</div>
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
