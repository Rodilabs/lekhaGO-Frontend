import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Globe,
  History,
  Layers,
  Package,
  PackageX,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import ActionMenu from '@/components/ui/ActionMenu.jsx';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { readProductImages, variantLabel } from '@/lib/inventory/onlineProduct.js';
import {
  filterVariants,
  optionFacets,
  priceRange,
  readVariants,
  stockStatus,
  summarizeVariants,
  togglePicked,
} from '@/lib/inventory/variantGroup.js';
import StockPill, { formatQty } from './StockPill.jsx';

// Above this many variants a search box joins the option filters.
const SEARCH_FROM = 8;


/**
 * One page for an item with variants: its photos and details, stock across
 * every variant, and each variant with its own stock and actions. Opened from
 * the inventory list; every action uses the list's own dialogs.
 */
export default function ProductGroupPage({
  groupId,
  hint = null,
  categoryName = '',
  unit = '',
  onlineSelling = false,
  canManage = false,
  canPrintLabels = false,
  refreshKey = 0,
  onBack,
  onEditGroup,
  onEditVariant,
  onRestock,
  onPrintLabels,
  onHistory,
  onLots,
  onDelete,
  onLoaded,
}) {
  const { t } = useI18n();
  const [detail, setDetail] = useState(hint);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoIndex, setPhotoIndex] = useState(0);
  const [picked, setPicked] = useState({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showFullDescription, setShowFullDescription] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const product = await api.getProduct(groupId);
      setDetail(product);
      onLoaded?.(product);
    } catch (err) {
      setError(err?.message || t('inventory.group.loadFailed'));
    } finally {
      setLoading(false);
    }
    // onLoaded is a parent callback; reloading on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, t]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    setPhotoIndex(0);
    setPicked({});
    setStatusFilter('all');
    setSearch('');
  }, [groupId]);

  const money = useCallback((amount) => t('currency.formatted', {
    symbol: t('currency.symbol'),
    amount: Number(amount || 0).toFixed(2),
  }), [t]);
  const rangeText = useCallback((range) => {
    if (!range) return '—';
    if (range.min === range.max) return money(range.min);
    return `${money(range.min)} – ${money(range.max)}`;
  }, [money]);

  const variants = useMemo(() => readVariants(detail), [detail]);
  const summary = useMemo(() => summarizeVariants(variants), [variants]);
  const onlineRange = useMemo(() => priceRange(variants, 'onlinePrice'), [variants]);
  const facets = useMemo(() => optionFacets(variants), [variants]);
  const photos = useMemo(() => readProductImages(detail || {}), [detail]);
  const mainPhoto = photos[Math.min(photoIndex, Math.max(photos.length - 1, 0))] || '';

  const shown = useMemo(() => {
    let list = filterVariants(variants, picked);
    if (statusFilter !== 'all') {
      list = list.filter((variant) => stockStatus(variant.sellableStock) === statusFilter);
    }
    const term = search.trim().toLowerCase();
    if (term) {
      list = list.filter((variant) => [variant.name, variant.sku, variantLabel(variant.variantOptions)]
        .some((text) => String(text || '').toLowerCase().includes(term)));
    }
    return list;
  }, [variants, picked, statusFilter, search]);

  const filtersActive = Object.keys(picked).length > 0 || statusFilter !== 'all' || search.trim() !== '';
  const clearFilters = () => {
    setPicked({});
    setStatusFilter('all');
    setSearch('');
  };

  const name = detail?.name || hint?.name || '';
  const description = String(detail?.description || '').trim();
  const longDescription = description.length > 220;
  const isGroup = detail ? detail.isVariantGroup === true : true;
  const printableIds = variants.filter((variant) => variant.sku).map((variant) => variant.id);
  const showOnlineColumns = onlineSelling;

  const statusTiles = [
    {
      key: 'all',
      label: t('inventory.group.totalStock'),
      value: `${formatQty(summary.total)}${unit ? ` ${unit}` : ''}`,
      note: t('inventory.group.acrossVariants', { count: summary.count }),
      icon: Package,
      tone: 'text-ink dark:text-white',
      iconTone: 'bg-primary/10 text-primary',
    },
    {
      key: 'low',
      label: t('inventory.group.lowStock'),
      value: String(summary.low),
      note: t('inventory.group.lowNote'),
      icon: AlertTriangle,
      tone: summary.low ? 'text-amber-700 dark:text-amber-300' : 'text-ink dark:text-white',
      iconTone: 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-300',
    },
    {
      key: 'out',
      label: t('inventory.group.outOfStock'),
      value: String(summary.out),
      note: t('inventory.group.outNote'),
      icon: PackageX,
      tone: summary.out ? 'text-rose-700 dark:text-rose-300' : 'text-ink dark:text-white',
      iconTone: 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300',
    },
  ];

  const variantActions = (variant) => [
    ...(canManage ? [{ label: t('common.edit'), icon: Pencil, onClick: () => onEditVariant?.(variant.id) }] : []),
    ...(canPrintLabels && variant.sku
      ? [{ label: t('barcode.labels.rowAction'), icon: Barcode, onClick: () => onPrintLabels?.([variant.id]) }]
      : []),
    { label: t('inventory.detail.history') || 'History', icon: History, onClick: () => onHistory?.(variant.id) },
    { label: t('inventory.detail.lots') || 'Stock lots', icon: Layers, onClick: () => onLots?.(variant.id) },
  ];

  const restockButton = (variant, label, className = '') => (canManage ? (
    <button
      type="button"
      className={`btn-secondary min-h-10 gap-1.5 px-3 text-xs ${className}`}
      onClick={() => onRestock?.(variant.id)}
      aria-label={`${t('inventory.restock')}: ${label}`}
    >
      <Plus size={14} aria-hidden="true" />
      <span>{t('inventory.restock')}</span>
    </button>
  ) : null);

  return (
    <div id="inventory-group-page" className="space-y-6" aria-busy={loading || undefined}>
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label={t('inventory.group.breadcrumb')}>
        <button
          id="inventory-group-back"
          type="button"
          className="btn-ghost min-h-10 gap-1.5 rounded-xl px-3"
          onClick={onBack}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('inventory.group.back')}
        </button>
        {categoryName ? (
          <span className="text-secondary-500">
            <span aria-hidden="true">/ </span>{categoryName}
          </span>
        ) : null}
      </nav>

      {error ? (
        <div className="space-y-2">
          <Notice title={error} tone="error" />
          <button type="button" className="btn-secondary min-h-10" onClick={load}>
            {t('inventory.group.retry')}
          </button>
        </div>
      ) : null}

      {/* Header: photos, name, price and the item-wide actions */}
      <section className="card grid gap-6 p-4 sm:p-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
        {/* On a phone the empty placeholder would only push the details down. */}
        <div className={photos.length ? 'mx-auto w-full max-w-[280px] md:max-w-none' : 'hidden md:block'}>
          <div className="aspect-square overflow-hidden rounded-2xl border border-secondary-200 bg-secondary-50 dark:border-slate-800 dark:bg-slate-900">
            {mainPhoto ? (
              <img src={mainPhoto} alt={name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-4xl font-semibold text-primary/70">
                {name.slice(0, 1) || '·'}
              </div>
            )}
          </div>
          {photos.length > 1 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {photos.map((url, index) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setPhotoIndex(index)}
                  aria-pressed={index === photoIndex}
                  aria-label={t('inventory.group.photoN', { n: index + 1 })}
                  className={`h-12 w-12 overflow-hidden rounded-xl border-2 transition ${
                    index === photoIndex ? 'border-primary' : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                >
                  <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary">
                {t('inventory.group.variantCount', { count: summary.count })}
              </span>
              {onlineSelling ? (
                detail?.showOnline ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
                    <Globe size={12} aria-hidden="true" /> {t('inventory.online.onlineTag')}
                  </span>
                ) : (
                  <span className="rounded-full bg-secondary-100 px-2.5 py-0.5 text-[11px] font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
                    {t('inventory.group.notOnline')}
                  </span>
                )
              ) : null}
            </div>
            <h1 id="inventory-group-name" className="break-words text-2xl font-semibold text-ink dark:text-white">
              {name || (loading ? t('common.loading') : '')}
            </h1>
            <p className="text-sm text-secondary-500">
              {[detail?.companyName || hint?.companyName, categoryName].filter(Boolean).join(' · ') || ' '}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-secondary-400">
              {t('inventory.group.price')}
            </p>
            <p id="inventory-group-price" className="mt-0.5 text-xl font-semibold text-ink dark:text-white">
              {rangeText(summary.price)}
            </p>
            {showOnlineColumns && onlineRange ? (
              <p className="text-xs text-secondary-500">
                {t('inventory.group.onlinePriceRange', { price: rangeText(onlineRange) })}
              </p>
            ) : null}
          </div>

          {description ? (
            <div>
              <p className={`whitespace-pre-line text-sm text-secondary-600 dark:text-secondary-300 ${showFullDescription ? '' : 'line-clamp-3'}`}>
                {description}
              </p>
              {longDescription ? (
                <button
                  type="button"
                  className="mt-1 min-h-8 text-xs font-semibold text-primary hover:underline"
                  aria-expanded={showFullDescription}
                  onClick={() => setShowFullDescription((value) => !value)}
                >
                  {showFullDescription ? t('inventory.group.showLess') : t('inventory.group.showMore')}
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {canManage && isGroup ? (
              <button id="inventory-group-add-variants" type="button" className="btn-primary min-h-10 gap-1.5" onClick={onEditGroup}>
                <Plus size={16} aria-hidden="true" /> {t('inventory.group.addVariants')}
              </button>
            ) : null}
            {canManage ? (
              <button id="inventory-group-edit" type="button" className="btn-secondary min-h-10 gap-1.5" onClick={onEditGroup}>
                <Pencil size={16} aria-hidden="true" /> {t('inventory.group.editDetails')}
              </button>
            ) : null}
            {canPrintLabels && printableIds.length ? (
              <button
                id="inventory-group-print"
                type="button"
                className="btn-ghost min-h-10 gap-1.5 border border-secondary-200 dark:border-slate-700"
                onClick={() => onPrintLabels?.(printableIds)}
              >
                <Barcode size={16} aria-hidden="true" /> {t('inventory.group.printAll')}
              </button>
            ) : null}
            {canManage && detail ? (
              <ActionMenu
                label={t('common.actions')}
                actions={[{ label: t('common.delete'), icon: Trash2, tone: 'danger', onClick: () => onDelete?.(detail) }]}
              />
            ) : null}
          </div>
        </div>
      </section>

      {/* Stock across variants. Low and out double as filters for the list below. */}
      <section aria-label={t('inventory.group.stockSummary')} className="grid grid-cols-3 gap-2 sm:gap-3">
        {statusTiles.map((tile) => {
          const Icon = tile.icon;
          const active = statusFilter === tile.key;
          // "Total" clears the stock filter; low and out filter only when some
          // variant is in that state.
          const clickable = tile.key === 'all'
            ? statusFilter !== 'all'
            : active || Number(tile.value) > 0;
          return (
            <button
              key={tile.key}
              id={`inventory-group-tile-${tile.key}`}
              type="button"
              aria-pressed={active}
              disabled={!clickable && !active}
              onClick={() => setStatusFilter(active ? 'all' : tile.key)}
              className={`flex min-h-[76px] min-w-0 items-center gap-3 rounded-2xl border bg-white/90 p-3 text-left sm:p-4 transition dark:bg-slate-900/70 ${
                active && tile.key !== 'all'
                  ? 'border-primary ring-1 ring-primary/40'
                  : 'border-secondary-200/70 hover:border-primary/40 dark:border-slate-800/60'
              } disabled:cursor-default disabled:hover:border-secondary-200/70`}
            >
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex ${tile.iconTone}`}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold uppercase leading-tight tracking-wide text-secondary-500 sm:text-xs">{tile.label}</span>
                <span className={`block text-xl font-semibold ${tile.tone}`}>{loading && !variants.length ? '…' : tile.value}</span>
                <span className="hidden truncate text-[11px] text-secondary-500 sm:block">
                  {tile.key === 'all' && showOnlineColumns && summary.online !== null
                    ? t('inventory.group.onlineCanSell', { count: formatQty(summary.online) })
                    : tile.note}
                </span>
              </span>
            </button>
          );
        })}
      </section>

      {/* Variants */}
      <section className="card space-y-4 p-4 sm:p-6" aria-labelledby="inventory-group-variants-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="inventory-group-variants-title" className="text-lg font-semibold text-ink dark:text-white">
              {t('inventory.variants.title')}
            </h2>
            <p className="text-xs text-secondary-500" aria-live="polite">
              {filtersActive
                ? t('inventory.group.showingOf', { shown: shown.length, total: variants.length })
                : t('inventory.group.variantCount', { count: variants.length })}
            </p>
          </div>
          {variants.length > SEARCH_FROM ? (
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">{t('inventory.group.searchVariants')}</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden="true" />
              <input
                id="inventory-group-search"
                className="input-compact w-full !pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('inventory.group.searchVariants')}
              />
            </label>
          ) : null}
        </div>

        {facets.length ? (
          <div className="space-y-2">
            {facets.map((facet) => (
              <div key={facet.name} className="flex flex-wrap items-center gap-1.5" role="group" aria-label={facet.name}>
                <span className="mr-1 min-w-[4.5rem] text-xs font-semibold text-secondary-500">{facet.name}</span>
                {facet.values.map((value) => {
                  const on = (picked[facet.name] || []).includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPicked((current) => togglePicked(current, facet.name, value))}
                      className={`min-h-9 rounded-full border px-3 text-xs font-semibold transition ${
                        on
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-secondary-200 bg-white text-secondary-700 hover:border-primary/50 dark:border-slate-700 dark:bg-slate-900 dark:text-secondary-300'
                      }`}
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
            ))}
            {filtersActive ? (
              <button
                id="inventory-group-clear-filters"
                type="button"
                className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                onClick={clearFilters}
              >
                <X size={13} aria-hidden="true" /> {t('inventory.group.clearFilters')}
              </button>
            ) : null}
          </div>
        ) : null}

        {loading && !variants.length ? (
          <div className="space-y-2" aria-label={t('common.loading')}>
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-14 animate-pulse rounded-xl bg-secondary-100 dark:bg-slate-800/70" />
            ))}
          </div>
        ) : !variants.length ? (
          <div className="rounded-2xl border border-dashed border-secondary-300 p-6 text-center dark:border-slate-700">
            <p className="text-sm font-semibold text-ink dark:text-white">{t('inventory.group.noVariants')}</p>
            <p className="mt-1 text-xs text-secondary-500">{t('inventory.group.noVariantsHint')}</p>
            {canManage ? (
              <button type="button" className="btn-primary mt-3 min-h-10 gap-1.5" onClick={onEditGroup}>
                <Plus size={16} aria-hidden="true" /> {t('inventory.group.addVariants')}
              </button>
            ) : null}
          </div>
        ) : !shown.length ? (
          <div className="rounded-2xl border border-dashed border-secondary-300 p-6 text-center dark:border-slate-700">
            <p className="text-sm font-semibold text-ink dark:text-white">{t('inventory.group.noMatch')}</p>
            <button type="button" className="btn-secondary mt-3 min-h-10" onClick={clearFilters}>
              {t('inventory.group.clearFilters')}
            </button>
          </div>
        ) : (
          <>
            {/* Phones: one card per variant */}
            <ul id="inventory-group-variant-cards" className="space-y-2 md:hidden">
              {shown.map((variant) => {
                const label = variantLabel(variant.variantOptions) || variant.name;
                return (
                  <li
                    key={variant.id}
                    className="rounded-2xl border border-secondary-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-ink dark:text-white">{label}</p>
                        <p className="truncate text-xs text-secondary-500">{variant.sku || t('inventory.group.noCode')}</p>
                      </div>
                      <StockPill quantity={variant.sellableStock} unit={unit} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-secondary-500">
                      <span>
                        {t('products.salePrice')}: <strong className="text-ink-light dark:text-secondary-200">{money(variant.salePrice)}</strong>
                      </span>
                      {showOnlineColumns && variant.onlineAvailable !== null && variant.onlineAvailable !== undefined ? (
                        <span>{t('inventory.group.onlineCanSell', { count: formatQty(variant.onlineAvailable) })}</span>
                      ) : null}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2 border-t border-secondary-100 pt-2.5 dark:border-slate-800">
                      {restockButton(variant, label, 'flex-1 justify-center')}
                      <ActionMenu label={t('common.actions')} actions={variantActions(variant)} />
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Wider screens: a table */}
            <div className="hidden overflow-x-auto md:block">
              <table id="inventory-group-variant-table" className="w-full text-sm text-secondary-700 dark:text-secondary-300">
                <thead className="text-xs uppercase tracking-wide text-secondary-500">
                  <tr>
                    <th scope="col" className="py-2 pr-3 text-left font-semibold">{t('inventory.group.variant')}</th>
                    <th scope="col" className="py-2 pr-3 text-left font-semibold">{t('inventory.itemCode')}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">{t('products.salePrice')}</th>
                    {showOnlineColumns ? (
                      <th scope="col" className="py-2 pr-3 text-right font-semibold">{t('inventory.online.onlinePrice')}</th>
                    ) : null}
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">{t('inventory.quantity')}</th>
                    {showOnlineColumns ? (
                      <th scope="col" className="py-2 pr-3 text-right font-semibold">{t('inventory.group.onlineColumn')}</th>
                    ) : null}
                    <th scope="col" className="py-2 text-right font-semibold">
                      <span className="sr-only">{t('common.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((variant) => {
                    const label = variantLabel(variant.variantOptions) || variant.name;
                    return (
                      <tr key={variant.id} className="border-t border-secondary-200/70 dark:border-slate-800" data-variant-id={variant.id}>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-3">
                            {variant.imageUrl ? (
                              <img src={variant.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" loading="lazy" />
                            ) : null}
                            <div className="min-w-0">
                              <p className="font-semibold text-ink dark:text-white">{label}</p>
                              <p className="truncate text-xs text-secondary-500">{variant.name}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-xs">{variant.sku || <span className="text-secondary-400">—</span>}</td>
                        <td className="py-3 pr-3 text-right tabular-nums">{money(variant.salePrice)}</td>
                        {showOnlineColumns ? (
                          <td className="py-3 pr-3 text-right tabular-nums">
                            {variant.onlinePrice === null || variant.onlinePrice === undefined
                              ? <span className="text-secondary-400" title={t('inventory.group.sameAsSale')}>—</span>
                              : money(variant.onlinePrice)}
                          </td>
                        ) : null}
                        <td className="py-3 pr-3 text-right">
                          <StockPill quantity={variant.sellableStock} unit={unit} />
                        </td>
                        {showOnlineColumns ? (
                          <td className="py-3 pr-3 text-right tabular-nums">
                            {variant.onlineAvailable === null || variant.onlineAvailable === undefined
                              ? <span className="text-secondary-400">—</span>
                              : formatQty(variant.onlineAvailable)}
                          </td>
                        ) : null}
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {restockButton(variant, label)}
                            <ActionMenu label={t('common.actions')} actions={variantActions(variant)} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

