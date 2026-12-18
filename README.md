# RouteCast

Compare up to three truck routes on one page. RouteCast uses React and Django to check wind, rain and snow at the **time the truck is expected to reach each checkpoint**.

**Quick tour** · Start the frontend below, then open the [simulated example](http://127.0.0.1:5173/?demo=1). The first card is the recommendation. Choose another card to inspect it, tap a dot for the local forecast, then use **Start trip** to simulate that route. **End trip** returns to the comparison. The [five-page Word guide](docs/RouteCast-Study-Guide.docx) covers the math, chart, code and walkthrough. The earlier [Drop 15 guide](docs/RouteCast-Guide.docx) describes the previous interface.

## Deploy the full app

[Set up RouteCast on Render](https://render.com/deploy?repo=https://github.com/notwestly/Weather-Aware-Truck-Routing) or create a Blueprint from this repository on branch `main`. Leave the path as `render.yaml`. Review the single Free web service and enter `TOMTOM_API_KEY` in Render's secret field. Render generates `DJANGO_SECRET_KEY` and supplies the allowed hostname. Never paste keys into Git, Vite or a recording.

The Docker build compiles React. Django serves the page at `/`, the assets and the API on the same HTTPS origin. Gunicorn uses one worker with four threads so the forecast request can read the plan. A restart clears the cache. Find routes again if a plan expires. A free service can take about a minute to wake up.

Verify `/api/health` returns `{"status":"ok"}`, then open the root URL signed out and plan a live trip. Check a checkpoint and the +48 h forecast. Demo mode bypasses the API.

**Optional Vercel frontend.** Deploy Render first. In Vercel choose Vite at the repository root, build with `npm run build` and publish `dist`. Set `ROUTECAST_ORIGIN` to the public Render URL including `https://` with no path. The static rules in `vercel.json` send requests to `api/relay.js`, which reads the URL at runtime. Keep both secrets on Render. Redeploy after changing the URL and verify `/api/health` on Vercel.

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

- Type a location and select a match, or select **Choose on map** next to either field. In live mode, click a point and drag the pin to adjust it. The route provider can snap each point to a nearby road. In the demo, pick a labeled sample pin. Use **Cancel** or Escape to leave pin selection.
- Press **Find routes** to compare the options. The letters identify fixed paths. The cards run from best to worst eligible score, then show any blocked or incomplete options. Only eligible trips have an active **Start trip** button.
- **Recent trips** saves up to five pairs of stops on this browser only after you start a trip. Demo and live lists are separate. Recalling a trip refreshes departure. **Clear all** removes the stored pairs for that mode.
- Departure defaults to US Pacific time. Changing time zone preserves the instant. Skipped daylight-saving times are rejected and repeated times use the first occurrence. The trip uses UTC internally. Cards show the chosen trip zone. Checkpoints show local time and the trip clock when they differ.
- The initial cargo weight is 10,000 lb. **Units** changes weight and distance independently. A zero slider setting selects Auto, which submits 5 mi or 10 km. Choose any whole step from 5–50 mi or 10–80 km. The two scales remember their own choices during the session.
- To repeat a live test, try Chicago, IL to Indianapolis, IN with 35,000 lb and 25 mi spacing. Select a route or a checkpoint. The recommendation stays on the winning route while the blue selection follows the driver.
- Play or scrub +0 through +48 hours. Switching Risk, Wind, Rain or Snow preserves the running timeline. Manual scrubbing and hiding the weather pause playback. The slider previews corridor weather at one time, while each route keeps the score calculated at its own checkpoint ETAs.

## Simulate a trip

1. Choose an eligible route and press **Start trip**. The truck follows the selected path. Use **Truck view** beside Units to switch between a pitched follow camera and an overview.
2. Choose 1×, 2×, 4×, 8×, 16× or 32×. At 1×, a second represents one minute on the planned trip. The marker pauses briefly at each checkpoint. Use **Pause**, **Next**, **Resume** or **Replay** to inspect the trip. The simulation has no GPS feed or turn-by-turn instructions.
3. Weather tracks the most recent whole hour of the trip up to +48 h. Switch layers freely. Playing or scrubbing the forecast lets you explore independently. **Sync** returns to the truck’s clock.
4. **End trip** restores every route and its original score. Live plans use the provider’s road coordinates. Demo paths and weather are illustrative, so use live mode for road geometry.

## API and scoring

| Request | Behavior |
| --- | --- |
| `GET /api/search?q=…` | Find cities or addresses. Points use longitude, then latitude. |
| `POST /api/plan` | Accept `origin`, `destination`, offset-aware `departure`, `load` in whole pounds, integer `interval` and `interval_unit` (mi or km). Omitted interval and unit default to 25 mi for older clients. Return a plan ID, ranked routes, recommendation, runner-up, reason and warnings. |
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

### Why a longer trip can win

**Exposure** means estimated miles in a weather risk class. For example, a 62 mi trip sampled at 0, 25, 50 and 62 mi assigns those four stops 12.5, 25, 18.5 and 6 mi. Each stop represents half the road on each side. The last 12 mi contribute 6 mi to each endpoint. If the four levels are Low, High, Moderate and Low, the average is (0 × 12.5 + 2 × 25 + 1 × 18.5 + 0 × 6) / 62 = **1.105 out of 3**. This index describes route conditions. It cannot predict crashes or road strength.

In the simulated Chicago example with 5 mi spacing and 10,000 lb, **Route B** avoids the High wind risk on C. A takes less time but includes Severe weather. B beats A on the first comparison and C on the second. In calm conditions a different route can win on time. Display rounding happens after ranking.

## Verification

Run the browser tests with both servers running. Live cases contact TomTom and Open-Meteo. To avoid live trip requests, specify `planner.spec.ts recovery.spec.ts playback.spec.ts map.spec.ts journey.spec.ts` after `--`. Both suites still load map tiles.

```powershell
.\.venv\Scripts\python manage.py test
npm.cmd run build
npm.cmd test
npm.cmd run test:chrome
```

Chrome must be installed for the last command. The tests cover exact cutoffs, load overrides, short final intervals, local time, missing data, blocked alternatives, map pins, trip history, small displays, provider errors and forecast playback. The timeline test measures input to canvas update. This excludes the final screen refresh.

**Live checks on December 17, 2026** used departure 03:09 UTC. Each trip returned three distinct paths. The checks reconstructed the weights, hazard levels, eligible order and arrival times from each response. Results change with traffic, weather and departure.

| Trip | Spacing | Load | Winner | Distance | Time | Stops incl. endpoints |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Dallas to Austin | 10 mi | 30,000 lb | A | 195.9 mi | 2 h 47 min | 21 |
| Chicago to Indianapolis | 25 mi | 35,000 lb | A | 183.4 mi | 2 h 53 min | 9 |
| Seattle to Portland | 50 mi | 40,001 lb | A | 181.0 mi | 3 h 9 min | 5 |

Chicago's mile 25 ETA was 03:40:25 UTC. Interpolated wind was 6.38 mph, with no rain or snow, so the checkpoint was Low. The corridor returned 49 hourly frames for 83 unique cells. Provider tests also covered Redding to San Francisco and Sominot to Marawi. The synthetic demo is separate from these observations.

## Operation and limitations

- MapLibre GL JS displays [OpenFreeMap](https://openfreemap.org/) tiles with OpenMapTiles and OpenStreetMap attribution. WebGL and network access are required for the interactive basemap. The map library loads separately and triggers Vite’s large-chunk warning.
- The grid approximates a regional corridor. Gray means unknown. Provider quotas, outages and forecast horizons can affect results. Forecasts are batched in groups of up to 32 locations with three concurrent workers. The app requests up to 384 hours, subject to provider coverage.
- Weather series expire after 15 minutes. Plan handles use a separate 30-minute local cache. Configure shared plan storage before adding more workers or instances. Do not expose the local development servers.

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
| 16 | Map pins, sorted comparisons, reasons and history for started trips. |
| 17 | Wind interpolation, equal distances, pin interaction and small-screen regressions. |
| 18 | Live scoring checks at 10, 25 and 50 miles and a worked explanation. |
| 19 | Truck simulation, checkpoint pauses, follow camera and forecast sync. |
| 20 | Playback checks on both browsers and heading correction for duplicate vertices. |
| 21 | Assessment review, reproducible examples and the updated Word study guide. |
