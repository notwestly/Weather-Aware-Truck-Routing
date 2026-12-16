# RouteCast

A one-page React and Django planner for comparing truck routes against the forecast at each stop. The [editable driver and engineering guide](docs/RouteCast-Guide.docx) includes a live trip, a worked recommendation, risk tables, setup and verification results.

## Run locally on Windows

The tested environment used Python 3.12.3 and Node.js 26.3.0. Run these commands from the repository root in PowerShell.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd ci
.\node_modules\.bin\playwright.cmd install firefox
```

Copy `.env.example` to `.env` and set `TOMTOM_API_KEY` for geocoding and routing. Keep it outside Git and the browser bundle. Start the servers in separate terminals.

```powershell
.\.venv\Scripts\python manage.py runserver 127.0.0.1:8000
```

```powershell
npm.cmd run dev
```

Open the [planner](http://127.0.0.1:5173/) and choose a future departure. The [demo](http://127.0.0.1:5173/?demo=1) needs only Vite and an internet connection for map tiles. It simulates routes, forecasts and a recommendation for Chicago–Indianapolis or Sominot–Marawi. Never use the demo for navigation.

## Compare trips

- Select a match for each address. **Recent trips** stores up to five successful pairs of stops in the browser, separately for live and demo use. Recalling a pair refreshes departure. **Clear all** removes the stored pairs for that mode.
- Departure defaults to US Pacific time. Changing time zone preserves the instant. Skipped daylight-saving times are rejected and repeated times use the first occurrence. The trip uses UTC internally. Cards show the chosen trip zone. Checkpoints show local time and the trip clock when they differ.
- The initial cargo weight is 10,000 lb. **Units** changes weight and distance independently. A zero slider setting selects Auto, which submits 5 mi or 10 km. Choose any whole step from 5–50 mi or 10–80 km. The two scales remember their own choices during the session.
- To repeat a live test, try Chicago, IL to Indianapolis, IN with 35,000 lb and 25 mi spacing. Select a route or a checkpoint. The recommendation stays on the winning route while the blue selection follows the driver.
- Play or scrub +0 through +48 hours. Switching Risk, Wind, Rain or Snow preserves the running timeline. Manual scrubbing and hiding the weather pause playback. The slider previews corridor weather at one time, while each route keeps the score calculated at its own checkpoint ETAs.

## API and scoring

| Request | Behavior |
| --- | --- |
| `GET /api/search?q=…` | Find cities or addresses. Points use longitude, then latitude. |
| `POST /api/plan` | Accept `origin`, `destination`, offset-aware `departure`, `load` in whole pounds, integer `interval` and `interval_unit` (mi or km). Omitted interval and unit default to 25 mi for older clients. Return a plan ID, routes, reasons, recommendation and warnings. |
| `GET /api/plans/{id}/corridor` | Return a deduplicated corridor grid and 49 frames of risk, wind, liquid precipitation and snow. Expired plan IDs return HTTP 410. Plan again to refresh. |

[TomTom Routing v1](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) supplies commercial truck geometry, distance and time. The server requests two alternatives and retries once with shortest routing if needed. It excludes duplicate paths, ferries, car trains and discontinuous truck sections. Fewer than three usable paths may remain. Road bridges and tunnels are allowed. This checks provider metadata and cannot certify each crossing, restriction or clearance. Cargo alone does not describe gross vehicle weight.

The server interpolates cumulative distance and travel time along each road. Without usable intermediate progress it estimates time in proportion to road distance. Each interval contributes half its length to each endpoint, including a short final interval.

[Open-Meteo](https://open-meteo.com/en/docs) provides hourly data. Wind is interpolated at each ETA. Rain plus showers and snowfall use the hour ending at or immediately after arrival. Values are classified before rounding.

| Risk | Wind (mph) | Rain (in/h) | Snow (in/h) |
| --- | ---: | ---: | ---: |
| Low | <25 | <0.10 | <0.5 |
| Moderate | 25 to <35 | 0.10 to <0.25 | 0.5 to <1 |
| High | 35 to <45 | 0.25 to <0.50 | 1 to <2 |
| Severe | 45 to <55 | 0.50 to 1.00 | 2 to 3 |
| No Travel | ≥55 | >1.00 | >3 |

At 35 to under 45 mph, loads over 40,000 lb raise wind risk to Severe. At 45 to under 55 mph, loads over 30,000 lb trigger No Travel. The worst hazard wins. No Travel and incomplete routes stay visible but cannot win. Known No Travel conditions remain decisive even if another measurement is missing.

Rank eligible routes by Severe miles, High miles, distance-weighted average risk (Low 0 through Severe 3), then travel seconds. Exact ties preserve provider order. If none qualify, the app gives no recommendation.

## Verification

Run the browser tests with both servers running. Live cases contact TomTom and Open-Meteo. To avoid live trip requests, specify `planner.spec.ts recovery.spec.ts playback.spec.ts` after `--`. Both suites still load map tiles.

```powershell
.\.venv\Scripts\python manage.py test
npm.cmd run build
npm.cmd test
npm.cmd run test:chrome
```

Chrome must be installed for the last command. Local checks on December 17, 2026 passed 32 offline backend tests and the same 19 browser scenarios in Firefox and Chrome. The full timeline test exercises 49 frames on each of four layers. Its slowest layer measured 15 ms in Firefox and 9 ms in Chrome at the 95th percentile from input to canvas update. Timing depends on hardware and excludes the final screen refresh.

## Operation and limitations

- MapLibre GL JS displays [OpenFreeMap](https://openfreemap.org/) tiles with OpenMapTiles and OpenStreetMap attribution. WebGL and network access are required for the interactive basemap. The map library loads separately and triggers Vite’s large-chunk warning.
- The grid approximates a regional corridor. Gray means unknown. Provider quotas, outages and forecast horizons can affect results. Forecasts are batched in groups of up to 32 locations with three concurrent workers. The app requests up to 384 hours, subject to provider coverage.
- Weather series expire after 15 minutes. Plan handles use a separate 30-minute local cache. The development configuration serves localhost. Before hosting, configure allowed hosts, a stable `DJANGO_SECRET_KEY`, a production web server for the Vite build and Django API, and shared plan storage if running multiple workers. Do not expose the local development servers.

## Drop history

| Drop | Change |
| --- | --- |
| 1–3 | Map search, truck routing, ETA sampling, risk and recommendations. |
| 4–6 | Responsive comparison, simulated preview, road filtering, unit controls and weather playback. |
| 7–9 | Coverage gaps, threshold checks, ranking and live browser tests. |
| 10 | Recent trips, native mile and kilometer spacing, new default load. |
| 11 | Compact map layout, retry and input validation. |
| 12 | Continuous layer switching and independent forecast recovery. |
| 13 | Separate map loading, compressed API responses, reusable overlays and two-browser checks. |
| 14 | Partial precipitation, long journeys, stale responses and blocked-route tests. |
| 15 | Reproducible setup and editable Word guide. |
