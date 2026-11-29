const ARRAY_TYPES = { float32: Float32Array, uint8: Uint8Array };
const MOISTURE = /\/moisture_(\d+)$/;

export async function fetchScenarios() {
  return (await fetch("/api/scenarios")).json();
}

export async function fetchRun(folder, name) {
  const buffer = await (await fetch(`/api/scenarios/${folder}/${name}`)).arrayBuffer();
  const size = new DataView(buffer).getUint32(0, true);
  const run = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const start = 4 + size;
  const n = run.rows * run.cols;
  run.arrays = Object.fromEntries(
    run.arrays.map((a) => [a.name, new ARRAY_TYPES[a.dtype](buffer, start + a.offset, n)]),
  );
  return run;
}

export function groupScenarios(scenarios) {
  const groups = {};
  for (const s of scenarios) {
    const match = s.name.match(MOISTURE);
    const base = match ? s.name.replace(MOISTURE, "") : s.name;
    groups[base] ??= {};
    groups[base][match ? match[1] : ""] = s;
  }
  const levels = [...new Set(scenarios.map((s) => s.name.match(MOISTURE)?.[1]).filter(Boolean))];
  levels.sort((a, b) => a - b);
  return { groups, levels };
}
