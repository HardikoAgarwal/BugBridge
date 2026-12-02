from rest_framework.response import Response
from rest_framework.views import APIView

from apps.analytics.metrics import working_hours
from common.permissions import IsQA

from .models import Preferences
from .serializers import PreferencesSerializer


class PreferencesView(APIView):
    """Anyone signed in can read the team's targets; QA admins and super admins change them."""

    def get_permissions(self):
        return [IsQA()] if self.request.method == "PATCH" else super().get_permissions()

    def _out(self, prefs):
        return Response({**PreferencesSerializer(prefs).data, "working_hours": working_hours()})

    def get(self, request):
        return self._out(Preferences.objects.get_or_create(pk=1)[0])

    def patch(self, request):
        prefs = Preferences.objects.get_or_create(pk=1)[0]
        body = PreferencesSerializer(prefs, data=request.data, partial=True)
        body.is_valid(raise_exception=True)
        body.save(updated_by=request.user)
        return self._out(prefs)
