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


@api_view(["POST"])
def plan(request):
    form = Trip(data=request.data)
    if not form.is_valid():
        return Response({"error": str(next(iter(form.errors.values()))[0])}, status=400)
    trip = form.validated_data
    try:
        raw = truck_routes(trip["origin"], trip["destination"], trip["departure"])
        return Response({"routes": [route_info(raw[0], trip["departure"], 0)]})
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)


urlpatterns = [path("api/search", geocode), path("api/plan", plan)]
