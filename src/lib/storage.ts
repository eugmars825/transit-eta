import type {
  AppSettings,
  AppState,
  CityId,
  FavouriteItem,
  ReminderItem,
  TransitRoute,
} from '../types/transit';

declare const __APP_EDITION__: string;

const LOCAL_KEY = 'transit_eta_hk_state_v1';

export function isStandaloneEdition(): boolean {
  if (typeof window !== 'undefined' && (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
    return true;
  }
  return typeof __APP_EDITION__ !== 'undefined' && __APP_EDITION__ === 'standalone';
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
}

export function defaultSettings(): AppSettings {
  return {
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
  };
}

export function defaultAppState(): AppState {
  return {
    favourites: [],
    reminders: [],
    customRedRoutes: [],
    settings: defaultSettings(),
  };
}

const VALID_CITIES = new Set<CityId>(['hk', 'lon', 'sg', 'tpe', 'sel', 'syd', 'mel']);

function normalizeState(raw: Partial<AppState> | null | undefined): AppState {
  const base = defaultAppState();
  const s = raw || {};
  const settings: AppSettings = { ...base.settings, ...(s.settings || {}) };
  if ((settings.tab as string) === 'settings') {
    settings.tab = 'transit';
  }
  if (!VALID_CITIES.has(settings.city)) {
    settings.city = 'hk';
  }
  settings.autoCityGps = Boolean(settings.autoCityGps);
  return {
    favourites: Array.isArray(s.favourites) ? s.favourites : [],
    reminders: Array.isArray(s.reminders) ? s.reminders : [],
    customRedRoutes: Array.isArray(s.customRedRoutes) ? s.customRedRoutes : [],
    settings,
  };
}

function testHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const sp = new URLSearchParams(window.location.search);
  const isolated = sp.get('isolated') === '1' || window.sessionStorage?.getItem('test_isolated') === '1';
  if (!isolated) return {};
  const sid = sp.get('session') || window.sessionStorage?.getItem('test_session') || 'pw';
  return { 'X-Test-Isolated': '1', 'X-Test-Session': sid };
}

async function callAction<T>(name: string, payload?: unknown): Promise<T> {
  if (isStandaloneEdition()) throw new Error(`${name}: no backend in standalone edition`);
  const resp = await fetch(`/api/action/${name}`, {
    method: payload !== undefined ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...testHeaders(),
    },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  if (!resp.ok) {
    throw new Error(`Action ${name} failed: HTTP ${resp.status}`);
  }
  return resp.json() as Promise<T>;
}

function readLocalState(): AppState {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return defaultAppState();
    const norm = normalizeState(JSON.parse(raw));
    return norm;
  } catch {
    return defaultAppState();
  }
}

function writeLocalState(st: AppState): void {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(normalizeState(st)));
  } catch {
    // ignore quota errors
  }
}

export async function loadAppState(): Promise<AppState> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    writeLocalState(st);
    return st;
  }
  try {
    const res = await callAction<AppState & { ok: boolean }>('getstate');
    return normalizeState(res);
  } catch {
    return readLocalState();
  }
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    st.settings[key] = value;
    writeLocalState(st);
    return;
  }
  await callAction('savesetting', { key, value }).catch(() => {});
}

export async function toggleFavouriteAction(item: FavouriteItem): Promise<FavouriteItem[]> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    const idx = st.favourites.findIndex((f) => f.id === item.id);
    if (idx >= 0) st.favourites.splice(idx, 1);
    else st.favourites.push({ ...item, savedAt: new Date().toISOString() });
    writeLocalState(st);
    return st.favourites;
  }
  const res = await callAction<{ favourites: FavouriteItem[] }>('togglefavourite', { item });
  return res.favourites;
}

export async function addReminderAction(reminder: ReminderItem): Promise<ReminderItem[]> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    st.reminders = st.reminders.filter((r) => r.id !== reminder.id).concat({ ...reminder, createdAt: new Date().toISOString() });
    writeLocalState(st);
    return st.reminders;
  }
  const res = await callAction<{ reminders: ReminderItem[] }>('addreminder', { reminder });
  return res.reminders;
}

export async function cancelReminderAction(id: string): Promise<ReminderItem[]> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    st.reminders = st.reminders.filter((r) => r.id !== id);
    writeLocalState(st);
    return st.reminders;
  }
  const res = await callAction<{ reminders: ReminderItem[] }>('cancelreminder', { id });
  return res.reminders;
}

export async function addCustomRedRouteAction(routeItem: Partial<TransitRoute>): Promise<TransitRoute[]> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    const id = routeItem.id || `RMB|CUSTOM-${Date.now()}`;
    const entry: TransitRoute = {
      id,
      operator: 'RMB',
      route: String(routeItem.route || 'RMB').trim(),
      orig_en: String(routeItem.orig_en || '').trim(),
      orig_tc: String(routeItem.orig_tc || routeItem.orig_en || '').trim(),
      dest_en: String(routeItem.dest_en || '').trim(),
      dest_tc: String(routeItem.dest_tc || routeItem.dest_en || '').trim(),
      fare: routeItem.fare ?? null,
      notes: routeItem.notes || '',
      stops: [],
      custom: true,
      scheduledOnly: true,
    };
    st.customRedRoutes = st.customRedRoutes.filter((r) => r.id !== id).concat(entry);
    writeLocalState(st);
    return st.customRedRoutes;
  }
  const res = await callAction<{ customRedRoutes: TransitRoute[] }>('addcustomredroute', { routeItem });
  return res.customRedRoutes;
}

export async function deleteCustomRedRouteAction(id: string): Promise<TransitRoute[]> {
  if (isStandaloneEdition()) {
    const st = readLocalState();
    st.customRedRoutes = st.customRedRoutes.filter((r) => r.id !== id);
    writeLocalState(st);
    return st.customRedRoutes;
  }
  const res = await callAction<{ customRedRoutes: TransitRoute[] }>('deletecustomredroute', { id });
  return res.customRedRoutes;
}

export async function fetchExternalJson<T>(
  url: string,
  opts?: { useProxy?: boolean; timeoutMs?: number }
): Promise<T> {
  const useProxy = opts?.useProxy ?? false;
  if (!isStandaloneEdition() && useProxy) {
    const res = await callAction<{ ok: boolean; data: T; error?: string }>('proxyjson', { url });
    if (!res.ok) throw new Error(res.error || 'Proxy error');
    return res.data;
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? 12000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchExternalText(url: string, opts?: { useProxy?: boolean }): Promise<string> {
  const useProxy = opts?.useProxy ?? false;
  if (!isStandaloneEdition() && useProxy) {
    const res = await callAction<{ ok: boolean; data: string; error?: string }>('proxytext', { url });
    if (!res.ok) throw new Error(res.error || 'Proxy error');
    return res.data;
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    window.clearTimeout(timer);
  }
}
