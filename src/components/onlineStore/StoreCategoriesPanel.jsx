import { useCallback, useEffect, useMemo, useState } from 'react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { categoryAndChildren, categoryTree, storeErrorText } from '@/lib/onlineStore/access.js';

const rowForm = (category) => ({
  parentId: category.parentId || '',
  slug: category.slug || '',
  imageUrl: category.imageUrl || '',
  sortOrder: String(category.sortOrder ?? 0),
  showOnline: category.showOnline !== false,
  nameNe: category.translations?.ne?.name || '',
});

const sameRow = (a, b) => Object.keys(a).every((key) => String(a[key]) === String(b[key]));

/** One category's place in the website menu. Only changed rows can be saved. */
function CategoryRow({ category, categories, canManage, onSaved }) {
  const { t } = useI18n();
  const original = useMemo(() => rowForm(category), [category]);
  const [form, setForm] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const blocked = useMemo(() => categoryAndChildren(categories, category.id), [categories, category.id]);
  const dirty = !sameRow(form, original);

  useEffect(() => {
    setForm(original);
  }, [original]);

  const set = (field, value) => {
    setSaved(false);
    setForm((current) => ({ ...current, [field]: value }));
  };

  const save = async () => {
    setBusy(true);
    setError('');
    const ne = { ...(category.translations?.ne || {}) };
    if (form.nameNe.trim()) ne.name = form.nameNe.trim();
    else delete ne.name;
    const translations = { ...(category.translations || {}) };
    if (Object.keys(ne).length) translations.ne = ne;
    else delete translations.ne;
    try {
      await api.updateStoreCategory(category.id, {
        parentId: form.parentId || null,
        slug: form.slug.trim().toLowerCase() || null,
        imageUrl: form.imageUrl.trim() || null,
        sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
        showOnline: form.showOnline,
        translations: Object.keys(translations).length ? translations : null,
      });
      setSaved(true);
      await onSaved();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  const prefix = `store-category-${category.id}`;
  return (
    <li className="space-y-2 p-3" style={{ paddingLeft: `${0.75 + category.depth * 1.5}rem` }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink">
          {category.depth ? <span className="mr-1 text-secondary-400">└</span> : null}
          {category.name}
        </p>
        <Switch id={`${prefix}-show`} checked={form.showOnline} onChange={(value) => set('showOnline', value)} label={t('onlineOrders.store.categories.showOnline')} size="sm" disabled={!canManage} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5rem]">
        <div>
          <label className="text-xs text-secondary-500" htmlFor={`${prefix}-parent`}>{t('onlineOrders.store.categories.parent')}</label>
          <select id={`${prefix}-parent`} className="input input-compact mt-0.5" value={form.parentId} onChange={(event) => set('parentId', event.target.value)} disabled={!canManage}>
            <option value="">{t('onlineOrders.store.categories.topLevel')}</option>
            {categories.filter((option) => !blocked.has(String(option.id))).map((option) => (
              <option key={option.id} value={option.id}>{`${'— '.repeat(option.depth)}${option.name}`}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-secondary-500" htmlFor={`${prefix}-ne`}>{t('onlineOrders.store.categories.nameNe')}</label>
          <input id={`${prefix}-ne`} className="input input-compact mt-0.5" value={form.nameNe} onChange={(event) => set('nameNe', event.target.value)} disabled={!canManage} />
        </div>
        <div>
          <label className="text-xs text-secondary-500" htmlFor={`${prefix}-slug`}>{t('onlineOrders.store.categories.slug')}</label>
          <input
            id={`${prefix}-slug`}
            className="input input-compact mt-0.5 font-mono"
            value={form.slug}
            onChange={(event) => set('slug', event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            disabled={!canManage}
          />
        </div>
        <div>
          <label className="text-xs text-secondary-500" htmlFor={`${prefix}-sort`}>{t('onlineOrders.store.categories.sortOrder')}</label>
          <input id={`${prefix}-sort`} type="number" className="input input-compact mt-0.5" value={form.sortOrder} onChange={(event) => set('sortOrder', event.target.value)} disabled={!canManage} />
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <label className="text-xs text-secondary-500" htmlFor={`${prefix}-image`}>{t('onlineOrders.store.categories.imageUrl')}</label>
          <input id={`${prefix}-image`} className="input input-compact mt-0.5" value={form.imageUrl} onChange={(event) => set('imageUrl', event.target.value)} placeholder="https://" disabled={!canManage} />
        </div>
      </div>
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
      {canManage && (dirty || saved) ? (
        <div className="flex items-center justify-end gap-2">
          {saved && !dirty ? <span className="text-xs text-emerald-600">{t('onlineOrders.store.categories.saved')}</span> : null}
          {dirty ? (
            <>
              <button type="button" className="btn-ghost text-xs" onClick={() => setForm(original)} disabled={busy}>{t('onlineOrders.store.brands.cancel')}</button>
              <button id={`${prefix}-save`} type="button" className="btn-primary" onClick={save} disabled={busy}>
                {busy ? '…' : t('onlineOrders.store.categories.save')}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** How item categories show as the website's menu. */
export default function StoreCategoriesPanel({ canManage = false }) {
  const { t } = useI18n();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.getStoreCategories();
      setCategories(Array.isArray(result?.categories) ? result.categories : []);
      setError('');
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tree = useMemo(() => categoryTree(categories), [categories]);

  return (
    <FormSectionCard title={t('onlineOrders.store.tabs.categories')} hint={t('onlineOrders.store.categories.hint')}>
      {error ? <Notice title={error} tone="error" /> : null}
      {loading ? (
        <p className="py-6 text-center text-sm text-secondary-500">{t('common.loading')}</p>
      ) : tree.length ? (
        <ul className="divide-y divide-secondary-100 rounded-xl border border-secondary-100 dark:divide-slate-800 dark:border-slate-800">
          {tree.map((category) => (
            <CategoryRow key={category.id} category={category} categories={tree} canManage={canManage} onSaved={load} />
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-secondary-500">{t('onlineOrders.store.categories.empty')}</p>
      )}
    </FormSectionCard>
  );
}
