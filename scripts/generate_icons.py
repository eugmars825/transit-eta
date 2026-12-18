#!/usr/bin/env python3
"""Render web/PWA rounded icons, iOS 1024x1024 opaque icon, and Android mipmap launcher icons."""
from __future__ import annotations

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SVG_PATH = ROOT / "public" / "favicon.svg"
OUT_DIR = ROOT / "public" / "icons"
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def extract_interior(svg_text: str) -> str:
    body_start = svg_text.find("<!-- Subtle radial glow")
    body_end = svg_text.rfind("</g>")
    return svg_text[body_start:body_end]


def build_fullbleed_svg(size: int = 512, scale: float = 0.78) -> str:
    inner = extract_interior(SVG_PATH.read_text("utf-8"))
    offset = (size * (1.0 - scale)) / 2.0
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}" fill="none">
  <defs>
    <pattern id="gq-grid-full" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" stroke="#1E2122" stroke-width="2" fill="none"/>
    </pattern>
  </defs>
  <rect x="0" y="0" width="{size}" height="{size}" fill="#141414"/>
  <rect x="0" y="0" width="{size}" height="{size}" fill="url(#gq-grid-full)" opacity="0.9"/>
  <g transform="translate({offset:.2f}, {offset:.2f}) scale({scale:.4f})">
    {inner}
  </g>
</svg>'''


def build_circle_svg(size: int = 512, scale: float = 0.90) -> str:
    inner = extract_interior(SVG_PATH.read_text("utf-8"))
    offset = (size * (1.0 - scale)) / 2.0
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}" fill="none">
  <defs>
    <clipPath id="circ-clip">
      <circle cx="{size/2:.1f}" cy="{size/2:.1f}" r="{size/2 - 12:.1f}"/>
    </clipPath>
    <pattern id="gq-grid-circ" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" stroke="#1E2122" stroke-width="2" fill="none"/>
    </pattern>
  </defs>
  <g clip-path="url(#circ-clip)">
    <rect x="0" y="0" width="{size}" height="{size}" fill="#141414"/>
    <rect x="0" y="0" width="{size}" height="{size}" fill="url(#gq-grid-circ)" opacity="0.9"/>
    <g transform="translate({offset:.2f}, {offset:.2f}) scale({scale:.4f})">
      {inner}
    </g>
  </g>
  <circle cx="{size/2:.1f}" cy="{size/2:.1f}" r="{size/2 - 12:.1f}" stroke="#363839" stroke-width="4"/>
</svg>'''


def build_adaptive_foreground_svg(size: int = 512, scale: float = 0.64) -> str:
    # Foreground artwork only (no background tile, centered inside 66% safe zone)
    raw = SVG_PATH.read_text("utf-8")
    fg_start = raw.find("<!-- Transit rail / route telemetry line -->")
    fg_end = raw.rfind("</g>")
    fg = raw[fg_start:fg_end]
    offset = (size * (1.0 - scale)) / 2.0
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}" fill="none">
  <g transform="translate({offset:.2f}, {offset:.2f}) scale({scale:.4f})">
    {fg}
  </g>
</svg>'''


def render_svg_png(page, svg_markup: str, size: int, out_path: Path, transparent: bool) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    page.set_viewport_size({"width": size, "height": size})
    html = (
        "<!DOCTYPE html><html><body style='margin:0;padding:0;background:transparent;"
        f"width:{size}px;height:{size}px;overflow:hidden;display:flex;align-items:center;justify-content:center;'>"
        f"{svg_markup.replace('<svg ', f'<svg style=\"width:{size}px;height:{size}px;display:block;\" ')}"
        "</body></html>"
    )
    page.set_content(html, wait_until="load")
    page.screenshot(path=str(out_path), omit_background=transparent, type="png")


def main() -> None:
    rounded_svg = SVG_PATH.read_text("utf-8")
    maskable_svg = build_fullbleed_svg(512, scale=0.76)
    apple_svg = build_fullbleed_svg(512, scale=0.88)
    ios_1024_svg = build_fullbleed_svg(512, scale=0.82)
    circle_svg = build_circle_svg(512, scale=0.88)
    fg_svg = build_adaptive_foreground_svg(512, scale=0.64)

    android_densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 512, "height": 512}, device_scale_factor=1)
        page = ctx.new_page()

        # Web / PWA / GitHub README icons
        render_svg_png(page, rounded_svg, 512, OUT_DIR / "icon-512.png", transparent=True)
        render_svg_png(page, rounded_svg, 192, OUT_DIR / "icon-192.png", transparent=True)
        render_svg_png(page, maskable_svg, 512, OUT_DIR / "icon-maskable-512.png", transparent=False)
        render_svg_png(page, apple_svg, 180, OUT_DIR / "apple-touch-icon-180.png", transparent=False)
        render_svg_png(page, ios_1024_svg, 1024, OUT_DIR / "ios-appicon-1024.png", transparent=False)

        # Android launcher mipmaps
        if RES_DIR.exists():
            for density, (launcher_px, fg_px) in android_densities.items():
                mdir = RES_DIR / f"mipmap-{density}"
                render_svg_png(page, rounded_svg, launcher_px, mdir / "ic_launcher.png", transparent=True)
                render_svg_png(page, circle_svg, launcher_px, mdir / "ic_launcher_round.png", transparent=True)
                render_svg_png(page, fg_svg, fg_px, mdir / "ic_launcher_foreground.png", transparent=True)

        browser.close()

    for name in ["icon-512.png", "icon-192.png", "icon-maskable-512.png", "apple-touch-icon-180.png", "ios-appicon-1024.png"]:
        p = OUT_DIR / name
        print(f"Generated {p} ({p.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
