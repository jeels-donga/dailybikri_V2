/**
 * Safe browser/Node spreadsheet helpers replacing the vulnerable `xlsx` package.
 * Uses `read-excel-file/universal`, `write-excel-file/universal`, and `papaparse`.
 */

function toUint8Array(input) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new Error('Unsupported spreadsheet buffer input');
}

function toXlsxCell(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) ? { value: rawValue, type: Number } : null;
  }
  if (typeof rawValue === 'boolean') {
    return { value: rawValue, type: Boolean };
  }
  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    return { value: rawValue, type: Date };
  }
  return { value: String(rawValue), type: String };
}

function normalizeXlsxCellValue(cell) {
  if (cell === null || cell === undefined) {
    return '';
  }
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return '';
    // Time-only cells (In/Out Time columns) are stored as a fraction of a day,
    // which the reader surfaces as a placeholder date near 1900. Keep the clock
    // value instead of dropping it as a date string.
    if (cell.getUTCFullYear() < 1901) {
      return `${String(cell.getUTCHours()).padStart(2, '0')}:${String(cell.getUTCMinutes()).padStart(2, '0')}`;
    }
    return cell.toISOString().slice(0, 10);
  }
  return cell;
}

/**
 * Parses an `.xlsx` or `.csv` ArrayBuffer / Uint8Array into an array of row objects
 * with string keys derived from the header row and empty cells defaulting to `''`.
 */
export async function parseSpreadsheetBuffer(input, fileName = '') {
  const bytes = toUint8Array(input);
  const lowerName = String(fileName || '').trim().toLowerCase();

  if (lowerName.endsWith('.xls')) {
    throw new Error('Legacy .xls files are not supported. Please save as .xlsx or .csv.');
  }

  if (lowerName.endsWith('.csv')) {
    const { default: Papa } = await import('papaparse');
    const csvText = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    const parsed = Papa.parse(csvText, {
      header: true,
      skipEmptyLines: 'greedy'
    });

    const fields = Array.isArray(parsed.meta?.fields) ? parsed.meta.fields : [];
    const rows = Array.isArray(parsed.data) ? parsed.data : [];
    if (fields.length === 0 && rows.length === 0) {
      return [];
    }

    return rows.map((row) => {
      const normalized = {};
      for (const field of fields) {
        if (!field) continue;
        const val = row?.[field];
        normalized[field] = val === null || val === undefined ? '' : val;
      }
      return normalized;
    });
  }

  const { readSheet } = await import('read-excel-file/universal');
  const matrix = await readSheet(bytes);
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return [];
  }

  const rawHeaders = Array.isArray(matrix[0]) ? matrix[0] : [];
  const headers = rawHeaders.map((header) => String(header ?? '').trim());
  if (!headers.some(Boolean)) {
    return [];
  }

  const objects = [];
  for (let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1) {
    const row = Array.isArray(matrix[rowIndex]) ? matrix[rowIndex] : [];
    const isEmptyRow = row.every((cell) => cell === null || cell === undefined || String(cell).trim() === '');
    if (isEmptyRow) {
      continue;
    }

    const rowObj = {};
    for (let colIndex = 0; colIndex < headers.length; colIndex += 1) {
      const key = headers[colIndex];
      if (!key) continue;
      rowObj[key] = normalizeXlsxCellValue(row[colIndex]);
    }
    objects.push(rowObj);
  }

  return objects;
}

function buildSheetDataFromRows(rows, fallbackRow = null, columns = []) {
  const safeRows = Array.isArray(rows) && rows.length > 0
    ? rows
    : (fallbackRow ? [fallbackRow] : []);
  const headers = safeRows.length > 0
    ? Object.keys(safeRows[0])
    : (Array.isArray(columns) ? columns.map((c) => String(c)) : []);
  const sheetData = [];

  if (headers.length > 0) {
    sheetData.push(headers.map((header) => ({ value: String(header), type: String, fontWeight: 'bold' })));
    for (const row of safeRows) {
      sheetData.push(headers.map((header) => toXlsxCell(row?.[header])));
    }
  }

  return sheetData;
}

/**
 * Generates an `.xlsx` Blob from headers and tabular rows with explicit column formats
 * (e.g. Text `@` on Barcode columns so Excel never applies General / scientific notation).
 */
export async function buildTableXlsxBlob({
  headers = [],
  rows = [],
  sheetName = 'Sheet1',
  columnWidths = [],
  textColumnIndexes = [],
  numberFormatMap = {}
} = {}) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const textColSet = new Set(Array.isArray(textColumnIndexes) ? textColumnIndexes : []);
  const sheetData = [];

  if (Array.isArray(headers) && headers.length > 0) {
    sheetData.push(
      headers.map((header) => ({
        value: String(header ?? ''),
        type: String,
        fontWeight: 'bold'
      }))
    );
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    const safeRow = Array.isArray(row) ? row : [];
    sheetData.push(
      safeRow.map((rawValue, colIdx) => {
        if (textColSet.has(colIdx)) {
          const clean = String(rawValue ?? '').trim();
          return clean
            ? { value: clean, type: String, format: '@' }
            : { value: null, type: String, format: '@' };
        }
        const numFmt = numberFormatMap?.[colIdx];
        if (numFmt && rawValue !== null && rawValue !== undefined && rawValue !== '') {
          const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);
          if (Number.isFinite(parsed)) {
            return { value: parsed, type: Number, format: numFmt };
          }
        }
        return toXlsxCell(rawValue);
      })
    );
  }

  const sheetOptions = {
    sheet: String(sheetName || 'Sheet1').slice(0, 31)
  };
  if (Array.isArray(columnWidths) && columnWidths.length > 0) {
    sheetOptions.columns = columnWidths.map((width) => ({ width }));
  }

  return writeXlsxFile(sheetData, sheetOptions).toBlob();
}

/**
 * Generates an `.xlsx` Blob from an array of flat row objects.
 */
export async function buildXlsxBlob(rows, sheetName = 'Sheet1', columnWidths = [], columns = []) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const sheetData = buildSheetDataFromRows(rows, null, columns);

  const sheetOptions = {
    sheet: sheetName
  };
  if (Array.isArray(columnWidths) && columnWidths.length > 0) {
    sheetOptions.columns = columnWidths.map((width) => ({ width }));
  }

  return writeXlsxFile(sheetData, sheetOptions).toBlob();
}

/**
 * Generates a multi-sheet `.xlsx` Blob from `[{ name, rows, emptyFallback, columnWidths }]`.
 */
export async function buildMultiSheetXlsxBlob(sheets) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const payload = (Array.isArray(sheets) ? sheets : []).map((entry) => {
    const sheetSpec = {
      sheet: String(entry.name || 'Sheet1'),
      data: buildSheetDataFromRows(entry.rows, entry.emptyFallback || null)
    };
    if (Array.isArray(entry.columnWidths) && entry.columnWidths.length > 0) {
      sheetSpec.columns = entry.columnWidths.map((width) => ({ width }));
    }
    return sheetSpec;
  });

  return writeXlsxFile(payload).toBlob();
}

/**
 * Serializes an array of row objects into a CSV string via PapaParse.
 */
export async function objectsToCsv(rows, columns = []) {
  const { default: Papa } = await import('papaparse');
  const safeRows = Array.isArray(rows) ? rows : [];
  if (safeRows.length === 0 && Array.isArray(columns) && columns.length > 0) {
    return Papa.unparse({ fields: columns, data: [] });
  }
  return Papa.unparse(safeRows);
}

/**
 * Triggers a browser download for a Blob.
 */
export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
