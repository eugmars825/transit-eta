import type {
  CityId,
  OperatorCode,
  PhysicalStop,
  PlanItinerary,
  PlanLeg,
  StopPoint,
  TransitRoute,
} from '../types/transit';
import { havMeters, loadReferenceData, type ReferenceStore } from './dataStore';
import { decodeGooglePolyline, isPolylineAlignedWithStops } from './polyline';
import { fetchExternalJson, isCapacitorNative, isStandaloneEdition } from './storage';

interface CitySnapshotPayload {
  city?: string;
  routes?: TransitRoute[];
  stops?: Record<string, StopPoint>;
  stopsCompact?: Record<string, [string, string, number, number]>;
  physicalStops?: PhysicalStop[];
}

const cityStoreCache = new Map<CityId, Promise<ReferenceStore>>();
const citySnapshotCache = new Map<CityId, Promise<CitySnapshotPayload>>();
const cityShapesCache = new Map<CityId, Promise<Record<string, string>>>();
let sgShapesCache: Promise<Record<string, string[]>> | null = null;
const cityPhysicalStopsCache = new Map<CityId, PhysicalStop[]>();
const routeStopsCache = new Map<
  string,
  Promise<{ stops: StopPoint[]; polyline?: [number, number][]; provenance?: 'official' | 'road-routed' }>
>();

function citySnapshotUrl(cityId: CityId): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}/data/cities/${cityId}.json`;
}

function cityShapesUrl(cityId: CityId): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}/data/cities/${cityId}-shapes.json`;
}

function expandSnapshotStops(raw: CitySnapshotPayload): Record<string, StopPoint> {
  if (raw.stops && Object.keys(raw.stops).length > 0) return raw.stops;
  const out: Record<string, StopPoint> = {};
  for (const [sid, tuple] of Object.entries(raw.stopsCompact || {})) {
    if (!Array.isArray(tuple) || tuple.length < 4) continue;
    const [nameEn, nameTc, lat, lng] = tuple;
    out[sid] = {
      id: sid,
      name_en: nameEn,
      name_tc: nameTc || nameEn,
      lat: Number(lat),
      lng: Number(lng),
    };
  }
  return out;
}

async function loadCitySnapshot(cityId: CityId): Promise<CitySnapshotPayload> {
  if (!citySnapshotCache.has(cityId)) {
    const p = fetch(citySnapshotUrl(cityId))
      .then(async (r) => {
        if (!r.ok) return { routes: [], stops: {}, physicalStops: [] };
        const raw = (await r.json()) as CitySnapshotPayload;
        return {
          ...raw,
          stops: expandSnapshotStops(raw),
        };
      })
      .catch(() => ({ routes: [], stops: {}, physicalStops: [] }));
    citySnapshotCache.set(cityId, p);
  }
  return citySnapshotCache.get(cityId)!;
}

async function loadCityShapes(cityId: CityId): Promise<Record<string, string>> {
  if (cityId !== 'lon' && cityId !== 'syd' && cityId !== 'mel') return {};
  if (!cityShapesCache.has(cityId)) {
    const p = fetch(cityShapesUrl(cityId))
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
      .catch(() => ({}));
    cityShapesCache.set(cityId, p);
  }
  return cityShapesCache.get(cityId)!;
}

async function loadSingaporeBusShapes(): Promise<Record<string, string[]>> {
  if (!sgShapesCache) {
    sgShapesCache = fetchExternalJson<Record<string, string[]>>('https://data.busrouter.sg/v1/routes.min.json', {
      useProxy: false,
      timeoutMs: 12000,
    }).catch(() => ({}));
  }
  return sgShapesCache;
}

export async function loadCityRoutePolyline(
  cityId: CityId,
  route: TransitRoute,
  stops: { lat: number; lng: number }[]
): Promise<{ polyline: [number, number][]; provenance: 'official' } | null> {
  if (cityId === 'sg' && route.operator === 'SGBUS') {
    const sgMap = await loadSingaporeBusShapes();
    const arr = sgMap[route.route];
    const enc = Array.isArray(arr) ? arr[route.bound === 'I' && arr.length > 1 ? 1 : 0] : '';
    if (enc) {
      const pts = decodeGooglePolyline(enc);
      if (pts.length >= 2 && isPolylineAlignedWithStops(pts, stops, 650)) {
        return { polyline: pts, provenance: 'official' };
      }
    }
    return null;
  }

  if (cityId === 'lon' || cityId === 'syd' || cityId === 'mel') {
    const shapes = await loadCityShapes(cityId);
    const maxErr = route.cityMode === 'mtr' || route.cityMode === 'ferry' ? 950 : 650;
    const directEnc = shapes[route.id];
    if (directEnc) {
      const pts = decodeGooglePolyline(directEnc);
      if (pts.length >= 2 && isPolylineAlignedWithStops(pts, stops, maxErr)) {
        return { polyline: pts, provenance: 'official' };
      }
    }
    const prefix = `${route.operator}|`;
    for (const [k, enc] of Object.entries(shapes)) {
      if (!k.startsWith(prefix)) continue;
      if (!k.includes(route.externalLineId || route.route)) continue;
      const pts = decodeGooglePolyline(enc);
      if (pts.length >= 2 && isPolylineAlignedWithStops(pts, stops, maxErr)) {
        return { polyline: pts, provenance: 'official' };
      }
    }
  }
  return null;
}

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

function buildReferenceStoreFromCityPayload(payload: CitySnapshotPayload): ReferenceStore {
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

function findSnapshotStops(snap: CitySnapshotPayload, route: TransitRoute): StopPoint[] {
  const routes = snap.routes || [];
  const exact = routes.find((r) => r.id === route.id);
  const pickValid = (r: TransitRoute | undefined): StopPoint[] =>
    (r?.stops || [])
      .map((sid) => snap.stops?.[sid])
      .filter((s): s is StopPoint => Boolean(s));

  const exactStops = pickValid(exact);
  if (exactStops.length >= 2) return exactStops;

  const sameRoute = routes.find(
    (r) =>
      r.operator === route.operator &&
      r.route === route.route &&
      (r.orig_en === route.orig_en || r.dest_en === route.dest_en) &&
      (r.stops?.length || 0) >= 2
  );
  const sameStops = pickValid(sameRoute);
  if (sameStops.length >= 2) return sameStops;

  const anySameNo = routes.find(
    (r) => r.operator === route.operator && r.route === route.route && (r.stops?.length || 0) >= 2
  );
  return pickValid(anySameNo);
}

async function callCityAction<T>(action: string, params: Record<string, unknown>): Promise<T> {
  // The static PWA has no backend: never call /api (or any dev server); callers fall back to bundled data.
  if (isStandaloneEdition()) throw new Error(`${action}: no backend in standalone edition`);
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

function mergeCityPayloads(
  primary: CitySnapshotPayload,
  fallback: CitySnapshotPayload
): {
  routes: TransitRoute[];
  stops: Record<string, StopPoint>;
  physicalStops: PhysicalStop[];
} {
  const stops: Record<string, StopPoint> = {
    ...(fallback.stops || {}),
    ...(primary.stops || {}),
  };
  const fallbackById = new Map<string, TransitRoute>();
  for (const r of fallback.routes || []) fallbackById.set(r.id, r);

  const routes: TransitRoute[] = [];
  const seenIds = new Set<string>();
  const presentModes = new Set<string>();

  for (const r of primary.routes || []) {
    const fb = fallbackById.get(r.id);
    const merged =
      (!r.stopsLoaded || (r.stops?.length || 0) === 0) && fb && fb.stopsLoaded && fb.stops.length > 0
        ? { ...r, stops: fb.stops, stopsLoaded: true }
        : r;
    routes.push(merged);
    seenIds.add(merged.id);
    if (merged.cityMode) presentModes.add(merged.cityMode);
  }

  for (const fb of fallback.routes || []) {
    if (seenIds.has(fb.id)) continue;
    const mode = fb.cityMode || 'bus';
    if ((primary.routes || []).length === 0 || !presentModes.has(mode)) {
      routes.push(fb);
      seenIds.add(fb.id);
    }
  }

  const physicalStops =
    (primary.physicalStops?.length || 0) > 0
      ? [...(primary.physicalStops || []), ...(fallback.physicalStops || []).filter((fp) => !primary.physicalStops?.some((pp) => pp.id === fp.id))]
      : fallback.physicalStops || [];

  return { routes, stops, physicalStops };
}

async function fetchStandaloneCityRoutes(cityId: CityId): Promise<{
  routes: TransitRoute[];
  stops: Record<string, StopPoint>;
  physicalStops: PhysicalStop[];
}> {
  const snapshotPromise = loadCitySnapshot(cityId);

  if (cityId === 'lon') {
    try {
      const [railLines, busLines, snap] = await Promise.all([
        fetchExternalJson<Record<string, unknown>[]>(
          'https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line,dlr,overground,tram,river-bus,cable-car'
        ),
        fetchExternalJson<Record<string, unknown>[]>('https://api.tfl.gov.uk/Line/Mode/bus'),
        snapshotPromise,
      ]);
      const mapMode = (m: string) =>
        m === 'bus' ? 'bus' : m === 'dlr' ? 'lrt' : m === 'tram' ? 'tram' : m === 'river-bus' ? 'ferry' : 'mtr';
      const routes: TransitRoute[] = [];
      for (const line of [...railLines, ...busLines]) {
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
      if (routes.length > 0) {
        return mergeCityPayloads({ routes, stops: {}, physicalStops: [] }, snap);
      }
    } catch {
      // fall through to local city snapshot
    }
    const snap = await snapshotPromise;
    return { routes: snap.routes || [], stops: snap.stops || {}, physicalStops: snap.physicalStops || [] };
  }

  if (cityId === 'sg') {
    const snap = await snapshotPromise;
    try {
      const [stopsRaw, servicesRaw] = await Promise.all([
        fetchExternalJson<Record<string, [number, number, string, string]>>('https://data.busrouter.sg/v1/stops.min.json'),
        fetchExternalJson<Record<string, { name: string; routes: string[][] }>>('https://data.busrouter.sg/v1/services.min.json'),
      ]);
      const stops: Record<string, StopPoint> = {};
      for (const [sid, tuple] of Object.entries(stopsRaw || {})) {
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
      for (const [svcNo, svc] of Object.entries(servicesRaw || {})) {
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
      if (routes.length > 0) {
        return mergeCityPayloads({ routes, stops, physicalStops: [] }, snap);
      }
    } catch {
      // fall back to full SG snapshot
    }
    return { routes: snap.routes || [], stops: snap.stops || {}, physicalStops: snap.physicalStops || [] };
  }

  if (cityId === 'syd' || cityId === 'mel') {
    const snap = await snapshotPromise;
    if (isCapacitorNative()) {
      const region = cityId === 'mel' ? 'au3' : 'au2';
      const op: OperatorCode = cityId === 'mel' ? 'MEL' : 'SYD';
      const agencyIds =
        cityId === 'mel'
          ? ['au3:ab:1', 'au3:ac:1', 'au3:ad:1', 'au3:aa:1', 'au3:af:1']
          : ['au2:mt:SMNW', 'au2:st:SydneyTrains', 'au2:lr:SLR', 'au2:fr:SF', 'au2:bs:2508', 'au2:bs:2509'];
      const mapAuMode = (m: string): TransitRoute['cityMode'] => {
        const low = m.toLowerCase();
        if (low.includes('ferr')) return 'ferry';
        if (low.includes('tram') || low.includes('light')) return 'tram';
        if (low.includes('rail') || low.includes('train') || low.includes('metro')) return 'mtr';
        return 'bus';
      };
      const rawRoutes: Record<string, unknown>[] = [];
      await Promise.all(
        agencyIds.map(async (aid) => {
          try {
            const res = await fetchExternalJson<{ response?: { routes?: Record<string, unknown>[] } }>(
              `https://anytrip.com.au/api/v3/region/${region}/agency/${encodeURIComponent(aid)}`
            );
            for (const rt of res?.response?.routes || []) rawRoutes.push(rt);
          } catch {
            // ignore partial upstream error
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
      if (routes.length > 0) {
        return mergeCityPayloads({ routes, stops: {}, physicalStops: [] }, snap);
      }
    }
    return { routes: snap.routes || [], stops: snap.stops || {}, physicalStops: snap.physicalStops || [] };
  }

  if (cityId === 'tpe') {
    const snap = await snapshotPromise;
    if (isCapacitorNative()) {
      try {
        const items = await fetchExternalJson<Record<string, unknown>[]>(
          'https://data.ntpc.gov.tw/api/datasets/0ee4e6bf-cee6-4ec8-8fe1-71f544015127/json?page=0&size=600'
        );
        const extraRoutes: TransitRoute[] = [];
        for (const it of Array.isArray(items) ? items : []) {
          const rid = String(it.Id || it.routeid || '');
          const rName = String(it.nameZh || it.nameEn || rid).trim();
          if (!rid || !rName) continue;
          const dep = String(it.departureEn || it.departureZh || 'Origin');
          const dest = String(it.destinationEn || it.destinationZh || 'Terminus');
          extraRoutes.push({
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
        if (extraRoutes.length > 0) {
          return mergeCityPayloads(snap, { routes: extraRoutes, stops: {}, physicalStops: [] });
        }
      } catch {
        // use bundled TPE snapshot
      }
    }
    return { routes: snap.routes || [], stops: snap.stops || {}, physicalStops: snap.physicalStops || [] };
  }

  // Seoul (sel) and any other snapshot-backed city
  const snap = await snapshotPromise;
  return { routes: snap.routes || [], stops: snap.stops || {}, physicalStops: snap.physicalStops || [] };
}

export function loadCityStore(cityId: CityId, forceRefresh = false): Promise<ReferenceStore> {
  if (cityId === 'hk') return loadReferenceData();
  if (!forceRefresh && cityStoreCache.has(cityId)) {
    return cityStoreCache.get(cityId)!;
  }
  const p = (async () => {
    if (isStandaloneEdition()) {
      const standaloneData = await fetchStandaloneCityRoutes(cityId);
      cityPhysicalStopsCache.set(cityId, standaloneData.physicalStops || []);
      return buildReferenceStoreFromCityPayload(standaloneData);
    }
    try {
      const data = await callCityAction<{
        routes: TransitRoute[];
        stops: Record<string, StopPoint>;
        physicalStops: PhysicalStop[];
      }>('cityRoutes', { city: cityId });
      if ((data.routes?.length || 0) > 0) {
        cityPhysicalStopsCache.set(cityId, data.physicalStops || []);
        return buildReferenceStoreFromCityPayload(data);
      }
    } catch {
      // fall through to bundled snapshot
    }
    const snap = await loadCitySnapshot(cityId);
    cityPhysicalStopsCache.set(cityId, snap.physicalStops || []);
    return buildReferenceStoreFromCityPayload(snap);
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
): Promise<{ stops: StopPoint[]; polyline?: [number, number][]; provenance?: 'official' | 'road-routed' }> {
  if (route.stopsLoaded && route.stops.length > 0 && !dirOverride) {
    const existing = route.stops
      .map((sid) => store.stopsByOp[route.operator]?.[sid] || store.allStopsById.get(sid))
      .filter((s): s is StopPoint => Boolean(s));
    if (existing.length > 0) {
      const polyRes = await loadCityRoutePolyline(cityId, route, existing).catch(() => null);
      return polyRes
        ? { stops: existing, polyline: polyRes.polyline, provenance: polyRes.provenance }
        : { stops: existing };
    }
  }

  const dir = dirOverride || route.directionName || 'outbound';
  const cacheKey = `${cityId}:${route.id}:${dir}`;
  if (!routeStopsCache.has(cacheKey)) {
    const p = (async (): Promise<{ stops: StopPoint[]; polyline?: [number, number][]; provenance?: 'official' | 'road-routed' }> => {
      if (isStandaloneEdition()) {
        if (cityId === 'lon' && route.externalLineId) {
          try {
            const res = await fetchExternalJson<{
              stations?: { stationId?: string; id?: string; name: string; lat: number; lon: number }[];
              orderedLineRoutes?: { naptanIds?: string[] }[];
              lineStrings?: string[];
            }>(
              `https://api.tfl.gov.uk/Line/${encodeURIComponent(route.externalLineId)}/Route/Sequence/${dir}`
            );
            const byId = new Map<string, StopPoint>();
            for (const sp of res.stations || []) {
              const sid = sp.stationId || sp.id;
              if (sid) {
                byId.set(sid, { id: sid, name_en: sp.name, name_tc: sp.name, lat: Number(sp.lat), lng: Number(sp.lon) });
              }
            }
            const ids: string[] = res.orderedLineRoutes?.[0]?.naptanIds || Array.from(byId.keys());
            const stops = ids.map((id) => byId.get(id)).filter((x): x is StopPoint => Boolean(x));
            let polyline: [number, number][] | undefined;
            if (Array.isArray(res.lineStrings) && res.lineStrings[0]) {
              try {
                const rings = JSON.parse(res.lineStrings[0]) as number[][][];
                const ring = Array.isArray(rings?.[0]?.[0]) ? rings[0] : (rings as unknown as number[][]);
                const pts = (ring || [])
                  .filter((pt) => Array.isArray(pt) && pt.length >= 2)
                  .map((pt) => [Number(pt[1]), Number(pt[0])] as [number, number]);
                if (pts.length >= 2) polyline = pts;
              } catch {
                // ignore
              }
            }
            if (stops.length > 0) {
              return polyline
                ? { stops, polyline, provenance: 'official' }
                : { stops };
            }
          } catch {
            // fallback to snapshot below
          }
        }
        if ((cityId === 'syd' || cityId === 'mel') && isCapacitorNative() && (route.externalTripId || route.externalLineId)) {
          try {
            const region = cityId === 'mel' ? 'au3' : 'au2';
            let tripId = route.externalTripId || '';
            if (!tripId && route.externalLineId) {
              const rd = await fetchExternalJson<{
                response?: {
                  selectedDate?: string;
                  validDates?: string[];
                  tripInstances?: { tripInstance?: { trip?: { id?: string } }; trip?: { id?: string } }[];
                };
              }>(`https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(route.externalLineId)}`).catch(() => null);
              tripId =
                rd?.response?.tripInstances?.[0]?.tripInstance?.trip?.id ||
                rd?.response?.tripInstances?.[0]?.trip?.id ||
                '';
              if (!tripId && Array.isArray(rd?.response?.validDates)) {
                const sel = String(rd.response.selectedDate || '');
                for (const d of rd.response.validDates.filter((x) => String(x) !== sel).slice(0, 2)) {
                  const rdAlt = await fetchExternalJson<{
                    response?: {
                      tripInstances?: { tripInstance?: { trip?: { id?: string } }; trip?: { id?: string } }[];
                    };
                  }>(
                    `https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(route.externalLineId)}?date=${encodeURIComponent(d)}`
                  ).catch(() => null);
                  tripId =
                    rdAlt?.response?.tripInstances?.[0]?.tripInstance?.trip?.id ||
                    rdAlt?.response?.tripInstances?.[0]?.trip?.id ||
                    '';
                  if (tripId) break;
                }
              }
            }
            if (tripId) {
              const td = await fetchExternalJson<{
                response?: {
                  trip?: { shapeId?: string };
                  pattern?: { stop?: { id?: string; code?: string; fullName?: string; name?: { station_name?: string }; coordinates?: { lat?: number; lon?: number } } }[];
                };
              }>(`https://anytrip.com.au/api/v3/region/${region}/trip/${encodeURIComponent(tripId)}`);
              const stops: StopPoint[] = [];
              for (const item of td?.response?.pattern || []) {
                const sp = item?.stop;
                const lat = Number(sp?.coordinates?.lat);
                const lng = Number(sp?.coordinates?.lon);
                if (!sp || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
                const nm = String(sp.name?.station_name || sp.fullName || sp.id);
                stops.push({ id: String(sp.id), code: sp.code || sp.id, name_en: nm, name_tc: nm, lat, lng });
              }
              let polyline: [number, number][] | undefined;
              const shapeId = td?.response?.trip?.shapeId;
              if (shapeId && stops.length >= 2) {
                const shRes = await fetchExternalJson<{ response?: { shape?: { enc?: string } } }>(
                  `https://anytrip.com.au/api/v3/region/${region}/shape/${encodeURIComponent(shapeId)}`
                ).catch(() => null);
                const enc = shRes?.response?.shape?.enc;
                if (enc) {
                  const pts = decodeGooglePolyline(enc);
                  if (pts.length >= 2 && isPolylineAlignedWithStops(pts, stops, 900)) {
                    polyline = pts;
                  }
                }
              }
              if (stops.length > 0) {
                return polyline ? { stops, polyline, provenance: 'official' } : { stops };
              }
            }
          } catch {
            // fallback to snapshot below
          }
        }
        const snap = await loadCitySnapshot(cityId);
        const snapStops = findSnapshotStops(snap, route);
        const polyRes = snapStops.length >= 2 ? await loadCityRoutePolyline(cityId, route, snapStops).catch(() => null) : null;
        return polyRes
          ? { stops: snapStops, polyline: polyRes.polyline, provenance: polyRes.provenance }
          : { stops: snapStops };
      }

      const srvRes = await callCityAction<{
        stops: StopPoint[];
        polyline?: [number, number][];
        provenance?: 'official' | 'road-routed';
      }>('cityRouteStops', {
        city: cityId,
        routeId: route.id,
        route: route.route,
        bound: route.bound || 'O',
        externalLineId: route.externalLineId,
        externalTripId: route.externalTripId,
        dir,
        goBack: route.goBack || '0',
      }).catch(() => ({ stops: [] as StopPoint[], polyline: undefined, provenance: undefined }));

      if ((srvRes.stops?.length || 0) > 0) {
        if (srvRes.polyline && srvRes.polyline.length >= 2) return srvRes;
        const polyRes = await loadCityRoutePolyline(cityId, route, srvRes.stops).catch(() => null);
        return polyRes
          ? { stops: srvRes.stops, polyline: polyRes.polyline, provenance: polyRes.provenance }
          : srvRes;
      }

      const snap = await loadCitySnapshot(cityId);
      const snapStops = findSnapshotStops(snap, route);
      const polyRes = snapStops.length >= 2 ? await loadCityRoutePolyline(cityId, route, snapStops).catch(() => null) : null;
      return polyRes
        ? { stops: snapStops, polyline: polyRes.polyline, provenance: polyRes.provenance }
        : { stops: snapStops };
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
  if (cityId === 'hk') return [];
  if (isStandaloneEdition()) {
    const cached = cityPhysicalStopsCache.get(cityId) || (await loadCitySnapshot(cityId)).physicalStops || [];
    const maxR = Math.max(radius, 800);
    const ranked = cached
      .map((ps) => ({ ...ps, distance: Math.round(havMeters(lat, lng, ps.lat, ps.lng)) }))
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    const within = ranked.filter((s) => (s.distance ?? 0) <= maxR).slice(0, 60);
    return within.length > 0 ? within : ranked.slice(0, 25);
  }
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
  if (cityId !== 'lon') return null;
  if (isStandaloneEdition()) {
    try {
      const url = `https://api.tfl.gov.uk/Journey/JourneyResults/${origLat.toFixed(5)},${origLng.toFixed(5)}/to/${destLat.toFixed(5)},${destLng.toFixed(5)}?nationalSearch=false&timeIs=Departing`;
      const data = await fetchExternalJson<{
        journeys?: {
          duration?: number;
          fare?: { totalCost?: number };
          legs?: {
            duration?: number;
            distance?: number;
            mode?: { id?: string; name?: string };
            routeOptions?: { name?: string; lineIdentifier?: { id?: string } }[];
            departurePoint?: { commonName?: string; lat?: number; lon?: number; naptanId?: string };
            arrivalPoint?: { commonName?: string; lat?: number; lon?: number; naptanId?: string };
            path?: { stopPoints?: unknown[] };
          }[];
        }[];
      }>(url, { timeoutMs: 4500 });
      const out: PlanItinerary[] = [];
      for (const [idx, j] of (data.journeys || []).slice(0, 8).entries()) {
        const legs: PlanLeg[] = [];
        let walkMeters = 0;
        let transitCount = 0;
        for (const lg of j.legs || []) {
          const mId = String(lg.mode?.id || 'walking').toLowerCase();
          if (mId === 'walking' || mId === 'walk') {
            walkMeters += Math.round(Number(lg.distance || 0));
            continue;
          }
          transitCount++;
          const ro = lg.routeOptions?.[0];
          const routeName = String(ro?.name || lg.mode?.name || mId);
          const modeMap: Record<string, PlanLeg['mode']> = {
            bus: 'bus',
            dlr: 'lrt',
            tram: 'tram',
            'river-bus': 'ferry',
          };
          legs.push({
            mode: modeMap[mId] || 'mtr',
            operator: 'TFL',
            route: routeName,
            routeId: `TFL|${ro?.lineIdentifier?.id || routeName}|outbound`,
            fromName_en: String(lg.departurePoint?.commonName || 'Origin'),
            fromName_tc: String(lg.departurePoint?.commonName || 'Origin'),
            toName_en: String(lg.arrivalPoint?.commonName || 'Destination'),
            toName_tc: String(lg.arrivalPoint?.commonName || 'Destination'),
            fromLat: Number(lg.departurePoint?.lat || origLat),
            fromLng: Number(lg.departurePoint?.lon || origLng),
            toLat: Number(lg.arrivalPoint?.lat || destLat),
            toLng: Number(lg.arrivalPoint?.lon || destLng),
            fromStopId: lg.departurePoint?.naptanId,
            toStopId: lg.arrivalPoint?.naptanId,
            stopsCount: Array.isArray(lg.path?.stopPoints) ? lg.path.stopPoints.length : 1,
            minutes: Math.max(1, Math.round(Number(lg.duration || 5))),
            fare: null,
          });
        }
        if (legs.length === 0) continue;
        out.push({
          id: `tfl-j-${idx}-${j.duration || 0}`,
          legs,
          totalMinutes: Math.max(1, Math.round(Number(j.duration || 10))),
          walkMeters,
          transfers: Math.max(0, transitCount - 1),
          totalFare: j.fare?.totalCost != null ? Number((j.fare.totalCost / 100).toFixed(2)) : null,
          firstEtaMinutes: null,
        });
      }
      return out.length > 0 ? out : null;
    } catch {
      return null;
    }
  }
  const res = await callCityAction<{ results?: PlanItinerary[] | null }>('cityPlan', {
    city: cityId,
    origLat,
    origLng,
    destLat,
    destLng,
  }).catch(() => ({ results: null }));
  return res.results || null;
}
