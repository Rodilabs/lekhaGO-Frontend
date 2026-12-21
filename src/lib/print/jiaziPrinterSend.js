// Sends a Deli S441 (Printy Bunny, CPrinterSdk) job the way the app does:
// handshake first, then every byte only while the printer says it has room.
// See jiaziPrinterCommands.js for the commands themselves.

import { JIAZI, createJiaziFlow, jiaziFrame } from './jiaziPrinterCommands.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function printerError(code, cause) {
  const error = new Error(code);
  error.code = code;
  error.cause = cause;
  return error;
}

async function until(test, timeoutMs, stepMs = 10) {
  const end = Date.now() + timeoutMs;
  while (!test()) {
    if (Date.now() >= end) return false;
    await wait(stepMs);
  }
  return true;
}

/**
 * Sends jiaziPieces() / jiaziFeedPieces() to a connection that has
 * `write(bytes)` and `onReply(listener)`. Resolves to what was learned:
 * `{ acked, ackMatched, mode, information }`.
 */
export async function sendJiaziJob(connection, pieces, {
  onProgress,
  ackTimeoutMs = 3000,
  roomTimeoutMs = 15000,
  // Used only when the printer never says how much room it has.
  blindPacketBytes = 256,
  blindPauseMs = 30,
} = {}) {
  const handshake = pieces.find((piece) => piece.handshake);
  const flow = createJiaziFlow(handshake?.session);
  const stop = connection.onReply?.((reply) => flow.feed(reply?.bytes));
  const key = handshake?.session?.key ?? 0;
  const askForRoom = () => connection.write(jiaziFrame(JIAZI.getCache, [0], key)).catch(() => {});

  const sendWithRoom = async (bytes) => {
    let offset = 0;
    while (offset < bytes.length) {
      if (flow.problem) throw printerError(flow.problem);
      if (flow.mode) {
        if (flow.room <= 0) {
          // Waiting for room: ask once a second, as a stalled printer may have missed telling us.
          const end = Date.now() + roomTimeoutMs;
          while (flow.room <= 0) {
            if (Date.now() >= end) throw printerError('notReady');
            await askForRoom();
            await until(() => flow.room > 0 || Boolean(flow.problem), 1000);
            if (flow.problem) throw printerError(flow.problem);
          }
        }
        let size;
        if (flow.mode === 'packets') {
          size = Math.min(flow.mtu, bytes.length - offset);
          flow.room -= 1;
        } else {
          size = Math.min(flow.mtu, flow.room, bytes.length - offset);
          flow.room -= size;
        }
        await connection.write(bytes.subarray(offset, offset + size));
        offset += size;
      } else {
        const size = Math.min(blindPacketBytes, bytes.length - offset);
        await connection.write(bytes.subarray(offset, offset + size));
        offset += size;
        await wait(blindPauseMs);
      }
    }
  };

  try {
    let done = 0;
    for (const piece of pieces) {
      if (piece.handshake) {
        await connection.write(piece.bytes);
        await until(() => flow.acked, ackTimeoutMs);
        // The printer normally says how much it can take right after the challenge.
        if (!flow.mode) {
          await askForRoom();
          await until(() => Boolean(flow.mode), 1000);
        }
      } else {
        await sendWithRoom(piece.bytes);
        if (piece.pauseMs > 0 && done < pieces.length - 1) await wait(flow.mode ? Math.min(piece.pauseMs, 200) : piece.pauseMs);
      }
      done += 1;
      onProgress?.(done, pieces.length);
    }
    return { acked: flow.acked, ackMatched: flow.ackMatched, mode: flow.mode, information: flow.information, heard: flow.heard };
  } catch (error) {
    throw error?.code ? error : printerError('sendFailed', error);
  } finally {
    stop?.();
  }
}
