# RouteCast

A one-page React and Django truck planner that compares road routes using weather at estimated arrival times.

## Run locally on Windows

Use Node 22.12+ and Python 3.12. From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd ci
.\node_modules\.bin\playwright.cmd install firefox
```

Create `.env` using `.env.example` and set TOMTOM_API_KEY for Search and Routing. Keep it server-side. Run these commands in separate terminals:

```powershell
.\.venv\Scripts\python manage.py runserver 127.0.0.1:8000
npm.cmd run dev
```

Open [the live planner](http://127.0.0.1:5173/). The [labeled demo](http://127.0.0.1:5173/?demo=1) uses simulated search, paths, weather and recommendations. It requires only Vite and an internet connection for the basemap. Never use demo geometry for navigation.

## Verification

- `.\.venv\Scripts\python manage.py test` runs backend tests without network access.
- `npm.cmd run build` checks TypeScript and CSS imports and produces the Vite build.
- `npm.cmd test` runs Firefox with both servers running, including live provider calls. Use `npm.cmd test -- planner.spec.ts` for demo-only browser checks.

## Drop 9 · End-to-end review

Firefox tests exercise the React form, asynchronous search and planning requests, Django, route selection, weather data, layer visibility and forecast playback. The live cases use Chicago–Indianapolis at 25 miles and Sominot–Marawi at 5 miles. Routes and weather vary with departure. The demo suite blocks the API and checks several viewport sizes, unit conversion, daylight saving and changes to the rendered map.

## Drop 8 · Decision checks

A separate test matrix covers 1,260 combinations of wind, cargo load, rain and snow. Additional cases cover travel beyond 48 hours, partial forecasts, unavailable recommendations and precision-sensitive ties.

## Drop 7 · QA fixes

- Fixed gaps in the corridor grid along long straight segments. Reject malformed hourly series and flag forecast windows beyond available data.
- The Units menu separates load and distance. The trip keeps its selected time zone when switching samples.
- The earlier Firefox test assumed demo data on the live planner. Demo checks now open the explicit demo URL.

## Drop 6 · Forecast controls

Open **Units** in the header to switch between lb/kg and mi/km. Change the time zone under Edit trip. Use the sun button to hide or show the overlay and the menu for risk, wind, rain or snow. Colored surfaces interpolate the sampled grid for display. They do not show flooding. The corridor data loads once, and the server reuses identical route results for two minutes.

## Drop 5 · Road routing and live weather

- Both TomTom attempts request commercial truck routing and avoid ferries and car trains. The backend rejects returned paths with such sections or incomplete truck-mode coverage. Road bridges and tunnels remain eligible. Provider metadata cannot certify every physical crossing.
- Choose 5, 10, 25 or 50 miles. The distance switch displays equivalent kilometers. Time entry defaults to US Pacific time. Changing the zone preserves the instant. Repeated daylight-saving times use the first occurrence. Skipped times are rejected.

## Drop 4 · Frontend preview

- Collapse the planner, select a route or checkpoint, toggle the pitched view, and scrub 49 weather frames. Use **Edit trip** to change cargo and **Try demo** to inspect simulated weather without API usage.
- The frontend, backend and tests live in separate folders. Generated dependencies and test artifacts stay outside version control.

## Drop 1

Search for a city or street and select an address to center the map. TomTom handles geocoding through Django. MapLibre displays OpenFreeMap tiles with OpenMapTiles and OpenStreetMap attribution. Internet access is required.

## Drop 2

Enter an origin and destination, pick search results and choose a future departure in the browser's displayed time zone. TomTom Routing v1 supplies truck geometry, travel time and distance. Cargo is not gross vehicle weight. This planner does not certify vehicle clearance or replace posted road restrictions. Run `.\.venv\Scripts\python manage.py test` for offline API checks.

## Drop 3

- The API asks TomTom for two alternatives to the fastest truck route, then retries with shortest routing if necessary. Exact duplicate geometries are removed. Fewer than three routes can be returned. Departure uses the selected time zone and the API calculates in UTC. Checkpoint popups display the forecast location's time zone when available.
- Checkpoints use road geometry and cumulative TomTom time and distance. Missing progress falls back to uniform elapsed time by distance. Each interval contributes half to each endpoint, including the last short interval.
- [Open-Meteo](https://open-meteo.com/en/docs) supplies hourly forecasts. Wind is interpolated at the ETA. Rain plus showers and snowfall use the hourly accumulation ending at or just after the ETA. Thresholds use full values, with shared boundaries assigned to the higher class except 1.00 in/hr rain and 3.0 in/hr snow, which remain Severe.
- Wind changes class at 25, 35, 45 and 55 mph. At 35–<45 mph, loads above 40,000 lb raise the risk to Severe. At 45–<55 mph, loads above 30,000 lb trigger No Travel. Rain changes at 0.10, 0.25, 0.50 and above 1.00 in/hr. Snow changes at 0.5, 1.0, 2.0 and above 3.0 in/hr.
- Worst hazard wins. Routes with missing forecasts or No Travel are excluded. Compare Severe miles, High miles, weighted average (Low 0 through Severe 3) and seconds in order. Exact ties keep provider order.
- The corridor uses a coarser grid spanning all route paths. The app loads 49 hours separately from the route comparison. Moving the slider updates the map locally while route risk stays tied to truck arrival times.

### Local limits

Plans use a single-process Django cache for 30 minutes. Weather series expire after 15 minutes. Requests are batched and forecasts beyond provider coverage are unknown. Grid cells approximate a local projection, intended for regional road trips. Provider quotas and outages may limit live results. This development server is for local use only.
