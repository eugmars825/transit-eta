import type { PlanLeg } from '../types/transit';
import { getShapeForRoute, havMeters, type ReferenceStore } from './dataStore';

export interface PlanLegPath {
  points: [number, number][];
  color?: string;
  mode: PlanLeg['mode'];
}

type Pt = [number, number];

function nearestIndex(line: Pt[], lat: number, lng: number): { idx: number; dist: number } {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < line.length; i++) {
    const d = havMeters(line[i][0], line[i][1], lat, lng);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { idx: best, dist: bestD };
}

function stopCoord(store: ReferenceStore, op: string, id: string): Pt | null {
  const s =
    store.stopsByOp[op]?.[id] ||
    (op === 'MTR' ? store.mtrStations[id] : undefined) ||
    store.allStopsById.get(id);
  return s && s.lat != null && s.lng != null ? [s.lat, s.lng] : null;
}

/** Ordered stop coordinates on the route between the leg's boarding and alighting stops. */
function stopsBetween(store: ReferenceStore, leg: PlanLeg): Pt[] | null {
  if (!leg.routeId || !leg.fromStopId || !leg.toStopId) return null;
  const r = store.routesById.get(leg.routeId);
  if (!r) return null;
  const i1 = r.stops.indexOf(leg.fromStopId);
  const i2 = r.stops.indexOf(leg.toStopId, Math.max(0, i1));
  let ids: string[] | null = null;
  if (i1 >= 0 && i2 > i1) ids = r.stops.slice(i1, i2 + 1);
  else {
    // Bidirectional lines (MTR) list stations one way only — walk backwards.
    const j1 = r.stops.lastIndexOf(leg.fromStopId);
    const j2 = r.stops.lastIndexOf(leg.toStopId, j1);
    if (j1 >= 0 && j2 >= 0 && j2 < j1) ids = r.stops.slice(j2, j1 + 1).reverse();
  }
  if (!ids) return null;
  const pts = ids.map((id) => stopCoord(store, r.operator, id)).filter((p): p is Pt => Boolean(p));
  return pts.length >= 2 ? pts : null;
}

/**
 * Real geometry for one plan leg: slice the route's official/road-routed shape between the
 * boarding and alighting stops; fall back to the stop sequence, then a straight segment.
 */
export async function buildLegPath(store: ReferenceStore, leg: PlanLeg): Promise<PlanLegPath> {
  const straight: Pt[] = [
    [leg.fromLat, leg.fromLng],
    [leg.toLat, leg.toLng],
  ];
  if (leg.mode === 'walk' || !leg.routeId) return { points: straight, mode: leg.mode, color: leg.color };

  const viaStops = stopsBetween(store, leg);
  const shape = await getShapeForRoute(store, leg.routeId).catch(() => null);
  if (shape && shape.p && shape.p.length >= 2) {
    const candidates: Pt[][] = [shape.p, ...(shape.branches || [])].filter((l) => l && l.length >= 2);
    let best: { pts: Pt[]; score: number } | null = null;
    for (const line of candidates) {
      const a = nearestIndex(line, leg.fromLat, leg.fromLng);
      const b = nearestIndex(line, leg.toLat, leg.toLng);
      // Both ends must sit on this line (<=250 m) or it is the wrong branch.
      if (a.dist > 250 || b.dist > 250 || a.idx === b.idx) continue;
      const pts = a.idx < b.idx ? line.slice(a.idx, b.idx + 1) : line.slice(b.idx, a.idx + 1).reverse();
      const score = a.dist + b.dist;
      if (!best || score < best.score) best = { pts, score };
    }
    if (best && best.pts.length >= 2) {
      // Guard against a loop route sliced the wrong way: the slice must not be wildly
      // longer than the stop-to-stop path.
      if (viaStops) {
        const len = (l: Pt[]) => l.reduce((acc, p, i) => (i ? acc + havMeters(l[i - 1][0], l[i - 1][1], p[0], p[1]) : 0), 0);
        if (len(best.pts) > len(viaStops) * 2.2 + 500) {
          return { points: viaStops, mode: leg.mode, color: leg.color };
        }
      }
      return {
        points: [[leg.fromLat, leg.fromLng], ...best.pts, [leg.toLat, leg.toLng]],
        mode: leg.mode,
        color: leg.color,
      };
    }
  }
  return { points: viaStops || straight, mode: leg.mode, color: leg.color };
}

export async function buildPlanPaths(store: ReferenceStore, legs: PlanLeg[]): Promise<PlanLegPath[]> {
  return Promise.all(legs.map((l) => buildLegPath(store, l)));
}
