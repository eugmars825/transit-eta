import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleCityRoutes, handleCityRouteStops } from '../server/cityProviders.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'data', 'cities');
fs.mkdirSync(OUT_DIR, { recursive: true });

const REQUIRED_MODES = {
  lon: ['bus', 'mtr', 'lrt', 'tram', 'ferry'],
  sg: ['bus', 'mtr'],
  tpe: ['bus', 'mtr'],
  sel: ['bus', 'mtr'],
  syd: ['bus', 'mtr', 'tram', 'ferry'],
  mel: ['bus', 'mtr', 'tram'],
};

const CITY_BOUNDS = {
  lon: { minLat: 51.2, maxLat: 51.75, minLng: -0.6, maxLng: 0.4 },
  sg: { minLat: 1.15, maxLat: 1.5, minLng: 103.55, maxLng: 104.12 },
  tpe: { minLat: 24.85, maxLat: 25.32, minLng: 121.2, maxLng: 121.85 },
  sel: { minLat: 37.2, maxLat: 37.85, minLng: 126.4, maxLng: 127.3 },
  syd: { minLat: -34.65, maxLat: -32.8, minLng: 150.15, maxLng: 151.6 },
  mel: { minLat: -38.6, maxLat: -37.35, minLng: 144.2, maxLng: 145.8 },
};

function roundCoord(n) {
  return Number(Number(n).toFixed(5));
}

function compareSimple(a, b) {
  const na = Number(String(a.route || '').replace(/[^\d]/g, '')) || 99999;
  const nb = Number(String(b.route || '').replace(/[^\d]/g, '')) || 99999;
  if (na !== nb) return na - nb;
  return String(a.route || '').localeCompare(String(b.route || ''));
}

function isInCityBounds(cityId, lat, lng) {
  const b = CITY_BOUNDS[cityId];
  if (!b) return Number.isFinite(lat) && Number.isFinite(lng);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= b.minLat &&
    lat <= b.maxLat &&
    lng >= b.minLng &&
    lng <= b.maxLng
  );
}

function havMeters(lat1, lng1, lat2, lng2) {
  const dy = (lat2 - lat1) * 110735;
  const dx = (lng2 - lng1) * 102975;
  return Math.hypot(dx, dy);
}

function isRouteGeometryValid(cityId, route, stopMap) {
  const sids = route.stops || [];
  if (sids.length < 2) return false;
  if (sids.some((sid) => String(sid).includes(':SYN:'))) return false;
  const pts = [];
  for (const sid of sids) {
    const st = stopMap[sid];
    if (!st || !isInCityBounds(cityId, st.lat, st.lng)) return false;
    pts.push(st);
  }
  const first = pts[0];
  let maxSpread = 0;
  for (const pt of pts) {
    const d = havMeters(first.lat, first.lng, pt.lat, pt.lng);
    if (d > maxSpread) maxSpread = d;
  }
  return maxSpread >= 15;
}

async function hydrateRouteList(cityId, candidates, targetSuccessCount, allStops, concurrency = 8) {
  const validated = [];
  const existingStops = {};
  for (const [k, v] of Object.entries(allStops)) existingStops[k] = v;

  let cursor = 0;
  async function hydrateOne(r) {
    const existingIds = (r.stops || []).filter((sid) => Boolean(existingStops[sid]));
    if (existingIds.length >= 2) {
      const candidate = { ...r, stops: existingIds, stopsLoaded: true };
      if (isRouteGeometryValid(cityId, candidate, existingStops)) {
        return candidate;
      }
    }
    try {
      const res = await handleCityRouteStops({
        city: cityId,
        routeId: r.id,
        externalLineId: r.externalLineId || '',
        externalTripId: r.externalTripId || '',
        dir: r.directionName || 'outbound',
        goBack: r.goBack || '0',
      });
      const stops = (res?.stops || []).filter((st) => isInCityBounds(cityId, Number(st.lat), Number(st.lng)));
      if (stops.length < 2) return null;
      const cleanIds = [];
      for (const st of stops) {
        const sid = String(st.id);
        cleanIds.push(sid);
        if (!allStops[sid]) {
          allStops[sid] = {
            id: sid,
            ...(st.code ? { code: String(st.code) } : {}),
            name_en: String(st.name_en || sid),
            name_tc: String(st.name_tc || st.name_en || sid),
            lat: roundCoord(st.lat),
            lng: roundCoord(st.lng),
          };
        }
      }
      const hydrated = {
        ...r,
        stops: cleanIds,
        stopsLoaded: true,
      };
      return isRouteGeometryValid(cityId, hydrated, allStops) ? hydrated : null;
    } catch {
      return null;
    }
  }

  while (cursor < candidates.length && validated.length < targetSuccessCount) {
    const batch = candidates.slice(cursor, cursor + concurrency);
    cursor += batch.length;
    const resList = await Promise.all(batch.map((r) => hydrateOne(r)));
    for (const item of resList) {
      if (item && validated.length < targetSuccessCount) {
        validated.push(item);
      }
    }
  }
  return validated;
}

function buildPhysicalStops(routes, stopsMap, maxCount = 280) {
  const byId = new Map();
  for (const r of routes) {
    for (const sid of r.stops || []) {
      const st = stopsMap[sid];
      if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) continue;
      let ps = byId.get(sid);
      if (!ps) {
        ps = {
          id: sid,
          name_en: st.name_en,
          name_tc: st.name_tc || st.name_en,
          lat: roundCoord(st.lat),
          lng: roundCoord(st.lng),
          modes: new Set(),
          stopRefs: [{ op: r.operator, stopId: sid }],
          routeIds: [],
        };
        byId.set(sid, ps);
      }
      if (r.cityMode) ps.modes.add(r.cityMode);
      if (ps.routeIds.length < 16 && !ps.routeIds.includes(r.id)) {
        ps.routeIds.push(r.id);
      }
    }
  }
  return Array.from(byId.values())
    .slice(0, maxCount)
    .map((ps) => ({ ...ps, modes: Array.from(ps.modes) }));
}

async function buildCitySnapshot(cityId) {
  console.log(`\n[${cityId}] Fetching full city feed & hydrating 100% real stops...`);
  const payload = await handleCityRoutes({ city: cityId });
  const rawRoutes = payload.routes || [];
  const rawStops = {};
  for (const [k, st] of Object.entries(payload.stops || {})) {
    if (st && isInCityBounds(cityId, Number(st.lat), Number(st.lng))) {
      rawStops[k] = {
        ...st,
        lat: roundCoord(st.lat),
        lng: roundCoord(st.lng),
      };
    }
  }

  let nonBusCandidates = rawRoutes.filter((r) => r.cityMode && r.cityMode !== 'bus');
  let busCandidates = rawRoutes.filter((r) => !r.cityMode || r.cityMode === 'bus');

  if (cityId === 'lon') {
    nonBusCandidates = nonBusCandidates.filter(
      (r, idx, arr) =>
        r.cityMode !== 'bus' &&
        (r.directionName === 'outbound' || !arr.some((x) => x.externalLineId === r.externalLineId && x.directionName === 'outbound'))
    );
    busCandidates = busCandidates.filter((r) => r.directionName === 'outbound').sort(compareSimple);
  } else if (cityId === 'tpe') {
    const tpePriority = ['307', '299', '265', '617', '232', '262', '604', '212', '220', '310', '651'];
    busCandidates = busCandidates
      .filter((r) => !String(r.externalLineId || '').startsWith('NTPC:'))
      .sort((a, b) => {
        const ia = tpePriority.indexOf(String(a.route));
        const ib = tpePriority.indexOf(String(b.route));
        const pa = ia >= 0 ? ia : 999;
        const pb = ib >= 0 ? ib : 999;
        if (pa !== pb) return pa - pb;
        return compareSimple(a, b);
      });
  } else {
    busCandidates.sort(compareSimple);
  }

  const allStopsPool = { ...rawStops };
  const nonBusRoutes = await hydrateRouteList(
    cityId,
    nonBusCandidates,
    nonBusCandidates.length,
    allStopsPool,
    8
  );

  const busTarget =
    cityId === 'lon' ? 50 : cityId === 'sg' ? 80 : cityId === 'tpe' ? 140 : cityId === 'sel' ? 80 : 60;
  const busPoolSlice =
    cityId === 'sg' || cityId === 'tpe'
      ? busCandidates.slice(0, busTarget + 40)
      : busCandidates.slice(0, busTarget * 3);
  const busRoutes = await hydrateRouteList(cityId, busPoolSlice, busTarget, allStopsPool, 8);

  // Deduplicate identical (route + stops) corridors
  const dedupedRoutes = [];
  const seenStopSigs = new Set();
  const seenCoordSigs = new Set();
  for (const r of [...nonBusRoutes, ...busRoutes]) {
    if (!isRouteGeometryValid(cityId, r, allStopsPool)) continue;
    const stopSig = `${r.cityMode}|${r.route}|${r.stops.join(',')}`;
    if (seenStopSigs.has(stopSig)) continue;
    const coordSig = `${r.cityMode}|${r.route}|${r.stops
      .map((sid) => `${allStopsPool[sid].lat},${allStopsPool[sid].lng}`)
      .join('>')}`;
    if (seenCoordSigs.has(coordSig)) continue;
    seenStopSigs.add(stopSig);
    seenCoordSigs.add(coordSig);
    dedupedRoutes.push(r);
  }

  // Keep only stops referenced by surviving valid routes
  const usedStops = {};
  for (const r of dedupedRoutes) {
    for (const sid of r.stops) {
      usedStops[sid] = allStopsPool[sid];
    }
  }

  const physicalStops = buildPhysicalStops(dedupedRoutes, usedStops, 280);
  const modeCounts = {};
  for (const r of dedupedRoutes) {
    const m = r.cityMode || 'bus';
    modeCounts[m] = (modeCounts[m] || 0) + 1;
  }
  for (const reqMode of REQUIRED_MODES[cityId] || []) {
    if (!modeCounts[reqMode] || modeCounts[reqMode] <= 0) {
      throw new Error(`Snapshot ${cityId} missing required mode ${reqMode}: ${JSON.stringify(modeCounts)}`);
    }
  }

  const outObj = {
    city: cityId,
    generatedAt: new Date().toISOString(),
    routes: dedupedRoutes,
    stops: usedStops,
    physicalStops,
  };
  const outPath = path.join(OUT_DIR, `${cityId}.json`);
  const jsonText = JSON.stringify(outObj);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const kb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
  console.log(
    `[${cityId}] Wrote ${path.basename(outPath)} (${kb} KB): ${dedupedRoutes.length} real routes, ${Object.keys(usedStops).length} stops, modes=${JSON.stringify(modeCounts)}`
  );
  return Buffer.byteLength(jsonText, 'utf8');
}

async function main() {
  let totalBytes = 0;
  for (const cid of ['lon', 'sg', 'tpe', 'sel', 'syd', 'mel']) {
    totalBytes += await buildCitySnapshot(cid);
  }
  console.log(`\nTotal real multi-city snapshots size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
