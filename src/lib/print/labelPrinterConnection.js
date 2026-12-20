// Talks to a label printer straight from the browser: USB (WebUSB), Bluetooth
// (Web Bluetooth) or a serial / COM port (Web Serial, which also covers
// Bluetooth printers paired on Windows). No computer driver is involved, so a
// wrong or missing driver can no longer turn labels into blank pages.
//
// Works in Chrome and Edge on computers and Android. Safari and Firefox do not
// offer these, so the dialog falls back to the print window, PDF or picture.

import {
  LPAPI_COMMANDS,
  LPAPI_PREPARE,
  LPAPI_STATUS,
  isDetongPrinter,
  lpapiFrame,
  lpapiNumber,
  lpapiQuery,
  parseLpapiReplies,
} from './labelPrinterCommands.js';

const SAVED_KEY = 'mms_label_printer';

// Bluetooth services that cheap printers use to take print data.
const BLUETOOTH_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  // More services pocket label printers use (Deli, Marklife, Phomemo-style,
  // Nordic UART). The browser hides any service not named here.
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

// The characteristic each known service takes print data on. Some printers
// also have other writable characteristics (settings, flow control) that
// swallow print data without printing, so these are tried first.
const BLUETOOTH_PRINT_CHARACTERISTICS = [
  '0000ff02-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
  '00002af1-0000-1000-8000-00805f9b34fb',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '0000fff2-0000-1000-8000-00805f9b34fb',
  '0000ae01-0000-1000-8000-00805f9b34fb',
  '0000ae3b-0000-1000-8000-00805f9b34fb',
  '0000ffe9-0000-1000-8000-00805f9b34fb',
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
];

const USB_PRINTER_CLASS = 7;

export function printerSupport() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  return {
    usb: Boolean(nav.usb?.requestDevice),
    bluetooth: Boolean(nav.bluetooth?.requestDevice),
    serial: Boolean(nav.serial?.requestPort),
  };
}

export function canPrintDirect() {
  const support = printerSupport();
  return support.usb || support.bluetooth || support.serial;
}

export function readSavedPrinter() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SAVED_KEY) || 'null');
    return saved && typeof saved === 'object' ? saved : null;
  } catch {
    return null;
  }
}

function savePrinter(info) {
  try {
    if (info) window.localStorage.setItem(SAVED_KEY, JSON.stringify(info));
    else window.localStorage.removeItem(SAVED_KEY);
  } catch {
    // Remembering the printer is optional.
  }
}

function printerError(code, cause) {
  const error = new Error(code);
  error.code = code;
  error.cause = cause;
  return error;
}

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

// ---------- USB ----------

function findUsbOut(device) {
  const interfaces = device.configuration?.interfaces || [];
  const candidates = interfaces
    .map((iface) => {
      const alternate = iface.alternate || iface.alternates?.[0];
      const out = alternate?.endpoints?.find((endpoint) => endpoint.direction === 'out' && endpoint.type === 'bulk');
      const input = alternate?.endpoints?.find((endpoint) => endpoint.direction === 'in' && endpoint.type === 'bulk');
      return out ? { iface, alternate, out, input } : null;
    })
    .filter(Boolean);
  // A printer-class interface first, then anything with a bulk out.
  return candidates.find((item) => item.alternate.interfaceClass === USB_PRINTER_CLASS) || candidates[0] || null;
}

async function openUsb(device) {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const target = findUsbOut(device);
  if (!target) throw printerError('noPrintPath');
  try {
    await device.claimInterface(target.iface.interfaceNumber);
  } catch (error) {
    // Windows' own printer driver holds the printer; the print window is the way there.
    throw printerError('usbBusy', error);
  }
  const endpoint = target.out.endpointNumber;
  const baseInfo = { type: 'usb', vendorId: device.vendorId };
  // DeTong printers lose data that arrives in big bursts: small pieces with a
  // short pause, as their own drivers send. Others take big transfers.
  const detong = isDetongPrinter(baseInfo);
  const chunk = detong ? 512 : 16 * 1024;
  const chunkPauseMs = detong ? 15 : 0;
  const talk = detong ? detongTalker(device, endpoint, target.input?.endpointNumber) : null;
  const facts = talk ? await talk.facts() : {};
  return {
    type: 'usb',
    name: device.productName || 'USB printer',
    async write(bytes) {
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        const result = await device.transferOut(endpoint, bytes.subarray(offset, offset + chunk));
        if (result.status !== 'ok') throw printerError('sendFailed');
        if (chunkPauseMs) await wait(chunkPauseMs);
      }
    },
    // DeTong only: the exchange their SDK does before printing. Throws when
    // the printer says it can't print (no paper, cover open…).
    ...(talk ? { prepare: () => talk.prepare(), check: () => talk.check() } : {}),
    async close() {
      try {
        await device.releaseInterface(target.iface.interfaceNumber);
        await device.close();
      } catch {
        // Already gone.
      }
    },
    info: {
      type: 'usb',
      name: device.productName || 'USB printer',
      vendorId: device.vendorId,
      productId: device.productId,
      serialNumber: device.serialNumber || '',
      ...(facts.headDots ? { headDots: facts.headDots } : {}),
      ...(facts.dpi ? { dpi: facts.dpi } : {}),
    },
  };
}

/**
 * Talks with a DeTong printer in its own LPAPI over USB: asks questions and
 * reads the answers. Never waits more than a moment for a reply.
 */
function detongTalker(device, outEndpoint, inEndpoint) {
  let pendingRead = null;
  let buffered = [];

  const send = (bytes) => device.transferOut(outEndpoint, bytes);

  // One read is kept open across tries, so a late answer is never lost.
  async function readReplies(timeoutMs) {
    if (!inEndpoint) return [];
    if (!pendingRead) pendingRead = device.transferIn(inEndpoint, 512).catch(() => null);
    const result = await Promise.race([pendingRead, wait(timeoutMs).then(() => 'timeout')]);
    if (result === 'timeout') return [];
    pendingRead = null;
    if (!result || result.status !== 'ok' || !result.data) return [];
    const bytes = new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength);
    return parseLpapiReplies(bytes);
  }

  async function ask(command, data = [], timeoutMs = 1200) {
    try {
      await send(data.length ? lpapiFrame(command, data) : lpapiQuery(command));
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const hit = buffered.find((reply) => reply.command === command);
        if (hit) {
          buffered = buffered.filter((reply) => reply !== hit);
          return hit.data;
        }
        buffered.push(...(await readReplies(Math.max(50, deadline - Date.now()))));
      }
    } catch {
      // No answer: the caller decides what to assume.
    }
    return null;
  }

  async function status() {
    const reply = await ask(LPAPI_COMMANDS.printable);
    if (!reply?.length) return { code: null, ok: true, answered: false };
    const code = reply[0];
    return { code, ok: !LPAPI_STATUS[code] && code < 32, problem: LPAPI_STATUS[code] || (code >= 32 ? 'notReady' : ''), answered: true };
  }

  return {
    async facts() {
      const width = await ask(LPAPI_COMMANDS.headWidth);
      const dpi = await ask(LPAPI_COMMANDS.dpi);
      const headDots = width?.length ? lpapiNumber(width, 2) : 0;
      const dotsPerInch = dpi?.length ? lpapiNumber(dpi, 2) : 0;
      return {
        headDots: headDots >= 96 && headDots <= 2400 ? headDots : 0,
        dpi: dotsPerInch >= 100 && dotsPerInch <= 600 ? dotsPerInch : 0,
      };
    },
    async prepare() {
      for (const [command, data] of LPAPI_PREPARE) {
        await send(lpapiFrame(command, data));
        await wait(20);
      }
      const state = await status();
      if (!state.ok) throw printerError(state.problem || 'notReady');
      return state;
    },
    async check() {
      const facts = await this.facts();
      const version = await ask(LPAPI_COMMANDS.softwareVersion);
      const state = await status();
      return {
        ...facts,
        version: version?.length ? new TextDecoder().decode(version).replace(/[^\x20-\x7e]/g, '').trim() : '',
        status: state,
      };
    },
  };
}

// ---------- Bluetooth ----------

async function findBluetoothWriter(server) {
  const services = await server.getPrimaryServices().catch(() => []);
  const all = [];
  for (const service of services) {
    all.push(...(await service.getCharacteristics().catch(() => [])));
  }
  const canWrite = (characteristic) => characteristic.properties.writeWithoutResponse || characteristic.properties.write;
  for (const uuid of BLUETOOTH_PRINT_CHARACTERISTICS) {
    const known = all.find((characteristic) => characteristic.uuid === uuid && canWrite(characteristic));
    if (known) return known;
  }
  // Unknown printer: the first writable characteristic, as before.
  for (const service of services) {
    const characteristics = await service.getCharacteristics().catch(() => []);
    const writable = characteristics.find(
      (characteristic) => characteristic.properties.writeWithoutResponse || characteristic.properties.write,
    );
    if (writable) return writable;
  }
  return null;
}

async function listenToBluetoothReplies(service) {
  if (!service?.getCharacteristics) return;
  const characteristics = await service.getCharacteristics().catch(() => []);
  let started = false;
  for (const characteristic of characteristics) {
    if (!characteristic.properties.notify && !characteristic.properties.indicate) continue;
    try {
      await characteristic.startNotifications();
      started = true;
    } catch {
      // Replies are a nice-to-have.
    }
  }
  // These printers need a moment after replies are switched on.
  if (started) await wait(300);
}

async function openBluetooth(device) {
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const characteristic = await findBluetoothWriter(server);
  if (!characteristic) throw printerError('noPrintPath');
  const withResponse = Boolean(characteristic.properties.write);
  // Pocket printers (Deli, Marklife) only start taking data once their replies
  // are switched on. Printers without replies are not affected.
  await listenToBluetoothReplies(characteristic.service);
  return {
    type: 'bluetooth',
    name: device.name || 'Bluetooth printer',
    // `packetBytes` / `packetPauseMs` let a print job ask for smaller, slower packets.
    async write(bytes, { packetBytes = 0, packetPauseMs = 0 } = {}) {
      // Small pieces: cheap printers have tiny buffers and lose data if rushed.
      const normal = withResponse ? 180 : 100;
      const chunk = packetBytes > 0 ? Math.min(packetBytes, normal) : normal;
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        const piece = bytes.slice(offset, offset + chunk);
        if (!device.gatt.connected) throw printerError('disconnected');
        if (withResponse && characteristic.writeValueWithResponse) await characteristic.writeValueWithResponse(piece);
        else if (characteristic.writeValueWithoutResponse) {
          await characteristic.writeValueWithoutResponse(piece);
          await wait(Math.max(12, packetPauseMs));
        } else await characteristic.writeValue(piece);
        if (withResponse && packetPauseMs) await wait(packetPauseMs);
      }
    },
    async close() {
      try {
        device.gatt.disconnect();
      } catch {
        // Already gone.
      }
    },
    info: { type: 'bluetooth', name: device.name || 'Bluetooth printer', id: device.id },
  };
}

// ---------- Serial ----------

async function openSerial(port) {
  if (!port.writable) await port.open({ baudRate: 9600 });
  const details = port.getInfo?.() || {};
  const name = details.bluetoothServiceClassId ? 'Bluetooth printer (COM)' : 'Serial printer';
  return {
    type: 'serial',
    name,
    async write(bytes) {
      const writer = port.writable.getWriter();
      try {
        const chunk = 4096;
        for (let offset = 0; offset < bytes.length; offset += chunk) {
          await writer.write(bytes.subarray(offset, offset + chunk));
        }
      } finally {
        writer.releaseLock();
      }
    },
    async close() {
      try {
        await port.close();
      } catch {
        // Already gone.
      }
    },
    info: { type: 'serial', name, usbVendorId: details.usbVendorId || 0, usbProductId: details.usbProductId || 0 },
  };
}

// ---------- Public ----------

/**
 * Asks the person to pick a printer. Must run straight from a click.
 * `type` is 'usb', 'bluetooth' or 'serial'.
 */
export async function connectLabelPrinter(type) {
  let connection;
  try {
    if (type === 'usb') {
      const device = await navigator.usb.requestDevice({ filters: [{ classCode: USB_PRINTER_CLASS }] });
      connection = await openUsb(device);
    } else if (type === 'bluetooth') {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLUETOOTH_SERVICES,
      });
      connection = await openBluetooth(device);
    } else if (type === 'serial') {
      const port = await navigator.serial.requestPort();
      connection = await openSerial(port);
    } else {
      throw printerError('notSupported');
    }
  } catch (error) {
    // Closing the picker is not a failure.
    if (error?.name === 'NotFoundError' || error?.name === 'AbortError') return null;
    throw error?.code ? error : printerError('connectFailed', error);
  }
  savePrinter(connection.info);
  return connection;
}

/**
 * Reconnects to the printer used last time without asking, when the browser
 * still allows it (USB and serial do; Bluetooth needs a tap each visit).
 */
export async function reconnectLabelPrinter() {
  const saved = readSavedPrinter();
  if (!saved) return null;
  try {
    if (saved.type === 'usb' && navigator.usb?.getDevices) {
      const devices = await navigator.usb.getDevices();
      for (const device of devices) {
        if (device.vendorId === saved.vendorId && device.productId === saved.productId
          && (device.serialNumber || '') === (saved.serialNumber || '')) {
          return await openUsb(device);
        }
      }
    }
    if (saved.type === 'serial' && navigator.serial?.getPorts) {
      const ports = await navigator.serial.getPorts();
      const port = ports.find((item) => {
        const details = item.getInfo?.() || {};
        return (details.usbVendorId || 0) === (saved.usbVendorId || 0)
          && (details.usbProductId || 0) === (saved.usbProductId || 0);
      });
      if (port) return await openSerial(port);
    }
    if (saved.type === 'bluetooth' && navigator.bluetooth?.getDevices) {
      const devices = await navigator.bluetooth.getDevices();
      const device = devices.find((item) => item.id === saved.id);
      if (device) return await openBluetooth(device);
    }
  } catch {
    // Unplugged or switched off: the person can connect again.
  }
  return null;
}

export async function forgetLabelPrinter(connection) {
  savePrinter(null);
  await connection?.close?.();
}

/**
 * Sends a print job to a connected printer. `job` is a block of bytes or a
 * list of `{ bytes, pauseMs }` pieces, sent in order with a wait after each
 * so a slow printer keeps up. `onProgress(sent, total)` is told after each.
 */
export async function sendToLabelPrinter(connection, job, { onProgress, prepare = false } = {}) {
  if (!connection) throw printerError('notConnected');
  const pieces = job instanceof Uint8Array ? [{ bytes: job, pauseMs: 0 }] : job;
  try {
    if (prepare && connection.prepare) await connection.prepare();
    for (let index = 0; index < pieces.length; index += 1) {
      const { bytes, pauseMs, packetBytes, packetPauseMs } = pieces[index];
      if (packetBytes || packetPauseMs) await connection.write(bytes, { packetBytes, packetPauseMs });
      else await connection.write(bytes);
      onProgress?.(index + 1, pieces.length);
      if (pauseMs > 0 && index < pieces.length - 1) await wait(pauseMs);
    }
  } catch (error) {
    throw error?.code ? error : printerError('sendFailed', error);
  }
}
