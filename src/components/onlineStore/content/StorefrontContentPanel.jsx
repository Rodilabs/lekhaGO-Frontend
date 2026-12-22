import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { storeErrorText } from '@/lib/onlineStore/access.js';
import {
  CONTENT_LISTS,
  bannerStatus,
  bannerToBody,
  changedLists,
  contentIsUnavailable,
  contentToForm,
  emptyItem,
  fieldIdCandidates,
  fieldTarget,
  formToBody,
  listToForm,
  messageFor,
  withoutEmptyLines,
} from '@/lib/onlineStore/content.js';
import { setUnsavedMessage } from '@/lib/onlineStore/unsavedGuard.js';
import ContentList from './ContentList.jsx';
import StoreIcon from './StoreIcon.jsx';
import { AnnouncementEditor, BannerEditor, HighlightEditor, ServiceEditor } from './itemEditors.jsx';

const STATUS_TONES = {
  live: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  scheduled: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300',
  ended: 'bg-secondary-100 text-secondary-600 dark:bg-slate-800 dark:text-secondary-300',
  off: 'bg-secondary-100 text-secondary-500 dark:bg-slate-800 dark:text-secondary-400',
};

const toMessages = (warnings) => Object.fromEntries(
  (Array.isArray(warnings) ? warnings : [])
    .filter((warning) => warning?.field && warning?.message)
    .map((warning) => [warning.field, warning.message]),
);

const withoutPrefix = (messages, prefix) => Object.fromEntries(
  Object.entries(messages).filter(([field]) => !(field === prefix || field.startsWith(`${prefix}.`) || field.startsWith(`${prefix}[`))),
);

/** A banner compared without its place in the list. */
const bannerSignature = (banner) => JSON.stringify({ ...bannerToBody(banner, 0), sortOrder: 0 });

/**
 * Settings → Online store → Storefront content: announcements, highlights,
 * home banners and services. One Save button for the page; a list that
 * changed replaces the saved list on the server.
 */
export default function StorefrontContentPanel({
  canManage = false,
  contact = {},
  businessPhone = '',
  onOpenWebsite,
  onOpenContact,
  onUnavailable,
  onDirtyChange,
}) {
  const { t } = useI18n();
  const [meta, setMeta] = useState(null);
  const [form, setForm] = useState(null);
  const [savedForm, setSavedForm] = useState(null);
  const [warnings, setWarnings] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [openKeys, setOpenKeys] = useState(() => new Set());
  const [suggesting, setSuggesting] = useState(false);
  const [pendingSuggestions, setPendingSuggestions] = useState(null);
  const focusField = useRef('');

  const applyAnswer = useCallback((answer) => {
    const next = contentToForm(answer?.content || {});
    setForm(next);
    setSavedForm(next);
    setWarnings(toMessages(answer?.warnings));
    setMeta({
      timeZone: answer?.timeZone || 'Asia/Kathmandu',
      limits: answer?.limits || {},
      icons: Array.isArray(answer?.icons) ? answer.icons : [],
      recommendedSizes: answer?.recommendedSizes || {},
      saved: answer?.saved !== false,
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      applyAnswer(await api.getStorefrontContent());
    } catch (err) {
      if (contentIsUnavailable(err)) {
        onUnavailable?.();
        return;
      }
      setLoadError(storeErrorText(err, t) || t('storefrontContent.loadFailed'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyAnswer]);

  useEffect(() => {
    load();
  }, [load]);

  const changed = useMemo(() => changedLists(form, savedForm), [form, savedForm]);
  const dirty = changed.length > 0;
  const editable = canManage && meta?.saved !== false;

  // Warn before leaving with unsaved changes: closing the tab, links, other settings tabs.
  useEffect(() => {
    onDirtyChange?.(dirty);
    setUnsavedMessage(dirty ? t('storefrontContent.unsavedChanges') : '');
    if (!dirty) return undefined;
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event) => {
      const link = event.target?.closest?.('a[href]');
      if (!link || link.target === '_blank' || event.defaultPrevented) return;
      if (!window.confirm(t('storefrontContent.unsavedChanges'))) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        setUnsavedMessage('');
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, onDirtyChange, t]);

  useEffect(() => () => setUnsavedMessage(''), []);

  // After a save error opens a card, scroll to the box and focus it.
  useEffect(() => {
    const field = focusField.current;
    if (!field) return;
    focusField.current = '';
    const target = fieldTarget(field);
    const element = fieldIdCandidates(field).map((id) => document.getElementById(id)).find(Boolean)
      || (target ? document.querySelector(`[data-card="${target.list}-${target.index}"]`) : null)
      || (target ? document.getElementById(`sc-section-${target.list}`) : null);
    if (!element) return;
    element.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    element.focus?.({ preventScroll: true });
  });

  const toggle = (key) => setOpenKeys((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const touch = () => {
    setMessage('');
    setError('');
  };

  const setList = (list, items) => {
    touch();
    setForm((current) => ({ ...current, [list]: items }));
    // Positions moved, so messages tied to a position no longer fit.
    setFieldErrors((current) => withoutPrefix(current, list));
    setWarnings((current) => withoutPrefix(current, list));
  };

  const updateItem = (list, index, patch) => {
    touch();
    setForm((current) => ({
      ...current,
      [list]: current[list].map((item, position) => (position === index ? { ...item, ...patch } : item)),
    }));
    const prefix = `${list}[${index}]`;
    setFieldErrors((current) => withoutPrefix(current, prefix));
    for (const field of ['image', 'mobileImage']) {
      if (field in patch) setWarnings((current) => withoutPrefix(current, `${prefix}.${field}`));
    }
  };

  const addItem = (list) => {
    const max = Number(meta?.limits?.[list] || 0);
    if (max && form[list].length >= max) return;
    const item = emptyItem(list);
    setList(list, [...form[list], item]);
    setOpenKeys((current) => new Set(current).add(item.key));
    focusField.current = `${list}[${form[list].length}]`;
  };

  const save = async () => {
    if (!editable || !dirty || saving) return;
    const clean = withoutEmptyLines(form);
    const lists = changedLists(clean, savedForm);
    setForm(clean);
    setSaving(true);
    setError('');
    setMessage('');
    setFieldErrors({});
    try {
      if (!lists.length) {
        setMessage(t('storefrontContent.nothingToSave'));
        return;
      }
      applyAnswer(await api.saveStorefrontContent(formToBody(clean, lists)));
      setOpenKeys(new Set());
      setMessage(t('storefrontContent.saved'));
    } catch (err) {
      if (contentIsUnavailable(err)) {
        onUnavailable?.();
        return;
      }
      const field = err?.payload?.details?.field;
      const text = err?.payload?.message || storeErrorText(err, t);
      if (field) {
        setFieldErrors({ [field]: text });
        const target = fieldTarget(field);
        const item = target && target.index !== null ? clean[target.list]?.[target.index] : null;
        if (item) setOpenKeys((current) => new Set(current).add(item.key));
        focusField.current = field;
        setError(t('storefrontContent.fixErrors'));
      } else {
        setError(text);
      }
    } finally {
      setSaving(false);
    }
  };

  const fetchSuggestions = async () => {
    setSuggesting(true);
    touch();
    try {
      const answer = await api.getStorefrontContentSuggestions();
      const announcements = Array.isArray(answer?.announcements) ? answer.announcements : [];
      const highlights = Array.isArray(answer?.highlights) ? answer.highlights : [];
      if (!announcements.length && !highlights.length) {
        setMessage(t('storefrontContent.suggestions.none'));
        return;
      }
      if (form.announcements.length || form.highlights.length) {
        setPendingSuggestions({ announcements, highlights });
      } else {
        applySuggestions({ announcements, highlights });
      }
    } catch (err) {
      if (contentIsUnavailable(err)) {
        onUnavailable?.();
        return;
      }
      setError(storeErrorText(err, t));
    } finally {
      setSuggesting(false);
    }
  };

  // Fills the form only; nothing is saved until Save.
  const applySuggestions = ({ announcements, highlights }) => {
    const limit = (list, items) => {
      const max = Number(meta?.limits?.[list] || 0);
      return max ? items.slice(0, max) : items;
    };
    setForm((current) => ({
      ...current,
      ...(announcements.length ? { announcements: listToForm('announcements', limit('announcements', announcements)) } : {}),
      ...(highlights.length ? { highlights: listToForm('highlights', limit('highlights', highlights)) } : {}),
    }));
    setFieldErrors((current) => withoutPrefix(withoutPrefix(current, 'announcements'), 'highlights'));
    setPendingSuggestions(null);
    setMessage(t('storefrontContent.suggestions.filled'));
  };

  const savedBanners = useMemo(
    () => new Map((savedForm?.banners || []).filter((banner) => banner.id).map((banner) => [banner.id, bannerSignature(banner)])),
    [savedForm],
  );
  const statusOf = (banner) => {
    if (banner.id && banner.status && savedBanners.get(banner.id) === bannerSignature(banner)) return banner.status;
    return bannerStatus(banner, { timeZone: meta?.timeZone });
  };

  if (loading && !form) {
    return <p className="py-10 text-center text-sm text-secondary-500">{t('storefrontContent.loading')}</p>;
  }
  if (!form || !meta) {
    return (
      <div className="space-y-3">
        <Notice title={loadError || t('storefrontContent.loadFailed')} tone="error" />
        <button type="button" className="btn-secondary" onClick={load}>{t('storefrontContent.retry')}</button>
      </div>
    );
  }

  const disabled = !editable;
  const errFor = (list, index) => (field) => messageFor(fieldErrors, `${list}[${index}].${field}`);
  const warnFor = (list, index) => (field) => messageFor(warnings, `${list}[${index}].${field}`);
  const hasErrorAt = (list) => (index) => Object.keys(fieldErrors).some((field) => field.startsWith(`${list}[${index}]`));
  const listError = (list) => fieldErrors[list] || '';
  const callContact = { whatsapp: contact?.whatsapp, phone: contact?.phone || businessPhone };

  const editors = {
    announcements: (item, index) => (
      <AnnouncementEditor item={item} index={index} update={(patch) => updateItem('announcements', index, patch)} disabled={disabled} err={errFor('announcements', index)} />
    ),
    highlights: (item, index) => (
      <HighlightEditor item={item} index={index} update={(patch) => updateItem('highlights', index, patch)} disabled={disabled} err={errFor('highlights', index)} icons={meta.icons} />
    ),
    banners: (item, index) => (
      <BannerEditor
        item={item}
        index={index}
        update={(patch) => updateItem('banners', index, patch)}
        disabled={disabled}
        err={errFor('banners', index)}
        warn={warnFor('banners', index)}
        recommendedSizes={meta.recommendedSizes}
        timeZone={meta.timeZone}
      />
    ),
    services: (item, index) => (
      <ServiceEditor
        item={item}
        index={index}
        update={(patch) => updateItem('services', index, patch)}
        disabled={disabled}
        err={errFor('services', index)}
        warn={warnFor('services', index)}
        maxLines={Number(meta.limits?.serviceItems || 0)}
        contact={callContact}
        onOpenContact={onOpenContact}
      />
    ),
  };

  const summaries = {
    announcements: (item) => item.text,
    highlights: (item) => (item.title || item.icon ? (
      <span className="flex min-w-0 items-center gap-2">
        {item.icon ? <StoreIcon name={item.icon} size={16} className="shrink-0 text-primary" /> : null}
        <span className="truncate">{item.title}</span>
      </span>
    ) : ''),
    banners: (item) => (item.title || item.image?.url ? (
      <span className="flex min-w-0 items-center gap-2">
        {item.image?.url ? <img src={item.image.url} alt="" className="h-7 w-12 shrink-0 rounded object-cover" /> : null}
        <span className="truncate">{item.title}</span>
      </span>
    ) : ''),
    services: (item) => item.title,
  };

  const badges = {
    banners: (item) => {
      const status = statusOf(item);
      return (
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONES[status] || STATUS_TONES.off}`}>
          {t(`storefrontContent.status.${status}`)}
        </span>
      );
    },
  };

  return (
    <div className="space-y-4" id="storefront-content">
      <div className="flex flex-col gap-3 rounded-2xl border border-secondary-200/70 bg-surface/85 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-secondary-600 dark:text-secondary-300">{t('storefrontContent.intro')}</p>
        {editable ? (
          <button
            id="sc-use-suggestions"
            type="button"
            className="btn-secondary inline-flex shrink-0 items-center gap-1.5"
            onClick={fetchSuggestions}
            disabled={suggesting}
          >
            <Sparkles size={16} />
            {suggesting ? t('storefrontContent.suggestions.loading') : t('storefrontContent.suggestions.button')}
          </button>
        ) : null}
      </div>

      {meta.saved === false ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-100">
          <span className="flex-1">{t('storefrontContent.notSaved')}</span>
          {onOpenWebsite ? (
            <button type="button" className="btn-secondary" onClick={onOpenWebsite}>{t('storefrontContent.openWebsiteSettings')}</button>
          ) : null}
        </div>
      ) : null}
      {meta.saved !== false && !canManage ? <Notice title={t('storefrontContent.readOnly')} tone="info" /> : null}

      {CONTENT_LISTS.map((list) => (
        <div key={list} id={`sc-section-${list}`} tabIndex={-1} className="focus:outline-none">
          <ContentList
            list={list}
            items={form[list]}
            max={Number(meta.limits?.[list] || 0)}
            canManage={editable}
            openKeys={openKeys}
            onToggle={toggle}
            onChange={(items) => setList(list, items)}
            onAdd={() => addItem(list)}
            summary={summaries[list]}
            badge={badges[list]}
            hasError={hasErrorAt(list)}
          >
            {editors[list]}
          </ContentList>
          {listError(list) ? <p className="mt-1 px-1 text-xs font-medium text-rose-600" role="alert">{listError(list)}</p> : null}
        </div>
      ))}

      {editable ? (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-secondary-200/70 bg-white/95 px-4 py-3 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="min-w-0 flex-1 text-sm" aria-live="polite">
            {error ? <p className="text-rose-600">{error}</p> : null}
            {!error && message ? <p className="text-emerald-600">{message}</p> : null}
          </div>
          <button id="sc-save" type="button" className="btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? t('storefrontContent.saving') : t('storefrontContent.save')}
          </button>
        </div>
      ) : null}

      <ConfirmDialog
        isOpen={Boolean(pendingSuggestions)}
        onClose={() => setPendingSuggestions(null)}
        onConfirm={() => applySuggestions(pendingSuggestions)}
        title={t('storefrontContent.suggestions.button')}
        description={t('storefrontContent.suggestions.confirm')}
        confirmLabel={t('storefrontContent.suggestions.button')}
        variant="primary"
      />
    </div>
  );
}
