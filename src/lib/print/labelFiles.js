// Label files with no library: a PDF whose pages are exactly the label size,
// and PNGs that carry the printer's dpi so apps size them correctly.

const encoder = new TextEncoder();
const PT_PER_MM = 72 / 25.4;

function pt(mm) {
  return Number((mm * PT_PER_MM).toFixed(3));
}

/** zlib-compresses bytes when the browser can; otherwise returns null. */
export async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Builds a PDF. `images` are 1-bit pictures `{ width, height, bits }`
 * (1 = white, rows padded to whole bytes). Each page is
 * `{ width, height, placements: [{ image, x, y, w, h }] }` in mm from the
 * top-left. An image used on many pages is stored once, so 500 copies of a
 * label cost almost nothing.
 */
export async function buildLabelsPdf({ images, pages, title = 'Barcode labels' }) {
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const startObject = (id) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
  };

  // 1 catalog, 2 page tree, 3 info, then images, then page + content pairs.
  const firstImageId = 4;
  const firstPageId = firstImageId + images.length;
  const pageIds = pages.map((_, index) => firstPageId + index * 2);
  const objectCount = firstPageId + pages.length * 2 - 1;

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  startObject(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  startObject(2);
  push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  startObject(3);
  const safeTitle = String(title).replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '');
  push(`<< /Title (${safeTitle}) /Producer (ManageMyShop) >>\nendobj\n`);

  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    const packed = await deflate(image.bits);
    const data = packed || image.bits;
    startObject(firstImageId + index);
    push(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Interpolate false${
        packed ? ' /Filter /FlateDecode' : ''
      } /Length ${data.length} >>\nstream\n`,
    );
    push(data);
    push('\nendstream\nendobj\n');
  }

  pages.forEach((page, index) => {
    const pageId = pageIds[index];
    const used = [...new Set(page.placements.map((placement) => placement.image))];
    const xObjects = used.map((imageIndex) => `/Im${imageIndex} ${firstImageId + imageIndex} 0 R`).join(' ');
    const pageHeight = pt(page.height);
    const content = page.placements
      .map(({ image, x, y, w, h }) => `q ${pt(w)} 0 0 ${pt(h)} ${pt(x)} ${Number((pageHeight - pt(y) - pt(h)).toFixed(3))} cm /Im${image} Do Q`)
      .join('\n');
    const contentBytes = encoder.encode(content);

    startObject(pageId);
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(page.width)} ${pageHeight}] /Resources << /XObject << ${xObjects} >> >> /Contents ${pageId + 1} 0 R >>\nendobj\n`,
    );
    startObject(pageId + 1);
    push(`<< /Length ${contentBytes.length} >>\nstream\n`);
    push(contentBytes);
    push('\nendstream\nendobj\n');
  });

  const xrefAt = length;
  let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objectCount; id += 1) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, at);
    at += chunk.length;
  });
  return out;
}

let crcTable;
export function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Adds a pHYs chunk to a PNG so it says its dpi. Label apps and image viewers
 * then print it at the true label size instead of guessing.
 */
export function setPngDpi(pngBytes, dpi) {
  const bytes = new Uint8Array(pngBytes);
  const ihdrEnd = 8 + 8 + 13 + 4; // signature, IHDR header, IHDR data, CRC
  if (bytes.length < ihdrEnd || bytes[12] !== 0x49 || bytes[13] !== 0x48) return bytes;
  const perMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set(encoder.encode('pHYs'), 4);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(bytes.length + chunk.length);
  out.set(bytes.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(bytes.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

export function safeFileName(text) {
  return String(text || 'label')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'label';
}

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Whether this device can hand files to another app (phones, mostly). */
export function canShareFiles(files) {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files });
  } catch {
    return false;
  }
}

/** Opens the phone's share sheet with the files. Resolves false if the person backed out. */
export async function shareFiles(files, title) {
  try {
    await navigator.share({ files, title });
    return true;
  } catch {
    return false;
  }
}
