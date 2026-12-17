# Drishti — North India smog & fog collision-risk cockpit

Real-time North India highway smog, fog visibility, braking physics, and collision-risk navigation experience.
Built with React 19 + Vite + TypeScript + Tailwind CSS v4, Google Maps JavaScript API + Routes API (with live
OSRM + OpenFreeMap fallback), Three.js / React Three Fiber volumetric fog engine, GSAP choreography, and Zustand.

> **Zero mock telemetry.** Every weather observation, visibility reading, PM2.5/PM10 level, 24-hour hourly
> forecast, route geometry, and road segment attribute comes from live API pipelines with explicit error
> handling and loading skeletons.

## Setup

```bash
cp .env.example .env     # optional: add VITE_GOOGLE_MAPS_API_KEY + VITE_GOOGLE_MAP_ID
npm install
npm run dev
```

Without a Google Maps key the app stays 100% live via OSRM routing (with `steps=true` highway classification),
Photon (OSM) geocoding, and MapLibre + OpenFreeMap dark vector tiles (no CARTO watermarks). Check live API
health anytime from the `?` button in the Top Bar.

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
     `Drishti` logo (`← Home`) anytime to return.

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
  - `v_safe = min(v_posted, 3.6·(−μgt_r + √((μgt_r)² + 2μgD_vis)))` (`t_r = 1.8 s`, `g = 9.81 m/s²`)
  - `d_follow = max(15, v_safe/3.6 × 3)` · `d_stop = v·t_r + v² / (2μg)`
  - Danger 0–100: `40%` visibility/PM2.5 + `25%` width/divider + `20%` surface/smoothness + `15%` blackspot proximity.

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
