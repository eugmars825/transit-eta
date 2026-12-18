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
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
    thumbLeftPct: 0,
    thumbWidthPct: 100,
  });
  const [dragging, setDragging] = useState(false);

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
              thumbLeftPct: 0,
              thumbWidthPct: 100,
            }
      );
      return;
    }
    const widthPct = Math.max(18, Math.min(92, (cw / sw) * 100));
    const maxTrackMove = 100 - widthPct;
    const ratio = Math.max(0, Math.min(1, sl / overflowPx));
    const leftPct = ratio * maxTrackMove;

    setMetrics({
      hasOverflow: true,
      canScrollLeft: sl > 2,
      canScrollRight: sl < overflowPx - 2,
      thumbLeftPct: Number(leftPct.toFixed(2)),
      thumbWidthPct: Number(widthPct.toFixed(2)),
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

  const scrubToClientX = useCallback((clientX: number) => {
    const el = scrollRef.current;
    const tr = trackRef.current;
    if (!el || !tr) return;
    const rect = tr.getBoundingClientRect();
    if (rect.width <= 0) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    el.scrollLeft = ratio * maxScroll;
  }, []);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    scrubToClientX(e.clientX);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    scrubToClientX(e.clientX);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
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
        flexDirection: 'column',
        gap: 6,
        minWidth: 0,
      }}
    >
      <div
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
            scrollBehavior: dragging ? 'auto' : 'smooth',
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

      {metrics.hasOverflow && (
        <div
          ref={trackRef}
          data-chip-slider-track="true"
          role="scrollbar"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(metrics.thumbLeftPct)}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          style={{
            height: 6,
            borderRadius: 'var(--gq-radius)',
            background: 'var(--gq-hairline)',
            position: 'relative',
            cursor: 'pointer',
            touchAction: 'none',
            margin: '0 2px',
          }}
        >
          <div
            data-chip-slider-thumb="true"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${metrics.thumbLeftPct}%`,
              width: `${metrics.thumbWidthPct}%`,
              minWidth: 28,
              borderRadius: 'var(--gq-radius)',
              background: dragging ? 'var(--gq-ink)' : 'var(--gq-outline)',
              transition: dragging ? 'none' : 'background 150ms ease',
            }}
          />
        </div>
      )}
    </div>
  );
};
