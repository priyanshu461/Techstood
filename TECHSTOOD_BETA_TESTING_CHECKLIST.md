# TechStood Controlled Beta Distribution & Testing Checklist

> **Branch Policy:** Audit fixes and beta documentation live on `develop`. `main` (`3d9cbcb`) remains unchanged, and nothing has been pushed, merged, deployed, or released publicly.

---

## 1. Exact Windows Beta Installer Artifact & Integrity

| Field | Verified Value |
| --- | --- |
| **Installer File Path** | `d:\TechStood\desktop\release\TechStood-Setup-1.0.0-x64.exe` |
| **Version / Architecture** | `1.0.0` / Windows `x64` NSIS Installer (`perMachine: false`, `oneClick: false`) |
| **Exact File Size** | `88,640,718` bytes |
| **SHA-256 Checksum** | `2CD87872676BE7A6CCD0E54378E5C68355578EA0BC070090ACA58F51BABDC323` |
| **Paired Updater Metadata** | `d:\TechStood\desktop\release\latest.yml` (`sha512: isWqbkV1PDX0TDOsuICxQdZh//ugMMXERf+vaXYtfdZdAm6PLFPg9oxF3ksCaEKalSLE5MMfSD5UOG42DU6fvw==`) & `TechStood-Setup-1.0.0-x64.exe.blockmap` |

Verify locally in PowerShell before distributing to beta testers:

```powershell
Get-FileHash "d:\TechStood\desktop\release\TechStood-Setup-1.0.0-x64.exe" -Algorithm SHA256
```

Confirm the printed hash equals `2CD87872676BE7A6CCD0E54378E5C68355578EA0BC070090ACA58F51BABDC323`.

---

## 2. Verification Boundary (What Is Already Verified vs. Interactive Beta QA)

- **Already Executed & Verified Automatically:**
  - TypeScript & unit tests across `desktop` (`3/3`), `backend`, and `mobile` (`4/4`).
  - Offline Electron `BrowserWindow` probe confirming `app://techstood/` loads bundled assets, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, zero PWA service worker registration, `localStorage` reload persistence, and zero leaked backend secrets in `app.asar` (`ASAR_LEAK_MATCHES=0`).
  - Unpacked executable launch check (`desktop\release\win-unpacked\TechStood.exe` stayed running cleanly).
- **NOT Yet Executed (Must Be Verified Manually During Controlled Beta):**
  - Interactive NSIS wizard install/uninstall click-through.
  - Live authenticated flows inside the installed Windows app (Login, Courses, VOD & LiveKit/Stealth YouTube playback, PDF Save As, Logout, Reinstall).
  - Live Windows auto-update download & `Restart and Install` from a higher version (`1.0.1`).
  - Physical Android device regression & EAS OTA/APK testing.

---

## 3. Windows Desktop Beta Testing Checklist

### A. Installation & First Launch
- [ ] Copy `TechStood-Setup-1.0.0-x64.exe` to a clean Windows 10/11 PC and verify its SHA-256 matches `2CD87872676BE7A6CCD0E54378E5C68355578EA0BC070090ACA58F51BABDC323`.
- [ ] Double-click the installer. *(Expected for unsigned beta build: Windows Defender SmartScreen displays **"Windows protected your PC / Unknown publisher"** -> click **More info** -> **Run anyway**.)*
- [ ] Walk through the NSIS wizard (confirm custom directory selection works and Desktop + Start Menu shortcuts are created with the TechStood icon).
- [ ] Launch **TechStood** from the Desktop shortcut and confirm the main desktop window opens cleanly without showing a Chrome browser bar or PWA prompt.

### B. Login & Session Persistence
- [ ] Sign in with a valid Student account (verify Supabase authentication succeeds against live project).
- [ ] Completely close TechStood (**File -> Exit TechStood** or window `X`) and relaunch it.
- [ ] Confirm the user remains signed in without needing to log in again (`userData` preserves session storage).
- [ ] Repeat login check with a Teacher account (verify **Faculty Studio** access) and Admin account (verify **Admin Control Panel** access).

### C. Courses, Navigation & External Link Isolation
- [ ] Open the Sidebar drawer and navigate across **Home**, **My Batches / All Courses**, **Notes**, **Profile**, and **Settings**.
- [ ] Open a published Course batch and check tabs (**Live**, **Recorded**, **PDF Notes**, **Tests**, **Doubts**, **Announcements**).
- [ ] Click an external support/social link (e.g. WhatsApp/Telegram/YouTube channel link) and verify it opens in the user's **default Windows browser**, while the Electron window remains strictly on `app://techstood/`.

### D. Video Playback & Screen Capture Protection
- [ ] Open a recorded lecture (`course/player`): verify playback starts, test Seek `+/- 10s`, Playback Speed (`1x`, `1.25x`, `1.5x`, `2x`), and confirm the floating `WatermarkOverlay` displays the signed-in user identity.
- [ ] If testing a **Stealth YouTube** VOD or live stream, confirm zero clickable YouTube external navigation/logo triggers inside the player viewport and custom playback controls work properly.
- [ ] If testing a **LiveKit** live session (`classroom/[sessionId]`), verify Teacher can start/end the stream, chat/polls update, and Windows `setContentProtection` protects the classroom/player window from screenshots/capture where supported by Windows display capture.

### E. PDF Saving & Native Windows Viewing
- [ ] Open a batch PDF note or tap download in **Notes** (`saveAndOpenPdf`).
- [ ] Confirm a native **Save TechStood Study PDF** Windows file dialog appears defaulting to the user's `Downloads` folder.
- [ ] Save the file and verify Windows opens the saved `.pdf` in the system's default PDF viewer cleanly (no blank screen or unhandled IPC error).

### F. Logout, Uninstall & Clean Reinstall
- [ ] Click **Logout** from Sidebar (`SidebarDrawer`) or Profile (`profile.tsx`) and confirm the app redirects cleanly back to Login.
- [ ] Quit the app, uninstall **TechStood** via **Windows Settings -> Installed apps** (or Control Panel), and confirm uninstallation succeeds and removes shortcuts.
- [ ] Re-run `TechStood-Setup-1.0.0-x64.exe`, launch TechStood, and confirm fresh installation starts cleanly and login works normally.

---

## 4. Safe Desktop Auto-Update Testing (Without Affecting Production)

Production desktop builds embed `desktop/release/win-unpacked/resources/app-update.yml`:
```yaml
owner: priyanshu461
repo: Techstood
provider: github
releaseType: draft
```
Because `electron-updater` checks GitHub `/releases/latest` on `priyanshu461/Techstood` (with `allowPrerelease = false`), **never** publish a test `v1.0.1` release as `Latest` on `priyanshu461/Techstood` once external users hold `v1.0.0`.

Use one of these isolated test procedures:

### Option A (Recommended): Isolated Sandbox Test Repository
1. Create a temporary private/public test GitHub repo (for example, `priyanshu461/techstood-desktop-update-test`) — keep this strictly separate from `priyanshu461/Techstood`.
2. On a temporary local scratch branch (do **not** merge into `develop` or `main`), point `desktop/electron-builder.yml` `publish:` to `techstood-desktop-update-test`.
3. Build a `1.0.0` test installer (`npm --prefix desktop run dist:win`), install it on the test Windows PC, and sign in.
4. Bump `desktop/package.json` `"version"` to `1.0.1` locally and build again (`npm --prefix desktop run dist:win`).
5. On `techstood-desktop-update-test`, create and **Publish** GitHub Release `v1.0.1` uploading:
   - `TechStood-Setup-1.0.1-x64.exe`
   - `TechStood-Setup-1.0.1-x64.exe.blockmap`
   - `latest.yml`
6. On the Windows test machine running `1.0.0`:
   - Relaunch (triggers non-blocking check after ~3.5s) or click **Settings -> Check for Updates** / **Help -> Check for Desktop Updates**.
   - Verify background download progress updates cleanly.
   - Verify clicking **Later** dismisses the prompt without interrupting the session and does **not** nag again on download ticks, then verify **Restart and Install** applies `1.0.1` cleanly while keeping the Supabase login session intact.
   - Also test offline/failure handling (disconnect Wi-Fi mid-check or during download) and confirm the **Retry Update** button displays a clear error without crashing or logging the user out.
7. Delete the temporary local scratch branch when done.

### Option B (Pre-Public Closed Beta Only): Before Any Public Release Exists
Only if **zero public users** have `v1.0.0` installed and `priyanshu461/Techstood` has no public Desktop release yet:
1. Install `TechStood-Setup-1.0.0-x64.exe` on your test PC and sign in.
2. Temporarily build `1.0.1` locally on a throwaway scratch branch, upload `.exe`, `.blockmap`, and `latest.yml` to a temporary release `v1.0.1` marked **Latest** on `priyanshu461/Techstood`, verify the upgrade from `1.0.0 -> 1.0.1` end-to-end, and immediately delete the temporary `v1.0.1` test tag/release once finished.

---

## 5. Android APK Regression & OTA Testing Checklist

Before cutting a production Android release on `main`, validate on a physical Android device using the `staging` channel (`eas.json` profile `staging`, API/OTA endpoints verified):

1. **Trigger Staging Build (from `develop` or `staging`, once `EXPO_TOKEN` is set):**
   - Run workflow **TechStood Staging Release (OTA or APK)** (`.github/workflows/release-staging.yml`) with `release_type = apk`, OR locally in `mobile/`:
     `npx eas-cli build --platform android --profile staging`
2. **Install Staging APK & Regression Test:**
   - [ ] Install on Android 10–15 physical device and confirm app icon, splash screen, permissions (Camera/Mic/Photos/Notifications), Login/Signup, Batches, LiveKit classroom stage/chat/polls, Stealth YouTube/MP4 VOD (`expo-screen-capture` screenshot block), and PDF Notes download/share all work cleanly.
3. **Test EAS OTA Updates (`staging` branch):**
   - [ ] Publish an optional OTA message via `release-staging.yml` (`release_type = ota`, message `"Staging optional OTA test"`): confirm banner/modal shows **Update Now** and **Later**, and tapping **Update Now** reloads the app preserving login.
   - [ ] Publish a mandatory OTA message (`"[mandatory] Critical staging test"`): confirm blocking update prompt forces update and handles offline retry cleanly.
4. **Verify Native APK Updater Separation:**
   - [ ] Confirm `https://techstood.onrender.com/app-version.json` returns `packageId: "com.techstood.edtech"` and tests correctly when `latestBuildNumber` or `minimumSupportedBuildNumber` exceeds the installed `versionCode` (`1`).

---

## 6. Missing GitHub Secrets & Environment Configuration Checklist

Configure the following in **GitHub Repository -> Settings** before running CI/CD release workflows on GitHub:

### GitHub Environments (`Settings -> Environments`)
- [ ] **`staging`** environment created (used by `release-desktop-windows.yml`).
- [ ] **`production`** environment created with **Required reviewers** enabled (used by `release-web-production.yml`, `release-ota-production.yml`, `release-apk-production.yml`, and `release-desktop-windows.yml`).

### GitHub Actions Secrets (`Settings -> Secrets and variables -> Actions`)
| Secret Name | Used By Workflow(s) | Status / Action Required |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | `release-staging.yml`, `release-ota-production.yml`, `release-web-production.yml`, `release-desktop-windows.yml` | Set to `https://tijglddlmatjzlyiaaqa.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Same 4 workflows above | Set to public Supabase anon key from `mobile/.env` |
| `EXPO_TOKEN` | `release-staging.yml`, `release-ota-production.yml`, `release-apk-production.yml` | Generate Expo robot/personal access token (`expo.dev`) for EAS CLI |
| `RENDER_DEPLOY_HOOK_URL` | `release-web-production.yml` | Obtain from Render Service Settings -> Deploy Hook URL (and disable Render Auto-Deploy for strict CI gating) |
| `WINDOWS_CSC_LINK` | `release-desktop-windows.yml` | Optional for beta; **required** before public Windows release (base64-encoded OV/EV `.pfx` code-signing cert to eliminate SmartScreen warnings) |
| `WINDOWS_CSC_KEY_PASSWORD` | `release-desktop-windows.yml` | Password for `WINDOWS_CSC_LINK` certificate |

### Render & `app-version.json` Follow-ups
- [ ] Verify Render backend (`techstood-edtech-api`) holds all server secrets from `render.yaml` (`SUPABASE_*`, `LIVEKIT_*`, `RAZORPAY_*`).
- [ ] Populate `"sha256Checksum"` in `mobile/public/app-version.json` once the first authorized CI production Android APK artifact is built (`app-version-manifest.json`).
