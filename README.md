# Weather-Aware-Truck-Routing
RouteCast helps truck drivers compare road trips by weather, cargo weight and time.

## Local setup

Use Python 3.12 and Node 22.12+ on Windows. From the project root run:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd ci
.\node_modules\.bin\playwright.cmd install firefox
```

Create a local `.env` from `.env.example` and set TOMTOM_API_KEY with Search and Routing access. Never prefix the server key with VITE_. Start these in separate terminals:

```powershell
.\.venv\Scripts\python manage.py runserver 127.0.0.1:8000
npm.cmd run dev
```

Open http://127.0.0.1:5173. Run `npm.cmd run build` for TypeScript and production compilation. With both servers running, `npm.cmd test` runs live Firefox checks and consumes provider requests.

## Phase 1

Search for a city or street and select an address to center the map. TomTom handles geocoding through Django. MapLibre displays OpenFreeMap tiles with OpenMapTiles and OpenStreetMap attribution. Internet access is required.

## Phase 2

Enter an origin and destination, pick search results and choose a future departure in the browser's displayed time zone. TomTom Routing v1 supplies truck geometry, travel time and distance. Cargo is not gross vehicle weight. This planner does not certify vehicle clearance or replace posted road restrictions. Run `.\.venv\Scripts\python manage.py test` for offline API checks.

## Phase 3

- The API asks TomTom for two alternatives to the fastest truck route, then retries with shortest routing if necessary. Exact duplicate geometries are removed. Fewer than three routes can be returned. Departure uses the browser's local offset and the API calculates in UTC. Checkpoint popups display the forecast location's time zone when available.
- Checkpoints use road geometry and cumulative TomTom time and distance. Missing progress falls back to uniform elapsed time by distance. Each interval contributes half to each endpoint, including the last short interval.
- [Open-Meteo](https://open-meteo.com/en/docs) supplies hourly forecasts. Wind is interpolated at the ETA. Rain plus showers and snowfall use the hourly accumulation ending at or just after the ETA. Thresholds use full values, with shared boundaries assigned to the higher class except 1.00 in/hr rain and 3.0 in/hr snow, which remain Severe.
- Wind changes class at 25, 35, 45 and 55 mph. At 35–<45 mph, loads above 40,000 lb raise the risk to Severe. At 45–<55 mph, loads above 30,000 lb trigger No Travel. Rain changes at 0.10, 0.25, 0.50 and above 1.00 in/hr. Snow changes at 0.5, 1.0, 2.0 and above 3.0 in/hr.
- Worst hazard wins. Routes with missing forecasts or No Travel are excluded. Compare Severe miles, High miles, weighted average (Low 0 through Severe 3) and seconds in order. Exact ties keep provider order.
- The corridor uses a coarser grid spanning all route paths. The app loads 49 hours separately from the route comparison. Moving the slider updates the map locally while route risk stays tied to truck arrival times.

### Local limits

Plans use a single-process Django cache for 30 minutes. Weather series expire after 15 minutes. Requests are batched and forecasts beyond provider coverage are unknown. Grid cells approximate a local projection, intended for regional road trips. Provider quotas and outages may limit live results. This development server is for local use only.
