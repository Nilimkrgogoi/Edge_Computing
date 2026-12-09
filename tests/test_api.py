import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("EDGE_SIM_DB", str(tmp_path / "test.db"))
    import main
    with TestClient(main.app) as c:
        yield c


BODY = {"servers": 3, "tasks": 20, "seed": 5}


def test_pages_render(client):
    for path in ["/", "/simulation", "/results", "/comparison"]:
        assert client.get(path).status_code == 200


def test_simulate_persists_and_is_reproducible(client):
    a = client.post("/api/simulate", json=BODY).json()
    b = client.post("/api/simulate", json=BODY).json()
    assert a["id"] != b["id"] and a["summary"] == b["summary"] and a["tasks"] == b["tasks"]
    stored = client.get(f"/api/results/{a['id']}", params={"include_tasks": True}).json()
    assert stored["tasks"] == a["tasks"]
    assert len(client.get("/api/results").json()) == 2


def test_random_seed_is_returned(client):
    r = client.post("/api/simulate", json={"servers": 2, "tasks": 5}).json()
    assert isinstance(r["params"]["seed"], int)


@pytest.mark.parametrize("patch,field", [
    ({"servers": 0}, "servers"), ({"servers": 1001}, "servers"), ({"tasks": 10001}, "tasks"),
    ({"mips": 0}, "mips"), ({"size_min": 900, "size_max": 100}, "size_max"),
    ({"arrival": "burst"}, "arrival"), ({"servers": "abc"}, "servers"),
])
def test_validation_errors(client, patch, field):
    r = client.post("/api/simulate", json={**BODY, **patch})
    assert r.status_code == 422 and field in r.json()["fields"]
    assert client.get("/api/results").json() == []


def test_csv_and_delete(client):
    rid = client.post("/api/simulate", json=BODY).json()["id"]
    csv_text = client.get(f"/api/results/{rid}/csv").text.strip().splitlines()
    assert len(csv_text) == 21 and csv_text[0].startswith("task_id,server")
    assert client.delete(f"/api/results/{rid}").status_code == 200
    assert client.get(f"/api/results/{rid}").status_code == 404
    assert client.get(f"/api/results/{rid}/tasks").json()["error"]


def test_compare_flow(client):
    body = {"server_counts": [1, 2, 5], "task_counts": [10], "seeds": 4}
    r = client.post("/api/compare", json=body).json()
    assert r["run_count"] == 12 and len(r["summary"]) == 3
    assert client.get(f"/api/comparisons/{r['id']}/csv").text.startswith("tasks,servers")
    assert client.delete(f"/api/comparisons/{r['id']}").status_code == 200


def test_compare_limits(client):
    big = {"server_counts": [1, 2], "task_counts": [10000], "seeds": 100}
    r = client.post("/api/compare", json=big)
    assert r.status_code == 422 and "seeds" in r.json()["fields"]
    dup = client.post("/api/compare", json={"server_counts": [2, 2], "task_counts": [5], "seeds": 1})
    assert dup.status_code == 422
