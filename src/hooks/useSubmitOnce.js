import { useCallback, useRef, useState } from 'react';

/**
 * One save at a time. `run(task)` starts `task` only when no other save from
 * this hook is still running; a second click, a double tap or Enter pressed
 * while the first save is on its way is ignored.
 *
 * The lock is a ref, set before anything awaits, so it holds even when two
 * clicks land before React has drawn the disabled button. `busy` is for the
 * button: disable it and show "Saving…". `isRunning()` reads the lock at
 * that moment.
 */
export default function useSubmitOnce() {
  const lockRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (task) => {
    if (lockRef.current) return undefined;
    lockRef.current = true;
    setBusy(true);
    try {
      return await task();
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }, []);

  // For code outside the click (an auto-save timer) to see a save is on its way.
  const isRunning = useCallback(() => lockRef.current, []);

  return [run, busy, isRunning];
}
