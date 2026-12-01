import { useEffect, useMemo, useState } from 'react';
import { Loader2, Printer, Search, Tag } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatCurrency } from '@/lib/money/currency';
import { barcodeSvg } from '@/lib/inventory/barcodeSvg';
import {
  DEFAULT_LABEL_LAYOUT,
  LABEL_LAYOUTS,
  MAX_LABELS_PER_PRINT,
  buildLabelsDocument,
  isPrintableProduct,
  labelCountFor,
  labelPageCount,
  loadAllProducts,
  openLabelPrintWindow,
  printLabelsDocument,
  productLabelCode,
} from '@/lib/print/barcodeLabels';

// Rows drawn at once; search narrows the rest. Selection still covers all.
const VISIBLE_ROWS = 150;
const SETTINGS_KEY = 'mms_barcode_label_settings';

function readSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      layout: LABEL_LAYOUTS[saved.layout] ? saved.layout : DEFAULT_LABEL_LAYOUT,
      show: { name: saved.show?.name !== false, price: saved.show?.price !== false, code: saved.show?.code !== false },
    };
  } catch {
    return { layout: DEFAULT_LABEL_LAYOUT, show: { name: true, price: true, code: true } };
  }
}

function stockText(product) {
  const stock = Number(product?.stockOnHand ?? product?.openingStock ?? 0);
  const amount = Number.isFinite(stock) ? stock.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '0';
  return `${amount} ${product?.primaryUnit || ''}`.trim();
}

function LabelPreview({ product, layoutKey, show, money, t }) {
  const layout = LABEL_LAYOUTS[layoutKey];
  const code = productLabelCode(product);
  const price = Number(product?.salePrice || 0) > 0 ? money(product.salePrice) : '';
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="flex flex-col justify-between overflow-hidden rounded-md bg-white px-2.5 py-2 text-black shadow-sm ring-1 ring-secondary-200"
        style={{ width: `${layout.width * 4}px`, height: `${layout.height * 4}px` }}
      >
        {show.name ? (
          <p className="line-clamp-2 text-[11px] font-semibold leading-tight">{product?.name}</p>
        ) : null}
        <div
          className="my-1 min-h-[24px] flex-1 [&>svg]:h-full [&>svg]:w-full"
          // The SVG is built from the item code only (no user HTML).
          dangerouslySetInnerHTML={{ __html: barcodeSvg(code) }}
        />
        <div className="flex items-baseline justify-between gap-2">
          {show.code ? <span className="truncate font-mono text-[10px] font-semibold tracking-wide">{code}</span> : <span />}
          {show.price && price ? <span className="whitespace-nowrap text-xs font-bold">{price}</span> : null}
        </div>
      </div>
      <p className="text-xs text-secondary-500">{t(`barcode.labels.layouts.${layoutKey}`)}</p>
    </div>
  );
}

/**
 * Pick items and print barcode labels for them: one each, one per unit in
 * stock, or a set number. Prints on a label printer roll or an A4 sheet; the
 * print window can also save the labels as a PDF.
 */
export default function BarcodeLabelsDialog({ isOpen, onClose, initialProductIds = [] }) {
  const { t } = useI18n();
  const money = (value) => formatCurrency(value, { symbol: t('currency.symbol') });
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [mode, setMode] = useState('stock');
  const [customCount, setCustomCount] = useState('1');
  const [overrides, setOverrides] = useState({});
  const [settings, setSettings] = useState(readSettings);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    setLoading(true);
    setLoadError('');
    setSearch('');
    setOverrides({});
    setSelected(new Set((initialProductIds || []).map(String)));
    setMode(initialProductIds?.length === 1 ? 'one' : 'stock');
    loadAllProducts(api.listProducts)
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((error) => {
        if (active) setLoadError(error?.message || t('barcode.labels.loadFailed'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // initialProductIds is read once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Remembering the choice is optional.
    }
  }, [settings]);

  const printable = useMemo(() => products.filter(isPrintableProduct), [products]);
  const withoutCode = products.length - printable.length;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return printable.filter((product) => {
      if (inStockOnly && labelCountFor(product, 'stock') <= 0) return false;
      if (!query) return true;
      return [product.name, product.sku, product.companyName, product.categoryName, product.category?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [printable, search, inStockOnly]);

  const countFor = (product) => {
    const override = overrides[String(product.id)];
    if (override !== undefined && override !== '') return Math.max(0, Math.floor(Number(override) || 0));
    return labelCountFor(product, mode, customCount);
  };

  const selectedProducts = useMemo(
    () => printable.filter((product) => selected.has(String(product.id))),
    [printable, selected],
  );
  const totalLabels = selectedProducts.reduce((sum, product) => sum + countFor(product), 0);
  const pages = labelPageCount(totalLabels, settings.layout);
  const tooMany = totalLabels > MAX_LABELS_PER_PRINT;
  const previewProduct = selectedProducts[0] || filtered[0] || null;

  const allShownSelected = filtered.length > 0 && filtered.every((product) => selected.has(String(product.id)));

  const toggle = (id) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllShown = () => {
    setSelected((previous) => {
      const next = new Set(previous);
      filtered.forEach((product) => {
        if (allShownSelected) next.delete(String(product.id));
        else next.add(String(product.id));
      });
      return next;
    });
  };

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setOverrides({});
  };

  const handlePrint = () => {
    // Opened first, straight from the tap, or phones block it.
    const printWindow = openLabelPrintWindow();
    const entries = selectedProducts.map((product) => ({
      name: product.name,
      code: productLabelCode(product),
      price: Number(product.salePrice || 0) > 0 ? money(product.salePrice) : '',
      count: countFor(product),
    }));
    const html = buildLabelsDocument(entries, {
      layout: settings.layout,
      show: settings.show,
      title: t('barcode.labels.title'),
    });
    printLabelsDocument(html, printWindow);
  };

  const modeButton = (value, label) => (
    <button
      type="button"
      onClick={() => changeMode(value)}
      className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${
        mode === value
          ? 'bg-primary text-white shadow-sm'
          : 'bg-white text-secondary-700 ring-1 ring-secondary-200 hover:bg-secondary-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700'
      }`}
      aria-pressed={mode === value}
    >
      {label}
    </button>
  );

  const footer = (
    <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="text-sm text-secondary-600 dark:text-slate-300">
        <span className="font-semibold text-ink dark:text-slate-100">
          {t('barcode.labels.summary', { items: selectedProducts.length, labels: totalLabels })}
        </span>
        {totalLabels ? <span> · {t('barcode.labels.pages', { count: pages })}</span> : null}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost flex-1 sm:flex-none" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn-primary flex-1 gap-2 sm:flex-none"
          onClick={handlePrint}
          disabled={!totalLabels || tooMany}
        >
          <Printer size={16} />
          {t('barcode.labels.print', { count: totalLabels })}
        </button>
      </div>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={t('barcode.labels.title')} size="wide" footer={footer}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* How many labels */}
          <div>
            <p className="label">{t('barcode.labels.perItem')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {modeButton('stock', t('barcode.labels.matchStock'))}
              {modeButton('one', t('barcode.labels.oneEach'))}
              {modeButton('custom', t('barcode.labels.setNumber'))}
              {mode === 'custom' ? (
                <input
                  type="number"
                  min="1"
                  inputMode="numeric"
                  className="input h-10 !w-24"
                  value={customCount}
                  onChange={(event) => {
                    setCustomCount(event.target.value);
                    setOverrides({});
                  }}
                  aria-label={t('barcode.labels.setNumber')}
                />
              ) : null}
            </div>
            <p className="mt-1.5 text-xs text-secondary-500">{t(`barcode.labels.modeHint.${mode}`)}</p>
          </div>

          {/* Items */}
          <div className="rounded-2xl border border-secondary-200/80 dark:border-slate-800">
            <div className="flex flex-col gap-2 border-b border-secondary-200/70 p-3 sm:flex-row sm:items-center dark:border-slate-800">
              <div className="relative flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
                <input
                  className="input h-10 !pl-9"
                  placeholder={t('barcode.labels.searchPlaceholder')}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-secondary-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  className="rounded border-secondary-300 text-primary focus:ring-primary"
                  checked={inStockOnly}
                  onChange={(event) => setInStockOnly(event.target.checked)}
                />
                {t('barcode.labels.inStockOnly')}
              </label>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-secondary-500">
                <Loader2 size={18} className="animate-spin" />
                {t('barcode.labels.loading')}
              </div>
            ) : loadError ? (
              <div className="p-3">
                <Notice title={loadError} tone="error" />
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 bg-mist/70 px-3 py-2 text-xs font-semibold text-secondary-600 dark:bg-slate-900/50 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="rounded border-secondary-300 text-primary focus:ring-primary"
                      checked={allShownSelected}
                      onChange={toggleAllShown}
                      disabled={!filtered.length}
                    />
                    {t('barcode.labels.selectAllShown', { count: filtered.length })}
                  </label>
                  <span>{t('barcode.labels.labelsColumn')}</span>
                </div>
                <ul className="max-h-[42vh] divide-y divide-secondary-100 overflow-y-auto dark:divide-slate-800">
                  {filtered.slice(0, VISIBLE_ROWS).map((product) => {
                    const id = String(product.id);
                    const isSelected = selected.has(id);
                    return (
                      <li key={id} className={`flex items-center gap-3 px-3 py-2.5 ${isSelected ? 'bg-primary-50/60 dark:bg-primary-900/10' : ''}`}>
                        <input
                          type="checkbox"
                          className="rounded border-secondary-300 text-primary focus:ring-primary"
                          checked={isSelected}
                          onChange={() => toggle(id)}
                          aria-label={product.name}
                        />
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => toggle(id)}>
                          <p className="truncate text-sm font-semibold text-ink dark:text-slate-100">{product.name}</p>
                          <p className="truncate text-xs text-secondary-500">
                            <span className="font-mono">{productLabelCode(product)}</span>
                            {' · '}
                            {t('barcode.labels.inStock', { stock: stockText(product) })}
                          </p>
                        </button>
                        <input
                          type="number"
                          min="0"
                          inputMode="numeric"
                          className="input h-9 !w-20 shrink-0 text-right"
                          value={overrides[id] ?? String(labelCountFor(product, mode, customCount))}
                          onChange={(event) => {
                            const value = event.target.value;
                            setOverrides((previous) => ({ ...previous, [id]: value }));
                            if (!isSelected && Number(value) > 0) toggle(id);
                          }}
                          aria-label={t('barcode.labels.labelsFor', { name: product.name })}
                        />
                      </li>
                    );
                  })}
                  {!filtered.length ? (
                    <li className="px-4 py-8 text-center text-sm text-secondary-500">{t('barcode.labels.noItems')}</li>
                  ) : null}
                </ul>
                {filtered.length > VISIBLE_ROWS ? (
                  <p className="border-t border-secondary-100 px-3 py-2 text-xs text-secondary-500 dark:border-slate-800">
                    {t('barcode.labels.moreRows', { shown: VISIBLE_ROWS, total: filtered.length })}
                  </p>
                ) : null}
              </>
            )}
          </div>

          {withoutCode > 0 && !loading ? (
            <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <Tag size={14} className="mt-0.5 shrink-0" />
              {t('barcode.labels.withoutCode', { count: withoutCode })}
            </p>
          ) : null}
          {tooMany ? <Notice title={t('barcode.labels.tooMany', { max: MAX_LABELS_PER_PRINT })} tone="error" /> : null}
        </div>

        {/* Layout and preview */}
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="barcode-label-layout">{t('barcode.labels.size')}</label>
            <select
              id="barcode-label-layout"
              className="input mt-1"
              value={settings.layout}
              onChange={(event) => setSettings((previous) => ({ ...previous, layout: event.target.value }))}
            >
              {Object.keys(LABEL_LAYOUTS).map((key) => (
                <option key={key} value={key}>
                  {t(`barcode.labels.layouts.${key}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="label">{t('barcode.labels.showOnLabel')}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {['name', 'price', 'code'].map((key) => (
                <label key={key} className="flex items-center gap-2 text-sm text-secondary-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    className="rounded border-secondary-300 text-primary focus:ring-primary"
                    checked={settings.show[key]}
                    onChange={(event) =>
                      setSettings((previous) => ({ ...previous, show: { ...previous.show, [key]: event.target.checked } }))
                    }
                  />
                  {t(`barcode.labels.show.${key}`)}
                </label>
              ))}
            </div>
          </div>
          <div className="rounded-2xl bg-mist/70 p-4 dark:bg-slate-900/50">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.15em] text-secondary-500">{t('barcode.labels.preview')}</p>
            {previewProduct ? (
              <LabelPreview product={previewProduct} layoutKey={settings.layout} show={settings.show} money={money} t={t} />
            ) : (
              <p className="text-center text-sm text-secondary-500">{t('barcode.labels.pickItems')}</p>
            )}
          </div>
          <p className="text-xs leading-relaxed text-secondary-500">{t('barcode.labels.printHint')}</p>
        </div>
      </div>
    </Dialog>
  );
}
