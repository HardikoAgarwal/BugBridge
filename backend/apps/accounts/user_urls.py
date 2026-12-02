from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import UserDirectoryView, UserManagementViewSet

router = DefaultRouter()
router.register("manage", UserManagementViewSet, basename="user-manage")

urlpatterns = [
    path("", UserDirectoryView.as_view(), name="user-directory"),
    path("", include(router.urls)),
]
