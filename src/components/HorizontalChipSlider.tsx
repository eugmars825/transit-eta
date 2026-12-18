import React, { useCallback, useEffect, useRef, useState } from 'react';

interface HorizontalChipSliderProps {
  children: React.ReactNode;
  ariaLabel?: string;
  role?: string;
  dataAttr?: Record<string, string>;
  gap?: number;
  className?: string;
}

export const HorizontalChipSlider: React.FC<HorizontalChipSliderProps> = ({
  children,
  ariaLabel,
  role,
  dataAttr,
  gap = 8,
  className = '',
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const sl = el.scrollLeft;
    const overflowPx = sw - cw;
    if (cw <= 0 || overflowPx <= 2) {
      setMetrics((prev) =>
        !prev.hasOverflow && !prev.canScrollLeft && !prev.canScrollRight
          ? prev
          : {
              hasOverflow: false,
              canScrollLeft: false,
              canScrollRight: false,
            }
      );
      return;
    }

    setMetrics({
      hasOverflow: true,
      canScrollLeft: sl > 2,
      canScrollRight: sl < overflowPx - 2,
    });
  }, []);

  useEffect(() => {
    measure();
    const el = scrollRef.current;
    if (!el) return;

    const onScroll = () => measure();
    el.addEventListener('scroll', onScroll, { passive: true });

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            window.requestAnimationFrame(measure);
          })
        : null;
    mo?.observe(el, { childList: true, subtree: true, characterData: true });

    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [measure]);

  const nudge = (delta: number) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };

  return (
    <div
      className={className}
      data-chip-slider="true"
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        minWidth: 0,
      }}
    >
      {metrics.hasOverflow && (
        <button
          type="button"
          data-slider-prev="true"
          aria-label="Scroll left"
          disabled={!metrics.canScrollLeft}
          onClick={() => nudge(-180)}
          className="gq-chip gq-chip--outlined"
          style={{
            width: 26,
            height: 28,
            padding: 0,
            justifyContent: 'center',
            flexShrink: 0,
            color: 'var(--gq-ink)',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
      )}

      <div
        ref={scrollRef}
        role={role}
        aria-label={ariaLabel}
        onWheel={handleWheel}
        className="no-scrollbar"
        {...dataAttr}
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap,
          overflowX: 'auto',
          whiteSpace: 'nowrap',
          scrollBehavior: 'smooth',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {children}
      </div>

      {metrics.hasOverflow && (
        <button
          type="button"
          data-slider-next="true"
          aria-label="Scroll right"
          disabled={!metrics.canScrollRight}
          onClick={() => nudge(180)}
          className="gq-chip gq-chip--outlined"
          style={{
            width: 26,
            height: 28,
            padding: 0,
            justifyContent: 'center',
            flexShrink: 0,
            color: 'var(--gq-ink)',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      )}
    </div>
  );
};
