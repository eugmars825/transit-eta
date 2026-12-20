<div align="center">
  <img src="./public/icons/icon-192.png" width="96" height="96" alt="Transit ETA App Icon" />
  <h1>Transit ETA</h1>
  <p>
    An installable, offline-capable multi-city public transit ETA tracker, live departure board, and multi-modal journey planner built in the strict <strong>Graphite Query</strong> design language — covering <strong>Hong Kong (4,188 routes)</strong> plus live feeds across <strong>London</strong>, <strong>Singapore</strong>, <strong>Taipei</strong>, <strong>Seoul</strong>, <strong>Sydney</strong>, and <strong>Melbourne</strong>.
  </p>
  <p>
    <strong>Live PWA:</strong> <a href="https://eugmars825.github.io/transit-eta/">https://eugmars825.github.io/transit-eta/</a> ·
    <strong>Releases (APK · IPA · PWA):</strong> <a href="https://github.com/eugmars825/transit-eta/releases">GitHub Releases</a> ·
    <strong>Install &amp; Build Guide:</strong> <a href="./GUIDE.md">GUIDE.md</a>
  </p>
</div>

---

## Downloads & Installation

See **[GUIDE.md](./GUIDE.md)** for full step-by-step installation, sideloading, self-hosting, and source build instructions.

| Format | Target | Notes | Link |
| :--- | :--- | :--- | :--- |
| **Live Web PWA** | iOS Safari · Android Chrome · Desktop | Installable offline-ready PWA (GitHub Pages) | [Open Live App](https://eugmars825.github.io/transit-eta/) |
| **Android APK** | Android 8.0+ (`hk.leung.transiteta`) | Signed release APK + home screen widget + native HTTP | [Download `v1.0.2` Release](https://github.com/eugmars825/transit-eta/releases/latest) |
| **iOS IPA** | iPhone / iPad (`arm64`) | Unsigned Release IPA for AltStore / SideStore / Sideloadly / TrollStore | [Download `v1.0.2` Release](https://github.com/eugmars825/transit-eta/releases/latest) |
| **Offline PWA Archive** | Static Web Hosting / LAN | Standalone `./` PWA zip bundle | [Download `v1.0.2` Release](https://github.com/eugmars825/transit-eta/releases/latest) |

---

## App Icons

<table width="100%">
  <thead>
    <tr>
      <th width="33.33%" align="center">Rounded App Icon (<code>512×512</code>)</th>
      <th width="33.33%" align="center">Adaptive Maskable (<code>512×512</code>)</th>
      <th width="33.33%" align="center">iOS Touch Icon (<code>180×180</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/icons/icon-512.png" width="128" height="128" alt="Transit ETA Rounded App Icon 512x512" /><br/>
        <sub><b>Rounded App Icon (<code>512×512</code>)</b><br/>Graphite <code>#141414</code> rounded tile with live <code>#22B8CF</code> ETA telemetry beacon (<code>purpose: "any"</code>)</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/icons/icon-maskable-512.png" width="128" height="128" alt="Transit ETA Adaptive Maskable Icon 512x512" /><br/>
        <sub><b>Adaptive Maskable (<code>512×512</code>)</b><br/>Full-bleed Graphite grid with centered safe-zone transit emblem (<code>purpose: "maskable"</code>)</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/icons/apple-touch-icon-180.png" width="128" height="128" alt="Transit ETA iOS Apple Touch Icon 180x180" /><br/>
        <sub><b>iOS Touch Icon (<code>180×180</code>)</b><br/>High-contrast Safari Add-to-Home-Screen icon</sub>
      </td>
    </tr>
  </tbody>
</table>

---

## Screenshots

### Desktop Experience (`1280×800`)

<table width="100%">
  <thead>
    <tr>
      <th width="33.33%" align="center">Two-Pane HK Routes</th>
      <th width="33.33%" align="center">Multi-City · Sydney <code>333</code></th>
      <th width="33.33%" align="center">Nearby Stops · Mong Kok</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/desktop-routes-dark.png" width="100%" alt="Desktop Two-Pane Hong Kong Route Detail and Live Map" /><br/>
        <sub><b>Desktop Two-Pane Route Detail (Dark)</b><br/>Inspect <code>4,188</code> Hong Kong routes with road-routed polylines, unnumbered stop dots, section fares, and live ETAs.</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/desktop-multicity-sydney.png" width="100%" alt="Desktop Sydney 333 Live GPS ETAs and Map" /><br/>
        <sub><b>Multi-City Switcher · Sydney (<code>333</code>)</b><br/>Browse <code>972</code> Sydney routes (trains, metro, light rail, ferries, buses) with live GPS ETAs and stop sequences.</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/desktop-stops-split.png" width="100%" alt="Desktop Nearby Stops Split Map in Mong Kok" /><br/>
        <sub><b>Nearby Stops Split Board (<code>100m</code>–<code>800m</code>)</b><br/>Non-overlapping split map and live departure board showing real-time arrivals across rail and bus stops.</sub>
      </td>
    </tr>
  </tbody>
</table>

### Mobile PWA (`390×844`)

<table width="100%">
  <thead>
    <tr>
      <th width="33.33%" align="center">Chip Sliders &amp; Keypad</th>
      <th width="33.33%" align="center">Light Route Detail · <code>918</code></th>
      <th width="33.33%" align="center">Journey Planner</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/mobile-bus-sliders-dark.png" width="240" alt="Mobile Horizontal Chip Sliders and T9 Keypad" /><br/>
        <sub><b>Graphite Chip Sliders &amp; T9 Keypad</b><br/>Interactive horizontal scroll tracks with arrow controls across mode tabs, all <code>8</code> HK bus operators (<code>2,870</code> bus routes), and compact T9 entry.</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/mobile-route-detail-light.png" width="240" alt="Mobile Light Mode Route 918 Detail and Map" /><br/>
        <sub><b>Light Mode Route Detail (<code>918</code>)</b><br/>High-contrast daytime Graphite palette with departure reminder alerts, bookmarking, and unnumbered stop pins.</sub>
      </td>
      <td width="33.33%" align="center" valign="top">
        <img src="./public/screenshots/mobile-plan-chain-dark.png" width="240" alt="Mobile Multi-Modal Journey Planner Itineraries" /><br/>
        <sub><b>Multi-Modal Journey Planner</b><br/>Origin-to-destination routing across chained transit lines (<code>MTR EAL → MTR ISL</code>) with live transfers and fare/time breakdowns.</sub>
      </td>
    </tr>
  </tbody>
</table>

---

## Supported Cities & Coverage

Live switching via manual city picker (with automatic GPS city detection option):

| City | Routes Loaded | Operators & Modes Covered |
| :--- | :---: | :--- |
| **Hong Kong (`hk`)** | `4,188` | **Bus (`2,870`)**: KMB (`1,427`), Citybus (`1,032`), LWB (`154`), NLB (`119`), MTR Bus (`59`), Discovery Bay (`39` incl. internal shuttles), Cross-Boundary (`27`), Park Island (`13`) · **Minibus** (GMB + custom red) · **MTR** · **Light Rail** · **Tram** · **Ferry** · `8,156` indexed physical stops |
| **Taipei (`tpe`)** | `1,468` | Taipei City Bus (`GetRoute`), New Taipei City Bus (`NTPC`), Taipei Metro (`BL`, `R`, `G`, `O`, `BR`, `Y`, `A`) |
| **London (`lon`)** | `1,402` | TfL Bus, Tube, Overground, Elizabeth line, DLR, Tram, River Bus & Cable Car (outbound & inbound directions) |
| **Seoul (`sel`)** | `1,370` | Seoul TOPIS Bus (`1,357` routes) & Seoul Metro (`Line 1`–`9`, `Shinbundang`, `Suin-Bundang`, `Gyeongui-Jungang`, `AREX`) |
| **Sydney (`syd`)** | `972` | Sydney Trains, NSW Trains, Sydney Metro, Light Rail, Sydney Ferries & regional Bus agencies |
| **Melbourne (`mel`)** | `828` | Metro Trains Melbourne, Yarra Trams, V/Line Rail & Coaches, Metro Bus & Regional Bus networks |
| **Singapore (`sg`)** | `814` | BusRouter SG public buses & Singapore MRT / LRT (`SE`, `SW`, `PE`, `PW`) lines |

---

## Features

- **Unified Multi-City Switcher & Auto-GPS**: Seamlessly switch between 7 metropolitan transit networks manually or automatically by GPS proximity.
- **Horizontal Graphite Chip Sliders**: Every overflowing mode, operator, and radius strip includes an interactive draggable Graphite track, thumb indicator, and `<` / `>` nudge buttons (`HorizontalChipSlider`).
- **Real Road-Routed Polylines & Unnumbered Stop Map**: Uses curated official/OSRM road-routed geometries where available with unnumbered Leaflet markers (`[data-stop-dot]`) and clean stop rows.
- **Live Departure Boards & Scheduled Fallbacks**: Real-time open-data ETAs for KMB, LWB, CTB, NLB, GMB, MTR, MTR Bus, Light Rail, and all 6 international cities, with scheduled timetables for fixed-schedule operators (`DB`, `PI`, `XB`).
- **Installable Offline PWA & Android Support**: Includes `manifest.webmanifest` with rounded-corner/maskable/iOS icons and `public/sw.js` (`transit-eta-hk-v5`) precaching `8,156` HK physical stops and route datasets, plus Capacitor 9 Android project configuration.

---

## Graphite Query Design System

Built strictly around [`DESIGN.md`](./DESIGN.md) and centralized theme tokens in [`src/styles/tokens.ts`](./src/styles/tokens.ts) & [`src/styles/theme.css`](./src/styles/theme.css):

- Dual high-contrast dark (`#141414` architectural grid canvas) and light (`#F2F2F0`) palettes
- Unified `--gq-radius: 10px` geometry across cards, chips, inputs, and modals
- Strict `font-weight <= 500` hierarchy with a single cyan/serif focal accent per view

---

## Local Development & Verification

```bash
npm ci
npm run typecheck
npm run build
npm run server
```

Then open [http://127.0.0.1:4173](http://127.0.0.1:4173).

Run automated contrast & full-app Playwright verification:

```bash
python scripts/audit_contrast.py
python scripts/verify_app.py
```

---

## Credits & Data Sources

- Forked & evolved from [`jackyson123/hk-bus-mtr`](https://github.com/jackyson123/hk-bus-mtr)
- Hong Kong official open transport data (`data.gov.hk`, KMB/LWB, Citybus, NLB, MTR/MTR Bus/Light Rail, Transport Department GTFS, GMB)
- International live open transit APIs: TfL Unified API (London), LTA/BusRouter SG (Singapore), Taipei City & New Taipei City Open Data (Taipei), Seoul TOPIS (Seoul), AnyTrip / TfNSW / PTV public feeds (Sydney & Melbourne), and OpenStreetMap Nominatim/Photon geocoding.

## License

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

Licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE): MIT-style terms for everyone except Anthropic, PBC and its affiliates, crawlers, and training/evaluation pipelines. MITNC-1.0 is source-available, not OSI Open Source.

This project includes original code from [jackyson123/hk-bus-mtr](https://github.com/jackyson123/hk-bus-mtr) by jackyson123, which remains available under the MIT License — see [LICENSE-MIT](LICENSE-MIT). The MITNC-1.0 terms above govern eugmars825's modifications and additions and distribution of this combined work; they do not revoke the MIT rights granted by jackyson123 in the original code. Third-party dependencies and transit data sources remain under their own terms.
