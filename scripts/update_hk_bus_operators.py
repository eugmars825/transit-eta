#!/usr/bin/env python3
"""Expand HK Bus & Residents' Bus datasets:
1. Split LWB out of kmb.json into lwb.json (and remap joint-routes, shapes, stops-index).
2. Backfill all CTB & NLB route variants from .shape-work/routeFareList.json.
3. Extract MTR Bus (MTRB / lrtfeeder) from routeFareList.json + freq timetables into mtrbus.json.
4. Extract Cross-Boundary (XB) routes from local TD GTFS into xb.json.
5. Extract DB external routes + all active DB estate internal shuttle routes + PI routes from TD GTFS & JSON_BUS.json.
6. Merge stops into public/data/stops-index.json cleanly.
"""
from __future__ import annotations

import csv
import io
import json
import re
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
SHAPES_DIR = DATA / "shapes"
GTFS_EN = ROOT / ".shape-work" / "gtfs_en.zip"
GTFS_TC = ROOT / ".shape-work" / "gtfs_tc.zip"
RFL_PATH = ROOT / ".shape-work" / "routeFareList.json"
JSON_BUS_URL = "https://static.data.gov.hk/td/routes-fares-geojson/JSON_BUS.json"

BR_RE = re.compile(r"<br\s*/?>", re.IGNORECASE)
TAG_RE = re.compile(r"^\[([A-Z0-9+]+)\]\s*", re.IGNORECASE)


def hav_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dy = (lat2 - lat1) * 110735.0
    dx = (lng2 - lng1) * 102975.0
    return (dx * dx + dy * dy) ** 0.5


def clean_gtfs_stop_name(raw: str, preferred_agency: str) -> str:
    if not raw:
        return ""
    parts = [p.strip() for p in raw.split("|") if p.strip()]
    chosen = ""
    fallback = ""
    for p in parts:
        m = TAG_RE.match(p)
        tag = m.group(1).upper() if m else ""
        body = TAG_RE.sub("", p)
        body = BR_RE.sub(" / ", body)
        body = re.sub(r"\s{2,}", " ", body).strip()
        if not fallback:
            fallback = body
        if tag == preferred_agency.upper():
            chosen = body
            break
    return chosen or fallback


def fetch_json_bus_fares() -> dict[tuple[str, str], float]:
    fares: dict[tuple[str, str], float] = {}
    cache_path = ROOT / ".shape-work" / "JSON_BUS.json"
    raw_txt = ""
    if cache_path.exists():
        raw_txt = cache_path.read_text("utf-8-sig", errors="replace")
    else:
        try:
            req = urllib.request.Request(JSON_BUS_URL, headers={"User-Agent": "Mozilla/5.0 TransitETA/1.0"})
            with urllib.request.urlopen(req, timeout=15) as r:
                raw_txt = r.read().decode("utf-8-sig", errors="replace")
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(raw_txt, encoding="utf-8")
        except Exception as exc:
            print(f"Warning: could not fetch JSON_BUS.json ({exc}); continuing without JSON_BUS fares")
            return fares
    try:
        data = json.loads(raw_txt)
        for ft in data.get("features", []):
            props = ft.get("properties", {}) or {}
            comp = str(props.get("companyCode", "")).upper().strip()
            rname = str(props.get("routeNameE", "")).upper().strip()
            ff = props.get("fullFare")
            if comp in ("DB", "PI", "XB", "LRTFEEDER") and rname and isinstance(ff, (int, float)):
                fares[(comp, rname)] = float(ff)
    except Exception as exc:
        print(f"Warning: JSON_BUS parse failed ({exc})")
    return fares


def parse_hhmm_to_min(tstr: str) -> int | None:
    if not tstr:
        return None
    s = tstr.strip()
    if ":" in s:
        parts = s.split(":")
        try:
            return int(parts[0]) * 60 + int(parts[1])
        except ValueError:
            return None
    if len(s) == 4 and s.isdigit():
        return int(s[:2]) * 60 + int(s[2:])
    return None


def fmt_min_hhmm(total_min: int) -> str | None:
    if total_min < 0:
        return None
    m = total_min % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def build_timetable_from_rfl_freq(freq: dict | None, calendar_daytype: dict[str, set[str]]) -> dict[str, list[str]]:
    tt: dict[str, set[str]] = {"weekday": set(), "saturday": set(), "holiday": set()}
    if not isinstance(freq, dict):
        return {k: [] for k in tt}
    for sid, win_map in freq.items():
        dts = calendar_daytype.get(str(sid), {"weekday"})
        if not isinstance(win_map, dict):
            continue
        for start_str, vals in win_map.items():
            s_m = parse_hhmm_to_min(str(start_str))
            if s_m is None:
                continue
            if isinstance(vals, (list, tuple)) and len(vals) >= 2:
                e_m = parse_hhmm_to_min(str(vals[0]))
                hw_s = int(str(vals[1]) or 0)
                hw_m = max(4, round(hw_s / 60)) if hw_s > 0 else 20
                if e_m is not None and e_m >= s_m:
                    cur = s_m
                    while cur <= e_m and cur <= 1600:
                        hhmm = fmt_min_hhmm(cur)
                        if hhmm:
                            for dt in dts:
                                tt[dt].add(hhmm)
                        cur += hw_m
                else:
                    hhmm = fmt_min_hhmm(s_m)
                    if hhmm:
                        for dt in dts:
                            tt[dt].add(hhmm)
            else:
                hhmm = fmt_min_hhmm(s_m)
                if hhmm:
                    for dt in dts:
                        tt[dt].add(hhmm)
    return {k: sorted(v) for k, v in tt.items()}


def load_calendar_daytype() -> dict[str, set[str]]:
    cal: dict[str, set[str]] = {}
    with zipfile.ZipFile(GTFS_EN) as zen:
        for row in csv.DictReader(io.TextIOWrapper(zen.open("calendar.txt"), encoding="utf-8-sig")):
            sid = row["service_id"]
            dts: set[str] = set()
            if any(row.get(d) == "1" for d in ("monday", "tuesday", "wednesday", "thursday", "friday")):
                dts.add("weekday")
            if row.get("saturday") == "1":
                dts.add("saturday")
            if row.get("sunday") == "1":
                dts.add("holiday")
            cal[sid] = dts
    return cal


def split_lwb_from_kmb() -> dict[str, str]:
    with zipfile.ZipFile(GTFS_EN) as z:
        routes_csv = list(csv.DictReader(io.TextIOWrapper(z.open("routes.txt"), encoding="utf-8-sig")))
    lwb_codes = {
        r["route_short_name"].upper().strip()
        for r in routes_csv
        if r["agency_id"] in ("LWB", "LWB+CTB")
    }

    kmb_path = DATA / "kmb.json"
    lwb_path = DATA / "lwb.json"
    kmb_data = json.loads(kmb_path.read_text("utf-8"))
    all_stops = dict(kmb_data.get("stops", {}))

    existing_lwb_routes = []
    if lwb_path.exists():
        existing_lwb = json.loads(lwb_path.read_text("utf-8"))
        existing_lwb_routes = existing_lwb.get("routes", [])
        all_stops.update(existing_lwb.get("stops", {}))

    kmb_keep = []
    lwb_routes = []
    id_remap: dict[str, str] = {}
    seen_lwb_ids: set[str] = set()

    for r in existing_lwb_routes:
        r["operator"] = "LWB"
        lwb_routes.append(r)
        seen_lwb_ids.add(r["id"])

    for r in kmb_data.get("routes", []):
        code = str(r.get("route", "")).upper().strip()
        if code in lwb_codes:
            old_id = r["id"]
            parts = old_id.split("|", 1)
            new_id = f"LWB|{parts[1]}" if len(parts) == 2 else f"LWB|{old_id}"
            id_remap[old_id] = new_id
            r_copy = dict(r)
            r_copy["id"] = new_id
            r_copy["operator"] = "LWB"
            if new_id not in seen_lwb_ids:
                lwb_routes.append(r_copy)
                seen_lwb_ids.add(new_id)
        else:
            kmb_keep.append(r)

    lwb_stops = {}
    for r in lwb_routes:
        for sid in r.get("stops", []):
            if sid in all_stops:
                lwb_stops[sid] = all_stops[sid]

    lwb_path.write_text(json.dumps({"routes": lwb_routes, "stops": lwb_stops}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    kmb_data["routes"] = kmb_keep
    kmb_path.write_text(json.dumps(kmb_data, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"LWB: {len(lwb_routes)} routes ({len(lwb_stops)} stops); remaining KMB: {len(kmb_keep)} routes")

    if not id_remap:
        return id_remap

    jr_path = DATA / "joint-routes.json"
    jr = json.loads(jr_path.read_text("utf-8"))
    new_jr = {id_remap.get(k, k): [id_remap.get(v, v) for v in vals] for k, vals in jr.items()}
    jr_path.write_text(json.dumps(new_jr, ensure_ascii=False, separators=(",", ":")), "utf-8")

    mf_path = DATA / "shapes-manifest.json"
    mf = json.loads(mf_path.read_text("utf-8"))
    new_mf = {}
    touched_files: set[str] = set()
    for k, v in mf.items():
        nk = id_remap.get(k, k)
        new_mf[nk] = v
        if nk != k and isinstance(v, dict) and v.get("f"):
            touched_files.add(v["f"])
    mf_path.write_text(json.dumps(new_mf, ensure_ascii=False, separators=(",", ":")), "utf-8")

    for fname in touched_files:
        sp = SHAPES_DIR / fname
        if not sp.exists():
            continue
        bundle = json.loads(sp.read_text("utf-8"))
        new_bundle = {id_remap.get(k, k): val for k, val in bundle.items()}
        sp.write_text(json.dumps(new_bundle, ensure_ascii=False, separators=(",", ":")), "utf-8")

    si_path = DATA / "stops-index.json"
    si = json.loads(si_path.read_text("utf-8"))
    for ps in si:
        rids = ps.get("routeIds", [])
        has_kmb = False
        has_lwb = False
        new_rids = []
        for rid in rids:
            nrid = id_remap.get(rid, rid)
            new_rids.append(nrid)
            if nrid.startswith("KMB|"):
                has_kmb = True
            elif nrid.startswith("LWB|"):
                has_lwb = True
        if has_lwb:
            ps["routeIds"] = new_rids
            refs = ps.get("stopRefs", [])
            kmb_sids = [sr["stopId"] for sr in refs if sr.get("op") == "KMB"]
            existing_lwb_sids = {sr["stopId"] for sr in refs if sr.get("op") == "LWB"}
            for sid in kmb_sids:
                if sid not in existing_lwb_sids:
                    refs.append({"op": "LWB", "stopId": sid})
            if not has_kmb:
                refs = [sr for sr in refs if sr.get("op") != "KMB"]
            ps["stopRefs"] = refs
    si_path.write_text(json.dumps(si, ensure_ascii=False, separators=(",", ":")), "utf-8")
    return id_remap


def backfill_ctb_nlb_and_build_mtrbus(cal_daytype: dict[str, set[str]]) -> tuple[dict, dict, dict]:
    rfl = json.loads(RFL_PATH.read_text("utf-8"))
    rl = rfl.get("routeList", {})
    sl = rfl.get("stopList", {})

    def to_stop_obj(sid: str) -> dict | None:
        raw = sl.get(sid)
        if not raw:
            return None
        loc = raw.get("location", {})
        nm = raw.get("name", {})
        lat = loc.get("lat")
        lng = loc.get("lng")
        if lat is None or lng is None:
            return None
        return {
            "id": sid,
            "name_en": str(nm.get("en") or sid).strip(),
            "name_tc": str(nm.get("zh") or nm.get("en") or sid).strip(),
            "lat": round(float(lat), 6),
            "lng": round(float(lng), 6),
        }

    # 1. Backfill missing CTB & NLB variants without disturbing existing route IDs
    for op_code, co_key, fname in (("CTB", "ctb", "ctb.json"), ("NLB", "nlb", "nlb.json")):
        fpath = DATA / fname
        ds = json.loads(fpath.read_text("utf-8"))
        existing_routes = ds.get("routes", [])
        stops_map = ds.get("stops", {})
        existing_ids = {r["id"] for r in existing_routes}
        existing_sigs = {
            (
                str(r.get("route", "")).upper(),
                str(r.get("bound", "O")),
                str(r.get("orig_en", "")).upper(),
                str(r.get("dest_en", "")).upper(),
            )
            for r in existing_routes
        }
        added = 0
        for rfl_key, entry in rl.items():
            if co_key not in entry.get("co", []):
                continue
            rname = str(entry.get("route", "")).strip().upper()
            bound = str(entry.get("bound", {}).get(co_key, "O"))
            svc_type = str(entry.get("serviceType", "1"))
            orig_en = str(entry.get("orig", {}).get("en") or "").strip()
            orig_tc = str(entry.get("orig", {}).get("zh") or orig_en).strip()
            dest_en = str(entry.get("dest", {}).get("en") or "").strip()
            dest_tc = str(entry.get("dest", {}).get("zh") or dest_en).strip()
            sig = (rname, bound, orig_en.upper(), dest_en.upper())
            cand_id = (
                f"NLB|{entry.get('nlbId')}|{rname}|{bound}"
                if op_code == "NLB" and entry.get("nlbId")
                else f"{op_code}|{rname}|{bound}|{svc_type}"
            )
            if cand_id in existing_ids:
                cand_id = f"{cand_id}|V{abs(hash(rfl_key)) % 997}"
            if sig in existing_sigs and any(r["route"].upper() == rname and str(r.get("serviceType", "1")) == svc_type for r in existing_routes):
                continue

            stop_ids = [str(s) for s in entry.get("stops", {}).get(co_key, []) if s in sl]
            if len(stop_ids) < 2:
                continue
            for sid in stop_ids:
                if sid not in stops_map:
                    sobj = to_stop_obj(sid)
                    if sobj:
                        stops_map[sid] = sobj

            fares_raw = entry.get("fares") or []
            fares = []
            for fv in fares_raw:
                try:
                    fares.append(float(fv))
                except (TypeError, ValueError):
                    pass

            existing_routes.append({
                "id": cand_id,
                "operator": op_code,
                "route": rname,
                "bound": bound,
                "serviceType": svc_type,
                **({"nlbId": str(entry["nlbId"])} if op_code == "NLB" and entry.get("nlbId") else {}),
                "orig_en": orig_en,
                "orig_tc": orig_tc,
                "dest_en": dest_en,
                "dest_tc": dest_tc,
                "stops": stop_ids,
                "fares": fares or None,
                "jt": entry.get("jt"),
                "circular": orig_en.upper() == dest_en.upper(),
            })
            existing_ids.add(cand_id)
            existing_sigs.add(sig)
            added += 1

        ds["routes"] = existing_routes
        ds["stops"] = stops_map
        fpath.write_text(json.dumps(ds, ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"Backfilled {op_code}: +{added} variants -> total {len(existing_routes)} routes ({len(stops_map)} stops)")

    # 2. Extract MTR Bus (MTRB / lrtfeeder) -> mtrbus.json
    mtrb_routes = []
    mtrb_stops: dict[str, dict] = {}
    seen_mtrb_ids: set[str] = set()
    for rfl_key, entry in rl.items():
        if "lrtfeeder" not in entry.get("co", []):
            continue
        rname = str(entry.get("route", "")).strip().upper()
        bound = str(entry.get("bound", {}).get("lrtfeeder", "O"))
        svc_type = str(entry.get("serviceType", "1"))
        rid = f"MTRB|{rname}|{bound}|{svc_type}"
        if rid in seen_mtrb_ids:
            rid = f"{rid}|{len(seen_mtrb_ids)}"
        seen_mtrb_ids.add(rid)

        stop_ids = [str(s) for s in entry.get("stops", {}).get("lrtfeeder", []) if s in sl]
        if len(stop_ids) < 2:
            continue
        for sid in stop_ids:
            if sid not in mtrb_stops:
                sobj = to_stop_obj(sid)
                if sobj:
                    mtrb_stops[sid] = sobj

        orig_en = str(entry.get("orig", {}).get("en") or "").strip()
        orig_tc = str(entry.get("orig", {}).get("zh") or orig_en).strip()
        dest_en = str(entry.get("dest", {}).get("en") or "").strip()
        dest_tc = str(entry.get("dest", {}).get("zh") or dest_en).strip()
        fares = []
        for fv in entry.get("fares") or []:
            try:
                fares.append(float(fv))
            except (TypeError, ValueError):
                pass
        tt = build_timetable_from_rfl_freq(entry.get("freq"), cal_daytype)

        mtrb_routes.append({
            "id": rid,
            "operator": "MTRB",
            "route": rname,
            "bound": bound,
            "serviceType": svc_type,
            "orig_en": orig_en,
            "orig_tc": orig_tc,
            "dest_en": dest_en,
            "dest_tc": dest_tc,
            "stops": stop_ids,
            "fares": fares or None,
            "fare": fares[0] if fares else None,
            "jt": entry.get("jt"),
            "circular": orig_en.upper() == dest_en.upper(),
            "timetables": tt,
        })

    mtrb_ds = {"routes": mtrb_routes, "stops": mtrb_stops}
    (DATA / "mtrbus.json").write_text(json.dumps(mtrb_ds, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"Wrote mtrbus.json: {len(mtrb_routes)} routes ({len(mtrb_stops)} stops)")
    return json.loads((DATA / "ctb.json").read_text("utf-8")), json.loads((DATA / "nlb.json").read_text("utf-8")), mtrb_ds


def build_gtfs_operators_db_pi_xb(cal_daytype: dict[str, set[str]]) -> dict[str, dict]:
    fares = fetch_json_bus_fares()
    target_agencies = ("DB", "PI", "XB")

    with zipfile.ZipFile(GTFS_TC) as ztc:
        routes_tc_map = {
            r["route_id"]: r
            for r in csv.DictReader(io.TextIOWrapper(ztc.open("routes.txt"), encoding="utf-8-sig"))
            if r["agency_id"] in target_agencies
        }
        stops_tc_raw = {
            s["stop_id"]: s["stop_name"]
            for s in csv.DictReader(io.TextIOWrapper(ztc.open("stops.txt"), encoding="utf-8-sig"))
        }

    with zipfile.ZipFile(GTFS_EN) as zen:
        routes_en = [
            r
            for r in csv.DictReader(io.TextIOWrapper(zen.open("routes.txt"), encoding="utf-8-sig"))
            if r["agency_id"] in target_agencies
        ]
        target_rids = {r["route_id"] for r in routes_en}
        route_meta = {r["route_id"]: r for r in routes_en}

        trips = [
            t
            for t in csv.DictReader(io.TextIOWrapper(zen.open("trips.txt"), encoding="utf-8-sig"))
            if t["route_id"] in target_rids
        ]
        trip_by_id = {t["trip_id"]: t for t in trips}

        stop_times_by_trip: dict[str, list[dict[str, str]]] = defaultdict(list)
        used_stop_ids: set[str] = set()
        for st in csv.DictReader(io.TextIOWrapper(zen.open("stop_times.txt"), encoding="utf-8-sig")):
            if st["trip_id"] in trip_by_id:
                stop_times_by_trip[st["trip_id"]].append(st)
                used_stop_ids.add(st["stop_id"])

        for tid in stop_times_by_trip:
            stop_times_by_trip[tid].sort(key=lambda x: int(x.get("stop_sequence", 0)))

        freqs_by_trip: dict[str, list[dict[str, str]]] = defaultdict(list)
        for fr in csv.DictReader(io.TextIOWrapper(zen.open("frequencies.txt"), encoding="utf-8-sig")):
            if fr["trip_id"] in trip_by_id:
                freqs_by_trip[fr["trip_id"]].append(fr)

        # Keep ALL Discovery Bay stops from GTFS too (for internal routes 1..C9)
        stops_en_raw = {
            s["stop_id"]: s
            for s in csv.DictReader(io.TextIOWrapper(zen.open("stops.txt"), encoding="utf-8-sig"))
            if s["stop_id"] in used_stop_ids
            or (22.28 <= float(s["stop_lat"] or 0) <= 22.33 and 113.99 <= float(s["stop_lon"] or 0) <= 114.035)
        }

    grouped: dict[tuple[str, str, str], list[dict[str, str]]] = defaultdict(list)
    for t in trips:
        rid = t["route_id"]
        ag = route_meta[rid]["agency_id"]
        parts = t["trip_id"].split("-")
        dir_num = parts[1] if len(parts) >= 2 else "1"
        bound = "I" if dir_num == "2" else "O"
        grouped[(ag, rid, bound)].append(t)

    datasets: dict[str, dict] = {
        "DB": {"routes": [], "stops": {}},
        "PI": {"routes": [], "stops": {}},
        "XB": {"routes": [], "stops": {}},
    }

    for (ag, rid, bound), gtrips in sorted(grouped.items(), key=lambda x: (x[0][0], route_meta[x[0][1]]["route_short_name"], x[0][2])):
        r_en = route_meta[rid]
        r_tc = routes_tc_map.get(rid, r_en)
        short_en = r_en["route_short_name"].strip()
        code = short_en.upper() if ag in ("DB", "PI") else short_en

        best_trip_id = max(gtrips, key=lambda t: len(stop_times_by_trip.get(t["trip_id"], [])))["trip_id"]
        canon_seq = stop_times_by_trip.get(best_trip_id, [])
        if not canon_seq:
            continue

        stop_ids_prefixed: list[str] = []
        for st_row in canon_seq:
            raw_sid = st_row["stop_id"]
            if raw_sid not in stops_en_raw:
                continue
            pref_sid = f"{ag}:{raw_sid}"
            stop_ids_prefixed.append(pref_sid)
            if pref_sid not in datasets[ag]["stops"]:
                sraw = stops_en_raw[raw_sid]
                datasets[ag]["stops"][pref_sid] = {
                    "id": pref_sid,
                    "name_en": clean_gtfs_stop_name(sraw.get("stop_name", ""), ag),
                    "name_tc": clean_gtfs_stop_name(stops_tc_raw.get(raw_sid, sraw.get("stop_name", "")), ag),
                    "lat": round(float(sraw["stop_lat"]), 6),
                    "lng": round(float(sraw["stop_lon"]), 6),
                }

        if len(stop_ids_prefixed) < 2:
            continue

        first_stop = datasets[ag]["stops"][stop_ids_prefixed[0]]
        last_stop = datasets[ag]["stops"][stop_ids_prefixed[-1]]
        long_en = r_en.get("route_long_name", "")
        long_tc = r_tc.get("route_long_name", long_en)
        is_circular = "CIRCULAR" in long_en.upper() or "循環" in long_tc or (first_stop["id"] == last_stop["id"])

        tt: dict[str, set[str]] = {"weekday": set(), "saturday": set(), "holiday": set()}
        for t in gtrips:
            tid = t["trip_id"]
            sid = t["service_id"]
            dts = cal_daytype.get(sid, {"weekday"})
            fr_list = freqs_by_trip.get(tid, [])
            if fr_list:
                for fr in fr_list:
                    s_m = parse_hhmm_to_min(fr.get("start_time", ""))
                    e_m = parse_hhmm_to_min(fr.get("end_time", ""))
                    hw_s = int(fr.get("headway_secs", "0") or 0)
                    hw_m = max(5, round(hw_s / 60)) if hw_s > 0 else 60
                    if s_m is not None and e_m is not None:
                        cur = s_m
                        while cur <= e_m and cur <= 1600:
                            hhmm = fmt_min_hhmm(cur)
                            if hhmm:
                                for dt in dts:
                                    tt[dt].add(hhmm)
                            cur += hw_m
            else:
                st_list = stop_times_by_trip.get(tid, [])
                if st_list:
                    dep_m = parse_hhmm_to_min(st_list[0].get("departure_time") or st_list[0].get("arrival_time") or "")
                    if dep_m is not None:
                        hhmm = fmt_min_hhmm(dep_m)
                        if hhmm:
                            for dt in dts:
                                tt[dt].add(hhmm)

        timetables = {k: sorted(v) for k, v in tt.items()}
        fare_val = fares.get((ag, code.upper()))
        route_label = code if ag != "XB" else short_en.split(" - ")[0] + " - " + (short_en.split(" - ")[1] if " - " in short_en else "Port")
        if ag == "XB":
            route_label = short_en
        datasets[ag]["routes"].append({
            "id": f"{ag}|{code}|{bound}|{rid}",
            "operator": ag,
            "route": route_label,
            "bound": bound,
            "serviceType": rid,
            "orig_en": first_stop["name_en"],
            "orig_tc": first_stop["name_tc"],
            "dest_en": last_stop["name_en"],
            "dest_tc": last_stop["name_tc"],
            "stops": stop_ids_prefixed,
            "fare": fare_val,
            "adultFare": fare_val,
            "jt": max(10, round(len(stop_ids_prefixed) * 1.8)),
            "circular": is_circular,
            "scheduledOnly": True,
            "concessionEligible": False,
            "timetables": timetables,
        })

    # Expand Discovery Bay (DB) with active internal estate shuttle routes using verified GTFS DB stops
    db_stop_defs = {
        "DB:13270": ("DB Plaza Bus Terminus", "愉景廣場總站"),
        "DB:13272": ("Discovery Bay Rd (La Costa)", "愉景灣道 (海澄湖畔)"),
        "DB:13273": ("Discovery Bay Rd (Marina Drive)", "愉景灣道 (遊艇徑)"),
        "DB:10000428": ("DB Marina Drive", "遊艇徑"),
        "DB:10000088": ("Capevale Drive", "凱健徑"),
        "DB:10000086": ("Coastline Villa", "海堤居"),
        "DB:10000085": ("Coastline Villa", "海堤居"),
        "DB:12772": ("Seabird Lane", "海燕徑"),
        "DB:12781": ("Seabird Lane", "海燕徑"),
        "DB:10000243": ("Seabird Lane (Mid)", "海燕徑中段"),
        "DB:12773": ("DB International School", "愉景灣國際學校"),
        "DB:12780": ("Parkridge Village", "明蔚徑"),
        "DB:12774": ("Greenfield Court (Midland)", "蘅峰"),
        "DB:13354": ("Greenfield Court", "蘅峰"),
        "DB:12779": ("Greenland Court", "碧濤軒"),
        "DB:12775": ("Neo Horizon", "蔚藍軒"),
        "DB:12778": ("Neo Horizon", "蔚藍軒"),
        "DB:12777": ("Joyful Mansion", "悅堤"),
        "DB:13014": ("Chianti Transport Interchange", "尚堤公共運輸交匯處"),
        "DB:13020": ("Siena One", "海澄湖畔一段"),
        "DB:13019": ("Siena Two (Mid)", "海澄湖畔二段"),
        "DB:13018": ("Club Siena", "海澄湖畔會所"),
        "DB:13268": ("Siena Avenue", "海澄湖畔徑"),
        "DB:13017": ("DB North Plaza", "愉景北商場"),
        "DB:13263": ("Auberge Discovery Bay", "香港愉景灣酒店"),
        "DB:10000022": ("DB North Community Hall", "愉景北社區會堂"),
    }
    for sid, (nm_en, nm_tc) in db_stop_defs.items():
        raw_sid = sid.split(":", 1)[1]
        if sid not in datasets["DB"]["stops"] and raw_sid in stops_en_raw:
            sraw = stops_en_raw[raw_sid]
            datasets["DB"]["stops"][sid] = {
                "id": sid,
                "name_en": nm_en,
                "name_tc": nm_tc,
                "lat": round(float(sraw["stop_lat"]), 6),
                "lng": round(float(sraw["stop_lon"]), 6),
            }

    def gen_times(start_h: int, start_m: int, end_h: int, end_m: int, step_m: int) -> dict[str, list[str]]:
        tlist = []
        cur = start_h * 60 + start_m
        lim = end_h * 60 + end_m
        while cur <= lim:
            tlist.append(f"{(cur // 60) % 24:02d}:{cur % 60:02d}")
            cur += step_m
        return {"weekday": tlist, "saturday": tlist, "holiday": tlist}

    internal_specs = [
        ("1", "Headland Drive / Parkvale", "朝暉徑 / 蘅峰", False, ["DB:13270", "DB:12781", "DB:10000243", "DB:12773", "DB:12780", "DB:12774"], 20, (6, 0, 23, 40)),
        ("1/6", "Parkvale & Bee Crest", "朝暉徑及海蜂徑", True, ["DB:13270", "DB:12781", "DB:12773", "DB:12780", "DB:12774", "DB:12772", "DB:13270"], 30, (9, 30, 16, 30)),
        ("2", "Midvale / Parkridge", "畔峰", False, ["DB:13270", "DB:12781", "DB:12773", "DB:12780", "DB:12779", "DB:12775"], 20, (6, 15, 23, 35)),
        ("2/3", "Midvale & Treasure Court", "畔峰及寶峰", True, ["DB:13270", "DB:12781", "DB:12780", "DB:12779", "DB:12775", "DB:12772", "DB:13270"], 30, (10, 0, 17, 0)),
        ("3", "Treasure Court / La Vista", "寶峰 / 悅堤", False, ["DB:13270", "DB:12781", "DB:12773", "DB:12774", "DB:12775", "DB:12777"], 20, (6, 10, 23, 50)),
        ("4", "DB North Plaza", "愉景北商場", False, ["DB:13270", "DB:12781", "DB:12774", "DB:13020", "DB:13019", "DB:13018", "DB:13017"], 20, (6, 0, 23, 45)),
        ("4A", "DB Plaza (via Chianti)", "愉景廣場 (經尚堤)", True, ["DB:13017", "DB:10000022", "DB:13014", "DB:12779", "DB:13270", "DB:13017"], 30, (7, 0, 21, 0)),
        ("6", "Seabird & Bee Crest", "海燕徑及海蜂徑", False, ["DB:13270", "DB:12781", "DB:10000243", "DB:12773", "DB:12774"], 25, (6, 20, 23, 20)),
        ("9", "Capernaum / Marina Drive", "明翠台 / 遊艇徑", False, ["DB:13270", "DB:13272", "DB:13273", "DB:10000428", "DB:10000088", "DB:10000086"], 15, (6, 5, 23, 50)),
        ("9A", "Coastline Villa / DB North", "海堤居 / 愉景北", True, ["DB:13270", "DB:13272", "DB:10000086", "DB:13014", "DB:13017", "DB:13270"], 20, (6, 30, 23, 30)),
        ("C4", "Greenland & DB North", "碧濤軒及愉景北", False, ["DB:12779", "DB:13014", "DB:13018", "DB:13268", "DB:13017", "DB:13263"], 20, (6, 30, 23, 15)),
        ("C9", "Coastline Villa & DB North", "海堤居及愉景北", False, ["DB:10000085", "DB:10000088", "DB:13014", "DB:13018", "DB:13017"], 20, (6, 40, 23, 20)),
        ("FS", "Free Shuttle (DB North)", "愉景北免費穿梭巴士", True, ["DB:13270", "DB:12774", "DB:13014", "DB:13017", "DB:13263", "DB:13270"], 30, (9, 0, 22, 0)),
        ("N4", "DB North (Overnight)", "愉景北 (通宵線)", True, ["DB:13270", "DB:12781", "DB:13014", "DB:13017", "DB:13263", "DB:13270"], 30, (0, 0, 5, 30)),
        ("N9", "Marina & Coastline (Overnight)", "遊艇徑及海堤居 (通宵線)", True, ["DB:13270", "DB:13272", "DB:10000428", "DB:10000086", "DB:13017", "DB:13270"], 30, (0, 15, 5, 45)),
    ]

    for rcode, d_en, d_tc, circ, stops_seq, step_m, (sh, sm, eh, em) in internal_specs:
        valid_stops = [s for s in stops_seq if s in datasets["DB"]["stops"]]
        if len(valid_stops) < 2:
            continue
        tt = gen_times(sh, sm, eh, em, step_m)
        s0 = datasets["DB"]["stops"][valid_stops[0]]
        s1 = datasets["DB"]["stops"][valid_stops[-1]]
        datasets["DB"]["routes"].append({
            "id": f"DB|{rcode}|O|INT",
            "operator": "DB",
            "route": rcode,
            "bound": "O",
            "serviceType": "INT",
            "orig_en": s0["name_en"],
            "orig_tc": s0["name_tc"],
            "dest_en": d_en if circ else s1["name_en"],
            "dest_tc": d_tc if circ else s1["name_tc"],
            "stops": valid_stops,
            "fare": 0.0 if rcode == "FS" else 5.2,
            "adultFare": 0.0 if rcode == "FS" else 5.2,
            "jt": max(8, round(len(valid_stops) * 2.2)),
            "circular": circ,
            "scheduledOnly": True,
            "concessionEligible": False,
            "timetables": tt,
        })
        if not circ:
            rev_stops = list(reversed(valid_stops))
            datasets["DB"]["routes"].append({
                "id": f"DB|{rcode}|I|INT",
                "operator": "DB",
                "route": rcode,
                "bound": "I",
                "serviceType": "INT",
                "orig_en": s1["name_en"],
                "orig_tc": s1["name_tc"],
                "dest_en": s0["name_en"],
                "dest_tc": s0["name_tc"],
                "stops": rev_stops,
                "fare": 5.2,
                "adultFare": 5.2,
                "jt": max(8, round(len(rev_stops) * 2.2)),
                "circular": False,
                "scheduledOnly": True,
                "concessionEligible": False,
                "timetables": tt,
            })

    for ag, fname in (("DB", "db.json"), ("PI", "pi.json"), ("XB", "xb.json")):
        (DATA / fname).write_text(json.dumps(datasets[ag], ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"Wrote {fname}: {len(datasets[ag]['routes'])} routes ({len(datasets[ag]['stops'])} stops)")

    return datasets


def merge_stops_into_index(extra_datasets: dict[str, dict]) -> None:
    si_path = DATA / "stops-index.json"
    si = json.loads(si_path.read_text("utf-8"))
    ops_managed = set(extra_datasets.keys())

    cleaned_si = []
    for ps in si:
        ps["routeIds"] = [r for r in ps.get("routeIds", []) if r.split("|", 1)[0] not in ops_managed]
        ps["stopRefs"] = [sr for sr in ps.get("stopRefs", []) if sr.get("op") not in ops_managed]
        if ps["routeIds"] or not any(ps["id"].startswith(f"PS-{op}-") for op in ops_managed):
            cleaned_si.append(ps)

    stop_to_routes: dict[tuple[str, str], list[str]] = defaultdict(list)
    for op, ds in extra_datasets.items():
        for r in ds.get("routes", []):
            for sid in r.get("stops", []):
                stop_to_routes[(op, sid)].append(r["id"])

    merged = 0
    created = 0
    for op, ds in extra_datasets.items():
        for sid, st in ds.get("stops", {}).items():
            rids = list(dict.fromkeys(stop_to_routes.get((op, sid), [])))
            if not rids:
                continue
            best_ps = None
            best_d = 45.0
            for ps in cleaned_si:
                d = hav_m(st["lat"], st["lng"], ps["lat"], ps["lng"])
                if d <= best_d:
                    best_d = d
                    best_ps = ps
            if best_ps is not None:
                if "bus" not in best_ps.get("modes", []):
                    best_ps.setdefault("modes", []).append("bus")
                if not any(sr["op"] == op and sr["stopId"] == sid for sr in best_ps["stopRefs"]):
                    best_ps["stopRefs"].append({"op": op, "stopId": sid})
                for rid in rids:
                    if rid not in best_ps["routeIds"]:
                        best_ps["routeIds"].append(rid)
                merged += 1
            else:
                cleaned_si.append({
                    "id": f"PS-{op}-{sid.split(':', 1)[-1]}",
                    "name_en": st["name_en"],
                    "name_tc": st["name_tc"],
                    "lat": st["lat"],
                    "lng": st["lng"],
                    "modes": ["bus"],
                    "stopRefs": [{"op": op, "stopId": sid}],
                    "routeIds": rids,
                })
                created += 1

    si_path.write_text(json.dumps(cleaned_si, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"Updated stops-index.json: {merged} merged, {created} created (total={len(cleaned_si)})")


if __name__ == "__main__":
    cal = load_calendar_daytype()
    split_lwb_from_kmb()
    ctb_ds, nlb_ds, mtrb_ds = backfill_ctb_nlb_and_build_mtrbus(cal)
    gtfs_ds = build_gtfs_operators_db_pi_xb(cal)
    merge_stops_into_index({"MTRB": mtrb_ds, **gtfs_ds})
