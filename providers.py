import os
import time
from urllib.parse import quote

import httpx
from django.core.cache import cache


class ProviderError(Exception):
    """Safe message for the client, never includes request URLs or keys."""


def get_json(url, params, service):
    for attempt in range(2):
        try:
            response = httpx.get(url, params=params, timeout=12)
            if response.status_code < 500:
                break
        except httpx.HTTPError:
            if attempt:
                raise ProviderError(f"{service} is unreachable. Try again.") from None
        time.sleep(.25)
    if response.status_code != 200:
        raise ProviderError(f"{service} returned {response.status_code}. Check your request or try later.")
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
        for item in data.get("results", []):
            addr, pos = item["address"], item["position"]
            found.append({"label": addr["freeformAddress"] + ", " + addr["countryCode"],
                          "point": [pos["lon"], pos["lat"]]})
        cache.set(key, found, 1800)
    return found
