from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.test import SimpleTestCase

from backend.api import Trip, classify
from backend.geometry import samples
from backend.providers import ProviderError
from backend.risk import rank_key, recommend, risk, summarize
from backend.routing import alternatives
from backend.weather import WIND, Reading, batch, measure

ROAD = {
    "sectionType": "TRAVEL_MODE",
    "travelMode": "truck",
    "startPointIndex": 0,
    "endPointIndex": 1,
}
TRIP = {
    "origin": [-87, 41],
    "destination": [-86, 40],
    "load": 35000,
    "departure": "2099-01-01T06:00:00-06:00",
}


class ApiTests(SimpleTestCase):
    def post(self, **changes):
        return self.client.post(
            "/api/plan", TRIP | changes, content_type="application/json"
        )

    def test_whole_unit_spacing(self):
        for unit, start, end, factor in (("mi", 5, 50, 1), ("km", 10, 80, 1.609344)):
            for spacing in range(start, end + 1):
                form = Trip(data=TRIP | {"interval": spacing, "interval_unit": unit})
                self.assertTrue(form.is_valid(), form.errors)
                self.assertAlmostEqual(
                    form.validated_data["interval"] * factor, spacing
                )

    def test_exact_metric_endpoint(self):
        for km in (10, 16, 23, 40, 80):
            points = samples(
                [[0, 0], [1, 1]], [], km * 3000 / 1609.344, 6300, km / 1.609344
            )
            self.assertEqual(len(points), 4)
            self.assertAlmostEqual(points[1]["miles"] * 1.609344, km)
            self.assertAlmostEqual(
                sum(p["weight"] for p in points), points[-1]["miles"]
            )

    def test_invalid(self):
        for case in [
            {"load": -1},
            {"interval": 0},
            {"interval": 4},
            {"interval": 51},
            {"interval": 6.5},
            {"interval": 9, "interval_unit": "km"},
            {"interval": 81, "interval_unit": "km"},
            {"interval": 10, "interval_unit": "yd"},
            {"destination": TRIP["origin"]},
            {"origin": [0, 91]},
            {"departure": "2020-01-01T00:00:00Z"},
            {"departure": "2099-01-01T00:00:00"},
        ]:
            with self.subTest(case=case):
                self.assertEqual(self.post(**case).status_code, 400)

    @patch(
        "backend.routing.truck_routes",
        side_effect=ProviderError("No truck route found"),
    )
    def test_unavailable(self, routes):
        self.assertEqual(self.post().status_code, 502)
        self.assertEqual(routes.call_args.args[2].hour, 12)

    def test_blank_search(self):
        self.assertEqual(self.client.get("/api/search?q= ").status_code, 400)

    @patch("backend.providers.get_json", return_value={"routes": [{}]})
    @patch.dict("os.environ", TOMTOM_API_KEY="test")
    def test_progress_keys(self, get_json):
        from backend.providers import truck_routes

        truck_routes(TRIP["origin"], TRIP["destination"], datetime.now(UTC))
        params = get_json.call_args.args[1]
        self.assertEqual(params["travelMode"], "truck")
        self.assertEqual(params["avoid"], ["ferries", "carTrains"])
        self.assertIn("ferry", params["sectionType"])
        self.assertEqual(
            params["extendedRouteRepresentation"], ["distance", "travelTime"]
        )


class RiskTests(SimpleTestCase):
    def test_boundaries(self):
        for i, cases in enumerate(
            [
                [
                    (24.999, 0),
                    (25, 1),
                    (34.999, 1),
                    (35, 2),
                    (44.999, 2),
                    (45, 3),
                    (54.999, 3),
                    (55, 4),
                ],
                [
                    (0.0999, 0),
                    (0.1, 1),
                    (0.2499, 1),
                    (0.25, 2),
                    (0.4999, 2),
                    (0.5, 3),
                    (1, 3),
                    (1.001, 4),
                ],
                [
                    (0.4999, 0),
                    (0.5, 1),
                    (0.9999, 1),
                    (1, 2),
                    (1.999, 2),
                    (2, 3),
                    (3, 3),
                    (3.001, 4),
                ],
            ]
        ):
            for value, expected in cases:
                values = [0, 0, 0]
                values[i] = value
                with self.subTest(values=values):
                    self.assertEqual(risk(*values, 0)[0], expected)

    def test_load_and_missing(self):
        for values, expected in [
            ((45, 0, 0, 30000), 3),
            ((45, 0, 0, 30001), 4),
            ((35, 0, 0, 40000), 2),
            ((35, 0, 0, 40001), 3),
            ((55, 0, 0, 0), 4),
            ((25, 0.25, 2, 0), 3),
            ((None, 0, 0, 0), -1),
            ((55, None, 0, 0), 4),
            ((None, 1.1, 0, 0), 4),
        ]:
            self.assertEqual(risk(*values)[0], expected)
        self.assertIn("Severe", risk(45, None, 0, 0)[1])

    def test_weighted(self):
        route = {
            "miles": 10,
            "checkpoints": [{"weight": 8, "risk": 0}, {"weight": 2, "risk": 3}],
        }
        summarize(route)
        self.assertEqual(route["average"], 0.6)
        for risk_index in [4, -1]:
            route["checkpoints"][0]["risk"] = risk_index
            summarize(route)
            self.assertFalse(route["eligible"])
            self.assertIsNone(recommend([route])[0])

    def test_ranking(self):
        def route(name, severe, high, average, time):
            return {
                "id": name,
                "eligible": True,
                "exposure": [0, 0, high, severe, 0, 0],
                "average": average,
                "seconds": time,
            }

        choices = [
            route("A", 10, 0, 0.36, 15600),
            route("B", 0, 5, 0.49, 17100),
            route("C", 0, 15, 0.42, 16200),
        ]
        result = recommend(choices)
        self.assertEqual((result.winner, result.runner_up), ("B", "C"))
        self.assertEqual(
            [r["id"] for r in sorted(choices, key=rank_key)], ["B", "C", "A"]
        )
        choices[1]["eligible"] = False
        self.assertEqual(
            [r["id"] for r in sorted(choices, key=rank_key)], ["C", "A", "B"]
        )
        self.assertEqual(recommend(choices).winner, "C")
        self.assertIn("10.00 fewer High", result[1])
        base = route("A", 1, 1, 1, 100)
        for args in [(0, 2, 2, 200), (1, 0, 2, 200), (1, 1, 0.9, 200), (1, 1, 1, 99)]:
            self.assertEqual(recommend([base, route("B", *args)])[0], "B")
        self.assertEqual(recommend([base, base | {"id": "B"}])[0], "A")

    def test_equal_metric_segments_reach_the_time_tiebreak(self):
        routes = []
        for name, severe, seconds in [("A", 3, 6000), ("B", 4, 7000)]:
            miles = 100000 / 1609.344
            points = samples([[0, 0], [1, 0]], [], miles, seconds, 10 / 1.609344)
            for index, point in enumerate(points):
                point["risk"] = 3 if index == severe else 0
            route = {
                "id": name,
                "checkpoints": points,
                "miles": miles,
                "seconds": seconds,
            }
            summarize(route)
            routes.append(route)
        self.assertEqual(routes[0]["exposure"], routes[1]["exposure"])
        self.assertEqual(routes[0]["average"], 0.3)
        self.assertEqual(recommend(routes).winner, "A")


class TimingTests(SimpleTestCase):
    def test_interpolated_wind_preserves_exact_thresholds(self):
        start = datetime(2026, 12, 1, tzinfo=UTC)
        hour = int(start.timestamp())
        exact = start + timedelta(seconds=1650)
        for low, high, threshold, level in [(47.3, 64.1, 55, 4), (18.4, 32.8, 25, 1)]:
            row = {"hourly": {"time": [hour, hour + 3600], WIND: [low, high]}}
            self.assertEqual(measure(row, exact).wind, threshold)
            for micros, expected in [(-1, level - 1), (0, level), (1, level)]:
                wind = measure(row, exact + timedelta(microseconds=micros)).wind
                self.assertEqual(risk(wind, 0, 0, 30000)[0], expected)

    def test_partial_and_progress(self):
        pts = [[0, 0], [1, 0], [1, 1]]
        progress = [
            {
                "pointIndex": 1,
                "distanceInMeters": 25 * 1609.344,
                "travelTimeInSeconds": 900,
            }
        ]
        result = samples(pts, progress, 62, 3000, 25)
        self.assertEqual([p["weight"] for p in result], [12.5, 25, 18.5, 6])
        self.assertEqual(result[0]["next_vertex"], 1)
        self.assertEqual(result[1]["next_vertex"], 2)
        self.assertEqual(result[-1]["next_vertex"], len(pts))
        self.assertEqual(result[1]["seconds"], 900)
        self.assertEqual(result[1]["point"], [1, 0])
        self.assertEqual(result[-1]["point"], pts[-1])
        for length in (1, 10, 50, 51.1, 62):
            for interval in (10, 25, 50):
                points = samples(pts, [], length, 3600, interval)
                self.assertAlmostEqual(sum(p["weight"] for p in points), length)
                self.assertEqual(len({p["miles"] for p in points}), len(points))

    def test_shared_location_cross_zone(self):
        start = datetime.fromisoformat("2026-12-01T06:00:00-06:00")
        ts = start.timestamp()
        row = {
            "hourly": {
                "time": [ts, ts + 3600],
                WIND: [20, 40],
                "rain": [0, 0.25],
                "showers": [0, 0.25],
                "snowfall": [0, 1],
            }
        }
        self.assertEqual(measure(row, start), Reading(20, 0, 0))
        self.assertEqual(
            measure(row, datetime.fromisoformat("2026-12-01T07:30:00-05:00")),
            Reading(30, 0.5, 1),
        )
        self.assertEqual(
            measure(row, start + timedelta(hours=2)), Reading(None, None, None)
        )

    @patch("backend.weather.get_json", return_value={"hourly_units": {WIND: "km/h"}})
    def test_wrong_units(self, get_json):
        self.assertFalse(batch([(0, 0)], 72))

    def test_expired(self):
        self.assertEqual(self.client.get("/api/plans/gone/corridor").status_code, 410)

    @patch("backend.routing.truck_routes")
    def test_duplicates(self, routes):
        raw = {
            "sections": [ROAD],
            "legs": [{"points": [{"longitude": x, "latitude": 0} for x in (1, 2)]}],
            "summary": {"lengthInMeters": 3000, "travelTimeInSeconds": 300},
        }
        routes.return_value = [raw, raw]
        data, warnings = alternatives(
            TRIP | {"departure": datetime.now(UTC), "interval": 25}
        )
        self.assertEqual(len(data), 1)
        self.assertEqual(routes.call_count, 2)
        self.assertTrue(warnings)


class PlanIntegrationTests(SimpleTestCase):
    @patch("backend.api.forecasts")
    @patch("backend.routing.truck_routes")
    def test_load_changes_eligibility_and_corridor(self, routes, forecasts):
        start = (datetime.now(UTC) + timedelta(hours=1)).replace(microsecond=0)
        current_trip = TRIP | {"departure": start.isoformat()}
        routes.return_value = [
            {
                "sections": [ROAD],
                "legs": [
                    {"points": [{"longitude": x, "latitude": 41} for x in (-87, -86)]}
                ],
                "summary": {"lengthInMeters": 16093, "travelTimeInSeconds": 1800},
            }
        ]
        row = {
            "hourly": {
                "time": [start.timestamp() + 3600 * i for i in range(49)],
                WIND: [45] * 24 + [35] * 24 + [55],
                "rain": [0] * 49,
                "showers": [0] * 49,
                "snowfall": [0] * 49,
            }
        }
        forecasts.side_effect = lambda points, end: {tuple(p): row for p in points}
        for load, expected in [(30000, "A"), (30001, None)]:
            result = self.client.post(
                "/api/plan",
                current_trip | {"load": load},
                content_type="application/json",
            ).json()
            self.assertEqual(result["recommended"], expected)
        grid = self.client.get(f"/api/plans/{result['id']}/corridor").json()
        self.assertEqual(len(grid["frames"]), 49)
        self.assertEqual([grid["frames"][i][0] for i in [0, 24, 48]], [4, 2, 4])
        self.assertEqual(len(grid["cells"]), len(set(map(tuple, grid["cells"]))))
        forecasts.side_effect = None
        forecasts.return_value = {}
        missing = self.client.post(
            "/api/plan", current_trip, content_type="application/json"
        ).json()
        self.assertIsNone(missing["recommended"])
        self.assertGreater(missing["routes"][0]["exposure"][-1], 0)

    @patch("backend.api.forecasts")
    @patch("backend.routing.truck_routes")
    def test_remote_departure_skips_unusable_forecasts(self, routes, forecasts):
        routes.return_value = [
            {
                "sections": [ROAD],
                "legs": [
                    {"points": [{"longitude": x, "latitude": 41} for x in (-87, -86)]}
                ],
                "summary": {"lengthInMeters": 80000, "travelTimeInSeconds": 36000},
            }
        ]
        result = self.client.post(
            "/api/plan", TRIP, content_type="application/json"
        ).json()
        self.assertIsNone(result["recommended"])
        path = f"/api/plans/{result['id']}/corridor"
        grid = self.client.get(path).json()
        self.assertEqual(len(grid["frames"]), 49)
        self.assertEqual(set(grid["frames"][0]), {-1})
        self.assertEqual(
            self.client.get(path, HTTP_ACCEPT_ENCODING="gzip")["Content-Encoding"],
            "gzip",
        )
        forecasts.assert_not_called()
        # A trip that straddles the window still gets its first forecasts.
        forecasts.return_value = {}
        start = datetime.now(UTC) + timedelta(hours=381)
        self.client.post(
            "/api/plan",
            TRIP | {"departure": start.isoformat()},
            content_type="application/json",
        )
        self.assertEqual(forecasts.call_args.args[0], [[-87, 41]])

    @patch("backend.weather.batch")
    def test_batch_reuses_series(self, fetch):
        from django.core.cache import cache

        from backend.weather import forecasts

        cache.clear()
        point = (-75.1, 40.0)
        fetch.return_value = {point: {"hourly": {}}}
        end = datetime.now(UTC) + timedelta(hours=50)
        forecasts([point, point], end)
        forecasts([point], end)
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(fetch.call_args.args[0], [point])


class RoadTests(SimpleTestCase):
    post = ApiTests.post

    @patch("backend.api.forecasts")
    @patch("backend.routing.truck_routes")
    def test_transport_filter(self, routes, weather):
        raw = {
            "legs": [{"points": [{"longitude": x, "latitude": 1} for x in (0, 1)]}],
            "summary": {"lengthInMeters": 20000, "travelTimeInSeconds": 900},
        }
        for sections, status in [
            ([ROAD, {"sectionType": "FERRY"}], 422),
            ([ROAD, {"sectionType": "CAR_TRAIN"}], 422),
            ([ROAD | {"travelMode": "pedestrian"}], 422),
            ([], 502),
            ([ROAD | {"startPointIndex": 1}], 502),
            ([ROAD | {"endPointIndex": 5}], 502),
        ]:
            routes.return_value = [raw | {"sections": sections}]
            self.assertEqual(self.post().status_code, status)
        weather.assert_not_called()
        weather.return_value = {}
        routes.return_value = [
            raw | {"sections": [ROAD, {"sectionType": "FERRY"}]},
            raw
            | {"sections": [ROAD, {"sectionType": "TUNNEL"}], "progress": [None, {}]},
        ]
        data = self.post(interval=5).json()
        self.assertEqual(len(data["routes"]), 1)
        self.assertEqual(len(data["routes"][0]["checkpoints"]), 4)
        self.assertIn("distance-based", data["warnings"][0])


class CoverageTests(SimpleTestCase):
    def test_grid_covers_long_straight_seg_once(self):
        from backend.geometry import grid

        r = {"geometry": {"coordinates": [[0, 0], [3, 0]]}, "miles": 207}
        cells, (dx, _) = grid([r, r])
        self.assertTrue(any(abs(x - 1.5) < dx and y == 0 for x, y in cells))
        self.assertEqual(cells, grid([r])[0])
        self.assertLessEqual(len(cells), 96)

    @patch("backend.weather.get_json")
    def test_bad_times_are_not_usable(self, get_json):
        from backend.weather import UNITS

        for times in [[1, None], [60, 59], ["not a timestamp"], []]:
            get_json.return_value = {"hourly_units": UNITS, "hourly": {"time": times}}
            self.assertFalse(batch([(0, 0)], 72))

    def test_fallback_warning_for_endpoint_only_progress(self):
        notes = []
        result = samples(
            [[0, 0], [1, 0]],
            [
                {
                    "pointIndex": 1,
                    "distanceInMeters": 80467.2,
                    "travelTimeInSeconds": 3600,
                }
            ],
            50,
            3600,
            25,
            warnings=notes,
        )
        self.assertEqual(result[1]["seconds"], 1800)
        self.assertTrue(notes)


class DecisionRegressionTests(SimpleTestCase):
    def test_all_hazards_and_load_edges(self):
        # Independent table oracle, including inclusive precipitation ceilings.
        for wind, base in [
            (0, 0),
            (25, 1),
            (35, 2),
            (44.999, 2),
            (45, 3),
            (54.999, 3),
            (55, 4),
        ]:
            for load in (0, 30000, 30001, 40000, 40001):
                expected = base
                if base == 3 and load > 30000:
                    expected = 4
                if base == 2 and load > 40000:
                    expected = 3
                for rain, r in [
                    (0, 0),
                    (0.1, 1),
                    (0.25, 2),
                    (0.5, 3),
                    (1, 3),
                    (1.01, 4),
                ]:
                    for snow, s in [
                        (0, 0),
                        (0.5, 1),
                        (1, 2),
                        (2, 3),
                        (3, 3),
                        (3.01, 4),
                    ]:
                        self.assertEqual(
                            risk(wind, rain, snow, load)[0], max(expected, r, s)
                        )

    def test_long_trip_and_missing_hour(self):
        start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        series = {
            "time": [start.timestamp() + 3600 * i for i in range(61)],
            WIND: [10] * 60 + [60],
            "rain": [0] * 61,
            "showers": [0] * 61,
            "snowfall": [0] * 61,
        }
        values = measure({"hourly": series}, start + timedelta(hours=59, minutes=30))
        self.assertEqual(values, Reading(35, 0, 0))
        self.assertEqual(classify(values, 40001)[0], 3)
        series[WIND][-1] = None
        self.assertEqual(
            classify(measure({"hourly": series}, start + timedelta(hours=60)), 0)[0], -1
        )

    def test_no_eligible_and_full_precision(self):
        a = {"eligible": False, "id": "A"}
        self.assertIsNone(recommend([a, a | {"id": "B"}])[0])
        a.update(eligible=True, exposure=[0, 0, 1, 0], average=0.301, seconds=1000)
        b = a | {"id": "B", "seconds": 1200, "average": 0.30099}
        self.assertEqual(recommend([a, b])[0], "B")


class InputRegressionTests(SimpleTestCase):
    post = ApiTests.post

    def test_bad_nested_value_returns_useful_client_error(self):
        for params in (
            {"origin": ["bad", 41]},
            {"destination": [-86, "bad"]},
            {"departure": "0001-01-01T01:00+12:00"},
            {"departure": "9999-12-31T21:00-02:00"},
        ):
            with self.subTest(params=params):
                response = self.post(**params)
                self.assertEqual(response.status_code, 400)
                self.assertIsInstance(response.json()["error"], str)

    @patch("backend.providers.tomtom")
    def test_invalid_provider_shapes_do_not_leak(self, api):
        for i, response in enumerate(
            (None, [], {"results": [None]}, {"results": [{"address": {}}]})
        ):
            api.return_value = response
            result = self.client.get("/api/search", {"q": f"sample-{i}"})
            self.assertEqual(result.status_code, 502)
            self.assertIn("TomTom", result.json()["error"])
        for response in (None, [], {"routes": "bad"}):
            api.return_value = response
            self.assertEqual(self.post().status_code, 502)

    @patch("backend.weather.get_json")
    def test_sparse_forecast_preserves_known_hazards(self, get_json):
        from backend.weather import UNITS

        p = (1, 2)
        get_json.return_value = {
            "hourly_units": UNITS,
            "hourly": {
                "time": [0, 3600, 10800],
                WIND: [56, 10, 60],
                "rain": [0, 0, 0.2],
                "showers": [0, 0, 0.1],
                "snowfall": [0, 0, 0],
            },
        }
        row = batch([p], 72)[p]

        def at(ts):
            return measure(row, datetime.fromtimestamp(ts, UTC))

        self.assertEqual(classify(at(0), 30000)[0], 4)
        self.assertEqual(at(7200), Reading(None, None, None))
        self.assertEqual(at(9000), Reading(None, 0.3, 0))
        self.assertEqual(classify(at(10800), 10000)[0], 4)

    @patch("backend.routing.truck_routes")
    def test_repeated_geometry_and_exclusions(self, provider):
        def route(points):
            return {
                "legs": [
                    {"points": [{"longitude": x, "latitude": y} for x, y in points]}
                ],
                "sections": [ROAD | {"endPointIndex": len(points) - 1}],
                "summary": {"lengthInMeters": 100000, "travelTimeInSeconds": 3000},
            }

        straight = route([(0, 0), (1, 0)])
        redundant = route([(0, 0), (0.5, 0), (0.5, 0), (1, 0)])
        different = route([(0, 0), (0.5, 0.3), (1, 0)])
        third = route([(0, 0), (0.5, -0.1), (1, 0)])
        ferry = straight | {"sections": [ROAD, {"sectionType": "FERRY"}]}
        provider.side_effect = [
            [ferry, straight, redundant],
            [straight, different, third],
        ]
        result, warnings = alternatives(
            TRIP | {"departure": datetime.now(UTC), "interval": 25}
        )
        self.assertEqual(len(result), 3)
        self.assertEqual(result[1]["geometry"]["coordinates"][1], [0.5, 0.3])
        self.assertTrue(any("ferry" in w for w in warnings))
        self.assertFalse(any("only" in w for w in warnings))


class AssessmentRegressionTests(SimpleTestCase):
    def test_incomplete_rain_is_a_lower_bound(self):
        for rain, showers, level in [
            (1.01, None, 4),
            (None, 1.01, 4),
            (None, 1, -1),
            (0, None, -1),
            (0.25, 0.75, 3),
        ]:
            row = {
                "hourly": {
                    "time": [0],
                    WIND: [20],
                    "snowfall": [0],
                    "rain": [rain],
                    "showers": [showers],
                }
            }
            obs = measure(row, datetime.fromtimestamp(0, UTC))
            self.assertEqual(classify(obs, 10000)[0], level)
            if rain is None or showers is None:
                self.assertIsNone(obs.rain)
                self.assertEqual(
                    obs.rain_minimum, rain if rain is not None else showers
                )

    def test_decimal_midpoint_deduplication_preserves_bends(self):
        from backend.routing import path_key

        a, b = (-87.1, 41.1), (-86.8, 41.2)
        self.assertEqual(path_key([a, (-86.95, 41.15), b]), path_key([a, b]))
        self.assertNotEqual(path_key([a, (-86.95, 41.15001), b]), path_key([a, b]))
        self.assertNotEqual(path_key([a, b, a, b]), path_key([a, b]))

    @patch("backend.api.forecasts")
    @patch("backend.routing.truck_routes")
    def test_sixty_hour_trip_reaches_the_final_forecast(self, routes, forecasts):
        start = (datetime.now(UTC) + timedelta(hours=1)).replace(microsecond=0)
        routes.return_value = [
            {
                "sections": [ROAD],
                "legs": [
                    {"points": [{"longitude": x, "latitude": 40} for x in (-122, -75)]}
                ],
                "summary": {"lengthInMeters": 4828032, "travelTimeInSeconds": 216000},
            }
        ]
        row = {
            "hourly": {
                "time": [start.timestamp() + 3600 * i for i in range(61)],
                WIND: [20] * 60 + [55],
                "rain": [0] * 61,
                "showers": [0] * 61,
                "snowfall": [0] * 61,
            }
        }
        forecasts.side_effect = lambda points, end: {tuple(p): row for p in points}
        data = self.client.post(
            "/api/plan",
            TRIP
            | {
                "interval": 50,
                "origin": [-122, 40],
                "destination": [-75, 40],
                "departure": start.isoformat(),
            },
            content_type="application/json",
        ).json()
        route = data["routes"][0]
        end = start + timedelta(hours=60)
        self.assertEqual(forecasts.call_args.args[1], end)
        self.assertEqual(len(route["checkpoints"]), 61)
        self.assertEqual(datetime.fromisoformat(route["arrival"]), end)
        self.assertEqual(route["checkpoints"][-1]["eta"], route["arrival"])
        self.assertAlmostEqual(route["exposure"][4], 25)
        self.assertIsNone(data["recommended"])
