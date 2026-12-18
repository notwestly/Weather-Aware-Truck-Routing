import os
import secrets
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PRODUCTION = os.getenv("ROUTECAST_PRODUCTION") == "1" or os.getenv("RENDER") == "true"
if PRODUCTION:
    for name in ("DJANGO_SECRET_KEY", "TOMTOM_API_KEY"):
        if not os.environ.get(name, "").strip():
            raise ImproperlyConfigured(f"Set {name} on the server.")
    SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
    hosts = [os.getenv("RENDER_EXTERNAL_HOSTNAME", "")]
    hosts.extend(os.getenv("DJANGO_ALLOWED_HOSTS", "").split(","))
    ALLOWED_HOSTS = [host.strip() for host in hosts if host.strip()]
    if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
        raise ImproperlyConfigured("Provide an explicit production hostname.")
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SECURE_REDIRECT_EXEMPT = [r"^api/health$"]
    SECURE_HSTS_SECONDS = 3600
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
else:
    load_dotenv(BASE_DIR / ".env")
    SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or secrets.token_hex(32)
    ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]

DEBUG = False
WSGI_APPLICATION = "backend.wsgi.application"
ROOT_URLCONF = "backend.api"
INSTALLED_APPS = ["rest_framework"]
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
USE_TZ = True
TIME_ZONE = "UTC"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.gzip.GZipMiddleware",
]
if PRODUCTION:
    WHITENOISE_ROOT = BASE_DIR / "dist"
    WHITENOISE_INDEX_FILE = True
    WHITENOISE_MAX_AGE = 0
    if not (WHITENOISE_ROOT / "index.html").is_file():
        raise ImproperlyConfigured("Build the frontend with npm run build first.")
    MIDDLEWARE.append("whitenoise.middleware.WhiteNoiseMiddleware")

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "providers",
        "OPTIONS": {"MAX_ENTRIES": 1500},
    },
    "plans": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "plans",
    },
}
