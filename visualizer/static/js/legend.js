import { COLOR_MODES, DATA_RAMP, WATER } from "./colors.js";
import { $, formatTime } from "./util.js";

const TICKS = 5;

export function showLegend(run, mode, time) {
  $("legend-title").textContent =
    mode === "vegetation" ? "LAND COVER" : COLOR_MODES[mode].toUpperCase();
  if (mode === "vegetation") {
    const entries = [
      ...Object.values(run.data.terrain_types).map((t) => [t.color, t.name]),
      [WATER, "Water"],
    ];
    $("legend").className = "swatches";
    $("legend").innerHTML = entries
      .map(([c, name]) => `<div><span class="swatch" style="background:${c}"></span>${name}</div>`)
      .join("");
    return;
  }
  const label = {
    elevation: (f) => `${Math.round(run.low + (run.high - run.low) * f)} m`,
    arrival: (f) => formatTime(run.maxArrival * f),
    probability: (f) => `${Math.round(f * 100)}%`,
  }[mode];
  const ticks = [];
  let previous = null;
  for (let i = 0; i <= TICKS; i++) {
    const f = i / TICKS;
    if (label(f) === previous) continue;
    previous = label(f);
    ticks.push(`<span style="top:${(1 - f) * 100}%">${previous}</span>`);
  }
  $("legend").className = "scale";
  $("legend").innerHTML =
    `<div class="gradient" style="background:linear-gradient(to top, ${DATA_RAMP.join(", ")})">` +
    (mode === "arrival" ? `<div id="legend-marker" class="marker"></div>` : "") +
    `</div><div class="gradient-ticks">${ticks.join("")}</div>`;
  moveLegendMarker(run, time);
}

export function moveLegendMarker(run, time) {
  const marker = $("legend-marker");
  if (!marker) return;
  const f = Math.min(time / Math.max(run.maxArrival, 1), 1);
  marker.style.top = `${(1 - f) * 100}%`;
}
