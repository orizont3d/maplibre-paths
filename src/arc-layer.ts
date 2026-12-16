// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Great-circle arcs between places (flights, flows), raised into a bump, drawn as ribbons of a width in screen pixels;
// each can be drawn on (progress 0..1), and a bright head with a fading tail runs along it on the layer's clock. One
// time uniform per frame; with a clock you set by hand every frame is a pure function of its time.
import * as THREE from 'three';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap } from 'maplibre-gl';
import { drawLayer, mapRenderer, performanceClock, releaseMapRenderer, systemReducedMotion, type Clock } from '@orizont3d/maplibre-three-models';
import { greatCircleArc, headDuration, phaseOf, widthFor } from './arcs.js';
import { centerOf, PathFrame } from './frames.js';
import { distance } from './geo.js';

/** One arc. An arc shorter than 1 meter is not drawn. */
export interface ArcDatum {
  /** Unique among the layer's arcs; it also sets the phase of the arc's head. */
  id: string;
  /** Where the arc starts, [lng, lat] in degrees. */
  from: [number, number];
  /** Where the arc ends, [lng, lat] in degrees. */
  to: [number, number];
  /** An amount (passengers, metric tons): the width grows with its square root. Null or absent: `width` px, or the
   *  hairline when other arcs have values. */
  value?: number | null;
  /** A color for this arc (default the layer's). */
  color?: string;
  /** Share drawn, 0..1 (default 1). */
  progress?: number;
}

/** Options of `ArcLayer`. */
export interface ArcLayerOptions {
  /** The layer's id in the map's style. Required: the constructor throws without one. */
  id: string;
  /** The arcs to draw (as `setArcs` takes them). Default none. */
  arcs?: ArcDatum[];
  /** The arc's top as a share of its length. Default 0.12. */
  height?: number;
  /** Points per arc. Default 64. */
  segments?: number;
  /** Width in CSS pixels (of the largest value, when arcs have values). Default 3. */
  width?: number;
  /** Default '#2f6fdf'. */
  color?: string;
  /** The opacity of the arc under the head. Default 0.6. */
  opacity?: number;
  /** The traveling heads. Default true. */
  heads?: boolean;
  /** Default '#ffffff'. */
  headColor?: string;
  /** The head's tail as a share of the arc. Default 0.18. */
  tail?: number;
  /** Seconds for a head to cross 1000 km. Default 6. */
  period?: number;
  /** The clock (seconds) the heads run on. Default the browser's; use `ManualClock` for a video export. */
  clock?: Clock;
  /** true: the heads are not drawn and nothing moves; 'auto' (default) follows prefers-reduced-motion. true or false
   *  (here or in `setStyle`) wins over the system setting until `setStyle` gives 'auto' again. */
  reducedMotion?: boolean | 'auto';
  /** Draw on the globe projection too. Default true. */
  globe?: boolean;
}

const VERT = /* glsl */ `
attribute vec3 aOther;
attribute float aSide;
attribute float aT;
attribute float aWidth;
attribute float aDur;
attribute float aPhase;
attribute float aReveal;
attribute vec3 aColor;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
varying float vT;
varying float vHead;
varying float vSide;
varying float vReveal;
varying vec3 vColor;
void main() {
  vec4 p0 = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 p1 = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vec2 dir = (p1.xy / p1.w - p0.xy / p0.w) * uResolution;
  float len = length(dir);
  dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  p0.xy += n * aSide * (aWidth * uPixelRatio / uResolution) * p0.w;
  vT = aT; vSide = aSide; vReveal = aReveal; vColor = aColor;
  vHead = fract(uTime / aDur + aPhase);
  gl_Position = p0;
}`;
const FRAG = /* glsl */ `
uniform float uTail;
uniform float uBase;
uniform float uHeads;
uniform vec3 uHead;
varying float vT;
varying float vHead;
varying float vSide;
varying float vReveal;
varying vec3 vColor;
void main() {
  if (vT > vReveal) discard;
  float behind = vHead - vT;
  float tail = uHeads * (behind >= 0.0 && behind <= uTail ? pow(1.0 - behind / uTail, 2.0) : 0.0);
  float edge = 1.0 - smoothstep(0.5, 1.0, abs(vSide));
  float a = clamp(uBase + tail, 0.0, 1.0) * edge;
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vColor, uHead, tail) * a, a);
}`;

interface Built { id: string; start: number; count: number }

/** Great-circle arcs between places, raised into a bump, with heads that run along them: a MapLibre custom layer drawn
 *  with Three.js in the map's own WebGL context. Throws when the options have no id or an arc is not valid. */
export class ArcLayer implements CustomLayerInterface {
  /** The MapLibre `CustomLayerInterface` id: the `id` of the options. */
  readonly id: string;
  /** The MapLibre `CustomLayerInterface` type: always 'custom'. */
  readonly type = 'custom' as const;
  /** The MapLibre `CustomLayerInterface` rendering mode: '3d', the arcs share the map's depth buffer. */
  readonly renderingMode = '3d' as const;
  private map?: MLMap;
  private renderer?: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private opts: Required<Omit<ArcLayerOptions, 'arcs' | 'clock'>>;
  private clock: Clock;
  private arcs: ArcDatum[] = [];
  private frame = new PathFrame([0, 0]);
  private built: Built[] = [];
  private readonly geometry = new THREE.BufferGeometry();
  private mercAttrs?: { pos: THREE.BufferAttribute; other: THREE.BufferAttribute };
  private globeAttrs?: { pos: THREE.BufferAttribute; other: THREE.BufferAttribute };
  private reveal?: THREE.BufferAttribute;
  private readonly uniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) }, uPixelRatio: { value: 1 }, uTime: { value: 0 }, uTail: { value: 0.18 },
    uBase: { value: 0.6 }, uHeads: { value: 1 }, uHead: { value: new THREE.Color() },
  };
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  private readonly mesh: THREE.Mesh;
  private media?: MediaQueryList;
  private reduced: boolean;
  private onMedia = () => { this.reduced = systemReducedMotion(); this.applyLook(); this.map?.triggerRepaint(); };

  constructor(options: ArcLayerOptions) {
    if (!options || typeof options.id !== 'string' || !options.id) throw new TypeError('maplibre-paths: ArcLayer needs an id');
    this.id = options.id;
    this.opts = {
      height: 0.12, segments: 64, width: 3, color: '#2f6fdf', opacity: 0.6, heads: true, headColor: '#ffffff', tail: 0.18, period: 6,
      reducedMotion: 'auto', globe: true, id: options.id,
    };
    for (const [k, v] of Object.entries(options)) if (v !== undefined && k !== 'arcs' && k !== 'clock') (this.opts as Record<string, unknown>)[k] = v;
    this.clock = options.clock ?? performanceClock;
    this.reduced = this.opts.reducedMotion === 'auto' ? systemReducedMotion() : !!this.opts.reducedMotion;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.applyLook();
    this.setArcs(options.arcs ?? []);
  }

  /** The arcs, replacing the ones drawn. Throws on an arc without an id, on an id given twice, and on a `from` or `to`
   *  that is not two numbers. */
  setArcs(arcs: ArcDatum[]) {
    const ids = new Set<string>();
    for (const a of arcs) {
      if (!a || typeof a.id !== 'string' || !a.id) throw new TypeError('maplibre-paths: an arc needs an id');
      if (ids.has(a.id)) throw new RangeError(`maplibre-paths: arc "${a.id}" is there twice`);
      ids.add(a.id);
      for (const p of [a.from, a.to]) if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new TypeError(`maplibre-paths: arc "${a.id}": from and to must be [lng, lat] numbers`);
    }
    this.arcs = arcs.map((a) => ({ ...a }));
    this.build();
  }

  /** Draws arc `id` up to a share of it (0..1; a value that is not a finite number draws nothing, as on the
   *  `TrailLayer`). False when there is no such arc. */
  setProgress(id: string, progress: number): boolean {
    const b = this.built.find((x) => x.id === id);
    const a = this.arcs.find((x) => x.id === id);
    if (!b || !a || !this.reveal) return false;
    a.progress = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
    (this.reveal.array as Float32Array).fill(a.progress >= 1 ? 2 : a.progress, b.start, b.start + b.count);
    this.reveal.needsUpdate = true;
    this.map?.triggerRepaint();
    return true;
  }

  /** Every arc drawn up to the same share. */
  setProgressAll(progress: number) { for (const a of this.arcs) this.setProgress(a.id, progress); }

  /** The clock the heads run on. */
  setClock(clock: Clock) { this.clock = clock; this.map?.triggerRepaint(); }

  /** A new look. Height, segments, width, color and period rebuild the arcs. */
  setStyle(style: Partial<Omit<ArcLayerOptions, 'id' | 'arcs' | 'clock'>>) {
    const rebuild = (['height', 'segments', 'width', 'color', 'period'] as const).some((k) => style[k] !== undefined && style[k] !== this.opts[k]);
    for (const [k, v] of Object.entries(style)) if (v !== undefined) (this.opts as Record<string, unknown>)[k] = v;
    if (style.reducedMotion === 'auto') this.follow();
    else if (style.reducedMotion !== undefined) { this.unfollow(); this.reduced = !!style.reducedMotion; }
    this.applyLook();
    if (rebuild) this.build();
    this.map?.triggerRepaint();
  }

  private applyLook() {
    const u = this.uniforms;
    u.uTail.value = this.opts.tail;
    u.uBase.value = this.opts.opacity;
    u.uHead.value.set(this.opts.headColor);
    u.uHeads.value = this.opts.heads && !this.reduced ? 1 : 0;
  }

  /** Reads prefers-reduced-motion and, while the layer is on a map, follows its changes (one listener). */
  private follow() {
    this.reduced = systemReducedMotion();
    if (this.media || !this.map || typeof window === 'undefined' || !window.matchMedia) return;
    this.media = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.media.addEventListener?.('change', this.onMedia);
  }

  private unfollow() {
    this.media?.removeEventListener?.('change', this.onMedia);
    this.media = undefined;
  }

  /** The MapLibre `CustomLayerInterface` hook when the layer is added: takes a Three.js renderer on the map's WebGL
   *  context and follows prefers-reduced-motion when `reducedMotion` is 'auto'. */
  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = mapRenderer(map, gl);
    if (this.opts.reducedMotion === 'auto') { this.follow(); this.applyLook(); }
  }

  /** The MapLibre `CustomLayerInterface` hook when the layer is removed: stops following the reduced-motion setting,
   *  frees the arcs' geometry and material on the GPU and releases the renderer. */
  onRemove() {
    this.unfollow();
    this.geometry.dispose();
    this.material.dispose();
    releaseMapRenderer(this.renderer);
    this.renderer = undefined;
    this.map = undefined;
  }

  private build() {
    const o = this.opts;
    const lines = this.arcs.map((a) => greatCircleArc(a.from, a.to, { segments: o.segments, height: o.height }));
    this.frame = new PathFrame(centerOf(lines.flat()));
    const values = this.arcs.map((a) => a.value).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const max = values.length ? Math.max(...values) : 0;
    const mp: number[] = [], mo: number[] = [], gp: number[] = [], go: number[] = [];
    const side: number[] = [], tt: number[] = [], width: number[] = [], dur: number[] = [], phase: number[] = [], reveal: number[] = [], color: number[] = [];
    const c = new THREE.Color(), pa = [0, 0, 0], pb = [0, 0, 0], qa = [0, 0, 0], qb = [0, 0, 0];
    this.built = [];
    this.arcs.forEach((a, k) => {
      const pts = lines[k], n = pts.length, L = distance(a.from, a.to);
      if (L < 1) return;
      const start = side.length;
      const w = max > 0 ? widthFor(a.value ?? null, max, o.width) : o.width;
      const d = headDuration(L, o.period), ph = phaseOf(a.id), rv = (a.progress ?? 1) >= 1 ? 2 : Math.max(0, a.progress ?? 1);
      c.set(a.color ?? o.color);
      for (let i = 0; i < n - 1; i++) {
        const A = pts[i], B = pts[i + 1];
        this.frame.mercator(A[0], A[1], A[2], pa, 0); this.frame.mercator(B[0], B[1], B[2], pb, 0);
        this.frame.globe(A[0], A[1], A[2], qa, 0); this.frame.globe(B[0], B[1], B[2], qb, 0);
        // Two triangles per segment; each vertex knows the other end, to find the screen-space normal.
        const quad: [boolean, number][] = [[true, -1], [true, 1], [false, 1], [true, -1], [false, 1], [false, -1]];
        for (const [atA, s] of quad) {
          mp.push(...(atA ? pa : pb)); mo.push(...(atA ? pb : pa));
          gp.push(...(atA ? qa : qb)); go.push(...(atA ? qb : qa));
          side.push(atA ? s : -s); tt.push((atA ? i : i + 1) / (n - 1));
          width.push(w); dur.push(d); phase.push(ph); reveal.push(rv); color.push(c.r, c.g, c.b);
        }
      }
      this.built.push({ id: a.id, start, count: side.length - start });
    });
    const f = (x: number[], k: number) => new THREE.BufferAttribute(new Float32Array(x), k);
    this.mercAttrs = { pos: f(mp, 3), other: f(mo, 3) };
    this.globeAttrs = { pos: f(gp, 3), other: f(go, 3) };
    this.reveal = f(reveal, 1);
    const g = this.geometry;
    if (g.getAttribute('position')) g.dispose();
    g.setAttribute('position', this.mercAttrs.pos);
    g.setAttribute('aOther', this.mercAttrs.other);
    g.setAttribute('aSide', f(side, 1));
    g.setAttribute('aT', f(tt, 1));
    g.setAttribute('aWidth', f(width, 1));
    g.setAttribute('aDur', f(dur, 1));
    g.setAttribute('aPhase', f(phase, 1));
    g.setAttribute('aReveal', this.reveal);
    g.setAttribute('aColor', f(color, 3));
    this.map?.triggerRepaint();
  }

  /** The MapLibre `CustomLayerInterface` draw: sets the heads' time from the clock and draws the arcs; on the
   *  browser's clock, moving heads keep the map redrawing. Draws nothing on the globe when `globe` is false. */
  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const map = this.map;
    if (!this.renderer || !map || !this.built.length || !this.mercAttrs || !this.globeAttrs) return;
    const globe = args.defaultProjectionData.projectionTransition > 0;
    if (globe && !this.opts.globe) return;
    const at = globe ? this.globeAttrs : this.mercAttrs;
    if (this.geometry.getAttribute('position') !== at.pos) { this.geometry.setAttribute('position', at.pos); this.geometry.setAttribute('aOther', at.other); }
    const canvas = map.getCanvas();
    this.uniforms.uResolution.value.set(canvas.width, canvas.height);
    this.uniforms.uPixelRatio.value = canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
    const moving = this.uniforms.uHeads.value > 0;
    this.uniforms.uTime.value = moving ? this.clock.now() : 0;
    drawLayer(this.renderer, this.scene, this.camera, args, globe ? this.frame.globeOrigin : this.frame.mercatorOrigin);
    // The heads keep the map redrawing, only on the browser's clock; a clock set by hand repaints when it is set.
    if (moving && this.clock === performanceClock) map.triggerRepaint();
  }
}
