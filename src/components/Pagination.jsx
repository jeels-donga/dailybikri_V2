import React from 'react';
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu';
import { useTranslation } from '../context/LanguageContext';

/**
 * Safely slices an array for the requested page and clamps page bounds.
 */
export function paginate(items = [], currentPage = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const totalItems = list.length;
  const size = Math.max(1, Number(pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(totalItems / size));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const start = (safePage - 1) * size;
  return {
    slice: list.slice(start, start + size),
    totalItems,
    totalPages,
    safePage
  };
}

/**
 * Builds compact page number buttons with ellipses when totalPages > 5.
 */
function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const sorted = Array.from(pages).filter(p => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      result.push('...');
    }
    result.push(sorted[i]);
  }
  return result;
}

export default function Pagination({
  currentPage = 1,
  totalItems = 0,
  pageSize = 10,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  label = 'items',
  compact = false,
  className = ''
}) {
  const { t } = useTranslation();
  if (!totalItems || totalItems <= 0) return null;

  const size = Math.max(1, Number(pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(totalItems / size));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const startIdx = (safePage - 1) * size + 1;
  const endIdx = Math.min(safePage * size, totalItems);
  const pageNumbers = getPageNumbers(safePage, totalPages);
  const translatedLabel = typeof label === 'string' ? t(label) : label;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${
        compact ? 'pt-2 px-1 text-[11px]' : 'px-3.5 py-2.5 text-xs'
      } border-t border-gray-200/80 bg-gray-50/40 select-none ${className}`}
    >
      {/* Left: Range summary + optional page size selector */}
      <div className="flex items-center gap-2 text-gray-500">
        <span>
          {t('Showing')}{' '}
          <span className="font-semibold text-gray-900 font-mono">{startIdx}-{endIdx}</span>{' '}
          {t('of')}{' '}
          <span className="font-semibold text-gray-900 font-mono">{totalItems}</span> {translatedLabel}
        </span>

        {onPageSizeChange && (
          <select
            aria-label={t('Rows per page')}
            value={size}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="px-1.5 py-0.5 bg-white border border-gray-200 rounded text-[11px] font-mono text-gray-700 focus:outline-hidden focus:border-gray-900 cursor-pointer"
          >
            {pageSizeOptions.map(opt => (
              <option key={opt} value={opt}>
                {t('{{count}}/page', { count: opt })}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Right: Page Controls */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          aria-label={t('Previous page')}
          className={`${
            compact ? 'px-1.5 py-1' : 'px-2 py-1'
          } rounded-md border border-gray-200 bg-white text-gray-700 theme-hover-item disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-xs font-medium inline-flex items-center gap-0.5 transition-colors`}
        >
          <LuChevronLeft className="w-[18px] h-[18px]" />
          {!compact && <span className="hidden sm:inline">{t('Prev')}</span>}
        </button>

        {!compact && (
          <div className="hidden xs:flex items-center gap-1">
            {pageNumbers.map((num, idx) =>
              num === '...' ? (
                <span key={`ellipsis-${idx}`} className="px-1 text-gray-400 font-mono text-xs">
                  ...
                </span>
              ) : (
                <button
                  key={num}
                  type="button"
                  onClick={() => onPageChange(num)}
                  className={`min-w-[26px] h-[26px] px-1.5 rounded-md font-mono text-[11px] font-medium border transition-colors cursor-pointer ${
                    safePage === num
                      ? 'bg-gray-900 text-white border-gray-900 shadow-2xs'
                      : 'bg-white text-gray-700 border-gray-200 theme-hover-item'
                  }`}
                >
                  {num}
                </button>
              )
            )}
          </div>
        )}

        <span className={`${compact ? 'inline-block' : 'xs:hidden'} text-[11px] font-mono text-gray-600 px-1.5 font-medium`}>
          {safePage}/{totalPages}
        </span>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          disabled={safePage >= totalPages}
          aria-label={t('Next page')}
          className={`${
            compact ? 'px-1.5 py-1' : 'px-2 py-1'
          } rounded-md border border-gray-200 bg-white text-gray-700 theme-hover-item disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-xs font-medium inline-flex items-center gap-0.5 transition-colors`}
        >
          {!compact && <span className="hidden sm:inline">{t('Next')}</span>}
          <LuChevronRight className="w-[18px] h-[18px]" />
        </button>
      </div>
    </div>
  );
}
