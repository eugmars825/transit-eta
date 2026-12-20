import type {
  CityId,
  OperatorCode,
  PlaceCandidate,
  PlanItinerary,
  PlanLeg,
  TransitRoute,
} from '../types/transit';
import { CITY_BY_ID } from './cities';
import { havMeters, type ReferenceStore } from './dataStore';
import { fetchRouteStopEta } from './liveEta';
import { sanitizeEnDisplay } from './i18n';
import { fetchExternalJson } from './storage';

const WALK_M_PER_MIN = 78;

export type PlannerModeFilter = 'bus' | 'minibus' | 'mtr' | 'lrt' | 'tram' | 'ferry';

function modeForOp(op: OperatorCode, cityMode?: PlannerModeFilter): PlannerModeFilter {
  if (cityMode) return cityMode;
  if (op === 'GMB' || op === 'RMB') return 'minibus';
  if (op === 'MTR' || op === 'SGMRT' || op === 'TPEMRT' || op === 'SELSUB') return 'mtr';
  if (op === 'LRT') return 'lrt';
  if (op === 'TRAM') return 'tram';
  if (op === 'FERRY') return 'ferry';
  return 'bus';
}

/** Instant synchronous autocomplete across local stops, stations, and quick corridor landmarks. */
/**
 * Fare for boarding a route at stop index i1, always a number or null. Bus routes carry a
 * per-stop numeric `fares` array; ferries carry a list of fare-table objects (first entry is
 * the adult ordinary single fare); some operators only have a flat `fare`.
 */
function legFare(r: any, i1: number): number | null {
  const num = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const fares = r?.fares;
  if (Array.isArray(fares) && fares.length) {
    const at = fares[i1];
    if (at != null && typeof at !== 'object') {
      const n = num(at);
      if (n != null) return n;
    }
    if (typeof fares[0] === 'object' && fares[0] && 'fare' in fares[0]) {
      const n = num((fares[0] as { fare: unknown }).fare);
      if (n != null) return n;
    }
  }
  return num(r?.fare) ?? num(r?.adultFare);
}

export function searchLocalPlaces(
  store: ReferenceStore,
  query: string,
  cityId: CityId = 'hk'
): PlaceCandidate[] {
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const q = query.trim();
  if (!q) return [];
  const low = q.toLowerCase();
  const out: PlaceCandidate[] = [];
  const seen = new Set<string>();

  // 1. MTR / core rail stations first
  for (const st of Object.values(store.mtrStations)) {
    if (st.lat == null || st.lng == null) continue;
    if (
      st.name_en.toLowerCase().includes(low) ||
      st.name_tc.toLowerCase().includes(low) ||
      st.code.toLowerCase() === low
    ) {
      const k = `mtr:${st.code}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push({
          id: k,
          name_en: `${st.name_en} MTR Station`,
          name_tc: `${st.name_tc}港鐵站`,
          sub_en: st.lines?.join(' / '),
          sub_tc: st.lines?.join(' / '),
          lat: st.lat,
          lng: st.lng,
          source: 'stop',
        });
      }
    }
    if (out.length >= 6) break;
  }

  // 2. City quick-corridor hubs & default origin
  const hubCands: PlaceCandidate[] = [cityCfg.defaultOrig];
  for (const qc of cityCfg.quickCorridors) {
    hubCands.push(qc.orig, qc.dest);
  }
  for (const hc of hubCands) {
    if (out.length >= 10) break;
    if (hc.name_en.toLowerCase().includes(low) || hc.name_tc.toLowerCase().includes(low)) {
      const k = `hub:${hc.name_en.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(hc);
    }
  }

  // 3. Physical stops across city
  for (const ps of store.physicalStops) {
    if (out.length >= 12) break;
    if (ps.name_en.toLowerCase().includes(low) || ps.name_tc.toLowerCase().includes(low)) {
      const k = `ps:${ps.name_en.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        id: ps.id,
        name_en: ps.name_en,
        name_tc: ps.name_tc,
        sub_en: ps.routeIds.length ? `${ps.routeIds.length} routes` : cityCfg.name_en,
        sub_tc: ps.routeIds.length ? `${ps.routeIds.length} 條路線` : cityCfg.name_tc,
        lat: ps.lat,
        lng: ps.lng,
        source: 'stop',
      });
    }
  }

  // 4. Fallback scan of allStopsById for non-HK or sparse physicalStops
  if (out.length < 10) {
    for (const st of store.allStopsById.values()) {
      if (out.length >= 12) break;
      if (!Number.isFinite(st.lat) || !Number.isFinite(st.lng)) continue;
      if (st.name_en.toLowerCase().includes(low) || st.name_tc.toLowerCase().includes(low)) {
        const k = `ps:${st.name_en.toLowerCase()}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({
          id: st.id,
          name_en: st.name_en,
          name_tc: st.name_tc || st.name_en,
          sub_en: cityCfg.name_en,
          sub_tc: cityCfg.name_tc,
          lat: st.lat,
          lng: st.lng,
          source: 'stop',
        });
      }
    }
  }

  return out.slice(0, 14);
}

/** Unified autocomplete across bundled/city stops/stations + fast OSM Nominatim/Photon scoped to active city */
export async function searchPlaces(
  store: ReferenceStore,
  query: string,
  cityId: CityId = 'hk'
): Promise<PlaceCandidate[]> {
  const cityCfg = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  const q = query.trim();
  if (!q) return [];
  const out = searchLocalPlaces(store, q, cityId);
  const seen = new Set(out.map((c) => `${c.name_en.toLowerCase()}:${c.lat.toFixed(3)},${c.lng.toFixed(3)}`));

  // OSM Nominatim scoped to city with short 2.5s timeout (fast Photon fallback only if needed)
  let nomOk = false;
  try {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '1',
      limit: '6',
      viewbox: cityCfg.viewbox,
      bounded: '1',
      countrycodes: cityCfg.countryCode,
    });
    const nom = await fetchExternalJson<Record<string, unknown>[]>(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { useProxy: false, timeoutMs: 2500 }
    );
    nomOk = true;
    for (const d of nom || []) {
      const lat = Number(d.lat);
      const lng = Number(d.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const dn = String(d.display_name || '');
      const first = dn.split(',')[0].trim();
      const k = `${first.toLowerCase()}:${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        id: `osm:${first}:${lat.toFixed(3)},${lng.toFixed(3)}`,
        name_en: cityId === 'hk' ? sanitizeEnDisplay(first, cityCfg.name_en) : first,
        name_tc: first,
        sub_en: cityId === 'hk' ? sanitizeEnDisplay(dn.split(',').slice(1, 3).join(', '), cityCfg.name_en) : dn.split(',').slice(1, 3).join(', '),
        sub_tc: dn.split(',').slice(1, 3).join(', '),
        lat,
        lng,
        source: 'osm',
      });
    }
  } catch {
    nomOk = false;
  }

  if (!nomOk && out.length < 4) {
    try {
      const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${cityCfg.center.lat}&lon=${cityCfg.center.lng}&limit=5`;
      const ph = await fetchExternalJson<{
        features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[];
      }>(pUrl, { timeoutMs: 2200 });
      const b = cityCfg.bounds;
      for (const f of ph?.features || []) {
        const [lng, lat] = f.geometry.coordinates;
        if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) continue;
        const nm = f.properties.name || q;
        const k = `${nm.toLowerCase()}:${lat.toFixed(3)},${lng.toFixed(3)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({
          id: `ph:${nm}:${lat.toFixed(3)}`,
          name_en: cityId === 'hk' ? sanitizeEnDisplay(nm, cityCfg.name_en) : nm,
          name_tc: nm,
          sub_en: cityId === 'hk' ? sanitizeEnDisplay(f.properties.district || f.properties.city, cityCfg.name_en) : (f.properties.district || f.properties.city || cityCfg.name_en),
          sub_tc: f.properties.district || f.properties.city || cityCfg.name_tc,
          lat,
          lng,
          source: 'osm',
        });
      }
    } catch {
      // ignore offline geocoder
    }
  }

  return out.slice(0, 14);
}

/** BFS shortest MTR multi-line path supporting 1+ rail transfers (e.g. TWL -> ISL -> EAL). */
function findMtrChain(
  store: ReferenceStore,
  startCode: string,
  endCode: string
): PlanLeg[] | null {
  if (startCode === endCode) return [];
  interface Edge {
    to: string;
    line: string;
  }
  const adj = new Map<string, Edge[]>();
  for (const ml of store.mtrLines) {
    const lists = ml.branches?.length ? ml.branches.map((b) => b.stations) : [ml.stations];
    for (const seq of lists) {
      for (let i = 0; i < seq.length - 1; i++) {
        const a = seq[i];
        const b = seq[i + 1];
        adj.set(a, [...(adj.get(a) || []), { to: b, line: ml.code }]);
        adj.set(b, [...(adj.get(b) || []), { to: a, line: ml.code }]);
      }
    }
  }

  // Dijkstra minimizing (stops + lineTransfer * 3)
  interface NodeState {
    code: string;
    line: string | null;
    cost: number;
    steps: { from: string; to: string; line: string }[];
  }
  const bestCost = new Map<string, number>();
  const queue: NodeState[] = [{ code: startCode, line: null, cost: 0, steps: [] }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    if (cur.code === endCode) {
      // Compress consecutive edges on same MTR line into legs
      const legs: PlanLeg[] = [];
      let segStart = 0;
      while (segStart < cur.steps.length) {
        const lc = cur.steps[segStart].line;
        let segEnd = segStart;
        while (segEnd + 1 < cur.steps.length && cur.steps[segEnd + 1].line === lc) {
          segEnd++;
        }
        const fromCode = cur.steps[segStart].from;
        const toCode = cur.steps[segEnd].to;
        const stA = store.mtrStations[fromCode];
        const stB = store.mtrStations[toCode];
        const ml = store.mtrLines.find((m) => m.code === lc);
        const hopCount = segEnd - segStart + 1;
        if (stA && stB && stA.lat != null && stA.lng != null && stB.lat != null && stB.lng != null) {
          legs.push({
            mode: 'mtr',
            operator: 'MTR',
            route: lc,
            routeId: `MTR|${lc}`,
            color: ml?.color,
            fromName_en: stA.name_en,
            fromName_tc: stA.name_tc,
            toName_en: stB.name_en,
            toName_tc: stB.name_tc,
            fromLat: stA.lat,
            fromLng: stA.lng,
            toLat: stB.lat,
            toLng: stB.lng,
            fromStopId: fromCode,
            toStopId: toCode,
            stopsCount: hopCount,
            minutes: Math.max(2, Math.round(hopCount * 2.2)),
            fare: null,
          });
        }
        segStart = segEnd + 1;
      }
      return legs;
    }

    const stateKey = `${cur.code}|${cur.line || ''}`;
    if ((bestCost.get(stateKey) ?? Infinity) < cur.cost) continue;
    bestCost.set(stateKey, cur.cost);

    for (const edge of adj.get(cur.code) || []) {
      const transferCost = cur.line && cur.line !== edge.line ? 3 : 0;
      const nextCost = cur.cost + 1 + transferCost;
      const nk = `${edge.to}|${edge.line}`;
      if (nextCost < (bestCost.get(nk) ?? Infinity)) {
        bestCost.set(nk, nextCost);
        queue.push({
          code: edge.to,
          line: edge.line,
          cost: nextCost,
          steps: [...cur.steps, { from: cur.code, to: edge.to, line: edge.line }],
        });
      }
    }
  }
  return null;
}

function getStopCoordOnRoute(store: ReferenceStore, r: TransitRoute, stopId: string) {
  return store.stopsByOp[r.operator]?.[stopId] || store.allStopsById.get(stopId) || null;
}

/** Multi-modal planner supporting direct, 1-transfer, AND Bus -> MTR -> MTR chaining! */
export function computeMultiModalPlans(
  store: ReferenceStore,
  params: {
    origLat: number;
    origLng: number;
    destLat: number;
    destLng: number;
    allowedModes: Set<PlannerModeFilter>;
    sortBy: 'fastest' | 'transfers' | 'walk';
  }
): PlanItinerary[] {
  const { origLat, origLng, destLat, destLng, allowedModes, sortBy } = params;

  const buildLegFromRoute = (
    r: TransitRoute,
    i1: number,
    i2: number
  ): PlanLeg | null => {
    const s1 = getStopCoordOnRoute(store, r, r.stops[i1]);
    const s2 = getStopCoordOnRoute(store, r, r.stops[i2]);
    if (!s1 || !s2) return null;
    const count = i2 - i1;
    const dist = havMeters(s1.lat, s1.lng, s2.lat, s2.lng);
    const estMin =
      r.operator === 'FERRY'
        ? Math.max(12, Math.round(dist / 380))
        : r.operator === 'TRAM'
        ? Math.max(5, Math.round(count * 1.9))
        : Math.max(4, Math.round(count * 2.1 + dist / 950));
    const fare = legFare(r, i1);
    return {
      mode: modeForOp(r.operator),
      operator: r.operator,
      route: r.route,
      routeId: r.id,
      color: r.color,
      fromName_en: s1.name_en,
      fromName_tc: s1.name_tc,
      toName_en: s2.name_en,
      toName_tc: s2.name_tc,
      fromLat: s1.lat,
      fromLng: s1.lng,
      toLat: s2.lat,
      toLng: s2.lng,
      fromStopId: s1.id,
      toStopId: s2.id,
      stopsCount: count,
      minutes: estMin,
      fare,
    };
  };

  const runPass = (walkLimitM: number): PlanItinerary[] => {
    const passResults: PlanItinerary[] = [];
    const seenSig = new Set<string>();

    // Candidate routes near origin & destination
    const origRouteHits = new Map<string, { idx: number; dist: number; prio: number }>();
    const destRouteHits = new Map<string, { idx: number; dist: number; prio: number }>();

    for (const r of store.routes) {
      if (r.operator === 'MTR' || r.operator === 'RMB') continue;
      const cityMode =
        r.cityMode && r.cityMode !== 'recent' && r.cityMode !== 'all'
          ? (r.cityMode as PlannerModeFilter)
          : undefined;
      const m = modeForOp(r.operator, cityMode);
      if (!allowedModes.has(m)) continue;
      const maxR =
        r.operator === 'FERRY' || m === 'ferry'
          ? Math.max(walkLimitM, 1200)
          : m === 'mtr'
          ? Math.max(walkLimitM, 1000)
          : walkLimitM;
      const prio = m === 'mtr' ? 0 : m === 'tram' || m === 'lrt' ? 1 : m === 'ferry' ? 2 : 3;
      let bestO: { idx: number; dist: number; prio: number } | null = null;
      let bestD: { idx: number; dist: number; prio: number } | null = null;
      for (let i = 0; i < r.stops.length; i++) {
        const st = getStopCoordOnRoute(store, r, r.stops[i]);
        if (!st) continue;
        const doM = havMeters(origLat, origLng, st.lat, st.lng);
        if (doM <= maxR && (!bestO || doM < bestO.dist)) bestO = { idx: i, dist: doM, prio };
        const ddM = havMeters(destLat, destLng, st.lat, st.lng);
        if (ddM <= maxR && (!bestD || ddM < bestD.dist)) bestD = { idx: i, dist: ddM, prio };
      }
      if (bestO) origRouteHits.set(r.id, bestO);
      if (bestD) destRouteHits.set(r.id, bestD);
    }

    // 1. Direct single-route options across Bus, Minibus, LRT, Tram, Ferry, and international rail
    for (const [rid, oHit] of origRouteHits.entries()) {
      const dHit = destRouteHits.get(rid);
      if (!dHit || dHit.idx <= oHit.idx) continue;
      const r = store.routesById.get(rid);
      if (!r) continue;
      const leg = buildLegFromRoute(r, oHit.idx, dHit.idx);
      if (!leg) continue;
      const walkM = Math.round(oHit.dist + dHit.dist);
      const walkMin = Math.max(1, Math.round(walkM / WALK_M_PER_MIN));
      const sig = `D:${r.route}:${leg.fromStopId}->${leg.toStopId}`;
      if (seenSig.has(sig)) continue;
      seenSig.add(sig);
      passResults.push({
        id: sig,
        legs: [leg],
        totalMinutes: leg.minutes + walkMin,
        walkMeters: walkM,
        transfers: 0,
        totalFare: leg.fare ?? null,
        firstEtaMinutes: null,
      });
    }

    // Nearest HK MTR stations to origin & destination (<= 1100m)
    const mtrNearOrig = Object.values(store.mtrStations)
      .filter((s) => s.lat != null && s.lng != null)
      .map((s) => ({ s, dist: havMeters(origLat, origLng, s.lat!, s.lng!) }))
      .filter((x) => x.dist <= 1100)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3);

    const mtrNearDest = Object.values(store.mtrStations)
      .filter((s) => s.lat != null && s.lng != null)
      .map((s) => ({ s, dist: havMeters(destLat, destLng, s.lat!, s.lng!) }))
      .filter((x) => x.dist <= 1100)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3);

    // 2. Direct / Multi-line HK MTR journeys (MTR or MTR -> MTR)
    if (allowedModes.has('mtr')) {
      for (const oMtr of mtrNearOrig) {
        for (const dMtr of mtrNearDest) {
          if (oMtr.s.code === dMtr.s.code) continue;
          const mtrLegs = findMtrChain(store, oMtr.s.code, dMtr.s.code);
          if (!mtrLegs || mtrLegs.length === 0) continue;
          const rideMin = mtrLegs.reduce((acc, l) => acc + l.minutes, 0) + (mtrLegs.length - 1) * 3;
          const walkM = Math.round(oMtr.dist + dMtr.dist);
          const totalMin = rideMin + Math.round(walkM / WALK_M_PER_MIN);
          const sig = `MTR:${mtrLegs.map((l) => `${l.route}:${l.fromStopId}-${l.toStopId}`).join('>')}`;
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          passResults.push({
            id: sig,
            legs: mtrLegs,
            totalMinutes: totalMin,
            walkMeters: walkM,
            transfers: Math.max(0, mtrLegs.length - 1),
            totalFare: null,
            firstEtaMinutes: null,
          });
        }
      }
    }

    // 3. Chained Bus/Minibus/LRT/Tram -> MTR -> MTR (supports 2+ rail hops!)
    if (allowedModes.has('mtr') && mtrNearDest.length > 0) {
      const destMtr = mtrNearDest[0];
      const allMtrList = Object.values(store.mtrStations).filter((s) => s.lat != null && s.lng != null);
      let busToMtrCount = 0;
      for (const [rid, oHit] of origRouteHits.entries()) {
        if (busToMtrCount >= 18) break;
        const r = store.routesById.get(rid);
        if (!r) continue;
        let bestTransfer: { stopIdx: number; mtrCode: string; xferDist: number } | null = null;
        for (let i = oHit.idx + 1; i < r.stops.length; i++) {
          const st = getStopCoordOnRoute(store, r, r.stops[i]);
          if (!st) continue;
          for (const ms of allMtrList) {
            if (ms.code === destMtr.s.code) continue;
            const d = havMeters(st.lat, st.lng, ms.lat!, ms.lng!);
            if (d <= 260 && (!bestTransfer || d < bestTransfer.xferDist)) {
              bestTransfer = { stopIdx: i, mtrCode: ms.code, xferDist: d };
            }
          }
          if (bestTransfer && bestTransfer.xferDist < 110) break;
        }
        if (!bestTransfer) continue;
        const firstLeg = buildLegFromRoute(r, oHit.idx, bestTransfer.stopIdx);
        if (!firstLeg) continue;
        const mtrLegs = findMtrChain(store, bestTransfer.mtrCode, destMtr.s.code);
        if (!mtrLegs || mtrLegs.length === 0) continue;

        const legs = [firstLeg, ...mtrLegs];
        const walkM = Math.round(oHit.dist + bestTransfer.xferDist + destMtr.dist);
        const rideMin = legs.reduce((acc, l) => acc + l.minutes, 0) + legs.length * 3;
        const sig = `BM:${r.route}>${mtrLegs.map((l) => l.route).join('>')}:${destMtr.s.code}`;
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        busToMtrCount++;
        passResults.push({
          id: sig,
          legs,
          totalMinutes: rideMin + Math.round(walkM / WALK_M_PER_MIN),
          walkMeters: walkM,
          transfers: legs.length - 1,
          totalFare: firstLeg.fare ?? null,
          firstEtaMinutes: null,
        });
      }
    }

    // 4. Chained MTR (-> MTR) -> Bus/Minibus/LRT/Tram
    if (allowedModes.has('mtr') && mtrNearOrig.length > 0) {
      const origMtr = mtrNearOrig[0];
      const allMtrList = Object.values(store.mtrStations).filter((s) => s.lat != null && s.lng != null);
      let mtrToBusCount = 0;
      for (const [rid, dHit] of destRouteHits.entries()) {
        if (mtrToBusCount >= 14) break;
        const r = store.routesById.get(rid);
        if (!r) continue;
        let bestBoard: { stopIdx: number; mtrCode: string; xferDist: number } | null = null;
        for (let i = 0; i < dHit.idx; i++) {
          const st = getStopCoordOnRoute(store, r, r.stops[i]);
          if (!st) continue;
          for (const ms of allMtrList) {
            if (ms.code === origMtr.s.code) continue;
            const d = havMeters(st.lat, st.lng, ms.lat!, ms.lng!);
            if (d <= 260 && (!bestBoard || d < bestBoard.xferDist)) {
              bestBoard = { stopIdx: i, mtrCode: ms.code, xferDist: d };
            }
          }
        }
        if (!bestBoard) continue;
        const mtrLegs = findMtrChain(store, origMtr.s.code, bestBoard.mtrCode);
        if (!mtrLegs || mtrLegs.length === 0) continue;
        const lastLeg = buildLegFromRoute(r, bestBoard.stopIdx, dHit.idx);
        if (!lastLeg) continue;

        const legs = [...mtrLegs, lastLeg];
        const walkM = Math.round(origMtr.dist + bestBoard.xferDist + dHit.dist);
        const rideMin = legs.reduce((acc, l) => acc + l.minutes, 0) + legs.length * 3;
        const sig = `MB:${mtrLegs.map((l) => l.route).join('>')}>${r.route}`;
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        mtrToBusCount++;
        passResults.push({
          id: sig,
          legs,
          totalMinutes: rideMin + Math.round(walkM / WALK_M_PER_MIN),
          walkMeters: walkM,
          transfers: legs.length - 1,
          totalFare: lastLeg.fare ?? null,
          firstEtaMinutes: null,
        });
      }
    }

    // 5. 1-Transfer Route1 -> Route2 (rail prioritized; exact stop scan for lines <= 45 stops)
    if (passResults.filter((r) => r.transfers === 0).length < 4) {
      const sortHit = (a: [string, { dist: number; prio: number }], b: [string, { dist: number; prio: number }]) =>
        a[1].prio !== b[1].prio ? a[1].prio - b[1].prio : a[1].dist - b[1].dist;
      const origSample = Array.from(origRouteHits.entries()).sort(sortHit).slice(0, 36);
      const destSample = Array.from(destRouteHits.entries()).sort(sortHit).slice(0, 36);
      let xferCount = 0;
      for (const [rid1, oHit] of origSample) {
        if (xferCount >= 12) break;
        const r1 = store.routesById.get(rid1);
        if (!r1) continue;
        const step1 = r1.stops.length <= 45 ? 1 : 2;
        for (const [rid2, dHit] of destSample) {
          if (rid1 === rid2) continue;
          const r2 = store.routesById.get(rid2);
          if (!r2) continue;
          const step2 = r2.stops.length <= 45 ? 1 : 2;
          let match: { i1: number; i2: number; dist: number } | null = null;
          for (let i1 = oHit.idx + 1; i1 < r1.stops.length; i1 += step1) {
            const s1 = getStopCoordOnRoute(store, r1, r1.stops[i1]);
            if (!s1) continue;
            for (let i2 = 0; i2 < dHit.idx; i2 += step2) {
              const s2 = getStopCoordOnRoute(store, r2, r2.stops[i2]);
              if (!s2) continue;
              const d = havMeters(s1.lat, s1.lng, s2.lat, s2.lng);
              if (d <= 320 && (!match || d < match.dist)) {
                match = { i1, i2, dist: d };
              }
            }
            if (match && match.dist < 90) break;
          }
          if (!match) continue;
          const l1 = buildLegFromRoute(r1, oHit.idx, match.i1);
          const l2 = buildLegFromRoute(r2, match.i2, dHit.idx);
          if (!l1 || !l2) continue;
          const walkM = Math.round(oHit.dist + match.dist + dHit.dist);
          const sig = `BB:${r1.route}>${r2.route}`;
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          xferCount++;
          passResults.push({
            id: sig,
            legs: [l1, l2],
            totalMinutes: l1.minutes + l2.minutes + 5 + Math.round(walkM / WALK_M_PER_MIN),
            walkMeters: walkM,
            transfers: 1,
            totalFare: l1.fare != null && l2.fare != null ? Number((Number(l1.fare) + Number(l2.fare)).toFixed(1)) : l1.fare ?? l2.fare ?? null,
            firstEtaMinutes: null,
          });
        }
      }
    }

    return passResults;
  };

  let results = runPass(720);
  if (results.length === 0) {
    results = runPass(1500);
  }
  if (results.length === 0) {
    const directDist = havMeters(origLat, origLng, destLat, destLng);
    if (directDist <= 2000) {
      results = [
        {
          id: `WALK:${Math.round(directDist)}`,
          legs: [
            {
              mode: 'bus',
              route: 'Walk',
              fromName_en: 'Origin',
              fromName_tc: '起點',
              toName_en: 'Destination',
              toName_tc: '終點',
              fromLat: origLat,
              fromLng: origLng,
              toLat: destLat,
              toLng: destLng,
              stopsCount: 0,
              minutes: Math.max(1, Math.round(directDist / WALK_M_PER_MIN)),
              fare: 0,
            },
          ],
          totalMinutes: Math.max(1, Math.round(directDist / WALK_M_PER_MIN)),
          walkMeters: Math.round(directDist),
          transfers: 0,
          totalFare: 0,
          firstEtaMinutes: null,
        },
      ];
    }
  }

  results.sort((a, b) => {
    if (sortBy === 'transfers') {
      if (a.transfers !== b.transfers) return a.transfers - b.transfers;
      return a.totalMinutes - b.totalMinutes;
    }
    if (sortBy === 'walk') {
      if (a.walkMeters !== b.walkMeters) return a.walkMeters - b.walkMeters;
      return a.totalMinutes - b.totalMinutes;
    }
    // Fastest (slight 2-min bias for direct)
    const sa = a.totalMinutes + a.transfers * 2;
    const sb = b.totalMinutes + b.transfers * 2;
    return sa - sb;
  });

  return results.slice(0, 18);
}

/** Hydrate first-leg live ETA for top itineraries (bounded 3.5s per leg). */
export async function hydratePlanLiveEtas(
  store: ReferenceStore,
  itineraries: PlanItinerary[]
): Promise<PlanItinerary[]> {
  const top = itineraries.slice(0, 8);
  const timeoutGuard = <T>(p: Promise<T>, fallback: T, ms = 3500): Promise<T> =>
    Promise.race([
      p.catch(() => fallback),
      new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);

  const enriched = await Promise.all(
    top.map(async (it) => {
      const leg = it.legs[0];
      if (!leg || !leg.routeId || !leg.fromStopId) return it;
      const r = store.routesById.get(leg.routeId);
      if (!r) return it;
      const seqIdx = Math.max(0, r.stops.indexOf(leg.fromStopId));
      const res = await timeoutGuard(fetchRouteStopEta(store, r, leg.fromStopId, seqIdx), { items: [] }, 3500);
      const first = res.items.find((e) => e.minutes != null);
      if (!first) return it;
      return {
        ...it,
        firstEtaMinutes: first.minutes,
        firstEtaKind: first.kind,
        legs: it.legs.map((l, idx) =>
          idx === 0 ? { ...l, liveEtaMinutes: first.minutes, liveEtaKind: first.kind } : l
        ),
      };
    })
  );
  const rest = itineraries.slice(8);
  const merged = [...enriched, ...rest];
  merged.sort((a, b) => {
    const aWait = a.firstEtaMinutes ?? 6;
    const bWait = b.firstEtaMinutes ?? 6;
    return a.totalMinutes + aWait - (b.totalMinutes + bWait);
  });
  return merged;
}
