import * as THREE from "three";

import { WIND_COLOR } from "./colors.js";
import { heightAt } from "./terrain.js";

export function createWind() {
  return new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color: WIND_COLOR,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
}

function averageWind(run, r0, c0, spacing) {
  const { rows, cols, data } = run;
  const speed = data.arrays.wind_speed_kmh;
  const from = data.arrays.wind_from_deg;
  let east = 0;
  let north = 0;
  let count = 0;
  for (let i = Math.max(0, Math.floor(r0 - spacing / 2)); i < Math.min(rows, r0 + spacing / 2); i++) {
    for (let j = Math.max(0, Math.floor(c0 - spacing / 2)); j < Math.min(cols, c0 + spacing / 2); j++) {
      const k = i * cols + j;
      const a = (from[k] * Math.PI) / 180;
      east -= Math.sin(a) * speed[k];
      north -= Math.cos(a) * speed[k];
      count++;
    }
  }
  return [east / count, north / count];
}

export function buildWind(run, scale, lift) {
  const { rows, cols } = run;
  const spacing = Math.max(3, Math.round(Math.max(rows, cols) / 7));
  const point = (r, c) => [c - cols / 2, heightAt(run, r, c) * scale + lift, r - rows / 2];
  const vertices = [];

  for (let r0 = spacing / 2; r0 < rows; r0 += spacing) {
    for (let c0 = spacing / 2; c0 < cols; c0 += spacing) {
      const [east, north] = averageWind(run, r0, c0, spacing);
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
