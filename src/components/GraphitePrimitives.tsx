import React, { useState } from 'react';
import { AsteriskIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, CloseIcon } from './Icons';

interface GraphiteModuleProps {
  title: string;
  meta?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  icon?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  style?: React.CSSProperties;
  className?: string;
  'data-module'?: string;
}

export const GraphiteModule: React.FC<GraphiteModuleProps> = ({
  title,
  meta,
  collapsible = false,
  defaultOpen = true,
  icon,
  headerRight,
  children,
  style,
  className = '',
  ...rest
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={`gq-module gq-blur-fade ${className}`.trim()}
      data-gq-module={rest['data-module'] || 'true'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: open ? 12 : 6,
        ...style,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 24,
          gap: 8,
        }}
      >
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="gq-interactive"
            style={{
              flex: 1,
              minWidth: 0,
              border: 'none',
              background: 'transparent',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--gq-ink)',
              textAlign: 'left',
            }}
          >
            <span style={{ color: 'var(--gq-ink)', display: 'inline-flex', flexShrink: 0 }}>
              {icon || <AsteriskIcon size={15} />}
            </span>
            <span style={{ fontSize: 16, fontWeight: 500, lineHeight: 1.25, flex: 1, minWidth: 0 }}>
              {title}
            </span>
            {meta && (
              <span className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', flexShrink: 0 }}>
                {meta}
              </span>
            )}
            <span style={{ color: 'var(--gq-secondary)', display: 'inline-flex', flexShrink: 0 }}>
              {open ? <ChevronUpIcon size={13} /> : <ChevronDownIcon size={13} />}
            </span>
          </button>
        ) : (
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--gq-ink)' }}>
            <span style={{ color: 'var(--gq-ink)', display: 'inline-flex', flexShrink: 0 }}>
              {icon || <AsteriskIcon size={15} />}
            </span>
            <span style={{ fontSize: 16, fontWeight: 500, lineHeight: 1.25, flex: 1, minWidth: 0 }}>
              {title}
            </span>
            {meta && (
              <span className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', flexShrink: 0 }}>
                {meta}
              </span>
            )}
          </div>
        )}
        {headerRight && <div style={{ flexShrink: 0 }}>{headerRight}</div>}
      </div>

      {open ? (
        <div>{children}</div>
      ) : meta ? (
        <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)' }}>{meta}</div>
      ) : null}
    </section>
  );
};

interface GraphiteChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  outlined?: boolean;
  count?: string | number;
  showCheck?: boolean;
}

export const GraphiteChip: React.FC<GraphiteChipProps> = ({
  selected = false,
  outlined = false,
  count,
  showCheck = true,
  children,
  className = '',
  style,
  ...props
}) => {
  const cls = [
    'gq-chip',
    outlined && !selected ? 'gq-chip--outlined' : '',
    selected ? 'gq-chip--selected' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={cls}
      aria-pressed={selected}
      style={{
        height: 36,
        padding: '0 12px',
        fontSize: 13.5,
        fontWeight: 400,
        whiteSpace: 'nowrap',
        ...style,
      }}
      {...props}
    >
      {selected && showCheck && <CheckIcon size={11} />}
      <span>{children}</span>
      {count !== undefined && (
        <span className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>
          {count}
        </span>
      )}
    </button>
  );
};

interface GraphitePillPairProps {
  ghostLabel: string;
  onGhostClick: () => void;
  primaryLabel: string;
  onPrimaryClick: () => void;
  ghostProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  primaryProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
}

export const GraphitePillPair: React.FC<GraphitePillPairProps> = ({
  ghostLabel,
  onGhostClick,
  primaryLabel,
  onPrimaryClick,
  ghostProps,
  primaryProps,
}) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, width: '100%' }}>
    <button type="button" className="gq-pill-ghost" onClick={onGhostClick} {...ghostProps}>
      {ghostLabel}
    </button>
    <button type="button" className="gq-pill-primary" onClick={onPrimaryClick} {...primaryProps}>
      {primaryLabel}
    </button>
  </div>
);

interface StatusDotChipProps {
  live: boolean;
  label: string;
}

export const StatusDotChip: React.FC<StatusDotChipProps> = ({ live, label }) => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      padding: '4px 9px',
      borderRadius: 'var(--gq-radius)',
      border: '1px solid var(--gq-outline)',
      color: 'var(--gq-ink)',
      fontSize: 12.5,
      fontWeight: 400,
      whiteSpace: 'nowrap',
    }}
  >
    <span className={live ? 'gq-dot-live' : 'gq-dot-sched'} aria-hidden="true" />
    <span>{label}</span>
  </span>
);

interface ToastPillProps {
  message: string | null;
  onDismiss: () => void;
}

export const ToastPill: React.FC<ToastPillProps> = ({ message, onDismiss }) => {
  if (!message) return null;
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 'calc(var(--bottom-bar-height) + var(--nav-bottom-pad) + 14px)',
        left: 16,
        right: 16,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 9500,
      }}
    >
      <div
        role="status"
        aria-live="polite"
        data-toast-pill="true"
        className="gq-blur-fade"
        style={{
          pointerEvents: 'auto',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 12px',
          borderRadius: 'var(--gq-radius)',
          background: 'var(--gq-module)',
          border: '1px solid var(--gq-outline)',
          color: 'var(--gq-ink)',
          fontSize: 13,
          fontWeight: 400,
          maxWidth: '100%',
          boxSizing: 'border-box',
        }}
      >
        <span className="gq-dot-live" aria-hidden="true" />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
          {message}
        </span>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--gq-secondary)',
            width: 22,
            height: 22,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <CloseIcon size={13} />
        </button>
      </div>
    </div>
  );
};
