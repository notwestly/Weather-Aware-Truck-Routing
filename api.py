from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from providers import ProviderError, search


@api_view(["GET"])
def geocode(request):
    q = request.query_params.get("q", "").strip()
    if not 2 <= len(q) <= 120:
        return Response({"error": "Enter a city or address (2–120 characters)."}, status=400)
    try:
        return Response(search(q))
    except ProviderError as exc:
        return Response({"error": str(exc)}, status=502)


urlpatterns = [path("api/search", geocode)]
