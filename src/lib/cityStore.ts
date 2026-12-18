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
      fetch('https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line,dlr,overground,tram,river-bus').then((r) => r.json()),
      fetch('https://api.tfl.gov.uk/Line/Mode/bus').then((r) => r.json()),
    ]);
    const mapMode = (m: string) =>
      m === 'bus' ? 'bus' : m === 'dlr' ? 'lrt' : m === 'tram' ? 'tram' : m === 'river-bus' ? 'ferry' : 'mtr';
    const routes: TransitRoute[] = [...railLines, ...busLines].map((line: Record<string, unknown>) => {
      const sec = Array.isArray(line.routeSections) && line.routeSections[0] ? (line.routeSections[0] as Record<string, string>) : null;
      const modeName = String(line.modeName || 'bus');
      return {
        id: `TFL|${line.id}|outbound`,
        operator: 'TFL',
        city: 'lon',
        cityMode: mapMode(modeName),
        externalLineId: String(line.id),
        directionName: 'outbound',
        route: String(line.name || line.id),
        orig_en: sec?.originationName || modeName,
        orig_tc: sec?.originationName || modeName,
        dest_en: sec?.destinationName || String(line.name || line.id),
        dest_tc: sec?.destinationName || String(line.name || line.id),
        stops: [],
        stopsLoaded: false,
      };
    });
    return { routes, stops: {}, physicalStops: [] };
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
