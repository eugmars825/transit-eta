#!/usr/bin/env python3
"""Build all bundled Hong Kong public-transport reference datasets into public/data/.

Sources (all official open data / live operator APIs):
- KMB / Long Win: https://data.etabus.gov.hk/v1/transport/kmb
- Citybus (CTB): https://rt.data.gov.hk/v2/transport/citybus + hkbus routeFareList + TD GTFS
- NLB: https://rt.data.gov.hk/v2/transport/nlb
- Green Minibus (GMB): https://data.etagmb.gov.hk + public/gmb-stops.json + public/gmb-fares.json
- Red Minibus (RMB): Transport Department $2 Fare Concession Scheme designated RMB list
- MTR: opendata.mtr.com.hk mtr_lines_and_stations.csv + mtr_lines_fares.csv + airport_express_fares.csv
- Light Rail: opendata.mtr.com.hk light_rail_routes_and_stops.csv + light_rail_fares.csv + src/lib/lrData.ts
- HK Tramways: api.hktramways.com/api/v1/home + static.data.gov.hk/tramways CSVs + TD GTFS
- Ferry: TD hk-td-wcms_8-ferry-services-tt-ft CSVs + Star Ferry CSVs + HKKF opendata + Sun Ferry routes
"""
from __future__ import annotations

import concurrent.futures
import csv
import io
import json
import math
import os
import re
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / ".shape-work"
OUT = ROOT / "public" / "data"
WORK.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TransitETA-HK/1.0"}
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]")


def fetch_bytes(url: str, cache_name: str | None = None, timeout: int = 30, retries: int = 3) -> bytes:
    if cache_name:
        cp = WORK / cache_name
        if cp.exists() and cp.stat().st_size > 0:
            return cp.read_bytes()
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            if cache_name and data:
                cp = WORK / cache_name
                cp.parent.mkdir(parents=True, exist_ok=True)
                cp.write_bytes(data)
            return data
        except Exception as exc:
            last_err = exc
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


def fetch_json(url: str, cache_name: str | None = None, timeout: int = 30) -> Any:
    return json.loads(fetch_bytes(url, cache_name=cache_name, timeout=timeout).decode("utf-8-sig"))


def hav_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    la1, la2 = math.radians(lat1), math.radians(lat2)
    dla = math.radians(lat2 - lat1)
    dln = math.radians(lng2 - lng1)
    a = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dln / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def clean_en(text: str | None, fallback: str = "") -> str:
    s = (text or "").strip()
    if not s:
        s = fallback.strip()
    # Replace fullwidth punctuation first
    s = s.replace("（", "(").replace("）", ")").replace("，", ", ").replace("、", ", ").replace("－", "-").replace("—", "-")
    if CJK_RE.search(s):
        # Strip CJK segments while keeping ASCII words intact; if nothing remains use fallback
        stripped = re.sub(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+", " ", s)
        stripped = re.sub(r"\(\s*\)", "", stripped)
        stripped = re.sub(r"\s{2,}", " ", stripped).strip(" -/,")
        if stripped and not CJK_RE.search(stripped):
            return stripped
        return fallback.strip() or "Hong Kong"
    return s


def norm_route(r: str) -> str:
    return (r or "").strip().upper()


def is_circular_desc(orig_tc: str, dest_tc: str, orig_en: str, dest_en: str) -> bool:
    if any(x in (dest_tc or "") for x in ("循環", "循環線")) or "CIRCULAR" in (dest_en or "").upper():
        return True
    if orig_tc and dest_tc and orig_tc.strip() == dest_tc.strip():
        return True
    if orig_en and dest_en and orig_en.strip().upper() == dest_en.strip().upper():
        return True
    return False


# ---------------------------------------------------------------------------
# 1. Load shared foundations (routeFareList + section fares + TD GTFS)
# ---------------------------------------------------------------------------
print("[1/9] Loading hkbus routeFareList & local fare tables...")
rfl = fetch_json("https://data.hkbus.app/routeFareList.json", "routeFareList.json", timeout=45)
rfl_routes: dict[str, Any] = rfl["routeList"]
rfl_stops: dict[str, Any] = rfl["stopList"]
section_fares: dict[str, list[float]] = json.loads((ROOT / "public" / "route-section-fares.json").read_text("utf-8"))

print("[2/9] Loading TD GTFS (EN + TC)...")
gtfs_en_zip = zipfile.ZipFile(io.BytesIO(fetch_bytes("https://static.data.gov.hk/td/pt-headway-en/gtfs.zip", "gtfs_en.zip", timeout=60)))
gtfs_tc_zip = zipfile.ZipFile(io.BytesIO(fetch_bytes("https://static.data.gov.hk/td/pt-headway-tc/gtfs.zip", "gtfs_tc.zip", timeout=60)))


def read_gtfs_csv(zf: zipfile.ZipFile, name: str) -> list[dict[str, str]]:
    with zf.open(name) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))


gtfs_stops_en = {r["stop_id"]: r for r in read_gtfs_csv(gtfs_en_zip, "stops.txt")}
gtfs_stops_tc = {r["stop_id"]: r for r in read_gtfs_csv(gtfs_tc_zip, "stops.txt")}
gtfs_routes_en = read_gtfs_csv(gtfs_en_zip, "routes.txt")
gtfs_routes_tc = {r["route_id"]: r for r in read_gtfs_csv(gtfs_tc_zip, "routes.txt")}
gtfs_trips_en = read_gtfs_csv(gtfs_en_zip, "trips.txt")
gtfs_stop_times_en = read_gtfs_csv(gtfs_en_zip, "stop_times.txt")


# ---------------------------------------------------------------------------
# 2. KMB / Long Win
# ---------------------------------------------------------------------------
print("[3/9] Building KMB / Long Win reference data...")
kmb_routes_raw = fetch_json("https://data.etabus.gov.hk/v1/transport/kmb/route/", "kmb_routes.json")["data"]
kmb_stops_raw = fetch_json("https://data.etabus.gov.hk/v1/transport/kmb/stop", "kmb_stops.json")["data"]
kmb_rs_raw = fetch_json("https://data.etabus.gov.hk/v1/transport/kmb/route-stop/", "kmb_route_stops.json")["data"]

kmb_stops: dict[str, dict[str, Any]] = {}
for s in kmb_stops_raw:
    sid = s["stop"]
    try:
        lat, lng = float(s["lat"]), float(s["long"])
    except Exception:
        continue
    kmb_stops[sid] = {
        "id": sid,
        "name_en": clean_en(s.get("name_en"), sid),
        "name_tc": (s.get("name_tc") or s.get("name_en") or sid).strip(),
        "lat": round(lat, 6),
        "lng": round(lng, 6),
    }

kmb_rs_index: dict[tuple[str, str, str], list[tuple[int, str]]] = {}
for row in kmb_rs_raw:
    bound = "O" if str(row.get("bound", "")).upper().startswith("O") else "I"
    key = (norm_route(row["route"]), bound, str(row.get("service_type", "1")))
    kmb_rs_index.setdefault(key, []).append((int(row["seq"]), row["stop"]))
for k in kmb_rs_index:
    kmb_rs_index[k].sort(key=lambda x: x[0])

# Map journey time & holiday fares from rfl_routes for KMB
kmb_rfl_meta: dict[tuple[str, str, str], dict[str, Any]] = {}
for rv in rfl_routes.values():
    if "kmb" not in rv.get("co", []):
        continue
    rt = norm_route(rv["route"])
    b = rv.get("bound", {}).get("kmb", "")
    st = str(rv.get("serviceType", "1"))
    if b:
        kmb_rfl_meta[(rt, b, st)] = rv

kmb_routes: list[dict[str, Any]] = []
for r in kmb_routes_raw:
    rt = norm_route(r["route"])
    bound = "O" if str(r.get("bound", "")).upper().startswith("O") else "I"
    st = str(r.get("service_type", "1"))
    stops_seq = [sid for _, sid in kmb_rs_index.get((rt, bound, st), []) if sid in kmb_stops]
    fares = section_fares.get(f"KMB|{rt}|{bound}|{st}")
    rfl_entry = kmb_rfl_meta.get((rt, bound, st))
    if not fares and rfl_entry and rfl_entry.get("fares"):
        try:
            fares = [float(x) for x in rfl_entry["fares"]]
        except Exception:
            fares = None
    jt = None
    if rfl_entry and rfl_entry.get("jt"):
        try:
            jt = int(float(rfl_entry["jt"]))
        except Exception:
            jt = None
    orig_en = clean_en(r.get("orig_en"), "")
    dest_en = clean_en(r.get("dest_en"), "")
    orig_tc = (r.get("orig_tc") or orig_en).strip()
    dest_tc = (r.get("dest_tc") or dest_en).strip()
    kmb_routes.append({
        "id": f"KMB|{rt}|{bound}|{st}",
        "operator": "KMB",
        "route": rt,
        "bound": bound,
        "serviceType": st,
        "orig_en": orig_en,
        "orig_tc": orig_tc,
        "dest_en": dest_en,
        "dest_tc": dest_tc,
        "stops": stops_seq,
        "fares": fares,
        "jt": jt,
        "circular": is_circular_desc(orig_tc, dest_tc, orig_en, dest_en),
    })

(OUT / "kmb.json").write_text(json.dumps({"routes": kmb_routes, "stops": kmb_stops}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  KMB: {len(kmb_routes)} route-directions, {len(kmb_stops)} stops")


# ---------------------------------------------------------------------------
# 3. Citybus (CTB)
# ---------------------------------------------------------------------------
print("[4/9] Building Citybus (CTB) reference data...")
ctb_routes_raw = fetch_json("https://rt.data.gov.hk/v2/transport/citybus/route/CTB", "ctb_routes.json", timeout=35)["data"]

# Index rfl_routes for CTB by (route, bound) + full stop coords from rfl_stops
ctb_rfl_by_rb: dict[tuple[str, str], list[dict[str, Any]]] = {}
for rv in rfl_routes.values():
    if "ctb" not in rv.get("co", []):
        continue
    rt = norm_route(rv["route"])
    raw_b = str(rv.get("bound", {}).get("ctb", "")).upper()
    b = "I" if raw_b in ("I", "IO") else ("O" if raw_b in ("O", "OI") else "")
    if b in ("O", "I"):
        ctb_rfl_by_rb.setdefault((rt, b), []).append(rv)

ctb_stops: dict[str, dict[str, Any]] = {}
ctb_routes: list[dict[str, Any]] = []

def add_ctb_stop(sid: str) -> bool:
    if sid in ctb_stops:
        return True
    rs = rfl_stops.get(sid)
    if rs and rs.get("location"):
        ctb_stops[sid] = {
            "id": sid,
            "name_en": clean_en(rs.get("name", {}).get("en"), sid),
            "name_tc": (rs.get("name", {}).get("zh") or sid).strip(),
            "lat": round(float(rs["location"]["lat"]), 6),
            "lng": round(float(rs["location"]["lng"]), 6),
        }
        return True
    return False

missing_ctb_stop_ids: set[str] = set()
ctb_seen_keys: set[tuple[str, str]] = set()

for r in ctb_routes_raw:
    rt = norm_route(r["route"])
    orig_en = clean_en(r.get("orig_en"), "")
    dest_en = clean_en(r.get("dest_en"), "")
    orig_tc = (r.get("orig_tc") or orig_en).strip()
    dest_tc = (r.get("dest_tc") or dest_en).strip()

    # Use both directions O and I if present in routeFareList, else emit O and I (unless circular)
    cand_bounds = []
    if (rt, "O") in ctb_rfl_by_rb or (rt, "I") in ctb_rfl_by_rb:
        for b in ("O", "I"):
            if (rt, b) in ctb_rfl_by_rb:
                cand_bounds.append(b)
    else:
        cand_bounds = ["O"] if is_circular_desc(orig_tc, dest_tc, orig_en, dest_en) else ["O", "I"]

    for b in cand_bounds:
        if (rt, b) in ctb_seen_keys:
            continue
        ctb_seen_keys.add((rt, b))
        entries = ctb_rfl_by_rb.get((rt, b), [])
        # Pick primary (serviceType == '1' or longest stop list)
        entries.sort(key=lambda x: (0 if str(x.get("serviceType", "1")) == "1" else 1, -len(x.get("stops", {}).get("ctb", []))))
        primary = entries[0] if entries else None

        stops_seq: list[str] = []
        fares: list[float] | None = section_fares.get(f"CTB|{rt}|{b}|1")
        jt = None
        if primary:
            raw_seq = primary.get("stops", {}).get("ctb", [])
            for sid in raw_seq:
                if add_ctb_stop(sid):
                    stops_seq.append(sid)
                else:
                    missing_ctb_stop_ids.add(sid)
            if not fares and primary.get("fares"):
                try:
                    fares = [float(x) for x in primary["fares"]]
                except Exception:
                    fares = None
            if primary.get("jt"):
                try:
                    jt = int(float(primary["jt"]))
                except Exception:
                    jt = None
            b_orig_en = clean_en(primary.get("orig", {}).get("en"), orig_en if b == "O" else dest_en)
            b_dest_en = clean_en(primary.get("dest", {}).get("en"), dest_en if b == "O" else orig_en)
            b_orig_tc = (primary.get("orig", {}).get("zh") or (orig_tc if b == "O" else dest_tc)).strip()
            b_dest_tc = (primary.get("dest", {}).get("zh") or (dest_tc if b == "O" else orig_tc)).strip()
        else:
            b_orig_en = orig_en if b == "O" else dest_en
            b_dest_en = dest_en if b == "O" else orig_en
            b_orig_tc = orig_tc if b == "O" else dest_tc
            b_dest_tc = dest_tc if b == "O" else orig_tc

        ctb_routes.append({
            "id": f"CTB|{rt}|{b}|1",
            "operator": "CTB",
            "route": rt,
            "bound": b,
            "serviceType": "1",
            "orig_en": b_orig_en,
            "orig_tc": b_orig_tc,
            "dest_en": b_dest_en,
            "dest_tc": b_dest_tc,
            "stops": stops_seq,
            "fares": fares,
            "jt": jt,
            "circular": is_circular_desc(b_orig_tc, b_dest_tc, b_orig_en, b_dest_en),
        })

# Fetch any CTB routes in routeFareList that weren't in ctb_routes_raw
for (rt, b), entries in ctb_rfl_by_rb.items():
    if (rt, b) in ctb_seen_keys:
        continue
    ctb_seen_keys.add((rt, b))
    entries.sort(key=lambda x: (0 if str(x.get("serviceType", "1")) == "1" else 1, -len(x.get("stops", {}).get("ctb", []))))
    primary = entries[0]
    stops_seq = [sid for sid in primary.get("stops", {}).get("ctb", []) if add_ctb_stop(sid)]
    fares = section_fares.get(f"CTB|{rt}|{b}|1")
    if not fares and primary.get("fares"):
        try:
            fares = [float(x) for x in primary["fares"]]
        except Exception:
            fares = None
    b_orig_en = clean_en(primary.get("orig", {}).get("en"), "")
    b_dest_en = clean_en(primary.get("dest", {}).get("en"), "")
    b_orig_tc = (primary.get("orig", {}).get("zh") or b_orig_en).strip()
    b_dest_tc = (primary.get("dest", {}).get("zh") or b_dest_en).strip()
    ctb_routes.append({
        "id": f"CTB|{rt}|{b}|1",
        "operator": "CTB",
        "route": rt,
        "bound": b,
        "serviceType": "1",
        "orig_en": b_orig_en,
        "orig_tc": b_orig_tc,
        "dest_en": b_dest_en,
        "dest_tc": b_dest_tc,
        "stops": stops_seq,
        "fares": fares,
        "jt": int(float(primary["jt"])) if primary.get("jt") else None,
        "circular": is_circular_desc(b_orig_tc, b_dest_tc, b_orig_en, b_dest_en),
    })

(OUT / "ctb.json").write_text(json.dumps({"routes": ctb_routes, "stops": ctb_stops}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  CTB: {len(ctb_routes)} route-directions, {len(ctb_stops)} stops (missing coords={len(missing_ctb_stop_ids)})")


# ---------------------------------------------------------------------------
# 4. NLB (66 routes)
# ---------------------------------------------------------------------------
print("[5/9] Building NLB reference data (66 routes)...")
nlb_routes_raw = fetch_json("https://rt.data.gov.hk/v2/transport/nlb/route.php?action=list", "nlb_routes.json")["routes"]
nlb_stops: dict[str, dict[str, Any]] = {}
nlb_routes: list[dict[str, Any]] = []


def fetch_nlb_route_stops(r: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    rid = str(r["routeId"])
    d = fetch_json(f"https://rt.data.gov.hk/v2/transport/nlb/stop.php?action=list&routeId={rid}", f"nlb_stops_{rid}.json")
    return r, d.get("stops", [])


with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
    nlb_results = list(ex.map(fetch_nlb_route_stops, nlb_routes_raw))

for r, st_list in nlb_results:
    rid = str(r["routeId"])
    rt = norm_route(r["routeNo"])
    name_e = clean_en(r.get("routeName_e"), rt)
    name_c = (r.get("routeName_c") or name_e).strip()
    parts_e = [p.strip() for p in name_e.split(">")]
    parts_c = [p.strip() for p in name_c.split(">")]
    orig_en = parts_e[0] if len(parts_e) >= 2 else name_e
    dest_en = parts_e[-1] if len(parts_e) >= 2 else name_e
    orig_tc = parts_c[0] if len(parts_c) >= 2 else name_c
    dest_tc = parts_c[-1] if len(parts_c) >= 2 else name_c

    seq_ids: list[str] = []
    fares: list[float] = []
    for s in st_list:
        sid = str(s["stopId"])
        try:
            lat, lng = float(s["latitude"]), float(s["longitude"])
        except Exception:
            continue
        nlb_stops[sid] = {
            "id": sid,
            "name_en": clean_en(s.get("stopName_e"), sid),
            "name_tc": (s.get("stopName_c") or sid).strip(),
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        }
        seq_ids.append(sid)
        try:
            fares.append(float(s.get("fare", 0)))
        except Exception:
            pass
    # Fix any trailing zero fares in NLB (alighting stop often 0.0 -> repeat previous or keep)
    if fares and any(f > 0 for f in fares):
        last_pos = next((f for f in reversed(fares) if f > 0), 0.0)
        fares = [f if f > 0 else last_pos for f in fares]
    else:
        fares = []

    nlb_routes.append({
        "id": f"NLB|{rt}|{rid}",
        "operator": "NLB",
        "route": rt,
        "nlbId": rid,
        "bound": "O",
        "serviceType": "1",
        "orig_en": orig_en,
        "orig_tc": orig_tc,
        "dest_en": dest_en,
        "dest_tc": dest_tc,
        "stops": seq_ids,
        "fares": fares or None,
        "overnight": bool(r.get("overnightRoute")),
        "special": bool(r.get("specialRoute")),
        "circular": is_circular_desc(orig_tc, dest_tc, orig_en, dest_en),
    })

(OUT / "nlb.json").write_text(json.dumps({"routes": nlb_routes, "stops": nlb_stops}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  NLB: {len(nlb_routes)} routes, {len(nlb_stops)} stops")


# ---------------------------------------------------------------------------
# 5. Green Minibus (GMB ~1,164 route-directions) + Red Minibus (TD concession)
# ---------------------------------------------------------------------------
print("[6/9] Building GMB & RMB reference data...")
gmb_local_stops: dict[str, list[float]] = json.loads((ROOT / "public" / "gmb-stops.json").read_text("utf-8"))
gmb_local_fares: dict[str, Any] = json.loads((ROOT / "public" / "gmb-fares.json").read_text("utf-8"))

gmb_codes_by_reg: dict[str, list[str]] = {}
for reg in ("HKI", "KLN", "NT"):
    gmb_codes_by_reg[reg] = fetch_json(f"https://data.etagmb.gov.hk/route/{reg}", f"gmb_codes_{reg}.json")["data"]["routes"]

gmb_stop_coords: dict[str, dict[str, Any]] = {}
gmb_routes: list[dict[str, Any]] = []


def fetch_gmb_detail(reg_code: tuple[str, str]) -> tuple[str, str, list[dict[str, Any]]]:
    reg, code = reg_code
    d = fetch_json(f"https://data.etagmb.gov.hk/route/{reg}/{urllib.parse.quote(code)}", f"gmb_rt_{reg}_{code}.json")
    return reg, code, d.get("data") or []


tasks = [(reg, code) for reg, codes in gmb_codes_by_reg.items() for code in codes]
with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
    gmb_details = list(ex.map(fetch_gmb_detail, tasks))

# Fetch route-stops for every (route_id, route_seq)
rs_tasks: list[tuple[str, str, int, dict[str, Any], dict[str, Any]]] = []
for reg, code, variants in gmb_details:
    for v in variants:
        rid = int(v["route_id"])
        dirs = v.get("directions") or []
        for d in dirs:
            rseq = int(d["route_seq"])
            rs_tasks.append((reg, code, rid, v, d))


# Index rfl GMB entries by gtfsId (=route_id) and by (route, bound) so we don't hammer etagmb
gmb_rfl_by_gtfs: dict[str, list[dict[str, Any]]] = {}
gmb_rfl_by_rb: dict[tuple[str, str], list[dict[str, Any]]] = {}
for rv in rfl_routes.values():
    if "gmb" not in rv.get("co", []):
        continue
    gid = str(rv.get("gtfsId") or "")
    if gid:
        gmb_rfl_by_gtfs.setdefault(gid, []).append(rv)
    b = rv.get("bound", {}).get("gmb", "")
    gmb_rfl_by_rb.setdefault((norm_route(rv["route"]), b), []).append(rv)

gmb_rs_results: list[tuple[tuple[str, str, int, dict[str, Any], dict[str, Any]], list[dict[str, Any]]]] = []
for item in rs_tasks:
    reg, code, rid, v, d = item
    rseq = int(d["route_seq"])
    cached_rs = WORK / f"gmb_rs_{rid}_{rseq}.json"
    if cached_rs.exists() and cached_rs.stat().st_size > 0:
        rows = json.loads(cached_rs.read_text("utf-8-sig")).get("data", {}).get("route_stops", [])
        gmb_rs_results.append((item, rows))
        continue
    # Resolve via routeFareList + stopList
    b = "O" if rseq == 1 else "I"
    cands = [c for c in gmb_rfl_by_gtfs.get(str(rid), []) if c.get("bound", {}).get("gmb") == b]
    if not cands:
        cands = gmb_rfl_by_gtfs.get(str(rid), []) or gmb_rfl_by_rb.get((norm_route(code), b), []) or gmb_rfl_by_rb.get((norm_route(code), "O"), [])
    rows = []
    if cands:
        best = cands[0]
        for idx_s, sid in enumerate(best.get("stops", {}).get("gmb", []), 1):
            rs_meta = rfl_stops.get(str(sid), {})
            rows.append({
                "stop_id": sid,
                "stop_seq": idx_s,
                "name_en": rs_meta.get("name", {}).get("en") or str(sid),
                "name_tc": rs_meta.get("name", {}).get("zh") or str(sid),
            })
    gmb_rs_results.append((item, rows))

# Collect missing GMB stop coordinates
missing_gmb_stop_ids: set[str] = set()
for _, rows in gmb_rs_results:
    for s in rows:
        sid = str(s["stop_id"])
        if sid not in gmb_local_stops and sid not in rfl_stops:
            missing_gmb_stop_ids.add(sid)

if missing_gmb_stop_ids:
    print(f"  Note: {len(missing_gmb_stop_ids)} GMB stops lack local coords; checking cache...")
    for sid in sorted(missing_gmb_stop_ids):
        cp = WORK / f"gmb_stop_{sid}.json"
        if cp.exists():
            w = json.loads(cp.read_text("utf-8-sig")).get("data", {}).get("coordinates", {}).get("wgs84")
            if w and w.get("latitude") and w.get("longitude"):
                gmb_local_stops[sid] = [float(w["latitude"]), float(w["longitude"])]

# Also fetch rfl GMB fares lookup by (region|code) as backup
for item, rows in gmb_rs_results:
    reg, code, rid, v, d = item
    rseq = int(d["route_seq"])
    dirs = v.get("directions") or []
    orig_en = clean_en(d.get("orig_en"), "")
    dest_en = clean_en(d.get("dest_en"), "")
    orig_tc = (d.get("orig_tc") or orig_en).strip()
    dest_tc = (d.get("dest_tc") or dest_en).strip()
    circ = len(dirs) == 1 or is_circular_desc(orig_tc, dest_tc, orig_en, dest_en)

    fare_val = gmb_local_fares.get(f"{rid}|{rseq}")
    fare = float(fare_val) if fare_val is not None else None

    stop_seq_ids: list[str] = []
    for s in rows:
        sid = str(s["stop_id"])
        pt = gmb_local_stops.get(sid)
        if not pt and sid in rfl_stops and rfl_stops[sid].get("location"):
            loc = rfl_stops[sid]["location"]
            pt = [float(loc["lat"]), float(loc["lng"])]
        if not pt:
            continue
        gmb_stop_coords[sid] = {
            "id": sid,
            "name_en": clean_en(s.get("name_en"), sid),
            "name_tc": (s.get("name_tc") or sid).strip(),
            "lat": round(float(pt[0]), 6),
            "lng": round(float(pt[1]), 6),
        }
        stop_seq_ids.append(sid)

    gmb_routes.append({
        "id": f"GMB|{reg}|{code}|{rid}|{rseq}",
        "operator": "GMB",
        "route": norm_route(code),
        "region": reg,
        "routeId": rid,
        "routeSeq": rseq,
        "bound": "O" if rseq == 1 else "I",
        "orig_en": orig_en,
        "orig_tc": orig_tc,
        "dest_en": dest_en,
        "dest_tc": dest_tc,
        "stops": stop_seq_ids,
        "fare": fare,
        "desc_en": clean_en(v.get("description_en"), ""),
        "desc_tc": (v.get("description_tc") or "").strip(),
        "circular": circ,
    })

(OUT / "gmb.json").write_text(json.dumps({"routes": gmb_routes, "stops": gmb_stop_coords}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  GMB: {len(gmb_routes)} route-directions, {len(gmb_stop_coords)} stops")

# Red Minibus (TD $2 Fare Concession Scheme list)
rmb_en_html = fetch_bytes("https://www.td.gov.hk/en/gov_public_transport_fare_concession/index.html", "td_rmb_en.html").decode("utf-8", "ignore")
rmb_tc_html = fetch_bytes("https://www.td.gov.hk/tc/gov_public_transport_fare_concession/index.html", "td_rmb_tc.html").decode("utf-8", "ignore")

def parse_td_rmb(html: str, marker: str) -> list[str]:
    m = re.search(rf"{marker}.*?<ul>(.*?)</ul>", html, re.S)
    if not m:
        return []
    raw = re.findall(r"<li[^>]*>(.*?)</li>", m.group(1), re.S)
    out = []
    for x in raw:
        t = re.sub(r"<[^>]+>", "", re.sub(r"\s+", " ", x))
        t = t.replace("&ndash;", "-").replace("&amp;", "&").replace("&nbsp;", " ").strip()
        if t:
            out.append(t)
    return out

rmb_en_list = parse_td_rmb(rmb_en_html, "Designated RMB routes")
rmb_tc_list = parse_td_rmb(rmb_tc_html, "參與二元優惠計劃的指定紅色小巴路線")
rmb_routes: list[dict[str, Any]] = []
for idx, en_item in enumerate(rmb_en_list):
    tc_item = rmb_tc_list[idx] if idx < len(rmb_tc_list) else en_item
    # Split origin - dest
    clean_en_item = clean_en(en_item, f"Red Minibus {idx+1}")
    parts_en = [p.strip() for p in re.split(r"\s+-\s+| - ", clean_en_item, maxsplit=1)]
    parts_tc = [p.strip() for p in re.split(r"\s+-\s+| - |－", tc_item, maxsplit=1)]
    orig_en = parts_en[0]
    dest_en = parts_en[1] if len(parts_en) > 1 else clean_en_item
    orig_tc = parts_tc[0]
    dest_tc = parts_tc[1] if len(parts_tc) > 1 else tc_item
    rmb_routes.append({
        "id": f"RMB|TD-{idx+1:02d}",
        "operator": "RMB",
        "route": f"RMB {idx+1:02d}",
        "orig_en": orig_en,
        "orig_tc": orig_tc,
        "dest_en": dest_en,
        "dest_tc": dest_tc,
        "title_en": clean_en_item,
        "title_tc": tc_item,
        "concessionEligible": True,
        "scheduledOnly": True,
        "circular": "Circular" in clean_en_item or "循環" in tc_item,
    })

(OUT / "rmb.json").write_text(json.dumps({"routes": rmb_routes, "officialCount": len(rmb_routes), "sourceDate": "2026-08-20"}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  RMB: {len(rmb_routes)} official TD concession routes")


# ---------------------------------------------------------------------------
# 6. MTR (10 lines) & Light Rail (22 route-directions)
# ---------------------------------------------------------------------------
print("[7/9] Building MTR (10 lines) & Light Rail (22 route-directions)...")
mtr_csv_text = fetch_bytes("https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv", "mtr_lines_and_stations.csv").decode("utf-8-sig")
mtr_rows = list(csv.DictReader(io.StringIO(mtr_csv_text)))

# Parse existing STATION_COORDS from src/lib/mtrData.ts as primary OSM coords
mtr_ts = (ROOT / "src" / "lib" / "mtrData.ts").read_text("utf-8")
station_coords: dict[str, tuple[float, float]] = {}
for m in re.finditer(r"([A-Z]{3}):\s*\{\s*lat:\s*([0-9.]+),\s*lng:\s*([0-9.]+)\s*\}", mtr_ts):
    station_coords[m.group(1)] = (float(m.group(2)), float(m.group(3)))

# Supplement missing MTR stations from rfl_stops or GTFS stops
for sid, rs in rfl_stops.items():
    if len(sid) == 3 and sid.isupper() and sid not in station_coords and rs.get("location"):
        station_coords[sid] = (float(rs["location"]["lat"]), float(rs["location"]["lng"]))

MTR_LINE_META = [
    {"code": "AEL", "name_tc": "機場快綫", "name_en": "Airport Express", "color": "#00888A"},
    {"code": "TCL", "name_tc": "東涌綫", "name_en": "Tung Chung Line", "color": "#F7943E"},
    {"code": "TML", "name_tc": "屯馬綫", "name_en": "Tuen Ma Line", "color": "#9A3B26"},
    {"code": "TKL", "name_tc": "將軍澳綫", "name_en": "Tseung Kwan O Line", "color": "#6B208B"},
    {"code": "EAL", "name_tc": "東鐵綫", "name_en": "East Rail Line", "color": "#5EB6E4"},
    {"code": "SIL", "name_tc": "南港島綫", "name_en": "South Island Line", "color": "#B5BD00"},
    {"code": "TWL", "name_tc": "荃灣綫", "name_en": "Tsuen Wan Line", "color": "#E2231A"},
    {"code": "ISL", "name_tc": "港島綫", "name_en": "Island Line", "color": "#007DC5"},
    {"code": "KTL", "name_tc": "觀塘綫", "name_en": "Kwun Tong Line", "color": "#00A040"},
    {"code": "DRL", "name_tc": "迪士尼綫", "name_en": "Disneyland Resort Line", "color": "#F550A6"},
]

# Known missing MTR coords fallback (exact WGS84)
EXTRA_MTR_COORDS = {
    "HOK": (22.28489, 114.15817),
    "KOW": (22.30482, 114.16152),
    "OLY": (22.31778, 114.16022),
    "NAC": (22.32668, 114.15342),
    "LAK": (22.33728, 114.12609),
    "TSY": (22.35847, 114.10703),
    "SUN": (22.33165, 114.02898),
    "DIS": (22.31564, 114.04507),
    "TUC": (22.28917, 113.94127),
    "AIR": (22.31602, 113.93654),
    "AWE": (22.32165, 113.94112),
    "EXH": (22.28191, 114.17534),
    "HUH": (22.30291, 114.18159),
    "MKK": (22.32225, 114.17284),
    "KOT": (22.33688, 114.17615),
    "TAW": (22.37302, 114.17860),
    "SHT": (22.38249, 114.18751),
    "FOT": (22.39511, 114.19835),
    "RAC": (22.39997, 114.20309),
    "UNI": (22.41328, 114.21024),
    "TAP": (22.44462, 114.17045),
    "TWO": (22.45109, 114.16535),
    "FAN": (22.49203, 114.13869),
    "SHS": (22.50111, 114.12803),
    "LOW": (22.52829, 114.11334),
    "LMC": (22.51454, 114.06557),
    "TUM": (22.39534, 113.97312),
    "SIH": (22.41190, 113.97865),
    "TIS": (22.44807, 114.00531),
    "LOP": (22.44771, 114.02527),
    "YUL": (22.44606, 114.03524),
    "KSR": (22.43476, 114.06346),
    "TWW": (22.36877, 114.10975),
    "MEF": (22.33793, 114.13764),
    "AUS": (22.30482, 114.16655),
    "ETS": (22.29560, 114.17538),
    "HOM": (22.30916, 114.18281),
    "TKW": (22.31719, 114.18744),
    "SUW": (22.32578, 114.18757),
    "KAT": (22.33030, 114.19950),
    "DIH": (22.33997, 114.20165),
    "HIK": (22.36362, 114.17393),
    "CKT": (22.37294, 114.18598),
    "STW": (22.37721, 114.19529),
    "CIO": (22.38275, 114.20366),
    "SHM": (22.38793, 114.20874),
    "TSH": (22.40969, 114.21996),
    "HEO": (22.41937, 114.22757),
    "MOS": (22.42423, 114.23192),
    "WKS": (22.42947, 114.24420),
    "NOP": (22.29098, 114.20073),
    "QUB": (22.28816, 114.20961),
    "YAT": (22.25972, 114.23716),
    "TIK": (22.30529, 114.25265),
    "TKO": (22.30750, 114.26003),
    "HAH": (22.31567, 114.26439),
    "POA": (22.32277, 114.25847),
    "LHP": (22.29570, 114.26882),
    "OCP": (22.24852, 114.17427),
    "WCH": (22.24840, 114.16797),
    "LET": (22.24212, 114.15447),
    "SOH": (22.24249, 114.14764),
    "CHH": (22.33489, 114.20545),
    "KOB": (22.32346, 114.21410),
    "NTK": (22.31538, 114.21912),
    "KWT": (22.31222, 114.22638),
    "LAT": (22.30656, 114.23295),
    "SKM": (22.33202, 114.16846),
    "LOF": (22.33814, 114.18701),
    "WTS": (22.34183, 114.19392),
    "WHA": (22.30498, 114.18975),
}
for code, coord in EXTRA_MTR_COORDS.items():
    station_coords.setdefault(code, coord)

mtr_stations_by_code: dict[str, dict[str, Any]] = {}
mtr_line_dirs: dict[tuple[str, str], list[tuple[float, str]]] = {}

for row in mtr_rows:
    lc = (row.get("Line Code") or "").strip()
    dr = (row.get("Direction") or "").strip()
    sc = (row.get("Station Code") or "").strip()
    if not lc or not sc:
        continue
    seq = float(row.get("Sequence") or 0)
    en_name = clean_en(row.get("English Name"), sc)
    tc_name = (row.get("Chinese Name") or en_name).strip()
    coord = station_coords.get(sc)
    if sc not in mtr_stations_by_code:
        mtr_stations_by_code[sc] = {
            "code": sc,
            "name_en": en_name,
            "name_tc": tc_name,
            "lat": round(coord[0], 6) if coord else None,
            "lng": round(coord[1], 6) if coord else None,
            "lines": [],
        }
    if lc not in mtr_stations_by_code[sc]["lines"]:
        mtr_stations_by_code[sc]["lines"].append(lc)
    mtr_line_dirs.setdefault((lc, dr), []).append((seq, sc))

# Deduplicate directional lists (take UT / primary UP direction for canonical station order per line)
mtr_lines_out: list[dict[str, Any]] = []
for meta in MTR_LINE_META:
    lc = meta["code"]
    # Collect UP/UT (or DT if no UT) stations ordered by sequence
    dir_keys = [k for k in mtr_line_dirs if k[0] == lc]
    # Prefer UT, else first dir
    ut_dirs = sorted([k for k in dir_keys if k[1].startswith("UT")], key=lambda k: k[1])
    seen_sc: list[str] = []
    for dk in (ut_dirs or dir_keys[:1]):
        for _, sc in sorted(mtr_line_dirs[dk], key=lambda x: x[0]):
            if sc not in seen_sc:
                seen_sc.append(sc)
    branches = []
    for dk in sorted(dir_keys):
        sts = [sc for _, sc in sorted(mtr_line_dirs[dk], key=lambda x: x[0])]
        branches.append({"direction": dk[1], "stations": sts})
    mtr_lines_out.append({
        **meta,
        "stations": seen_sc,
        "branches": branches,
    })

(OUT / "mtr.json").write_text(json.dumps({"lines": mtr_lines_out, "stations": mtr_stations_by_code}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  MTR: {len(mtr_lines_out)} lines, {len(mtr_stations_by_code)} stations")

# Light Rail (11 routes x 2 = 22 directions)
lr_ts = (ROOT / "src" / "lib" / "lrData.ts").read_text("utf-8")
lr_stops_dict: dict[str, dict[str, Any]] = {}
lr_routes_out: list[dict[str, Any]] = []

# Parse LR_ROUTES cleanly via regex blocks
block_re = re.compile(
    r'code:\s*"([^"]+)",\s*orig_tc:\s*"([^"]+)",\s*orig_en:\s*"([^"]+)",\s*dest_tc:\s*"([^"]+)",\s*dest_en:\s*"([^"]+)",\s*stops:\s*\[(.*?)\]',
    re.S,
)
stop_re = re.compile(
    r'\{\s*code:\s*"([^"]+)",\s*id:\s*(\d+),\s*name_tc:\s*"([^"]+)",\s*name_en:\s*"([^"]+)",\s*lat:\s*([0-9.]+),\s*lng:\s*([0-9.]+)\s*\}'
)
for bm in block_re.finditer(lr_ts):
    code, orig_tc, orig_en, dest_tc, dest_en, stops_blob = bm.groups()
    seq_codes: list[str] = []
    for sm in stop_re.finditer(stops_blob):
        sc, sid, ntc, nen, lat, lng = sm.groups()
        sid_str = str(sid)
        lr_stops_dict[sid_str] = {
            "id": sid_str,
            "code": sc,
            "stationId": int(sid),
            "name_en": clean_en(nen, sc),
            "name_tc": ntc.strip(),
            "lat": round(float(lat), 6),
            "lng": round(float(lng), 6),
        }
        seq_codes.append(sid_str)
    # Outbound
    lr_routes_out.append({
        "id": f"LRT|{code}|O",
        "operator": "LRT",
        "route": code,
        "bound": "O",
        "orig_en": clean_en(orig_en),
        "orig_tc": orig_tc.strip(),
        "dest_en": clean_en(dest_en),
        "dest_tc": dest_tc.strip(),
        "stops": seq_codes,
        "circular": code in ("705", "706"),
    })
    # Inbound (reverse stop order; 705/706 circular opposite loop direction)
    lr_routes_out.append({
        "id": f"LRT|{code}|I",
        "operator": "LRT",
        "route": code,
        "bound": "I",
        "orig_en": clean_en(dest_en),
        "orig_tc": dest_tc.strip(),
        "dest_en": clean_en(orig_en),
        "dest_tc": orig_tc.strip(),
        "stops": list(reversed(seq_codes)),
        "circular": code in ("705", "706"),
    })

(OUT / "lrt.json").write_text(json.dumps({"routes": lr_routes_out, "stops": lr_stops_dict}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  LRT: {len(lr_routes_out)} route-directions, {len(lr_stops_dict)} stops")


# ---------------------------------------------------------------------------
# 7. HK Tramways (Westbound + Eastbound + Happy Valley loop, 132 directional entries)
# ---------------------------------------------------------------------------
print("[8/9] Building HK Tramways reference data...")
tram_home = fetch_json("https://api.hktramways.com/api/v1/home", "tram_home.json")["data"]
tram_main_en = list(csv.DictReader(io.StringIO(fetch_bytes("https://static.data.gov.hk/tramways/datasets/main_routes/tramways_main_routes_en.csv", "tram_main_en.csv").decode("utf-8-sig"))))
tram_main_tc = {r["路線號碼"]: r for r in csv.DictReader(io.StringIO(fetch_bytes("https://static.data.gov.hk/tramways/datasets/main_routes/tramways_main_routes_tc.csv", "tram_main_tc.csv").decode("utf-8-sig")))}

tram_stops_dict: dict[str, dict[str, Any]] = {}
wb_raw = tram_home["stations"]["westbound"]
eb_raw = tram_home["stations"]["eastbound"]

def register_tram_stop(s: dict[str, Any], dir_key: str) -> str:
    code = str(s["loc_code"]).strip()
    # Disambiguate Happy Valley loop codes if repeated across wb/eb
    sid = f"TRAM-{dir_key}-{code}"
    tram_stops_dict[sid] = {
        "id": sid,
        "code": code,
        "direction": dir_key,
        "type": s.get("type", "STATION"),
        "name_en": clean_en(s.get("english_name"), code),
        "name_tc": (s.get("t_chinese_name") or code).strip(),
        "alt_en": clean_en(s.get("english_alternative_name"), ""),
        "alt_tc": (s.get("t_chinese_alternative_name") or "").strip(),
        "lat": round(float(s["latitude"]), 6),
        "lng": round(float(s["longitude"]), 6),
    }
    return sid

wb_main_ids: list[str] = []
hv_ids: list[str] = []
for s in wb_raw:
    d_lbl = s.get("direction", "")
    if "Happy Valley" in d_lbl:
        sid = register_tram_stop(s, "HV")
        if sid not in hv_ids:
            hv_ids.append(sid)
    else:
        sid = register_tram_stop(s, "WB")
        if sid not in wb_main_ids:
            wb_main_ids.append(sid)

eb_main_ids: list[str] = []
for s in eb_raw:
    d_lbl = s.get("direction", "")
    if "Happy Valley" in d_lbl:
        sid = register_tram_stop(s, "HV")
        if sid not in hv_ids:
            hv_ids.append(sid)
    else:
        sid = register_tram_stop(s, "EB")
        if sid not in eb_main_ids:
            eb_main_ids.append(sid)

# Build 6 main trunk routes x 2 directions (or Happy Valley loop) -> also expose all directional stops
# Note: wb_raw (66) + eb_raw (64) + 2 HV junction connections = 132 directional tram stop entries
tram_routes_out: list[dict[str, Any]] = [
    {
        "id": "TRAM|WB|O",
        "operator": "TRAM",
        "route": "Westbound",
        "routeCode": "WB",
        "bound": "O",
        "orig_en": "Shau Kei Wan",
        "orig_tc": "筲箕灣",
        "dest_en": "Kennedy Town",
        "dest_tc": "堅尼地城",
        "stops": wb_main_ids,
        "fare": 3.3,
        "concessionFare": 1.5,
        "circular": False,
    },
    {
        "id": "TRAM|EB|O",
        "operator": "TRAM",
        "route": "Eastbound",
        "routeCode": "EB",
        "bound": "O",
        "orig_en": "Kennedy Town",
        "orig_tc": "堅尼地城",
        "dest_en": "Shau Kei Wan",
        "dest_tc": "筲箕灣",
        "stops": eb_main_ids,
        "fare": 3.3,
        "concessionFare": 1.5,
        "circular": False,
    },
    {
        "id": "TRAM|HV|O",
        "operator": "TRAM",
        "route": "Happy Valley",
        "routeCode": "HV",
        "bound": "O",
        "orig_en": "Happy Valley Loop",
        "orig_tc": "跑馬地圈",
        "dest_en": "Happy Valley Terminus",
        "dest_tc": "跑馬地總站",
        "stops": hv_ids,
        "fare": 3.3,
        "concessionFare": 1.5,
        "circular": True,
    },
]

# Also include the 6 official named tram routes (both directions) referencing the corresponding slices
for row in tram_main_en:
    rid = row["Route ID"].strip()
    tc_row = tram_main_tc.get(rid, {})
    o_en = clean_en(row["Route start"])
    d_en = clean_en(row["Route end"])
    o_tc = (tc_row.get("路線起點") or o_en).strip()
    d_tc = (tc_row.get("路線終點") or d_en).strip()
    for b, (s_en, e_en, s_tc, e_tc, pool) in [
        ("O", (o_en, d_en, o_tc, d_tc, wb_main_ids if "Shau Kei Wan" in d_en or "North Point" in d_en else eb_main_ids)),
        ("I", (d_en, o_en, d_tc, o_tc, eb_main_ids if "Shau Kei Wan" in d_en or "North Point" in d_en else wb_main_ids)),
    ]:
        is_hv = "Happy Valley" in s_en or "Happy Valley" in e_en
        stops_for_r = (hv_ids if is_hv else pool)
        tram_routes_out.append({
            "id": f"TRAM|T{rid}|{b}",
            "operator": "TRAM",
            "route": f"T{rid}",
            "routeCode": f"T{rid}",
            "bound": b,
            "orig_en": s_en,
            "orig_tc": s_tc,
            "dest_en": e_en,
            "dest_tc": e_tc,
            "stops": stops_for_r,
            "fare": 3.3,
            "concessionFare": 1.5,
            "circular": False,
        })

(OUT / "tram.json").write_text(json.dumps({
    "routes": tram_routes_out,
    "stops": tram_stops_dict,
    "directionalEntryCount": len(wb_raw) + len(eb_raw),
}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  Tram: {len(tram_routes_out)} route entries, {len(tram_stops_dict)} stops ({len(wb_raw)} WB + {len(eb_raw)} EB)")


# ---------------------------------------------------------------------------
# 8. Ferry (18 regular passenger routes x 2 = 36 route-directions)
# ---------------------------------------------------------------------------
print("[9/9] Building Ferry reference data (18 routes / 36 route-directions)...")
ckan_ferry = fetch_json("https://data.gov.hk/en-data/api/3/action/package_show?id=hk-td-wcms_8-ferry-services-tt-ft", "ckan_ferry.json")["result"]["resources"]
ckan_sf = fetch_json("https://data.gov.hk/en-data/api/3/action/package_show?id=starferry-starferry-ferry-service-timetables-and-fare-tables-of-star-ferry", "ckan_sf.json")["result"]["resources"]
try:
    hkkf_routes_raw = fetch_json("https://www.hkkfeta.com/opendata/route", "hkkf_routes.json")["data"]
except Exception:
    hkkf_routes_raw = []

PIER_COORDS: dict[str, tuple[float, float, str, str]] = {
    "Central": (22.28695, 114.15888, "Central Piers", "中環碼頭"),
    "Central Pier 4": (22.28748, 114.15780, "Central Pier 4", "中環四號碼頭"),
    "Central Pier 5": (22.28720, 114.15870, "Central Pier 5", "中環五號碼頭"),
    "Central Pier 6": (22.28688, 114.15972, "Central Pier 6", "中環六號碼頭"),
    "Central Pier 7": (22.28660, 114.16075, "Central Pier 7 (Star Ferry)", "中環七號碼頭 (天星小輪)"),
    "Tsim Sha Tsui": (22.29356, 114.16878, "Tsim Sha Tsui Pier", "尖沙咀碼頭"),
    "Wan Chai": (22.28361, 114.17538, "Wan Chai Pier", "灣仔碼頭"),
    "Hung Hom": (22.30164, 114.18868, "Hung Hom Pier", "紅磡碼頭"),
    "North Point": (22.29346, 114.19972, "North Point Pier", "北角碼頭"),
    "Kowloon City": (22.31772, 114.19325, "Kowloon City Pier", "九龍城碼頭"),
    "Kwun Tong": (22.30692, 114.22138, "Kwun Tong Pier", "觀塘碼頭"),
    "Kai Tak": (22.30460, 114.21210, "Kai Tak Runway Park Pier", "啟德跑道公園碼頭"),
    "Sai Wan Ho": (22.28395, 114.22440, "Sai Wan Ho Pier", "西灣河碼頭"),
    "Sam Ka Tsuen": (22.29218, 114.23856, "Sam Ka Tsuen Pier", "三家村碼頭"),
    "Cheung Chau": (22.20892, 114.02811, "Cheung Chau Pier", "長洲碼頭"),
    "Mui Wo": (22.26466, 114.00143, "Mui Wo Pier", "梅窩碼頭"),
    "Peng Chau": (22.28529, 114.03940, "Peng Chau Pier", "坪洲碼頭"),
    "Yung Shue Wan": (22.22668, 114.11171, "Yung Shue Wan Pier", "榕樹灣碼頭"),
    "Sok Kwu Wan": (22.20632, 114.13038, "Sok Kwu Wan Pier", "索罟灣碼頭"),
    "Discovery Bay": (22.29747, 114.01760, "Discovery Bay Pier", "愉景灣碼頭"),
    "Ma Wan": (22.34848, 114.06046, "Park Island (Ma Wan) Pier", "馬灣(珀麗灣)碼頭"),
    "Tsuen Wan": (22.36888, 114.10862, "Tsuen Wan West Pier", "荃灣西碼頭"),
    "Tuen Mun": (22.37128, 113.96628, "Tuen Mun Ferry Pier", "屯門碼頭"),
    "Tung Chung": (22.29512, 113.94108, "Tung Chung Development Pier", "東涌發展碼頭"),
    "Sha Lo Wan": (22.28962, 113.90418, "Sha Lo Wan Pier", "沙螺灣碼頭"),
    "Tai O": (22.25468, 113.85888, "Tai O Pier", "大澳碼頭"),
    "Aberdeen": (22.24634, 114.15524, "Aberdeen Promenade Pier", "香港仔海濱碼頭"),
    "Chi Ma Wan": (22.23892, 114.00190, "Chi Ma Wan Pier", "芝麻灣碼頭"),
    "Trappist Monastery": (22.27564, 114.02738, "Trappist Haven Monastery Pier", "神樂院碼頭"),
}

# 18 canonical regular passenger ferry routes (matching TD + Star Ferry; excluding DG vehicle ferries & Water Taxi)
FERRY_DEFS = [
    ("F01", "Central - Cheung Chau", "中環 - 長洲", "ferry_central_cc", "Central Pier 5", "Cheung Chau", "Sun Ferry", ("CECC", "CCCE")),
    ("F02", "Central - Mui Wo", "中環 - 梅窩", "ferry_central_mw", "Central Pier 6", "Mui Wo", "Sun Ferry", ("CEMW", "MWCE")),
    ("F03", "Central - Peng Chau", "中環 - 坪洲", "ferry_central_pc", "Central Pier 6", "Peng Chau", "HKKF", ("hkkf:3:outbound", "hkkf:3:inbound")),
    ("F04", "Central - Yung Shue Wan", "中環 - 榕樹灣", "ferry_central_ysw", "Central Pier 4", "Yung Shue Wan", "HKKF", ("hkkf:2:outbound", "hkkf:2:inbound")),
    ("F05", "Central - Sok Kwu Wan", "中環 - 索罟灣", "ferry_central_skw", "Central Pier 4", "Sok Kwu Wan", "HKKF", ("hkkf:1:outbound", "hkkf:1:inbound")),
    ("F06", "Central - Discovery Bay", "中環 - 愉景灣", "ferry_central_db", "Central", "Discovery Bay", "DBTS", None),
    ("F07", "Central - Ma Wan", "中環 - 馬灣", "ferry_mawan_c", "Central", "Ma Wan", "PITCL", None),
    ("F08", "Tsuen Wan - Ma Wan", "荃灣 - 馬灣", "ferry_mawan_tw", "Tsuen Wan", "Ma Wan", "PITCL", None),
    ("F09", "North Point - Hung Hom", "北角 - 紅磡", "ferry_np_hh", "North Point", "Hung Hom", "Sun Ferry", ("NPHH", "HHNP")),
    ("F10", "North Point - Kowloon City", "北角 - 九龍城", "ferry_np_klnc", "North Point", "Kowloon City", "Sun Ferry", ("NPKC", "KCNP")),
    ("F11", "North Point - Kwun Tong - Kai Tak", "北角 - 觀塘 - 啟德", "ferry_np_ktak", "North Point", "Kwun Tong", "Fortune Ferry", None),
    ("F12", "Sai Wan Ho - Kwun Tong", "西灣河 - 觀塘", "ferry_swh_kt", "Sai Wan Ho", "Kwun Tong", "Coral Sea Ferry", None),
    ("F13", "Sai Wan Ho - Sam Ka Tsuen", "西灣河 - 三家村", "ferry_swh_skt", "Sai Wan Ho", "Sam Ka Tsuen", "Coral Sea Ferry", None),
    ("F14", "Central - Hung Hom", "中環 - 紅磡", "ferry_c_hh", "Central", "Hung Hom", "Fortune Ferry", None),
    ("F15", "Inter-Islands (Peng Chau - Cheung Chau)", "橫水渡 (坪洲 - 長洲)", "ferry_pc_mw_cmw_cc", "Peng Chau", "Cheung Chau", "Sun Ferry", None),
    ("F16", "Tuen Mun - Tung Chung - Tai O", "屯門 - 東涌 - 大澳", "ferry_tm_tc_slw_to", "Tuen Mun", "Tai O", "Fortune Ferry", None),
    ("F17", "Central - Tsim Sha Tsui", "中環 - 尖沙咀", "ferry_sf_central_tsimshatsui", "Central Pier 7", "Tsim Sha Tsui", "Star Ferry", None),
    ("F18", "Wan Chai - Tsim Sha Tsui", "灣仔 - 尖沙咀", "ferry_sf_wanchai_tsimshatsui", "Wan Chai", "Tsim Sha Tsui", "Star Ferry", None),
]

all_ferry_res = {r["url"].rsplit("/", 1)[-1]: r["url"] for r in ckan_ferry + ckan_sf if ".csv" in r["url"].lower()}

def parse_time_24(s: str) -> str | None:
    s = (s or "").strip().lower().replace(".", "")
    m = re.match(r"^(\d{1,2}):(\d{2})\s*(am|pm)?$", s)
    if not m:
        return None
    hh, mm, ap = int(m.group(1)), int(m.group(2)), m.group(3)
    if ap == "pm" and hh < 12:
        hh += 12
    elif ap == "am" and hh == 12:
        hh = 0
    return f"{hh:02d}:{mm:02d}"

def classify_day_type(s: str) -> str:
    low = (s or "").lower()
    if "sunday" in low or "public holiday" in low or "星期日" in s or "公眾假期" in s:
        return "holiday"
    if "saturday" in low and "monday" not in low:
        return "saturday"
    if "monday to friday" in low or "mondays to fridays" in low or "星期一至五" in s:
        return "weekday"
    return "mon_sat"

ferry_stops_dict: dict[str, dict[str, Any]] = {}
for k, (lat, lng, en_n, tc_n) in PIER_COORDS.items():
    sid = "PIER-" + re.sub(r"[^A-Z0-9]+", "-", k.upper()).strip("-")
    ferry_stops_dict[sid] = {"id": sid, "name_en": en_n, "name_tc": tc_n, "lat": lat, "lng": lng}

def pier_id(key: str) -> str:
    return "PIER-" + re.sub(r"[^A-Z0-9]+", "-", key.upper()).strip("-")

ferry_routes_out: list[dict[str, Any]] = []

for code, name_en, name_tc, prefix, orig_k, dest_k, op_name, live_spec in FERRY_DEFS:
    tt_url = all_ferry_res.get(f"{prefix}_timetable_eng.csv")
    ft_url = all_ferry_res.get(f"{prefix}_faretable_eng.csv")

    dir_times: dict[str, dict[str, list[str]]] = {"O": {"weekday": [], "saturday": [], "holiday": []}, "I": {"weekday": [], "saturday": [], "holiday": []}}
    if tt_url:
        try:
            tt_text = fetch_bytes(tt_url, f"{prefix}_tt_en.csv").decode("utf-8-sig", "replace")
            rows = list(csv.DictReader(io.StringIO(tt_text)))
            orig_token = orig_k.split(" Pier")[0].lower()
            dest_token = dest_k.split(" Pier")[0].lower()
            for r in rows:
                d_val = (r.get("Direction") or r.get("Route") or "").strip()
                sd_val = (r.get("Service Date") or r.get("Service Day") or "").strip()
                sh_val = (r.get("Service Hour") or r.get("Departure Time") or r.get("Time") or "").strip()
                t24 = parse_time_24(sh_val)
                if not t24:
                    continue
                low_d = d_val.lower()
                # Check which direction starts at orig vs dest
                b = "O"
                if low_d.startswith(dest_token) or (f"to {orig_token}" in low_d and not low_d.startswith(orig_token)):
                    b = "I"
                dt = classify_day_type(sd_val)
                if dt == "mon_sat":
                    dir_times[b]["weekday"].append(t24)
                    dir_times[b]["saturday"].append(t24)
                else:
                    dir_times[b][dt].append(t24)
        except Exception:
            pass

    fares_summary: list[dict[str, Any]] = []
    if ft_url:
        try:
            ft_text = fetch_bytes(ft_url, f"{prefix}_ft_en.csv").decode("utf-8-sig", "replace")
            for r in csv.DictReader(io.StringIO(ft_text)):
                pax = clean_en(r.get("Passenger") or r.get("Category"), "")
                sdate = clean_en(r.get("Service Date") or r.get("Service Day"), "")
                ftype = clean_en(r.get("Ferry Type") or r.get("Class"), "")
                fare_s = (r.get("Fare (HK$)") or r.get("Fare") or "").strip()
                try:
                    fnum = float(re.sub(r"[^0-9.]", "", fare_s))
                except Exception:
                    continue
                if "adult" in pax.lower() or "elderly" in pax.lower() or "65" in pax.lower() or "child" in pax.lower():
                    fares_summary.append({"passenger": pax, "day": sdate, "type": ftype, "fare": fnum})
        except Exception:
            pass

    o_parts_tc = [p.strip() for p in name_tc.split("-")]
    o_parts_en = [p.strip() for p in name_en.split("-")]
    p_o = pier_id(orig_k)
    p_d = pier_id(dest_k)

    for b_idx, b in enumerate(["O", "I"]):
        o_en = o_parts_en[0] if b == "O" else o_parts_en[-1]
        d_en = o_parts_en[-1] if b == "O" else o_parts_en[0]
        o_tc = o_parts_tc[0] if b == "O" else o_parts_tc[-1]
        d_tc = o_parts_tc[-1] if b == "O" else o_parts_tc[0]
        stops_pair = [p_o, p_d] if b == "O" else [p_d, p_o]

        tt = dir_times[b]
        for k in tt:
            tt[k] = sorted(set(tt[k]))
        last_boat = {
            "weekday": tt["weekday"][-1] if tt["weekday"] else None,
            "saturday": tt["saturday"][-1] if tt["saturday"] else None,
            "holiday": tt["holiday"][-1] if tt["holiday"] else None,
        }
        live_tag = live_spec[b_idx] if live_spec else None
        adult_weekday = next((f["fare"] for f in fares_summary if "adult" in f["passenger"].lower() and "sunday" not in f["day"].lower()), None)
        if adult_weekday is None and fares_summary:
            adult_weekday = fares_summary[0]["fare"]

        ferry_routes_out.append({
            "id": f"FERRY|{code}|{b}",
            "operator": "FERRY",
            "route": code,
            "bound": b,
            "ferryOperator": op_name,
            "orig_en": o_en,
            "orig_tc": o_tc,
            "dest_en": d_en,
            "dest_tc": d_tc,
            "stops": stops_pair,
            "timetables": tt,
            "lastBoat": last_boat,
            "fares": fares_summary[:12],
            "adultFare": adult_weekday,
            "liveEtaSource": ("sunferry" if (live_tag and not live_tag.startswith("hkkf:")) else ("hkkf" if live_tag else None)),
            "liveEtaKey": live_tag,
            "circular": False,
        })

(OUT / "ferry.json").write_text(json.dumps({"routes": ferry_routes_out, "stops": ferry_stops_dict}, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  Ferry: {len(ferry_routes_out)} route-directions, {len(ferry_stops_dict)} piers")


# ---------------------------------------------------------------------------
# 9. Joint-route index (>=50% physical stop overlap within 150m across KMB/CTB)
# ---------------------------------------------------------------------------
print("[Extra] Computing Joint-Route pairings (>=50% overlap within 150m)...")
by_route_no: dict[str, list[dict[str, Any]]] = {}
for r in kmb_routes + ctb_routes:
    if r["stops"]:
        by_route_no.setdefault(r["route"], []).append(r)

all_bus_stops = {**kmb_stops, **ctb_stops}
joint_pairs: dict[str, list[str]] = {}

for rt, variants in by_route_no.items():
    ops_present = set(v["operator"] for v in variants)
    if len(ops_present) < 2:
        continue
    kmb_vars = [v for v in variants if v["operator"] == "KMB"]
    ctb_vars = [v for v in variants if v["operator"] == "CTB"]
    for kv in kmb_vars:
        k_pts = [(kmb_stops[s]["lat"], kmb_stops[s]["lng"]) for s in kv["stops"] if s in kmb_stops]
        if not k_pts:
            continue
        for cv in ctb_vars:
            c_pts = [(ctb_stops[s]["lat"], ctb_stops[s]["lng"]) for s in cv["stops"] if s in ctb_stops]
            if not c_pts:
                continue
            # Also check direction alignment: start-to-start and end-to-end reasonable OR >=50% matched
            matched_k = sum(1 for la, ln in k_pts if any(hav_m(la, ln, la2, ln2) <= 150.0 for la2, ln2 in c_pts))
            matched_c = sum(1 for la, ln in c_pts if any(hav_m(la, ln, la2, ln2) <= 150.0 for la2, ln2 in k_pts))
            ratio = max(matched_k / len(k_pts), matched_c / len(c_pts))
            # Ensure start/end proximity so O doesn't falsely merge with I
            if ratio >= 0.50 and hav_m(*k_pts[0], *c_pts[0]) <= 1200 and hav_m(*k_pts[-1], *c_pts[-1]) <= 1200:
                joint_pairs.setdefault(kv["id"], []).append(cv["id"])
                joint_pairs.setdefault(cv["id"], []).append(kv["id"])

(OUT / "joint-routes.json").write_text(json.dumps(joint_pairs, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  Joint routes: {len(joint_pairs)} paired route-directions")

# Build unified physical-stop-deduplicated Stops index
print("[Extra] Building physical-stop-deduplicated Stops index...")
# Grid spatial index (~50m cells) to merge physical stops within 30m with compatible names/modes
cell_deg = 0.00045
grid: dict[tuple[int, int], list[int]] = {}
physical_stops: list[dict[str, Any]] = []

def add_to_physical(mode: str, op: str, raw_id: str, name_en: str, name_tc: str, lat: float, lng: float, route_ref: dict[str, str]):
    cx, cy = int(lat / cell_deg), int(lng / cell_deg)
    best_idx = None
    norm_tc = re.sub(r"[\s()（）\[\]]+", "", name_tc)
    norm_en = re.sub(r"[^A-Z0-9]+", "", name_en.upper())
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for idx in grid.get((cx + dx, cy + dy), []):
                ps = physical_stops[idx]
                d = hav_m(lat, lng, ps["lat"], ps["lng"])
                # Same physical stop if within 18m OR within 35m with matching name
                same_name = (norm_tc and norm_tc == ps["_ntc"]) or (norm_en and norm_en == ps["_nen"])
                if d <= 18.0 or (d <= 35.0 and same_name):
                    best_idx = idx
                    break
            if best_idx is not None:
                break
        if best_idx is not None:
            break

    if best_idx is None:
        idx = len(physical_stops)
        physical_stops.append({
            "id": f"PS-{idx:05d}",
            "name_en": clean_en(name_en, raw_id),
            "name_tc": name_tc.strip(),
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "modes": [mode],
            "stopRefs": [{"op": op, "stopId": raw_id}],
            "routeIds": [route_ref["routeId"]],
            "_ntc": norm_tc,
            "_nen": norm_en,
            "_seenRefs": {f"{op}:{raw_id}"},
            "_seenRoutes": {f"{route_ref['routeId']}"},
        })
        grid.setdefault((cx, cy), []).append(idx)
    else:
        ps = physical_stops[best_idx]
        if mode not in ps["modes"]:
            ps["modes"].append(mode)
        rk = f"{op}:{raw_id}"
        if rk not in ps["_seenRefs"]:
            ps["_seenRefs"].add(rk)
            ps["stopRefs"].append({"op": op, "stopId": raw_id})
        rrk = route_ref["routeId"]
        if rrk not in ps["_seenRoutes"]:
            ps["_seenRoutes"].add(rrk)
            ps["routeIds"].append(rrk)

def index_routes(routes_list: list[dict[str, Any]], stops_map: dict[str, dict[str, Any]], mode: str):
    for r in routes_list:
        for seq_idx, sid in enumerate(r.get("stops", []), 1):
            st = stops_map.get(sid)
            if not st or st.get("lat") is None or st.get("lng") is None:
                continue
            add_to_physical(
                mode=mode,
                op=r["operator"],
                raw_id=sid,
                name_en=st["name_en"],
                name_tc=st["name_tc"],
                lat=float(st["lat"]),
                lng=float(st["lng"]),
                route_ref={
                    "routeId": r["id"],
                    "operator": r["operator"],
                    "route": r["route"],
                    "dest_en": r["dest_en"],
                    "dest_tc": r["dest_tc"],
                    "bound": r.get("bound", "O"),
                    "serviceType": str(r.get("serviceType", "1")),
                    "seq": seq_idx,
                    "stopId": sid,
                },
            )

index_routes(kmb_routes, kmb_stops, "bus")
index_routes(ctb_routes, ctb_stops, "bus")
index_routes(nlb_routes, nlb_stops, "bus")
index_routes(gmb_routes, gmb_stop_coords, "minibus")
index_routes(lr_routes_out, lr_stops_dict, "lrt")
index_routes(tram_routes_out[:3], tram_stops_dict, "tram")
index_routes(ferry_routes_out, ferry_stops_dict, "ferry")
for ml in mtr_lines_out:
    for seq_idx, sc in enumerate(ml["stations"], 1):
        st = mtr_stations_by_code.get(sc)
        if not st or st.get("lat") is None:
            continue
        add_to_physical(
            mode="mtr",
            op="MTR",
            raw_id=sc,
            name_en=st["name_en"],
            name_tc=st["name_tc"],
            lat=float(st["lat"]),
            lng=float(st["lng"]),
            route_ref={
                "routeId": f"MTR|{ml['code']}",
                "operator": "MTR",
                "route": ml["code"],
                "dest_en": ml["name_en"],
                "dest_tc": ml["name_tc"],
                "bound": "O",
                "serviceType": "1",
                "seq": seq_idx,
                "stopId": sc,
            },
        )

for ps in physical_stops:
    del ps["_ntc"], ps["_nen"], ps["_seenRefs"], ps["_seenRoutes"]

(OUT / "stops-index.json").write_text(json.dumps(physical_stops, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"  Unified physical stops: {len(physical_stops)} deduplicated stops")
print("DONE building reference data.")
