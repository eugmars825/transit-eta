#!/usr/bin/env python3
"""Parse src/styles/theme.css and verify WCAG AA contrast for every Graphite Query pair."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSS_PATH = ROOT / "src" / "styles" / "theme.css"
OUT_PATH = ROOT / "audits" / "contrast-audit.json"
OUT_PATH.parent.mkdir(parents=True, exist_ok=True)


def hex_to_lum(h: str) -> float:
    h = h.strip().lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast_ratio(c1: str, c2: str) -> float:
    l1, l2 = hex_to_lum(c1), hex_to_lum(c2)
    if l1 < l2:
        l1, l2 = l2, l1
    return (l1 + 0.05) / (l2 + 0.05)


css = CSS_PATH.read_text("utf-8")


def parse_block(header_re: str) -> dict[str, str]:
    m = re.search(header_re + r"\s*\{(.*?)\n\}", css, re.S)
    if not m:
        return {}
    raw: dict[str, str] = {}
    for vm in re.finditer(r"(--[a-z0-9-]+)\s*:\s*([^;]+);", m.group(1)):
        raw[vm.group(1)] = vm.group(2).strip()

    resolved: dict[str, str] = {}
    for k, v in raw.items():
        cur = v
        for _ in range(6):
            vm = re.fullmatch(r"var\((--[a-z0-9-]+)\)", cur)
            if not vm:
                break
            cur = raw.get(vm.group(1), cur)
        if re.fullmatch(r"#[0-9A-Fa-f]{6}", cur):
            resolved[k] = cur.upper()
    return resolved


dark = parse_block(r":root,\s*\[data-theme=\"dark\"\]")
light = parse_block(r"\[data-theme=\"light\"\]")

PAIRS = [
    ("--text-primary", "--bg-canvas", "small", 4.5),
    ("--text-primary", "--bg-surface", "small", 4.5),
    ("--text-primary", "--bg-surface-alt", "small", 4.5),
    ("--text-primary", "--bg-selected", "small", 4.5),
    ("--text-body", "--bg-canvas", "small", 4.5),
    ("--text-body", "--bg-surface", "small", 4.5),
    ("--text-body", "--bg-surface-alt", "small", 4.5),
    ("--text-secondary", "--bg-canvas", "small", 4.5),
    ("--text-secondary", "--bg-surface", "small", 4.5),
    ("--text-secondary", "--bg-surface-alt", "small", 4.5),
    ("--text-muted", "--bg-canvas", "small", 4.5),
    ("--text-muted", "--bg-surface", "small", 4.5),
    ("--text-muted", "--bg-surface-alt", "small", 4.5),
    ("--accent-primary", "--bg-canvas", "small", 4.5),
    ("--accent-primary", "--bg-surface", "small", 4.5),
    ("--accent-primary", "--bg-surface-alt", "small", 4.5),
    ("--accent-primary", "--bg-selected", "small", 4.5),
    ("--accent-solid-text", "--accent-solid", "small", 4.5),
    ("--accent-soft-text", "--accent-soft", "small", 4.5),
    ("--status-live", "--bg-surface", "small", 4.5),
    ("--status-live", "--status-live-bg", "small", 4.5),
    ("--status-warn", "--bg-surface", "small", 4.5),
    ("--status-warn", "--status-warn-bg", "small", 4.5),
    ("--status-error", "--bg-surface", "small", 4.5),
    ("--status-error", "--status-error-bg", "small", 4.5),
    ("--border-strong", "--bg-surface", "ui", 3.0),
    ("--border-strong", "--bg-canvas", "ui", 3.0),
    ("--focus-ring", "--bg-surface", "ui", 3.0),
    ("--map-badge-text", "--map-badge-bg", "small", 4.5),
]

report: dict[str, list] = {"dark": [], "light": [], "failures": []}
for mode_name, tokens in [("dark", dark), ("light", light)]:
    assert tokens, f"Failed to parse {mode_name} theme block"
    for fg, bg, kind, req_min in PAIRS:
        c_fg, c_bg = tokens[fg], tokens[bg]
        ratio = contrast_ratio(c_fg, c_bg)
        passed = ratio >= req_min
        row = {
            "fgToken": fg,
            "fgHex": c_fg,
            "bgToken": bg,
            "bgHex": c_bg,
            "kind": kind,
            "required": req_min,
            "ratio": round(ratio, 2),
            "pass": passed,
        }
        report[mode_name].append(row)
        if not passed:
            report["failures"].append({"mode": mode_name, **row})

OUT_PATH.write_text(json.dumps(report, indent=2), "utf-8")
print(f"Contrast audit: {len(report['dark'])} dark + {len(report['light'])} light pairs checked; failures={len(report['failures'])}")
for f in report["failures"]:
    print("  FAIL:", f)
if report["failures"]:
    raise SystemExit(1)
