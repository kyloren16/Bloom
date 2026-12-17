# Drishti API

Requires Node.js 22. From `backend/`, run `npm install` and `npm run dev`. No credentials are required: routing uses OSRM, place search uses Nominatim, weather and air forecasts use Open-Meteo, cache uses memory, and blackspots use the bundled GeoJSON.

Copy `.env.example` to `.env` to configure optional Google, WAQI, Valkey, Redpanda, and OpenSearch services. The server reads environment variables; load `.env` through your process manager or shell. `GET /api/health` reports which optional services are active.

The frontend calls `/api/atmosphere` and `/api/anchor` first. When the backend is unavailable, it uses its direct Open-Meteo path with a local PM-based visual visibility estimate for route safety and rendering; ground sensors are unavailable in that mode. Local Vite proxies `/api` to port 3000. For a separately hosted frontend, set `VITE_DRISHTI_API_BASE_URL` to the public API URL ending in `/api` when building the frontend, and add that frontend origin to `ALLOWED_ORIGINS`.

API requests:

- `POST /api/route`: `{ "origin": { "lat": 28.6139, "lng": 77.209 }, "destination": { "lat": 27.1767, "lng": 78.0081 }, "via": [] }`
- `POST /api/atmosphere`, `/api/roads`, `/api/blackspots`: `{ "waypoints": [{ "lat": 28.6, "lng": 77.2 }] }`; roads also accepts `stepHints` from `/api/route`.
- `GET /api/places?q=Agra`, `GET /api/anchor`, `GET /api/corridors/live`.
- `POST /internal/prewarm` requires the `x-prewarm-secret` header matching `PREWARM_SECRET`.

The bundled `src/data/morth_blackspots.json` contains approximate North India centroids. The API returns `locationAccuracy: "approximate_centroid"`; it does not imply surveyed point precision or nationwide coverage. WAQI map bounds provides station AQI, which is converted to an estimated PM2.5 concentration and flagged with `pm25DerivedFromAqi`; it is not a direct PM2.5 measurement.

For EC2, set `API_DOMAIN`, `GRAFANA_DOMAIN`, `PREWARM_SECRET`, and managed service URLs in `.env`, then run `docker compose up -d --build`. Provision DNS and TLS ingress for Caddy. Schedule `POST /internal/prewarm` every 15 minutes with EventBridge Scheduler and keep the secret in the request header. For laptop infrastructure, run `docker compose --profile local up -d --build`; the API defaults to the profile's Valkey and OpenSearch hostnames. To seed the bundled blackspots, run `npm run seed:blackspots` with `OPENSEARCH_NODE` set. To seed an approved nationwide GeoJSON with point coordinates and unique feature `id` properties, run `npm run seed:blackspots -- path/to/blackspots.geojson`.
