// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Geodesy on the sphere MapLibre uses (radius 6,371,008.8 m): distances, bearings and points along great circles.
// Pure numbers, no map needed. Longitudes and latitudes in degrees, distances in meters, bearings in degrees
// clockwise from north (as the map's bearing).

/** The Earth radius MapLibre's globe uses, in meters. */
export const EARTH_RADIUS_M = 6371008.8;

const RAD = Math.PI / 180;

/** A position: [lng, lat] or [lng, lat, altitude in meters]. */
export type Position = [number, number] | [number, number, number];

/** The great-circle distance between two points, in meters (haversine). */
export function distance(a: readonly number[], b: readonly number[]): number {
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** The initial bearing of the great circle from `a` to `b`, degrees clockwise from north in [0, 360). */
export function bearing(a: readonly number[], b: readonly number[]): number {
  const f1 = a[1] * RAD, f2 = b[1] * RAD, dl = (b[0] - a[0]) * RAD;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return norm360(Math.atan2(y, x) / RAD);
}

/** The point `meters` meters from `a` on the bearing `deg` (a great circle), [lng, lat] (the longitude wrapped to
 *  [-180, 180)). */
export function destination(a: readonly number[], deg: number, meters: number): [number, number] {
  const d = meters / EARTH_RADIUS_M, t = deg * RAD, f1 = a[1] * RAD, l1 = a[0] * RAD;
  const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
  return [wrapLng(l2 / RAD), f2 / RAD];
}

/** The point a share `f` (0..1) of the way from `a` to `b` along their great circle, [lng, lat]. With a third value
 *  on both ends the altitude is interpolated too ([lng, lat, alt]). The longitude follows on from `a` (it may pass
 *  180 rather than jump to -180), so a line drawn through the points does not cross the whole map. */
export function interpolate(a: readonly number[], b: readonly number[], f: number): Position {
  const f1 = a[1] * RAD, l1 = a[0] * RAD, f2 = b[1] * RAD, l2 = b[0] * RAD;
  const d = distance(a, b) / EARTH_RADIUS_M;
  let lng: number, lat: number;
  if (d < 1e-12 || f <= 0) { lng = a[0]; lat = a[1]; }
  else if (f >= 1) { lng = Math.abs(b[0] - a[0]) <= 180 ? b[0] : a[0] + (((b[0] - a[0]) % 360) + 540) % 360 - 180; lat = b[1]; }
  else {
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(f1) * Math.cos(l1) + B * Math.cos(f2) * Math.cos(l2);
    const y = A * Math.cos(f1) * Math.sin(l1) + B * Math.cos(f2) * Math.sin(l2);
    const z = A * Math.sin(f1) + B * Math.sin(f2);
    lat = Math.atan2(z, Math.hypot(x, y)) / RAD;
    lng = Math.atan2(y, x) / RAD;
    lng = a[0] + (((lng - a[0]) % 360) + 540) % 360 - 180;
  }
  if (a.length > 2 && b.length > 2) return [lng, lat, a[2] + (b[2] - a[2]) * f];
  return [lng, lat];
}

/** The shortest signed turn from heading `a` to heading `b`, in degrees (-180..180, right positive). */
export const turn = (a: number, b: number): number => ((((b - a) % 360) + 540) % 360) - 180;

/** An angle in [0, 360). */
export const norm360 = (deg: number): number => ((deg % 360) + 360) % 360;

/** A longitude in [-180, 180). */
export const wrapLng = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;

/** Unit vector of a point on the sphere (x toward lng 0 lat 0, z toward the north pole). */
export function toUnit(lng: number, lat: number): [number, number, number] {
  const f = lat * RAD, l = lng * RAD;
  return [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
}

/** A vector back to [lng, lat] (it need not be unit length). */
export function fromUnit(v: readonly number[]): [number, number] {
  return [Math.atan2(v[1], v[0]) / RAD, Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD];
}
