import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { newPairCode, openRelayChannel, pairLink } from '@/lib/remoteScanner/relay';

const RECENT_LIMIT = 6;

function readStoredCode(key) {
  try {
    return window.sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function storeCode(key, code) {
  try {
    if (code) window.sessionStorage.setItem(key, code);
    else window.sessionStorage.removeItem(key);
  } catch {
    // Pairing just won't survive a reload.
  }
}

/**
 * Lets phones scan for this PC screen. While a pairing is on, each code a
 * paired phone scans goes to `onScan(code)`, one at a time, exactly like a
 * scan here; its `{ tone, title, detail }` answer goes back to the phone.
 *
 * `canAccept` false (no bill open) answers the phone with `blocked` instead.
 * The pairing lasts for this browser tab, across reloads, until stopped.
 */
export default function useRemoteScanner({ screen, onScan, canAccept = true, blocked }) {
  const { businessId } = useAuth();
  const storageKey = `mms_remote_scan_${screen}_${businessId || ''}`;
  const [code, setCode] = useState(() => readStoredCode(storageKey));
  const [phones, setPhones] = useState([]);
  const [recent, setRecent] = useState([]);
  const [relayStatus, setRelayStatus] = useState('');
  const channelRef = useRef(null);
  const latest = useRef({ onScan, canAccept, blocked });
  latest.current = { onScan, canAccept, blocked };

  useEffect(() => {
    setCode(readStoredCode(storageKey));
  }, [storageKey]);

  useEffect(() => {
    if (!code) return undefined;
    setPhones([]);
    setRecent([]);
    setRelayStatus('');
    const handled = new Set();
    let queue = Promise.resolve();

    // Two phones of the same make are told apart by the id each phone keeps.
    const phoneOf = (message) => ({
      id: message.payload?.deviceId || message.payload?.device || 'phone',
      device: message.payload?.device || 'Phone',
    });
    const seePhone = ({ id, device }) => {
      setPhones((previous) => [{ id, device, at: Date.now() }, ...previous.filter((phone) => phone.id !== id)]);
    };

    const handleScan = async (message, channel) => {
      const { scanId, code: scanned } = message.payload || {};
      const phone = phoneOf(message);
      const { device } = phone;
      if (!scanned || !scanId || handled.has(scanId)) return;
      handled.add(scanId);
      seePhone(phone);
      let outcome;
      const { onScan: run, canAccept: ready, blocked: blockedOutcome } = latest.current;
      if (!ready) {
        outcome = blockedOutcome || { tone: 'warning', title: 'Not ready' };
      } else {
        try {
          outcome = (await run(scanned)) || { tone: 'success', title: scanned };
        } catch (error) {
          outcome = { tone: 'error', title: error?.message || 'Could not add' };
        }
      }
      const result = { scanId, tone: outcome.tone, title: outcome.title, detail: outcome.detail || '' };
      setRecent((previous) => [{ ...result, code: scanned, device, at: Date.now() }, ...previous].slice(0, RECENT_LIMIT));
      channel.send('result', result).catch(() => {});
    };

    const channel = openRelayChannel({
      api,
      code,
      role: 'pc',
      onStatus: setRelayStatus,
      onMessage: (message) => {
        const phone = phoneOf(message);
        if (message.type === 'join') {
          seePhone(phone);
          channel.send('ready', { screen }).catch(() => {});
        } else if (message.type === 'leave') {
          setPhones((previous) => previous.filter((item) => item.id !== phone.id));
        } else if (message.type === 'scan') {
          // One at a time, in order, so two quick scans of one item both count.
          queue = queue.then(() => handleScan(message, channel));
        }
      },
    });
    channelRef.current = channel;
    // Tell any phone still paired from before a reload that the PC is back.
    channel.send('ready', { screen }).catch(() => {});

    return () => {
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [code, screen]);

  const start = useCallback(() => {
    if (code) return code;
    const next = newPairCode();
    storeCode(storageKey, next);
    setCode(next);
    return next;
  }, [code, storageKey]);

  const stop = useCallback(() => {
    channelRef.current?.send('closed').catch(() => {});
    storeCode(storageKey, '');
    setCode('');
    setPhones([]);
    setRecent([]);
    setRelayStatus('');
  }, [storageKey]);

  return {
    code,
    link: code ? pairLink(window.location.origin, code, businessId) : '',
    active: Boolean(code),
    phones,
    recent,
    relayStatus,
    start,
    stop,
  };
}
