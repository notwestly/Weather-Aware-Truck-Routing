# RouteCast

## Drop 4 · Frontend preview

This one-page React preview uses local sample data for search, truck paths, risk, recommendations and 49 forecast frames. Only the basemap needs internet access. The routes are schematic and cannot be used for navigation or crossing validation.

1. Install Node 22.12+ and run `npm.cmd ci` followed by `npm.cmd run dev`.
2. Open http://127.0.0.1:5173. Select a route or checkpoint. Play or scrub the simulated forecast from departure through +48 hours.
3. Use **Edit trip** to switch between Chicago–Indianapolis and Bag-ong Baroy–Marawi City. The US sample starts in Chicago Central time. Switch units in the header and change the spacing to 5, 10, 25 or 50 miles or the equivalent in kilometers.
4. Use **3D** for a tilted view and the frame icon to fit the trip. On small screens the trip panel collapses below the map.

### Checks

- `npm.cmd run build` checks TypeScript including stylesheet imports and builds the frontend.
- With Vite running, install the test browser with `.\node_modules\.bin\playwright.cmd install firefox` and run `npm.cmd test`. The Firefox suite blocks the Django API and uses the preview data.

### Earlier drops · backend reference

Django and the provider adapters remain in the repository for integration work. The current interface runs independently. For offline backend tests with Python 3.12:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python manage.py test
```

For direct API testing, copy `.env.example` to `.env`, configure the TomTom server key locally, then run `.\.venv\Scripts\python manage.py runserver 127.0.0.1:8000`. The existing API accepts intervals of 10, 25 and 50 miles.

### Drop 1

Search for a city or street and select an address to center the map. TomTom handles geocoding through Django. MapLibre displays OpenFreeMap tiles with OpenMapTiles and OpenStreetMap attribution. Internet access is required.

### Drop 2

Enter an origin and destination, pick search results and choose a future departure in the browser's displayed time zone. TomTom Routing v1 supplies truck geometry, travel time and distance. Cargo is not gross vehicle weight. This planner does not certify vehicle clearance or replace posted road restrictions. Run `.\.venv\Scripts\python manage.py test` for offline API checks.

### Drop 3

- The API asks TomTom for two alternatives to the fastest truck route, then retries with shortest routing if necessary. Exact duplicate geometries are removed. Fewer than three routes can be returned. Departure uses the browser's local offset and the API calculates in UTC. Checkpoint popups display the forecast location's time zone when available.
- Checkpoints use road geometry and cumulative TomTom time and distance. Missing progress falls back to uniform elapsed time by distance. Each interval contributes half to each endpoint, including the last short interval.
- [Open-Meteo](https://open-meteo.com/en/docs) supplies hourly forecasts. Wind is interpolated at the ETA. Rain plus showers and snowfall use the hourly accumulation ending at or just after the ETA. Thresholds use full values, with shared boundaries assigned to the higher class except 1.00 in/hr rain and 3.0 in/hr snow, which remain Severe.
- Wind changes class at 25, 35, 45 and 55 mph. At 35–<45 mph, loads above 40,000 lb raise the risk to Severe. At 45–<55 mph, loads above 30,000 lb trigger No Travel. Rain changes at 0.10, 0.25, 0.50 and above 1.00 in/hr. Snow changes at 0.5, 1.0, 2.0 and above 3.0 in/hr.
- Worst hazard wins. Routes with missing forecasts or No Travel are excluded. Compare Severe miles, High miles, weighted average (Low 0 through Severe 3) and seconds in order. Exact ties keep provider order.
- The corridor uses a coarser grid spanning all route paths. The app loads 49 hours separately from the route comparison. Moving the slider updates the map locally while route risk stays tied to truck arrival times.

### Local limits

Plans use a single-process Django cache for 30 minutes. Weather series expire after 15 minutes. Requests are batched and forecasts beyond provider coverage are unknown. Grid cells approximate a local projection, intended for regional road trips. Provider quotas and outages may limit live results. This development server is for local use only.
