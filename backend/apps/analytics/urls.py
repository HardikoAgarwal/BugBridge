from django.urls import path

from .views import DevelopersView, MeView, OverviewView, ProjectsView

urlpatterns = [
    path("overview/", OverviewView.as_view()),
    path("developers/", DevelopersView.as_view()),
    path("projects/", ProjectsView.as_view()),
    path("me/", MeView.as_view()),
]
