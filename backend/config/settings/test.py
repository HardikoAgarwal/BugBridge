from .base import *  # noqa: F401,F403

DEBUG = False
JOBS_EAGER = True
SLACK_BOT_TOKEN = ""
USE_S3 = False
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": {  # noqa: F405
    "ticket_create": "1000/hour",
    "login": "1000/min",
}}
REMINDER_INTERVAL_MINUTES = 0
