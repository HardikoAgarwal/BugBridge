from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


_swept_at_boot = False


def health(_request):
    """Liveness probe. Deliberately DB-free so keep-alive pings never wake the (scale-to-zero) database.

    The first probe after a process start also re-dispatches background jobs a restart may have
    stranded; that single sweep is the only database touch.
    """
    global _swept_at_boot
    if not _swept_at_boot:
        _swept_at_boot = True
        try:
            from apps.jobs import runner

            runner.sweep()
        except Exception:  # noqa: BLE001 - a DB hiccup must not fail the probe
            pass
    return JsonResponse({"status": "ok"})


api_v1 = [
    path("auth/", include("apps.accounts.urls")),
    path("users/", include("apps.accounts.user_urls")),
    path("projects/", include("apps.projects.urls")),
    path("tickets/", include("apps.tickets.urls")),
    path("analytics/", include("apps.analytics.urls")),
    path("settings/", include("apps.preferences.urls")),
]

urlpatterns = [
    path("health/", health),
    path("django-admin/", admin.site.urls),
    path("api/v1/", include(api_v1)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
