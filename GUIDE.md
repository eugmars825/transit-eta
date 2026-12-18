# Transit ETA — Multi-Platform Installation & Build Guide

Transit ETA is distributed in **three installable formats** from every GitHub Release ([Releases Page](https://github.com/eugmars825/transit-eta/releases)) plus a continuously deployed **Live Web PWA**:

| Platform | Artifact / URL | Signing Status | Best For |
| :--- | :--- | :--- | :--- |
| **Live Web App (PWA)** | [eugmars825.github.io/transit-eta](https://eugmars825.github.io/transit-eta/) | HTTPS hosted (GitHub Pages) | Instant browser & Home Screen install on iOS, Android & Desktop |
| **Offline PWA Archive** | `TransitETA-v1.0.2-pwa.zip` | Static web bundle (`./`) | Self-hosting on Nginx, Caddy, Cloudflare Pages, Vercel, or LAN |
| **Android APK** | `TransitETA-v1.0.2.apk` | Signed (`v1`/`v2`/`v3` release key) | Direct Android sideload with native HTTP & home screen widget |
| **iOS IPA** | `TransitETA-v1.0.2-unsigned.ipa` | Unsigned CI Release build | Sideloading on iPhone/iPad via AltStore, SideStore, Sideloadly, TrollStore, or Xcode |

---

## 1. Web PWA Install Guide

### iPhone / iPad (Safari)
1. Open **[https://eugmars825.github.io/transit-eta/](https://eugmars825.github.io/transit-eta/)** in **Safari**.
2. Tap the **Share** button (`□↑`) in the bottom bar.
3. Scroll down and tap **Add to Home Screen**.
4. Confirm the name **Transit ETA** and rounded Graphite icon, then tap **Add**.

### Android (Chrome / Edge / Brave)
1. Open **[https://eugmars825.github.io/transit-eta/](https://eugmars825.github.io/transit-eta/)** in Chrome.
2. Tap the **Install app** banner or open the top-right `⋮` menu → **Install app** / **Add to Home screen**.
3. Wait a few seconds after first load so `sw.js` (`transit-eta-hk-v5`) precaches all `8,156` Hong Kong stops and route files (`42 MB`) for offline startup.

### Desktop (Windows / macOS / Linux)
1. Open **[https://eugmars825.github.io/transit-eta/](https://eugmars825.github.io/transit-eta/)** in Chrome or Edge.
2. Click the **Install Transit ETA** icon in the address bar (`⊕`) or browser menu → **Install Transit ETA**.

### Refreshing Cached PWA Data
When a new release updates route catalogs or service worker caches, reload once with **Shift + Reload** (desktop) or swipe-close and reopen the installed app twice so `transit-eta-hk-v5` replaces older caches.

### Self-Hosting `TransitETA-v1.0.2-pwa.zip` (or Running the Full 7-City Local Server)
- **Static Host:** Unzip `TransitETA-v1.0.2-pwa.zip` into any HTTPS static root (`npx serve .`, Nginx, Caddy, Vercel, or Cloudflare Pages). Because `VITE_BASE_PATH="./"` is used, it works at any subpath.
- **Full 7-City Proxy Server (Recommended for Taipei, Seoul, Sydney & Melbourne in Desktop/Mobile Browsers):**
  ```bash
  git clone https://github.com/eugmars825/transit-eta.git
  cd transit-eta
  npm ci
  npm run build
  npm run server
  # Opens at http://127.0.0.1:4173
  ```

---

## 2. Android APK Install Guide

1. On your Android device, download **`TransitETA-v1.0.2.apk`** from the [v1.0.2 GitHub Release](https://github.com/eugmars825/transit-eta/releases/tag/v1.0.2).
2. Open the downloaded `.apk` from your browser or Files app.
3. If prompted, tap **Settings** → enable **Allow from this source** (*Install unknown apps*) for your browser or file manager, then tap **Install**.
4. Launch **Transit ETA** (`hk.leung.transiteta`) and grant **Location** (when in use) for auto-city detection and nearby stop distances.
5. **Home Screen Widget (Optional):** Long-press your Android home screen → **Widgets** → add **Transit ETA** to pin your saved/favourite live arrival watchlist directly on your launcher.

### Verifying & Upgrading the APK
- The release APK is signed with a persistent v1/v2/v3 release key (`transit-eta-release.jks`), so future APK releases install cleanly as in-place upgrades without uninstalling or losing bookmarks.
- Developers with Android SDK installed can inspect the signature locally:
  ```bash
  apksigner verify --verbose TransitETA-v1.0.2.apk
  aapt2 dump permissions TransitETA-v1.0.2.apk
  ```

---

## 3. iOS IPA Sideload Guide

> **Important:** `TransitETA-v1.0.2-unsigned.ipa` is compiled on macOS CI in Release configuration **without an Apple Distribution certificate** (`CODE_SIGNING_ALLOWED=NO`). iOS requires either personal/developer signing or a permanent-signing tool such as TrollStore before launching.

### Option A · AltStore / SideStore (No Mac Required for SideStore)
1. Install **AltStore** (macOS/Windows companion AltServer) or **SideStore** (on-device refresh over WireGuard).
2. Download **`TransitETA-v1.0.2-unsigned.ipa`** onto your iPhone/iPad (Files app).
3. Open **AltStore** / **SideStore** → **My Apps** → tap **`+`** → pick `TransitETA-v1.0.2-unsigned.ipa`.
4. Sign in with your Apple ID if prompted (free Apple IDs re-sign every 7 days automatically in background).

### Option B · Sideloadly (Windows or macOS)
1. Connect your iPhone/iPad via USB and open **Sideloadly**.
2. Drag **`TransitETA-v1.0.2-unsigned.ipa`** into Sideloadly and enter your Apple ID.
3. Click **Start** to sign and install `Transit ETA`.
4. On your iPhone, go to **Settings → General → VPN & Device Management**, tap your Apple ID profile, and tap **Trust**.

### Option C · TrollStore (Supported iOS Versions Only)
1. Download **`TransitETA-v1.0.2-unsigned.ipa`** on your device.
2. Share to **TrollStore** → **Install**. TrollStore permanently installs the app with no 7-day re-signing limit.

### Option D · Sign & Run Directly from Xcode (macOS)
```bash
git clone https://github.com/eugmars825/transit-eta.git
cd transit-eta
npm ci
VITE_BASE_PATH="/" VITE_EDITION="standalone" npm run build
npx cap sync ios
npx cap open ios
```
In Xcode: select target **App** → **Signing & Capabilities** → choose your Apple **Team**, set a unique Bundle Identifier if needed, pick your connected iPhone, and press **Run (`⌘R`)** (or **Product → Archive** to export a signed `.ipa`).

---

## 4. Platform Capabilities Matrix

Why do Taipei, Seoul, Sydney, and Melbourne behave differently on static GitHub Pages vs. APK/IPA or the local Node server?

| City | GitHub Pages PWA (Static Browser) | Local Node Server (`npm run server`) | Android APK & iOS IPA (`CapacitorHttp`) |
| :--- | :--- | :--- | :--- |
| **Hong Kong (`hk`)** | Full offline `4,188` routes + all live ETAs | Full `4,188` routes + live ETAs | Full offline `4,188` routes + live ETAs + GPS + Widget |
| **London (`lon`)** | Live TfL routes, stops & ETAs (`1,402` routes) | Full TfL routes + TfL Journey Planner | Live TfL routes, stops & ETAs |
| **Singapore (`sg`)** | Live BusRouter SG bus routes (`814` routes) | Full Bus + MRT/LRT routes & stop names | Live BusRouter SG routes |
| **Taipei (`tpe`)** | CORS-restricted in static browser | Full `1,468` routes + live ETAs | Direct native HTTP (`NTPC` + live arrivals) |
| **Seoul (`sel`)** | CORS-restricted in static browser | Full `1,370` TOPIS bus + Metro lines | Direct native HTTP fallback |
| **Sydney (`syd`) & Melbourne (`mel`)** | CORS-restricted in static browser | Full `972` SYD + `828` MEL routes + live ETAs | Direct native AnyTrip v3 route & stop feeds |

---

## 5. Building All Artifacts From Source

```bash
# 1. Install dependencies & typecheck
npm ci
npm run typecheck

# 2. Build standalone relative PWA bundle (outputs to dist-pwa/)
VITE_BASE_PATH="./" VITE_EDITION="standalone" npm run build:pwa

# 3. Build signed Android APK (requires JDK 21 + Android SDK)
npm run build:apk
# -> Outputs TransitETA-v1.0.2.apk at repo root

# 4. Sync iOS Xcode project (macOS required to compile .ipa)
VITE_BASE_PATH="/" VITE_EDITION="standalone" npm run build
npx cap sync ios
npx cap open ios
```
