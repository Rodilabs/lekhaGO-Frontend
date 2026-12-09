export function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches
      || window.matchMedia?.('(display-mode: fullscreen)').matches
      || window.navigator.standalone === true
  );
}

/** Fired on window to ask the open screen to reload its data. */
export const APP_REFRESH_EVENT = 'mms:app-refresh';

export function requestAppRefresh(detail = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(APP_REFRESH_EVENT, { detail }));
}

/**
 * Ask the server for a newer app version. Resolves 'waiting' when one is ready
 * (PwaLifecycle then shows the reload snackbar), 'none' when already current,
 * or 'unsupported'.
 */
export async function checkForAppUpdate() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return 'unsupported';
    await registration.update();
    if (registration.waiting || registration.installing) return 'waiting';
    return 'none';
  } catch {
    return 'none';
  }
}

/** Build id of the code running in this tab, set at build time. */
export const CURRENT_BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';

export const VERSION_FILE_URL = '/version.json';

/** Set just before a reload that installs a new version, read once after it. */
export const JUST_UPDATED_KEY = 'mms:just-updated';

/**
 * Build id of the version now live on the server, or null when it cannot be
 * read (offline, dev server, old deployment without the file).
 */
export async function fetchDeployedBuildId(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(`${VERSION_FILE_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response?.ok) return null;
    const data = await response.json();
    return typeof data?.buildId === 'string' && data.buildId ? data.buildId : null;
  } catch {
    return null;
  }
}

/** True when the server holds a build other than the one running here. */
export function isNewDeployment(currentBuildId, deployedBuildId) {
  return Boolean(currentBuildId && deployedBuildId && currentBuildId !== deployedBuildId);
}

export function markJustUpdated() {
  try {
    window.sessionStorage.setItem(JUST_UPDATED_KEY, String(Date.now()));
  } catch {
    // Private mode can block storage; the notice is only a courtesy.
  }
}

/** True once after a reload that installed a new version. */
export function consumeJustUpdated() {
  try {
    const value = window.sessionStorage.getItem(JUST_UPDATED_KEY);
    if (!value) return false;
    window.sessionStorage.removeItem(JUST_UPDATED_KEY);
    // Ignore a flag left behind by a reload that never happened.
    return Date.now() - Number(value) < 60 * 1000;
  } catch {
    return false;
  }
}
