// Talks to a label printer straight from the browser: USB (WebUSB), Bluetooth
// (Web Bluetooth) or a serial / COM port (Web Serial, which also covers
// Bluetooth printers paired on Windows). No computer driver is involved, so a
// wrong or missing driver can no longer turn labels into blank pages.
//
// Works in Chrome and Edge on computers and Android. Safari and Firefox do not
// offer these, so the dialog falls back to the print window, PDF or picture.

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
      return out ? { iface, alternate, out } : null;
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
  return {
    type: 'usb',
    name: device.productName || 'USB printer',
    async write(bytes) {
      const chunk = 16 * 1024;
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        const result = await device.transferOut(endpoint, bytes.subarray(offset, offset + chunk));
        if (result.status !== 'ok') throw printerError('sendFailed');
      }
    },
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
    },
  };
}

// ---------- Bluetooth ----------

async function findBluetoothWriter(server) {
  const services = await server.getPrimaryServices().catch(() => []);
  for (const service of services) {
    const characteristics = await service.getCharacteristics().catch(() => []);
    const writable = characteristics.find(
      (characteristic) => characteristic.properties.writeWithoutResponse || characteristic.properties.write,
    );
    if (writable) return writable;
  }
  return null;
}

async function openBluetooth(device) {
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const characteristic = await findBluetoothWriter(server);
  if (!characteristic) throw printerError('noPrintPath');
  const withResponse = Boolean(characteristic.properties.write);
  return {
    type: 'bluetooth',
    name: device.name || 'Bluetooth printer',
    async write(bytes) {
      // Small pieces: cheap printers have tiny buffers and lose data if rushed.
      const chunk = withResponse ? 180 : 100;
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        const piece = bytes.slice(offset, offset + chunk);
        if (!device.gatt.connected) throw printerError('disconnected');
        if (withResponse && characteristic.writeValueWithResponse) await characteristic.writeValueWithResponse(piece);
        else if (characteristic.writeValueWithoutResponse) {
          await characteristic.writeValueWithoutResponse(piece);
          await wait(12);
        } else await characteristic.writeValue(piece);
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
export async function sendToLabelPrinter(connection, job, { onProgress } = {}) {
  if (!connection) throw printerError('notConnected');
  const pieces = job instanceof Uint8Array ? [{ bytes: job, pauseMs: 0 }] : job;
  try {
    for (let index = 0; index < pieces.length; index += 1) {
      const { bytes, pauseMs } = pieces[index];
      await connection.write(bytes);
      onProgress?.(index + 1, pieces.length);
      if (pauseMs > 0 && index < pieces.length - 1) await wait(pauseMs);
    }
  } catch (error) {
    throw error?.code ? error : printerError('sendFailed', error);
  }
}
