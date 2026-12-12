![Fundi-Sena Logo](./public/sena-logo.png)

# Fundi-Sena — Kenya 2D/3D BIM & House Construction Cost Estimator

**Fundi-Sena** is an interactive 2D CAD, 3D BIM, and Quantity Surveying (QS) studio engineered specifically for **Kenyan residential construction**. Draft metric floor plans, inspect structural rebar and 7-stage build phasing in real time, verify compliance against the **Kenya National Building Code (2024 NCA)**, and generate **IQSK Standard Method of Measurement (SMM)** materials-only Bills of Quantities (BoQ) priced in **Kenyan Shillings (KES)**.

---

## Key Features

### 1. Kenya National Building Code (2024 NCA) & IQSK SMM Materials-Only BoQ (KES)
- **Live Compliance Audits:** Automated checks for minimum habitable room dimensions, ceiling heights, plot setbacks (1.5 m boundary clearance), plot coverage, and structural sizing aligned with the **2024 National Building Code (NCA)**.
- **Materials-Only BoQ (KES):** Full **IQSK SMM** elemental breakdown covering Substructure, Superstructure Walling, Roofing, Doors & Windows, Internal & External Finishes, and Services/Provisional allowances — with CSV export (`fundi-sena-boq-*.csv`), JSON project save/load (`fundi-sena-project-*.json`), and print-ready A4 BoQ reports.

### 2. Interactive 2D Metric Floor-Plan CAD Drafter Synced Live to Three.js 3D BIM
- Draw, resize, reposition, and partition rooms on a metric drafting grid (`0.25 m` minor / `1.0 m` major) with live exterior dimension callouts, North arrow, door swings, window glazing, and setback boundary indicators.
- Every 2D CAD edit updates the **Three.js / React Three Fiber 3D BIM** viewport and BoQ quantities instantaneously.

### 3. Editable KES Material Unit Prices & Engineer Quantity Override Lab
- **Editable Price Sheet:** Adjust live Kenyan market unit rates in KES (machine-cut quarry stones, cement bags, ballast, river sand, D8/D10/D12 ribbed steel rebar, MABATI iron sheets, timber trusses, tiles, paint, and more) with instant cost recalculation.
- **Engineer Quantity Override Lab:** Override calculated material quantities, wastage factors, or elemental allowances directly for site-specific engineering judgment while tracking deltas against baseline auto-takeoffs.

### 4. 7-Stage Construction Phasing, X-Ray Structural Rebar Cutaway & Exploded View
- **7-Stage Phasing Scrubber:** Step visually through the full Kenyan residential build sequence — from site clearance & excavation, strip foundations & slab, ground/upper walling, ring beams & columns, roof trusses & covering, openings, to final finishes.
- **X-Ray Structural Rebar Cutaway:** Inspect internal reinforced concrete strip footings, starter bars, columns, lintels, and ring-beam steel cages through translucent masonry.
- **Exploded Architectural View:** Vertically separate substructure, floor slab, superstructure walls, ring beam, and roof assemblies for clear client presentations and structural reviews.

---

## Version 1 — Web & Docker

### Run Locally (Development & Static Production Build)

**Prerequisites:** Node.js `>= 20` and npm.

```bash
# Install dependencies
npm install

# Start live development server (Vite)
npm run dev

# Typecheck and build static production bundle (dist/)
npm run build:web

# Run unit test suite (Vitest)
npm test
```

### Run via Docker Hub (`pkmombasa/fundi-sena`)

Pull and run the pre-built multi-stage Nginx web container directly from Docker Hub:

```bash
docker run -d --name fundi-sena -p 8080:80 pkmombasa/fundi-sena:latest
```

Then open **http://localhost:8080** in your browser. Health check endpoint: `http://localhost:8080/healthz`.

### Run via Docker Compose

```bash
docker compose up -d
```

To build the image locally from source and run:

```bash
docker build -t pkmombasa/fundi-sena:latest -t pkmombasa/fundi-sena:1.0.0 .
docker compose up -d
```

### Publish to Docker Hub (1-Click Helper & GitHub Actions CI)

- **Windows PowerShell helper:** Run `.\scripts\publish-docker.ps1` to check the Docker daemon, sign in to `pkmombasa`, build `pkmombasa/fundi-sena:latest` + `:1.0.0`, run a `/healthz` smoke test, and push both tags.
- **Automated Multi-Arch CI:** `.github/workflows/docker-publish.yml` builds and publishes `linux/amd64` + `linux/arm64` images on push to `main` (or manual dispatch) once `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` repository secrets are configured.

---

## Version 2 — Offline Windows Desktop Installer

Fundi-Sena ships as a standalone **Electron** desktop application for Windows (x64) with the **Sena Logo** icon, native application menus, hardware-accelerated WebGL 3D rendering, and **100% offline execution** (zero external CDN or internet dependencies).

### Build Windows Installers

```bash
npm run build:win
```

This runs `npm run build:web` followed by `electron-builder --win --x64` and outputs both artifacts into `release/`:

| Artifact | Filename | Description |
| :--- | :--- | :--- |
| **NSIS Installer** | `release/Fundi-Sena-1.0.0-win-x64-nsis.exe` | Guided Windows installer with custom directory selection, Desktop shortcut, Start Menu shortcut, and Sena Logo icon. |
| **Portable Executable** | `release/Fundi-Sena-1.0.0-win-x64-portable.exe` | Zero-install single-file `.exe` — run directly from any folder or USB drive, 100% offline. |

### Launch Electron in Desktop Dev Mode

```bash
npm run build:web && npm run desktop:dev
```

---

## Project Structure

```text
├── public/                 # Sena Logo assets (sena-logo.png, sena-logo.ico)
├── build/                  # Electron desktop icons (icon.ico, icon.png)
├── electron/               # Electron main & preload scripts (offline desktop shell)
├── src/
│   ├── cad/                # 2D metric floor-plan CAD drafter
│   ├── scene/              # Three.js / React Three Fiber 3D BIM & X-Ray/Exploded views
│   ├── engine/             # IQSK SMM BoQ calculator, wall graph & Kenya Building Code rules
│   ├── state/              # Estimator store, presets & localStorage persistence
│   └── components/         # Studio UI panels (BoQ, Price Sheet, Quantity Lab, TopBar)
├── tests/                  # Vitest suite (BoQ, Kenya Building Code, wall graph)
├── Dockerfile              # Multi-stage Node 22 → Nginx 1.27 Alpine production image
├── nginx.conf              # Gzip, static asset caching, /healthz & SPA fallback
└── docker-compose.yml      # Single-command local web deployment on port 8080
```

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Tailwind CSS, Lucide Icons, Recharts
- **3D BIM Engine:** Three.js, React Three Fiber (`@react-three/fiber`), `@react-three/drei`
- **Desktop Packaging:** Electron + `electron-builder` (NSIS & Portable x64)
- **Web Container:** Multi-stage Docker (`node:22-alpine` → `nginx:1.27-alpine`)
- **Testing:** Vitest
