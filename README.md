# @orizont3d/maplibre-paths

Trails that draw themselves, great-circle arcs, objects moving along routes and a camera that follows them on a MapLibre map, all as pure functions of one time value.

**Live demo:** https://orizont3d.github.io/maplibre-paths/

Works with MapLibre GL JS. Not affiliated with or endorsed by the MapLibre project.
Part of the Orizont family, the open engine behind MapTheClouds Map Stories, by MapTheClouds.
Extracted from the Orizont engine (https://github.com/orizont3d/orizont).

## Install

```sh
npm install @orizont3d/maplibre-paths @orizont3d/maplibre-three-models maplibre-gl three
```

`maplibre-gl` (5 or 6) and `three` (0.170 or later) are peer dependencies. The 3D layers draw with `@orizont3d/maplibre-three-models` (its layer camera, shared renderer, terrain and globe).

## Example

```js
import { ModelLayer } from '@orizont3d/maplibre-three-models';
import { TrailLayer, RouteMover, followCamera } from '@orizont3d/maplibre-paths';
const route = { type: 'LineString', coordinates: [[11.39, 47.27], [11.40, 47.275], [11.41, 47.284]] };
const motion = { duration: 60 };
const trail = new TrailLayer({ id: 'trail', route, width: 6, progress: 0 });
const models = new ModelLayer({ id: 'models' });
const mover = new RouteMover({ layer: models, id: 'car', route, ...motion });
map.on('load', async () => {
  map.addLayer(trail); map.addLayer(models);
  await models.add({ id: 'car', object: myObject3D, lngLat: [11.39, 47.27] });
});
function frame(t) { // t in seconds, from your player or a video exporter
  const pose = mover.update(t); if (pose) trail.setProgress(pose.progress);
  map.jumpTo(followCamera(route, t, { ...motion, mode: 'chase', viewHeight: map.getContainer().clientHeight }));
}
```

## API

Positions are `[lng, lat]` or `[lng, lat, altitude in meters]`, distances are meters on a sphere of 6,371,008.8 m (MapLibre's), bearings are degrees clockwise from north.

### Routes

- `createRoute(input)`: a measured route from positions, a GeoJSON `LineString` or a `Feature` with one. Repeated points are dropped; fewer than two distinct points, a non-finite value or a latitude outside -90..90 throws. An altitude is kept only when every point has one. Every function below takes a route or anything `createRoute` takes; measure once with `createRoute` when you call them every frame.
- `pointAt(route, meters)`, `pointAtProgress(route, share)`: `{ lng, lat, alt, bearing, s, progress, index }`, on the great circle between the points, the heading the great circle's own there; held at the ends. `alt` is null without altitudes.
- `smoothBearing(route, meters, { window = 60, lead = 0.65 })`: the heading averaged over `window` meters of route (a Hann weight, `lead` of it ahead), continuous through bends.
- `smoothRoute(route, { simplify = 0, iterations = 2 })`: corners rounded (Douglas-Peucker in meters, then Chaikin corner cutting on the sphere); the ends stay.
- `sliceTo(route, meters)`, `densify(route, maxSegment)`, `locate(route, point)`: the part traveled, extra great-circle points, and the nearest place along the route.
- `distance`, `bearing`, `destination`, `interpolate`, `turn`: the great-circle basics.

### Motion

`poseAt(route, t, motion)` gives `{ ...pointAt, speed, pitch }` at `t` seconds: `pitch` is the climb angle (null without altitudes). `distanceAt(length, t, motion)` gives only the meters. The motion is one of:

| Motion | |
| --- | --- |
| `{ speed }` | Meters per second from the start, held at the end (`loop: true` starts again). |
| `{ duration }` | The whole route in that time, eased with `ease` (`'inOut'` default, `'linear'` or a function). |
| `{ speed, duration }` | A steady pace; if it would run past the end, an even brake that stops on the last point exactly at `duration`. |
| `{ keyframes: [[t, meters], ...] }` | A recorded track, straight between the pairs (stops included). |

Plus `delay` (seconds before it starts) and `heading` (the smoothing of `smoothBearing`, default `{ window: 20, lead: 0.5 }`; `{ window: 0 }` for the raw heading).

### `followCamera(route, t, options)`

A camera as `map.jumpTo` takes it, `{ center, zoom, bearing, pitch }` (the shape `@orizont3d/maplibre-story` applies). Pure: the same t gives the same camera, in any order, so a timeline can be scrubbed and a video exported frame by frame. The options are the motion's, plus:

| Option | Default | |
| --- | --- | --- |
| `mode` | `'follow'` | `'follow'`: centered on the object. `'chase'`: an eye behind and above it. |
| `heading` | `{ window: 60, lead: 0.65 }` | The camera turns into a bend before the object does, never at a vertex. |
| `bearingOffset`, `orbit`, `north` | 0, 0, false | Degrees added; degrees per second turned about the object; north up. |
| `zoom`, `pitch`, `ahead` | 16, 60, 0 | follow: the zoom, the pitch and the meters the center sits ahead. |
| `back`, `height`, `lookAhead`, `lookHeight` | 60, 30, 20, 0 | chase: the eye `back` meters behind and `height` above the object, looking at a point `lookAhead` in front and `lookHeight` above it. |
| `maxPitch` | 80 | chase: the largest pitch; set the map's `maxPitch` at least this high. |
| `viewHeight`, `fov` | 1080, 36.87 | chase: the map's height in CSS pixels and field of view (the zoom depends on them). |
| `ground` | 0 | chase: the ground under the object, meters above sea level, for routes with altitudes above sea level. |

`zoomForEyeHeight(eyeHeight, pitch, lat, viewHeight, fov?)` is the zoom that puts MapLibre's eye that high.

### `new TrailLayer(options)`

A `CustomLayerInterface` drawing the route as a flat ribbon `width` meters wide, cut at `progress` in the shader.

| Option | Default | |
| --- | --- | --- |
| `id`, `route` | required | |
| `progress` | 1 | The share drawn, 0..1. `setProgress(p)`, `getProgress()`. |
| `width` | 8 | Meters. |
| `color`, `opacity` | `'#2f6fdf'`, 1 | The part traveled. |
| `remainingColor`, `remainingOpacity` | `'#ffffff'`, 0 | The part ahead (0: not drawn, the trail draws itself). |
| `altitude` | `'terrain'` | The route's third values are meters above the terrain (none: on it), or with `'sea'` above sea level. |
| `lift` | 1.5 | Meters above that, so it does not sink into the ground. |
| `spacing` | length / 2000, at least 2 | The longest stretch between drawn points: the trail follows the terrain at this spacing. |
| `occlude` | true | Hidden by terrain and buildings in front; false draws it over everything. |
| `globe`, `minZoom`, `maxZoom` | true, none, none | |

`setRoute(route)`, `setStyle(style)`, `heightsReady()` (true once every point has its ground), `length`. A stretch whose terrain has not loaded is not drawn until it has (it would sit at sea level under the relief).

### `new ArcLayer(options)`

Great-circle arcs from `arcs: [{ id, from, to, value?, color?, progress? }]`, raised into a bump (`height`, default 0.12 of the length), `width` CSS pixels wide (default 3; with values, the largest value gets `width` and the others the square root of their share, a missing value the hairline). A head with a tail (`heads`, `headColor`, `tail`) crosses each arc every `period` seconds per 1000 km (default 6) on `clock` (default the browser's; give a `ManualClock` and call `map.triggerRepaint()` after setting it for a video export). `setArcs`, `setProgress(id, p)`, `setProgressAll(p)`, `setClock`, `setStyle`. The pure parts: `greatCircleArc`, `arcHeight`, `headAt`, `headDuration`, `phaseOf`, `widthFor`.

### `new RouteMover(options)`

Moves a model of a `ModelLayer` (a glTF file or any `THREE.Object3D`, added first) along a route: `update(t)` places it and returns the pose (null while the model is not on the layer); `pose(t)` only computes it. Options: the motion, `layer`, `id`, `route`, `altitude` (`'terrain'` or `'sea'`, as for the trail), `offset` (meters), `headingOffset` (for a model whose front is not +Z) and `tilt` (noses the model content up and down with the climb, through its `rotation.x`).

## Accessibility

- Every frame is a function of t: honor `prefers-reduced-motion` by showing a single moment (the demo shows the end: the trail complete, the object at the finish, the camera still).
- `ArcLayer` follows `prefers-reduced-motion` by itself (`reducedMotion: 'auto'`): the heads are not drawn and nothing repaints continuously. `true` or `false`, in the options or in `setStyle`, wins over the system setting until `setStyle({ reducedMotion: 'auto' })`.
- A map is not a text alternative: list what the paths show (lengths, places, values) next to it, as the demo does.
- A camera that moves on its own should be paused by the user (WCAG 2.2.2): give a pause button, as the demo does.

Errors: a wrong argument throws at once, a `TypeError` for the wrong kind (a missing id, not a number, not a place) and a `RangeError` for a value not allowed (out of range, an unknown name). Every message starts with `maplibre-paths:`.

## Limits

- The trail is a flat ribbon: seen edge-on (a trail in the air from its side) it thins out. Corners narrow slightly; round them with `smoothRoute`.
- The arcs' height grows with their length: very long arcs (across an ocean) rise thousands of kilometers, which reads well on the globe and from far out.
- On the globe the layers draw in the globe frame as soon as the globe shows; during MapLibre's blend from globe to Mercator (around zoom 12) a path may slide slightly.
- The chase camera assumes the ground under the object is flat at the object's height; on steep terrain set `height` well above the relief.
- No routing: a route comes in as a line. Turning streets or airways into a route is up to you.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks a change must pass and the sign-off. Please follow the [code of conduct](CODE_OF_CONDUCT.md), and report security issues privately as in [SECURITY.md](SECURITY.md).

## License

MIT, Copyright (c) 2026 Alexa Cristina (MapTheClouds). See LICENSE and THIRD_PARTY.md.
