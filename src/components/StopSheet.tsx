import React, { useCallback, useRef } from 'react';
import type { CityId, EtaDisplayMode, FavouriteItem, Lang, PhysicalStop, TransitRoute } from '../types/transit';
import type { ReferenceStore } from '../lib/dataStore';
import { fetchPhysicalStopBoard, formatEtaCompact, useNoFlickerEta } from '../lib/liveEta';
import { COPY, OPERATOR_LABELS, pickText } from '../lib/i18n';
import { CloseIcon, PinIcon, StarIcon } from './Icons';

export type SheetSnap = 'peek' | 'half' | 'full';

interface StopSheetProps {
  store: ReferenceStore;
  cityId: CityId;
  stop: PhysicalStop;
  lang: Lang;
  etaDisplayMode?: EtaDisplayMode;
  onToggleEtaDisplayMode?: () => void;
  isWide: boolean;
  containerHeight: number;
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  dragHeightOverride: number | null;
  onDragHeightChange: (h: number | null) => void;
  favourites: FavouriteItem[];
  onToggleFavourite: (item: FavouriteItem) => void;
  onOpenRoute: (route: TransitRoute, seq?: number) => void;
  onDirections: (stop: PhysicalStop) => void;
  onClose: () => void;
}

export function getSnapHeights(containerHeight: number): { peek: number; half: number; full: number } {
  const full = Math.max(220, Math.round(containerHeight - 140));
  const half = Math.max(200, Math.round(full * 0.52));
  const peek = Math.min(176, half - 40);
  return { peek, half, full };
}

export const StopSheet: React.FC<StopSheetProps> = ({
  store,
  cityId,
  stop,
  lang,
  etaDisplayMode = 'countdown',
  onToggleEtaDisplayMode,
  isWide,
  containerHeight,
  snap,
  onSnapChange,
  dragHeightOverride,
  onDragHeightChange,
  favourites,
  onToggleFavourite,
  onOpenRoute,
  onDirections,
  onClose,
}) => {
  const c = COPY[lang];
  const dragStartRef = useRef<{ y: number; startH: number; moved: boolean } | null>(null);
  const { peek, half, full } = getSnapHeights(containerHeight);

  const currentHeight =
    dragHeightOverride !== null
      ? dragHeightOverride
      : snap === 'full'
      ? full
      : snap === 'half'
      ? half
      : peek;

  const boardFetcher = useCallback(() => fetchPhysicalStopBoard(store, stop, cityId), [store, stop, cityId]);
  const { data: boardRows, hasSettled, isRefreshing, refreshNow } = useNoFlickerEta(
    `ps:${cityId}:${stop.id}`,
    boardFetcher,
    30000
  );

  const fallbackRows = React.useMemo(() => {
    return stop.routeIds
      .map((rid) => {
        const r = store.routesById.get(rid);
        if (!r) return null;
        const refSet = new Set(stop.stopRefs.filter((sr) => sr.op === r.operator).map((sr) => sr.stopId));
        const seqIdx = Math.max(0, r.stops.findIndex((s) => refSet.has(s)));
        return {
          routeId: r.id,
          operator: r.operator,
          route: r.route,
          dest_en: r.dest_en,
          dest_tc: r.dest_tc,
          seq: seqIdx + 1,
          stopId: r.stops[seqIdx] || '',
          etas: [],
          nextMinutes: null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [store, stop]);

  const effectiveRows = boardRows && boardRows.length > 0 ? boardRows : hasSettled ? (boardRows || []) : fallbackRows;
  const walkMin = stop.distance != null ? Math.max(1, Math.round(stop.distance / 78)) : null;

  const onPointerDownHandle = (e: React.PointerEvent) => {
    if (isWide) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, startH: currentHeight, moved: false };
  };

  const onPointerMoveHandle = (e: React.PointerEvent) => {
    const ds = dragStartRef.current;
    if (!ds) return;
    const dy = ds.y - e.clientY;
    if (Math.abs(dy) > 6) ds.moved = true;
    const next = Math.max(peek, Math.min(full, ds.startH + dy));
    onDragHeightChange(Math.round(next));
  };

  const onPointerUpHandle = (e: React.PointerEvent) => {
    const ds = dragStartRef.current;
    if (!ds) return;
    dragStartRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const finalH = dragHeightOverride ?? currentHeight;
    onDragHeightChange(null);

    if (!ds.moved) {
      onSnapChange(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half');
      return;
    }

    const candidates: { s: SheetSnap; h: number }[] = [
      { s: 'peek', h: peek },
      { s: 'half', h: half },
      { s: 'full', h: full },
    ];
    candidates.sort((a, b) => Math.abs(a.h - finalH) - Math.abs(b.h - finalH));
    onSnapChange(candidates[0].s);
  };

  const stopFavId = `stop:PS:${stop.id}`;
  const isStopPinned = favourites.some((f) => f.id === stopFavId && f.pinned);

  const sheetBody = (
    <div
      data-stop-sheet="true"
      data-sheet-snap={snap}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        background: 'var(--gq-module)',
        overflow: 'hidden',
      }}
    >
      {/* Drag Handle (phone) */}
      {!isWide && (
        <div
          data-sheet-handle="true"
          onPointerDown={onPointerDownHandle}
          onPointerMove={onPointerMoveHandle}
          onPointerUp={onPointerUpHandle}
          onPointerCancel={onPointerUpHandle}
          style={{
            flexShrink: 0,
            padding: '10px 18px 6px',
            display: 'flex',
            justifyContent: 'center',
            touchAction: 'none',
            cursor: 'grab',
            background: 'var(--gq-module)',
          }}
        >
          <div style={{ width: 38, height: 4, borderRadius: 2, background: 'var(--gq-outline)' }} />
        </div>
      )}

      {/* Header */}
      <div
        data-sheet-header="true"
        onPointerDown={!isWide ? onPointerDownHandle : undefined}
        onPointerMove={!isWide ? onPointerMoveHandle : undefined}
        onPointerUp={!isWide ? onPointerUpHandle : undefined}
        style={{
          flexShrink: 0,
          padding: `${isWide ? 16 : 6}px 18px 12px 18px`,
          borderBottom: '1px solid var(--gq-hairline)',
          background: 'var(--gq-module)',
          touchAction: isWide ? 'auto' : 'none',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 500, color: 'var(--gq-ink)', lineHeight: 1.25 }}>
              {pickText(stop.name_en, stop.name_tc, lang)}
            </h2>
            <div className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', marginTop: 3 }}>
              {stop.stopRefs[0]?.stopId || stop.id}
              {stop.distance != null && walkMin != null ? ` · ${c.walkMins(stop.distance, walkMin)}` : ''}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {onToggleEtaDisplayMode && (
              <button
                type="button"
                data-eta-mode-toggle="true"
                aria-pressed={etaDisplayMode === 'clock'}
                aria-label={c.etaModeSwitchAria}
                onClick={onToggleEtaDisplayMode}
                className="gq-chip gq-chip--outlined gq-mono"
                style={{ height: 30, padding: '0 8px', fontSize: 11.5, gap: 4, flexShrink: 0 }}
              >
                <span style={{ color: etaDisplayMode === 'countdown' ? 'var(--gq-ink)' : 'var(--gq-tertiary)', fontWeight: etaDisplayMode === 'countdown' ? 500 : 400 }}>
                  {c.etaModeCountdown}
                </span>
                <span style={{ color: 'var(--gq-outline)' }}>/</span>
                <span style={{ color: etaDisplayMode === 'clock' ? 'var(--gq-ink)' : 'var(--gq-tertiary)', fontWeight: etaDisplayMode === 'clock' ? 500 : 400 }}>
                  {c.etaModeClock}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onToggleFavourite({
                  id: stopFavId,
                  kind: 'stop',
                  stopId: stop.id,
                  pinned: !isStopPinned,
                  label_en: stop.name_en,
                  label_tc: stop.name_tc,
                  sub_en: `${stop.routeIds.length} routes`,
                })
              }
              className={isStopPinned ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
              style={{ height: 30, padding: '0 9px', fontSize: 12, gap: 4 }}
            >
              <PinIcon size={12} />
              <span>{isStopPinned ? c.unpinWidget : c.pinWidget}</span>
            </button>

            <button
              type="button"
              data-sheet-close="true"
              aria-label={c.close}
              onClick={onClose}
              className="gq-chip gq-chip--outlined"
              style={{
                width: 30,
                height: 30,
                padding: 0,
                justifyContent: 'center',
              }}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        {/* Paired 50/50 Ghost Refresh + Teal Primary Directions Capsules */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <button
            type="button"
            data-sheet-refresh="true"
            onClick={refreshNow}
            className="gq-pill-ghost"
            style={{ minHeight: 40, fontSize: 14, padding: '0 12px' }}
          >
            {c.refreshNow}
          </button>

          <button
            type="button"
            data-sheet-directions="true"
            onClick={() => onDirections(stop)}
            className="gq-pill-primary"
            style={{ minHeight: 40, fontSize: 14, padding: '0 12px' }}
          >
            {c.directions}
          </button>
        </div>
      </div>

      {/* Normal-flow ETA Board */}
      <div
        className="no-scrollbar"
        data-sheet-board="true"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          background: 'var(--gq-module)',
          paddingBottom: 'var(--scroll-end-gap)',
        }}
      >
        {effectiveRows.length === 0 ? (
          <div style={{ padding: '18px', fontSize: 13.5, color: 'var(--gq-secondary)' }}>
            {hasSettled ? c.etaUnavailable : c.loadingLive}
          </div>
        ) : (
          effectiveRows.map((row, idx) => {
            const favId = `route:${row.routeId}`;
            const isStarred = favourites.some((f) => f.id === favId);
            const rObj = store.routesById.get(row.routeId);
            const firstEta = row.etas[0];
            const isLive = firstEta?.kind === 'live_gps' || firstEta?.kind === 'live_vessel';
            const isLast = idx === effectiveRows.length - 1;

            return (
              <div
                key={row.routeId}
                data-sheet-board-row={row.route}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '11px 18px',
                  borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
                  background: 'var(--gq-module)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (rObj) onOpenRoute(rObj, row.seq);
                  }}
                  className="gq-interactive"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    textAlign: 'left',
                    display: 'grid',
                    gridTemplateColumns: '104px 1fr auto',
                    alignItems: 'center',
                    gap: 10,
                    color: 'var(--gq-ink)',
                  }}
                >
                  <div style={{ minWidth: 0, overflow: 'hidden' }}>
                    <div
                      className={row.route.length > 5 ? undefined : 'gq-mono'}
                      style={{
                        fontSize: row.route.length > 5 ? 14.5 : 18,
                        fontWeight: row.route.length > 5 ? 400 : 300,
                        lineHeight: 1.15,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {row.route}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--gq-secondary)', marginTop: 2 }}>
                      {OPERATOR_LABELS[row.operator][lang]}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14.5,
                        fontWeight: 400,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {c.toPrefix} {pickText(row.dest_en, row.dest_tc, lang)}
                    </div>
                    <div className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', marginTop: 2 }}>
                      {row.etas.length > 1
                        ? row.etas
                            .slice(1, 3)
                            .map((e) => formatEtaCompact(e, lang, etaDisplayMode))
                            .join(' · ')
                        : isRefreshing
                        ? c.loadingLive
                        : ''}
                    </div>
                  </div>

                  <div className="gq-mono" style={{ textAlign: 'right', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {firstEta && <span className={isLive ? 'gq-dot-live' : 'gq-dot-sched'} aria-hidden="true" />}
                    <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--gq-ink)' }}>
                      {firstEta
                        ? formatEtaCompact(firstEta, lang, etaDisplayMode)
                        : !hasSettled && !boardRows
                        ? '...'
                        : '—'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={isStarred ? c.bookmarked : c.bookmark}
                  onClick={() => {
                    if (!rObj) return;
                    onToggleFavourite({
                      id: favId,
                      kind: 'route',
                      routeId: rObj.id,
                      operator: rObj.operator,
                      label_en: `${rObj.route} (${OPERATOR_LABELS[rObj.operator].en})`,
                      label_tc: `${rObj.route} (${OPERATOR_LABELS[rObj.operator].tc})`,
                      sub_en: `${rObj.orig_en} - ${rObj.dest_en}`,
                      sub_tc: `${rObj.orig_tc} - ${rObj.dest_tc}`,
                    });
                  }}
                  className="gq-interactive"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: isStarred ? 'var(--gq-ink)' : 'var(--gq-secondary)',
                    padding: 6,
                    flexShrink: 0,
                  }}
                >
                  <StarIcon filled={isStarred} size={16} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  if (isWide) {
    return (
      <aside
        data-wide-stop-panel="true"
        style={{
          width: 400,
          flexShrink: 0,
          height: '100%',
          borderLeft: '1px solid var(--gq-hairline)',
          background: 'var(--gq-module)',
          overflow: 'hidden',
        }}
      >
        {sheetBody}
      </aside>
    );
  }

  return (
    <div
      data-phone-sheet-container="true"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: currentHeight,
        zIndex: 1200,
        background: 'var(--gq-module)',
        borderTopLeftRadius: 'var(--gq-radius)',
        borderTopRightRadius: 'var(--gq-radius)',
        borderTop: '1px solid var(--gq-outline)',
        overflow: 'hidden',
        transition: dragHeightOverride === null ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
      }}
    >
      {sheetBody}
    </div>
  );
};
