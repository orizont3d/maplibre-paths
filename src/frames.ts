// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The two frames a path layer draws in, both centered on the path: Mercator (the flat map) and the globe. A point
// [lng, lat, meters above sea level] goes into either as local numbers small enough for the GPU's float32; the
// frame's origin (a matrix) takes them to MapLibre's world. The heights are real meters in both: in Mercator a meter
// up is scaled like a meter on the ground at the point's own latitude, not at the center's.
import * as THREE from 'three';
import { EARTH_RADIUS_M, globeFrame, localFrame, type ToLocal } from '@orizont3d/maplibre-three-models';

const RAD = Math.PI / 180;
const MAX_LAT = 85.051129;

export class PathFrame {
  /** Local Mercator numbers to MapLibre's Mercator world. */
  readonly mercatorOrigin = new THREE.Matrix4();
  /** Local globe numbers to MapLibre's globe world (a unit sphere). */
  readonly globeOrigin = new THREE.Matrix4();
  private readonly toLocal: ToLocal;
  private readonly globeInv = new THREE.Matrix4();
  private readonly cosC: number;
  private readonly v = new THREE.Vector3();

  constructor(readonly center: [number, number]) {
    this.toLocal = localFrame(center, this.mercatorOrigin);
    globeFrame(center[0], center[1], this.globeOrigin);
    this.globeInv.copy(this.globeOrigin).invert();
    this.cosC = Math.cos(Math.max(-MAX_LAT, Math.min(MAX_LAT, center[1])) * RAD);
  }

  /** A point in the Mercator frame (x east, y north, z up, in meters at the center's latitude). */
  mercator(lng: number, lat: number, alt: number, out: number[], at: number) {
    const la = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const [x, y] = this.toLocal(lng, la);
    out[at] = x; out[at + 1] = y; out[at + 2] = (alt * this.cosC) / Math.cos(la * RAD);
  }

  /** A point in the globe frame (x east, y north, z up at the center, in meters). */
  globe(lng: number, lat: number, alt: number, out: number[], at: number) {
    const r = 1 + alt / EARTH_RADIUS_M, f = lat * RAD, l = lng * RAD;
    this.v.set(r * Math.cos(f) * Math.sin(l), r * Math.sin(f), r * Math.cos(f) * Math.cos(l)).applyMatrix4(this.globeInv);
    out[at] = this.v.x; out[at + 1] = this.v.y; out[at + 2] = this.v.z;
  }
}

/** The center of a set of positions: the middle of their bounding box, taken the short way round in longitude. */
export function centerOf(points: readonly (readonly number[])[]): [number, number] {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const ref = points[0]?.[0] ?? 0;
  for (const p of points) {
    const x = ref + ((((p[0] - ref) % 360) + 540) % 360) - 180;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  if (!Number.isFinite(minX)) return [0, 0];
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}
