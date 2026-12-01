// Reads barcodes from the camera or a photo.
//
// Chrome on Android has a built-in BarcodeDetector. Safari on iPhone does not,
// so there we load ZXing compiled to WebAssembly (the `barcode-detector`
// package). The .wasm file ships with the app instead of loading from a CDN,
// and the service worker caches it after first use, so scanning works offline.
//
// Only the camera scanner imports this file, so none of it is in the main
// bundle.
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

// The barcode kinds a shop meets: retail packs (EAN/UPC), shelf and parts
// labels (Code 128/39/93, ITF, Codabar) and QR / Data Matrix stickers.
export const SHOP_BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'itf',
  'qr_code',
  'data_matrix',
];

let detectorPromise = null;

async function createNativeDetector() {
  const Native = typeof window !== 'undefined' ? window.BarcodeDetector : undefined;
  if (typeof Native !== 'function') return null;
  try {
    const supported = await Native.getSupportedFormats();
    const formats = SHOP_BARCODE_FORMATS.filter((format) => supported.includes(format));
    // Some desktop builds expose the API with no formats at all.
    if (!formats.length || !formats.includes('ean_13')) return null;
    return { detector: new Native({ formats }), engine: 'native' };
  } catch {
    return null;
  }
}

async function createWasmDetector() {
  const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
  prepareZXingModule({
    overrides: {
      locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
    },
  });
  return { detector: new BarcodeDetector({ formats: SHOP_BARCODE_FORMATS }), engine: 'wasm' };
}

/** One shared detector for the whole app; created the first time it's asked for. */
export function getBarcodeDetector() {
  if (!detectorPromise) {
    detectorPromise = createNativeDetector()
      .then((native) => native || createWasmDetector())
      .catch((error) => {
        detectorPromise = null;
        throw error;
      });
  }
  return detectorPromise;
}

/** Codes found in a video frame, image, canvas or ImageBitmap. */
export async function readBarcodes(source) {
  const { detector } = await getBarcodeDetector();
  const results = await detector.detect(source);
  return (results || [])
    .map((result) => ({ rawValue: String(result?.rawValue ?? ''), format: result?.format || '' }))
    .filter((result) => result.rawValue.trim());
}

/** Codes found in a photo the user picked or took. */
export async function readBarcodesFromFile(file) {
  if (!file) return [];
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return await readBarcodes(bitmap);
      } finally {
        bitmap.close?.();
      }
    } catch {
      // Fall through to the <img> route below (older Safari).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Could not open the photo'));
      element.src = url;
    });
    return await readBarcodes(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}
