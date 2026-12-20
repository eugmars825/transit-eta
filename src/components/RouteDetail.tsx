import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CityId,
  EffectiveTheme,
  EtaDisplayMode,
  EtaEntry,
  FavouriteItem,
  Lang,
  ReminderItem,
  ShapeBundleEntry,
  StopPoint,
  ThemePref,
  TransitRoute,
} from '../types/transit';
import { hydrateCityRouteStops, loadCityRoutePolyline } from '../lib/cityStore';
import { formatFareLine, getFareSummary, getShapeForRoute, havMeters, type ReferenceStore } from '../lib/dataStore';
import { fetchRouteStopEta, formatEtaClock, getScheduledBusDepartures, getScheduledFerryDepartures, useNoFlickerEta } from '../lib/liveEta';
import { COPY, OPERATOR_LABELS, pickText, sanitizeEnDisplay } from '../lib/i18n';
import { resolveRouteLineColor } from '../styles/tokens';
import {
  AsteriskIcon,
  BackIcon,
  BellIcon,
  CheckIcon,
  ClockIcon,
  InfoIcon,
  PinIcon,
  RefreshIcon,
  ReverseIcon,
  StarIcon,
  ThemeIcon,
} from './Icons';
import { GraphiteModule, StatusDotChip } from './GraphitePrimitives';
import { TransitMap, type MapStopMarker } from './TransitMap';

interface RouteDetailProps {
  store: ReferenceStore;
  cityId: CityId;
  route: TransitRoute;
  initialSeq?: number;
  autoLocateOnEnter?: boolean;
  onShowToast?: (msg: string) => void;
  lang: Lang;
  onToggleLang: () => void;
  etaDisplayMode?: EtaDisplayMode;
  onToggleEtaDisplayMode?: () => void;
  themePref: ThemePref;
  effectiveTheme: EffectiveTheme;
  onCycleTheme: () => void;
  favourites: FavouriteItem[];
  reminders: ReminderItem[];
  onToggleFavourite: (item: FavouriteItem) => void;
  onAddReminder: (rem: ReminderItem) => void;
  onCancelReminder: (id: string) => void;
  onSwitchRoute: (nextRoute: TransitRoute, nextSeq?: number) => void;
  onBack: () => void;
}

function etaBadgeText(item: EtaEntry, lang: Lang, mode: EtaDisplayMode = 'countdown'): string {
  if (item.departed) return lang === 'tc' ? '已開出' : 'Departed';
  if (mode === 'clock') {
    const clk = formatEtaClock(item);
    if (clk) return clk;
  }
  if (item.minutes != null) {
    if (item.minutes <= 0) return lang === 'tc' ? '即將到達' : 'Arriving';
    return lang === 'tc' ? `${item.minutes} 分鐘` : `${item.minutes} min`;
  }
  if (item.timeText) return item.timeText;
  return lang === 'tc' ? '預定班次' : 'Scheduled';
}

function etaKindLabel(item: EtaEntry, lang: Lang): string {
  const c = COPY[lang];
  if (item.kind === 'live_gps') return c.liveGps;
  if (item.kind === 'live_vessel') return c.liveVessel;
  if (item.kind === 'scheduled_departure') return c.scheduledDep;
  return c.scheduledEst;
}

function formatClockTime(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const RouteDetail: React.FC<RouteDetailProps> = ({
  store,
  cityId,
  route,
  initialSeq = 1,
  autoLocateOnEnter = false,
  onShowToast,
  lang,
  onToggleLang,
  etaDisplayMode = 'countdown',
  onToggleEtaDisplayMode,
  themePref,
  effectiveTheme,
  onCycleTheme,
  favourites,
  reminders,
  onToggleFavourite,
  onAddReminder,
  onCancelReminder,
  onSwitchRoute,
  onBack,
}) => {
  const c = COPY[lang];
  const [isWide, setIsWide] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : false));
  const [selectedSeq, setSelectedSeq] = useState<number>(initialSeq);
  const [shapeEntry, setShapeEntry] = useState<ShapeBundleEntry | null>(null);
  const [hydratedStops, setHydratedStops] = useState<StopPoint[] | null>(null);
  const [hydratedPolyline, setHydratedPolyline] = useState<[number, number][] | null>(null);
  const [hydratedProvenance, setHydratedProvenance] = useState<'official' | 'road-routed' | undefined>(undefined);
  const [loadingStops, setLoadingStops] = useState(false);
  const [showJourneyOverlay, setShowJourneyOverlay] = useState(false);
  const [infoStopId, setInfoStopId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; zoom?: number; seq: number } | undefined>(undefined);
  const [userGps, setUserGps] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    status: 'idle' | 'locating' | 'granted' | 'denied';
  }>({
    lat: 0,
    lng: 0,
    accuracy: 25,
    status: 'idle',
  });
  const focusSeqRef = useRef(0);
  const autoLocatedRouteRef = useRef<string | null>(null);
  const pendingAutoGpsRef = useRef<{ lat: number; lng: number } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setSelectedSeq(initialSeq);
    setShowJourneyOverlay(false);
    setInfoStopId(null);
    setFocusTarget(undefined);
    setHydratedStops(null);
    setHydratedPolyline(null);
    setHydratedProvenance(undefined);
    let cancelled = false;
    getShapeForRoute(store, route.id).then((res) => {
      if (!cancelled) setShapeEntry(res);
    });
    if (route.city && route.city !== 'hk') {
      if (!route.stopsLoaded || route.stops.length === 0) {
        setLoadingStops(true);
        hydrateCityRouteStops(route.city, store, route)
          .then((res) => {
            if (cancelled) return;
            setHydratedStops(res.stops || []);
            if (res.polyline && res.polyline.length >= 2) {
              setHydratedPolyline(res.polyline);
              setHydratedProvenance(res.provenance || 'official');
            }
            setLoadingStops(false);
          })
          .catch(() => {
            if (!cancelled) setLoadingStops(false);
          });
      } else {
        setLoadingStops(false);
        const opMap = store.stopsByOp[route.operator] || {};
        const preStops = route.stops
          .map((sid) => opMap[sid] || store.allStopsById.get(sid))
          .filter((s): s is StopPoint => Boolean(s && s.lat != null && s.lng != null));
        if (preStops.length >= 2) {
          loadCityRoutePolyline(route.city, route, preStops)
            .then((polyRes) => {
              if (!cancelled && polyRes) {
                setHydratedPolyline(polyRes.polyline);
                setHydratedProvenance(polyRes.provenance);
              }
            })
            .catch(() => {});
        }
      }
    } else {
      setLoadingStops(false);
    }
    return () => {
      cancelled = true;
    };
  }, [store, route, initialSeq]);

  const stopsList = useMemo<MapStopMarker[]>(() => {
    if (hydratedStops && hydratedStops.length > 0) {
      return hydratedStops
        .filter((st) => st.lat != null && st.lng != null)
        .map((st, idx) => ({ ...st, seq: idx + 1 }));
    }
    const opMap = store.stopsByOp[route.operator] || {};
    const out: MapStopMarker[] = [];
    route.stops.forEach((sid, idx) => {
      const st = opMap[sid] || store.allStopsById.get(sid);
      if (!st || st.lat == null || st.lng == null) return;
      out.push({
        ...st,
        seq: idx + 1,
      });
    });
    return out;
  }, [store, route, hydratedStops]);

  const oppositeRoute = useMemo<TransitRoute | null>(() => {
    if (route.circular) return null;
    if (route.operator === 'TFL' && route.externalLineId) {
      const nextDir = route.directionName === 'inbound' ? 'outbound' : 'inbound';
      return {
        ...route,
        id: `TFL|${route.externalLineId}|${nextDir}`,
        directionName: nextDir,
        orig_en: route.dest_en,
        orig_tc: route.dest_tc,
        dest_en: route.orig_en,
        dest_tc: route.orig_tc,
        stops: [],
        stopsLoaded: false,
      };
    }
    if (
      route.operator === 'KMB' ||
      route.operator === 'LWB' ||
      route.operator === 'CTB' ||
      route.operator === 'NLB' ||
      route.operator === 'MTRB' ||
      route.operator === 'DB' ||
      route.operator === 'PI' ||
      route.operator === 'XB' ||
      route.operator === 'SGBUS' ||
      route.operator === 'LRT' ||
      route.operator === 'FERRY'
    ) {
      const targetBound = route.bound === 'O' ? 'I' : 'O';
      return (
        store.routesByOperator[route.operator].find(
          (r) =>
            r.route === route.route &&
            r.bound === targetBound &&
            (r.serviceType || '1') === (route.serviceType || '1')
        ) ||
        store.routesByOperator[route.operator].find((r) => r.route === route.route && r.bound === targetBound) ||
        (route.operator === 'NLB'
          ? store.routesByOperator.NLB.find((r) => r.route === route.route && r.id !== route.id)
          : null) ||
        null
      );
    }
    if (route.operator === 'GMB') {
      const targetSeq = route.routeSeq === 1 ? 2 : 1;
      return (
        store.routesByOperator.GMB.find((r) => r.routeId === route.routeId && r.routeSeq === targetSeq) || null
      );
    }
    if (route.operator === 'TRAM') {
      if (route.routeCode === 'WB') return store.routesById.get('TRAM|EB|O') || null;
      if (route.routeCode === 'EB') return store.routesById.get('TRAM|WB|O') || null;
    }
    return null;
  }, [store, route]);

  const handleReverse = () => {
    if (!oppositeRoute) return;
    const curStop = stopsList.find((s) => s.seq === selectedSeq) || stopsList[0];
    let targetSeq = 1;
    if (curStop) {
      const opMap = store.stopsByOp[oppositeRoute.operator] || {};
      let bestDist = Infinity;
      oppositeRoute.stops.forEach((sid, idx) => {
        const st = opMap[sid] || store.allStopsById.get(sid);
        if (!st) return;
        const d = havMeters(curStop.lat, curStop.lng, st.lat, st.lng);
        if (d < bestDist) {
          bestDist = d;
          targetSeq = idx + 1;
        }
      });
    }
    onSwitchRoute(oppositeRoute, targetSeq);
  };

  const jointPartnerLabels = useMemo(() => {
    const pids = store.jointRoutes[route.id] || [];
    const ops = new Set<string>([OPERATOR_LABELS[route.operator][lang]]);
    for (const pid of pids) {
      const pr = store.routesById.get(pid);
      if (pr) ops.add(OPERATOR_LABELS[pr.operator][lang]);
    }
    return Array.from(ops).join(' + ');
  }, [store, route, lang]);

  const selectedStop = stopsList.find((s) => s.seq === selectedSeq) || stopsList[0] || null;
  const etaKey = selectedStop ? `${route.id}|${selectedStop.id}|${selectedStop.seq}` : null;

  const etaFetcher = useCallback(async () => {
    if (!selectedStop) return { items: [] as EtaEntry[], corsBlocked: false };
    return fetchRouteStopEta(store, route, selectedStop.id, selectedStop.seq - 1);
  }, [store, route, selectedStop]);

  const {
    data: etaResult,
    hasSettled,
    isRefreshing,
    lastUpdatedAt,
    refreshNow,
  } = useNoFlickerEta(etaKey, etaFetcher, route.operator === 'LRT' ? 20000 : 30000);

  const selectStopAndScroll = useCallback(
    (seq: number, scrollList = false, focusMap = !scrollList) => {
      setSelectedSeq(seq);
      setInfoStopId(null);
      if (scrollList) {
        window.setTimeout(() => {
          const el = rowRefs.current[seq];
          el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }, 40);
      }
      if (focusMap) {
        const st = stopsList.find((s) => s.seq === seq);
        if (st) {
          focusSeqRef.current += 1;
          setFocusTarget({ lat: st.lat, lng: st.lng, zoom: 16, seq: focusSeqRef.current });
        }
      }
    },
    [stopsList]
  );

  const snapToNearestStop = useCallback(
    (lat: number, lng: number, stops: MapStopMarker[], isManualTap: boolean) => {
      if (stops.length === 0) return;
      let best = stops[0];
      let bestDist = Infinity;
      for (const st of stops) {
        const d = havMeters(lat, lng, st.lat, st.lng);
        if (d < bestDist) {
          bestDist = d;
          best = st;
        }
      }
      const stopName = pickText(best.name_en, best.name_tc, lang);
      if (!isManualTap && bestDist > 3000) return;
      setSelectedSeq(best.seq);
      setInfoStopId(null);
      focusSeqRef.current += 1;
      setFocusTarget({ lat: best.lat, lng: best.lng, zoom: 16, seq: focusSeqRef.current });
      window.setTimeout(() => {
        const el = rowRefs.current[best.seq];
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 60);
      if (bestDist <= 3000) {
        onShowToast?.(c.routeGpsNearest(stopName, Math.round(bestDist)));
      } else if (isManualTap) {
        onShowToast?.(c.routeGpsClosestKm(stopName, (bestDist / 1000).toFixed(1)));
      }
    },
    [c, lang, onShowToast]
  );

  const stopsListRef = useRef<MapStopMarker[]>(stopsList);
  useEffect(() => {
    stopsListRef.current = stopsList;
  }, [stopsList]);

  const requestRouteGps = useCallback(
    (isManualTap: boolean) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setUserGps((g) => ({ ...g, status: 'denied' }));
        if (isManualTap) onShowToast?.(c.gpsDenied);
        return;
      }
      setUserGps((g) => ({ ...g, status: 'locating' }));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setUserGps({
            lat,
            lng,
            accuracy: pos.coords.accuracy || 25,
            status: 'granted',
          });
          const curStops = stopsListRef.current;
          if (curStops.length > 0) {
            snapToNearestStop(lat, lng, curStops, isManualTap);
          } else if (!isManualTap) {
            pendingAutoGpsRef.current = { lat, lng };
          }
        },
        () => {
          setUserGps((g) => ({ ...g, status: 'denied' }));
          if (isManualTap) onShowToast?.(c.gpsDenied);
        },
        {
          enableHighAccuracy: isManualTap,
          timeout: isManualTap ? 8000 : 5000,
          maximumAge: isManualTap ? 15000 : 60000,
        }
      );
    },
    [c.gpsDenied, onShowToast, snapToNearestStop]
  );

  useEffect(() => {
    if (!autoLocateOnEnter) {
      autoLocatedRouteRef.current = null;
      pendingAutoGpsRef.current = null;
      return;
    }
    if (autoLocatedRouteRef.current === route.id) return;
    autoLocatedRouteRef.current = route.id;
    pendingAutoGpsRef.current = null;
    requestRouteGps(false);
  }, [route.id, autoLocateOnEnter, requestRouteGps]);

  useEffect(() => {
    if (pendingAutoGpsRef.current && stopsList.length > 0) {
      const pending = pendingAutoGpsRef.current;
      pendingAutoGpsRef.current = null;
      snapToNearestStop(pending.lat, pending.lng, stopsList, false);
    }
  }, [stopsList, snapToNearestStop]);

  const routeFavId = `route:${route.id}`;
  const isRouteSaved = favourites.some((f) => f.id === routeFavId);

  const handleToggleRouteFav = () => {
    onToggleFavourite({
      id: routeFavId,
      kind: 'route',
      routeId: route.id,
      operator: route.operator,
      label_en: `${route.route} (${OPERATOR_LABELS[route.operator].en})`,
      label_tc: `${route.route} (${OPERATOR_LABELS[route.operator].tc})`,
      sub_en: `${route.orig_en} - ${route.dest_en}`,
      sub_tc: `${route.orig_tc} - ${route.dest_tc}`,
    });
  };

  const polylinePts = hydratedPolyline || shapeEntry?.p || stopsList.map((s) => [s.lat, s.lng] as [number, number]);
  const extraPolys = shapeEntry?.branches || [];
  const ferryOpDisplay =
    route.ferryOperator && lang === 'en'
      ? sanitizeEnDisplay(route.ferryOperator, 'Ferry')
      : route.ferryOperator || OPERATOR_LABELS.FERRY[lang];

  return (
    <div
      className="gq-canvas"
      data-route-detail={route.id}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* Top Canvas Nav Bar (52px, back glyph, centred nav title, theme/lang, bottom hairline) */}
      <header
        data-detail-topbar="true"
        style={{
          flexShrink: 0,
          background: 'transparent',
          borderBottom: '1px solid var(--gq-hairline)',
          paddingTop: 'var(--header-top-inset)',
          paddingLeft: 16,
          paddingRight: 'var(--pane-pad-right)',
          paddingBottom: 10,
          position: 'relative',
          zIndex: 30,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <button
            type="button"
            data-back-btn="true"
            onClick={onBack}
            aria-label={c.back}
            className="gq-chip gq-chip--outlined"
            style={{
              height: 32,
              padding: '0 10px 0 6px',
              gap: 3,
              fontSize: 13,
              color: 'var(--gq-ink)',
            }}
          >
            <BackIcon size={16} />
            <span>{c.back}</span>
          </button>

          <span
            className="gq-mono"
            style={{
              fontSize: 14,
              fontWeight: 400,
              color: 'var(--gq-ink)',
              textAlign: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {jointPartnerLabels} · {route.route}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              data-theme-toggle="true"
              aria-label={`Theme: ${c.themeLabel(themePref)}`}
              onClick={onCycleTheme}
              className="gq-chip gq-chip--outlined"
              style={{
                height: 32,
                padding: '0 9px',
                fontSize: 12,
                gap: 4,
              }}
            >
              <ThemeIcon mode={themePref} size={14} />
              <span>{c.themeLabel(themePref)}</span>
            </button>
            <button
              type="button"
              data-lang-toggle="true"
              onClick={onToggleLang}
              className="gq-chip gq-chip--outlined"
              style={{
                height: 32,
                minWidth: 36,
                padding: '0 9px',
                fontSize: 12.5,
                fontWeight: 500,
                color: 'var(--gq-ink)',
                justifyContent: 'center',
              }}
            >
              {c.langSwitch}
            </button>
          </div>
        </div>

        {/* Thread Title Route Header (full width so destination + italic serif never truncate) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 25,
              fontWeight: 300,
              lineHeight: 1.15,
              letterSpacing: '-0.5px',
              color: 'var(--gq-ink)',
              wordBreak: 'break-word',
            }}
          >
            {c.towards}{' '}
            <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 28 }}>
              {pickText(route.dest_en, route.dest_tc, lang)}
            </span>
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 400,
                color: 'var(--gq-secondary)',
                minWidth: 0,
                flex: '1 1 160px',
              }}
            >
              {c.fromPrefix} {pickText(route.orig_en, route.orig_tc, lang)}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {oppositeRoute && (
                <button
                  type="button"
                  data-reverse-btn="true"
                  aria-label={c.reverse}
                  title={c.reverse}
                  onClick={handleReverse}
                  className="gq-chip gq-chip--outlined"
                  style={{
                    height: 30,
                    padding: '0 9px',
                    gap: 4,
                    fontSize: 12,
                    color: 'var(--gq-ink)',
                  }}
                >
                  <ReverseIcon size={14} />
                  <span>{c.reverse}</span>
                </button>
              )}

              <button
                type="button"
                data-route-star="true"
                aria-label={isRouteSaved ? c.bookmarked : c.bookmark}
                aria-pressed={isRouteSaved}
                onClick={handleToggleRouteFav}
                className={isRouteSaved ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                style={{
                  width: 30,
                  height: 30,
                  padding: 0,
                  justifyContent: 'center',
                }}
              >
                <StarIcon filled={isRouteSaved} size={14} />
              </button>

              <button
                type="button"
                data-journey-time-btn="true"
                aria-expanded={showJourneyOverlay}
                onClick={() => setShowJourneyOverlay((v) => !v)}
                className={showJourneyOverlay ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                style={{
                  height: 30,
                  padding: '0 9px',
                  fontSize: 12,
                  gap: 4,
                }}
              >
                <ClockIcon size={13} />
                <span>{c.journeyTime}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Journey time overlay drawer with ZERO geometry shift */}
        {showJourneyOverlay && (
          <div
            role="dialog"
            aria-label={c.journeyTime}
            data-journey-drawer="true"
            className="gq-blur-fade"
            style={{
              position: 'absolute',
              top: '100%',
              right: 'var(--pane-pad-right)',
              marginTop: 6,
              width: 'min(320px, calc(100vw - 40px))',
              background: 'var(--gq-module)',
              border: '1px solid var(--gq-outline)',
              borderRadius: 'var(--gq-radius)',
              padding: 16,
              zIndex: 80,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--gq-ink)' }}>{c.journeyTime}</span>
              <button
                type="button"
                onClick={() => setShowJourneyOverlay(false)}
                className="gq-chip gq-chip--outlined"
                style={{ height: 26, padding: '0 8px', fontSize: 12 }}
              >
                {c.close}
              </button>
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--gq-secondary)', lineHeight: 1.5 }}>
              {c.journeyTimeDesc}:{' '}
              <span className="gq-mono" style={{ color: 'var(--gq-ink)' }}>
                {route.jt
                  ? `${route.jt} ${c.minUnit}`
                  : `${Math.max(12, Math.round(stopsList.length * 2.2))} ${c.minUnit}`}
              </span>
              <div className="gq-mono" style={{ marginTop: 4 }}>
                {stopsList.length} {c.stopsUnit}
              </div>
              {route.operator === 'FERRY' && route.lastBoat && (
                <div style={{ marginTop: 6 }}>
                  {c.lastBoat}: {c.weekday} {route.lastBoat.weekday || '-'} · {c.saturday} {route.lastBoat.saturday || '-'} · {c.holiday} {route.lastBoat.holiday || '-'}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Body: Two-pane (>=1024px) or Pinned top map + scroll list (<1024px) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: isWide ? 'row' : 'column',
          overflow: 'hidden',
        }}
      >
        {/* Map Pane */}
        {stopsList.length > 0 && (
          <div
            data-detail-map-pane="true"
            style={
              isWide
                ? {
                    flex: '1 1 54%',
                    height: '100%',
                    borderRight: '1px solid var(--gq-hairline)',
                    position: 'relative',
                  }
                : {
                    flexShrink: 0,
                    width: '100%',
                    height: 'clamp(210px, 33dvh, 380px)',
                    borderBottom: '1px solid var(--gq-hairline)',
                    position: 'relative',
                  }
            }
          >
            <TransitMap
              cityId={cityId}
              surface="route-detail"
              theme={effectiveTheme}
              lang={lang}
              polyline={polylinePts}
              extraPolylines={extraPolys}
              routeColor={resolveRouteLineColor(route)}
              provenance={hydratedProvenance || shapeEntry?.prov}
              routeStops={stopsList}
              selectedSeq={selectedSeq}
              onSelectSeq={(seq) => selectStopAndScroll(seq, true, false)}
              centerTarget={focusTarget}
              userGps={userGps}
              onRequestGps={() => requestRouteGps(true)}
              gpsBottomOffsetPx={28}
              fitKey={`${cityId}:${route.id}:${shapeEntry ? 'shaped' : hydratedStops ? 'hyd' : 'stops'}:${isWide ? 'w' : 'n'}`}
            />
          </div>
        )}

        {/* Stop List Pane */}
        <div
          ref={listRef}
          className="no-scrollbar"
          data-detail-stop-list="true"
          style={{
            flex: isWide ? '1 1 46%' : 1,
            minHeight: 0,
            overflowY: 'auto',
            paddingTop: 12,
            paddingLeft: 16,
            paddingRight: 16,
            paddingBottom: 'var(--scroll-end-gap)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Red minibus calm Graphite notice */}
          {route.operator === 'RMB' && (
            <div className="gq-module" style={{ padding: '14px 18px' }}>
              <div style={{ fontSize: 13.5, fontWeight: 400, color: 'var(--gq-ink)' }}>{c.unscheduledRmb}</div>
            </div>
          )}

          {/* Ferry or Scheduled Bus (DB/PI/XB/MTRB) timetable module */}
          {(route.operator === 'FERRY' || route.operator === 'DB' || route.operator === 'PI' || route.operator === 'XB' || route.operator === 'MTRB') && (
            <GraphiteModule
              title={route.operator === 'FERRY' ? ferryOpDisplay : OPERATOR_LABELS[route.operator][lang]}
              meta={route.lastBoat?.weekday ? `${c.lastBoat}: ${route.lastBoat.weekday}` : route.route}
              collapsible
              defaultOpen
              data-module="ferry-timetable"
            >
              {route.operator === 'FERRY' && (
                <div style={{ fontSize: 12.5, color: 'var(--gq-secondary)', marginBottom: 8 }}>
                  {c.weekday} {route.lastBoat?.weekday || '-'} · {c.saturday} {route.lastBoat?.saturday || '-'} · {c.holiday} {route.lastBoat?.holiday || '-'}
                </div>
              )}
              <div className="gq-mono" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(route.operator === 'FERRY' ? getScheduledFerryDepartures(route) : getScheduledBusDepartures(route)).map((d, i) => (
                  <span
                    key={i}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 'var(--gq-radius)',
                      background: 'var(--gq-chip)',
                      color: 'var(--gq-ink)',
                      fontSize: 12.5,
                    }}
                  >
                    {d.timeText}
                  </span>
                ))}
              </div>
            </GraphiteModule>
          )}

          {/* Fare summary: shown once, above the stop list */}
          {(() => {
            const fs = getFareSummary(route, lang);
            if (!fs) return null;
            return (
              <div
                data-fare-summary="true"
                className="gq-module"
                style={{ padding: '12px 16px', display: 'flex', flexWrap: 'wrap', gap: '6px 24px', alignItems: 'baseline' }}
              >
                <div>
                  <span style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>{lang === 'tc' ? '成人車費' : 'Adult fare'}</span>{' '}
                  <span className="gq-mono" style={{ fontSize: 14, color: 'var(--gq-ink)', fontWeight: 500 }}>{fs.adult}</span>
                </div>
                <div>
                  <span style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>{lang === 'tc' ? '優惠車費' : 'Concessionary'}</span>{' '}
                  <span className="gq-mono" style={{ fontSize: 14, color: 'var(--gq-ink)', fontWeight: 500 }}>{fs.concession}</span>
                </div>
                {fs.noteUrl && fs.noteText && (
                  <a
                    href={fs.noteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: 12, color: 'var(--gq-teal-text)', minHeight: 44, display: 'inline-flex', alignItems: 'center', flexBasis: '100%' }}
                  >
                    {fs.noteText}
                  </a>
                )}
              </div>
            );
          })()}

          {/* Main Stops Graphite Module (zero numbers on stop rows) */}
          <div className="gq-module" style={{ padding: '4px 0' }}>
            {loadingStops && stopsList.length === 0 ? (
              <div style={{ padding: '16px 18px', fontSize: 13.5, color: 'var(--gq-secondary)' }}>
                {c.loadingLive}
              </div>
            ) : stopsList.length === 0 ? (
              <div style={{ padding: '16px 18px', fontSize: 13.5, color: 'var(--gq-secondary)' }}>
                {c.etaUnavailable}
              </div>
            ) : stopsList.map((stop, idx) => {
              const isOpen = stop.seq === selectedSeq;
              const isLast = idx === stopsList.length - 1;
              const stopFavId = `stop:${route.operator}:${stop.id}`;
              const isStopSaved = favourites.some((f) => f.id === stopFavId);
              const isStopPinned = favourites.some((f) => f.id === stopFavId && f.pinned);
              const remPrefix = `rem:${route.id}:${stop.id}`;
              const activeReminder = reminders.find((r) => r.id === remPrefix || r.id.startsWith(`${remPrefix}:`));
              const firstEta = etaResult?.items?.[0];
              const hasDelay = Boolean(etaResult?.items?.some((e) => e.isDelay));

              return (
                <div
                  key={`${stop.id}-${stop.seq}`}
                  ref={(el) => {
                    rowRefs.current[stop.seq] = el;
                  }}
                  data-stop-row={stop.seq}
                  data-stop-selected={isOpen ? 'true' : 'false'}
                  style={{
                    borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
                    borderLeft: isOpen ? '2px solid var(--gq-teal)' : '2px solid transparent',
                    background: 'transparent',
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => selectStopAndScroll(stop.seq, false)}
                    className="gq-interactive"
                    style={{
                      width: '100%',
                      border: 'none',
                      background: 'transparent',
                      padding: '12px var(--pane-pad-right) 12px 16px',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      color: 'var(--gq-ink)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 10,
                        height: 10,
                        marginTop: 5,
                        borderRadius: '50%',
                        background: isOpen ? 'var(--gq-teal)' : 'transparent',
                        border: isOpen ? '2px solid var(--gq-teal)' : '1.5px solid var(--gq-outline)',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: isOpen ? 500 : 400, lineHeight: 1.35 }}>
                        {pickText(stop.name_en, stop.name_tc, lang)}
                      </div>
                      <div className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', marginTop: 2 }}>
                        {formatFareLine(route, idx, lang)}
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div
                      data-stop-accordion-body="true"
                      className="gq-blur-fade"
                      style={{
                        padding: '0 18px 14px 38px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {/* Live Arrivals Sub-Panel (ruled with hairlines inside module, never boxed) */}
                      <div
                        style={{
                          borderTop: '1px solid var(--gq-hairline)',
                          borderBottom: '1px solid var(--gq-hairline)',
                          padding: '10px 0',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        {/* Live Arrivals Header + Timestamp + Refresh */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--gq-ink)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            <AsteriskIcon size={13} />
                            <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap' }}>{c.liveArrivalsTitle}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                            {lastUpdatedAt && !etaResult?.unavailable && (
                              <span className="gq-mono" style={{ fontSize: 11, color: 'var(--gq-secondary)', whiteSpace: 'nowrap' }}>
                                {c.updatedAtLabel} {formatClockTime(lastUpdatedAt)}
                              </span>
                            )}
                            {onToggleEtaDisplayMode && (
                              <button
                                type="button"
                                data-eta-mode-toggle="true"
                                aria-pressed={etaDisplayMode === 'clock'}
                                aria-label={c.etaModeSwitchAria}
                                onClick={onToggleEtaDisplayMode}
                                className="gq-chip gq-chip--outlined gq-mono"
                                style={{ height: 28, padding: '0 7px', fontSize: 11, gap: 3, flexShrink: 0 }}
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
                              data-route-refresh="true"
                              aria-label={c.refreshNow}
                              onClick={refreshNow}
                              disabled={isRefreshing}
                              className="gq-chip gq-chip--outlined"
                              style={{
                                width: 28,
                                height: 28,
                                padding: 0,
                                fontSize: 11.5,
                                justifyContent: 'center',
                                alignItems: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <RefreshIcon size={12} />
                            </button>
                          </div>
                        </div>

                        {hasDelay && (
                          <div style={{ fontSize: 12.5, color: 'var(--gq-ink)' }}>
                            {c.delayNotice}
                          </div>
                        )}

                        {etaResult?.corsBlocked ? (
                          <div style={{ fontSize: 12.5, color: 'var(--gq-text)', lineHeight: 1.45 }}>
                            {c.tramCorsNotice}
                          </div>
                        ) : !hasSettled && (!etaResult || etaResult.items.length === 0) ? (
                          <div style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>{c.loadingLive}</div>
                        ) : etaResult && etaResult.items.length > 0 ? (
                          <>
                            {/* Hero Next-Arrival Numeral or Clock Time */}
                            {firstEta && firstEta.minutes != null && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'baseline',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                  paddingBottom: 6,
                                  borderBottom: '1px solid var(--gq-hairline)',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                                  {etaDisplayMode === 'clock' ? (
                                    <>
                                      <span
                                        data-hero-eta="true"
                                        className="gq-mono"
                                        style={{
                                          fontSize: 38,
                                          fontWeight: 200,
                                          lineHeight: 1.0,
                                          letterSpacing: '-1.2px',
                                          color: 'var(--gq-ink)',
                                        }}
                                      >
                                        {formatEtaClock(firstEta) || String(firstEta.minutes)}
                                      </span>
                                      <span className="gq-mono" style={{ fontSize: 13.5, color: 'var(--gq-secondary)' }}>
                                        {firstEta.minutes <= 0
                                          ? lang === 'tc'
                                            ? '即將到達'
                                            : 'Arriving'
                                          : `${firstEta.minutes} ${c.minUnit}`}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span
                                        data-hero-eta="true"
                                        className="gq-mono"
                                        style={{
                                          fontSize: 44,
                                          fontWeight: 200,
                                          lineHeight: 1.0,
                                          letterSpacing: '-1.5px',
                                          color: 'var(--gq-ink)',
                                        }}
                                      >
                                        {firstEta.minutes}
                                      </span>
                                      <span style={{ fontSize: 14, color: 'var(--gq-secondary)' }}>
                                        {c.minUnit}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <StatusDotChip
                                  live={firstEta.kind === 'live_gps' || firstEta.kind === 'live_vessel'}
                                  label={etaKindLabel(firstEta, lang)}
                                />
                              </div>
                            )}

                            {/* Up to 4 Departures */}
                            {etaResult.items.slice(0, 4).map((eta, eIdx) => {
                              const isLive = eta.kind === 'live_gps' || eta.kind === 'live_vessel';
                              const remarkText =
                                lang === 'tc' ? eta.remark_tc || eta.remark_en || '' : eta.remark_en || '';
                              const destDisplay =
                                route.operator === 'MTR' || route.operator === 'LRT'
                                  ? pickText(eta.dest_en, eta.dest_tc, lang)
                                  : '';

                              return (
                                <div
                                  key={eIdx}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 10,
                                    fontSize: 13,
                                    paddingTop: eIdx > 0 ? 4 : 0,
                                    borderTop: eIdx > 0 ? '1px solid var(--gq-hairline)' : 'none',
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                                    <span className={isLive ? 'gq-dot-live' : 'gq-dot-sched'} aria-hidden="true" />
                                    <span
                                      className="gq-mono"
                                      style={{
                                        fontSize: 11.5,
                                        padding: '1px 6px',
                                        borderRadius: 'var(--gq-radius)',
                                        border: '1px solid var(--gq-outline)',
                                        color: 'var(--gq-ink)',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {route.operator === 'MTR' ? pickText(eta.lineName_en, eta.lineName_tc, lang, eta.operatorLabel) : eta.operatorLabel}
                                    </span>
                                    <span
                                      style={{
                                        color: 'var(--gq-secondary)',
                                        fontSize: 12.5,
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {destDisplay ? `${c.toPrefix} ${destDisplay}` : ''}
                                      {eta.platform ? ` · ${lang === 'tc' ? '月台' : 'Platform'} ${eta.platform}` : ''}
                                      {eta.cars ? ` · ${c.carsLabel(eta.cars)}` : ''}
                                      {remarkText ? ` · ${remarkText}` : ''}
                                    </span>
                                    <span
                                      data-eta-kind={isLive ? 'live' : 'scheduled'}
                                      style={{ fontSize: 11.5, color: isLive ? 'var(--gq-teal-text)' : 'var(--gq-secondary)', flexShrink: 0 }}
                                    >
                                      {etaKindLabel(eta, lang)}
                                    </span>
                                  </div>
                                  <span
                                    data-eta-row-value="true"
                                    className="gq-mono"
                                    style={{
                                      fontSize: 14,
                                      fontWeight: 500,
                                      color: 'var(--gq-ink)',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {etaBadgeText(eta, lang, etaDisplayMode)}
                                  </span>
                                </div>
                              );
                            })}
                          </>
                        ) : (
                          <div data-eta-unavailable="true" style={{ fontSize: 13, color: 'var(--gq-secondary)' }}>
                            <span className="gq-mono" style={{ color: 'var(--gq-ink)' }}>–</span>{' '}
                            {c.etaUnavailable}
                            {etaResult?.unavailable
                              ? ` · ${pickText(etaResult.unavailable.en, etaResult.unavailable.tc, lang)}`
                              : hasSettled
                              ? ` · ${lang === 'tc' ? '暫時沒有即時班次' : 'no upcoming departures reported'}`
                              : ''}
                          </div>
                        )}
                      </div>

                      {/* Quick 3m / 5m / 10m Reminder Chips + Stop Info / Pin / Bookmark */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {[3, 5, 10].map((mins) => {
                          const isThisMin = activeReminder?.minutesBefore === mins;
                          const remId = `${remPrefix}:${mins}`;
                          return (
                            <button
                              key={mins}
                              type="button"
                              aria-pressed={isThisMin}
                              onClick={() => {
                                if (isThisMin && activeReminder) {
                                  onCancelReminder(activeReminder.id);
                                } else {
                                  if (activeReminder) onCancelReminder(activeReminder.id);
                                  onAddReminder({
                                    id: remId,
                                    routeId: route.id,
                                    stopId: stop.id,
                                    routeLabel: `${OPERATOR_LABELS[route.operator][lang]} ${route.route}`,
                                    routeLabelEn: `${OPERATOR_LABELS[route.operator].en} ${route.route}`,
                                    routeLabelTc: `${OPERATOR_LABELS[route.operator].tc} ${route.route}`,
                                    stopName_en: stop.name_en,
                                    stopName_tc: stop.name_tc,
                                    minutesBefore: mins,
                                    etaIso: firstEta?.etaIso || null,
                                  });
                                }
                              }}
                              className={isThisMin ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                              style={{ height: 28, padding: '0 8px', fontSize: 11.5, gap: 4 }}
                            >
                              {isThisMin ? <CheckIcon size={10} /> : <BellIcon size={11} />}
                              <span className="gq-mono">{mins}m</span>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setInfoStopId(infoStopId === stop.id ? null : stop.id)}
                          className={infoStopId === stop.id ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                          style={{ height: 28, padding: '0 9px', fontSize: 11.5, gap: 4 }}
                        >
                          <InfoIcon size={12} />
                          <span>{c.stopInfo}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onToggleFavourite({
                              id: stopFavId,
                              kind: 'stop',
                              stopId: stop.id,
                              routeId: route.id,
                              operator: route.operator,
                              pinned: !isStopPinned,
                              label_en: stop.name_en,
                              label_tc: stop.name_tc,
                              sub_en: `${route.route} -> ${route.dest_en}`,
                              sub_tc: `${route.route} -> ${route.dest_tc}`,
                            })
                          }
                          className={isStopPinned ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                          style={{ height: 28, padding: '0 9px', fontSize: 11.5, gap: 4 }}
                        >
                          <PinIcon size={12} />
                          <span>{isStopPinned ? c.unpinWidget : c.pinWidget}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onToggleFavourite({
                              id: stopFavId,
                              kind: 'stop',
                              stopId: stop.id,
                              routeId: route.id,
                              operator: route.operator,
                              pinned: isStopPinned,
                              label_en: stop.name_en,
                              label_tc: stop.name_tc,
                              sub_en: `${route.route} -> ${route.dest_en}`,
                              sub_tc: `${route.route} -> ${route.dest_tc}`,
                            })
                          }
                          className={isStopSaved ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                          style={{ height: 28, padding: '0 9px', fontSize: 11.5, gap: 4 }}
                        >
                          <StarIcon filled={isStopSaved} size={12} />
                          <span>{isStopSaved ? c.bookmarked : c.bookmark}</span>
                        </button>
                      </div>

                      {infoStopId === stop.id && (
                        <div
                          className="gq-mono"
                          style={{
                            fontSize: 11.5,
                            color: 'var(--gq-secondary)',
                            background: 'var(--gq-module)',
                            padding: '8px 10px',
                            borderRadius: 'var(--gq-radius)',
                            border: '1px solid var(--gq-hairline)',
                          }}
                        >
                          ID: {stop.id} · {stop.lat.toFixed(6)}, {stop.lng.toFixed(6)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
