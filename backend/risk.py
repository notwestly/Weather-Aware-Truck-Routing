"""Pure scoring and comparison. All miles and thresholds use unrounded values."""

from bisect import bisect_right
from typing import NamedTuple

LEVELS = ["Low", "Moderate", "High", "Severe", "No Travel"]


def risk(wind, rain, snow, load, *, rain_minimum=None):
    partial = rain is None and rain_minimum is not None
    if partial:
        rain = rain_minimum
    hazards = []
    if wind is not None:
        level = bisect_right([25, 35, 45, 55], wind)
        rule = ["Wind", "Wind ≥25 mph", "Wind ≥35 mph", "Wind ≥45 mph", "Wind ≥55 mph"][
            level
        ]
        if (level == 3 and load > 30000) or (level == 2 and load > 40000):
            rule = f"{rule} and load over {30000 if level == 3 else 40000:,} lb"
            level += 1
        hazards.append((level, rule))
    if rain is not None:
        level = 4 if rain > 1 else bisect_right([0.1, 0.25, 0.5], rain)
        rule = [
            "Rain",
            "Rain ≥0.10 in/hr",
            "Rain ≥0.25 in/hr",
            "Rain ≥0.50 in/hr",
            "Rain >1 in/hr",
        ]
        hazards.append((level, rule[level]))
    if snow is not None:
        level = 4 if snow > 3 else bisect_right([0.5, 1, 2], snow)
        rule = [
            "Snow",
            "Snow ≥0.5 in/hr",
            "Snow ≥1 in/hr",
            "Snow ≥2 in/hr",
            "Snow >3 in/hr",
        ]
        hazards.append((level, rule[level]))
    level, rule = max(hazards, default=(-1, ""), key=lambda pair: pair[0])
    if (len(hazards) < 3 or partial) and level < 4:
        return -1, "Forecast incomplete" + (
            f" · {LEVELS[level]} risk from {rule}" if level > 0 else ""
        )
    return level, rule if level else "All hazards below moderate thresholds"


def summarize(route):
    # A whole mile is 1,609,344 mm. Half-mm units exactly represent both
    # halves of every interval, including the last partial kilometer.
    units_per_mile = 2 * 1_609_344
    totals = [0] * 6  # Unknown (-1) occupies the last bucket.
    eligible = True
    for point in route["checkpoints"]:
        level = point["risk"]
        totals[level] += round(point["weight"] * units_per_mile)
        if level in (-1, 4):
            eligible = False
    score = sum(i * totals[i] for i in range(4)) / sum(totals) if eligible else None
    miles = [total / units_per_mile for total in totals]
    route.update(exposure=miles, eligible=eligible, average=score)


def rank_key(route):
    if not route["eligible"]:
        return (float("inf"),)  # Keep unranked options last in provider order.
    return (
        route["exposure"][3],
        route["exposure"][2],
        route["average"],
        route["seconds"],
    )


class Decision(NamedTuple):
    winner: str | None
    reason: str
    runner_up: str | None = None


def recommend(routes) -> Decision:
    ordered = sorted((r for r in routes if r["eligible"]), key=rank_key)
    if not ordered:
        return Decision(
            None, "Every route has a No Travel warning or an incomplete forecast."
        )
    first = ordered[0]
    if len(ordered) == 1:
        return Decision(
            first["id"],
            "This is the only route with a complete forecast and no No Travel warnings.",
        )
    second = ordered[1]
    for a, b, unit in zip(
        rank_key(first),
        rank_key(second),
        ["Severe miles", "High miles", "average risk", "travel time"],
    ):
        if a < b:
            if unit.endswith("miles"):
                reason = (
                    f"{b - a:.2f} fewer {unit}"
                    if b - a >= 0.01
                    else f"Slightly fewer {unit}"
                )
            else:
                reason = (
                    "Lower average risk"
                    if unit == "average risk"
                    else "Shorter travel time"
                )
            return Decision(
                first["id"], f"{reason} than Route {second['id']}.", second["id"]
            )
    return Decision(
        first["id"],
        "Weather risk and travel time are tied. The routing provider listed this route first.",
        second["id"],
    )
