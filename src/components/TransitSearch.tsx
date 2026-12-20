import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BusFilter,
  CityId,
  EffectiveTheme,
  EtaDisplayMode,
  FavouriteItem,
  Lang,
  MinibusFilter,
  PhysicalStop,
  ReminderItem,
  SearchModeTab,
  ThemePref,
  TransitRoute,
  TransitSubView,
} from '../types/transit';
import { CITY_BY_ID, getCityName, getModeLabel } from '../lib/cities';
import { searchCityRoutesLive } from '../lib/cityStore';
import type { ReferenceStore } from '../lib/dataStore';
import { compareRoutes, filterRoutes, findNearbyRoutes, havMeters } from '../lib/dataStore';
import { COPY, OPERATOR_LABELS, pickText, sanitizeEnDisplay } from '../lib/i18n';
import {
  ArrowUpRightIcon,
  AsteriskIcon,
  BellIcon,
  CheckIcon,
  CloseIcon,
  GpsIcon,
  KeypadIcon,
  PinIcon,
  SearchIcon,
  StarIcon,
  ThemeIcon,
  TrashIcon,
} from './Icons';
import { GraphiteModule, GraphitePillPair } from './GraphitePrimitives';
import { CitySwitcher } from './CitySwitcher';
import { HorizontalChipSlider } from './HorizontalChipSlider';
import { TransitKeypad } from './TransitKeypad';
import { StopsView } from './StopsView';

interface TransitSearchProps {
  store: ReferenceStore;
  cityId: CityId;
  cityLoading: boolean;
  cityError: string | null;
  autoCityGps: boolean;
  locatingGps: boolean;
  onSelectCity: (c: CityId) => void;
  onToggleAutoGps: (enabled: boolean) => void;
  onDetectCityByGps: () => void;
  onRetryCityLoad: () => void;
  lang: Lang;
  onToggleLang: () => void;
  etaDisplayMode?: EtaDisplayMode;
  onToggleEtaDisplayMode?: () => void;
  themePref: ThemePref;
  effectiveTheme: EffectiveTheme;
  onCycleTheme: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  modeTab: SearchModeTab;
  onModeTabChange: (t: SearchModeTab) => void;
  busFilter: BusFilter;
  onBusFilterChange: (f: BusFilter) => void;
  minibusFilter: MinibusFilter;
  onMinibusFilterChange: (f: MinibusFilter) => void;
  subView: TransitSubView;
  onSubViewChange: (v: TransitSubView) => void;
  recentRouteIds: string[];
  favourites: FavouriteItem[];
  reminders: ReminderItem[];
  customRedRoutes: TransitRoute[];
  onToggleFavourite: (item: FavouriteItem) => void;
  onCancelReminder: (id: string) => void;
  onAddCustomRedRoute: (item: Partial<TransitRoute>) => void;
  onDeleteCustomRedRoute: (id: string) => void;
  onOpenRoute: (route: TransitRoute, initialSeq?: number) => void;
  onOpenWidget: () => void;
  onSendStopToPlan: (stop: PhysicalStop) => void;
  scrollPos: number;
  onScrollPosChange: (y: number) => void;
  stopsState: {
    searchText: string;
    radius: number;
    selectedStopId: string | null;
    center: { lat: number; lng: number } | null;
    zoom: number;
    listScroll: number;
  };
  onStopsStateChange: (next: TransitSearchProps['stopsState']) => void;
}

const MODE_TABS: SearchModeTab[] = ['nearby', 'recent', 'all', 'bus', 'minibus', 'mtr', 'lrt', 'tram', 'ferry'];

interface RouteRowProps {
  routeId: string;
  routeNo: string;
  operatorLabel: string;
  destText: string;
  origText: string;
  metaText?: string;
  toWord: string;
  isLast?: boolean;
  subLabel?: string;
  onClick: () => void;
}

const RouteRow: React.FC<RouteRowProps> = ({
  routeId,
  routeNo,
  operatorLabel,
  destText,
  origText,
  metaText,
  toWord,
  isLast = false,
  subLabel,
  onClick,
}) => (
  <button
    type="button"
    data-route-id={routeId}
    data-route-row={routeNo}
    onClick={onClick}
    className="gq-interactive"
    style={{
      width: '100%',
      border: 'none',
      borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
      background: 'transparent',
      padding: '13px 0',
      display: 'grid',
      gridTemplateColumns: '124px 1fr auto',
      alignItems: 'center',
      gap: 12,
      textAlign: 'left',
      minHeight: 58,
    }}
  >
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minWidth: 0, overflow: 'hidden' }}>
      <span
        className={routeNo.length > 5 ? undefined : 'gq-mono'}
        style={{
          fontSize: routeNo.length > 5 ? 15.5 : 20,
          fontWeight: routeNo.length > 5 ? 400 : 300,
          color: 'var(--gq-ink)',
          lineHeight: 1.15,
          letterSpacing: '-0.02em',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          maxWidth: '100%',
        }}
      >
        {routeNo}
      </span>
      <span
        style={{
          fontSize: 11,
          fontWeight: 400,
          color: 'var(--gq-secondary)',
          border: '1px solid var(--gq-outline)',
          borderRadius: 'var(--gq-radius)',
          padding: '1px 6px',
          lineHeight: 1.25,
        }}
      >
        {operatorLabel}
      </span>
    </div>

    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
      <div
        style={{
          fontSize: 15,
          fontWeight: 400,
          color: 'var(--gq-ink)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          lineHeight: 1.3,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)', marginRight: 5 }}>
          {toWord}{' '}
        </span>
        {destText}
      </div>
      <div
        style={{
          fontSize: 13,
          fontWeight: 400,
          color: 'var(--gq-secondary)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          lineHeight: 1.3,
        }}
      >
        {origText}
      </div>
      {subLabel && (
        <div
          data-route-variant="true"
          className="gq-mono"
          style={{ fontSize: 11.5, color: 'var(--gq-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          {subLabel}
        </div>
      )}
      {metaText && (
        <div
          className="gq-mono"
          style={{
            fontSize: 11.5,
            fontWeight: 400,
            color: 'var(--gq-secondary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            lineHeight: 1.25,
          }}
        >
          {metaText}
        </div>
      )}
    </div>

    <span style={{ color: 'var(--gq-secondary)', display: 'inline-flex', flexShrink: 0 }}>
      <ArrowUpRightIcon size={14} />
    </span>
  </button>
);

export const TransitSearch: React.FC<TransitSearchProps> = (props) => {
  const {
    store,
    cityId,
    cityLoading,
    cityError,
    autoCityGps,
    locatingGps,
    onSelectCity,
    onToggleAutoGps,
    onDetectCityByGps,
    onRetryCityLoad,
    lang,
    onToggleLang,
    etaDisplayMode = 'countdown',
    onToggleEtaDisplayMode,
    themePref,
    effectiveTheme,
    onCycleTheme,
    query,
    onQueryChange,
    modeTab,
    onModeTabChange,
    busFilter,
    onBusFilterChange,
    minibusFilter,
    onMinibusFilterChange,
    subView,
    onSubViewChange,
    recentRouteIds,
    favourites,
    reminders,
    customRedRoutes,
    onToggleFavourite,
    onCancelReminder,
    onAddCustomRedRoute,
    onDeleteCustomRedRoute,
    onOpenRoute,
    onOpenWidget,
    onSendStopToPlan,
    scrollPos,
    onScrollPosChange,
    stopsState,
    onStopsStateChange,
  } = props;

  const c = COPY[lang];
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const activeModes = cityCfg.modes || MODE_TABS;

  const modeCounts = useMemo<Record<SearchModeTab, number>>(() => {
    const customRed = cityId === 'hk' ? customRedRoutes : [];
    const seenRecent = new Set<string>();
    let recentCount = 0;
    for (const rid of recentRouteIds) {
      if (seenRecent.has(rid)) continue;
      seenRecent.add(rid);
      if (store.routesById.has(rid) || customRed.some((cr) => cr.id === rid)) {
        recentCount += 1;
      }
    }
    const cityNonHkBus = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'bus').length;
    const cityNonHkMinibus = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'minibus').length;
    const cityNonHkMtr = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'mtr').length;
    const cityNonHkLrt = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'lrt').length;
    const cityNonHkTram = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'tram').length;
    const cityNonHkFerry = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'ferry').length;

    const busCount =
      cityId === 'hk'
        ? store.routesByOperator.KMB.length +
          store.routesByOperator.LWB.length +
          store.routesByOperator.CTB.length +
          store.routesByOperator.NLB.length +
          store.routesByOperator.MTRB.length +
          store.routesByOperator.DB.length +
          store.routesByOperator.PI.length +
          store.routesByOperator.XB.length
        : cityNonHkBus;
    const minibusCount =
      cityId === 'hk'
        ? store.routesByOperator.GMB.length + store.routesByOperator.RMB.length + customRed.length
        : cityNonHkMinibus;

    return {
      nearby: store.routes.length,
      recent: recentCount,
      all: store.routes.length + customRed.length,
      bus: busCount,
      minibus: minibusCount,
      mtr: (cityId === 'hk' ? store.routesByOperator.MTR.length : 0) + cityNonHkMtr,
      lrt: (cityId === 'hk' ? store.routesByOperator.LRT.length : 0) + cityNonHkLrt,
      tram: (cityId === 'hk' ? store.routesByOperator.TRAM.length : 0) + cityNonHkTram,
      ferry: (cityId === 'hk' ? store.routesByOperator.FERRY.length : 0) + cityNonHkFerry,
    };
  }, [store, cityId, recentRouteIds, customRedRoutes]);

  const visibleModes = useMemo<SearchModeTab[]>(() => {
    const storeCity = store.routes[0]?.city || 'hk';
    if (cityLoading || storeCity !== cityId) {
      return activeModes.filter((m) => m !== 'recent' || modeCounts.recent > 0);
    }
    return activeModes.filter((m) => modeCounts[m] > 0);
  }, [activeModes, cityLoading, store.routes, cityId, modeCounts]);

  const visibleBusFilters = useMemo<BusFilter[]>(() => {
    if (cityId !== 'hk') return [];
    return (['all', 'KMB', 'LWB', 'CTB', 'NLB', 'MTRB', 'DB', 'PI', 'XB'] as BusFilter[]).filter((bf) =>
      bf === 'all' ? modeCounts.bus > 0 : (store.routesByOperator[bf]?.length || 0) > 0
    );
  }, [cityId, modeCounts.bus, store.routesByOperator]);

  const visibleMinibusFilters = useMemo<MinibusFilter[]>(() => {
    if (cityId !== 'hk') return [];
    return (['all', 'green', 'red'] as MinibusFilter[]).filter((mf) =>
      mf === 'all'
        ? modeCounts.minibus > 0
        : mf === 'green'
        ? store.routesByOperator.GMB.length > 0
        : store.routesByOperator.RMB.length + customRedRoutes.length > 0
    );
  }, [cityId, modeCounts.minibus, store.routesByOperator, customRedRoutes.length]);

  useEffect(() => {
    const storeCity = store.routes[0]?.city || 'hk';
    if (cityLoading || storeCity !== cityId) return;
    if (visibleModes.length > 0 && !visibleModes.includes(modeTab)) {
      onModeTabChange(visibleModes.includes('all') ? 'all' : visibleModes[0]);
    }
  }, [cityLoading, store.routes, cityId, visibleModes, modeTab, onModeTabChange]);

  useEffect(() => {
    if (cityId === 'hk' && modeTab === 'bus' && busFilter !== 'all' && !visibleBusFilters.includes(busFilter)) {
      onBusFilterChange('all');
    }
  }, [cityId, modeTab, busFilter, visibleBusFilters, onBusFilterChange]);

  useEffect(() => {
    if (
      cityId === 'hk' &&
      modeTab === 'minibus' &&
      minibusFilter !== 'all' &&
      !visibleMinibusFilters.includes(minibusFilter)
    ) {
      onMinibusFilterChange('all');
    }
  }, [cityId, modeTab, minibusFilter, visibleMinibusFilters, onMinibusFilterChange]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [renderCap, setRenderCap] = useState(140);
  const [keypadOpen, setKeypadOpen] = useState(true);
  const [liveCityMatches, setLiveCityMatches] = useState<TransitRoute[]>([]);
  const [nearbyGps, setNearbyGps] = useState<{
    lat: number;
    lng: number;
    status: 'idle' | 'locating' | 'granted' | 'denied';
  }>({ lat: 0, lng: 0, status: 'idle' });

  const requestNearbyGps = (silent = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setNearbyGps((g) => ({ ...g, status: 'denied' }));
      return;
    }
    setNearbyGps((g) => ({ ...g, status: 'locating' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNearbyGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          status: 'granted',
        });
      },
      () => {
        setNearbyGps((g) => ({ ...g, status: 'denied' }));
      },
      { enableHighAccuracy: !silent, timeout: silent ? 5000 : 8000, maximumAge: silent ? 60000 : 15000 }
    );
  };

  useEffect(() => {
    if (subView === 'routes' && modeTab === 'nearby' && nearbyGps.status === 'idle') {
      requestNearbyGps(true);
    }
  }, [subView, modeTab, nearbyGps.status]);

  const nearbyOrigin = useMemo(() => {
    if (nearbyGps.status === 'granted') {
      const dist = havMeters(nearbyGps.lat, nearbyGps.lng, cityCfg.center.lat, cityCfg.center.lng);
      if (dist <= cityCfg.radiusKm * 1000) {
        return { lat: nearbyGps.lat, lng: nearbyGps.lng, usingGps: true };
      }
    }
    return { lat: cityCfg.center.lat, lng: cityCfg.center.lng, usingGps: false };
  }, [nearbyGps, cityCfg]);

  const nearbyResult = useMemo(() => {
    if (modeTab !== 'nearby') {
      return { entries: [], validNextLetters: [] as string[] };
    }
    return findNearbyRoutes(store, nearbyOrigin.lat, nearbyOrigin.lng, {
      query,
      limit: Math.max(120, renderCap),
    });
  }, [modeTab, store, nearbyOrigin.lat, nearbyOrigin.lng, query, renderCap]);

  // Custom RMB add form state
  const [showAddRmb, setShowAddRmb] = useState(false);
  const [rmbCode, setRmbCode] = useState('');
  const [rmbOrig, setRmbOrig] = useState('');
  const [rmbDest, setRmbDest] = useState('');
  const [rmbFare, setRmbFare] = useState('');

  useEffect(() => {
    if (subView === 'routes' && listRef.current && scrollPos > 0) {
      listRef.current.scrollTop = scrollPos;
    }
  }, [subView, modeTab]);

  useEffect(() => {
    setRenderCap(160);
  }, [query, modeTab, busFilter, minibusFilter, subView, cityId]);

  useEffect(() => {
    if ((cityId !== 'syd' && cityId !== 'mel') || !query.trim()) {
      setLiveCityMatches([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      searchCityRoutesLive(cityId, query.trim()).then((res) => {
        if (!cancelled) setLiveCityMatches(res);
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [cityId, query]);

  const { routes: filteredRoutes, validNextLetters } = useMemo(
    () =>
      filterRoutes(store, {
        query,
        modeTab,
        busFilter: cityId === 'hk' ? busFilter : 'all',
        minibusFilter,
        recentRouteIds,
        customRedRoutes: cityId === 'hk' ? customRedRoutes : [],
      }),
    [store, query, modeTab, busFilter, minibusFilter, recentRouteIds, customRedRoutes, cityId]
  );

  // Directional Tram stop entries when browsing HK Tram tab (all 130+ stops searchable)
  const tramStopEntries = useMemo(() => {
    if (cityId !== 'hk' || modeTab !== 'tram') return [];
    const q = query.trim().toLowerCase();
    const wbRoute = store.routesById.get('TRAM|WB|O');
    const ebRoute = store.routesById.get('TRAM|EB|O');
    const hvRoute = store.routesById.get('TRAM|HV|O');
    const entries: { id: string; code: string; dirLabel: string; name_en: string; name_tc: string; route: TransitRoute; seq: number }[] = [];
    for (const rt of [wbRoute, ebRoute, hvRoute]) {
      if (!rt) continue;
      rt.stops.forEach((sid, idx) => {
        const st = store.stopsByOp.TRAM?.[sid];
        if (!st) return;
        const match =
          !q ||
          st.name_en.toLowerCase().includes(q) ||
          st.name_tc.toLowerCase().includes(q) ||
          (st.code || '').toLowerCase().startsWith(q);
        if (match) {
          entries.push({
            id: `${rt.id}:${sid}:${idx}`,
            code: st.code || String(idx + 1),
            dirLabel:
              rt.routeCode === 'WB'
                ? lang === 'tc'
                  ? '西行電車'
                  : 'Tram WB'
                : rt.routeCode === 'EB'
                ? lang === 'tc'
                  ? '東行電車'
                  : 'Tram EB'
                : lang === 'tc'
                ? '跑馬地圈'
                : 'Tram HV',
            name_en: st.name_en,
            name_tc: st.name_tc,
            route: rt,
            seq: idx + 1,
          });
        }
      });
    }
    return entries;
  }, [modeTab, query, store, lang]);

  const showKeypad =
    subView === 'routes' &&
    keypadOpen &&
    modeTab !== 'mtr' &&
    modeTab !== 'ferry';

  const visibleRoutes = useMemo(() => {
    let base: TransitRoute[];
    if (modeTab === 'all' && !query.trim()) {
      base = [...store.routes].sort(compareRoutes).slice(0, renderCap);
    } else {
      base = filteredRoutes.slice(0, renderCap);
    }
    if (liveCityMatches.length > 0 && (cityId === 'syd' || cityId === 'mel')) {
      const seenIds = new Set(base.map((r) => r.id));
      const extras = liveCityMatches.filter((r) => {
        if (seenIds.has(r.id)) return false;
        if (modeTab !== 'all' && modeTab !== 'recent' && r.cityMode && r.cityMode !== modeTab) return false;
        return true;
      });
      return [...base, ...extras].slice(0, renderCap);
    }
    return base;
  }, [filteredRoutes, modeTab, query, renderCap, store.routes, liveCityMatches, cityId]);

  const totalMatchCount = useMemo(() => {
    if (modeTab === 'nearby') {
      return nearbyResult.entries.length;
    }
    if (cityId === 'hk' && modeTab === 'tram') {
      return filteredRoutes.length + tramStopEntries.length;
    }
    if (liveCityMatches.length > 0 && (cityId === 'syd' || cityId === 'mel')) {
      return Math.max(filteredRoutes.length, visibleRoutes.length);
    }
    return filteredRoutes.length;
  }, [cityId, modeTab, nearbyResult.entries.length, filteredRoutes.length, tramStopEntries.length, liveCityMatches.length, visibleRoutes.length]);

  const pinnedStops = useMemo(
    () => favourites.filter((f) => f.kind === 'stop' && f.pinned),
    [favourites]
  );

  // Rows that would look identical (same operator, number, origin and destination) get a variant label.
  const variantLabels = useMemo(() => {
    const groups = new Map<string, TransitRoute[]>();
    for (const r of store.routes) {
      const norm = (t: string) => (t || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
      const k = `${r.operator}|${r.route}|${norm(r.orig_en)}|${norm(r.dest_en)}`;
      const g = groups.get(k);
      if (g) g.push(r);
      else groups.set(k, [r]);
    }
    const out = new Map<string, string>();
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const stopName = (r: TransitRoute, idx: number): string => {
        const id = idx < 0 ? r.stops?.[r.stops.length - 1] : r.stops?.[idx];
        const st = id ? store.stopsByOp[r.operator]?.[id] : undefined;
        return st ? pickText(st.name_en, st.name_tc, lang) : '';
      };
      const info = g.map((r) => ({
        r,
        first: stopName(r, 0),
        last: stopName(r, -1),
        count: r.stops?.length ?? 0,
        jt: r.jt != null ? String(r.jt) : '',
        via: stopName(r, Math.floor((r.stops?.length ?? 0) / 2)),
        second: stopName(r, 1),
        st: r.serviceType || '',
      }));
      const differs = (f: (x: (typeof info)[number]) => string) => new Set(info.map(f)).size > 1;
      const dFirst = differs((x) => x.first);
      const dLast = differs((x) => x.last);
      const dCount = differs((x) => String(x.count));
      const dJt = info.every((x) => x.jt) && differs((x) => x.jt);
      const dSecond = differs((x) => x.second);
      const dVia = differs((x) => x.via);
      const dSt = differs((x) => x.st);
      const tc = lang === 'tc';
      info.forEach((x, i) => {
        const parts: string[] = [];
        if (dSt && x.st) parts.push(tc ? `班次類型 ${x.st}` : `Service type ${x.st}`);
        if (dFirst && x.first) parts.push(tc ? `首站 ${x.first}` : `starts at ${x.first}`);
        if (dLast && x.last) parts.push(tc ? `末站 ${x.last}` : `ends at ${x.last}`);
        if (dCount && x.count) parts.push(tc ? `${x.count} 站` : `${x.count} stops`);
        if (dJt && x.jt) parts.push(tc ? `約 ${x.jt} 分鐘` : `~${x.jt} min`);
        // Same endpoints and counts: use the route path itself to tell rows apart.
        if (parts.length === 0 || (!dFirst && !dLast && !dSt && !dJt && dCount === false)) {
          if (dSecond && x.second) parts.push(tc ? `經 ${x.second}` : `via ${x.second}`);
          else if (dVia && x.via) parts.push(tc ? `經 ${x.via}` : `via ${x.via}`);
        }
        // Nothing real differs: keep rows distinct with their position in the group.
        if (parts.length === 0) {
          parts.push(tc ? `變體 ${i + 1}/${g.length}` : `Variant ${i + 1} of ${g.length}`);
          if (x.count) parts.push(tc ? `${x.count} 站` : `${x.count} stops`);
        }
        out.set(x.r.id, parts.join(' · '));
      });
    }
    return out;
  }, [store.routes, store.stopsByOp, lang]);

  const renderOperatorLabel = (r: TransitRoute): string => {
    if (r.operator === 'FERRY' && r.ferryOperator) {
      return lang === 'en' ? sanitizeEnDisplay(r.ferryOperator, 'Ferry') : r.ferryOperator;
    }
    return OPERATOR_LABELS[r.operator][lang];
  };

  return (
    <div
      className="gq-canvas"
      data-transit-view={subView}
      data-active-city={cityId}
      data-store-city={store.routes[0]?.city || 'hk'}
      data-city-loading={cityLoading ? 'true' : 'false'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* Top Canvas Nav Bar (52px + safe-area, transparent over grid, bottom hairline) */}
      <header
        data-transit-header="true"
        style={{
          flexShrink: 0,
          background: 'transparent',
          paddingTop: 'var(--header-top-inset)',
          paddingLeft: 20,
          paddingRight: 'var(--pane-pad-right)',
          paddingBottom: 10,
          borderBottom: '1px solid var(--gq-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--gq-ink)', display: 'inline-flex', flexShrink: 0 }}>
            <AsteriskIcon size={16} />
          </span>
          <span
            style={{
              fontSize: 17,
              fontWeight: 400,
              color: 'var(--gq-ink)',
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
            }}
          >
            {c.appTitle}
          </span>
          <CitySwitcher
            cityId={cityId}
            autoCityGps={autoCityGps}
            locatingGps={locatingGps}
            lang={lang}
            onSelectCity={onSelectCity}
            onToggleAutoGps={onToggleAutoGps}
            onDetectCityByGps={onDetectCityByGps}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            data-theme-toggle="true"
            data-theme-pref={themePref}
            aria-label={`Theme: ${c.themeLabel(themePref)}`}
            onClick={onCycleTheme}
            className="gq-chip gq-chip--outlined"
            style={{
              height: 32,
              padding: '0 10px',
              fontSize: 12.5,
              gap: 5,
            }}
          >
            <ThemeIcon mode={themePref} size={14} />
            <span>{c.themeLabel(themePref)}</span>
          </button>

          <button
            type="button"
            data-lang-toggle="true"
            aria-label="Toggle language"
            onClick={onToggleLang}
            className="gq-chip gq-chip--outlined"
            style={{
              height: 32,
              minWidth: 38,
              padding: '0 10px',
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--gq-ink)',
              justifyContent: 'center',
            }}
          >
            {c.langSwitch}
          </button>
        </div>
      </header>

      {/* Main subview body */}
      {subView === 'stops' ? (
        <StopsView
          store={store}
          cityId={cityId}
          lang={lang}
          etaDisplayMode={etaDisplayMode}
          onToggleEtaDisplayMode={onToggleEtaDisplayMode}
          theme={effectiveTheme}
          favourites={favourites}
          onToggleFavourite={onToggleFavourite}
          onOpenRoute={onOpenRoute}
          onSendStopToPlan={onSendStopToPlan}
          state={stopsState}
          onStateChange={onStopsStateChange}
        />
      ) : subView === 'favourites' ? (
        <div
          className="no-scrollbar"
          data-favourites-view="true"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 20px var(--scroll-end-gap) 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Single italic serif accent word for Saved screen */}
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 4 }}>
            <h1 style={{ margin: 0, fontSize: 30, fontWeight: 300, lineHeight: 1.12, letterSpacing: '-0.6px', color: 'var(--gq-ink)' }}>
              {c.heroSavedLead}{' '}
              <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 34 }}>
                {c.heroSavedAccent}
              </span>
            </h1>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                data-subview-btn="stops"
                aria-pressed={false}
                onClick={() => onSubViewChange('stops')}
                className="gq-chip gq-chip--outlined"
                style={{ height: 30, padding: '0 10px', fontSize: 12.5 }}
              >
                {c.subViews.stops}
              </button>
              <button
                type="button"
                data-subview-btn="favourites"
                aria-pressed={true}
                onClick={() => onSubViewChange('routes')}
                className="gq-chip gq-chip--selected"
                style={{ height: 30, padding: '0 10px', fontSize: 12.5 }}
              >
                <CheckIcon size={11} />
                <span>{c.subViews.favourites}</span>
              </button>
            </div>
          </div>

          {(cityLoading || cityError) && (
            <div
              data-saved-status={cityLoading ? 'loading' : 'error'}
              role="status"
              style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13.5, color: cityError && !cityLoading ? 'var(--gq-ink)' : 'var(--gq-secondary)' }}
            >
              <span>{cityLoading ? c.loadingCityData : cityError}</span>
              {!cityLoading && cityError && (
                <button
                  type="button"
                  onClick={onRetryCityLoad}
                  className="gq-chip gq-chip--outlined"
                  style={{ height: 44, padding: '0 14px', fontSize: 13 }}
                >
                  {c.cityDataRetry}
                </button>
              )}
            </div>
          )}

          <GraphiteModule
            title={c.pinnedStopsTitle}
            meta={String(pinnedStops.length)}
            collapsible
            defaultOpen
            data-module="pinned-stops"
            headerRight={
              <button
                type="button"
                onClick={onOpenWidget}
                className="gq-chip gq-chip--outlined"
                style={{ height: 28, padding: '0 10px', fontSize: 12 }}
              >
                {c.widgetTitle}
              </button>
            }
          >
            {pinnedStops.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                {c.favouritesEmpty}
              </p>
            ) : (
              pinnedStops.map((ps, idx) => (
                <div
                  key={ps.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 0',
                    borderBottom: idx === pinnedStops.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--gq-ink)' }}>
                      {pickText(ps.label_en, ps.label_tc, lang)}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>
                      {pickText(ps.sub_en, ps.sub_tc, lang)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={c.unpinWidget}
                    onClick={() => onToggleFavourite(ps)}
                    className="gq-interactive"
                    style={{ border: 'none', background: 'transparent', color: 'var(--gq-ink)', padding: 6 }}
                  >
                    <PinIcon size={15} />
                  </button>
                </div>
              ))
            )}
          </GraphiteModule>

          <GraphiteModule
            title={c.subViews.favourites}
            meta={String(favourites.length)}
            collapsible
            defaultOpen
            data-module="saved-favourites"
          >
            {favourites.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                {c.favouritesEmpty}
              </p>
            ) : (
              favourites.map((fav, idx) => (
                <div
                  key={fav.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 0',
                    borderBottom: idx === favourites.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                    gap: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (fav.routeId) {
                        const r = store.routesById.get(fav.routeId);
                        if (r) onOpenRoute(r);
                      }
                    }}
                    className="gq-interactive"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                      flex: 1,
                      padding: 0,
                      color: 'var(--gq-ink)',
                    }}
                  >
                    <div style={{ fontSize: 15, fontWeight: 400 }}>{pickText(fav.label_en, fav.label_tc, lang)}</div>
                    {fav.sub_en && (
                      <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>
                        {pickText(fav.sub_en, fav.sub_tc, lang)}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Remove favourite"
                    onClick={() => onToggleFavourite(fav)}
                    className="gq-interactive"
                    style={{ border: 'none', background: 'transparent', color: 'var(--gq-ink)', padding: 6 }}
                  >
                    <StarIcon filled size={16} />
                  </button>
                </div>
              ))
            )}
          </GraphiteModule>

          <GraphiteModule
            title={c.remindersTitle}
            meta={String(reminders.length)}
            collapsible
            defaultOpen
            icon={<BellIcon size={15} />}
            data-module="reminders"
          >
            {reminders.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                {c.remindersEmpty}
              </p>
            ) : (
              reminders.map((rem, idx) => {
                const routeLbl =
                  lang === 'tc'
                    ? rem.routeLabelTc || rem.routeLabel
                    : sanitizeEnDisplay(rem.routeLabelEn || rem.routeLabel, rem.routeId);
                return (
                  <div
                    key={rem.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 0',
                      borderBottom: idx === reminders.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--gq-ink)' }}>{routeLbl}</div>
                      <div className="gq-mono" style={{ fontSize: 12.5, color: 'var(--gq-secondary)' }}>
                        {pickText(rem.stopName_en, rem.stopName_tc, lang)} · {rem.minutesBefore}m
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCancelReminder(rem.id)}
                      className="gq-chip gq-chip--outlined"
                      style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                    >
                      {c.cancelReminder}
                    </button>
                  </div>
                );
              })
            )}
          </GraphiteModule>

          <GraphiteModule
            title={c.customRmbTitle}
            meta={String(customRedRoutes.length)}
            collapsible
            defaultOpen
            data-module="custom-rmb"
            headerRight={
              <button
                type="button"
                onClick={() => setShowAddRmb((v) => !v)}
                className="gq-chip gq-chip--outlined"
                style={{ height: 28, padding: '0 10px', fontSize: 12 }}
              >
                {c.addCustomRmb}
              </button>
            }
          >
            {showAddRmb && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                  {c.routeCodeLabel}
                  <input
                    value={rmbCode}
                    onChange={(e) => setRmbCode(e.target.value)}
                    placeholder="e.g. RMB MK-TW"
                    className="gq-field"
                    style={{ width: '100%', height: 44, padding: '0 12px', marginTop: 4, fontSize: 14.5 }}
                  />
                </label>
                <label style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                  {c.originLabel}
                  <input
                    value={rmbOrig}
                    onChange={(e) => setRmbOrig(e.target.value)}
                    className="gq-field"
                    style={{ width: '100%', height: 44, padding: '0 12px', marginTop: 4, fontSize: 14.5 }}
                  />
                </label>
                <label style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                  {c.destLabel}
                  <input
                    value={rmbDest}
                    onChange={(e) => setRmbDest(e.target.value)}
                    className="gq-field"
                    style={{ width: '100%', height: 44, padding: '0 12px', marginTop: 4, fontSize: 14.5 }}
                  />
                </label>
                <label style={{ fontSize: 13, fontWeight: 400, color: 'var(--gq-secondary)' }}>
                  {c.fareOptLabel}
                  <input
                    value={rmbFare}
                    onChange={(e) => setRmbFare(e.target.value)}
                    type="number"
                    step="0.5"
                    className="gq-field"
                    style={{ width: '100%', height: 44, padding: '0 12px', marginTop: 4, fontSize: 14.5 }}
                  />
                </label>
                <GraphitePillPair
                  ghostLabel={c.close}
                  onGhostClick={() => setShowAddRmb(false)}
                  primaryLabel={c.save}
                  onPrimaryClick={() => {
                    if (!rmbOrig.trim() && !rmbDest.trim()) return;
                    const codeClean = (rmbCode.trim() || 'RMB').replace(/[^\x20-\x7E]/g, '') || 'RMB';
                    const origClean = sanitizeEnDisplay(rmbOrig.trim(), 'Origin');
                    const destClean = sanitizeEnDisplay(rmbDest.trim(), 'Destination');
                    onAddCustomRedRoute({
                      route: codeClean,
                      orig_en: origClean,
                      orig_tc: rmbOrig.trim() || '起點',
                      dest_en: destClean,
                      dest_tc: rmbDest.trim() || '終點',
                      fare: rmbFare ? Number(rmbFare) : null,
                    });
                    setRmbCode('');
                    setRmbOrig('');
                    setRmbDest('');
                    setRmbFare('');
                    setShowAddRmb(false);
                  }}
                />
              </div>
            )}

            {customRedRoutes.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--gq-secondary)' }}>
                {lang === 'tc' ? '尚未新增自訂紅色小巴路線。' : 'No custom red minibus routes yet.'}
              </p>
            ) : (
              customRedRoutes.map((cr, idx) => (
                <div
                  key={cr.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 0',
                    borderBottom: idx === customRedRoutes.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                  }}
                >
                  <div>
                    <div className="gq-mono" style={{ fontSize: 14, fontWeight: 400, color: 'var(--gq-ink)' }}>
                      {cr.route}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>
                      {pickText(cr.orig_en, cr.orig_tc, lang)} &rarr; {pickText(cr.dest_en, cr.dest_tc, lang)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={c.delete}
                    onClick={() => onDeleteCustomRedRoute(cr.id)}
                    className="gq-interactive"
                    style={{ border: 'none', background: 'transparent', color: 'var(--gq-ink)', padding: 6 }}
                  >
                    <TrashIcon size={15} />
                  </button>
                </div>
              ))
            )}
          </GraphiteModule>

          <footer style={{ padding: '4px 0 8px', fontSize: 12, color: 'var(--gq-secondary)', lineHeight: 1.5 }}>
            <span>{c.creditsHeading}:</span> {c.creditsBody}
          </footer>
        </div>
      ) : (
        /* Routes Search List + Keypad */
        <>
          {/* Hero Headline + Outlined Query Field + Mode Chips sitting cleanly on grid */}
          <div
            style={{
              flexShrink: 0,
              padding: '12px 20px 10px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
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
                {getCityName(cityId, lang)}{' '}
                <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 34 }}>
                  {c.heroRoutesAccent}
                </span>
              </h1>

              {/* Subview quick chips (preserves [data-subview-btn="stops"|"favourites"]) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {(['stops', 'favourites'] as const).map((sv) => (
                  <button
                    key={sv}
                    type="button"
                    data-subview-btn={sv}
                    aria-pressed={false}
                    onClick={() => onSubViewChange(sv)}
                    className="gq-chip gq-chip--outlined"
                    style={{
                      height: 28,
                      padding: '0 9px',
                      fontSize: 12,
                    }}
                  >
                    {c.subViews[sv]}
                  </button>
                ))}
              </div>
            </div>

            {/* Outlined search field */}
            <div
              className="gq-field"
              style={{
                minHeight: 46,
                padding: '4px 4px 4px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span style={{ color: 'var(--gq-secondary)', display: 'inline-flex', flexShrink: 0 }}>
                <SearchIcon size={16} />
              </span>
              <label
                htmlFor="transit-route-input"
                style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}
              >
                {c.searchRoutePlaceholder}
              </label>
              <input
                id="transit-route-input"
                data-route-search-input="true"
                type="text"
                value={query}
                placeholder={c.searchRoutePlaceholder}
                onChange={(e) => {
                  onQueryChange(e.target.value);
                  if (subView !== 'routes') onSubViewChange('routes');
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--gq-ink)',
                  fontSize: 15,
                  fontWeight: 400,
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onQueryChange('')}
                  className="gq-interactive"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--gq-secondary)',
                    width: 28,
                    height: 28,
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <CloseIcon size={14} />
                </button>
              )}
              {modeTab !== 'mtr' && modeTab !== 'ferry' && (
                <button
                  type="button"
                  data-keypad-toggle="true"
                  aria-pressed={keypadOpen}
                  aria-label={keypadOpen ? c.keypadHide : c.keypadShow}
                  onClick={() => setKeypadOpen((v) => !v)}
                  className="gq-chip gq-chip--outlined"
                  style={{
                    height: 36,
                    padding: '0 10px',
                    fontSize: 12,
                    borderRadius: 'var(--gq-radius)',
                    color: 'var(--gq-ink)',
                    gap: 5,
                    flexShrink: 0,
                    justifyContent: 'center',
                  }}
                >
                  <KeypadIcon size={12} />
                  <span>{keypadOpen ? c.keypadHide : c.keypadShow}</span>
                </button>
              )}
            </div>

            {/* Mode filter chips slider */}
            {visibleModes.length > 0 && (
              <HorizontalChipSlider
                role="tablist"
                ariaLabel="Transit modes"
                dataAttr={{ 'data-mode-tabs': 'true' }}
              >
                {visibleModes.map((t) => {
                  const active = modeTab === t && subView === 'routes';
                  return (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-mode-tab={t}
                      onClick={() => {
                        onModeTabChange(t);
                        if (subView !== 'routes') onSubViewChange('routes');
                      }}
                      className={active ? 'gq-chip gq-chip--selected' : 'gq-chip'}
                      style={{
                        height: 34,
                        padding: '0 12px',
                        fontSize: 13.5,
                        flexShrink: 0,
                      }}
                    >
                      {active && <CheckIcon size={11} />}
                      <span>{getModeLabel(cityId, t, c.tabs[t], lang)}</span>
                    </button>
                  );
                })}
              </HorizontalChipSlider>
            )}

            {/* Operator sub-filter chips slider (HK Bus includes KMB, LWB, Citybus, NLB, Discovery Bay, Park Island) */}
            {cityId === 'hk' && subView === 'routes' && modeTab === 'bus' && visibleBusFilters.length > 0 && (
              <HorizontalChipSlider
                role="group"
                ariaLabel="Bus operators"
                dataAttr={{ 'data-bus-filters': 'true' }}
              >
                {visibleBusFilters.map((bf) => {
                  const active = busFilter === bf;
                  return (
                    <button
                      key={bf}
                      type="button"
                      data-bus-filter={bf}
                      aria-pressed={active}
                      onClick={() => onBusFilterChange(bf)}
                      className={active ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                      style={{ height: 28, padding: '0 10px', fontSize: 12.5, flexShrink: 0 }}
                    >
                      {active && <CheckIcon size={10} />}
                      <span>{c.busFilters[bf]}</span>
                    </button>
                  );
                })}
              </HorizontalChipSlider>
            )}

            {cityId === 'hk' && subView === 'routes' && modeTab === 'minibus' && visibleMinibusFilters.length > 0 && (
              <HorizontalChipSlider
                role="group"
                ariaLabel="Minibus types"
                dataAttr={{ 'data-minibus-filters': 'true' }}
              >
                {visibleMinibusFilters.map((mf) => {
                  const active = minibusFilter === mf;
                  return (
                    <button
                      key={mf}
                      type="button"
                      data-minibus-filter={mf}
                      aria-pressed={active}
                      onClick={() => onMinibusFilterChange(mf)}
                      className={active ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                      style={{ height: 28, padding: '0 10px', fontSize: 12.5, flexShrink: 0 }}
                    >
                      {active && <CheckIcon size={10} />}
                      <span>{c.minibusFilters[mf]}</span>
                    </button>
                  );
                })}
              </HorizontalChipSlider>
            )}
          </div>

          {/* Stacked Module Route List */}
          <div
            ref={listRef}
            className="no-scrollbar"
            data-routes-list="true"
            onScroll={(e) => {
              const el = e.currentTarget;
              onScrollPosChange(el.scrollTop);
              if (el.scrollTop + el.clientHeight > el.scrollHeight - 280 && renderCap < filteredRoutes.length) {
                setRenderCap((n) => n + 200);
              }
            }}
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '2px 20px var(--scroll-end-gap) 20px',
            }}
          >
            {modeTab === 'nearby' && !cityLoading && (
              <div
                data-nearby-gps-bar="true"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '2px 2px 8px',
                  fontSize: 12,
                  color: 'var(--gq-secondary)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <span className={nearbyOrigin.usingGps ? 'gq-dot-live' : 'gq-dot-sched'} aria-hidden="true" />
                  <span>
                    {nearbyOrigin.usingGps
                      ? c.nearbyUsingGps
                      : c.nearbyUsingCenter(getCityName(cityId, lang))}
                  </span>
                </span>
                <button
                  type="button"
                  data-nearby-gps-btn="true"
                  onClick={() => requestNearbyGps(false)}
                  className="gq-chip gq-chip--outlined"
                  style={{
                    height: 28,
                    padding: '0 9px',
                    fontSize: 11.5,
                    color: 'var(--gq-ink)',
                    borderColor: nearbyOrigin.usingGps ? 'var(--gq-teal)' : 'var(--gq-outline)',
                    gap: 4,
                    flexShrink: 0,
                  }}
                >
                  <GpsIcon size={12} />
                  <span>{nearbyGps.status === 'locating' ? c.gpsLocating : c.nearbyUpdateGps}</span>
                </button>
              </div>
            )}
            {!cityLoading && totalMatchCount > 0 && (
              <div
                data-route-count={totalMatchCount}
                className="gq-mono"
                style={{
                  fontSize: 11.5,
                  color: 'var(--gq-secondary)',
                  padding: '2px 2px 8px',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>
                  {lang === 'tc'
                    ? `${totalMatchCount.toLocaleString()} 條路線`
                    : totalMatchCount === 1
                    ? '1 route'
                    : `${totalMatchCount.toLocaleString()} routes`}
                </span>
                {modeTab !== 'nearby' && visibleRoutes.length < totalMatchCount && (
                  <span>
                    {lang === 'tc' ? `顯示前 ${visibleRoutes.length}` : `Showing ${visibleRoutes.length}`}
                  </span>
                )}
              </div>
            )}
            {cityLoading ? (
              <div style={{ padding: '28px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <AsteriskIcon size={18} />
                <p style={{ margin: 0, fontSize: 17, fontWeight: 300, lineHeight: 1.35, color: 'var(--gq-secondary)' }}>
                  {c.loadingCityData}
                </p>
              </div>
            ) : cityError && visibleRoutes.length === 0 ? (
              <div style={{ padding: '28px 6px', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
                <AsteriskIcon size={18} />
                <p style={{ margin: 0, fontSize: 15, fontWeight: 400, lineHeight: 1.4, color: 'var(--gq-ink)' }}>
                  {cityError}
                </p>
                <button
                  type="button"
                  onClick={onRetryCityLoad}
                  className="gq-chip gq-chip--outlined"
                  style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
                >
                  {c.cityDataRetry}
                </button>
              </div>
            ) : modeTab === 'nearby' && nearbyResult.entries.length > 0 ? (
              <div className="gq-module" style={{ padding: '4px 18px' }}>
                {nearbyResult.entries.map((entry, idx) => {
                  const r = entry.route;
                  const distStr =
                    entry.distanceM != null
                      ? entry.distanceM >= 1000
                        ? `${(entry.distanceM / 1000).toFixed(1)} km`
                        : lang === 'tc'
                        ? `${entry.distanceM}米`
                        : `${entry.distanceM}m`
                      : '';
                  const stopName = entry.stop ? pickText(entry.stop.name_en, entry.stop.name_tc, lang) : '';
                  const metaText = [distStr, stopName].filter(Boolean).join(' · ');
                  return (
                    <RouteRow
                      key={r.id}
                      routeId={r.id}
                      routeNo={r.route}
                      operatorLabel={renderOperatorLabel(r)}
                      destText={pickText(r.dest_en, r.dest_tc, lang)}
                      origText={pickText(r.orig_en, r.orig_tc, lang)}
                      metaText={metaText || undefined}
                      subLabel={variantLabels.get(r.id)}
                      toWord={c.toPrefix}
                      isLast={idx === nearbyResult.entries.length - 1}
                      onClick={() => onOpenRoute(r, entry.seq)}
                    />
                  );
                })}
              </div>
            ) : modeTab === 'nearby' && nearbyResult.entries.length === 0 ? (
              <div style={{ padding: '28px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <AsteriskIcon size={18} />
                <p style={{ margin: 0, fontSize: 19, fontWeight: 300, lineHeight: 1.35, color: 'var(--gq-ink)' }}>
                  {c.noMatchingRoutes}
                </p>
              </div>
            ) : modeTab === 'recent' && visibleRoutes.length === 0 ? (
              <div style={{ padding: '28px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <AsteriskIcon size={18} />
                <p style={{ margin: 0, fontSize: 19, fontWeight: 300, lineHeight: 1.35, color: 'var(--gq-ink)' }}>
                  {c.noRecentRoutes}
                </p>
              </div>
            ) : cityId === 'hk' && modeTab === 'tram' ? (
              <div className="gq-module" style={{ padding: '4px 18px' }}>
                {visibleRoutes.map((r, idx) => (
                  <RouteRow
                    key={r.id}
                    routeId={r.id}
                    routeNo={r.route}
                    operatorLabel={OPERATOR_LABELS[r.operator][lang]}
                    destText={pickText(r.dest_en, r.dest_tc, lang)}
                    origText={pickText(r.orig_en, r.orig_tc, lang)}
                    toWord={c.toPrefix}
                    isLast={idx === visibleRoutes.length - 1 && tramStopEntries.length === 0}
                    onClick={() => onOpenRoute(r)}
                  />
                ))}
                {tramStopEntries.map((ts, idx) => (
                  <RouteRow
                    key={ts.id}
                    routeId={ts.route.id}
                    routeNo={ts.code}
                    operatorLabel={ts.dirLabel}
                    destText={pickText(ts.name_en, ts.name_tc, lang)}
                    origText={pickText(ts.route.dest_en, ts.route.dest_tc, lang)}
                    toWord={c.toPrefix}
                    isLast={idx === tramStopEntries.length - 1}
                    onClick={() => onOpenRoute(ts.route, ts.seq)}
                  />
                ))}
              </div>
            ) : visibleRoutes.length === 0 ? (
              <div style={{ padding: '28px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <AsteriskIcon size={18} />
                <p style={{ margin: 0, fontSize: 19, fontWeight: 300, lineHeight: 1.35, color: 'var(--gq-ink)' }}>
                  {c.noMatchingRoutes}
                  {query.trim() ? ` "${query.trim()}"` : ''}
                </p>
                {(query.trim() || modeTab !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      onQueryChange('');
                      onModeTabChange('all');
                    }}
                    className="gq-chip gq-chip--outlined"
                    style={{ height: 44, padding: '0 14px', fontSize: 13 }}
                  >
                    {lang === 'tc' ? '清除搜尋及篩選' : 'Clear search and filter'}
                  </button>
                )}
              </div>
            ) : (
              <div className="gq-module" style={{ padding: '4px 18px' }}>
                {visibleRoutes.map((r, idx) => (
                  <RouteRow
                    key={r.id}
                    routeId={r.id}
                    routeNo={r.route}
                    operatorLabel={renderOperatorLabel(r)}
                    destText={pickText(r.dest_en, r.dest_tc, lang)}
                    origText={pickText(r.orig_en, r.orig_tc, lang)}
                    subLabel={variantLabels.get(r.id)}
                    toWord={c.toPrefix}
                    isLast={idx === visibleRoutes.length - 1}
                    onClick={() => onOpenRoute(r)}
                  />
                ))}
              </div>
            )}

            <footer
              style={{
                padding: '14px 4px 8px',
                fontSize: 11.5,
                color: 'var(--gq-secondary)',
                lineHeight: 1.5,
              }}
            >
              <span>{c.creditsHeading}:</span> {c.creditsBody}
            </footer>
          </div>

          {showKeypad && (
            <TransitKeypad
              query={query}
              validLetters={modeTab === 'nearby' ? nearbyResult.validNextLetters : validNextLetters}
              lang={lang}
              onKey={(ch) => onQueryChange(query + ch)}
              onBackspace={() => onQueryChange(query.slice(0, -1))}
              onShowAll={() => {
                onQueryChange('');
                onModeTabChange('all');
              }}
            />
          )}
        </>
      )}
    </div>
  );
};
