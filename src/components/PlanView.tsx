import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildPlanPaths, type PlanLegPath } from '../lib/planGeometry';
import type {
  CityId,
  EffectiveTheme,
  Lang,
  PlaceCandidate,
  PlanItinerary,
  ThemePref,
} from '../types/transit';
import { CITY_BY_ID } from '../lib/cities';
import { fetchCityPlan } from '../lib/cityStore';
import type { ReferenceStore } from '../lib/dataStore';
import {
  computeMultiModalPlans,
  hydratePlanLiveEtas,
  searchLocalPlaces,
  searchPlaces,
  type PlannerModeFilter,
} from '../lib/planner';
import { COPY, OPERATOR_LABELS, pickText } from '../lib/i18n';
import {
  ArrowUpRightIcon,
  AsteriskIcon,
  BackIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  GpsIcon,
  PinIcon,
  SwapIcon,
  ThemeIcon,
} from './Icons';
import { GraphiteModule, StatusDotChip } from './GraphitePrimitives';
import { CitySwitcher } from './CitySwitcher';
import { TransitMap } from './TransitMap';

interface PlanViewProps {
  store: ReferenceStore;
  cityId: CityId;
  autoCityGps: boolean;
  locatingGps: boolean;
  onSelectCity: (c: CityId) => void;
  onToggleAutoGps: (enabled: boolean) => void;
  onDetectCityByGps: () => void;
  lang: Lang;
  onToggleLang: () => void;
  themePref: ThemePref;
  effectiveTheme: EffectiveTheme;
  onCycleTheme: () => void;
  initialDest?: PlaceCandidate | null;
  onConsumeInitialDest?: () => void;
}

const ALL_MODES: PlannerModeFilter[] = ['bus', 'minibus', 'mtr', 'lrt', 'tram', 'ferry'];

export const PlanView: React.FC<PlanViewProps> = ({
  store,
  cityId,
  autoCityGps,
  locatingGps,
  onSelectCity,
  onToggleAutoGps,
  onDetectCityByGps,
  lang,
  onToggleLang,
  themePref,
  effectiveTheme,
  onCycleTheme,
  initialDest,
  onConsumeInitialDest,
}) => {
  const c = COPY[lang];
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const quickCorridors = cityCfg.quickCorridors;

  const [origText, setOrigText] = useState('');
  const [destText, setDestText] = useState('');
  const [origPlace, setOrigPlace] = useState<PlaceCandidate | null>(cityCfg.defaultOrig);
  const [destPlace, setDestPlace] = useState<PlaceCandidate | null>(null);
  const [origSuggestions, setOrigSuggestions] = useState<PlaceCandidate[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceCandidate[]>([]);
  const [activeField, setActiveField] = useState<'orig' | 'dest' | null>(null);
  const [mapPickMode, setMapPickMode] = useState<'orig' | 'dest' | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const [timeMode, setTimeMode] = useState<'now' | 'depart' | 'arrive'>('now');
  const [timeValue, setTimeValue] = useState('09:00');
  const [selectedModes, setSelectedModes] = useState<Set<PlannerModeFilter>>(() => new Set(ALL_MODES));
  const [sortBy, setSortBy] = useState<'fastest' | 'transfers' | 'walk'>('fastest');
  const [openOverlay, setOpenOverlay] = useState<'time' | 'transit' | null>(null);
  const [overlayDirection, setOverlayDirection] = useState<'down' | 'up'>('down');

  const timeBtnRef = useRef<HTMLButtonElement | null>(null);
  const transitBtnRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const inputModuleRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const [plans, setPlans] = useState<PlanItinerary[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<PlanItinerary | null>(null);

  useEffect(() => {
    if (initialDest) {
      setDestPlace(initialDest);
      setDestText(pickText(initialDest.name_en, initialDest.name_tc, lang));
      onConsumeInitialDest?.();
    }
  }, [initialDest, lang, onConsumeInitialDest]);

  useEffect(() => {
    if (!activeField) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (inputModuleRef.current?.contains(t)) return;
      setActiveField(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveField(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [activeField]);

  useEffect(() => {
    if (!openOverlay) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (
        overlayRef.current?.contains(t) ||
        timeBtnRef.current?.contains(t) ||
        transitBtnRef.current?.contains(t)
      ) {
        return;
      }
      setOpenOverlay(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenOverlay(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openOverlay]);

  const toggleOverlay = (which: 'time' | 'transit') => {
    if (openOverlay === which) {
      setOpenOverlay(null);
      return;
    }
    const btn = which === 'time' ? timeBtnRef.current : transitBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      setOverlayDirection(window.innerHeight - rect.bottom < 220 ? 'up' : 'down');
    }
    setOpenOverlay(which);
  };

  useEffect(() => {
    setOrigPlace(cityCfg.defaultOrig);
    setOrigText('');
    setDestPlace(null);
    setDestText('');
    setPlans([]);
    setSelectedPlan(null);
    setPlanError(null);
    setIsPlanning(false);
  }, [cityId]);

  useEffect(() => {
    if (activeField !== 'orig' || !origText.trim()) {
      setOrigSuggestions([]);
      return;
    }
    setOrigSuggestions(searchLocalPlaces(store, origText, cityId));
    let cancelled = false;
    const id = window.setTimeout(() => {
      searchPlaces(store, origText, cityId)
        .then((res) => {
          if (!cancelled) setOrigSuggestions(res);
        })
        .catch(() => {});
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [store, origText, activeField, cityId]);

  useEffect(() => {
    if (activeField !== 'dest' || !destText.trim()) {
      setDestSuggestions([]);
      return;
    }
    setDestSuggestions(searchLocalPlaces(store, destText, cityId));
    let cancelled = false;
    const id = window.setTimeout(() => {
      searchPlaces(store, destText, cityId)
        .then((res) => {
          if (!cancelled) setDestSuggestions(res);
        })
        .catch(() => {});
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [store, destText, activeField, cityId]);

  useEffect(() => {
    if (!origPlace || !destPlace) {
      setPlans([]);
      return;
    }
    let cancelled = false;
    setPlanError(null);
    setIsPlanning(true);
    if (cityId === 'lon') {
      fetchCityPlan('lon', origPlace.lat, origPlace.lng, destPlace.lat, destPlace.lng)
        .then((lonRes) => {
          if (cancelled) return;
          if (lonRes && lonRes.length > 0) {
            setPlans(lonRes);
            return;
          }
          setPlans(
            computeMultiModalPlans(store, {
              origLat: origPlace.lat,
              origLng: origPlace.lng,
              destLat: destPlace.lat,
              destLng: destPlace.lng,
              allowedModes: selectedModes,
              sortBy,
            })
          );
        })
        .catch(() => {
          if (cancelled) return;
          setPlans(
            computeMultiModalPlans(store, {
              origLat: origPlace.lat,
              origLng: origPlace.lng,
              destLat: destPlace.lat,
              destLng: destPlace.lng,
              allowedModes: selectedModes,
              sortBy,
            })
          );
        })
        .finally(() => {
          if (!cancelled) setIsPlanning(false);
        });
      return () => {
        cancelled = true;
      };
    }

    const computed = computeMultiModalPlans(store, {
      origLat: origPlace.lat,
      origLng: origPlace.lng,
      destLat: destPlace.lat,
      destLng: destPlace.lng,
      allowedModes: selectedModes,
      sortBy,
    });
    setPlans(computed);
    hydratePlanLiveEtas(store, computed)
      .then((hydrated) => {
        if (!cancelled) setPlans(hydrated);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsPlanning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [store, cityId, origPlace, destPlace, selectedModes, sortBy]);

  const handleUseGps = (target: 'orig' | 'dest') => {
    const applyPt = (lat: number, lng: number) => {
      const cand: PlaceCandidate = {
        id: `gps-${target}`,
        name_en: 'Current Location (GPS)',
        name_tc: '現時位置 (GPS)',
        lat,
        lng,
        source: 'gps',
      };
      if (target === 'orig') {
        setOrigPlace(cand);
        setOrigText(pickText(cand.name_en, cand.name_tc, lang));
      } else {
        setDestPlace(cand);
        setDestText(pickText(cand.name_en, cand.name_tc, lang));
      }
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => applyPt(pos.coords.latitude, pos.coords.longitude),
        () => applyPt(cityCfg.center.lat, cityCfg.center.lng),
        { timeout: 6000 }
      );
    } else {
      applyPt(cityCfg.center.lat, cityCfg.center.lng);
    }
  };

  const handleSwap = () => {
    const prevO = origPlace;
    const prevOTxt = origText;
    setOrigPlace(destPlace);
    setOrigText(destText);
    setDestPlace(prevO);
    setDestText(prevOTxt);
  };

  const handleClearPlan = () => {
    setOrigPlace(cityCfg.defaultOrig);
    setOrigText('');
    setDestText('');
    setDestPlace(null);
    setPlans([]);
    setSelectedPlan(null);
    setMapPickMode(null);
    setPlanError(null);
    setIsPlanning(false);
  };

  const resolveTypedPlace = async (rawText: string, existing: PlaceCandidate | null): Promise<PlaceCandidate | null> => {
    const t = rawText.trim();
    if (!t) return existing;
    if (
      existing &&
      (existing.name_en.toLowerCase() === t.toLowerCase() || existing.name_tc.toLowerCase() === t.toLowerCase())
    ) {
      return existing;
    }
    const localHits = searchLocalPlaces(store, t, cityId);
    if (localHits.length > 0) return localHits[0];
    const remoteHits = await searchPlaces(store, t, cityId).catch(() => []);
    return remoteHits[0] || null;
  };

  const handleSubmitPlan = async () => {
    setActiveField(null);
    setPlanError(null);
    if (!destText.trim() && !destPlace) return;
    setIsPlanning(true);
    try {
      const [resolvedOrig, resolvedDest] = await Promise.all([
        origText.trim() ? resolveTypedPlace(origText, origPlace) : Promise.resolve(origPlace || cityCfg.defaultOrig),
        resolveTypedPlace(destText, destPlace),
      ]);
      if (origText.trim() && !resolvedOrig) {
        setPlanError(c.planPlaceNotFound(origText.trim()));
        setIsPlanning(false);
        return;
      }
      if (!resolvedDest) {
        setPlanError(c.planPlaceNotFound(destText.trim() || c.planTo));
        setIsPlanning(false);
        return;
      }
      if (resolvedOrig) {
        setOrigPlace(resolvedOrig);
        if (origText.trim()) setOrigText(pickText(resolvedOrig.name_en, resolvedOrig.name_tc, lang));
      }
      setDestPlace(resolvedDest);
      setDestText(pickText(resolvedDest.name_en, resolvedDest.name_tc, lang));
      window.requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } catch {
      setIsPlanning(false);
    }
  };

  const planMapMarkers = useMemo(() => {
    const m: { lat: number; lng: number; label: string; kind: 'orig' | 'dest' | 'transfer' }[] = [];
    if (origPlace) m.push({ lat: origPlace.lat, lng: origPlace.lng, label: c.planFrom, kind: 'orig' });
    if (destPlace) m.push({ lat: destPlace.lat, lng: destPlace.lng, label: c.planTo, kind: 'dest' });
    return m;
  }, [origPlace, destPlace, c.planFrom, c.planTo]);

  const topPlanPolyline = useMemo<[number, number][]>(() => {
    const top = plans[0];
    if (!top) return [];
    const pts: [number, number][] = [];
    for (const l of top.legs) {
      pts.push([l.fromLat, l.fromLng], [l.toLat, l.toLng]);
    }
    return pts;
  }, [plans]);

  // Real per-leg geometry (shape slices) for the opened itinerary and the top result preview.
  const [timelinePaths, setTimelinePaths] = useState<PlanLegPath[]>([]);
  const [topPaths, setTopPaths] = useState<PlanLegPath[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!selectedPlan) {
      setTimelinePaths([]);
      return;
    }
    buildPlanPaths(store, selectedPlan.legs)
      .then((p) => !cancelled && setTimelinePaths(p))
      .catch(() => !cancelled && setTimelinePaths([]));
    return () => {
      cancelled = true;
    };
  }, [store, selectedPlan]);
  useEffect(() => {
    let cancelled = false;
    const top = plans[0];
    if (!top) {
      setTopPaths([]);
      return;
    }
    buildPlanPaths(store, top.legs)
      .then((p) => !cancelled && setTopPaths(p))
      .catch(() => !cancelled && setTopPaths([]));
    return () => {
      cancelled = true;
    };
  }, [store, plans]);

  // Timeline detail view when an itinerary is pushed
  if (selectedPlan) {
    const mapMarkers = [
      ...(origPlace ? [{ lat: origPlace.lat, lng: origPlace.lng, label: c.planFrom, kind: 'orig' as const }] : []),
      ...(destPlace ? [{ lat: destPlace.lat, lng: destPlace.lng, label: c.planTo, kind: 'dest' as const }] : []),
    ];
    const linePts: [number, number][] = [];
    for (const l of selectedPlan.legs) {
      linePts.push([l.fromLat, l.fromLng], [l.toLat, l.toLng]);
    }
    return (
      <div
        className="gq-canvas"
        data-plan-timeline="true"
        style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', overflow: 'hidden' }}
      >
        <header
          style={{
            flexShrink: 0,
            background: 'transparent',
            borderBottom: '1px solid var(--gq-hairline)',
            paddingTop: 'var(--header-top-inset)',
            paddingLeft: 16,
            paddingRight: 'var(--pane-pad-right)',
            paddingBottom: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <button
            type="button"
            data-plan-timeline-back="true"
            onClick={() => setSelectedPlan(null)}
            className="gq-chip gq-chip--outlined"
            style={{ height: 32, padding: '0 10px 0 6px', fontSize: 13, gap: 3, color: 'var(--gq-ink)' }}
          >
            <BackIcon size={16} />
            <span>{c.back}</span>
          </button>
          <span className="gq-mono" style={{ fontSize: 13.5, color: 'var(--gq-secondary)' }}>
            {c.planTransfers(selectedPlan.transfers)} · {selectedPlan.walkMeters}{c.walkUnit}
          </span>
        </header>

        <div className="no-scrollbar" style={{ flex: 1, overflowY: 'auto', padding: '14px 20px var(--scroll-end-gap) 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Hero Ultralight Numeral + Single Italic Serif Unit */}
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span className="gq-mono" style={{ fontSize: 56, fontWeight: 200, lineHeight: 1.0, letterSpacing: '-2px', color: 'var(--gq-ink)' }}>
                {selectedPlan.totalMinutes}
              </span>
              <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 28, color: 'var(--gq-ink)' }}>
                {c.minUnit}
              </span>
            </div>
            {selectedPlan.totalFare != null && (
              <span className="gq-mono" style={{ fontSize: 13.5, color: 'var(--gq-secondary)' }}>
                {c.farePrefix}: ${selectedPlan.totalFare.toFixed(1)}
              </span>
            )}
          </div>

          <div
            style={{
              height: 220,
              flexShrink: 0,
              borderRadius: 'var(--gq-radius)',
              overflow: 'hidden',
              border: '1px solid var(--gq-hairline)',
            }}
          >
            <TransitMap
              cityId={cityId}
              surface="plan"
              theme={effectiveTheme}
              lang={lang}
              polyline={timelinePaths.length ? [] : linePts}
              planPaths={timelinePaths}
              planMarkers={mapMarkers}
              fitKey={`plan:${cityId}:${selectedPlan.id}`}
            />
          </div>

          <GraphiteModule title={c.transitModes} meta={String(selectedPlan.legs.length)} data-module="plan-legs">
            {selectedPlan.legs.map((leg, idx) => {
              const isLast = idx === selectedPlan.legs.length - 1;
              const isLive = leg.liveEtaKind === 'live_gps' || leg.liveEtaKind === 'live_vessel';
              return (
                <div
                  key={idx}
                  style={{
                    padding: '12px 0',
                    borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className="gq-mono"
                        style={{
                          padding: '2px 8px',
                          borderRadius: 'var(--gq-radius)',
                          border: '1px solid var(--gq-outline)',
                          color: 'var(--gq-ink)',
                          fontSize: 12,
                          fontWeight: 500,
                        }}
                      >
                        {leg.operator ? OPERATOR_LABELS[leg.operator][lang] : ''} {leg.route}
                      </span>
                      <span className="gq-mono" style={{ fontSize: 12.5, color: 'var(--gq-secondary)' }}>
                        {leg.stopsCount} {c.stopsUnit} · {leg.minutes} {c.minUnit}
                      </span>
                    </div>
                    {leg.liveEtaMinutes != null && (
                      <StatusDotChip live={isLive} label={`${leg.liveEtaMinutes} ${c.minUnit}`} />
                    )}
                  </div>

                  <div style={{ fontSize: 14.5, color: 'var(--gq-ink)', paddingLeft: 24 }}>
                    {pickText(leg.fromName_en, leg.fromName_tc, lang)} &rarr; {pickText(leg.toName_en, leg.toName_tc, lang)}
                  </div>
                  {leg.fare != null && (
                    <div className="gq-mono" style={{ fontSize: 12, color: 'var(--gq-secondary)', paddingLeft: 24 }}>
                      {c.farePrefix}: ${leg.fare.toFixed(1)}
                    </div>
                  )}
                </div>
              );
            })}
          </GraphiteModule>
        </div>
      </div>
    );
  }

  const timeSummaryLabel =
    timeMode === 'now' ? c.timeNow : `${timeMode === 'depart' ? c.departAt : c.arriveBy} ${timeValue}`;
  const transitSummaryLabel =
    selectedModes.size === ALL_MODES.length
      ? `${c.transitModes} (${ALL_MODES.length})`
      : `${c.transitModes} (${selectedModes.size})`;

  return (
    <div
      ref={scrollContainerRef}
      className="no-scrollbar gq-canvas"
      data-plan-view="true"
      onScroll={() => {
        if (openOverlay) setOpenOverlay(null);
      }}
      style={{
        flex: 1,
        width: '100%',
        height: '100%',
        overflowY: 'auto',
        paddingBottom: 'var(--scroll-end-gap)',
      }}
    >
      {/* Top Canvas Nav Bar (identical structure & spacing across Transit, Stops, Plan, Saved) */}
      <header
        data-plan-header="true"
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

      {/* Hero Headline on Grid with Clear chip */}
      <div
        style={{
          padding: '14px 20px 10px 20px',
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 300, lineHeight: 1.12, letterSpacing: '-0.6px', color: 'var(--gq-ink)' }}>
          {c.heroPlanLead}{' '}
          <span className="gq-accent-serif" data-accent-serif="true" style={{ fontSize: 34 }}>
            {c.heroPlanAccent}
          </span>
        </h1>
        <button
          type="button"
          data-clear-plan="true"
          onClick={handleClearPlan}
          className="gq-chip gq-chip--outlined"
          style={{ height: 30, padding: '0 10px', fontSize: 12.5, whiteSpace: 'nowrap', flexShrink: 0 }}
        >
          {c.clearPlan}
        </button>
      </div>

      {/* Stacked Graphite Input Module */}
      <div
        ref={inputModuleRef}
        className="gq-module"
        style={{ position: 'relative', margin: '0 20px 12px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        {/* Origin */}
        <div style={{ position: 'relative' }}>
          <label htmlFor="plan-orig-input" style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--gq-secondary)', marginBottom: 4 }}>
            {c.planFrom}
          </label>
          <input
            id="plan-orig-input"
            data-plan-orig-input="true"
            type="text"
            enterKeyHint="next"
            value={origText}
            placeholder={origPlace ? pickText(origPlace.name_en, origPlace.name_tc, lang) : c.planFromPlaceholder}
            onFocus={() => setActiveField('orig')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSubmitPlan();
              }
            }}
            onChange={(e) => {
              setOrigText(e.target.value);
              setPlanError(null);
              setActiveField('orig');
            }}
            className="gq-field"
            style={{
              width: '100%',
              height: 44,
              padding: '0 12px',
              fontSize: 15,
              fontWeight: 400,
            }}
          />
          {activeField === 'orig' && origSuggestions.length > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '100%',
                marginTop: 4,
                zIndex: 90,
                background: 'var(--gq-module)',
                border: '1px solid var(--gq-outline)',
                borderRadius: 'var(--gq-radius)',
                maxHeight: 220,
                overflowY: 'auto',
              }}
            >
              {origSuggestions.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => {
                    setOrigPlace(cand);
                    setOrigText(pickText(cand.name_en, cand.name_tc, lang));
                    setActiveField(null);
                  }}
                  className="gq-interactive"
                  style={{
                    width: '100%',
                    border: 'none',
                    borderBottom: '1px solid var(--gq-hairline)',
                    background: 'transparent',
                    padding: '9px 12px',
                    textAlign: 'left',
                    color: 'var(--gq-ink)',
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 400 }}>{pickText(cand.name_en, cand.name_tc, lang)}</div>
                  {cand.sub_en && <div style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>{pickText(cand.sub_en, cand.sub_tc, lang)}</div>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* From actions row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-plan-swap="true"
            onClick={handleSwap}
            className="gq-chip"
            style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5 }}
          >
            <SwapIcon size={13} />
            <span>{c.swap}</span>
          </button>
          <button
            type="button"
            onClick={() => handleUseGps('orig')}
            className="gq-chip"
            style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5 }}
          >
            <GpsIcon size={13} />
            <span>{c.useGps}</span>
          </button>
          <button
            type="button"
            onClick={() => setMapPickMode(mapPickMode === 'orig' ? null : 'orig')}
            className={mapPickMode === 'orig' ? 'gq-chip gq-chip--selected' : 'gq-chip'}
            style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5 }}
          >
            <PinIcon size={13} />
            <span>{c.pickOnMap}</span>
          </button>
        </div>

        {/* Destination */}
        <div style={{ position: 'relative' }}>
          <label htmlFor="plan-dest-input" style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--gq-secondary)', marginBottom: 4 }}>
            {c.planTo}
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              id="plan-dest-input"
              data-plan-dest-input="true"
              type="text"
              enterKeyHint="search"
              value={destText}
              placeholder={c.planToPlaceholder}
              onFocus={() => setActiveField('dest')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmitPlan();
                }
              }}
              onChange={(e) => {
                setDestText(e.target.value);
                setPlanError(null);
                setActiveField('dest');
              }}
              className="gq-field"
              style={{
                flex: 1,
                height: 44,
                padding: '0 12px',
                fontSize: 15,
                fontWeight: 400,
              }}
            />
            <button
              type="button"
              aria-label={`${c.useGps} (${c.planTo})`}
              onClick={() => handleUseGps('dest')}
              className="gq-chip gq-chip--outlined"
              style={{ width: 42, height: 42, padding: 0, justifyContent: 'center' }}
            >
              <GpsIcon size={15} />
            </button>
            <button
              type="button"
              aria-label={`${c.pickOnMap} (${c.planTo})`}
              onClick={() => setMapPickMode(mapPickMode === 'dest' ? null : 'dest')}
              className={mapPickMode === 'dest' ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
              style={{ width: 42, height: 42, padding: 0, justifyContent: 'center' }}
            >
              <PinIcon size={15} />
            </button>
          </div>
        </div>

        {/* Time & Transit collapsed summary buttons + Sort selector (zero layout shift) */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            paddingTop: 4,
            borderTop: '1px solid var(--gq-hairline)',
            flexWrap: 'wrap',
          }}
        >
          <button
            ref={timeBtnRef}
            type="button"
            data-plan-time-btn="true"
            aria-expanded={openOverlay === 'time'}
            onClick={() => toggleOverlay('time')}
            className={openOverlay === 'time' ? 'gq-chip gq-chip--selected' : 'gq-chip'}
            style={{ height: 32, padding: '0 10px', fontSize: 12.5, gap: 5 }}
          >
            <ClockIcon size={13} />
            <span>{timeSummaryLabel}</span>
            <ChevronDownIcon size={13} />
          </button>

          <button
            ref={transitBtnRef}
            type="button"
            data-plan-transit-btn="true"
            aria-expanded={openOverlay === 'transit'}
            onClick={() => toggleOverlay('transit')}
            className={openOverlay === 'transit' ? 'gq-chip gq-chip--selected' : 'gq-chip'}
            style={{ height: 32, padding: '0 10px', fontSize: 12.5, gap: 5 }}
          >
            <span>{transitSummaryLabel}</span>
            <ChevronDownIcon size={13} />
          </button>

          <button
            type="button"
            aria-label="Sort results"
            onClick={() =>
              setSortBy((s) => (s === 'fastest' ? 'transfers' : s === 'transfers' ? 'walk' : 'fastest'))
            }
            className="gq-chip gq-chip--outlined"
            style={{
              marginLeft: 'auto',
              height: 32,
              padding: '0 10px',
              fontSize: 12,
              color: 'var(--gq-ink)',
            }}
          >
            {sortBy === 'fastest'
              ? c.sortFastest
              : sortBy === 'transfers'
              ? c.sortFewestTransfers
              : c.sortLeastWalk}
          </button>

          {/* Floating Overlay Panel */}
          {openOverlay && (
            <div
              ref={overlayRef}
              role="dialog"
              data-plan-floating-overlay={openOverlay}
              className="gq-blur-fade"
              style={{
                position: 'absolute',
                left: 0,
                ...(overlayDirection === 'up' ? { bottom: '100%', marginBottom: 6 } : { top: '100%', marginTop: 6 }),
                width: 'min(330px, calc(100vw - 40px))',
                background: 'var(--gq-module)',
                border: '1px solid var(--gq-outline)',
                borderRadius: 'var(--gq-radius)',
                padding: 14,
                zIndex: 95,
              }}
            >
              {openOverlay === 'time' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['now', 'depart', 'arrive'] as const).map((tm) => (
                      <button
                        key={tm}
                        type="button"
                        onClick={() => setTimeMode(tm)}
                        className={timeMode === tm ? 'gq-chip gq-chip--selected' : 'gq-chip'}
                        style={{ flex: 1, height: 32, padding: '0 8px', fontSize: 12, justifyContent: 'center' }}
                      >
                        {timeMode === tm && <CheckIcon size={10} />}
                        <span>{tm === 'now' ? c.timeNow : tm === 'depart' ? c.departAt : c.arriveBy}</span>
                      </button>
                    ))}
                  </div>
                  {timeMode !== 'now' && (
                    <input
                      type="time"
                      value={timeValue}
                      onChange={(e) => setTimeValue(e.target.value)}
                      className="gq-field"
                      style={{ padding: '6px 10px', fontSize: 13.5 }}
                    />
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {ALL_MODES.map((m) => {
                    const active = selectedModes.has(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          const next = new Set(selectedModes);
                          if (active && next.size > 1) next.delete(m);
                          else next.add(m);
                          setSelectedModes(next);
                        }}
                        className={active ? 'gq-chip gq-chip--selected' : 'gq-chip'}
                        style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                      >
                        {active && <CheckIcon size={10} />}
                        <span>{c.tabs[m]}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Explicit Plan Action Button (unobstructed; resolves typed text & computes immediately) */}
        <button
          type="button"
          data-plan-submit="true"
          disabled={isPlanning || (!destText.trim() && !destPlace)}
          onClick={() => {
            void handleSubmitPlan();
          }}
          className="gq-pill-primary"
          style={{
            width: '100%',
            minHeight: 40,
            height: 40,
            fontSize: 15,
          }}
        >
          {isPlanning ? c.planSearching : c.planSearchBtn}
        </button>

        {/* Destination autocomplete dropdown anchored below input card so controls stay unobstructed */}
        {activeField === 'dest' && destSuggestions.length > 0 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '100%',
              marginTop: 6,
              zIndex: 95,
              background: 'var(--gq-module)',
              border: '1px solid var(--gq-outline)',
              borderRadius: 'var(--gq-radius)',
              maxHeight: 220,
              overflowY: 'auto',
            }}
          >
            {destSuggestions.map((cand) => (
              <button
                key={cand.id}
                type="button"
                data-plan-suggestion={cand.name_en}
                onClick={() => {
                  setDestPlace(cand);
                  setDestText(pickText(cand.name_en, cand.name_tc, lang));
                  setActiveField(null);
                }}
                className="gq-interactive"
                style={{
                  width: '100%',
                  border: 'none',
                  borderBottom: '1px solid var(--gq-hairline)',
                  background: 'transparent',
                  padding: '9px 12px',
                  textAlign: 'left',
                  color: 'var(--gq-ink)',
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 400 }}>{pickText(cand.name_en, cand.name_tc, lang)}</div>
                {cand.sub_en && <div style={{ fontSize: 12, color: 'var(--gq-secondary)' }}>{pickText(cand.sub_en, cand.sub_tc, lang)}</div>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mini map inside whole-page scroll with touch-action: pan-y */}
      <div
        style={{
          height: 185,
          margin: '0 20px 12px 20px',
          borderRadius: 'var(--gq-radius)',
          overflow: 'hidden',
          border: '1px solid var(--gq-hairline)',
          position: 'relative',
        }}
      >
        <TransitMap
          cityId={cityId}
          surface="plan"
          theme={effectiveTheme}
          lang={lang}
          polyline={topPaths.length ? [] : topPlanPolyline}
          planPaths={topPaths}
          planMarkers={planMapMarkers}
          fitKey={plans[0] ? `preview:${cityId}:${plans[0].id}` : `city:${cityId}`}
          touchActionPanY={true}
          onPickMapPoint={(lat, lng) => {
            if (!mapPickMode) return;
            const cand: PlaceCandidate = {
              id: `pin-${Date.now()}`,
              name_en: `Pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
              name_tc: `地圖位置 (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
              lat,
              lng,
              source: 'map',
            };
            if (mapPickMode === 'orig') {
              setOrigPlace(cand);
              setOrigText(pickText(cand.name_en, cand.name_tc, lang));
            } else {
              setDestPlace(cand);
              setDestText(pickText(cand.name_en, cand.name_tc, lang));
            }
            setMapPickMode(null);
          }}
        />
      </div>

      {/* Quick Corridors ("Try asking" pattern) when origin/destination are not yet entered */}
      {plans.length === 0 && !destPlace && !origText.trim() && !destText.trim() && (
        <div style={{ padding: '0 20px 12px 20px' }}>
          <GraphiteModule title={c.quickCorridorsTitle} collapsible defaultOpen data-module="quick-corridors">
            {quickCorridors.map((qc, idx) => (
              <button
                key={qc.id}
                type="button"
                onClick={() => {
                  setOrigPlace(qc.orig);
                  setOrigText(pickText(qc.orig.name_en, qc.orig.name_tc, lang));
                  setDestPlace(qc.dest);
                  setDestText(pickText(qc.dest.name_en, qc.dest.name_tc, lang));
                  setActiveField(null);
                }}
                className="gq-interactive"
                style={{
                  width: '100%',
                  border: 'none',
                  borderBottom: idx === quickCorridors.length - 1 ? 'none' : '1px solid var(--gq-hairline)',
                  background: 'transparent',
                  padding: '11px 0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  textAlign: 'left',
                  color: 'var(--gq-ink)',
                }}
              >
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 400 }}>{pickText(qc.label_en, qc.label_tc, lang)}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--gq-secondary)', marginTop: 2 }}>
                    {pickText(qc.sub_en, qc.sub_tc, lang)}
                  </div>
                </div>
                <ArrowUpRightIcon size={14} />
              </button>
            ))}
          </GraphiteModule>
        </div>
      )}

      {/* Live-ETA-ranked multi-modal results */}
      <div
        ref={resultsRef}
        data-plan-results="true"
        style={{ padding: '0 20px', display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        {isPlanning && plans.length === 0 ? (
          <div style={{ padding: '8px 4px', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--gq-secondary)' }}>
            <AsteriskIcon size={14} />
            <span style={{ fontSize: 14 }}>{c.planSearching}</span>
          </div>
        ) : planError ? (
          <p style={{ padding: '8px 4px', margin: 0, fontSize: 14, color: 'var(--gq-ink)' }}>
            {planError}
          </p>
        ) : plans.length === 0 ? (
          <p style={{ padding: '8px 4px', margin: 0, fontSize: 14, color: 'var(--gq-secondary)' }}>
            {origPlace && destPlace ? c.planNoRouteFound : c.planNoResults}
          </p>
        ) : (
          plans.map((it) => {
            const hasLive = it.firstEtaKind === 'live_gps' || it.firstEtaKind === 'live_vessel';
            return (
              <button
                key={it.id}
                type="button"
                data-plan-itinerary={it.id}
                onClick={() => setSelectedPlan(it)}
                className="gq-module gq-interactive gq-blur-fade"
                style={{
                  width: '100%',
                  padding: '16px 18px',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  color: 'var(--gq-ink)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {it.legs.map((l, idx) => (
                      <React.Fragment key={idx}>
                        {idx > 0 && <span style={{ color: 'var(--gq-secondary)', fontSize: 12 }}>&rarr;</span>}
                        <span
                          className="gq-mono"
                          style={{
                            padding: '3px 8px',
                            borderRadius: 'var(--gq-radius)',
                            border: '1px solid var(--gq-outline)',
                            color: 'var(--gq-ink)',
                            fontSize: 12,
                            fontWeight: 400,
                          }}
                        >
                          {l.operator ? OPERATOR_LABELS[l.operator][lang] : ''} {l.route}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                  <span className="gq-mono" style={{ fontSize: 20, fontWeight: 300, flexShrink: 0, color: 'var(--gq-ink)' }}>
                    {it.totalMinutes} {c.minUnit}
                  </span>
                </div>

                {/* 2px Graphite Progress Rule */}
                <div
                  aria-hidden="true"
                  style={{
                    height: 2,
                    width: '100%',
                    borderRadius: 1,
                    background: 'var(--gq-hairline)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.min(100, Math.max(25, Math.round((45 / Math.max(12, it.totalMinutes)) * 100)))}%`,
                      background: hasLive ? 'var(--gq-teal)' : 'var(--gq-text)',
                    }}
                  />
                </div>

                <div
                  className="gq-mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                    color: 'var(--gq-secondary)',
                    gap: 8,
                  }}
                >
                  <span>
                    {c.planTransfers(it.transfers)} · {it.walkMeters}{c.walkUnit}
                    {it.totalFare != null ? ` · $${it.totalFare.toFixed(1)}` : ''}
                  </span>
                  {it.firstEtaMinutes != null && (
                    <StatusDotChip
                      live={hasLive}
                      label={lang === 'tc' ? `頭班 ${it.firstEtaMinutes} 分鐘` : `Next in ${it.firstEtaMinutes}m`}
                    />
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
