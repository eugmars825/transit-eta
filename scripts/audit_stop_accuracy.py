#!/usr/bin/env python3
"""Audit 10 Tai Po / Tai Wo KMB stops against live KMB API coordinates."""
from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_AUDIT = ROOT / "audits" / "taipo-stop-delta.json"
OUT_AUDIT.parent.mkdir(parents=True, exist_ok=True)


def hav_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    la1, la2 = math.radians(lat1), math.radians(lat2)
    dla = math.radians(lat2 - lat1)
    dln = math.radians(lng2 - lng1)
    a = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dln / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


kmb_path = ROOT / "public" / "data" / "kmb.json"
kmb_data = json.loads(kmb_path.read_text("utf-8"))
stops_local: dict[str, dict] = kmb_data["stops"]

req = urllib.request.Request("https://data.etabus.gov.hk/v1/transport/kmb/stop", headers={"User-Agent": "TransitETA-HK/1.0"})
live_rows = json.loads(urllib.request.urlopen(req, timeout=20).read())["data"]
live_by_id = {r["stop"]: r for r in live_rows}

# Pick 10 Tai Po / Tai Wo stops (termini + key corridor + Lam Kam Road / Shui Wo)
TARGET_KEYWORDS = [
    "TAI WO BUS TERMINUS",
    "TAI PO CENTRAL BUS TERMINUS",
    "TAI PO MARKET STATION",
    "TAI PO CIVIC CENTRE",
    "KWONG FUK ESTATE",
    "FU HENG BUS TERMINUS",
    "FU SHIN BUS TERMINUS",
    "PO HEUNG BRIDGE",
    "PLOVER COVE ROAD",
    "SHUI WO",
]

selected: list[dict] = []
used_names: set[str] = set()
for kw in TARGET_KEYWORDS:
    for sid, st in stops_local.items():
        if kw in st["name_en"].upper() and sid in live_by_id:
            # Prefer distinct names & Tai Po area (22.43..22.47, 114.13..114.19)
            if 22.42 <= st["lat"] <= 22.48 and 114.10 <= st["lng"] <= 114.20 and kw not in used_names:
                used_names.add(kw)
                selected.append(st)
                break

if len(selected) < 10:
    for sid, st in stops_local.items():
        if len(selected) >= 10:
            break
        if sid in live_by_id and 22.44 <= st["lat"] <= 22.46 and 114.15 <= st["lng"] <= 114.18 and st["id"] not in {x["id"] for x in selected}:
            selected.append(st)

table: list[dict] = []
corrected = 0
for st in selected[:10]:
    lr = live_by_id[st["id"]]
    live_lat = round(float(lr["lat"]), 6)
    live_lng = round(float(lr["long"]), 6)
    delta = round(hav_m(st["lat"], st["lng"], live_lat, live_lng), 3)
    action = "kept"
    if delta > 25.0:
        st["lat"] = live_lat
        st["lng"] = live_lng
        corrected += 1
        action = "corrected_to_official"
    table.append({
        "stopId": st["id"],
        "name_en": st["name_en"],
        "name_tc": st["name_tc"],
        "datasetLat": st["lat"],
        "datasetLng": st["lng"],
        "officialLat": live_lat,
        "officialLng": live_lng,
        "deltaMeters": delta,
        "status": action,
    })

if corrected > 0:
    kmb_path.write_text(json.dumps(kmb_data, ensure_ascii=False, separators=(",", ":")), "utf-8")

max_delta = max(r["deltaMeters"] for r in table) if table else 0.0
report = {
    "count": len(table),
    "maxDeltaMeters": max_delta,
    "correctedCount": corrected,
    "rows": table,
}
OUT_AUDIT.write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf-8")
print(f"Tai Po/Tai Wo 10-stop audit: count={len(table)}, maxDeltaM={max_delta}, corrected={corrected}")
for r in table:
    print(f"  {r['stopId']} | {r['name_en']} ({r['name_tc']}) | delta={r['deltaMeters']}m | {r['status']}")
