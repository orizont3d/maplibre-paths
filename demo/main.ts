// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The demo: a made-up trail near Innsbruck that draws itself while an object travels it, a chase camera that is a
// pure function of time, and three arcs out of Innsbruck. Everything on screen is a function of one time value t, so
// the slider and Play give the same frames.
import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import * as THREE from 'three';
import { localToLngLat, ManualClock, ModelLayer } from '@orizont3d/maplibre-three-models';
import { ArcLayer, distance, followCamera, RouteMover, smoothRoute, TrailLayer, type FollowCameraOptions } from '../src/index.js';

maplibregl.setWorkerUrl(workerUrl);

const START: [number, number] = [11.3935, 47.2685];
const DURATION = 60;

// The trail: points in meters east and north of the start (made up for the demo), corners rounded.
const route = smoothRoute(
  [[0, 0], [300, 80], [520, 300], [560, 620], [820, 820], [1200, 860], [1450, 1100], [1500, 1450], [1800, 1650]]
    .map(([x, y]) => localToLngLat(START, x, y)),
  { iterations: 3 },
);
const motion = { duration: DURATION };

const CITIES = [
  { id: 'munich', name: 'Munich', at: [11.576, 48.137] as [number, number], value: 300 },
  { id: 'zurich', name: 'Zurich', at: [8.541, 47.377] as [number, number], value: 180 },
  { id: 'venice', name: 'Venice', at: [12.3155, 45.4408] as [number, number], value: 120 },
];

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: START,
  zoom: 14,
  pitch: 60,
  maxPitch: 80,
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const play = $<HTMLButtonElement>('play'), restart = $<HTMLButtonElement>('restart'), slider = $<HTMLInputElement>('time');
const out = $<HTMLOutputElement>('time-out'), camera = $<HTMLSelectElement>('camera'), reduce = $<HTMLInputElement>('reduce');
const status = $('status'), describe = $('describe');

const clock = new ManualClock(0);
const trail = new TrailLayer({ id: 'trail', route, width: 6, progress: 0, remainingOpacity: 0.35 });
const arcs = new ArcLayer({
  id: 'arcs', clock, width: 4,
  arcs: CITIES.map((c) => ({ id: c.id, from: START, to: c.at, value: c.value, progress: 0 })),
});
const models = new ModelLayer({ id: 'object', lights: true });
const mover = new RouteMover({ layer: models, id: 'object', route, ...motion });

/** A small neutral vehicle, Y-up with its front on +Z, about 12 m long so it reads from the chase camera. */
function vehicle(): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.8 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 9).translate(0, 1.6, 0), paint));
  g.add(new THREE.Mesh(new THREE.ConeGeometry(2, 3, 16).rotateX(Math.PI / 2).translate(0, 1.6, 6), paint));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.2, 3).translate(0, 3.2, -1), dark));
  return g;
}

function camOptions(): FollowCameraOptions | null {
  const h = map.getContainer().clientHeight || 1080;
  if (camera.value === 'chase') return { ...motion, mode: 'chase', back: 140, height: 70, lookAhead: 40, viewHeight: h, maxPitch: 78 };
  if (camera.value === 'follow') return { ...motion, mode: 'follow', zoom: 15.6, pitch: 60, ahead: 60 };
  return null;
}

let t = 0, playing = false, last: number | null = null;

/** Every layer and the camera at time t. */
function apply(time: number) {
  t = Math.min(DURATION, Math.max(0, time));
  clock.set(t);
  const pose = mover.update(t) ?? mover.pose(t);
  trail.setProgress(pose.progress);
  arcs.setProgressAll(Math.min(1, t / 6));
  const cam = camOptions();
  if (cam) map.jumpTo(followCamera(route, t, cam));
  slider.value = String(t);
  out.textContent = `${t.toFixed(1)} s`;
  map.triggerRepaint();
  return pose;
}

function say(pose = mover.pose(t)) {
  status.textContent = `The object is ${(pose.s / 1000).toFixed(2)} km along the ${(route.length / 1000).toFixed(2)} km trail, heading ${Math.round(pose.bearing)} degrees.`;
}

function tick(now: number) {
  if (playing) {
    if (last !== null) apply(t + (now - last) / 1000);
    last = now;
    if (t >= DURATION) setPlaying(false);
    else requestAnimationFrame(tick);
  }
}

function setPlaying(on: boolean) {
  playing = on && !reduce.checked;
  last = null;
  play.setAttribute('aria-pressed', String(playing));
  play.textContent = playing ? 'Pause' : 'Play';
  if (playing) { if (t >= DURATION) apply(0); requestAnimationFrame(tick); } else say();
}

function setReduced(on: boolean) {
  reduce.checked = on;
  setPlaying(false);
  arcs.setStyle({ reducedMotion: on });
  play.disabled = on;
  slider.disabled = on;
  restart.disabled = on;
  apply(on ? DURATION : t);
  say();
}

play.addEventListener('click', () => setPlaying(!playing));
restart.addEventListener('click', () => { setPlaying(false); apply(0); say(); });
slider.addEventListener('input', () => { setPlaying(false); apply(Number(slider.value)); });
slider.addEventListener('change', () => say());
camera.addEventListener('change', () => apply(t));
reduce.addEventListener('change', () => setReduced(reduce.checked));

// The text alternative: what is drawn, in words.
for (const line of [
  `A trail of ${(route.length / 1000).toFixed(2)} km climbing north-east from Innsbruck, drawn as the object travels it.`,
  ...CITIES.map((c) => `An arc from Innsbruck to ${c.name}, ${Math.round(distance(START, c.at) / 1000)} km, ${c.value} a day (made-up values).`),
]) {
  const li = document.createElement('li');
  li.textContent = line;
  describe.append(li);
}

map.on('load', async () => {
  map.addSource('dem', { type: 'raster-dem', url: 'https://demotiles.maplibre.org/terrain-tiles/tiles.json', tileSize: 256 });
  map.addSource('hillshade', { type: 'raster-dem', url: 'https://demotiles.maplibre.org/terrain-tiles/tiles.json', tileSize: 256 });
  map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'hillshade', paint: { 'hillshade-shadow-color': '#473b24' } });
  map.setTerrain({ source: 'dem', exaggeration: 1 });
  map.addLayer(trail);
  map.addLayer(arcs);
  map.addLayer(models);
  await models.add({ id: 'object', name: 'Moving object', object: vehicle(), lngLat: START });
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reduced) setReduced(true);
  else { apply(0); status.textContent = 'Ready. Press Play, or drag the time slider.'; }
});
