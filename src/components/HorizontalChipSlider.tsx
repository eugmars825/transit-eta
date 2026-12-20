import React, { useRef } from 'react';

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
        width: '100%',
        minWidth: 0,
      }}
    >
      <div
        ref={scrollRef}
        role={role}
        aria-label={ariaLabel}
        onWheel={handleWheel}
        className="no-scrollbar"
        {...dataAttr}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap,
          overflowX: 'auto',
          overflowY: 'hidden',
          whiteSpace: 'nowrap',
          scrollBehavior: 'smooth',
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-x pan-y',
          scrollbarWidth: 'none',
          width: '100%',
          minWidth: 0,
          padding: '1px 0',
        }}
      >
        {children}
      </div>
    </div>
  );
};
