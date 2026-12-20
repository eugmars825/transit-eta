import type { CityId, Lang, PlaceCandidate, SearchModeTab } from '../types/transit';

export interface CityQuickCorridor {
  id: string;
  label_en: string;
  label_tc: string;
  sub_en: string;
  sub_tc: string;
  orig: PlaceCandidate;
  dest: PlaceCandidate;
}

export interface CityConfig {
  id: CityId;
  code: string;
  name_en: string;
  name_tc: string;
  modesLabel_en: string;
  modesLabel_tc: string;
  center: { lat: number; lng: number };
  zoom: number;
  radiusKm: number;
  modes: SearchModeTab[];
  modeLabels?: Partial<Record<SearchModeTab, { en: string; tc: string }>>;
  currency: string;
  countryCode: string;
  viewbox: string;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  defaultOrig: PlaceCandidate;
  quickCorridors: CityQuickCorridor[];
  apiSource_en: string;
  apiSource_tc: string;
}

export const CITY_LIST: CityConfig[] = [
  {
    id: 'hk',
    code: 'HK',
    name_en: 'Hong Kong',
    name_tc: '香港',
    modesLabel_en: 'Bus · Minibus · MTR · Tram · Ferry',
    modesLabel_tc: '巴士 · 小巴 · 港鐵 · 電車 · 渡輪',
    center: { lat: 22.3193, lng: 114.1694 },
    zoom: 15,
    radiusKm: 90,
    modes: ['nearby', 'recent', 'all', 'bus', 'minibus', 'mtr', 'lrt', 'tram', 'ferry'],
    currency: '$',
    countryCode: 'hk',
    viewbox: '113.82,22.58,114.45,22.14',
    bounds: { minLat: 22.14, maxLat: 22.58, minLng: 113.82, maxLng: 114.45 },
    defaultOrig: {
      id: 'default-mk',
      name_en: 'Mong Kok',
      name_tc: '旺角',
      lat: 22.3193,
      lng: 114.1694,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'mk-cen',
        label_en: 'Mong Kok to Central',
        label_tc: '旺角往中環',
        sub_en: 'MTR, Cross-Harbour Bus',
        sub_tc: '港鐵、過海巴士',
        orig: { id: 'qc-mk', name_en: 'Mong Kok', name_tc: '旺角', lat: 22.3193, lng: 114.1694, source: 'stop' },
        dest: { id: 'qc-cen', name_en: 'Central', name_tc: '中環', lat: 22.2819, lng: 114.1581, source: 'stop' },
      },
      {
        id: 'tp-cw',
        label_en: 'Tai Po Central to Chai Wan',
        label_tc: '大埔中心往柴灣',
        sub_en: 'Bus + MTR multi-line chain',
        sub_tc: '巴士轉乘港鐵',
        orig: { id: 'qc-tp', name_en: 'Tai Po Central', name_tc: '大埔中心', lat: 22.4514, lng: 114.1698, source: 'stop' },
        dest: { id: 'qc-cw', name_en: 'Chai Wan', name_tc: '柴灣', lat: 22.2643, lng: 114.2367, source: 'stop' },
      },
      {
        id: 'cwb-kt',
        label_en: 'Causeway Bay to Kennedy Town',
        label_tc: '銅鑼灣往堅尼地城',
        sub_en: 'Tram, Bus, Island Line',
        sub_tc: '電車、巴士、港島線',
        orig: { id: 'qc-cwb', name_en: 'Causeway Bay', name_tc: '銅鑼灣', lat: 22.2801, lng: 114.1846, source: 'stop' },
        dest: { id: 'qc-kt', name_en: 'Kennedy Town', name_tc: '堅尼地城', lat: 22.2812, lng: 114.1288, source: 'stop' },
      },
      {
        id: 'cen-cc',
        label_en: 'Central Pier to Cheung Chau',
        label_tc: '中環碼頭往長洲',
        sub_en: 'Outlying Islands Ferry',
        sub_tc: '離島渡輪',
        orig: { id: 'qc-cp5', name_en: 'Central Pier 5', name_tc: '中環 5 號碼頭', lat: 22.2876, lng: 114.1587, source: 'stop' },
        dest: { id: 'qc-cc', name_en: 'Cheung Chau', name_tc: '長洲', lat: 22.2089, lng: 114.0277, source: 'stop' },
      },
    ],
    apiSource_en: 'DATA.GOV.HK · TD · KMB · LWB · CTB · NLB · DB · PI · MTR',
    apiSource_tc: '香港政府一線通 · 運輸署 · 九巴 · 龍運 · 城巴 · 嶼巴 · 愉景灣 · 珀麗灣 · 港鐵',
  },
  {
    id: 'lon',
    code: 'LON',
    name_en: 'London',
    name_tc: '倫敦',
    modesLabel_en: 'Bus · Tube & Rail · DLR · Tram · River Bus',
    modesLabel_tc: '巴士 · 地鐵及鐵路 · DLR · 電車 · 水上巴士',
    center: { lat: 51.5074, lng: -0.1278 },
    zoom: 13,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr', 'lrt', 'tram', 'ferry'],
    modeLabels: {
      mtr: { en: 'Tube & Rail', tc: '地鐵及鐵路' },
      lrt: { en: 'DLR', tc: 'DLR 輕軌' },
      ferry: { en: 'River Bus', tc: '水上巴士' },
    },
    currency: '£',
    countryCode: 'gb',
    viewbox: '-0.51,51.69,0.33,51.28',
    bounds: { minLat: 51.25, maxLat: 51.72, minLng: -0.55, maxLng: 0.35 },
    defaultOrig: {
      id: 'default-lon',
      name_en: 'Oxford Circus',
      name_tc: '牛津圓環 Oxford Circus',
      lat: 51.5152,
      lng: -0.1419,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'lon-ox-wat',
        label_en: 'Oxford Circus to Waterloo',
        label_tc: '牛津圓環往滑鐵盧站',
        sub_en: 'Bakerloo Line · TfL Live Journey',
        sub_tc: '貝克盧線 · TfL 實時規劃',
        orig: { id: 'lon-ox', name_en: 'Oxford Circus', name_tc: '牛津圓環', lat: 51.5152, lng: -0.1419, source: 'stop' },
        dest: { id: 'lon-wat', name_en: 'Waterloo', name_tc: '滑鐵盧站', lat: 51.5033, lng: -0.1147, source: 'stop' },
      },
      {
        id: 'lon-kx-cw',
        label_en: "King's Cross to Canary Wharf",
        label_tc: '國王十字往金絲雀碼頭',
        sub_en: 'Tube · Elizabeth Line · DLR',
        sub_tc: '倫敦地鐵 · 伊利沙伯線 · DLR',
        orig: { id: 'lon-kx', name_en: "King's Cross", name_tc: '國王十字站', lat: 51.5308, lng: -0.1238, source: 'stop' },
        dest: { id: 'lon-cw', name_en: 'Canary Wharf', name_tc: '金絲雀碼頭', lat: 51.5051, lng: -0.0209, source: 'stop' },
      },
      {
        id: 'lon-pad-wes',
        label_en: 'Paddington to Westminster',
        label_tc: '帕丁頓往西敏寺',
        sub_en: 'Circle · District · Bus',
        sub_tc: '環線 · 區域線 · 巴士',
        orig: { id: 'lon-pad', name_en: 'Paddington', name_tc: '帕丁頓站', lat: 51.5154, lng: -0.1755, source: 'stop' },
        dest: { id: 'lon-wes', name_en: 'Westminster', name_tc: '西敏寺站', lat: 51.5010, lng: -0.1254, source: 'stop' },
      },
    ],
    apiSource_en: 'Transport for London Unified API',
    apiSource_tc: '倫敦交通局 (TfL) 開放實時 API',
  },
  {
    id: 'sg',
    code: 'SG',
    name_en: 'Singapore',
    name_tc: '新加坡',
    modesLabel_en: 'Bus · MRT / LRT',
    modesLabel_tc: '巴士 · 地鐵 / 輕軌',
    center: { lat: 1.3521, lng: 103.8198 },
    zoom: 13,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr'],
    modeLabels: {
      mtr: { en: 'MRT / LRT', tc: '地鐵 / 輕軌' },
    },
    currency: 'S$',
    countryCode: 'sg',
    viewbox: '103.60,1.47,104.05,1.22',
    bounds: { minLat: 1.20, maxLat: 1.48, minLng: 103.58, maxLng: 104.08 },
    defaultOrig: {
      id: 'default-sg',
      name_en: 'Orchard',
      name_tc: '烏節路 Orchard',
      lat: 1.3048,
      lng: 103.8318,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'sg-orc-mb',
        label_en: 'Orchard to Marina Bay',
        label_tc: '烏節路往濱海灣',
        sub_en: 'NSL · TEL · Direct Bus',
        sub_tc: '南北線 · 湯申-東海岸線 · 巴士',
        orig: { id: 'sg-orc', name_en: 'Orchard', name_tc: '烏節', lat: 1.3048, lng: 103.8318, source: 'stop' },
        dest: { id: 'sg-mb', name_en: 'Marina Bay', name_tc: '濱海灣', lat: 1.2764, lng: 103.8546, source: 'stop' },
      },
      {
        id: 'sg-bug-hf',
        label_en: 'Bugis to HarbourFront',
        label_tc: '武吉士往港灣',
        sub_en: 'Bus · DTL · NEL',
        sub_tc: '巴士 · 濱海市區線 · 東北線',
        orig: { id: 'sg-bug', name_en: 'Bugis', name_tc: '武吉士', lat: 1.3005, lng: 103.8559, source: 'stop' },
        dest: { id: 'sg-hf', name_en: 'HarbourFront', name_tc: '港灣', lat: 1.2654, lng: 103.8220, source: 'stop' },
      },
      {
        id: 'sg-rp-ca',
        label_en: 'Raffles Place to Changi Airport',
        label_tc: '萊佛士坊往樟宜機場',
        sub_en: 'East-West Line · Bus',
        sub_tc: '東西線 · 巴士',
        orig: { id: 'sg-rp', name_en: 'Raffles Place', name_tc: '萊佛士坊', lat: 1.2839, lng: 103.8515, source: 'stop' },
        dest: { id: 'sg-ca', name_en: 'Changi Airport', name_tc: '樟宜機場', lat: 1.3573, lng: 103.9885, source: 'stop' },
      },
    ],
    apiSource_en: 'BusRouter SG · Arrivelah2 · RailRouter SG',
    apiSource_tc: 'BusRouter SG · Arrivelah2 實時巴士 · 新加坡地鐵',
  },
  {
    id: 'tpe',
    code: 'TPE',
    name_en: 'Taipei',
    name_tc: '台北',
    modesLabel_en: 'Bus · MRT',
    modesLabel_tc: '公車 · 捷運',
    center: { lat: 25.0478, lng: 121.5170 },
    zoom: 14,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr'],
    modeLabels: {
      bus: { en: 'Bus', tc: '公車' },
      mtr: { en: 'MRT', tc: '捷運' },
    },
    currency: 'NT$',
    countryCode: 'tw',
    viewbox: '121.42,25.21,121.67,24.96',
    bounds: { minLat: 24.94, maxLat: 25.25, minLng: 121.38, maxLng: 121.70 },
    defaultOrig: {
      id: 'default-tpe',
      name_en: 'Taipei Main Station',
      name_tc: '台北車站',
      lat: 25.0478,
      lng: 121.5170,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'tpe-tms-101',
        label_en: 'Taipei Main Station to Taipei 101',
        label_tc: '台北車站往台北101',
        sub_en: 'Tamsui-Xinyi Line · Bus',
        sub_tc: '淡水信義線 · 公車',
        orig: { id: 'tpe-tms', name_en: 'Taipei Main Station', name_tc: '台北車站', lat: 25.0478, lng: 121.5170, source: 'stop' },
        dest: { id: 'tpe-101', name_en: 'Taipei 101 / World Trade Center', name_tc: '台北101/世貿', lat: 25.0330, lng: 121.5637, source: 'stop' },
      },
      {
        id: 'tpe-xm-sl',
        label_en: 'Ximen to Shilin',
        label_tc: '西門往士林',
        sub_en: 'MRT · Trunk Bus',
        sub_tc: '台北捷運 · 幹線公車',
        orig: { id: 'tpe-xm', name_en: 'Ximen', name_tc: '西門', lat: 25.0421, lng: 121.5083, source: 'stop' },
        dest: { id: 'tpe-sl', name_en: 'Shilin', name_tc: '士林', lat: 25.0935, lng: 121.5262, source: 'stop' },
      },
      {
        id: 'tpe-zxfx-tam',
        label_en: 'Zhongxiao Fuxing to Tamsui',
        label_tc: '忠孝復興往淡水',
        sub_en: 'Bannan + Red Line',
        sub_tc: '板南線轉淡水信義線',
        orig: { id: 'tpe-zxfx', name_en: 'Zhongxiao Fuxing', name_tc: '忠孝復興', lat: 25.0416, lng: 121.5438, source: 'stop' },
        dest: { id: 'tpe-tam', name_en: 'Tamsui', name_tc: '淡水', lat: 25.1678, lng: 121.4458, source: 'stop' },
      },
    ],
    apiSource_en: 'Taipei City Gov Live Bus API · Taipei Metro',
    apiSource_tc: '臺北市政府公車動態資訊 · 台北捷運',
  },
  {
    id: 'sel',
    code: 'SEL',
    name_en: 'Seoul',
    name_tc: '首爾',
    modesLabel_en: 'Bus · Subway',
    modesLabel_tc: '巴士 · 地鐵',
    center: { lat: 37.5665, lng: 126.9780 },
    zoom: 13,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr'],
    modeLabels: {
      mtr: { en: 'Subway', tc: '地鐵' },
    },
    currency: '₩',
    countryCode: 'kr',
    viewbox: '126.76,37.70,127.18,37.42',
    bounds: { minLat: 37.40, maxLat: 37.72, minLng: 126.74, maxLng: 127.20 },
    defaultOrig: {
      id: 'default-sel',
      name_en: 'Seoul Station',
      name_tc: '首爾站',
      lat: 37.5547,
      lng: 126.9707,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'sel-ss-gn',
        label_en: 'Seoul Station to Gangnam',
        label_tc: '首爾站往江南',
        sub_en: 'Subway Line 4 + Line 2 · Bus',
        sub_tc: '地鐵 4 號線 / 2 號線 · 巴士',
        orig: { id: 'sel-ss', name_en: 'Seoul Station', name_tc: '首爾站 서울역', lat: 37.5547, lng: 126.9707, source: 'stop' },
        dest: { id: 'sel-gn', name_en: 'Gangnam', name_tc: '江南 강남', lat: 37.4979, lng: 127.0276, source: 'stop' },
      },
      {
        id: 'sel-hi-md',
        label_en: 'Hongik Univ. to Myeongdong',
        label_tc: '弘大入口往明洞',
        sub_en: 'Subway · Seoul Bus',
        sub_tc: '首爾地鐵 · 巴士',
        orig: { id: 'sel-hi', name_en: 'Hongik Univ.', name_tc: '弘大入口 홍대입구', lat: 37.5572, lng: 126.9245, source: 'stop' },
        dest: { id: 'sel-md', name_en: 'Myeongdong', name_tc: '明洞 명동', lat: 37.5609, lng: 126.9863, source: 'stop' },
      },
      {
        id: 'sel-js-gw',
        label_en: 'Jamsil to Gwanghwamun',
        label_tc: '蠶室往光化門',
        sub_en: 'Subway · Blue Bus',
        sub_tc: '首爾地鐵 · 幹線巴士',
        orig: { id: 'sel-js', name_en: 'Jamsil', name_tc: '蠶室 잠실', lat: 37.5133, lng: 127.1001, source: 'stop' },
        dest: { id: 'sel-gw', name_en: 'Gwanghwamun', name_tc: '光化門 광화문', lat: 37.5716, lng: 126.9769, source: 'stop' },
      },
    ],
    apiSource_en: 'Seoul TOPIS Live Bus · Seoul Open Data Subway',
    apiSource_tc: '首爾 TOPIS 巴士 · 首爾開放數據地鐵',
  },
  {
    id: 'syd',
    code: 'SYD',
    name_en: 'Sydney',
    name_tc: '雪梨',
    modesLabel_en: 'Bus · Train & Metro · Light Rail · Ferry',
    modesLabel_tc: '巴士 · 火車及地鐵 · 輕軌 · 渡輪',
    center: { lat: -33.8688, lng: 151.2093 },
    zoom: 14,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr', 'tram', 'ferry'],
    modeLabels: {
      mtr: { en: 'Train & Metro', tc: '火車及地鐵' },
      tram: { en: 'Light Rail', tc: '輕軌' },
    },
    currency: 'A$',
    countryCode: 'au',
    viewbox: '150.70,-33.58,151.35,-34.12',
    bounds: { minLat: -34.20, maxLat: -33.50, minLng: 150.60, maxLng: 151.40 },
    defaultOrig: {
      id: 'default-syd',
      name_en: 'Circular Quay',
      name_tc: '環形碼頭 Circular Quay',
      lat: -33.8613,
      lng: 151.2108,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'syd-cq-bon',
        label_en: 'Circular Quay to Bondi',
        label_tc: '環形碼頭往邦代',
        sub_en: '333 Bus · Train + Bus',
        sub_tc: '333 號巴士 · 火車轉乘巴士',
        orig: { id: 'syd-cq', name_en: 'Circular Quay', name_tc: '環形碼頭', lat: -33.8613, lng: 151.2108, source: 'stop' },
        dest: { id: 'syd-bon', name_en: 'Bondi Beach', name_tc: '邦代海灘', lat: -33.8915, lng: 151.2767, source: 'stop' },
      },
      {
        id: 'syd-cen-man',
        label_en: 'Central to Manly Wharf',
        label_tc: '中央站往曼利碼頭',
        sub_en: 'Light Rail + Sydney Ferry',
        sub_tc: '輕軌轉乘雪梨渡輪',
        orig: { id: 'syd-cen', name_en: 'Central Station', name_tc: '中央站', lat: -33.8832, lng: 151.2066, source: 'stop' },
        dest: { id: 'syd-man', name_en: 'Manly Wharf', name_tc: '曼利碼頭', lat: -33.8002, lng: 151.2845, source: 'stop' },
      },
      {
        id: 'syd-th-par',
        label_en: 'Town Hall to Surry Hills',
        label_tc: '市政廳往薩里山',
        sub_en: 'Bus · Light Rail',
        sub_tc: '巴士 · 輕軌',
        orig: { id: 'syd-th', name_en: 'Town Hall', name_tc: '市政廳站', lat: -33.8732, lng: 151.2071, source: 'stop' },
        dest: { id: 'syd-sh', name_en: 'Surry Hills', name_tc: '薩里山', lat: -33.8842, lng: 151.2121, source: 'stop' },
      },
    ],
    apiSource_en: 'AnyTrip AU2 Live Feeds (Sydney / NSW)',
    apiSource_tc: 'AnyTrip 雪梨 / 新南威爾士實時數據',
  },
  {
    id: 'mel',
    code: 'MEL',
    name_en: 'Melbourne',
    name_tc: '墨爾本',
    modesLabel_en: 'Bus · Train · Tram',
    modesLabel_tc: '巴士 · 火車 · 電車',
    center: { lat: -37.8136, lng: 144.9631 },
    zoom: 14,
    radiusKm: 120,
    modes: ['nearby', 'recent', 'all', 'bus', 'mtr', 'tram'],
    modeLabels: {
      mtr: { en: 'Train', tc: '火車' },
      tram: { en: 'Tram', tc: '電車' },
    },
    currency: 'A$',
    countryCode: 'au',
    viewbox: '144.59,-37.51,145.51,-38.20',
    bounds: { minLat: -38.30, maxLat: -37.45, minLng: 144.50, maxLng: 145.60 },
    defaultOrig: {
      id: 'default-mel',
      name_en: 'Flinders Street',
      name_tc: '弗林德斯街站',
      lat: -37.8183,
      lng: 144.9671,
      source: 'gps',
    },
    quickCorridors: [
      {
        id: 'mel-fl-sk',
        label_en: 'Flinders Street to St Kilda',
        label_tc: '弗林德斯街往聖基爾達',
        sub_en: 'Route 96 Tram · Bus',
        sub_tc: '96 號電車 · 巴士',
        orig: { id: 'mel-fl', name_en: 'Flinders Street Station', name_tc: '弗林德斯街站', lat: -37.8183, lng: 144.9671, source: 'stop' },
        dest: { id: 'mel-sk', name_en: 'St Kilda Beach', name_tc: '聖基爾達海灘', lat: -37.8676, lng: 144.9740, source: 'stop' },
      },
      {
        id: 'mel-sc-car',
        label_en: 'Southern Cross to Carlton',
        label_tc: '南十字星站往卡爾頓',
        sub_en: 'Tram · Bus',
        sub_tc: '墨爾本電車 · 巴士',
        orig: { id: 'mel-sc', name_en: 'Southern Cross Station', name_tc: '南十字星站', lat: -37.8184, lng: 144.9525, source: 'stop' },
        dest: { id: 'mel-car', name_en: 'Carlton', name_tc: '卡爾頓', lat: -37.8001, lng: 144.9670, source: 'stop' },
      },
      {
        id: 'mel-mc-doc',
        label_en: 'Melbourne Central to Docklands',
        label_tc: '墨爾本中央站往濱海港區',
        sub_en: 'Free Tram Zone · Bus',
        sub_tc: '免費電車區 · 巴士',
        orig: { id: 'mel-mc', name_en: 'Melbourne Central', name_tc: '墨爾本中央站', lat: -37.8102, lng: 144.9628, source: 'stop' },
        dest: { id: 'mel-doc', name_en: 'Docklands', name_tc: '濱海港區', lat: -37.8147, lng: 144.9462, source: 'stop' },
      },
    ],
    apiSource_en: 'AnyTrip AU3 Live Feeds (Melbourne / Victoria)',
    apiSource_tc: 'AnyTrip 墨爾本 / 維多利亞實時數據',
  },
];

export const CITY_BY_ID: Record<CityId, CityConfig> = CITY_LIST.reduce(
  (acc, c) => {
    acc[c.id] = c;
    return acc;
  },
  {} as Record<CityId, CityConfig>
);

export function getCityName(cityId: CityId, lang: Lang): string {
  const c = CITY_BY_ID[cityId] || CITY_BY_ID.hk;
  return lang === 'tc' ? c.name_tc : c.name_en;
}

export function getModeLabel(cityId: CityId, mode: SearchModeTab, fallbackLabel: string, lang: Lang): string {
  const c = CITY_BY_ID[cityId];
  const ov = c?.modeLabels?.[mode];
  if (ov) return lang === 'tc' ? ov.tc : ov.en;
  return fallbackLabel;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function detectNearestCity(
  lat: number,
  lng: number,
  maxKm = 120
): { city: CityConfig; distanceKm: number } | null {
  let best: { city: CityConfig; distanceKm: number } | null = null;
  for (const city of CITY_LIST) {
    const d = haversineKm(lat, lng, city.center.lat, city.center.lng);
    const limit = Math.min(maxKm, city.radiusKm);
    if (d <= limit && (!best || d < best.distanceKm)) {
      best = { city, distanceKm: Math.round(d) };
    }
  }
  return best;
}
