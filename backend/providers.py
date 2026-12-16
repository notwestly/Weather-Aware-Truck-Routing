import os
import time
from hashlib import sha256
from urllib.parse import quote

import httpx
from django.core.cache import cache


class ProviderError(Exception):
    """Safe message for the client, never includes request URLs or keys."""


HTTP = httpx.Client(timeout=12)


def get_json(url, params, service):
    for attempt in range(2):
        try:
            response = HTTP.get(url, params=params)
            if response.status_code < 500:
                break
        except httpx.HTTPError:
            if attempt:
                raise ProviderError(f"{service} is unreachable. Try again.") from None
        time.sleep(0.25)
    if response.status_code != 200:
        raise ProviderError(
            f"{service} returned {response.status_code}. Check your request or try later."
        )
    try:
        return response.json()
    except ValueError:
        raise ProviderError(f"{service} returned unreadable data.") from None


def tomtom(path, **params):
    key = os.getenv("TOMTOM_API_KEY")
    if not key:
        raise ProviderError("TomTom is not configured. Set the server key in .env.")
    return get_json("https://api.tomtom.com/" + path, dict(params, key=key), "TomTom")


def search(query):
    key = "place:" + quote(query.lower(), safe="")
    found = cache.get(key)
    if found is None:
        data = tomtom(f"search/2/geocode/{quote(query, safe='')}.json", limit=5)
        found = []
        if not isinstance(data, dict) or not isinstance(data.get("results"), list):
            raise ProviderError("TomTom returned invalid search results.")
        for item in data["results"]:
            try:
                addr, pos = item["address"], item["position"]
                x, y = pos["lon"], pos["lat"]
                label, country = addr["freeformAddress"], addr["countryCode"]
                if not (
                    isinstance(label, str)
                    and label
                    and isinstance(country, str)
                    and -180 <= x <= 180
                    and -90 <= y <= 90
                ):
                    raise ValueError
            except (KeyError, TypeError, ValueError):
                raise ProviderError("TomTom returned an invalid location.") from None
            found.append({"label": f"{label}, {country}", "point": [x, y]})
        cache.set(key, found, 1800)
    return found


def truck_routes(start, end, departure, alternatives=0, preference="fastest"):
    coords = ":".join(f"{lat},{lon}" for lon, lat in (start, end))
    key = (
        "route:"
        + sha256(
            str((coords, departure.isoformat(), alternatives, preference)).encode()
        ).hexdigest()
    )
    cached = cache.get(key)
    if cached is not None:
        return cached
    data = tomtom(
        f"routing/1/calculateRoute/{coords}/json",
        travelMode="truck",
        vehicleCommercial="true",
        avoid=["ferries", "carTrains"],
        sectionType=["ferry", "carTrain", "travelMode"],
        maxAlternatives=alternatives,
        routeType=preference,
        departAt=departure.isoformat().replace("+00:00", "Z"),
        extendedRouteRepresentation=["distance", "travelTime"],
    )
    if not isinstance(data, dict) or not isinstance(data.get("routes"), list):
        raise ProviderError("TomTom returned invalid routing data.")
    if not data["routes"]:
        raise ProviderError("No truck route found. Check the two addresses.")
    cache.set(key, data["routes"], 120)
    return data["routes"]
