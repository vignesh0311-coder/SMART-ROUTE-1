# SmartRoute — IoT-Based Emergency Route Clearance System for Ambulances

**Institution:** J.N.N Institute of Engineering  
**Team:** Wander X  
**Project Type:** Practical Engineering Web Application + Modular IoT Integration Layer  

---

## 1. Project Overview

SmartRoute coordinates ambulance verification, GPS-based corridor routing, and traffic-junction alert notifications so intersection controllers and marshals receive timely advance warning with deterministic signal-safety interlocks.

### Core Capabilities
- **Role-Based Access Control (RBAC):** Separate workflows and server-side guards for `super_admin`, `office_team`, and `ambulance_operator`.
- **Secure First-Run Setup:** Initial Super Admin creation via `/setup` or `npm run create-admin` (no hardcoded production administrator passwords).
- **Ambulance Verification Workflow:** Duplicate-checked vehicle registration, optional supporting document upload (PDF/PNG/JPG), and administrator approval/rejection/activation controls with audit logging.
- **OpenStreetMap + Leaflet Routing:** Selects destination hospitals, captures browser GPS (with manual corridor presets for indoor testing), calculates routes via OSRM (with local corridor distance fallback if offline), and identifies junctions along the route.
- **Safe Signal-Control Design:** Every junction alert computes a conflict-aware safety interlock plan (`3s Amber -> 2s All-Red Interlock -> 4s Pedestrian Clearance -> Corridor Advisory -> 45s Fail-Safe Revert`). Physical traffic-light relays remain locked until authorized municipal hardware integration.
- **IoT / ESP32 Integration & Simulator:** Modular device registry, hashed token authentication, heartbeat/poll/ACK APIs, reference ESP32 sketch (`iot-esp32/smartroute_junction_esp32.ino`), and an explicit local simulation mode.
- **Emergency History & CSV Reports:** Filterable journey logs with expandable junction alert timelines and CSV export.

---

## 2. Technology Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons
- **Maps:** OpenStreetMap + Leaflet (`leaflet`, `react-leaflet`) + OSRM routing API (with offline corridor fallback)
- **Backend:** Node.js + Express + TypeScript (`tsx`)
- **Database:** Built-in Node.js SQLite (`node:sqlite` `DatabaseSync`) for local development; PostgreSQL/Supabase schema provided in `supabase/schema.sql`
- **Security:** `crypto.scrypt` password hashing with per-user salts, HMAC-SHA256 signed `HttpOnly` session cookies, Zod input validation, Helmet headers, Multer upload validation, and audit logging

---

## 3. Installation Instructions

**Prerequisites:** Node.js `v22+` (tested on `v26.14.0`) and `npm`.

```bash
cd smartroute
npm install
```

---

## 4. Environment Variable Setup

Copy `.env.example` to `.env` and configure values:

```bash
cp .env.example .env
```

| Variable | Description | Default / Example |
|---|---|---|
| `PORT` | Express API port | `4000` |
| `NODE_ENV` | `development` or `production` | `development` |
| `SESSION_SECRET` | Random 64-char hex secret for signing session cookies | Required in production |
| `DB_PROVIDER` | `sqlite` (default local mode) or `supabase` | `sqlite` |
| `SQLITE_PATH` | Path to local SQLite database file | `./data/smartroute.db` |
| `DEMO_MODE` | Shows demonstration banner and demo helpers when `true` | `true` (set `false` in prod) |
| `OSRM_BASE_URL` | OSRM routing endpoint | `https://router.project-osrm.org` |
| `CLIENT_ORIGIN` | Allowed frontend origin for CORS | `http://localhost:5173` |
| `SUPABASE_URL` | Optional Supabase project URL | Blank in local mode |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional Supabase service role key (backend only) | Blank in local mode |

---

## 5. Database Setup

### Option A: Local SQLite (Zero-Config Default)
On startup, `server/adapters/sqliteStore.ts` automatically creates `./data/smartroute.db`, initializes all tables, and seeds 6 reference hospitals and 10 reference traffic junctions across the North Chennai / Thiruvallur / Red Hills / Anna Nagar corridors.

### Option B: Supabase PostgreSQL + Vercel Serverless Deployment
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in Supabase and run the entire [supabase/schema.sql](supabase/schema.sql) script.
3. In **Vercel** -> Project Settings -> **Environment Variables**, set:
   - `NODE_ENV=production`
   - `SESSION_SECRET=<64-char random hex secret>`
   - `DB_PROVIDER=supabase`
   - `SUPABASE_URL=<your Supabase Project URL>`
   - `SUPABASE_SERVICE_ROLE_KEY=<your Supabase service_role secret key>`
   - `DEMO_MODE=true` (set `false` for non-demo production use)
   - `CLIENT_ORIGIN=https://<your-vercel-domain>.vercel.app`
4. Deploy to Vercel (`vercel.json` builds `dist/` and routes `/api/*` to `api/index.ts`).
5. Visit `https://<your-vercel-domain>.vercel.app/setup` to create the first Super Admin (or run `npm run seed:demo` locally with Supabase env vars in `.env` if you want demo accounts seeded into Supabase).

---

## 6. How to Run the Application

### Development Mode (API + Vite Frontend)
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000`

### Production Build & Start
```bash
npm run build
npm start
```

---

## 7. Initial Admin & Demo Account Setup

### Creating the First Super Admin (Standard / Production Flow)
1. Start the application with an empty `users` table.
2. Open `http://localhost:5173/setup` in your browser (or run `npm run create-admin` in the terminal).
3. Create your Super Admin credentials. Once the first Super Admin exists, `/setup` locks permanently (`403`).

### Seeding Local Demonstration Data
For quick project evaluation and full 10-step walkthrough testing:
```bash
npm run seed:demo
```
This creates clearly labeled **local demonstration accounts** (and 1 sample completed historical journey):
- **Super Admin:** `admin@smartroute.demo` / `DemoAdmin#2026`
- **Office Team:** `office@smartroute.demo` / `DemoOffice#2026`
- **Approved Ambulance (`TN-01-EM-1080`):** `amb101@smartroute.demo` / `DemoAmbulance#2026`
- **Pending Ambulance (`TN-20-AM-2044`):** `amb102@smartroute.demo` / `DemoAmbulance#2026`

*(Passwords can be overridden with `DEMO_ADMIN_PASSWORD`, `DEMO_OFFICE_PASSWORD`, and `DEMO_OPERATOR_PASSWORD` when running the seed script. `seed:demo` refuses to run in `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true`.)*

---

## 8. API Documentation

### Setup & Authentication
- `GET /api/setup/status` — Returns `{ needsSetup, demoMode }`
- `POST /api/setup/super-admin` — Creates initial Super Admin (locked once 1 exists)
- `POST /api/auth/login` — Authenticates user and sets `HttpOnly` signed session cookie
- `POST /api/auth/logout` — Clears session cookie
- `GET /api/auth/me` — Returns current authenticated user and ambulance status
- `POST /api/auth/register-ambulance` — Multipart form registration (creates `pending` ambulance)

### Administrator & Office Team (`/api/admin/*`)
- `GET /api/admin/stats` — Ambulance and emergency summary counts
- `GET /api/admin/ambulances?status=pending|approved|rejected` — List registrations
- `GET /api/admin/ambulances/:id/document` — Download uploaded verification document
- `POST /api/admin/ambulances/:id/approve` — Approve vehicle
- `POST /api/admin/ambulances/:id/reject` — Reject vehicle with required `reason`
- `POST /api/admin/ambulances/:id/toggle-active` — Activate/deactivate approved vehicle
- `GET /api/admin/office-users` / `POST /api/admin/office-users` — Manage Office Team (`super_admin` only)
- `GET /api/admin/audit-logs` — Immutable admin & emergency audit trail

### Emergency Workflow (`/api/hospitals`, `/api/emergencies/*`)
- `GET /api/hospitals` — List destination hospitals
- `POST /api/emergencies/calculate-route` — Compute route & matched junctions
- `POST /api/emergencies/start` — Create active journey & dispatch junction alerts
- `POST /api/emergencies/:id/pass-junction` — Clear passed junction & notify next junction
- `POST /api/emergencies/:id/gps-update` — Proximity auto-clear check when within 90m
- `POST /api/emergencies/:id/end` — Complete journey and clear remaining alerts
- `GET /api/emergencies/my` — Current operator's active journey and history
- `GET /api/emergencies` — Admin/Office filtered emergency list
- `GET /api/emergencies/export/csv` — Download CSV report

### IoT & Junction Monitoring (`/api/iot/*`)
- `GET /api/iot/stream` — Authenticated Server-Sent Events (SSE) live update stream
- `GET /api/iot/junctions` — All junctions with signal state, alert status, and hardware/sim badge
- `GET /api/iot/junctions/:id/safety-plan` — Conflict clearance & fail-safe interlock plan
- `GET /api/iot/devices` — Registered ESP32 device status (`super_admin` / `office_team`)
- `POST /api/iot/devices/:deviceId/provision-token` — Issue hardware token (`super_admin` only)
- `POST /api/iot/devices/:deviceId/set-simulated` — Return junction to simulation mode
- `POST /api/iot/esp32/heartbeat` — Hardware heartbeat (`X-Device-Id`, `X-Device-Token`)
- `GET /api/iot/esp32/alerts/poll` — Hardware alert polling (`X-Device-Id`, `X-Device-Token`)
- `POST /api/iot/esp32/ack` — Hardware acknowledgment (`X-Device-Id`, `X-Device-Token`)

---

## 9. ESP32 Hardware & MQTT Integration Instructions

1. Sign in as **Super Admin** -> open **Junction Monitor** -> **ESP32 Device Registry**.
2. Click **Provision Hardware Token** for a junction (e.g., `ESP32-JNC-001`) and copy the generated token.
3. Open `iot-esp32/smartroute_junction_esp32.ino` in Arduino IDE / PlatformIO, install `ArduinoJson`, and set `WIFI_SSID`, `WIFI_PASSWORD`, `SMARTROUTE_API_BASE`, `DEVICE_ID`, and `DEVICE_TOKEN`.
4. Flash to the ESP32. Once the device sends its first heartbeat, its status updates from `offline` to `online` (`hardware` mode).
5. **Optional MQTT Bridge Topic Schema:**
   - `smartroute/junctions/{deviceId}/alert` (Broker -> ESP32)
   - `smartroute/junctions/{deviceId}/ack` (ESP32 -> Broker)
   - `smartroute/junctions/{deviceId}/clear` (Broker -> ESP32)
   - `smartroute/junctions/{deviceId}/heartbeat` (ESP32 -> Broker)

---

## 10. Current Limitations

- **No Physical Signal Actuation:** Signal phase preemption operates in advisory/simulation mode (`hardwareControlEnabled = false`) and must not be wired directly to live municipal signal relays without certified controller hardware and regulatory approval.
- **Offline Routing Fallback:** If the public OSRM server is unreachable, the backend computes corridor distance and travel time using junction waypoints and a fixed 36 km/h urban estimate without live traffic telemetry.
- **Single-Instance Local Database:** Default SQLite mode is intended for single-server local/college demonstration; multi-instance cloud deployments should migrate to PostgreSQL/Supabase using `supabase/schema.sql`.
#   S M A R T - R O U T E - 1  
 