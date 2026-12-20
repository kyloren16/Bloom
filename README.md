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

| Frontend layer | Technologies |
| --- | --- |
| UI, language and tooling | <img src="docs/tech/react.svg" alt="" height="22"> **React** &nbsp; <img src="docs/tech/typescript.svg" alt="" height="22"> **TypeScript** &nbsp; <img src="docs/tech/vite.svg" alt="" height="22"> **Vite** &nbsp; <img src="docs/tech/tailwind.svg" alt="" height="22"> **Tailwind CSS** &nbsp; <img src="docs/tech/lucide.svg" alt="" height="22"> **Lucide** |
| State and animation | <img src="docs/tech/zustand.jpg" alt="" height="22"> **Zustand** &nbsp; <img src="docs/tech/gsap.svg" alt="" height="22"> **GSAP** |
| 3D cockpit and effects | <img src="docs/tech/three.svg" alt="" height="22"> **Three.js** &nbsp; <img src="docs/tech/webgl.svg" alt="" height="22"> **WebGL** &nbsp; React Three Fiber and postprocessing |
| Maps and routing | <img src="docs/tech/maplibre.svg" alt="" height="22"> **MapLibre GL JS** &nbsp; <img src="docs/tech/openfreemap.png" alt="" height="22"> **OpenFreeMap** &nbsp; <img src="docs/tech/osm.svg" alt="" height="22"> **OpenStreetMap** &nbsp; <img src="docs/tech/osrm.svg" alt="" height="22"> **OSRM** &nbsp; <img src="docs/tech/googlemaps.svg" alt="" height="22"> **Google Maps (optional)** |

The interface also uses `clsx` and `tailwind-merge` for class composition. Photon powers place search. Open-Meteo supplies browser-side weather and air-quality data when needed.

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

## AWS & Backend

| Backend layer | Technologies |
| --- | --- |
| API and deployment | <img src="docs/tech/node.svg" alt="" height="22"> **Node.js 22** &nbsp; <img src="docs/tech/express.svg" alt="" height="22"> **Express 5** &nbsp; <img src="docs/tech/docker.svg" alt="" height="22"> **Docker Compose** &nbsp; <img src="docs/tech/caddy.svg" alt="" height="22"> **Caddy** &nbsp; <img src="docs/tech/pino.svg" alt="" height="22"> **Pino** |
| Hosting and compute | <img src="docs/tech/aws-amplify.svg" alt="" height="22"> **Amplify Hosting** &nbsp; <img src="docs/tech/amazon-ec2.svg" alt="" height="22"> **Amazon EC2** &nbsp; <img src="docs/tech/aws-lambda.svg" alt="" height="22"> **AWS Lambda** &nbsp; <img src="docs/tech/esbuild.svg" alt="" height="22"> **esbuild** |
| Telemetry and geospatial indexing | <img src="docs/tech/amazon-simple-queue-service.svg" alt="" height="22"> **Amazon SQS** &nbsp; <img src="docs/tech/amazon-dynamodb.svg" alt="" height="22"> **Amazon DynamoDB** &nbsp; <img src="docs/tech/h3.svg" alt="" height="22"> **H3** |
| Regional briefs | <img src="docs/tech/amazon-bedrock.svg" alt="" height="22"> **Amazon Bedrock** &nbsp; <img src="docs/tech/gemini.svg" alt="" height="22"> **Google Gemini (fallback)** |
| Weather, roads and routing | <img src="docs/tech/openmeteo.png" alt="" height="22"> **Open-Meteo** &nbsp; <img src="docs/tech/osm.svg" alt="" height="22"> **OpenStreetMap / Overpass** &nbsp; <img src="docs/tech/osrm.svg" alt="" height="22"> **OSRM** &nbsp; <img src="docs/tech/googlemaps.svg" alt="" height="22"> **Google Routes (optional)** |
| Optional infrastructure | <img src="docs/tech/aws-systems-manager.svg" alt="" height="22"> **Systems Manager** &nbsp; <img src="docs/tech/amazon-eventbridge.svg" alt="" height="22"> **Amazon EventBridge** &nbsp; <img src="docs/tech/amazon-simple-storage-service.svg" alt="" height="22"> **Amazon S3** &nbsp; <img src="docs/tech/amazon-cloudfront.svg" alt="" height="22"> **Amazon CloudFront** &nbsp; <img src="docs/tech/valkey.svg" alt="" height="22"> **Valkey** |

Express runs on Node.js and handles the HTTP routes, validation and middleware for CORS, security headers, compression and rate limits. Pino logs requests. The weather pipeline combines Open-Meteo forecasts with CAMS air-quality data, nearby METAR observations and optional WAQI station readings.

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

**The deployed path** uses Amplify Hosting for the frontend and an EC2 instance in Mumbai for the Dockerized Express API. Caddy handles HTTPS. Express serves the grid and trip briefs, and the Node.js process runs the refresh schedule and publishes telemetry. The browser loads the prepared highway geometry directly from Amplify, so the API can send compact cell updates without retransmitting road coordinates.

**CloudFront was part of our original deployment plan.** We uploaded the compressed national highway GeoJSON to a private S3 bucket and planned to serve it through CloudFront so browsers could download it from edge caches. AWS blocked distribution creation pending account verification. We opened an AWS Support case and bundled the prepared GeoJSON with the Amplify build so judges could use the national map while verification was pending. The deployed map loads the geometry from the same origin as the frontend.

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

## Physics

### Where the inputs come from

| Input | Source and limitation |
| --- | --- |
| Places, routes and maps | Photon, OSRM, MapLibre and OpenFreeMap with OpenStreetMap data. Google routing and map features can be configured separately. |
| Atmosphere | Open-Meteo weather and CAMS air-quality forecasts. The backend can incorporate nearby METAR reports and optional station data. The route client can fall back to direct model requests. |
| Road attributes | OpenStreetMap via Overpass where available. Bloom can interpolate from neighbors or infer attributes from the road class. Posted limits and lane counts may be incomplete. |
| Highway shapes | The [prepared GeoJSON](public/nh-national-simplified.geojson) preserves segment IDs, road attributes and H3 assignments after Mapshaper simplification. Proposed and under-construction entries are excluded during preparation. |
| Historical blackspots | The [bundled points](src/data/morth_blackspots.json) are approximate and incomplete. Nationwide highway geometry does not imply nationwide crash-site coverage. The optional blackspot table needs a separate point dataset. |

### Visibility from weather, humidity and particles

Bloom first takes the lower of weather-model visibility and a nearby usable METAR observation, when one is available. Fine particulate concentration $P_{2.5}$ and coarse particulate concentration $P_c$ are in $\mu\mathrm{g}/\mathrm{m}^3$. Relative humidity $RH$ is a percentage. Write $\mathrm{clip}(x,a,b)=\min(b,\max(a,x))$ and $[x]_0^1=\mathrm{clip}(x,0,1)$ throughout this section.

```math
\begin{aligned}
P_f &= \max(0,P_{2.5}), \qquad P_c = \max(0,P_{10}-P_f) \\
a_w &= \mathrm{clip}(RH/100,0,0.97) \\
f_{RH} &= \mathrm{clip}\big((1-a_w)^{-0.45},1,4.5\big) \\
\beta_{\mathrm{PM}} &= (8.5\times10^{-6})P_f f_{RH} + (1.6\times10^{-6})P_c \\
V_{\mathrm{PM}} &= \mathrm{clip}\left(\frac{3}{\max(10^{-5},\beta_{\mathrm{PM}})},45,10\,000\right)
\end{aligned}
```

The humidity factor increases fine-particle extinction as particles absorb moisture. Subtracting fine PM from PM10 avoids counting it twice. The extinction coefficient $\beta_{\mathrm{PM}}$ is in inverse metres. The constant $3 \approx -\ln(0.05)$ comes from the Koschmieder contrast convention used here.

```math
V =
\begin{cases}
\min(V_0,V_{\mathrm{PM}}) & P_f+0.25P_c>25 \\
V_0 & \text{otherwise}
\end{cases}
\qquad
V_0 = \min(V_{\mathrm{weather}},V_{\mathrm{METAR}})
```

Without a usable METAR, $V_0$ is the weather estimate alone. Optional WAQI station data is averaged within 20 km using inverse-square weights $w_i=1/\max(0.5,d_i)^2$, with distances $d_i$ in km. For the resulting AQI $I=\sum_i w_i I_i/\sum_i w_i$, the backend estimates PM2.5 by interpolating within its breakpoint band, $P=P_\ell+(I-I_\ell)(P_h-P_\ell)/(I_h-I_\ell)$. This is a station-derived estimate. [Visibility model](backend/services/visibilityPhysics.js) · [Sensor fusion](backend/services/groundSensors.js) · [Browser atmosphere model](src/utils/atmosphere.ts)

### Traction, stopping distance and the reflex test

A vehicle moving at $v=q/3.6$ metres per second for a speed of $q$ km/h covers $vt_r$ before braking. Bloom assumes constant braking deceleration $a=\mu g$ on a level road, with $g=9.81\,\mathrm{m}/\mathrm{s}^2$. The standard reaction time $t_r$ is 1.8 seconds, which adds **50 m** at 100 km/h before braking starts. The reflex test uses the time from the cue to the user's brake input with a minimum of 90 ms.

```math
d_{\mathrm{stop}} = d_{\mathrm{reaction}} + d_{\mathrm{braking}}
= vt_r + \frac{v^2}{2\mu g}
```

```math
\mu = k_{\mathrm{vehicle}}\mu_{\mathrm{road}},
\qquad
\mu_{\mathrm{road}} =
\begin{cases}
0.30 & \text{poor surface or smoothness} \\
0.45 & \text{rain, humidity at least 92 percent, or visibility below 1 km} \\
0.70 & \text{otherwise}
\end{cases}
```

| Vehicle | Brake factor $k_{\mathrm{vehicle}}$ |
| --- | ---: |
| Hatchback | 1.00 |
| SUV | 0.94 |
| Two-wheeler | 0.82 |
| Heavy truck | 0.68 |

If the hazard is $d$ metres away when the reflex-test cue appears, the stopping margin is $d-d_{\mathrm{stop}}$. The simulated impact speed, in km/h, follows from the distance available for braking after reaction.

```math
q_{\mathrm{impact}} =
3.6\sqrt{\max\big(0,v^2-2\mu g\max(0,d-vt_r)\big)}
```

If the vehicle reaches the hazard during the reaction phase, speed is unchanged. If braking uses less than the available distance, impact speed is zero. [Vehicle physics](src/utils/physics.ts) · [Reflex test](src/components/three/ReactionTestOverlay.tsx)

### Estimated speed ceiling and following distance

Bloom converts visibility $V$ into a practical sight distance $D$. The speed ceiling uses 75% of the modeled braking capability and solves the stopping-distance quadratic at that sight distance.

```math
\begin{aligned}
D &= \max(8,\ 0.35V-10) \\
a_c &= 0.75\mu g \\
q_{\mathrm{sight}} &= 3.6\left(\sqrt{(a_ct_r)^2+2a_cD}-a_ct_r\right)
\end{aligned}
```

Let $p$ be the posted speed limit in km/h, capped at 80 for the route's heavy-truck profile. Let $A$, $G$, $S$ and $B$ be atmosphere, road geometry, surface and blackspot risks defined below. The advisory cap combines the posted limit, a risk adjustment and a blackspot cap that approaches 50 km/h or the posted limit, whichever is lower.

```math
\begin{aligned}
r &= \max\big(0.32,\ 1-(0.20G+0.20\max(0,S-0.05)+0.35B+0.18A)\big) \\
p_b &= \min(p,50) \\
p_{\mathrm{cap}} &= \min\big(p,\ p_b+(p-p_b)(1-B),\ \max(15,pr)\big) \\
q_{\mathrm{est}} &= (1-0.10B)\min(q_{\mathrm{sight}},p_{\mathrm{cap}}) \\
d_{\mathrm{follow}} &= \max\left(15,\ 3\frac{q_{\mathrm{est}}}{3.6}\right)
\end{aligned}
```

The suggested gap uses three seconds of travel with a 15 m minimum. Bloom rounds down displayed speed ceilings. These coefficients are planning assumptions and the model has no guarantee of safe stopping on a specific road. [Vehicle physics](src/utils/physics.ts) · [Server speed calculation](backend/services/visibilityPhysics.js)

### Waypoint danger score

The route pipeline samples the road about every 5 km. It accumulates great-circle distances between polyline points using the haversine formula. Here $R$ is roughly 6,371 km, and latitudes $\phi$ and longitude differences $\Delta\ell$ are in radians.

```math
d = 2R\arcsin\sqrt{\sin^2(\Delta\phi/2)+\cos\phi_1\cos\phi_2\sin^2(\Delta\ell/2)}
```

Between adjacent samples at distances $s_1$ and $s_2$, the cockpit interpolates continuous telemetry $X$ as $X=(1-u)X_1+uX_2$ with $u=[(s-s_1)/(s_2-s_1)]_0^1$. It uses the nearest sample for discrete road attributes. [Route sampling](src/utils/geo.ts) · [Cockpit telemetry](src/utils/telemetry.ts)

Visibility risk rises logarithmically between 8 km and 40 m. Fine-particle risk $R_{2.5}$ is obtained by linear interpolation between the PM2.5 breakpoints $(20,0)$, $(60,0.28)$, $(120,0.58)$, $(250,0.88)$ and $(400,1)$, with the end values held outside that range.

```math
\begin{aligned}
R_V &= 1-\frac{\ln(\mathrm{clip}(V,40,8000)/40)}{\ln(8000/40)} \\
R_{\mathrm{PM}} &= \max\big(R_{2.5},0.85[(P_{10}-50)/400]_0^1\big) \\
A &= [0.78\max(R_V,0.90R_{\mathrm{PM}})+0.14(R_V+R_{\mathrm{PM}})]_0^1 \\
G &= [0.60[(11-w)/6]_0^1 + r_{\mathrm{divider}} + r_{\mathrm{lanes}}]_0^1 \\
B &= [(8-d_b)/7]_0^1
\end{aligned}
```

Here $w$ is carriageway width in metres, the divider penalty is 0.45 for an undivided road and zero otherwise, and lane penalties are 0.35 for one lane or fewer, 0.15 for two lanes and zero otherwise. The surface risk $S$ sums surface and smoothness penalties and clips the result to 0–1. For example, a poor surface adds 0.70 and bad smoothness adds 0.55. The blackspot distance $d_b$ is in km, so risk stays at 1 within 1 km and drops to 0 at 8 km. With no nearby record, $B=0$.

```math
\begin{aligned}
W &= 0.45A + 0.22G + 0.18S + 0.15B \\
I_{\mathrm{road}} &= \max\big(0.42G,\ 0.58S,\ B(0.42+0.34A)\big) \\
O &= 0.82\left[\frac{p-q_{\mathrm{est}}}{\max(20,p)}\right]_0^1 \\
\mathrm{Danger} &= \mathrm{round}\left(100[\max(W,\ 0.92A,\ I_{\mathrm{road}},\ 0.58W+0.48O)]_0^1\right)
\end{aligned}
```

This gives a severe individual condition room to raise the score above the weighted average. The nationwide grid uses the same overall score structure with a simplified surface lookup, dry/wet friction and an infrastructure term of $0.72B$ in place of $B(0.42+0.34A)$. Scores are rankings from the model. [Route score](src/utils/physics.ts) · [National grid score](backend/routes/command.js)

### ETA and departure comparison

For each forecast hour the optimizer uses one forecast slice across the waypoints. Segment $i$ has length $\Delta s_i$ in km and uses the estimate from its starting waypoint. The ETA calculation floors the segment speed at 12 km/h and caps it against the baseline route speed before applying that floor.

```math
\begin{aligned}
q_0 &= \frac{s_{\mathrm{route}}}{\max(0.1,T_0/3600)} \\
q_i &= \max(12,\min(q_0,q_{\mathrm{est},i})) \\
T &= \max\left(T_0,\ 3600\sum_i\frac{\Delta s_i}{q_i}\right) \\
C &= 0.65\,D_{\max}+0.35\,\overline D+0.08\mathrm{round}\big((T-T_0)/60\big)
\end{aligned}
```

$T_0$ is the router's baseline ETA in seconds. $D_{\max}$ and $\overline D$ are the peak and rounded mean waypoint danger scores. Bloom chooses the lowest cost $C$, retaining the earlier hour when a later result improves the cost by 0.01 or less. The estimate compares forecast hours using the same route and vehicle. [Departure optimizer](src/utils/forecastOptimizer.ts)

### Light, fog and visibility in the 3D cockpit

The renderer maps visual range to total extinction. It allocates at least the extinction introduced by a particulate cap to haze and treats the remainder as water-droplet fog. $V_{\mathrm{raw}}$ is the weather visibility before the cap. The function $\beta(x)=3/\mathrm{clip}(x,1,100\,000)$ keeps the renderer's denominator in range.

```math
\begin{aligned}
\beta_{\mathrm{total}} &= \beta(V) \\
\beta_{\mathrm{haze}} &= \min\big(\beta_{\mathrm{total}},\max(\beta_{\mathrm{PM}},\beta_{\mathrm{total}}-\beta(V_{\mathrm{raw}}))\big) \\
\beta_{\mathrm{fog}} &= \beta_{\mathrm{total}}-\beta_{\mathrm{haze}} \\
H &= 22+26[(V-80)/1500]_0^1
\end{aligned}
```

The shader applies per-channel extinction multipliers for haze and droplets, with stronger blue attenuation in the haze. At height $z$ above the road, the fog component falls exponentially with scale height $H$ in metres. $\eta$ combines local density variation and scene scale. With each ray step of length $\Delta x$, the Beer–Lambert law defines the transmitted fraction.

```math
\begin{aligned}
\boldsymbol{\beta}(z) &= \eta\left(\boldsymbol{\beta}_{\mathrm{haze}}+\boldsymbol{\beta}_{\mathrm{fog}}e^{-z/H}\right) \\
\mathbf T_{\mathrm{step}} &= \exp\big(-\boldsymbol{\beta}(z)\Delta x\big) \\
\mathbf T_{\mathrm{out}} &= \mathbf T_{\mathrm{in}}\odot\mathbf T_{\mathrm{step}} \\
\Delta\mathbf L &= \mathbf T_{\mathrm{in}}\odot(1-\mathbf T_{\mathrm{step}})
\odot\big(\mathbf L_{\mathrm{ambient}}+\omega_0(\mathbf L_{\mathrm{sun}}+\mathbf L_{\mathrm{lamps}})\big)
\end{aligned}
```

Vector operations above are per color channel. The shader accumulates $\Delta\mathbf L$ and adds it to the transmitted scene. The scattering albedo $\omega_0$ interpolates from 0.97 for droplets to 0.68 for haze according to $\beta_{\mathrm{haze}}/\beta_{\mathrm{total}}$. Lamp contributions use softened inverse-square falloff $1/(r^2+r_0^2)$, where $r_0$ limits brightness very close to a light. Beam angle and cutoff shape the headlight contribution.

```math
\begin{aligned}
P_{\mathrm{HG}}(c,g_s) &= \frac{1-g_s^2}{4\pi(1+g_s^2-2g_sc)^{3/2}}, \qquad c=\cos\theta \\
P(c) &= 0.82P_{\mathrm{HG}}(c,g_s)+0.18P_{\mathrm{HG}}(-c,0.55)
\end{aligned}
```

This two-lobe Henyey–Greenstein phase function adds backscatter to the forward lobe so bright beams can produce a veil of light in fog. $g_s$ interpolates from 0.62 for droplets to 0.55 for haze. Beam pitch, cone width, cutoff and intensity vary with the chosen headlight mode. [Atmosphere model](src/utils/atmosphere.ts) · [Volume shader](src/components/three/volumetrics/SmogVolumeEffect.ts) · [Headlight profiles](src/components/three/beamOptics.ts)

The visible-particle overlay combines fine and coarse pollution signals as $1-(1-F)(1-C)$, where $F=[(P_{2.5}-35)/185]_0^1$ and $C=[(P_{10}-60)/260]_0^1$. Lamp illumination of those particles falls as $e^{-x/R_b}$ along the beam, where $R_b$ is the beam-range parameter. Transmission along the remaining line of sight uses $e^{-\beta d}$ for camera distance $d$. These terms control the visual effect. [Particle intensity](src/utils/atmosphere.ts) · [Particle lighting shader](src/components/three/SmogParticulates.tsx)

<details>
<summary><strong>Solar position and cockpit daylight</strong></summary>

The cockpit derives lighting from the forecast timestamp and waypoint. The Julian day is $\mathrm{JD}=t_{\mathrm{UTC,ms}}/86\,400\,000+2\,440\,587.5$. Set $n=\mathrm{JD}-2\,451\,545$ and express the solar coordinates below in degrees, converting angles consistently when evaluating trigonometric functions.

```math
\begin{aligned}
L &= (280.46+0.9856474n)\bmod 360^\circ \\
M &= (357.528+0.9856003n)\bmod 360^\circ \\
\lambda &= L+1.915\sin M+0.02\sin(2M), \qquad \varepsilon=23.439-0.0000004n \\
\alpha &= \mathrm{atan2}(\cos\varepsilon\sin\lambda,\cos\lambda) \\
\delta &= \arcsin(\sin\varepsilon\sin\lambda) \\
\mathrm{GMST} &= (280.46061837+360.98564736629n)\bmod 360^\circ
\end{aligned}
```

$L$ is mean solar longitude, $M$ is mean anomaly, $\lambda$ is the corrected ecliptic longitude, $\varepsilon$ is obliquity, and $\alpha$ and $\delta$ are right ascension and declination. The local hour angle $H_s$ is $\mathrm{GMST}+\ell-\alpha$ wrapped into $[-180^\circ,180^\circ)$, with $\ell$ the east-positive longitude. At latitude $\phi$, solar elevation $e$ and azimuth $a$ are

```math
\begin{aligned}
e &= \arcsin(\sin\phi\sin\delta+\cos\phi\cos\delta\cos H_s) \\
a &= \big(\mathrm{atan2}(\sin H_s,\cos H_s\sin\phi-\tan\delta\cos\phi)+180^\circ\big)\bmod 360^\circ \\
\mathbf u_{\mathrm{sun}} &= (\cos e\sin(a-\psi),\ \sin e,\ -\cos e\cos(a-\psi))
\end{aligned}
```

The last expression rotates the sun into the scene for vehicle heading $\psi$. Daylight fades in with $x^2(3-2x)$ where $x=[(e+6^\circ)/16^\circ]_0^1$. Streetlights switch on below $2^\circ$. [Solar position and lighting](src/utils/solar.ts)

</details>

<details>
<summary><strong>Optical regression capture</strong></summary>

![Controlled cockpit previews with clear air on the left and dry smog on the right](docs/optical-range-check.png)

The capture illustrates cleaner air and heavier smog. The current humidity-dependent model is covered by the optical regression suite.

```bash
node --test tests/smog-optics.test.mjs
```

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

Technology logos come from the projects’ own sites, the Iconify Logos and Simple Icons collections, and the AWS Architecture Icons package. [Iconify Logos](https://icon-sets.iconify.design/logos/) · [Simple Icons](https://simpleicons.org/) · [AWS Architecture Icons](https://aws.amazon.com/architecture/icons/)
