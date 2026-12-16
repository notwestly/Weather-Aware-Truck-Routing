"""Keep complete, road-only truck paths, including genuine road bridges and tunnels."""

from datetime import timedelta
from math import isclose

from backend.geometry import samples
from backend.providers import ProviderError, truck_routes


class NoRoadRoute(ProviderError):
    pass


def check_sections(raw, last):
    end = 0
    for section in raw["sections"]:
        kind = section["sectionType"]
        if kind in {"FERRY", "CAR_TRAIN"}:
            raise NoRoadRoute("Ferry or car-train segment")
        if kind == "TRAVEL_MODE":
            if section["travelMode"] != "truck":
                raise NoRoadRoute("Non-truck segment")
            start, stop = section["startPointIndex"], section["endPointIndex"]
            if start != end or stop <= start:
                raise ValueError("Disconnected travel sections")
            end = stop
    if end != last:
        raise ValueError("Incomplete truck coverage")


def route_info(raw, departure, index):
    summary = raw["summary"]
    points = [[p["longitude"], p["latitude"]] for p in raw["legs"][0]["points"]]
    seconds = summary["travelTimeInSeconds"]
    if (
        len(raw["legs"]) != 1
        or len(points) < 2
        or any(not (-180 <= x <= 180 and -90 <= y <= 90) for x, y in points)
    ):
        raise ValueError("Invalid route geometry")
    if not (0 < seconds <= 31536000 and 0 < summary["lengthInMeters"] <= 50000000):
        raise ValueError("Invalid route totals")
    check_sections(raw, len(points) - 1)
    return {
        "id": chr(65 + index),
        "geometry": {"type": "LineString", "coordinates": points},
        "miles": summary["lengthInMeters"] / 1609.344,
        "seconds": seconds,
        "arrival": (departure + timedelta(seconds=seconds)).isoformat(),
    }


def path_key(points):
    """Ignore redundant vertices for comparison only, preserving bends and U-turns."""
    path = []
    for x, y in points:
        if path and (x, y) == path[-1]:
            continue
        if len(path) >= 2:
            (a, b), (c, d) = path[-2:]
            if (
                isclose(
                    (c - a) * (y - d), (d - b) * (x - c), rel_tol=1e-12, abs_tol=1e-14
                )
                and (c - a) * (x - c) + (d - b) * (y - d) > 0
            ):
                path.pop()
        path.append((x, y))
    return tuple(path)


def alternatives(trip):
    routes, warnings, seen = [], [], set()
    excluded = malformed = False
    for preference in ("fastest", "shortest"):
        try:
            options = truck_routes(
                trip["origin"], trip["destination"], trip["departure"], 2, preference
            )
        except ProviderError:
            if routes:
                break
            raise
        for option in options:
            try:
                route = route_info(option, trip["departure"], len(routes))
            except NoRoadRoute:
                excluded = True
                continue
            except (KeyError, IndexError, ValueError, TypeError, OverflowError):
                malformed = True
                continue
            points = route["geometry"]["coordinates"]
            fingerprint = path_key(points)
            if fingerprint in seen:
                continue
            try:
                route["checkpoints"] = samples(
                    points,
                    option.get("progress") or [],
                    route["miles"],
                    route["seconds"],
                    trip["interval"],
                    warnings=warnings,
                    name=route["id"],
                )
            except ValueError:
                malformed = True
                continue
            seen.add(fingerprint)
            routes.append(route)
            if len(routes) == 3:
                break
        if len(routes) == 3:
            break
    if not routes:
        if malformed:
            raise ProviderError(
                "TomTom did not provide a complete, verifiable truck path."
            )
        raise NoRoadRoute(
            "No continuous truck road route found. Ferry and car-train sections are excluded."
        )
    if excluded:
        warnings.append("Excluded routes with a ferry, train or non-truck segment.")
    if malformed:
        warnings.append("Skipped a route with incomplete road data.")
    if len(routes) < 3:
        warnings.append(
            f"TomTom returned only {len(routes)} distinct truck route(s) after retry."
        )
    return routes, warnings
