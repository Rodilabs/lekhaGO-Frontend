// Draws barcodes as SVG for printing labels, with no library and no network.
//
// - A 13-digit code with a valid check digit (and a 12-digit UPC, printed as
//   its EAN-13 form) is drawn as EAN-13, like retail packs.
// - Everything else (ITEM-001, part numbers…) is drawn as Code 128, which
//   every scanner and phone reads. All-digit codes use its compact digit mode.

import { cleanBarcode, hasValidCheckDigit } from './barcode.js';

// Code 128: bar/space widths for values 0–106 (103–105 are the start codes,
// 106 is the stop code, which has a seventh element).
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const START_C = 105;
const STOP = 106;

/** Whether Code 128 can hold this text (printable ASCII only). */
export function canEncodeCode128(text) {
  return typeof text === 'string' && text.length > 0 && /^[\x20-\x7e]+$/.test(text);
}

/** The Code 128 symbol values (start, data, checksum, stop) for a text. */
export function code128Values(text) {
  if (!canEncodeCode128(text)) throw new Error(`Cannot draw "${text}" as Code 128`);
  const values = [];
  if (/^\d+$/.test(text) && text.length >= 4 && text.length % 2 === 0) {
    values.push(START_C);
    for (let i = 0; i < text.length; i += 2) values.push(Number(text.slice(i, i + 2)));
  } else {
    values.push(START_B);
    for (const char of text) values.push(char.charCodeAt(0) - 32);
  }
  const checksum = values.reduce((sum, value, index) => sum + value * (index === 0 ? 1 : index), 0) % 103;
  values.push(checksum, STOP);
  return values;
}

/** Bar and space widths, in modules, starting with a bar. */
export function code128Widths(text) {
  return code128Values(text).flatMap((value) => CODE128_PATTERNS[value].split('').map(Number));
}

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** EAN-13 as a string of 1 (bar) and 0 (space) modules. */
export function ean13Modules(code) {
  if (!/^\d{13}$/.test(code) || !hasValidCheckDigit(code)) {
    throw new Error(`"${code}" is not a valid EAN-13`);
  }
  const digits = code.split('').map(Number);
  const parity = EAN_PARITY[digits[0]];
  let bits = '101';
  for (let i = 1; i <= 6; i += 1) bits += (parity[i - 1] === 'L' ? EAN_L : EAN_G)[digits[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i += 1) bits += EAN_R[digits[i]];
  return `${bits}101`;
}

function widthsToModules(widths) {
  return widths.map((width, index) => (index % 2 === 0 ? '1' : '0').repeat(width)).join('');
}

/** How a code will be drawn, or null when it can't be printed. */
export function barcodeSymbology(rawCode) {
  const code = cleanBarcode(rawCode);
  if (!code) return null;
  if (/^\d{13}$/.test(code) && hasValidCheckDigit(code)) return { type: 'ean13', value: code };
  if (/^\d{12}$/.test(code) && hasValidCheckDigit(code)) return { type: 'ean13', value: `0${code}` };
  if (canEncodeCode128(code)) return { type: 'code128', value: code };
  return null;
}

export function canPrintBarcode(code) {
  return barcodeSymbology(code) !== null;
}

/** The barcode as a string of 1 (bar) and 0 (space) modules, or '' when it can't be drawn. */
export function barcodeModules(rawCode) {
  const symbology = barcodeSymbology(rawCode);
  if (!symbology) return '';
  return symbology.type === 'ean13'
    ? ean13Modules(symbology.value)
    : widthsToModules(code128Widths(symbology.value));
}

/**
 * The barcode as an SVG string, sized to fill its box. Black bars on white,
 * with the quiet zones scanners need on both sides.
 */
export function barcodeSvg(rawCode, { quietModules = 10 } = {}) {
  const modules = barcodeModules(rawCode);
  if (!modules) return '';
  const total = modules.length + quietModules * 2;
  let rects = '';
  let index = 0;
  while (index < modules.length) {
    if (modules[index] === '1') {
      let end = index;
      while (modules[end] === '1') end += 1;
      rects += `<rect x="${index + quietModules}" y="0" width="${end - index}" height="1"/>`;
      index = end;
    } else {
      index += 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 1" preserveAspectRatio="none" shape-rendering="crispEdges" class="barcode-bars"><rect width="${total}" height="1" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}
