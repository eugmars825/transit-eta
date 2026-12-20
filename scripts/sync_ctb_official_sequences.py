#!/usr/bin/env python3
"""Align bundled Citybus stop sequences with the official Citybus open-data route-stop API.

Input: a text file of `ROUTE+BOUND:stop1,stop2,...` lines captured from
https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/{route}/{outbound|inbound}
(only the directions that differ from the bundle). For each line, the bundled variant that
best matches is replaced by the official sequence when the bundle is missing stops
(the official list is a superset). Circular routes that the bundle stores as one combined
loop are left alone.

Fares are carried over by stop id; an inserted stop inherits the fare of the stop before it.
The physical stop index gets the route id added to any inserted stop.

Usage: python scripts/sync_ctb_official_sequences.py official.txt [new_stops.json]
"""
from __future__ import annotations

import difflib
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CTB = ROOT / "public" / "data" / "ctb.json"
SECTION = ROOT / "public" / "route-section-fares.json"
INDEX = ROOT / "public" / "data" / "stops-index.json"


def dedupe_consecutive(seq: list[str]) -> list[str]:
    out: list[str] = []
    for s in seq:
        if not out or out[-1] != s:
            out.append(s)
    return out


def is_subsequence(small: list[str], big: list[str]) -> bool:
    it = iter(big)
    return all(any(x == y for y in it) for x in small)


def main() -> None:
    official: dict[str, list[str]] = {}
    for line in Path(sys.argv[1]).read_text("utf-8").strip().splitlines():
        k, v = line.split(":", 1)
        official[k] = dedupe_consecutive(v.split(","))
    new_stops: dict[str, dict] = json.loads(Path(sys.argv[2]).read_text("utf-8")) if len(sys.argv) > 2 else {}

    ctb = json.loads(CTB.read_text("utf-8"))
    section = json.loads(SECTION.read_text("utf-8"))
    index = json.loads(INDEX.read_text("utf-8"))

    by_key: dict[str, list[dict]] = defaultdict(list)
    for r in ctb["routes"]:
        by_key[r["route"] + r["bound"]].append(r)

    ps_by_ref: dict[str, dict] = {}
    for ps in index:
        for ref in ps.get("stopRefs", []):
            if ref.get("op") == "CTB":
                ps_by_ref[ref["stopId"]] = ps

    patched, skipped = [], []
    for key, seq in official.items():
        cands = by_key.get(key, [])
        if not cands:
            skipped.append((key, "no local route"))
            continue
        best = max(cands, key=lambda r: difflib.SequenceMatcher(None, r["stops"], seq).ratio())
        if best.get("circular") or not is_subsequence(best["stops"], seq):
            skipped.append((key, f"{best['id']} not a subset (circular/combined loop kept)"))
            continue
        missing = [s for s in seq if s not in ctb["stops"] and s not in new_stops]
        if missing:
            skipped.append((key, f"unknown stop ids {missing}"))
            continue
        old_stops = best["stops"]
        old_fares = best.get("fares") or section.get(best["id"])
        fare_by_stop = {}
        if old_fares:
            for i, sid in enumerate(old_stops[: len(old_fares)]):
                fare_by_stop.setdefault(sid, old_fares[i])
        new_fares: list[float] | None = None
        if old_fares:
            new_fares = []
            last = old_fares[0]
            for sid in seq[:-1]:
                last = fare_by_stop.get(sid, last)
                new_fares.append(last)
        best["stops"] = seq
        if new_fares is not None:
            if "fares" in best:
                best["fares"] = new_fares
            if best["id"] in section:
                section[best["id"]] = new_fares
        for sid in seq:
            if sid in new_stops and sid not in ctb["stops"]:
                ctb["stops"][sid] = new_stops[sid]
            ps = ps_by_ref.get(sid)
            if ps is None and sid in new_stops:
                st = new_stops[sid]
                near = min(
                    index,
                    key=lambda p: ((p["lat"] - st["lat"]) * 110735) ** 2 + ((p["lng"] - st["lng"]) * 102975) ** 2,
                )
                d = ((near["lat"] - st["lat"]) * 110735) ** 2 + ((near["lng"] - st["lng"]) * 102975) ** 2
                if d <= 40 ** 2 and "bus" in near.get("modes", []):
                    ps = near
                else:
                    ps = {
                        "id": f"PS-{len(index):05d}",
                        "name_en": st["name_en"],
                        "name_tc": st["name_tc"],
                        "lat": st["lat"],
                        "lng": st["lng"],
                        "modes": ["bus"],
                        "stopRefs": [],
                        "routeIds": [],
                    }
                    index.append(ps)
                ps["stopRefs"].append({"op": "CTB", "stopId": sid})
                ps_by_ref[sid] = ps
            if ps is not None and best["id"] not in ps["routeIds"]:
                ps["routeIds"].append(best["id"])
        patched.append((key, best["id"], len(old_stops), len(seq)))

    CTB.write_text(json.dumps(ctb, ensure_ascii=False, separators=(",", ":")), "utf-8")
    SECTION.write_text(json.dumps(section, ensure_ascii=False, separators=(",", ":")), "utf-8")
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(json.dumps({"patched": len(patched), "skipped": skipped, "detail": patched}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
