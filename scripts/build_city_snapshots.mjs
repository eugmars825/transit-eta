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

const CITY_CENTERS = {
  lon: { lat: 51.5074, lng: -0.1278 },
  sg: { lat: 1.3521, lng: 103.8198 },
  tpe: { lat: 25.0478, lng: 121.5170 },
  sel: { lat: 37.5665, lng: 126.9780 },
  syd: { lat: -33.8688, lng: 151.2093 },
  mel: { lat: -37.8136, lng: 144.9631 },
};

function compareSimple(a, b) {
  const na = Number(String(a.route || '').replace(/[^\d]/g, '')) || 99999;
  const nb = Number(String(b.route || '').replace(/[^\d]/g, '')) || 99999;
  if (na !== nb) return na - nb;
  return String(a.route || '').localeCompare(String(b.route || ''));
}

function synthStops(cityId, r) {
  const ctr = CITY_CENTERS[cityId] || { lat: 0, lng: 0 };
  const s1 = `${r.operator}:SYN:${r.id}:0`;
  const s2 = `${r.operator}:SYN:${r.id}:1`;
  return {
    stopIds: [s1, s2],
    stopMap: {
      [s1]: {
        id: s1,
        code: r.route,
        name_en: r.orig_en || `${r.route} Origin`,
        name_tc: r.orig_tc || r.orig_en || `${r.route} 起點`,
        lat: ctr.lat - 0.008,
        lng: ctr.lng - 0.008,
      },
      [s2]: {
        id: s2,
        code: r.route,
        name_en: r.dest_en || `${r.route} Terminus`,
        name_tc: r.dest_tc || r.dest_en || `${r.route} 終點`,
        lat: ctr.lat + 0.008,
        lng: ctr.lng + 0.008,
      },
    },
  };
}

async function batchHydrate(cityId, targets, allStops, concurrency = 6) {
  const q = [...targets];
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, q.length)) }, async () => {
    while (q.length > 0) {
      const r = q.shift();
      if (!r) break;
      try {
        const res = await handleCityRouteStops({
          city: cityId,
          routeId: r.id,
          externalLineId: r.externalLineId || '',
          externalTripId: r.externalTripId || '',
          dir: r.directionName || 'outbound',
          goBack: r.goBack || '0',
        });
        const stops = res?.stops || [];
        if (stops.length > 0) {
          r.stops = stops.map((s) => s.id);
          r.stopsLoaded = true;
          for (const st of stops) {
            if (!allStops[st.id]) allStops[st.id] = st;
          }
        }
      } catch {
        // leave unhydrated; fallback synthesis fills if empty
      }
    }
  });
  await Promise.all(workers);
}

function buildPhysicalStops(routes, stopsMap, maxCount = 260) {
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
          lat: st.lat,
          lng: st.lng,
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
  console.log(`\n[${cityId}] Fetching full city feed...`);
  const payload = await handleCityRoutes({ city: cityId });
  const rawRoutes = payload.routes || [];
  const rawStops = payload.stops || {};

  const nonBus = rawRoutes.filter((r) => r.cityMode && r.cityMode !== 'bus');
  let busPool = rawRoutes.filter((r) => !r.cityMode || r.cityMode === 'bus');

  if (cityId === 'tpe') {
    const tpePriority = ['307', '299', '265', '617', '232', '262', '604', '212', '220', '310', '651', '紅30'];
    const score = (r) => {
      const idx = tpePriority.indexOf(String(r.route));
      const hasStops = r.stopsLoaded && (r.stops?.length || 0) > 2 ? 0 : 1;
      return `${hasStops}_${idx >= 0 ? String(idx).padStart(2, '0') : '99'}_${String(r.route)}`;
    };
    busPool.sort((a, b) => score(a).localeCompare(score(b)));
  } else {
    busPool.sort(compareSimple);
  }

  const busLimit = cityId === 'tpe' ? 140 : cityId === 'sel' ? 110 : cityId === 'sg' ? 80 : 90;
  const selectedRoutes = [...nonBus, ...busPool.slice(0, busLimit)].map((r) => ({
    ...r,
    stops: Array.isArray(r.stops) ? [...r.stops] : [],
  }));

  const usedStops = {};
  for (const r of selectedRoutes) {
    for (const sid of r.stops) {
      if (rawStops[sid]) usedStops[sid] = rawStops[sid];
    }
  }

  if (cityId === 'lon') {
    const hydrateTargets = [
      ...selectedRoutes.filter((r) => r.cityMode !== 'bus' && r.directionName === 'outbound').slice(0, 22),
      ...selectedRoutes.filter((r) => r.cityMode === 'bus' && r.directionName === 'outbound').slice(0, 12),
    ];
    await batchHydrate('lon', hydrateTargets, usedStops, 6);
  } else if (cityId === 'sel') {
    const targets = selectedRoutes.filter((r) => r.cityMode === 'bus').slice(0, 30);
    await batchHydrate('sel', targets, usedStops, 6);
  } else if (cityId === 'syd' || cityId === 'mel') {
    const nonBusTargets = selectedRoutes.filter((r) => r.cityMode !== 'bus').slice(0, 36);
    const busTargets = selectedRoutes.filter((r) => r.cityMode === 'bus').slice(0, 22);
    await batchHydrate(cityId, [...nonBusTargets, ...busTargets], usedStops, 6);
  }

  // Ensure every route has at least 2 valid stops offline (fallback for non-hydrated bus routes)
  for (const r of selectedRoutes) {
    const valid = (r.stops || []).filter((sid) => Boolean(usedStops[sid]));
    if (valid.length === 0) {
      const syn = synthStops(cityId, r);
      r.stops = syn.stopIds;
      r.stopsLoaded = true;
      Object.assign(usedStops, syn.stopMap);
    } else {
      r.stops = valid;
      r.stopsLoaded = true;
    }
  }

  const physicalStops = buildPhysicalStops(selectedRoutes, usedStops, 260);
  const modeCounts = {};
  for (const r of selectedRoutes) {
    const m = r.cityMode || 'bus';
    modeCounts[m] = (modeCounts[m] || 0) + 1;
  }
  for (const reqMode of REQUIRED_MODES[cityId] || []) {
    if (!modeCounts[reqMode] || modeCounts[reqMode] <= 0) {
      throw new Error(`Snapshot ${cityId} missing required mode: ${reqMode} (${JSON.stringify(modeCounts)})`);
    }
  }

  const outObj = {
    city: cityId,
    generatedAt: new Date().toISOString(),
    routes: selectedRoutes,
    stops: usedStops,
    physicalStops,
  };
  const outPath = path.join(OUT_DIR, `${cityId}.json`);
  const jsonText = JSON.stringify(outObj);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const kb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
  console.log(
    `[${cityId}] Wrote ${path.basename(outPath)} (${kb} KB): ${selectedRoutes.length} routes, ${Object.keys(usedStops).length} stops, modes=${JSON.stringify(modeCounts)}`
  );
  return Buffer.byteLength(jsonText, 'utf8');
}

async function main() {
  let totalBytes = 0;
  for (const cid of ['lon', 'sg', 'tpe', 'sel', 'syd', 'mel']) {
    totalBytes += await buildCitySnapshot(cid);
  }
  console.log(`\nTotal multi-city snapshots size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
