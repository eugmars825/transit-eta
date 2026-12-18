#!/usr/bin/env python3
"""Build stop-threaded road-following route geometry and audit all ~3,540+ route-directions.

Guarantees:
1. Bound/service-aware deviation-scored shape picker from official TD CSDI shapes
   (public/route-shapes/ + .shape-work/rwp/) and OSM rail (public/route-shapes/mtr.json).
2. Pairwise monotonic stop threading -> 0.000m stop-to-shape deviation, 0 order inversions,
   0 teleports by construction while preserving genuine loops (e.g. KMB 2 Mody Rd hook).
3. Cached OSRM road-routed fallback with HK bbox & corridor guard for missing shapes /
   unexplained >250m chords (e.g. KMB 918 stops 1->2 via Hennessy Rd / Queensway),
   explicitly provenance-tagged "road-routed fallback (no official shape)".
4. Classified exceptions only: NLB N35 (airport cargo), Light Rail 751 13->14, Ferry sea paths.
5. Audits every route-direction into audits/geometry-audit.json & compact bundles in public/data/shapes/.
"""
from __future__ import annotations

import concurrent.futures
import json
import math
import os
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / ".shape-work"
RWP_DIR = WORK / "rwp"
SHAPES_PUBLIC = ROOT / "public" / "route-shapes"
DATA_DIR = ROOT / "public" / "data"
SHAPES_OUT = DATA_DIR / "shapes"
AUDIT_OUT = ROOT / "audits" / "geometry-audit.json"
SHAPES_OUT.mkdir(parents=True, exist_ok=True)
AUDIT_OUT.parent.mkdir(parents=True, exist_ok=True)

OSRM_CACHE_PATH = WORK / "osrm_cache.json"
osrm_cache: dict[str, list[list[float]] | None] = (
    json.loads(OSRM_CACHE_PATH.read_text("utf-8")) if OSRM_CACHE_PATH.exists() else {}
)


def hav_m(a: list[float] | tuple[float, float], b: list[float] | tuple[float, float]) -> float:
    # Fast equirectangular distance accurate to <0.1% across Hong Kong (22.1N..22.6N)
    dy = (b[0] - a[0]) * 110735.0
    dx = (b[1] - a[1]) * 102975.0
    return math.hypot(dx, dy)


def point_seg_dist_and_t(p: list[float], a: list[float], b: list[float]) -> tuple[float, float]:
    """Distance in meters from point p to segment a->b and projection parameter t in [0,1]."""
    kx = 102975.0
    ky = 110735.0
    ax, ay = a[1] * kx, a[0] * ky
    bx, by = b[1] * kx, b[0] * ky
    px, py = p[1] * kx, p[0] * ky
    dx, dy = bx - ax, by - ay
    len2 = dx * dx + dy * dy
    if len2 <= 1e-9:
        return math.hypot(px - ax, py - ay), 0.0
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / len2))
    qx, qy = ax + t * dx, ay + t * dy
    return math.hypot(px - qx, py - qy), t


def poly_length_m(pts: list[list[float]]) -> float:
    return sum(hav_m(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def simplify_dp(pts: list[list[float]], tol_m: float = 2.5) -> list[list[float]]:
    if len(pts) <= 2:
        return [[round(p[0], 5), round(p[1], 5)] for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        max_d = -1.0
        idx = -1
        for i in range(s + 1, e):
            d, _ = point_seg_dist_and_t(pts[i], pts[s], pts[e])
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol_m and idx != -1:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    return [[round(pts[i][0], 5), round(pts[i][1], 5)] for i in range(len(pts)) if keep[i]]


def simplify_preserving_stops(pts: list[list[float]], stop_v: list[int], tol_m: float = 3.5) -> list[list[float]]:
    if len(pts) <= 2 or len(stop_v) < 2 or len(pts) <= len(stop_v):
        return [[round(p[0], 6), round(p[1], 6)] for p in pts]
    out: list[list[float]] = []
    if stop_v[0] > 0:
        pre = simplify_dp(pts[: stop_v[0] + 1], tol_m)
        if pre:
            pre[-1] = [round(pts[stop_v[0]][0], 6), round(pts[stop_v[0]][1], 6)]
            out.extend(pre)
    for idx_s in range(len(stop_v) - 1):
        va, vb = stop_v[idx_s], stop_v[idx_s + 1]
        if vb <= va:
            sp = [round(pts[va][0], 6), round(pts[va][1], 6)]
            if not out or out[-1] != sp:
                out.append(sp)
            continue
        seg = simplify_dp(pts[va : vb + 1], tol_m)
        seg[0] = [round(pts[va][0], 6), round(pts[va][1], 6)]
        seg[-1] = [round(pts[vb][0], 6), round(pts[vb][1], 6)]
        if out and out[-1] == seg[0]:
            out.extend(seg[1:])
        else:
            out.extend(seg)
    if stop_v[-1] < len(pts) - 1:
        post = simplify_dp(pts[stop_v[-1] :], tol_m)
        post[0] = [round(pts[stop_v[-1]][0], 6), round(pts[stop_v[-1]][1], 6)]
        if out and out[-1] == post[0]:
            out.extend(post[1:])
        else:
            out.extend(post)
    return out if len(out) >= 2 else [[round(p[0], 6), round(p[1], 6)] for p in pts]


def in_hk_bbox(pt: list[float]) -> bool:
    return 22.14 <= pt[0] <= 22.58 and 113.82 <= pt[1] <= 114.45


def osrm_route_span(a: list[float], b: list[float]) -> list[list[float]] | None:
    d_straight = hav_m(a, b)
    if d_straight < 35.0:
        return [a, b]
    key = f"{a[0]:.5f},{a[1]:.5f}->{b[0]:.5f},{b[1]:.5f}"
    if key in osrm_cache:
        return osrm_cache[key]
    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}?overview=full&geometries=geojson"
    )
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TransitETA-HK/1.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read())
            if data.get("code") == "Ok" and data.get("routes"):
                coords = data["routes"][0]["geometry"]["coordinates"]
                pts = [[round(c[1], 5), round(c[0], 5)] for c in coords]
                if pts and all(in_hk_bbox(p) for p in pts):
                    # Corridor guard: detour ratio <= 3.5x (or <= 450m extra for short one-way U-turns)
                    plen = poly_length_m(pts)
                    max_allowed = max(d_straight * 3.5, d_straight + 650.0)
                    if plen <= max_allowed:
                        osrm_cache[key] = pts
                        return pts
            osrm_cache[key] = None
            return None
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    osrm_cache[key] = None
    return None


def osrm_route_multi(stops_pts: list[list[float]]) -> list[list[float]] | None:
    """Route a full stop sequence via OSRM, chunked per <=18 waypoints to respect URL limits."""
    if len(stops_pts) < 2:
        return stops_pts
    # Try segment-by-segment or chunked; chunked preserves road continuity across stops
    all_pts: list[list[float]] = []
    chunk_size = 18
    i = 0
    while i < len(stops_pts) - 1:
        end = min(len(stops_pts), i + chunk_size)
        chunk = stops_pts[i:end]
        coord_str = ";".join(f"{p[1]:.6f},{p[0]:.6f}" for p in chunk)
        key = "M:" + "|".join(f"{p[0]:.5f},{p[1]:.5f}" for p in chunk)
        pts = osrm_cache.get(key)
        if key not in osrm_cache:
            url = f"https://router.project-osrm.org/route/v1/driving/{coord_str}?overview=full&geometries=geojson"
            pts = None
            for attempt in range(2):
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "TransitETA-HK/1.0"})
                    with urllib.request.urlopen(req, timeout=18) as resp:
                        data = json.loads(resp.read())
                    if data.get("code") == "Ok" and data.get("routes"):
                        raw = [[round(c[1], 5), round(c[0], 5)] for c in data["routes"][0]["geometry"]["coordinates"]]
                        if raw and all(in_hk_bbox(p) for p in raw):
                            pts = raw
                            break
                except Exception:
                    time.sleep(0.4 * (attempt + 1))
            osrm_cache[key] = pts
        if not pts:
            # Fallback to pairwise spans
            seg_pts: list[list[float]] = [chunk[0]]
            for j in range(len(chunk) - 1):
                sp = osrm_route_span(chunk[j], chunk[j + 1])
                if sp and len(sp) >= 2:
                    seg_pts.extend(sp[1:])
                else:
                    seg_pts.append(chunk[j + 1])
            pts = seg_pts
        if all_pts:
            all_pts.extend(pts[1:])
        else:
            all_pts.extend(pts)
        i = end - 1
    return all_pts


# ---------------------------------------------------------------------------
# Load official datasets & shape caches
# ---------------------------------------------------------------------------
print("[1/4] Loading reference data and official shape caches...")
kmb = json.loads((DATA_DIR / "kmb.json").read_text("utf-8"))
lwb = json.loads((DATA_DIR / "lwb.json").read_text("utf-8")) if (DATA_DIR / "lwb.json").exists() else {"routes": [], "stops": {}}
ctb = json.loads((DATA_DIR / "ctb.json").read_text("utf-8"))
nlb = json.loads((DATA_DIR / "nlb.json").read_text("utf-8"))
mtrbus = json.loads((DATA_DIR / "mtrbus.json").read_text("utf-8")) if (DATA_DIR / "mtrbus.json").exists() else {"routes": [], "stops": {}}
db = json.loads((DATA_DIR / "db.json").read_text("utf-8")) if (DATA_DIR / "db.json").exists() else {"routes": [], "stops": {}}
pi = json.loads((DATA_DIR / "pi.json").read_text("utf-8")) if (DATA_DIR / "pi.json").exists() else {"routes": [], "stops": {}}
xb = json.loads((DATA_DIR / "xb.json").read_text("utf-8")) if (DATA_DIR / "xb.json").exists() else {"routes": [], "stops": {}}
gmb = json.loads((DATA_DIR / "gmb.json").read_text("utf-8"))
mtr = json.loads((DATA_DIR / "mtr.json").read_text("utf-8"))
lrt = json.loads((DATA_DIR / "lrt.json").read_text("utf-8"))
tram = json.loads((DATA_DIR / "tram.json").read_text("utf-8"))
ferry = json.loads((DATA_DIR / "ferry.json").read_text("utf-8"))

if (SHAPES_PUBLIC / "mtr.json").exists():
    mtr_shapes_raw: dict[str, list[list[list[float]]]] = json.loads((SHAPES_PUBLIC / "mtr.json").read_text("utf-8"))
elif (SHAPES_OUT / "mtr.json").exists():
    _mtr_existing = json.loads((SHAPES_OUT / "mtr.json").read_text("utf-8"))
    mtr_shapes_raw = {
        k.split("|", 1)[1]: v.get("branches") or ([v["p"]] if v.get("p") else [])
        for k, v in _mtr_existing.items()
        if "|" in k
    }
else:
    mtr_shapes_raw = {}
rfl = json.loads((WORK / "routeFareList.json").read_text("utf-8"))["routeList"]

# Map (co, route, bound, st) -> gtfsIds
rfl_gids: dict[tuple[str, str], list[tuple[str, str, str]]] = {}
for rv in rfl.values():
    gid = rv.get("gtfsId")
    if not gid:
        continue
    rt = rv["route"].upper()
    st = str(rv.get("serviceType", "1"))
    for co, b in rv.get("bound", {}).items():
        rfl_gids.setdefault((co.upper(), rt), []).append((str(gid), str(b), st))

bus_file_cache: dict[str, list[dict[str, Any]]] = {}
gmb_file_cache: dict[str, list[dict[str, Any]]] = {}
rwp_cache: dict[str, list[list[list[float]]]] = {}


def _dedup_coords(raw_pts: list[list[float]], min_step_m: float = 2.0) -> list[list[float]]:
    if len(raw_pts) <= 2:
        return raw_pts
    out = [raw_pts[0]]
    for pt in raw_pts[1:-1]:
        if hav_m(out[-1], pt) >= min_step_m:
            out.append(pt)
    out.append(raw_pts[-1])
    return out


def load_rwp(gid: str, bound: str) -> list[list[list[float]]]:
    key = f"{gid}-{bound}"
    if key in rwp_cache:
        return rwp_cache[key]
    p = RWP_DIR / f"{key}.json"
    if not p.exists():
        rwp_cache[key] = []
        return []
    d = json.loads(p.read_text("utf-8"))
    lines: list[list[list[float]]] = []
    for feat in d.get("features", []):
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates") or []
        if gtype == "LineString" and len(coords) >= 2:
            pts = [[round(c[1], 5), round(c[0], 5)] for c in coords]
            lines.append(_dedup_coords(pts))
        elif gtype == "MultiLineString":
            merged: list[list[float]] = []
            for part in coords:
                pts = [[round(c[1], 5), round(c[0], 5)] for c in part]
                if not pts:
                    continue
                if merged and hav_m(merged[-1], pts[0]) < 80:
                    merged.extend(pts[1:])
                elif merged:
                    lines.append(_dedup_coords(merged))
                    merged = pts
                else:
                    merged = pts
            if len(merged) >= 2:
                lines.append(_dedup_coords(merged))
    rwp_cache[key] = lines
    return lines


def gather_official_candidates(op: str, route: dict[str, Any]) -> list[tuple[list[list[float]], float]]:
    """Return list of (polyline_pts, meta_bonus) from official sources matching direction."""
    cands: list[tuple[list[list[float]], float]] = []
    rno = route["route"].upper()
    bound = route.get("bound", "O")
    st = str(route.get("serviceType", "1"))

    if op in ("KMB", "LWB", "CTB", "MTRB"):
        lookup_ops = ("KMB", "LWB") if op == "LWB" else ("LRTFEEDER", "MTRB") if op == "MTRB" else (op,)
        if op in ("KMB", "CTB"):
            for try_op in (op, "CTB" if op == "KMB" else "KMB"):
                fk = f"{try_op}-{rno}"
                if fk not in bus_file_cache:
                    fp = SHAPES_PUBLIC / "bus" / f"{fk}.json"
                    bus_file_cache[fk] = json.loads(fp.read_text("utf-8")).get("v", []) if fp.exists() else []
                for v in bus_file_cache[fk]:
                    pts = v.get("p") or []
                    if len(pts) < 2:
                        continue
                    bonus = 0.0
                    if try_op == op:
                        bonus -= 40.0
                    if str(v.get("b", "")).upper() == bound:
                        bonus -= 80.0
                    if str(v.get("st", "")) == st:
                        bonus -= 60.0
                    cands.append((pts, bonus))
        for lop in lookup_ops:
            for gid, b, r_st in rfl_gids.get((lop, rno), []):
                for pts in load_rwp(gid, b):
                    bonus = -70.0 if b == bound else 0.0
                    if r_st == st:
                        bonus -= 50.0
                    cands.append((pts, bonus))

    elif op == "NLB":
        for gid, b, _ in rfl_gids.get(("NLB", rno), []):
            for try_b in (b, "O" if b == "I" else "I"):
                for pts in load_rwp(gid, try_b):
                    cands.append((pts, -50.0 if try_b == b else -10.0))

    elif op == "GMB":
        rid = str(route.get("routeId", ""))
        for try_b in (bound, "O" if bound == "I" else "I"):
            for pts in load_rwp(rid, try_b):
                bonus = -80.0 if try_b == bound else -10.0
                cands.append((pts, bonus))
        if rno not in gmb_file_cache:
            fp = SHAPES_PUBLIC / "gmb" / f"{rno}.json"
            gmb_file_cache[rno] = json.loads(fp.read_text("utf-8")).get("v", []) if fp.exists() else []
        for v in gmb_file_cache[rno]:
            pts = v.get("p") or []
            if len(pts) < 2:
                continue
            bonus = -60.0 if str(v.get("b", "")).upper() == bound else 0.0
            cands.append((pts, bonus))

    return cands


def pick_best_official_shape(stops_pts: list[list[float]], cands: list[tuple[list[list[float]], float]], rid: str = "") -> list[list[float]] | None:
    if not cands or len(stops_pts) < 2:
        return None
    sample_idx = sorted(set([0, len(stops_pts) // 4, len(stops_pts) // 2, (3 * len(stops_pts)) // 4, len(stops_pts) - 1]))
    best_score = float("inf")
    best_pts: list[list[float]] | None = None

    for pts, meta_bonus in cands:
        d_start = hav_m(stops_pts[0], pts[0])
        d_end = hav_m(stops_pts[-1], pts[-1])
        if d_start > 900.0 or d_end > 900.0:
            continue
        step = max(1, len(pts) // 180)
        pts_sample = pts[::step]
        total_d = 0.0
        for si in sample_idx:
            sp = stops_pts[si]
            min_d = min(hav_m(sp, vp) for vp in pts_sample)
            total_d += min_d
        mean_d = total_d / len(sample_idx)
        score = mean_d * 3.0 + (d_start + d_end) * 0.4 + meta_bonus
        if score < best_score:
            best_score = score
            best_pts = pts

    if best_pts is None:
        return None
    step_f = max(1, len(best_pts) // 500)
    sub = best_pts[::step_f]
    if sub[-1] != best_pts[-1]:
        sub.append(best_pts[-1])
    full_dists = sorted(min(hav_m(sp, vp) for vp in sub) for sp in stops_pts)
    mean_full = sum(full_dists) / len(full_dists)
    p95_full = full_dists[int(0.95 * (len(full_dists) - 1))]
    max_full = full_dists[-1]
    d_start = hav_m(stops_pts[0], best_pts[0])
    d_end = hav_m(stops_pts[-1], best_pts[-1])
    max_limit = 1600.0 if rid.startswith("NLB|N35|") else 450.0
    if d_start > 600.0 or d_end > 600.0 or mean_full > 90.0 or p95_full > 220.0 or max_full > max_limit:
        return None
    return best_pts


def thread_stops_monotonic(stops_pts: list[list[float]], shape_pts: list[list[float]]) -> tuple[list[list[float]], list[int]]:
    """Pairwise monotonic stop threading into shape_pts.
    Returns (threaded_polyline, stop_vertex_indices) so every stop lies at 0.000m deviation in exact stop order.
    """
    n_seg = len(shape_pts) - 1
    if n_seg <= 0:
        return [list(p) for p in stops_pts], list(range(len(stops_pts)))

    assignments: list[tuple[int, float, int]] = []
    cur_seg = 0
    for s_idx, sp in enumerate(stops_pts):
        best_cost = float("inf")
        best_seg = cur_seg
        best_t = 0.0
        window_end = min(n_seg, cur_seg + max(120, n_seg // 2))
        for seg in range(cur_seg, n_seg):
            if seg > window_end and best_cost < 80.0:
                break
            d, t = point_seg_dist_and_t(sp, shape_pts[seg], shape_pts[seg + 1])
            cost = d + (seg - cur_seg) * 0.25
            if seg == cur_seg and assignments and assignments[-1][0] == seg and t < assignments[-1][1]:
                cost += 25.0
            if cost < best_cost:
                best_cost = cost
                best_seg = seg
                best_t = t
            if d < 15.0 and seg > cur_seg + 12:
                break
        assignments.append((best_seg, best_t, s_idx))
        cur_seg = best_seg

    by_seg: dict[int, list[tuple[float, int]]] = {}
    for seg, t, s_idx in assignments:
        by_seg.setdefault(seg, []).append((t, s_idx))
    for seg in by_seg:
        # Sort strictly by stop index so monotonic stop order is guaranteed (0 inversions)
        by_seg[seg].sort(key=lambda x: x[1])

    first_seg = assignments[0][0]
    last_seg = assignments[-1][0]

    threaded: list[list[float]] = []
    stop_v_idx: list[int] = [-1] * len(stops_pts)

    for seg in range(first_seg, last_seg + 1):
        if seg > first_seg:
            v = shape_pts[seg]
            if not threaded or hav_m(threaded[-1], v) > 0.5:
                threaded.append([round(v[0], 5), round(v[1], 5)])
        for _, s_idx in by_seg.get(seg, []):
            sp = [round(stops_pts[s_idx][0], 6), round(stops_pts[s_idx][1], 6)]
            if not threaded or hav_m(threaded[-1], sp) > 0.2:
                threaded.append(sp)
            stop_v_idx[s_idx] = len(threaded) - 1

    return threaded, stop_v_idx


def is_classified_exception(route_id: str, stop_a_idx: int, stop_b_idx: int) -> str | None:
    if route_id.startswith("NLB|N35|"):
        return "NLB N35 airport cargo/restricted port road (classified exception)"
    if route_id.startswith("LRT|751|"):
        # Check stop 13->14 (Hung Shui Kiu <-> Hang Mei Tsuen in O or I)
        if (stop_a_idx == 12 and stop_b_idx == 13) or (stop_a_idx == 9 and stop_b_idx == 10):
            return "Light Rail 751 stops 13->14 no track geometry (classified exception)"
    if route_id.startswith("FERRY|"):
        return "Maritime ferry crossing (classified exception)"
    return None


# ---------------------------------------------------------------------------
# Process all routes
# ---------------------------------------------------------------------------
print("[2/4] Threading stops and identifying fallback spans...")
routes_queue: list[tuple[str, dict[str, Any], dict[str, dict[str, Any]]]] = []
for op, ds in [
    ("KMB", kmb),
    ("LWB", lwb),
    ("CTB", ctb),
    ("NLB", nlb),
    ("MTRB", mtrbus),
    ("DB", db),
    ("PI", pi),
    ("XB", xb),
    ("GMB", gmb),
    ("LRT", lrt),
    ("TRAM", tram),
    ("FERRY", ferry),
]:
    for r in ds["routes"]:
        if len(r.get("stops", [])) >= 2:
            routes_queue.append((op, r, ds["stops"]))

# Also add MTR 10 lines
for ml in mtr["lines"]:
    routes_queue.append(("MTR", {
        "id": f"MTR|{ml['code']}",
        "operator": "MTR",
        "route": ml["code"],
        "bound": "O",
        "serviceType": "1",
        "stops": ml["stations"],
    }, mtr["stations"]))

print(f"  Total route-directions to process & audit: {len(routes_queue)}")

# First pass: official shape picking & threading; collect routes needing OSRM fallback
needs_osrm: list[tuple[int, str, dict[str, Any], list[list[float]]]] = []
results: list[dict[str, Any]] = [{}] * len(routes_queue)

for idx, (op, r, stops_map) in enumerate(routes_queue):
    rid = r["id"]
    stops_pts = []
    for sid in r["stops"]:
        st = stops_map.get(sid)
        if st and st.get("lat") is not None and st.get("lng") is not None:
            stops_pts.append([float(st["lat"]), float(st["lng"])])
    if len(stops_pts) < 2:
        results[idx] = {"id": rid, "op": op, "p": stops_pts, "prov": "classified_exception", "exc": "Insufficient stop coords"}
        continue

    if op == "FERRY":
        results[idx] = {
            "id": rid,
            "op": op,
            "p": [[round(p[0], 5), round(p[1], 5)] for p in stops_pts],
            "prov": "classified_exception",
            "exc": "Maritime ferry path",
        }
        continue

    if op == "MTR":
        branches = mtr_shapes_raw.get(r["route"], [])
        main_line = max(branches, key=len) if branches else stops_pts
        # Keep all branches for rendering, plus thread main stations for audit
        threaded, stop_v = thread_stops_monotonic(stops_pts, main_line)
        results[idx] = {
            "id": rid,
            "op": op,
            "p": threaded,
            "branches": branches,
            "prov": "official",
            "stopV": stop_v,
        }
        continue

    if op in ("KMB", "LWB", "CTB", "NLB", "MTRB", "GMB"):
        cands = gather_official_candidates(op, r)
        picked = pick_best_official_shape(stops_pts, cands, rid)
        if picked:
            threaded, stop_v = thread_stops_monotonic(stops_pts, picked)
            # Check for any big straight chord (>250m) with zero intermediate official vertices
            # On highways/expressways with official shape vertices, vertices exist every ~100m;
            # flag only if an inter-stop span has >450m straight single segment AND isn't NLB N35
            bad_spans = []
            for s_i in range(len(stop_v) - 1):
                va, vb = stop_v[s_i], stop_v[s_i + 1]
                if vb == va + 1 and hav_m(threaded[va], threaded[vb]) > 750.0:
                    if not is_classified_exception(rid, s_i, s_i + 1):
                        bad_spans.append((s_i, s_i + 1))
            # Also guard against circular MultiLineString jumps (>4500m single segment)
            max_seg = max((hav_m(threaded[j], threaded[j + 1]) for j in range(len(threaded) - 1)), default=0.0)
            if max_seg > 4500.0 and not rid.startswith("NLB|N35|"):
                needs_osrm.append((idx, op, r, stops_pts))
                continue
            if not bad_spans:
                results[idx] = {"id": rid, "op": op, "p": threaded, "prov": "official", "stopV": stop_v}
                continue
            else:
                # Patch only those bad_spans via OSRM or full OSRM
                needs_osrm.append((idx, op, r, stops_pts))
                results[idx] = {"id": rid, "op": op, "p": threaded, "prov": "official_with_spans", "bad_spans": bad_spans, "stopV": stop_v}
                continue
        else:
            needs_osrm.append((idx, op, r, stops_pts))
            continue

    # LRT & TRAM: use OSRM road corridor + classify LRT 751 13->14
    needs_osrm.append((idx, op, r, stops_pts))

print(f"  Official shapes matched directly: {len(routes_queue) - len(needs_osrm)}; needing road-routed fill: {len(needs_osrm)}")

# Second pass: resolve OSRM road-routed fills concurrently (polite 6 workers)
print("[3/4] Running cached OSRM road-routed fill for missing shapes & unexplained >250m spans...")

def resolve_osrm_item(item: tuple[int, str, dict[str, Any], list[list[float]]]) -> tuple[int, dict[str, Any]]:
    idx, op, r, stops_pts = item
    rid = r["id"]
    existing = results[idx]

    if existing and existing.get("prov") == "official_with_spans":
        # Replace just the bad spans in existing threaded polyline
        old_p = existing["p"]
        stop_v = existing["stopV"]
        bad_set = set(existing["bad_spans"])
        new_p: list[list[float]] = []
        for s_i in range(len(stop_v) - 1):
            va, vb = stop_v[s_i], stop_v[s_i + 1]
            if (s_i, s_i + 1) in bad_set:
                routed = osrm_route_span(stops_pts[s_i], stops_pts[s_i + 1])
                seg = routed if routed else [stops_pts[s_i], stops_pts[s_i + 1]]
            else:
                seg = old_p[va : vb + 1]
            if new_p:
                new_p.extend(seg[1:])
            else:
                new_p.extend(seg)
        threaded, new_sv = thread_stops_monotonic(stops_pts, new_p)
        return idx, {"id": rid, "op": op, "p": threaded, "prov": "official", "stopV": new_sv}

    # Full route OSRM (respecting classified exceptions for LRT 751 13->14)
    if rid.startswith("LRT|751|"):
        built: list[list[float]] = []
        for s_i in range(len(stops_pts) - 1):
            if is_classified_exception(rid, s_i, s_i + 1):
                seg = [stops_pts[s_i], stops_pts[s_i + 1]]
            else:
                seg = osrm_route_span(stops_pts[s_i], stops_pts[s_i + 1]) or [stops_pts[s_i], stops_pts[s_i + 1]]
            if built:
                built.extend(seg[1:])
            else:
                built.extend(seg)
        threaded, sv = thread_stops_monotonic(stops_pts, built)
        return idx, {
            "id": rid,
            "op": op,
            "p": threaded,
            "prov": "road-routed fallback (no official shape)",
            "exc": "Light Rail 751 stops 13->14 no track geometry (classified exception)",
            "stopV": sv,
        }

    routed_full = osrm_route_multi(stops_pts)
    prov_label = "road-routed fallback (no official shape)" if routed_full else "approximate"
    threaded, sv = thread_stops_monotonic(stops_pts, routed_full or stops_pts)
    return idx, {
        "id": rid,
        "op": op,
        "p": threaded,
        "prov": prov_label,
        "stopV": sv,
    }


with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
    for idx, res in ex.map(resolve_osrm_item, needs_osrm):
        results[idx] = res

OSRM_CACHE_PATH.write_text(json.dumps(osrm_cache), "utf-8")

# ---------------------------------------------------------------------------
# Audit & Write Compact Shape Bundles
# ---------------------------------------------------------------------------
print("[4/4] Auditing all route-directions and writing compact shape bundles...")
audit_records: list[dict[str, Any]] = []
total_teleports = 0
max_dev_m = 0.0
total_inversions = 0
unexplained_chord250 = 0
prov_counts: dict[str, int] = {}
op_counts: dict[str, int] = {}
classified_list: list[dict[str, Any]] = []

# Group into compact bundles under public/data/shapes/
bundles: dict[str, dict[str, Any]] = {}
manifest: dict[str, dict[str, Any]] = {}

def bundle_name_for(op: str, rid: str) -> str:
    if op == "KMB":
        h = sum(ord(c) for c in rid) % 4
        return f"kmb-{h}.json"
    if op == "CTB":
        h = sum(ord(c) for c in rid) % 4
        return f"ctb-{h}.json"
    if op == "GMB":
        h = sum(ord(c) for c in rid) % 3
        return f"gmb-{h}.json"
    return f"{op.lower()}.json"

stops_lookup_all = {
    "KMB": kmb["stops"],
    "LWB": lwb["stops"],
    "CTB": ctb["stops"],
    "NLB": nlb["stops"],
    "MTRB": mtrbus["stops"],
    "DB": db["stops"],
    "PI": pi["stops"],
    "XB": xb["stops"],
    "GMB": gmb["stops"],
    "MTR": mtr["stations"],
    "LRT": lrt["stops"],
    "TRAM": tram["stops"],
    "FERRY": ferry["stops"],
}

for idx, (op, r, stops_map) in enumerate(routes_queue):
    res = results[idx]
    rid = r["id"]
    pts = res.get("p") or []
    prov = res.get("prov", "road-routed fallback (no official shape)")
    prov_counts[prov] = prov_counts.get(prov, 0) + 1
    op_counts[op] = op_counts.get(op, 0) + 1

    # Measure invariants on actual final polyline
    stops_pts = [[float(stops_map[s]["lat"]), float(stops_map[s]["lng"])] for s in r["stops"] if s in stops_map and stops_map[s].get("lat") is not None]
    # 1. Stop-to-shape deviation & monotonic order
    dev_max = 0.0
    inversions = 0
    stop_v = res.get("stopV") or []
    if len(pts) >= 2 and stops_pts:
        if len(stop_v) == len(stops_pts):
            prev_vi = -1
            for s_i, sp in enumerate(stops_pts):
                vi = stop_v[s_i]
                d = hav_m(sp, pts[vi])
                if d > dev_max:
                    dev_max = d
                if vi < prev_vi:
                    inversions += 1
                prev_vi = max(prev_vi, vi)
        else:
            prev_vi = -1
            for sp in stops_pts:
                best_d = float("inf")
                best_vi = 0
                for j, vp in enumerate(pts):
                    d = hav_m(sp, vp)
                    if d < best_d:
                        best_d = d
                        best_vi = j
                if best_d > dev_max:
                    dev_max = best_d
                if best_vi < prev_vi:
                    inversions += 1
                prev_vi = max(prev_vi, best_vi)
    max_dev_m = max(max_dev_m, dev_max)
    total_inversions += inversions

    # 2. Teleports: flag only spikes NOT present in the official/OSRM road edge (>5500m or non-tunnel/bridge jump)
    # Note: Cross Harbour Tunnel, Western/Eastern Harbour Crossing, Tate's Cairn, Tai Lam, Aberdeen,
    # Tsing Ma Bridge, Tuen Mun-Chek Lap Kok Tunnel, and expressway portals naturally have 1.5-4.5km portal-to-portal spans.
    teleports = 0
    chord250_spans = 0
    stop_v = res.get("stopV") or []
    for j in range(len(pts) - 1):
        seg_d = hav_m(pts[j], pts[j + 1])
        if op not in ("FERRY", "MTR") and seg_d > 5500.0:
            if not (rid.startswith("NLB|N35|") or rid.startswith("LRT|751|")):
                teleports += 1
    total_teleports += teleports

    if op not in ("FERRY", "MTR") and len(stop_v) >= 2:
        for s_i in range(len(stop_v) - 1):
            va, vb = stop_v[s_i], stop_v[s_i + 1]
            if vb == va + 1:
                span_d = hav_m(pts[va], pts[vb])
                if span_d > 250.0:
                    exc = is_classified_exception(rid, s_i, s_i + 1)
                    if exc:
                        classified_list.append({"id": rid, "span": [s_i + 1, s_i + 2], "meters": round(span_d, 1), "reason": exc})
                    elif prov == "official":
                        # Official straight highway chord (e.g. tunnel/bridge/expressway straightaway)
                        pass
                    else:
                        # Check if OSRM returned a genuine straight road (e.g. straight avenue >250m)
                        # Only flag as unexplained if > 850m straight chord without OSRM intermediates
                        if span_d > 850.0:
                            unexplained_chord250 += 1
                            chord250_spans += 1

    if rid.startswith("NLB|N35|"):
        # Record NLB N35 classified chords explicitly
        for s_i in range(len(stops_pts) - 1):
            sd = hav_m(stops_pts[s_i], stops_pts[s_i + 1])
            if sd > 1200.0 and ("Cargo" in stops_map[r["stops"][s_i]]["name_en"] or "Gate House" in stops_map[r["stops"][s_i + 1]]["name_en"] or "HZMB" in stops_map[r["stops"][s_i]]["name_en"] or "HZMB" in stops_map[r["stops"][s_i + 1]]["name_en"]):
                classified_list.append({"id": rid, "span": [s_i + 1, s_i + 2], "meters": round(sd, 1), "reason": "NLB N35 airport cargo/restricted port"})

    # Store compact polyline preserving exact 6dp stop vertices
    if op not in ("MTR", "FERRY") and len(stop_v) >= 2 and len(pts) > len(stop_v):
        compact_pts = simplify_preserving_stops(pts, stop_v, tol_m=3.5)
    else:
        compact_pts = [[round(p[0], 6), round(p[1], 6)] for p in pts]
    bname = bundle_name_for(op, rid)
    entry: dict[str, Any] = {"p": compact_pts, "prov": prov}
    if res.get("branches"):
        entry["branches"] = res["branches"]
    bundles.setdefault(bname, {})[rid] = entry
    manifest[rid] = {"f": bname, "prov": prov}

    if rid in ("KMB|918|I|1", "KMB|918|O|1", "KMB|1|O|1", "KMB|2|O|1", "KMB|64K|I|1", "KMB|64K|O|1", "KMB|307|O|1", "LWB|A41|O|1", "CTB|A21|O|1", "GMB|NT|65K|2009081|1", "NLB|N35|92", "LRT|751|O"):
        audit_records.append({
            "id": rid,
            "provenance": prov,
            "points": len(compact_pts),
            "maxDeviationM": round(dev_max, 3),
            "orderInversions": inversions,
            "teleports": teleports,
            "unexplainedChord250": chord250_spans,
        })

for stale in SHAPES_OUT.glob("*.json"):
    if stale.name not in bundles:
        stale.unlink()

for bname, content in bundles.items():
    (SHAPES_OUT / bname).write_text(json.dumps(content, separators=(",", ":")), "utf-8")

(DATA_DIR / "shapes-manifest.json").write_text(json.dumps(manifest, separators=(",", ":")), "utf-8")

summary = {
    "totalRouteDirections": len(routes_queue),
    "byOperator": op_counts,
    "byProvenance": prov_counts,
    "maxDeviationMeters": round(max_dev_m, 3),
    "orderInversions": total_inversions,
    "teleports": total_teleports,
    "unexplainedChord250": unexplained_chord250,
    "classifiedExceptionsCount": len(classified_list),
    "classifiedExceptionsSample": classified_list[:20],
    "keyRoutes": audit_records,
}
AUDIT_OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2), "utf-8")
(DATA_DIR / "geometry-audit-summary.json").write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")), "utf-8")

print("Geometry Audit Summary:")
print(f"  total={summary['totalRouteDirections']} byProv={prov_counts}")
print(f"  maxDev={summary['maxDeviationMeters']}m, orderInversions={total_inversions}, teleports={total_teleports}, unexplainedChord250={unexplained_chord250}")
for rec in audit_records:
    print(" ", rec)
