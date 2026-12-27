import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Notice from '@/components/ui/Notice';
import StoreWebsitePanel from '@/components/onlineStore/StoreWebsitePanel.jsx';
import StorePaymentsPanel from '@/components/onlineStore/StorePaymentsPanel.jsx';
import StoreBrandsPanel from '@/components/onlineStore/StoreBrandsPanel.jsx';
import StoreCategoriesPanel from '@/components/onlineStore/StoreCategoriesPanel.jsx';
import StorefrontContentPanel from '@/components/onlineStore/content/StorefrontContentPanel.jsx';
import StoragePanel from '@/components/onlineStore/storage/StoragePanel.jsx';
import { STORAGE_SECTION } from '@/lib/onlineStore/storage.js';
import { confirmLeave } from '@/lib/onlineStore/unsavedGuard.js';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import {
  slugFromName,
  storeErrorText,
  storefrontFormError,
  storefrontFormToBody,
  storefrontToForm,
} from '@/lib/onlineStore/access.js';

const SECTIONS = ['website', 'content', 'payments', 'brands', 'categories', STORAGE_SECTION];
const FORM_SECTIONS = ['website', 'payments'];

/**
 * Settings → Online store. Website and Payments are one storefront record,
 * so they share a Save button; brands and the category menu save per row.
 */
export default function OnlineStoreSettings({
  canManage = false,
  canViewCatalog = false,
  canManageCatalog = false,
  isOwner = false,
  businessName = '',
  contentEnabled = false,
  businessPhone = '',
}) {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  // "Check storage" links open straight at Storage (owners only).
  const [section, setSection] = useState(() => (
    isOwner && searchParams.get('section') === STORAGE_SECTION ? STORAGE_SECTION : 'website'
  ));
  const requestedSection = searchParams.get('section');
  useEffect(() => {
    if (isOwner && requestedSection === STORAGE_SECTION) setSection(STORAGE_SECTION);
  }, [isOwner, requestedSection]);
  const [form, setForm] = useState(null);
  const [savedForm, setSavedForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // Storefront content hides itself when the server says the add-on is off.
  const [contentHidden, setContentHidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.getStorefront();
      const next = storefrontToForm(result?.storefront || null);
      if (!next.exists && !next.slug) next.slug = slugFromName(businessName);
      setForm(next);
      setSavedForm(next);
      setError('');
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setLoading(false);
    }
  }, [businessName]);

  useEffect(() => {
    load();
  }, [load]);

  const touch = () => setMessage('');
  const setField = (field, value) => {
    touch();
    setForm((current) => ({ ...current, [field]: value }));
  };
  const setSectionField = (group, field, value) => {
    touch();
    setForm((current) => ({ ...current, [group]: { ...current[group], [field]: value } }));
  };

  const save = async () => {
    const problem = storefrontFormError(form);
    if (problem) {
      setError(t(`onlineOrders.store.errors.${problem}`));
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await api.saveStorefront(storefrontFormToBody(form));
      const next = storefrontToForm(result?.storefront || null);
      setForm(next);
      setSavedForm(next);
      setMessage(t('onlineOrders.store.saved'));
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setSaving(false);
    }
  };

  const showContent = contentEnabled && !contentHidden;
  const sections = SECTIONS.filter((key) => (
    key === 'content' ? showContent
      : key === STORAGE_SECTION ? isOwner
        : FORM_SECTIONS.includes(key) || canViewCatalog
  ));

  const openSection = (key) => {
    if (key === section) return;
    if (section === 'content' && !confirmLeave()) return;
    setSection(key);
  };

  // "Add a WhatsApp number in Contact settings first": open Website at Contact.
  const openContact = () => {
    openSection('website');
    window.setTimeout(() => {
      const field = document.getElementById('store-contact-whatsapp');
      field?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      field?.focus?.({ preventScroll: true });
    }, 80);
  };
  const dirty = Boolean(form && savedForm) && JSON.stringify(form) !== JSON.stringify(savedForm);
  const showForm = FORM_SECTIONS.includes(section);

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
        {sections.map((key) => (
          <button
            key={key}
            id={`store-section-${key}`}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => openSection(key)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
              section === key
                ? 'border-primary bg-primary text-white'
                : 'border-secondary-200 text-secondary-600 hover:border-primary/60 dark:border-slate-700 dark:text-secondary-300'
            }`}
          >
            {key === 'content' ? t('storefrontContent.tab')
              : key === STORAGE_SECTION ? t('storeStorage.tab')
                : t(`onlineOrders.store.tabs.${key}`)}
          </button>
        ))}
      </div>

      {showForm && !canManage ? <Notice title={t('onlineOrders.store.readOnly')} tone="info" /> : null}

      {showForm ? (
        loading || !form ? (
          error ? <Notice title={error} tone="error" /> : <p className="py-10 text-center text-sm text-secondary-500">{t('common.loading')}</p>
        ) : (
          <>
            {section === 'website' ? (
              <StoreWebsitePanel form={form} saved={savedForm} setField={setField} setSectionField={setSectionField} disabled={!canManage} onError={setError} />
            ) : (
              <StorePaymentsPanel
                form={form}
                setField={setField}
                setSectionField={setSectionField}
                disabled={!canManage}
                isOwner={isOwner}
                onError={setError}
                onQrUploaded={(imageUrl) => {
                  setForm((current) => ({ ...current, qr: { ...current.qr, imageUrl } }));
                  setSavedForm((current) => ({ ...current, qr: { ...current.qr, imageUrl } }));
                }}
              />
            )}

            {canManage ? (
              <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-secondary-200/70 bg-white/95 px-4 py-3 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
                <div className="min-w-0 flex-1 text-sm">
                  {error ? <p className="text-rose-600">{error}</p> : null}
                  {!error && message ? <p className="text-emerald-600">{message}</p> : null}
                </div>
                <button id="store-settings-save" type="button" className="btn-primary" onClick={save} disabled={saving || (form.exists && !dirty)}>
                  {saving ? t('onlineOrders.store.saving') : t('onlineOrders.store.save')}
                </button>
              </div>
            ) : null}
          </>
        )
      ) : null}

      {section === 'content' && showContent ? (
        <StorefrontContentPanel
          canManage={canManage}
          contact={savedForm?.contact || {}}
          businessPhone={businessPhone}
          onOpenWebsite={() => openSection('website')}
          onOpenContact={openContact}
          onUnavailable={() => {
            setContentHidden(true);
            setSection('website');
          }}
        />
      ) : null}

      {section === 'brands' && canViewCatalog ? <StoreBrandsPanel canManage={canManageCatalog} /> : null}
      {section === 'categories' && canViewCatalog ? <StoreCategoriesPanel canManage={canManageCatalog} /> : null}
      {section === STORAGE_SECTION && isOwner ? <StoragePanel /> : null}
    </div>
  );
}
