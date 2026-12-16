// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// A route drawn as a 3D trail that draws itself: a flat ribbon a given number of meters wide, laid on the terrain or
// held at the route's altitudes, in MapLibre's own WebGL context (so the relief and the extrusions in front hide it).
// The part traveled is cut exactly in the shader at a distance (progress 0..1), so drawing it on costs one uniform
// per frame. While the terrain under a stretch has not loaded, that stretch is not drawn (it would sit at sea level
// under the relief); it appears once its tile is in.
import * as THREE from 'three';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap } from 'maplibre-gl';
import { drawLayer, groundAt, mapRenderer, releaseMapRenderer, TerrainRevision, type GroundMap } from '@orizont3d/maplibre-three-models';
import { centerOf, PathFrame } from './frames.js';
import { ribbonOf, type Ribbon } from './ribbon.js';
import { createRoute, densify, type Route, type RouteInput } from './route.js';

/** The trail's look. */
export interface TrailStyle {
  /** Width in meters. Default 8. */
  width?: number;
  /** The traveled part. Default '#2f6fdf'. */
  color?: string;
  /** The traveled part's opacity. Default 1. */
  opacity?: number;
  /** The part still ahead. Default '#ffffff'. */
  remainingColor?: string;
  /** The opacity of the part still ahead. Default 0 (not drawn: the trail draws itself as it goes). */
  remainingOpacity?: number;
}

/** Options of `TrailLayer`. */
export interface TrailLayerOptions extends TrailStyle {
  /** The layer's id in the map's style. Required: the constructor throws without one. */
  id: string;
  /** The route the trail follows (as `createRoute` takes it). */
  route: RouteInput;
  /** Share of the route drawn, 0..1. Default 1. */
  progress?: number;
  /** What the route's altitudes (third values) are measured from: 'terrain' (default; a route without altitudes lies
   *  on the terrain) or 'sea' (absolute heights; the route must have them). */
  altitude?: 'terrain' | 'sea';
  /** Meters the ribbon is raised above its altitude, so it does not sink into the ground. Default 1.5. */
  lift?: number;
  /** Longest stretch between two drawn points, meters (the trail follows the terrain at this spacing). Default: the
   *  route's length / 2000, at least 2 m. */
  spacing?: number;
  /** Hidden by what is in front of it (terrain, buildings). Default true; false draws it over everything. */
  occlude?: boolean;
  /** Draw on the globe projection too. Default true. */
  globe?: boolean;
  /** Not drawn below this zoom. Default: no lower limit. */
  minZoom?: number;
  /** Not drawn at or above this zoom. Default: no upper limit. */
  maxZoom?: number;
}

const VERT = /* glsl */ `
attribute float aS;
attribute float aSide;
attribute float aKnown;
varying float vS;
varying float vSide;
varying float vKnown;
void main() {
  vS = aS; vSide = aSide; vKnown = aKnown;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */ `
uniform float uProgress;
uniform vec3 uColor;
uniform vec3 uRest;
uniform float uOpacity;
uniform float uRestOpacity;
varying float vS;
varying float vSide;
varying float vKnown;
void main() {
  if (vKnown < 0.999) discard;
  bool done = vS <= uProgress;
  float a = done ? uOpacity : uRestOpacity;
  float edge = 1.0 - smoothstep(1.0 - 2.0 * fwidth(vSide), 1.0, abs(vSide));
  a *= edge;
  if (a < 0.004) discard;
  gl_FragColor = vec4((done ? uColor : uRest) * a, a);
}`;

/** A route drawn as a 3D trail that draws itself: a MapLibre custom layer drawn with Three.js in the map's own WebGL
 *  context. Throws when the options have no id, when the route cannot be measured, and with `altitude: 'sea'` on a
 *  route without altitudes. */
export class TrailLayer implements CustomLayerInterface {
  /** The MapLibre `CustomLayerInterface` id: the `id` of the options. */
  readonly id: string;
  /** The MapLibre `CustomLayerInterface` type: always 'custom'. */
  readonly type = 'custom' as const;
  /** The MapLibre `CustomLayerInterface` rendering mode: '3d', the trail shares the map's depth buffer. */
  readonly renderingMode = '3d' as const;
  /** The scene the trail is drawn from (for adding your own marks in the same frame). */
  readonly scene = new THREE.Scene();
  private map?: MLMap;
  private renderer?: THREE.WebGLRenderer;
  private readonly camera = new THREE.Camera();
  private readonly revision = new TerrainRevision();
  private readRevision = -1;
  private opts: Required<Omit<TrailLayerOptions, 'minZoom' | 'maxZoom' | 'spacing' | 'route'>> & Pick<TrailLayerOptions, 'minZoom' | 'maxZoom' | 'spacing'>;
  private route: Route;
  private frame!: PathFrame;
  private ribbon!: Ribbon;
  private readonly geometry = new THREE.BufferGeometry();
  private mercPos = new THREE.BufferAttribute(new Float32Array(0), 3);
  private globePos = new THREE.BufferAttribute(new Float32Array(0), 3);
  private known = new THREE.BufferAttribute(new Float32Array(0), 1);
  private grounds: (number | null)[] = [];
  private readonly uniforms = {
    uProgress: { value: 0 }, uColor: { value: new THREE.Color() }, uRest: { value: new THREE.Color() },
    uOpacity: { value: 1 }, uRestOpacity: { value: 0 },
  };
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  private readonly mesh: THREE.Mesh;
  private progress = 1;

  constructor(options: TrailLayerOptions) {
    if (!options || typeof options.id !== 'string' || !options.id) throw new TypeError('maplibre-paths: TrailLayer needs an id');
    this.id = options.id;
    this.opts = {
      width: 8, color: '#2f6fdf', opacity: 1, remainingColor: '#ffffff', remainingOpacity: 0, progress: 1,
      altitude: 'terrain', lift: 1.5, occlude: true, globe: true, ...options,
    } as TrailLayer['opts'];
    this.route = this.checkRoute(options.route);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.applyStyle();
    this.setProgress(options.progress ?? 1);
    this.build();
  }

  private checkRoute(input: RouteInput): Route {
    const r = createRoute(input);
    if (this.opts.altitude === 'sea' && !r.hasAltitude) throw new TypeError(`maplibre-paths: trail "${this.id}": altitude 'sea' needs a route with altitudes on every point`);
    return r;
  }

  /** The route's length in meters. */
  get length(): number { return this.route.length; }

  /** Draws the trail up to a share of the route (0..1). */
  setProgress(progress: number) {
    this.progress = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
    // The very end drawn in full (a hair past the last meter, so float rounding never leaves a gap).
    this.uniforms.uProgress.value = this.progress >= 1 ? this.route.length + 1 : this.progress * this.route.length;
    this.map?.triggerRepaint();
  }

  /** The share of the route drawn, 0..1. */
  getProgress(): number { return this.progress; }

  /** A new route (the progress is kept). Throws like the constructor on a route that is not valid. */
  setRoute(route: RouteInput) {
    this.route = this.checkRoute(route);
    this.setProgress(this.progress);
    this.build();
  }

  /** A new look. A new width rebuilds the ribbon. */
  setStyle(style: TrailStyle) {
    const rebuild = style.width !== undefined && style.width !== this.opts.width;
    Object.assign(this.opts, Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined)));
    this.applyStyle();
    if (rebuild) this.build();
    this.map?.triggerRepaint();
  }

  private applyStyle() {
    const u = this.uniforms;
    u.uColor.value.set(this.opts.color);
    u.uRest.value.set(this.opts.remainingColor);
    u.uOpacity.value = this.opts.opacity;
    u.uRestOpacity.value = this.opts.remainingOpacity;
    this.material.depthTest = this.opts.occlude;
    this.mesh.renderOrder = this.opts.occlude ? 0 : 10;
  }

  /** The MapLibre `CustomLayerInterface` hook when the layer is added: takes a Three.js renderer on the map's WebGL
   *  context and starts watching the terrain. */
  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = mapRenderer(map, gl);
    this.revision.watch(map as never);
    this.readRevision = -1;
  }

  /** The MapLibre `CustomLayerInterface` hook when the layer is removed: stops watching the terrain, frees the trail's
   *  geometry and material on the GPU and releases the renderer. */
  onRemove() {
    this.revision.unwatch();
    this.geometry.dispose();
    this.material.dispose();
    releaseMapRenderer(this.renderer);
    this.renderer = undefined;
    this.map = undefined;
  }

  /** The ribbon's points, edges and distances (no heights yet: those need the map's terrain). */
  private build() {
    const r = this.route;
    const spacing = this.opts.spacing ?? Math.max(2, r.length / 2000);
    const pts = densify(r, spacing);
    this.frame = new PathFrame(centerOf(pts));
    this.ribbon = ribbonOf(pts, this.opts.width);
    const n = pts.length;
    this.mercPos = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3);
    this.globePos = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3);
    this.known = new THREE.BufferAttribute(new Float32Array(n * 2), 1);
    const s = new Float32Array(n * 2), side = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { s[2 * i] = s[2 * i + 1] = this.ribbon.s[i]; side[2 * i] = -1; side[2 * i + 1] = 1; }
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = 2 * i; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = this.geometry;
    // The previous buffers are freed on the GPU (the geometry uploads the new ones on its next draw).
    if (g.getAttribute('position')) g.dispose();
    g.setIndex(index);
    g.setAttribute('position', this.mercPos);
    g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setAttribute('aKnown', this.known);
    this.grounds = new Array(n * 2).fill(null);
    this.readRevision = -1;
    this.map?.triggerRepaint();
  }

  /** The heights of every edge point from the terrain now loaded (or the route's own, for 'sea'). */
  private readHeights() {
    const m = this.map as unknown as GroundMap | undefined;
    const rb = this.ribbon, lift = this.opts.lift, sea = this.opts.altitude === 'sea';
    const merc = this.mercPos.array as Float32Array, glob = this.globePos.array as Float32Array, known = this.known.array as Float32Array;
    const tmp = [0, 0, 0];
    for (let i = 0; i < rb.center.length; i++) {
      const c = rb.center[i];
      for (let k = 0; k < 2; k++) {
        const v = 2 * i + k, [lng, lat] = k ? rb.right[i] : rb.left[i];
        const ground = sea ? 0 : m ? groundAt(m, lng, lat) : null;
        this.grounds[v] = ground;
        const alt = ground === null ? 0 : ground + (c.alt ?? 0) + lift;
        known[v] = ground === null ? 0 : 1;
        this.frame.mercator(lng, lat, alt, tmp, 0); merc[3 * v] = tmp[0]; merc[3 * v + 1] = tmp[1]; merc[3 * v + 2] = tmp[2];
        this.frame.globe(lng, lat, alt, tmp, 0); glob[3 * v] = tmp[0]; glob[3 * v + 1] = tmp[1]; glob[3 * v + 2] = tmp[2];
      }
    }
    this.mercPos.needsUpdate = true; this.globePos.needsUpdate = true; this.known.needsUpdate = true;
  }

  /** Whether every point of the trail has its height (an exporter may wait for it before a frame). */
  heightsReady(): boolean { return this.readRevision >= 0 && this.grounds.every((g) => g !== null); }

  /** The MapLibre `CustomLayerInterface` draw: reads the trail's heights again when the terrain's tiles changed, then
   *  draws the ribbon. Draws nothing outside `minZoom` and `maxZoom`, or on the globe when `globe` is false. */
  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const map = this.map;
    if (!this.renderer || !map) return;
    const zoom = map.getZoom();
    if (this.opts.minZoom !== undefined && zoom < this.opts.minZoom) return;
    if (this.opts.maxZoom !== undefined && zoom >= this.opts.maxZoom) return;
    const globe = args.defaultProjectionData.projectionTransition > 0;
    if (globe && !this.opts.globe) return;
    // The terrain's tiles changed (or nothing was read yet): the heights again.
    if (this.readRevision !== this.revision.value) { this.readRevision = this.revision.value; this.readHeights(); }
    const pos = globe ? this.globePos : this.mercPos;
    if (this.geometry.getAttribute('position') !== pos) this.geometry.setAttribute('position', pos);
    drawLayer(this.renderer, this.scene, this.camera, args, globe ? this.frame.globeOrigin : this.frame.mercatorOrigin);
  }
}
