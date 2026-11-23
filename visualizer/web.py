import argparse
import json
import math

import numpy as np
from flask import Flask, abort, jsonify

from . import common
from .generator import REPO_ROOT

SOURCES = ("serial", "parallel", "mocks", "serial_ensemble", "parallel_ensemble")


def run_folder(root, source, name):
    return root / "outputs" / source / name


def find_scenarios(root):
    scenarios = []
    for terrain in sorted((root / "inputs").rglob("terrain_type.csv")):
        name = terrain.parent.relative_to(root / "inputs").as_posix()
        sources = [
            s for s in SOURCES if (run_folder(root, s, name) / "ignition_time_s.csv").exists()
        ]
        scenarios.append({"name": name, "sources": sources})
    return scenarios


def to_list(arr):
    values = np.asarray(arr, dtype=float).ravel().round(3).tolist()
    return [None if math.isnan(v) else v for v in values]


def load_for_browser(root, name, source):
    terrain, settings = common.load_scenario(root / "inputs" / name)
    folder = run_folder(root, source, name)
    has_run = (folder / "ignition_time_s.csv").exists()
    if has_run:
        ignition = common.load_run(folder)
    else:
        ignition = {"ignition_time_s": np.full(terrain["terrain_type"].shape, common.NEVER_IGNITED)}

    rows, cols = terrain["terrain_type"].shape
    table = common.load_terrain_table()
    arrays = {k: v for k, v in terrain.items() if k != "cell_size_m"} | ignition
    arrays["burn_duration_s"] = common.burn_durations(terrain["terrain_type"], settings, table)
    metadata_path = folder / "metadata.json"
    metadata = json.loads(metadata_path.read_text()) if metadata_path.exists() else {}
    return {
        "scenario": name,
        "source": source,
        "has_run": has_run,
        "model": metadata.get("model"),
        "rows": rows,
        "cols": cols,
        "cell_size_m": terrain["cell_size_m"],
        "ignition_points": settings["ignition_points"],
        "never_ignited": common.NEVER_IGNITED,
        "terrain_types": table,
        "arrays": {k: to_list(v) for k, v in arrays.items()},
    }


def create_app(root=REPO_ROOT):
    app = Flask(__name__)

    @app.get("/")
    def index():
        return app.send_static_file("index.html")

    @app.get("/api/scenarios")
    def scenarios():
        return jsonify({"sources": SOURCES, "scenarios": find_scenarios(root)})

    @app.get("/api/scenarios/<source>/<path:name>")
    def scenario(source, name):
        if source not in SOURCES or name not in [s["name"] for s in find_scenarios(root)]:
            abort(404)
        return jsonify(load_for_browser(root, name, source))

    return app


def main():
    parser = argparse.ArgumentParser(description="Serve the wildfire visualizer website.")
    parser.add_argument("--port", type=int, default=5000)
    args = parser.parse_args()
    create_app().run(host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
