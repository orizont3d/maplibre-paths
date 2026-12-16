// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// An object that travels a route: a model of a `ModelLayer` (a glTF file or any THREE.Object3D) moved to where the
// motion puts it at t, facing the way it goes (the heading smoothed through bends), optionally nosed up or down with
// the climb. The ModelLayer does the drawing, the terrain and the globe; this only computes the pose and hands it over.
import type { ModelHandle, ModelLayer } from '@orizont3d/maplibre-three-models';
import { poseAt, type PoseOptions, type RoutePose } from './motion.js';
import { createRoute, type Route, type RouteInput } from './route.js';

/** Options of `RouteMover`. */
export interface RouteMoverOptions extends PoseOptions {
  /** The model's layer. */
  layer: Pick<ModelLayer, 'update' | 'get'>;
  /** The model's id on that layer (add it first, anywhere: the mover places it). */
  id: string;
  /** The route the model travels (as `createRoute` takes it). */
  route: RouteInput;
  /** What the route's altitudes are measured from: 'terrain' (default; a route without altitudes is on the ground)
   *  or 'sea' (absolute heights; the route must have them, and the ground under the object is subtracted). */
  altitude?: 'terrain' | 'sea';
  /** Meters added to the altitude. Default 0. */
  offset?: number;
  /** Degrees added to the heading, for a model whose front is not +Z. Default 0. */
  headingOffset?: number;
  /** Nose the object up and down with the climb (sets the model content's `rotation.x`). Default false. */
  tilt?: boolean;
}

const RAD = Math.PI / 180;

/** Moves a model of a `ModelLayer` along a route: to where the motion puts it at a time, facing the way it goes.
 *  Throws when the options have no layer or no id, when the route cannot be measured, and with `altitude: 'sea'` on a
 *  route without altitudes. */
export class RouteMover {
  private route: Route;
  private readonly o: RouteMoverOptions;

  constructor(options: RouteMoverOptions) {
    if (!options?.layer || typeof options.id !== 'string' || !options.id) throw new TypeError('maplibre-paths: RouteMover needs a layer and a model id');
    this.o = { ...options };
    this.route = this.check(options.route);
  }

  private check(input: RouteInput, o: RouteMoverOptions = this.o): Route {
    const r = createRoute(input);
    if (o.altitude === 'sea' && !r.hasAltitude) throw new TypeError(`maplibre-paths: mover "${o.id}": altitude 'sea' needs a route with altitudes on every point`);
    return r;
  }

  /** The route's length in meters. */
  get length(): number { return this.route.length; }

  /** A new route (and, optionally, new motion options). Throws like the constructor on a route that is not valid,
   *  and on motion options that are not; a refused call changes nothing. */
  setRoute(route: RouteInput, motion?: Partial<PoseOptions>) {
    const o = motion ? { ...this.o, ...motion } : this.o;
    const r = this.check(route, o);
    if (motion) poseAt(r, 0, o); // the motion options checked before anything changes
    if (motion) Object.assign(this.o, motion);
    this.route = r;
  }

  /** The pose at t seconds without moving anything (pure). Throws when the motion options are not valid. */
  pose(t: number): RoutePose { return poseAt(this.route, t, this.o); }

  /** Moves the model to its pose at t seconds; returns the pose, or null when the model is not on the layer (yet). */
  update(t: number): RoutePose | null {
    const p = this.pose(t);
    const heading = (((p.bearing + (this.o.headingOffset ?? 0)) % 360) + 360) % 360;
    const offset = this.o.offset ?? 0;
    let h: ModelHandle | null;
    if (this.o.altitude === 'sea') {
      h = this.o.layer.update(this.o.id, { lngLat: [p.lng, p.lat], heading });
      // Above sea level: the layer stands models on the ground, so the ground is taken off. An unknown ground keeps
      // the model hidden (the layer's rule), rather than placed at a guess.
      if (h && h.ground !== null) h = this.o.layer.update(this.o.id, { altitude: (p.alt as number) - h.ground + offset });
    } else {
      h = this.o.layer.update(this.o.id, { lngLat: [p.lng, p.lat], heading, altitude: (p.alt ?? 0) + offset });
    }
    if (!h) return null;
    if (this.o.tilt && p.pitch !== null) h.object.rotation.x = -p.pitch * RAD;
    return p;
  }
}
