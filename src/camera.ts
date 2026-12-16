// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// A camera that follows an object along a route, as a pure function of time: `followCamera(route, t, options)` gives
// { center, zoom, bearing, pitch }, ready for `map.jumpTo`. Nothing is kept between calls, so any frame can be asked
// for in any order (a scrubbed timeline, a video export) and gives the same view. The heading is smoothed over a
// window of route (a Hann weight, a little more ahead than behind), so the camera turns into a bend before the object
// does and never snaps at a vertex.
import { pointAt, createRoute, smoothBearing, type RouteInput, type SmoothHeading } from './route.js';
import { distanceAt, type Motion } from './motion.js';
import { destination, wrapLng } from './geo.js';

/** A camera as `map.jumpTo` takes it. */
export interface FollowCameraResult {
  /** The map's center, [lng, lat] in degrees (the longitude wrapped to -180..180). */
  center: [number, number];
  /** The zoom, clamped to 0..24. */
  zoom: number;
  /** Degrees clockwise from north, in [-180, 180). */
  bearing: number;
  /** Degrees from looking straight down (0). */
  pitch: number;
}

/** MapLibre's default vertical field of view, degrees. */
export const MAPLIBRE_FOV = 36.86989764584402;
/** Meters per pixel at zoom 0 on the equator, in MapLibre's 512 px world. */
const M_PER_PX_Z0 = 78271.51696402048;
const RAD = Math.PI / 180;

/** The zoom at which MapLibre's eye is `eyeHeight` meters above the ground at `pitch` degrees, at latitude `lat`, for a
 *  map `viewHeight` CSS pixels tall with a vertical field of view of `fov` degrees. */
export function zoomForEyeHeight(eyeHeight: number, pitch: number, lat: number, viewHeight: number, fov: number = MAPLIBRE_FOV): number {
  const dist = eyeHeight / Math.cos(Math.min(89.9, Math.max(0, pitch)) * RAD);
  const mpp = dist / ((0.5 * viewHeight) / Math.tan((fov * RAD) / 2));
  return Math.log2((M_PER_PX_Z0 * Math.cos(lat * RAD)) / mpp);
}

/** Options of `followCamera`: the object's motion (as `poseAt`) and the camera's framing. */
export interface FollowCameraOptions extends Motion {
  /** 'follow' (default): centered on the object at a fixed zoom and pitch, looking along the route. 'chase': an eye
   *  `back` meters behind and `height` meters above the object, looking at a point `lookAhead` meters in front of it. */
  mode?: 'follow' | 'chase';
  /** The camera's heading smoothing. Default `{ window: 60, lead: 0.65 }`. */
  heading?: SmoothHeading;
  /** Degrees added to the bearing (90 = looking at the object from its left side). Default 0. */
  bearingOffset?: number;
  /** Degrees per second the camera turns about the object. Default 0. */
  orbit?: number;
  /** Keep north up (bearing = bearingOffset + orbit), the object still centered. Default false. */
  north?: boolean;
  /** follow: the zoom. Default 16. */
  zoom?: number;
  /** follow: the pitch, degrees. Default 60. */
  pitch?: number;
  /** follow: meters the center sits ahead of the object along the heading. Default 0. */
  ahead?: number;
  /** chase: meters behind the object. Default 60. */
  back?: number;
  /** chase: meters above the object. Default 30. */
  height?: number;
  /** chase: meters in front of the object the camera looks at. Default 20. */
  lookAhead?: number;
  /** chase: meters above the object the camera looks at, `lookAhead` in front of it. Default 0. */
  lookHeight?: number;
  /** chase: the largest pitch handed to the map (set the map's `maxPitch` at least this high). Default 80. */
  maxPitch?: number;
  /** chase: the map's height in CSS pixels (the zoom depends on it). Default 1080. */
  viewHeight?: number;
  /** chase: the map's vertical field of view, degrees. Default MapLibre's 36.87. */
  fov?: number;
  /** chase: the ground elevation under the object, meters above sea level, when the route's altitudes are above sea
   *  level. Default 0. A route without altitudes is on the ground. */
  ground?: number;
}

/** The camera following the object `t` seconds into its motion along `route`. Pure: same inputs, same camera. */
export function followCamera(route: RouteInput, t: number, opts: FollowCameraOptions): FollowCameraResult {
  const r = createRoute(route);
  const s = distanceAt(r.length, t, opts);
  const at = pointAt(r, s);
  const head = smoothBearing(r, s, opts.heading ?? { window: 60, lead: 0.65 });
  const spin = (opts.bearingOffset ?? 0) + (opts.orbit ?? 0) * (Number.isFinite(t) ? t : 0);
  const bearing = opts.north ? spin : head + spin;
  const out = (c: [number, number], zoom: number, pitch: number): FollowCameraResult => ({
    center: [wrapLng(c[0]), c[1]], zoom: Math.min(24, Math.max(0, zoom)), bearing: ((((bearing + 180) % 360) + 360) % 360) - 180, pitch,
  });

  if ((opts.mode ?? 'follow') === 'follow') {
    const ahead = opts.ahead ?? 0;
    const c = ahead ? destination([at.lng, at.lat], bearing, ahead) : [at.lng, at.lat] as [number, number];
    return out(c, opts.zoom ?? 16, opts.pitch ?? 60);
  }

  // chase: the eye and the look point about the object, in meters along the bearing and up from the ground.
  const back = opts.back ?? 60, height = opts.height ?? 30, lookAhead = opts.lookAhead ?? 20, lookHeight = opts.lookHeight ?? 0;
  const clearance = at.alt === null ? 0 : Math.max(0, at.alt - (opts.ground ?? 0));
  const ez = Math.max(0.5, clearance + height), lz = clearance + lookHeight;
  const hd = back + lookAhead, dz = lz - ez;
  const pitch = Math.min(opts.maxPitch ?? 80, Math.max(0, Math.atan2(hd, -dz) / RAD));
  // The gaze meets the ground `fwd` meters in front of the eye: that is the map's center.
  const fwd = ez * Math.tan(pitch * RAD);
  const c = destination([at.lng, at.lat], bearing, fwd - back);
  return out(c, zoomForEyeHeight(ez, pitch, c[1], opts.viewHeight ?? 1080, opts.fov ?? MAPLIBRE_FOV), pitch);
}
