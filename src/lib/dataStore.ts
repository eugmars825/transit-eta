import type {
  BusFilter,
  Lang,
  MinibusFilter,
  OperatorCode,
  PhysicalStop,
  SearchModeTab,
  ShapeBundleEntry,
  StopPoint,
  TransitRoute,
} from '../types/transit';

export interface ReferenceStore {
  routes: TransitRoute[];
  routesById: Map<string, TransitRoute>;
  routesByOperator: Record<OperatorCode, TransitRoute[]>;
  stopsByOp: Record<string, Record<string, StopPoint>>;
  allStopsById: Map<string, StopPoint>;
  mtrLines: {
    code: string;
    name_en: string;
    name_tc: string;
    color: string;
    stations: string[];
    branches: { direction: string; stations: string[] }[];
  }[];
  mtrStations: Record<string, StopPoint & { code: string; lines: string[] }>;
  jointRoutes: Record<string, string[]>;
  physicalStops: PhysicalStop[];
  physicalStopsById: Map<string, PhysicalStop>;
  shapesManifest: Record<string, { f: string; prov: string }>;
  tramDirectionalEntryCount: number;
  rmbOfficialCount: number;
}

let storePromise: Promise<ReferenceStore> | null = null;
const shapeBundleCache = new Map<string, Promise<Record<string, ShapeBundleEntry>>>();

function dataUrl(rel: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}/data/${rel}`;
}

async function fetchJson<T>(rel: string): Promise<T> {
  const r = await fetch(dataUrl(rel));
  if (!r.ok) throw new Error(`Failed to load ${rel}: ${r.status}`);
  return r.json() as Promise<T>;
}

export function loadReferenceData(): Promise<ReferenceStore> {
  if (storePromise) return storePromise;
  const t0 = performance.now();
  storePromise = (async () => {
    const [kmb, lwb, ctb, nlb, mtrbus, db, pi, xb, gmb, rmb, mtr, lrt, tram, ferry, jointRoutes, physicalStops, shapesManifest] = await Promise.all([
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('kmb.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('lwb.json').catch(() => ({ routes: [], stops: {} })),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('ctb.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('nlb.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('mtrbus.json').catch(() => ({ routes: [], stops: {} })),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('db.json').catch(() => ({ routes: [], stops: {} })),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('pi.json').catch(() => ({ routes: [], stops: {} })),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('xb.json').catch(() => ({ routes: [], stops: {} })),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('gmb.json'),
      fetchJson<{ routes: TransitRoute[]; officialCount: number }>('rmb.json'),
      fetchJson<{ lines: ReferenceStore['mtrLines']; stations: ReferenceStore['mtrStations'] }>('mtr.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('lrt.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint>; directionalEntryCount: number }>('tram.json'),
      fetchJson<{ routes: TransitRoute[]; stops: Record<string, StopPoint> }>('ferry.json'),
      fetchJson<Record<string, string[]>>('joint-routes.json'),
      fetchJson<PhysicalStop[]>('stops-index.json'),
      fetchJson<Record<string, { f: string; prov: string }>>('shapes-manifest.json'),
    ]);

    // MTR stations are keyed by station code; give each a real id so ETA lookups never get `undefined`.
    for (const [code, st] of Object.entries(mtr.stations)) {
      if (!(st as { id?: string }).id) (st as { id?: string }).id = code;
    }
    const mtrAsRoutes: TransitRoute[] = mtr.lines.map((ml) => {
      const lastCode = ml.stations[ml.stations.length - 1];
      return {
      id: `MTR|${ml.code}`,
      operator: 'MTR' as const,
      route: ml.code,
      bound: 'O',
      orig_en: mtr.stations[ml.stations[0]]?.name_en || ml.name_en,
      orig_tc: mtr.stations[ml.stations[0]]?.name_tc || ml.name_tc,
      dest_en: mtr.stations[lastCode]?.name_en || ml.name_en,
      dest_tc: mtr.stations[lastCode]?.name_tc || ml.name_tc,
      stops: ml.stations,
      color: ml.color,
      circular: false,
      };
    });

    const routes: TransitRoute[] = [
      ...kmb.routes,
      ...lwb.routes,
      ...ctb.routes,
      ...nlb.routes,
      ...mtrbus.routes,
      ...db.routes,
      ...pi.routes,
      ...xb.routes,
      ...gmb.routes,
      ...rmb.routes,
      ...mtrAsRoutes,
      ...lrt.routes,
      ...tram.routes,
      ...ferry.routes,
    ];

    const routesById = new Map<string, TransitRoute>();
    const routesByOperator: Record<OperatorCode, TransitRoute[]> = {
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
    for (const r of routes) {
      routesById.set(r.id, r);
      routesByOperator[r.operator]?.push(r);
    }

    const stopsByOp: Record<string, Record<string, StopPoint>> = {
      KMB: kmb.stops,
      LWB: lwb.stops,
      CTB: ctb.stops,
      NLB: nlb.stops,
      MTRB: mtrbus.stops,
      DB: db.stops,
      PI: pi.stops,
      XB: xb.stops,
      GMB: gmb.stops,
      LRT: lrt.stops,
      TRAM: tram.stops,
      FERRY: ferry.stops,
      MTR: mtr.stations,
    };

    const allStopsById = new Map<string, StopPoint>();
    for (const mapObj of Object.values(stopsByOp)) {
      for (const [sid, st] of Object.entries(mapObj)) {
        if (!allStopsById.has(sid)) allStopsById.set(sid, st);
      }
    }

    const physicalStopsById = new Map<string, PhysicalStop>();
    for (const ps of physicalStops) {
      physicalStopsById.set(ps.id, ps);
    }

    const loadMs = Math.round(performance.now() - t0);
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__TRANSIT_TIMINGS__ = {
        refLoadMs: loadMs,
        routeCount: routes.length,
        physicalStopCount: physicalStops.length,
      };
    }

    return {
      routes,
      routesById,
      routesByOperator,
      stopsByOp,
      allStopsById,
      mtrLines: mtr.lines,
      mtrStations: mtr.stations,
      jointRoutes,
      physicalStops,
      physicalStopsById,
      shapesManifest,
      tramDirectionalEntryCount: tram.directionalEntryCount || 130,
      rmbOfficialCount: rmb.officialCount || rmb.routes.length,
    };
  })();
  return storePromise;
}

export async function getShapeForRoute(
  store: ReferenceStore,
  routeId: string
): Promise<ShapeBundleEntry | null> {
  const meta = store.shapesManifest[routeId];
  if (!meta) return null;
  let p = shapeBundleCache.get(meta.f);
  if (!p) {
    p = fetchJson<Record<string, ShapeBundleEntry>>(`shapes/${meta.f}`).catch(() => ({}));
    shapeBundleCache.set(meta.f, p);
  }
  const bundle = await p;
  return bundle[routeId] || null;
}

export function havMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat2 - lat1) * 110735;
  const dx = (lng2 - lng1) * 102975;
  return Math.hypot(dx, dy);
}

export function getRouteSortRank(r: TransitRoute): [number, number, string] {
  const m = r.route.match(/^([A-Z]*)(\d+)([A-Z]*)$/);
  if (!m) return [2, 99999, r.route];
  const [, pre, num, suf] = m;
  return [pre ? 1 : 0, Number(num), `${pre}|${suf}|${r.operator}|${r.bound || ''}`];
}

export function compareRoutes(a: TransitRoute, b: TransitRoute): number {
  const ra = getRouteSortRank(a);
  const rb = getRouteSortRank(b);
  if (ra[0] !== rb[0]) return ra[0] - rb[0];
  if (ra[1] !== rb[1]) return ra[1] - rb[1];
  return ra[2].localeCompare(rb[2]);
}

export function filterRoutes(
  store: ReferenceStore,
  opts: {
    query: string;
    modeTab: SearchModeTab;
    busFilter: BusFilter;
    minibusFilter: MinibusFilter;
    recentRouteIds: string[];
    customRedRoutes: TransitRoute[];
  }
): { routes: TransitRoute[]; validNextLetters: string[] } {
  const q = opts.query.trim().toUpperCase();
  let pool: TransitRoute[] = [];

  if (opts.modeTab === 'nearby') {
    pool = [...store.routes];
  } else if (opts.modeTab === 'recent') {
    const seen = new Set<string>();
    for (const rid of opts.recentRouteIds) {
      if (seen.has(rid)) continue;
      seen.add(rid);
      const found = store.routesById.get(rid) || opts.customRedRoutes.find((c) => c.id === rid);
      if (found) pool.push(found);
    }
  } else if (opts.modeTab === 'all') {
    pool = [...store.routes, ...opts.customRedRoutes];
  } else if (opts.modeTab === 'bus') {
    const cityBus = store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'bus');
    if (cityBus.length > 0 && opts.busFilter === 'all') {
      pool = cityBus;
    } else if (opts.busFilter === 'KMB') {
      pool = store.routesByOperator.KMB;
    } else if (opts.busFilter === 'LWB') {
      pool = store.routesByOperator.LWB;
    } else if (opts.busFilter === 'CTB') {
      pool = store.routesByOperator.CTB;
    } else if (opts.busFilter === 'NLB') {
      pool = store.routesByOperator.NLB;
    } else if (opts.busFilter === 'MTRB') {
      pool = store.routesByOperator.MTRB;
    } else if (opts.busFilter === 'DB') {
      pool = store.routesByOperator.DB;
    } else if (opts.busFilter === 'PI') {
      pool = store.routesByOperator.PI;
    } else if (opts.busFilter === 'XB') {
      pool = store.routesByOperator.XB;
    } else {
      pool = [
        ...store.routesByOperator.KMB,
        ...store.routesByOperator.LWB,
        ...store.routesByOperator.CTB,
        ...store.routesByOperator.NLB,
        ...store.routesByOperator.MTRB,
        ...store.routesByOperator.DB,
        ...store.routesByOperator.PI,
        ...store.routesByOperator.XB,
        ...cityBus,
      ];
    }
  } else if (opts.modeTab === 'minibus') {
    if (opts.minibusFilter === 'green') pool = store.routesByOperator.GMB;
    else if (opts.minibusFilter === 'red') pool = [...store.routesByOperator.RMB, ...opts.customRedRoutes];
    else pool = [...store.routesByOperator.GMB, ...store.routesByOperator.RMB, ...opts.customRedRoutes];
  } else if (opts.modeTab === 'mtr') {
    pool = [
      ...store.routesByOperator.MTR,
      ...store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'mtr'),
    ];
  } else if (opts.modeTab === 'lrt') {
    pool = [
      ...store.routesByOperator.LRT,
      ...store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'lrt'),
    ];
  } else if (opts.modeTab === 'tram') {
    pool = [
      ...store.routesByOperator.TRAM,
      ...store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'tram'),
    ];
  } else if (opts.modeTab === 'ferry') {
    pool = [
      ...store.routesByOperator.FERRY,
      ...store.routes.filter((r) => r.city && r.city !== 'hk' && r.cityMode === 'ferry'),
    ];
  }

  // Compute valid next letters strictly from route code prefixes matching current query
  const nextLetters = new Set<string>();
  const prefixPool = q ? pool.filter((r) => r.route.toUpperCase().startsWith(q)) : pool;
  for (const r of prefixPool) {
    const code = r.route.toUpperCase();
    if (code.length > q.length) {
      const ch = code[q.length];
      if (/^[A-Z]$/.test(ch)) nextLetters.add(ch);
    }
  }
  const validNextLetters = Array.from(nextLetters).sort();

  let filtered: TransitRoute[];
  if (!q) {
    filtered = opts.modeTab === 'recent' ? pool : [...pool].sort(compareRoutes);
  } else {
    filtered = pool.filter((r) => {
      const code = r.route.toUpperCase();
      // Prefix-only for Franchised Bus/Minibus/LRT; name matching additionally for MTR, Tram, Ferry, DB, PI, and international cities
      if (code.startsWith(q) || (r.city && r.city !== 'hk' && code.includes(q))) return true;
      if (
        r.operator === 'MTR' ||
        r.operator === 'TRAM' ||
        r.operator === 'FERRY' ||
        r.operator === 'RMB' ||
        r.operator === 'MTRB' ||
        r.operator === 'DB' ||
        r.operator === 'PI' ||
        r.operator === 'XB' ||
        (r.city && r.city !== 'hk')
      ) {
        const hay = `${r.orig_en} ${r.dest_en} ${r.orig_tc} ${r.dest_tc}`.toUpperCase();
        return hay.includes(q);
      }
      return false;
    });
    if (opts.modeTab !== 'recent') {
      filtered.sort((a, b) => {
        const ae = a.route.toUpperCase() === q ? 0 : 1;
        const be = b.route.toUpperCase() === q ? 0 : 1;
        if (ae !== be) return ae - be;
        return compareRoutes(a, b);
      });
    }
  }

  return { routes: filtered, validNextLetters };
}

export interface NearbyRouteEntry {
  route: TransitRoute;
  stop: StopPoint | null;
  seq: number;
  distanceM: number | null;
}

export function findNearbyRoutes(
  store: ReferenceStore,
  lat: number,
  lng: number,
  opts?: { query?: string; limit?: number }
): { entries: NearbyRouteEntry[]; validNextLetters: string[] } {
  const q = (opts?.query || '').trim().toUpperCase();
  const limit = opts?.limit ?? 120;
  const bestByRouteId = new Map<string, NearbyRouteEntry>();

  // Helper to update best closest stop for a given route
  const consider = (route: TransitRoute, stop: StopPoint, seq: number, distanceM: number) => {
    const prev = bestByRouteId.get(route.id);
    if (!prev || prev.distanceM == null || distanceM < prev.distanceM) {
      bestByRouteId.set(route.id, { route, stop, seq, distanceM: Math.round(distanceM) });
    }
  };

  // Pass 1: Use pre-indexed physicalStops sorted by distance (fast for HK and large cities)
  if (store.physicalStops.length > 0) {
    const sortedStops: { ps: PhysicalStop; d: number }[] = [];
    for (const ps of store.physicalStops) {
      if (ps.lat == null || ps.lng == null) continue;
      sortedStops.push({ ps, d: havMeters(lat, lng, ps.lat, ps.lng) });
    }
    sortedStops.sort((a, b) => a.d - b.d);

    const maxScan = Math.min(sortedStops.length, 80);
    for (let i = 0; i < maxScan; i++) {
      const { ps, d } = sortedStops[i];
      if (bestByRouteId.size >= 60 && d > 5000) break;
      for (const rid of ps.routeIds) {
        if (bestByRouteId.has(rid)) continue;
        const route = store.routesById.get(rid);
        if (!route) continue;
        let bestStop: StopPoint | null = null;
        let bestSeq = 1;
        let bestStopDist = d;
        const opMap = store.stopsByOp[route.operator] || {};
        if (route.stops.length > 0) {
          let foundMin = Infinity;
          for (let sIdx = 0; sIdx < route.stops.length; sIdx++) {
            const sid = route.stops[sIdx];
            const st = opMap[sid] || store.allStopsById.get(sid);
            if (!st || st.lat == null || st.lng == null) continue;
            const sd = havMeters(lat, lng, st.lat, st.lng);
            if (sd < foundMin) {
              foundMin = sd;
              bestStop = st;
              bestSeq = sIdx + 1;
            }
          }
          if (bestStop) bestStopDist = foundMin;
        }
        if (!bestStop) {
          bestStop = {
            id: ps.stopRefs?.[0]?.stopId || ps.id,
            name_en: ps.name_en,
            name_tc: ps.name_tc,
            lat: ps.lat,
            lng: ps.lng,
          };
        }
        consider(route, bestStop, bestSeq, bestStopDist);
      }
    }
  }

  // Pass 2: If fewer than 20 unique routes found (e.g. cities without complete physicalStops links), scan routes directly
  if (bestByRouteId.size < 20) {
    for (const route of store.routes) {
      if (bestByRouteId.has(route.id)) continue;
      if (!route.stops || route.stops.length === 0) continue;
      const opMap = store.stopsByOp[route.operator] || {};
      let bestStop: StopPoint | null = null;
      let bestSeq = 1;
      let bestDist = Infinity;
      for (let sIdx = 0; sIdx < route.stops.length; sIdx++) {
        const sid = route.stops[sIdx];
        const st = opMap[sid] || store.allStopsById.get(sid);
        if (!st || st.lat == null || st.lng == null) continue;
        const d = havMeters(lat, lng, st.lat, st.lng);
        if (d < bestDist) {
          bestDist = d;
          bestStop = st;
          bestSeq = sIdx + 1;
        }
      }
      if (bestStop) {
        consider(route, bestStop, bestSeq, bestDist);
      }
    }
  }

  let pool: NearbyRouteEntry[] = Array.from(bestByRouteId.values());

  // Pass 3: Absolute non-empty fallback for routes whose stops aren't hydrated yet
  if (pool.length === 0 && store.routes.length > 0) {
    pool = [...store.routes]
      .sort(compareRoutes)
      .slice(0, Math.min(40, store.routes.length))
      .map((route) => ({ route, stop: null, seq: 1, distanceM: null }));
  }

  pool.sort((a, b) => {
    const da = a.distanceM ?? 1e9;
    const db = b.distanceM ?? 1e9;
    if (da !== db) return da - db;
    return compareRoutes(a.route, b.route);
  });

  const nextLetters = new Set<string>();
  const prefixPool = q ? pool.filter((e) => e.route.route.toUpperCase().startsWith(q)) : pool;
  for (const e of prefixPool) {
    const code = e.route.route.toUpperCase();
    if (code.length > q.length) {
      const ch = code[q.length];
      if (/^[A-Z]$/.test(ch)) nextLetters.add(ch);
    }
  }

  let filtered = pool;
  if (q) {
    filtered = pool.filter((e) => {
      const r = e.route;
      const code = r.route.toUpperCase();
      if (code.startsWith(q) || code.includes(q)) return true;
      const stopHay = e.stop ? `${e.stop.name_en} ${e.stop.name_tc}` : '';
      const hay = `${r.orig_en} ${r.dest_en} ${r.orig_tc} ${r.dest_tc} ${stopHay}`.toUpperCase();
      return hay.includes(q);
    });
    filtered.sort((a, b) => {
      const ae = a.route.route.toUpperCase() === q ? 0 : 1;
      const be = b.route.route.toUpperCase() === q ? 0 : 1;
      if (ae !== be) return ae - be;
      return (a.distanceM ?? 1e9) - (b.distanceM ?? 1e9);
    });
  }

  return {
    entries: filtered.slice(0, limit),
    validNextLetters: Array.from(nextLetters).sort(),
  };
}

export function findPhysicalStopsNear(
  store: ReferenceStore,
  lat: number,
  lng: number,
  radiusMeters: number
): PhysicalStop[] {
  const hits: PhysicalStop[] = [];
  for (const ps of store.physicalStops) {
    const d = havMeters(lat, lng, ps.lat, ps.lng);
    if (d <= radiusMeters) {
      hits.push({ ...ps, distance: Math.round(d) });
    }
  }
  hits.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  return hits;
}

export function searchPhysicalStops(
  store: ReferenceStore,
  query: string,
  center?: { lat: number; lng: number },
  limit = 60
): PhysicalStop[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact: PhysicalStop[] = [];
  const partial: PhysicalStop[] = [];
  for (const ps of store.physicalStops) {
    const en = ps.name_en.toLowerCase();
    const tc = ps.name_tc.toLowerCase();
    const idHit = ps.stopRefs.some((r) => r.stopId.toLowerCase() === q);
    if (en === q || tc === q || idHit) {
      const dist = center ? Math.round(havMeters(center.lat, center.lng, ps.lat, ps.lng)) : undefined;
      exact.push({ ...ps, distance: dist });
    } else if (en.includes(q) || tc.includes(q)) {
      const dist = center ? Math.round(havMeters(center.lat, center.lng, ps.lat, ps.lng)) : undefined;
      partial.push({ ...ps, distance: dist });
    }
  }
  if (center) {
    exact.sort((a, b) => (a.distance ?? 999999) - (b.distance ?? 999999));
    partial.sort((a, b) => (a.distance ?? 999999) - (b.distance ?? 999999));
  }
  return [...exact, ...partial].slice(0, limit);
}

export function getStopPoint(store: ReferenceStore, op: OperatorCode, stopId: string): StopPoint | null {
  return store.stopsByOp[op]?.[stopId] || store.allStopsById.get(stopId) || null;
}

/** Per-stop line under a stop name: only the boarding-to-here adult fare when known, no concession repeats. */
export function formatFareLine(route: TransitRoute, seqIdx: number, lang: Lang): string {
  if (route.city && route.city !== 'hk') {
    if (route.intervalMin) {
      return lang === 'tc' ? `班距約 ${route.intervalMin} 分鐘` : `Every ~${route.intervalMin} min`;
    }
    return route.scheduledOnly
      ? lang === 'tc'
        ? '班次時間表'
        : 'Timetable service'
      : lang === 'tc'
      ? '點擊查看實時到站'
      : 'Tap for live arrivals';
  }
  const f = route.fares && route.fares[seqIdx] != null ? route.fares[seqIdx] : null;
  if (f != null && Number.isFinite(f) && route.operator !== 'MTR' && route.operator !== 'LRT') {
    return lang === 'tc' ? `至此車費 $${f.toFixed(1)}` : `Fare to here $${f.toFixed(1)}`;
  }
  return lang === 'tc' ? '點擊查看實時到站' : 'Tap for live arrivals';
}

export interface FareSummary {
  adult: string;
  concession: string;
  /** Optional pointer to an official fare table when no single fare exists. */
  noteUrl?: string;
  noteText?: string;
}

const ELDERLY_SCHEME_OPS = new Set(['KMB', 'LWB', 'CTB', 'NLB', 'GMB', 'RMB', 'MTRB']);

/** Fare shown once above the stop list. Never invents a concession value. */
export function getFareSummary(route: TransitRoute, lang: Lang): FareSummary | null {
  if (route.city && route.city !== 'hk') return null;
  const tc = lang === 'tc';
  const unknownAdult = tc ? '視乎行程' : 'Varies by trip';
  const unknownConc = tc ? '請向營辦商查詢' : 'Ask operator';
  if (route.operator === 'MTR' || route.operator === 'LRT') {
    const isMtr = route.operator === 'MTR';
    return {
      adult: unknownAdult,
      concession: tc ? '視乎行程及八達通類別' : 'Varies by trip and Octopus type',
      noteUrl: 'https://www.mtr.com.hk/en/customer/jp/index.php',
      noteText: tc
        ? (isMtr ? '車費按起訖站計算，請於港鐵行程及車費搜尋查看' : '車費按區間計算，請於港鐵行程及車費搜尋查看')
        : (isMtr ? 'Fare depends on the two stations; check it in the MTR journey and fare planner' : 'Fare depends on zones; check it in the MTR journey and fare planner'),
    };
  }
  if (route.operator === 'TRAM') {
    return { adult: '$3.3', concession: tc ? '$1.5 (長者/小童)' : '$1.5 (senior/child)' };
  }
  const base = route.fare ?? route.adultFare ?? (route.fares && route.fares.length ? route.fares[route.fares.length - 1] : null);
  const adult = base != null && Number.isFinite(base) ? `$${base.toFixed(1)}` : unknownAdult;
  const concession = ELDERLY_SCHEME_OPS.has(route.operator)
    ? tc
      ? '$2.0 (長者/合資格殘疾人士，2元乘車優惠)'
      : '$2.0 (Elderly / PwD, $2 Scheme)'
    : unknownConc;
  return { adult, concession };
}
