export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

// Response keys that hold a list of rows. The first array in the body wins.
// Keeping this ordered means responses with both a feed and reference data
// (journalEntries + accounts) paginate the feed, not the lookup table.
const LIST_KEYS = [
  'products',
  'invoices',
  'customers',
  'khataEntries',
  'entries',
  'returns',
  'suppliers',
  'purchases',
  'payments',
  'workers',
  'expenses',
  'categories',
  'recurringExpenses',
  'recurringInvoices',
  'transactions',
  'dailyClosings',
  'ledgerAccounts',
  'journalEntries',
  'accountNotes',
  'history',
  'requests',
  'users',
  'settlements',
  'schedules',
  'stores',
  'units',
  'attachments',
  'notifications',
  'documents',
  'openPurchases',
  'rows',
  'registerRows',
  'b2bRows',
  'b2csRows',
  'hsnRows',
  'cdnrRows',
  'timelineRows',
  'supplierRows',
  'itemRows',
  'incomeRows',
  'expenseRows',
  'assetRows',
  'liabilityRows',
  'equityRows',
  'accounts'
];

function rowId(row) {
  if (!row || typeof row !== 'object') return '';
  return String(row.id || row._id || '');
}

function clampLimit(rawLimit) {
  const parsed = Math.trunc(Number(rawLimit));
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_LIMIT;
  return Math.min(parsed, MAX_LIMIT);
}

export function encodeCursor(offset, row) {
  return Buffer.from(JSON.stringify({ o: offset, id: rowId(row) }), 'utf8').toString('base64url');
}

export function decodeCursor(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const offset = Number(parsed.o);
    return {
      offset: Number.isFinite(offset) && offset > 0 ? Math.trunc(offset) : 0,
      id: typeof parsed.id === 'string' ? parsed.id : ''
    };
  } catch {
    return null;
  }
}

export function paginateRows(rows, rawCursor, rawLimit, rawOffset) {
  const list = Array.isArray(rows) ? rows : [];
  const limit = clampLimit(rawLimit);
  let start = 0;
  const cursor = decodeCursor(rawCursor);
  if (cursor) {
    const at = cursor.id ? list.findIndex((row) => rowId(row) === cursor.id) : -1;
    start = at >= 0 ? at + 1 : Math.min(cursor.offset, list.length);
  } else if (rawOffset !== undefined) {
    const offset = Math.trunc(Number(rawOffset));
    if (Number.isFinite(offset) && offset > 0) start = Math.min(offset, list.length);
  }
  const page = list.slice(start, start + limit);
  const hasMore = start + page.length < list.length;
  return {
    rows: page,
    limit,
    total: list.length,
    hasMore,
    nextCursor: hasMore ? encodeCursor(start + page.length, page[page.length - 1]) : null
  };
}

// Applies pagination to GET list responses by default.
// - default limit: 50
// - maximum limit: 100
// - `cursor` for feeds / infinite scroll
// - optional `offset` for small admin tables
export function paginateListResponses(req, res, next) {
  if (req.method !== 'GET') return next();
  const rawLimit = req.query.limit;
  const rawCursor = req.query.cursor;
  const rawOffset = req.query.offset;

  const sendJson = res.json.bind(res);
  res.json = (body) => {
    if (res.locals?.skipListPagination) return sendJson(body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(body);
    const key = LIST_KEYS.find((name) => Array.isArray(body[name]));
    if (!key) return sendJson(body);

    const result = paginateRows(body[key], rawCursor, rawLimit, rawOffset);
    const paginated = {
      ...body,
      [key]: result.rows,
      count: result.rows.length,
      total: result.total,
      hasMore: result.hasMore,
      nextCursor: result.nextCursor,
      pagination: {
        limit: result.limit,
        hasMore: result.hasMore,
        nextCursor: result.nextCursor
      }
    };

    // Keep aliases like `entries` + `history` or `accounts` + `ledgerAccounts` in sync.
    for (const alias of LIST_KEYS) {
      if (alias !== key && body[alias] === body[key]) {
        paginated[alias] = result.rows;
      }
    }

    return sendJson(paginated);
  };
  next();
}
