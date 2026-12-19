import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CityId, EffectiveTheme, EtaDisplayMode, FavouriteItem, Lang, PhysicalStop, TransitRoute } from '../types/transit';
import { CITY_BY_ID } from '../lib/cities';
import { fetchCityNearbyStops } from '../lib/cityStore';
import {
  findPhysicalStopsNear,
  havMeters,
  searchPhysicalStops,
  type ReferenceStore,
} from '../lib/dataStore';
import { COPY, OPERATOR_LABELS, pickText } from '../lib/i18n';
import { ArrowUpRightIcon, AsteriskIcon, CheckIcon, CloseIcon, SearchIcon } from './Icons';
import { HorizontalChipSlider } from './HorizontalChipSlider';
import { TransitMap } from './TransitMap';
import { getSnapHeights, StopSheet, type SheetSnap } from './StopSheet';

interface StopsViewProps {
  store: ReferenceStore;
  cityId: CityId;
  lang: Lang;
  etaDisplayMode?: EtaDisplayMode;
  onToggleEtaDisplayMode?: () => void;
  theme: EffectiveTheme;
  favourites: FavouriteItem[];
  onToggleFavourite: (item: FavouriteItem) => void;
  onOpenRoute: (route: TransitRoute, seq?: number) => void;
  onSendStopToPlan: (stop: PhysicalStop) => void;
  state: {
    searchText: string;
    radius: number;
    selectedStopId: string | null;
    center: { lat: number; lng: number } | null;
    zoom: number;
    listScroll: number;
  };
  onStateChange: (next: StopsViewProps['state']) => void;
}

const RADII = [100, 200, 400, 800];

export const StopsView: React.FC<StopsViewProps> = ({
  store,
  cityId,
  lang,
  etaDisplayMode = 'countdown',
  onToggleEtaDisplayMode,
  theme,
  favourites,
  onToggleFavourite,
  onOpenRoute,
  onSendStopToPlan,
  state,
  onStateChange,
}) => {
  const c = COPY[lang];
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const defaultCenter = cityCfg.center;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [isWide, setIsWide] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : false));
  const [containerHeight, setContainerHeight] = useState(640);
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [showSearchArea, setShowSearchArea] = useState(false);
  const [liveCityStops, setLiveCityStops] = useState<PhysicalStop[] | null>(null);

  const [gpsState, setGpsState] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    status: 'idle' | 'locating' | 'granted' | 'denied';
  }>({
    lat: defaultCenter.lat,
    lng: defaultCenter.lng,
    accuracy: 40,
    status: 'idle',
  });

  const [centerTarget, setCenterTarget] = useState<{ lat: number; lng: number; zoom?: number; seq: number }>({
    lat: state.center?.lat ?? defaultCenter.lat,
    lng: state.center?.lng ?? defaultCenter.lng,
    zoom: state.zoom || cityCfg.zoom,
    seq: 1,
  });

  const activeCenter = state.center || defaultCenter;

  useEffect(() => {
    setCenterTarget((ct) => ({
      lat: state.center?.lat ?? cityCfg.center.lat,
      lng: state.center?.lng ?? cityCfg.center.lng,
      zoom: state.zoom || cityCfg.zoom,
      seq: ct.seq + 1,
    }));
  }, [cityId]);

  const [stopsLoading, setStopsLoading] = useState(false);
  const [stopsError, setStopsError] = useState(false);
  const [stopsRetry, setStopsRetry] = useState(0);

  useEffect(() => {
    if (cityId === 'hk' || state.searchText.trim()) {
      setLiveCityStops(null);
      setStopsLoading(false);
      setStopsError(false);
      return;
    }
    let cancelled = false;
    setStopsLoading(true);
    setStopsError(false);
    fetchCityNearbyStops(cityId, activeCenter.lat, activeCenter.lng, state.radius)
      .then((res) => {
        if (!cancelled) setLiveCityStops(res);
      })
      .catch(() => {
        if (!cancelled) setStopsError(true);
      })
      .finally(() => {
        if (!cancelled) setStopsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cityId, activeCenter.lat, activeCenter.lng, state.radius, state.searchText, stopsRetry]);

  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setContainerHeight(el.clientHeight || 640);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  useEffect(() => {
    if (!state.selectedStopId && listRef.current && state.listScroll > 0) {
      listRef.current.scrollTop = state.listScroll;
    }
  }, [state.selectedStopId]);

  const requestGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsState((g) => ({ ...g, status: 'denied' }));
      return;
    }
    setGpsState((g) => ({ ...g, status: 'locating' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGpsState({
          lat: pt.lat,
          lng: pt.lng,
          accuracy: pos.coords.accuracy || 25,
          status: 'granted',
        });
        onStateChange({ ...state, center: pt, zoom: 16 });
        setCenterTarget((ct) => ({ ...pt, zoom: 16, seq: ct.seq + 1 }));
        setShowSearchArea(false);
      },
      () => {
        setGpsState((g) => ({ ...g, status: 'denied' }));
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, [onStateChange, state]);

  const displayedStops = useMemo(() => {
    if (state.searchText.trim()) {
      const poolMatches = searchPhysicalStops(store, state.searchText, activeCenter, 60);
      if (poolMatches.length > 0 || !liveCityStops) return poolMatches;
      const ql = state.searchText.trim().toLowerCase();
      return liveCityStops.filter(
        (s) => s.name_en.toLowerCase().includes(ql) || s.name_tc.toLowerCase().includes(ql)
      );
    }
    if (liveCityStops && liveCityStops.length > 0) return liveCityStops;
    return findPhysicalStopsNear(store, activeCenter.lat, activeCenter.lng, state.radius);
  }, [store, state.searchText, activeCenter.lat, activeCenter.lng, state.radius, liveCityStops]);

  const selectedStop = useMemo(() => {
    if (!state.selectedStopId) return null;
    return (
      store.physicalStopsById.get(state.selectedStopId) ||
      liveCityStops?.find((s) => s.id === state.selectedStopId) ||
      null
    );
  }, [store, state.selectedStopId, liveCityStops]);

  const selectedStopWithDist = useMemo(() => {
    if (!selectedStop) return null;
    const hit = displayedStops.find((s) => s.id === selectedStop.id);
    if (hit) return hit;
    return {
      ...selectedStop,
      distance: Math.round(havMeters(activeCenter.lat, activeCenter.lng, selectedStop.lat, selectedStop.lng)),
    };
  }, [selectedStop, displayedStops, activeCenter]);

  const handleSelectStop = (ps: PhysicalStop) => {
    const savedScroll = listRef.current?.scrollTop ?? state.listScroll;
    onStateChange({
      ...state,
      selectedStopId: ps.id,
      listScroll: savedScroll,
    });
    setCenterTarget((ct) => ({
      lat: ps.lat,
      lng: ps.lng,
      zoom: Math.max(state.zoom || 16, 16),
      seq: ct.seq + 1,
    }));
    if (!isWide) setSheetSnap('half');
  };

  const handleCloseSheet = () => {
    onStateChange({ ...state, selectedStopId: null });
    setCenterTarget((ct) => ({
      lat: activeCenter.lat,
      lng: activeCenter.lng,
      zoom: state.zoom || 16,
      seq: ct.seq + 1,
    }));
  };

  const { peek, half, full } = getSnapHeights(containerHeight);
  const activeSheetHeight =
    !isWide && selectedStopWithDist
      ? dragHeight !== null
        ? dragHeight
        : sheetSnap === 'full'
        ? full
        : sheetSnap === 'half'
        ? half
        : peek
      : 0;

  return (
    <div
      className="gq-canvas"
      data-stops-view="true"
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Hero Headline + Outlined Search Field + Radius Chips */}
      <div
        style={{
          flexShrink: 0,
          background: 'transparent',
          borderBottom: '1px solid var(--gq-hairline)',
          padding: '10px 20px 10px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: 30,
            fontWeight: 300,
            lineHeight: 1.12,
            letterSpacing: '-0.6px',
            color: 'var(--gq-ink)',
          }}
        >
          {c.heroStopsLead}{' '}
          <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 34 }}>
            {c.heroStopsAccent}
          </span>
        </h1>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div
            className="gq-field"
            style={{
              flex: '1 1 200px',
              height: 42,
              padding: '0 10px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span style={{ color: 'var(--gq-secondary)', display: 'inline-flex', flexShrink: 0 }}>
              <SearchIcon size={15} />
            </span>
            <label
              htmlFor="stops-text-search"
              style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}
            >
              {c.searchStopPlaceholder}
            </label>
            <input
              id="stops-text-search"
              data-stops-search-input="true"
              type="text"
              value={state.searchText}
              placeholder={c.searchStopPlaceholder}
              onChange={(e) => onStateChange({ ...state, searchText: e.target.value })}
              style={{
                flex: 1,
                minWidth: 0,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--gq-ink)',
                fontSize: 14.5,
                fontWeight: 400,
              }}
            />
            {state.searchText && (
              <button
                type="button"
                aria-label="Clear stop search"
                onClick={() => onStateChange({ ...state, searchText: '' })}
                className="gq-interactive"
                style={{ border: 'none', background: 'transparent', color: 'var(--gq-secondary)', padding: 4, display: 'inline-flex' }}
              >
                <CloseIcon size={14} />
              </button>
            )}
          </div>

          <div style={{ flex: '0 1 auto', minWidth: 0, maxWidth: '100%' }}>
            <HorizontalChipSlider
              role="group"
              ariaLabel="Nearby radius"
              dataAttr={{ 'data-radius-group': 'true' }}
              gap={6}
            >
              {RADII.map((r) => {
                const active = state.radius === r;
                return (
                  <button
                    key={r}
                    type="button"
                    data-radius-btn={r}
                    aria-pressed={active}
                    onClick={() => onStateChange({ ...state, radius: r })}
                    className={active ? 'gq-chip gq-chip--selected gq-mono' : 'gq-chip gq-mono'}
                    style={{
                      height: 30,
                      padding: '0 9px',
                      fontSize: 12,
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    {active && <CheckIcon size={10} />}
                    <span>{r}m</span>
                  </button>
                );
              })}
            </HorizontalChipSlider>
          </div>
        </div>
      </div>

      {/* Main map + list/sheet/side-panel container */}
      <div
        ref={containerRef}
        data-stops-body="true"
        style={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          display: 'flex',
          flexDirection: isWide ? 'row' : 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {/* Map Pane */}
          <div
            data-stops-map-pane="true"
            style={{
              position: 'relative',
              width: '100%',
              flex: !isWide && selectedStopWithDist ? 1 : '0 0 46%',
              minHeight: 200,
              borderBottom: '1px solid var(--gq-hairline)',
            }}
          >
            <TransitMap
              cityId={cityId}
              surface="stops"
              theme={theme}
              lang={lang}
              nearbyStops={displayedStops}
              selectedPhysicalStopId={selectedStopWithDist?.id || null}
              onSelectPhysicalStop={handleSelectStop}
              centerTarget={centerTarget}
              userGps={gpsState}
              onRequestGps={requestGps}
              gpsBottomOffsetPx={!isWide && selectedStopWithDist ? Math.min(containerHeight - 100, activeSheetHeight + 12) : 14}
              showSearchArea={showSearchArea}
              onMapMoved={(ctr, zoom, userInitiated) => {
                if (userInitiated) {
                  const movedM = havMeters(activeCenter.lat, activeCenter.lng, ctr.lat, ctr.lng);
                  if (movedM > 120) setShowSearchArea(true);
                  onStateChange({ ...state, zoom });
                }
              }}
              onSearchThisArea={(ctr) => {
                setShowSearchArea(false);
                onStateChange({ ...state, center: ctr });
              }}
            />
          </div>

          {/* Nearby Deduplicated Stops List */}
          {(isWide || !selectedStopWithDist) && (
            <div
              ref={listRef}
              className="no-scrollbar"
              data-nearby-list="true"
              onScroll={(e) => onStateChange({ ...state, listScroll: e.currentTarget.scrollTop })}
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                padding: '12px 20px var(--scroll-end-gap) 20px',
              }}
            >
              {displayedStops.length === 0 && stopsLoading ? (
                <div data-stops-state="loading" role="status" style={{ padding: '20px 4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <AsteriskIcon size={17} />
                  <p style={{ margin: 0, fontSize: 16, fontWeight: 300, color: 'var(--gq-secondary)' }}>
                    {lang === 'tc' ? '正在載入附近車站...' : 'Loading nearby stops...'}
                  </p>
                </div>
              ) : displayedStops.length === 0 && stopsError ? (
                <div data-stops-state="error" style={{ padding: '20px 4px', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
                  <p style={{ margin: 0, fontSize: 16, color: 'var(--gq-ink)' }}>
                    {lang === 'tc' ? '無法載入附近車站。' : 'Could not load nearby stops.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setStopsRetry((n) => n + 1)}
                    className="gq-chip gq-chip--outlined"
                    style={{ height: 44, padding: '0 14px', fontSize: 13 }}
                  >
                    {lang === 'tc' ? '重試' : 'Retry'}
                  </button>
                </div>
              ) : displayedStops.length === 0 ? (
                <div data-stops-state="empty" style={{ padding: '20px 4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <AsteriskIcon size={17} />
                  <p style={{ margin: 0, fontSize: 18, fontWeight: 300, lineHeight: 1.35, color: 'var(--gq-ink)' }}>
                    {c.noNearbyStops}
                  </p>
                </div>
              ) : (
                <div className="gq-module" style={{ padding: '4px 18px' }}>
                  {displayedStops.map((ps, idx) => {
                    const isSel = ps.id === selectedStopWithDist?.id;
                    const isLast = idx === displayedStops.length - 1;
                    const walkMin = ps.distance != null ? Math.max(1, Math.round(ps.distance / 78)) : null;
                    const uniqueLabels: string[] = [];
                    const seen = new Set<string>();
                    for (const rid of ps.routeIds) {
                      const r = store.routesById.get(rid);
                      if (!r) continue;
                      const lbl = `${OPERATOR_LABELS[r.operator][lang]} ${r.route}`;
                      if (!seen.has(lbl)) {
                        seen.add(lbl);
                        uniqueLabels.push(lbl);
                      }
                      if (uniqueLabels.length >= 6) break;
                    }

                    return (
                      <button
                        key={ps.id}
                        type="button"
                        data-nearby-stop-row={ps.id}
                        onClick={() => handleSelectStop(ps)}
                        className="gq-interactive"
                        style={{
                          width: '100%',
                          border: 'none',
                          borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
                          background: isSel ? 'var(--gq-chip)' : 'transparent',
                          padding: '12px 0',
                          textAlign: 'left',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          color: 'var(--gq-ink)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                          <span style={{ fontSize: 15, fontWeight: isSel ? 500 : 400 }}>
                            {pickText(ps.name_en, ps.name_tc, lang)}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            {ps.distance != null && walkMin != null && (
                              <span className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>
                                {ps.distance}m · {walkMin}m
                              </span>
                            )}
                            <ArrowUpRightIcon size={13} />
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {uniqueLabels.map((lbl) => (
                            <span
                              key={lbl}
                              className="gq-mono"
                              style={{
                                fontSize: 11,
                                fontWeight: 400,
                                padding: '2px 7px',
                                borderRadius: 'var(--gq-radius)',
                                border: '1px solid var(--gq-outline)',
                                color: 'var(--gq-text)',
                              }}
                            >
                              {lbl}
                            </span>
                          ))}
                          {ps.routeIds.length > uniqueLabels.length && (
                            <span className="gq-mono" style={{ fontSize: 11, color: 'var(--gq-secondary)', padding: '2px 4px' }}>
                              +{ps.routeIds.length - uniqueLabels.length}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {selectedStopWithDist && (
          <StopSheet
            store={store}
            cityId={cityId}
            stop={selectedStopWithDist}
            lang={lang}
            etaDisplayMode={etaDisplayMode}
            onToggleEtaDisplayMode={onToggleEtaDisplayMode}
            isWide={isWide}
            containerHeight={containerHeight}
            snap={sheetSnap}
            onSnapChange={setSheetSnap}
            dragHeightOverride={dragHeight}
            onDragHeightChange={setDragHeight}
            favourites={favourites}
            onToggleFavourite={onToggleFavourite}
            onOpenRoute={onOpenRoute}
            onDirections={onSendStopToPlan}
            onClose={handleCloseSheet}
          />
        )}
      </div>
    </div>
  );
};
