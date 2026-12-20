# Bloom · Highway visibility, 3D Cockpit Safety Simulator and Trip Planning

<img width="1280" height="720" alt="match-cut" src="https://github.com/user-attachments/assets/3999bcf0-11c4-4c81-88e3-232c295742b4" />


## WinterHacks AWS Hackathon · [Launch Bloom](https://bloom.amplify.app/) · [Explore the national highway map](https://bloom.amplify.app/#command)

A driver leaving Delhi can see clear skies at home and still meet a stretch of dense fog before Agra. **Where along the drive does visibility become a problem? Would leaving later help? Do they know how fast can they drive to reach safely? How much will smog and visiblity affect their arrival time?** Bloom lets drivers compare departure times, inspect the stretch that drives the risk score, and experience the difference from a simulated driver's seat.

# About Bloom
Bloom collects real time data from the ground sensors present in meteorological stations. It then divides a trip into small segments dynamically. For each of  these segments safe speed, headway distance and a danger score is calculated. Users can then go through the entire trip, see the worst segments, get a trip brief. Bloom also has a 3d simulator which puts the user directly infront of the wheel without ever leaving. Based on the atmospheric data obtained, the 3d simulated creates an environment with having the same amount visiblity and environmental conditions. The user can experience this and then take a reflex test - You decide a speed - The car in front stops suddenly - Can you stop in time?

### Why the name Bloom
Growing up in Delhi and seeing extreme SMOG conditions, one of the things I remember the most about winters is standing outside waiting for school bus and seeing headlights of ongoing cars pierce through the smog. It gave kind of a glow or a light bloom.
### Logo
<img width="400" height="400" alt="logo-svg" src="https://github.com/user-attachments/assets/0086fcf0-e9f4-4493-8ea5-01e0e5086c4d" />

The logo is a visualization of that exact memory from Delhi winters—looking straight at oncoming car headlights through dense smog.

In clear air, a headlight stays sharp and contained. Once fine particulates and moisture hang over the road, airborne particles scatter that light outward until the beam dissolves into a hazy glow—the same effect that makes headlights appear long before the vehicle itself does. It ties together the personal memory behind the name **Bloom** and the real-world atmospheric scattering behind the visibility engine and 3D simulator. 

# Website and Frontend

[![Bloom landing page with a wireframe city, route search and four quick corridors](docs/bloom.png)](https://bloom.amplify.app/)
The landing page has the visuals of a 3d city which also serves as a loading screen. You can input any source and destination (We use OpenStreetMap) and put Bloom into action. Or you can scroll down and understand the physics behind our deterministic engine.
The frontend is built using React, TypeScript, Zustand, Three.js and MapLibre GL.
<img width="1919" height="910" alt="image" src="https://github.com/user-attachments/assets/8e68cb64-b40d-4ce2-b0be-efe6ec26f64e" />
<img width="1919" height="906" alt="image" src="https://github.com/user-attachments/assets/9227e632-cd49-4fd5-9281-a2b816139248" />


### 1. Locate the stretch that changes the trip

![Delhi to Agra route map with the selected waypoint, risk profile, road attributes and cockpit preview](docs/route.png)

Bloom samples the route and builds a profile of visibility, particulate pollution, road conditions and nearby historical crash locations. The chart along the bottom lets you move through the trip by distance. The sidebar, map marker and cockpit preview follow the selected waypoint.

In this capture, Bloom sampled **44 points over 212.4 km**. The highest-scoring point was near kilometre 50. The road details are labeled as estimates from the highway class. Route providers, forecasts and selected vehicle can change the result, so the live demo may identify a different stretch.

### 2. See what the visibility estimate means

![Animated comparison of live conditions and the dense fog simulation at kilometre 50 on the same Delhi to Agra route](docs/visibility.png)

The user can then go through the entire trip through the map plotting (using OpenStreetMap) or through the 3D simulation.
The 3D simulation puts the user behind the wheel and uses live data to simulate the environment. 

- **Keep the location fixed** and change the vehicle between hatchback, SUV, two-wheeler and heavy truck. Camera height and braking assumptions change together.
- **Compare lighting and hazards.** Switch between low beam, high beam and fog lamps. Compare the illuminated lead car with an unlit parked truck. The renderer models light scattered back toward the camera.
- **Test your reaction.** Start the reflex test, wait for the cue and press **Space** to brake. The simulation uses your response time to estimate remaining distance or impact speed.
- **Dense Fog Demo** This option is present just to simulate the worst case visibility scenario and only is there for a demo.

The cockpit is a procedural Three.js scene driven by waypoint conditions. Buildings, traffic and road furniture are illustrative.

### 3. Compare departure times before committing to a plan

![Trip brief comparing departure now and two hours later across peak danger, minimum visibility, drive time and worst segment](docs/departure.png)

In the captured run, leaving two hours later raised the forecast minimum visibility from **4.1 km to 5.4 km**. The peak score fell from **51 to 48**, while the estimated drive changed by just one minute. The comparison makes that trade-off explicit.

<img width="1298" height="427" alt="image" src="https://github.com/user-attachments/assets/7d0101a7-abc2-41e0-acad-87e8f542be9b" />


The Trip Brief also surfaces up to three separated danger zones, links them back to the cockpit and builds a driver checklist. The PDF keeps the trip summary available outside the app. Bedrock or Gemini can generate a regional advisory in 11 languages.

<img width="1367" height="450" alt="image" src="https://github.com/user-attachments/assets/cd3877dc-e82d-4711-bb77-e469ea481d41" />


**Sharing a trip** preserves route endpoints, via points, the selected tab, position, departure offset and simulation settings. The recipient loads current data, so a link can show different conditions later. Review the locations in a link before sharing it publicly. The user can get all of this information using the "Generate PDF" button.

### 4. Inspect the wider network

[![Deployed national highway map with the danger layer selected and Data status showing a complete 1,571-cell grid](docs/command.png)](https://bloom.amplify.app/#command)

The Command Map pairs highway geometry from a PM GatiShakti / MoRTH export with regional weather and air-quality estimates. Several roads can share a cell. There are roughly 1571 cells.

In ideal scenario these cells would be updated live. But for this hackathon project I had to Open-Meteo's free tier API's. Open-Meteo lists 10,000 calls/day and 500 calls/hour. To avoid hitting the rate limits, I came up with a plan to only refresh it 3 times a day. The current data time and the next refresh time can be viewed by using Data Status. 

Each cell towards the end of the 8 hour window starts fetching data sequentially and then at the refresh time the data gets updated. You can click anywhere on the map and it will show the condition of that corridor, data provenance and corridor trend. You can simulate that corridor condition in the 3D Simulator also.

| Route analysis | National coverage | Data freshness |
| --- | --- | --- |
| Samples roughly every 5 km across a 24-hour forecast | 9,725 imported highway segments grouped into 1,571 H3 cells | Three scheduled grid refreshes per day, with the last complete snapshot retained |


| Control | What it tells you |
| --- | --- |
| **Visibility**, **PM2.5 Smog**, **Danger Score** | Compare the atmospheric inputs with the combined risk estimate. |
| **Data status** | Check coverage, cell count, last successful update and next scheduled refresh. A gray network means telemetry is unavailable. |
| **Select a highway** | Inspect point conditions, road attributes and nearby blackspot information. Open the cockpit for that location when telemetry is available. |
| **Corridor trend** | Explore the previous 24 hours of recorded history. Points show hourly aggregates in IST. Gaps indicate hours without records. |
| **Data provenance** | Check the origin of the weather, air quality, road attributes and blackspot information before interpreting the score. |

> **Scope** · Bloom is a pre-trip planning and simulation prototype. Scores are relative estimates, not crash probabilities. Speed estimates are model outputs. Bloom cannot certify a road, speed or departure time as safe.

## How Bloom uses AWS

```mermaid
flowchart TD
  A[AWS Amplify Hosting] -->|React app and highway GeoJSON| B[Browser]
  B -->|HTTPS| C[Amazon EC2 · Caddy and Express]
  B -->|Routing and road data| R[OSRM and OpenStreetMap]
  C -->|Weather and air quality| W[Open-Meteo and CAMS]
  C -->|Complete grid| V[Docker volume on EC2]
  C -->|Telemetry batches| Q[Amazon SQS]
  Q --> L[AWS Lambda indexer]
  Q -->|Repeated delivery failures| DLQ[SQS dead-letter queue]
  L -->|History and alerts| D[Amazon DynamoDB]
  C -->|Corridor queries| D
  C -.->|Optional regional advisory| M[Amazon Bedrock · Nova Lite]
```

**The deployed path** uses Amplify Hosting for the frontend and an EC2 instance in Mumbai for the Dockerized API. Caddy handles HTTPS. The API serves the grid, runs the refresh schedule and publishes telemetry. The browser loads the prepared highway geometry directly from Amplify, so the API can send compact cell updates without retransmitting road coordinates.

**History and alerts** run asynchronously. Amazon SQS buffers events while Lambda indexes them in DynamoDB. The indexer reports failed items individually so successful records in the same batch can finish. Repeated failures move to a dead-letter queue for investigation.

| DynamoDB table | Keys | Role |
| --- | --- | --- |
| `bloom-telemetry-history` | `corridorId`, `timestamp` | Corridor readings with a seven-day expiry window |
| `bloom-danger-alerts` | `status`, `alertKey` | High-danger events with a two-hour expiry window. Reads exclude expired alerts while TTL cleanup catches up. |

**Amazon Bedrock is the primary provider for regional briefs.** If Nova Lite cannot provide a complete brief, the backend tries Gemini when `GEMINI_API_KEY` is set in `backend/.env`. Enabling Gemini allows the backend to send the brief's route context to Google after a Bedrock failure. If neither provider succeeds, the app shows Bloom’s local English summary. The response identifies the source as `bedrock`, `gemini` or `local_fallback`.

### Why the grid refreshes in the background

A visitor should be able to open the map without waiting for thousands of weather lookups. Bloom groups segments by their midpoint's H3 resolution-4 cell and requests conditions for each distinct cell. The checked-in network needs **1,571 locations per feed** instead of 9,725 segment lookups.

1. On startup, the API checks the saved snapshot against the loaded geometry. A matching recent snapshot can serve requests immediately.
2. Every eight hours, the API fetches weather and air quality in batches of up to 40 locations. It spaces batches by ten seconds and retries transient failures.
3. Visitors keep seeing the previous complete grid during a refresh. Only after the new grid is complete does Bloom replace the snapshot using an atomic file rename.
4. If a provider times out or limits requests, the previous grid remains available with freshness information. Without any complete snapshot, the map can still show the highway geometry in gray.

The schedule reduces repeated requests across visitors. Provider quotas still apply. The first build can take several minutes. A successful API health check alone does not establish that telemetry is current.

## How to interpret the model

### Where the inputs come from

| Input | Source and limitation |
| --- | --- |
| Places, routes and maps | Photon, OSRM, MapLibre and OpenFreeMap with OpenStreetMap data. Google routing and map features can be configured separately. |
| Atmosphere | Open-Meteo weather and CAMS air-quality forecasts. The backend can incorporate nearby METAR reports and optional station data. The route client can fall back to direct model requests. |
| Road attributes | OpenStreetMap via Overpass where available. Bloom can interpolate from neighbors or infer attributes from the road class. Posted limits and lane counts may be incomplete. |
| Highway shapes | The [prepared GeoJSON](public/nh-national-simplified.geojson) preserves segment IDs, road attributes and H3 assignments after Mapshaper simplification. Proposed and under-construction entries are excluded during preparation. |
| Historical blackspots | The [bundled points](src/data/morth_blackspots.json) are approximate and incomplete. Nationwide highway geometry does not imply nationwide crash-site coverage. The optional blackspot table needs a separate point dataset. |

### How a waypoint becomes a score

The [route pipeline](src/services/pipeline.ts) combines the inputs at each sample. The [physics model](src/utils/physics.ts) gives atmosphere **45%**, road geometry **22%**, surface condition **18%** and blackspot proximity **15%** of the weighted score. A severe individual factor can raise the result above that average. These are engineering heuristics without calibration against observed crash probabilities.

For speed `v` in metres per second, Bloom models stopping distance as

```text
stopping distance = v × reaction time + v² / (2 × friction × gravity)
```

At 100 km/h, the model's default 1.8-second reaction delay alone accounts for **50 metres** before braking begins. The model adjusts friction for surface, moisture and vehicle class. To estimate a speed ceiling it uses a braking reserve and a practical sight-distance heuristic of `max(8 m, 0.35 × visibility − 10 m)`, then applies additional road and hazard constraints.

The [departure optimizer](src/utils/forecastOptimizer.ts) evaluates the route at each forecast hour and minimizes the following cost. A difficult stretch carries more weight than the route average, so a long clear section cannot easily mask it.

```text
cost = 0.65 × peak danger + 0.35 × mean danger + 0.08 × extra travel minutes
```

Each comparison uses a common forecast hour across the sampled waypoints. Conditions can change during a journey. The suggested window depends on the available forecast and the model assumptions.

<details>
<summary><strong>Inside the 3D renderer and its optical regression check</strong></summary>

The [volumetric renderer](src/components/three/volumetrics/) integrates scattered light along the camera ray. The [atmosphere model](src/utils/atmosphere.ts) separates particles from water droplets. Headlight aim, particle scattering and changing sun angle affect the view. The small route-map preview uses cockpit frames so it shows the same environment.

The cockpit can cap the rendered optical range in dry smog. This is a visual heuristic. The controlled comparison below holds weather visibility at 6,000 m and varies the particulate inputs.

![Controlled cockpit previews with clear air on the left and dry smog on the right](docs/optical-range-check.png)

| Test scene | PM2.5 / PM10 in µg/m³ | Rendered optical range |
| --- | --- | --- |
| Cleaner air, left | 10 / 40 | 6,000 m |
| Dry smog, right | 180 / 210 | 809 m |

Run `node --test tests/smog-optics.test.mjs` to check the underlying calculations.

</details>

## Run locally

Use **Node.js 22**, npm and a browser with WebGL support. Run both terminals from the repository root. The basic route workflow uses public providers and requires internet access. AWS credentials are optional for local route analysis.

**Terminal 1 · API**

```bash
npm --prefix backend ci
npm --prefix backend run dev
```

**Terminal 2 · Web app**

```bash
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). Vite proxies `/api` to port 3000. Select **Delhi → Agra** to exercise routing, forecasts and the cockpit. The API defaults to an in-memory cache. Persistent corridor history requires the AWS ingestion pipeline.

### Enable the full national grid locally

The Vite build includes the nationwide geometry. Give the API the same prepared file to match the browser's road IDs. Run the following once from the repository root, then restart the API.

```bash
node -e "require('node:fs').copyFileSync('public/nh-national-simplified.geojson', 'backend/data/nh-national.geojson', require('node:fs').constants.COPYFILE_EXCL)"
```

This command preserves any existing local import. If the destination exists, check that it matches the public file. Add these entries to `backend/.env` and leave `NH_GEOJSON_URL` empty.

```dotenv
NH_SOURCE_REQUIRED=true
REQUIRE_AWS_SERVICES=false
```

Open [the local Command Map](http://localhost:5173/#command) and expand **Data status**. The API starts its first full refresh automatically. For persistence across local restarts, set `NH_GRID_SNAPSHOT_PATH` to a writable file outside the repository.

## Deploy on AWS

### Frontend on Amplify Hosting

Build from the repository root using [amplify.yml](amplify.yml) and publish `dist/`. Configure the following variables before building. Values prefixed with `VITE_` are visible to browsers.

| Build variable | Purpose |
| --- | --- |
| `VITE_DRISHTI_API_BASE_URL` | Public HTTPS backend base ending in `/api` |
| `VITE_NH_GEOJSON_URL` | Optional override for the bundled highway file. The demo uses same-origin hosting. |
| `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAP_ID` | Optional browser-restricted key and map ID for Google Maps features |

S3 with CloudFront is an alternative for serving the geometry. For the gzip artifact, configure `Content-Encoding: gzip`, a GeoJSON content type and CORS for the frontend origin. The bundled path works independently of CloudFront setup.

### API on EC2

1. Prepare the matching geometry as above. Start with [backend/.env.example](backend/.env.example) and set `API_DOMAIN` for Caddy, `ALLOWED_ORIGINS` to the exact Amplify origin and `AWS_REGION=ap-south-1` for Mumbai.
2. Set `NH_SOURCE_REQUIRED=true`. The [Compose configuration](backend/docker-compose.yml) stores the completed snapshot on the `nh_grid_data` volume. Keep `REQUIRE_AWS_SERVICES=false` for the single-instance demo with optional integrations. Use the built-in schedule alone for the grid.
3. Attach an EC2 instance role for the services you enable. Keep server credentials out of Git and frontend variables. Allow public HTTPS and HTTP for Caddy, restrict SSH to your administrative IP and keep port 3000 internal.
4. Start the stack from the repository root on the instance.

```bash
cd backend
sudo docker compose --env-file .env up -d --build
sudo docker compose ps
```

### Persistent history and optional services

Configure the two DynamoDB tables above with string keys and TTL on `expiresAt`. Connect the standard `bloom-telemetry-queue` to the Lambda indexer with partial batch failure reporting enabled. Configure `bloom-telemetry-dlq` on the source queue. Set the API's `SQS_QUEUE_URL` to the full queue URL and `DYNAMODB_TABLE_PREFIX=bloom`.

The [backend guide](backend/README.md) covers geometry preparation, Lambda packaging, IAM and optional services. The demo uses memory caching. Valkey is available for a shared cache. The optional Bedrock integration uses `apac.amazon.nova-lite-v1:0` and requires model access.

## Verify the deployment

| Request | What to check |
| --- | --- |
| `GET /api/health` | Process uptime and service states. After a publish, check SQS `lastSuccessAt`. |
| `GET /api/health/ready` | Readiness and `geometryCoverage: "imported"` for the full network. |
| `GET /api/command/nh-grid/status` | Refresh phase, progress, timestamps, stale flag and cell count. This is the lightweight check during startup. |
| `GET /api/command/nh-grid` | A complete response for the bundled geometry contains 1,571 cells. |
| `GET /api/command/trend?corridorId=NH-52` | Recorded hourly aggregates when the corridor has recent history. |
| `POST /api/brief` | Generate a Trip Brief and check whether its source is Amazon Bedrock, Google Gemini or the local English summary. |

### Tests and build

```bash
node --test tests/*.test.mjs
npm --prefix backend test
npx tsc --noEmit
npm run build
npm --prefix backend run build:lambda
```

The tests cover optical range, share links, road lookup time limits, highway import, grid refresh behavior, rate limiting, corridor history and alert expiry. The final command packages the Lambda functions for deployment.

## Code guide

| Area | Start here |
| --- | --- |
| Route sampling, provider fallbacks and waypoint analysis | [Pipeline](src/services/pipeline.ts) · [Services](src/services/) |
| Vehicle physics, forecasts and shareable views | [Physics](src/utils/physics.ts) · [Optimizer](src/utils/forecastOptimizer.ts) · [Share links](src/utils/shareLinks.ts) |
| Interactive scenes and trip report | [Landing](src/components/landing/) · [Cockpit](src/components/three/) · [Trip Brief](src/components/brief/) |
| National map and refresh lifecycle | [Command UI](src/components/command/) · [Grid API](backend/routes/command.js) |
| Event ingestion and deployment | [Lambda](backend/lambda/) · [Preparation scripts](backend/scripts/) · [Backend guide](backend/README.md) |

## Credits and license

Built by **Ritvik Kumar** for the **WinterHacks AWS Hackathon**. Bloom uses React, TypeScript, Zustand, Three.js, MapLibre GL, H3, Node.js and Express. The national map screenshot comes from the deployed app. The route, cockpit and brief captures use the local app with the Delhi–Agra preset.

The project code is available under the [MIT License](LICENSE). Third-party maps and datasets retain their respective licenses and attribution requirements. Map data © OpenStreetMap contributors, with tiles from OpenFreeMap and OpenMapTiles. Highway geometry is derived from the PM GatiShakti / MoRTH export. Weather and air-quality inputs come from Open-Meteo and CAMS.
