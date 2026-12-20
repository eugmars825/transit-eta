import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, MapContainer, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { CityId, EffectiveTheme, Lang, PhysicalStop, StopPoint } from '../types/transit';
import { CITY_BY_ID } from '../lib/cities';
import { computeMarkerLayout, type LayoutStopInput, type MarkerLayoutResult } from '../lib/markerLayout';
import { COPY, pickText } from '../lib/i18n';
import { getMapThemeTokens, getRouteLineStyle } from '../styles/tokens';
import { GpsIcon, MinusIcon, PlusIcon } from './Icons';

export interface MapStopMarker extends StopPoint {
  seq: number;
}

const TRANSPARENT_1PX =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export interface TransitMapProps {
  cityId?: CityId;
  surface: 'route-detail' | 'stops' | 'plan';
  theme: EffectiveTheme;
  lang: Lang;
  // Route mode props
  polyline?: [number, number][];
  extraPolylines?: [number, number][][];
  routeColor?: string;
  provenance?: string;
  routeStops?: MapStopMarker[];
  selectedSeq?: number | null;
  onSelectSeq?: (seq: number) => void;
  fitKey?: string;
  // Stops mode props
  nearbyStops?: PhysicalStop[];
  selectedPhysicalStopId?: string | null;
  onSelectPhysicalStop?: (stop: PhysicalStop) => void;
  centerTarget?: { lat: number; lng: number; zoom?: number; seq: number } | null;
  userGps?: { lat: number; lng: number; accuracy: number; status: 'idle' | 'locating' | 'granted' | 'denied' };
  onRequestGps?: () => void;
  gpsBottomOffsetPx?: number;
  showSearchArea?: boolean;
  onMapMoved?: (center: { lat: number; lng: number }, zoom: number, userInitiated: boolean) => void;
  onSearchThisArea?: (center: { lat: number; lng: number }) => void;
  // Plan mode props
  planMarkers?: { lat: number; lng: number; label: string; kind: 'orig' | 'dest' | 'transfer' }[];
  /** Per-leg journey geometry (coloured by line; walk legs dashed). */
  planPaths?: { points: [number, number][]; color?: string; mode: string }[];
  onPickMapPoint?: (lat: number, lng: number) => void;
  touchActionPanY?: boolean;
  className?: string;
}

interface InternalMapHooksProps {
  fitKey?: string;
  fitPoints: [number, number][];
  centerTarget?: { lat: number; lng: number; zoom?: number; seq: number } | null;
  onViewportChange: (map: L.Map, userInitiated: boolean) => void;
  onPickMapPoint?: (lat: number, lng: number) => void;
}

const MapController: React.FC<InternalMapHooksProps> = ({
  fitKey,
  fitPoints,
  centerTarget,
  onViewportChange,
  onPickMapPoint,
}) => {
  const map = useMap();
  const lastFitKeyRef = useRef<string | undefined>(undefined);
  const lastCenterSeqRef = useRef<number>(-1);
  const userGestureRef = useRef(false);

  useMapEvents({
    dragstart: () => {
      userGestureRef.current = true;
    },
    zoomstart: () => {
      userGestureRef.current = true;
    },
    move: () => {
      onViewportChange(map, userGestureRef.current);
    },
    moveend: () => {
      onViewportChange(map, userGestureRef.current);
      userGestureRef.current = false;
    },
    zoomend: () => {
      onViewportChange(map, userGestureRef.current);
      userGestureRef.current = false;
    },
    click: (e) => {
      if (onPickMapPoint) {
        onPickMapPoint(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  useEffect(() => {
    const container = map.getContainer();
    const handleResize = () => {
      map.invalidateSize({ animate: false });
      onViewportChange(map, false);
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    ro?.observe(container);
    const t = window.setTimeout(handleResize, 120);
    return () => {
      ro?.disconnect();
      window.clearTimeout(t);
    };
  }, [map, onViewportChange]);

  useEffect(() => {
    if (!fitKey || fitKey === lastFitKeyRef.current) return;
    if (fitPoints.length === 0) return;
    lastFitKeyRef.current = fitKey;
    const runFit = () => {
      map.invalidateSize({ animate: false });
      const bounds = L.latLngBounds(fitPoints.map((p) => L.latLng(p[0], p[1])));
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          paddingTopLeft: [64, 52],
          paddingBottomRight: [48, 52],
          maxZoom: 16,
          animate: false,
        });
        onViewportChange(map, false);
      }
    };
    runFit();
    const t = window.setTimeout(runFit, 80);
    return () => window.clearTimeout(t);
  }, [fitKey, fitPoints, map, onViewportChange]);

  useEffect(() => {
    if (!centerTarget || centerTarget.seq === lastCenterSeqRef.current) return;
    lastCenterSeqRef.current = centerTarget.seq;
    map.invalidateSize({ animate: false });
    map.setView([centerTarget.lat, centerTarget.lng], centerTarget.zoom ?? Math.max(map.getZoom(), 16), {
      animate: false,
    });
    onViewportChange(map, false);
  }, [centerTarget, map, onViewportChange]);

  return null;
};

export const TransitMap: React.FC<TransitMapProps> = ({
  cityId = 'hk',
  surface,
  theme,
  lang,
  polyline = [],
  extraPolylines = [],
  planPaths = [],
  routeColor,
  provenance,
  routeStops = [],
  selectedSeq,
  onSelectSeq,
  fitKey,
  nearbyStops = [],
  selectedPhysicalStopId,
  onSelectPhysicalStop,
  centerTarget,
  userGps,
  onRequestGps,
  gpsBottomOffsetPx = 14,
  showSearchArea = false,
  onMapMoved,
  onSearchThisArea,
  planMarkers = [],
  onPickMapPoint,
  touchActionPanY = false,
  className = '',
}) => {
  const c = COPY[lang];
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const isHk = cityId === 'hk';
  const mt = useMemo(() => getMapThemeTokens(theme), [theme]);
  const mapRef = useRef<L.Map | null>(null);
  const [tileFallback, setTileFallback] = useState(false);
  const [landsdLabelFallback, setLandsdLabelFallback] = useState(false);
  const tileErrCountRef = useRef(0);
  const landsdErrCountRef = useRef(0);
  const [viewportTick, setViewportTick] = useState(0);
  const [currentCenter, setCurrentCenter] = useState<{ lat: number; lng: number }>(cityCfg.center);

  useEffect(() => {
    tileErrCountRef.current = 0;
    landsdErrCountRef.current = 0;
    setTileFallback(false);
    setLandsdLabelFallback(false);
  }, [theme, lang]);

  const handleTileError = useCallback(() => {
    tileErrCountRef.current += 1;
    if (tileErrCountRef.current >= 4) {
      setTileFallback(true);
    }
  }, []);

  const handleLandsdLabelError = useCallback((e: L.TileErrorEvent) => {
    const coords = e?.coords;
    const map = mapRef.current;
    if (coords && map) {
      const nw = map.unproject([coords.x * 256, coords.y * 256], coords.z);
      if (nw.lat < 22.12 || nw.lat > 22.6 || nw.lng < 113.8 || nw.lng > 114.48) {
        return;
      }
    }
    landsdErrCountRef.current += 1;
    if (landsdErrCountRef.current >= 4) {
      setLandsdLabelFallback(true);
    }
  }, []);

  const handleViewportChange = useCallback(
    (map: L.Map, userInitiated: boolean) => {
      mapRef.current = map;
      const ctr = map.getCenter();
      setCurrentCenter({ lat: ctr.lat, lng: ctr.lng });
      setViewportTick((n) => n + 1);
      onMapMoved?.({ lat: ctr.lat, lng: ctr.lng }, map.getZoom(), userInitiated);
    },
    [onMapMoved]
  );

  const fitPoints = useMemo<[number, number][]>(() => {
    const pts: [number, number][] = [];
    for (const p of polyline) pts.push(p);
    for (const ep of extraPolylines) {
      for (const p of ep) pts.push(p);
    }
    for (const s of routeStops) pts.push([s.lat, s.lng]);
    for (const pm of planMarkers) pts.push([pm.lat, pm.lng]);
    for (const pp of planPaths) for (const p of pp.points) pts.push(p);
    return pts;
  }, [polyline, extraPolylines, routeStops, planMarkers, planPaths]);

  const layout: MarkerLayoutResult = useMemo(() => {
    void viewportTick;
    const map = mapRef.current;
    if (!map || routeStops.length === 0) {
      return {
        markers: [],
        arrows: [],
        metrics: {
          totalStops: 0,
          badgesShown: 0,
          maxOffsetPx: 0,
          maxLeaderPx: 0,
          minSeparationPx: 999,
          crossings: 0,
          overlaps: 0,
          clipped: 0,
        },
      };
    }
    const size = map.getSize();
    const inputs: LayoutStopInput[] = routeStops.map((s, idx) => ({
      id: `${s.id}:${s.seq}`,
      seq: s.seq,
      lat: s.lat,
      lng: s.lng,
      isSelected: selectedSeq === s.seq,
      isFirst: idx === 0,
      isLast: idx === routeStops.length - 1,
    }));
    const polyPx = polyline.map((p) => {
      const cp = map.latLngToContainerPoint(L.latLng(p[0], p[1]));
      return { x: cp.x, y: cp.y };
    });
    const res = computeMarkerLayout(
      inputs,
      (lat, lng) => map.latLngToContainerPoint(L.latLng(lat, lng)),
      { w: size.x, h: size.y },
      polyPx
    );

    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__TRANSIT_MAP_DEBUG__ = {
        surface,
        fitKey,
        zoom: map.getZoom(),
        paneSize: { w: size.x, h: size.y },
        metrics: res.metrics,
        markers: res.markers,
      };
    }
    return res;
  }, [viewportTick, routeStops, selectedSeq, polyline, surface, fitKey]);

  const physicalDots = useMemo(() => {
    void viewportTick;
    const map = mapRef.current;
    if (!map || nearbyStops.length === 0) return [];
    const size = map.getSize();
    return nearbyStops
      .map((ps) => {
        const pt = map.latLngToContainerPoint(L.latLng(ps.lat, ps.lng));
        return {
          stop: ps,
          x: Math.round(pt.x),
          y: Math.round(pt.y),
          selected: ps.id === selectedPhysicalStopId,
        };
      })
      .filter((d) => d.x >= -24 && d.x <= size.x + 24 && d.y >= -24 && d.y <= size.y + 24);
  }, [viewportTick, nearbyStops, selectedPhysicalStopId]);

  const planPinsPx = useMemo(() => {
    void viewportTick;
    const map = mapRef.current;
    if (!map || planMarkers.length === 0) return [];
    return planMarkers.map((pm) => {
      const pt = map.latLngToContainerPoint(L.latLng(pm.lat, pm.lng));
      return { ...pm, x: Math.round(pt.x), y: Math.round(pt.y) };
    });
  }, [viewportTick, planMarkers]);

  const activeRouteStroke = routeColor || mt.routeStroke;
  const routeStyle = useMemo(() => getRouteLineStyle(activeRouteStroke, theme), [activeRouteStroke, theme]);
  const showDarkTiles = theme === 'dark' && !tileFallback;

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.setZoom(map.getZoom() + delta, { animate: true });
  };

  return (
    <div
      className={`transit-map-root ${className}`}
      data-map-surface={surface}
      data-route-color={surface === 'route-detail' ? routeStyle.stroke : undefined}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        isolation: 'isolate',
        zIndex: 0,
        touchAction: touchActionPanY ? 'pan-y' : 'none',
        background: 'var(--bg-canvas)',
      }}
    >
      <MapContainer
        center={[centerTarget?.lat ?? cityCfg.center.lat, centerTarget?.lng ?? cityCfg.center.lng]}
        zoom={centerTarget?.zoom ?? cityCfg.zoom}
        zoomControl={false}
        attributionControl={true}
        ref={(m) => {
          if (m && !mapRef.current) {
            mapRef.current = m;
            window.setTimeout(() => setViewportTick((n) => n + 1), 60);
          }
        }}
        style={{ width: '100%', height: '100%', touchAction: touchActionPanY ? 'pan-y' : undefined }}
      >
        {showDarkTiles ? (
          <>
            <TileLayer
              key="esri-dark-base"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
              attribution={isHk ? '&copy; Lands Department, HKSAR &copy; Esri &copy; OpenStreetMap contributors' : '&copy; Esri &copy; OpenStreetMap contributors'}
              maxNativeZoom={16}
              maxZoom={19}
              zIndex={100}
              keepBuffer={4}
              updateWhenIdle={false}
              eventHandlers={{ tileerror: handleTileError }}
            />
            {isHk && !landsdLabelFallback ? (
              <TileLayer
                key={`landsd-dark-lbl-${lang}`}
                url={`https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/label/hk/${lang}/wgs84/{z}/{x}/{y}.png`}
                className="dark-map-landsd-labels"
                maxNativeZoom={18}
                maxZoom={19}
                zIndex={250}
                errorTileUrl={TRANSPARENT_1PX}
                keepBuffer={4}
                updateWhenIdle={false}
                eventHandlers={{ tileerror: handleLandsdLabelError }}
              />
            ) : (
              <TileLayer
                key="esri-dark-ref"
                url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                className="dark-map-ref-tile"
                maxNativeZoom={16}
                maxZoom={19}
                zIndex={250}
                keepBuffer={4}
                updateWhenIdle={false}
              />
            )}
          </>
        ) : !tileFallback ? (
          <>
            <TileLayer
              key="esri-light-base"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
              maxNativeZoom={16}
              maxZoom={19}
              zIndex={100}
              keepBuffer={4}
              updateWhenIdle={false}
              eventHandlers={{ tileerror: handleTileError }}
            />
            {isHk ? (
              <>
                <TileLayer
                  key="landsd-hk-base"
                  url="https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/{z}/{x}/{y}.png"
                  maxNativeZoom={18}
                  maxZoom={19}
                  zIndex={150}
                  errorTileUrl={TRANSPARENT_1PX}
                  keepBuffer={4}
                  updateWhenIdle={false}
                />
                <TileLayer
                  key={`landsd-light-lbl-${lang}`}
                  url={`https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/label/hk/${lang}/wgs84/{z}/{x}/{y}.png`}
                  attribution="&copy; Lands Department, HKSAR &copy; Esri &copy; OpenStreetMap contributors"
                  maxNativeZoom={18}
                  maxZoom={19}
                  zIndex={250}
                  errorTileUrl={TRANSPARENT_1PX}
                  keepBuffer={4}
                  updateWhenIdle={false}
                />
              </>
            ) : (
              <TileLayer
                key="esri-light-ref"
                url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                attribution="&copy; Esri &copy; OpenStreetMap contributors"
                maxNativeZoom={16}
                maxZoom={19}
                zIndex={250}
                keepBuffer={4}
                updateWhenIdle={false}
              />
            )}
          </>
        ) : (
          <TileLayer
            key="osm-light-fallback"
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap contributors"
            maxNativeZoom={19}
            maxZoom={19}
            keepBuffer={4}
            updateWhenIdle={false}
          />
        )}

        <MapController
          fitKey={fitKey}
          fitPoints={fitPoints}
          centerTarget={centerTarget}
          onViewportChange={handleViewportChange}
          onPickMapPoint={onPickMapPoint}
        />

        {/* Route Polylines with high-contrast casing */}
        {extraPolylines.map((ep, i) => (
          <React.Fragment key={`ep-${i}`}>
            <Polyline positions={ep} pathOptions={{ color: routeStyle.casing, weight: 7.5, opacity: 0.92 }} />
            <Polyline positions={ep} pathOptions={{ color: routeStyle.stroke, weight: 4.2, opacity: 0.96 }} />
          </React.Fragment>
        ))}

        {polyline.length >= 2 && (
          <>
            <Polyline positions={polyline} pathOptions={{ color: routeStyle.casing, weight: 7.5, opacity: 0.92 }} />
            <Polyline positions={polyline} pathOptions={{ color: routeStyle.stroke, weight: 4.2, opacity: 0.96 }} />
          </>
        )}

        {/* Plan journey legs: each leg follows its real line geometry */}
        {planPaths.map((pp, i) =>
          pp.points.length >= 2 ? (
            <React.Fragment key={`pp-${i}`}>
              {pp.mode === 'walk' ? (
                <Polyline
                  positions={pp.points}
                  pathOptions={{ color: routeStyle.stroke, weight: 3, opacity: 0.85, dashArray: '2 7', lineCap: 'round' }}
                />
              ) : (
                <>
                  <Polyline positions={pp.points} pathOptions={{ color: routeStyle.casing, weight: 7.5, opacity: 0.92 }} />
                  <Polyline
                    positions={pp.points}
                    pathOptions={{ color: pp.color || routeStyle.stroke, weight: 4.2, opacity: 0.96 }}
                  />
                </>
              )}
            </React.Fragment>
          ) : null
        )}

        {/* User GPS accuracy ring & dot */}
        {userGps?.status === 'granted' && (
          <>
            <Circle
              center={[userGps.lat, userGps.lng]}
              radius={Math.min(250, Math.max(20, userGps.accuracy))}
              pathOptions={{
                color: mt.gpsFill,
                fillColor: mt.gpsFill,
                fillOpacity: 0.16,
                weight: 1.2,
              }}
            />
            <Circle
              center={[userGps.lat, userGps.lng]}
              radius={7}
              pathOptions={{
                color: mt.dotStroke,
                fillColor: mt.gpsFill,
                fillOpacity: 1,
                weight: 2.5,
              }}
            />
          </>
        )}
      </MapContainer>

      {/* Screen-space vector overlay for exact-coordinate dots, direction arrows, leaders, and collision-free badges */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 500,
        }}
      >
        <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
          {layout.arrows.map((ar, idx) => (
            <g
              key={`arr-${idx}`}
              transform={`translate(${ar.x}, ${ar.y}) rotate(${ar.angleDeg})`}
              aria-hidden="true"
            >
              <circle r="7.5" fill="var(--bg-surface)" stroke={routeStyle.stroke} strokeWidth="1.4" />
              <path
                d="M-2.5 -3 L3 0 L-2.5 3"
                fill="none"
                stroke={routeStyle.stroke}
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </svg>

        {layout.markers.map((m, idx) => {
          const stopObj = routeStops[idx];
          const stopAria = stopObj ? pickText(stopObj.name_en, stopObj.name_tc, lang) : 'Stop';
          return (
            <button
              key={`dot-${m.id}`}
              type="button"
              data-stop-dot={m.seq}
              aria-label={stopAria}
              onClick={() => onSelectSeq?.(m.seq)}
              style={{
                position: 'absolute',
                left: m.dotX,
                top: m.dotY,
                transform: 'translate(-50%, -50%)',
                width: m.isSelected ? 18 : 11,
                height: m.isSelected ? 18 : 11,
                padding: 0,
                borderRadius: '50%',
                background: surface === 'route-detail' ? routeStyle.stroke : m.isSelected ? 'var(--gq-teal)' : 'var(--map-dot-fill)',
                border:
                  surface === 'route-detail'
                    ? m.isSelected
                      ? `2.5px solid ${routeStyle.dotStroke}`
                      : `1.8px solid ${routeStyle.dotStroke}`
                    : m.isSelected
                    ? '2.5px solid var(--map-dot-stroke)'
                    : '1.8px solid var(--map-dot-stroke)',
                boxShadow:
                  m.isSelected
                    ? `0 0 0 6px ${surface === 'route-detail' ? routeStyle.halo : 'var(--map-selected-halo)'}`
                    : 'none',
                pointerEvents: 'auto',
                zIndex: m.isSelected ? 15 : 5,
              }}
            />
          );
        })}

        {physicalDots.map(({ stop, x, y, selected }) => (
          <button
            key={`ps-${stop.id}`}
            type="button"
            data-physical-stop={stop.id}
            aria-label={pickText(stop.name_en, stop.name_tc, lang)}
            onClick={() => onSelectPhysicalStop?.(stop)}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              transform: 'translate(-50%, -50%)',
              width: selected ? 20 : 13,
              height: selected ? 20 : 13,
              padding: 0,
              borderRadius: '50%',
              background: selected ? 'var(--gq-teal)' : 'var(--map-badge-bg)',
              border: '2.2px solid var(--bg-surface)',
              boxShadow: selected ? '0 0 0 7px var(--map-selected-halo)' : 'none',
              pointerEvents: 'auto',
              zIndex: selected ? 25 : 8,
            }}
          />
        ))}

        {planPinsPx.map((pm, idx) => (
          <div
            key={`pm-${idx}`}
            style={{
              position: 'absolute',
              left: pm.x,
              top: pm.y,
              transform: 'translate(-50%, -50%)',
              padding: '2px 8px',
              borderRadius: 'var(--gq-radius)',
              background: pm.kind === 'dest' ? mt.teal : mt.badgeBg,
              color: pm.kind === 'dest' ? mt.tealInk : mt.badgeText,
              fontSize: 11,
              fontWeight: 500,
              border: '1.5px solid var(--bg-surface)',
              whiteSpace: 'nowrap',
            }}
          >
            {pm.label}
          </div>
        ))}
      </div>

      {/* Single Graphite +/- zoom stack top-left (ONLY zoom control on map) */}
      <div
        data-zoom-stack="true"
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          zIndex: 650,
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 'var(--gq-radius)',
          overflow: 'hidden',
          border: '1px solid var(--gq-outline)',
          background: 'var(--gq-module)',
        }}
      >
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => handleZoom(1)}
          className="gq-interactive"
          style={{
            width: 36,
            height: 36,
            border: 'none',
            borderBottom: '1px solid var(--gq-hairline)',
            background: 'var(--gq-module)',
            color: 'var(--gq-ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <PlusIcon size={15} />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => handleZoom(-1)}
          className="gq-interactive"
          style={{
            width: 36,
            height: 36,
            border: 'none',
            background: 'var(--gq-module)',
            color: 'var(--gq-ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MinusIcon size={15} />
        </button>
      </div>

      {/* Mandatory route geometry provenance statement */}
      {surface === 'route-detail' && routeStops.length >= 2 && (() => {
        const provKey =
          provenance === 'official'
            ? 'official'
            : provenance === 'road-routed fallback (no official shape)'
            ? 'road-routed'
            : 'approximate';
        const provText =
          provKey === 'official'
            ? c.officialRouteNotice
            : provKey === 'road-routed'
            ? c.roadRoutedNotice
            : c.approximateRouteNotice;
        const isWarn = provKey !== 'official';
        return (
          <div
            data-provenance={provKey}
            style={{
              position: 'absolute',
              top: 12,
              right: 12,
              zIndex: 640,
              background: 'var(--gq-module)',
              color: isWarn ? 'var(--gq-ink)' : 'var(--gq-secondary)',
              border: `1px solid ${isWarn ? 'var(--gq-outline)' : 'var(--gq-hairline)'}`,
              borderRadius: 'var(--gq-radius)',
              padding: '4px 9px',
              fontSize: 11.5,
              fontWeight: 400,
              maxWidth: 'calc(100% - 76px)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {provText}
          </div>
        );
      })()}

      {/* Search this area pill (Stops mode) */}
      {showSearchArea && onSearchThisArea && (
        <button
          type="button"
          data-search-area="true"
          onClick={() => onSearchThisArea(currentCenter)}
          className="gq-interactive"
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 650,
            padding: '7px 14px',
            borderRadius: 'var(--gq-radius)',
            border: '1px solid var(--gq-ink)',
            background: 'var(--gq-module)',
            color: 'var(--gq-ink)',
            fontSize: 13,
            fontWeight: 400,
          }}
        >
          {c.searchThisArea}
        </button>
      )}

      {/* Circular GPS mini button anchored on map corner above mobile sheet edge */}
      {onRequestGps && (
        <button
          type="button"
          data-gps-btn="true"
          data-gps-state={userGps?.status || 'idle'}
          aria-label={userGps?.status === 'denied' ? c.gpsDenied : c.gpsReady}
          title={userGps?.status === 'denied' ? c.gpsDenied : c.gpsReady}
          onClick={onRequestGps}
          className="gq-interactive"
          style={{
            position: 'absolute',
            right: 14,
            bottom: gpsBottomOffsetPx,
            zIndex: 650,
            width: 42,
            height: 42,
            borderRadius: 'var(--gq-radius)',
            border: `1px solid ${userGps?.status === 'granted' ? 'var(--gq-teal)' : 'var(--gq-outline)'}`,
            background: 'var(--gq-module)',
            color: userGps?.status === 'granted' ? 'var(--gq-teal)' : 'var(--gq-ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <GpsIcon size={18} />
        </button>
      )}
    </div>
  );
};
