// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Motion along a route as a pure function of time: where the object is t seconds in, how fast it goes and which way
// it faces. Nothing reads a wall clock; a player or a video exporter gives t, so two renders give the same frames.
import { createRoute, pointAt, smoothBearing, type RouteInput, type RoutePoint, type SmoothHeading } from './route.js';

/** An easing on 0..1 (0 at 0, 1 at 1). */
export type Easing = (u: number) => number;

/** Built-in easings: `linear`, and `inOut` (a smoothstep: starts and stops gently). */
export const EASINGS = {
  linear: (u: number) => u,
  inOut: (u: number) => u * u * (3 - 2 * u),
} satisfies Record<string, Easing>;

/** How the object travels. Give `speed`, `duration`, both, or `keyframes`. */
export interface Motion {
  /** Meters per second. Alone: a steady pace from the start, held at the end (or looped). */
  speed?: number;
  /** Seconds. Alone: the whole route in this time, eased with `ease`. With `speed`: a steady pace, and if that pace
   *  would run past the end, an even brake at the end that stops on the last point exactly at `duration`. */
  duration?: number;
  /** Seconds of distance and time, [t, meters] pairs with t increasing: the object is where the pairs say, in a
   *  straight line between them (a recorded track, stops included). Wins over speed and duration. */
  keyframes?: readonly (readonly [number, number])[];
  /** Seconds before it starts. Default 0. */
  delay?: number;
  /** With `duration` alone: the easing. Default `inOut`. */
  ease?: Easing | keyof typeof EASINGS;
  /** With `speed` alone: start again at the start after the end. Default false. */
  loop?: boolean;
}

/** Where the object is at a moment. */
export interface RoutePose extends RoutePoint {
  /** Meters per second at this moment (0 standing). */
  speed: number;
  /** The climb angle in degrees (nose up positive), null when the route has no altitudes. */
  pitch: number | null;
}

function checkMotion(m: Motion) {
  if (m.keyframes) {
    if (m.keyframes.length < 1) throw new RangeError('maplibre-paths: motion.keyframes needs at least one [t, meters] pair');
    for (let i = 0; i < m.keyframes.length; i++) {
      const [t, s] = m.keyframes[i];
      if (!Number.isFinite(t) || !Number.isFinite(s)) throw new TypeError('maplibre-paths: motion.keyframes must be [t, meters] numbers');
      if (i && t < m.keyframes[i - 1][0]) throw new RangeError('maplibre-paths: motion.keyframes must be in time order');
    }
    return;
  }
  if (m.speed === undefined && m.duration === undefined) throw new TypeError('maplibre-paths: motion needs speed, duration or keyframes');
  if (m.speed !== undefined && !(m.speed >= 0)) throw new RangeError('maplibre-paths: motion.speed must be a number >= 0');
  if (m.duration !== undefined && !(m.duration > 0)) throw new RangeError('maplibre-paths: motion.duration must be a number > 0');
}

/** Meters along a route of `length` meters at `t` seconds. Pure. Throws when the motion is not valid (none of `speed`,
 *  `duration` and `keyframes`, a speed under 0, a duration not above 0, keyframes empty, not numbers or out of time
 *  order). */
export function distanceAt(length: number, t: number, motion: Motion): number {
  checkMotion(motion);
  const time = (Number.isFinite(t) ? t : 0) - (motion.delay ?? 0);
  const clampL = (s: number) => Math.min(length, Math.max(0, s));
  if (motion.keyframes) {
    const k = motion.keyframes;
    if (time <= k[0][0]) return clampL(k[0][1]);
    for (let i = 1; i < k.length; i++) {
      if (time <= k[i][0]) {
        const dt = k[i][0] - k[i - 1][0];
        const f = dt > 0 ? (time - k[i - 1][0]) / dt : 1;
        return clampL(k[i - 1][1] + (k[i][1] - k[i - 1][1]) * f);
      }
    }
    return clampL(k[k.length - 1][1]);
  }
  const u = Math.max(0, time);
  const { speed: v, duration: d } = motion;
  if (v !== undefined && d === undefined) {
    const s = v * u;
    if (motion.loop && length > 0) return s % length;
    return clampL(s);
  }
  if (v === undefined && d !== undefined) {
    const e = typeof motion.ease === 'function' ? motion.ease : EASINGS[motion.ease ?? 'inOut'];
    return clampL(length * e(Math.min(1, u / d)));
  }
  // Both: cruise, then an even brake that stops on the end exactly at d when the pace would run past it.
  const vv = v as number, dd = d as number, w0 = Math.min(u, dd);
  if (vv <= 0) return 0;
  if (vv * dd <= length) return clampL(vv * w0);
  const tb = Math.min(dd, 2 * (dd - length / vv)), tc = dd - tb;
  if (w0 <= tc) return clampL(vv * w0);
  // When the brake would need all of d (a pace far too high), it starts at once and lands on the end at d.
  const a = tb >= dd ? (2 * length) / (dd * dd) : vv / tb, v0 = tb >= dd ? a * dd : vv, w = w0 - tc;
  return clampL(v0 * tc + v0 * w - (a * w * w) / 2);
}

/** Options of `poseAt`. */
export interface PoseOptions extends Motion {
  /** The heading smoothed through bends. Default `{ window: 20, lead: 0.5 }`; `{ window: 0 }` for the raw heading. */
  heading?: SmoothHeading;
}

/** The object on the route at `t` seconds: position, altitude, heading (smoothed through bends), speed and climb.
 *  A pure function of the route, the motion and t. */
export function poseAt(route: RouteInput, t: number, opts: PoseOptions): RoutePose {
  const r = createRoute(route);
  const s = distanceAt(r.length, t, opts);
  const p = pointAt(r, s);
  const h = 1e-3;
  const speed = Math.abs(distanceAt(r.length, t + h, opts) - distanceAt(r.length, t - h, opts)) / (2 * h);
  const heading = opts.heading ?? { window: 20, lead: 0.5 };
  const bearing = (heading.window ?? 60) > 0 ? smoothBearing(r, s, heading) : p.bearing;
  let pitch: number | null = null;
  if (r.hasAltitude) {
    const e = Math.min(5, r.length / 2), a = pointAt(r, s - e), b = pointAt(r, s + e);
    const ds = b.s - a.s;
    pitch = ds > 0 ? (Math.atan2((b.alt as number) - (a.alt as number), ds) * 180) / Math.PI : 0;
  }
  return { ...p, bearing, speed: speed < 1e-6 ? 0 : speed, pitch };
}
