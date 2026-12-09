import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Phone, Store, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isGoogleSignupExpiredError, resolveAuthErrorMessage } from '@/lib/authFlow';
import { useI18n } from '@/lib/i18n.jsx';
import { PERSONAL_WORKSPACE_TYPE } from '@/lib/business/workspaces';
import { useRegistrationBusinessTypes } from '@/hooks/useRegistrationBusinessTypes';
import SearchableSelect from '@/components/form/SearchableSelect.jsx';
import SpinnerIcon from './SpinnerIcon.jsx';

const inputCls =
  'w-full h-12 rounded-lg border border-secondary-200 bg-surface px-4 text-ink placeholder-secondary-400 ' +
  'transition-colors focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';

const btnPrimary =
  'inline-flex w-full h-12 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-primary to-primary-400 ' +
  'font-semibold text-white shadow-lg transition-all duration-300 hover:scale-[1.01] hover:from-primary-600 hover:to-primary-500 ' +
  'hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-50 disabled:transform-none';

function KindOption({ id, checked, onSelect, icon: Icon, title, description }) {
  return (
    <label
      htmlFor={id}
      className={
        'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ' +
        (checked
          ? 'border-primary bg-primary/5 ring-1 ring-primary'
          : 'border-secondary-200 bg-surface hover:border-primary/40')
      }
    >
      <input
        id={id}
        type="radio"
        name="google-account-kind"
        className="sr-only"
        checked={checked}
        onChange={onSelect}
      />
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{title}</span>
        <span className="mt-1 block text-sm leading-5 text-secondary-600">{description}</span>
      </span>
    </label>
  );
}

/**
 * Last step of a Google sign-up. Google already verified the email, so there
 * is no email code and no password: only personal or business.
 */
export default function GoogleSignupForm({ signup, onCancel, onExpired }) {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const { t } = useI18n();
  const businessTypes = useRegistrationBusinessTypes();
  const [kind, setKind] = useState('');
  const [name, setName] = useState(signup?.name || '');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const needsName = !String(signup?.name || '').trim();

  useEffect(() => {
    if (!businessTypes.length) return;
    if (businessTypes.some((entry) => entry.value === businessType)) return;
    setBusinessType(businessTypes[0].value);
  }, [businessTypes, businessType]);

  const businessTypeOptions = useMemo(
    () => businessTypes.map((type) => ({ value: type.value, label: type.label })),
    [businessTypes]
  );
  const selectedBusinessType = businessTypes.find((entry) => entry.value === businessType) || null;

  const canSubmit =
    !loading
    && Boolean(name.trim())
    && (kind === 'personal' || (kind === 'business' && businessName.trim() && businessType));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;

    setLoading(true);
    setError('');

    const trimmedName = name.trim();
    const payload = {
      signupToken: signup.signupToken,
      name: trimmedName,
      businessName: kind === 'personal' ? trimmedName : businessName.trim(),
      businessType: kind === 'personal' ? PERSONAL_WORKSPACE_TYPE : businessType,
    };
    if (phone.trim()) payload.phone = phone.trim();

    try {
      const data = await api.register(payload);
      if (!data?.token) {
        setError(t('auth.registerFailedTitle'));
        return;
      }
      setSession(
        data.token,
        data.user,
        data.business?.id || '',
        data.role || 'owner',
        data.subscription || null,
        data.business || null,
        data.businessProfile || null,
        data.accessControl || data.user?.accessControl || null,
        data
      );
      navigate('/app');
    } catch (err) {
      if (isGoogleSignupExpiredError(err)) {
        onExpired?.(t('auth.google.errors.signupExpired'));
        return;
      }
      // Register errors (e.g. 409 email already in use) carry their own message.
      setError(resolveAuthErrorMessage(err, t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" id="google-signup-form">
      <div className="flex items-center gap-3 rounded-xl border border-secondary-200 bg-surface p-3">
        {signup?.avatarUrl ? (
          <img
            src={signup.avatarUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UserRound className="h-5 w-5" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{signup?.name || signup?.email}</p>
          <p className="truncate text-xs text-secondary-600">{signup?.email}</p>
        </div>
        <button
          type="button"
          onClick={() => onCancel?.()}
          className="shrink-0 text-sm font-medium text-primary hover:text-primary-600 hover:underline"
        >
          {t('auth.google.useDifferentAccount')}
        </button>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="mb-3 text-base font-semibold text-ink">{t('auth.google.kindQuestion')}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <KindOption
            id="google-kind-personal"
            checked={kind === 'personal'}
            onSelect={() => setKind('personal')}
            icon={UserRound}
            title={t('auth.google.personalTitle')}
            description={t('auth.google.personalDescription')}
          />
          <KindOption
            id="google-kind-business"
            checked={kind === 'business'}
            onSelect={() => setKind('business')}
            icon={Store}
            title={t('auth.google.businessTitle')}
            description={t('auth.google.businessDescription')}
          />
        </div>
      </fieldset>

      {needsName ? (
        <div className="space-y-2">
          <label htmlFor="google-name" className="flex items-center gap-2 text-sm font-medium text-ink-light">
            <UserRound className="h-4 w-4" aria-hidden />
            {t('auth.name')}
          </label>
          <input
            id="google-name"
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            placeholder={t('auth.registerNamePlaceholder')}
          />
        </div>
      ) : null}

      {kind === 'business' ? (
        <>
          <div className="space-y-2">
            <label htmlFor="google-business-name" className="flex items-center gap-2 text-sm font-medium text-ink-light">
              <Building2 className="h-4 w-4" aria-hidden />
              {t('auth.google.shopName')}
            </label>
            <input
              id="google-business-name"
              className={inputCls}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              required
              autoComplete="organization"
              placeholder={t('auth.registerBusinessNamePlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-2 text-sm font-medium text-ink-light">
              <Store className="h-4 w-4" aria-hidden />
              {t('auth.businessType')}
            </span>
            {businessTypeOptions.length > 1 ? (
              <SearchableSelect
                options={businessTypeOptions}
                value={businessType}
                onChange={(value) => setBusinessType(value)}
                placeholder={t('auth.registerBusinessTypePlaceholder')}
              />
            ) : selectedBusinessType ? (
              <div className="rounded-xl border border-primary/15 bg-primary/5 px-4 py-3 text-sm font-semibold text-ink">
                {selectedBusinessType.label}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {kind ? (
        <div className="space-y-2">
          <label htmlFor="google-phone" className="flex items-center gap-2 text-sm font-medium text-ink-light">
            <Phone className="h-4 w-4" aria-hidden />
            {t('auth.google.phoneOptional')}
          </label>
          <input
            id="google-phone"
            className={inputCls}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            placeholder={t('auth.phonePlaceholder')}
          />
        </div>
      ) : null}

      <button id="google-signup-submit" type="submit" className={btnPrimary} disabled={!canSubmit}>
        {loading ? (
          <span className="flex items-center gap-2">
            <SpinnerIcon />
            {t('auth.creating')}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            {t('auth.createAccount')}
            <ArrowRight className="h-5 w-5" aria-hidden />
          </span>
        )}
      </button>
    </form>
  );
}
