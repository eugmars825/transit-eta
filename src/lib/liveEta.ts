import { useEffect, useRef, useState } from 'react';
import type {
  EtaDisplayMode,
  EtaEntry,
  EtaKind,
  Lang,
  OperatorCode,
  PhysicalStop,
  TransitRoute,
} from '../types/transit';
import type { ReferenceStore } from './dataStore';
import { sanitizeEnDisplay } from './i18n';
import { MTR_LINES, STATION_NAME_MAP } from './mtrData';
import { fetchExternalJson, isCapacitorNative, isStandaloneEdition } from './storage';

const KMB_BASE = 'https://data.etabus.gov.hk/v1/transport/kmb';
const CTB_BASE = 'https://rt.data.gov.hk/v2/transport/citybus';
const NLB_BASE = 'https://rt.data.gov.hk/v2/transport/nlb';
const GMB_BASE = 'https://data.etagmb.gov.hk';
const MTR_BASE = 'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php';
const MTRBUS_BASE = 'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule';
const LRT_BASE = 'https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule';
const TRAM_BASE = 'https://api.hktramways.com/api/v1/tram-eta';
const SUNFERRY_BASE = 'https://www.sunferry.com.hk/eta/';
const HKKF_BASE = 'https://www.hkkfeta.com/opendata/eta';

function minsFromIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((t - Date.now()) / 60000));
}

function classifyBusRemark(rmkEn: string | undefined, rmkTc: string | undefined): EtaKind {
  const s = `${rmkEn || ''} ${rmkTc || ''}`.toLowerCase();
  if (s.includes('scheduled') || s.includes('原定班次') || s.includes('預定班次')) {
    return 'scheduled_estimate';
  }
  return 'live_gps';
}

export async function fetchKmbRouteEta(route: string, serviceType = '1'): Promise<Map<string, EtaEntry[]>> {
  const data = await fetchExternalJson<{ data?: Record<string, unknown>[] }>(
    `${KMB_BASE}/route-eta/${encodeURIComponent(route)}/${encodeURIComponent(serviceType)}`
  );
  const bySeq = new Map<string, EtaEntry[]>();
  for (const row of data?.data || []) {
    const dir = String(row.dir || '').toUpperCase().startsWith('I') ? 'I' : 'O';
    const seq = Number(row.seq);
    const key = `${dir}|${seq}`;
    const etaIso = (row.eta as string | null) || null;
    const entry: EtaEntry = {
      minutes: minsFromIso(etaIso),
      etaIso,
      operator: 'KMB',
      operatorLabel: 'KMB',
      dest_en: sanitizeEnDisplay(String(row.dest_en || ''), route),
      dest_tc: String(row.dest_tc || row.dest_en || ''),
      kind: classifyBusRemark(row.rmk_en as string | undefined, row.rmk_tc as string | undefined),
      remark_en: sanitizeEnDisplay(row.rmk_en as string | undefined, ''),
      remark_tc: (row.rmk_tc as string | undefined) || '',
    };
    const arr = bySeq.get(key) || [];
    arr.push(entry);
    bySeq.set(key, arr);
  }
  return bySeq;
}

export async function fetchKmbStopEta(
  stopId: string,
  routeFilter?: string,
  operatorOverride: 'KMB' | 'LWB' = 'KMB'
): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{ data?: Record<string, unknown>[] }>(
    `${KMB_BASE}/stop-eta/${encodeURIComponent(stopId)}`
  );
  const out: EtaEntry[] = [];
  for (const row of data?.data || []) {
    const rt = String(row.route || '').toUpperCase();
    if (routeFilter && rt !== routeFilter.toUpperCase()) continue;
    const etaIso = (row.eta as string | null) || null;
    if (!etaIso && !row.rmk_en) continue;
    out.push({
      minutes: minsFromIso(etaIso),
      etaIso,
      operator: operatorOverride,
      operatorLabel: `${operatorOverride} ${rt}`,
      dest_en: sanitizeEnDisplay(String(row.dest_en || ''), rt),
      dest_tc: String(row.dest_tc || row.dest_en || ''),
      kind: classifyBusRemark(row.rmk_en as string | undefined, row.rmk_tc as string | undefined),
      remark_en: sanitizeEnDisplay(row.rmk_en as string | undefined, ''),
      remark_tc: (row.rmk_tc as string | undefined) || '',
    });
  }
  return out;
}

export async function fetchCtbStopRouteEta(stopId: string, route: string): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{ data?: Record<string, unknown>[] }>(
    `${CTB_BASE}/eta/CTB/${encodeURIComponent(stopId)}/${encodeURIComponent(route)}`
  );
  const out: EtaEntry[] = [];
  for (const row of data?.data || []) {
    const etaIso = (row.eta as string | null) || null;
    out.push({
      minutes: minsFromIso(etaIso),
      etaIso,
      operator: 'CTB',
      operatorLabel: `CTB ${route}`,
      dest_en: sanitizeEnDisplay(String(row.dest_en || ''), route),
      dest_tc: String(row.dest_tc || row.dest_en || ''),
      kind: classifyBusRemark(row.rmk_en as string | undefined, row.rmk_tc as string | undefined),
      remark_en: sanitizeEnDisplay(row.rmk_en as string | undefined, ''),
      remark_tc: (row.rmk_tc as string | undefined) || '',
    });
  }
  return out;
}

export async function fetchNlbStopRouteEta(routeId: string, stopId: string): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{ estimatedArrivals?: Record<string, unknown>[] }>(
    `${NLB_BASE}/stop.php?action=estimatedArrivals&routeId=${encodeURIComponent(routeId)}&stopId=${encodeURIComponent(stopId)}&language=en`
  );
  const out: EtaEntry[] = [];
  for (const row of data?.estimatedArrivals || []) {
    const departed = Number(row.departed) === 1;
    const noGps = Number(row.noGPS) === 1;
    const rawTime = String(row.estimatedArrivalTime || '');
    // Format from NLB: "YYYY-MM-DD HH:mm:ss" (HKT +08:00)
    const iso = rawTime ? rawTime.replace(' ', 'T') + '+08:00' : null;
    const mins = minsFromIso(iso);
    if (departed) {
      out.push({
        minutes: null,
        etaIso: iso,
        operator: 'NLB',
        operatorLabel: 'NLB',
        dest_en: sanitizeEnDisplay(String(row.routeVariantName || ''), 'NLB'),
        dest_tc: String(row.routeVariantName || ''),
        kind: 'scheduled_departure',
        departed: true,
        remark_en: 'Departed',
        remark_tc: '已開出',
      });
    } else {
      out.push({
        minutes: mins,
        etaIso: iso,
        operator: 'NLB',
        operatorLabel: 'NLB',
        dest_en: sanitizeEnDisplay(String(row.routeVariantName || ''), 'NLB'),
        dest_tc: String(row.routeVariantName || ''),
        kind: noGps ? 'scheduled_estimate' : 'live_gps',
        remark_en: noGps ? 'Scheduled (no GPS)' : 'Live GPS',
        remark_tc: noGps ? '預定班次 (無GPS)' : '實時定位',
      });
    }
  }
  return out;
}

export async function fetchGmbStopEta(routeId: number, routeSeq: number, stopSeq: number): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{ data?: { enabled?: boolean; eta?: Record<string, unknown>[] } }>(
    `${GMB_BASE}/eta/route-stop/${routeId}/${routeSeq}/${stopSeq}`,
    { useProxy: false }
  ).catch(() =>
    fetchExternalJson<{ data?: { enabled?: boolean; eta?: Record<string, unknown>[] } }>(
      `${GMB_BASE}/eta/route-stop/${routeId}/${routeSeq}/${stopSeq}`,
      { useProxy: true }
    )
  );
  const out: EtaEntry[] = [];
  for (const row of data?.data?.eta || []) {
    const mins = typeof row.diff === 'number' ? Math.max(0, row.diff) : minsFromIso(row.timestamp as string | null);
    out.push({
      minutes: mins,
      etaIso: (row.timestamp as string | null) || null,
      operator: 'GMB',
      operatorLabel: 'GMB',
      dest_en: '',
      dest_tc: '',
      kind: 'live_gps',
      remark_en: sanitizeEnDisplay(row.remarks_en as string | undefined, ''),
      remark_tc: (row.remarks_tc as string | undefined) || '',
    });
  }
  return out;
}

export class EtaUnavailableError extends Error {
  reason_en: string;
  reason_tc: string;
  constructor(reason_en: string, reason_tc: string) {
    super(reason_en);
    this.reason_en = reason_en;
    this.reason_tc = reason_tc;
  }
}

export async function fetchMtrStationEta(line: string, stationCode: string, store?: ReferenceStore): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{
    status?: number;
    message?: string;
    isdelay?: string;
    data?: Record<string, { UP?: Record<string, unknown>[]; DOWN?: Record<string, unknown>[] }>;
  }>(`${MTR_BASE}?line=${encodeURIComponent(line)}&sta=${encodeURIComponent(stationCode)}&lang=EN`, {
    useProxy: !isStandaloneEdition(),
  }).catch(() => {
    throw new EtaUnavailableError('MTR real-time service could not be reached', '無法連接港鐵實時服務');
  });
  if (data && data.status === 0) {
    throw new EtaUnavailableError(
      data.message ? `MTR: ${data.message}` : 'MTR reports no service at this station right now',
      '港鐵現時沒有此站班次資料'
    );
  }
  const key = `${line}-${stationCode}`;
  const block = data?.data?.[key];
  if (!block || ((block.UP || []).length === 0 && (block.DOWN || []).length === 0)) {
    throw new EtaUnavailableError('No trains listed for this station right now (outside service hours or suspended)', '此站暫無列車資料 (非服務時間或暫停服務)');
  }
  const isDelay = String(data?.isdelay || '').toUpperCase() === 'Y';
  const lineMeta = MTR_LINES.find((l) => l.code === line);
  const out: EtaEntry[] = [];
  for (const dir of ['UP', 'DOWN'] as const) {
    for (const row of block[dir] || []) {
      const destCode = String(row.dest || '');
      const stMeta = store?.mtrStations[destCode];
      const fb = STATION_NAME_MAP[destCode];
      const ttnt = Number(row.ttnt);
      const dest_en = sanitizeEnDisplay(stMeta?.name_en || fb?.en || '', destCode || 'MTR');
      out.push({
        minutes: Number.isFinite(ttnt) ? Math.max(0, ttnt) : minsFromIso(String(row.time || '').replace(' ', 'T') + '+08:00'),
        etaIso: row.time ? String(row.time).replace(' ', 'T') + '+08:00' : null,
        operator: 'MTR',
        operatorLabel: lineMeta ? lineMeta.name_en : line,
        dest_en,
        dest_tc: stMeta?.name_tc || fb?.tc || dest_en,
        // Live only when the feed marks the row valid and its source is the plain "-".
        // Any other value (e.g. "+") is not confirmed live, so it is shown as scheduled.
        kind: String(row.valid ?? 'Y').toUpperCase() === 'N' || (row.source != null && String(row.source).trim() !== '-')
          ? 'scheduled_estimate'
          : 'live_gps',
        platform: String(row.plat || ''),
        direction: dir,
        lineName_en: lineMeta?.name_en || line,
        lineName_tc: lineMeta?.name_tc || line,
        isDelay,
      });
    }
  }
  out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
  return out;
}

export async function fetchLrtStationEta(stationId: number, routeFilter?: string): Promise<EtaEntry[]> {
  const data = await fetchExternalJson<{
    platform_list?: { platform_id: number; route_list?: Record<string, unknown>[] }[];
  }>(`${LRT_BASE}?station_id=${stationId}&with_special=1`, { useProxy: !isStandaloneEdition() });
  const out: EtaEntry[] = [];
  for (const p of data?.platform_list || []) {
    for (const r of p.route_list || []) {
      const rno = String(r.route_no || '').toUpperCase();
      if (routeFilter && rno !== routeFilter.toUpperCase()) continue;
      const tEn = String(r.time_en || '');
      const departing = /departing/i.test(tEn);
      const m = tEn.match(/(\d+)/);
      const mins = departing ? 0 : m ? Number(m[1]) : null;
      out.push({
        minutes: mins,
        etaIso: null,
        operator: 'LRT',
        operatorLabel: `LRT ${rno} · P${p.platform_id}`,
        dest_en: sanitizeEnDisplay(String(r.dest_en || ''), rno),
        dest_tc: String(r.dest_ch || r.dest_en || ''),
        kind: 'live_gps',
        platform: String(p.platform_id),
        cars: Number(r.train_length || 1),
        remark_en: departing ? 'Departing' : Number(r.special) === 1 ? 'Special' : undefined,
        remark_tc: departing ? '正在離開' : Number(r.special) === 1 ? '特別班次' : undefined,
      });
    }
  }
  out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
  return out;
}

export async function fetchTramStopEta(
  stopCode: string,
  direction: 'westbound' | 'eastbound'
): Promise<{ items: EtaEntry[]; corsBlocked?: boolean }> {
  // Standalone browser PWA cannot read api.hktramways.com due to missing CORS header
  if (isStandaloneEdition() && !isCapacitorNative()) {
    return { items: [], corsBlocked: true };
  }
  const url = `${TRAM_BASE}/${encodeURIComponent(stopCode)}/${direction}`;
  const data = await fetchExternalJson<{
    success?: boolean;
    data?: { etas?: Record<string, unknown>[] };
  }>(url, { useProxy: !isCapacitorNative() });
  const out: EtaEntry[] = [];
  for (const row of data?.data?.etas || []) {
    const minsRaw = Number(row.arriving_in);
    const actual = String(row.eta_type || '').toUpperCase() === 'ACTUAL';
    out.push({
      minutes: Number.isFinite(minsRaw) ? minsRaw : null,
      etaIso: null,
      operator: 'TRAM',
      operatorLabel: sanitizeEnDisplay(String(row.route || 'Tram'), 'Tram'),
      dest_en: sanitizeEnDisplay(String(row.destination || ''), 'Tram'),
      dest_tc: String(row.destination || ''),
      kind: actual ? 'live_gps' : 'scheduled_estimate',
      remark_en: actual ? 'Live GPS' : 'Scheduled',
      remark_tc: actual ? '實時' : '預定',
    });
  }
  return { items: out };
}

function resolveDayTypeKey(now = new Date()): 'weekday' | 'saturday' | 'holiday' {
  const day = now.getDay();
  if (day === 0) return 'holiday';
  if (day === 6) return 'saturday';
  return 'weekday';
}

export function getScheduledFerryDepartures(route: TransitRoute, now = new Date()): EtaEntry[] {
  const key = resolveDayTypeKey(now);
  const times = route.timetables?.[key] || route.timetables?.weekday || [];
  const curMin = now.getHours() * 60 + now.getMinutes();
  const out: EtaEntry[] = [];
  for (const t of times) {
    const [hh, mm] = t.split(':').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue;
    const tMin = hh * 60 + mm;
    let diff = tMin - curMin;
    if (diff < -1) continue;
    if (diff < 0) diff = 0;
    out.push({
      minutes: diff,
      etaIso: null,
      timeText: t,
      operator: 'FERRY',
      operatorLabel: route.ferryOperator || 'Ferry',
      dest_en: route.dest_en,
      dest_tc: route.dest_tc,
      kind: 'scheduled_departure',
      remark_en: `Scheduled ${t}`,
      remark_tc: `航班 ${t}`,
    });
    if (out.length >= 4) break;
  }
  return out;
}

export async function fetchFerryEta(route: TransitRoute): Promise<EtaEntry[]> {
  if (route.liveEtaSource === 'sunferry' && route.liveEtaKey) {
    const d = await fetchExternalJson<{ data?: Record<string, unknown>[] }>(
      `${SUNFERRY_BASE}?route=${encodeURIComponent(route.liveEtaKey)}`
    ).catch(() => null);
    const items: EtaEntry[] = [];
    for (const row of d?.data || []) {
      const etaTime = String(row.eta || row.depart_time || '');
      let mins: number | null = null;
      const m = etaTime.match(/^(\d{1,2}):(\d{2})/);
      if (m) {
        const now = new Date();
        const target = new Date(now);
        target.setHours(Number(m[1]), Number(m[2]), 0, 0);
        mins = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60000));
      }
      items.push({
        minutes: mins,
        etaIso: null,
        timeText: etaTime,
        operator: 'FERRY',
        operatorLabel: 'Sun Ferry',
        dest_en: route.dest_en,
        dest_tc: route.dest_tc,
        kind: 'live_vessel',
        vessel: String(row.vesselcode || ''),
        remark_en: sanitizeEnDisplay(String(row.message || row.remark || ''), etaTime ? `ETA ${etaTime}` : ''),
        remark_tc: String(row.message || row.remark || ''),
      });
    }
    if (items.length > 0) return items.slice(0, 4);
  }
  if (route.liveEtaSource === 'hkkf' && route.liveEtaKey) {
    const [, rid, dir] = route.liveEtaKey.split(':');
    const d = await fetchExternalJson<{ data?: Record<string, unknown>[] }>(
      `${HKKF_BASE}/${encodeURIComponent(rid)}/${encodeURIComponent(dir)}`
    ).catch(() => null);
    const items: EtaEntry[] = [];
    for (const row of d?.data || []) {
      const etaIso = (row.ETA as string | null) || null;
      items.push({
        minutes: minsFromIso(etaIso),
        etaIso,
        timeText: String(row.session_time || ''),
        operator: 'FERRY',
        operatorLabel: 'HKKF',
        dest_en: route.dest_en,
        dest_tc: route.dest_tc,
        kind: 'live_vessel',
        remark_en: row.session_time ? sanitizeEnDisplay(`Sailing ${row.session_time}`, 'Scheduled sailing') : '',
        remark_tc: row.session_time ? `${row.session_time} 開出` : '',
      });
    }
    if (items.length > 0) return items.slice(0, 4);
  }
  return getScheduledFerryDepartures(route);
}

export function getScheduledBusDepartures(route: TransitRoute, now = new Date()): EtaEntry[] {
  const key = resolveDayTypeKey(now);
  const times = route.timetables?.[key] || route.timetables?.weekday || [];
  const curMin = now.getHours() * 60 + now.getMinutes();
  const opLbl =
    route.operator === 'DB'
      ? 'Discovery Bay'
      : route.operator === 'PI'
      ? 'Park Island'
      : route.operator === 'XB'
      ? 'Port Bus'
      : route.operator === 'MTRB'
      ? 'MTR Bus'
      : route.operator;
  const out: EtaEntry[] = [];
  for (const t of times) {
    const [hh, mm] = t.split(':').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue;
    const tMin = hh * 60 + mm;
    let diff = tMin - curMin;
    if (diff < -1) continue;
    if (diff < 0) diff = 0;
    out.push({
      minutes: diff,
      etaIso: null,
      timeText: t,
      operator: route.operator,
      operatorLabel: `${opLbl} ${route.route}`,
      dest_en: route.dest_en,
      dest_tc: route.dest_tc,
      kind: 'scheduled_departure',
      remark_en: `Scheduled ${t}`,
      remark_tc: `預定班次 ${t}`,
    });
    if (out.length >= 4) break;
  }
  return out;
}

export async function fetchMtrBusRouteEta(route: TransitRoute, stopId: string): Promise<EtaEntry[]> {
  let d: { busStop?: { busStopId?: string; bus?: Record<string, unknown>[] }[] } | null = null;
  const body = JSON.stringify({ language: 'en', routeName: route.route });
  try {
    if (isStandaloneEdition()) {
      const r = await fetch(MTRBUS_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (r.ok) d = await r.json();
    } else {
      const r = await fetch('/api/action/proxyjson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: MTRBUS_BASE, method: 'POST', body }),
      });
      const wrapped = await r.json();
      if (wrapped?.ok) d = wrapped.data;
    }
  } catch {
    d = null;
  }
  const out: EtaEntry[] = [];
  for (const bs of d?.busStop || []) {
    if (stopId && bs.busStopId && bs.busStopId !== stopId) continue;
    for (const b of bs.bus || []) {
      const sec = Number(b.arrivalTimeInSecond ?? b.departureTimeInSecond);
      if (!Number.isFinite(sec) || sec > 10000) continue;
      const mins = Math.max(0, Math.round(sec / 60));
      const isLive = String(b.isScheduled || '0') !== '1';
      out.push({
        minutes: mins,
        etaIso: null,
        operator: 'MTRB',
        operatorLabel: `MTR Bus ${route.route}`,
        dest_en: route.dest_en,
        dest_tc: route.dest_tc,
        kind: isLive ? 'live_gps' : 'scheduled_estimate',
        remark_en: b.arrivalTimeText ? String(b.arrivalTimeText) : isLive ? 'Live GPS' : 'Scheduled',
        remark_tc: b.arrivalTimeText ? String(b.arrivalTimeText) : isLive ? '實時定位' : '預定班次',
      });
    }
  }
  if (out.length > 0) {
    out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
    return out.slice(0, 4);
  }
  return getScheduledBusDepartures(route);
}

function localPeakInterval(utcOffsetHours: number, peakMin = 4, offPeakMin = 6): number {
  const d = new Date(Date.now() + utcOffsetHours * 3600 * 1000);
  const h = d.getUTCHours();
  return h >= 7 && h <= 21 ? peakMin : offPeakMin;
}

function buildClientHeadwayEtas(opts: {
  operator: OperatorCode;
  operatorLabel: string;
  dest_en?: string;
  dest_tc?: string;
  intervalMin?: number;
  count?: number;
  remark_en?: string;
  remark_tc?: string;
}): EtaEntry[] {
  const iv = Math.max(2, Math.min(30, Math.round(Number(opts.intervalMin) || 8)));
  const nowMs = Date.now();
  const minInHr = Math.floor(nowMs / 60000) % 60;
  const firstOffset = Math.max(1, iv - (minInHr % iv));
  const count = opts.count ?? 3;
  const items: EtaEntry[] = [];
  for (let i = 0; i < count; i++) {
    const mins = firstOffset + i * iv;
    items.push({
      minutes: mins,
      etaIso: new Date(nowMs + mins * 60000).toISOString(),
      operator: opts.operator,
      operatorLabel: opts.operatorLabel,
      dest_en: opts.dest_en || `Every ${iv} min`,
      dest_tc: opts.dest_tc || `約 ${iv} 分鐘一班`,
      kind: 'scheduled_estimate',
      remark_en: opts.remark_en || 'Scheduled headway',
      remark_tc: opts.remark_tc || '預計班距',
    });
  }
  return items;
}

async function fetchCityStopEtaBackend(params: Record<string, unknown>): Promise<EtaEntry[]> {
  const city = String(params.city || '');
  const stopId = String(params.stopId || '');
  const route = params.route ? String(params.route) : '';
  const opParam = (params.operator as OperatorCode | undefined) || undefined;
  const destEn = params.dest_en ? String(params.dest_en) : '';
  const destTc = params.dest_tc ? String(params.dest_tc) : destEn;

  if (isStandaloneEdition()) {
    if (city === 'lon') {
      if (stopId && !stopId.startsWith('TFL:SYN:')) {
        const rows = await fetchExternalJson<Record<string, unknown>[]>(
          `https://api.tfl.gov.uk/StopPoint/${encodeURIComponent(stopId)}/Arrivals`
        ).catch(() => []);
        const f = route.toLowerCase();
        const parseRows = (filterStr: string) =>
          rows
            .filter(
              (r) =>
                !filterStr ||
                String(r.lineName || '').toLowerCase() === filterStr ||
                String(r.lineId || '').toLowerCase() === filterStr
            )
            .map((r) => {
              const sec = Number(r.timeToStation || 0);
              const mins = Math.max(0, Math.round(sec / 60));
              return {
                minutes: mins,
                etaIso: (r.expectedArrival as string) || new Date(Date.now() + mins * 60000).toISOString(),
                operator: 'TFL' as OperatorCode,
                operatorLabel: `TfL ${r.lineName || ''}`,
                dest_en: String(r.destinationName || r.towards || ''),
                dest_tc: String(r.destinationName || r.towards || ''),
                kind: 'live_gps' as EtaKind,
                platform: r.platformName ? String(r.platformName) : undefined,
              };
            })
            .sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
        let out = parseRows(f);
        if (out.length === 0 && f) out = parseRows('');
        if (out.length > 0) return out.slice(0, 6);
      }
      return buildClientHeadwayEtas({
        operator: 'TFL',
        operatorLabel: route ? `TfL ${route}` : 'TfL',
        dest_en: destEn || (route ? `TfL ${route} headway` : 'TfL regular service'),
        dest_tc: destTc || (route ? `TfL ${route} 預計班次` : 'TfL 正常班次'),
        intervalMin: 7,
      });
    }

    if (city === 'sg') {
      if (stopId.startsWith('SGMRT:') || opParam === 'SGMRT') {
        const iv = localPeakInterval(8, 4, 6);
        return buildClientHeadwayEtas({
          operator: 'SGMRT',
          operatorLabel: route ? `MRT ${route}` : 'SMRT / SBS',
          dest_en: destEn || `Typical headway ${iv} min`,
          dest_tc: destTc || `班次約 ${iv} 分鐘`,
          intervalMin: iv,
          remark_en: 'Typical MRT service',
          remark_tc: '正常服務',
        });
      }
      if (stopId && !stopId.startsWith('SGBUS:SYN:')) {
        const d = await fetchExternalJson<{ services?: Record<string, unknown>[] }>(
          `https://arrivelah2.busrouter.sg/?id=${encodeURIComponent(stopId)}`
        ).catch(() => ({ services: [] }));
        const f = route.toUpperCase();
        const out: EtaEntry[] = [];
        for (const svc of d.services || []) {
          const no = String(svc.no || '').toUpperCase();
          if (f && no !== f) continue;
          for (const k of ['next', 'next2', 'next3']) {
            const item = svc[k] as Record<string, unknown> | null;
            if (!item?.time) continue;
            out.push({
              minutes: Math.max(0, Math.round(Number(item.duration_ms || 0) / 60000)),
              etaIso: String(item.time),
              operator: 'SGBUS',
              operatorLabel: `Bus ${no}`,
              dest_en: no,
              dest_tc: no,
              kind: 'live_gps',
            });
          }
        }
        if (out.length > 0) return out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999)).slice(0, 6);
      }
      return buildClientHeadwayEtas({
        operator: 'SGBUS',
        operatorLabel: route ? `Bus ${route}` : 'SG Bus',
        dest_en: destEn || `Bus ${route || ''} headway`,
        dest_tc: destTc || `巴士 ${route || ''} 預計班次`,
        intervalMin: 10,
      });
    }

    if (city === 'syd' || city === 'mel') {
      const op: OperatorCode = city === 'mel' ? 'MEL' : 'SYD';
      const region = city === 'mel' ? 'au3' : 'au2';
      if (stopId && !stopId.includes(':SYN:') && isCapacitorNative()) {
        const d = await fetchExternalJson<{ response?: { departures?: Record<string, unknown>[] } }>(
          `https://anytrip.com.au/api/v3/region/${region}/departures/${encodeURIComponent(stopId)}`
        ).catch(() => ({ response: { departures: [] } }));
        const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();
        const f = norm(route);
        const nowSec = Math.floor(Date.now() / 1000);
        const out: EtaEntry[] = [];
        for (const dep of d?.response?.departures || []) {
          const ti = dep.tripInstance as { trip?: { shortName?: string; route?: { name?: string; longName?: string }; headsign?: { headline?: string } } } | undefined;
          const sti = dep.stopTimeInstance as { departure?: { time?: number; delay?: number }; arrival?: { time?: number } } | undefined;
          const rName = String(ti?.trip?.route?.name || ti?.trip?.shortName || '');
          if (f && norm(rName) !== f) continue;
          const depTime = Number(sti?.departure?.time ?? sti?.arrival?.time);
          if (!Number.isFinite(depTime)) continue;
          const mins = Math.max(0, Math.round((depTime - nowSec) / 60));
          const isLive = Boolean(dep.vehicle || sti?.departure?.delay != null);
          const dest = String(ti?.trip?.headsign?.headline || ti?.trip?.route?.longName || rName);
          out.push({
            minutes: mins,
            etaIso: new Date(depTime * 1000).toISOString(),
            operator: op,
            operatorLabel: `${op} ${rName}`,
            dest_en: dest,
            dest_tc: dest,
            kind: isLive ? 'live_gps' : 'scheduled_departure',
          });
        }
        if (out.length > 0) return out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999)).slice(0, 6);
      }
      return buildClientHeadwayEtas({
        operator: op,
        operatorLabel: route ? `${op} ${route}` : op,
        dest_en: destEn || `${op} ${route || ''} headway`,
        dest_tc: destTc || `${op} ${route || ''} 預計班次`,
        intervalMin: 10,
      });
    }

    if (city === 'tpe') {
      if (stopId.startsWith('TPEMRT:') || opParam === 'TPEMRT') {
        const iv = localPeakInterval(8, 4, 6);
        return buildClientHeadwayEtas({
          operator: 'TPEMRT',
          operatorLabel: route ? `MRT ${route}` : 'Taipei Metro',
          dest_en: destEn || `Metro headway ${iv} min`,
          dest_tc: destTc || `捷運班距約 ${iv} 分鐘`,
          intervalMin: iv,
          remark_en: 'Metro schedule estimate',
          remark_tc: '捷運預計班次',
        });
      }
      const extId = String(params.externalLineId || '');
      if (extId.startsWith('NTPC:') && isCapacitorNative()) {
        const rawId = extId.slice(5);
        const rows = await fetchExternalJson<Record<string, unknown>[]>(
          `https://data.ntpc.gov.tw/api/datasets/07f7ccb3-ed00-43c4-966d-08e9dab24e95/json?routeid=${encodeURIComponent(rawId)}&size=300`
        ).catch(() => []);
        const hit = (Array.isArray(rows) ? rows : []).find((r) => String(r.stopid) === stopId);
        const sec = hit ? Number(hit.estimatetime) : NaN;
        if (hit && Number.isFinite(sec) && sec >= 0) {
          const mins = Math.max(0, Math.round(sec / 60));
          return [
            {
              minutes: mins,
              etaIso: new Date(Date.now() + mins * 60000).toISOString(),
              operator: 'TPEBUS',
              operatorLabel: route ? `Taipei ${route}` : `NTPC ${rawId}`,
              dest_en: destEn || route,
              dest_tc: destTc || route,
              kind: 'live_gps',
              remark_en: 'Live ETA',
              remark_tc: '實時動態',
            },
          ];
        }
      }
      return buildClientHeadwayEtas({
        operator: 'TPEBUS',
        operatorLabel: route ? `Taipei ${route}` : 'Taipei Bus',
        dest_en: destEn || `${route || 'Taipei Bus'} headway`,
        dest_tc: destTc || `${route || '台北公車'} 預計班次`,
        intervalMin: 12,
      });
    }

    if (city === 'sel') {
      const isSubway = stopId.startsWith('SELSUB:') || opParam === 'SELSUB';
      const iv = isSubway ? localPeakInterval(9, 4, 7) : Number(params.intervalMin) || 10;
      const op: OperatorCode = isSubway ? 'SELSUB' : 'SELBUS';
      return buildClientHeadwayEtas({
        operator: op,
        operatorLabel: route ? `Seoul ${route}` : isSubway ? 'Seoul Metro' : 'Seoul Bus',
        dest_en: destEn || `Headway ~${iv} min`,
        dest_tc: destTc || `預計班距約 ${iv} 分鐘`,
        intervalMin: iv,
        remark_en: isSubway ? `Seoul Metro headway ~${iv} min` : `TOPIS headway ~${iv} min`,
        remark_tc: isSubway ? `首爾地鐵預計班距約 ${iv} 分鐘` : `TOPIS 預計班距約 ${iv} 分鐘`,
      });
    }
    return [];
  }

  try {
    const resp = await fetch('/api/action/cityStopEta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { ok?: boolean; items?: EtaEntry[] };
      if (data.items && data.items.length > 0) return data.items;
    }
  } catch {
    // fallback below
  }

  const fallbackOp: OperatorCode =
    opParam ||
    (city === 'lon'
      ? 'TFL'
      : city === 'sg'
      ? stopId.startsWith('SGMRT:')
        ? 'SGMRT'
        : 'SGBUS'
      : city === 'tpe'
      ? stopId.startsWith('TPEMRT:')
        ? 'TPEMRT'
        : 'TPEBUS'
      : city === 'sel'
      ? stopId.startsWith('SELSUB:')
        ? 'SELSUB'
        : 'SELBUS'
      : city === 'mel'
      ? 'MEL'
      : 'SYD');
  return buildClientHeadwayEtas({
    operator: fallbackOp,
    operatorLabel: route ? `${fallbackOp} ${route}` : fallbackOp,
    dest_en: destEn || 'Scheduled headway',
    dest_tc: destTc || '預計班距',
    intervalMin: Number(params.intervalMin) || 8,
  });
}

/** Fetch ETAs for a specific stop on a RouteDetail, including Joint-Route partner merge! */
export async function fetchRouteStopEta(
  store: ReferenceStore,
  route: TransitRoute,
  stopId: string,
  seqIndex: number
): Promise<{ items: EtaEntry[]; corsBlocked?: boolean; unavailable?: { en: string; tc: string } }> {
  if (route.operator === 'RMB') {
    return { items: [] };
  }

  if (route.city && route.city !== 'hk') {
    const items = await fetchCityStopEtaBackend({
      city: route.city,
      stopId,
      route: route.route,
      operator: route.operator,
      dest_en: route.dest_en,
      dest_tc: route.dest_tc,
      externalLineId: route.externalLineId,
      goBack: route.goBack,
      intervalMin: route.intervalMin,
    }).catch(() => []);
    return { items, corsBlocked: false };
  }

  const allItems: EtaEntry[] = [];
  let corsBlocked = false;

  if (route.operator === 'KMB' || route.operator === 'LWB') {
    const kmbItems = await fetchKmbStopEta(stopId, route.route, route.operator).catch(() => []);
    allItems.push(...kmbItems);
  } else if (route.operator === 'MTRB') {
    const mbItems = await fetchMtrBusRouteEta(route, stopId).catch(() => getScheduledBusDepartures(route));
    allItems.push(...mbItems);
  } else if (route.operator === 'DB' || route.operator === 'PI' || route.operator === 'XB') {
    const schedItems = getScheduledBusDepartures(route);
    allItems.push(...schedItems);
  } else if (route.operator === 'CTB') {
    const ctbItems = await fetchCtbStopRouteEta(stopId, route.route).catch(() => []);
    allItems.push(...ctbItems);
  } else if (route.operator === 'NLB' && route.nlbId) {
    const nlbItems = await fetchNlbStopRouteEta(route.nlbId, stopId).catch(() => []);
    allItems.push(...nlbItems);
  } else if (route.operator === 'GMB' && route.routeId && route.routeSeq) {
    const gmbItems = await fetchGmbStopEta(route.routeId, route.routeSeq, seqIndex + 1).catch(() => []);
    allItems.push(...gmbItems);
  } else if (route.operator === 'MTR') {
    try {
      allItems.push(...(await fetchMtrStationEta(route.route, stopId, store)));
    } catch (e) {
      const ex = e instanceof EtaUnavailableError ? e : null;
      return {
        items: [],
        unavailable: {
          en: ex?.reason_en || 'MTR real-time service is unavailable',
          tc: ex?.reason_tc || '港鐵實時服務暫時不可用',
        },
      };
    }
  } else if (route.operator === 'LRT') {
    const st = store.stopsByOp.LRT?.[stopId];
    const sid = st?.stationId || Number(stopId);
    const lrtItems = await fetchLrtStationEta(sid, route.route).catch(() => []);
    allItems.push(...lrtItems);
  } else if (route.operator === 'TRAM') {
    const st = store.stopsByOp.TRAM?.[stopId];
    const code = st?.code || stopId.split('-').pop() || '76W';
    const dir = route.routeCode === 'EB' ? 'eastbound' : 'westbound';
    const res = await fetchTramStopEta(code === 'HVT' || code === 'SKT' || code === 'KTT' ? '76W' : code, dir).catch(() => ({
      items: [],
      corsBlocked: false,
    }));
    allItems.push(...res.items);
    if (res.corsBlocked) corsBlocked = true;
  } else if (route.operator === 'FERRY') {
    const fItems = await fetchFerryEta(route).catch(() => getScheduledFerryDepartures(route));
    allItems.push(...fItems);
  }

  // Joint-route merge (>=50% physical stop overlap within 150m; operator-aware dedupe)
  const partners = store.jointRoutes[route.id] || [];
  if (partners.length > 0 && (route.operator === 'KMB' || route.operator === 'LWB' || route.operator === 'CTB')) {
    const curStop = store.stopsByOp[route.operator]?.[stopId];
    if (curStop) {
      for (const pid of partners) {
        const pr = store.routesById.get(pid);
        if (!pr) continue;
        // Find matching physical stop within 150m on partner route
        let bestStopId: string | null = null;
        let bestDist = 150;
        for (const psid of pr.stops) {
          const pst = store.stopsByOp[pr.operator]?.[psid];
          if (!pst) continue;
          const dy = (pst.lat - curStop.lat) * 110735;
          const dx = (pst.lng - curStop.lng) * 102975;
          const d = Math.hypot(dx, dy);
          if (d <= bestDist) {
            bestDist = d;
            bestStopId = psid;
          }
        }
        if (bestStopId) {
          if (pr.operator === 'CTB') {
            const pItems = await fetchCtbStopRouteEta(bestStopId, pr.route).catch(() => []);
            allItems.push(...pItems);
          } else if (pr.operator === 'KMB' || pr.operator === 'LWB') {
            const pItems = await fetchKmbStopEta(bestStopId, pr.route, pr.operator).catch(() => []);
            allItems.push(...pItems);
          }
        }
      }
    }
  }

  // Operator-aware dedupe (never collapse KMB & CTB together; dedupe identical operator+minute+dest)
  const deduped: EtaEntry[] = [];
  const seen = new Set<string>();
  for (const it of allItems) {
    const k = `${it.operator}|${it.minutes ?? it.timeText ?? 'none'}|${it.dest_en}|${it.platform || ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(it);
  }
  deduped.sort((a, b) => (a.minutes ?? 9999) - (b.minutes ?? 9999));
  if (route.operator === 'MTR') {
    // Keep up to 2 arrivals per destination so both UP and DOWN directions remain visible
    const perDest = new Map<string, number>();
    const balanced: EtaEntry[] = [];
    for (const item of deduped) {
      const key = item.dest_en || item.platform || 'MTR';
      const cnt = perDest.get(key) || 0;
      if (cnt < 2) {
        perDest.set(key, cnt + 1);
        balanced.push(item);
      }
      if (balanced.length >= 6) break;
    }
    return { items: balanced, corsBlocked };
  }
  return { items: deduped.slice(0, 4), corsBlocked };
}

export interface StopBoardRow {
  routeId: string;
  operator: OperatorCode;
  route: string;
  dest_en: string;
  dest_tc: string;
  seq: number;
  stopId: string;
  etas: EtaEntry[];
  nextMinutes: number | null;
}

/** Fetch live departures across ALL routes at a deduplicated physical stop (for Stops bottom sheet / Widget). */
export async function fetchPhysicalStopBoard(
  store: ReferenceStore,
  ps: PhysicalStop,
  cityId = 'hk'
): Promise<StopBoardRow[]> {
  if (cityId !== 'hk') {
    const primaryRef = ps.stopRefs[0];
    if (primaryRef) {
      const items = await fetchCityStopEtaBackend({
        city: cityId,
        stopId: primaryRef.stopId,
        operator: primaryRef.op,
        dest_en: ps.name_en,
        dest_tc: ps.name_tc,
      }).catch(() => []);
      if (items.length > 0) {
        const grouped = new Map<string, EtaEntry[]>();
        for (const it of items) {
          const rLbl = it.operatorLabel || primaryRef.op;
          const arr = grouped.get(rLbl) || [];
          arr.push(it);
          grouped.set(rLbl, arr);
        }
        const outRows: StopBoardRow[] = [];
        for (const [rLbl, etas] of grouped.entries()) {
          const first = etas[0];
          const routeClean = rLbl.replace(/^(TfL|Bus|SYD|MEL|Route)\s+/i, '');
          const matchedRoute =
            store.routes.find((r) => r.route.toUpperCase() === routeClean.toUpperCase()) || null;
          outRows.push({
            routeId: matchedRoute?.id || `${first.operator}|${routeClean}`,
            operator: first.operator,
            route: routeClean,
            dest_en: first.dest_en || routeClean,
            dest_tc: first.dest_tc || first.dest_en || routeClean,
            seq: 1,
            stopId: primaryRef.stopId,
            etas: etas.slice(0, 3),
            nextMinutes: first.minutes,
          });
        }
        outRows.sort((a, b) => (a.nextMinutes ?? 9999) - (b.nextMinutes ?? 9999));
        return outRows;
      }
    }
  }

  // Fetch KMB/LWB stop-eta once per stopRef, MTR once per MTR stopRef, LRT once per LRT stopRef, etc.
  const kmbByRoute = new Map<string, EtaEntry[]>();
  const kmbStopIds = Array.from(
    new Set(ps.stopRefs.filter((r) => r.op === 'KMB' || r.op === 'LWB').map((r) => r.stopId))
  );
  await Promise.all(
    kmbStopIds.map(async (sid) => {
      const list = await fetchKmbStopEta(sid).catch(() => []);
      for (const it of list) {
        const rno = it.operatorLabel.replace(/^(?:KMB|LWB)\s+/, '');
        const arr = kmbByRoute.get(rno) || [];
        arr.push(it);
        kmbByRoute.set(rno, arr);
      }
    })
  );

  const lrtMap = new Map<string, EtaEntry[]>();
  const lrtStopIds = ps.stopRefs.filter((r) => r.op === 'LRT').map((r) => r.stopId);
  await Promise.all(
    lrtStopIds.map(async (sid) => {
      const list = await fetchLrtStationEta(Number(sid)).catch(() => []);
      for (const it of list) {
        const rno = it.operatorLabel.split(' ')[1] || '';
        const arr = lrtMap.get(rno) || [];
        arr.push(it);
        lrtMap.set(rno, arr);
      }
    })
  );

  const rows: StopBoardRow[] = [];
  // Cap concurrency for CTB/NLB/GMB/MTR lookups at 6 at a time
  const routeEntries = ps.routeIds
    .map((rid) => store.routesById.get(rid))
    .filter((r): r is TransitRoute => Boolean(r));

  const queue = [...routeEntries];
  const workers = Array.from({ length: Math.min(6, Math.max(1, queue.length)) }, async () => {
    while (queue.length > 0) {
      const r = queue.shift();
      if (!r) break;
      const refSet = new Set(ps.stopRefs.filter((sr) => sr.op === r.operator).map((sr) => sr.stopId));
      const seqIdx = r.stops.findIndex((s) => refSet.has(s));
      const matchedStopId = seqIdx >= 0 ? r.stops[seqIdx] : ps.stopRefs.find((sr) => sr.op === r.operator)?.stopId || '';
      if (!matchedStopId) continue;

      let etas: EtaEntry[] = [];
      if (r.operator === 'KMB' || r.operator === 'LWB') {
        etas = (kmbByRoute.get(r.route) || []).map((e) => ({
          ...e,
          operator: r.operator,
          operatorLabel: `${r.operator} ${r.route}`,
        })).slice(0, 3);
      } else if (r.operator === 'LRT') {
        etas = (lrtMap.get(r.route) || []).slice(0, 3);
      } else if (r.operator === 'RMB') {
        etas = [];
      } else {
        const res = await fetchRouteStopEta(store, r, matchedStopId, Math.max(0, seqIdx)).catch(() => ({ items: [] }));
        etas = res.items.slice(0, 3);
      }
      const nextMin = etas.find((e) => e.minutes != null)?.minutes ?? null;
      rows.push({
        routeId: r.id,
        operator: r.operator,
        route: r.route,
        dest_en: r.dest_en,
        dest_tc: r.dest_tc,
        seq: Math.max(0, seqIdx) + 1,
        stopId: matchedStopId,
        etas,
        nextMinutes: nextMin,
      });
    }
  });
  await Promise.all(workers);

  rows.sort((a, b) => {
    const am = a.nextMinutes ?? 9999;
    const bm = b.nextMinutes ?? 9999;
    if (am !== bm) return am - bm;
    return a.route.localeCompare(b.route);
  });
  return rows;
}

function formatLocalHm(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatEtaClock(item: EtaEntry): string | null {
  if (item.etaIso) {
    const dt = new Date(item.etaIso);
    if (!Number.isNaN(dt.getTime())) {
      return formatLocalHm(dt);
    }
  }
  if (item.timeText) {
    const m = item.timeText.match(/\b(\d{1,2}):(\d{2})\b/);
    if (m) {
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    }
  }
  if (item.minutes != null) {
    const dt = new Date(Date.now() + Math.max(0, item.minutes) * 60_000);
    return formatLocalHm(dt);
  }
  return null;
}

export function formatEtaCompact(item: EtaEntry, lang: Lang, mode: EtaDisplayMode = 'countdown'): string {
  if (item.departed) return lang === 'tc' ? '已開出' : 'Departed';
  if (mode === 'clock') {
    const clk = formatEtaClock(item);
    if (clk) return clk;
  }
  if (item.minutes != null) {
    if (item.minutes <= 0) return lang === 'tc' ? '即將' : 'Now';
    return `${item.minutes}m`;
  }
  return item.timeText || '-';
}

/** No-flicker live ETA hook retaining previous data across 30s refreshes. */
export function useNoFlickerEta<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  intervalMs = 30000
): {
  data: T | null;
  hasSettled: boolean;
  isRefreshing: boolean;
  lastUpdatedAt: number | null;
  refreshNow: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [hasSettled, setHasSettled] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const keyRef = useRef(key);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const runFetch = async (activeKey: string | null, resetOnKeyChange: boolean) => {
    if (!activeKey) return;
    if (resetOnKeyChange) {
      setData(null);
      setHasSettled(false);
      setLastUpdatedAt(null);
    }
    setIsRefreshing(true);
    try {
      const next = await fetcherRef.current();
      if (keyRef.current === activeKey) {
        setData(next);
        setHasSettled(true);
        setLastUpdatedAt(Date.now());
      }
    } catch {
      if (keyRef.current === activeKey) {
        setHasSettled(true);
      }
    } finally {
      if (keyRef.current === activeKey) {
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    keyRef.current = key;
    if (!key) {
      setData(null);
      setHasSettled(false);
      setLastUpdatedAt(null);
      return;
    }
    runFetch(key, true);
    const id = window.setInterval(() => runFetch(key, false), intervalMs);
    return () => window.clearInterval(id);
  }, [key, intervalMs]);

  return {
    data,
    hasSettled,
    isRefreshing,
    lastUpdatedAt,
    refreshNow: () => runFetch(keyRef.current, false),
  };
}
