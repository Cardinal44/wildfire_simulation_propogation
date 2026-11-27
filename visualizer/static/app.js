import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";

const WATER = "#3c6e8f";
const CHARRED = "#21272b";
const FIRE_RAMP = ["#862f2b", "#dd4a2c", "#f7822e", "#ffc757", "#fff6b7"];
const FIRE_STOPS = [0, 0.14, 0.38, 0.67, 1];
const WIND_COLOR = "#6be0f0";
const MAX_FLAMES = 4000;
const DATA_RAMP = ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"];
const LEGEND_TICKS = 5;
const NOT_REACHED = "#2b3a44";
const NON_VEGETATED = 6;
const COLOR_MODES = {
  vegetation: "Vegetation",
  elevation: "Elevation",
  arrival: "Arrival time",
  probability: "Burn probability",
};

const $ = (id) => document.getElementById(id);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const unit = (hex) => new THREE.Vector3(...rgb(hex).map((v) => v / 255));
const DATA_STOPS = DATA_RAMP.map(rgb);

function rampColor(x) {
  const t = Math.min(Math.max(x, 0), 1) * (DATA_STOPS.length - 1);
  const i = Math.min(Math.floor(t), DATA_STOPS.length - 2);
  return DATA_STOPS[i].map((v, c) => Math.round(v + (DATA_STOPS[i + 1][c] - v) * (t - i)));
}

const dataColor = rampColor;

const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
const scene = new THREE.Scene();
scene.background = new THREE.Color("#101d2a");
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.48;

const state = {
  run: null,
  time: 0,
  playing: false,
  colorMode: "vegetation",
  view: "3D",
};

function heightScale() {
  return state.view === "map" ? 0 : 1 / state.run.data.cell_size_m;
}
const clock = new THREE.Clock();

const terrainVertex = `
  attribute float aElevation;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying float vElevation;
  void main() {
    vUv = uv;
    vNormal = normal;
    vElevation = aElevation;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const terrainFragment = `
  uniform sampler2D uColor;
  uniform sampler2D uFire;
  uniform float uTime;
  uniform float uContour;
  uniform float uContourStrength;
  uniform vec3 uRamp[5];
  uniform vec3 uCharred;
  uniform float uShowCharred;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying float vElevation;

  vec3 ramp(float x) {
    x = clamp(x, 0.0, 1.0);
    if (x < 0.14) return mix(uRamp[0], uRamp[1], x / 0.14);
    if (x < 0.38) return mix(uRamp[1], uRamp[2], (x - 0.14) / 0.24);
    if (x < 0.67) return mix(uRamp[2], uRamp[3], (x - 0.38) / 0.29);
    return mix(uRamp[3], uRamp[4], (x - 0.67) / 0.33);
  }

  float contourLine(float h) {
    float fw = fwidth(h);
    if (fw < 0.002) return 0.0;
    return 1.0 - clamp(abs(fract(h - 0.5) - 0.5) / fw, 0.0, 1.0);
  }

  void main() {
    vec3 base = texture2D(uColor, vUv).rgb;
    vec4 fire = texture2D(uFire, vUv);
    float light = 0.62 + 0.5 * max(dot(normalize(vNormal), normalize(vec3(0.15, 1.0, 0.5))), 0.0);
    vec3 color = base * light;

    if (fire.r >= 0.0 && uTime >= fire.r) {
      float phase = (uTime - fire.r) / max(fire.g, 1.0);
      if (phase < 1.0) {
        float strength = 1.0 - abs(2.0 * phase - 1.0);
        color = ramp(strength) * (0.85 + 0.15 * light);
      } else {
        color = uShowCharred > 0.5 ? uCharred * light : color;
      }
    }

    if (uContour > 0.0) {
      float h = vElevation / uContour;
      color = mix(color, vec3(0.66, 0.79, 0.73), min(0.3 * uContourStrength, 1.0) * contourLine(h));
      color = mix(color, vec3(0.91, 0.96, 0.83), min(0.6 * uContourStrength, 1.0) * contourLine(h / 5.0));
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

function niceInterval(range) {
  const raw = range / 12;
  const step = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * step).find((v) => v >= raw);
}

function makeTexture(data, cols, rows, type) {
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, type);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function fireColor(strength, target) {
  const x = Math.min(Math.max(strength, 0), 1);
  let i = 0;
  while (i < FIRE_STOPS.length - 2 && x > FIRE_STOPS[i + 1]) i++;
  const f = (x - FIRE_STOPS[i]) / (FIRE_STOPS[i + 1] - FIRE_STOPS[i]);
  return target.lerpColors(new THREE.Color(FIRE_RAMP[i]), new THREE.Color(FIRE_RAMP[i + 1]), f);
}

function buildRun(data) {
  const { rows, cols, arrays } = data;
  const n = rows * cols;
  const elevation = Float32Array.from(arrays.elevation_m);
  const ignition = Float32Array.from(arrays.ignition_time_s);
  const duration = Float32Array.from(arrays.burn_duration_s);

  const geometry = new THREE.BufferGeometry();
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      uv[(i * cols + j) * 2] = (j + 0.5) / cols;
      uv[(i * cols + j) * 2 + 1] = (i + 0.5) / rows;
    }
  }
  const index = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
    }
  }
  const position = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute("aElevation", new THREE.BufferAttribute(elevation, 1));
  geometry.setIndex(index);

  const fire = new Float32Array(n * 4);
  let endTime = 0;
  let maxArrival = 0;
  for (let k = 0; k < n; k++) {
    fire.set([ignition[k], duration[k], 0, 0], k * 4);
    if (ignition[k] >= 0) {
      endTime = Math.max(endTime, ignition[k] + duration[k]);
      maxArrival = Math.max(maxArrival, ignition[k]);
    }
  }

  let low = Infinity;
  let high = -Infinity;
  for (const v of elevation) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  const contour = high - low > 1 ? niceInterval(high - low) : 0;

  const typeColors = Object.fromEntries(
    Object.entries(data.terrain_types).map(([id, t]) => [id, rgb(t.color)]),
  );
  const water = rgb(WATER);
  const notReached = rgb(NOT_REACHED);
  const probability = arrays.burn_probability ?? null;
  const layers = {
    vegetation: (k) => typeColors[arrays.terrain_type[k]],
    elevation: (k) => dataColor((elevation[k] - low) / (high - low || 1)),
    arrival: (k) => (ignition[k] >= 0 ? dataColor(ignition[k] / (maxArrival || 1)) : notReached),
    probability: (k) => dataColor(probability[k]),
  };
  const textures = {};
  for (const [mode, colorOf] of Object.entries(layers)) {
    if (mode === "probability" && !probability) continue;
    const pixels = new Uint8Array(n * 4);
    const fireLayer = mode === "arrival" || mode === "probability";
    for (let k = 0; k < n; k++) {
      let c = colorOf(k);
      if (fireLayer && arrays.terrain_type[k] === NON_VEGETATED) c = typeColors[NON_VEGETATED];
      if (arrays.water_mask?.[k]) c = water;
      pixels.set([...c, 255], k * 4);
    }
    textures[mode] = makeTexture(pixels, cols, rows, THREE.UnsignedByteType);
  }

  const material = new THREE.ShaderMaterial({
    vertexShader: terrainVertex,
    fragmentShader: terrainFragment,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    uniforms: {
      uColor: { value: textures.vegetation },
      uShowCharred: { value: 1 },
      uFire: { value: makeTexture(fire, cols, rows, THREE.FloatType) },
      uTime: { value: 0 },
      uContour: { value: contour },
      uContourStrength: { value: 1 },
      uRamp: { value: FIRE_RAMP.map(unit) },
      uCharred: { value: unit(CHARRED) },
    },
  });
  const terrain = new THREE.Mesh(geometry, material);

  const edge = [];
  for (let j = 0; j < cols; j++) edge.push(j);
  for (let i = 1; i < rows; i++) edge.push(i * cols + cols - 1);
  for (let j = cols - 2; j >= 0; j--) edge.push((rows - 1) * cols + j);
  for (let i = rows - 2; i > 0; i--) edge.push(i * cols);
  const outlineGeometry = new THREE.BufferGeometry();
  outlineGeometry.setAttribute("position", position);
  outlineGeometry.setIndex(edge);
  const outline = new THREE.LineLoop(
    outlineGeometry,
    new THREE.LineBasicMaterial({ color: "#70a39c", transparent: true, opacity: 0.5 }),
  );

  const cone = new THREE.ConeGeometry(0.3, 1, 6).translate(0, 0.5, 0);
  const flames = new THREE.InstancedMesh(
    cone,
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.94 }),
    MAX_FLAMES,
  );
  flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flames.count = 0;

  const wind = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color: WIND_COLOR,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  scene.add(terrain, outline, flames, wind);
  return {
    data, rows, cols, elevation, ignition, duration, fire, terrain, outline, flames, wind,
    endTime, contour, textures, low, high, maxArrival,
  };
}

function heightAt(run, r, c) {
  const i0 = Math.min(Math.max(Math.floor(r), 0), run.rows - 1);
  const j0 = Math.min(Math.max(Math.floor(c), 0), run.cols - 1);
  const i1 = Math.min(i0 + 1, run.rows - 1);
  const j1 = Math.min(j0 + 1, run.cols - 1);
  const fr = Math.min(Math.max(r - i0, 0), 1);
  const fc = Math.min(Math.max(c - j0, 0), 1);
  const e = (i, j) => run.elevation[i * run.cols + j];
  const top = e(i0, j0) * (1 - fc) + e(i0, j1) * fc;
  const bottom = e(i1, j0) * (1 - fc) + e(i1, j1) * fc;
  return top * (1 - fr) + bottom * fr;
}

function buildWind(run) {
  const { rows, cols, data } = run;
  const speed = data.arrays.wind_speed_kmh;
  const from = data.arrays.wind_from_deg;
  const size = Math.max(rows, cols);
  const spacing = Math.max(3, Math.round(size / 7));
  const lift = state.view === "map" ? 0.5 : size * 0.05;
  const scale = heightScale();
  const vertices = [];

  const point = (r, c) => [c - cols / 2, heightAt(run, r, c) * scale + lift, r - rows / 2];

  for (let r0 = spacing / 2; r0 < rows; r0 += spacing) {
    for (let c0 = spacing / 2; c0 < cols; c0 += spacing) {
      let east = 0;
      let north = 0;
      let count = 0;
      for (let i = Math.floor(r0 - spacing / 2); i < Math.min(rows, r0 + spacing / 2); i++) {
        for (let j = Math.floor(c0 - spacing / 2); j < Math.min(cols, c0 + spacing / 2); j++) {
          if (i < 0 || j < 0) continue;
          const k = i * cols + j;
          const a = (from[k] * Math.PI) / 180;
          east -= Math.sin(a) * speed[k];
          north -= Math.cos(a) * speed[k];
          count++;
        }
      }
      east /= count;
      north /= count;
      const kmh = Math.hypot(east, north);
      if (kmh < 1) continue;

      const dc = east / kmh;
      const dr = -north / kmh;
      const length = spacing * Math.min(0.7, 0.2 + kmh / 60);
      const half = spacing * 0.012;
      const head = spacing * 0.12;
      const headHalf = spacing * 0.06;
      const steps = 6;
      const shaft = [];
      for (let s = 0; s <= steps; s++) {
        const f = -length / 2 + ((length - head) * s) / steps;
        shaft.push([r0 + dr * f, c0 + dc * f]);
      }
      for (let s = 0; s < steps; s++) {
        const [ra, ca] = shaft[s];
        const [rb, cb] = shaft[s + 1];
        const al = point(ra - dc * half, ca + dr * half);
        const ar = point(ra + dc * half, ca - dr * half);
        const bl = point(rb - dc * half, cb + dr * half);
        const br = point(rb + dc * half, cb - dr * half);
        vertices.push(...al, ...ar, ...bl, ...bl, ...ar, ...br);
      }
      const [re, ce] = shaft[steps];
      const tip = point(re + dr * head, ce + dc * head);
      const left = point(re - dc * headHalf, ce + dr * headHalf);
      const right = point(re + dc * headHalf, ce - dr * headHalf);
      vertices.push(...left, ...right, ...tip);
    }
  }

  run.wind.geometry.dispose();
  run.wind.geometry = new THREE.BufferGeometry();
  run.wind.geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
}

function applyHeights() {
  const run = state.run;
  const scale = heightScale();
  const position = run.terrain.geometry.attributes.position;
  for (let i = 0; i < run.rows; i++) {
    for (let j = 0; j < run.cols; j++) {
      const k = i * run.cols + j;
      position.setXYZ(k, j - run.cols / 2, run.elevation[k] * scale, i - run.rows / 2);
    }
  }
  position.needsUpdate = true;
  run.terrain.geometry.computeVertexNormals();
  run.terrain.geometry.computeBoundingSphere();
  run.outline.geometry.computeBoundingSphere();
  run.terrain.material.uniforms.uContourStrength.value = state.view === "map" ? 1.8 : 1;
  buildWind(run);
}

const matrix = new THREE.Matrix4();
const flameColor = new THREE.Color();

function updateFire(seconds) {
  const run = state.run;
  const burning = [];
  let reached = 0;
  for (let k = 0; k < run.ignition.length; k++) {
    const t0 = run.ignition[k];
    if (t0 < 0 || state.time < t0) continue;
    reached++;
    if (state.time < t0 + run.duration[k]) burning.push(k);
  }
  $("burning").textContent = burning.length.toLocaleString();
  $("reached").textContent = `${reached.toLocaleString()} / ${run.ignition.length.toLocaleString()}`;

  const step = Math.max(1, Math.ceil(burning.length / MAX_FLAMES));
  const scale = heightScale();
  let count = 0;
  for (let b = 0; b < burning.length; b += step) {
    const k = burning[b];
    const phase = (state.time - run.ignition[k]) / Math.max(run.duration[k], 1);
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

function formatTime(s) {
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function setTime(t) {
  const run = state.run;
  state.time = Math.min(Math.max(t, 0), run.endTime);
  run.terrain.material.uniforms.uTime.value = state.time;
  $("time").value = state.time;
  $("time").style.setProperty("--progress", `${(100 * state.time) / Math.max(run.endTime, 1)}%`);
  $("clock").textContent = `T + ${formatTime(state.time)}`;
  moveLegendMarker();
}

function setPlaying(playing) {
  state.playing = playing;
  $("play").textContent = playing ? "Pause" : "Play";
}

function resetView() {
  const size = Math.max(state.run.rows, state.run.cols);
  if (state.view === "map") camera.position.set(0, size * 2, 0.001);
  else camera.position.set(size * 0.65, size * 1.15, size * 1.3);
  controls.target.set(0, 0, 0);
  controls.update();
}

function setView(view) {
  state.view = view;
  const map = view === "map";
  controls.enableRotate = !map;
  controls.mouseButtons.LEFT = map ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  if (state.run) {
    applyHeights();
    resetView();
  }
}

function showLegend() {
  const run = state.run;
  const mode = state.colorMode;
  $("legend-title").textContent = mode === "vegetation" ? "LAND COVER" : COLOR_MODES[mode].toUpperCase();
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
  for (let i = 0; i <= LEGEND_TICKS; i++) {
    const f = i / LEGEND_TICKS;
    ticks.push(`<span style="top:${(1 - f) * 100}%">${label(f)}</span>`);
  }
  $("legend").className = "scale";
  $("legend").innerHTML =
    `<div class="gradient" style="background:linear-gradient(to top, ${DATA_RAMP.join(", ")})">` +
    (mode === "arrival" ? `<div id="legend-marker" class="marker"></div>` : "") +
    `</div><div class="gradient-ticks">${ticks.join("")}</div>`;
  moveLegendMarker();
}

function moveLegendMarker() {
  const marker = $("legend-marker");
  if (!marker) return;
  const f = Math.min(state.time / Math.max(state.run.maxArrival, 1), 1);
  marker.style.top = `${(1 - f) * 100}%`;
}

function applyColorMode() {
  const run = state.run;
  $("probability-option").hidden = !run.textures.probability;
  if (!run.textures[state.colorMode]) state.colorMode = "vegetation";
  document.querySelector(`input[name="color"][value="${state.colorMode}"]`).checked = true;
  const uniforms = run.terrain.material.uniforms;
  uniforms.uColor.value = run.textures[state.colorMode];
  uniforms.uShowCharred.value = ["vegetation", "elevation"].includes(state.colorMode) ? 1 : 0;
  showLegend();
}

function prettyName(name) {
  return name.split("/").pop().replaceAll("_", " ").replace(/\b0+(\d)/g, "$1");
}

function checked(group) {
  return document.querySelector(`input[name="${group}"]:checked`).value;
}

function folderFor(source) {
  return checked("mode") === "ensemble" ? `${source}_ensemble` : source;
}

function currentScenario() {
  const group = groups[$("scenario").value];
  const level = document.querySelector('input[name="moisture"]:checked')?.value;
  return group[level] ?? group[""] ?? Object.values(group)[0];
}

function showOptions() {
  const group = groups[$("scenario").value];
  const inputs = [...document.querySelectorAll('input[name="moisture"]')];
  for (const input of inputs) input.disabled = !(input.value in group);
  const checkedInput = inputs.find((input) => input.checked);
  if (checkedInput?.disabled) {
    const available = inputs.find((input) => !input.disabled);
    if (available) available.checked = true;
  }
  const scenario = currentScenario();
  for (const input of document.querySelectorAll('input[name="source"]')) {
    input.disabled = !scenario.sources.includes(folderFor(input.value));
  }
}

async function loadRun(startTime = 0) {
  const name = currentScenario().name;
  const data = await (await fetch(`/api/scenarios/${folderFor(checked("source"))}/${name}`)).json();
  if (state.run) {
    const old = state.run;
    scene.remove(old.terrain, old.outline, old.flames, old.wind);
    old.terrain.geometry.dispose();
    old.terrain.material.uniforms.uFire.value.dispose();
    Object.values(old.textures).forEach((texture) => texture.dispose());
    old.terrain.material.dispose();
    old.outline.geometry.dispose();
    old.flames.dispose();
    old.wind.geometry.dispose();
  }
  state.run = buildRun(data);
  $("time").max = state.run.endTime;
  $("end-time").textContent = formatTime(state.run.endTime);
  applyColorMode();
  applyHeights();
  resetView();
  setPlaying(false);
  setTime(startTime);
}

function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function animate() {
  const dt = clock.getDelta();
  if (state.run) {
    if (state.playing) {
      setTime(state.time + dt * Number($("speed").value));
      if (state.time >= state.run.endTime) setPlaying(false);
    }
    updateFire(clock.elapsedTime);
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

$("time").addEventListener("input", (e) => setTime(Number(e.target.value)));
$("play").addEventListener("click", () => {
  if (state.time >= state.run.endTime) setTime(0);
  setPlaying(!state.playing);
});
$("reset-view").addEventListener("click", resetView);
window.addEventListener("resize", resize);

const params = new URLSearchParams(window.location.search);
const { sources, scenarios } = await (await fetch("/api/scenarios")).json();
const MOISTURE = /\/moisture_(\d+)$/;
const groups = {};
for (const s of scenarios) {
  const match = s.name.match(MOISTURE);
  const base = match ? s.name.replace(MOISTURE, "") : s.name;
  groups[base] ??= {};
  groups[base][match ? match[1] : ""] = s;
}
const levels = [...new Set(scenarios.map((s) => s.name.match(MOISTURE)?.[1]).filter(Boolean))].sort(
  (a, b) => a - b,
);

$("scenario").innerHTML = Object.keys(groups)
  .map((base) => `<option value="${base}">${prettyName(base)}</option>`)
  .join("");
$("moistures").innerHTML = levels
  .map((v) => `<label><input type="radio" name="moisture" value="${v}">${v}%</label>`)
  .join("");
const outputs = sources.filter((s) => !s.endsWith("_ensemble"));
const radios = (group, values) =>
  values.map((v) => `<label><input type="radio" name="${group}" value="${v}">${v}</label>`).join("");
$("sources").innerHTML = radios("source", outputs);
$("modes").innerHTML = radios("mode", ["single", "ensemble"]);
$("views").innerHTML = radios("view", ["3D", "map"]);
const initialView = params.get("view") === "map" ? "map" : "3D";
document.querySelector(`input[name="view"][value="${initialView}"]`).checked = true;
setView(initialView);
$("views").addEventListener("change", () => setView(checked("view")));
$("color-modes").innerHTML = Object.entries(COLOR_MODES)
  .map(([v, label]) => `<label id="${v}-option"><input type="radio" name="color" value="${v}">${label}</label>`)
  .join("");
$("color-modes").addEventListener("change", () => {
  state.colorMode = checked("color");
  applyColorMode();
});
if (params.get("color") in COLOR_MODES) state.colorMode = params.get("color");

const initialBase = params.get("scenario") in groups ? params.get("scenario") : Object.keys(groups)[0];
$("scenario").value = initialBase;
const initialLevel = levels.includes(params.get("moisture")) ? params.get("moisture") : levels[0];
if (initialLevel !== undefined) {
  document.querySelector(`input[name="moisture"][value="${initialLevel}"]`).checked = true;
}
const mode = params.get("mode") === "ensemble" ? "ensemble" : "single";
document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true;
document.querySelector(`input[name="source"][value="${outputs[0]}"]`).checked = true;
showOptions();
const initial = currentScenario();
const source = outputs.includes(params.get("source"))
  ? params.get("source")
  : (initial.sources.find((s) => outputs.includes(s)) ?? outputs[0]);
document.querySelector(`input[name="source"][value="${source}"]`).checked = true;
showOptions();

for (const id of ["scenario", "moistures", "modes"]) {
  $(id).addEventListener("change", () => {
    showOptions();
    loadRun();
  });
}
$("sources").addEventListener("change", () => loadRun());

resize();
await loadRun(Number(params.get("t") ?? 0));
animate();
