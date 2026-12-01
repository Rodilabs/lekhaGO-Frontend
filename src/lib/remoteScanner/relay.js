// Phone as a scanner for a PC: the phone and the PC share a short pairing
// code, and pass small messages through the server.
//
//   phone → PC:  join { device }, scan { scanId, code }, leave
//   PC → phone:  ready { screen }, result { scanId, tone, title, detail }, closed
//
// Messages arrive at once over the live event stream ('remote-scan'), and a
// slow poll catches anything the stream missed (phones drop it when the
// screen sleeps). Each message has a server id, so duplicates are ignored.

export const REMOTE_SCAN_WINDOW_EVENT = 'mms:sse:remote-scan';
export const PAIR_PATH = '/app/scanner';
export const POLL_MS = 2000;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PAIR_CODE_LENGTH = 6;

/** A pairing code people can read out and type: no 0/O or 1/I. */
export function newPairCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = random(PAIR_CODE_LENGTH);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

/** Cleans a typed or scanned code; '' when it isn't one. */
export function normalizePairCode(value) {
  const code = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== PAIR_CODE_LENGTH) return '';
  return [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : '';
}

/** The link in the QR code. The shop id lets the phone check it's on the same shop. */
export function pairLink(origin, code, businessId) {
  const params = new URLSearchParams({ s: code });
  if (businessId) params.set('b', String(businessId));
  return `${origin}${PAIR_PATH}?${params.toString()}`;
}

/** Reads a pairing code (and shop) from a scanned QR link or a typed code. */
export function parsePairInput(text) {
  const raw = String(text || '').trim();
  try {
    const url = new URL(raw);
    if (url.pathname.replace(/\/+$/, '') === PAIR_PATH) {
      const code = normalizePairCode(url.searchParams.get('s'));
      return code ? { code, businessId: url.searchParams.get('b') || '' } : null;
    }
  } catch {
    // Not a link; maybe a typed code.
  }
  const code = normalizePairCode(raw);
  return code ? { code, businessId: '' } : null;
}

const AVAILABLE_KEY = 'mms_remote_scan_available';
let availability = null;

/**
 * Whether the server has the relay yet. Asked once per browser tab (an empty
 * read of a made-up code), so the Phone scanner button stays hidden on
 * servers that can't carry scans instead of showing a feature that fails.
 */
export function relayAvailable(api) {
  if (availability) return availability;
  try {
    const saved = window.sessionStorage.getItem(AVAILABLE_KEY);
    if (saved === 'yes' || saved === 'no') {
      availability = Promise.resolve(saved === 'yes');
      return availability;
    }
  } catch {
    // Ask the server instead.
  }
  availability = api
    .getRemoteScanMessages({ sessionId: 'AAAAAA', after: 0 })
    .then(() => true)
    .catch((error) => {
      if (isRelayMissing(error)) return false;
      // Offline or a passing error: don't remember, ask again next time.
      availability = null;
      return null;
    })
    .then((available) => {
      if (available !== null) {
        try {
          window.sessionStorage.setItem(AVAILABLE_KEY, available ? 'yes' : 'no');
        } catch {
          // Asked again next tab.
        }
      }
      return available === true;
    });
  return availability;
}

/** For tests: forget the answer. */
export function resetRelayAvailability() {
  availability = null;
  try {
    window.sessionStorage.removeItem(AVAILABLE_KEY);
  } catch {
    // Nothing kept.
  }
}

const PENDING_PAIR_KEY = 'mms_pending_pair_link';

/** Keeps a pairing link opened while signed out, to return to after sign-in. */
export function rememberPairLink(pathWithSearch) {
  try {
    if (String(pathWithSearch).startsWith(PAIR_PATH)) window.sessionStorage.setItem(PENDING_PAIR_KEY, pathWithSearch);
  } catch {
    // The person just lands on the dashboard instead.
  }
}

/** The pairing link waiting from before sign-in, once; '' when none. */
export function takePairLink() {
  try {
    const path = window.sessionStorage.getItem(PENDING_PAIR_KEY) || '';
    window.sessionStorage.removeItem(PENDING_PAIR_KEY);
    return path.startsWith(PAIR_PATH) ? path : '';
  } catch {
    return '';
  }
}

/** A short name for this device, shown on the PC ("iPhone", "Android phone"). */
export function deviceName(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  if (/iPhone/i.test(userAgent)) return 'iPhone';
  if (/iPad/i.test(userAgent)) return 'iPad';
  if (/Android/i.test(userAgent)) {
    const model = userAgent.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1]?.trim();
    return model && !/^K$/.test(model) ? model : 'Android phone';
  }
  return 'Phone';
}

/** Whether the server doesn't have the relay yet (an older backend). */
export function isRelayMissing(error) {
  return error?.status === 404 || error?.status === 405 || error?.status === 501;
}

/**
 * Opens a channel for one pairing code. `role` is 'pc' or 'phone'; only the
 * other side's messages reach `onMessage`. `onStatus` hears 'ok',
 * 'unavailable' (server has no relay) or 'offline'.
 */
export function openRelayChannel({ api, code, role, onMessage, onStatus = () => {}, pollMs = POLL_MS, skipBacklog = true }) {
  const seen = new Set();
  // Messages from before this channel opened (say, before a page reload) are
  // old news: a scan in there was already added, so it is skipped, not re-added.
  let primed = !skipBacklog;
  let after = 0;
  let closed = false;
  let timer = null;
  let status = '';

  const setStatus = (next) => {
    if (next === status) return;
    status = next;
    onStatus(next);
  };

  const deliver = (message) => {
    if (!message || message.sessionId !== code) return;
    const id = Number(message.id) || 0;
    if (id) {
      if (seen.has(id)) return;
      seen.add(id);
      // Only the poll moves the read position (see send), so nothing from the
      // other side is skipped.
    }
    if (message.from !== role) onMessage(message);
  };

  const onWindowEvent = (event) => {
    if (!closed) deliver(event.detail);
  };
  window.addEventListener(REMOTE_SCAN_WINDOW_EVENT, onWindowEvent);

  const poll = async () => {
    if (closed) return;
    try {
      const response = await api.getRemoteScanMessages({ sessionId: code, after });
      const items = Array.isArray(response?.items) ? response.items : [];
      items.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0)).forEach((message) => {
        if (primed) deliver(message);
        else if (Number(message.id)) seen.add(Number(message.id));
        if (Number(message.id) > after) after = Number(message.id);
      });
      primed = true;
      setStatus('ok');
    } catch (error) {
      if (isRelayMissing(error)) {
        setStatus('unavailable');
        return;
      }
      setStatus('offline');
    }
    if (!closed) timer = window.setTimeout(poll, document.visibilityState === 'hidden' ? pollMs * 3 : pollMs);
  };
  poll();

  const pollNow = () => {
    if (closed || document.visibilityState === 'hidden') return;
    window.clearTimeout(timer);
    poll();
  };
  document.addEventListener('visibilitychange', pollNow);

  return {
    async send(type, payload = {}) {
      try {
        const message = await api.sendRemoteScanMessage({ sessionId: code, from: role, type, payload });
        // Marked seen, but the read position stays put: the other side may
        // have messages with lower ids we haven't fetched yet.
        if (message?.id) seen.add(Number(message.id));
        setStatus('ok');
        return message;
      } catch (error) {
        setStatus(isRelayMissing(error) ? 'unavailable' : 'offline');
        throw error;
      }
    },
    close() {
      closed = true;
      window.clearTimeout(timer);
      window.removeEventListener(REMOTE_SCAN_WINDOW_EVENT, onWindowEvent);
      document.removeEventListener('visibilitychange', pollNow);
    },
  };
}
