import numpy as np
import pytest

from visualizer import common
from visualizer.generator import make_scenario
from visualizer.mock_spread import run
from visualizer.web import create_app


@pytest.fixture
def client(tmp_path):
    terrain, settings = make_scenario(16, 20, seed=1)
    scenario = tmp_path / "inputs" / "examples" / "small"
    common.save_scenario(scenario, terrain, settings)
    mock = run(scenario, tmp_path / "outputs" / "mocks" / "examples" / "small")
    common.save_run(
        tmp_path / "outputs" / "serial" / "examples" / "small",
        {"ignition_time_s": mock["ignition_time_s"]},
    )
    common.save_run(
        tmp_path / "outputs" / "serial_ensemble" / "examples" / "small",
        {"ignition_time_s": mock["ignition_time_s"], "burn_probability": np.ones((16, 20))},
    )
    common.save_scenario(tmp_path / "inputs" / "no_run", terrain, settings)
    return create_app(tmp_path).test_client()


def test_lists_every_input_folder_with_its_sources(client):
    data = client.get("/api/scenarios").get_json()
    assert data["sources"] == [
        "serial",
        "parallel",
        "mocks",
        "serial_ensemble",
        "parallel_ensemble",
    ]
    assert data["scenarios"] == [
        {"name": "examples/small", "sources": ["serial", "mocks", "serial_ensemble"]},
        {"name": "no_run", "sources": []},
    ]


def test_returns_run_data(client):
    data = client.get("/api/scenarios/mocks/examples/small").get_json()
    assert data["has_run"]
    assert (data["rows"], data["cols"]) == (16, 20)
    assert "NOT PROPAGATOR" in data["model"]
    for name in [*common.TERRAIN_DTYPES, "ignition_time_s", "burn_duration_s"]:
        assert len(data["arrays"][name]) == 16 * 20


def test_missing_run_returns_terrain_only(client):
    data = client.get("/api/scenarios/parallel/examples/small").get_json()
    assert not data["has_run"]
    assert set(data["arrays"]["ignition_time_s"]) == {common.NEVER_IGNITED}
    assert len(data["arrays"]["elevation_m"]) == 16 * 20


@pytest.mark.parametrize(
    "url", ["/api/scenarios/mocks/missing", "/api/scenarios/other/examples/small"]
)
def test_unknown_scenario_or_source_is_404(client, url):
    assert client.get(url).status_code == 404


def test_serves_viewer_page_and_terrain_colors(client):
    assert b"app.js" in client.get("/").data
    assert client.get("/static/vendor/three.module.min.js").status_code == 200
    types = client.get("/api/scenarios/mocks/examples/small").get_json()["terrain_types"]
    assert all(t["color"].startswith("#") for t in types.values())


def test_burn_durations_come_from_settings_and_terrain(client, tmp_path):
    terrain, settings = common.load_scenario(tmp_path / "inputs" / "examples" / "small")
    expected = common.burn_durations(terrain["terrain_type"], settings, common.load_terrain_table())
    for source in ["serial", "mocks"]:
        data = client.get(f"/api/scenarios/{source}/examples/small").get_json()
        np.testing.assert_allclose(data["arrays"]["burn_duration_s"], expected.ravel())


def test_ensemble_run_includes_burn_probability(client):
    data = client.get("/api/scenarios/serial_ensemble/examples/small").get_json()
    assert data["has_run"]
    assert set(data["arrays"]["burn_probability"]) == {1.0}
