# Bloom backend

Node.js 22 / Express 5. Run `npm install` and `npm run dev` from this directory for the local API. Without AWS settings, routes use OSRM, air and weather use Open-Meteo, the cache is in memory, blackspots use the bundled approximate MoRTH JSON, SQS is a no-op, and `/api/brief` degrades cleanly to a local telemetry summary.

## Nationwide highway geometry

The checked-in `src/data/national_highways.json` is a **10-corridor sample**, not a nationwide government dataset. Obtain an authorized GeoJSON or GeoJSONL export of the National Highways Network layer from [PM GatiShakti Public](https://ugi.pmgatishakti.gov.in/) or another official government source. Keep its source URL and license with the export. The government portal may require registration; this repository does not scrape it or assert that sample corridors are official coverage.

Run `npm run prep:nh -- path/to/official-export.geojson` to generate `backend/data/nh-national.geojson` (relative to the repository root). The importer accepts `FeatureCollection` GeoJSON or one Feature per line in GeoJSONL, reads NH number and optional road attributes, drops proposed roads, divides long polylines into approximately 35 km pieces, stamps H3 resolution-4 IDs, and records source metadata. Inspect `metadata.inputCount`, `skipped`, `segmentCount`, map coverage, and any assumed lane data before publishing. You can pass an output path and official source URL as the second and third arguments.

For S3 (e.g. `bloom-nh-geodata`), `npm run publish:nh -- data/nh-national.geojson bloom-nh-geodata` uploads a versioned, immutable object using the current IAM identity. Publish it through a browser-readable S3 or CDN URL with CORS for the Amplify origin. Set both backend `NH_GEOJSON_URL` and frontend build variable `VITE_NH_GEOJSON_URL` to that exact object URL. Alternatively, copy the prepared file into `backend/data/` before building the API image or mount it through `NH_GEOJSON_PATH`. The backend grid and frontend geometry must use the **same prepared file**. Set `NH_SOURCE_REQUIRED=true` in production so missing geometry fails readiness instead of silently showing the sample. The default coverage gate requires at least 1,000 segments across 250 H3 resolution-4 cells; tune `NH_MIN_SEGMENTS` and `NH_MIN_CELLS` only after inspecting the official export.

## AWS deployment settings

Copy `.env.example` to `.env` for local configuration. In production, set `AWS_REGION=ap-south-1`, `API_DOMAIN`, `ALLOWED_ORIGINS`, `REDIS_URL` (`rediss://` for Valkey TLS), `SQS_QUEUE_URL` (`bloom-telemetry-queue`), `DYNAMODB_TABLE_PREFIX=bloom`, `BEDROCK_MODEL_ID=apac.amazon.nova-lite-v1:0`, `NH_SOURCE_REQUIRED=true`, and `REQUIRE_AWS_SERVICES=true`. Set `SSM_PARAMETER_PREFIX` to load `GOOGLE_SERVER_API_KEY`, `WAQI_API_TOKEN`, `PREWARM_SECRET`, and optionally managed service URLs from Parameter Store at startup. The EC2 instance profile needs `ssm:GetParametersByPath`, applicable `kms:Decrypt`, `sqs:SendMessageBatch`, `sqs:GetQueueAttributes`, `dynamodb:Query`/`Scan`/`DescribeTable` on `bloom-*` tables, and `bedrock:InvokeModel` on `apac.amazon.nova-lite-v1:0`. Give the Docker container access to instance-role credentials; IMDSv2 in bridge networking may require a metadata hop limit of 2. Never commit real `.env` values.

On EC2, build with `docker compose up -d --build` from `backend/`. Compose runs the API and Caddy (`valkey` is available under `--profile local`). `GET /api/health` checks liveness. `GET /api/health/ready` returns 503 when required geometry or managed services are unavailable.

The API schedules a grid refresh every eight hours when nationwide geometry is required or configured. On startup it restores the last complete grid for that geometry and refreshes if the snapshot is missing or due. `GET /api/command/nh-grid` serves the most recent complete snapshot, including during a refresh or provider outage. Compose persists it in the `nh_grid_data` volume. For a direct Node deployment, set `NH_GRID_SNAPSHOT_PATH` to a file in an existing writable persistent directory. `POST /internal/refresh-nh-grid` and `POST /internal/prewarm` require `x-prewarm-secret`.

## SQS and Lambda

The API publishes telemetry and high-danger events asynchronously in SQS batches of at most 10 to `bloom-telemetry-queue`. Build the two Lambda bundles with `npm run build:lambda`. Zip `lambda/dist/indexer.js` and `lambda/dist/refresh.js` separately, each at its ZIP root, and set the handler to `indexer.handler` or `refresh.handler` respectively. The indexer runs as a standard **non-VPC** Node 22 Lambda consuming SQS and batch-writing to DynamoDB (`bloom-telemetry-history` with 7-day TTL and `bloom-danger-alerts` with 2-hour TTL). Set `DYNAMODB_TABLE_PREFIX=bloom` and `AWS_REGION=ap-south-1`, connect the SQS queue as an event source, enable `ReportBatchItemFailures`, configure a dead-letter queue and a visibility timeout longer than the Lambda timeout.

The optional refresh Lambda runs **outside the VPC** so it can call the public API and SSM without NAT. Set `API_BASE_URL=https://<api-domain>`, `PREWARM_SECRET_PARAMETER=<SSM parameter name>`, and `AWS_REGION`. Grant `ssm:GetParameter` and applicable `kms:Decrypt`. EventBridge can invoke it with `{"action":"corridors"}` to prewarm corridor summaries. Leave any recurring `{"action":"grid"}` rule disabled when the API's eight-hour schedule is active. A manually invoked grid refresh through this Lambda needs a timeout of at least nine minutes to allow for paced requests.

Seed an approved nationwide point-accurate MoRTH blackspot GeoJSON with `npm run seed:blackspots -- path/to/blackspots.geojson` after setting `DYNAMODB_TABLE_PREFIX=bloom` (writes H3 Res-5 partitioned items to `bloom-blackspots` in chunks of 25). The bundled file is approximate centroids only. WAQI station AQI is converted to a PM2.5-equivalent estimate and tagged as inferred; it is not a direct PM2.5 mass measurement.

## API smoke checks

- `GET /api/health/ready` should be 200 with `geometryCoverage: "imported"`.
- `GET /api/command/nh-grid` should return the expected imported `segmentCount`, H3 cells, and a recent `syncedAt`.
- `POST /internal/refresh-nh-grid` should be 403 without the secret and 200 with it.
- `POST /api/route`, `/api/atmosphere`, `/api/roads`, `/api/blackspots`, `/api/brief` should return current route telemetry and uncached Pan-India briefs; `GET /api/command/point` should enrich a clicked NH point.
- Confirm SQS messages reach the indexer and appear in `bloom-telemetry-history` and `bloom-danger-alerts` before depending on trends or alerts.

Visibility uses daylight 5% contrast (`K=3.0`), continuous humidity growth, and an 8.5 m²/g urban PM2.5 extinction coefficient. `effectiveVisibilityM` is MOR; `drivingSightRangeM = max(8 m, 0.35 × MOR − 10 m)`. A high AQI can floor low CAMS PM2.5, with the raw model value and inferred provenance retained in the response.
