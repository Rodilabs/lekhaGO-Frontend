/**
 * "You have unsaved changes" for settings pages that save with one button.
 * The page registers a message while it has changes; anything that would
 * close the page (another settings tab, a link) calls confirmLeave() first.
 * The app uses a plain BrowserRouter, so there is no router-level blocker.
 */
let pendingMessage = '';

export function setUnsavedMessage(message) {
  pendingMessage = message ? String(message) : '';
}

export function hasUnsavedChanges() {
  return Boolean(pendingMessage);
}

/** True when it is fine to leave: nothing unsaved, or the person agreed. */
export function confirmLeave() {
  if (!pendingMessage) return true;
  const ok = typeof window === 'undefined' || window.confirm(pendingMessage);
  if (ok) pendingMessage = '';
  return ok;
}
