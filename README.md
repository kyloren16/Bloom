# Bloom

Bloom is a hackathon project for exploring highway visibility and collision risk in India. The **Route Analyzer** combines routing, weather, air quality, and road data to compare conditions along a trip. The **3D Cockpit** lets you explore how those conditions change what a driver can see and how much distance a vehicle needs to stop. The **National Highway Command Map** shows the wider highway network and groups telemetry into H3 cells.

Route analysis starts with measured or modeled inputs from external data sources. Bloom derives visibility, estimated speed ceilings, and risk scores from those inputs. Road attributes may be inferred from the route class, and the bundled blackspots are approximate locations. Treat the trip brief and cockpit as planning and simulation tools and follow local conditions and posted limits when driving.

## Quick start

Use **Node.js 22** and npm. Run the frontend and backend in separate terminals from the repository root.

```bash
npm ci
npm run dev
```

```bash
npm --prefix backend ci
npm --prefix backend run dev
```

Open `http://localhost:5173`. Vite forwards `/api` to the backend on port `3000`. Try **Delhi → Agra**, change the selected hour, and open the cockpit or the trip brief. Open `http://localhost:5173/#command` for the Command Map. API status is also available from the `?` menu in the Route Analyzer.

The base setup uses Photon for place search, OSRM for routing, MapLibre with OpenFreeMap for maps, Open-Meteo for weather and CAMS air quality, and OpenStreetMap data through Overpass for road details. The API uses memory for caching by default. With AWS credentials and the proper IAM permissions, the same API can call Bedrock and publish telemetry. See the [backend guide](backend/README.md) for service configuration.

## Data flow

```mermaid
flowchart LR
  Browser[React and Vite on Amplify] -->|HTTPS API| API[Express on EC2 behind Caddy]
  Browser -->|Highway geometry| Asset[Prepared GeoJSON on Amplify or S3 via CloudFront]
  API --> Live[Open-Meteo weather and CAMS air quality]
  API --> Sensors[METAR and optional WAQI]
  API --> Roads[Optional Google routing and OSM enrichment]
  API --> Cache[In-memory cache or Valkey]
  API -->|Trip brief| Bedrock[Amazon Bedrock Nova Lite]
  API -->|Telemetry events| SQS[Standard SQS queue]
  SQS --> Indexer[Lambda indexer]
  Indexer --> DynamoDB[DynamoDB history and danger alerts]
  API -->|Queries| DynamoDB
```

1. **Route analysis.** Bloom samples the route approximately every 5 km and aligns the waypoints with current conditions and a 24-hour forecast. It prefers the API’s fused atmosphere response and can fetch weather and CAMS directly if the API is unavailable. Overpass adds lane count, carriageway width, divider, surface, and other road details where available.
2. **Physics and forecasting.** The route view models braking distance using reaction time, road friction, weather, and the selected vehicle. The departure optimizer compares hourly conditions along the same route. The cockpit uses live and forecast inputs to drive its fog, lighting, vehicle, and headlight simulation.
3. **Nationwide command.** The Command Map combines prepared highway segments with an H3 resolution-4 grid. Live layers show visibility, PM2.5, or danger score. A point lookup can add road details, nearby sensors, and blackspot context after a highway is selected. When the nationwide shape data loads and grid telemetry is unavailable, the map shows the network in gray with an explicit status message.
4. **Trip briefs.** The trip report combines the departure chart, highest-risk zones, and a driver setup checklist, with a PDF export. The optional regional brief sends route context to Nova Lite and supports 11 languages. When inference fails in demo mode, the API returns a local English summary with `source: "local_fallback"`. Successful inference returns `source: "bedrock"`.
5. **Persistent telemetry.** Grid generation can send events to a Standard SQS queue. The indexer Lambda writes history and high-danger alerts to DynamoDB. The API can query the stored trends and active alerts. Expired alerts are excluded from reads even while DynamoDB TTL cleanup is pending.

## Deployment

The hackathon setup uses **Amplify Hosting for the frontend** and **Docker Compose on EC2 for the API**. AWS resources can run in Mumbai (`ap-south-1`). Caddy terminates HTTPS and proxies to the API on container port `3000`. Keep that API port internal to the Compose network.

### Frontend

Configure Amplify to build from the repository root with Node 22, `npm ci`, and `npm run build`. Publish `dist/`. Configure these build environment variables before redeploying.

| Variable | Value |
| --- | --- |
| `VITE_DRISHTI_API_BASE_URL` | The public HTTPS API base including `/api`, for example `https://api.example.com/api` |
| `VITE_NH_GEOJSON_URL` | Optional override for the prepared highway file bundled with Amplify. Set a public HTTPS URL when serving the file separately. |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional browser-restricted key for Google Maps features |
| `VITE_GOOGLE_MAP_ID` | Optional Google vector map ID |

The prepared artifact tracked in `public/nh-national-simplified.geojson` is included in the Vite build. It contains **9,725 segments across 1,571 H3 cells** and is approximately **11.9 MB** before HTTP compression. Amplify can serve it from `/nh-national-simplified.geojson`. An alternative is to serve the compressed version through CloudFront with a private S3 origin and the `Content-Encoding: gzip` response header.

The source is a PM GatiShakti / MoRTH highway export. Preparation retains route identifiers and available lane data, excludes proposed and under-construction entries, and groups segments into H3 cells. The deployed artifact uses Mapshaper simplification while retaining segment IDs, road attributes, and H3 assignments. Keep the source URL and license with any replacement export. See [highway data preparation](backend/README.md#nationwide-highway-geometry).

### Backend

Create `backend/.env` from `backend/.env.example` on EC2. Set `API_DOMAIN` to the hostname or IP configured in Caddy and `ALLOWED_ORIGINS` to the deployed Amplify HTTPS origin. Keep secrets in the backend environment or SSM Parameter Store. Use the EC2 instance role for AWS access.

Use the same prepared geometry version on both sides. Set `NH_GEOJSON_URL` to the hosted asset, or copy the prepared file into `backend/data/nh-national.geojson` before building the API image and leave `NH_GEOJSON_URL` empty. The backend can also read `NH_GEOJSON_PATH` inside the container. Set `NH_SOURCE_REQUIRED=true` once the geometry is available. Keep `REQUIRE_AWS_SERVICES=false` for a single-instance demo that uses memory caching or has optional services pending.

```bash
cd backend
sudo docker compose --env-file .env up -d --build
```

### Optional AWS services

| Service | What it adds |
| --- | --- |
| Bedrock Nova Lite | Live regional-language Trip Briefs through `apac.amazon.nova-lite-v1:0` in Mumbai |
| SQS and Lambda | Asynchronous ingestion using `bloom-telemetry-queue`, a dead-letter queue, and the `indexer.handler` bundle |
| DynamoDB | `bloom-telemetry-history` with seven-day TTL and `bloom-danger-alerts` with two-hour event-based TTL. `bloom-blackspots` requires a separate point dataset. |
| Valkey | A shared cache across API instances. The demo can use the in-memory cache. |
| EventBridge Scheduler | Calls the refresh Lambda, which sends authenticated refresh requests to the API |

See [backend deployment and Lambda packaging](backend/README.md) for table seeding, IAM, and refresh settings. Use these checks to verify each layer.

| Check | Expected result |
| --- | --- |
| `GET /api/health` | The API responds and reports configured services |
| `GET /api/health/ready` | Imported deployment reports `geometryCoverage: "imported"` |
| `GET /api/command/nh-grid` | The grid reports the expected cell count and a fresh `syncedAt` |
| `GET /api/command/overview?corridorId=NH-52` | After ingestion, a corridor with stored records returns a nonzero telemetry count |
| `POST /api/brief` | Check `source` to confirm Bedrock or local fallback |

The public HTTPS API, the SQS-to-DynamoDB writes, and an `NH-52` history query were verified during hackathon deployment. The API passed readiness with the imported geometry. The full live grid was still being verified after adding provider rate-limit handling, and Bedrock and CloudFront were pending AWS account review.

### Cold starts and rate limits

The API refreshes the configured highway grid every eight hours. It starts a refresh on boot if no recent complete grid is available. Docker Compose stores the last complete grid on a named volume. The API keeps serving that grid while the next one builds and replaces it only after all cells are ready. The Command Map shows the update time and labels an older grid when the eight-hour window has passed.

Weather and air-quality calls are made in batches of up to 40 locations with a 10-second pause between batches. A first refresh can take several minutes, and the free upstream quota still applies. If a refresh is rate-limited or a batch fails after retries, the previous grid stays available. The map shows gray geometry with an availability message if no successful grid exists yet. Use the built-in schedule alone for the nationwide grid to avoid duplicate provider traffic.

### Tests

```bash
node --test tests/*.test.mjs
npm --prefix backend test
npx tsc --noEmit
npm run build
```

The suites cover visibility and optics, Overpass time budgets, highway geometry import and coverage, grid refresh and rate limits, and alert expiry. Build the Lambda bundles with `npm --prefix backend run build:lambda`.

## Multi-stage experience

1. **Stage 1 — Interactive 3D Fog Curtain Landing (`src/components/landing/`)**
   - Full-bleed dawn North Indian expressway in Three.js (`LandingFogCanvas.tsx`) calibrated on mount to live
     Open-Meteo visibility & PM2.5 at the Yamuna Expressway anchor (`28.4595, 77.5020`).
   - Mouse-reactive volumetric headlight beams sweep through the haze; pulsing crimson LED taillights gleam
     along flanking lanes.
   - Solid Material Dark (`#202124`) command card (`LandingView.tsx`) with live corridor ticker, Google-style
     Origin/Destination search + Swap, and 4 instant preset chips (`Delhi → Agra`, `Chandigarh → Delhi`,
     `Gurugram → Jaipur`, `Agra → Lucknow Exp`).
   - GSAP fog-parting departure timeline accelerates the camera forward into the workspace; click the top-bar
     `Bloom` logo (`← Home`) anytime to return.

2. **Stage 2 — 2D Route Map & 3D Cockpit Sim (`2D Route Map` | `3D Cockpit Sim`)**
   - **2D Route Map (`src/components/map/`):** Google Night Mode palette (`#1D2024` land, `#2C3036` highways,
     `#131619` water, `#9AA0A6` muted labels), highway route shields (`NH-44`, `NH-48`, `Yamuna Expy`,
     `Agra–Lucknow Expy`), major toll plazas, subtle radial fog/smog clouds over waypoints with Danger Score > 60,
     crimson diamond MoRTH blackspot pins with interactive hover tooltips, and a clickable `200×112` live
     **PiP 3D Visibility Preview** card.
   - **3D Cockpit Sim (`src/components/three/`):**
     - **3-Way Headlight & Glare Physics (`HeadlightRig.tsx`):** `High Beam (6000K)` with realistic fog
       backscatter glare veil, `Low Beam (Standard)`, and `Yellow Fog Lamps (3000K)` cutting low under the haze.
     - **"Can You Stop in Time?" Reaction-Time Mini-Sim (`ReactionTestOverlay.tsx`):** randomized 2–5s hazard cue,
       exact millisecond Spacebar / button timing, live stopping-distance equation, 3D deceleration & nose-dive,
       margin or impact speed readout, and 1-click `"Retry at Safe Speed"`.
     - **Vehicle Class & Eye-Level Switcher:** `Hatchback` | `SUV` | `Two-Wheeler` | `Heavy Truck` (adjusts 3D
       camera height, braking friction multiplier, and foreground framing).
     - **North India Hazard Mode (`HazardVehicle.tsx`):** `Standard Car (LED Taillights)` vs
       `Unlit Parked Truck` (faint weathered chevron strip only).
     - **Live Dewpoint Windshield Mist:** triggers automatically when live `relative_humidity_2m >= 88%` with an
       interactive **Defogger / Wipers** sweep toggle.
     - **PiP 2D Minimap (`PiPMinimap.tsx`):** `180×140` heading-up live canvas minimap.
     - **Procedural Web Audio & Voice Co-Pilot (`src/utils/audioEngine.ts`):** muted by default; speed-scaled
       road hum, ADAS warning chimes, and optional `speechSynthesis` advisories.

3. **Stage 3 — `Trip Brief` Tab (`src/components/brief/`)**
   - **24-Hour Departure Time Optimizer (`DepartureOptimizer.tsx`):** live Open-Meteo `hourly` visibility,
     humidity & PM2.5 slider (`Now` → `+24h`), interactive hourly risk bar chart, and auto-calculated
     `Optimal departure window` banner. Syncs directly with the sidebar, 2D map, scrubber, and 3D fog.
   - **Top 3 Danger Zones (`DangerZoneCards.tsx`):** highest-risk non-adjacent waypoints (≥ 15 km apart) with
     direct `"Preview in 3D"` jumps.
   - **Dynamic Driver Setup Checklist (`TripBriefView.tsx`):** tailored recommendations generated from the
     corridor's worst segment, with 1-click apply actions for headlight mode and defogger.
   - **Regional Brief and PDF:** generate a regional-language summary through Bedrock when available, then export the trip report with the route, forecast, and risk information.

4. **National Highway Command (`/#command`)**
   - View the highway network by visibility, PM2.5, or danger score. Select a segment to open its road and sensor details, or inspect it in the 3D cockpit when telemetry is available.
   - The dashboard shows whether it is using imported or sample geometry. Its grid count, last sync, cache status, and danger alert feed help you verify which data is available during the demo.

## Design system — solid Google Maps Dark Mode (Material Design 3)

Zero glassmorphism, zero backdrop blur, zero neon glows.
`#17191C` canvas · `#202124` elevated surfaces · `#292A2D` nested cards/inputs · `#35363A` hover · `#3C4043` 1px borders · `#8AB4F8` accent · `#E8EAED` / `#9AA0A6` / `#5F6368` text · `#34A853` / `#FBBC04` / `#EA4335` hazard tokens · `#F28B82` on `#412321` blackspot badges · `Inter` + `Roboto Mono` (`tabular-nums`).

## Physically-based volumetric smog & fog (`src/components/three/volumetrics/`)

The 3D scenes no longer use Three.js's distance fog. Every pixel is fogged by a custom ray-marched
**single-scattering** post-process (`SmogVolumeEffect.ts`, Hillaire-style energy-conserving integration):

- **Cockpit optical range** is the lesser of the hourly weather visibility and an estimated dry-aerosol cap.
  For `load = PM2.5 + 0.25 * PM10` above 35, the cap is `clamp(180000 / max(1, load - 10), 140, 6000)` metres.
  At or below 35 there is no cap. Extinction uses `ln(50) / opticalRange` once, not an additional fog overlay.
  This is a visualization heuristic, not a measured sight distance. Weather readings and braking calculations
  continue to use the reported visibility.
- **Aerosol vs droplet partition** (`src/utils/atmosphere.ts`): the aerosol share comes from live PM2.5
  (`β = 4.5 m²/g × C × f(RH)`, hygroscopic growth `f(RH) = (1 − a_w)^−0.45`), the remainder is droplet fog.
  Aerosol extinction is wavelength dependent (blue extinguished more → brown haze), droplets are neutral.
- **Suspended particles** (`SmogParticulates.tsx`): one static 700-point buffer; the GPU wraps positions
  with road travel and adds slow turbulent drift. Fine/coarse scattering follows both PM readings, and the
  points share the real headlight aim, cut-line and colour. The depth-tested overlay is composited after fog
  and before bloom so nearby dust is not extinguished at the distance of the sky behind it. The points represent
  visible scattering, not individual PM2.5 grains to scale. Clean air skips this draw entirely.
- **Preview parity:** the map's 200-by-112 preview presents the same composited cockpit frames, capped at
  24 fps while the map is open. There is no parallel particle simulation or additional WebGL context.
  Its range badge identifies the optical estimate; the tooltip also gives the original weather visibility.
- **Medium structure**: uniform boundary-layer haze (420 m) + an exponential ground-fog layer whose
  e-folding height shrinks as fog thickens (9–40 m), with slow drifting patchiness advected past the camera.
- **Scattering**: Henyey–Greenstein forward lobe (g = 0.55–0.62 by species) plus a retro-reflection lobe —
  the backscatter that makes headlamps veil fog. Scattering albedo drops with aerosol share (black-carbon absorption).
- **Lights**: sun (analytic along the ray, forward-scatter glare toward the sun), sky ambient, up to 12 point lights
  (sodium street lamps, tail lamps, hazards) and one spot (the player's headlamps with a low-beam cut-line).
  Bayer-dithered sampling, analytic per-segment integration, adaptive step count for 60 fps.
- **Interactive smog parting (landing)**: pointer movement places a world-space cleared-air volume
  (`uClearPos/uClearRadius/uClearAmount`) plus a soft screen-space window so dragging the cursor through the
  landing scene opens a real pocket in the smoke — complete with parallax as the volume sits inside the haze.
  The landing establishing shot amplifies the live-derived extinction (`densityScale`) and thickens the
  ground layer for a genuinely smothered corridor, and adds an urban skyglow ambient floor at night
  (Delhi NCR is Bortle 8–9) so dense smog glows faintly instead of rendering black.
- **Time of day** (`src/utils/solar.ts`): solar elevation/azimuth from the simulated timestamp and waypoint
  coordinate (NOAA algorithm). Day → directional sun, bright sky dome, lamps off; twilight → warm horizon;
  night → dark starry sky, high-pressure sodium street lamps along the median and headlamp-dominated lighting.
  Smog days are dim and shadowless because the aerosol layer attenuates sky light and diffuses direct sun.
- Headlamp photometry (`HeadlightRig.tsx`): High Beam 6000K (narrow, aimed slightly up, no cut-line → strong
  fog veil), Low Beam (wide, aimed down with a sharp cut-line), Yellow Fog 3000K (low-mounted, wide, amber).

The cockpit HUD's **time-of-day card** shows the derived quantities (sun elevation, phase, streetlight state,
aerosol/droplet share, MOR, β, ω₀, g, layer height). Press **F** or the ⤢ button to view the simulation fullscreen
(Esc exits); a compact telemetry strip replaces the sidebar while fullscreen.

## Live data & physics

- **Overpass OSM Road Geometry:** `120 m` search radius (`way(around:120,lat,lng)[highway]`) across 4 mirrors with
  graceful neighbour interpolation and route highway-class inference (`motorway` → 6 lanes divided, `trunk` → 4
  lanes divided, `primary` → 2 lanes) labeled `"Estimated from highway class"`.
- **Physics (`src/utils/physics.ts`):**
  - `μ` = `0.7` dry · `0.45` wet/misty · `0.3` unpaved/poor × vehicle-class brake factor (`1.0`, `0.94`, `0.82`, `0.68`)
  - The estimated speed ceiling solves the stopping-distance equation using an effective braking coefficient of `0.75 × μ` and practical sight distance `max(8 m, 0.35 × MOR − 10 m)`. The route model also caps the estimate for the posted limit, road and vehicle conditions, and nearby blackspots. The UI rounds published speed estimates down.
  - `d_follow = max(15, v_safe/3.6 × 3)` · `d_stop = v·t_r + v² / (2μg)`
  - Danger scores combine visibility and air quality, road geometry, surface and smoothness, and blackspot proximity. A severe individual factor can raise the score above the weighted average.

## Architecture

```
src/
  store/useDrishtiStore.ts       Zustand (appStage, activeTab, headlightMode, vehicleClass, hazardMode,
                                 departureHourOffset, defoggerOn, audio/voice, reactionTestState)
  services/                      routing · openMeteo · overpass · blackspots · geocode · pipeline
  utils/                         physics · forecastOptimizer · audioEngine · geo · telemetry · segments · layout
  components/landing/            LandingView · LandingFogCanvas
  components/hud/                TopBar · PlaceInput · TelemetrySidebar · ViewSwitcher · CockpitHUD · RouteScrubber · CountUp
  components/map/                MapCanvas · RouteMap · TacticalMap · PiP3DPreview · mapStyle · maplibreWorker
  components/three/              CockpitScene · HeadlightRig · HazardVehicle · ReactionTestOverlay · PiPMinimap ·
                                 Highway · SmogParticulates · ARBrakingOverlay · WorldLabel · sceneState · shaders
  components/brief/              TripBriefView · DepartureOptimizer · DangerZoneCards
  data/                          morth_blackspots.json (54 spots incl. Agra–Lucknow Expy) · toll_plazas.json
backend/
  routes/                        Express health, route, atmosphere, roads, blackspots, command, and brief endpoints
  services/                      Weather and sensor sources, GeoJSON loading, Bedrock, DynamoDB, and event publishing
  lambda/                        SQS indexer and scheduled refresh relay
  scripts/                       Prepare and publish highway geometry, seed blackspots, and build Lambda ZIP inputs
public/                          Static deployment assets, including the prepared nationwide GeoJSON
```

Shortcuts (also in Top Bar `?` menu): `Space` play/pause (or brake) · `V` cycle tab · `1/2/3` jump tab · `W` worst segment · `U` unsafe 100 km/h · `H` cycle headlights · `C` toggle clean HUD · `R` reflex test · `F` fullscreen.

### Optical regression checks

Run `node --test tests/smog-optics.test.mjs`, `npx tsc --noEmit`, and `npm run build`.
For a dry waypoint with 6000 m weather visibility, PM2.5 = 180 and PM10 = 210 micrograms/m³, expect
809 m simulated optical range, an amber-grey horizon, and drifting headlight-lit motes in the cockpit and
map preview. High-beam glare increases, but the warning only appears below 450 m. With PM2.5 = 10 and
PM10 = 40 at the same weather visibility, expect 6000 m and no motes.

[Captured PiP comparison: clean air on the left, dry smog on the right](docs/optical-range-check.png).
Both frames use the same dry weather and route in a controlled browser test; neither is used by the app.
