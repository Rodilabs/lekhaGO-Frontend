import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import StoreImageField from '@/components/onlineStore/StoreImageField.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { storeErrorText } from '@/lib/onlineStore/access.js';

const EMPTY_DRAFT = { name: '', logoUrl: '', sortOrder: '0', isActive: true };

function BrandForm({ draft, setDraft, onSave, onCancel, busy, idPrefix, onError }) {
  const { t } = useI18n();
  const set = (field, value) => setDraft((current) => ({ ...current, [field]: value }));
  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary-50/20 p-3 dark:bg-primary-950/10">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_6rem]">
        <div>
          <label className="label" htmlFor={`${idPrefix}-name`}>{t('onlineOrders.store.brands.name')}</label>
          <input id={`${idPrefix}-name`} className="input mt-1" value={draft.name} maxLength={120} onChange={(event) => set('name', event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-sort`}>{t('onlineOrders.store.brands.sortOrder')}</label>
          <input id={`${idPrefix}-sort`} type="number" className="input mt-1" value={draft.sortOrder} onChange={(event) => set('sortOrder', event.target.value)} />
        </div>
      </div>
      <StoreImageField
        id={`${idPrefix}-logo`}
        label={t('onlineOrders.store.brands.logoUrl')}
        value={draft.logoUrl}
        onChange={(value) => set('logoUrl', value)}
        onError={onError}
      />
      <Switch id={`${idPrefix}-active`} checked={draft.isActive} onChange={(value) => set('isActive', value)} label={t('onlineOrders.store.brands.showOnline')} size="sm" />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>{t('onlineOrders.store.brands.cancel')}</button>
        <button id={`${idPrefix}-save`} type="button" className="btn-primary" onClick={onSave} disabled={busy || !draft.name.trim()}>
          {busy ? '…' : t('onlineOrders.store.brands.save')}
        </button>
      </div>
    </div>
  );
}

/** Brands the website groups items by. Each item picks its brand in the item form. */
export default function StoreBrandsPanel({ canManage = false }) {
  const { t } = useI18n();
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(''); // '' | 'new' | brand id
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.getBrands();
      setBrands(Array.isArray(result?.brands) ? result.brands : []);
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (brand) => {
    setError('');
    setMessage('');
    setEditing(brand ? brand.id : 'new');
    setDraft(brand
      ? { name: brand.name || '', logoUrl: brand.logoUrl || '', sortOrder: String(brand.sortOrder ?? 0), isActive: brand.isActive !== false }
      : EMPTY_DRAFT);
  };

  const save = async () => {
    setBusy(true);
    setError('');
    const body = {
      name: draft.name.trim(),
      logoUrl: draft.logoUrl.trim() || null,
      sortOrder: Number.parseInt(draft.sortOrder, 10) || 0,
      isActive: draft.isActive,
    };
    try {
      if (editing === 'new') await api.createBrand(body);
      else await api.updateBrand(editing, body);
      setEditing('');
      await load();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (brand) => {
    if (!window.confirm(t('onlineOrders.store.brands.deleteConfirm', { name: brand.name }))) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteBrand(brand.id);
      await load();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  const fromCompanyNames = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.brandsFromCompanyNames();
      setMessage(t('onlineOrders.store.brands.fromCompanyDone', { created: result?.created || 0, linked: result?.linked || 0 }));
      await load();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormSectionCard
      title={t('onlineOrders.store.tabs.brands')}
      hint={t('onlineOrders.store.brands.hint')}
      action={canManage && editing !== 'new' ? (
        <button id="store-brand-add" type="button" className="btn-primary gap-2" onClick={() => startEdit(null)} disabled={busy}>
          <Plus size={16} />
          {t('onlineOrders.store.brands.add')}
        </button>
      ) : null}
    >
      <div className="space-y-3">
        {error ? <Notice title={error} tone="error" /> : null}
        {message ? <Notice title={message} tone="success" /> : null}
        {editing === 'new' ? (
          <BrandForm draft={draft} setDraft={setDraft} onSave={save} onCancel={() => setEditing('')} busy={busy} idPrefix="store-brand-new" onError={setError} />
        ) : null}

        {loading ? (
          <p className="py-6 text-center text-sm text-secondary-500">{t('common.loading')}</p>
        ) : brands.length ? (
          <ul className="divide-y divide-secondary-100 rounded-xl border border-secondary-100 dark:divide-slate-800 dark:border-slate-800">
            {brands.map((brand) => (
              <li key={brand.id} className="p-3">
                {editing === brand.id ? (
                  <BrandForm draft={draft} setDraft={setDraft} onSave={save} onCancel={() => setEditing('')} busy={busy} idPrefix={`store-brand-${brand.id}`} onError={setError} />
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-secondary-100 bg-white text-sm font-semibold text-secondary-500 dark:border-slate-800 dark:bg-slate-900">
                      {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-full w-full object-contain" /> : brand.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{brand.name}</p>
                      <p className="text-xs text-secondary-500">
                        {Number(brand.productCount) === 1
                          ? t('onlineOrders.store.brands.productsOne')
                          : t('onlineOrders.store.brands.products', { count: Number(brand.productCount || 0) })}
                        {brand.isActive === false ? ` · ${t('onlineOrders.store.brands.hidden')}` : ''}
                      </p>
                    </div>
                    {canManage ? (
                      <div className="flex shrink-0 gap-1">
                        <button type="button" className="btn-ghost px-2" onClick={() => startEdit(brand)} disabled={busy} aria-label={t('onlineOrders.store.brands.edit')}>
                          <Pencil size={15} />
                        </button>
                        <button type="button" className="btn-ghost px-2 text-rose-600" onClick={() => remove(brand)} disabled={busy} aria-label={t('onlineOrders.store.brands.delete')}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-secondary-500">{t('onlineOrders.store.brands.empty')}</p>
        )}

        {canManage ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-mist px-3 py-2.5 dark:bg-slate-900">
            <p className="text-xs text-secondary-500">{t('onlineOrders.store.brands.fromCompanyNamesHint')}</p>
            <button id="store-brands-from-company" type="button" className="btn-secondary gap-2" onClick={fromCompanyNames} disabled={busy}>
              <Wand2 size={15} />
              {t('onlineOrders.store.brands.fromCompanyNames')}
            </button>
          </div>
        ) : null}
      </div>
    </FormSectionCard>
  );
}
