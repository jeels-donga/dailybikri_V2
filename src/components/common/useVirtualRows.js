import { useEffect, useState } from 'react';

/**
 * Returns the row window that is visible inside a fixed-height scroll box.
 * Rows must have a fixed height so spacer heights stay accurate.
 */
export default function useVirtualRows({ containerRef, count = 0, rowHeight = 48, overscan = 4 }) {
  const [range, setRange] = useState(() => ({
    start: 0,
    end: Math.min(count, Math.ceil(240 / rowHeight) + overscan * 2)
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container || count <= 0) {
      setRange((prev) => (prev.start === 0 && prev.end === 0 ? prev : { start: 0, end: 0 }));
      return undefined;
    }

    let frame = 0;

    const update = () => {
      frame = 0;
      const viewport = container.clientHeight || 240;
      const visible = Math.ceil(viewport / rowHeight) + overscan * 2;
      const maxStart = Math.max(0, count - visible);
      const start = Math.min(
        Math.max(0, Math.floor(container.scrollTop / rowHeight) - overscan),
        maxStart
      );
      const end = Math.min(count, start + visible);
      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };

    update();
    container.addEventListener('scroll', onScroll, { passive: true });

    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update);
      observer.observe(container);
    }

    return () => {
      container.removeEventListener('scroll', onScroll);
      if (observer) observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [containerRef, count, rowHeight, overscan]);

  return {
    ...range,
    topHeight: range.start * rowHeight,
    bottomHeight: Math.max(0, count - range.end) * rowHeight
  };
}
