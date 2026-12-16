// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { distanceAt, poseAt } from '../src/motion.js';

const LEG = 1111.9508;
const L: [number, number][] = [[0, 0], [0.01, 0], [0.01, 0.01]];

describe('distanceAt', () => {
  it('a steady pace, held at the end, or looped', () => {
    expect(distanceAt(1000, 10, { speed: 20 })).toBe(200);
    expect(distanceAt(1000, 100, { speed: 20 })).toBe(1000);
    expect(distanceAt(1000, 60, { speed: 20, loop: true })).toBe(200);
    expect(distanceAt(1000, 5, { speed: 20, delay: 10 })).toBe(0);
  });
  it('a duration, linear or eased (gentle at both ends, half way at half time)', () => {
    expect(distanceAt(1000, 2.5, { duration: 10, ease: 'linear' })).toBe(250);
    expect(distanceAt(1000, 5, { duration: 10 })).toBeCloseTo(500, 9);
    expect(distanceAt(1000, 0.5, { duration: 10 })).toBeLessThan(50 * 0.5);
    expect(distanceAt(1000, 20, { duration: 10 })).toBe(1000);
  });
  it('a pace that would run past the end brakes evenly and stops on the end exactly at the duration', () => {
    const m = { speed: 20, duration: 60 };
    expect(distanceAt(1000, 60, m)).toBeCloseTo(1000, 9);
    expect(distanceAt(1000, 10, m)).toBeCloseTo(200, 9);
    // The pace never jumps: no step bigger than 20 m/s x 1/60 s (a hair over for rounding).
    let prev = 0;
    for (let t = 0; t <= 61; t += 1 / 60) { const s = distanceAt(1000, t, m); expect(s - prev).toBeLessThanOrEqual(20 / 60 + 1e-9); expect(s).toBeGreaterThanOrEqual(prev); prev = s; }
  });
  it('a pace that does not reach the end in time just stops where it is', () => {
    expect(distanceAt(1000, 30, { speed: 10, duration: 20 })).toBe(200);
  });
  it('keyframes: a recorded track, with a stop', () => {
    const m = { keyframes: [[0, 0], [10, 100], [20, 100], [30, 400]] as [number, number][] };
    expect(distanceAt(1000, 5, m)).toBe(50);
    expect(distanceAt(1000, 15, m)).toBe(100);
    expect(distanceAt(1000, 25, m)).toBe(250);
    expect(() => distanceAt(1000, 0, { keyframes: [[5, 0], [1, 10]] })).toThrow(/order/);
  });
  it('refuses a motion without speed, duration or keyframes', () => {
    expect(() => distanceAt(1000, 0, {})).toThrow(/needs/);
  });
});

describe('poseAt: position and orientation', () => {
  it('faces the way it goes: east on the first leg, north on the second', () => {
    const a = poseAt(L, 10, { speed: 20, heading: { window: 0 } });
    expect(a.s).toBeCloseTo(200, 9);
    expect(a.bearing).toBeCloseTo(90, 6);
    expect(a.speed).toBeCloseTo(20, 3);
    const b = poseAt(L, (LEG + 300) / 20, { speed: 20 });
    expect(b.bearing).toBeCloseTo(0, 4);
  });
  it('turns smoothly at the corner with the default smoothing', () => {
    const at = poseAt(L, LEG / 20, { speed: 20 });
    expect(at.bearing).toBeGreaterThan(30);
    expect(at.bearing).toBeLessThan(60);
  });
  it('stands at the end with speed 0', () => {
    expect(poseAt(L, 1e4, { speed: 20 }).speed).toBe(0);
  });
  it('noses up with the climb, null without altitudes', () => {
    const climb: [number, number, number][] = [[0, 0, 0], [0.01, 0, LEG / 10]];
    expect(poseAt(climb, 10, { speed: 20 }).pitch).toBeCloseTo((Math.atan(0.1) * 180) / Math.PI, 3);
    expect(poseAt(L, 10, { speed: 20 }).pitch).toBeNull();
  });
  it('is pure: the same t gives the same pose in any order', () => {
    const m = { duration: 90 };
    const fwd = [0, 13.3, 40, 77.7].map((t) => poseAt(L, t, m));
    const back = [77.7, 40, 13.3, 0].map((t) => poseAt(L, t, m)).reverse();
    expect(back).toEqual(fwd);
  });
});
