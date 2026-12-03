import os
from datetime import timedelta
from pathlib import Path

import dj_database_url
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


SECRET_KEY = os.environ.get("SECRET_KEY", "dev-insecure-secret-key-change-me")
DEBUG = env_bool("DEBUG", False)
ALLOWED_HOSTS = env_list("ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "rest_framework",
    "rest_framework_simplejwt",
    "django_filters",
    "drf_spectacular",
    "corsheaders",
    "channels",
    "storages",
    # Local
    "apps.accounts",
    "apps.projects",
    "apps.tickets",
    "apps.notifications",
    "apps.preferences",
    "apps.jobs",
    "apps.realtime",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# Under ASGI (daphne) Django opens a new database connection for every request and CONN_MAX_AGE does not help, which costs a full
# connect + TLS + login each time (over a second when the database is in another region). DB_POOL=true keeps a small process-wide
# psycopg pool instead. Off by default so local dev and tests behave as before.
DB_POOL = env_bool("DB_POOL", False)
DATABASES = {
    "default": dj_database_url.config(
        default=os.environ.get("DATABASE_URL", "postgres://localhost:5432/bugbridge"),
        conn_max_age=0 if DB_POOL else 60,
    )
}
if DB_POOL:
    DATABASES["default"]["OPTIONS"] = {
        **DATABASES["default"].get("OPTIONS", {}),
        # max_idle: recycle connections before the server's idle timeout (Neon suspends idle compute); Django adds its own liveness check.
        "pool": {"min_size": 1, "max_size": int(os.environ.get("DB_POOL_MAX", "5")), "timeout": 20, "max_idle": 240},
        # Neon's pooled endpoint (PgBouncer, transaction mode) does not keep server-side cursors or prepared statements across calls.
        "prepare_threshold": None,
    }
    DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- Storage: local filesystem in dev, S3-compatible (Supabase Storage / AWS S3 / R2 / B2) when configured ---
USE_S3 = bool(os.environ.get("AWS_STORAGE_BUCKET_NAME"))
if USE_S3:
    AWS_STORAGE_BUCKET_NAME = os.environ["AWS_STORAGE_BUCKET_NAME"]
    AWS_ACCESS_KEY_ID = os.environ.get("AWS_ACCESS_KEY_ID")
    AWS_SECRET_ACCESS_KEY = os.environ.get("AWS_SECRET_ACCESS_KEY")
    AWS_S3_ENDPOINT_URL = os.environ.get("AWS_S3_ENDPOINT_URL") or None
    AWS_S3_REGION_NAME = os.environ.get("AWS_S3_REGION_NAME", "auto")
    # Supabase requires path-style URLs (endpoint/bucket/key) rather than bucket subdomains.
    AWS_S3_ADDRESSING_STYLE = os.environ.get("AWS_S3_ADDRESSING_STYLE", "auto")
    AWS_S3_SIGNATURE_VERSION = "s3v4"
    AWS_DEFAULT_ACL = None
    AWS_QUERYSTRING_AUTH = True
    AWS_QUERYSTRING_EXPIRE = 300
    AWS_S3_FILE_OVERWRITE = False
    STORAGES = {
        "default": {"BACKEND": "storages.backends.s3.S3Storage"},
        "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
    }
else:
    STORAGES = {
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
    }

ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
ATTACHMENT_ALLOWED_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "text/plain",
    "application/json",
}
ATTACHMENT_MAX_FILES = 5

# --- Working hours: analytics durations only count time inside these (so a bug picked up at 6 pm and finished at 11 am next day took 2 hours). ---
WORK_TIMEZONE = os.environ.get("WORK_TIMEZONE", "Asia/Kolkata")
WORK_START_HOUR = int(os.environ.get("WORK_START_HOUR", "10"))
WORK_END_HOUR = int(os.environ.get("WORK_END_HOUR", "19"))
WORK_DAYS = tuple(int(d) for d in os.environ.get("WORK_DAYS", "0,1,2,3,4").split(","))  # Monday = 0

# --- Default targets, in working hours, per priority. They seed the Settings page; QA changes them there afterwards. ---
TARGET_PICKUP_HOURS = {"CRITICAL": 1, "HIGH": 4, "MEDIUM": 9, "LOW": 18}  # report -> someone owns it (9h = one working day)
TARGET_READY_HOURS = {"CRITICAL": 9, "HIGH": 18, "MEDIUM": 36, "LOW": 63}  # assigned -> developer hands their part to QA

# How often the in-process scheduler looks for overdue / unassigned bugs to remind about (0 turns it off; or run `manage.py send_reminders` from cron).
REMINDER_INTERVAL_MINUTES = int(os.environ.get("REMINDER_INTERVAL_MINUTES", "15"))

# --- Slack (Phase 5). No token = notifications are logged instead of sent. ---
SLACK_BOT_TOKEN = os.environ.get("SLACK_BOT_TOKEN", "")
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173").rstrip("/")

# --- REST framework ---
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ("rest_framework_simplejwt.authentication.JWTAuthentication",),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
    "DEFAULT_PAGINATION_CLASS": "common.pagination.StandardPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    "DEFAULT_THROTTLE_RATES": {
        "ticket_create": "120/hour",
        "login": "20/min",
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": False,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

SPECTACULAR_SETTINGS = {
    "TITLE": "BugBridge API",
    "DESCRIPTION": (
        "Internal bug tracking between QA and developers. Authenticate via POST /api/v1/auth/login/ "
        "and pass `Authorization: Bearer <access>`."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
}

# --- CORS ---
CORS_ALLOWED_ORIGINS = [
    origin.rstrip("/") for origin in env_list("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
]
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS

# --- Realtime / jobs / cache ---
# Single-process deployment: in-memory channel layer, a Postgres-backed job table with an
# in-process thread pool, and a local-memory cache. No Redis, no Celery.
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
JOBS_EAGER = env_bool("JOBS_EAGER", False)
JOBS_MAX_WORKERS = int(os.environ.get("JOBS_MAX_WORKERS", "4"))
JOBS_MAX_ATTEMPTS = 4
