import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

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
      points.push([ptLat, ptLng]);
    }
  }
  return points;
}

function checkPolylineFit(polyline, pts, maxErrMeters) {
  if (!Array.isArray(polyline) || polyline.length < 2 || pts.length < 2) return false;
  const idxs = Array.from(new Set([0, Math.floor(pts.length / 2), pts.length - 1]));
  for (const idx of idxs) {
    const st = pts[idx];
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

function expandStops(data) {
  if (data.stops && Object.keys(data.stops).length > 0) return data.stops;
  const out = {};
  for (const [sid, tuple] of Object.entries(data.stopsCompact || {})) {
    if (!Array.isArray(tuple) || tuple.length < 4) continue;
    out[sid] = {
      id: sid,
      name_en: tuple[0],
      name_tc: tuple[1] || tuple[0],
      lat: Number(tuple[2]),
      lng: Number(tuple[3]),
    };
  }
  return out;
}

const CITY_BOUNDS = {
  hk: { minLat: 22.1, maxLat: 22.62, minLng: 113.75, maxLng: 114.5 },
  lon: { minLat: 51.2, maxLat: 51.75, minLng: -0.6, maxLng: 0.4 },
  sg: { minLat: 1.15, maxLat: 1.5, minLng: 103.55, maxLng: 104.12 },
  tpe: { minLat: 24.85, maxLat: 25.32, minLng: 121.2, maxLng: 121.85 },
  sel: { minLat: 37.2, maxLat: 37.85, minLng: 126.4, maxLng: 127.3 },
  syd: { minLat: -34.65, maxLat: -32.8, minLng: 150.15, maxLng: 151.6 },
  mel: { minLat: -38.6, maxLat: -37.35, minLng: 144.2, maxLng: 145.8 },
};

function auditFile(cityId, filePath, { allowEmptyStops = false, officialShapeManifest = null, shapesPath = null } = {}) {
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const routes = data.routes || [];
  const stops = expandStops(data);
  const shapes = shapesPath && fs.existsSync(shapesPath) ? JSON.parse(fs.readFileSync(shapesPath, 'utf8')) : null;
  const b = CITY_BOUNDS[cityId];

  let synCount = 0;
  let shapeChecked = 0;
  const missingStops = [];
  const outOfBounds = [];
  const collapsedRoutes = [];
  const shapeMismatch = [];
  const coordFingerprints = new Map();
  const modeSummary = {};

  for (const r of routes) {
    const m = r.cityMode || 'hk';
    modeSummary[m] = modeSummary[m] || { dir: 0, uniq: new Set() };
    modeSummary[m].dir++;
    modeSummary[m].uniq.add(r.route);

    const sids = r.stops || [];
    if (sids.some((s) => String(s).includes(':SYN:'))) {
      synCount++;
    }
    if (sids.length < 2) {
      if (!allowEmptyStops) missingStops.push(r.id);
      continue;
    }
    const pts = [];
    for (const sid of sids) {
      const st = stops[sid];
      if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) {
        outOfBounds.push(`${r.id}:${sid}`);
        continue;
      }
      if (st.lat < b.minLat || st.lat > b.maxLat || st.lng < b.minLng || st.lng > b.maxLng) {
        outOfBounds.push(`${r.id}:${sid}(${st.lat},${st.lng})`);
      }
      pts.push(st);
    }
    if (pts.length < 2) {
      if (!allowEmptyStops) missingStops.push(r.id);
      continue;
    }
    const maxSpread = Math.max(...pts.map((p) => havMeters(pts[0].lat, pts[0].lng, p.lat, p.lng)));
    if (maxSpread < 15) {
      const hasOfficialShape = officialShapeManifest?.[r.id]?.prov === 'official';
      if (!hasOfficialShape) {
        collapsedRoutes.push(`${r.id}(${maxSpread.toFixed(1)}m)`);
      }
    }
    if (cityId !== 'hk') {
      const fp = `${pts[0].lat.toFixed(4)},${pts[0].lng.toFixed(4)}->${pts[pts.length - 1].lat.toFixed(4)},${pts[pts.length - 1].lng.toFixed(4)}#${pts.length}`;
      const existing = coordFingerprints.get(fp);
      if (existing && existing.orig !== r.orig_en && existing.dest !== r.dest_en && pts.length <= 2) {
        collapsedRoutes.push(`dup2pt:${r.id}==${existing.id}`);
      } else if (!existing) {
        coordFingerprints.set(fp, { id: r.id, orig: r.orig_en, dest: r.dest_en });
      }
    }
    if (shapes && shapes[r.id]) {
      shapeChecked++;
      const decoded = decodePolyline(shapes[r.id]);
      const maxErr = r.cityMode === 'mtr' || r.cityMode === 'ferry' ? 950 : 650;
      if (!checkPolylineFit(decoded, pts, maxErr)) {
        shapeMismatch.push(r.id);
      }
    }
  }

  return {
    file: path.relative(ROOT, filePath),
    routes: routes.length,
    stopCount: Object.keys(stops).length,
    shapeChecked,
    shapeMismatch,
    synCount,
    missingStops,
    outOfBounds,
    collapsedRoutes,
    modes: Object.fromEntries(Object.entries(modeSummary).map(([k, v]) => [k, `${v.uniq.size}u/${v.dir}d`])),
  };
}

function main() {
  const failures = [];
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/shapes-manifest.json'), 'utf8'));

  // 1. Audit HK data files + spot check official shapes
  const hkFiles = ['kmb', 'lwb', 'ctb', 'nlb', 'mtrbus', 'db', 'pi', 'xb', 'gmb', 'rmb', 'lrt', 'tram', 'ferry'];
  let hkTotal = 0;
  for (const f of hkFiles) {
    const res = auditFile('hk', path.join(ROOT, `public/data/${f}.json`), {
      allowEmptyStops: f === 'rmb',
      officialShapeManifest: manifest,
    });
    hkTotal += res.routes;
    if (res.synCount || res.missingStops.length || res.outOfBounds.length || res.collapsedRoutes.length) {
      failures.push(res);
    }
  }
  const mtr = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/mtr.json'), 'utf8'));
  const mtrOk = (mtr.lines || []).every((l) => (l.stations || []).length >= 2);
  if (!mtrOk) failures.push({ file: 'public/data/mtr.json', error: 'Invalid MTR line station list' });
  const hkTotalAll = hkTotal + (mtr.lines || []).length;
  console.log(`HK verified: ${hkTotalAll} routes/lines across 14 files (${Object.keys(manifest).length} mapped shapes)`);
  if (hkTotalAll < 4100) failures.push({ city: 'hk', error: `HK routes too low: ${hkTotalAll}` });

  // 2. Audit all 6 international city snapshots + shapes alignment
  const floors = { lon: 35, sg: 800, tpe: 1000, sel: 1000, syd: 600, mel: 400 };
  for (const cid of ['lon', 'sg', 'tpe', 'sel', 'syd', 'mel']) {
    const fp = path.join(ROOT, `public/data/cities/${cid}.json`);
    const sp = path.join(ROOT, `public/data/cities/${cid}-shapes.json`);
    const res = auditFile(cid, fp, { shapesPath: sp });
    console.log(
      `City ${cid}: ${res.routes} routes, ${res.stopCount} stops, shapesFit=${res.shapeChecked} (${res.shapeMismatch.length} err) | syn=${res.synCount} missing=${res.missingStops.length} oob=${res.outOfBounds.length} collapsed=${res.collapsedRoutes.length} | modes=${JSON.stringify(res.modes)}`
    );
    if (res.routes < (floors[cid] || 1)) {
      failures.push({ city: cid, error: `Below full-coverage floor ${floors[cid]}: got ${res.routes}` });
    }
    if (
      res.synCount ||
      res.missingStops.length ||
      res.outOfBounds.length ||
      res.collapsedRoutes.length ||
      res.shapeMismatch.length
    ) {
      failures.push(res);
    }
  }

  // 3. Explicit Sydney T4 distinct corridors check
  const syd = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/cities/syd.json'), 'utf8'));
  const sydStops = expandStops(syd);
  const sydShapes = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/cities/syd-shapes.json'), 'utf8'));
  const t4 = syd.routes.filter((r) => r.route === 'T4');
  const t4SigSet = new Set(
    t4.map((r) => `${sydStops[r.stops[0]].name_en}->${sydStops[r.stops[r.stops.length - 1]].name_en}`)
  );
  const t4Shaped = t4.filter((r) => Boolean(sydShapes[r.id])).length;
  console.log(
    `Sydney T4 audit: ${t4.length} variants, shaped=${t4Shaped}/${t4.length}, minStops=${Math.min(...t4.map((r) => r.stops.length))}, corridors=${JSON.stringify([...t4SigSet])}`
  );
  if (t4.length < 4 || t4Shaped < 4 || t4.some((r) => r.stops.length < 25) || t4SigSet.size < 4) {
    failures.push({ file: 'syd.json T4', t4Count: t4.length, t4Shaped, corridors: [...t4SigSet] });
  }

  if (failures.length > 0) {
    console.error('\nROUTE DB AUDIT FAILED:\n', JSON.stringify(failures, null, 2));
    process.exit(1);
  }
  console.log('\nALL 7 CITIES ROUTE DATABASE + SHAPE-TO-STOP AUDIT PASSED (0 failures, 0 :SYN: stops)');
}

main();
