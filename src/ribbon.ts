// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// A path as a flat ribbon a given number of meters wide: two edges, each point offset half the width to either side
// of the direction of travel (on the sphere), with the distance from the start kept for every pair, so the part
// traveled can be cut exactly in the shader. Pure numbers.
import { bearing, destination, distance, type Position } from './geo.js';

/** A path as a flat ribbon, as `ribbonOf` gives it. */
export interface Ribbon {
  /** Left edge points (left of the direction of travel), [lng, lat], one per path point. */
  left: [number, number][];
  /** Right edge points (right of the direction of travel), [lng, lat], one per path point. */
  right: [number, number][];
  /** The path's own points with their altitude (null when the path has none). */
  center: { lng: number; lat: number; alt: number | null }[];
  /** Meters from the start at each pair. */
  s: Float64Array;
}

/** The ribbon `width` meters wide along `points` (two or more, consecutive duplicates already removed). At a bend the
 *  edge is offset along the mean of the two directions. */
export function ribbonOf(points: readonly Position[], width: number): Ribbon {
  const n = points.length, half = Math.max(0, width) / 2;
  const left: [number, number][] = [], right: [number, number][] = [], center: Ribbon['center'] = [];
  const s = new Float64Array(n);
  const dirs: number[] = [];
  for (let i = 0; i < n - 1; i++) dirs.push(bearing(points[i], points[i + 1]));
  for (let i = 0; i < n; i++) {
    if (i) s[i] = s[i - 1] + distance(points[i - 1], points[i]);
    let h: number;
    if (i === 0) h = dirs[0];
    else if (i === n - 1) h = (bearing(points[n - 1], points[n - 2]) + 180) % 360;
    else {
      // The incoming direction measured at this point (a great circle turns along a long segment).
      const inc = (bearing(points[i], points[i - 1]) + 180) * (Math.PI / 180), out = dirs[i] * (Math.PI / 180);
      h = (Math.atan2(Math.sin(inc) + Math.sin(out), Math.cos(inc) + Math.cos(out)) * 180) / Math.PI;
    }
    // Kept next to the path's own longitude (no jump to the other side of 180).
    const near = (q: [number, number]): [number, number] => [points[i][0] + ((((q[0] - points[i][0]) % 360) + 540) % 360) - 180, q[1]];
    left.push(near(destination(points[i], h - 90, half)));
    right.push(near(destination(points[i], h + 90, half)));
    center.push({ lng: points[i][0], lat: points[i][1], alt: points[i].length > 2 ? (points[i][2] as number) : null });
  }
  return { left, right, center, s };
}
