import json

import pytest

from visualizer import common
from visualizer.export import export
from visualizer.generator import make_scenario
from visualizer.mock_spread import run
from visualizer.web import unpack


@pytest.fixture
def root(tmp_path):
    terrain, settings = make_scenario(16, 20, seed=1)
    scenario = tmp_path / "repo" / "inputs" / "examples" / "small"
    common.save_scenario(scenario, terrain, settings)
    run(scenario, tmp_path / "repo" / "outputs" / "mocks" / "examples" / "small")
    return tmp_path / "repo"


def test_export_writes_page_list_runs_and_terrain(root, tmp_path):
    site = tmp_path / "site"
    export(site, root)
    assert (site / "index.html").exists()
    assert (site / "static" / "app.js").exists()
    listing = json.loads((site / "api" / "scenarios.json").read_text())
    assert listing["scenarios"] == [{"name": "examples/small", "sources": ["mocks"]}]

    header, arrays = unpack(
        (site / "api" / "runs" / "mocks" / "examples" / "small.bin").read_bytes()
    )
    assert header["has_run"] and arrays["ignition_time_s"].size == 16 * 20
    header, _ = unpack((site / "api" / "terrain" / "examples" / "small.bin").read_bytes())
    assert not header["has_run"]


def test_export_refuses_to_replace_other_folders(root, tmp_path):
    other = tmp_path / "important"
    other.mkdir()
    (other / "notes.txt").write_text("keep me")
    with pytest.raises(SystemExit):
        export(other, root)
    assert (other / "notes.txt").exists()
