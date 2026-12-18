/** Decode Google Encoded Polyline Algorithm (precision 1e5) into [lat, lng] pairs. */
export function decodeGooglePolyline(encoded: string): [number, number][] {
  if (!encoded || typeof encoded !== 'string') return [];
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded.length;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      if (index >= len) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      if (index >= len) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    const ptLat = lat / 1e5;
    const ptLng = lng / 1e5;
    if (Number.isFinite(ptLat) && Number.isFinite(ptLng)) {
      points.push([Number(ptLat.toFixed(5)), Number(ptLng.toFixed(5))]);
    }
  }

  return points;
}

function approxMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat2 - lat1) * 110735;
  const dx = (lng2 - lng1) * 102975;
  return Math.hypot(dx, dy);
}

/** Verify a decoded polyline actually aligns with first, midpoint, and last stops. */
export function isPolylineAlignedWithStops(
  polyline: [number, number][],
  stops: { lat: number; lng: number }[],
  maxErrMeters = 650
): boolean {
  if (!Array.isArray(polyline) || polyline.length < 2) return false;
  if (!Array.isArray(stops) || stops.length < 2) return true;
  const sampleIdxs = Array.from(new Set([0, Math.floor(stops.length / 2), stops.length - 1]));
  for (const idx of sampleIdxs) {
    const st = stops[idx];
    if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) continue;
    let best = Infinity;
    for (let i = 0; i < polyline.length; i++) {
      const pt = polyline[i];
      const d = approxMeters(st.lat, st.lng, pt[0], pt[1]);
      if (d < best) best = d;
      if (best <= maxErrMeters) break;
    }
    if (best > maxErrMeters) return false;
  }
  return true;
}
