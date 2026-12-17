# TechStood Windows Desktop Application Guide (Electron)

## 1. Desktop Architecture
TechStood's Windows Desktop Application is an independently installable Electron (`^35.2.0`) desktop executable (`TechStood-Setup-<version>-x64.exe`), **not** a browser shortcut or PWA:
- **Reuses Core App:** Bundles the compiled Expo Web application (`backend/web-app/` -> `desktop/web-dist/`) directly inside the Electron ASAR package (`desktop/src/main.ts`) and loads it over a secure custom protocol (`app://techstood/`).
- **Single Backend & Supabase Integration:** Connects directly to Supabase Auth/PostgreSQL/Storage/Realtime and `https://techstood.onrender.com`, sharing the exact same user accounts, roles (`student`, `teacher`, `admin`), live classrooms, recorded lectures, mock tests, coupons, and notifications as the Android app.
- **Desktop vs Android Capability Matrix:**
  - Supported on Windows: Full Auth, Admin Console, Banner & Site Settings management, Faculty Studio (Stealth YouTube Live & VOD, Mock Tests, Attendance, Notices, Doubts), Student Marketplace, Recorded Player (Supabase MP4 & Stealth YouTube + Watermark), Offline/Desktop PDF Save & Viewer, Mock Tests, and Windows `setContentProtection`.
  - Android-only Native Features: Interactive `@livekit/react-native` two-way camera/mic stage (desktop shows a clear notice for LiveKit rooms while Stealth YouTube Live runs natively), native Razorpay mobile SDK (`course/[courseId].tsx` falls back safely), and Android `expo-updates` OTA.

---

## 2. Electron Setup & Key Files
- **[desktop/package.json](desktop/package.json):** Standalone Electron dependencies (`electron`, `electron-builder`, `electron-updater`, `png-to-ico`, `typescript`, `tsx`) isolated from `mobile/` so Android EAS builds stay lean.
- **[desktop/src/main.ts](desktop/src/main.ts):** Single-instance Windows window (`minWidth: 1024`, `minHeight: 680`), persisted window bounds, native Windows Menu (`File`, `View`, `Help`), custom `app://techstood/` protocol handler, offline/error fallback page ([desktop/assets/error.html](desktop/assets/error.html)), native Windows Save/Open PDF dialog, and Windows `setContentProtection`.
- **[desktop/src/preload.ts](desktop/src/preload.ts):** Strict `contextBridge` API (`window.techstoodDesktop`) consumed safely by [mobile/lib/desktopBridge.ts](mobile/lib/desktopBridge.ts).
- **[desktop/src/updater.ts](desktop/src/updater.ts):** Official `electron-updater` integration emitting download progress and `downloaded` state to [mobile/components/UpdatePromptModal.tsx](mobile/components/UpdatePromptModal.tsx).
- **[desktop/electron-builder.yml](desktop/electron-builder.yml):** NSIS Windows `.exe` installer config (`TechStood-Setup-<version>-x64.exe`), desktop & Start Menu shortcuts, official TechStood `.ico` icon generated from [mobile/assets/icon.png](mobile/assets/icon.png), and GitHub Draft release publisher metadata.

---

## 3. Security Configuration ([desktop/src/security.ts](desktop/src/security.ts))
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`.
- **Content Security Policy:** Applied via `webRequest.onHeadersReceived` on `app://techstood/*` restricting scripts/objects and permitting only Supabase, Render API (`techstood.onrender.com`), LiveKit Cloud, and YouTube iframe embeds.
- **Navigation & Path Guards:**
  - `will-navigate` restricts in-window navigation strictly to `app://techstood`.
  - `setWindowOpenHandler` opens only allowlisted HTTPS/`mailto:` links in the OS default browser.
  - `resolveSafeWebAssetPath` blocks directory traversal outside `web-dist`.

---

## 4. Development & Build Commands
```powershell
# 1. Install desktop dependencies (first time or after changes)
cd d:\TechStood\desktop
npm install

# 2. Export latest Expo Web bundle from repository root (if mobile UI changed)
cd d:\TechStood
npm run build:web

# 3. Typecheck & run Electron security unit tests
cd d:\TechStood\desktop
npm run typecheck
npm test

# 4. Launch TechStood Desktop locally in Electron
npm run dev

# 5. Build unpackaged Windows app + full NSIS .exe Installer (output: desktop/release/)
npm run dist:win
```

Generated artifacts in `d:\TechStood\desktop\release\`:
- `TechStood-Setup-1.0.0-x64.exe` (NSIS installer with Desktop & Start Menu shortcuts)
- `TechStood-Setup-1.0.0-x64.exe.blockmap` (differential update map)
- `latest.yml` (`electron-updater` release metadata + SHA-512)

---

## 5. Desktop Auto-Update & Release Management
- **Separate from Android:** Android uses `expo-updates` (OTA) + APK updates; Windows uses `electron-updater` + NSIS `.exe` releases from GitHub Releases (`priyanshu461/Techstood`).
- **Update UX:** Checks non-blockingly 3.5 seconds after startup (and manually from **Settings & Permissions -> Check for Updates** or Menu **Help -> Check for Desktop Updates**). Downloads updates in the background, prompts the user with **Restart and Install** and **Later** (never silently force-restarts), and preserves `userData` (window state & Supabase session).
- **Automated CI/CD ([.github/workflows/release-desktop-windows.yml](.github/workflows/release-desktop-windows.yml)):**
  - Trigger manually via `workflow_dispatch` on `staging` (`staging`/`develop`) or `production` (`main` + `RELEASE_WINDOWS_DESKTOP` confirmation + `production` GitHub environment approval).
  - Exports Expo web build, builds NSIS `.exe`, computes `SHA256SUMS.txt`, uploads workflow artifacts, and creates a **Draft** GitHub Release (`draft: true`) for human review before publishing.
- **Rollback:** To roll back a bad Windows release, mark the buggy GitHub Release as Draft/Deleted and set the previous good GitHub Release as `Latest`.

---

## 6. Testing & Verification Checklist
- Run `npm --prefix desktop run typecheck` and `npm --prefix desktop run test`.
- Run `npm --prefix desktop run dist:win` to generate `TechStood-Setup-<version>-x64.exe` and `latest.yml`.
- Install `TechStood-Setup-1.0.0-x64.exe` on Windows 10/11, verify Start Menu & Desktop icon launch, sign in with Supabase, navigate Admin/Teacher/Student views, download & open a PDF note (verifies native Windows Save dialog), and click **Help -> Check for Desktop Updates**.

---

## 7. Remaining Manual Requirements
- **Windows Code Signing Certificate (Recommended before public release):** Configure `WINDOWS_CSC_LINK` (base64 `.pfx`) and `WINDOWS_CSC_KEY_PASSWORD` in GitHub Secrets so Windows SmartScreen does not show an "Unknown Publisher" warning on end-user PCs.
- **GitHub Secrets & Environments:** Ensure `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `staging` / `production` environments are configured in GitHub Settings.
- **Publishing a Desktop Release:** Open GitHub -> **Releases**, inspect the **Draft** release uploaded by `release-desktop-windows.yml`, and click **Publish release** when ready for `electron-updater` clients to pick it up.
