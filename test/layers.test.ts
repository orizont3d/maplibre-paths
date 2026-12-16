// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The layers without WebGL: their numbers (progress, heights, frames), with a fake map.
import { describe, expect, it } from 'vitest';
import { ArcLayer } from '../src/arc-layer.js';
import { PathFrame } from '../src/frames.js';
import { distance } from '../src/geo.js';
import { ribbonOf } from '../src/ribbon.js';
import { RouteMover } from '../src/route-mover.js';
import { TrailLayer } from '../src/trail-layer.js';
import { ManualClock } from '@orizont3d/maplibre-three-models';

const ROUTE: [number, number][] = [[11.39, 47.27], [11.40, 47.272], [11.405, 47.28]];

/** A map with terrain at `h` meters everywhere, or with its DEM not loaded yet. */
function fakeMap(h: number, loaded = true) {
  return {
    queryTerrainElevation: () => h,
    terrain: { getElevationAndDEMStateForLngLat: () => ({ elevation: h, demState: loaded ? 'loaded' : 'loading' }) },
    getZoom: () => 14,
    triggerRepaint: () => {},
    on: () => {}, off: () => {},
  };
}
type Inner = { map: unknown; uniforms: { uProgress: { value: number } }; readHeights(): void; known: { array: Float32Array }; mercPos: { array: Float32Array }; frame: PathFrame; readRevision: number };

describe('ribbon', () => {
  it('is as wide as asked, square to the way', () => {
    const r = ribbonOf(ROUTE, 10);
    for (let i = 0; i < 3; i++) expect(distance(r.left[i], r.right[i])).toBeCloseTo(10, 3);
    expect(r.s[2]).toBeCloseTo(distance(ROUTE[0], ROUTE[1]) + distance(ROUTE[1], ROUTE[2]), 6);
  });
});

describe('TrailLayer', () => {
  it('draws up to the progress, in meters along the route', () => {
    const t = new TrailLayer({ id: 'trail', route: ROUTE, progress: 0.25 });
    const inner = t as unknown as Inner;
    expect(inner.uniforms.uProgress.value).toBeCloseTo(0.25 * t.length, 6);
    t.setProgress(0.5);
    expect(t.getProgress()).toBe(0.5);
    expect(inner.uniforms.uProgress.value).toBeCloseTo(0.5 * t.length, 6);
    t.setProgress(7);
    expect(t.getProgress()).toBe(1);
    expect(inner.uniforms.uProgress.value).toBeGreaterThan(t.length);
    t.setProgress(-1);
    expect(inner.uniforms.uProgress.value).toBe(0);
  });
  it('sits on the terrain plus its lift once the DEM is in, and is not drawn before (no height made up)', () => {
    const t = new TrailLayer({ id: 'trail', route: ROUTE, lift: 2 });
    const inner = t as unknown as Inner;
    inner.map = fakeMap(600, false);
    inner.readHeights();
    expect([...inner.known.array].every((k) => k === 0)).toBe(true);
    inner.map = fakeMap(600);
    inner.readHeights();
    expect([...inner.known.array].every((k) => k === 1)).toBe(true);
    // Mercator z is in meters at the frame center's latitude: 602 m scaled by cos(center) / cos(lat), close to 602 here.
    const z = inner.mercPos.array[2];
    expect(z).toBeGreaterThan(601);
    expect(z).toBeLessThan(603);
  });
  it("'sea' heights need altitudes on the route", () => {
    expect(() => new TrailLayer({ id: 't', route: ROUTE, altitude: 'sea' })).toThrow(/altitudes/);
    expect(() => new TrailLayer({ id: 't', route: ROUTE.map(([x, y]) => [x, y, 1000]) as [number, number, number][], altitude: 'sea' })).not.toThrow();
  });
});

describe('ArcLayer', () => {
  const arcs = [
    { id: 'a', from: [-0.1278, 51.5074] as [number, number], to: [-74.006, 40.7128] as [number, number], value: 400 },
    { id: 'b', from: [-0.1278, 51.5074] as [number, number], to: [2.35, 48.85] as [number, number], value: 100 },
  ];
  it('builds every arc and draws each up to its own progress', () => {
    const l = new ArcLayer({ id: 'arcs', arcs, clock: new ManualClock(0), reducedMotion: false });
    expect(l.setProgress('a', 0.5)).toBe(true);
    expect(l.setProgress('nope', 0.5)).toBe(false);
    const inner = l as unknown as { reveal: { array: Float32Array }; built: { id: string; start: number; count: number }[] };
    const a = inner.built.find((b) => b.id === 'a')!, b = inner.built.find((x) => x.id === 'b')!;
    expect(inner.reveal.array[a.start]).toBe(0.5);
    expect(inner.reveal.array[b.start]).toBe(2);
  });
  it('a progress that is not a number draws nothing of the arc, as on the trail', () => {
    const l = new ArcLayer({ id: 'arcs', arcs, clock: new ManualClock(0), reducedMotion: false });
    const inner = l as unknown as { reveal: { array: Float32Array }; built: { id: string; start: number; count: number }[] };
    const a = inner.built.find((b) => b.id === 'a')!;
    expect(l.setProgress('a', NaN)).toBe(true);
    expect(inner.reveal.array[a.start]).toBe(0);
    l.setProgressAll(Number.POSITIVE_INFINITY);
    expect(inner.reveal.array[a.start]).toBe(0);
  });
  it('refuses duplicate ids and bad points', () => {
    expect(() => new ArcLayer({ id: 'x', arcs: [arcs[0], arcs[0]] })).toThrow(/twice/);
    expect(() => new ArcLayer({ id: 'x', arcs: [{ id: 'z', from: [0, NaN], to: [1, 1] }] })).toThrow(/numbers/);
  });
  it('with reduced motion the heads are off', () => {
    const l = new ArcLayer({ id: 'arcs', arcs, reducedMotion: true });
    expect((l as unknown as { uniforms: { uHeads: { value: number } } }).uniforms.uHeads.value).toBe(0);
  });
});

describe('PathFrame', () => {
  it('puts the center at 0, 0 and its height at its meters, in both frames', () => {
    const f = new PathFrame([23.6, 46.77]);
    const m = [0, 0, 0], g = [0, 0, 0];
    f.mercator(23.6, 46.77, 500, m, 0);
    f.globe(23.6, 46.77, 500, g, 0);
    expect(m[0]).toBeCloseTo(0, 6); expect(m[1]).toBeCloseTo(0, 6); expect(m[2]).toBeCloseTo(500, 6);
    expect(g[0]).toBeCloseTo(0, 3); expect(g[1]).toBeCloseTo(0, 3); expect(g[2]).toBeCloseTo(500, 3);
  });
  it('east is +x and north is +y, about a meter a meter near the center', () => {
    const f = new PathFrame([23.6, 46.77]);
    const m = [0, 0, 0], g = [0, 0, 0];
    const east = 100 / (111319.49 * Math.cos((46.77 * Math.PI) / 180));
    f.mercator(23.6 + east, 46.77, 0, m, 0);
    f.globe(23.6 + east, 46.77, 0, g, 0);
    expect(m[0]).toBeCloseTo(100, 0); expect(m[1]).toBeCloseTo(0, 3);
    expect(g[0]).toBeCloseTo(100, 0); expect(Math.abs(g[1])).toBeLessThan(0.01);
  });
});

describe('RouteMover', () => {
  function fakeLayer(ground: number | null) {
    const calls: Record<string, unknown>[] = [];
    const object = { rotation: { x: 0 } };
    return {
      calls, object,
      get: () => null,
      update: (_id: string, c: Record<string, unknown>) => { calls.push(c); return { object, ground } as never; },
    };
  }
  it('moves the model to its pose, facing the way it goes', () => {
    const layer = fakeLayer(0);
    const m = new RouteMover({ layer, id: 'car', route: [[0, 0], [0.01, 0]], speed: 10, heading: { window: 0 } });
    const p = m.update(10)!;
    expect(p.s).toBeCloseTo(100, 9);
    expect(layer.calls[0].lngLat).toEqual([p.lng, p.lat]);
    expect(layer.calls[0].heading).toBeCloseTo(90, 6);
    expect(layer.calls[0].altitude).toBe(0);
  });
  it("'sea' altitudes have the ground taken off; an unknown ground sets no altitude", () => {
    const route: [number, number, number][] = [[0, 0, 1000], [0.01, 0, 1000]];
    const known = fakeLayer(300);
    new RouteMover({ layer: known, id: 'plane', route, speed: 50, altitude: 'sea' }).update(1);
    expect(known.calls[1].altitude).toBeCloseTo(700, 9);
    const unknown = fakeLayer(null);
    new RouteMover({ layer: unknown, id: 'plane', route, speed: 50, altitude: 'sea' }).update(1);
    expect(unknown.calls).toHaveLength(1);
    expect(unknown.calls[0].altitude).toBeUndefined();
  });
  it('a refused setRoute changes nothing: the old route and the old motion stay', () => {
    const layer = fakeLayer(0);
    const route: [number, number, number][] = [[0, 0, 1000], [0.01, 0, 1000]];
    const m = new RouteMover({ layer, id: 'plane', route, speed: 10, altitude: 'sea', heading: { window: 0 } });
    expect(() => m.setRoute([[0, 0], [0.02, 0]], { speed: 99 })).toThrow(/altitudes/);
    expect(() => m.setRoute([[0, 0, 5], [0.02, 0, 5]], { speed: -1 })).toThrow();
    expect(m.length).toBeCloseTo(1111.95, 1);
    expect(m.update(10)!.s).toBeCloseTo(100, 9);
  });
  it('tilts with the climb when asked', () => {
    const layer = fakeLayer(0);
    new RouteMover({ layer, id: 'p', route: [[0, 0, 0], [0.01, 0, 111.19508]], speed: 10, tilt: true }).update(5);
    expect(layer.object.rotation.x).toBeCloseTo(-Math.atan(0.1), 4);
  });
});
