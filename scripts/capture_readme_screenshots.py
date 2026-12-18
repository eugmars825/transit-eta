#!/usr/bin/env python3
"""Capture curated desktop (1280x800) and mobile (390x844) screenshots for README.md & manifest.webmanifest."""
from __future__ import annotations

import os
import socket
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_for_tiles(page, timeout_ms: int = 12000) -> None:
    try:
        page.wait_for_function(
            """() => {
              const imgs = Array.from(document.querySelectorAll('img.leaflet-tile'));
              return imgs.length >= 4 && imgs.every(i => i.complete && i.naturalWidth > 0);
            }""",
            timeout=timeout_ms,
        )
    except Exception:
        pass
    page.wait_for_timeout(500)


def ensure_theme(page, target: str) -> None:
    for _ in range(4):
        if page.get_attribute("html", "data-theme") == target:
            return
        page.click('[data-theme-toggle="true"]')
        page.wait_for_timeout(120)


def wait_for_stop1_eta(page, timeout_ms: int = 6000) -> None:
    try:
        page.wait_for_function(
            """() => {
              const el = document.querySelector('[data-stop-row="1"] [data-stop-accordion-body="true"]');
              return el && !el.innerText.includes('Loading live data');
            }""",
            timeout=timeout_ms,
        )
    except Exception:
        pass
    page.wait_for_timeout(400)


def main() -> None:
    port = _free_port()
    base_url = f"http://127.0.0.1:{port}/?isolated=1&session="
    env = {**os.environ, "PORT": str(port)}
    srv = subprocess.Popen(
        ["node", "server/index.mjs"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    time.sleep(1.5)

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)

            # ------------------------------------------------------------------
            # Desktop 1280x800 captures
            # ------------------------------------------------------------------
            ctx_desk = browser.new_context(viewport={"width": 1280, "height": 800}, color_scheme="dark")
            dp = ctx_desk.new_page()
            dp.goto(base_url + "desk_readme", wait_until="networkidle")
            dp.wait_for_selector('[data-route-search-input="true"]')
            ensure_theme(dp, "dark")

            # 1. Desktop Dark Routes + KMB 918 Detail + Live Map
            dp.fill('[data-route-search-input="true"]', "918")
            dp.wait_for_timeout(220)
            dp.locator('[data-route-id="KMB|918|I|1"]').first.click()
            dp.wait_for_selector('[data-route-detail]')
            wait_for_stop1_eta(dp)
            wait_for_tiles(dp)
            dp.screenshot(path=str(OUT / "desktop-routes-dark.png"))
            print("Saved desktop-routes-dark.png")

            # 2. Desktop Sydney Multi-City Live Route (333 or M1)
            dp.click('[data-back-btn="true"]')
            dp.fill('[data-route-search-input="true"]', "")
            dp.click('[data-city-switcher="true"]')
            dp.wait_for_selector('[data-city-modal="true"]')
            dp.click('[data-city-option="syd"]')
            dp.wait_for_function("() => document.querySelectorAll('[data-route-row]').length > 0", timeout=25000)
            dp.fill('[data-route-search-input="true"]', "333")
            dp.wait_for_timeout(250)
            row333 = dp.locator('[data-route-row="333"]')
            if row333.count() > 0:
                row333.first.click()
            else:
                dp.locator('[data-route-row]').first.click()
            dp.wait_for_selector('[data-route-detail]')
            dp.wait_for_function("() => document.querySelectorAll('[data-stop-row]').length >= 5", timeout=15000)
            wait_for_stop1_eta(dp, 5000)
            wait_for_tiles(dp)
            dp.screenshot(path=str(OUT / "desktop-multicity-sydney.png"))
            print("Saved desktop-multicity-sydney.png")

            # 3. Desktop Nearby Stops Split Map (Mong Kok, Hong Kong)
            dp.click('[data-back-btn="true"]')
            dp.fill('[data-route-search-input="true"]', "")
            dp.click('[data-city-switcher="true"]')
            dp.wait_for_selector('[data-city-modal="true"]')
            dp.click('[data-city-option="hk"]')
            dp.wait_for_function("() => document.querySelectorAll('[data-route-row]').length > 0", timeout=10000)
            dp.click('[data-subview-btn="stops"]')
            dp.wait_for_selector('[data-stops-view="true"]')
            dp.fill('[data-stops-search-input="true"]', "Mong Kok")
            dp.wait_for_timeout(350)
            dp.locator('[data-nearby-stop-row]').first.click()
            dp.wait_for_timeout(1200)
            wait_for_tiles(dp)
            dp.screenshot(path=str(OUT / "desktop-stops-split.png"))
            print("Saved desktop-stops-split.png")
            ctx_desk.close()

            # ------------------------------------------------------------------
            # Mobile 390x844 captures
            # ------------------------------------------------------------------
            ctx_mob = browser.new_context(viewport={"width": 390, "height": 844}, color_scheme="dark")
            mp = ctx_mob.new_page()
            mp.goto(base_url + "mob_readme", wait_until="networkidle")
            mp.wait_for_selector('[data-route-search-input="true"]')
            ensure_theme(mp, "dark")

            # 4. Mobile Dark Bus Tab with Horizontal Graphite Chip Sliders & Keypad
            mp.click('[data-mode-tab="bus"]')
            mp.wait_for_selector('[data-bus-filters="true"]')
            mp.wait_for_timeout(250)
            mp.screenshot(path=str(OUT / "mobile-bus-sliders-dark.png"))
            print("Saved mobile-bus-sliders-dark.png")

            # 5. Mobile Light KMB 918 Route Detail & Map
            ensure_theme(mp, "light")
            mp.click('[data-mode-tab="all"]')
            mp.fill('[data-route-search-input="true"]', "918")
            mp.wait_for_timeout(220)
            mp.locator('[data-route-id="KMB|918|I|1"]').first.click()
            mp.wait_for_selector('[data-route-detail]')
            wait_for_stop1_eta(mp)
            wait_for_tiles(mp)
            mp.screenshot(path=str(OUT / "mobile-route-detail-light.png"))
            print("Saved mobile-route-detail-light.png")

            # 6. Mobile Dark Multi-Modal Journey Planner (Bus -> MTR)
            ensure_theme(mp, "dark")
            mp.click('[data-back-btn="true"]')
            mp.click('[data-nav-tab="plan"]')
            mp.wait_for_selector('[data-plan-view="true"]')
            mp.fill('[data-plan-orig-input="true"]', "Tai Po Central")
            mp.wait_for_timeout(350)
            mp.locator('[data-plan-view="true"] button').filter(has_text="Tai Po").first.click()
            mp.fill('[data-plan-dest-input="true"]', "Chai Wan")
            mp.wait_for_timeout(350)
            mp.locator('[data-plan-suggestion]').first.click()
            mp.wait_for_selector('[data-plan-results="true"]')
            mp.wait_for_timeout(1200)
            mp.screenshot(path=str(OUT / "mobile-plan-chain-dark.png"))
            print("Saved mobile-plan-chain-dark.png")
            ctx_mob.close()

            browser.close()
    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
