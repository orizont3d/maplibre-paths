// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
export { EARTH_RADIUS_M, bearing, destination, distance, interpolate, turn, type Position } from './geo.js';
export {
  createRoute, densify, locate, pointAt, pointAtProgress, sliceTo, smoothBearing, smoothRoute,
  type Route, type RouteInput, type RoutePoint, type SmoothHeading, type SmoothRouteOptions,
} from './route.js';
export { distanceAt, EASINGS, poseAt, type Easing, type Motion, type PoseOptions, type RoutePose } from './motion.js';
export { arcHeight, greatCircleArc, headAt, headDuration, phaseOf, widthFor, type ArcOptions } from './arcs.js';
export { followCamera, MAPLIBRE_FOV, zoomForEyeHeight, type FollowCameraOptions, type FollowCameraResult } from './camera.js';
export { ribbonOf, type Ribbon } from './ribbon.js';
export { TrailLayer, type TrailLayerOptions, type TrailStyle } from './trail-layer.js';
export { ArcLayer, type ArcDatum, type ArcLayerOptions } from './arc-layer.js';
export { RouteMover, type RouteMoverOptions } from './route-mover.js';
