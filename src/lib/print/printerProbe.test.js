import { describe, expect, it, vi } from 'vitest';
import { probePrinter } from './printerProbe';

/** A pretend printer that answers some questions. `answers` maps a question's hex to reply bytes. */
function fakePrinter(answers = {}, { channel = 'ff01', hangs = false } = {}) {
  const listeners = new Set();
  const sent = [];
  return {
    sent,
    write: vi.fn(async (data) => {
      if (hangs) return new Promise(() => {});
      const key = [...data].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
      sent.push(key);
      const reply = answers[key];
      if (reply) setTimeout(() => listeners.forEach((listener) => listener({ channel, bytes: new Uint8Array(reply) })), 10);
      return undefined;
    }),
    onReply(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listenerCount: () => listeners.size,
  };
}

const fast = { writeTimeoutMs: 50, listenScale: 0.1 };

describe('asking a printer what it is', () => {
  it('picks the Printy Bunny language when the printer answers the model question', async () => {
    const printer = fakePrinter({ '10 ff 20 f0': [...new TextEncoder().encode('S441')] });
    const result = await probePrinter(printer, fast);
    expect(result).toMatchObject({ answered: true, family: 'fangy', language: 'fangy', model: 'S441' });
    expect(printer.sent[0]).toBe(Array(12).fill('00').join(' '));
    expect(printer.listenerCount()).toBe(0);
  });

  it('falls through to ESC/POS when only the ESC/POS status question is answered', async () => {
    const printer = fakePrinter({ '10 04 01': [0x12] });
    const result = await probePrinter(printer, fast);
    expect(result).toMatchObject({ answered: true, language: 'escpos', reply: '12' });
  });

  it('ignores flow-control credits, which are not answers', async () => {
    const printer = fakePrinter({ '10 ff 20 f0': [0x01, 0x04] }, { channel: 'ff03' });
    const result = await probePrinter(printer, fast);
    expect(result.answered).toBe(false);
  });

  it('says nothing answered on a silent port', async () => {
    const result = await probePrinter(fakePrinter(), fast);
    expect(result).toEqual({ answered: false });
  });

  it('gives up on a port that never takes the data', async () => {
    const result = await probePrinter(fakePrinter({}, { hangs: true }), fast);
    expect(result).toEqual({ answered: false, stuck: true });
  });
});
