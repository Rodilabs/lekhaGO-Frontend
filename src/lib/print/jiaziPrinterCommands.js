// The Deli S441 ("Ethereal") and its AZ5004 twin, as the Printy Bunny app
// drives them. Read from the app itself (com.fyhd.deliprint 1.0.8), which
// prints to these models with the "CPrinterSdk" kit (com.zhifujiwen.jiaziisdk):
//
// - Classic Bluetooth serial (SPP, UUID 1101) only. Never BLE.
// - Right after connecting: a random checksum key, a random "ACK" challenge
//   and an information request. The printer answers the challenge (0x32) and
//   says how much data it can take (0x2F / 0x36 / 0x37 / 0x38).
// - Commands are framed: 02, command, 00, length (2 bytes), data,
//   (key OR CRC-16/MODBUS of the data) as 2 bytes, 03.
// - A label is: "CLS\r\n", the picture as blocks of about 32 rows packed
//   with run-length coding (command 0x28), "picture done" (0x2A), then
//   "PRINT copies,1\r\n". Paper type (0x23) and darkness (0x1A) go first.
// - Data only goes out while the printer has room: either a byte budget
//   (MTU x credits) or one credit per packet of up to MTU bytes.
//
// None of the earlier pocket-printer languages did the handshake or the
// framing, which is why the S441 took the data and printed nothing.

const encoder = new TextEncoder();

export const JIAZI_HEAD_DOTS = 384;

export const JIAZI = {
  setKey: 0x00,
  density: 0x1a,
  paperType: 0x23,
  feedLines: 0x26,
  bitmap: 0x28,
  bitmapEnd: 0x2a,
  getCache: 0x2e,
  ack: 0x31,
  getInformation: 0x34,
  // Replies
  ackReply: 0x32,
  status: 0x12,
  cacheBytes: 0x2f,
  creditsSet: 0x36,
  creditsAdd: 0x37,
  cacheBytes2: 0x38,
  information: 0x35,
};

const DENSITY = { light: 0, normal: 1, dark: 2 };

function joinBytes(parts) {
  const chunks = parts.map((part) => (typeof part === 'string' ? encoder.encode(part) : part));
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, offset);
    offset += chunk.length;
  });
  return out;
}

/** CRC-16/MODBUS, as the kit's table version computes it. */
export function crc16Modbus(data) {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc & 0xffff;
}

/** One framed command: 02 cmd 00 len(2) data (key|crc)(2) 03. */
export function jiaziFrame(command, data, key) {
  const payload = data instanceof Uint8Array ? data : new Uint8Array(data);
  const check = ((key & 0xff) | crc16Modbus(payload)) & 0xffff;
  return joinBytes([
    new Uint8Array([0x02, command, 0x00, (payload.length >> 8) & 0xff, payload.length & 0xff]),
    payload,
    new Uint8Array([(check >> 8) & 0xff, check & 0xff, 0x03]),
  ]);
}

/**
 * Run-length coding the printer unpacks: a byte n under 0x80 is followed by
 * n bytes to copy; 0x80 | n is followed by one byte to repeat n times.
 * Runs of 3 or more are repeated, as the kit does.
 */
export function jiaziPack(data) {
  const out = [];
  let literal = [];
  const flush = () => {
    if (!literal.length) return;
    out.push(literal.length, ...literal);
    literal = [];
  };
  let i = 0;
  while (i < data.length) {
    let run = 1;
    while (i + run < data.length && data[i + run] === data[i] && run < 127) run += 1;
    if (run >= 3) {
      flush();
      out.push(0x80 | run, data[i]);
      i += run;
    } else {
      for (let k = 0; k < run; k += 1) {
        literal.push(data[i]);
        if (literal.length === 127) flush();
      }
      i += run;
    }
  }
  flush();
  return new Uint8Array(out);
}

/** The opposite of jiaziPack, for tests. */
export function jiaziUnpack(data) {
  const out = [];
  let i = 0;
  while (i < data.length) {
    const head = data[i];
    if (head & 0x80) {
      for (let k = 0; k < (head & 0x7f); k += 1) out.push(data[i + 1]);
      i += 2;
    } else {
      out.push(...data.subarray(i + 1, i + 1 + head));
      i += 1 + head;
    }
  }
  return new Uint8Array(out);
}

const le16 = (value) => [value & 0xff, (value >> 8) & 0xff];
const be32 = (value) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

function bitmapBlock(dots, top, rows, { x, key, ack4, ack5 }) {
  const raw = dots.black.subarray(top * dots.rowBytes, (top + rows) * dots.rowBytes);
  if (!raw.some((byte) => byte !== 0)) return null; // All white: the kit skips it.
  const packed = jiaziPack(raw);
  const length = packed.length + 16;
  // This frame ends with (key | 1), not a CRC, exactly as the kit sends it.
  const tail = ((key & 0xff) | 1) & 0xffff;
  return joinBytes([
    new Uint8Array([
      0x02, JIAZI.bitmap, 0x00, (length >> 8) & 0xff, length & 0xff,
      ...le16(x), ...le16(top), ...le16(dots.rowBytes), ...le16(rows),
      ...be32(raw.length), ...be32(packed.length),
      ack4 & 0xc0, ack5 & 0xff,
    ]),
    packed,
    new Uint8Array([(tail >> 8) & 0xff, tail & 0xff, 0x03]),
  ]);
}

/** A label picture as the kit splits it: about 32 rows a block, then the rest. */
export function jiaziBitmapFrames(dots, { x = 0, key = 0, ack4 = 0, ack5 = 0 } = {}) {
  const blocks = dots.height <= 32 ? 1 : Math.floor(dots.height / 32);
  const rowsPer = Math.floor(dots.height / blocks);
  const rest = dots.height % blocks;
  const frames = [];
  for (let block = 0; block < blocks; block += 1) {
    const frame = bitmapBlock(dots, block * rowsPer, rowsPer, { x, key, ack4, ack5 });
    if (frame) frames.push(frame);
  }
  if (rest) {
    const frame = bitmapBlock(dots, rowsPer * blocks, rest, { x, key, ack4, ack5 });
    if (frame) frames.push(frame);
  }
  return frames;
}

const randomByte = () => Math.floor(Math.random() * 255);

/** The key and challenge for one job; random, as the kit picks them. */
export function newJiaziSession(random = randomByte) {
  return { key: random() & 0xff, ack: [random(), random(), random(), random(), random()].map((value) => value & 0xff) };
}

/** Key, challenge and information request, sent straight after connecting. */
export function jiaziHandshake({ key, ack }) {
  return joinBytes([
    jiaziFrame(JIAZI.setKey, [key], key),
    jiaziFrame(JIAZI.ack, [ack[0], ack[1], ack[2]], key),
    jiaziFrame(JIAZI.getInformation, [0], key),
  ]);
}

/** What the printer must answer to the challenge. */
export function expectedJiaziAck({ key, ack }) {
  return [((ack[0] & 42) | key) & 0xff, ((ack[1] | 201) & key) & 0xff, (key | ack[2] | 222) & 0xff];
}

/**
 * The print job as pieces for sendToLabelPrinter. The first piece is the
 * handshake; the rest go out only as fast as the printer says it has room.
 * Labels with a gap use label paper (the printer stops at each gap); a
 * continuous roll feeds 100 dots after each picture, as the app does.
 */
export function jiaziPieces(items, { options }, session = newJiaziSession()) {
  const { key, ack } = session;
  const gapStock = options.gapMm > 0;
  const pieces = [{ protocol: 'jiazi', handshake: true, session, bytes: jiaziHandshake(session), pauseMs: 0 }];
  pieces.push({
    protocol: 'jiazi',
    bytes: joinBytes([
      jiaziFrame(JIAZI.paperType, [gapStock ? 1 : 0], key),
      jiaziFrame(JIAZI.density, [DENSITY[options.darkness] ?? 1], key),
    ]),
    pauseMs: 100,
  });
  items.forEach(({ dots, count }) => {
    const x = Math.max(0, Math.floor((JIAZI_HEAD_DOTS - dots.width) / 2));
    pieces.push({
      protocol: 'jiazi',
      bytes: joinBytes([
        'CLS\r\n',
        ...jiaziBitmapFrames(dots, { x, key, ack4: ack[3], ack5: ack[4] }),
        jiaziFrame(JIAZI.bitmapEnd, [0], key),
        `PRINT ${Math.max(1, Math.floor(count))},1\r\n`,
        gapStock ? new Uint8Array(0) : jiaziFrame(JIAZI.feedLines, [0, 100], key),
      ]),
      // Time for the labels to come out before the next picture.
      pauseMs: Math.max(300, Math.round(dots.height * 3 * Math.max(1, Math.floor(count)))),
    });
  });
  return pieces;
}

/** A tiny job that only feeds 80 dots of paper, for the feed test. */
export function jiaziFeedPieces(session = newJiaziSession()) {
  return [
    { protocol: 'jiazi', handshake: true, session, bytes: jiaziHandshake(session), pauseMs: 0 },
    { protocol: 'jiazi', bytes: jiaziFrame(JIAZI.feedLines, [0, 80], session.key), pauseMs: 0 },
  ];
}

// ---------- Reading what the printer says ----------

/** Splits a stream of replies into frames: `{ command, data }`. Keeps leftovers. */
export function createJiaziReader() {
  let buffer = new Uint8Array(0);
  return (bytes) => {
    buffer = joinBytes([buffer, bytes]);
    const frames = [];
    let i = 0;
    while (i < buffer.length) {
      if (buffer[i] !== 0x02) {
        i += 1;
        continue;
      }
      if (buffer.length - i < 5) break;
      const length = (buffer[i + 3] << 8) | buffer[i + 4];
      const total = length + 8;
      if (buffer.length - i < total) break;
      if (buffer[i + total - 1] !== 0x03) {
        i += 1;
        continue;
      }
      frames.push({ command: buffer[i + 1], data: buffer.slice(i + 5, i + 5 + length) });
      i += total;
    }
    buffer = buffer.slice(i);
    // A frame never gets this big; drop junk so the buffer cannot grow forever.
    if (buffer.length > 16384) buffer = new Uint8Array(0);
    return frames;
  };
}

const be16 = (data, at) => ((data[at] << 8) | data[at + 1]) & 0xffff;

/**
 * Tracks the printer's answers during a job: whether it took the challenge,
 * how much room it has, and any problem it reports.
 */
export function createJiaziFlow(session) {
  const state = {
    acked: false,
    ackMatched: false,
    mode: null, // 'bytes' (MTU x credits budget), 'packets' (one credit per packet) or null (never said)
    mtu: 0,
    room: 0,
    problem: '',
    information: '',
    heard: false,
  };
  const read = createJiaziReader();
  const expected = session ? expectedJiaziAck(session) : null;
  state.feed = (bytes) => {
    if (bytes?.length) state.heard = true;
    read(bytes).forEach(({ command, data }) => {
      if (command === JIAZI.ackReply) {
        state.acked = true;
        state.ackMatched = Boolean(expected) && expected.every((value, index) => data[index] === value);
      } else if ((command === JIAZI.cacheBytes || command === JIAZI.cacheBytes2) && data.length >= 4) {
        state.mode = 'bytes';
        state.mtu = be16(data, 0) || 1024;
        state.room = state.mtu * be16(data, 2);
      } else if (command === JIAZI.creditsSet && data.length >= 4) {
        state.mode = 'packets';
        state.mtu = be16(data, 0) || 290;
        state.room = be16(data, 2);
      } else if (command === JIAZI.creditsAdd && data.length >= 4) {
        state.mode = 'packets';
        state.mtu = be16(data, 0) || state.mtu || 290;
        state.room += be16(data, 2);
      } else if (command === JIAZI.status && data.length >= 1) {
        const bits = data[0];
        if (bits & 0x01) state.problem = 'noPaper';
        else if (bits & 0x08) state.problem = 'coverOpen';
        else if (bits & 0x02) state.problem = 'notReady';
        else state.problem = '';
      } else if (command === JIAZI.information) {
        state.information = new TextDecoder().decode(data).replace(/[^\x20-\x7e|]/g, '');
      }
    });
  };
  return state;
}
