// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// A route: a line on the sphere measured in real meters (great circles between the points), with the distance from
// the start to every point kept once, so a point at any distance, the heading there and a heading smoothed through
// the bends are cheap and pure. Routing (which streets, which airways) is not done here: a route comes in as a
// GeoJSON LineString or a list of positions.
import { bearing, distance, fromUnit, interpolate, norm360, toUnit, type Position } from './geo.js';

/** A measured route. Make one with `createRoute`; it never changes. */
export interface Route {
  /** The positions, [lng, lat] or [lng, lat, alt] (consecutive duplicates dropped). */
  readonly coords: readonly Position[];
  /** Meters from the start to each position. */
  readonly cum: Float64Array;
  /** The length in meters. */
  readonly length: number;
  /** Whether every position has an altitude (a third value). */
  readonly hasAltitude: boolean;
}

/** What `createRoute` takes: a route, positions, a GeoJSON LineString or a Feature holding one. */
export type RouteInput =
  | Route
  | readonly Position[]
  | { type: 'LineString'; coordinates: readonly Position[] }
  | { type: 'Feature'; geometry: { type: 'LineString'; coordinates: readonly Position[] }; properties?: unknown };

/** A point on a route. */
export interface RoutePoint {
  /** Longitude, degrees. */
  lng: number;
  /** Latitude, degrees. */
  lat: number;
  /** Altitude in meters from the positions' third values, null when the route has none. */
  alt: number | null;
  /** The direction of travel there, degrees clockwise from north. */
  bearing: number;
  /** Meters from the start. */
  s: number;
  /** Share of the route done, 0..1. */
  progress: number;
  /** The index of the position that starts the segment the point is on. */
  index: number;
}

const isRoute = (x: unknown): x is Route => !!x && typeof x === 'object' && 'cum' in x && 'coords' in x;

function positionsOf(input: RouteInput): readonly Position[] {
  if (Array.isArray(input)) return input as readonly Position[];
  const g = input as { type?: string; coordinates?: unknown; geometry?: { type?: string; coordinates?: unknown } };
  if (g.type === 'LineString' && Array.isArray(g.coordinates)) return g.coordinates as Position[];
  if (g.type === 'Feature' && g.geometry?.type === 'LineString' && Array.isArray(g.geometry.coordinates)) return g.geometry.coordinates as Position[];
  throw new TypeError('maplibre-paths: a route must be positions, a GeoJSON LineString or a Feature with one');
}

/** Measures a route. Throws on a non-finite value, a latitude outside -90..90, or fewer than two distinct points.
 *  An altitude is kept only when every position has one (a route with some altitudes missing has none: null). */
export function createRoute(input: RouteInput): Route {
  if (isRoute(input)) return input;
  const raw = positionsOf(input);
  const all3 = raw.length > 0 && raw.every((p) => p.length > 2 && Number.isFinite(p[2]));
  const coords: Position[] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new TypeError('maplibre-paths: a route position must be [lng, lat] numbers');
    if (p[1] < -90 || p[1] > 90) throw new RangeError(`maplibre-paths: a route latitude must be in -90..90, got ${p[1]}`);
    const q: Position = all3 ? [p[0], p[1], p[2] as number] : [p[0], p[1]];
    const last = coords[coords.length - 1];
    if (last && distance(last, q) < 1e-6 && (!all3 || last[2] === q[2])) continue;
    coords.push(q);
  }
  if (coords.length < 2) throw new RangeError('maplibre-paths: a route needs at least two distinct points');
  const cum = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1] + distance(coords[i - 1], coords[i]);
  return Object.freeze({ coords: Object.freeze(coords), cum, length: cum[cum.length - 1], hasAltitude: all3 });
}

/** The segment holding `s` meters: the index of its first position (binary search). */
function segmentOf(r: Route, s: number): number {
  const c = r.cum;
  let lo = 0, hi = c.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c[mid] <= s) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** A point on segment `i` at `s` meters (clamped to the segment), with the great circle's heading there. */
function onSegment(r: Route, i: number, s: number): { p: Position; bearing: number } {
  const a = r.coords[i], b = r.coords[i + 1];
  const len = r.cum[i + 1] - r.cum[i];
  const f = len > 0 ? Math.min(1, Math.max(0, (s - r.cum[i]) / len)) : 0;
  const p = interpolate(a, b, f);
  const brg = len - f * len > 1e-3 ? bearing(p, b) : norm360(bearing(b, a) + 180);
  return { p, bearing: brg };
}

/** The point `s` meters from the start (clamped to the route): on the great circle between the positions, the
 *  altitude interpolated in a straight line, the heading the great circle's own at that point. */
export function pointAt(route: RouteInput, s: number): RoutePoint {
  const r = createRoute(route);
  const d = Math.min(r.length, Math.max(0, Number.isFinite(s) ? s : 0));
  const i = segmentOf(r, d);
  const { p, bearing: brg } = onSegment(r, i, d);
  return { lng: p[0], lat: p[1], alt: r.hasAltitude ? (p[2] as number) : null, bearing: brg, s: d, progress: r.length > 0 ? d / r.length : 0, index: i };
}

/** The point at a share `progress` (0..1) of the route. */
export const pointAtProgress = (route: RouteInput, progress: number): RoutePoint => {
  const r = createRoute(route);
  return pointAt(r, Math.min(1, Math.max(0, progress)) * r.length);
};

/** How the heading is smoothed through the bends. */
export interface SmoothHeading {
  /** Meters of route the heading is averaged over (0 = the raw heading). Default 60. */
  window?: number;
  /** Share of the window ahead of the point (0.5 = centered; more turns earlier, into the bend). Default 0.65. */
  lead?: number;
}

const hannCdf = (u: number) => u / 2 - Math.sin(2 * Math.PI * u) / (4 * Math.PI);

/** The heading `s` meters along the route, averaged over a window of route around the point with a Hann weight
 *  (integrated exactly, segment by segment), so it turns smoothly through a bend instead of at a vertex, and is a
 *  continuous function of `s`. Before the start and past the end the first and last segments run on. */
export function smoothBearing(route: RouteInput, s: number, opts: SmoothHeading = {}): number {
  const r = createRoute(route);
  const W = opts.window ?? 60, lead = Math.min(1, Math.max(0, opts.lead ?? 0.65));
  const d = Math.min(r.length, Math.max(0, s));
  if (!(W > 0)) return pointAt(r, d).bearing;
  const lo = d - W * (1 - lead), hi = lo + W, n = r.coords.length - 1;
  let x = 0, y = 0;
  for (let i = segmentOf(r, Math.max(0, lo)); i < n; i++) {
    const c0 = i === 0 ? -Infinity : r.cum[i], c1 = i === n - 1 ? Infinity : r.cum[i + 1];
    if (c0 >= hi) break;
    const a = Math.max(lo, c0), b = Math.min(hi, c1);
    if (b <= a) continue;
    const w = hannCdf((b - lo) / W) - hannCdf((a - lo) / W);
    const h = onSegment(r, i, Math.min(r.cum[i + 1], Math.max(r.cum[i], d))).bearing * (Math.PI / 180);
    x += w * Math.sin(h); y += w * Math.cos(h);
  }
  if (Math.hypot(x, y) < 1e-12) return pointAt(r, d).bearing;
  return norm360((Math.atan2(x, y) * 180) / Math.PI);
}

/** The route from its start to `s` meters, the last point cut on its segment (for a line drawn as it is traveled). */
export function sliceTo(route: RouteInput, s: number): Position[] {
  const r = createRoute(route);
  const d = Math.min(r.length, Math.max(0, s));
  const i = segmentOf(r, d);
  const out = r.coords.slice(0, i + 1).map((p) => [...p] as Position);
  const p = pointAt(r, d);
  out.push(r.hasAltitude ? [p.lng, p.lat, p.alt as number] : [p.lng, p.lat]);
  return out;
}

/** The route with extra points on its great circles, so no segment is longer than `maxSegment` meters (for drawing
 *  on the terrain, or a long great circle as a curve). The original positions are kept. */
export function densify(route: RouteInput, maxSegment: number): Position[] {
  const r = createRoute(route);
  if (!(maxSegment > 0)) throw new RangeError('maplibre-paths: densify needs a positive segment length');
  const out: Position[] = [[...r.coords[0]] as Position];
  for (let i = 0; i < r.coords.length - 1; i++) {
    const len = r.cum[i + 1] - r.cum[i], k = Math.max(1, Math.ceil(len / maxSegment));
    for (let j = 1; j <= k; j++) out.push(j === k ? ([...r.coords[i + 1]] as Position) : interpolate(r.coords[i], r.coords[i + 1], j / k));
  }
  return out;
}

/** Where a point is along the route: the nearest point's distance from the start, its share and how far off the
 *  point is (meters). Each segment is measured in a flat frame around the point (fine for segments of a few tens of
 *  km; densify longer ones first). */
export function locate(route: RouteInput, point: readonly number[]): { s: number; progress: number; offset: number } {
  const r = createRoute(route);
  const k = Math.cos((point[1] * Math.PI) / 180) * 111319.49, m = 111319.49;
  const xy = (q: readonly number[]) => [(((q[0] - point[0] + 540) % 360) - 180) * k, (q[1] - point[1]) * m];
  let best = Infinity, along = 0;
  for (let i = 0; i < r.coords.length - 1; i++) {
    const [ax, ay] = xy(r.coords[i]), [bx, by] = xy(r.coords[i + 1]);
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const d = Math.hypot(ax + dx * t, ay + dy * t);
    if (d < best) { best = d; along = r.cum[i] + (r.cum[i + 1] - r.cum[i]) * t; }
  }
  return { s: along, progress: r.length > 0 ? along / r.length : 0, offset: best };
}

/** Options of `smoothRoute`. */
export interface SmoothRouteOptions {
  /** Douglas-Peucker first: points closer than this many meters to the simplified line are dropped. Default 0 (off). */
  simplify?: number;
  /** Corner-cutting passes (Chaikin). Default 2. */
  iterations?: number;
}

/** The route with its corners rounded: optionally simplified (Douglas-Peucker, in meters), then corner-cut (Chaikin)
 *  on the sphere, so a vehicle turns through an arc rather than at a point. The ends stay where they were. */
export function smoothRoute(route: RouteInput, opts: SmoothRouteOptions = {}): Route {
  const r = createRoute(route);
  let pts = r.coords.map((p) => [...p] as Position);
  if (opts.simplify && opts.simplify > 0) pts = simplify(pts, opts.simplify);
  const alt = r.hasAltitude;
  const mix = (a: Position, b: Position, f: number): Position => {
    const ua = toUnit(a[0], a[1]), ub = toUnit(b[0], b[1]);
    const [lng, lat] = fromUnit([ua[0] + (ub[0] - ua[0]) * f, ua[1] + (ub[1] - ua[1]) * f, ua[2] + (ub[2] - ua[2]) * f]);
    return alt ? [lng, lat, (a[2] as number) + ((b[2] as number) - (a[2] as number)) * f] : [lng, lat];
  };
  for (let it = 0; it < (opts.iterations ?? 2); it++) {
    if (pts.length < 3) break;
    const n: Position[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) n.push(mix(pts[i], pts[i + 1], 0.25), mix(pts[i], pts[i + 1], 0.75));
    n.push(pts[pts.length - 1]);
    pts = n;
  }
  return createRoute(pts);
}

function simplify(pts: Position[], tol: number): Position[] {
  if (pts.length < 3) return pts;
  const k = 111319.49 * Math.cos((pts[0][1] * Math.PI) / 180), M = 111319.49;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, bi = -1;
    const ax = pts[a][0] * k, ay = pts[a][1] * M, dx = pts[b][0] * k - ax, dy = pts[b][1] * M - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] * k - ax) * dy - (pts[i][1] * M - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
