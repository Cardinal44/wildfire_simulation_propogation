import * as THREE from "three";

const styles = getComputedStyle(document.documentElement);
const token = (name) => styles.getPropertyValue(`--${name}`).trim();
const ramp = (name) => [0, 1, 2, 3, 4].map((i) => token(`ramp-${name}-${i}`));

export const BACKGROUND = token("stage");
export const WATER = token("water");
export const CHARRED = token("charred");
export const NOT_REACHED = token("not-reached");
export const WIND_COLOR = token("wind");
export const OUTLINE = token("map-outline");
export const CONTOUR_MINOR = token("contour-minor");
export const CONTOUR_MAJOR = token("contour-major");
export const FIRE_RAMP = ramp("fire");
export const DATA_RAMP = ramp("data");
export const NON_VEGETATED = 6;
const FIRE_STOPS = [0, 0.14, 0.38, 0.67, 1];
export const COLOR_MODES = {
  vegetation: "Vegetation",
  elevation: "Elevation",
  arrival: "Arrival time",
  probability: "Burn probability",
};

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const unit = (hex) => new THREE.Vector3(...rgb(hex).map((v) => v / 255));
const DATA_STOPS = DATA_RAMP.map(rgb);

export function dataColor(x) {
  const t = Math.min(Math.max(x, 0), 1) * (DATA_STOPS.length - 1);
  const i = Math.min(Math.floor(t), DATA_STOPS.length - 2);
  return DATA_STOPS[i].map((v, c) => Math.round(v + (DATA_STOPS[i + 1][c] - v) * (t - i)));
}

export function fireColor(strength, target) {
  const x = Math.min(Math.max(strength, 0), 1);
  let i = 0;
  while (i < FIRE_STOPS.length - 2 && x > FIRE_STOPS[i + 1]) i++;
  const f = (x - FIRE_STOPS[i]) / (FIRE_STOPS[i + 1] - FIRE_STOPS[i]);
  return target.lerpColors(new THREE.Color(FIRE_RAMP[i]), new THREE.Color(FIRE_RAMP[i + 1]), f);
}
