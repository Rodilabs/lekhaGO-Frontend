// Google Identity Services (GIS) loader.
// The browser only collects Google's ID token (the `credential` string on the
// GIS callback) and hands it to the API. It never verifies or decodes it.

const GIS_SRC = 'https://accounts.google.com/gsi/client';

let loadPromise = null;

export function getGoogleClientId() {
  return String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

export function loadGoogleIdentity() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`);
    const script = existing || document.createElement('script');

    const handleLoad = () => {
      if (window.google?.accounts?.id) resolve(window.google);
      else reject(new Error('Google Identity Services did not start'));
    };
    const handleError = () => {
      script.remove();
      reject(new Error('Google Identity Services failed to load'));
    };

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });

    if (!existing) {
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  }).catch((error) => {
    // Allow a later mount to try again (e.g. after the network comes back).
    loadPromise = null;
    throw error;
  });

  return loadPromise;
}
