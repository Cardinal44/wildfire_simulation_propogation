import * as THREE from "three";

import { fireColor } from "./colors.js";

const MAX_FLAMES = 4000;
const matrix = new THREE.Matrix4();
const flameColor = new THREE.Color();

export function createFlames() {
  const cone = new THREE.ConeGeometry(0.3, 1, 6).translate(0, 0.5, 0);
  const flames = new THREE.InstancedMesh(
    cone,
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.94 }),
    MAX_FLAMES,
  );
  flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flames.count = 0;
  return flames;
}

export function indexFire(ignition, duration) {
  const ignited = [];
  let maxDuration = 0;
  for (let k = 0; k < ignition.length; k++) {
    if (ignition[k] < 0) continue;
    ignited.push(k);
    maxDuration = Math.max(maxDuration, duration[k]);
  }
  ignited.sort((a, b) => ignition[a] - ignition[b]);
  const order = Int32Array.from(ignited);
  return { order, times: Float32Array.from(order, (k) => ignition[k]), maxDuration };
}

function countUpTo(sorted, x) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function fireAt(run, time) {
  const { order, times, maxDuration } = run.fireIndex;
  const reached = countUpTo(times, time);
  const burning = [];
  for (let i = countUpTo(times, time - maxDuration); i < reached; i++) {
    const k = order[i];
    if (time < run.ignition[k] + run.duration[k]) burning.push(k);
  }
  return { burning, reached };
}

export function drawFlames(run, burning, time, seconds, scale) {
  const step = Math.max(1, Math.ceil(burning.length / MAX_FLAMES));
  let count = 0;
  for (let b = 0; b < burning.length; b += step) {
    const k = burning[b];
    const phase = (time - run.ignition[k]) / Math.max(run.duration[k], 1);
    const strength = 1 - Math.abs(2 * phase - 1);
    const flicker = 0.8 + 0.25 * Math.sin(seconds * 10 + k * 1.7);
    const i = Math.floor(k / run.cols);
    const j = k % run.cols;
    matrix.makeScale(0.5 + 0.5 * strength, (0.6 + 1.6 * strength) * flicker, 0.5 + 0.5 * strength);
    matrix.setPosition(j - run.cols / 2, run.elevation[k] * scale, i - run.rows / 2);
    run.flames.setMatrixAt(count, matrix);
    run.flames.setColorAt(count, fireColor(0.25 + 0.75 * strength, flameColor));
    count++;
  }
  run.flames.count = count;
  run.flames.instanceMatrix.needsUpdate = true;
  if (run.flames.instanceColor) run.flames.instanceColor.needsUpdate = true;
}
