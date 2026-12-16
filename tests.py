from unittest.mock import patch
from django.test import SimpleTestCase
from providers import ProviderError

TRIP = dict(origin=[-87, 41], destination=[-86, 40], load=35000, departure="2099-01-01T06:00:00-06:00")


class ApiTests(SimpleTestCase):
    def post(self, **changes):
        return self.client.post("/api/plan", TRIP | changes, content_type="application/json")

    def test_invalid(self):
        for case in [dict(load=-1), dict(interval=20), dict(destination=TRIP["origin"]),
                     dict(origin=[0, 91]), dict(departure="2020-01-01T00:00:00Z"),
                     dict(departure="2099-01-01T00:00:00")]:
            with self.subTest(case=case):
                self.assertEqual(self.post(**case).status_code, 400)

    @patch("api.truck_routes", side_effect=ProviderError("No truck route found"))
    def test_unavailable(self, routes):
        self.assertEqual(self.post().status_code, 502)
        self.assertEqual(routes.call_args.args[2].hour, 12)

    def test_blank_search(self):
        self.assertEqual(self.client.get("/api/search?q= ").status_code, 400)

    @patch("providers.get_json", return_value={"routes": [{}]})
    @patch.dict("os.environ", TOMTOM_API_KEY="test")
    def test_progress_keys(self, get_json):
        from providers import truck_routes
        from datetime import datetime, timezone
        truck_routes(TRIP["origin"], TRIP["destination"], datetime.now(timezone.utc))
        params = get_json.call_args.args[1]
        self.assertEqual(params["travelMode"], "truck")
        self.assertEqual(params["extendedRouteRepresentation"], ["distance", "travelTime"])
