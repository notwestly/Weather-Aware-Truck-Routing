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
