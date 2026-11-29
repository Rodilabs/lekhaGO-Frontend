import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Download, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { useSnackbar } from '@/lib/snackbar.jsx';
import {
  consumeJustUpdated,
  CURRENT_BUILD_ID,
  fetchDeployedBuildId,
  isNewDeployment,
  isStandaloneMode,
  markJustUpdated,
} from '@/lib/pwa.js';

const UPDATE_SNACKBAR_ID = 'pwa-update';
const UPDATED_SNACKBAR_ID = 'pwa-updated';
const OFFLINE_SNACKBAR_ID = 'pwa-offline';
// version.json is a few bytes, so it can be checked often.
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
// How long to wait for the new service worker to download before offering a
// plain reload instead.
const WORKER_DOWNLOAD_GRACE_MS = 60 * 1000;
// An update found this soon after launch is applied straight away: nothing has
// been typed yet, so a reload costs the user nothing.
const SILENT_UPDATE_WINDOW_MS = 8000;

export default function PwaLifecycle() {
  const { t } = useI18n();
  const { showSnackbar, dismissSnackbar } = useSnackbar();
  const bootedAtRef = useRef(Date.now());
  const registrationRef = useRef(null);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);
  // A newer build is live on the server (seen through /version.json).
  const [deploymentFound, setDeploymentFound] = useState(false);
  const [workerTimedOut, setWorkerTimedOut] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration || null;
    },
    onRegisterError(error) {
      console.warn('Service worker registration failed', error);
    },
  });

  const applyUpdate = useCallback(() => {
    setNeedRefresh(false);
    markJustUpdated();
    const registration = registrationRef.current;
    if (!registration?.waiting) {
      // No new worker is waiting (browser without service workers, or it is
      // still downloading): a normal reload fetches the new files.
      window.location.reload();
      return;
    }
    // updateServiceWorker posts SKIP_WAITING and reloads once the new worker
    // takes control. The timeout covers browsers that never fire that event.
    updateServiceWorker(true).catch(() => null);
    window.setTimeout(() => window.location.reload(), 3000);
  }, [setNeedRefresh, updateServiceWorker]);

  // Confirm the update after the reload that installed it.
  useEffect(() => {
    if (!consumeJustUpdated()) return;
    showSnackbar({
      id: UPDATED_SNACKBAR_ID,
      tone: 'success',
      title: t('pwa.updatedTitle'),
      description: t('pwa.updatedDescription'),
      duration: 5000,
    });
    // Run once on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ask the server for a new version when the app comes back to the
  // foreground, when the network returns, and every 5 minutes while open.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const checkForUpdate = async () => {
      if (!navigator.onLine) return;
      const registration = registrationRef.current;
      if (registration && !registration.installing) {
        registration.update().catch(() => null);
      }
      if (!import.meta.env.PROD) return;
      const deployedBuildId = await fetchDeployedBuildId();
      if (isNewDeployment(CURRENT_BUILD_ID, deployedBuildId)) {
        setDeploymentFound(true);
        // Start downloading the new files now, so Reload is quick.
        registrationRef.current?.update().catch(() => null);
      }
    };

    const firstCheck = window.setTimeout(checkForUpdate, 3000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };

    const timer = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', checkForUpdate);

    return () => {
      window.clearTimeout(firstCheck);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', checkForUpdate);
    };
  }, []);

  // Pages run by a service worker get the old files on a plain reload, so
  // they wait for the new worker to download. If it never arrives, Reload
  // removes the worker so the next load comes fresh from the server.
  useEffect(() => {
    if (!deploymentFound || needRefresh) return undefined;
    const controlled = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
    if (!controlled) {
      setWorkerTimedOut(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setWorkerTimedOut(true), WORKER_DOWNLOAD_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [deploymentFound, needRefresh]);

  const reloadFresh = useCallback(() => {
    markJustUpdated();
    const registration = registrationRef.current;
    if (registration?.waiting) {
      applyUpdate();
      return;
    }
    const unregister = navigator.serviceWorker?.controller && registration
      ? registration.unregister().catch(() => null)
      : Promise.resolve();
    unregister.finally(() => window.location.reload());
  }, [applyUpdate]);

  const updateReady = needRefresh || (deploymentFound && workerTimedOut);

  useEffect(() => {
    if (!updateReady) {
      dismissSnackbar(UPDATE_SNACKBAR_ID);
      return;
    }

    // Only a downloaded worker is applied silently; a plain reload could
    // bring back the same old files and loop.
    if (needRefresh && Date.now() - bootedAtRef.current < SILENT_UPDATE_WINDOW_MS) {
      applyUpdate();
      return;
    }

    showSnackbar({
      id: UPDATE_SNACKBAR_ID,
      tone: 'update',
      title: t('pwa.updateTitle'),
      description: t('pwa.updateDescription'),
      duration: 0,
      action: { label: t('pwa.updateNow'), onClick: needRefresh ? applyUpdate : reloadFresh },
    });
  }, [applyUpdate, dismissSnackbar, needRefresh, reloadFresh, showSnackbar, t, updateReady]);

  useEffect(() => {
    const handleOffline = () => {
      showSnackbar({
        id: OFFLINE_SNACKBAR_ID,
        tone: 'offline',
        title: t('pwa.offlineTitle'),
        description: t('pwa.offlineDescription'),
        duration: 0,
      });
    };
    const handleOnline = () => {
      dismissSnackbar(OFFLINE_SNACKBAR_ID);
      showSnackbar({ id: OFFLINE_SNACKBAR_ID, tone: 'success', title: t('pwa.onlineTitle'), duration: 2500 });
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) handleOffline();
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [dismissSnackbar, showSnackbar, t]);

  useEffect(() => {
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPromptEvent(event);
    };
    const handleInstalled = () => {
      setInstallPromptEvent(null);
      setDismissedInstall(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const canPromptInstall = useMemo(
    () => Boolean(installPromptEvent) && !dismissedInstall && !isStandaloneMode(),
    [dismissedInstall, installPromptEvent]
  );

  const handleInstall = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') {
      setInstallPromptEvent(null);
    }
    setDismissedInstall(true);
  };

  if (!canPromptInstall) return null;

  return (
    <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+var(--mobile-nav-offset,0px)+12px)] z-[90] md:left-auto md:right-6 md:bottom-6 md:max-w-sm">
      <div className="flex items-center gap-3 rounded-2xl border border-secondary-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <img src="/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">{t('pwa.installTitle')}</p>
          <p className="text-xs text-secondary-500">{t('pwa.installDescription')}</p>
        </div>
        <button type="button" className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-white active:scale-95" onClick={handleInstall}>
          <Download className="h-4 w-4" aria-hidden />
          {t('pwa.install')}
        </button>
        <button
          type="button"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-secondary-400 hover:bg-secondary-100"
          onClick={() => setDismissedInstall(true)}
          aria-label={t('pwa.notNow')}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
