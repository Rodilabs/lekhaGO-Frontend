// Draws a barcode label as a black-and-white picture at the printer's own
// resolution, the way label software does it:
//
// - one pixel is one printer dot (203 dpi for most label printers), so the
//   printer never has to scale the picture;
// - every bar is a whole number of dots wide, so bars stay sharp and scan;
// - text shrinks to fit, so nothing is cut off on small labels;
// - no grey: thermal heads print only black or white.
//
// The same picture is used for the preview, the PNG, the PDF and printing,
// so what you see is what comes out of the printer.

import { barcodeModules, barcodeSymbology } from '../inventory/barcodeSvg.js';

export const MM_PER_INCH = 25.4;
export const QUIET_MODULES = 10;
// Below this a bar is too thin for most scanners to read reliably.
export const MIN_MODULE_MM = 0.19;

const FONT_STACK = 'ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", Arial, sans-serif';
const MONO_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

export const TEXT_SIZES = { small: 0.82, normal: 1, large: 1.22 };

export function mmToDots(mm, dpi) {
  return Math.round((Number(mm) / MM_PER_INCH) * dpi);
}

export function dotsToMm(dots, dpi) {
  return (dots / dpi) * MM_PER_INCH;
}

/**
 * Where the bars go: the widest whole-dot bar that fits, centred, with quiet
 * zones on both sides. `tooTight` means bars are thinner than scanners like.
 */
export function fitBarcode(moduleCount, widthDots, dpi, quietModules = QUIET_MODULES) {
  const total = moduleCount + quietModules * 2;
  let quiet = quietModules;
  let moduleDots = Math.floor(widthDots / total);
  if (moduleDots < 1) {
    // Give up some quiet zone before giving up the code.
    quiet = Math.max(2, Math.floor((widthDots - moduleCount) / 2));
    moduleDots = 1;
  }
  const barsWidth = moduleCount * moduleDots;
  const left = Math.max(0, Math.floor((widthDots - barsWidth) / 2));
  return {
    moduleDots,
    quiet,
    left,
    barsWidth,
    fits: barsWidth <= widthDots,
    tooTight: dotsToMm(moduleDots, dpi) < MIN_MODULE_MM || moduleCount + quiet * 2 > widthDots,
  };
}

/**
 * Font sizes (mm) for a label of this height, before shrinking to fit.
 * The price is the large line — a price-only label was coming out too small
 * to read next to barcodes from other apps.
 */
export function baseFontSizesMm(heightMm, textScale = 1) {
  const height = Number(heightMm) || 0;
  return {
    name: Math.min(4, Math.max(2.1, height * 0.13)) * textScale,
    code: Math.min(3, Math.max(1.8, height * 0.1)) * textScale,
    price: Math.min(height * 0.34, Math.max(3.6, height * 0.26)) * textScale,
  };
}

function clipWithEllipsis(ctx, text, maxWidth) {
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) clipped = clipped.slice(0, -1);
  return `${clipped.trimEnd()}…`;
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  let index = 0;
  for (; index < words.length; index += 1) {
    const candidate = current ? `${current} ${words[index]}` : words[index];
    if (!current || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (lines.length === maxLines - 1) {
      break;
    } else {
      lines.push(current);
      current = words[index];
    }
  }
  if (current) lines.push(current);
  const cutShort = index < words.length;
  return lines.map((line, lineIndex) => {
    const isLast = lineIndex === lines.length - 1;
    if ((isLast && cutShort) || ctx.measureText(line).width > maxWidth) return clipWithEllipsis(ctx, line, maxWidth);
    return line;
  });
}

function fitSingleLine(ctx, text, maxWidth, font, startPx, minPx) {
  let px = startPx;
  ctx.font = font(px);
  while (px > minPx && ctx.measureText(text).width > maxWidth) {
    px -= 1;
    ctx.font = font(px);
  }
  return px;
}

/**
 * Turns anti-aliased grey into pure black or white, as the print head will.
 * 170 keeps the body of a letter (a lower cut was turning small text white).
 */
function toBlackAndWhite(ctx, width, height, threshold = 170) {
  const image = ctx.getImageData(0, 0, width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const value = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < threshold ? 0 : 255;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function paintText(ctx, text, x, y, fontPx) {
  // A light stroke keeps the letter after grey is turned into black or white.
  // Without it, small text becomes a few grey pixels and disappears.
  ctx.lineWidth = Math.max(1, Math.round(fontPx * 0.06));
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/**
 * Draws one label. `layout` is `{ width, height }` in mm; options:
 * `dpi`, `rotate` (quarter turn for printers that feed sideways),
 * `textScale`, `pixelScale` (extra pixels per printer dot, so text stays
 * readable in a PNG) and `show: { name, code, price }`.
 * Returns `{ canvas, warnings }`; warnings are 'tightBars' or 'noRoomForBars'.
 * Bar positions stay on the printer's dot grid. Only the picture is finer.
 */
export function renderLabelCanvas(entry, layout, { dpi = 203, rotate = false, textScale = 1, show = {}, pixelScale = 1 } = {}) {
  const visible = { name: show.name !== false, code: show.code !== false, price: show.price !== false };
  const sharpness = Math.max(1, Math.round(Number(pixelScale) || 1));
  // Printer dots, then the same layout painted this many pixels per dot.
  const dot = (mm) => mmToDots(mm, dpi) * sharpness;
  const widthDots = Math.max(8, mmToDots(layout.width, dpi));
  const heightDots = Math.max(8, mmToDots(layout.height, dpi));
  const width = widthDots * sharpness;
  const height = heightDots * sharpness;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const warnings = [];

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';

  // Most label printers can't print right up to the edge, and labels drift a
  // little on the roll, so text keeps clear of the edges.
  const padX = dot(Math.min(1.6, layout.width * 0.05));
  const padTop = dot(Math.min(1.4, layout.height * 0.06));
  const padBottom = dot(Math.min(1.2, layout.height * 0.05));
  const innerWidth = width - padX * 2;
  const gap = dot(0.6);
  const minPx = Math.max(7 * sharpness, dot(1.25));

  const name = visible.name ? String(entry.name || '').trim() : '';
  const code = visible.code ? String(entry.code || '') : '';
  const price = visible.price ? String(entry.price || '') : '';
  const modules = barcodeModules(entry.code);
  const maxNameLines = layout.height < 22 ? 1 : 2;

  // Shrink the words until the bars keep about half the label.
  let scale = textScale;
  let plan;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const sizes = baseFontSizesMm(layout.height, scale);
    const namePx = Math.max(minPx, dot(sizes.name));
    const nameFont = (px) => `600 ${px}px ${FONT_STACK}`;
    let nameLines = [];
    if (name) {
      ctx.font = nameFont(namePx);
      nameLines = wrapText(ctx, name, innerWidth, maxNameLines);
    }
    const nameHeight = nameLines.length ? Math.round(nameLines.length * namePx * 1.12) + gap : 0;

    let pricePx = 0;
    let codePx = 0;
    const priceFont = (px) => `700 ${px}px ${FONT_STACK}`;
    const codeFont = (px) => `600 ${px}px ${MONO_STACK}`;
    if (price) {
      pricePx = fitSingleLine(ctx, price, innerWidth * (code ? 0.55 : 1), priceFont, Math.max(minPx, dot(sizes.price)), minPx);
    }
    if (code) {
      ctx.font = priceFont(pricePx || minPx);
      const priceWidth = price ? ctx.measureText(price).width + dot(1.5) : 0;
      codePx = fitSingleLine(ctx, code, innerWidth - priceWidth, codeFont, Math.max(minPx, dot(sizes.code)), minPx);
    }
    const footHeight = price || code ? Math.round(Math.max(pricePx, codePx) * 1.08) : 0;
    const barsTop = padTop + nameHeight;
    const barsBottom = height - padBottom - footHeight - (footHeight ? gap : 0);
    plan = { namePx, nameFont, nameLines, pricePx, priceFont, codePx, codeFont, footHeight, barsTop, barsBottom };
    const share = (barsBottom - barsTop) / (height - padTop - padBottom);
    if (share >= 0.5 || scale <= 0.55) break;
    scale *= 0.92;
  }

  // Name
  ctx.font = plan.nameFont(plan.namePx);
  plan.nameLines.forEach((line, index) => {
    paintText(ctx, line, padX, padTop + Math.round(index * plan.namePx * 1.12), plan.namePx);
  });

  // Bars: measured in printer dots so each bar is a whole number of dots,
  // then painted at the finer pixel size. They may use the side padding as
  // quiet zone, never the edge itself.
  const barsHeight = plan.barsBottom - plan.barsTop;
  if (modules && barsHeight >= dot(3)) {
    const sideClearDots = mmToDots(0.4, dpi);
    const fit = fitBarcode(modules.length, widthDots - sideClearDots * 2, dpi);
    if (fit.tooTight) warnings.push('tightBars');
    const left = sideClearDots * sharpness + fit.left * sharpness;
    let index = 0;
    while (index < modules.length) {
      if (modules[index] === '1') {
        let end = index;
        while (modules[end] === '1') end += 1;
        ctx.fillRect(
          left + index * fit.moduleDots * sharpness,
          plan.barsTop,
          (end - index) * fit.moduleDots * sharpness,
          barsHeight,
        );
        index = end;
      } else {
        index += 1;
      }
    }
  } else if (modules) {
    warnings.push('noRoomForBars');
  }

  // Code and price under the bars
  const footTop = height - padBottom - plan.footHeight;
  if (code) {
    ctx.font = plan.codeFont(plan.codePx);
    const codeWidth = ctx.measureText(code).width;
    const x = price ? padX : Math.round((width - codeWidth) / 2);
    paintText(ctx, code, x, footTop + Math.round((plan.footHeight - plan.codePx) / 2), plan.codePx);
  }
  if (price) {
    ctx.font = plan.priceFont(plan.pricePx);
    const priceWidth = ctx.measureText(price).width;
    const x = code ? width - padX - priceWidth : Math.round((width - priceWidth) / 2);
    paintText(ctx, price, x, footTop + Math.round((plan.footHeight - plan.pricePx) / 2), plan.pricePx);
  }

  toBlackAndWhite(ctx, width, height);

  if (!rotate) return { canvas, warnings };
  const turned = createCanvas(height, width);
  const turnedCtx = turned.getContext('2d');
  turnedCtx.imageSmoothingEnabled = false;
  turnedCtx.translate(height, 0);
  turnedCtx.rotate(Math.PI / 2);
  turnedCtx.drawImage(canvas, 0, 0);
  return { canvas: turned, warnings };
}

/** Whether a code can go on a label at all. */
export function canRenderLabel(code) {
  return barcodeSymbology(code) !== null;
}

/**
 * Packs a black-and-white canvas into 1 bit per pixel rows (1 = white), the
 * smallest form a PDF can hold. Each row is padded to a whole byte.
 */
export function canvasToBits(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height);
  const rowBytes = Math.ceil(width / 8);
  const bits = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset] >= 128) bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { width, height, bits };
}
