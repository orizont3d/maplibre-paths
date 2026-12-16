// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { arcHeight, greatCircleArc, headAt, headDuration, phaseOf, widthFor } from '../src/arcs.js';
import { distance } from '../src/geo.js';

const LONDON: [number, number] = [-0.1278, 51.5074], NEW_YORK: [number, number] = [-74.006, 40.7128];

describe('great-circle arcs', () => {
  it('London to New York: the ends on the ground, the middle at the known midpoint and 12 % of the length up', () => {
    const a = greatCircleArc(LONDON, NEW_YORK, { segments: 64, height: 0.12 });
    expect(a.length).toBe(65);
    expect(a[0]).toEqual([LONDON[0], LONDON[1], 0]);
    expect(a[64][0]).toBeCloseTo(NEW_YORK[0], 9);
    expect(a[64][2]).toBeCloseTo(0, 6);
    const mid = a[32];
    expect(mid[0]).toBeCloseTo(-41.2903, 3);
    expect(mid[1]).toBeCloseTo(52.3684, 3);
    expect(mid[2]).toBeCloseTo(0.12 * distance(LONDON, NEW_YORK), 3);
  });
  it('the bump is symmetric and 0 at the ends', () => {
    expect(arcHeight(0, 1000, 0.1)).toBe(0);
    expect(arcHeight(0.25, 1000, 0.1)).toBeCloseTo(arcHeight(0.75, 1000, 0.1), 9);
    expect(arcHeight(0.5, 1000, 0.1)).toBeCloseTo(100, 9);
  });
  it('ends with altitudes keep them under the bump', () => {
    const a = greatCircleArc([0, 0, 100], [1, 0, 300], { height: 0, segments: 4 });
    expect(a.map((p) => p[2])).toEqual([100, 150, 200, 250, 300]);
  });
  it('the head runs at period seconds per 1000 km, wraps, and keeps its phase', () => {
    expect(headDuration(2e6, 6)).toBe(12);
    expect(headAt(6, 2e6, 6)).toBeCloseTo(0.5, 9);
    expect(headAt(12, 2e6, 6)).toBeCloseTo(0, 9);
    expect(headAt(0, 2e6, 6, 0.3)).toBeCloseTo(0.3, 9);
    expect(headAt(-3, 2e6, 6)).toBeCloseTo(0.75, 9);
  });
  it('phases are stable and in 0..1', () => {
    expect(phaseOf('LHR-JFK')).toBe(phaseOf('LHR-JFK'));
    expect(phaseOf('LHR-JFK')).not.toBe(phaseOf('LHR-CDG'));
    for (const id of ['a', 'b', 'route-17']) { expect(phaseOf(id)).toBeGreaterThanOrEqual(0); expect(phaseOf(id)).toBeLessThan(1); }
  });
  it('widths by the square root of the value; a missing value gets the hairline, not a guess', () => {
    expect(widthFor(100, 100, 4)).toBe(4);
    expect(widthFor(25, 100, 4)).toBe(2);
    expect(widthFor(null, 100, 4)).toBe(0.6);
  });
});
