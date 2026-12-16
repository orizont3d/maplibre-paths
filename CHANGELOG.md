# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-25

First public release.

### Added

- Routes measured in real meters on great circles: `createRoute`, `pointAt`, `sliceTo`, `densify`, `locate`, and `smoothRoute` (Douglas-Peucker, then corner cutting on the sphere).
- `smoothBearing`: the heading averaged over a window of route with a Hann weight, integrated exactly, so it is continuous through bends.
- Motion as a pure function of time: `distanceAt` and `poseAt` with a speed, a duration (eased), both (an even brake onto the end), or keyframes.
- `followCamera(route, t, options)`: a follow or chase camera as `{ center, zoom, bearing, pitch }` for `map.jumpTo`, deterministic and continuous.
- Great-circle arcs: `greatCircleArc`, `arcHeight`, `headAt`, `phaseOf`, `widthFor`.
- `TrailLayer`: a ribbon in meters on the terrain or at altitude that draws itself with a progress 0..1.
- `ArcLayer`: arcs in screen pixels, drawn on per arc, with traveling heads on an injectable clock.
- `RouteMover`: moves a model of a `ModelLayer` from `@orizont3d/maplibre-three-models` along a route, facing the way it goes.
- Mercator and globe projections.

[0.1.0]: https://github.com/orizont3d/maplibre-paths/releases/tag/v0.1.0
