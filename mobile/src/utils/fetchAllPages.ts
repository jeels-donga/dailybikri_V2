import { apiFetch } from '../services/api';

const DEFAULT_PAGE_SIZE = 100;

function rowId(row: unknown): string {
  if (!row || typeof row !== 'object') return '';
  const rec = row as { id?: unknown; _id?: unknown };
  return String(rec.id || rec._id || '');
}

function stripPagingParams(path: string): string {
  return String(path || '')
    .replace(/([?&])(?:limit|cursor|offset)=[^&]*/g, '$1')
    .replace(/[?&]+$/, '')
    .replace(/&&+/g, '&');
}

/**
 * Reads every page of a cursor-paginated endpoint and returns one response.
 * Alias arrays (for example entries + history) are merged too.
 */
export async function fetchAllPages<T>(
  path: string,
  listKey: string,
  options: { silent?: boolean; pageSize?: number; cursorParam?: string } = {}
): Promise<{ res: Response; data: T }> {
  const { silent = false, pageSize = DEFAULT_PAGE_SIZE, cursorParam = 'cursor' } = options;
  let cursor = '';
  let allRows: unknown[] = [];
  let baseData: Record<string, unknown> | null = null;
  let aliasKeys: string[] = [];
  let lastRes: Response | null = null;

  for (let page = 0; page < 200; page += 1) {
    const base = stripPagingParams(path);
    const sep = base.includes('?') ? '&' : '?';
    const pagePath = `${base}${sep}limit=${pageSize}${cursor ? `&${cursorParam}=${encodeURIComponent(cursor)}` : ''}`;
    const { res, data } = await apiFetch<Record<string, unknown>>(pagePath, { silent });
    lastRes = res;
    if (!res.ok) return { res, data: data as T };

    if (!baseData) {
      baseData = data;
      const firstRows = Array.isArray(data[listKey]) ? (data[listKey] as unknown[]) : [];
      const firstId = rowId(firstRows[0]);
      aliasKeys = firstRows.length
        ? Object.keys(data).filter((key) => {
            if (key === listKey || !Array.isArray(data[key])) return false;
            const arr = data[key] as unknown[];
            if (arr.length !== firstRows.length) return false;
            return rowId(arr[0]) === firstId;
          })
        : [];
    }

    const rows = Array.isArray(data[listKey]) ? (data[listKey] as unknown[]) : [];
    allRows = allRows.concat(rows);

    const pagination = (data.pagination || {}) as {
      hasMore?: boolean;
      nextCursor?: string | null;
    };
    const nextCursor =
      pagination.nextCursor || (typeof data.nextCursor === 'string' ? data.nextCursor : '') || '';
    const hasMore = pagination.hasMore ?? Boolean(data.hasMore);
    if (!hasMore || !nextCursor) {
      const merged: Record<string, unknown> = { ...(baseData || {}), [listKey]: allRows };
      aliasKeys.forEach((key) => {
        merged[key] = allRows;
      });
      return { res, data: merged as T };
    }
    cursor = nextCursor;
  }

  const merged: Record<string, unknown> = { ...(baseData || {}), [listKey]: allRows };
  aliasKeys.forEach((key) => {
    merged[key] = allRows;
  });
  return { res: lastRes as Response, data: merged as T };
}
