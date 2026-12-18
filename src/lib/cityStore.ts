import type {
  CityId,
  OperatorCode,
  PhysicalStop,
  PlanItinerary,
  StopPoint,
  TransitRoute,
} from '../types/transit';
import { loadReferenceData, type ReferenceStore } from './dataStore';
import { isStandaloneEdition } from './storage';

const cityStoreCache = new Map<CityId, Promise<ReferenceStore>>();
const routeStopsCache = new Map<string, Promise<{ stops: StopPoint[]; polyline?: [number, number][] }>>();

function createEmptyOperatorMap(): Record<OperatorCode, TransitRoute[]> {
  return {
    KMB: [],
    LWB: [],
    CTB: [],
    NLB: [],
    MTRB: [],
    DB: [],
    PI: [],
    XB: [],
    GMB: [],
    RMB: [],
    MTR: [],
    LRT: [],
    TRAM: [],
    FERRY: [],
    TFL: [],
    SGBUS: [],
    SGMRT: [],
    TPEBUS: [],
    TPEMRT: [],
    SELSUB: [],
    SELBUS: [],
    SYD: [],
    MEL: [],
  };
}

function buildReferenceStoreFromCityPayload(payload: {
  routes?: TransitRoute[];
  stops?: Record<string, StopPoint>;
  physicalStops?: PhysicalStop[];
}): ReferenceStore {
  const routes = payload.routes || [];
  const routesById = new Map<string, TransitRoute>();
  const routesByOperator = createEmptyOperatorMap();
  for (const r of routes) {
    routesById.set(r.id, r);
    routesByOperator[r.operator]?.push(r);
  }

  const stopsByOp: Record<string, Record<string, StopPoint>> = {};
  const allStopsById = new Map<string, StopPoint>();
  for (const [sid, st] of Object.entries(payload.stops || {})) {
    allStopsById.set(sid, st);
    const opGuess = sid.includes(':') ? sid.split(':')[0] : routes[0]?.operator || 'COMMON';
    if (!stopsByOp[opGuess]) stopsByOp[opGuess] = {};
    stopsByOp[opGuess][sid] = st;
  }

  const physicalStops = payload.physicalStops || [];
  const physicalStopsById = new Map<string, PhysicalStop>();
  for (const ps of physicalStops) {
    physicalStopsById.set(ps.id, ps);
  }

  return {
    routes,
    routesById,
    routesByOperator,
    stopsByOp,
    allStopsById,
    mtrLines: [],
    mtrStations: {},
    jointRoutes: {},
    physicalStops,
    physicalStopsById,
    shapesManifest: {},
    tramDirectionalEntryCount: 0,
    rmbOfficialCount: 0,
  };
}

async function callCityAction<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const resp = await fetch(`/api/action/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!resp.ok) throw new Error(`Action ${action} failed: HTTP ${resp.status}`);
  const d = (await resp.json()) as T & { ok?: boolean; error?: string };
  if (d && (d as { ok?: boolean }).ok === false) {
    throw new Error((d as { error?: string }).error || `${action} error`);
  }
  return d;
}

async function fetchStandaloneCityRoutes(cityId: CityId): Promise<{
  routes: TransitRoute[];
  stops: Record<string, StopPoint>;
  physicalStops: PhysicalStop[];
}> {
  if (cityId === 'lon') {
    const [railLines, busLines] = await Promise.all([
      fetch('https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line,dlr,overground,tram,river-bus,cable-car').then((r) => r.json()),
      fetch('https://api.tfl.gov.uk/Line/Mode/bus').then((r) => r.json()),
    ]);
    const mapMode = (m: string) =>
      m === 'bus' ? 'bus' : m === 'dlr' ? 'lrt' : m === 'tram' ? 'tram' : m === 'river-bus' ? 'ferry' : 'mtr';
    const routes: TransitRoute[] = [];
    for (const line of [...railLines, ...busLines] as Record<string, unknown>[]) {
      const secs = Array.isArray(line.routeSections) ? (line.routeSections as Record<string, string>[]) : [];
      const modeName = String(line.modeName || 'bus');
      for (const dir of ['outbound', 'inbound'] as const) {
        const sec =
          secs.find((s) => String(s.direction || '').toLowerCase() === dir) ||
          (dir === 'outbound' ? secs[0] : secs[1]) ||
          secs[0];
        const orig = sec?.originationName || (dir === 'inbound' ? String(line.name || line.id) : modeName);
        const dest = sec?.destinationName || (dir === 'inbound' ? modeName : String(line.name || line.id));
        routes.push({
          id: `TFL|${line.id}|${dir}`,
          operator: 'TFL',
          city: 'lon',
          cityMode: mapMode(modeName),
          externalLineId: String(line.id),
          directionName: dir,
          route: String(line.name || line.id),
          orig_en: orig,
          orig_tc: orig,
          dest_en: dest,
          dest_tc: dest,
          stops: [],
          stopsLoaded: false,
        });
      }
    }
    return { routes, stops: {}, physicalStops: [] };
  }
  if (cityId === 'syd' || cityId === 'mel') {
    const region = cityId === 'mel' ? 'au3' : 'au2';
    const op: OperatorCode = cityId === 'mel' ? 'MEL' : 'SYD';
    const agencyIds =
      cityId === 'mel'
        ? ['au3:ab:1', 'au3:ac:1', 'au3:ad:1', 'au3:aa:1', 'au3:af:1']
        : ['au2:mt:SMNW', 'au2:st:SydneyTrains', 'au2:lr:SLR', 'au2:fr:SF', 'au2:bs:2508', 'au2:bs:2509'];
    const mapAuMode = (m: string): TransitRoute['cityMode'] => {
      const low = m.toLowerCase();
      if (low.includes('ferry')) return 'ferry';
      if (low.includes('tram') || low.includes('light')) return 'tram';
      if (low.includes('rail') || low.includes('train') || low.includes('metro')) return 'mtr';
      return 'bus';
    };
    const rawRoutes: Record<string, unknown>[] = [];
    await Promise.all(
      agencyIds.map(async (aid) => {
        try {
          const res = await fetch(`https://anytrip.com.au/api/v3/region/${region}/agency/${encodeURIComponent(aid)}`).then((r) => r.json());
          for (const rt of res?.response?.routes || []) rawRoutes.push(rt);
        } catch {
          // CORS-restricted on static web browser; works natively via CapacitorHttp
        }
      })
    );
    const seen = new Set<string>();
    const routes: TransitRoute[] = [];
    for (const rt of rawRoutes) {
      const modeStr = String(rt.mode || '');
      if (modeStr.includes('school')) continue;
      const rName = String(rt.name || rt.id || '').trim();
      if (!rName) continue;
      const longN = String(rt.longName || rName).trim();
      const parts = longN.split(/\s+to\s+|\s+-\s+|\s+and\s+/i);
      const origN = parts.length >= 2 ? parts[0].trim() : rName;
      const destN = parts.length >= 2 ? parts[parts.length - 1].trim() : longN;
      const mode = mapAuMode(modeStr);
      const k = `${mode}|${rName}|${longN}`;
      if (seen.has(k)) continue;
      seen.add(k);
      routes.push({
        id: `${op}|${rt.id}|0`,
        operator: op,
        city: cityId,
        cityMode: mode,
        externalLineId: String(rt.id),
        route: rName,
        orig_en: origN,
        orig_tc: origN,
        dest_en: destN,
        dest_tc: destN,
        stops: [],
        stopsLoaded: false,
      });
    }
    return { routes, stops: {}, physicalStops: [] };
  }
  if (cityId === 'tpe') {
    try {
      const items = await fetch(
        'https://data.ntpc.gov.tw/api/datasets/0ee4e6bf-cee6-4ec8-8fe1-71f544015127/json?page=0&size=2000'
      ).then((r) => r.json());
      const routes: TransitRoute[] = [];
      for (const it of Array.isArray(items) ? items : []) {
        const rid = String(it.Id || it.routeid || '');
        const rName = String(it.nameZh || it.nameEn || rid).trim();
        if (!rid || !rName) continue;
        const dep = String(it.departureEn || it.departureZh || 'Origin');
        const dest = String(it.destinationEn || it.destinationZh || 'Terminus');
        routes.push({
          id: `TPEBUS|NTPC:${rid}|0`,
          operator: 'TPEBUS',
          city: 'tpe',
          cityMode: 'bus',
          externalLineId: `NTPC:${rid}`,
          goBack: '0',
          route: rName,
          orig_en: dep,
          orig_tc: String(it.departureZh || dep),
          dest_en: dest,
          dest_tc: String(it.destinationZh || dest),
          stops: [],
          stopsLoaded: false,
        });
      }
      return { routes, stops: {}, physicalStops: [] };
    } catch {
      return { routes: [], stops: {}, physicalStops: [] };
    }
  }
  if (cityId === 'sg') {
    const [stopsRaw, servicesRaw] = await Promise.all([
      fetch('https://data.busrouter.sg/v1/stops.min.json').then((r) => r.json()),
      fetch('https://data.busrouter.sg/v1/services.min.json').then((r) => r.json()),
    ]);
    const stops: Record<string, StopPoint> = {};
    for (const [sid, tuple] of Object.entries(stopsRaw as Record<string, [number, number, string, string]>)) {
      stops[sid] = {
        id: sid,
        code: sid,
        name_en: tuple[3] ? `${tuple[2]} (${tuple[3]})` : String(tuple[2]),
        name_tc: tuple[3] ? `${tuple[2]} (${tuple[3]})` : String(tuple[2]),
        lat: Number(tuple[1]),
        lng: Number(tuple[0]),
      };
    }
    const routes: TransitRoute[] = [];
    for (const [svcNo, svc] of Object.entries(servicesRaw as Record<string, { name: string; routes: string[][] }>)) {
      (svc.routes || []).forEach((stopArr, idx) => {
        if (!Array.isArray(stopArr) || stopArr.length < 2) return;
        const bound = idx === 0 ? 'O' : 'I';
        routes.push({
          id: `SGBUS|${svcNo}|${bound}`,
          operator: 'SGBUS',
          city: 'sg',
          cityMode: 'bus',
          route: svcNo,
          bound,
          orig_en: stops[stopArr[0]]?.name_en || svc.name,
          orig_tc: stops[stopArr[0]]?.name_tc || svc.name,
          dest_en: stops[stopArr[stopArr.length - 1]]?.name_en || svc.name,
          dest_tc: stops[stopArr[stopArr.length - 1]]?.name_tc || svc.name,
          stops: stopArr,
          stopsLoaded: true,
        });
      });
    }
    return { routes, stops, physicalStops: [] };
  }
  return { routes: [], stops: {}, physicalStops: [] };
}

export function loadCityStore(cityId: CityId, forceRefresh = false): Promise<ReferenceStore> {
  if (cityId === 'hk') return loadReferenceData();
  if (!forceRefresh && cityStoreCache.has(cityId)) {
    return cityStoreCache.get(cityId)!;
  }
  const p = (async () => {
    if (isStandaloneEdition()) {
      const standaloneData = await fetchStandaloneCityRoutes(cityId);
      return buildReferenceStoreFromCityPayload(standaloneData);
    }
    const data = await callCityAction<{
      routes: TransitRoute[];
      stops: Record<string, StopPoint>;
      physicalStops: PhysicalStop[];
    }>('cityRoutes', { city: cityId });
    return buildReferenceStoreFromCityPayload(data);
  })().catch((err) => {
    cityStoreCache.delete(cityId);
    throw err;
  });
  cityStoreCache.set(cityId, p);
  return p;
}

export async function hydrateCityRouteStops(
  cityId: CityId,
  store: ReferenceStore,
  route: TransitRoute,
  dirOverride?: 'outbound' | 'inbound'
): Promise<{ stops: StopPoint[]; polyline?: [number, number][] }> {
  if (route.stopsLoaded && route.stops.length > 0 && !dirOverride) {
    const existing = route.stops
      .map((sid) => store.stopsByOp[route.operator]?.[sid] || store.allStopsById.get(sid))
      .filter((s): s is StopPoint => Boolean(s));
    if (existing.length > 0) return { stops: existing };
  }

  const dir = dirOverride || route.directionName || 'outbound';
  const cacheKey = `${cityId}:${route.id}:${dir}`;
  if (!routeStopsCache.has(cacheKey)) {
    const p = (async () => {
      if (isStandaloneEdition() && cityId === 'lon' && route.externalLineId) {
        const res = await fetch(
          `https://api.tfl.gov.uk/Line/${encodeURIComponent(route.externalLineId)}/Route/Sequence/${dir}`
        ).then((r) => r.json());
        const byId = new Map<string, StopPoint>();
        for (const sp of res.stations || []) {
          const sid = sp.stationId || sp.id;
          if (sid) {
            byId.set(sid, { id: sid, name_en: sp.name, name_tc: sp.name, lat: Number(sp.lat), lng: Number(sp.lon) });
          }
        }
        const ids: string[] = res.orderedLineRoutes?.[0]?.naptanIds || Array.from(byId.keys());
        const stops = ids.map((id) => byId.get(id)).filter((x): x is StopPoint => Boolean(x));
        return { stops };
      }
      if (isStandaloneEdition() && (cityId === 'syd' || cityId === 'mel') && (route.externalTripId || route.externalLineId)) {
        const region = cityId === 'mel' ? 'au3' : 'au2';
        let tripId = route.externalTripId || '';
        if (!tripId && route.externalLineId) {
          const rd = await fetch(`https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(route.externalLineId)}`)
            .then((r) => r.json())
            .catch(() => null);
          tripId = rd?.response?.tripInstances?.[0]?.tripInstance?.trip?.id || rd?.response?.tripInstances?.[0]?.trip?.id || '';
          if (!tripId && Array.isArray(rd?.response?.validDates)) {
            const sel = String(rd.response.selectedDate || '');
            for (const d of rd.response.validDates.filter((x: string) => String(x) !== sel).slice(0, 2)) {
              const rdAlt = await fetch(
                `https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(route.externalLineId)}?date=${encodeURIComponent(d)}`
              )
                .then((r) => r.json())
                .catch(() => null);
              tripId = rdAlt?.response?.tripInstances?.[0]?.tripInstance?.trip?.id || rdAlt?.response?.tripInstances?.[0]?.trip?.id || '';
              if (tripId) break;
            }
          }
        }
        if (!tripId) return { stops: [] };
        const td = await fetch(`https://anytrip.com.au/api/v3/region/${region}/trip/${encodeURIComponent(tripId)}`).then((r) => r.json());
        const stops: StopPoint[] = [];
        for (const item of td?.response?.pattern || []) {
          const sp = item?.stop;
          const lat = Number(sp?.coordinates?.lat);
          const lng = Number(sp?.coordinates?.lon);
          if (!sp || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const nm = String(sp.name?.station_name || sp.fullName || sp.id);
          stops.push({ id: String(sp.id), code: sp.code || sp.id, name_en: nm, name_tc: nm, lat, lng });
        }
        return { stops };
      }
      return callCityAction<{ stops: StopPoint[]; polyline?: [number, number][] }>('cityRouteStops', {
        city: cityId,
        routeId: route.id,
        externalLineId: route.externalLineId,
        externalTripId: route.externalTripId,
        dir,
        goBack: route.goBack || '0',
      });
    })().catch((err) => {
      routeStopsCache.delete(cacheKey);
      throw err;
    });
    routeStopsCache.set(cacheKey, p);
  }

  const res = await routeStopsCache.get(cacheKey)!;
  if (!store.stopsByOp[route.operator]) store.stopsByOp[route.operator] = {};
  for (const st of res.stops || []) {
    store.stopsByOp[route.operator][st.id] = st;
    store.allStopsById.set(st.id, st);
  }
  return res;
}

export async function searchCityRoutesLive(cityId: CityId, query: string): Promise<TransitRoute[]> {
  if ((cityId !== 'syd' && cityId !== 'mel') || !query.trim() || isStandaloneEdition()) return [];
  const res = await callCityAction<{ routes?: TransitRoute[] }>('cityRoutes', {
    city: cityId,
    q: query.trim(),
  }).catch(() => ({ routes: [] }));
  return res.routes || [];
}

export async function fetchCityNearbyStops(
  cityId: CityId,
  lat: number,
  lng: number,
  radius: number
): Promise<PhysicalStop[]> {
  if (cityId === 'hk' || isStandaloneEdition()) return [];
  const res = await callCityAction<{ stops?: PhysicalStop[] }>('cityNearbyStops', {
    city: cityId,
    lat,
    lng,
    radius,
  }).catch(() => ({ stops: [] }));
  return res.stops || [];
}

export async function fetchCityPlan(
  cityId: CityId,
  origLat: number,
  origLng: number,
  destLat: number,
  destLng: number
): Promise<PlanItinerary[] | null> {
  if (cityId !== 'lon' || isStandaloneEdition()) return null;
  const res = await callCityAction<{ results?: PlanItinerary[] | null }>('cityPlan', {
    city: cityId,
    origLat,
    origLng,
    destLat,
    destLng,
  }).catch(() => ({ results: null }));
  return res.results || null;
}
