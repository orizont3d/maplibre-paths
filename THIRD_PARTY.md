# Third-party notes

The code of this package is original work, MIT. No third-party source code is copied into it.

| Source | License | What is used |
| --- | --- | --- |
| @orizont3d/maplibre-three-models | MIT | A dependency: the layer camera, the shared renderer, the terrain reads, the Mercator and globe frames, the clock and the `ModelLayer` the mover drives. |
| three.js | MIT | Imported at run time from the `three` peer dependency; not copied. |
| MapLibre GL JS | BSD-3-Clause | Imported from the `maplibre-gl` peer dependency. `zoomForEyeHeight` uses its camera conventions (a 512 px world at zoom 0, the distance from the eye to the center as half the view height over the tangent of half the field of view, a default field of view of 36.87 degrees), written after reading its documentation and source; no code copied. |
| Spherical trigonometry | - | The standard haversine, initial bearing, destination and great-circle formulas, written from the published math. |
| Contributor Covenant 2.1 | CC BY 4.0 | The text of CODE_OF_CONDUCT.md. |
| MapLibre demo tiles and terrain (demo only) | see https://demotiles.maplibre.org | The demo's style and DEM tiles, loaded at run time; the elevation data is AW3D30 by JAXA, credited on the map. |

The demo's trail and the values on its arcs are made up for the demo; the city positions are approximate town centers.
