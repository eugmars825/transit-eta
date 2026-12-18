import React, { useEffect, useState } from 'react';
import type { Lang } from '../types/transit';
import { COPY } from '../lib/i18n';
import { AsteriskIcon, BookmarkIcon, PlanIcon, StopsIcon, TransitIcon } from './Icons';

export type NavDestination = 'routes' | 'stops' | 'plan' | 'saved';

interface NavShellProps {
  activeDest: NavDestination;
  onSelectDest: (dest: NavDestination) => void;
  lang: Lang;
  hideNav?: boolean;
  children: React.ReactNode;
}

export const NavShell: React.FC<NavShellProps> = ({
  activeDest,
  onSelectDest,
  lang,
  hideNav = false,
  children,
}) => {
  const c = COPY[lang];
  const [isWide, setIsWide] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : false));

  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const navItems: { id: NavDestination; dataTab: string; label: string; Icon: React.FC<{ size?: number }> }[] = [
    { id: 'routes', dataTab: 'transit', label: c.navRoutes, Icon: TransitIcon },
    { id: 'stops', dataTab: 'stops', label: c.navStops, Icon: StopsIcon },
    { id: 'plan', dataTab: 'plan', label: c.navPlan, Icon: PlanIcon },
    { id: 'saved', dataTab: 'saved', label: c.navSaved, Icon: BookmarkIcon },
  ];

  return (
    <div
      className="gq-canvas"
      data-shell-wide={isWide ? 'true' : 'false'}
      style={{
        display: 'flex',
        flexDirection: isWide ? 'row' : 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      {/* Desktop/landscape >= 1024px: 96px Graphite left rail */}
      {isWide && !hideNav && (
        <nav
          aria-label="Primary navigation"
          data-nav-rail="true"
          style={{
            width: 'var(--rail-width)',
            flexShrink: 0,
            height: '100%',
            background: 'var(--gq-module)',
            borderRight: '1px solid var(--gq-hairline)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            paddingTop: 'calc(18px + env(safe-area-inset-top, 0px))',
            paddingInline: 10,
            gap: 16,
            zIndex: 40,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              color: 'var(--gq-ink)',
              marginBottom: 4,
            }}
          >
            <AsteriskIcon size={18} />
            <span className="gq-mono" style={{ fontSize: 11, fontWeight: 400, color: 'var(--gq-secondary)', textAlign: 'center' }}>
              Transit ETA
            </span>
          </div>

          <div
            role="tablist"
            aria-orientation="vertical"
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {navItems.map(({ id, dataTab, label, Icon }) => {
              const isActive = activeDest === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={label}
                  data-nav-tab={dataTab}
                  onClick={() => onSelectDest(id)}
                  className="gq-interactive"
                  style={{
                    position: 'relative',
                    border: 'none',
                    background: isActive ? 'var(--gq-chip)' : 'transparent',
                    color: isActive ? 'var(--gq-teal)' : 'var(--gq-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    padding: '10px 4px',
                    minHeight: 58,
                    borderRadius: 'var(--gq-radius)',
                    fontSize: 12,
                    fontWeight: isActive ? 500 : 400,
                    transition: 'color 180ms ease, background-color 180ms ease',
                  }}
                >
                  <Icon size={20} />
                  <span style={{ color: isActive ? 'var(--gq-ink)' : 'var(--gq-secondary)' }}>{label}</span>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 9999,
                      background: isActive ? 'var(--gq-teal)' : 'transparent',
                      transition: 'background-color 180ms ease',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Main content pane */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {children}
      </main>

      {/* Portrait/phone < 1024px: Floating Graphite Capsule (4 glyphs + 4px teal dot) */}
      {!isWide && !hideNav && (
        <nav
          aria-label="Primary navigation"
          data-nav-bottom="true"
          style={{
            flexShrink: 0,
            width: '100%',
            padding: '6px 20px var(--nav-bottom-pad)',
            background: 'transparent',
            zIndex: 40,
          }}
        >
          <div
            role="tablist"
            className="gq-tab-capsule"
            style={{
              maxWidth: 'var(--bottom-bar-max)',
              margin: '0 auto',
              height: 54,
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              alignItems: 'center',
              padding: '0 8px',
            }}
          >
            {navItems.map(({ id, dataTab, label, Icon }) => {
              const isActive = activeDest === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={label}
                  data-nav-tab={dataTab}
                  onClick={() => onSelectDest(id)}
                  className="gq-interactive"
                  style={{
                    position: 'relative',
                    border: 'none',
                    background: 'transparent',
                    color: isActive ? 'var(--gq-teal)' : 'var(--gq-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    height: 46,
                    borderRadius: 'var(--gq-radius)',
                    transition: 'color 180ms ease',
                  }}
                >
                  <Icon size={20} />
                  <span
                    aria-hidden="true"
                    data-nav-dot={isActive ? 'active' : 'idle'}
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 9999,
                      background: isActive ? 'var(--gq-teal)' : 'transparent',
                      transition: 'background-color 180ms ease',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
