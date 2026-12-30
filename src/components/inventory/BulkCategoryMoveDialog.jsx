import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { categoryTree } from '@/lib/onlineStore/access.js';

const PAGE = 200;
// A few saves at a time: quick for a page of items, gentle on the server.
const AT_ONCE = 3;

/** Every product category, page by page (the server sends at most 200 at a time). */
export async function loadAllProductCategories() {
  const all = [];
  for (let offset = 0; offset < 5000; offset += PAGE) {
    const response = await api.listCategories({ type: 'product', limit: PAGE, offset });
    const items = Array.isArray(response?.items) ? response.items : [];
    all.push(...items.filter((category) => category?.id && category?.name));
    const total = Number(response?.total);
    if (items.length < PAGE || (Number.isFinite(total) && all.length >= total)) break;
  }
  return all;
}

/**
 * Saves `categoryId` on each product, a few at a time. Returns the ids that
 * were saved and the ids that failed, so the caller can keep the failed ones selected.
 */
export async function moveProductsToCategory(ids, categoryId, { onProgress, update = api.updateProduct } = {}) {
  const queue = [...ids];
  const moved = [];
  const failed = [];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        await update(id, { categoryId });
        moved.push(id);
      } catch {
        failed.push(id);
      }
      onProgress?.(moved.length + failed.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
  return { moved, failed };
}

/** Picks one category (shown as the indented tree) and moves the selected items into it. */
export default function BulkCategoryMoveDialog({ isOpen, productIds = [], onClose, onDone }) {
  const { t } = useI18n();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [chosenId, setChosenId] = useState('');
  const [moving, setMoving] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState('');
  // Set before the first await, so a second click can never start a second run.
  const runningRef = useRef(false);
  const count = productIds.length;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setCategories(await loadAllProductCategories());
    } catch (err) {
      setLoadError(err?.message || t('bulkCategory.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setChosenId('');
    setError('');
    setDone(0);
    load();
  }, [isOpen, load]);

  const tree = useMemo(() => categoryTree(categories), [categories]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return tree;
    return tree.filter((category) => String(category.name).toLowerCase().includes(needle));
  }, [tree, query]);
  const chosen = tree.find((category) => String(category.id) === String(chosenId)) || null;

  const close = () => {
    if (runningRef.current) return;
    onClose?.();
  };

  const move = async () => {
    if (runningRef.current || !chosen || !count) return;
    runningRef.current = true;
    setMoving(true);
    setError('');
    setDone(0);
    try {
      const result = await moveProductsToCategory(productIds, String(chosen.id), { onProgress: setDone });
      if (!result.moved.length) {
        setError(t('bulkCategory.failed'));
        return;
      }
      onDone?.({ ...result, category: chosen });
    } finally {
      runningRef.current = false;
      setMoving(false);
    }
  };

  const footer = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button id="bulk-category-cancel" type="button" className="btn-ghost" onClick={close} disabled={moving}>
        {t('bulkCategory.cancel')}
      </button>
      <button id="bulk-category-move" type="button" className="btn-primary" onClick={move} disabled={!chosen || moving || !count}>
        {moving ? t('bulkCategory.moving', { done, count }) : t('bulkCategory.move', { count })}
      </button>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={close} title={t('bulkCategory.title')} size="md" closeOnOverlayClick={!moving} footer={footer}>
      <div id="bulk-category-dialog" className="space-y-3">
        <p className="text-sm text-secondary-600">{t('bulkCategory.intro', { count })}</p>
        <input
          id="bulk-category-search"
          className="input"
          placeholder={t('bulkCategory.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          disabled={moving}
        />
        {error ? <Notice title={error} tone="error" /> : null}
        {loading ? (
          <p className="py-3 text-sm text-secondary-500">{t('bulkCategory.loading')}</p>
        ) : loadError ? (
          <div className="space-y-2">
            <Notice title={loadError} tone="error" />
            <button type="button" className="btn-secondary" onClick={load}>{t('bulkCategory.retry')}</button>
          </div>
        ) : !tree.length ? (
          <p className="py-3 text-sm text-secondary-500">{t('bulkCategory.empty')}</p>
        ) : !shown.length ? (
          <p className="py-3 text-sm text-secondary-500">{t('bulkCategory.noMatch', { query: query.trim() })}</p>
        ) : (
          <ul
            id="bulk-category-list"
            role="listbox"
            aria-label={t('bulkCategory.title')}
            className="max-h-80 divide-y divide-secondary-100 overflow-y-auto rounded-xl border border-secondary-200 dark:divide-slate-800 dark:border-slate-800"
          >
            {shown.map((category) => {
              const selected = String(category.id) === String(chosenId);
              return (
                <li key={category.id} role="option" aria-selected={selected}>
                  <button
                    id={`bulk-category-option-${category.id}`}
                    type="button"
                    className={`flex w-full items-center justify-between gap-2 py-2.5 pr-3 text-left text-sm ${selected ? 'bg-primary/10 font-semibold text-primary' : 'text-ink hover:bg-secondary-50 dark:hover:bg-slate-900'}`}
                    style={{ paddingLeft: `${0.75 + (query.trim() ? 0 : category.depth) * 1.5}rem` }}
                    onClick={() => setChosenId(String(category.id))}
                    disabled={moving}
                  >
                    <span className="min-w-0 truncate">
                      {category.depth && !query.trim() ? <span className="mr-1 text-secondary-400">└</span> : null}
                      {category.name}
                    </span>
                    {selected ? <Check size={16} aria-hidden="true" className="shrink-0" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
