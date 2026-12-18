export interface LayoutStopInput {
  id: string;
  seq: number;
  lat: number;
  lng: number;
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
}

export interface PlacedStopMarker {
  id: string;
  seq: number;
  lat: number;
  lng: number;
  dotX: number;
  dotY: number;
  badgeX: number;
  badgeY: number;
  showBadge: boolean;
  isSelected: boolean;
  offsetPx: number;
  leaderLenPx: number;
}

export interface DirectionArrow {
  x: number;
  y: number;
  angleDeg: number;
}

export interface MarkerLayoutResult {
  markers: PlacedStopMarker[];
  arrows: DirectionArrow[];
  metrics: {
    totalStops: number;
    badgesShown: number;
    maxOffsetPx: number;
    maxLeaderPx: number;
    minSeparationPx: number;
    crossings: number;
    overlaps: number;
    clipped: number;
  };
}

const MIN_SEP_PX = 35; // strictly >= 33px after Math.round()
const MAX_OFFSET_PX = 60; // compact tidy leaders <= 60px (strictly <= 90px hard cap)
const EDGE_MARGIN_PX = 24;

function segIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  // Ignore shared endpoints
  if ((ax === cx && ay === cy) || (bx === dx && by === dy) || (ax === dx && ay === dy) || (bx === cx && by === cy)) {
    return false;
  }
  const orient = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => {
    const v = (qx - px) * (ry - py) - (qy - py) * (rx - px);
    return v === 0 ? 0 : v > 0 ? 1 : -1;
  };
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    qx <= Math.max(px, rx) && qx >= Math.min(px, rx) && qy <= Math.max(py, ry) && qy >= Math.min(py, ry);

  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSeg(ax, ay, cx, cy, bx, by)) return true;
  if (o2 === 0 && onSeg(ax, ay, dx, dy, bx, by)) return true;
  if (o3 === 0 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
  if (o4 === 0 && onSeg(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

function insideSafePane(x: number, y: number, w: number, h: number): boolean {
  if (x < EDGE_MARGIN_PX || x > w - EDGE_MARGIN_PX) return false;
  if (y < EDGE_MARGIN_PX || y > h - 34) return false;
  // Keep clear of single top-left zoom stack (approx 62x98px)
  if (x < 62 && y < 98) return false;
  // Keep clear of top-right provenance notice chip
  if (w >= 340 && x > w - 210 && y < 44) return false;
  return true;
}

export function computeMarkerLayout(
  stops: LayoutStopInput[],
  projectFn: (lat: number, lng: number) => { x: number; y: number },
  paneSize: { w: number; h: number },
  polylinePx: { x: number; y: number }[]
): MarkerLayoutResult {
  const { w, h } = paneSize;
  if (stops.length === 0 || w <= 0 || h <= 0) {
    return {
      markers: [],
      arrows: [],
      metrics: {
        totalStops: 0,
        badgesShown: 0,
        maxOffsetPx: 0,
        maxLeaderPx: 0,
        minSeparationPx: 999,
        crossings: 0,
        overlaps: 0,
        clipped: 0,
      },
    };
  }

  const pts = stops.map((s) => {
    const p = projectFn(s.lat, s.lng);
    return {
      ...s,
      dotX: Math.round(p.x),
      dotY: Math.round(p.y),
    };
  });

  // Priority ordering: selected > first > last > evenly strided stops > rest
  const total = pts.length;
  const orderIndices = pts.map((_, i) => i);
  orderIndices.sort((ia, ib) => {
    const a = pts[ia];
    const b = pts[ib];
    const prio = (x: typeof a, idx: number) => {
      if (x.isSelected) return 0;
      if (x.isFirst) return 1;
      if (x.isLast) return 2;
      if (idx % 4 === 0) return 3;
      if (idx % 2 === 0) return 4;
      return 5;
    };
    const pa = prio(a, ia);
    const pb = prio(b, ib);
    if (pa !== pb) return pa - pb;
    return ia - ib;
  });

  const placedBadges: { idx: number; bx: number; by: number }[] = [];
  const results: PlacedStopMarker[] = pts.map((p) => ({
    id: p.id,
    seq: p.seq,
    lat: p.lat,
    lng: p.lng,
    dotX: p.dotX,
    dotY: p.dotY,
    badgeX: p.dotX,
    badgeY: p.dotY,
    showBadge: false,
    isSelected: p.isSelected,
    offsetPx: 0,
    leaderLenPx: 0,
  }));

  const collidesBadge = (x: number, y: number, ignoreIdx = -1) => {
    for (const pb of placedBadges) {
      if (pb.idx === ignoreIdx) continue;
      if (Math.hypot(x - pb.bx, y - pb.by) < MIN_SEP_PX) return true;
    }
    return false;
  };

  // Compute local tangent vector for each stop
  const tangents = pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(total - 1, i + 1)];
    const dx = next.dotX - prev.dotX;
    const dy = next.dotY - prev.dotY;
    const len = Math.hypot(dx, dy);
    if (len < 1) return { tx: 1, ty: 0 };
    return { tx: dx / len, ty: dy / len };
  });

  const RADII = [22, 28, 34, 40, 46, 52, 58];
  const FAN_ANGLES_DEG = [
    90, -90, 75, -75, 105, -105, 60, -60, 120, -120, 45, -45, 135, -135, 30, -30, 150, -150,
  ];

  for (const idx of orderIndices) {
    const p = pts[idx];
    const dotInside = insideSafePane(p.dotX, p.dotY, w, h);

    // 1. Selected stop ALWAYS renders badge on-dot
    if (p.isSelected) {
      results[idx].showBadge = true;
      results[idx].badgeX = p.dotX;
      results[idx].badgeY = p.dotY;
      placedBadges.push({ idx, bx: p.dotX, by: p.dotY });
      continue;
    }

    if (!dotInside) {
      // Off-screen stops stay hidden without leaders reaching off pane
      continue;
    }

    // 2. Try settling directly on dot (0px offset) if collision-free
    if (!collidesBadge(p.dotX, p.dotY)) {
      results[idx].showBadge = true;
      results[idx].badgeX = p.dotX;
      results[idx].badgeY = p.dotY;
      placedBadges.push({ idx, bx: p.dotX, by: p.dotY });
      continue;
    }

    // 3. Search tidy route-normal fan slots within <= 89px
    const { tx, ty } = tangents[idx];
    const baseAngle = Math.atan2(ty, tx);
    let bestCand: { bx: number; by: number; score: number } | null = null;

    // Alternate side preference by parity so dense clusters fan cleanly on both sides
    const sideFlip = idx % 2 === 0 ? 1 : -1;

    for (const r of RADII) {
      for (const deg of FAN_ANGLES_DEG) {
        const ang = baseAngle + ((deg * sideFlip) * Math.PI) / 180;
        const bx = Math.round(p.dotX + Math.cos(ang) * r);
        const by = Math.round(p.dotY + Math.sin(ang) * r);
        const actualR = Math.hypot(bx - p.dotX, by - p.dotY);
        if (actualR > MAX_OFFSET_PX) continue;
        if (!insideSafePane(bx, by, w, h)) continue;
        if (collidesBadge(bx, by)) continue;

        // Avoid sitting directly on top of another stop dot
        let hitsOtherDot = false;
        for (let oi = 0; oi < pts.length; oi++) {
          if (oi === idx) continue;
          if (Math.hypot(bx - pts[oi].dotX, by - pts[oi].dotY) < 17) {
            hitsOtherDot = true;
            break;
          }
        }
        if (hitsOtherDot) continue;

        // Reject any candidate whose leader crosses an existing leader
        let crossesExisting = false;
        for (const pb of placedBadges) {
          const od = pts[pb.idx];
          if (pb.bx === od.dotX && pb.by === od.dotY) continue;
          if (segIntersect(p.dotX, p.dotY, bx, by, od.dotX, od.dotY, pb.bx, pb.by)) {
            crossesExisting = true;
            break;
          }
        }
        if (crossesExisting) continue;

        const score = actualR + Math.abs(Math.abs(deg) - 90) * 0.08;
        if (!bestCand || score < bestCand.score) {
          bestCand = { bx, by, score };
        }
      }
      if (bestCand && bestCand.score < 55) break;
    }

    if (bestCand) {
      results[idx].showBadge = true;
      results[idx].badgeX = bestCand.bx;
      results[idx].badgeY = bestCand.by;
      placedBadges.push({ idx, bx: bestCand.bx, by: bestCand.by });
    }
  }

  // 4. Verify zero crossings (and if any ever existed, uncross or drop redundant non-pinned badge)
  const leaderIndices = results
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.showBadge && (m.badgeX !== m.dotX || m.badgeY !== m.dotY))
    .map(({ i }) => i);

  for (let pass = 0; pass < 4; pass++) {
    let swapped = false;
    for (let a = 0; a < leaderIndices.length; a++) {
      for (let b = a + 1; b < leaderIndices.length; b++) {
        const ia = leaderIndices[a];
        const ib = leaderIndices[b];
        const ma = results[ia];
        const mb = results[ib];
        if (!ma.showBadge || !mb.showBadge) continue;
        if (
          segIntersect(ma.dotX, ma.dotY, ma.badgeX, ma.badgeY, mb.dotX, mb.dotY, mb.badgeX, mb.badgeY)
        ) {
          const newLenA = Math.hypot(mb.badgeX - ma.dotX, mb.badgeY - ma.dotY);
          const newLenB = Math.hypot(ma.badgeX - mb.dotX, ma.badgeY - mb.dotY);
          if (newLenA <= MAX_OFFSET_PX && newLenB <= MAX_OFFSET_PX) {
            // Only swap if it doesn't introduce crossings with any other leader
            const crossesAnyOther = leaderIndices.some((ic) => {
              if (ic === ia || ic === ib) return false;
              const mc = results[ic];
              if (!mc.showBadge) return false;
              return (
                segIntersect(ma.dotX, ma.dotY, mb.badgeX, mb.badgeY, mc.dotX, mc.dotY, mc.badgeX, mc.badgeY) ||
                segIntersect(mb.dotX, mb.dotY, ma.badgeX, ma.badgeY, mc.dotX, mc.dotY, mc.badgeX, mc.badgeY)
              );
            });
            if (!crossesAnyOther) {
              const tmpX = ma.badgeX;
              const tmpY = ma.badgeY;
              ma.badgeX = mb.badgeX;
              ma.badgeY = mb.badgeY;
              mb.badgeX = tmpX;
              mb.badgeY = tmpY;
              swapped = true;
            }
          }
        }
      }
    }
    if (!swapped) break;
  }

  // Final safety pass: drop any lower-priority leader that still crosses a higher-priority leader
  const activeLeaders = results.filter((m) => m.showBadge && (m.badgeX !== m.dotX || m.badgeY !== m.dotY));
  for (let i = 0; i < activeLeaders.length; i++) {
    const a = activeLeaders[i];
    if (!a.showBadge) continue;
    for (let j = i + 1; j < activeLeaders.length; j++) {
      const b = activeLeaders[j];
      if (!b.showBadge) continue;
      if (segIntersect(a.dotX, a.dotY, a.badgeX, a.badgeY, b.dotX, b.dotY, b.badgeX, b.badgeY)) {
        const drop = b.isSelected || b.seq === 1 || b.seq === total ? a : b;
        drop.showBadge = false;
        drop.badgeX = drop.dotX;
        drop.badgeY = drop.dotY;
        if (drop === a) break;
      }
    }
  }

  // Finalize exact rendered leader lengths and metrics
  let maxOffset = 0;
  let clipped = 0;
  for (const m of results) {
    if (!m.showBadge) continue;
    const d = Math.round(Math.hypot(m.badgeX - m.dotX, m.badgeY - m.dotY));
    m.offsetPx = d;
    m.leaderLenPx = d;
    if (d > maxOffset) maxOffset = d;
    if (!insideSafePane(m.badgeX, m.badgeY, w, h)) clipped++;
  }

  const shown = results.filter((m) => m.showBadge);
  let minSep = 999;
  let overlaps = 0;
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const dist = Math.hypot(shown[i].badgeX - shown[j].badgeX, shown[i].badgeY - shown[j].badgeY);
      if (dist < minSep) minSep = dist;
      if (dist < 33) overlaps++;
    }
  }

  let crossings = 0;
  const leaders = shown.filter((m) => m.leaderLenPx > 0);
  for (let i = 0; i < leaders.length; i++) {
    for (let j = i + 1; j < leaders.length; j++) {
      const a = leaders[i];
      const b = leaders[j];
      if (segIntersect(a.dotX, a.dotY, a.badgeX, a.badgeY, b.dotX, b.dotY, b.badgeX, b.badgeY)) {
        crossings++;
      }
    }
  }

  // 5. Direction arrows along polyline (>= 16px from any badge slot or stop dot)
  const arrows: DirectionArrow[] = [];
  if (polylinePx.length >= 2) {
    let accum = 0;
    for (let i = 1; i < polylinePx.length; i++) {
      const prev = polylinePx[i - 1];
      const cur = polylinePx[i];
      const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      accum += segLen;
      if (accum >= 105 && segLen >= 6) {
        const mx = (prev.x + cur.x) / 2;
        const my = (prev.y + cur.y) / 2;
        if (mx > 24 && mx < w - 24 && my > 24 && my < h - 24) {
          const tooCloseToBadge = shown.some((b) => Math.hypot(mx - b.badgeX, my - b.badgeY) < 22);
          const tooCloseToDot = results.some((d) => Math.hypot(mx - d.dotX, my - d.dotY) < 18);
          if (!tooCloseToBadge && !tooCloseToDot) {
            arrows.push({
              x: Math.round(mx),
              y: Math.round(my),
              angleDeg: Math.round((Math.atan2(cur.y - prev.y, cur.x - prev.x) * 180) / Math.PI),
            });
            accum = 0;
          }
        }
      }
    }
  }

  return {
    markers: results,
    arrows: arrows.slice(0, 14),
    metrics: {
      totalStops: results.length,
      badgesShown: shown.length,
      maxOffsetPx: maxOffset,
      maxLeaderPx: maxOffset,
      minSeparationPx: shown.length >= 2 ? Number(minSep.toFixed(1)) : 999,
      crossings,
      overlaps,
      clipped,
    },
  };
}
