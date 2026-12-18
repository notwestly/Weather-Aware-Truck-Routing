from datetime import UTC, datetime, timedelta
from uuid import uuid4

from django.core.cache import caches
from django.http import JsonResponse
from django.urls import path
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from backend.geometry import grid
from backend.providers import ProviderError, search
from backend.risk import rank_key, recommend, risk, summarize
from backend.routing import NoRoadRoute, alternatives
from backend.weather import Reading, forecasts, location, measure

# Keep plan handles out of the provider cache, where a long trip can insert
# hundreds of weather series in a single request.
plans = caches["plans"]


def classify(reading: Reading, load):
    return risk(
        reading.wind,
        reading.rain,
        reading.snow,
        load,
        rain_minimum=reading.rain_minimum,
    )


def forecast_limit():
    return datetime.now(UTC) + timedelta(hours=384)


@api_view(["GET"])
def geocode(request):
    q = request.query_params.get("q", "").strip()
    if not 2 <= len(q) <= 120:
        return Response(
            {"error": "Enter a city or address (2–120 characters)."}, status=400
        )
    try:
        return Response(search(q))
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)


class Trip(serializers.Serializer):
    origin = serializers.ListField(
        child=serializers.FloatField(), min_length=2, max_length=2
    )
    destination = serializers.ListField(
        child=serializers.FloatField(), min_length=2, max_length=2
    )
    load = serializers.IntegerField(min_value=0)
    interval = serializers.IntegerField(default=25)
    interval_unit = serializers.ChoiceField(["mi", "km"], default="mi")
    departure = serializers.CharField()

    def validate(self, attrs):
        unit = attrs["interval_unit"]
        low, high = (10, 80) if unit == "km" else (5, 50)
        if not low <= attrs["interval"] <= high:
            raise serializers.ValidationError(
                f"Choose a spacing from {low} to {high} {unit}."
            )
        if unit == "km":
            attrs["interval"] /= 1.609344
        for point in [attrs["origin"], attrs["destination"]]:
            if not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
                raise serializers.ValidationError("Invalid coordinates.")
        if attrs["origin"] == attrs["destination"]:
            raise serializers.ValidationError("Choose two different locations.")
        try:
            date = parse_datetime(attrs["departure"])
            if not date or not date.tzinfo:
                raise serializers.ValidationError(
                    "Include your time zone in the departure."
                )
            attrs["departure"] = date.astimezone(UTC)
            # Reserve enough headroom for the longest accepted route.
            if attrs["departure"].year >= 9999:
                raise OverflowError
        except (ValueError, OverflowError):
            raise serializers.ValidationError("Enter a valid departure date.") from None
        if attrs["departure"] <= datetime.now(UTC):
            raise serializers.ValidationError("Choose a future departure.")
        return attrs


@api_view(["POST"])
def plan(request):
    form = Trip(data=request.data)
    if not form.is_valid():
        detail = form.errors
        while isinstance(detail, (dict, list)):
            detail = (
                next(iter(detail.values())) if isinstance(detail, dict) else detail[0]
            )
        return Response({"error": str(detail)}, status=400)
    trip = form.validated_data
    departure = trip["departure"]
    try:
        routes, warnings = alternatives(trip)
    except NoRoadRoute as exc:
        return Response({"error": str(exc)}, status=422)
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)
    end = departure + timedelta(seconds=max(r["seconds"] for r in routes))
    horizon_seconds = (forecast_limit() - departure).total_seconds()
    points = [
        c["point"]
        for r in routes
        for c in r["checkpoints"]
        if c["seconds"] < horizon_seconds
    ]
    series = forecasts(points, end) if points else {}
    for route in routes:
        for c in route["checkpoints"]:
            eta = departure + timedelta(seconds=c["seconds"])
            row = series.get(location(c["point"]), {})
            reading = measure(row, eta)
            level, reason = classify(reading, trip["load"])
            c.update(
                eta=eta.isoformat(),
                zone=row.get("timezone", "UTC"),
                **reading._asdict(),
                risk=level,
                reason=reason,
            )
        summarize(route)
    if any(r["exposure"][-1] for r in routes):
        warnings.append("Missing forecast hours exclude affected routes from ranking.")
    if max(end, departure + timedelta(hours=48)) >= datetime.now(UTC) + timedelta(
        hours=383
    ):
        warnings.append(
            "Parts of the trip or 48-hour forecast exceed the forecast window. Unavailable hours appear gray."
        )
    decision = recommend(routes)
    plan_id = uuid4().hex
    plans.set("trip:" + plan_id, (*grid(routes), departure, trip["load"]), 1800)
    return Response(
        {
            "id": plan_id,
            "routes": sorted(routes, key=rank_key),
            "recommended": decision.winner,
            "runner_up": decision.runner_up,
            "reason": decision.reason,
            "warnings": warnings,
            "departure": departure.isoformat(),
        }
    )


@api_view(["GET"])
def corridor(request, plan_id):
    saved = plans.get("trip:" + plan_id)
    if not saved:
        return Response({"error": "Plan expired. Find routes again."}, status=410)
    cells, size, start, load = saved
    series = (
        forecasts(cells, start + timedelta(hours=48))
        if start < forecast_limit()
        else {}
    )
    rows_by_cell = [series.get(location(p), {}) for p in cells]
    frames = []
    values = {"wind": [], "rain": [], "snow": []}
    for hour in range(49):
        eta = start + timedelta(hours=hour)
        observations = [measure(row, eta) for row in rows_by_cell]
        frames.append([classify(conditions, load)[0] for conditions in observations])
        for i, rows in enumerate(values.values()):
            rows.append(
                [
                    round(row[i], 4) if row[i] is not None else None
                    for row in observations
                ]
            )
    return Response({"cells": cells, "size": size, "frames": frames, "values": values})


def health(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("api/health", health),
    path("api/search", geocode),
    path("api/plan", plan),
    path("api/plans/<str:plan_id>/corridor", corridor),
]
