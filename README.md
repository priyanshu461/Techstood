# TechStood — EdTech Live & Recorded Learning Platform

Production-grade full-stack EdTech monorepo built with **React Native (Expo SDK 52+, TypeScript, NativeWind, Expo Router)**, **Node.js (Express + TypeScript)**, **Supabase** (PostgreSQL + Auth + Storage + Realtime), **LiveKit** (scalable Stage/Audience two-way live classes), **`expo-video`** (signed Supabase Storage VOD with speed controls), **Razorpay** (with automatic Mock/Test checkout fallback), and **`expo-screen-capture`** + dynamic floating user watermarks.

---

## Monorepo Structure

```text
TechStood/
├── backend/                     # Node.js + Express + TypeScript API
│   ├── src/
│   │   ├── config/              # env.ts, supabase.ts, livekit.ts, razorpay.ts
│   │   ├── middleware/          # auth.ts (Supabase JWT + RBAC guards)
│   │   └── routes/              # auth.routes.ts, livekit.routes.ts, video.routes.ts, payment.routes.ts
│   ├── .env.example
│   └── package.json
├── mobile/                      # React Native (Expo SDK 52+) App
│   ├── app/                     # Expo Router screens ((auth), (tabs), classroom, course, studio)
│   ├── components/              # StageGrid, RaiseHandSheet, LivePollCard, WatermarkOverlay
│   ├── lib/                     # supabase.ts, api.ts, notesStorage.ts
│   ├── store/                   # useAuthStore.ts (Zustand)
│   ├── .env.example
│   └── package.json
└── supabase/
    └── migrations/
        ├── 20261211000001_initial_schema.sql
        └── 20261212000001_livekit_and_course_videos.sql
```

---

## 1. Supabase Setup

1. Open your Supabase project SQL Editor (`https://supabase.com/dashboard/project/tijglddlmatjzlyiaaqa/sql/new`) and run **`supabase/setup_all.sql`** (unified idempotent script), or apply each file in `supabase/migrations/` in chronological order:
   - `supabase/migrations/20261211000001_initial_schema.sql`
   - `supabase/migrations/20261212000001_livekit_and_course_videos.sql`
   - `supabase/migrations/20261213000001_enterprise_hierarchy_notifications_attendance.sql`
   - `supabase/migrations/20261214000001_pro_edtech_youtube_tests_doubts_coupons.sql`
2. Go to **Project Settings → API** and copy:
   - `Project URL`
   - `anon` (`public`) key
   - `service_role` key *(backend only — never put in `/mobile`)*
3. Verify schema & buckets from the backend workspace:
   ```bash
   npm --workspace=backend run setup:supabase
   ```

---

## 2. Environment Variables

### Backend (`backend/.env`)
Copy `backend/.env.example` to `backend/.env`:

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `PORT` | Yes (`4000`) | Express API server port |
| `NODE_ENV` | Yes (`development`) | Runtime mode |
| `ALLOWED_ORIGINS` | Optional | Comma-separated CORS allowlist |
| `ALLOW_TEST_ROLE_SWITCH` | Dev only (`true`) | Enables Profile role switcher (`student` / `teacher` / `admin`) |
| `SUPABASE_URL` | Yes | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (bypasses RLS for server actions) |
| `SUPABASE_ANON_KEY` | Yes | Supabase anon key |
| `LIVEKIT_URL` | For live classes | LiveKit WebSocket URL (`wss://...livekit.cloud`) |
| `LIVEKIT_API_KEY` | For live classes | LiveKit API key |
| `LIVEKIT_API_SECRET` | For live classes | LiveKit API secret |
| `RAZORPAY_KEY_ID` | Optional | Leave blank to use Mock/Test Checkout fallback |
| `RAZORPAY_KEY_SECRET` | Optional | Razorpay secret for signature verification |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | Razorpay webhook HMAC verification secret |

### Mobile (`mobile/.env`)
Copy `mobile/.env.example` to `mobile/.env`:

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `EXPO_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase public `anon` key |
| `EXPO_PUBLIC_API_URL` | Yes | Backend URL. Use `http://<YOUR_PC_LAN_IP>:4000` on a physical phone |
| `EXPO_PUBLIC_RAZORPAY_KEY_ID` | Optional | Leave blank for Mock/Test Checkout fallback |

> **Physical Device Networking Note:** Your Android phone cannot reach `http://localhost:4000` on your PC. Find your PC's Wi-Fi IPv4 address on Windows with `ipconfig` (e.g. `192.168.1.15`) and set `EXPO_PUBLIC_API_URL=http://192.168.1.15:4000` in `mobile/.env`.

---

## 3. Install Dependencies

From the monorepo root (`d:\TechStood`):

```bash
npm install
```

Verify TypeScript compilation across both workspaces:

```bash
npm --workspace=backend run typecheck
npm --workspace=mobile run typecheck
```

---

## 4. Run the Backend API Server

```bash
cd backend
npm run dev
```

For production build + run:

```bash
cd backend
npm run build
npm start
```

Health check endpoint: `GET http://localhost:4000/health`

---

## 5. Build & Install the Android Development APK on a Physical Device

Because this app uses native modules (`@livekit/react-native`, `@livekit/react-native-webrtc`, `react-native-razorpay`, `expo-screen-capture`, `expo-video`), you need an **Expo Development Build APK** rather than standard Expo Go.

### Option A: Local Android Build & Direct USB Install (Requires Android Studio / SDK & JDK 17)

1. Enable **Developer Options** and **USB Debugging** on your Android phone and connect via USB.
2. Verify ADB sees your device:
   ```bash
   adb devices
   ```
3. Generate native Android project & build + install the Dev Client APK directly onto your phone:
   ```bash
   cd mobile
   npx expo prebuild --platform android
   npx expo run:android --device
   ```
4. Start Metro for the Dev Client (if not already running):
   ```bash
   cd mobile
   npx expo start --dev-client
   ```

### Option B: Cloud Build APK via EAS Build (No local Android Studio required)

1. Install EAS CLI and log in:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. Configure EAS in `mobile/` (if `eas.json` is not yet created):
   ```bash
   cd mobile
   eas build:configure
   ```
   Ensure `eas.json` has a `development` profile producing an APK:
   ```json
   {
     "build": {
       "development": {
         "developmentClient": true,
         "distribution": "internal",
         "android": {
           "buildType": "apk"
         }
       }
     }
   }
   ```
3. Build the Android Development APK:
   ```bash
   cd mobile
   eas build --platform android --profile development
   ```
4. Download the `.apk` from the EAS build link (or QR code) onto your Android phone, or install via ADB:
   ```bash
   adb install path/to/techstood-dev-client.apk
   ```
5. Start the local Metro bundler and open the installed **TechStood Learning** app on your phone:
   ```bash
   cd mobile
   npx expo start --dev-client
   ```
