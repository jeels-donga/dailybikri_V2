import { apiClient, getApiData } from './apiClient.js';

const DEFAULT_PAGE_SIZE = 100;

function rowId(row) {
  if (!row || typeof row !== 'object') return '';
  return String(row.id || row._id || '');
}

function stripPagingParams(url) {
  return String(url || '')
    .replace(/([?&])(?:limit|cursor|offset)=[^&]*/g, '$1')
    .replace(/[?&]+$/, '')
    .replace(/&&+/g, '&');
}

/**
 * Reads every page of a cursor-paginated endpoint and returns one response.
 * Alias arrays (for example entries + history) are merged too.
 */
export async function fetchAllPages(url, listKey, options = {}) {
  const { pageSize = DEFAULT_PAGE_SIZE, cursorParam = 'cursor', cache: _ignoredCache, ...axiosOptions } = options;
  let cursor = '';
  let allRows = [];
  let baseData = null;
  let aliasKeys = [];
  let lastRes = null;

  for (let page = 0; page < 200; page += 1) {
    const base = stripPagingParams(url);
    const sep = base.includes('?') ? '&' : '?';
    const pageUrl = `${base}${sep}limit=${pageSize}${cursor ? `&${cursorParam}=${encodeURIComponent(cursor)}` : ''}`;
    const res = await apiClient.get(pageUrl, axiosOptions);
    const data = getApiData(res);
    lastRes = res;
    if (!res.ok) return { ok: false, status: res.status, data };

    if (!baseData) {
      baseData = data;
      const firstRows = Array.isArray(data[listKey]) ? data[listKey] : [];
      const firstId = rowId(firstRows[0]);
      aliasKeys = firstRows.length
        ? Object.keys(data).filter((key) => {
            if (key === listKey || !Array.isArray(data[key])) return false;
            if (data[key].length !== firstRows.length) return false;
            return rowId(data[key][0]) === firstId;
          })
        : [];
    }

    const rows = Array.isArray(data[listKey]) ? data[listKey] : [];
    allRows = allRows.concat(rows);

    const pagination = data.pagination || {};
    const nextCursor = pagination.nextCursor || data.nextCursor || '';
    const hasMore = pagination.hasMore ?? data.hasMore;
    if (!hasMore || !nextCursor) {
      const merged = { ...baseData, [listKey]: allRows };
      aliasKeys.forEach((key) => {
        merged[key] = allRows;
      });
      return { ok: true, status: res.status, data: merged };
    }
    cursor = nextCursor;
  }

  const merged = { ...(baseData || {}), [listKey]: allRows };
  aliasKeys.forEach((key) => {
    merged[key] = allRows;
  });
  return { ok: true, status: lastRes?.status || 200, data: merged };
}
