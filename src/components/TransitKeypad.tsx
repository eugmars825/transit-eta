import React from 'react';
import type { Lang } from '../types/transit';
import { COPY } from '../lib/i18n';
import { BackspaceIcon } from './Icons';

interface TransitKeypadProps {
  query: string;
  validLetters: string[];
  onKey: (ch: string) => void;
  onBackspace: () => void;
  onShowAll: () => void;
  lang: Lang;
}

const DIGIT_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
];

export const TransitKeypad: React.FC<TransitKeypadProps> = ({
  query,
  validLetters,
  onKey,
  onBackspace,
  onShowAll,
  lang,
}) => {
  const c = COPY[lang];

  return (
    <section
      aria-label="Route keypad"
      data-transit-keypad="true"
      style={{
        flexShrink: 0,
        width: '100%',
        background: 'var(--gq-module)',
        borderTop: '1px solid var(--gq-hairline)',
        padding: '8px 12px 10px',
        boxSizing: 'border-box',
        overflow: 'hidden',
        zIndex: 20,
      }}
    >
      <div
        style={{
          maxWidth: 480,
          width: '100%',
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
          gap: 6,
          alignItems: 'stretch',
          boxSizing: 'border-box',
        }}
      >
        {/* Left ~60%: Phone-order 3x4 digit pad */}
        <div
          style={{
            minWidth: 0,
            width: '100%',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gridTemplateRows: 'repeat(4, 52px)',
            gap: 4,
          }}
        >
          {DIGIT_ROWS.flat().map((d) => (
            <button
              key={d}
              type="button"
              data-keypad-key={d}
              onClick={() => onKey(d)}
              className="gq-mono gq-interactive"
              style={{
                height: 52,
                minWidth: 0,
                boxSizing: 'border-box',
                borderRadius: 'var(--gq-radius)',
                border: '1px solid var(--gq-outline)',
                background: 'var(--gq-chip)',
                color: 'var(--gq-ink)',
                fontSize: 22,
                fontWeight: 300,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {d}
            </button>
          ))}

          {/* Bottom-left: Show ALL routes */}
          <button
            type="button"
            data-keypad-action="show-all"
            onClick={onShowAll}
            className="gq-interactive"
            style={{
              height: 52,
              minWidth: 0,
              boxSizing: 'border-box',
              borderRadius: 'var(--gq-radius)',
              border: '1px solid var(--gq-outline)',
              background: 'transparent',
              color: 'var(--gq-ink)',
              fontSize: 12.5,
              fontWeight: 500,
              lineHeight: 1.15,
              padding: '2px 4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
            }}
          >
            {c.showAllRoutes}
          </button>

          {/* Bottom-middle: 0 */}
          <button
            type="button"
            data-keypad-key="0"
            onClick={() => onKey('0')}
            className="gq-mono gq-interactive"
            style={{
              height: 52,
              minWidth: 0,
              boxSizing: 'border-box',
              borderRadius: 'var(--gq-radius)',
              border: '1px solid var(--gq-outline)',
              background: 'var(--gq-chip)',
              color: 'var(--gq-ink)',
              fontSize: 22,
              fontWeight: 300,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            0
          </button>

          {/* Bottom-right: Backspace */}
          <button
            type="button"
            aria-label="Backspace"
            data-keypad-action="backspace"
            disabled={!query}
            onClick={onBackspace}
            className="gq-interactive"
            style={{
              height: 52,
              minWidth: 0,
              boxSizing: 'border-box',
              borderRadius: 'var(--gq-radius)',
              border: '1px solid var(--gq-outline)',
              background: 'var(--gq-chip)',
              color: 'var(--gq-ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <BackspaceIcon size={19} />
          </button>
        </div>

        {/* Right ~40%: Two-column scrolling bar compacting strictly to valid next letters */}
        <div
          className="no-scrollbar"
          data-keypad-letters="true"
          style={{
            minWidth: 0,
            width: '100%',
            height: 220,
            maxHeight: 220,
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gridAutoRows: 52,
            gap: 4,
            paddingRight: 0,
            alignContent: 'start',
          }}
        >
          {validLetters.map((ch) => (
            <button
              key={ch}
              type="button"
              data-keypad-letter={ch}
              onClick={() => onKey(ch)}
              className="gq-mono gq-interactive"
              style={{
                height: 52,
                minWidth: 0,
                boxSizing: 'border-box',
                borderRadius: 'var(--gq-radius)',
                border: '1px solid var(--gq-outline)',
                background: 'transparent',
                color: 'var(--gq-ink)',
                fontSize: 18,
                fontWeight: 400,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {ch}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
