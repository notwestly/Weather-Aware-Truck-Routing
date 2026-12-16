from uuid import uuid4
from django.core.cache import cache
from geometry import samples, grid
from risk import risk, summarize, recommend
from weather import forecasts, location, measure
from datetime import datetime, timedelta, timezone

from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from providers import ProviderError, search, truck_routes


@api_view(["GET"])
def geocode(request):
    q = request.query_params.get("q", "").strip()
    if not 2 <= len(q) <= 120:
        return Response({"error": "Enter a city or address (2–120 characters)."}, status=400)
    try:
        return Response(search(q))
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)


class Trip(serializers.Serializer):
    origin = serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2)
    destination = serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2)
    load = serializers.IntegerField(min_value=0)
    interval = serializers.ChoiceField([10, 25, 50], default=25)
    departure = serializers.CharField()

    def validate(self, attrs):
        for point in [attrs["origin"], attrs["destination"]]:
            if not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
                raise serializers.ValidationError("Invalid coordinates.")
        if attrs["origin"] == attrs["destination"]:
            raise serializers.ValidationError("Choose two different locations.")
        try:
            date = parse_datetime(attrs["departure"])
        except ValueError:
            date = None
        if not date or not date.tzinfo:
            raise serializers.ValidationError("Include your time zone in the departure.")
        attrs["departure"] = date.astimezone(timezone.utc)
        if attrs["departure"] <= datetime.now(timezone.utc):
            raise serializers.ValidationError("Choose a future departure.")
        return attrs


def route_info(raw, departure, index):
    summary = raw["summary"]
    points = [[p["longitude"], p["latitude"]] for p in raw["legs"][0]["points"]]
    seconds = summary["travelTimeInSeconds"]
    return dict(id=chr(65 + index), geometry={"type": "LineString", "coordinates": points},
                miles=summary["lengthInMeters"] / 1609.344, seconds=seconds,
                arrival=(departure + timedelta(seconds=seconds)).isoformat())



def alternatives(trip):
    routes, warnings, seen = [], [], set()
    for preference in ("fastest", "shortest"):
        try:
            options = truck_routes(trip["origin"], trip["destination"], trip["departure"],
                                   2, preference)
        except ProviderError:
            if routes:
                break
            raise
        for option in options:
            route = route_info(option, trip["departure"], len(routes))
            points = route["geometry"]["coordinates"]
            fingerprint = tuple(map(tuple, points))
            if fingerprint in seen:
                continue
            seen.add(fingerprint)
            try:
                route["checkpoints"] = samples(points, option.get("progress", []),
                                               route["miles"], route["seconds"], trip["interval"])
            except ValueError:
                continue
            if not option.get("progress"):
                warnings.append(f"Route {route['id']} uses distance-based ETA estimates.")
            routes.append(route)
            if len(routes) == 3:
                return routes, warnings
    if not routes:
        raise ProviderError("Choose locations farther apart.")
    warnings.append(f"TomTom returned only {len(routes)} distinct truck route(s) after retry.")
    return routes, warnings


@api_view(["POST"])
def plan(request):
    form = Trip(data=request.data)
    if not form.is_valid():
        return Response({"error": str(next(iter(form.errors.values()))[0])}, status=400)
    trip = form.validated_data
    departure = trip["departure"]
    try:
        routes, warnings = alternatives(trip)
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)
    end = departure + timedelta(seconds=max(r["seconds"] for r in routes))
    series = forecasts([c["point"] for r in routes for c in r["checkpoints"]], end)
    for route in routes:
        for c in route["checkpoints"]:
            eta = departure + timedelta(seconds=c["seconds"])
            row = series.get(location(c["point"]), {})
            wind, rain, snow = measure(row, eta)
            level, reason = risk(wind, rain, snow, trip["load"])
            c.update(eta=eta.isoformat(), zone=row.get("timezone", "UTC"),
                     wind=wind, rain=rain, snow=snow, risk=level, reason=reason)
        summarize(route)
    recommended, reason = recommend(routes)
    plan_id = uuid4().hex
    cache.set("trip:" + plan_id, (*grid(routes), departure, trip["load"]), 1800)
    return Response(dict(id=plan_id, routes=routes, recommended=recommended,
                         reason=reason, warnings=warnings, departure=departure.isoformat()))


@api_view(["GET"])
def corridor(request, plan_id):
    saved = cache.get("trip:" + plan_id)
    if not saved:
        return Response({"error": "Plan expired. Find routes again."}, status=410)
    cells, size, start, load = saved
    series = forecasts(cells, start + timedelta(hours=48))
    frames = []
    for hour in range(49):
        eta = start + timedelta(hours=hour)
        frames.append([risk(*measure(series.get(location(p), {}), eta), load)[0] for p in cells])
    return Response(dict(cells=cells, size=size, frames=frames))


urlpatterns = [
    path("api/search", geocode),
    path("api/plan", plan),
    path("api/plans/<str:plan_id>/corridor", corridor),
]
