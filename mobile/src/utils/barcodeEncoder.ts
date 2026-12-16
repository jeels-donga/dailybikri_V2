import QRCode from 'qrcode';

export const QR_ERROR_CORRECTION = 'M' as const;
export const QR_QUIET_ZONE = 4;
export const QR_MIN_RECOMMENDED_MM = 12;

export type BarcodeSymbology =
  | 'AUTO'
  | 'CODE128'
  | 'EAN13'
  | 'EAN8'
  | 'UPC'
  | 'CODE39'
  | 'ITF'
  | 'CODABAR'
  | 'QRCODE';

export interface BarRun {
  x: number;
  width: number;
}

export interface QrMatrix {
  size: number;
  data: number[];
  quietZone: number;
  errorCorrectionLevel: string;
}

export interface QrModuleRun {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EncodedBarcode {
  kind: '1d' | '2d' | 'none';
  binary: string;
  runs: BarRun[];
  totalModules: number;
  displayCode: string;
  formatUsed: string;
  requestedFormat: string;
  fallbackUsed: boolean;
  fallbackReason: string;
  qr: QrMatrix | null;
}

export const BARCODE_SYMBOLOGIES: Array<{ id: BarcodeSymbology; label: string; desc: string }> = [
  { id: 'AUTO', label: 'Auto (Smart)', desc: 'Valid EAN-13 or Code 128' },
  { id: 'CODE128', label: 'Code 128', desc: 'Universal (numbers & text)' },
  { id: 'EAN13', label: 'EAN-13', desc: '13-digit retail standard' },
  { id: 'EAN8', label: 'EAN-8', desc: '8-digit compact retail' },
  { id: 'UPC', label: 'UPC-A', desc: '12-digit retail standard' },
  { id: 'CODE39', label: 'Code 39', desc: 'Uppercase alphanumeric' },
  { id: 'ITF', label: 'ITF', desc: 'Even-length numeric' },
  { id: 'CODABAR', label: 'Codabar', desc: 'Numeric & delimiters' },
  { id: 'QRCODE', label: 'QR Code', desc: '2D code — same value as barcode' },
];

// ---- CODE 128 ----
const SET_A = 0;
const SET_B = 1;
const SET_C = 2;
const SHIFT = 98;
const START_A = 103;
const START_B = 104;
const START_C = 105;
const MODULO = 103;
const STOP = 106;

const SET_BY_CODE: Record<number, number> = {
  [START_A]: SET_A,
  [START_B]: SET_B,
  [START_C]: SET_C,
};

const SWAP: Record<number, number> = {
  101: SET_A,
  100: SET_B,
  99: SET_C,
};

const A_START_CHAR = String.fromCharCode(208);
const B_START_CHAR = String.fromCharCode(209);
const C_START_CHAR = String.fromCharCode(210);
const A_CHARS = '[\\x00-\\x5F\\xC8-\\xCF]';
const B_CHARS = '[\\x20-\\x7F\\xC8-\\xCF]';
const C_CHARS = '(\\xCF*[0-9]{2}\\xCF*)';

const CODE128_BARS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100', '1100011101011',
];

function matchSetALength(str: string): number {
  return (str.match(new RegExp('^' + A_CHARS + '*'))?.[0] || '').length;
}
function matchSetBLength(str: string): number {
  return (str.match(new RegExp('^' + B_CHARS + '*'))?.[0] || '').length;
}
function matchSetC(str: string): string {
  return str.match(new RegExp('^' + C_CHARS + '*'))?.[0] || '';
}

function autoSelectFromC(str: string): string {
  const cMatch = matchSetC(str);
  const length = cMatch.length;
  if (length === str.length) return str;
  const rest = str.substring(length);
  const isA = matchSetALength(rest) >= matchSetBLength(rest);
  return cMatch + String.fromCharCode(isA ? 206 : 205) + autoSelectFromAB(rest, isA);
}

function autoSelectFromAB(str: string, isA: boolean): string {
  const ranges = isA ? A_CHARS : B_CHARS;
  const untilC = str.match(new RegExp('^(' + ranges + '+?)(([0-9]{2}){2,})([^0-9]|$)'));
  if (untilC) {
    return untilC[1] + String.fromCharCode(204) + autoSelectFromC(str.substring(untilC[1].length));
  }
  const chars = str.match(new RegExp('^' + ranges + '+'))?.[0] || '';
  if (chars.length === str.length) return str;
  return chars + String.fromCharCode(isA ? 205 : 206) + autoSelectFromAB(str.substring(chars.length), !isA);
}

function selectCode128Auto(raw: string): string {
  const cLength = matchSetC(raw).length;
  let newString: string;
  if (cLength >= 2) {
    newString = C_START_CHAR + autoSelectFromC(raw);
  } else {
    const isA = matchSetALength(raw) > matchSetBLength(raw);
    newString = (isA ? A_START_CHAR : B_START_CHAR) + autoSelectFromAB(raw, isA);
  }
  return newString.replace(/[\xCD\xCE]([^])[\xCD\xCE]/, (_m, ch) => String.fromCharCode(203) + ch);
}

function correctCode128Index(bytes: number[], set: number): number {
  if (set === SET_A) {
    const charCode = bytes.shift()!;
    return charCode < 32 ? charCode + 64 : charCode - 32;
  }
  if (set === SET_B) {
    return bytes.shift()! - 32;
  }
  return (bytes.shift()! - 48) * 10 + bytes.shift()! - 48;
}

function encodeCode128Next(
  bytes: number[],
  pos: number,
  set: number
): { result: string; checksum: number } {
  if (!bytes.length) return { result: '', checksum: 0 };

  let index: number;
  let nextCode: { result: string; checksum: number };

  if (bytes[0] >= 200) {
    index = bytes.shift()! - 105;
    const nextSet = SWAP[index];
    if (nextSet !== undefined) {
      nextCode = encodeCode128Next(bytes, pos + 1, nextSet);
    } else {
      if ((set === SET_A || set === SET_B) && index === SHIFT) {
        bytes[0] =
          set === SET_A
            ? bytes[0] > 95
              ? bytes[0] - 96
              : bytes[0]
            : bytes[0] < 32
            ? bytes[0] + 96
            : bytes[0];
      }
      nextCode = encodeCode128Next(bytes, pos + 1, set);
    }
  } else {
    index = correctCode128Index(bytes, set);
    nextCode = encodeCode128Next(bytes, pos + 1, set);
  }

  const enc = CODE128_BARS[index] || '';
  return {
    result: enc + nextCode.result,
    checksum: index * pos + nextCode.checksum,
  };
}

function encodeCode128(text: string): { binary: string; displayCode: string } {
  if (!/^[\x00-\x7F]+$/.test(text) || !text.length) {
    throw new Error('Code 128 supports non-empty ASCII text.');
  }
  const prepared = selectCode128Auto(text);
  const bytes = prepared.split('').map((c) => c.charCodeAt(0));
  const startIndex = bytes.shift()! - 105;
  const startSet = SET_BY_CODE[startIndex];
  if (startSet === undefined) {
    throw new Error('Invalid Code 128 start character.');
  }
  const res = encodeCode128Next(bytes, 1, startSet);
  const checkIndex = (res.checksum + startIndex) % MODULO;
  return {
    binary:
      (CODE128_BARS[startIndex] || '') +
      res.result +
      (CODE128_BARS[checkIndex] || '') +
      (CODE128_BARS[STOP] || ''),
    displayCode: text.replace(/[^\x20-\x7E]/g, ''),
  };
}

// ---- EAN / UPC ----
const EAN_BINARIES: Record<string, string[]> = {
  L: ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'],
  G: ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'],
  R: ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'],
};

const EAN13_STRUCTURE = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

function eanGroupEncode(digits: string, structure: string): string {
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    const table = EAN_BINARIES[structure[i]];
    out += table[Number(digits[i])];
  }
  return out;
}

export function isValidEan13(rawCode: string): boolean {
  const code = String(rawCode || '').trim();
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return Number(code[12]) === check;
}

function ean13Checksum(num12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(num12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

function encodeEan13(raw: string): { binary: string; displayCode: string } {
  let code = raw;
  if (/^\d{12}$/.test(code)) {
    code += String(ean13Checksum(code));
  }
  if (!/^\d{13}$/.test(code) || Number(code[12]) !== ean13Checksum(code)) {
    throw new Error('EAN-13 requires 12 digits or 13 digits with valid check digit.');
  }
  const structure = EAN13_STRUCTURE[Number(code[0])];
  const left = eanGroupEncode(code.slice(1, 7), structure);
  const right = eanGroupEncode(code.slice(7, 13), 'RRRRRR');
  return {
    binary: `101${left}01010${right}101`,
    displayCode: code,
  };
}

function ean8Checksum(num7: string): number {
  let sum = 0;
  for (let i = 0; i < 7; i += 1) {
    sum += Number(num7[i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function encodeEan8(raw: string): { binary: string; displayCode: string } {
  let code = raw;
  if (/^\d{7}$/.test(code)) {
    code += String(ean8Checksum(code));
  }
  if (!/^\d{8}$/.test(code) || Number(code[7]) !== ean8Checksum(code)) {
    throw new Error('EAN-8 requires 7 digits or 8 digits with valid check digit.');
  }
  const left = eanGroupEncode(code.slice(0, 4), 'LLLL');
  const right = eanGroupEncode(code.slice(4, 8), 'RRRR');
  return {
    binary: `101${left}01010${right}101`,
    displayCode: code,
  };
}

function upcChecksum(num11: string): number {
  let sum = 0;
  for (let i = 1; i < 11; i += 2) sum += Number(num11[i]);
  for (let i = 0; i < 11; i += 2) sum += Number(num11[i]) * 3;
  return (10 - (sum % 10)) % 10;
}

function encodeUpc(raw: string): { binary: string; displayCode: string } {
  let code = raw;
  if (/^\d{11}$/.test(code)) {
    code += String(upcChecksum(code));
  }
  if (!/^\d{12}$/.test(code) || Number(code[11]) !== upcChecksum(code)) {
    throw new Error('UPC-A requires 11 digits or 12 digits with valid check digit.');
  }
  const left = eanGroupEncode(code.slice(0, 6), 'LLLLLL');
  const right = eanGroupEncode(code.slice(6, 12), 'RRRRRR');
  return {
    binary: `101${left}01010${right}101`,
    displayCode: code,
  };
}

// ---- CODE 39 ----
const CODE39_CHARS = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
  'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T',
  'U', 'V', 'W', 'X', 'Y', 'Z', '-', '.', ' ', '$',
  '/', '+', '%', '*',
];
const CODE39_ENCODINGS = [
  20957, 29783, 23639, 30485, 20951, 29813, 23669, 20855, 29789, 23645,
  29975, 23831, 30533, 22295, 30149, 24005, 21623, 29981, 23837, 22301,
  30023, 23879, 30545, 22343, 30161, 24017, 21959, 30065, 23921, 22385,
  29015, 18263, 29141, 17879, 29045, 18293, 17783, 29021, 18269, 17477,
  17489, 17681, 20753, 35770,
];

function code39Bin(ch: string): string {
  const idx = CODE39_CHARS.indexOf(ch);
  return CODE39_ENCODINGS[idx].toString(2);
}

function encodeCode39(raw: string): { binary: string; displayCode: string } {
  const upper = raw.toUpperCase();
  if (!/^[0-9A-Z\-\.\ \$\/\+\%]+$/.test(upper)) {
    throw new Error('Code 39 only supports 0-9, A-Z, space and - . $ / + %.');
  }
  let result = code39Bin('*');
  for (let i = 0; i < upper.length; i += 1) {
    result += code39Bin(upper[i]) + '0';
  }
  result += code39Bin('*');
  return { binary: result, displayCode: raw };
}

// ---- ITF ----
const ITF_BINARIES = [
  '00110', '10001', '01001', '11000', '00101',
  '10100', '01100', '00011', '10010', '01010',
];

function encodeItf(raw: string): { binary: string; displayCode: string } {
  if (!/^([0-9]{2})+$/.test(raw)) {
    throw new Error('ITF requires an even number of digits.');
  }
  let encoded = '';
  for (let i = 0; i < raw.length; i += 2) {
    const firstBits = ITF_BINARIES[Number(raw[i])];
    const secondBits = ITF_BINARIES[Number(raw[i + 1])];
    for (let j = 0; j < 5; j += 1) {
      encoded += (firstBits[j] === '1' ? '111' : '1') + (secondBits[j] === '1' ? '000' : '0');
    }
  }
  return {
    binary: `1010${encoded}11101`,
    displayCode: raw,
  };
}

// ---- CODABAR ----
const CODABAR_MAP: Record<string, string> = {
  '0': '101010011',
  '1': '101011001',
  '2': '101001011',
  '3': '110010101',
  '4': '101101001',
  '5': '110101001',
  '6': '100101011',
  '7': '100101101',
  '8': '100110101',
  '9': '110100101',
  '-': '101001101',
  '$': '101100101',
  ':': '1101011011',
  '/': '1101101011',
  '.': '1101101101',
  '+': '1011011011',
  A: '1011001001',
  B: '1001001011',
  C: '1010010011',
  D: '1010011001',
};

function encodeCodabar(raw: string): { binary: string; displayCode: string } {
  let data = raw.toUpperCase();
  if (/^[0-9\-\$\:\.\+\/]+$/.test(data)) {
    data = `A${data}A`;
  }
  if (!/^[A-D][0-9\-\$\:\.\+\/]+[A-D]$/.test(data)) {
    throw new Error('Codabar only supports digits and - $ : / . + (with optional A-D guards).');
  }
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += 1) {
    parts.push(CODABAR_MAP[data[i]]);
    if (i !== data.length - 1) parts.push('0');
  }
  return {
    binary: parts.join(''),
    displayCode: raw.replace(/[A-D]/gi, ''),
  };
}

export function binaryToRuns(binary: string): BarRun[] {
  const runs: BarRun[] = [];
  let start = -1;
  for (let i = 0; i < binary.length; i += 1) {
    if (binary[i] === '1') {
      if (start === -1) start = i;
    } else if (start !== -1) {
      runs.push({ x: start, width: i - start });
      start = -1;
    }
  }
  if (start !== -1) {
    runs.push({ x: start, width: binary.length - start });
  }
  return runs;
}

function encodeByFormat(code: string, format: string): { binary: string; displayCode: string } {
  switch (format) {
    case 'CODE128':
      return encodeCode128(code);
    case 'EAN13':
      return encodeEan13(code);
    case 'EAN8':
      return encodeEan8(code);
    case 'UPC':
      return encodeUpc(code);
    case 'CODE39':
      return encodeCode39(code);
    case 'ITF':
      return encodeItf(code);
    case 'CODABAR':
      return encodeCodabar(code);
    default:
      return encodeCode128(code);
  }
}

function buildQrMatrix(code: string): QrMatrix {
  const qr = QRCode.create(code, { errorCorrectionLevel: QR_ERROR_CORRECTION });
  const size = Number(qr?.modules?.size) || 0;
  if (!size || !qr.modules.data?.length) {
    throw new Error('QR encoder produced an empty matrix');
  }
  return {
    size,
    data: Array.from(qr.modules.data, (v) => (v ? 1 : 0)),
    quietZone: QR_QUIET_ZONE,
    errorCorrectionLevel: QR_ERROR_CORRECTION,
  };
}

export function encodeBarcodeData(
  rawCode: string,
  requestedSymbology: BarcodeSymbology | string = 'AUTO'
): EncodedBarcode {
  const code = String(rawCode || '').trim();
  const requestedFormat = String(requestedSymbology || 'AUTO').toUpperCase();

  if (!code) {
    return {
      kind: 'none',
      binary: '',
      runs: [],
      totalModules: 0,
      displayCode: 'NO BARCODE',
      formatUsed: 'NONE',
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: 'Product has no barcode value',
      qr: null,
    };
  }

  let targetFormat = requestedFormat;
  if (targetFormat === 'AUTO') {
    targetFormat = isValidEan13(code) ? 'EAN13' : 'CODE128';
  }

  if (targetFormat === 'QRCODE') {
    try {
      return {
        kind: '2d',
        binary: '',
        runs: [],
        totalModules: 0,
        displayCode: code,
        formatUsed: 'QRCODE',
        requestedFormat,
        fallbackUsed: false,
        fallbackReason: '',
        qr: buildQrMatrix(code),
      };
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      return {
        kind: 'none',
        binary: '',
        runs: [],
        totalModules: 0,
        displayCode: code,
        formatUsed: 'ERROR',
        requestedFormat,
        fallbackUsed: true,
        fallbackReason: `QR Code rejected "${code}" — ${errText}`,
        qr: null,
      };
    }
  }

  try {
    const { binary, displayCode } = encodeByFormat(code, targetFormat);
    return {
      kind: '1d',
      binary,
      runs: binaryToRuns(binary),
      totalModules: binary.length,
      displayCode,
      formatUsed: targetFormat,
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: '',
      qr: null,
    };
  } catch (err) {
    const errText = err instanceof Error ? err.message : String(err);
    if (targetFormat !== 'CODE128') {
      try {
        const { binary, displayCode } = encodeCode128(code);
        return {
          kind: '1d',
          binary,
          runs: binaryToRuns(binary),
          totalModules: binary.length,
          displayCode,
          formatUsed: 'CODE128',
          requestedFormat,
          fallbackUsed: true,
          fallbackReason: `${targetFormat} rejected "${code}" — used Code 128`,
          qr: null,
        };
      } catch (fallbackErr) {
        return {
          kind: 'none',
          binary: '',
          runs: [],
          totalModules: 0,
          displayCode: code,
          formatUsed: 'ERROR',
          requestedFormat,
          fallbackUsed: true,
          fallbackReason: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
          qr: null,
        };
      }
    }
    return {
      kind: 'none',
      binary: '',
      runs: [],
      totalModules: 0,
      displayCode: code,
      formatUsed: 'ERROR',
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: errText,
      qr: null,
    };
  }
}

export function buildBarcodeSvgMarkup(
  encoded: EncodedBarcode,
  widthAttr = '100%',
  heightAttr = '100%'
): string {
  if (!encoded?.runs?.length || !encoded.totalModules) {
    return '';
  }
  const rects = encoded.runs
    .map((r) => `<rect x="${r.x}" y="0" width="${r.width}" height="100" />`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${encoded.totalModules} 100" preserveAspectRatio="none" width="${widthAttr}" height="${heightAttr}" style="display:block;shape-rendering:crispEdges;" fill="#000000">${rects}</svg>`;
}

export function buildQrModuleRuns(encoded: EncodedBarcode): QrModuleRun[] {
  const qr = encoded?.qr;
  const size = Number(qr?.size) || 0;
  if (!size || !qr?.data?.length) return [];
  const quiet = Math.max(0, Math.min(16, Number(qr.quietZone) || 0));
  const runs: QrModuleRun[] = [];
  for (let row = 0; row < size; row += 1) {
    let col = 0;
    while (col < size) {
      if (qr.data[row * size + col]) {
        const start = col;
        while (col < size && qr.data[row * size + col]) col += 1;
        runs.push({ x: start + quiet, y: row + quiet, width: col - start, height: 1 });
      } else {
        col += 1;
      }
    }
  }
  return runs;
}

export function buildQrSvgMarkup(
  encoded: EncodedBarcode,
  widthAttr = '100%',
  heightAttr = '100%'
): string {
  const qr = encoded?.qr;
  const size = Number(qr?.size) || 0;
  if (!size || !qr?.data?.length) return '';
  const quiet = Math.max(0, Math.min(16, Number(qr.quietZone) || 0));
  const span = size + quiet * 2;
  const rects = buildQrModuleRuns(encoded)
    .map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" />`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${span} ${span}" preserveAspectRatio="xMidYMid meet" width="${widthAttr}" height="${heightAttr}" style="display:block;shape-rendering:crispEdges;" fill="#000000"><rect width="${span}" height="${span}" fill="#ffffff" />${rects}</svg>`;
}
