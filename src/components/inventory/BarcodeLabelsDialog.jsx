import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  Cable,
  CheckCircle2,
  FileDown,
  ImageDown,
  Loader2,
  Printer,
  RotateCw,
  Search,
  Share2,
  Tag,
  Unplug,
  Usb,
} from 'lucide-react';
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
import {
  LABEL_GAPS_MM,
  LANGUAGE_TRY_ORDER,
  PRINTER_LANGUAGES,
  PRINT_DARKNESS,
  buildPrinterJobPieces,
  headDotsForPrinter,
  languageForPrinter,
  normalizePrinterOptions,
} from '@/lib/print/labelPrinterCommands';
import {
  connectLabelPrinter,
  forgetLabelPrinter,
  printerSupport,
  reconnectLabelPrinter,
  sendToLabelPrinter,
} from '@/lib/print/labelPrinterConnection';
import { FEED_TESTS } from '@/lib/print/portablePrinterCommands';
import { probePrinter } from '@/lib/print/printerProbe';

// Rows drawn at once; search narrows the rest. Selection still covers all.
const VISIBLE_ROWS = 150;
const SETTINGS_KEY = 'mms_barcode_label_settings';
const PRINTER_OPTIONS_KEY = 'mms_label_printer_options';

// The printer stays connected while the app is open, so the next print is one tap.
let sharedPrinter = null;
// What asking the connected printer found, kept with it while the app is open.
let sharedDetection = null;

function readPrinterOptions() {
  try {
    return normalizePrinterOptions(JSON.parse(window.localStorage.getItem(PRINTER_OPTIONS_KEY) || '{}'));
  } catch {
    return normalizePrinterOptions();
  }
}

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
// What a printer is and what it said back, so a printer that prints nothing
// can be identified. Copy sends it all as text, with what auto-detect found.
function PrinterDetails({ printer, failedDetails, detection, t, open = false }) {
  const [, setTick] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => (printer?.onReply ? printer.onReply(() => setTick((value) => value + 1)) : undefined), [printer]);
  const details = printer?.details ? printer.details() : failedDetails;
  if (!details) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ ...details, detection: detection || null }, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the text is on screen to copy by hand.
    }
  };
  const facts = [
    ['name', details.name],
    ['model', details.model || detection?.model],
    ['maker', details.maker],
    ['firmware', details.firmware || details.software],
  ].filter(([, value]) => value);
  return (
    <details className="text-xs" open={open}>
      <summary className="cursor-pointer font-semibold text-secondary-600 dark:text-slate-300">
        {t('barcode.labels.printer.details.title')}
      </summary>
      <div className="mt-2 space-y-2 rounded-xl bg-mist/70 p-2.5 dark:bg-slate-900/50">
        <p className="text-secondary-500">{t('barcode.labels.printer.details.hint')}</p>
        {facts.length ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {facts.map(([key, value]) => (
              <Fragment key={key}>
                <dt className="text-secondary-500">{t(`barcode.labels.printer.details.${key}`)}</dt>
                <dd className="break-all font-semibold">{value}</dd>
              </Fragment>
            ))}
          </dl>
        ) : null}
        {printer?.useWriteChannel && details.writeChannels?.length > 1 ? (
          <label className="block text-secondary-600 dark:text-slate-300">
            {t('barcode.labels.printer.details.channel')}
            <select
              className="input mt-1 h-9"
              value={details.writeChannel}
              onChange={(event) => {
                printer.useWriteChannel(event.target.value);
                setTick((value) => value + 1);
              }}
            >
              {details.writeChannels.map((item) => (
                <option key={item.uuid} value={item.uuid}>{`${item.label} (${item.flags.join(', ')})`}</option>
              ))}
            </select>
          </label>
        ) : null}
        {details.services ? (
          <div>
            <p className="font-semibold text-secondary-600 dark:text-slate-300">{t('barcode.labels.printer.details.services')}</p>
            {details.services.length ? (
              <ul className="mt-1 space-y-1 font-mono text-[11px]">
                {details.services.map((service) => (
                  <li key={service.uuid} className="break-all">
                    {service.uuid}
                    <ul className="pl-3 text-secondary-500">
                      {service.characteristics.map((item) => (
                        <li key={item.uuid}>{`${item.uuid} · ${item.flags.join(', ')}`}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-secondary-500">{t('barcode.labels.printer.details.noServices')}</p>
            )}
          </div>
        ) : null}
        <div>
          <p className="font-semibold text-secondary-600 dark:text-slate-300">{t('barcode.labels.printer.details.replies')}</p>
          {details.replies?.length ? (
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto font-mono text-[11px]">
              {details.replies.slice(-12).map((reply, index) => (
                <li key={`${reply.at}-${index}`} className="break-all">{`${reply.channel}: ${reply.hex}`}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-secondary-500">{t('barcode.labels.printer.details.noReplies')}</p>
          )}
        </div>
        <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={copy}>
          {copied ? t('barcode.labels.printer.details.copied') : t('barcode.labels.printer.details.copy')}
        </button>
      </div>
    </details>
  );
}

// Tiny jobs that only move the paper, one per printer family. The one that
// moves it shows which language the printer speaks, without using labels.
function FeedTest({ printer, language, onPickLanguage, t }) {
  const [feed, setFeed] = useState(null);
  const sendFeedTest = async (test) => {
    setFeed({ id: test.id, sending: true });
    try {
      await sendToLabelPrinter(printer, test.pieces);
      setFeed({ id: test.id, sending: false });
    } catch {
      setFeed({ id: test.id, sending: false, failed: true });
    }
  };
  const feedTest = FEED_TESTS.find((test) => test.id === feed?.id);
  return (
    <div className="text-xs">
      <p className="font-semibold text-ink dark:text-slate-100">{t('barcode.labels.printer.feedTest.title')}</p>
      <p className="mt-0.5 text-secondary-500">{t('barcode.labels.printer.feedTest.hint')}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {FEED_TESTS.map((test) => (
          <button
            key={test.id}
            type="button"
            className="btn-secondary h-8 gap-1 px-2.5 text-xs"
            disabled={Boolean(feed?.sending)}
            onClick={() => sendFeedTest(test)}
          >
            {feed?.sending && feed.id === test.id ? <Loader2 size={13} className="animate-spin" /> : null}
            {t(`barcode.labels.printer.feedTest.tests.${test.id}`)}
          </button>
        ))}
      </div>
      {feedTest && !feed.sending ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="text-secondary-600 dark:text-slate-300">
            {feed.failed ? t('barcode.labels.printer.feedTest.failed') : t('barcode.labels.printer.feedTest.moved')}
          </span>
          {!feed.failed && language !== feedTest.language ? (
            <button type="button" className="btn-primary h-8 px-3 text-xs" onClick={() => onPickLanguage(feedTest.language)}>
              {t('barcode.labels.printer.feedTest.use', { language: t(`barcode.labels.printer.languages.${feedTest.language}`) })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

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
  const [printer, setPrinter] = useState(() => sharedPrinter);
  const [printerOptions, setPrinterOptions] = useState(readPrinterOptions);
  const [printerBusy, setPrinterBusy] = useState('');
  const [sentMessage, setSentMessage] = useState('');
  const [sendProgress, setSendProgress] = useState(null);
  const [detection, setDetectionState] = useState(() => sharedDetection);
  const setDetection = (value) => {
    sharedDetection = value;
    setDetectionState(value);
  };
  const support = useMemo(() => printerSupport(), []);
  const canConnect = support.usb || support.bluetooth || support.serial;
  // One main way to connect (Bluetooth, which pocket printers use), the rest as small links.
  const connectTypes = ['bluetooth', 'usb', 'serial'].filter((type) => support[type]);
  const mainConnect = connectTypes[0];
  const otherConnects = connectTypes.slice(1);
  const updateSettings = (patch) => setSettings((previous) => normalizeLabelSettings({ ...previous, ...patch }));
  const updatePrinterOptions = (patch) => setPrinterOptions((previous) => normalizePrinterOptions({ ...previous, ...patch }));
  const setActivePrinter = (connection) => {
    sharedPrinter = connection;
    setPrinter(connection);
    if (!connection) setDetection(null);
    // Some printers only understand one language (DeTong's LD0801 speaks its own LPAPI).
    const language = languageForPrinter(connection?.info);
    if (language) updatePrinterOptions({ language });
  };
  const printerErrorText = (error) => {
    const key = `barcode.labels.printer.errors.${error?.code || 'connectFailed'}`;
    const text = t(key);
    return text === key ? t('barcode.labels.printer.errors.connectFailed') : text;
  };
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

  useEffect(() => {
    try {
      window.localStorage.setItem(PRINTER_OPTIONS_KEY, JSON.stringify(printerOptions));
    } catch {
      // Remembering the choice is optional.
    }
  }, [printerOptions]);

  // The printer used last time comes back on its own when the browser allows it.
  useEffect(() => {
    if (!isOpen || sharedPrinter || !canConnect) return undefined;
    let active = true;
    reconnectLabelPrinter().then((connection) => {
      if (active && connection) setActivePrinter(connection);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Unplugging the USB printer drops the connection.
  useEffect(() => {
    if (!support.usb) return undefined;
    const onDisconnect = () => {
      if (sharedPrinter?.type === 'usb') setActivePrinter(null);
    };
    navigator.usb.addEventListener('disconnect', onDisconnect);
    return () => navigator.usb.removeEventListener('disconnect', onDisconnect);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [support.usb]);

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

  const [failedDetails, setFailedDetails] = useState(null);
  // `preferredLanguage` is used when the printer does not answer the check
  // (the Deli S441 button: those printers only connect this way).
  const handleConnect = async (type, preferredLanguage = '') => {
    setActionError('');
    setFailedDetails(null);
    setFinder(null);
    setSentMessage('');
    setPrinterBusy(type);
    try {
      await sharedPrinter?.close?.();
      setDetection(null);
      const connection = await connectLabelPrinter(type);
      if (connection) {
        setActivePrinter(connection);
        // Every printer that can answer is asked what it is. One the app
        // does not know by name or maker gets its language from the answer.
        if (connection.onReply) {
          const knownLanguage = languageForPrinter(connection.info);
          setDetection({ state: 'checking' });
          const found = await probePrinter(connection);
          if (sharedPrinter !== connection) return;
          if (found.answered) {
            if (!knownLanguage) updatePrinterOptions({ language: found.language });
            setDetection({ state: 'found', ...found });
          } else {
            if (!knownLanguage && preferredLanguage) updatePrinterOptions({ language: preferredLanguage });
            setDetection({ state: 'silent', ...found });
          }
        }
      }
    } catch (error) {
      setActionError(printerErrorText(error));
      if (error?.details) setFailedDetails(error.details);
    } finally {
      setPrinterBusy('');
    }
  };

  // Asks a DeTong printer what it is and whether it's ready, and shows the answer.
  const [printerReport, setPrinterReport] = useState(null);
  const handleCheckPrinter = async () => {
    setActionError('');
    setPrinterReport(null);
    setPrinterBusy('check');
    try {
      setPrinterReport(await sharedPrinter.check());
    } catch (error) {
      setActionError(printerErrorText(error));
    } finally {
      setPrinterBusy('');
    }
  };

  // Finds the language of a printer the app does not recognise: prints one
  // small test label per language and asks whether it came out.
  const [finder, setFinder] = useState(null);
  const sendTestLabel = async (index) => {
    const language = LANGUAGE_TRY_ORDER[index];
    setActionError('');
    setSentMessage('');
    setFinder({ index, sending: true });
    setPrinterBusy('test');
    try {
      const entry = {
        name: t('barcode.labels.printer.finder.labelName', { step: index + 1 }),
        code: `TEST${index + 1}`,
        price: t(`barcode.labels.printer.languages.${language}`).split(' (')[0],
        count: 1,
      };
      const pieces = buildPrinterJobPieces(renderLabels([entry], settings), { ...printerOptions, language }, {
        headDots: headDotsForPrinter(sharedPrinter?.info),
      });
      await sendToLabelPrinter(sharedPrinter, pieces, { prepare: language === 'lpapi' });
      setFinder({ index, sending: false });
    } catch (error) {
      setFinder(null);
      setActionError(printerErrorText(error));
    } finally {
      setPrinterBusy('');
    }
  };
  const handleFinderNext = () => {
    const next = (finder?.index ?? -1) + 1;
    if (next >= LANGUAGE_TRY_ORDER.length) setFinder({ none: true });
    else sendTestLabel(next);
  };
  const handleFinderFound = () => {
    const language = LANGUAGE_TRY_ORDER[finder.index];
    updatePrinterOptions({ language });
    setFinder(null);
    setSentMessage(t('barcode.labels.printer.finder.found', { language: t(`barcode.labels.printer.languages.${language}`) }));
  };

  const handleDisconnect = async () => {
    setFinder(null);
    setSentMessage('');
    setDetection(null);
    const connection = sharedPrinter;
    setActivePrinter(null);
    await forgetLabelPrinter(connection);
  };

  // Straight to the connected printer: no print window and no driver.
  const handleDirectPrint = async () => {
    setActionError('');
    setSentMessage('');
    setPrinterBusy('print');
    // Let the spinner show before the drawing work starts.
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    try {
      const pieces = buildPrinterJobPieces(renderSelected(), printerOptions, {
        headDots: headDotsForPrinter(sharedPrinter?.info),
      });
      await sendToLabelPrinter(sharedPrinter, pieces, {
        // DeTong printers get the same short exchange their own app sends first.
        prepare: printerOptions.language === 'lpapi',
        onProgress: (sent, total) => setSendProgress(total > 2 ? Math.round((sent / total) * 100) : null),
      });
      setSentMessage(t('barcode.labels.printer.sent', { count: totalLabels, name: sharedPrinter?.name || '' }));
    } catch (error) {
      setActionError(printerErrorText(error));
      // A printer that stopped answering is reconnected on the next try.
      if (error?.code === 'disconnected' || error?.code === 'sendFailed') {
        const connection = sharedPrinter;
        setActivePrinter(null);
        connection?.close?.();
      }
    } finally {
      setPrinterBusy('');
      setSendProgress(null);
    }
  };

  const handlePrint = () => {
    // A4 sheets belong on an office printer, so they always use the print window.
    if (sharedPrinter && isRoll) {
      handleDirectPrint();
      return;
    }
    handleWindowPrint();
  };

  const handleWindowPrint = () => {
    setActionError('');
    setSentMessage('');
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
          disabled={!totalLabels || tooMany || Boolean(busy) || Boolean(printerBusy) || detection?.state === 'checking'}
          title={printer && isRoll ? t('barcode.labels.printer.printTo', { name: printer.name }) : undefined}
        >
          {printerBusy === 'print' ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
          {sendProgress !== null
            ? t('barcode.labels.printer.progress', { percent: sendProgress })
            : t('barcode.labels.print', { count: totalLabels })}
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
          {sentMessage ? (
            <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              {sentMessage}
            </p>
          ) : null}
        </div>

        {/* Printer, then the label: size, preview and, folded away, the finer options */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-secondary-200/80 p-3 dark:border-slate-800">
            <p className="label">{t('barcode.labels.printer.title')}</p>
            {printer ? (
              <>
                <div className="mt-2 flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink dark:text-slate-100">{printer.name}</p>
                    <p className="text-xs text-secondary-500">
                      {detection?.state === 'checking'
                        ? t('barcode.labels.printer.detect.checking')
                        : t('barcode.labels.printer.detect.using', {
                          language: t(`barcode.labels.printer.languages.${printerOptions.language}`).split(' (')[0],
                        })}
                    </p>
                  </div>
                  {detection?.state === 'checking' ? <Loader2 size={15} className="shrink-0 animate-spin text-secondary-400" /> : null}
                  <button type="button" className="btn-ghost h-8 gap-1.5 px-2 text-xs" onClick={handleDisconnect}>
                    <Unplug size={14} />
                    {t('barcode.labels.printer.disconnect')}
                  </button>
                </div>
                {detection?.state === 'found' ? (
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                    {detection.model
                      ? t('barcode.labels.printer.detect.foundModel', { model: detection.model })
                      : t('barcode.labels.printer.detect.found')}
                  </p>
                ) : null}
                {detection?.state === 'silent' ? (
                  <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    {t(printer.type === 'serial' ? 'barcode.labels.printer.detect.silentSerial' : 'barcode.labels.printer.detect.silent')}
                  </p>
                ) : null}
                {!isRoll ? <p className="mt-2 text-xs text-secondary-500">{t('barcode.labels.printer.sheetHint')}</p> : null}

                {/* Everything for a printer that is not printing, out of the way until needed */}
                <details className="mt-2" open={detection?.state === 'silent'}>
                  <summary className="cursor-pointer text-xs font-semibold text-primary">{t('barcode.labels.printer.trouble')}</summary>
                  <div className="mt-2 space-y-3 rounded-xl bg-mist/70 p-2.5 dark:bg-slate-900/50">
                    <ol className="list-decimal space-y-1 pl-4 text-xs text-secondary-600 dark:text-slate-300">
                      <li>{t('barcode.labels.printer.troubleSteps.app')}</li>
                      <li>{t('barcode.labels.printer.troubleSteps.feed')}</li>
                      <li>{t('barcode.labels.printer.troubleSteps.copy')}</li>
                    </ol>
                    <FeedTest
                      printer={printer}
                      t={t}
                      language={printerOptions.language}
                      onPickLanguage={(language) => {
                        updatePrinterOptions({ language });
                        setSentMessage(t('barcode.labels.printer.finder.found', { language: t(`barcode.labels.printer.languages.${language}`) }));
                      }}
                    />
                    {isRoll ? (
                      <div className="text-xs">
                        {!finder ? (
                          <>
                            <button
                              type="button"
                              className="btn-secondary h-8 px-3 text-xs"
                              onClick={() => sendTestLabel(0)}
                              disabled={Boolean(printerBusy)}
                            >
                              {t('barcode.labels.printer.finder.start')}
                            </button>
                            <p className="mt-1 text-secondary-500">{t('barcode.labels.printer.finder.hint')}</p>
                          </>
                        ) : finder.none ? (
                          <div>
                            <p className="text-secondary-700 dark:text-slate-200">{t('barcode.labels.printer.finder.none')}</p>
                            <button type="button" className="btn-ghost mt-1 h-8 px-2 text-xs" onClick={() => setFinder(null)}>
                              {t('barcode.labels.printer.finder.stop')}
                            </button>
                          </div>
                        ) : finder.sending ? (
                          <p className="flex items-center gap-1.5 text-secondary-700 dark:text-slate-200">
                            <Loader2 size={14} className="animate-spin" />
                            {t('barcode.labels.printer.finder.sending', {
                              language: t(`barcode.labels.printer.languages.${LANGUAGE_TRY_ORDER[finder.index]}`),
                              step: finder.index + 1,
                              total: LANGUAGE_TRY_ORDER.length,
                            })}
                          </p>
                        ) : (
                          <>
                            <p className="font-semibold text-ink dark:text-slate-100">
                              {t('barcode.labels.printer.finder.asking', {
                                language: t(`barcode.labels.printer.languages.${LANGUAGE_TRY_ORDER[finder.index]}`),
                                step: finder.index + 1,
                                total: LANGUAGE_TRY_ORDER.length,
                              })}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button type="button" className="btn-primary h-8 gap-1.5 px-3 text-xs" onClick={handleFinderFound}>
                                <CheckCircle2 size={14} />
                                {t('barcode.labels.printer.finder.yes')}
                              </button>
                              <button type="button" className="btn-secondary h-8 px-3 text-xs" onClick={handleFinderNext}>
                                {t('barcode.labels.printer.finder.no')}
                              </button>
                              <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setFinder(null)}>
                                {t('barcode.labels.printer.finder.stop')}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ) : null}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="col-span-2 text-xs text-secondary-600 dark:text-slate-300">
                        {t('barcode.labels.printer.language')}
                        <select
                          className="input mt-1 h-9"
                          value={printerOptions.language}
                          onChange={(event) => updatePrinterOptions({ language: event.target.value })}
                        >
                          {PRINTER_LANGUAGES.map((key) => (
                            <option key={key} value={key}>{t(`barcode.labels.printer.languages.${key}`)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-secondary-600 dark:text-slate-300">
                        {t('barcode.labels.printer.gap')}
                        <select
                          className="input mt-1 h-9"
                          value={printerOptions.gapMm}
                          onChange={(event) => updatePrinterOptions({ gapMm: Number(event.target.value) })}
                        >
                          {LABEL_GAPS_MM.map((gap) => (
                            <option key={gap} value={gap}>{t(`barcode.labels.printer.gaps.${gap}`)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-secondary-600 dark:text-slate-300">
                        {t('barcode.labels.printer.darkness')}
                        <select
                          className="input mt-1 h-9"
                          value={printerOptions.darkness}
                          onChange={(event) => updatePrinterOptions({ darkness: event.target.value })}
                        >
                          {Object.keys(PRINT_DARKNESS).map((key) => (
                            <option key={key} value={key}>{t(`barcode.labels.printer.darknessLevels.${key}`)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="col-span-2 flex items-center gap-2 text-xs text-secondary-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          className="rounded border-secondary-300 text-primary focus:ring-primary"
                          checked={printerOptions.flip}
                          onChange={(event) => updatePrinterOptions({ flip: event.target.checked })}
                        />
                        {t('barcode.labels.printer.flip')}
                      </label>
                    </div>
                    {printer.check ? (
                      <div>
                        <button
                          type="button"
                          className="btn-ghost h-8 px-2 text-xs"
                          onClick={handleCheckPrinter}
                          disabled={Boolean(printerBusy)}
                        >
                          {printerBusy === 'check' ? t('barcode.labels.printer.checking') : t('barcode.labels.printer.check')}
                        </button>
                        {printerReport ? (
                          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-white/70 p-2.5 text-xs dark:bg-slate-950/40">
                            <dt className="text-secondary-500">{t('barcode.labels.printer.report.status')}</dt>
                            <dd className={`font-semibold ${printerReport.status?.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}>
                              {printerReport.status?.answered
                                ? printerReport.status.ok
                                  ? t('barcode.labels.printer.report.ready', { code: printerReport.status.code })
                                  : printerErrorText({ code: printerReport.status.problem })
                                : t('barcode.labels.printer.report.noAnswer')}
                            </dd>
                            <dt className="text-secondary-500">{t('barcode.labels.printer.report.head')}</dt>
                            <dd className="font-semibold">{printerReport.headDots ? `${printerReport.headDots} dots` : '—'}</dd>
                            <dt className="text-secondary-500">{t('barcode.labels.printer.report.dpi')}</dt>
                            <dd className="font-semibold">{printerReport.dpi || '—'}</dd>
                            <dt className="text-secondary-500">{t('barcode.labels.printer.report.version')}</dt>
                            <dd className="font-semibold">{printerReport.version || '—'}</dd>
                            <dt className="text-secondary-500">USB</dt>
                            <dd className="font-mono">{[printer.info?.vendorId, printer.info?.productId].map((n) => Number(n || 0).toString(16).padStart(4, '0')).join(':')}</dd>
                          </dl>
                        ) : null}
                      </div>
                    ) : null}
                    <PrinterDetails printer={printer} detection={detection} t={t} />
                    <button type="button" className="btn-ghost h-8 gap-1.5 px-2 text-xs" onClick={handleWindowPrint} disabled={!totalLabels || tooMany}>
                      <Printer size={14} />
                      {t('barcode.labels.printer.useWindow')}
                    </button>
                  </div>
                </details>
              </>
            ) : canConnect ? (
              <>
                <button
                  type="button"
                  className="btn-primary mt-2 h-10 w-full gap-2 text-sm"
                  onClick={() => handleConnect(mainConnect)}
                  disabled={Boolean(printerBusy)}
                >
                  {printerBusy === mainConnect ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : mainConnect === 'bluetooth' ? (
                    <Bluetooth size={16} />
                  ) : mainConnect === 'usb' ? (
                    <Usb size={16} />
                  ) : (
                    <Cable size={16} />
                  )}
                  {t(`barcode.labels.printer.connectMain.${mainConnect}`)}
                </button>
                <p className="mt-1.5 text-xs text-secondary-500">{t('barcode.labels.printer.connectHint')}</p>
                {otherConnects.length ? (
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1 text-xs text-secondary-500">
                    {t('barcode.labels.printer.otherWays')}
                    {otherConnects.map((type, index) => (
                      <Fragment key={type}>
                        {index ? <span aria-hidden="true">·</span> : null}
                        <button
                          type="button"
                          className="font-semibold text-primary hover:underline disabled:opacity-50"
                          onClick={() => handleConnect(type)}
                          disabled={Boolean(printerBusy)}
                        >
                          {printerBusy === type ? <Loader2 size={12} className="mr-1 inline animate-spin" /> : null}
                          {t(`barcode.labels.printer.${type}`)}
                        </button>
                      </Fragment>
                    ))}
                  </p>
                ) : null}
                {support.serial ? (
                  <div className="mt-2 rounded-xl border border-secondary-200/80 p-2 dark:border-slate-800">
                    <button
                      type="button"
                      className="btn-secondary h-9 w-full gap-1.5 text-xs"
                      onClick={() => handleConnect('serial', 'jiazi')}
                      disabled={Boolean(printerBusy)}
                    >
                      {printerBusy === 'serial' ? <Loader2 size={14} className="animate-spin" /> : <Cable size={14} />}
                      {t('barcode.labels.printer.s441.connect')}
                    </button>
                    <p className="mt-1 text-xs text-secondary-500">{t('barcode.labels.printer.s441.hint')}</p>
                  </div>
                ) : null}
                {failedDetails ? (
                  <div className="mt-2">
                    <PrinterDetails failedDetails={failedDetails} t={t} open />
                  </div>
                ) : null}
              </>
            ) : (
              <p className="mt-1.5 text-xs text-secondary-500">{t('barcode.labels.printer.unsupported')}</p>
            )}
          </div>

          <div className="rounded-2xl border border-secondary-200/80 p-3 dark:border-slate-800">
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

            <div className="mt-3 rounded-xl bg-mist/70 p-3 dark:bg-slate-900/50">
              <LabelPreview product={previewProduct} settings={settings} money={money} t={t} />
            </div>

            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-secondary-600 dark:text-slate-300">
                {t('barcode.labels.moreOptions')}
              </summary>
              <div className="mt-3 space-y-3">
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
                {isRoll ? <p className="text-xs text-secondary-500">{t('barcode.labels.sizeHint')}</p> : null}
              </div>
            </details>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
