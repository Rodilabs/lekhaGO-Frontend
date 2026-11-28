import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getGoogleClientId, loadGoogleIdentity } from '@/lib/integrations/googleIdentity';
import { useI18n } from '@/lib/i18n.jsx';
import SpinnerIcon from './SpinnerIcon.jsx';

// Google renders its own button at most 400px wide and 40px tall. We draw our
// own 48px, full-width button and lay Google's real button over it (almost
// transparent, stretched to fit), so the tap still goes to Google's picker.
const GIS_MAX_WIDTH = 400;

export function GoogleMark({ className = 'h-5 w-5' }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export default function GoogleSignInButton({
  onCredential,
  busy = false,
  error = '',
  context = 'signin',
  radiusClass = 'rounded-lg',
}) {
  const { t, locale } = useI18n();
  const clientId = getGoogleClientId();
  const wrapperRef = useRef(null);
  const gisRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');

  useLayoutEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!clientId) {
      setLoadError(t('auth.google.errors.notConfigured'));
      return undefined;
    }

    let cancelled = false;
    let resizeObserver = null;

    loadGoogleIdentity()
      .then((google) => {
        if (cancelled || !wrapperRef.current || !gisRef.current) return;

        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          auto_select: false,
          context,
          // Closing the picker never calls this, so nothing is saved and no
          // error shows.
          callback: (response) => {
            if (response?.credential) onCredentialRef.current?.(response.credential);
          },
        });

        const wrapper = wrapperRef.current;
        const target = gisRef.current;

        const fit = () => {
          const rendered = target.firstElementChild;
          if (!rendered) return;
          const { width: w, height: h } = wrapper.getBoundingClientRect();
          const rw = rendered.offsetWidth || GIS_MAX_WIDTH;
          const rh = rendered.offsetHeight || 40;
          target.style.transform = `scale(${w / rw}, ${h / rh})`;
        };

        const render = () => {
          const width = Math.min(GIS_MAX_WIDTH, Math.max(200, Math.floor(wrapper.getBoundingClientRect().width)));
          target.innerHTML = '';
          google.accounts.id.renderButton(target, {
            type: 'standard',
            theme: 'outline',
            size: 'large',
            text: context === 'signup' ? 'signup_with' : 'continue_with',
            shape: 'rectangular',
            logo_alignment: 'center',
            width,
            locale: locale === 'ne' ? 'ne' : 'en',
          });
          fit();
          setReady(true);
        };

        render();
        resizeObserver = new ResizeObserver(fit);
        resizeObserver.observe(wrapper);
        resizeObserver.observe(target);
      })
      .catch(() => {
        if (!cancelled) setLoadError(t('auth.google.errors.loadFailed'));
      });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
    };
  }, [clientId, context, locale, t]);

  const disabled = busy || !ready;
  const message = error || loadError;

  return (
    <div className="space-y-2">
      <div
        ref={wrapperRef}
        className={`group relative h-12 w-full ${radiusClass} focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2`}
      >
        <div
          aria-hidden
          className={
            `flex h-full w-full items-center justify-center gap-3 ${radiusClass} border border-secondary-200 bg-white ` +
            'px-4 font-semibold text-[#1f1f1f] shadow-sm transition-colors ' +
            (disabled ? 'opacity-60' : 'group-hover:border-secondary-300 group-hover:bg-[#f8f9fa]')
          }
        >
          {busy ? <SpinnerIcon className="h-5 w-5 text-secondary-500" /> : <GoogleMark />}
          <span>{busy ? t('auth.google.signingIn') : t('auth.google.continue')}</span>
        </div>

        {/* Google's real button: receives the click and keyboard focus. */}
        <div
          className={`absolute inset-0 overflow-hidden ${radiusClass}`}
          style={{ opacity: 0.0001, pointerEvents: disabled ? 'none' : 'auto' }}
        >
          <div ref={gisRef} style={{ transformOrigin: '0 0', width: 'max-content' }} />
        </div>
      </div>

      {message ? (
        <p role="alert" id="google-signin-error" className="text-sm font-medium text-rose-600">
          {message}
        </p>
      ) : null}
    </div>
  );
}
