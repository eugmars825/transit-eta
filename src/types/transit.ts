export type Lang = 'en' | 'tc';
export type ThemePref = 'system' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';
export type AppTab = 'plan' | 'transit';
export type CityId = 'hk' | 'lon' | 'sg' | 'tpe' | 'sel' | 'syd' | 'mel';
export type SearchModeTab = 'nearby' | 'recent' | 'all' | 'bus' | 'minibus' | 'mtr' | 'lrt' | 'tram' | 'ferry';
export type BusFilter = 'all' | 'KMB' | 'LWB' | 'CTB' | 'NLB' | 'MTRB' | 'DB' | 'PI' | 'XB';
export type MinibusFilter = 'all' | 'green' | 'red';
export type TransitSubView = 'routes' | 'stops' | 'favourites';

export type OperatorCode =
  | 'KMB'
  | 'LWB'
  | 'CTB'
  | 'NLB'
  | 'MTRB'
  | 'DB'
  | 'PI'
  | 'XB'
  | 'GMB'
  | 'RMB'
  | 'MTR'
  | 'LRT'
  | 'TRAM'
  | 'FERRY'
  | 'TFL'
  | 'SGBUS'
  | 'SGMRT'
  | 'TPEBUS'
  | 'TPEMRT'
  | 'SELSUB'
  | 'SELBUS'
  | 'SYD'
  | 'MEL';

export type EtaKind =
  | 'live_gps'
  | 'live_vessel'
  | 'scheduled_estimate'
  | 'scheduled_departure'
  | 'unscheduled';

export interface StopPoint {
  id: string;
  name_en: string;
  name_tc: string;
  lat: number;
  lng: number;
  code?: string;
  stationId?: number;
  alt_en?: string;
  alt_tc?: string;
  lines?: string[];
}

export interface TransitRoute {
  id: string;
  operator: OperatorCode;
  route: string;
  bound?: string;
  serviceType?: string;
  nlbId?: string;
  region?: string;
  routeId?: number;
  routeSeq?: number;
  routeCode?: string;
  ferryOperator?: string;
  orig_en: string;
  orig_tc: string;
  dest_en: string;
  dest_tc: string;
  stops: string[];
  fares?: number[] | null;
  fare?: number | null;
  adultFare?: number | null;
  concessionFare?: number | null;
  jt?: number | null;
  circular?: boolean;
  overnight?: boolean;
  special?: boolean;
  concessionEligible?: boolean;
  scheduledOnly?: boolean;
  custom?: boolean;
  notes?: string;
  timetables?: {
    weekday: string[];
    saturday: string[];
    holiday: string[];
  };
  lastBoat?: {
    weekday: string | null;
    saturday: string | null;
    holiday: string | null;
  };
  liveEtaSource?: 'sunferry' | 'hkkf' | null;
  liveEtaKey?: string | null;
  color?: string;
  city?: CityId;
  cityMode?: SearchModeTab;
  externalLineId?: string;
  externalTripId?: string;
  directionName?: 'outbound' | 'inbound';
  goBack?: '0' | '1';
  intervalMin?: number | null;
  stopsLoaded?: boolean;
}

export interface PhysicalStop {
  id: string;
  name_en: string;
  name_tc: string;
  lat: number;
  lng: number;
  modes: string[];
  stopRefs: { op: OperatorCode; stopId: string }[];
  routeIds: string[];
  distance?: number;
}

export interface EtaEntry {
  minutes: number | null;
  etaIso: string | null;
  timeText?: string;
  operator: OperatorCode;
  operatorLabel: string;
  dest_en: string;
  dest_tc: string;
  kind: EtaKind;
  remark_en?: string;
  remark_tc?: string;
  platform?: string;
  cars?: number;
  departed?: boolean;
  isDelay?: boolean;
  vessel?: string;
  ferryClass?: string;
  direction?: 'UP' | 'DOWN';
  lineName_en?: string;
  lineName_tc?: string;
}

export interface FavouriteItem {
  id: string;
  kind: 'route' | 'stop';
  routeId?: string;
  stopId?: string;
  pinned?: boolean;
  label_en: string;
  label_tc: string;
  sub_en?: string;
  sub_tc?: string;
  operator?: OperatorCode;
  savedAt?: string;
}

export interface ReminderItem {
  id: string;
  routeId: string;
  stopId: string;
  routeLabel: string;
  routeLabelEn?: string;
  routeLabelTc?: string;
  stopName_en: string;
  stopName_tc: string;
  minutesBefore: number;
  etaIso?: string | null;
  notifyAt?: number;
  createdAt?: string;
}

export type EtaDisplayMode = 'countdown' | 'clock';

export interface AppSettings {
  autoCityGps: boolean;
  busMode: BusFilter;
  city: CityId;
  etaDisplayMode?: EtaDisplayMode;
  lang: Lang;
  planRecents: PlanRecent[];
  recentRoutes: string[];
  recentSearch: string[];
  searchMode: SearchModeTab;
  tab: AppTab;
  theme: ThemePref;
  transitView: TransitSubView;
  // Minibus filter piggybacks in transit state or URL/local cache cleanly without extra server keys
}

export interface PlanRecent {
  origLabel: string;
  destLabel: string;
  origLat: number;
  origLng: number;
  destLat: number;
  destLng: number;
}

export interface AppState {
  favourites: FavouriteItem[];
  reminders: ReminderItem[];
  customRedRoutes: TransitRoute[];
  settings: AppSettings;
}

export interface ShapeBundleEntry {
  p: [number, number][];
  prov: 'official' | 'road-routed fallback (no official shape)' | 'classified_exception' | 'approximate';
  branches?: [number, number][][];
}

export interface PlaceCandidate {
  id: string;
  name_en: string;
  name_tc: string;
  sub_en?: string;
  sub_tc?: string;
  lat: number;
  lng: number;
  source: 'gps' | 'stop' | 'osm' | 'map';
}

export interface PlanLeg {
  mode: 'walk' | 'bus' | 'minibus' | 'mtr' | 'lrt' | 'tram' | 'ferry';
  operator?: OperatorCode;
  route?: string;
  routeId?: string;
  color?: string;
  fromName_en: string;
  fromName_tc: string;
  toName_en: string;
  toName_tc: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  fromStopId?: string;
  toStopId?: string;
  stopsCount: number;
  minutes: number;
  walkMeters?: number;
  fare?: number | null;
  liveEtaMinutes?: number | null;
  liveEtaKind?: EtaKind;
}

export interface PlanItinerary {
  id: string;
  legs: PlanLeg[];
  totalMinutes: number;
  walkMeters: number;
  transfers: number;
  totalFare: number | null;
  firstEtaMinutes: number | null;
  firstEtaKind?: EtaKind;
}
