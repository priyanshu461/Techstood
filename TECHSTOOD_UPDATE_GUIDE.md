# TechStood CI/CD, OTA Updates & Automated APK Distribution Guide

## 1. Existing Architecture & Phase 1 Audit Findings
- **Monorepo Layout:** NPM workspaces (`backend`, `mobile`) at `d:\TechStood` with root `package-lock.json`.
- **Mobile Stack:** Expo SDK `52.0.0` (`expo ~52.0.46`), React Native `0.76.9`, TypeScript `5.7.3`, Expo Router `~4.0.20`, NativeWind `^4.1.23`, Zustand `^5.0.3`, Supabase JS `^2.49.1`, `@livekit/react-native`, `react-native-razorpay`, `expo-video`.
- **Identifiers Preserved:**
  - Owner: `techstood`
  - Slug: `techstood-edtech`
  - EAS Project ID: `706b9070-5a87-4ce7-961c-8259d1df726c`
  - Android Package / iOS Bundle ID: `com.techstood.edtech`
- **Audit Gaps Resolved:**
  - `expo-updates` was not installed and `app.json` lacked `updates.url`, `runtimeVersion`, and `android.versionCode`.
  - `eas.json` lacked `channel` names and a dedicated `staging` profile alongside APK (`production`) + Play Store AAB (`production-aab`).
  - Only `main` existed in Git; no `develop`, `staging`, or `.github/workflows` existed.
  - ESLint is not configured in `mobile` or `backend`.
  - `expo-doctor` noted `@react-native-async-storage/async-storage@2.1.2` vs SDK 52's baseline `1.23.1` (kept at `2.1.2` to avoid breaking existing builds).

---

## 2. Installed Update Dependencies (`mobile/package.json`)
Installed with SDK 52 compatibility:
- `expo-updates` (`~0.27.5`) — official Expo OTA update client & rollback engine
- `expo-application` (`~6.0.2`) — reads installed `nativeApplicationVersion` & `nativeBuildVersion`
- `expo-intent-launcher` (`~12.0.2`) — invokes Android's official PackageInstaller
- `expo-crypto` (`~14.0.2`) — computes native SHA-256 checksums for downloaded APKs

---

## 3. EAS Project & `app.json` Configuration
In [mobile/app.json](mobile/app.json):
- `version`: `"1.0.0"`
- `runtimeVersion`: `{ "policy": "appVersion" }`
- `updates.url`: `"https://u.expo.dev/706b9070-5a87-4ce7-961c-8259d1df726c"`
- `updates.checkAutomatically`: `"ON_LOAD"`, `fallbackToCacheTimeout`: `0`
- `android.versionCode`: `1`
- Added `android.permission.REQUEST_INSTALL_PACKAGES` for official APK updates.

In [mobile/eas.json](mobile/eas.json):
- `development`: dev client APK, `channel: "development"`
- `preview`: internal APK, `channel: "preview"`
- `staging`: internal APK with `autoIncrement: true`, `channel: "staging"`
- `production`: direct-distribution APK with `autoIncrement: true`, `channel: "production"`
- `production-aab`: Play Store App Bundle (`app-bundle`), `channel: "production"`

---

## 4. GitHub Actions Workflows (`.github/workflows/`)
1. **[ci.yml](.github/workflows/ci.yml)**: Runs on PRs and pushes to `develop`, `staging`, `main`:
   - Guards against tracked `.env` secrets
   - Runs `npm ci`
   - Runs `backend` TypeScript check & build
   - Runs `mobile` TypeScript check & unit tests (`npm --workspace=mobile test`)
   - Validates `expo config`, `eas.json` channels, `expo export --platform android`, and `expo export --platform web` + `app-version.json`
2. **[release-staging.yml](.github/workflows/release-staging.yml)**: Manual `workflow_dispatch` on `develop` or `staging` to publish an OTA update (`staging` branch) or build a `staging` APK after CI passes.
3. **[release-ota-production.yml](.github/workflows/release-ota-production.yml)**: Manual `workflow_dispatch` strictly on `main`, protected by `environment: production` and explicit confirmation input (`PUBLISH_PRODUCTION_OTA`).
4. **[release-apk-production.yml](.github/workflows/release-apk-production.yml)**: Manual `workflow_dispatch` strictly on `main`, protected by `environment: production` and confirmation (`BUILD_PRODUCTION_ANDROID`), computing `sha256sum`, generating `app-version-manifest.json`, and creating a **Draft** GitHub Release.
5. **[release-web-production.yml](.github/workflows/release-web-production.yml)**: Automatically triggered after `TechStood CI` passes on an approved merge to `main` (or manual `workflow_dispatch` on `main` with `DEPLOY_WEB_PRODUCTION`), gated by `environment: production`. Exports Expo Web PWA into `backend/web-app/`, syncs changed bundles (`[skip ci]`), and invokes Render's Deploy Hook.

---

## 5. Required GitHub Secrets & Environments
Under **GitHub Repository -> Settings -> Secrets and variables -> Actions**:
- `EXPO_TOKEN` *(Required for EAS)*: Expo access token from `https://expo.dev/settings/access-tokens`.
- `EXPO_PUBLIC_SUPABASE_URL` *(Required)*: `https://tijglddlmatjzlyiaaqa.supabase.co`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` *(Required)*: Public Supabase anon/publishable key.
- `RENDER_DEPLOY_HOOK_URL` *(Recommended for CI-gated Web CD)*: Render Deploy Hook URL from Render Dashboard -> `techstood-edtech-api` -> **Settings -> Deploy Hook**.

Under **GitHub Repository -> Settings -> Environments**:
- Create an environment named **`production`** with **Required reviewers** enabled so production OTA and APK workflows require human approval before running.

---

## 6. Branching Strategy & Conventional Commits
- `develop` — active feature development and testing
- `staging` — pre-production QA (receives tested merges from `develop`)
- `main` — production-ready code only (receives approved PRs from `staging`)

Commit prefix conventions:
- `feat:` new user-facing features
- `fix:` bug fixes
- `ci:` GitHub Actions / build pipeline changes
- `chore:` dependency or config updates
- `docs:` documentation updates

---

## 7. Daily Development Workflow
1. Branch off `develop`:
   ```powershell
   git checkout develop
   git pull origin develop
   git checkout -b feat/my-change
   ```
2. Commit & push PR targeting `develop` (triggers `ci.yml`).
3. Verify locally with `npm --workspace=mobile run typecheck` and `npm --workspace=mobile test`.

---

## 8. Staging Release Workflow
1. Merge `develop` -> `staging` via PR (`ci.yml` runs automatically).
2. In GitHub Actions, trigger **TechStood Staging Release**:
   - Choose `ota` for JS/UI-only updates (publishes to `staging` channel).
   - Choose `apk` if native code/permissions/`app.json` changed.
3. Or publish staging OTA locally:
   ```powershell
   cd d:\TechStood\mobile
   npx eas-cli update --branch staging --message "Staging QA build" --non-interactive
   ```

---

## 9. Production OTA Publishing Commands
Only use OTA updates when native dependencies, `app.json` permissions, and `version` (`runtimeVersion`) have **NOT** changed:

**Recommended (via GitHub Actions):**
Run **TechStood Production OTA Release** on `main`, enter release notes, and type `PUBLISH_PRODUCTION_OTA`.

**Manual CLI (after explicit production approval):**
```powershell
cd d:\TechStood\mobile
npx eas-cli update --branch production --message "Describe user-facing fixes" --non-interactive
```

---

## 10. Production Android APK & AAB Generation Commands
Run whenever native dependencies, `app.json` permissions, icons, or `version` change:
```powershell
cd d:\TechStood\mobile

# Direct-install Production APK
npx eas-cli build --platform android --profile production --non-interactive

# Google Play Store App Bundle (optional future store release)
npx eas-cli build --platform android --profile production-aab --non-interactive
```

Also create an annotated Git tag on `main`:
```powershell
git tag -a v1.0.0-b1 -m "Production Android release v1.0.0 build 1"
git push origin v1.0.0-b1
```

---

## 11. APK Checksum Generation (SHA-256)
- GitHub Actions (`release-apk-production.yml`) calculates SHA-256 automatically using `sha256sum` and writes it into `app-version-manifest.json`.
- Locally on Windows PowerShell:
  ```powershell
  Get-FileHash .\techstood-release.apk -Algorithm SHA256
  ```
- Locally on macOS/Linux:
  ```bash
  shasum -a 256 techstood-release.apk
  ```

---

## 12. APK Distribution Process (`app-version.json`)
Remote version metadata is served via HTTPS at `https://techstood.onrender.com/app-version.json` (sourced from [mobile/public/app-version.json](mobile/public/app-version.json) and synced into `backend/web-app/app-version.json` on Web export):
```json
{
  "packageId": "com.techstood.edtech",
  "latestVersion": "1.1.0",
  "latestBuildNumber": 2,
  "minimumSupportedVersion": "1.0.0",
  "minimumSupportedBuildNumber": 1,
  "updateRequired": false,
  "releaseNotes": "Added new classroom enhancements and Android SDK updates.",
  "apkDownloadUrl": "https://expo.dev/artifacts/eas/...",
  "sha256Checksum": "<64-char-hex-sha256>"
}
```
The in-app updater ([mobile/lib/apkUpdater.ts](mobile/lib/apkUpdater.ts)) strictly validates:
1. HTTPS URL & trusted host (`expo.dev`, `artifacts.expo.dev`, `techstood.onrender.com`, `github.com`, `objects.githubusercontent.com`)
2. `packageId === "com.techstood.edtech"`
3. SHA-256 byte-for-byte digest match via `expo-crypto` before launching Android's PackageInstaller.

---

## 13. Mandatory Update Configuration
- **Mandatory OTA Update:** Prefix the EAS update message with `[mandatory]` (or toggle `mandatory: true` in `release-ota-production.yml`). [mobile/lib/otaUpdates.ts](mobile/lib/otaUpdates.ts) detects this and renders a blocking modal without a **Later** button.
- **Mandatory Native APK Update:** Set `"updateRequired": true` OR raise `"minimumSupportedVersion"` / `"minimumSupportedBuildNumber"` above old installs inside `app-version.json`.

---

## 14. Runtime Version Management
- `runtimeVersion.policy` is `"appVersion"` (tied to `expo.version`, e.g., `"1.0.0"`).
- JS-only releases keep `"version": "1.0.0"` so OTA updates deliver to every v1.0.0 APK cleanly.
- Native dependency/permission changes MUST bump `expo.version` (e.g., `"1.1.0"`) and `android.versionCode` (`eas.json` `autoIncrement: true` increments remote build numbers automatically), isolating older APKs from incompatible JS bundles.

---

## 15. Rollback & Crash Recovery Procedures
1. **Automatic Client Crash Recovery:** `expo-updates` tracks failed JS bundle launches and automatically rolls back to the last working/embedded bundle on crash loops. Diagnostics (`isEmergencyLaunch`) are visible under **Settings & Permissions -> App Version & Updates**.
2. **Instant Rollback to Embedded Binary Bundle:**
   ```powershell
   cd d:\TechStood\mobile
   npx eas-cli update:rollback --branch production --non-interactive
   ```
   *(Users automatically pull the rollback directive via `checkResult.isRollBackToEmbedded` in `otaUpdates.ts`.)*
3. **Republish a Previous Good Update Group:**
   ```powershell
   cd d:\TechStood\mobile
   npx eas-cli update:list --branch production
   npx eas-cli update:republish --group <GOOD_GROUP_ID> --destination-branch production
   ```

---

## 16. Troubleshooting
- **"OTA updates disabled in dev mode":** Normal in Expo Dev Client (`__DEV__ === true`). Test OTA using `preview`, `staging`, or `production` APK builds.
- **"Enable Allow from this source":** On Android 8+, Android requires the user to toggle *Install unknown apps* once for TechStood before `IntentLauncher` installs a downloaded APK.
- **"SHA-256 checksum does not match":** Re-compute the `.apk` hash after download from EAS/GitHub and verify there are no whitespace typos in `app-version.json`.
- **Android Metro export fails in CI:** Verify `EXPO_PUBLIC_*` placeholders exist in the CI job step and check [mobile/metro.config.js](mobile/metro.config.js).

---

## 17. Testing Instructions
```powershell
# Typechecks + backend build
npm --workspace=backend run typecheck
npm --workspace=backend run build
npm --workspace=mobile run typecheck

# Unit tests for version comparison, trusted HTTPS URLs & package validation
npm --workspace=mobile test

# Expo configuration & bundle verification
cd d:\TechStood\mobile
npx expo config --type public
npx expo export --platform android --output-dir .tmp-verify --clear
```

---

## 18. First-Time APK Replacement Requirement
Because `expo-updates`, `expo-application`, `expo-intent-launcher`, `expo-crypto`, `updates.url`, `runtimeVersion`, and `REQUEST_INSTALL_PACKAGES` are native additions that were not compiled into previous APKs:
- **Existing Android installs (such as build `b96952b6` and earlier) CANNOT receive OTA updates until users install one new APK built after these changes (`staging` / `production`).**
- Once users install that new APK (`runtimeVersion: 1.0.0`), all subsequent JS/UI releases on matching `1.0.0` ship Over-The-Air automatically without APK downloads.

---

## 19. Web Deployment & Render PWA CI/CD Architecture
- **Production Service (`render.yaml`):**
  - Render Service Name: `techstood-edtech-api` (`https://techstood.onrender.com`)
  - Runtime & Plan: Node Web Service (`plan: free`, `rootDir: backend`)
  - Build Command: `npm install --include=dev && npm run build` (compiles TypeScript API only — Metro Web bundling stays in GitHub Actions / local workstation to avoid 512 MB Free Tier OOM crashes)
  - Start Command: `npm start` (`node dist/index.js`)
  - Health Check: `/health`
- **How Express Serves Both Backend APIs & Web PWA ([backend/src/index.ts](backend/src/index.ts)):**
  - API routes (`/health`, `/api/auth`, `/api/livekit`, `/api/videos`, `/api/payments`) always execute first.
  - Static Web PWA files are served from `backend/web-app/` with strict caching rules:
    - `/index.html`, `/sw.js`, `/manifest.webmanifest`, `/app-version.json`: `Cache-Control: no-store, no-cache, must-revalidate` so Cloudflare/browsers never serve stale HTML or stale native APK version manifests.
    - `/_expo/static/*` & `/assets/*` (content-hashed files): `Cache-Control: public, max-age=31536000, immutable` for instant Desktop loads.
    - Missing static files with extensions (`.json`, `.js`, `.css`, `.png`) or `/_expo/*` paths return HTTP `404` rather than falling back to `index.html`.
- **Service Worker Reliability ([mobile/public/sw.js](mobile/public/sw.js) & [mobile/lib/pwa.ts](mobile/lib/pwa.ts)):**
  - Registers `/sw.js` with `updateViaCache: 'none'` and calls `registration.update()` when the tab regains focus.
  - Excludes `/api/*`, `/health`, `/app-version.json`, and external origins from caching; uses network-first (`no-store`) for HTML navigations and cache-first for content-hashed bundles.
  - Auto-reloads once on `controllerchange` when a new service worker replaces an existing active worker.
- **Local Web Build & Smoke Verification:**
  ```powershell
  # 1. Export Web PWA into backend/web-app
  npm run build:web

  # 2. Build Express backend
  npm --workspace=backend run build

  # 3. Start locally on a test port and verify HTTP status & headers
  cd d:\TechStood\backend
  $env:PORT=4012; node dist/index.js
  ```
- **Render Auto-Deploy vs CI-Gated Hook:**
  - Render currently auto-deploys commits pushed to `main`.
  - For strict CI-gated Web deployments: in Render Dashboard -> `techstood-edtech-api` -> **Settings**, set **Auto-Deploy** to **No**, copy your **Deploy Hook** URL into GitHub Secret `RENDER_DEPLOY_HOOK_URL`, and let [release-web-production.yml](.github/workflows/release-web-production.yml) export `backend/web-app/` and deploy to Render only after `TechStood CI` passes and `production` environment approval is granted.


