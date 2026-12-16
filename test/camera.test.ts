// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { followCamera, MAPLIBRE_FOV, zoomForEyeHeight, type FollowCameraOptions } from '../src/camera.js';
import { destination, distance } from '../src/geo.js';
import { poseAt } from '../src/motion.js';

// A synthetic drive near Cluj: three legs with two bends.
const ROUTE: [number, number][] = [[23.58, 46.76], [23.59, 46.762], [23.595, 46.77], [23.605, 46.771]];

const angle = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180);

describe('followCamera: follow', () => {
  const opts: FollowCameraOptions = { speed: 15, zoom: 17, pitch: 55 };
  it('gives exactly what map.jumpTo takes (and maplibre-story applies)', () => {
    const c = followCamera(ROUTE, 10, opts);
    expect(Object.keys(c).sort()).toEqual(['bearing', 'center', 'pitch', 'zoom']);
    expect(c.center).toHaveLength(2);
    expect(c.zoom).toBe(17);
    expect(c.pitch).toBe(55);
  });
  it('is centered on the object, or `ahead` meters in front of it', () => {
    const p = poseAt(ROUTE, 10, { speed: 15 });
    const c = followCamera(ROUTE, 10, opts);
    expect(distance(c.center, [p.lng, p.lat])).toBeLessThan(1e-6);
    const a = followCamera(ROUTE, 10, { ...opts, ahead: 40 });
    expect(distance(a.center, [p.lng, p.lat])).toBeCloseTo(40, 6);
  });
  it('is deterministic: the same t gives the same camera, in any order', () => {
    const ts = [0, 3.3, 17, 41.25, 80];
    const a = ts.map((t) => followCamera(ROUTE, t, opts));
    const b = [...ts].reverse().map((t) => followCamera(ROUTE, t, opts)).reverse();
    expect(b).toEqual(a);
  });
  it('is continuous at 60 fps through the bends: no turn over 1 degree and no jump of the center per frame', () => {
    let prev = followCamera(ROUTE, 0, opts), turnMax = 0, moveMax = 0;
    for (let t = 1 / 60; t < 160; t += 1 / 60) {
      const c = followCamera(ROUTE, t, opts);
      turnMax = Math.max(turnMax, angle(prev.bearing, c.bearing));
      moveMax = Math.max(moveMax, distance(prev.center, c.center));
      prev = c;
    }
    expect(turnMax).toBeLessThan(1);
    expect(moveMax).toBeLessThanOrEqual(15 / 60 + 1e-6);
  });
  it('north up keeps the bearing; orbit turns it at its rate', () => {
    expect(followCamera(ROUTE, 30, { ...opts, north: true }).bearing).toBe(0);
    const a = followCamera(ROUTE, 30, { ...opts, north: true, orbit: 2 });
    expect(a.bearing).toBeCloseTo(60, 9);
  });
});

describe('followCamera: chase', () => {
  const opts: FollowCameraOptions = { speed: 15, mode: 'chase', back: 60, height: 30, lookAhead: 20, viewHeight: 1080 };
  it('looks down at the angle of the eye behind and above, centered where the gaze meets the ground', () => {
    const p = poseAt(ROUTE, 5, { speed: 15, heading: { window: 0 } });
    const c = followCamera(ROUTE, 5, { ...opts, heading: { window: 0 } });
    expect(c.pitch).toBeCloseTo((Math.atan2(80, 30) * 180) / Math.PI, 9);
    // The gaze meets the ground at the look point, 20 m in front of the object.
    expect(distance(c.center, destination([p.lng, p.lat], p.bearing, 20))).toBeLessThan(1e-3);
    expect(c.bearing).toBeCloseTo(((p.bearing + 180) % 360) - 180, 6);
  });
  it('the zoom puts the eye at its height: 1000 m straight down at the equator in a 1080 px map is zoom 16.95', () => {
    expect(zoomForEyeHeight(1000, 0, 0, 1080)).toBeCloseTo(Math.log2(78271.51696402048 / (1000 / (540 / Math.tan((MAPLIBRE_FOV * Math.PI) / 360)))), 9);
    expect(zoomForEyeHeight(1000, 0, 0, 1080)).toBeCloseTo(16.95, 2);
    // Twice as high is one zoom level out.
    expect(zoomForEyeHeight(2000, 40, 46, 900) - zoomForEyeHeight(1000, 40, 46, 900)).toBeCloseTo(-1, 9);
  });
  it('rises with an object in the air (altitudes above sea, over the ground given)', () => {
    const air: [number, number, number][] = ROUTE.map(([x, y]) => [x, y, 900]);
    const low = followCamera(ROUTE, 5, opts), high = followCamera(air, 5, { ...opts, ground: 400 });
    expect(high.zoom).toBeLessThan(low.zoom);
    // The same framing angle, from further away: the eye is 500 m higher.
    expect(high.pitch).toBeCloseTo(low.pitch, 9);
    expect(high.zoom - low.zoom).toBeCloseTo(Math.log2(30 / 530), 1);
  });
  it('holds the pitch under maxPitch', () => {
    expect(followCamera(ROUTE, 5, { ...opts, height: 2, maxPitch: 75 }).pitch).toBe(75);
  });
  it('is continuous at 60 fps', () => {
    let prev = followCamera(ROUTE, 0, opts), turnMax = 0, zoomMax = 0;
    for (let t = 1 / 60; t < 160; t += 1 / 60) {
      const c = followCamera(ROUTE, t, opts);
      turnMax = Math.max(turnMax, angle(prev.bearing, c.bearing));
      zoomMax = Math.max(zoomMax, Math.abs(c.zoom - prev.zoom));
      prev = c;
    }
    expect(turnMax).toBeLessThan(1);
    expect(zoomMax).toBeLessThan(1e-3);
  });
});
