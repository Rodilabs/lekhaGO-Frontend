import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileDown, ImageDown, Loader2, Printer, RotateCw, Search, Share2, Tag } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatCurrency } from '@/lib/money/currency';
import { isMobileLike } from '@/lib/print/print';
import { canShareFiles, downloadBlob, shareFiles } from '@/lib/print/labelFiles';
import {
  CUSTOM_LIMITS,
  LABEL_LAYOUTS,
  MAX_LABELS_PER_PRINT,
  PRINTER_DPIS,
  isPrintableProduct,
  labelCountFor,
  labelPageCount,
  labelPngFiles,
  labelsPdfFile,
  loadAllProducts,
  normalizeLabelSettings,
  openLabelPrintWindow,
  printLabels,
  productLabelCode,
  renderLabels,
  resolveLabelLayout,
} from '@/lib/print/barcodeLabels';

// Rows drawn at once; search narrows the rest. Selection still covers all.
const VISIBLE_ROWS = 150;
const SETTINGS_KEY = 'mms_barcode_label_settings';

const TEXT_SIZE_KEYS = ['small', 'normal', 'large'];

function readSettings() {
  try {
    return normalizeLabelSettings(JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}'));
  } catch {
    return normalizeLabelSettings();
  }
}

function stockText(product) {
  const stock = Number(product?.stockOnHand ?? product?.openingStock ?? 0);
  const amount = Number.isFinite(stock) ? stock.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '0';
  return `${amount} ${product?.primaryUnit || ''}`.trim();
}

function labelEntry(product, money, count = 1) {
  return {
    name: product.name,
    code: productLabelCode(product),
    price: Number(product.salePrice || 0) > 0 ? money(product.salePrice) : '',
    count,
  };
}

// The preview is the very picture that gets printed or saved.
function LabelPreview({ product, settings, money, t }) {
  const preview = useMemo(() => {
    if (!product) return null;
    try {
      const rendered = renderLabels([labelEntry(product, money)], settings);
      const label = rendered.labels[0];
      if (!label) return null;
      return {
        src: label.canvas.toDataURL('image/png'),
        dotsWide: Math.round(label.canvas.width / (rendered.pixelScale || 1)),
        dotsHigh: Math.round(label.canvas.height / (rendered.pixelScale || 1)),
        warnings: label.warnings,
        widthMm: rendered.rotate ? rendered.layout.height : rendered.layout.width,
        heightMm: rendered.rotate ? rendered.layout.width : rendered.layout.height,
        dpi: rendered.dpi,
      };
    } catch {
      return null;
    }
    // money only formats; the product and settings decide the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, settings]);

  if (!preview) return <p className="text-center text-sm text-secondary-500">{t('barcode.labels.pickItems')}</p>;
  // Shown at about 4 px per mm, never wider than the panel.
  const scale = Math.min(4, 240 / preview.widthMm, 220 / preview.heightMm);
  return (
    <div className="flex flex-col items-center gap-2">
      <img
        src={preview.src}
        alt={t('barcode.labels.preview')}
        className="rounded-sm bg-white shadow-sm ring-1 ring-secondary-200"
        style={{ width: `${preview.widthMm * scale}px`, height: `${preview.heightMm * scale}px` }}
      />
      <p className="text-center text-xs text-secondary-500">
        {t('barcode.labels.previewSize', {
          width: preview.widthMm,
          height: preview.heightMm,
          dotsWide: preview.dotsWide,
          dotsHigh: preview.dotsHigh,
          dpi: preview.dpi,
        })}
      </p>
      {preview.warnings.length ? (
        <p className="flex items-start gap-1.5 rounded-xl bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          {t(`barcode.labels.warnings.${preview.warnings[0]}`)}
        </p>
      ) : null}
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
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const updateSettings = (patch) => setSettings((previous) => normalizeLabelSettings({ ...previous, ...patch }));
  const layout = resolveLabelLayout(settings);
  const isRoll = layout.kind === 'roll';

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
  const pages = labelPageCount(totalLabels, layout);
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

  const renderSelected = () =>
    renderLabels(
      selectedProducts.map((product) => labelEntry(product, money, countFor(product))),
      settings,
    );

  const handlePrint = () => {
    setActionError('');
    // Opened first, straight from the tap, or phones block it.
    const printWindow = openLabelPrintWindow();
    try {
      printLabels(renderSelected(), { title: t('barcode.labels.title'), preOpenedWindow: printWindow });
    } catch (error) {
      printWindow?.close();
      setActionError(error?.message || t('barcode.labels.exportFailed'));
    }
  };

  const runExport = async (kind) => {
    setActionError('');
    setBusy(kind);
    // Let the spinner show before the drawing work starts.
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    try {
      const rendered = renderSelected();
      const files = kind === 'pdf' ? [await labelsPdfFile(rendered, t('barcode.labels.title'))] : await labelPngFiles(rendered);
      // On phones, hand the files straight to the printer's app.
      if (isMobileLike() && canShareFiles(files)) {
        await shareFiles(files, t('barcode.labels.title'));
        return;
      }
      for (const file of files) {
        downloadBlob(file, file.name);
        // Browsers drop downloads fired in the same instant.
        if (files.length > 1) await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
    } catch (error) {
      setActionError(error?.message || t('barcode.labels.exportFailed'));
    } finally {
      setBusy('');
    }
  };

  const shareMode = isMobileLike() && typeof navigator !== 'undefined' && typeof navigator.share === 'function';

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
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
        <button type="button" className="btn-ghost hidden sm:inline-flex" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn-secondary gap-2"
          onClick={() => runExport('png')}
          disabled={!totalLabels || tooMany || Boolean(busy)}
          title={t('barcode.labels.pngHint')}
        >
          {busy === 'png' ? <Loader2 size={16} className="animate-spin" /> : shareMode ? <Share2 size={16} /> : <ImageDown size={16} />}
          {t(shareMode ? 'barcode.labels.sharePng' : 'barcode.labels.downloadPng')}
        </button>
        <button
          type="button"
          className="btn-secondary gap-2"
          onClick={() => runExport('pdf')}
          disabled={!totalLabels || tooMany || Boolean(busy)}
        >
          {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : shareMode ? <Share2 size={16} /> : <FileDown size={16} />}
          {t(shareMode ? 'barcode.labels.sharePdf' : 'barcode.labels.downloadPdf')}
        </button>
        <button
          type="button"
          className="btn-primary col-span-2 gap-2"
          onClick={handlePrint}
          disabled={!totalLabels || tooMany || Boolean(busy)}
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
          {actionError ? <Notice title={actionError} tone="error" /> : null}
        </div>

        {/* Size, look and preview */}
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="barcode-label-layout">{t('barcode.labels.size')}</label>
            <select
              id="barcode-label-layout"
              className="input mt-1"
              value={settings.layout}
              onChange={(event) => updateSettings({ layout: event.target.value })}
            >
              {Object.keys(LABEL_LAYOUTS).map((key) => (
                <option key={key} value={key}>
                  {t(`barcode.labels.layouts.${key}`)}
                </option>
              ))}
            </select>
            {settings.layout === 'custom' ? (
              <div className="mt-2 flex items-center gap-2">
                {['width', 'height'].map((side, index) => (
                  <label key={side} className="flex flex-1 items-center gap-1.5 text-sm text-secondary-600 dark:text-slate-300">
                    {index ? <span aria-hidden="true">×</span> : null}
                    <input
                      type="number"
                      inputMode="decimal"
                      step="1"
                      min={side === 'width' ? CUSTOM_LIMITS.minWidth : CUSTOM_LIMITS.minHeight}
                      max={side === 'width' ? CUSTOM_LIMITS.maxWidth : CUSTOM_LIMITS.maxHeight}
                      className="input h-10"
                      defaultValue={settings.custom[side]}
                      key={`${side}-${settings.custom[side]}`}
                      onBlur={(event) => updateSettings({ custom: { ...settings.custom, [side]: event.target.value } })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                      }}
                      aria-label={t(`barcode.labels.custom.${side}`)}
                    />
                  </label>
                ))}
                <span className="text-sm text-secondary-500">mm</span>
              </div>
            ) : null}
            {isRoll ? (
              <p className="mt-1.5 text-xs text-secondary-500">{t('barcode.labels.sizeHint')}</p>
            ) : null}
          </div>

          {isRoll ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="barcode-label-dpi">{t('barcode.labels.dpi')}</label>
                <select
                  id="barcode-label-dpi"
                  className="input mt-1"
                  value={settings.dpi}
                  onChange={(event) => updateSettings({ dpi: Number(event.target.value) })}
                >
                  {PRINTER_DPIS.map((dpi) => (
                    <option key={dpi} value={dpi}>{t(`barcode.labels.dpiOptions.${dpi}`)}</option>
                  ))}
                </select>
              </div>
              <div>
                <p className="label">{t('barcode.labels.direction')}</p>
                <button
                  type="button"
                  onClick={() => updateSettings({ rotate: !settings.rotate })}
                  aria-pressed={settings.rotate}
                  className={`mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${
                    settings.rotate
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-white text-secondary-700 ring-1 ring-secondary-200 hover:bg-secondary-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700'
                  }`}
                >
                  <RotateCw size={15} />
                  {t(settings.rotate ? 'barcode.labels.rotated' : 'barcode.labels.rotate')}
                </button>
              </div>
            </div>
          ) : null}

          <div>
            <p className="label">{t('barcode.labels.textSize')}</p>
            <div className="mt-1 grid grid-cols-3 gap-1 rounded-xl bg-secondary-100/70 p-1 dark:bg-slate-800">
              {TEXT_SIZE_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => updateSettings({ textSize: key })}
                  aria-pressed={settings.textSize === key}
                  className={`rounded-lg py-1.5 text-sm font-semibold transition ${
                    settings.textSize === key
                      ? 'bg-white text-ink shadow-sm dark:bg-slate-950 dark:text-slate-100'
                      : 'text-secondary-600 hover:text-ink dark:text-slate-300'
                  }`}
                >
                  {t(`barcode.labels.textSizes.${key}`)}
                </button>
              ))}
            </div>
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
                    onChange={(event) => updateSettings({ show: { ...settings.show, [key]: event.target.checked } })}
                  />
                  {t(`barcode.labels.show.${key}`)}
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-mist/70 p-4 dark:bg-slate-900/50">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.15em] text-secondary-500">{t('barcode.labels.preview')}</p>
            <LabelPreview product={previewProduct} settings={settings} money={money} t={t} />
          </div>

          <details className="rounded-2xl border border-secondary-200/80 px-3 py-2.5 text-xs leading-relaxed text-secondary-600 dark:border-slate-800 dark:text-slate-300">
            <summary className="cursor-pointer font-semibold text-ink dark:text-slate-100">{t('barcode.labels.help.title')}</summary>
            <ul className="mt-2 list-disc space-y-1.5 pl-4">
              <li>{t('barcode.labels.help.bluetooth')}</li>
              <li>{t('barcode.labels.help.sameSize')}</li>
              <li>{t('barcode.labels.help.desktop')}</li>
              <li>{t('barcode.labels.help.faint')}</li>
            </ul>
          </details>
        </div>
      </div>
    </Dialog>
  );
}
