// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Great-circle arcs between two places (flights, flows): the great circle raised into a bump whose top is a share of
// its length, and a bright head that runs along it on a clock. Pure numbers; `ArcLayer` draws them.
import { distance, interpolate, type Position } from './geo.js';

/** The arc's height at a share `f` (0..1) of an arc of `lengthM` meters: a sine bump, `height` x the length at the
 *  middle, 0 at both ends. */
export function arcHeight(f: number, lengthM: number, height: number): number {
  return Math.sin(Math.PI * Math.min(1, Math.max(0, f))) * height * lengthM;
}

/** Options of `greatCircleArc`. */
export interface ArcOptions {
  /** Points along the arc (at least 2). Default 64. */
  segments?: number;
  /** The top of the arc as a share of its length (0 = flat on the ground). Default 0.12. */
  height?: number;
}

/** The great circle from `a` to `b` as [lng, lat, alt] points, raised into an arc (`arcHeight`); an altitude on the
 *  ends is added in a straight line under the bump. */
export function greatCircleArc(a: readonly number[], b: readonly number[], opts: ArcOptions = {}): [number, number, number][] {
  const n = Math.max(2, Math.floor(opts.segments ?? 64));
  const L = distance(a, b), h = opts.height ?? 0.12;
  const a0 = Number.isFinite(a[2]) ? a[2] : 0, b0 = Number.isFinite(b[2]) ? b[2] : 0;
  const out: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const p = interpolate(a, b, f) as Position;
    out.push([p[0], p[1], a0 + (b0 - a0) * f + arcHeight(f, L, h)]);
  }
  return out;
}

/** Seconds a head takes to cross an arc of `lengthM` meters: `period` seconds per 1000 km, at least half a second
 *  (and a short arc never faster than a fifth of the period). */
export const headDuration = (lengthM: number, period: number): number => Math.max(0.5, period * Math.max(0.2, lengthM / 1e6));

/** Where the head is (0..1) at `seconds` on an arc of `lengthM` meters, each arc at its own phase (0..1). */
export function headAt(seconds: number, lengthM: number, period: number, phase = 0): number {
  const d = headDuration(lengthM, period);
  return (((seconds / d + phase) % 1) + 1) % 1;
}

/** A stable phase in 0..1 from an id (FNV-1a), so arcs do not all start together and stay the same on every run. */
export function phaseOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** A width for a value among others: the largest gets `width`, the others by the square root of their share (area
 *  reads as the amount), never under a hairline. A missing value (null) gets the hairline, not a guess. */
export function widthFor(value: number | null, max: number, width: number, hairline = 0.6): number {
  if (value === null || !Number.isFinite(value) || value <= 0 || max <= 0) return hairline;
  return Math.max(hairline, width * Math.sqrt(Math.min(1, value / max)));
}
