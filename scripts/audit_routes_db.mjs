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

const CITY_BOUNDS = {
  hk: { minLat: 22.1, maxLat: 22.62, minLng: 113.75, maxLng: 114.5 },
  lon: { minLat: 51.2, maxLat: 51.75, minLng: -0.6, maxLng: 0.4 },
  sg: { minLat: 1.15, maxLat: 1.5, minLng: 103.55, maxLng: 104.12 },
  tpe: { minLat: 24.85, maxLat: 25.32, minLng: 121.2, maxLng: 121.85 },
  sel: { minLat: 37.2, maxLat: 37.85, minLng: 126.4, maxLng: 127.3 },
  syd: { minLat: -34.65, maxLat: -32.8, minLng: 150.15, maxLng: 151.6 },
  mel: { minLat: -38.6, maxLat: -37.35, minLng: 144.2, maxLng: 145.8 },
};

function auditFile(cityId, filePath, { allowEmptyStops = false, officialShapeManifest = null } = {}) {
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const routes = data.routes || [];
  const stops = data.stops || {};
  const b = CITY_BOUNDS[cityId];

  let synCount = 0;
  const missingStops = [];
  const outOfBounds = [];
  const collapsedRoutes = [];
  const coordFingerprints = new Map();

  for (const r of routes) {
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
  }

  return {
    file: path.relative(ROOT, filePath),
    routes: routes.length,
    synCount,
    missingStops,
    outOfBounds,
    collapsedRoutes,
  };
}

function main() {
  const failures = [];
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/shapes-manifest.json'), 'utf8'));

  // 1. Audit HK data files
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
  console.log(`HK verified: ${hkTotal + (mtr.lines || []).length} routes/lines across 14 files`);

  // 2. Audit all 6 international city snapshots
  for (const cid of ['lon', 'sg', 'tpe', 'sel', 'syd', 'mel']) {
    const fp = path.join(ROOT, `public/data/cities/${cid}.json`);
    const res = auditFile(cid, fp);
    console.log(
      `City ${cid}: ${res.routes} routes | syn=${res.synCount} missing=${res.missingStops.length} oob=${res.outOfBounds.length} collapsed=${res.collapsedRoutes.length}`
    );
    if (res.synCount || res.missingStops.length || res.outOfBounds.length || res.collapsedRoutes.length) {
      failures.push(res);
    }
  }

  // 3. Explicit Sydney T4 distinct corridors check
  const syd = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/cities/syd.json'), 'utf8'));
  const t4 = syd.routes.filter((r) => r.route === 'T4');
  const t4SigSet = new Set(
    t4.map((r) => `${syd.stops[r.stops[0]].name_en}->${syd.stops[r.stops[r.stops.length - 1]].name_en}`)
  );
  console.log(`Sydney T4 audit: ${t4.length} variants, minStops=${Math.min(...t4.map((r) => r.stops.length))}, corridors=${JSON.stringify([...t4SigSet])}`);
  if (t4.length < 4 || t4.some((r) => r.stops.length < 25) || t4SigSet.size < 4) {
    failures.push({ file: 'syd.json T4', t4Count: t4.length, corridors: [...t4SigSet] });
  }

  if (failures.length > 0) {
    console.error('\nROUTE DB AUDIT FAILED:\n', JSON.stringify(failures, null, 2));
    process.exit(1);
  }
  console.log('\nALL 7 CITIES ROUTE DATABASE AUDIT PASSED (0 failures, 0 :SYN: stops)');
}

main();
