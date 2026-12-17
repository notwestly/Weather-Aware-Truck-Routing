import itertools
from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from decimal import Decimal
from math import ceil, isfinite
from typing import NamedTuple

from django.core.cache import cache

from backend.providers import ProviderError, get_json

WIND = "wind_speed_10m"
UNITS = {WIND: "mp/h", "rain": "inch", "showers": "inch", "snowfall": "inch"}
POOL = ThreadPoolExecutor(max_workers=3)


def location(point):
    return tuple(round(x, 4) for x in point)


def valid_series(row):
    if not isinstance(row, dict) or not isinstance(row.get("hourly"), dict):
        return False
    times = row["hourly"].get("time")
    units = row.get("hourly_units")
    return (
        isinstance(units, dict)
        and all(units.get(k) == v for k, v in UNITS.items())
        and isinstance(times, list)
        and bool(times)
        and all(type(t) is int for t in times)
        and all(b > a and (b - a) % 3600 == 0 for a, b in itertools.pairwise(times))
        and all(isinstance(row["hourly"].get(k, []), list) for k in UNITS)
    )


def batch(points, hours):
    try:
        response = get_json(
            "https://api.open-meteo.com/v1/forecast",
            {
                "longitude": ",".join(str(x) for x, y in points),
                "latitude": ",".join(str(y) for x, y in points),
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "timeformat": "unixtime",
                "timezone": "auto",
                "forecast_hours": hours,
                "hourly": ",".join(UNITS),
            },
            "Open-Meteo",
        )
    except ProviderError:
        return {}
    rows = response if isinstance(response, list) else [response]
    if len(rows) != len(points):
        return {}
    return {p: row for p, row in zip(points, rows) if valid_series(row)}


def forecasts(points, end):
    now = datetime.now(UTC)
    hours = min(384, max(72, ceil((end - now).total_seconds() / 3600) + 3))
    keys = {
        (x, y): f"windRainShowersSnow-mph-in:{now:%Y%m%d%H}:{hours}:{x}:{y}"
        for x, y in map(location, points)
    }
    cached = cache.get_many(keys.values())
    result = {p: cached[k] for p, k in keys.items() if k in cached}
    missing = [p for p in keys if p not in result]
    jobs = [
        POOL.submit(batch, missing[i : i + 32], hours)
        for i in range(0, len(missing), 32)
    ]
    for job in jobs:
        fresh = job.result()
        result.update(fresh)
        cache.set_many({keys[p]: row for p, row in fresh.items()}, 900)
    return result


class Reading(NamedTuple):
    wind: float | None
    rain: float | None
    snow: float | None
    rain_minimum: float | None = None


def measure(row, eta) -> Reading:
    """Wind is instantaneous. Rain, showers and snow accumulate in the preceding hour."""
    missing = Reading(None, None, None)
    hourly = row.get("hourly", {})
    times = hourly.get("time", [])
    ts = eta.timestamp()
    j = bisect_left(times, ts)
    if j == len(times) or times[j] - ts >= 3600:
        return missing

    def value(name, index=j):
        series = hourly.get(name, [])
        v = series[index] if index < len(series) else None
        return v if type(v) in (float, int) and isfinite(v) and v >= 0 else None

    wind = value(WIND)
    if times[j] != ts:
        left = value(WIND, j - 1) if j and times[j] - times[j - 1] == 3600 else None
        if left is None or wind is None:
            wind = None
        else:
            # Weight decimal forecasts before dividing so an exact 55 stays 55.
            elapsed = Decimal(str(ts)) - Decimal(str(times[j - 1]))
            wind = float(
                (Decimal(str(left)) * (3600 - elapsed) + Decimal(str(wind)) * elapsed)
                / 3600
            )
    rain, showers = value("rain"), value("showers")
    liquid = None
    if rain is not None and showers is not None:
        liquid = float(Decimal(str(rain)) + Decimal(str(showers)))
    # A missing component makes the total unknown, but the other component
    # can already be above the No Travel threshold.
    lower = (showers if rain is None else rain) if liquid is None else None
    return Reading(wind, liquid, value("snowfall"), lower)
