"""Run after npm run build to check the production entry point in a fresh process."""

import os
import secrets
import subprocess
import sys
from pathlib import Path
from unittest import TestCase, skipUnless

ROOT = Path(__file__).resolve().parents[1]


class DeploymentTests(TestCase):
    @skipUnless((ROOT / "dist/index.html").exists(), "Run npm run build first")
    def test_production_site(self):
        env = dict(
            os.environ,
            ROUTECAST_PRODUCTION="1",
            RENDER_EXTERNAL_HOSTNAME="planner.example.org",
            DJANGO_SECRET_KEY=secrets.token_urlsafe(56),
            TOMTOM_API_KEY="offline-test",
        )
        subprocess.run(
            [sys.executable, "-m", "tests.test_deployment"], cwd=ROOT, env=env, check=True
        )


if __name__ == "__main__":
    import re

    from django.test import Client

    from backend.wsgi import application

    assert callable(application)
    client = Client(HTTP_HOST="planner.example.org", HTTP_X_FORWARDED_PROTO="https")
    page = client.get("/")
    assert page.status_code == 200
    html = b"".join(page.streaming_content).decode()
    assets = re.findall(r'(?:src|href)="(/assets/[^"]+)"', html)
    assert assets and any(path.endswith(".js") for path in assets)
    for path in assets:
        assert client.get(path).status_code == 200
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/plans/missing/corridor").status_code == 410
    assert client.get("/.env").status_code == 404
    assert client.get("/backend/settings.py").status_code == 404
    assert client.get("/", HTTP_HOST="wrong.example.org").status_code == 400
