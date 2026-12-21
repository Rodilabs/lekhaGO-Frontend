import { describe, expect, it, vi } from 'vitest';
import {
  JIAZI,
  createJiaziFlow,
  createJiaziReader,
  crc16Modbus,
  expectedJiaziAck,
  jiaziBitmapFrames,
  jiaziFrame,
  jiaziHandshake,
  jiaziPack,
  jiaziPieces,
  jiaziUnpack,
} from './jiaziPrinterCommands';
import { sendJiaziJob } from './jiaziPrinterSend';
import { buildPiecesFromDots } from './labelPrinterCommands';
import { probePrinter } from './printerProbe';

const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
const ascii = (bytes) => new TextDecoder('latin1').decode(bytes);
const session = { key: 0x5a, ack: [0x11, 0x22, 0x33, 0x44, 0x55] };

function labelDots(width, height, paint = () => false) {
  const rowBytes = Math.ceil(width / 8);
  const black = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) if (paint(x, y)) black[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return { width, height, rowBytes, black };
}

describe('Deli S441 (Printy Bunny, CPrinterSdk) commands', () => {
  it('uses CRC-16/MODBUS', () => {
    expect(crc16Modbus(new TextEncoder().encode('123456789'))).toBe(0x4b37);
  });

  it('frames a command as 02 cmd 00 len data (key|crc) 03', () => {
    const crc = crc16Modbus(new Uint8Array([0x5a])) | 0x5a;
    expect(hex(jiaziFrame(JIAZI.setKey, [0x5a], 0x5a))).toBe(hex([0x02, 0x00, 0x00, 0x00, 0x01, 0x5a, crc >> 8, crc & 0xff, 0x03]));
    const density = jiaziFrame(JIAZI.density, [2], 0x5a);
    expect(density.length).toBe(9);
    expect(hex(density.slice(0, 6))).toBe('02 1a 00 00 01 02');
  });

  it('sends the key, the challenge and the information request on connecting', () => {
    const bytes = jiaziHandshake(session);
    const frames = createJiaziReader()(bytes);
    expect(frames.map((frame) => frame.command)).toEqual([0x00, 0x31, 0x34]);
    expect(hex(frames[1].data)).toBe('11 22 33');
  });

  it('packs runs and literals so the printer unpacks the same bytes', () => {
    const data = new Uint8Array(1000);
    for (let i = 0; i < data.length; i += 1) data[i] = i % 97 < 40 ? 0 : (i * 31) & 0xff;
    const packed = jiaziPack(data);
    expect(packed.length).toBeLessThan(data.length);
    expect([...jiaziUnpack(packed)]).toEqual([...data]);
    expect(hex(jiaziPack(new Uint8Array(5)))).toBe('85 00');
    expect(hex(jiaziPack(new Uint8Array([7])))).toBe('01 07');
  });

  it('splits a picture into blocks of about 32 rows and skips white ones', () => {
    // 240 rows: 7 blocks of 34 rows, then 2 more, as the kit splits it.
    const dots = labelDots(384, 240, (x, y) => y >= 34 && x < 8);
    const frames = jiaziBitmapFrames(dots, { key: 0x5a, ack4: 0xff, ack5: 0x55 });
    // Block 0 (rows 0-33) is white and skipped; 6 more blocks and the 2-row rest.
    expect(frames.length).toBe(7);
    const first = frames[0];
    expect(first[0]).toBe(0x02);
    expect(first[1]).toBe(0x28);
    expect(hex(first.slice(5, 13))).toBe('00 00 22 00 30 00 22 00'); // x 0, y 34, 48 bytes a row, 34 rows
    const raw = (first[13] << 24) | (first[14] << 16) | (first[15] << 8) | first[16];
    const packedLength = (first[17] << 24) | (first[18] << 16) | (first[19] << 8) | first[20];
    expect(raw).toBe(48 * 34);
    expect(((first[3] << 8) | first[4])).toBe(packedLength + 16);
    expect(first[21]).toBe(0xc0);
    expect(first[22]).toBe(0x55);
    expect(first.length).toBe(packedLength + 26);
    expect(hex(first.slice(-3))).toBe('00 5b 03'); // key | 1, then 03
    expect([...jiaziUnpack(first.slice(23, 23 + packedLength))]).toEqual([...dots.black.subarray(34 * 48, 68 * 48)]);
    const last = frames.at(-1);
    expect(hex(last.slice(7, 13))).toBe('ee 00 30 00 02 00'); // y 238, 2 rows
  });

  it('prints each label as CLS, picture, picture done, PRINT copies', () => {
    const dots = labelDots(400, 200, (x, y) => (x + y) % 5 === 0);
    const pieces = buildPiecesFromDots([{ dots, count: 3 }], { widthMm: 50, heightMm: 25, options: { language: 'jiazi', gapMm: 2, darkness: 'dark' } });
    expect(pieces[0]).toMatchObject({ protocol: 'jiazi', handshake: true });
    const setup = createJiaziReader()(pieces[1].bytes);
    expect(setup.map((frame) => [frame.command, frame.data[0]])).toEqual([[0x23, 1], [0x1a, 2]]);
    const label = pieces[2].bytes;
    expect(ascii(label.slice(0, 5))).toBe('CLS\r\n');
    expect(ascii(label.slice(-11))).toBe('PRINT 3,1\r\n');
    const frames = createJiaziReader()(label.slice(5, -11));
    expect(frames.at(-1).command).toBe(0x2a);
    expect(frames.slice(0, -1).every((frame) => frame.command === 0x28)).toBe(true);
    // A 400-dot label is centred on the 384-dot head.
    expect(hex(label.slice(5 + 9, 5 + 11))).toBe('30 00');
  });

  it('feeds 100 dots after each picture on a continuous roll', () => {
    const dots = labelDots(384, 40, () => true);
    const pieces = jiaziPieces([{ dots, count: 1 }], { options: { gapMm: 0, darkness: 'normal' } }, session);
    const frames = createJiaziReader()(pieces[1].bytes);
    expect(frames[0].data[0]).toBe(0);
    expect(hex(pieces[2].bytes.slice(-10, -4))).toBe('02 26 00 00 02 00');
    expect(pieces[2].bytes.at(-4)).toBe(100);
  });
});

describe('reading the S441', () => {
  it('reads frames split across replies and checks the challenge answer', () => {
    const flow = createJiaziFlow(session);
    const ack = expectedJiaziAck(session);
    const reply = jiaziFrame(JIAZI.ackReply, ack, session.key);
    flow.feed(reply.slice(0, 4));
    expect(flow.acked).toBe(false);
    flow.feed(new Uint8Array([...reply.slice(4), ...jiaziFrame(JIAZI.creditsSet, [0x01, 0x22, 0x00, 0x04], session.key)]));
    expect(flow).toMatchObject({ acked: true, ackMatched: true, mode: 'packets', mtu: 290, room: 4 });
    flow.feed(jiaziFrame(JIAZI.creditsAdd, [0x01, 0x22, 0x00, 0x02], session.key));
    expect(flow.room).toBe(6);
    flow.feed(jiaziFrame(JIAZI.status, [0x01], session.key));
    expect(flow.problem).toBe('noPaper');
  });
});

/** A pretend S441: answers the handshake, then gives one credit back per packet. */
function fakeS441({ credits = 2, mtu = 64, answer = true } = {}) {
  const listeners = new Set();
  const writes = [];
  const say = (bytes) => setTimeout(() => listeners.forEach((listener) => listener({ channel: 'serial', bytes })), 1);
  return {
    type: 'serial',
    writes,
    write: vi.fn(async (data) => {
      writes.push(new Uint8Array(data));
      if (!answer) return;
      const frames = createJiaziReader()(data);
      if (frames.some((frame) => frame.command === JIAZI.ack)) {
        const key = frames.find((frame) => frame.command === JIAZI.setKey)?.data[0] ?? 0;
        say(jiaziFrame(JIAZI.ackReply, [0, 0, 0], key));
        say(jiaziFrame(JIAZI.creditsSet, [mtu >> 8, mtu & 0xff, 0, credits], key));
      } else if (data[0] !== 0x02 || data[1] !== JIAZI.getCache) {
        say(jiaziFrame(JIAZI.creditsAdd, [mtu >> 8, mtu & 0xff, 0, 1], 0));
      }
    }),
    onReply(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

describe('sending to the S441', () => {
  const job = () => {
    const dots = labelDots(384, 64, (x, y) => (x * y) % 7 === 0);
    return jiaziPieces([{ dots, count: 1 }], { options: { gapMm: 2, darkness: 'normal' } }, session);
  };

  it('sends nothing bigger than the printer allows, and all of it in order', async () => {
    const printer = fakeS441({ credits: 2, mtu: 64 });
    const pieces = job();
    const progress = vi.fn();
    const result = await sendJiaziJob(printer, pieces, { onProgress: progress, ackTimeoutMs: 500 });
    expect(result).toMatchObject({ acked: true, mode: 'packets' });
    const dataWrites = printer.writes.slice(1).filter((write) => !(write[0] === 0x02 && write[1] === JIAZI.getCache));
    expect(dataWrites.every((write) => write.length <= 64)).toBe(true);
    const sent = dataWrites.reduce((all, write) => [...all, ...write], []);
    const expected = pieces.slice(1).reduce((all, piece) => [...all, ...piece.bytes], []);
    expect(sent).toEqual(expected);
    expect(progress).toHaveBeenLastCalledWith(pieces.length, pieces.length);
  });

  it('still sends, in small paced packets, when the printer never answers', async () => {
    const printer = fakeS441({ answer: false });
    const pieces = job();
    const result = await sendJiaziJob(printer, pieces, { ackTimeoutMs: 20, blindPauseMs: 0 });
    expect(result).toMatchObject({ acked: false, mode: null });
    expect(printer.writes.slice(1).every((write) => write.length <= 256)).toBe(true);
  });

  it('is what sendToLabelPrinter uses for this language', async () => {
    const { sendToLabelPrinter } = await import('./labelPrinterConnection');
    const printer = fakeS441({ credits: 50, mtu: 290 });
    await sendToLabelPrinter(printer, job());
    expect(createJiaziReader()(printer.writes[0]).map((frame) => frame.command)).toEqual([0x00, 0x31, 0x34]);
  });
});

describe('recognising the S441 on a serial port', () => {
  it('picks the S441 language when the printer answers the handshake', async () => {
    const result = await probePrinter(fakeS441(), { writeTimeoutMs: 50, listenScale: 0.1 });
    expect(result).toMatchObject({ answered: true, family: 'jiazi', language: 'jiazi' });
  });
});
