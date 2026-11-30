import numpy as np
import pytest

from visualizer import common
from visualizer.ensemble import DEFAULT_SOLVER, combine, run_ensemble
from visualizer.generator import make_scenario

NEVER = common.NEVER_IGNITED


def test_combine_takes_median_where_most_runs_burn():
    times = np.array(
        [
            [[0.0, 10.0, NEVER]],
            [[0.0, 30.0, 50.0]],
            [[0.0, NEVER, NEVER]],
        ]
    )
    result = combine(times)
    np.testing.assert_allclose(result["burn_probability"], [[1.0, 2 / 3, 1 / 3]])
    np.testing.assert_allclose(result["ignition_time_s"], [[0.0, 20.0, NEVER]])


@pytest.mark.skipif(
    not DEFAULT_SOLVER.with_suffix(".exe").exists() and not DEFAULT_SOLVER.exists(),
    reason="solver not built",
)
def test_run_ensemble_with_built_solver(tmp_path):
    terrain, settings = make_scenario(24, 24, seed=0)
    common.save_scenario(tmp_path / "in", terrain, settings)
    result = run_ensemble(
        DEFAULT_SOLVER, tmp_path / "in", tmp_path / "out", runs=3, source="serial"
    )
    r, c = settings["ignition_points"][0]
    assert result["ignition_time_s"][r, c] == 0
    assert result["burn_probability"][r, c] == 1
    assert (tmp_path / "out" / "burn_probability.csv").exists()
