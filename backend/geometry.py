"""Map TomTom cumulative distances to road geometry and elapsed truck time."""

import itertools
from bisect import bisect_right
from math import asin, ceil, cos, isfinite, radians, sin, sqrt


def samples(points, progress, miles, seconds, interval, *, warnings=None, name=""):
    road = [0.0]
    for (lon, lat), (x, y) in itertools.pairwise(points):
        a = sin(radians(y - lat) / 2) ** 2
        a += cos(radians(lat)) * cos(radians(y)) * sin(radians(x - lon) / 2) ** 2
        road.append(road[-1] + 2 * asin(sqrt(min(1, a))))
    if not road[-1] or miles <= 0:
        raise ValueError("Zero-length route")

    anchors = [(0.0, 0.0, 0.0)]
    for item in progress if isinstance(progress, list) else []:
        if not isinstance(item, dict) or type(item.get("pointIndex")) is not int:
            continue
        if not all(
            isinstance(item.get(k), (float, int)) and isfinite(item[k])
            for k in ("distanceInMeters", "travelTimeInSeconds")
        ):
            continue
        index = item["pointIndex"]
        distance = item["distanceInMeters"] / 1609.344
        elapsed = item["travelTimeInSeconds"]
        last_mile, last_pos, last_time = anchors[-1]
        if (
            0 < index < len(points) - 1
            and last_mile < distance < miles
            and last_pos < road[index] < road[-1]
            and last_time <= elapsed <= seconds
        ):
            anchors.append((distance, road[index], elapsed))
    if len(anchors) == 1 and warnings is not None and miles > interval:
        warnings.append(f"Route {name} uses distance-based ETA estimates.")
    anchors.append((miles, road[-1], seconds))

    anchor_miles = [a[0] for a in anchors]
    offsets = [
        i * interval
        for i in range(ceil(miles / interval))
        if i * interval < miles - 1e-9
    ] + [miles]
    result = []
    for i, offset in enumerate(offsets):
        j = min(bisect_right(anchor_miles, offset), len(anchors) - 1)
        m0, r0, t0 = anchors[j - 1]
        m1, r1, t1 = anchors[j]
        fraction = (offset - m0) / (m1 - m0)
        position = r0 + fraction * (r1 - r0)
        if i == 0 or i == len(offsets) - 1:
            point = points[0 if i == 0 else -1]
            k = 1 if i == 0 else len(points)
        else:
            k = bisect_right(road, position)
            ratio = (position - road[k - 1]) / (road[k] - road[k - 1])
            lon, lat = points[k - 1]
            x, y = points[k]
            delta = (x - lon + 180) % 360 - 180
            point = [(lon + ratio * delta + 180) % 360 - 180, lat + ratio * (y - lat)]
        before, after = offsets[max(0, i - 1)], offsets[min(len(offsets) - 1, i + 1)]
        result.append(
            {
                "point": point,
                # First road vertex after this stop, so playback retains every bend.
                "next_vertex": k,
                "miles": offset,
                "seconds": t0 + fraction * (t1 - t0),
                "weight": (after - before) / 2,
            }
        )
    return result


def grid(routes):
    # Snap the union to a local grid, adding a one-cell shoulder on each side.
    lat = routes[0]["geometry"]["coordinates"][0][1]
    scale = max(0.15, cos(radians(lat)))
    spacing = max(1, max(r["miles"] for r in routes) / 20)
    while True:
        dx, dy = spacing / (69 * scale), spacing / 69
        cells = set()
        for route in routes:
            points = route["geometry"]["coordinates"]
            for (x, y), (lon, lat) in itertools.pairwise(points):
                # Walk the segment at half-cell spacing, including sparse motorway sections.
                steps = max(1, ceil(2 * max(abs(lon - x) / dx, abs(lat - y) / dy)))
                for k in range(steps + 1):
                    cells.add(
                        (
                            round((x + (lon - x) * k / steps) / dx),
                            round((y + (lat - y) * k / steps) / dy),
                        )
                    )
        area = {
            (i + a, j + b)
            for i, j in cells
            for a, b in [(0, 0), (-1, 0), (1, 0), (0, -1), (0, 1)]
        }
        if len(area) <= 96:
            return [
                [round(i * dx, 4), round(j * dy, 4)]
                for i, j in sorted(area)
                if abs(i * dx) <= 180 and abs(j * dy) <= 90
            ], [dx, dy]
        spacing *= 1.25
