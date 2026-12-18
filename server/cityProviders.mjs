import zlib from 'node:zlib';

const cacheStore = new Map();

function cachedFetch(key, ttlMs, loader) {
  const hit = cacheStore.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.promise;
  }
  const p = Promise.resolve()
    .then(loader)
    .catch((err) => {
      cacheStore.delete(key);
      throw err;
    });
  cacheStore.set(key, { expiresAt: Date.now() + ttlMs, promise: p });
  return p;
}

function havM(lat1, lng1, lat2, lng2) {
  const dy = (lat2 - lat1) * 110735;
  const dx = (lng2 - lng1) * 102975;
  return Math.hypot(dx, dy);
}

async function fetchJsonRaw(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 15000);
  try {
    const resp = await fetch(url, {
      method: opts.method || 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TransitETA/1.0',
        Accept: 'application/json,*/*',
        ...(opts.headers || {}),
      },
      body: opts.body,
    });
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} from ${url}: ${text.slice(0, 200)}`);
    }
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGunzipJson(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 TransitETA/1.0' },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${url}`);
    const ab = await resp.arrayBuffer();
    const buf = Buffer.from(ab);
    const out = url.endsWith('.gz') ? zlib.gunzipSync(buf) : buf;
    return JSON.parse(out.toString('utf8').replace(/^\uFEFF/, ''));
  } finally {
    clearTimeout(timer);
  }
}

function minsFromIso(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((t - Date.now()) / 60000));
}

function splitLongName(longName, fallbackName) {
  const s = String(longName || fallbackName || '').trim();
  for (const sep of [' <-> ', ' - ', ' to ', ' ⇄ ', ' — ']) {
    if (s.includes(sep)) {
      const idx = s.indexOf(sep);
      return [s.slice(0, idx).trim() || s, s.slice(idx + sep.length).trim() || s];
    }
  }
  return [s, s];
}

function decodeGooglePolyline(encoded) {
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
      points.push([Number(ptLat.toFixed(5)), Number(ptLng.toFixed(5))]);
    }
  }
  return points;
}

function buildHeadwayEtas({
  operator,
  operatorLabel,
  dest_en,
  dest_tc,
  intervalMin = 8,
  count = 3,
  remark_en = 'Scheduled headway',
  remark_tc = '預計班距',
  kind = 'scheduled_estimate',
  firstOffsetMin,
}) {
  const iv = Math.max(2, Math.min(30, Math.round(Number(intervalMin) || 8)));
  const nowMs = Date.now();
  const minuteInHour = Math.floor(nowMs / 60000) % 60;
  const computedOffset = Math.max(1, iv - (minuteInHour % iv));
  const start =
    typeof firstOffsetMin === 'number' && Number.isFinite(firstOffsetMin)
      ? Math.max(0, Math.round(firstOffsetMin))
      : computedOffset;
  const items = [];
  for (let i = 0; i < count; i++) {
    const mins = start + i * iv;
    items.push({
      minutes: mins,
      etaIso: new Date(nowMs + mins * 60000).toISOString(),
      operator,
      operatorLabel,
      dest_en: dest_en || `Every ${iv} min`,
      dest_tc: dest_tc || `約 ${iv} 分鐘一班`,
      kind,
      remark_en,
      remark_tc,
    });
  }
  return items;
}

function localPeakInterval(utcOffsetHours, peakMin = 4, offPeakMin = 6) {
  const d = new Date(Date.now() + utcOffsetHours * 3600 * 1000);
  const h = d.getUTCHours();
  return h >= 7 && h <= 21 ? peakMin : offPeakMin;
}

// ============================================================================
// TAIPEI METRO COMPLETE CORE LINES (STATION COORDS + NAMES)
// ============================================================================
const TAIPEI_MRT_LINES = [
  {
    code: 'BL',
    name_en: 'Bannan Line (Blue)',
    name_tc: '板南線 (藍線)',
    stops: [
      { id: 'TPEMRT:BL05', name_en: 'Banqiao', name_tc: '板橋', lat: 25.0143, lng: 121.4622 },
      { id: 'TPEMRT:BL08', name_en: 'Longshan Temple', name_tc: '龍山寺', lat: 25.0352, lng: 121.4998 },
      { id: 'TPEMRT:BL11', name_en: 'Ximen', name_tc: '西門', lat: 25.0421, lng: 121.5083 },
      { id: 'TPEMRT:BL12', name_en: 'Taipei Main Station', name_tc: '台北車站', lat: 25.0478, lng: 121.5170 },
      { id: 'TPEMRT:BL13', name_en: 'Shandao Temple', name_tc: '善導寺', lat: 25.0448, lng: 121.5232 },
      { id: 'TPEMRT:BL14', name_en: 'Zhongxiao Xinsheng', name_tc: '忠孝新生', lat: 25.0424, lng: 121.5329 },
      { id: 'TPEMRT:BL15', name_en: 'Zhongxiao Fuxing', name_tc: '忠孝復興', lat: 25.0416, lng: 121.5438 },
      { id: 'TPEMRT:BL16', name_en: 'Zhongxiao Dunhua', name_tc: '忠孝敦化', lat: 25.0415, lng: 121.5511 },
      { id: 'TPEMRT:BL17', name_en: 'Sun Yat-Sen Memorial Hall', name_tc: '國父紀念館', lat: 25.0413, lng: 121.5579 },
      { id: 'TPEMRT:BL18', name_en: 'Taipei City Hall', name_tc: '市政府', lat: 25.0412, lng: 121.5652 },
      { id: 'TPEMRT:BL22', name_en: 'Nangang', name_tc: '南港', lat: 25.0521, lng: 121.6067 },
    ],
  },
  {
    code: 'R',
    name_en: 'Tamsui-Xinyi Line (Red)',
    name_tc: '淡水信義線 (紅線)',
    stops: [
      { id: 'TPEMRT:R02', name_en: 'Xiangshan', name_tc: '象山', lat: 25.0328, lng: 121.5696 },
      { id: 'TPEMRT:R03', name_en: 'Taipei 101 / World Trade Center', name_tc: '台北101/世貿', lat: 25.0330, lng: 121.5637 },
      { id: 'TPEMRT:R05', name_en: 'Daan', name_tc: '大安', lat: 25.0330, lng: 121.5435 },
      { id: 'TPEMRT:R07', name_en: 'Dongmen', name_tc: '東門', lat: 25.0339, lng: 121.5287 },
      { id: 'TPEMRT:R08', name_en: 'CKS Memorial Hall', name_tc: '中正紀念堂', lat: 25.0327, lng: 121.5183 },
      { id: 'TPEMRT:R10', name_en: 'Taipei Main Station', name_tc: '台北車站', lat: 25.0478, lng: 121.5170 },
      { id: 'TPEMRT:R11', name_en: 'Zhongshan', name_tc: '中山', lat: 25.0527, lng: 121.5204 },
      { id: 'TPEMRT:R16', name_en: 'Shilin', name_tc: '士林', lat: 25.0935, lng: 121.5262 },
      { id: 'TPEMRT:R22', name_en: 'Beitou', name_tc: '北投', lat: 25.1319, lng: 121.4986 },
      { id: 'TPEMRT:R28', name_en: 'Tamsui', name_tc: '淡水', lat: 25.1678, lng: 121.4458 },
    ],
  },
  {
    code: 'G',
    name_en: 'Songshan-Xindian Line (Green)',
    name_tc: '松山新店線 (綠線)',
    stops: [
      { id: 'TPEMRT:G01', name_en: 'Xindian', name_tc: '新店', lat: 24.9579, lng: 121.5376 },
      { id: 'TPEMRT:G07', name_en: 'Gongguan', name_tc: '公館', lat: 25.0149, lng: 121.5342 },
      { id: 'TPEMRT:G10', name_en: 'CKS Memorial Hall', name_tc: '中正紀念堂', lat: 25.0327, lng: 121.5183 },
      { id: 'TPEMRT:G12', name_en: 'Ximen', name_tc: '西門', lat: 25.0421, lng: 121.5083 },
      { id: 'TPEMRT:G13', name_en: 'Beimen', name_tc: '北門', lat: 25.0497, lng: 121.5102 },
      { id: 'TPEMRT:G14', name_en: 'Zhongshan', name_tc: '中山', lat: 25.0527, lng: 121.5204 },
      { id: 'TPEMRT:G15', name_en: 'Songjiang Nanjing', name_tc: '松江南京', lat: 25.0520, lng: 121.5331 },
      { id: 'TPEMRT:G16', name_en: 'Nanjing Fuxing', name_tc: '南京復興', lat: 25.0523, lng: 121.5440 },
      { id: 'TPEMRT:G19', name_en: 'Songshan', name_tc: '松山', lat: 25.0500, lng: 121.5778 },
    ],
  },
  {
    code: 'BR',
    name_en: 'Wenhu Line (Brown)',
    name_tc: '文湖線 (棕線)',
    stops: [
      { id: 'TPEMRT:BR01', name_en: 'Taipei Zoo', name_tc: '動物園', lat: 24.9982, lng: 121.5795 },
      { id: 'TPEMRT:BR09', name_en: 'Daan', name_tc: '大安', lat: 25.0330, lng: 121.5435 },
      { id: 'TPEMRT:BR10', name_en: 'Zhongxiao Fuxing', name_tc: '忠孝復興', lat: 25.0416, lng: 121.5438 },
      { id: 'TPEMRT:BR11', name_en: 'Nanjing Fuxing', name_tc: '南京復興', lat: 25.0523, lng: 121.5440 },
      { id: 'TPEMRT:BR13', name_en: 'Songshan Airport', name_tc: '松山機場', lat: 25.0630, lng: 121.5519 },
      { id: 'TPEMRT:BR15', name_en: 'Jiannan Rd.', name_tc: '劍南路', lat: 25.0848, lng: 121.5556 },
      { id: 'TPEMRT:BR24', name_en: 'Nangang Exhibition Center', name_tc: '南港展覽館', lat: 25.0553, lng: 121.6175 },
    ],
  },
  {
    code: 'O',
    name_en: 'Zhonghe-Xinlu Line (Orange)',
    name_tc: '中和新蘆線 (橘線)',
    stops: [
      { id: 'TPEMRT:O01', name_en: 'Nanshijiao', name_tc: '南勢角', lat: 24.9900, lng: 121.5092 },
      { id: 'TPEMRT:O06', name_en: 'Dongmen', name_tc: '東門', lat: 25.0339, lng: 121.5287 },
      { id: 'TPEMRT:O07', name_en: 'Zhongxiao Xinsheng', name_tc: '忠孝新生', lat: 25.0424, lng: 121.5329 },
      { id: 'TPEMRT:O08', name_en: 'Songjiang Nanjing', name_tc: '松江南京', lat: 25.0520, lng: 121.5331 },
      { id: 'TPEMRT:O11', name_en: 'Minquan W. Rd.', name_tc: '民權西路', lat: 25.0629, lng: 121.5194 },
      { id: 'TPEMRT:O54', name_en: 'Luzhou', name_tc: '蘆洲', lat: 25.0856, lng: 121.4644 },
    ],
  },
  {
    code: 'Y',
    name_en: 'Circular Line (Yellow)',
    name_tc: '環狀線 (黃線)',
    stops: [
      { id: 'TPEMRT:Y07', name_en: 'Dapinglin', name_tc: '大坪林', lat: 24.9829, lng: 121.5414 },
      { id: 'TPEMRT:Y11', name_en: 'Jingan', name_tc: '景安', lat: 24.9939, lng: 121.5051 },
      { id: 'TPEMRT:Y16', name_en: 'Banqiao', name_tc: '板橋', lat: 25.0143, lng: 121.4622 },
      { id: 'TPEMRT:Y20', name_en: 'New Taipei Industrial Park', name_tc: '新北產業園區', lat: 25.0615, lng: 121.4596 },
    ],
  },
  {
    code: 'A',
    name_en: 'Taoyuan Airport MRT',
    name_tc: '桃園機場捷運',
    stops: [
      { id: 'TPEMRT:A1', name_en: 'Taipei Main Station (Airport MRT)', name_tc: '機場捷運台北車站', lat: 25.0488, lng: 121.5138 },
      { id: 'TPEMRT:A3', name_en: 'New Taipei Industrial Park', name_tc: '新北產業園區', lat: 25.0615, lng: 121.4596 },
      { id: 'TPEMRT:A12', name_en: 'Airport Terminal 1', name_tc: '機場第一航廈', lat: 25.0812, lng: 121.2371 },
      { id: 'TPEMRT:A13', name_en: 'Airport Terminal 2', name_tc: '機場第二航廈', lat: 25.0772, lng: 121.2323 },
    ],
  },
];

// ============================================================================
// SEOUL SUBWAY COMPLETE 13 LINES (REAL STATION_CD CODES FOR OPENAPI TIMETABLE)
// ============================================================================
const SEOUL_SUBWAY_LINES = [
  {
    code: 'Line 1',
    name_en: 'Seoul Metro Line 1',
    name_tc: '首爾地鐵 1 號線',
    stops: [
      { id: 'SELSUB:0150', code: '0150', name_en: 'Seoul Station', name_tc: '首爾站 서울역', lat: 37.5547, lng: 126.9707 },
      { id: 'SELSUB:0151', code: '0151', name_en: 'City Hall', name_tc: '市廳 시청', lat: 37.5657, lng: 126.9769 },
      { id: 'SELSUB:0152', code: '0152', name_en: 'Jonggak', name_tc: '鐘閣 종각', lat: 37.5702, lng: 126.9829 },
      { id: 'SELSUB:0153', code: '0153', name_en: 'Jongno 3(sam)-ga', name_tc: '鐘路三街 종로3가', lat: 37.5716, lng: 126.9918 },
      { id: 'SELSUB:0155', code: '0155', name_en: 'Dongdaemun', name_tc: '東大門 동대문', lat: 37.5714, lng: 127.0097 },
      { id: 'SELSUB:0158', code: '0158', name_en: 'Cheongnyangni', name_tc: '清涼里 청량리', lat: 37.5802, lng: 127.0468 },
    ],
  },
  {
    code: 'Line 2',
    name_en: 'Seoul Metro Line 2 (Circle)',
    name_tc: '首爾地鐵 2 號線 (循環)',
    stops: [
      { id: 'SELSUB:0201', code: '0201', name_en: 'City Hall', name_tc: '市廳 시청', lat: 37.5657, lng: 126.9769 },
      { id: 'SELSUB:0202', code: '0202', name_en: 'Euljiro 1(il)-ga', name_tc: '乙支路入口 을지로입구', lat: 37.5660, lng: 126.9822 },
      { id: 'SELSUB:0205', code: '0205', name_en: 'Dongdaemun History & Culture Park', name_tc: '東大門歷史文化公園', lat: 37.5651, lng: 127.0079 },
      { id: 'SELSUB:0211', code: '0211', name_en: 'Seongsu', name_tc: '聖水 성수', lat: 37.5446, lng: 127.0560 },
      { id: 'SELSUB:0216', code: '0216', name_en: 'Jamsil', name_tc: '蠶室 잠실', lat: 37.5133, lng: 127.1001 },
      { id: 'SELSUB:0219', code: '0219', name_en: 'Samseong (COEX)', name_tc: '三成 삼성', lat: 37.5089, lng: 127.0631 },
      { id: 'SELSUB:0222', code: '0222', name_en: 'Gangnam', name_tc: '江南 강남', lat: 37.4979, lng: 127.0276 },
      { id: 'SELSUB:0226', code: '0226', name_en: 'Sadang', name_tc: '舍堂 사당', lat: 37.4765, lng: 126.9816 },
      { id: 'SELSUB:0239', code: '0239', name_en: 'Hongik Univ.', name_tc: '弘大入口 홍대입구', lat: 37.5572, lng: 126.9245 },
      { id: 'SELSUB:0240', code: '0240', name_en: 'Sinchon', name_tc: '新村 신촌', lat: 37.5551, lng: 126.9369 },
    ],
  },
  {
    code: 'Line 3',
    name_en: 'Seoul Metro Line 3',
    name_tc: '首爾地鐵 3 號線',
    stops: [
      { id: 'SELSUB:0317', code: '0317', name_en: 'Gyeongbokgung', name_tc: '景福宮 경복궁', lat: 37.5758, lng: 126.9736 },
      { id: 'SELSUB:0318', code: '0318', name_en: 'Anguk (Bukchon)', name_tc: '安國 안국', lat: 37.5765, lng: 126.9855 },
      { id: 'SELSUB:0319', code: '0319', name_en: 'Jongno 3(sam)-ga', name_tc: '鐘路三街 종로3가', lat: 37.5716, lng: 126.9918 },
      { id: 'SELSUB:0327', code: '0327', name_en: 'Sinsa (Garosu-gil)', name_tc: '新沙 신사', lat: 37.5163, lng: 127.0201 },
      { id: 'SELSUB:0329', code: '0329', name_en: 'Express Bus Terminal', name_tc: '高速巴士客運站', lat: 37.5049, lng: 127.0049 },
    ],
  },
  {
    code: 'Line 4',
    name_en: 'Seoul Metro Line 4',
    name_tc: '首爾地鐵 4 號線',
    stops: [
      { id: 'SELSUB:0420', code: '0420', name_en: 'Hyehwa (Daehakro)', name_tc: '惠化 혜화', lat: 37.5823, lng: 127.0019 },
      { id: 'SELSUB:0422', code: '0422', name_en: 'Dongdaemun History & Culture Park', name_tc: '東大門歷史文化公園', lat: 37.5651, lng: 127.0079 },
      { id: 'SELSUB:0424', code: '0424', name_en: 'Myeongdong', name_tc: '明洞 명동', lat: 37.5609, lng: 126.9863 },
      { id: 'SELSUB:0426', code: '0426', name_en: 'Seoul Station', name_tc: '首爾站 서울역', lat: 37.5547, lng: 126.9707 },
      { id: 'SELSUB:0429', code: '0429', name_en: 'Sinyongsan', name_tc: '新龍山 신용산', lat: 37.5292, lng: 126.9679 },
      { id: 'SELSUB:0433', code: '0433', name_en: 'Sadang', name_tc: '舍堂 사당', lat: 37.4765, lng: 126.9816 },
    ],
  },
  {
    code: 'Line 5',
    name_en: 'Seoul Metro Line 5',
    name_tc: '首爾地鐵 5 號線',
    stops: [
      { id: 'SELSUB:0512', code: '0512', name_en: "Gimpo Int'l Airport", name_tc: '金浦機場 김포공항', lat: 37.5624, lng: 126.8013 },
      { id: 'SELSUB:0526', code: '0526', name_en: 'Yeouido', name_tc: '汝矣島 여의도', lat: 37.5216, lng: 126.9242 },
      { id: 'SELSUB:0533', code: '0533', name_en: 'Gwanghwamun', name_tc: '光化門 광화문', lat: 37.5716, lng: 126.9769 },
      { id: 'SELSUB:0536', code: '0536', name_en: 'Dongdaemun History & Culture Park', name_tc: '東大門歷史文化公園', lat: 37.5651, lng: 127.0079 },
    ],
  },
  {
    code: 'Line 6',
    name_en: 'Seoul Metro Line 6',
    name_tc: '首爾地鐵 6 號線',
    stops: [
      { id: 'SELSUB:0618', code: '2619', name_en: 'Hapjeong', name_tc: '合井 합정', lat: 37.5495, lng: 126.9139 },
      { id: 'SELSUB:0629', code: '2630', name_en: 'Samgakji', name_tc: '三角地 삼각지', lat: 37.5347, lng: 126.9731 },
      { id: 'SELSUB:0631', code: '2631', name_en: 'Itaewon', name_tc: '梨泰院 이태원', lat: 37.5345, lng: 126.9946 },
    ],
  },
  {
    code: 'Line 7',
    name_en: 'Seoul Metro Line 7',
    name_tc: '首爾地鐵 7 號線',
    stops: [
      { id: 'SELSUB:2729', code: '2729', name_en: 'Konkuk Univ.', name_tc: '建大入口 건대입구', lat: 37.5404, lng: 127.0692 },
      { id: 'SELSUB:2734', code: '2734', name_en: 'Gangnam-gu Office', name_tc: '江南區廳 강남구청', lat: 37.5172, lng: 127.0413 },
      { id: 'SELSUB:2736', code: '2736', name_en: 'Express Bus Terminal', name_tc: '高速巴士客運站', lat: 37.5049, lng: 127.0049 },
    ],
  },
  {
    code: 'Line 8',
    name_en: 'Seoul Metro Line 8',
    name_tc: '首爾地鐵 8 號線',
    stops: [
      { id: 'SELSUB:2812', code: '2812', name_en: 'Cheonho', name_tc: '千戶 천호', lat: 37.5387, lng: 127.1238 },
      { id: 'SELSUB:2815', code: '2815', name_en: 'Jamsil', name_tc: '蠶室 잠실', lat: 37.5133, lng: 127.1001 },
      { id: 'SELSUB:2819', code: '2819', name_en: 'Moran', name_tc: '牡丹 모란', lat: 37.4321, lng: 127.1290 },
    ],
  },
  {
    code: 'Line 9',
    name_en: 'Seoul Metro Line 9',
    name_tc: '首爾地鐵 9 號線',
    stops: [
      { id: 'SELSUB:4102', code: '4102', name_en: "Gimpo Int'l Airport", name_tc: '金浦機場 김포공항', lat: 37.5624, lng: 126.8013 },
      { id: 'SELSUB:4115', code: '4115', name_en: 'Yeouido', name_tc: '汝矣島 여의도', lat: 37.5216, lng: 126.9242 },
      { id: 'SELSUB:4125', code: '4125', name_en: 'Sinnonhyeon', name_tc: '新論峴 신논현', lat: 37.5045, lng: 127.0245 },
      { id: 'SELSUB:4130', code: '4130', name_en: 'Sports Complex', name_tc: '綜合運動場 종합운동장', lat: 37.5110, lng: 127.0736 },
    ],
  },
  {
    code: 'Shinbundang',
    name_en: 'Shinbundang Line',
    name_tc: '新盆唐線',
    stops: [
      { id: 'SELSUB:4304', code: '4304', name_en: 'Sinsa', name_tc: '新沙 신사', lat: 37.5163, lng: 127.0201 },
      { id: 'SELSUB:4307', code: '4307', name_en: 'Gangnam', name_tc: '江南 강남', lat: 37.4979, lng: 127.0276 },
      { id: 'SELSUB:4311', code: '4311', name_en: 'Pangyo', name_tc: '板橋 판교', lat: 37.3948, lng: 127.1112 },
    ],
  },
  {
    code: 'Suin-Bundang',
    name_en: 'Suin-Bundang Line',
    name_tc: '水仁·盆唐線',
    stops: [
      { id: 'SELSUB:1846', code: '1846', name_en: 'Suwon', name_tc: '水原 수원', lat: 37.2660, lng: 127.0001 },
      { id: 'SELSUB:1866', code: '1866', name_en: 'Seolleung', name_tc: '宣陵 선릉', lat: 37.5045, lng: 127.0490 },
      { id: 'SELSUB:1852', code: '1852', name_en: 'Wangsimni', name_tc: '往十里 왕십리', lat: 37.5612, lng: 127.0371 },
    ],
  },
  {
    code: 'Gyeongui-Jungang',
    name_en: 'Gyeongui-Jungang Line',
    name_tc: '京義·中央線',
    stops: [
      { id: 'SELSUB:1264', code: '1264', name_en: 'Hongik Univ.', name_tc: '弘大入口 홍대입구', lat: 37.5572, lng: 126.9245 },
      { id: 'SELSUB:1008', code: '1008', name_en: 'Ichon', name_tc: '二村 이촌', lat: 37.5222, lng: 126.9744 },
      { id: 'SELSUB:1016', code: '1016', name_en: 'Hoegi', name_tc: '回基 회기', lat: 37.5895, lng: 127.0580 },
    ],
  },
  {
    code: 'AREX',
    name_en: 'Airport Railroad Express',
    name_tc: '機場鐵路 AREX',
    stops: [
      { id: 'SELSUB:4201', code: '4201', name_en: 'Seoul Station (AREX)', name_tc: '首爾站 서울역', lat: 37.5547, lng: 126.9707 },
      { id: 'SELSUB:4203', code: '4203', name_en: 'Hongik Univ. (AREX)', name_tc: '弘大入口 홍대입구', lat: 37.5572, lng: 126.9245 },
      { id: 'SELSUB:4204', code: '4204', name_en: 'Digital Media City', name_tc: '數碼媒體城', lat: 37.5766, lng: 126.9009 },
      { id: 'SELSUB:4206', code: '4206', name_en: "Gimpo Int'l Airport", name_tc: '金浦機場 김포공항', lat: 37.5624, lng: 126.8013 },
      { id: 'SELSUB:4210', code: '4210', name_en: "Incheon Int'l Airport T1", name_tc: '仁川機場 T1', lat: 37.4475, lng: 126.4525 },
    ],
  },
];

// ============================================================================
// LONDON (TfL Unified API — Full network outbound + inbound)
// ============================================================================
async function getLondonRoutes() {
  return cachedFetch('lon:routes:v2', 30 * 60 * 1000, async () => {
    const [railLines, busLines] = await Promise.all([
      fetchJsonRaw('https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line,dlr,overground,tram,river-bus,cable-car'),
      fetchJsonRaw('https://api.tfl.gov.uk/Line/Mode/bus'),
    ]);

    const mapTflMode = (m) => {
      if (m === 'bus') return 'bus';
      if (m === 'dlr') return 'lrt';
      if (m === 'tram') return 'tram';
      if (m === 'river-bus' || m === 'cable-car') return 'ferry';
      return 'mtr';
    };

    const routes = [];
    for (const line of [...(railLines || []), ...(busLines || [])]) {
      const secs = Array.isArray(line.routeSections) ? line.routeSections : [];
      const secOut = secs.find((s) => String(s.direction || '').toLowerCase() === 'outbound') || secs[0] || null;
      const secIn = secs.find((s) => String(s.direction || '').toLowerCase() === 'inbound') || null;
      const modeName = String(line.modeName || 'bus');
      const cityMode = mapTflMode(modeName);
      const rName = String(line.name || line.id);

      routes.push({
        id: `TFL|${line.id}|outbound`,
        operator: 'TFL',
        city: 'lon',
        cityMode,
        externalLineId: String(line.id),
        directionName: 'outbound',
        bound: 'O',
        route: rName,
        orig_en: secOut?.originationName || modeName.replace(/-/g, ' '),
        orig_tc: secOut?.originationName || modeName.replace(/-/g, ' '),
        dest_en: secOut?.destinationName || rName,
        dest_tc: secOut?.destinationName || rName,
        stops: [],
        stopsLoaded: false,
        circular: false,
      });

      routes.push({
        id: `TFL|${line.id}|inbound`,
        operator: 'TFL',
        city: 'lon',
        cityMode,
        externalLineId: String(line.id),
        directionName: 'inbound',
        bound: 'I',
        route: rName,
        orig_en: secIn?.originationName || secOut?.destinationName || rName,
        orig_tc: secIn?.originationName || secOut?.destinationName || rName,
        dest_en: secIn?.destinationName || secOut?.originationName || modeName.replace(/-/g, ' '),
        dest_tc: secIn?.destinationName || secOut?.originationName || modeName.replace(/-/g, ' '),
        stops: [],
        stopsLoaded: false,
        circular: false,
      });
    }
    return { routes, stops: {}, physicalStops: [] };
  });
}

async function getLondonRouteStops(externalLineId, dir = 'outbound') {
  const safeDir = dir === 'inbound' ? 'inbound' : 'outbound';
  return cachedFetch(`lon:seq:${externalLineId}:${safeDir}`, 60 * 60 * 1000, async () => {
    const d = await fetchJsonRaw(
      `https://api.tfl.gov.uk/Line/${encodeURIComponent(externalLineId)}/Route/Sequence/${safeDir}`
    );
    const byNaptan = new Map();
    for (const st of d.stations || []) {
      const sid = st.stationId || st.id;
      if (sid) {
        byNaptan.set(sid, {
          id: sid,
          name_en: st.name || sid,
          name_tc: st.name || sid,
          lat: Number(st.lat),
          lng: Number(st.lon),
        });
      }
    }
    for (const seq of d.stopPointSequences || []) {
      for (const sp of seq.stopPoint || []) {
        const sid = sp.stationId || sp.id;
        if (!sid) continue;
        byNaptan.set(sid, {
          id: sid,
          name_en: sp.name || sid,
          name_tc: sp.name || sid,
          lat: Number(sp.lat),
          lng: Number(sp.lon),
        });
      }
    }
    const orderedIds = d.orderedLineRoutes?.[0]?.naptanIds || Array.from(byNaptan.keys());
    const stops = [];
    for (const id of orderedIds) {
      const s = byNaptan.get(id);
      if (s && Number.isFinite(s.lat) && Number.isFinite(s.lng)) {
        stops.push(s);
      }
    }
    const polyline = [];
    if (Array.isArray(d.lineStrings) && d.lineStrings[0]) {
      try {
        const rings = JSON.parse(d.lineStrings[0]);
        const ring = Array.isArray(rings?.[0]?.[0]) ? rings[0] : rings;
        for (const pt of ring || []) {
          if (Array.isArray(pt) && pt.length >= 2) {
            polyline.push([Number(pt[1]), Number(pt[0])]);
          }
        }
      } catch {
        // ignore polyline parse failure
      }
    }
    return { stops, polyline, provenance: polyline.length >= 2 ? 'official' : undefined };
  });
}

async function getLondonStopEta(stopId, routeFilter) {
  const rows = await fetchJsonRaw(
    `https://api.tfl.gov.uk/StopPoint/${encodeURIComponent(stopId)}/Arrivals`
  ).catch(() => []);
  const f = (routeFilter || '').trim().toLowerCase();
  const mapRows = (filterStr) => {
    const arr = [];
    for (const r of rows || []) {
      const lineName = String(r.lineName || r.lineId || '');
      const lineId = String(r.lineId || '');
      if (filterStr && lineName.toLowerCase() !== filterStr && lineId.toLowerCase() !== filterStr) continue;
      const sec = Number(r.timeToStation);
      const mins = Number.isFinite(sec) ? Math.max(0, Math.round(sec / 60)) : minsFromIso(r.expectedArrival);
      const dest = String(r.destinationName || r.towards || lineName);
      arr.push({
        minutes: mins,
        etaIso: r.expectedArrival || (mins != null ? new Date(Date.now() + mins * 60000).toISOString() : null),
        operator: 'TFL',
        operatorLabel: `TfL ${lineName}`,
        dest_en: dest,
        dest_tc: dest,
        kind: 'live_gps',
        platform: r.platformName ? String(r.platformName) : undefined,
        remark_en: r.currentLocation ? String(r.currentLocation) : 'Live TfL',
        remark_tc: r.currentLocation ? String(r.currentLocation) : 'TfL 實時',
      });
    }
    arr.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
    return arr;
  };
  let out = mapRows(f);
  if (out.length === 0 && f) {
    out = mapRows('');
  }
  if (out.length > 0) return out.slice(0, 8);
  return buildHeadwayEtas({
    operator: 'TFL',
    operatorLabel: routeFilter ? `TfL ${routeFilter}` : 'TfL',
    dest_en: routeFilter ? `TfL ${routeFilter} headway` : 'TfL regular service',
    dest_tc: routeFilter ? `TfL ${routeFilter} 預計班次` : 'TfL 正常班次',
    intervalMin: 7,
    remark_en: 'Scheduled headway (off-peak / no live prediction)',
    remark_tc: '預計班距（暫無實時報站）',
  });
}

async function getLondonNearbyStops(lat, lng, radius) {
  const rClamped = Math.min(1200, Math.max(150, Math.round(radius || 400)));
  const url = `https://api.tfl.gov.uk/StopPoint?lat=${lat}&lon=${lng}&stopTypes=NaptanPublicBusCoachTram,NaptanMetroStation,NaptanRailStation,NaptanFerryPort&radius=${rClamped}`;
  const d = await fetchJsonRaw(url);
  const stops = [];
  for (const sp of d?.stopPoints || []) {
    const slat = Number(sp.lat);
    const slng = Number(sp.lon);
    if (!Number.isFinite(slat) || !Number.isFinite(slng)) continue;
    const id = String(sp.naptanId || sp.id);
    const nm = String(sp.commonName || id);
    const lines = (sp.lines || []).map((l) => `TFL|${l.id}|outbound`);
    stops.push({
      id,
      name_en: nm,
      name_tc: nm,
      lat: slat,
      lng: slng,
      modes: sp.modes || ['bus'],
      stopRefs: [{ op: 'TFL', stopId: id }],
      routeIds: lines,
      distance: Math.round(sp.distance ?? havM(lat, lng, slat, slng)),
    });
  }
  stops.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  return stops.slice(0, 60);
}

async function getLondonPlan(origLat, origLng, destLat, destLng) {
  const url = `https://api.tfl.gov.uk/Journey/JourneyResults/${origLat},${origLng}/to/${destLat},${destLng}`;
  const d = await fetchJsonRaw(url);
  const modeMap = {
    walking: 'walk',
    bus: 'bus',
    tube: 'mtr',
    overground: 'mtr',
    'elizabeth-line': 'mtr',
    dlr: 'lrt',
    tram: 'tram',
    'river-bus': 'ferry',
  };
  const out = [];
  for (const [idx, j] of (d?.journeys || []).entries()) {
    const legs = [];
    let walkMeters = 0;
    for (const lg of j.legs || []) {
      const mId = lg.mode?.id || 'bus';
      if (mId === 'walking') {
        walkMeters += Math.round(lg.distance || (lg.duration || 3) * 70);
        continue;
      }
      const routeOpts = lg.routeOptions || [];
      const rName = routeOpts[0]?.name || mId;
      const lineId = routeOpts[0]?.lineIdentifier?.id;
      const dep = lg.departurePoint || {};
      const arr = lg.arrivalPoint || {};
      legs.push({
        mode: modeMap[mId] || 'bus',
        operator: 'TFL',
        route: rName,
        routeId: lineId ? `TFL|${lineId}|outbound` : undefined,
        fromName_en: dep.commonName || 'Origin',
        fromName_tc: dep.commonName || '起點',
        toName_en: arr.commonName || 'Destination',
        toName_tc: arr.commonName || '終點',
        fromLat: Number(dep.lat ?? origLat),
        fromLng: Number(dep.lon ?? origLng),
        toLat: Number(arr.lat ?? destLat),
        toLng: Number(arr.lon ?? destLng),
        fromStopId: dep.naptanId || undefined,
        toStopId: arr.naptanId || undefined,
        stopsCount: Math.max(1, (lg.path?.stopPoints || []).length),
        minutes: Math.max(1, Number(lg.duration || 5)),
        fare: null,
      });
    }
    if (legs.length === 0) continue;
    const totalFare = typeof j.fare?.totalCost === 'number' ? Number((j.fare.totalCost / 100).toFixed(2)) : null;
    out.push({
      id: `TFL-PLAN-${idx}`,
      legs,
      totalMinutes: Math.max(2, Number(j.duration || 10)),
      walkMeters,
      transfers: Math.max(0, legs.length - 1),
      totalFare,
      firstEtaMinutes: null,
    });
  }
  return out.slice(0, 10);
}

// ============================================================================
// SINGAPORE (BusRouter SG + Arrivelah2 + Full RailRouter SG MRT/LRT)
// ============================================================================
async function getSingaporeData() {
  return cachedFetch('sg:all:v2', 60 * 60 * 1000, async () => {
    const [stopsRaw, servicesRaw, railGeo] = await Promise.all([
      fetchJsonRaw('https://data.busrouter.sg/v1/stops.min.json'),
      fetchJsonRaw('https://data.busrouter.sg/v1/services.min.json'),
      fetchJsonRaw('https://raw.githubusercontent.com/cheeaun/railrouter-sg/master/src/sg-rail.geo.json').catch(() => ({ features: [] })),
    ]);

    const stops = {};
    const routes = [];
    const routeIdsByStop = new Map();

    for (const [sid, tuple] of Object.entries(stopsRaw || {})) {
      if (!Array.isArray(tuple) || tuple.length < 3) continue;
      const [lng, lat, name, road] = tuple;
      stops[sid] = {
        id: sid,
        code: sid,
        name_en: road ? `${name} (${road})` : String(name),
        name_tc: road ? `${name} (${road})` : String(name),
        lat: Number(lat),
        lng: Number(lng),
      };
    }

    for (const [svcNo, svc] of Object.entries(servicesRaw || {})) {
      const fullName = String(svc.name || svcNo);
      const parts = fullName.split(/\s*[⇄→-]\s*/);
      const dirs = Array.isArray(svc.routes) ? svc.routes : [];
      dirs.forEach((stopArr, dIdx) => {
        if (!Array.isArray(stopArr) || stopArr.length < 2) return;
        const bound = dIdx === 0 ? 'O' : 'I';
        const firstStop = stops[stopArr[0]];
        const lastStop = stops[stopArr[stopArr.length - 1]];
        const rid = `SGBUS|${svcNo}|${bound}`;
        routes.push({
          id: rid,
          operator: 'SGBUS',
          city: 'sg',
          cityMode: 'bus',
          route: String(svcNo),
          bound,
          orig_en: firstStop?.name_en || parts[dIdx === 0 ? 0 : 1] || fullName,
          orig_tc: firstStop?.name_tc || parts[dIdx === 0 ? 0 : 1] || fullName,
          dest_en: lastStop?.name_en || parts[dIdx === 0 ? 1 : 0] || fullName,
          dest_tc: lastStop?.name_tc || parts[dIdx === 0 ? 1 : 0] || fullName,
          stops: stopArr,
          stopsLoaded: true,
          circular: dirs.length === 1,
        });
        for (const sid of stopArr) {
          const list = routeIdsByStop.get(sid) || [];
          list.push(rid);
          routeIdsByStop.set(sid, list);
        }
      });
    }

    const lineMeta = {
      NS: { name_en: 'North-South Line', name_tc: '南北線' },
      EW: { name_en: 'East-West Line', name_tc: '東西線' },
      CG: { name_en: 'Changi Airport Branch', name_tc: '樟宜機場支線' },
      NE: { name_en: 'North East Line', name_tc: '東北線' },
      CC: { name_en: 'Circle Line', name_tc: '環線' },
      CE: { name_en: 'Circle Line Extension', name_tc: '環線延長線' },
      DT: { name_en: 'Downtown Line', name_tc: '濱海市區線' },
      TE: { name_en: 'Thomson-East Coast Line', name_tc: '湯申-東海岸線' },
      BP: { name_en: 'Bukit Panjang LRT', name_tc: '武吉班讓輕軌' },
      SE: { name_en: 'Sengkang East LRT', name_tc: '盛港東輕軌' },
      SW: { name_en: 'Sengkang West LRT', name_tc: '盛港西輕軌' },
      PE: { name_en: 'Punggol East LRT', name_tc: '榜鵝東輕軌' },
      PW: { name_en: 'Punggol West LRT', name_tc: '榜鵝西輕軌' },
    };
    const byLine = new Map();
    for (const ft of railGeo?.features || []) {
      if (ft?.geometry?.type !== 'Point') continue;
      const p = ft.properties || {};
      const codesRaw = String(p.station_codes || '');
      if (!codesRaw) continue;
      const [lng, lat] = ft.geometry.coordinates || [];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      for (const sc of codesRaw.split('-')) {
        const m = sc.match(/^([A-Z]+)(\d+)$/);
        if (!m) continue;
        const [, prefix, numStr] = m;
        if (!lineMeta[prefix]) continue;
        const sid = `SGMRT:${sc}`;
        if (!stops[sid]) {
          stops[sid] = {
            id: sid,
            code: sc,
            name_en: String(p.name || sc),
            name_tc: String(p['name_zh-Hans'] || p.name || sc),
            lat: Number(lat),
            lng: Number(lng),
          };
        }
        const arr = byLine.get(prefix) || [];
        if (!arr.some((x) => x.num === Number(numStr))) {
          arr.push({ num: Number(numStr), sid });
          byLine.set(prefix, arr);
        }
      }
    }
    for (const [prefix, arr] of byLine.entries()) {
      arr.sort((a, b) => a.num - b.num);
      const stopIds = arr.map((x) => x.sid);
      if (stopIds.length < 2) continue;
      const rid = `SGMRT|${prefix}`;
      routes.push({
        id: rid,
        operator: 'SGMRT',
        city: 'sg',
        cityMode: 'mtr',
        route: prefix,
        orig_en: stops[stopIds[0]]?.name_en || lineMeta[prefix].name_en,
        orig_tc: stops[stopIds[0]]?.name_tc || lineMeta[prefix].name_tc,
        dest_en: lineMeta[prefix].name_en,
        dest_tc: lineMeta[prefix].name_tc,
        stops: stopIds,
        stopsLoaded: true,
        scheduledOnly: true,
      });
      for (const sid of stopIds) {
        const list = routeIdsByStop.get(sid) || [];
        list.push(rid);
        routeIdsByStop.set(sid, list);
      }
    }

    const physicalStops = [];
    for (const [sid, st] of Object.entries(stops)) {
      const rids = routeIdsByStop.get(sid);
      if (!rids || rids.length === 0) continue;
      const isMrt = sid.startsWith('SGMRT:');
      physicalStops.push({
        id: `SG:${sid}`,
        name_en: st.name_en,
        name_tc: st.name_tc,
        lat: st.lat,
        lng: st.lng,
        modes: [isMrt ? 'mtr' : 'bus'],
        stopRefs: [{ op: isMrt ? 'SGMRT' : 'SGBUS', stopId: sid }],
        routeIds: rids,
      });
    }

    return { routes, stops, physicalStops };
  });
}

async function getSingaporeBusShape(routeNo, bound = 'O') {
  const shapesMap = await cachedFetch('sg:shapes:v1', 6 * 60 * 60 * 1000, () =>
    fetchJsonRaw('https://data.busrouter.sg/v1/routes.min.json', { timeoutMs: 25000 }).catch(() => ({}))
  );
  const arr = shapesMap?.[String(routeNo)] || [];
  const enc = Array.isArray(arr) ? arr[bound === 'I' && arr.length > 1 ? 1 : 0] : '';
  const polyline = enc ? decodeGooglePolyline(String(enc)) : [];
  return {
    stops: [],
    polyline: polyline.length >= 2 ? polyline : undefined,
    provenance: polyline.length >= 2 ? 'official' : undefined,
  };
}

async function getSingaporeStopEta(stopId, routeFilter) {
  if (stopId.startsWith('SGMRT:')) {
    const iv = localPeakInterval(8, 4, 6);
    return buildHeadwayEtas({
      operator: 'SGMRT',
      operatorLabel: routeFilter ? `MRT ${routeFilter}` : 'SMRT / SBS',
      dest_en: `Typical headway ${iv} min`,
      dest_tc: `班次約 ${iv} 分鐘`,
      intervalMin: iv,
      remark_en: 'Typical MRT service',
      remark_tc: '正常服務',
    });
  }
  const d = await fetchJsonRaw(`https://arrivelah2.busrouter.sg/?id=${encodeURIComponent(stopId)}`).catch(() => ({
    services: [],
  }));
  const out = [];
  const f = (routeFilter || '').trim().toUpperCase();
  for (const svc of d?.services || []) {
    const no = String(svc.no || '').toUpperCase();
    if (f && no !== f) continue;
    for (const slotKey of ['next', 'next2', 'next3']) {
      const item = svc[slotKey];
      if (!item || !item.time) continue;
      const mins =
        typeof item.duration_ms === 'number'
          ? Math.max(0, Math.round(item.duration_ms / 60000))
          : minsFromIso(item.time);
      const loadMap = { SEA: 'Seats', SDA: 'Standing', LSD: 'Crowded' };
      const typeMap = { SD: 'Single Deck', DD: 'Double Deck', BD: 'Bendy' };
      const rmk = [svc.operator, typeMap[item.type] || item.type, loadMap[item.load] || item.load]
        .filter(Boolean)
        .join(' · ');
      out.push({
        minutes: mins,
        etaIso: item.time,
        operator: 'SGBUS',
        operatorLabel: `Bus ${no}`,
        dest_en: no,
        dest_tc: no,
        kind: item.monitored === 0 ? 'scheduled_estimate' : 'live_gps',
        remark_en: rmk,
        remark_tc: rmk,
      });
    }
  }
  out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
  if (out.length > 0) return out.slice(0, 8);
  return buildHeadwayEtas({
    operator: 'SGBUS',
    operatorLabel: routeFilter ? `Bus ${routeFilter}` : 'SG Bus',
    dest_en: routeFilter ? `Bus ${routeFilter} headway` : 'Scheduled bus headway',
    dest_tc: routeFilter ? `巴士 ${routeFilter} 預計班次` : '預計巴士班次',
    intervalMin: 10,
    remark_en: 'Scheduled headway (no live BusRouter telemetry)',
    remark_tc: '預計班距（暫無實時巴士定位）',
  });
}

// ============================================================================
// TAIPEI & NEW TAIPEI (Taipei City Blob + NTPC Open Data + Taipei Metro)
// ============================================================================
async function getTaipeiStatic() {
  return cachedFetch('tpe:static:v2', 60 * 60 * 1000, async () => {
    const [routesBlob, stopsBlob, ntpcRoutes] = await Promise.all([
      fetchGunzipJson('https://tcgbusfs.blob.core.windows.net/blobbus/GetRoute.gz'),
      fetchGunzipJson('https://tcgbusfs.blob.core.windows.net/blobbus/GetStop.gz'),
      fetchJsonRaw('https://data.ntpc.gov.tw/api/datasets/0ee4e6bf-cee6-4ec8-8fe1-71f544015127/json?page=0&size=2000', { timeoutMs: 22000 }).catch(() => []),
    ]);

    const stopsByRouteDir = new Map();
    const stopIndexMap = new Map();
    const physicalStopMap = new Map();

    for (const s of stopsBlob?.BusInfo || []) {
      const lat = Number(s.latitude);
      const lng = Number(s.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0) continue;
      const sid = String(s.Id);
      const routeId = String(s.routeId);
      const goBack = String(s.goBack || '0');
      const seqNo = Number(s.seqNo || 0);
      const stObj = {
        id: sid,
        name_en: String(s.nameEn || s.nameZh || sid),
        name_tc: String(s.nameZh || s.nameEn || sid),
        lat,
        lng,
      };
      stopIndexMap.set(sid, stObj);
      const key = `${routeId}|${goBack}`;
      const arr = stopsByRouteDir.get(key) || [];
      arr.push({ seqNo, stop: stObj });
      stopsByRouteDir.set(key, arr);

      const psKey = String(s.stopLocationId || sid);
      let ps = physicalStopMap.get(psKey);
      if (!ps) {
        ps = {
          id: `TPE:${psKey}`,
          name_en: stObj.name_en,
          name_tc: stObj.name_tc,
          lat,
          lng,
          modes: ['bus'],
          stopRefs: [{ op: 'TPEBUS', stopId: sid }],
          routeIds: [`TPEBUS|${routeId}|${goBack === '1' ? '1' : '0'}`],
        };
        physicalStopMap.set(psKey, ps);
      } else {
        if (!ps.stopRefs.some((x) => x.stopId === sid)) {
          ps.stopRefs.push({ op: 'TPEBUS', stopId: sid });
        }
        const ridFull = `TPEBUS|${routeId}|${goBack === '1' ? '1' : '0'}`;
        if (!ps.routeIds.includes(ridFull)) ps.routeIds.push(ridFull);
      }
    }

    const routes = [];
    const seenRouteKey = new Set();
    for (const r of routesBlob?.BusInfo || []) {
      const rid = String(r.Id);
      if (seenRouteKey.has(rid)) continue;
      seenRouteKey.add(rid);
      const nameZh = String(r.nameZh || rid);
      const nameEn = String(r.nameEn || r.pathAttributeEname || nameZh);
      const label = nameEn.length <= 16 ? nameEn : nameZh;
      const depEn = String(r.departureEn || r.departureZh || 'Origin');
      const depTc = String(r.departureZh || r.departureEn || '起點');
      const dstEn = String(r.destinationEn || r.destinationZh || nameZh);
      const dstTc = String(r.destinationZh || r.destinationEn || nameZh);

      routes.push({
        id: `TPEBUS|${rid}|0`,
        operator: 'TPEBUS',
        city: 'tpe',
        cityMode: 'bus',
        externalLineId: rid,
        goBack: '0',
        bound: 'O',
        route: label,
        orig_en: depEn,
        orig_tc: depTc,
        dest_en: dstEn,
        dest_tc: dstTc,
        stops: [],
        stopsLoaded: false,
      });

      if (stopsByRouteDir.has(`${rid}|1`)) {
        routes.push({
          id: `TPEBUS|${rid}|1`,
          operator: 'TPEBUS',
          city: 'tpe',
          cityMode: 'bus',
          externalLineId: rid,
          goBack: '1',
          bound: 'I',
          route: label,
          orig_en: dstEn,
          orig_tc: dstTc,
          dest_en: depEn,
          dest_tc: depTc,
          stops: [],
          stopsLoaded: false,
        });
      }
    }

    // Add New Taipei City Bus (NTPC) routes
    const seenNtpc = new Set();
    for (const nr of Array.isArray(ntpcRoutes) ? ntpcRoutes : []) {
      const nId = String(nr.id || '').trim();
      if (!nId || seenNtpc.has(nId)) continue;
      seenNtpc.add(nId);
      const nameZh = String(nr.namezh || nId);
      const nameEn = String(nr.nameen || nameZh);
      const label = nameEn.length <= 16 ? nameEn : nameZh;
      routes.push({
        id: `TPEBUS|NTPC:${nId}|0`,
        operator: 'TPEBUS',
        city: 'tpe',
        cityMode: 'bus',
        externalLineId: `NTPC:${nId}`,
        goBack: '0',
        bound: 'O',
        route: label,
        orig_en: String(nr.departureen || nr.departurezh || 'New Taipei'),
        orig_tc: String(nr.departurezh || nr.departureen || '新北'),
        dest_en: String(nr.destinationen || nr.destinationzh || nameZh),
        dest_tc: String(nr.destinationzh || nr.destinationen || nameZh),
        stops: [],
        stopsLoaded: false,
      });
    }

    const stops = {};
    for (const ml of TAIPEI_MRT_LINES) {
      const stopIds = [];
      for (const st of ml.stops) {
        stops[st.id] = st;
        stopIds.push(st.id);
        physicalStopMap.set(st.id, {
          id: st.id,
          name_en: st.name_en,
          name_tc: st.name_tc,
          lat: st.lat,
          lng: st.lng,
          modes: ['mtr'],
          stopRefs: [{ op: 'TPEMRT', stopId: st.id }],
          routeIds: [`TPEMRT|${ml.code}`],
        });
      }
      routes.unshift({
        id: `TPEMRT|${ml.code}`,
        operator: 'TPEMRT',
        city: 'tpe',
        cityMode: 'mtr',
        route: ml.code,
        orig_en: ml.stops[0].name_en,
        orig_tc: ml.stops[0].name_tc,
        dest_en: ml.name_en,
        dest_tc: ml.name_tc,
        stops: stopIds,
        stopsLoaded: true,
        scheduledOnly: true,
      });
    }

    return {
      routes,
      stops,
      physicalStops: Array.from(physicalStopMap.values()),
      stopsByRouteDir,
      stopIndexMap,
    };
  });
}

export async function getNtpcStopsBulk() {
  return cachedFetch('tpe:ntpcbulkstops:v1', 60 * 60 * 1000, async () => {
    const byRouteDir = new Map();
    for (let page = 0; page < 45; page++) {
      const rows = await fetchJsonRaw(
        `https://data.ntpc.gov.tw/api/datasets/34b402a8-53d9-483d-9406-24a682c2d6dc/json?page=${page}&size=2000`,
        { timeoutMs: 25000 }
      ).catch(() => []);
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const r of rows) {
        const rid = String(r.routeid || '').trim();
        const gb = String(r.goback || '0') === '1' ? '1' : '0';
        const lat = Number(r.latitude);
        const lng = Number(r.longitude);
        if (!rid || !Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0) continue;
        const key = `NTPC:${rid}|${gb}`;
        const list = byRouteDir.get(key) || [];
        list.push({
          seqNo: Number(r.seqno || 0),
          stop: {
            id: `NTPCSTOP:${r.id}`,
            name_en: String(r.nameen || r.namezh || r.id),
            name_tc: String(r.namezh || r.nameen || r.id),
            lat: Number(lat.toFixed(5)),
            lng: Number(lng.toFixed(5)),
          },
        });
        byRouteDir.set(key, list);
      }
      if (rows.length < 2000) break;
    }
    return byRouteDir;
  });
}

async function getTaipeiRouteStops(externalLineId, goBack = '0') {
  if (String(externalLineId).startsWith('NTPC:')) {
    const rawId = String(externalLineId).slice(5);
    return cachedFetch(`tpe:ntpcstops:${rawId}:${goBack}`, 60 * 60 * 1000, async () => {
      const rows = await fetchJsonRaw(
        `https://data.ntpc.gov.tw/api/datasets/34b402a8-53d9-483d-9406-24a682c2d6dc/json?routeid=${encodeURIComponent(rawId)}&size=300`
      );
      const filtered = (Array.isArray(rows) ? rows : []).filter((r) => String(r.goback || '0') === String(goBack));
      const useRows = filtered.length > 0 ? filtered : (Array.isArray(rows) ? rows : []);
      useRows.sort((a, b) => Number(a.seqno || 0) - Number(b.seqno || 0));
      const stops = [];
      for (const r of useRows) {
        const lat = Number(r.latitude);
        const lng = Number(r.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0) continue;
        stops.push({
          id: String(r.id),
          name_en: String(r.nameen || r.namezh || r.id),
          name_tc: String(r.namezh || r.nameen || r.id),
          lat,
          lng,
        });
      }
      return { stops };
    });
  }

  const data = await getTaipeiStatic();
  const dirKey = `${externalLineId}|${goBack}`;
  const altKey = `${externalLineId}|${goBack === '0' ? '1' : '0'}`;
  const list = data.stopsByRouteDir.get(dirKey) || data.stopsByRouteDir.get(altKey) || [];
  const sorted = [...list].sort((a, b) => a.seqNo - b.seqNo).map((x) => x.stop);
  return { stops: sorted };
}

async function getTaipeiEtaMap() {
  return cachedFetch('tpe:eta', 20 * 1000, async () => {
    const blob = await fetchGunzipJson('https://tcgbusfs.blob.core.windows.net/blobbus/GetEstimateTime.gz');
    const byRouteStop = new Map();
    const byStop = new Map();
    for (const row of blob?.BusInfo || []) {
      const rid = String(row.RouteID);
      const sid = String(row.StopID);
      const sec = Number(row.EstimateTime);
      let mins = null;
      let remarkEn = 'Live ETA';
      let remarkTc = '實時動態';
      if (sec >= 0) {
        mins = Math.max(0, Math.round(sec / 60));
      } else if (sec === -1) {
        remarkEn = 'Not departed yet';
        remarkTc = '尚未發車';
      } else if (sec === -2) {
        remarkEn = 'Bypassing stop';
        remarkTc = '交管不停靠';
      } else if (sec === -3) {
        remarkEn = 'Last bus passed';
        remarkTc = '末班車已過';
      } else {
        remarkEn = 'No service today';
        remarkTc = '今日未營運';
      }
      const entry = {
        minutes: mins,
        etaIso: mins != null ? new Date(Date.now() + mins * 60000).toISOString() : null,
        operator: 'TPEBUS',
        operatorLabel: `Route ${rid}`,
        dest_en: '',
        dest_tc: '',
        kind: mins != null ? 'live_gps' : 'scheduled_estimate',
        remark_en: remarkEn,
        remark_tc: remarkTc,
      };
      byRouteStop.set(`${rid}|${sid}`, entry);
      const list = byStop.get(sid) || [];
      list.push({ rid, entry });
      byStop.set(sid, list);
    }
    return { byRouteStop, byStop };
  });
}

async function getTaipeiStopEta(stopId, externalLineId, routeName) {
  const lbl = routeName ? `Taipei ${routeName}` : undefined;
  if (stopId.startsWith('TPEMRT:')) {
    const iv = localPeakInterval(8, 4, 6);
    return buildHeadwayEtas({
      operator: 'TPEMRT',
      operatorLabel: routeName ? `MRT ${routeName}` : 'Taipei Metro',
      dest_en: `Metro headway ${iv} min`,
      dest_tc: `捷運班距約 ${iv} 分鐘`,
      intervalMin: iv,
      remark_en: 'Metro schedule estimate',
      remark_tc: '捷運預計班次',
    });
  }
  if (externalLineId && String(externalLineId).startsWith('NTPC:')) {
    const rawId = String(externalLineId).slice(5);
    const rows = await cachedFetch(`tpe:ntpceta:${rawId}`, 20 * 1000, () =>
      fetchJsonRaw(
        `https://data.ntpc.gov.tw/api/datasets/07f7ccb3-ed00-43c4-966d-08e9dab24e95/json?routeid=${encodeURIComponent(rawId)}&size=300`
      )
    ).catch(() => []);
    const hit = (Array.isArray(rows) ? rows : []).find((r) => String(r.stopid) === String(stopId));
    const sec = hit ? Number(hit.estimatetime) : NaN;
    if (hit && Number.isFinite(sec) && sec >= 0) {
      const mins = Math.max(0, Math.round(sec / 60));
      return [
        {
          minutes: mins,
          etaIso: new Date(Date.now() + mins * 60000).toISOString(),
          operator: 'TPEBUS',
          operatorLabel: lbl || `NTPC ${rawId}`,
          dest_en: '',
          dest_tc: '',
          kind: 'live_gps',
          remark_en: 'Live ETA',
          remark_tc: '實時動態',
        },
      ];
    }
    return buildHeadwayEtas({
      operator: 'TPEBUS',
      operatorLabel: lbl || `NTPC ${rawId}`,
      dest_en: `${lbl || 'NTPC Bus'} headway`,
      dest_tc: `${routeName || rawId} 預計班次`,
      intervalMin: 12,
      remark_en: hit ? 'Not departed yet · Est. ~12m headway' : 'Scheduled headway',
      remark_tc: hit ? '尚未發車 · 約 12 分鐘一班' : '預計班距',
    });
  }
  const etaMap = await getTaipeiEtaMap().catch(() => null);
  if (externalLineId && etaMap) {
    const hit = etaMap.byRouteStop.get(`${externalLineId}|${stopId}`);
    if (hit && hit.minutes != null) {
      return [
        {
          ...hit,
          etaIso: hit.etaIso || new Date(Date.now() + hit.minutes * 60000).toISOString(),
          operatorLabel: lbl || hit.operatorLabel,
        },
      ];
    }
    return buildHeadwayEtas({
      operator: 'TPEBUS',
      operatorLabel: lbl || hit?.operatorLabel || `Taipei ${externalLineId}`,
      dest_en: `${routeName || externalLineId} headway`,
      dest_tc: `${routeName || externalLineId} 預計班次`,
      intervalMin: 12,
      remark_en: hit ? `${hit.remark_en} · Est. headway` : 'Scheduled headway',
      remark_tc: hit ? `${hit.remark_tc} · 預計班距` : '預計班距',
    });
  }
  const list = etaMap?.byStop.get(stopId) || [];
  if (list.length > 0) {
    return list
      .map((x) => ({
        ...x.entry,
        operatorLabel: lbl || x.entry.operatorLabel,
      }))
      .sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999))
      .slice(0, 8);
  }
  return buildHeadwayEtas({
    operator: 'TPEBUS',
    operatorLabel: lbl || 'Taipei Bus',
    dest_en: 'Scheduled headway',
    dest_tc: '預計班距',
    intervalMin: 12,
  });
}

// ============================================================================
// SEOUL (Complete TOPIS 1,357 Buses + 13 Metro Lines + Open Data Timetable)
// ============================================================================
async function getSeoulRoutes() {
  return cachedFetch('sel:routes:v2', 60 * 60 * 1000, async () => {
    const routes = [];
    const stops = {};
    const physicalStops = [];

    for (const ml of SEOUL_SUBWAY_LINES) {
      const stopIds = [];
      for (const st of ml.stops) {
        stops[st.id] = st;
        stopIds.push(st.id);
        if (!physicalStops.some((p) => p.id === st.id)) {
          physicalStops.push({
            id: st.id,
            name_en: st.name_en,
            name_tc: st.name_tc,
            lat: st.lat,
            lng: st.lng,
            modes: ['mtr'],
            stopRefs: [{ op: 'SELSUB', stopId: st.id }],
            routeIds: [`SELSUB|${ml.code}`],
          });
        } else {
          const ps = physicalStops.find((p) => p.id === st.id);
          ps?.routeIds.push(`SELSUB|${ml.code}`);
        }
      }
      routes.push({
        id: `SELSUB|${ml.code}`,
        operator: 'SELSUB',
        city: 'sel',
        cityMode: 'mtr',
        route: ml.code,
        orig_en: ml.stops[0].name_en,
        orig_tc: ml.stops[0].name_tc,
        dest_en: ml.name_en,
        dest_tc: ml.name_tc,
        stops: stopIds,
        stopsLoaded: true,
        scheduledOnly: true,
      });
    }

    const busData = await fetchJsonRaw('https://topis.seoul.go.kr/map/busMap/selectBusList.do', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: 'https://topis.seoul.go.kr/map/openBusMap.do',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: 'searchVal=',
    }).catch(() => ({ rows: [] }));

    for (const row of busData?.rows || []) {
      const routId = String(row.routId || '');
      if (!routId) continue;
      const rname = String(row.routNameShort || row.routName || routId);
      const firstStn = String(row.stnFirst || 'Origin');
      const lastStn = String(row.stnLast || rname);
      routes.push({
        id: `SELBUS|${routId}`,
        operator: 'SELBUS',
        city: 'sel',
        cityMode: 'bus',
        externalLineId: routId,
        route: rname,
        orig_en: firstStn,
        orig_tc: firstStn,
        dest_en: lastStn,
        dest_tc: lastStn,
        intervalMin: Number(row.busIntervals) || null,
        stops: [],
        stopsLoaded: false,
      });
    }

    return { routes, stops, physicalStops };
  });
}

async function getSeoulBusRouteStops(externalLineId) {
  return cachedFetch(`sel:busstops:${externalLineId}`, 60 * 60 * 1000, async () => {
    const d = await fetchJsonRaw('https://topis.seoul.go.kr/map/busMap/selectBusLineStnList.do', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: 'https://topis.seoul.go.kr/map/openBusMap.do',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: `routId=${encodeURIComponent(externalLineId)}`,
    });
    const stops = [];
    for (const row of d?.rows || []) {
      const lat = Number(row.posY);
      const lng = Number(row.posX);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const sid = String(row.stnId || row.stationId);
      const nameKr = String(row.stnName || row.name || sid);
      const ars = String(row.arsId || row.code || '');
      stops.push({
        id: sid,
        code: ars,
        name_en: ars ? `${nameKr} (${ars})` : nameKr,
        name_tc: nameKr,
        lat,
        lng,
      });
    }
    return { stops };
  });
}

async function getSeoulStopEta({ stopId, externalLineId, intervalMin, route, dest_en, dest_tc }) {
  if (stopId.startsWith('SELSUB:')) {
    const stCd = stopId.split(':')[1];
    const nowUtc = new Date();
    const kstMs = nowUtc.getTime() + 9 * 3600 * 1000;
    const kstDate = new Date(kstMs);
    const kstSecNow =
      kstDate.getUTCHours() * 3600 + kstDate.getUTCMinutes() * 60 + kstDate.getUTCSeconds();
    const dayTag = kstDate.getUTCDay() === 0 ? '3' : kstDate.getUTCDay() === 6 ? '2' : '1';
    const key = process.env.SEOUL_API_KEY || 'sample';

    const results = [];
    await Promise.all(
      ['1', '2'].map(async (inOut) => {
        const u = `http://openapi.seoul.go.kr:8088/${key}/json/SearchSTNTimeTableByIDService/1/40/${stCd}/${dayTag}/${inOut}/`;
        const d = await fetchJsonRaw(u).catch(() => null);
        const rows = d?.SearchSTNTimeTableByIDService?.row || [];
        for (const r of rows) {
          const tStr = String(r.LEFTTIME || r.ARRIVETIME || '');
          const parts = tStr.split(':').map(Number);
          if (parts.length < 2 || !Number.isFinite(parts[0])) continue;
          const tSec = parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
          let diff = tSec - kstSecNow;
          if (diff < -60) diff += 86400;
          const mins = Math.max(0, Math.round(diff / 60));
          if (mins > 180) continue;
          results.push({
            minutes: mins,
            etaIso: new Date(Date.now() + mins * 60000).toISOString(),
            timeText: tStr.slice(0, 5),
            operator: 'SELSUB',
            operatorLabel: String(r.LINE_NUM || (route ? `Seoul ${route}` : 'Seoul Metro')),
            dest_en: `${r.SUBWAYENAME || ''} (${inOut === '1' ? 'Up' : 'Down'})`.trim(),
            dest_tc: `${r.SUBWAYENAME || ''}`,
            kind: 'scheduled_departure',
            remark_en: `Timetable ${tStr.slice(0, 5)} KST`,
            remark_tc: `時刻表 ${tStr.slice(0, 5)}`,
          });
        }
      })
    );
    results.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
    if (results.length > 0) return results.slice(0, 6);

    const iv = localPeakInterval(9, 4, 7);
    return buildHeadwayEtas({
      operator: 'SELSUB',
      operatorLabel: route ? `Seoul ${route}` : 'Seoul Metro',
      dest_en: dest_en || `Metro headway ${iv} min`,
      dest_tc: dest_tc || `首爾地鐵班距約 ${iv} 分鐘`,
      intervalMin: iv,
      remark_en: `Seoul Metro headway ~${iv} min`,
      remark_tc: `首爾地鐵預計班距約 ${iv} 分鐘`,
    });
  }

  let activeBuses = 0;
  if (externalLineId) {
    const pos = await fetchJsonRaw('https://topis.seoul.go.kr/map/busMap/getBusPosition.do', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: 'https://topis.seoul.go.kr/map/openBusMap.do',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: `routId=${encodeURIComponent(externalLineId)}&url=${encodeURIComponent('/api/rest/buspos/getBusPosByRtid')}`,
    }).catch(() => ({ rows: [] }));
    activeBuses = Array.isArray(pos?.rows) ? pos.rows.length : 0;
  }
  const iv = Math.max(3, Number(intervalMin) || 10);
  const etas = buildHeadwayEtas({
    operator: 'SELBUS',
    operatorLabel: route ? `Seoul ${route}` : 'Seoul TOPIS',
    dest_en: activeBuses > 0 ? `${activeBuses} buses active on route` : `Headway every ${iv} min`,
    dest_tc: activeBuses > 0 ? `${activeBuses} 輛巴士運行中` : `每 ${iv} 分鐘一班`,
    intervalMin: iv,
    remark_en: `TOPIS headway ~${iv} min`,
    remark_tc: `TOPIS 班距約 ${iv} 分鐘`,
  });
  if (activeBuses > 0 && etas[0]) {
    etas[0].kind = 'live_gps';
  }
  return etas;
}

// ============================================================================
// SYDNEY (au2) & MELBOURNE (au3) FULL NETWORK via AnyTrip v3 Agencies
// ============================================================================
function mapAnyTripMode(modeStr) {
  const m = String(modeStr || '').toLowerCase();
  if (m.includes('ferr')) return 'ferry';
  if (m.includes('tram') || m.includes('lightrail')) return 'tram';
  if (m.includes('train') || m.includes('metro')) return 'mtr';
  return 'bus';
}

async function batchFetchAgencies(region, agencyIds, concurrency = 8) {
  const allRoutes = [];
  const queue = [...agencyIds];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const aid = queue.shift();
      if (!aid) break;
      const d = await fetchJsonRaw(
        `https://anytrip.com.au/api/v3/region/${region}/agency/${encodeURIComponent(aid)}`,
        { timeoutMs: 12000 }
      ).catch(() => null);
      for (const rt of d?.response?.routes || []) {
        allRoutes.push(rt);
      }
    }
  });
  await Promise.all(workers);
  return allRoutes;
}

async function getAnyTripCityBootstrap(cityId) {
  const region = cityId === 'mel' ? 'au3' : 'au2';
  const op = cityId === 'mel' ? 'MEL' : 'SYD';
  return cachedFetch(`${cityId}:full:v2`, 60 * 60 * 1000, async () => {
    const bbox =
      cityId === 'mel'
        ? 'minLat=-37.826&maxLat=-37.805&minLon=144.950&maxLon=144.978'
        : 'minLat=-33.888&maxLat=-33.856&minLon=151.198&maxLon=151.222';

    let targetAgencyIds = [];
    if (cityId === 'mel') {
      targetAgencyIds = ['au3:aa:1', 'au3:ab:1', 'au3:ac:1', 'au3:ad:1', 'au3:ae:1', 'au3:af:1'];
    } else {
      const agRes = await fetchJsonRaw('https://anytrip.com.au/api/v3/region/au2/agencies').catch(() => null);
      const rawAgs = (agRes?.response?.agencies || []).map((a) => String(a.id));
      targetAgencyIds = rawAgs.filter(
        (id) =>
          id === 'au2:st:SydneyTrains' ||
          id === 'au2:st:NSWTrains' ||
          id === 'au2:nt:NSWTICT' ||
          id === 'au2:mt:SMNW' ||
          id.startsWith('au2:lr:') ||
          id.startsWith('au2:fr:') ||
          id.startsWith('au2:bs:')
      );
      if (targetAgencyIds.length === 0) {
        targetAgencyIds = ['au2:st:SydneyTrains', 'au2:mt:SMNW', 'au2:lr:SLR', 'au2:fr:SF', 'au2:bs:2508', 'au2:bs:2509'];
      }
    }

    const [stopsRes, rawAgencyRoutes] = await Promise.all([
      fetchJsonRaw(`https://anytrip.com.au/api/v3/region/${region}/stops?${bbox}`).catch(() => ({ response: { stops: [] } })),
      batchFetchAgencies(region, targetAgencyIds, 8),
    ]);

    const physicalStops = [];
    const stops = {};
    for (const item of stopsRes?.response?.stops || []) {
      const sp = item.stop || item;
      const lat = Number(sp.coordinates?.lat);
      const lng = Number(sp.coordinates?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const id = String(sp.id);
      const nm = String(sp.name?.station_name || sp.fullName || id);
      const modes = Array.isArray(sp.modes) ? sp.modes.map(mapAnyTripMode) : ['bus'];
      stops[id] = { id, code: sp.code || id, name_en: nm, name_tc: nm, lat, lng };
      physicalStops.push({
        id,
        name_en: nm,
        name_tc: nm,
        lat,
        lng,
        modes: Array.from(new Set(modes)),
        stopRefs: [{ op, stopId: id }],
        routeIds: [],
      });
    }

    const routesMap = new Map();
    for (const rt of rawAgencyRoutes) {
      const modeStr = String(rt.mode || '');
      if (modeStr.includes('school')) continue;
      const rName = String(rt.name || rt.id || '').trim();
      if (!rName || /^\d{3,4}[nsw]$/i.test(rName)) continue;
      const mode = mapAnyTripMode(modeStr);
      const longN = String(rt.longName || rName).trim();
      const [origN, destN] = splitLongName(longN, rName);
      const key = `${mode}|${rName}|${longN}`;
      if (routesMap.has(key)) continue;
      routesMap.set(key, {
        id: `${op}|${rt.id}|0`,
        operator: op,
        city: cityId,
        cityMode: mode,
        externalLineId: String(rt.id),
        route: rName,
        orig_en: origN,
        orig_tc: origN,
        dest_en: destN,
        dest_tc: destN,
        color: rt.color ? `#${String(rt.color).replace(/^#/, '')}` : undefined,
        stops: [],
        stopsLoaded: false,
      });
    }

    const modeRank = { mtr: 0, tram: 1, lrt: 2, ferry: 3, bus: 4, minibus: 5 };
    const routes = Array.from(routesMap.values()).sort((a, b) => {
      const aRep = String(a.externalLineId || '').startsWith('au2:bs:700') ? 1 : 0;
      const bRep = String(b.externalLineId || '').startsWith('au2:bs:700') ? 1 : 0;
      if (aRep !== bRep) return aRep - bRep;
      const aMode = modeRank[a.cityMode] ?? 9;
      const bMode = modeRank[b.cityMode] ?? 9;
      if (aMode !== bMode) return aMode - bMode;
      const cmp = String(a.route).localeCompare(String(b.route), undefined, { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp : String(a.id).localeCompare(String(b.id));
    });

    return {
      routes,
      stops,
      physicalStops: physicalStops.slice(0, 150),
    };
  });
}

async function searchAnyTripRoutes(cityId, q) {
  const region = cityId === 'mel' ? 'au3' : 'au2';
  const op = cityId === 'mel' ? 'MEL' : 'SYD';
  const d = await fetchJsonRaw(
    `https://anytrip.com.au/api/v3/region/${region}/search?q=${encodeURIComponent(q)}`
  );
  const routes = [];
  const seen = new Set();
  for (const t of d?.response?.tripInstances || []) {
    const trip = t.tripInstance?.trip || t.trip;
    const rt = trip?.route;
    if (!trip || !rt) continue;
    const rName = String(rt.name || trip.shortName || rt.id);
    const destName = String(trip.headsign?.headline || rt.longName || rName);
    const key = `${rName}|${destName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    routes.push({
      id: `${op}|${rt.id}|${trip.directionId ?? 0}`,
      operator: op,
      city: cityId,
      cityMode: mapAnyTripMode(rt.mode),
      externalTripId: String(trip.id),
      externalLineId: String(rt.id),
      route: rName,
      orig_en: String(rt.longName || destName),
      orig_tc: String(rt.longName || destName),
      dest_en: destName,
      dest_tc: destName,
      stops: [],
      stopsLoaded: false,
    });
  }
  return routes.slice(0, 30);
}

async function getAnyTripShape(region, shapeId) {
  if (!shapeId) return '';
  return cachedFetch(`anytrip:shape:${region}:${shapeId}`, 6 * 60 * 60 * 1000, async () => {
    const res = await fetchJsonRaw(
      `https://anytrip.com.au/api/v3/region/${region}/shape/${encodeURIComponent(shapeId)}`,
      { timeoutMs: 12000 }
    ).catch(() => null);
    return String(res?.response?.shape?.enc || '');
  });
}

async function getAnyTripStopsAndRouteStops(cityId, externalTripId, externalLineId, opts = {}) {
  const region = cityId === 'mel' ? 'au3' : 'au2';
  const maxTrips = Math.max(1, Math.min(3, Number(opts.maxTrips) || 3));
  const candidateTripIds = [];
  if (externalTripId) candidateTripIds.push(externalTripId);

  if (candidateTripIds.length === 0 && externalLineId) {
    const collectCandidates = (res) => {
      const tis = res?.response?.tripInstances || [];
      const ids = [];
      for (const ti of tis) {
        const tid = ti?.tripInstance?.trip?.id || ti?.trip?.id || '';
        if (tid && !ids.includes(tid)) ids.push(tid);
      }
      if (ids.length <= maxTrips) return ids;
      if (maxTrips === 1) return [ids[0]];
      return [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]]
        .filter((v, i, a) => a.indexOf(v) === i)
        .slice(0, maxTrips);
    };

    const rd = await fetchJsonRaw(
      `https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(externalLineId)}`,
      { timeoutMs: 15000 }
    ).catch(() => null);
    candidateTripIds.push(...collectCandidates(rd));

    if (candidateTripIds.length === 0 && Array.isArray(rd?.response?.validDates)) {
      const selDate = String(rd.response.selectedDate || '');
      const altDates = rd.response.validDates.filter((d) => String(d) !== selDate).slice(0, maxTrips === 1 ? 1 : 3);
      for (const d of altDates) {
        const rdAlt = await fetchJsonRaw(
          `https://anytrip.com.au/api/v3/region/${region}/route/${encodeURIComponent(externalLineId)}?date=${encodeURIComponent(d)}`,
          { timeoutMs: 15000 }
        ).catch(() => null);
        candidateTripIds.push(...collectCandidates(rdAlt));
        if (candidateTripIds.length > 0) break;
      }
    }
  }
  if (candidateTripIds.length === 0) return { stops: [] };

  const patterns = await Promise.all(
    candidateTripIds.slice(0, maxTrips).map(async (tid) => {
      const d = await fetchJsonRaw(
        `https://anytrip.com.au/api/v3/region/${region}/trip/${encodeURIComponent(tid)}`,
        { timeoutMs: 15000 }
      ).catch(() => null);
      const stops = [];
      for (const item of d?.response?.pattern || []) {
        const sp = item.stop;
        const lat = Number(sp?.coordinates?.lat);
        const lng = Number(sp?.coordinates?.lon);
        if (!sp || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const nm = String(sp.name?.station_name || sp.fullName || sp.id);
        stops.push({
          id: String(sp.id),
          code: sp.code || sp.id,
          name_en: nm,
          name_tc: nm,
          lat,
          lng,
        });
      }
      const shapeId = String(d?.response?.trip?.shapeId || '');
      return { stops, shapeId };
    })
  );

  let best = { stops: [], shapeId: '' };
  for (const p of patterns) {
    if (p.stops.length > best.stops.length) best = p;
  }
  if (best.stops.length === 0) return { stops: [] };

  let shapeEnc = '';
  let polyline;
  if (best.shapeId) {
    shapeEnc = await getAnyTripShape(region, best.shapeId);
    if (shapeEnc) {
      const decoded = decodeGooglePolyline(shapeEnc);
      if (decoded.length >= 2) polyline = decoded;
    }
  }
  return {
    stops: best.stops,
    ...(polyline ? { polyline, provenance: 'official' } : {}),
    ...(shapeEnc ? { shapeEnc } : {}),
  };
}

async function getAnyTripStopEta(cityId, stopId, routeFilter) {
  const region = cityId === 'mel' ? 'au3' : 'au2';
  const op = cityId === 'mel' ? 'MEL' : 'SYD';
  const d = await fetchJsonRaw(
    `https://anytrip.com.au/api/v3/region/${region}/departures/${encodeURIComponent(stopId)}`
  ).catch(() => ({ response: { departures: [] } }));
  const norm = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
  const f = norm(routeFilter);
  const nowSec = Math.floor(Date.now() / 1000);
  const parseDeps = (filterNorm) => {
    const out = [];
    for (const dep of d?.response?.departures || []) {
      const trip = dep?.tripInstance?.trip;
      const rt = trip?.route;
      const sti = dep?.stopTimeInstance;
      if (!trip || !rt || !sti) continue;
      const rName = String(rt.name || trip.shortName || '');
      if (filterNorm && norm(rName) !== filterNorm) continue;
      const depTime = Number(sti.departure?.time ?? sti.arrival?.time);
      if (!Number.isFinite(depTime)) continue;
      const mins = Math.max(0, Math.round((depTime - nowSec) / 60));
      const isLive = Boolean(dep.vehicle || sti.departure?.delay != null);
      const dest = String(trip.headsign?.headline || rt.longName || rName);
      out.push({
        minutes: mins,
        etaIso: new Date(depTime * 1000).toISOString(),
        operator: op,
        operatorLabel: `${op} ${rName}`,
        dest_en: dest,
        dest_tc: dest,
        kind: isLive ? 'live_gps' : 'scheduled_departure',
        platform: sti.stop?.name?.platform_name ? String(sti.stop.name.platform_name) : undefined,
        remark_en: isLive ? 'Live AnyTrip' : 'Scheduled timetable',
        remark_tc: isLive ? 'AnyTrip 實時' : '時刻表班次',
      });
    }
    out.sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999));
    return out;
  };
  let out = parseDeps(f);
  if (out.length === 0 && f) {
    out = parseDeps('');
  }
  if (out.length > 0) return out.slice(0, 8);
  return buildHeadwayEtas({
    operator: op,
    operatorLabel: routeFilter ? `${op} ${routeFilter}` : op,
    dest_en: routeFilter ? `${op} ${routeFilter} headway` : 'Scheduled service headway',
    dest_tc: routeFilter ? `${op} ${routeFilter} 預計班次` : '預計班距',
    intervalMin: 10,
    remark_en: 'Scheduled headway (no live departure returned)',
    remark_tc: '預計班距（暫無實時班次）',
  });
}

async function getAnyTripNearbyStops(cityId, lat, lng, radius) {
  const region = cityId === 'mel' ? 'au3' : 'au2';
  const op = cityId === 'mel' ? 'MEL' : 'SYD';
  const dLat = Math.max(0.004, (radius || 400) / 110735);
  const dLng = Math.max(0.004, (radius || 400) / 102975);
  const url = `https://anytrip.com.au/api/v3/region/${region}/stops?minLat=${lat - dLat}&maxLat=${lat + dLat}&minLon=${lng - dLng}&maxLon=${lng + dLng}`;
  const d = await fetchJsonRaw(url);
  const out = [];
  for (const item of d?.response?.stops || []) {
    const sp = item.stop || item;
    const slat = Number(sp.coordinates?.lat);
    const slng = Number(sp.coordinates?.lon);
    if (!Number.isFinite(slat) || !Number.isFinite(slng)) continue;
    const dist = havM(lat, lng, slat, slng);
    if (dist > Math.max(200, radius || 400)) continue;
    const id = String(sp.id);
    const nm = String(sp.name?.station_name || sp.fullName || id);
    const modes = Array.isArray(sp.modes) ? Array.from(new Set(sp.modes.map(mapAnyTripMode))) : ['bus'];
    out.push({
      id,
      name_en: nm,
      name_tc: nm,
      lat: slat,
      lng: slng,
      modes,
      stopRefs: [{ op, stopId: id }],
      routeIds: [],
      distance: Math.round(dist),
    });
  }
  out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  return out.slice(0, 60);
}

// ============================================================================
// DISPATCHERS
// ============================================================================
export async function handleCityRoutes(params) {
  const city = String(params.city || 'hk');
  const q = String(params.q || '').trim();
  if (city === 'lon') {
    const d = await getLondonRoutes();
    return { ok: true, city, ...d };
  }
  if (city === 'sg') {
    const d = await getSingaporeData();
    return { ok: true, city, routes: d.routes, stops: d.stops, physicalStops: d.physicalStops.slice(0, 250) };
  }
  if (city === 'tpe') {
    const d = await getTaipeiStatic();
    return { ok: true, city, routes: d.routes, stops: d.stops, physicalStops: d.physicalStops.slice(0, 250) };
  }
  if (city === 'sel') {
    const d = await getSeoulRoutes();
    return { ok: true, city, ...d };
  }
  if (city === 'syd' || city === 'mel') {
    if (q) {
      const searched = await searchAnyTripRoutes(city, q);
      return { ok: true, city, routes: searched, stops: {}, physicalStops: [] };
    }
    const d = await getAnyTripCityBootstrap(city);
    return { ok: true, city, ...d };
  }
  return { ok: false, error: `Unsupported city for cityRoutes: ${city}` };
}

export async function handleCityRouteStops(params) {
  const city = String(params.city || '');
  const externalLineId = String(params.externalLineId || '');
  const externalTripId = String(params.externalTripId || '');
  const dir = String(params.dir || 'outbound');
  const goBack = String(params.goBack || '0');
  const route = String(params.route || '');
  const bound = String(params.bound || 'O');
  const maxTrips = params.maxTrips ? Number(params.maxTrips) : 3;

  if (city === 'lon') {
    const d = await getLondonRouteStops(externalLineId, dir);
    return { ok: true, ...d };
  }
  if (city === 'sg' && route) {
    const d = await getSingaporeBusShape(route, bound);
    return { ok: true, ...d };
  }
  if (city === 'tpe') {
    const d = await getTaipeiRouteStops(externalLineId, goBack);
    return { ok: true, ...d };
  }
  if (city === 'sel') {
    const d = await getSeoulBusRouteStops(externalLineId);
    return { ok: true, ...d };
  }
  if (city === 'syd' || city === 'mel') {
    const d = await getAnyTripStopsAndRouteStops(city, externalTripId, externalLineId, { maxTrips });
    return { ok: true, ...d };
  }
  return { ok: false, error: `Unsupported cityRouteStops: ${city}` };
}

export async function handleCityStopEta(params) {
  const city = String(params.city || '');
  const stopId = String(params.stopId || '');
  const route = params.route ? String(params.route) : undefined;
  const externalLineId = params.externalLineId ? String(params.externalLineId) : undefined;
  const intervalMin = params.intervalMin ? Number(params.intervalMin) : undefined;
  const dest_en = params.dest_en ? String(params.dest_en) : undefined;
  const dest_tc = params.dest_tc ? String(params.dest_tc) : undefined;

  if (city === 'lon') {
    return { ok: true, items: await getLondonStopEta(stopId, route) };
  }
  if (city === 'sg') {
    return { ok: true, items: await getSingaporeStopEta(stopId, route) };
  }
  if (city === 'tpe') {
    return { ok: true, items: await getTaipeiStopEta(stopId, externalLineId, route) };
  }
  if (city === 'sel') {
    return {
      ok: true,
      items: await getSeoulStopEta({ stopId, externalLineId, intervalMin, route, dest_en, dest_tc }),
    };
  }
  if (city === 'syd' || city === 'mel') {
    return { ok: true, items: await getAnyTripStopEta(city, stopId, route) };
  }
  return { ok: false, error: `Unsupported cityStopEta: ${city}` };
}

export async function handleCityNearbyStops(params) {
  const city = String(params.city || '');
  const lat = Number(params.lat);
  const lng = Number(params.lng);
  const radius = Number(params.radius || 400);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: 'Missing lat/lng' };
  }
  if (city === 'lon') {
    return { ok: true, stops: await getLondonNearbyStops(lat, lng, radius) };
  }
  if (city === 'sg') {
    const d = await getSingaporeData();
    const list = [];
    for (const ps of d.physicalStops) {
      const dist = havM(lat, lng, ps.lat, ps.lng);
      if (dist <= radius) list.push({ ...ps, distance: Math.round(dist) });
    }
    list.sort((a, b) => a.distance - b.distance);
    return { ok: true, stops: list.slice(0, 60) };
  }
  if (city === 'tpe') {
    const d = await getTaipeiStatic();
    const list = [];
    for (const ps of d.physicalStops) {
      const dist = havM(lat, lng, ps.lat, ps.lng);
      if (dist <= radius) list.push({ ...ps, distance: Math.round(dist) });
    }
    list.sort((a, b) => a.distance - b.distance);
    return { ok: true, stops: list.slice(0, 60) };
  }
  if (city === 'sel') {
    const d = await getSeoulRoutes();
    const list = [];
    for (const ps of d.physicalStops) {
      const dist = havM(lat, lng, ps.lat, ps.lng);
      if (dist <= Math.max(800, radius)) list.push({ ...ps, distance: Math.round(dist) });
    }
    list.sort((a, b) => a.distance - b.distance);
    return { ok: true, stops: list.slice(0, 60) };
  }
  if (city === 'syd' || city === 'mel') {
    return { ok: true, stops: await getAnyTripNearbyStops(city, lat, lng, radius) };
  }
  return { ok: false, error: `Unsupported cityNearbyStops: ${city}` };
}

export async function handleCityPlan(params) {
  const city = String(params.city || '');
  const oLat = Number(params.origLat);
  const oLng = Number(params.origLng);
  const dLat = Number(params.destLat);
  const dLng = Number(params.destLng);
  if (![oLat, oLng, dLat, dLng].every(Number.isFinite)) {
    return { ok: false, error: 'Missing coordinates' };
  }
  if (city === 'lon') {
    return { ok: true, results: await getLondonPlan(oLat, oLng, dLat, dLng) };
  }
  return { ok: true, results: null };
}
