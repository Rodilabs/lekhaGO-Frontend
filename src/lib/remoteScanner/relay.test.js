import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REMOTE_SCAN_WINDOW_EVENT,
  deviceName,
  newPairCode,
  normalizePairCode,
  openRelayChannel,
  pairLink,
  parsePairInput,
  rememberPairLink,
  takePairLink,
} from './relay';

describe('pairing codes', () => {
  it('makes 6-character codes without look-alike letters', () => {
    const code = newPairCode((n) => new Uint8Array(n).map((_, i) => i * 7));
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    for (let i = 0; i < 50; i += 1) expect(newPairCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it('accepts typed codes with spaces and lower case, rejects the rest', () => {
    expect(normalizePairCode('k7p 2qx')).toBe('K7P2QX');
    expect(normalizePairCode('K7P2Q')).toBe('');
    expect(normalizePairCode('K7P2Q0')).toBe(''); // 0 is never used
  });

  it('reads the code and shop back from the QR link', () => {
    const link = pairLink('https://app.example.com', 'K7P2QX', 'biz-1');
    expect(link).toBe('https://app.example.com/app/scanner?s=K7P2QX&b=biz-1');
    expect(parsePairInput(link)).toEqual({ code: 'K7P2QX', businessId: 'biz-1' });
    expect(parsePairInput('k7p-2qx')).toEqual({ code: 'K7P2QX', businessId: '' });
    expect(parsePairInput('https://example.com/other?s=K7P2QX')).toBeNull();
    expect(parsePairInput('4006381333931')).toBeNull();
  });

  it('names the phone', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A) Chrome')).toBe('SM-A546E');
    expect(deviceName('Mozilla/5.0 (Linux; Android 10; K) Chrome')).toBe('Android phone');
  });

  it('remembers a pairing link across sign-in, once', () => {
    rememberPairLink('/app/sales');
    expect(takePairLink()).toBe('');
    rememberPairLink('/app/scanner?s=K7P2QX');
    expect(takePairLink()).toBe('/app/scanner?s=K7P2QX');
    expect(takePairLink()).toBe('');
  });
});

// A server that keeps messages per pairing code, like the backend will.
function fakeServer() {
  const messages = [];
  let nextId = 1;
  return {
    messages,
    api: {
      sendRemoteScanMessage: vi.fn(async (message) => {
        const saved = { ...message, id: nextId++, at: Date.now() };
        messages.push(saved);
        return saved;
      }),
      getRemoteScanMessages: vi.fn(async ({ sessionId, after }) => ({
        items: messages.filter((message) => message.sessionId === sessionId && message.id > after),
      })),
    },
  };
}

describe('openRelayChannel', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('passes the other side\'s messages, never its own, and skips old ones', async () => {
    const server = fakeServer();
    await server.api.sendRemoteScanMessage({ sessionId: 'AAAAAA', from: 'phone', type: 'scan', payload: { code: 'OLD' } });

    const got = [];
    const pc = openRelayChannel({ api: server.api, code: 'AAAAAA', role: 'pc', onMessage: (m) => got.push(m), pollMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual([]); // the old scan is not re-added

    await pc.send('ready');
    await server.api.sendRemoteScanMessage({ sessionId: 'AAAAAA', from: 'phone', type: 'scan', payload: { code: 'NEW' } });
    await server.api.sendRemoteScanMessage({ sessionId: 'BBBBBB', from: 'phone', type: 'scan', payload: { code: 'OTHER' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(got.map((m) => m.payload.code)).toEqual(['NEW']);
    pc.close();
  });

  it('takes live messages at once and ignores the same one from the poll', async () => {
    const server = fakeServer();
    const got = [];
    const pc = openRelayChannel({ api: server.api, code: 'AAAAAA', role: 'pc', onMessage: (m) => got.push(m), pollMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);

    const live = await server.api.sendRemoteScanMessage({ sessionId: 'AAAAAA', from: 'phone', type: 'scan', payload: { code: 'X1' } });
    window.dispatchEvent(new CustomEvent(REMOTE_SCAN_WINDOW_EVENT, { detail: live }));
    expect(got).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(got).toHaveLength(1);
    pc.close();
  });

  it('does not skip the other side\'s messages after sending its own', async () => {
    const server = fakeServer();
    const got = [];
    const phone = openRelayChannel({ api: server.api, code: 'AAAAAA', role: 'phone', onMessage: (m) => got.push(m), pollMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    // The PC answers (id 1) just before the phone sends its next scan (id 2),
    // and the live stream missed the answer.
    await server.api.sendRemoteScanMessage({ sessionId: 'AAAAAA', from: 'pc', type: 'result', payload: { scanId: 's1' } });
    await phone.send('scan', { scanId: 's2' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(got.map((m) => m.payload.scanId)).toEqual(['s1']);
    phone.close();
  });

  it('reports a server without the relay', async () => {
    const statuses = [];
    const api = {
      getRemoteScanMessages: vi.fn(async () => {
        throw Object.assign(new Error('Not found'), { status: 404 });
      }),
    };
    const channel = openRelayChannel({ api, code: 'AAAAAA', role: 'pc', onMessage: () => {}, onStatus: (s) => statuses.push(s) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(statuses).toEqual(['unavailable']);
    expect(api.getRemoteScanMessages).toHaveBeenCalledTimes(1); // stops asking
    channel.close();
  });

  it('stops when closed', async () => {
    const server = fakeServer();
    const channel = openRelayChannel({ api: server.api, code: 'AAAAAA', role: 'pc', onMessage: () => {}, pollMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    channel.close();
    const calls = server.api.getRemoteScanMessages.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.api.getRemoteScanMessages.mock.calls.length).toBe(calls);
  });
});

describe('relayAvailable', () => {
  it('hides the feature on a server without the relay, and asks only once', async () => {
    const { relayAvailable, resetRelayAvailability } = await import('./relay');
    resetRelayAvailability();
    const api = { getRemoteScanMessages: vi.fn(async () => { throw Object.assign(new Error('nope'), { status: 404 }); }) };
    expect(await relayAvailable(api)).toBe(false);
    expect(await relayAvailable(api)).toBe(false);
    expect(api.getRemoteScanMessages).toHaveBeenCalledTimes(1);
  });

  it('shows it once the server answers', async () => {
    const { relayAvailable, resetRelayAvailability } = await import('./relay');
    resetRelayAvailability();
    const api = { getRemoteScanMessages: vi.fn(async () => ({ items: [] })) };
    expect(await relayAvailable(api)).toBe(true);
  });

  it('asks again after a passing network error', async () => {
    const { relayAvailable, resetRelayAvailability } = await import('./relay');
    resetRelayAvailability();
    const api = { getRemoteScanMessages: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ items: [] }) };
    expect(await relayAvailable(api)).toBe(false);
    expect(await relayAvailable(api)).toBe(true);
  });
});
