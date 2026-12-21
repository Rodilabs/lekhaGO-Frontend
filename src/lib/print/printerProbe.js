// Finds out what a just-connected printer is by asking it, so nobody has to
// pick a printer language. Each family gets its own harmless status or model
// question, in an order where no question prints anything on the others. The
// first family that answers decides the language.
//
// A printer that answers nothing is either on the wrong port (a computer's
// "Bluetooth-Incoming-Port" takes data and never answers) or a printer that
// never talks back; the dialog says so and offers the feed test.

import { createJiaziReader, jiaziHandshake, newJiaziSession } from './jiaziPrinterCommands.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bytes = (...values) => new Uint8Array(values);

// Replies that are not answers: Marklife / Deli flow-control credits arrive
// on their own channel whenever the printer has room.
const IGNORED_CHANNELS = new Set(['ff03']);

// A framed reply (02 cmd 00 len … 03) is how Deli S441 / Printy Bunny printers answer.
const jiaziAnswered = (reply) => createJiaziReader()(reply).length > 0;

export const PROBES = [
  {
    // Deli S441 / AZ5004 (Printy Bunny, CPrinterSdk): the key, challenge and
    // information request the app sends on connecting. These printers are
    // classic Bluetooth only, so this is only asked over a serial port.
    family: 'jiazi',
    language: 'jiazi',
    only: ['serial'],
    steps: [{ bytes: jiaziHandshake(newJiaziSession()), listenMs: 1200, match: jiaziAnswered }],
  },
  {
    // FANGY (Printy Bunny, Deli S441), Marklife, LuckPrinter: wake, then "model?" and "status?".
    family: 'fangy',
    language: 'fangy',
    steps: [
      { bytes: new Uint8Array(12), listenMs: 300 },
      { bytes: bytes(0x10, 0xff, 0x20, 0xf0), listenMs: 900, model: true },
      { bytes: bytes(0x10, 0xff, 0x40), listenMs: 700 },
    ],
  },
  {
    // ESC/POS receipt and label printers: "printer status?" (DLE EOT 1).
    family: 'escpos',
    language: 'escpos',
    steps: [{ bytes: bytes(0x10, 0x04, 0x01), listenMs: 700 }],
  },
  {
    // TSPL label printers: "status?" (ESC ! ?). On ESC/POS it only sets the text style.
    family: 'tspl',
    language: 'tspl',
    steps: [{ bytes: bytes(0x1b, 0x21, 0x3f), listenMs: 700 }],
  },
];

const printable = (data) => new TextDecoder().decode(data).replace(/[^\x20-\x7e]/g, '').trim();
const toHex = (data) => [...data].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');

/**
 * Asks the printer each family's question and listens for an answer.
 * Resolves to `{ answered, family, language, model, reply }`; never throws.
 * `connection` needs `write(bytes)` and `onReply(listener)`, where the
 * listener gets `{ channel, bytes }`.
 */
export async function probePrinter(connection, { probes = PROBES, writeTimeoutMs = 2500, listenScale = 1 } = {}) {
  if (!connection?.write || !connection?.onReply) return { answered: false };
  let heard = [];
  const stop = connection.onReply((reply) => {
    if (!reply?.bytes?.length || IGNORED_CHANNELS.has(reply.channel)) return;
    heard.push(reply.bytes);
  });
  try {
    for (const probe of probes) {
      if (probe.only && !probe.only.includes(connection.type)) continue;
      let model = '';
      for (const step of probe.steps) {
        heard = [];
        // A port nobody is listening on can hold a write forever.
        const sent = await Promise.race([
          connection.write(step.bytes).then(() => true, () => false),
          wait(writeTimeoutMs).then(() => false),
        ]);
        if (!sent) return { answered: false, stuck: true };
        await wait(step.listenMs * listenScale);
        if (!heard.length) continue;
        const reply = heard.reduce((all, part) => new Uint8Array([...all, ...part]), new Uint8Array(0));
        if (step.match && !step.match(reply)) continue;
        if (step.model) model = printable(reply);
        // The wake-up step only counts if the printer said something real.
        if (step === probe.steps[0] && probe.steps.length > 1) continue;
        return { answered: true, family: probe.family, language: probe.language, model, reply: toHex(reply.slice(0, 32)) };
      }
    }
    return { answered: false };
  } finally {
    stop?.();
  }
}
