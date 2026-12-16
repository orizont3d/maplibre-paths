// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { distance } from '../src/geo.js';
import { createRoute, densify, locate, pointAt, pointAtProgress, sliceTo, smoothBearing, smoothRoute } from '../src/route.js';

// A synthetic L: 0.01 degrees east along the equator, then 0.01 degrees north.
const LEG = 1111.9508;
const L: [number, number][] = [[0, 0], [0.01, 0], [0.01, 0.01]];

describe('createRoute', () => {
  it('measures in real meters (great circles)', () => {
    const r = createRoute(L);
    expect(r.length).toBeCloseTo(2 * LEG, 2);
    expect(r.cum[1]).toBeCloseTo(LEG, 3);
    expect(r.hasAltitude).toBe(false);
  });
  it('takes a GeoJSON LineString and a Feature', () => {
    expect(createRoute({ type: 'LineString', coordinates: L }).length).toBeCloseTo(2 * LEG, 2);
    expect(createRoute({ type: 'Feature', geometry: { type: 'LineString', coordinates: L }, properties: {} }).length).toBeCloseTo(2 * LEG, 2);
  });
  it('drops repeated points, refuses fewer than two distinct ones and bad numbers', () => {
    expect(createRoute([[0, 0], [0, 0], [0.01, 0]]).coords.length).toBe(2);
    expect(() => createRoute([[0, 0], [0, 0]])).toThrow(/two distinct/);
    expect(() => createRoute([[0, 0], [NaN, 1]])).toThrow(/numbers/);
    expect(() => createRoute([[0, 0], [0, 95]])).toThrow(/latitude/);
  });
  it('keeps altitudes only when every point has one (a missing one is not made 0)', () => {
    expect(createRoute([[0, 0, 10], [0.01, 0, 20]]).hasAltitude).toBe(true);
    const mixed = createRoute([[0, 0, 10], [0.01, 0]]);
    expect(mixed.hasAltitude).toBe(false);
    expect(pointAt(mixed, 10).alt).toBeNull();
  });
});

describe('pointAt', () => {
  it('is on the route at a distance, with the heading of the leg', () => {
    const a = pointAt(L, LEG / 2);
    expect(a.lng).toBeCloseTo(0.005, 7);
    expect(a.lat).toBeCloseTo(0, 9);
    expect(a.bearing).toBeCloseTo(90, 6);
    const b = pointAt(L, LEG * 1.5);
    expect(b.lng).toBeCloseTo(0.01, 9);
    expect(b.lat).toBeCloseTo(0.005, 7);
    expect(b.bearing).toBeCloseTo(0, 6);
    expect(b.progress).toBeCloseTo(0.75, 6);
  });
  it('is held at the ends, with the last heading at the end', () => {
    expect(pointAt(L, -5).s).toBe(0);
    const e = pointAt(L, 1e9);
    expect([e.lng, e.lat]).toEqual([0.01, 0.01]);
    expect(e.bearing).toBeCloseTo(0, 6);
    expect(e.progress).toBe(1);
  });
  it('the distance walked between two points is the distance asked', () => {
    const r = createRoute([[23.58, 46.76], [23.6, 46.77], [23.62, 46.765]]);
    const a = pointAt(r, 300), b = pointAt(r, 700);
    expect(distance([a.lng, a.lat], [b.lng, b.lat])).toBeCloseTo(400, 1);
  });
  it('interpolates the altitude', () => {
    expect(pointAtProgress([[0, 0, 100], [0.01, 0, 300]], 0.25).alt).toBeCloseTo(150, 6);
  });
});

describe('smoothBearing', () => {
  it('equals the raw heading on a straight stretch and with no window', () => {
    expect(smoothBearing(L, LEG / 2, { window: 60 })).toBeCloseTo(90, 6);
    expect(smoothBearing(L, LEG - 1, { window: 0 })).toBeCloseTo(90, 6);
  });
  it('turns through the bend: half way at the vertex with a centered window, earlier with a lead', () => {
    expect(smoothBearing(L, LEG, { window: 60, lead: 0.5 })).toBeCloseTo(45, 3);
    expect(smoothBearing(L, LEG, { window: 60, lead: 0.65 })).toBeLessThan(45);
    expect(smoothBearing(L, LEG - 10, { window: 60, lead: 0.65 })).toBeLessThan(90);
  });
  it('is continuous: no step bigger than a degree per 10 cm through a right-angle bend', () => {
    let prev = smoothBearing(L, LEG - 60, { window: 60 }), worst = 0;
    for (let s = LEG - 60; s <= LEG + 60; s += 0.1) {
      const h = smoothBearing(L, s, { window: 60 });
      worst = Math.max(worst, Math.abs(h - prev));
      prev = h;
    }
    expect(worst).toBeLessThan(0.5);
  });
});

describe('slice, densify, locate, smoothRoute', () => {
  it('slices to a distance, the last point cut on its leg', () => {
    const s = sliceTo(L, LEG * 1.5);
    expect(s.length).toBe(3);
    expect(s[2][1]).toBeCloseTo(0.005, 7);
  });
  it('densifies so no segment is longer than asked, keeping the length', () => {
    const d = densify(L, 100);
    for (let i = 1; i < d.length; i++) expect(distance(d[i - 1], d[i])).toBeLessThanOrEqual(100.0001);
    expect(createRoute(d).length).toBeCloseTo(2 * LEG, 3);
  });
  it('locates a point near the route', () => {
    const p = locate(L, [0.005, 0.0001]);
    expect(p.s).toBeCloseTo(LEG / 2, 0);
    expect(p.offset).toBeCloseTo(11.1, 0);
  });
  it('rounds the corner, keeping the ends, a little shorter', () => {
    const r = smoothRoute(L, { iterations: 3 });
    expect(r.coords[0]).toEqual([0, 0]);
    expect(r.coords[r.coords.length - 1][0]).toBeCloseTo(0.01, 9);
    expect(r.coords[r.coords.length - 1][1]).toBeCloseTo(0.01, 9);
    expect(r.length).toBeLessThan(2 * LEG);
    expect(r.length).toBeGreaterThan(2 * LEG * 0.85);
    // The sharpest turn between two segments is now well under the original 90 degrees.
    let worst = 0;
    for (let i = 1; i < r.coords.length - 1; i++) {
      const a = pointAt(r, r.cum[i] - 0.01).bearing, b = pointAt(r, r.cum[i] + 0.01).bearing;
      worst = Math.max(worst, Math.abs(((b - a + 540) % 360) - 180));
    }
    expect(worst).toBeLessThan(25);
  });
  it('simplifies with Douglas-Peucker before rounding', () => {
    const zig: [number, number][] = [[0, 0], [0.005, 0.00001], [0.01, 0]];
    expect(smoothRoute(zig, { simplify: 5, iterations: 0 }).coords.length).toBe(2);
  });
});
