// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { bearing, destination, distance, interpolate, turn } from '../src/geo.js';

const LONDON = [-0.1278, 51.5074], NEW_YORK = [-74.006, 40.7128];

describe('great circles', () => {
  it('measures London to New York at about 5,570 km', () => {
    expect(distance(LONDON, NEW_YORK) / 1000).toBeCloseTo(5570, -1);
  });
  it('a degree of longitude on the equator is 111.195 km', () => {
    expect(distance([0, 0], [1, 0])).toBeCloseTo(111195.08, 1);
  });
  it('the midpoint of London and New York is the known one (52.37 N, 41.29 W), equally far from both', () => {
    const m = interpolate(LONDON, NEW_YORK, 0.5);
    expect(m[0]).toBeCloseTo(-41.2903, 3);
    expect(m[1]).toBeCloseTo(52.3684, 3);
    expect(distance(LONDON, m)).toBeCloseTo(distance(m, NEW_YORK), 3);
  });
  it('interpolates altitude in a straight line and keeps the ends exact', () => {
    expect(interpolate([10, 20, 100], [11, 21, 300], 0.25)[2]).toBeCloseTo(150, 9);
    const e = interpolate(LONDON, NEW_YORK, 1);
    expect(e[0]).toBeCloseTo(NEW_YORK[0], 9);
    expect(e[1]).toBeCloseTo(NEW_YORK[1], 9);
  });
  it('crosses 180 without jumping to the other side', () => {
    const m = interpolate([179, 0], [-179, 0], 0.5);
    expect(Math.abs(m[0])).toBeCloseTo(180, 6);
    const q = interpolate([179, 0], [-179, 0], 0.75);
    expect(q[0]).toBeCloseTo(180.5, 6);
  });
  it('bearings, destinations and turns', () => {
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90, 9);
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0, 9);
    expect(bearing([0, 0], [0, -1])).toBeCloseTo(180, 9);
    const d = destination([23.6, 46.77], 45, 1000);
    expect(distance([23.6, 46.77], d)).toBeCloseTo(1000, 6);
    expect(bearing([23.6, 46.77], d)).toBeCloseTo(45, 6);
    expect(turn(350, 10)).toBe(20);
    expect(turn(10, 350)).toBe(-20);
  });
});
