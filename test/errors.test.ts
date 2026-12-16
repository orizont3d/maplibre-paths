// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Errors look the same in every tool: a TypeError for the wrong kind, a RangeError for a value not allowed, the package first.
import { describe, expect, it } from 'vitest';
import { createRoute, densify, TrailLayer } from '../src/index.js';

describe('errors', () => {
  it('the wrong kind is a TypeError, a value not allowed a RangeError; both name the package', () => {
    expect(() => new TrailLayer({} as never)).toThrow(TypeError);
    expect(() => createRoute('x' as never)).toThrow(TypeError);
    expect(() => createRoute([[0, 95], [1, 1]])).toThrow(RangeError);
    expect(() => createRoute([[0, 0], [0, 0]])).toThrow(RangeError);
    expect(() => densify([[0, 0], [1, 1]], 0)).toThrow(RangeError);
    for (const f of [() => new TrailLayer({} as never), () => createRoute([[0, 95], [1, 1]]), () => densify([[0, 0], [1, 1]], 0)]) expect(f).toThrow(/^maplibre-paths: /);
  });
});
