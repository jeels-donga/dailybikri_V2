import React from 'react';

/**
 * Base shimmer skeleton block matching light, dark, and warm landing surfaces.
 */
export function Skeleton({ className = '', tone = 'default' }) {
  const toneClass = tone === 'warm' ? 'skeleton-bone-warm' : 'skeleton-bone';
  return <div aria-hidden="true" className={`${toneClass} rounded-md ${className}`} />;
}

/**
 * Stack of skeleton text lines with natural varying widths.
 */
export function SkeletonText({ lines = 2, className = '', widths = [], tone = 'default' }) {
  const defaultWidths = ['w-full', 'w-3/4', 'w-2/3', 'w-1/2'];
  return (
    <div aria-hidden="true" className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton
          key={idx}
          tone={tone}
          className={`h-3 ${widths[idx] || defaultWidths[idx % defaultWidths.length]}`}
        />
      ))}
    </div>
  );
}

/**
 * Top action bar matching `bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-3.5`.
 */
export function SkeletonActionBar({ leftTitle = false, buttons = 1 }) {
  return (
    <div
      aria-hidden="true"
      className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2">
        {leftTitle && <Skeleton className="h-5 w-40 rounded-lg" />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {Array.from({ length: buttons }).map((_, idx) => (
          <Skeleton
            key={idx}
            className={`h-9 rounded-lg ${idx === buttons - 1 ? 'w-36' : 'w-28'}`}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Responsive KPI summary grid matching screen stat cards.
 */
export function SkeletonKpiGrid({
  count = 4,
  colsClass = 'grid-cols-2 lg:grid-cols-4 gap-3',
  cardClass = 'bg-white rounded-xl border border-gray-200/80 p-3.5',
}) {
  return (
    <div aria-hidden="true" className={`grid ${colsClass}`}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className={cardClass}>
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-28 mt-2" />
        </div>
      ))}
    </div>
  );
}

/**
 * Search & filter toolbar matching standard list screens.
 */
export function SkeletonFilterBar({ pills = 2, hasDateRange = false, hasButton = false }) {
  return (
    <div
      aria-hidden="true"
      className="bg-white rounded-2xl border border-gray-200/80 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-8 flex-1 min-w-[200px] rounded-lg" />
        {Array.from({ length: pills }).map((_, idx) => (
          <Skeleton key={idx} className="h-8 w-28 rounded-lg" />
        ))}
        {hasButton && <Skeleton className="h-8 w-32 rounded-lg" />}
      </div>
      {hasDateRange && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-7 w-20 rounded-lg" />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Responsive data container: table rows on md+ and stacked cards on < md.
 */
export function SkeletonTableCard({
  rows = 6,
  cols = 6,
  hasHeader = false,
  hasPagination = true,
}) {
  const colWidths = ['w-24', 'w-32', 'w-20', 'w-24', 'w-16', 'w-20', 'w-16'];
  return (
    <div
      aria-hidden="true"
      className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden"
    >
      {hasHeader && (
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      )}

      {/* Mobile card list (< md) */}
      <div className="md:hidden divide-y divide-gray-100">
        {Array.from({ length: Math.min(rows, 5) }).map((_, rIdx) => (
          <div key={rIdx} className="p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-20" />
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table (>= md) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {Array.from({ length: cols }).map((_, cIdx) => (
                <th key={cIdx} className="px-3.5 py-2.5">
                  <Skeleton className={`h-3 ${colWidths[cIdx % colWidths.length]}`} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {Array.from({ length: rows }).map((_, rIdx) => (
              <tr key={rIdx}>
                {Array.from({ length: cols }).map((_, cIdx) => (
                  <td key={cIdx} className="px-3.5 py-3">
                    <Skeleton
                      className={`h-3.5 ${
                        cIdx === 0
                          ? 'w-24'
                          : cIdx === 1
                            ? 'w-36'
                            : cIdx === cols - 1
                              ? 'w-16 ml-auto'
                              : 'w-20'
                      }`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hasPagination && (
        <div className="px-4 py-2.5 border-t border-gray-100 flex items-center justify-between gap-2">
          <Skeleton className="h-3 w-28" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-7 w-7 rounded-md" />
            <Skeleton className="h-7 w-7 rounded-md" />
            <Skeleton className="h-7 w-7 rounded-md" />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Card grid skeleton matching BankAccountsScreen, UpiAccountsScreen, and ExpenseCategoriesScreen.
 */
export function SkeletonCardGrid({
  count = 6,
  colsClass = 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5',
}) {
  return (
    <div aria-hidden="true" className={`grid ${colsClass}`}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <div className="bg-gray-50 rounded-xl p-3 space-y-2">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="flex justify-between pt-1.5 border-t border-gray-200/70">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-gray-100">
            <Skeleton className="h-6 w-24 rounded-lg" />
            <div className="flex items-center gap-1.5">
              <Skeleton className="h-7 w-7 rounded-md" />
              <Skeleton className="h-7 w-7 rounded-md" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Passbook/ledger entry skeleton rows used while fetching customer/supplier ledger history.
 */
export function SkeletonLedgerEntries({ count = 5, variant = 'card' }) {
  if (variant === 'table') {
    return <SkeletonTableCard rows={count} cols={5} hasHeader={false} hasPagination={false} />;
  }
  return (
    <div aria-hidden="true" className="space-y-2">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white p-2.5 sm:p-3 rounded-lg border border-gray-200 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-2.5 w-28" />
            </div>
          </div>
          <div className="text-right space-y-1 shrink-0">
            <Skeleton className="h-4 w-16 ml-auto" />
            <Skeleton className="h-2.5 w-14 ml-auto" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Unit / IMEI picker list skeleton for SaleUnitPickerModal and UnitManagementModal.
 */
export function SkeletonUnitList({ count = 5 }) {
  return (
    <div aria-hidden="true" className="space-y-2.5">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white border border-gray-200 rounded-xl p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-5 w-14 rounded-full" />
              <Skeleton className="h-5 w-12 rounded-full" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
          <div className="flex items-center gap-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Compact inline unit chip skeletons inside SellReturnScreen / PurchaseReturnScreen rows.
 */
export function SkeletonUnitChips({ count = 4 }) {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-1.5 py-1">
      {Array.from({ length: count }).map((_, idx) => (
        <Skeleton key={idx} className="h-6 w-28 rounded-md" />
      ))}
    </div>
  );
}
