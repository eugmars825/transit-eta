import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppState,
  AppTab,
  BusFilter,
  CityId,
  EffectiveTheme,
  EtaDisplayMode,
  FavouriteItem,
  Lang,
  MinibusFilter,
  PhysicalStop,
  PlaceCandidate,
  ReminderItem,
  SearchModeTab,
  ThemePref,
  TransitRoute,
  TransitSubView,
} from './types/transit';
import { CITY_BY_ID, detectNearestCity, getCityName } from './lib/cities';
import { loadCityStore } from './lib/cityStore';
import { loadReferenceData, type ReferenceStore } from './lib/dataStore';
import { COPY } from './lib/i18n';
import {
  addCustomRedRouteAction,
  addReminderAction,
  cancelReminderAction,
  defaultAppState,
  deleteCustomRedRouteAction,
  isCapacitorNative,
  loadAppState,
  saveSetting,
  toggleFavouriteAction,
} from './lib/storage';
import { installTapPulseListener } from './lib/tapPulse';
import { ScreenBoundary } from './components/ScreenBoundary';
import { NavShell, type NavDestination } from './components/NavShell';
import { TransitSearch } from './components/TransitSearch';
import { RouteDetail } from './components/RouteDetail';
import { PlanView } from './components/PlanView';
import { TransitWidget } from './components/TransitWidget';
import { ToastPill } from './components/GraphitePrimitives';

function parseBusModeEncoding(raw: string): { bus: BusFilter; minibus: MinibusFilter } {
  const [b, m] = (raw || 'all').split(':');
  const bus: BusFilter =
    b === 'KMB' || b === 'LWB' || b === 'CTB' || b === 'NLB' || b === 'MTRB' || b === 'DB' || b === 'PI' || b === 'XB'
      ? b
      : 'all';
  const minibus: MinibusFilter = m === 'green' || m === 'red' ? m : 'all';
  return { bus, minibus };
}

function encodeBusMode(bus: BusFilter, minibus: MinibusFilter): BusFilter {
  return (minibus === 'all' ? bus : `${bus}:${minibus}`) as BusFilter;
}

export const App: React.FC = () => {
  const [hkStore, setHkStore] = useState<ReferenceStore | null>(null);
  const [activeStore, setActiveStore] = useState<ReferenceStore | null>(null);
  const [cityLoading, setCityLoading] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);
  const [cityReloadSeq, setCityReloadSeq] = useState(0);
  const [locatingCityGps, setLocatingCityGps] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [appState, setAppState] = useState<AppState>(() => defaultAppState());
  const [stateReady, setStateReady] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [screenResetSeq, setScreenResetSeq] = useState(0);
  const toastTimerRef = useRef<number | null>(null);
  const reminderTimersRef = useRef<Map<string, number>>(new Map());
  const startupGpsRanRef = useRef(false);

  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );

  // Local navigation & restoration state
  const [query, setQuery] = useState('');
  const [routesScrollPos, setRoutesScrollPos] = useState(0);
  const [pushedRoute, setPushedRoute] = useState<{ route: TransitRoute; seq: number; explicitSeq?: boolean } | null>(null);
  const [showWidget, setShowWidget] = useState(() =>
    typeof window !== 'undefined' && window.location.pathname.endsWith('/widget')
  );
  const [planDestOverride, setPlanDestOverride] = useState<PlaceCandidate | null>(null);

  const [stopsState, setStopsState] = useState<{
    searchText: string;
    radius: number;
    selectedStopId: string | null;
    center: { lat: number; lng: number } | null;
    zoom: number;
    listScroll: number;
  }>({
    searchText: '',
    radius: 400,
    selectedStopId: null,
    center: null,
    zoom: 16,
    listScroll: 0,
  });

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // Install global 380ms tap pulse overlay
  useEffect(() => installTapPulseListener(), []);

  // Watch system color scheme
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Load bundled HK reference data + initial persisted state concurrently
  useEffect(() => {
    Promise.all([loadReferenceData(), loadAppState()])
      .then(([ref, st]) => {
        setHkStore(ref);
        setActiveStore(ref);
        setAppState(st);
        setStateReady(true);
      })
      .catch((err) => setLoadError(err?.message || 'Failed to load reference data'));
  }, []);

  // Update check on app open (non-blocking, APK / standalone)
  useEffect(() => {
    if (!isCapacitorNative()) return;
    fetch('./version.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info && typeof window !== 'undefined') {
          (window as unknown as Record<string, unknown>).__TRANSIT_UPDATE_CHECK__ = info;
        }
      })
      .catch(() => {});
  }, []);

  // Support browser/Android Back button from RouteDetail
  useEffect(() => {
    const onPop = () => {
      setPushedRoute(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const lang: Lang = appState.settings.lang === 'tc' ? 'tc' : 'en';
  const etaDisplayMode: EtaDisplayMode = appState.settings.etaDisplayMode === 'clock' ? 'clock' : 'countdown';
  const themePref: ThemePref = appState.settings.theme || 'dark';
  const effectiveTheme: EffectiveTheme =
    themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref;
  const cityId: CityId = appState.settings.city && CITY_BY_ID[appState.settings.city] ? appState.settings.city : 'hk';
  const autoCityGps = Boolean(appState.settings.autoCityGps);
  const activeTab: AppTab = appState.settings.tab === 'plan' ? 'plan' : 'transit';
  const modeTab: SearchModeTab = appState.settings.searchMode || 'all';
  const subView: TransitSubView = appState.settings.transitView || 'routes';
  const { bus: busFilter, minibus: minibusFilter } = useMemo(
    () => parseBusModeEncoding(appState.settings.busMode),
    [appState.settings.busMode]
  );

  // Sync active city store whenever cityId changes
  useEffect(() => {
    if (!stateReady || !hkStore) return;
    if (cityId === 'hk') {
      setActiveStore(hkStore);
      setCityLoading(false);
      setCityError(null);
      return;
    }
    let cancelled = false;
    setCityLoading(true);
    setCityError(null);
    loadCityStore(cityId, cityReloadSeq > 0)
      .then((cStore) => {
        if (cancelled) return;
        setActiveStore(cStore);
        setCityLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setCityError(err?.message || 'Failed to load live city feed');
        setCityLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stateReady, hkStore, cityId, cityReloadSeq]);

  // Sync theme & lang attributes onto <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', effectiveTheme);
    document.documentElement.lang = lang === 'tc' ? 'zh-HK' : 'en';
  }, [effectiveTheme, lang]);

  // Schedule local Web Notification / toast timers for active reminders
  useEffect(() => {
    if (!stateReady) return;
    const timers = reminderTimersRef.current;
    const activeIds = new Set(appState.reminders.map((r) => r.id));
    for (const [id, tid] of timers.entries()) {
      if (!activeIds.has(id)) {
        window.clearTimeout(tid);
        timers.delete(id);
      }
    }
    for (const rem of appState.reminders) {
      if (timers.has(rem.id)) continue;
      const targetAt = rem.notifyAt && rem.notifyAt > Date.now() ? rem.notifyAt : null;
      if (!targetAt) continue;
      const delay = Math.min(2147483647, Math.max(500, targetAt - Date.now()));
      const tid = window.setTimeout(() => {
        timers.delete(rem.id);
        const stopName = lang === 'tc' ? rem.stopName_tc : rem.stopName_en;
        const routeLbl =
          lang === 'tc' ? rem.routeLabelTc || rem.routeLabel : rem.routeLabelEn || rem.routeLabel;
        const body = `${stopName} (${rem.minutesBefore} min)`;
        showToast(`${routeLbl} · ${body}`);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification(routeLbl, { body });
          } catch {
            // ignore
          }
        }
      }, delay);
      timers.set(rem.id, tid);
    }
  }, [stateReady, appState.reminders, lang, showToast]);

  useEffect(() => {
    return () => {
      for (const tid of reminderTimersRef.current.values()) window.clearTimeout(tid);
      reminderTimersRef.current.clear();
    };
  }, []);

  // Sync widget state to localStorage / Capacitor Widget bridge
  useEffect(() => {
    if (!stateReady) return;
    try {
      const payload = {
        lang,
        theme: effectiveTheme,
        pinnedStops: appState.favourites.filter((f) => f.kind === 'stop' && f.pinned),
      };
      window.localStorage.setItem('transit_eta_widget_snapshot', JSON.stringify(payload));
      const capPlugins = (window as unknown as { Capacitor?: { Plugins?: Record<string, { syncWidget?: (arg: { data: string }) => Promise<void> }> } }).Capacitor?.Plugins;
      capPlugins?.TransitWidget?.syncWidget?.({ data: JSON.stringify(payload) }).catch(() => {});
    } catch {
      // ignore
    }
  }, [stateReady, lang, effectiveTheme, appState.favourites]);

  const updateSetting = useCallback(
    <K extends keyof AppState['settings']>(key: K, val: AppState['settings'][K]) => {
      setAppState((prev) => ({
        ...prev,
        settings: { ...prev.settings, [key]: val },
      }));
      saveSetting(key, val);
    },
    []
  );

  const handleToggleLang = () => {
    updateSetting('lang', lang === 'en' ? 'tc' : 'en');
  };

  const handleToggleEtaDisplayMode = () => {
    updateSetting('etaDisplayMode', etaDisplayMode === 'clock' ? 'countdown' : 'clock');
  };

  const handleCycleTheme = () => {
    const next: ThemePref =
      themePref === 'dark' ? 'light' : themePref === 'light' ? 'system' : 'dark';
    updateSetting('theme', next);
  };

  const handleSelectCity = useCallback(
    (nextCity: CityId, customToast?: string) => {
      const cfg = CITY_BY_ID[nextCity] || CITY_BY_ID.hk;
      setPushedRoute(null);
      setQuery('');
      setRoutesScrollPos(0);
      setStopsState({
        searchText: '',
        radius: 400,
        selectedStopId: null,
        center: cfg.center,
        zoom: cfg.zoom,
        listScroll: 0,
      });
      if (modeTab !== 'all') {
        updateSetting('searchMode', 'all');
      }
      updateSetting('city', nextCity);
      showToast(customToast || COPY[lang].switchedToCity(getCityName(nextCity, lang)));
    },
    [lang, modeTab, showToast, updateSetting]
  );

  const handleDetectCityByGps = useCallback(
    (silent = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (!silent) showToast(COPY[lang].gpsDenied);
        return;
      }
      setLocatingCityGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocatingCityGps(false);
          const hit = detectNearestCity(pos.coords.latitude, pos.coords.longitude, 120);
          if (hit) {
            if (hit.city.id !== cityId) {
              handleSelectCity(
                hit.city.id,
                `${COPY[lang].switchedToCity(getCityName(hit.city.id, lang))} (${hit.distanceKm} km)`
              );
            } else if (!silent) {
              showToast(`${getCityName(hit.city.id, lang)} (${hit.distanceKm} km)`);
            }
          } else if (!silent) {
            showToast(COPY[lang].outsideSupportedCities);
          }
        },
        () => {
          setLocatingCityGps(false);
          if (!silent) showToast(COPY[lang].gpsDenied);
        },
        { enableHighAccuracy: false, timeout: 7000, maximumAge: 60000 }
      );
    },
    [cityId, handleSelectCity, lang, showToast]
  );

  // Auto GPS city check on startup when enabled
  useEffect(() => {
    if (!stateReady || startupGpsRanRef.current) return;
    startupGpsRanRef.current = true;
    if (autoCityGps) {
      handleDetectCityByGps(true);
    }
  }, [stateReady, autoCityGps, handleDetectCityByGps]);

  const handleOpenRoute = (route: TransitRoute, seq?: number) => {
    setPushedRoute({ route, seq: seq ?? 1, explicitSeq: seq != null });
    try {
      window.history.pushState({ routeId: route.id }, '');
    } catch {
      // ignore
    }
    const nextRecents = [
      route.id,
      ...appState.settings.recentRoutes.filter((id) => id !== route.id),
    ].slice(0, 25);
    updateSetting('recentRoutes', nextRecents);
  };

  const handleBackFromRoute = () => {
    setPushedRoute(null);
  };

  const handleToggleFavourite = async (item: FavouriteItem) => {
    const existed = appState.favourites.some((f) => f.id === item.id);
    const next = await toggleFavouriteAction(item).catch(() => {
      const idx = appState.favourites.findIndex((f) => f.id === item.id);
      if (idx >= 0) return appState.favourites.filter((f) => f.id !== item.id);
      return [...appState.favourites, item];
    });
    setAppState((prev) => ({ ...prev, favourites: next }));
    const c = COPY[lang];
    showToast(existed ? c.favouriteRemoved : c.favouriteAdded);
  };

  const handleAddReminder = async (rem: ReminderItem) => {
    const etaMs = rem.etaIso ? Date.parse(rem.etaIso) : NaN;
    const computedNotifyAt =
      Number.isFinite(etaMs) && etaMs - rem.minutesBefore * 60000 > Date.now()
        ? etaMs - rem.minutesBefore * 60000
        : Date.now() + 60000;
    const enriched: ReminderItem = {
      ...rem,
      notifyAt: computedNotifyAt,
      routeLabelEn: rem.routeLabelEn || rem.routeLabel,
      routeLabelTc: rem.routeLabelTc || rem.routeLabel,
    };

    const next = await addReminderAction(enriched).catch(() =>
      appState.reminders.filter((r) => r.id !== enriched.id).concat(enriched)
    );
    setAppState((prev) => ({ ...prev, reminders: next }));
    showToast(COPY[lang].reminderSet(rem.minutesBefore));

    if (!isCapacitorNative() && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }

    if (isCapacitorNative()) {
      try {
        const { LocalNotifications } = await import('@capacitor/local-notifications');
        await LocalNotifications.requestPermissions();
        await LocalNotifications.schedule({
          notifications: [
            {
              id: Math.abs(enriched.id.split('').reduce((a, b) => (a * 31 + b.charCodeAt(0)) | 0, 7)) % 100000,
              title: enriched.routeLabel,
              body: `${enriched.stopName_en} (${enriched.minutesBefore} min reminder)`,
              schedule: { at: new Date(computedNotifyAt) },
            },
          ],
        });
      } catch {
        // ignore if denied
      }
    }
  };

  const handleCancelReminder = async (id: string) => {
    const next = await cancelReminderAction(id).catch(() =>
      appState.reminders.filter((r) => r.id !== id)
    );
    setAppState((prev) => ({ ...prev, reminders: next }));
    showToast(COPY[lang].reminderCancelled);
  };

  const handleAddCustomRedRoute = async (item: Partial<TransitRoute>) => {
    const next = await addCustomRedRouteAction(item).catch(() => appState.customRedRoutes);
    setAppState((prev) => ({ ...prev, customRedRoutes: next }));
  };

  const handleDeleteCustomRedRoute = async (id: string) => {
    const next = await deleteCustomRedRouteAction(id).catch(() =>
      appState.customRedRoutes.filter((r) => r.id !== id)
    );
    setAppState((prev) => ({ ...prev, customRedRoutes: next }));
  };

  const activeNavDest: NavDestination =
    activeTab === 'plan'
      ? 'plan'
      : subView === 'stops'
      ? 'stops'
      : subView === 'favourites'
      ? 'saved'
      : 'routes';

  const handleSelectNavDest = (dest: NavDestination) => {
    setPushedRoute(null);
    if (dest === 'plan') {
      updateSetting('tab', 'plan');
      return;
    }
    updateSetting('tab', 'transit');
    if (dest === 'stops') updateSetting('transitView', 'stops');
    else if (dest === 'saved') updateSetting('transitView', 'favourites');
    else updateSetting('transitView', 'routes');
  };

  if (loadError) {
    return (
      <div className="gq-canvas" style={{ padding: 24, color: 'var(--gq-ink)' }}>
        <div className="gq-module">
          <span>Failed to initialize: {loadError}</span>
        </div>
      </div>
    );
  }

  const store = activeStore || hkStore;

  if (!store || !stateReady) {
    return (
      <div
        className="gq-canvas"
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--gq-secondary)',
          fontSize: 15,
          fontWeight: 400,
        }}
      >
        Transit ETA
      </div>
    );
  }

  if (showWidget) {
    return (
      <TransitWidget
        store={store}
        lang={lang}
        etaDisplayMode={etaDisplayMode}
        onToggleEtaDisplayMode={handleToggleEtaDisplayMode}
        favourites={appState.favourites}
        onClose={() => setShowWidget(false)}
      />
    );
  }

  return (
    <NavShell
      activeDest={activeNavDest}
      onSelectDest={handleSelectNavDest}
      lang={lang}
      hideNav={Boolean(pushedRoute)}
    >
      <ToastPill message={toastMsg} onDismiss={() => setToastMsg(null)} />
      <ScreenBoundary
        key={`${activeNavDest}|${pushedRoute ? pushedRoute.route.id : ''}|${screenResetSeq}`}
        lang={lang}
        onRecover={() => {
          if (pushedRoute) handleBackFromRoute();
          else setScreenResetSeq((n) => n + 1);
        }}
      >
      {pushedRoute ? (
        <RouteDetail
          store={store}
          cityId={pushedRoute.route.city || cityId}
          route={pushedRoute.route}
          initialSeq={pushedRoute.seq}
          autoLocateOnEnter={!pushedRoute.explicitSeq}
          onShowToast={showToast}
          lang={lang}
          onToggleLang={handleToggleLang}
          etaDisplayMode={etaDisplayMode}
          onToggleEtaDisplayMode={handleToggleEtaDisplayMode}
          themePref={themePref}
          effectiveTheme={effectiveTheme}
          onCycleTheme={handleCycleTheme}
          favourites={appState.favourites}
          reminders={appState.reminders}
          onToggleFavourite={handleToggleFavourite}
          onAddReminder={handleAddReminder}
          onCancelReminder={handleCancelReminder}
          onSwitchRoute={(nextRoute, nextSeq = 1) => setPushedRoute({ route: nextRoute, seq: nextSeq, explicitSeq: true })}
          onBack={handleBackFromRoute}
        />
      ) : activeTab === 'plan' ? (
        <PlanView
          store={store}
          cityId={cityId}
          autoCityGps={autoCityGps}
          locatingGps={locatingCityGps}
          onSelectCity={(c) => handleSelectCity(c)}
          onToggleAutoGps={(enabled) => updateSetting('autoCityGps', enabled)}
          onDetectCityByGps={() => handleDetectCityByGps(false)}
          lang={lang}
          onToggleLang={handleToggleLang}
          themePref={themePref}
          effectiveTheme={effectiveTheme}
          onCycleTheme={handleCycleTheme}
          initialDest={planDestOverride}
          onConsumeInitialDest={() => setPlanDestOverride(null)}
        />
      ) : (
        <TransitSearch
          store={store}
          cityId={cityId}
          cityLoading={cityLoading}
          cityError={cityError}
          autoCityGps={autoCityGps}
          locatingGps={locatingCityGps}
          onSelectCity={(c) => handleSelectCity(c)}
          onToggleAutoGps={(enabled) => updateSetting('autoCityGps', enabled)}
          onDetectCityByGps={() => handleDetectCityByGps(false)}
          onRetryCityLoad={() => setCityReloadSeq((n) => n + 1)}
          lang={lang}
          onToggleLang={handleToggleLang}
          etaDisplayMode={etaDisplayMode}
          onToggleEtaDisplayMode={handleToggleEtaDisplayMode}
          themePref={themePref}
          effectiveTheme={effectiveTheme}
          onCycleTheme={handleCycleTheme}
          query={query}
          onQueryChange={setQuery}
          modeTab={modeTab}
          onModeTabChange={(t) => updateSetting('searchMode', t)}
          busFilter={busFilter}
          onBusFilterChange={(bf) => updateSetting('busMode', encodeBusMode(bf, minibusFilter))}
          minibusFilter={minibusFilter}
          onMinibusFilterChange={(mf) => updateSetting('busMode', encodeBusMode(busFilter, mf))}
          subView={subView}
          onSubViewChange={(sv) => updateSetting('transitView', sv)}
          recentRouteIds={appState.settings.recentRoutes}
          favourites={appState.favourites}
          reminders={appState.reminders}
          customRedRoutes={appState.customRedRoutes}
          onToggleFavourite={handleToggleFavourite}
          onCancelReminder={handleCancelReminder}
          onAddCustomRedRoute={handleAddCustomRedRoute}
          onDeleteCustomRedRoute={handleDeleteCustomRedRoute}
          onOpenRoute={handleOpenRoute}
          onOpenWidget={() => setShowWidget(true)}
          onSendStopToPlan={(stop: PhysicalStop) => {
            setPlanDestOverride({
              id: stop.id,
              name_en: stop.name_en,
              name_tc: stop.name_tc,
              lat: stop.lat,
              lng: stop.lng,
              source: 'stop',
            });
            updateSetting('tab', 'plan');
          }}
          scrollPos={routesScrollPos}
          onScrollPosChange={setRoutesScrollPos}
          stopsState={stopsState}
          onStopsStateChange={setStopsState}
        />
      )}
      </ScreenBoundary>
    </NavShell>
  );
};

export default App;
