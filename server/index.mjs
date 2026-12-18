import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleCityNearbyStops,
  handleCityPlan,
  handleCityRoutes,
  handleCityRouteStops,
  handleCityStopEta,
} from './cityProviders.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DATA = path.join(ROOT, 'public', 'data');
const STATE_PATH = path.join(ROOT, 'data', 'live-state.json');
const PORT = Number(process.env.PORT || 4173);

const ALLOWED_SETTING_KEYS = new Set([
  'autoCityGps',
  'busMode',
  'city',
  'etaDisplayMode',
  'lang',
  'planRecents',
  'recentRoutes',
  'recentSearch',
  'searchMode',
  'tab',
  'theme',
  'transitView',
]);

const ALLOWED_PROXY_HOSTS = new Set([
  'data.etabus.gov.hk',
  'rt.data.gov.hk',
  'data.etagmb.gov.hk',
  'api.hktramways.com',
  'www.sunferry.com.hk',
  'www.hkkfeta.com',
  'nominatim.openstreetmap.org',
  'photon.komoot.io',
  'static.data.gov.hk',
  'opendata.mtr.com.hk',
  'www.td.gov.hk',
  'api.tfl.gov.uk',
  'data.busrouter.sg',
  'arrivelah2.busrouter.sg',
  'raw.githubusercontent.com',
  'tcgbusfs.blob.core.windows.net',
  'data.ntpc.gov.tw',
  'anytrip.com.au',
  'topis.seoul.go.kr',
  'openapi.seoul.go.kr',
  'swopenapi.seoul.go.kr',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function defaultState() {
  return {
    favourites: [],
    reminders: [],
    customRedRoutes: [],
    settings: {
      autoCityGps: false,
      busMode: 'all',
      city: 'hk',
      etaDisplayMode: 'countdown',
      lang: 'en',
      planRecents: [],
      recentRoutes: [],
      recentSearch: [],
      searchMode: 'all',
      tab: 'transit',
      theme: 'dark',
      transitView: 'routes',
    },
  };
}

function normalizeState(raw) {
  const base = defaultState();
  const s = raw && typeof raw === 'object' ? raw : {};
  const settings = { ...base.settings, ...(s.settings || {}) };
  if (settings.tab === 'settings') {
    settings.tab = 'transit';
  }
  const cleanSettings = {};
  for (const k of ALLOWED_SETTING_KEYS) {
    cleanSettings[k] = settings[k] !== undefined ? settings[k] : base.settings[k];
  }
  return {
    favourites: Array.isArray(s.favourites) ? s.favourites : [],
    reminders: Array.isArray(s.reminders) ? s.reminders : [],
    customRedRoutes: Array.isArray(s.customRedRoutes) ? s.customRedRoutes : [],
    settings: cleanSettings,
  };
}

function readLiveState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
      const norm = normalizeState(parsed);
      if (parsed?.settings?.tab === 'settings') {
        writeLiveState(norm);
      }
      return norm;
    }
  } catch {
    // fallback to default
  }
  const init = defaultState();
  writeLiveState(init);
  return init;
}

function writeLiveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const tmp = `${STATE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(normalizeState(state), null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, STATE_PATH);
}

// Ephemeral isolated stores keyed by X-Test-Session for automated test runs
const isolatedStores = new Map();

function getStore(req) {
  const isIsolated =
    req.headers['x-test-isolated'] === '1' ||
    new URL(req.url || '/', 'http://localhost').searchParams.get('isolated') === '1';
  if (!isIsolated) {
    return {
      read: readLiveState,
      write: writeLiveState,
      isolated: false,
    };
  }
  const sid = String(req.headers['x-test-session'] || 'default');
  if (!isolatedStores.has(sid)) {
    isolatedStores.set(sid, defaultState());
  }
  return {
    read: () => isolatedStores.get(sid),
    write: (next) => isolatedStores.set(sid, normalizeState(next)),
    isolated: true,
  };
}

// Lazy-loaded reference datasets for server-side query actions
let refCache = null;
function loadRefData() {
  if (refCache) return refCache;
  const readJson = (name) => {
    const p = path.join(PUBLIC_DATA, name);
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  };
  const kmb = readJson('kmb.json') || { routes: [], stops: {} };
  const lwb = readJson('lwb.json') || { routes: [], stops: {} };
  const ctb = readJson('ctb.json') || { routes: [], stops: {} };
  const nlb = readJson('nlb.json') || { routes: [], stops: {} };
  const mtrbus = readJson('mtrbus.json') || { routes: [], stops: {} };
  const db = readJson('db.json') || { routes: [], stops: {} };
  const pi = readJson('pi.json') || { routes: [], stops: {} };
  const xb = readJson('xb.json') || { routes: [], stops: {} };
  const gmb = readJson('gmb.json') || { routes: [], stops: {} };
  const rmb = readJson('rmb.json') || { routes: [] };
  const mtr = readJson('mtr.json') || { lines: [], stations: {} };
  const lrt = readJson('lrt.json') || { routes: [], stops: {} };
  const tram = readJson('tram.json') || { routes: [], stops: {} };
  const ferry = readJson('ferry.json') || { routes: [], stops: {} };
  const jointRoutes = readJson('joint-routes.json') || {};
  const stopsIndex = readJson('stops-index.json') || [];
  const shapesManifest = readJson('shapes-manifest.json') || {};

  const routeMap = new Map();
  for (const ds of [kmb, lwb, ctb, nlb, mtrbus, db, pi, xb, gmb, lrt, tram, ferry]) {
    for (const r of ds.routes || []) routeMap.set(r.id, r);
  }
  for (const ml of mtr.lines || []) {
    routeMap.set(`MTR|${ml.code}`, {
      id: `MTR|${ml.code}`,
      operator: 'MTR',
      route: ml.code,
      orig_en: ml.name_en,
      orig_tc: ml.name_tc,
      dest_en: ml.name_en,
      dest_tc: ml.name_tc,
      stops: ml.stations,
      color: ml.color,
    });
  }
  for (const rr of rmb.routes || []) {
    routeMap.set(rr.id, rr);
  }
  const allStops = {
    ...kmb.stops,
    ...lwb.stops,
    ...ctb.stops,
    ...nlb.stops,
    ...mtrbus.stops,
    ...db.stops,
    ...pi.stops,
    ...xb.stops,
    ...gmb.stops,
    ...lrt.stops,
    ...tram.stops,
    ...ferry.stops,
    ...mtr.stations,
  };
  refCache = {
    kmb,
    lwb,
    ctb,
    nlb,
    mtrbus,
    db,
    pi,
    xb,
    gmb,
    rmb,
    mtr,
    lrt,
    tram,
    ferry,
    jointRoutes,
    stopsIndex,
    shapesManifest,
    routeMap,
    allStops,
  };
  return refCache;
}

function havM(lat1, lng1, lat2, lng2) {
  const dy = (lat2 - lat1) * 110735;
  const dx = (lng2 - lng1) * 102975;
  return Math.hypot(dx, dy);
}

async function readBodyJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Test-Isolated, X-Test-Session',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(body);
}

async function proxyFetch(targetUrl, asText = false, opts = {}) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error('Invalid proxy URL');
  }
  if (!['https:', 'http:'].includes(parsed.protocol) || !ALLOWED_PROXY_HOSTS.has(parsed.hostname)) {
    throw new Error(`Disallowed proxy host: ${parsed.hostname}`);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const method = String(opts.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TransitETA/1.0',
      Accept: asText ? 'text/plain,text/csv,*/*' : 'application/json,*/*',
    };
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json';
    }
    const resp = await fetch(parsed.toString(), {
      method,
      body: method === 'POST' && opts.body ? String(opts.body) : undefined,
      signal: ctrl.signal,
      headers,
    });
    const text = await resp.text();
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: `Upstream HTTP ${resp.status}`, body: text.slice(0, 500) };
    }
    if (asText) {
      return { ok: true, status: resp.status, data: text };
    }
    return { ok: true, status: resp.status, data: JSON.parse(text) };
  } finally {
    clearTimeout(timer);
  }
}

function serverPlanRoute(params) {
  const ref = loadRefData();
  const oLat = Number(params.origLat ?? params.olat);
  const oLng = Number(params.origLng ?? params.olng);
  const dLat = Number(params.destLat ?? params.dlat);
  const dLng = Number(params.destLng ?? params.dlng);
  if (![oLat, oLng, dLat, dLng].every(Number.isFinite)) {
    return { ok: false, error: 'Missing origLat/origLng/destLat/destLng' };
  }
  const allowedModes = new Set(
    Array.isArray(params.modes) && params.modes.length
      ? params.modes
      : ['bus', 'minibus', 'mtr', 'lrt', 'tram', 'ferry']
  );
  const modeMap = {
    KMB: 'bus',
    LWB: 'bus',
    CTB: 'bus',
    NLB: 'bus',
    MTRB: 'bus',
    DB: 'bus',
    PI: 'bus',
    XB: 'bus',
    GMB: 'minibus',
    LRT: 'lrt',
    TRAM: 'tram',
    FERRY: 'ferry',
  };

  // Find nearby stops at origin & destination (within 700m)
  const nearOrig = new Map();
  const nearDest = new Map();
  for (const ps of ref.stopsIndex) {
    const doM = havM(oLat, oLng, ps.lat, ps.lng);
    if (doM <= 700) {
      for (const rid of ps.routeIds || []) {
        const cur = nearOrig.get(rid);
        if (!cur || doM < cur.dist) nearOrig.set(rid, { stop: ps, dist: doM });
      }
    }
    const ddM = havM(dLat, dLng, ps.lat, ps.lng);
    if (ddM <= 700) {
      for (const rid of ps.routeIds || []) {
        const cur = nearDest.get(rid);
        if (!cur || ddM < cur.dist) nearDest.set(rid, { stop: ps, dist: ddM });
      }
    }
  }

  const plans = [];
  for (const [rid, oHit] of nearOrig.entries()) {
    const dHit = nearDest.get(rid);
    if (!dHit) continue;
    const r = ref.routeMap.get(rid);
    if (!r) continue;
    const mKey = modeMap[r.operator] || 'mtr';
    if (!allowedModes.has(mKey)) continue;
    const stopsList = r.stops || [];
    const oRefs = new Set((oHit.stop.stopRefs || []).map((x) => x.stopId));
    const dRefs = new Set((dHit.stop.stopRefs || []).map((x) => x.stopId));
    const i1 = stopsList.findIndex((s) => oRefs.has(s));
    const i2 = stopsList.findIndex((s, idx) => idx > i1 && dRefs.has(s));
    if (i1 >= 0 && i2 > i1) {
      const stopCount = i2 - i1;
      const rideMin = Math.max(3, Math.round(stopCount * 2.1));
      const walkMin = Math.round((oHit.dist + dHit.dist) / 78);
      plans.push({
        type: 'direct',
        totalMinutes: rideMin + walkMin,
        walkMeters: Math.round(oHit.dist + dHit.dist),
        legs: [
          {
            mode: mKey,
            operator: r.operator,
            route: r.route,
            routeId: r.id,
            boardName_en: oHit.stop.name_en,
            boardName_tc: oHit.stop.name_tc,
            alightName_en: dHit.stop.name_en,
            alightName_tc: dHit.stop.name_tc,
            stops: stopCount,
            minutes: rideMin,
          },
        ],
      });
    }
  }
  plans.sort((a, b) => a.totalMinutes - b.totalMinutes);
  return { ok: true, results: plans.slice(0, 15) };
}

async function handleAction(actionName, req, res, urlObj) {
  const store = getStore(req);
  const body = req.method === 'POST' ? await readBodyJson(req).catch(() => ({})) : {};
  const q = Object.fromEntries(urlObj.searchParams.entries());
  const params = { ...q, ...body };

  switch (actionName) {
    case 'getstate': {
      const st = store.read();
      return sendJson(res, 200, {
        ok: true,
        ...st,
        counts: {
          favourites: st.favourites.length,
          reminders: st.reminders.length,
          customRedRoutes: st.customRedRoutes.length,
          settingsKeys: Object.keys(st.settings).length,
        },
        isolated: store.isolated,
      });
    }
    case 'proxyjson': {
      const target = params.url || '';
      try {
        const result = await proxyFetch(target, false, { method: params.method, body: params.body });
        return sendJson(res, result.ok ? 200 : 502, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }
    case 'proxytext': {
      const target = params.url || '';
      try {
        const result = await proxyFetch(target, true);
        return sendJson(res, result.ok ? 200 : 502, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }
    case 'togglefavourite': {
      const st = store.read();
      const item = params.item || params;
      if (!item || !item.id) return sendJson(res, 400, { ok: false, error: 'Missing id' });
      const idx = st.favourites.findIndex((f) => f.id === item.id);
      let added = false;
      if (idx >= 0) {
        st.favourites.splice(idx, 1);
      } else {
        st.favourites.push({ ...item, savedAt: new Date().toISOString() });
        added = true;
      }
      store.write(st);
      return sendJson(res, 200, { ok: true, added, favourites: st.favourites });
    }
    case 'addreminder': {
      const st = store.read();
      const rem = params.reminder || params;
      if (!rem || !rem.id) return sendJson(res, 400, { ok: false, error: 'Missing reminder id' });
      const filtered = st.reminders.filter((r) => r.id !== rem.id);
      filtered.push({ ...rem, createdAt: new Date().toISOString() });
      st.reminders = filtered;
      store.write(st);
      return sendJson(res, 200, { ok: true, reminders: st.reminders });
    }
    case 'cancelreminder': {
      const st = store.read();
      const id = params.id;
      st.reminders = st.reminders.filter((r) => r.id !== id);
      store.write(st);
      return sendJson(res, 200, { ok: true, reminders: st.reminders });
    }
    case 'savesetting': {
      const st = store.read();
      const key = String(params.key || '');
      if (key && ALLOWED_SETTING_KEYS.has(key)) {
        let val = params.value;
        if (key === 'tab' && val === 'settings') val = 'transit';
        st.settings[key] = val;
      } else if (params.settings && typeof params.settings === 'object') {
        for (const [k, v] of Object.entries(params.settings)) {
          if (ALLOWED_SETTING_KEYS.has(k)) {
            st.settings[k] = k === 'tab' && v === 'settings' ? 'transit' : v;
          }
        }
      } else {
        return sendJson(res, 400, { ok: false, error: `Invalid setting key: ${key}` });
      }
      store.write(st);
      return sendJson(res, 200, { ok: true, settings: st.settings });
    }
    case 'addcustomredroute': {
      const st = store.read();
      const route = params.routeItem || params;
      const id = route.id || `RMB|CUSTOM-${Date.now()}`;
      const entry = {
        id,
        operator: 'RMB',
        route: String(route.route || 'RMB').trim(),
        orig_en: String(route.orig_en || route.orig || '').trim(),
        orig_tc: String(route.orig_tc || route.orig || '').trim(),
        dest_en: String(route.dest_en || route.dest || '').trim(),
        dest_tc: String(route.dest_tc || route.dest || '').trim(),
        fare: route.fare ? Number(route.fare) : null,
        notes: String(route.notes || '').trim(),
        custom: true,
        scheduledOnly: true,
      };
      st.customRedRoutes = st.customRedRoutes.filter((r) => r.id !== id).concat(entry);
      store.write(st);
      return sendJson(res, 200, { ok: true, entry, customRedRoutes: st.customRedRoutes });
    }
    case 'deletecustomredroute': {
      const st = store.read();
      const id = String(params.id || '');
      st.customRedRoutes = st.customRedRoutes.filter((r) => r.id !== id);
      store.write(st);
      return sendJson(res, 200, { ok: true, customRedRoutes: st.customRedRoutes });
    }
    case 'searchStops': {
      const ref = loadRefData();
      const query = String(params.q || params.query || '').trim().toLowerCase();
      const limit = Math.min(100, Number(params.limit || 40));
      const hits = [];
      if (query) {
        for (const ps of ref.stopsIndex) {
          if (
            ps.name_en.toLowerCase().includes(query) ||
            ps.name_tc.toLowerCase().includes(query) ||
            ps.id.toLowerCase() === query ||
            (ps.stopRefs || []).some((r) => r.stopId.toLowerCase() === query)
          ) {
            hits.push(ps);
            if (hits.length >= limit) break;
          }
        }
      }
      return sendJson(res, 200, { ok: true, stops: hits });
    }
    case 'nearbyStops': {
      const ref = loadRefData();
      const lat = Number(params.lat);
      const lng = Number(params.lng);
      const radius = Math.min(2000, Math.max(50, Number(params.radius || 400)));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendJson(res, 400, { ok: false, error: 'Missing lat/lng' });
      }
      const list = [];
      for (const ps of ref.stopsIndex) {
        const dist = havM(lat, lng, ps.lat, ps.lng);
        if (dist <= radius) {
          list.push({ ...ps, distance: Math.round(dist) });
        }
      }
      list.sort((a, b) => a.distance - b.distance);
      return sendJson(res, 200, { ok: true, stops: list.slice(0, 80) });
    }
    case 'routeInfo': {
      const ref = loadRefData();
      const rid = String(params.id || params.routeId || '');
      const r = ref.routeMap.get(rid);
      if (!r) return sendJson(res, 404, { ok: false, error: `Route not found: ${rid}` });
      const stops = (r.stops || []).map((sid, idx) => ({
        seq: idx + 1,
        ...(ref.allStops[sid] || { id: sid, name_en: sid, name_tc: sid }),
      }));
      return sendJson(res, 200, {
        ok: true,
        route: r,
        stops,
        jointRoutes: ref.jointRoutes[rid] || [],
        geometry: ref.shapesManifest[rid] || null,
      });
    }
    case 'planRoute': {
      return sendJson(res, 200, serverPlanRoute(params));
    }
    case 'cityRoutes': {
      try {
        return sendJson(res, 200, await handleCityRoutes(params));
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }
    case 'cityRouteStops': {
      try {
        return sendJson(res, 200, await handleCityRouteStops(params));
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }
    case 'cityStopEta': {
      try {
        return sendJson(res, 200, await handleCityStopEta(params));
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }
    case 'cityNearbyStops': {
      try {
        return sendJson(res, 200, await handleCityNearbyStops(params));
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }
    case 'cityPlan': {
      try {
        return sendJson(res, 200, await handleCityPlan(params));
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }
    default:
      return sendJson(res, 404, { ok: false, error: `Unknown action: ${actionName}` });
  }
}

function serveStatic(req, res, urlObj) {
  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === '/' || reqPath === '/widget' || reqPath.startsWith('/route/') || reqPath.startsWith('/stops') || reqPath.startsWith('/plan')) {
    reqPath = '/index.html';
  }
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const publicFallback = path.join(ROOT, 'public', safePath);
    if (fs.existsSync(publicFallback) && !fs.statSync(publicFallback).isDirectory()) {
      filePath = publicFallback;
    } else {
      filePath = path.join(DIST_DIR, 'index.html');
    }
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not built yet. Run npm run build.');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': mime };
  if (filePath.includes(`${path.sep}data${path.sep}`) || filePath.includes(`${path.sep}assets${path.sep}`)) {
    headers['Cache-Control'] = 'public, max-age=3600';
  } else {
    headers['Cache-Control'] = 'no-cache';
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Test-Isolated, X-Test-Session',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }
  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const p = urlObj.pathname;
  if (p.startsWith('/api/action/')) {
    const name = p.slice('/api/action/'.length).replace(/\/+$/, '');
    return handleAction(name, req, res, urlObj);
  }
  if (p.startsWith('/api/')) {
    const name = p.slice('/api/'.length).replace(/\/+$/, '');
    return handleAction(name, req, res, urlObj);
  }
  return serveStatic(req, res, urlObj);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Transit ETA server listening on http://127.0.0.1:${PORT}`);
});
