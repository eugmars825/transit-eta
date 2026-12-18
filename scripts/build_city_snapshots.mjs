import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getNtpcStopsBulk, handleCityRoutes, handleCityRouteStops } from '../server/cityProviders.mjs';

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

function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded.length;
  while (index < len) {
    let shift = 0;
    let result = 0;
    let b;
    do {
      if (index >= len) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      if (index >= len) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    const ptLat = lat / 1e5;
    const ptLng = lng / 1e5;
    if (Number.isFinite(ptLat) && Number.isFinite(ptLng)) {
      points.push([roundCoord(ptLat), roundCoord(ptLng)]);
    }
  }
  return points;
}

function encodePolyline(points) {
  let lastLat = 0;
  let lastLng = 0;
  let out = '';
  const encVal = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    s += String.fromCharCode(n + 63);
    return s;
  };
  for (const [ptLat, ptLng] of points) {
    const iLat = Math.round(ptLat * 1e5);
    const iLng = Math.round(ptLng * 1e5);
    out += encVal(iLat - lastLat);
    out += encVal(iLng - lastLng);
    lastLat = iLat;
    lastLng = iLng;
  }
  return out;
}

function isPolylineAlignedWithStops(polyline, stops, maxErrMeters = 750) {
  if (!Array.isArray(polyline) || polyline.length < 2 || !Array.isArray(stops) || stops.length < 2) {
    return false;
  }
  const sampleIdxs = Array.from(new Set([0, Math.floor(stops.length / 2), stops.length - 1]));
  for (const idx of sampleIdxs) {
    const st = stops[idx];
    if (!st) continue;
    let best = Infinity;
    for (let i = 0; i < polyline.length; i++) {
      const d = havMeters(st.lat, st.lng, polyline[i][0], polyline[i][1]);
      if (d < best) best = d;
      if (best <= maxErrMeters) break;
    }
    if (best > maxErrMeters) return false;
  }
  return true;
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

async function hydrateRouteList(
  cityId,
  candidates,
  allStops,
  shapesById,
  { concurrency = 8, maxTrips = 3, ntpcStopsByRouteDir = null } = {}
) {
  const validated = [];
  let cursor = 0;

  async function hydrateOne(r) {
    // 1. Pre-hydrated routes (SG, TPE MRT, SEL Subway, etc.)
    const existingIds = (r.stops || []).filter((sid) => Boolean(allStops[sid]));
    if (existingIds.length >= 2) {
      const candidate = { ...r, stops: existingIds, stopsLoaded: true };
      if (isRouteGeometryValid(cityId, candidate, allStops)) {
        return candidate;
      }
    }

    // 2. Bulk NTPC lookup for TPE snapshot without individual network calls
    if (cityId === 'tpe' && ntpcStopsByRouteDir && String(r.externalLineId || '').startsWith('NTPC:')) {
      const gb = String(r.goBack || '0');
      const list =
        ntpcStopsByRouteDir.get(`${r.externalLineId}|${gb}`) ||
        ntpcStopsByRouteDir.get(`${r.externalLineId}|${gb === '0' ? '1' : '0'}`) ||
        [];
      if (list.length >= 2) {
        const sorted = [...list].sort((a, b) => a.seqNo - b.seqNo);
        const cleanIds = [];
        for (const item of sorted) {
          const st = item.stop;
          if (!isInCityBounds(cityId, st.lat, st.lng)) continue;
          cleanIds.push(st.id);
          if (!allStops[st.id]) allStops[st.id] = st;
        }
        const cand = { ...r, stops: cleanIds, stopsLoaded: true };
        if (isRouteGeometryValid(cityId, cand, allStops)) return cand;
      }
      return null;
    }

    const attempts = cityId === 'syd' || cityId === 'mel' ? 1 : 2;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const res = await handleCityRouteStops({
          city: cityId,
          routeId: r.id,
          externalLineId: r.externalLineId || '',
          externalTripId: r.externalTripId || '',
          dir: r.directionName || 'outbound',
          goBack: r.goBack || '0',
          maxTrips,
        });
        const stops = (res?.stops || []).filter((st) => isInCityBounds(cityId, Number(st.lat), Number(st.lng)));
        if (stops.length < 2) return null;
        const cleanIds = [];
        const pts = [];
        for (const st of stops) {
          const sid = String(st.id);
          const lat = roundCoord(st.lat);
          const lng = roundCoord(st.lng);
          cleanIds.push(sid);
          pts.push({ lat, lng });
          if (!allStops[sid]) {
            allStops[sid] = {
              id: sid,
              ...(st.code ? { code: String(st.code) } : {}),
              name_en: String(st.name_en || sid),
              name_tc: String(st.name_tc || st.name_en || sid),
              lat,
              lng,
            };
          }
        }
        const hydrated = {
          ...r,
          stops: cleanIds,
          stopsLoaded: true,
        };
        if (!isRouteGeometryValid(cityId, hydrated, allStops)) return null;

        let shapeEnc = res?.shapeEnc ? String(res.shapeEnc) : '';
        let decoded = shapeEnc ? decodePolyline(shapeEnc) : Array.isArray(res?.polyline) ? res.polyline : [];
        if (decoded.length >= 2) {
          const maxErr = r.cityMode === 'mtr' || r.cityMode === 'ferry' ? 950 : 650;
          if (isPolylineAlignedWithStops(decoded, pts, maxErr)) {
            if (!shapeEnc) shapeEnc = encodePolyline(decoded);
            if (shapeEnc) shapesById[r.id] = shapeEnc;
          }
        }
        return hydrated;
      } catch {
        // retry once on transient error
      }
    }
    return null;
  }

  let done = 0;
  const total = candidates.length;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, async () => {
    while (cursor < total) {
      const idx = cursor++;
      const res = await hydrateOne(candidates[idx]);
      if (res) validated.push(res);
      done++;
      if (done % 150 === 0 || done === total) {
        process.stdout.write(`  [${cityId}] hydrated ${done}/${total} (kept ${validated.length})...\n`);
      }
    }
  });
  await Promise.all(workers);
  return validated;
}

function buildPhysicalStops(routes, stopsMap, maxCount = 600) {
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
      if (ps.routeIds.length < 24 && !ps.routeIds.includes(r.id)) {
        ps.routeIds.push(r.id);
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.routeIds.length - a.routeIds.length)
    .slice(0, maxCount)
    .map((ps) => ({ ...ps, modes: Array.from(ps.modes) }));
}

async function buildCitySnapshot(cityId) {
  console.log(`\n=== [${cityId}] Building full-network snapshot ===`);
  const payload = await handleCityRoutes({ city: cityId });
  const rawRoutes = payload.routes || [];
  const allStopsPool = {};
  for (const [k, st] of Object.entries(payload.stops || {})) {
    if (st && isInCityBounds(cityId, Number(st.lat), Number(st.lng))) {
      allStopsPool[k] = {
        ...st,
        lat: roundCoord(st.lat),
        lng: roundCoord(st.lng),
      };
    }
  }

  let nonBusCandidates = rawRoutes.filter((r) => r.cityMode && r.cityMode !== 'bus');
  let busCandidates = rawRoutes.filter((r) => !r.cityMode || r.cityMode === 'bus');
  let ntpcStopsByRouteDir = null;

  if (cityId === 'lon') {
    nonBusCandidates = nonBusCandidates.filter(
      (r, _, arr) =>
        r.directionName === 'outbound' || !arr.some((x) => x.externalLineId === r.externalLineId && x.directionName === 'outbound')
    );
    busCandidates = busCandidates
      .filter((r) => r.directionName === 'outbound')
      .sort(compareSimple)
      .slice(0, 80);
  } else if (cityId === 'tpe') {
    ntpcStopsByRouteDir = await getNtpcStopsBulk();
    busCandidates.sort(compareSimple);
  } else {
    busCandidates.sort(compareSimple);
  }

  const shapesById = {};
  const isAu = cityId === 'syd' || cityId === 'mel';
  const nonBusRoutes = await hydrateRouteList(cityId, nonBusCandidates, allStopsPool, shapesById, {
    concurrency: isAu ? 18 : 10,
    maxTrips: 3,
    ntpcStopsByRouteDir,
  });

  const busRoutes = await hydrateRouteList(cityId, busCandidates, allStopsPool, shapesById, {
    concurrency: isAu ? 24 : cityId === 'sel' ? 14 : 10,
    maxTrips: 1,
    ntpcStopsByRouteDir,
  });

  // Deduplicate identical (mode + routeNo + stops) corridors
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
    dedupedRoutes.push({
      id: r.id,
      operator: r.operator,
      city: r.city,
      cityMode: r.cityMode,
      ...(r.externalLineId ? { externalLineId: r.externalLineId } : {}),
      ...(r.directionName ? { directionName: r.directionName } : {}),
      ...(r.bound ? { bound: r.bound } : {}),
      ...(r.goBack ? { goBack: r.goBack } : {}),
      ...(r.intervalMin != null ? { intervalMin: r.intervalMin } : {}),
      ...(r.circular ? { circular: true } : {}),
      ...(r.scheduledOnly ? { scheduledOnly: true } : {}),
      route: r.route,
      orig_en: r.orig_en,
      ...(r.orig_tc && r.orig_tc !== r.orig_en ? { orig_tc: r.orig_tc } : {}),
      dest_en: r.dest_en,
      ...(r.dest_tc && r.dest_tc !== r.dest_en ? { dest_tc: r.dest_tc } : {}),
      stops: r.stops,
      stopsLoaded: true,
    });
  }

  // Keep only stops & shapes referenced by surviving valid routes
  const stopsCompact = {};
  const validStopsForPs = {};
  const usedShapes = {};
  for (const r of dedupedRoutes) {
    if (shapesById[r.id]) usedShapes[r.id] = shapesById[r.id];
    for (const sid of r.stops) {
      if (!stopsCompact[sid]) {
        const st = allStopsPool[sid];
        stopsCompact[sid] = [
          st.name_en,
          st.name_tc && st.name_tc !== st.name_en ? st.name_tc : '',
          roundCoord(st.lat),
          roundCoord(st.lng),
        ];
        validStopsForPs[sid] = st;
      }
    }
  }

  const physicalStops = buildPhysicalStops(dedupedRoutes, validStopsForPs, 600);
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
    stopsCompact,
    physicalStops,
  };
  const outPath = path.join(OUT_DIR, `${cityId}.json`);
  const jsonText = JSON.stringify(outObj);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);

  let shapesInfo = '';
  const shapeCount = Object.keys(usedShapes).length;
  const shapesPath = path.join(OUT_DIR, `${cityId}-shapes.json`);
  if (shapeCount > 0) {
    const shText = JSON.stringify(usedShapes);
    fs.writeFileSync(shapesPath, shText, 'utf8');
    shapesInfo = `, shapes=${shapeCount} (${(Buffer.byteLength(shText, 'utf8') / 1024).toFixed(1)} KB)`;
  } else if (fs.existsSync(shapesPath)) {
    fs.unlinkSync(shapesPath);
  }

  console.log(
    `[${cityId}] DONE -> ${path.basename(outPath)} (${sizeKb} KB): ${dedupedRoutes.length} routes, ${Object.keys(stopsCompact).length} stops${shapesInfo}, modes=${JSON.stringify(modeCounts)}`
  );
  return {
    bytes: Buffer.byteLength(jsonText, 'utf8') + (shapeCount > 0 ? Buffer.byteLength(JSON.stringify(usedShapes), 'utf8') : 0),
    routes: dedupedRoutes.length,
    shapes: shapeCount,
  };
}

async function main() {
  const args = process.argv.slice(2).filter((x) => !x.startsWith('-'));
  const targets = args.length > 0 ? args : ['lon', 'sg', 'tpe', 'sel', 'syd', 'mel'];
  let totalBytes = 0;
  for (const cid of targets) {
    const r = await buildCitySnapshot(cid);
    totalBytes += r.bytes;
  }
  console.log(`\nBatch size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
