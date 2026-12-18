import React, { useCallback, useEffect, useState } from 'react';
import type { EtaDisplayMode, FavouriteItem, Lang, PhysicalStop } from '../types/transit';
import type { ReferenceStore } from '../lib/dataStore';
import { fetchPhysicalStopBoard, formatEtaCompact, type StopBoardRow } from '../lib/liveEta';
import { COPY, OPERATOR_LABELS, pickText } from '../lib/i18n';
import { AsteriskIcon, PinIcon, RefreshIcon } from './Icons';
import { GraphiteModule, GraphitePillPair } from './GraphitePrimitives';

interface TransitWidgetProps {
  store: ReferenceStore;
  lang: Lang;
  etaDisplayMode?: EtaDisplayMode;
  onToggleEtaDisplayMode?: () => void;
  favourites: FavouriteItem[];
  onClose?: () => void;
}

export const TransitWidget: React.FC<TransitWidgetProps> = ({
  store,
  lang,
  etaDisplayMode = 'countdown',
  favourites,
  onClose,
}) => {
  const c = COPY[lang];
  const pinned = favourites.filter((f) => f.kind === 'stop' && f.pinned);
  const [boards, setBoards] = useState<Record<string, StopBoardRow[]>>({});
  const [loading, setLoading] = useState(false);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    const next: Record<string, StopBoardRow[]> = {};
    for (const fav of pinned.slice(0, 4)) {
      let ps: PhysicalStop | undefined = fav.stopId ? store.physicalStopsById.get(fav.stopId) : undefined;
      if (!ps && fav.stopId) {
        ps = store.physicalStops.find((s) => s.stopRefs.some((r) => r.stopId === fav.stopId));
      }
      if (ps) {
        next[fav.id] = (await fetchPhysicalStopBoard(store, ps).catch(() => [])).slice(0, 4);
      }
    }
    setBoards(next);
    setLoading(false);
  }, [store, favourites]);

  useEffect(() => {
    refreshAll();
    const id = window.setInterval(refreshAll, 30000);
    return () => window.clearInterval(id);
  }, [refreshAll]);

  return (
    <div
      className="gq-canvas"
      data-transit-widget="true"
      style={{
        width: '100%',
        height: '100%',
        color: 'var(--gq-ink)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <header
        style={{
          paddingTop: 'var(--header-top-inset)',
          paddingLeft: 20,
          paddingRight: 'var(--pane-pad-right)',
          paddingBottom: 10,
          background: 'transparent',
          borderBottom: '1px solid var(--gq-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AsteriskIcon size={15} />
          <span style={{ fontSize: 18, fontWeight: 400 }}>{c.widgetTitle}</span>
        </div>
        <PinIcon size={16} />
      </header>

      <div
        className="no-scrollbar"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 20px var(--scroll-end-gap) 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 300, lineHeight: 1.12, letterSpacing: '-0.6px' }}>
          {c.heroWidgetLead}{' '}
          <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 34 }}>
            {c.heroWidgetAccent}
          </span>
        </h1>

        {pinned.length === 0 ? (
          <div className="gq-module" style={{ fontSize: 14, color: 'var(--gq-secondary)' }}>
            {c.favouritesEmpty}
          </div>
        ) : (
          pinned.map((fav) => {
            const rows = boards[fav.id] || [];
            return (
              <GraphiteModule
                key={fav.id}
                title={pickText(fav.label_en, fav.label_tc, lang)}
                meta={String(rows.length)}
                collapsible
                defaultOpen
                data-module="widget-stop"
              >
                {loading && rows.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>{c.loadingLive}</div>
                ) : rows.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>{c.etaUnavailable}</div>
                ) : (
                  rows.map((r, idx) => {
                    const firstEta = r.etas[0];
                    const isLive = firstEta?.kind === 'live_gps' || firstEta?.kind === 'live_vessel';
                    return (
                      <div
                        key={r.routeId}
                        style={{
                          padding: '10px 0',
                          borderBottom: idx === rows.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <span className="gq-mono" style={{ marginRight: 8, fontSize: 16, fontWeight: 400, color: 'var(--gq-ink)' }}>
                            {r.route}
                          </span>
                          <span style={{ fontSize: 12.5, color: 'var(--gq-secondary)' }}>
                            {OPERATOR_LABELS[r.operator][lang]} &rarr; {pickText(r.dest_en, r.dest_tc, lang)}
                          </span>
                        </div>
                        <span className="gq-mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, color: 'var(--gq-ink)' }}>
                          <span className={isLive ? 'gq-dot-live' : 'gq-dot-sched'} aria-hidden="true" />
                          <span>{firstEta ? formatEtaCompact(firstEta, lang, etaDisplayMode) : c.etaUnavailable}</span>
                        </span>
                      </div>
                    );
                  })
                )}
              </GraphiteModule>
            );
          })
        )}
      </div>

      <div style={{ padding: '10px 20px calc(14px + var(--safe-bottom)) 20px', borderTop: '1px solid var(--gq-hairline)' }}>
        {onClose ? (
          <GraphitePillPair
            ghostLabel={c.back}
            onGhostClick={onClose}
            primaryLabel={c.refreshNow}
            onPrimaryClick={refreshAll}
          />
        ) : (
          <button type="button" className="gq-pill-primary" onClick={refreshAll} style={{ width: '100%' }}>
            <RefreshIcon size={16} />
            <span>{c.refreshNow}</span>
          </button>
        )}
      </div>
    </div>
  );
};
