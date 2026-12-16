// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// ArcLayer and prefers-reduced-motion, with a renderer that draws nothing: an explicit setting wins and stays, 'auto'
// follows the system, with one listener at most, and none once the layer is removed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Map as MLMap } from 'maplibre-gl';

vi.mock('@orizont3d/maplibre-three-models', async (orig) => ({
  ...(await orig<typeof import('@orizont3d/maplibre-three-models')>()),
  mapRenderer: () => ({ dispose: () => {} }),
}));
const { ArcLayer } = await import('../src/arc-layer.js');

const gl = {} as WebGL2RenderingContext;
const map = { triggerRepaint: () => {} } as unknown as MLMap;
const arcs = [{ id: 'a', from: [-0.1278, 51.5074] as [number, number], to: [2.35, 48.85] as [number, number] }];
const heads = (l: InstanceType<typeof ArcLayer>) => (l as unknown as { uniforms: { uHeads: { value: number } } }).uniforms.uHeads.value;

/** A stand in for the browser's `prefers-reduced-motion: reduce`; `set` changes it and tells the listeners. */
function systemMotion(reduce: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    matches: reduce,
    addEventListener: (_: string, l: () => void) => { listeners.add(l); },
    removeEventListener: (_: string, l: () => void) => { listeners.delete(l); },
  };
  vi.stubGlobal('window', { matchMedia: () => mq });
  return { listeners, set(on: boolean) { mq.matches = on; for (const l of [...listeners]) l(); } };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('ArcLayer reduced motion', () => {
  it("an explicit value given to setStyle wins over 'auto' and stays when the system setting changes", () => {
    const system = systemMotion(false);
    const l = new ArcLayer({ id: 'arcs', arcs });
    l.onAdd(map, gl);
    expect(heads(l)).toBe(1);
    l.setStyle({ reducedMotion: true });
    expect(heads(l)).toBe(0);
    system.set(true);
    system.set(false);
    expect(heads(l)).toBe(0);
    l.setStyle({ reducedMotion: false });
    system.set(true);
    expect(heads(l)).toBe(1);
    expect(system.listeners.size).toBe(0);
    l.onRemove();
  });

  it("setStyle 'auto' after an explicit value follows the system again, with one listener", () => {
    const system = systemMotion(true);
    const l = new ArcLayer({ id: 'arcs', arcs, reducedMotion: false });
    l.onAdd(map, gl);
    expect(heads(l)).toBe(1);
    expect(system.listeners.size).toBe(0);
    l.setStyle({ reducedMotion: 'auto' });
    expect(heads(l)).toBe(0);
    l.setStyle({ reducedMotion: 'auto' });
    expect(system.listeners.size).toBe(1);
    system.set(false);
    expect(heads(l)).toBe(1);
    system.set(true);
    expect(heads(l)).toBe(0);
    l.onRemove();
    expect(system.listeners.size).toBe(0);
  });

  it("'auto' set before the layer is on a map is followed once it is added, and again after a remove and add", () => {
    const system = systemMotion(false);
    const l = new ArcLayer({ id: 'arcs', arcs, reducedMotion: true });
    l.setStyle({ reducedMotion: 'auto' });
    expect(system.listeners.size).toBe(0);
    l.onAdd(map, gl);
    expect(system.listeners.size).toBe(1);
    system.set(true);
    expect(heads(l)).toBe(0);
    l.onRemove();
    expect(system.listeners.size).toBe(0);
    system.set(false);
    l.onAdd(map, gl);
    expect(system.listeners.size).toBe(1);
    expect(heads(l)).toBe(1);
    l.onRemove();
  });
});
