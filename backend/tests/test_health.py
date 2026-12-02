def test_health_is_db_free_and_ok(client):
    res = client.get("/health/")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
