import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

const NAV_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'Home',
  'End',
  'PageDown',
  'PageUp'
]);

function isInteractiveTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest('button, a, input, select, textarea, [contenteditable="true"]')
  );
}

function handleRowKeyDown(event, count, virtualizer, scrollRef) {
  if (!NAV_KEYS.has(event.key)) return;
  if (isInteractiveTarget(event.target)) return;
  if (!count) return;

  const row = event.target.closest?.('[data-virtual-index]');
  const current = row ? Number(row.getAttribute('data-virtual-index')) : -1;
  let next = Number.isFinite(current) ? current : -1;

  if (event.key === 'ArrowDown') next += 1;
  else if (event.key === 'ArrowUp') next -= 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else if (event.key === 'PageDown') next += 10;
  else if (event.key === 'PageUp') next -= 10;

  if (next < 0) next = 0;
  if (next >= count) next = count - 1;

  event.preventDefault();
  virtualizer.scrollToIndex(next, { align: 'auto' });
  requestAnimationFrame(() => {
    const root = scrollRef.current;
    const target = root?.querySelector(`[data-virtual-index="${next}"]`);
    target?.focus?.({ preventScroll: true });
  });
}

/**
 * Virtualized div list. Supports variable row heights and keyboard navigation.
 * The scroll container stays mounted across renders, so scroll position is kept.
 */
export function VirtualizedList({
  items = [],
  estimateSize = 64,
  getItemKey,
  renderItem,
  maxHeight = '65vh',
  className = '',
  ariaLabel,
  overscan = 6,
  empty = null
}) {
  const scrollRef = useRef(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: (index) =>
      getItemKey
        ? getItemKey(items[index], index)
        : items[index]?.id ?? items[index]?._id ?? index
  });

  if (!items.length) return empty;

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      ref={scrollRef}
      role="list"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={(event) => handleRowKeyDown(event, items.length, virtualizer, scrollRef)}
      className={`overflow-y-auto overscroll-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${className}`}
      style={{ maxHeight }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          width: '100%',
          position: 'relative'
        }}
      >
        {virtualItems.map((virtualRow) => {
          const item = items[virtualRow.index];
          return (
            <div
              key={virtualRow.key}
              ref={virtualizer.measureElement}
              data-index={virtualRow.index}
              data-virtual-index={virtualRow.index}
              role="listitem"
              tabIndex={-1}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`
              }}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/50"
            >
              {renderItem(item, virtualRow.index, virtualRow)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Virtualized table body. Pass the existing <thead> as `header` and return the
 * <td> cells from `renderCells`. Row heights are measured, so wrapping text
 * and variable-height rows work. Only visible rows plus overscan are in the DOM.
 */
export function VirtualizedTable({
  items = [],
  header,
  footer = null,
  renderCells,
  getItemKey,
  estimateSize = 44,
  colSpan = 1,
  maxHeight = '65vh',
  className = '',
  tableClassName = 'w-full text-left border-collapse',
  bodyClassName = '',
  rowClassName = '',
  ariaLabel,
  overscan = 8,
  emptyContent = null
}) {
  const scrollRef = useRef(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: (index) =>
      getItemKey
        ? getItemKey(items[index], index)
        : items[index]?.id ?? items[index]?._id ?? items[index]?.code ?? index
  });

  const virtualItems = virtualizer.getVirtualItems();
  const paddingTop = virtualItems.length ? virtualItems[0].start : 0;
  const paddingBottom = virtualItems.length
    ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
    : 0;

  const resolveRowClassName = (item, index) =>
    typeof rowClassName === 'function' ? rowClassName(item, index) : rowClassName;

  return (
    <div
      ref={scrollRef}
      tabIndex={0}
      aria-label={ariaLabel}
      onKeyDown={(event) => handleRowKeyDown(event, items.length, virtualizer, scrollRef)}
      className={`overflow-auto overscroll-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${className}`}
      style={{ maxHeight }}
    >
      <table className={tableClassName}>
        {header}
        <tbody className={bodyClassName}>
          {items.length === 0 ? (
            <tr>
              <td colSpan={colSpan}>{emptyContent}</td>
            </tr>
          ) : (
            <>
              <tr aria-hidden="true" style={{ border: 0 }}>
                <td
                  colSpan={colSpan}
                  style={{ height: paddingTop, padding: 0, border: 0 }}
                />
              </tr>
              {virtualItems.map((virtualRow) => {
                const item = items[virtualRow.index];
                return (
                  <tr
                    key={virtualRow.key}
                    ref={virtualizer.measureElement}
                    data-index={virtualRow.index}
                    data-virtual-index={virtualRow.index}
                    tabIndex={-1}
                    className={`focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 ${resolveRowClassName(item, virtualRow.index)}`}
                  >
                    {renderCells(item, virtualRow.index)}
                  </tr>
                );
              })}
              <tr aria-hidden="true" style={{ border: 0 }}>
                <td
                  colSpan={colSpan}
                  style={{ height: paddingBottom, padding: 0, border: 0 }}
                />
              </tr>
            </>
          )}
        </tbody>
        {footer}
      </table>
    </div>
  );
}
