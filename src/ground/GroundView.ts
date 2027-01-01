// ============================================================================
// Atlas Intel — Ground view: from about 380 km up to street level
// Real terrain, satellite and aerial photos, and OpenStreetMap buildings at
// their heights. "Hologram" draws the same measured shapes as light.
// ============================================================================

import maplibregl, { type GeoJSONSource, type Map as GLMap, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import type { MapMarker } from '@/types/index';
import { sunAt, travel } from '@/globe/geo';
import { look, type Dots } from '@/globe/ObjectLayer';
import { heightPicture } from './heights';
import { City, NEAR } from './City';
import { Traffic, type Road } from './Traffic';
import { craftColor, craftOf, iconOf, picture } from '@/globe/symbols';

export type GroundMode = 'photo' | 'hologram';
export interface GroundTarget { lat: number; lng: number; zoom: number; pitch?: number; bearing?: number }
const LEFT = 268, RIGHT = 356; // room for the feeds and the open file
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const mix = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Metres covered by one pixel in the middle of the screen. */
export const metresPerPixel = (lat: number, zoom: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;

/** City lights as NASA measured them, turned into light over the photo: the darker the pixel, the clearer it is. */
maplibregl.addProtocol('heights', async (request) => { const [z, x, y] = request.url.slice(10).split('/').map(Number); return { data: await heightPicture(z, x, y) }; });
maplibregl.addProtocol('lights', async (request, abort) => {
  const image = await createImageBitmap(await (await fetch(request.url.replace('lights://', `${window.location.protocol}//`), { signal: abort.signal })).blob());
  const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d')!;
  g.drawImage(image, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < px.data.length; i += 4) {
    const v = Math.max(px.data[i] - 26, 0) / 229; // red is almost nil in the unlit parts, which are drawn dark blue
    px.data[i] = 255; px.data[i + 1] = 176 + 64 * v; px.data[i + 2] = 92 + 120 * v; px.data[i + 3] = 255 * Math.min(v ** 0.8 * 1.15, 1);
  }
  g.putImageData(px, 0, 0);
  return { data: await (await c.convertToBlob()).arrayBuffer() };
});

/** Height of the ground at a place, read before flying there so the camera never ends up inside a mountain. */
async function groundHeight(lat: number, lng: number): Promise<number> {
  try {
    const n = 2 ** 12, r = (lat * Math.PI) / 180, x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
    const image = await createImageBitmap(await (await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/${Math.floor(x)}/${Math.floor(y)}.png`)).blob());
    const g = new OffscreenCanvas(256, 256).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const [red, green, blue] = g.getImageData(Math.floor((x % 1) * 256), Math.floor((y % 1) * 256), 1, 1).data;
    return Math.max(red * 256 + green + blue / 256 - 32768, 0);
  } catch {
    return 0;
  }
}

function style(): StyleSpecification {
  const here = window.location.origin, height = { type: 'raster-dem' as const, tiles: ['heights://{z}/{x}/{y}'], encoding: 'terrarium' as const, tileSize: 256, maxzoom: 14 };
  return {
    version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', projection: { type: 'globe' }, terrain: { source: 'height', exaggeration: 1 },
    sources: {
      satellite: { type: 'raster', tiles: [`${here}/api/tiles/satellite/{z}/{x}/{y}`], tileSize: 256, maxzoom: 14 },
      aerial: { type: 'raster', tiles: [`${here}/api/tiles/aerial/{z}/{x}/{y}`], tileSize: 256, minzoom: 13, maxzoom: 20 },
      lights: { type: 'raster', tiles: [`lights://${window.location.host}/api/tiles/lights/{z}/{x}/{y}`], tileSize: 256, maxzoom: 8 },
      height, shade: height, osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      objects: { type: 'geojson', data: EMPTY }, rings: { type: 'geojson', data: EMPTY }, traffic: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'space', type: 'background', paint: { 'background-color': '#04080d' } },
      { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 250 } },
      { id: 'aerial', type: 'raster', source: 'aerial', minzoom: 13, paint: { 'raster-fade-duration': 250, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 1] } },
      { id: 'shade', type: 'hillshade', source: 'shade', layout: { visibility: 'none' }, paint: { 'hillshade-shadow-color': '#000000', 'hillshade-highlight-color': '#2a86a6', 'hillshade-accent-color': '#0b3445', 'hillshade-exaggeration': 0.85 } },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', layout: { visibility: 'none' }, paint: { 'fill-color': '#04202e', 'fill-outline-color': '#2d8fb5' } },
      { id: 'roads', type: 'line', source: 'osm', 'source-layer': 'transportation', layout: { visibility: 'none', 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#9be7ff', '#2f8fb3'], 'line-opacity': 0.75, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 0.4, 14, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 2.4, 0.8], 18, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 9, 3.5]] } },
      { id: 'busy-edge', type: 'line', source: 'traffic', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#04080d', 'line-opacity': 0.7, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 3, 18, 13] } },
      { id: 'busy', type: 'line', source: 'traffic', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'order'] }, paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.9, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 1.6, 18, 8] } },
      { id: 'busy-points', type: 'circle', source: 'traffic', filter: ['==', ['geometry-type'], 'Point'], layout: { 'circle-sort-key': ['get', 'order'] }, paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.4, 15, 5, 18, 10], 'circle-stroke-color': '#04080d', 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map' } },
      { id: 'lights', type: 'raster', source: 'lights', paint: { 'raster-opacity': 0, 'raster-fade-duration': 0 } },
      { id: 'streets', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': '#e6f1f6', 'text-halo-color': 'rgba(4,8,13,0.85)', 'text-halo-width': 1.3 } },
      { id: 'buildings', type: 'fill-extrusion', source: 'osm', 'source-layer': 'building', minzoom: 13, filter: ['!=', ['get', 'hide_3d'], true], paint: { 'fill-extrusion-color': '#c3c8cc', 'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, ['coalesce', ['get', 'render_height'], 6]], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.92 } },
      { id: 'rings', type: 'line', source: 'rings', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#5fd4ff', 'line-width': 1.4, 'line-opacity': 0.7, 'line-dasharray': [3, 3] } },
      { id: 'dots', type: 'symbol', source: 'objects', filter: ['!', ['has', 'craft']], layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, ['*', 0.2, ['get', 'size']], 11, ['*', 0.34, ['get', 'size']], 16, ['*', 0.5, ['get', 'size']]], 'icon-allow-overlap': true, 'icon-pitch-alignment': 'viewport' } },
      { id: 'shapes', type: 'symbol', source: 'objects', filter: ['has', 'craft'], layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.3, 11, 0.5, 16, 1], 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true } },
      { id: 'places', type: 'symbol', source: 'osm', 'source-layer': 'place', layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Noto Sans Bold'], 'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11.5], 'text-max-width': 8 }, paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(4,8,13,0.85)', 'text-halo-width': 1.5 } },
      { id: 'names', type: 'symbol', source: 'objects', minzoom: 11.5, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-max-width': 14 }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': 'rgba(4,8,13,0.9)', 'text-halo-width': 1.4 } },
      { id: 'ring-names', type: 'symbol', source: 'rings', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'text'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-allow-overlap': true }, paint: { 'text-color': '#9be7ff', 'text-halo-color': 'rgba(4,8,13,0.9)', 'text-halo-width': 1.5 } },
    ],
  };
}

const BUSY: Record<Road['state'], [string, number]> = { clear: ['#3ddc84', 0], slow: ['#ffc043', 1], jam: ['#ff4d3d', 2], closed: ['#ff4fd8', 3] };

export class GroundView {
  readonly city = new City();
  readonly traffic = new Traffic(() => this.drawTraffic());
  readonly el = document.createElement('div');
  active = false;
  mode: GroundMode = 'photo';
  asNow = false; // light the ground as it is now, even if that means the dark
  private coarse = true; // no aerial photo here, so sharpen the ground with map shapes
  private map: GLMap | null = null;
  private ready: Promise<void> | null = null;
  private markers: MapMarker[] = [];
  private shown = new Map<string, MapMarker>();
  private focused: MapMarker | null = null;
  private circling = false;
  private flying = false;
  private leaveAt = 6;
  private frame = 0;
  private last = 0;

  constructor(parent: HTMLElement, private on: { leave: (at: { lat: number; lng: number }) => void; pick: (m: MapMarker) => void; hover: (text: string | null, x: number, y: number) => void; moved: () => void }) {
    this.el.className = 'ground';
    parent.append(this.el);
  }

  get raw(): GLMap | null { return this.map; }

  /** Start loading the ground under a place, before the camera gets there. */
  prepare(lat: number, lng: number, zoom: number): Promise<void> {
    if (!this.ready) {
      const map = (this.map = new maplibregl.Map({ container: this.el, style: style(), center: [lng, lat], zoom, minZoom: 4.5, maxZoom: 20.4, maxPitch: 82, attributionControl: false, canvasContextAttributes: { antialias: true }, fadeDuration: 200 }));
      map.on('error', () => undefined); // a missing tile just shows the next best one
      this.ready = new Promise((done) => { map.once('style.load', () => { this.setUp(map); done(); }); });
    } else if (!this.active) this.map!.jumpTo({ center: [lng, lat], zoom, pitch: 0, bearing: 0 });
    return this.ready;
  }

  private setUp(map: GLMap): void {
    // Each icon is drawn the first time it's needed, in the colour asked for
    map.on('styleimagemissing', (e) => { const [name, color] = e.id.split('|'); if (color && !map.hasImage(e.id)) map.addImage(e.id, picture(name, color), { pixelRatio: 2 }); });
    map.addLayer(this.city, 'rings');
    this.city.onChange = () => { this.dress(); this.on.moved(); };
    window.setInterval(() => this.watchTraffic(), 5000);
    const stop = () => { this.circling = false; };
    map.on('mousedown', stop);
    map.on('wheel', stop);
    map.on('touchstart', stop);
    map.on('zoom', () => { if (this.active && !this.flying && map.getZoom() < this.leaveAt) this.leave(); });
    map.on('pitch', () => this.dressBuildings());
    map.on('moveend', () => { if (!this.active || this.circling) return; this.push(); this.dress(); if (!this.flying) { void this.city.settle(this.mode === 'photo'); this.watchTraffic(); } this.on.moved(); });
    const at = (p: maplibregl.Point) => map.queryRenderedFeatures([[p.x - 6, p.y - 6], [p.x + 6, p.y + 6]], { layers: ['dots', 'shapes'] })[0]?.properties?.id as string | undefined;
    map.on('click', (e) => { const m = this.shown.get(at(e.point) ?? ''); if (m) this.on.pick(m); });
    map.on('mousemove', (e) => { const m = this.shown.get(at(e.point) ?? ''); map.getCanvas().style.cursor = m ? 'pointer' : ''; this.on.hover(m?.label ?? this.onStreet(e.point), e.point.x, e.point.y); });
    map.on('click', (e) => { const text = this.shown.get(at(e.point) ?? '') ? null : this.onStreet(e.point); if (text) this.on.hover(text, e.point.x, e.point.y); });
    this.dress();
  }

  async enter(lat: number, lng: number, zoom: number): Promise<void> {
    await this.prepare(lat, lng, zoom);
    this.active = true;
    this.leaveAt = zoom - 0.45;
    this.el.classList.add('open');
    this.map!.resize();
    this.push();
    this.dress();
    this.last = performance.now();
    cancelAnimationFrame(this.frame);
    this.tick();
  }

  /** The bus, train or road at a point on screen, in words. */
  private onStreet(p: maplibregl.Point): string | null {
    const v = this.city.pick(p.x, p.y);
    if (v) return v.describe();
    const road = this.map!.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], { layers: ['busy-points', 'busy'] })[0]?.properties;
    return road ? [road.name, road.says].filter(Boolean).join(': ') : null;
  }

  setTraffic(on: boolean): void { this.traffic.on = on; if (on) this.watchTraffic(); else this.traffic.clear(); }

  private watchTraffic(): void {
    if (!this.active || !this.map || this.flying) return;
    if (this.map.getZoom() < 13.4) { if (this.traffic.around) this.traffic.clear(); return; }
    const c = this.map.getCenter();
    void this.traffic.look(c.lat, c.lng);
  }

  private drawTraffic(): void {
    this.city.setVehicles(this.traffic.vehicles);
    const roads = this.traffic.around?.roads?.roads ?? [];
    (this.map?.getSource('traffic') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: roads.map((r) => {
      const [color, order] = BUSY[r.state], deep = Array.isArray((r.line as unknown[] | undefined)?.[0]) && Array.isArray((r.line as unknown[][])[0][0]);
      return { type: 'Feature' as const, properties: { color, order, name: r.name, says: r.says }, geometry: r.point ? { type: 'Point' as const, coordinates: r.point } : deep ? { type: 'MultiLineString' as const, coordinates: r.line as [number, number][][] } : { type: 'LineString' as const, coordinates: r.line as [number, number][] } };
    }) });
    this.map?.triggerRepaint();
    this.on.moved();
  }

  private leave(): void {
    if (!this.active || !this.map) return;
    const c = this.map.getCenter();
    this.hide();
    this.on.leave({ lat: c.lat, lng: c.lng });
  }

  hide(): void {
    this.active = this.circling = false;
    this.focus(null);
    void this.city.settle(false);
    this.traffic.clear();
    cancelAnimationFrame(this.frame);
    this.el.classList.remove('open');
    this.map?.setPadding({ left: 0, right: 0, top: 0, bottom: 0 });
  }

  /** Pull back up to the height where the globe takes over. */
  async rise(): Promise<void> {
    if (!this.active || !this.map) return;
    this.focus(null);
    await this.move({ zoom: this.leaveAt + 0.4, pitch: 0, bearing: 0 }, 1500);
    this.leave();
  }

  async fly(to: GroundTarget, file: boolean): Promise<void> {
    if (!this.map) return;
    this.circling = false;
    const wide = this.el.clientWidth > 900, map = this.map, height = await groundHeight(to.lat, to.lng);
    // Terrain under the destination isn't loaded yet, so steer the camera's own ground height towards the real one
    const from = map.getCenterElevation(), start = performance.now(), length = still.matches ? 1 : 4200;
    map.setCenterClampedToGround(false);
    map.transformCameraUpdate = () => ({ elevation: from + (height - from) * Math.min((performance.now() - start) / (length * 0.6), 1) });
    await this.move({ center: [to.lng, to.lat], zoom: to.zoom, pitch: to.pitch ?? 58, bearing: to.bearing ?? 20, padding: { left: wide ? LEFT : 0, right: wide && file ? RIGHT : 0, top: 0, bottom: 0 } }, 4200);
    // Hand the height back to the terrain once it has loaded there
    for (let i = 0; i < 50 && Math.abs((map.queryTerrainElevation([to.lng, to.lat]) ?? -1e4) - height) > Math.max(60, height * 0.06); i++) await new Promise((r) => setTimeout(r, 120));
    map.transformCameraUpdate = null;
    map.setCenterClampedToGround(true);
    void this.city.settle(this.mode === 'photo');
    this.watchTraffic();
    map.triggerRepaint();
  }

  private move(to: Parameters<GLMap['easeTo']>[0], duration: number): Promise<void> {
    const map = this.map!;
    this.flying = true;
    return new Promise((done) => {
      map.easeTo({ ...to, duration: still.matches ? 0 : duration, easing: (t) => t * t * t * (t * (t * 6 - 15) + 10), essential: true });
      map.once('moveend', () => { this.flying = false; done(); });
    });
  }

  zoomBy(levels: number): void { this.circling = false; this.map?.easeTo({ zoom: this.map.getZoom() + levels, duration: 350 }); }

  /** Hold one object in view, with rings at measured distances around it. */
  focus(m: MapMarker | null): void {
    this.focused = m;
    this.circling = !!m && !still.matches;
    if (!m) { (this.map?.getSource('rings') as GeoJSONSource | undefined)?.setData(EMPTY); return; }
    this.drawRings(m);
  }

  private drawRings(m: MapMarker): void {
    const across = (metresPerPixel(m.lat, this.map!.getZoom()) * this.el.clientHeight * 0.42) / 1000, scale = 10 ** Math.floor(Math.log10(across));
    const outer = [5, 2, 1].map((k) => k * scale).find((k) => k <= across) ?? scale;
    const circle = (km: number) => Array.from({ length: 97 }, (_, i) => travel(m.lat, m.lng, i * 3.75, km));
    const text = (km: number) => (km >= 1 ? `${km.toLocaleString('en-GB', { maximumFractionDigits: 1 })} km` : `${Math.round(km * 1000)} m`);
    (this.map!.getSource('rings') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [outer / 2, outer].flatMap((km) => [
      { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: circle(km) } },
      { type: 'Feature' as const, properties: { text: text(km) }, geometry: { type: 'Point' as const, coordinates: travel(m.lat, m.lng, 0, km) } }]) });
  }

  setMarkers(markers: MapMarker[]): void { this.markers = markers; if (this.active) this.push(); }

  /** Draw the objects in and around the view. */
  private push(): void {
    const source = this.map?.getSource('objects') as GeoJSONSource | undefined;
    if (!source || !this.map) return;
    const b = this.map.getBounds(), dy = (b.getNorth() - b.getSouth()) * 0.3, dx = (b.getEast() - b.getWest()) * 0.3;
    const near = this.markers.filter((m) => m.lat > b.getSouth() - dy && m.lat < b.getNorth() + dy && m.lng > b.getWest() - dx && m.lng < b.getEast() + dx).slice(0, 4000);
    this.shown = new Map(near.map((m) => [m.id, m]));
    source.setData({ type: 'FeatureCollection', features: near.map((m) => {
      const d = m.data ?? {}, craft = m.kind === 'flight' || m.kind === 'vessel' ? m.kind : null, [size, raw] = craft ? [1, craftColor(craft, d)] : look(m.kind as Dots, d), color = raw === '#ffffff' && (m.kind === 'fire' || m.kind === 'earthquake') ? '#ff7a3d' : raw;
      return { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [m.lng, m.lat] }, properties: { id: m.id, label: m.label ?? '', size: Math.min(Math.max(size, 0.85), 1.7), color, icon: `${craft ? craftOf(craft, d) : iconOf(m.kind, d)}|${color}`, ...(craft ? { craft, heading: num(d.heading) } : {}) } };
    }) });
  }

  setMode(mode: GroundMode): void { this.mode = mode; void this.city.settle(mode === 'photo'); this.dress(); }
  setAsNow(on: boolean): void { this.asNow = on; this.dress(); }
  setCoarse(on: boolean): void { if (on !== this.coarse) { this.coarse = on; this.dress(); } }

  /** Light the ground by where the Sun is there right now. */
  private dress(): void {
    const map = this.map;
    if (!map?.getLayer('satellite')) return;
    // High up, the ground is lit as it is now. Lower down it brightens to daylight, so there is something to see, unless you ask for the dark
    const c = map.getCenter(), sun = sunAt(c.lat, c.lng), real = THREE.MathUtils.smoothstep(sun.height, -7, 7), day = this.asNow ? real : Math.max(real, THREE.MathUtils.smoothstep(map.getZoom(), 8, 10.5));
    const low = Math.exp(-((sun.height - 1) ** 2) / 40) * (day - real < 0.1 ? 1 : 0), holo = this.mode === 'hologram', close = map.getZoom() > 13.2;
    for (const id of ['satellite', 'aerial']) {
      map.setPaintProperty(id, 'raster-brightness-max', 0.4 + 0.6 * day);
      map.setPaintProperty(id, 'raster-saturation', -0.35 * (1 - day));
      map.setLayoutProperty(id, 'visibility', holo ? 'none' : 'visible');
    }
    map.setPaintProperty('lights', 'raster-opacity', holo ? 0 : ['interpolate', ['linear'], ['zoom'], 9, 0.95 * (1 - day), 13, 0.4 * (1 - day)]);
    // Where the only photo is 10 metres a pixel, water and roads from the map keep the ground sharp
    const sharpen = !holo && this.coarse && close && !this.city.replacesGround;
    map.setLayoutProperty('shade', 'visibility', holo ? 'visible' : 'none');
    for (const id of ['water', 'roads']) map.setLayoutProperty(id, 'visibility', holo || sharpen ? 'visible' : 'none');
    map.setPaintProperty('water', 'fill-color', holo ? '#04202e' : mix('#0a1620', '#3a5a66', day));
    map.setPaintProperty('water', 'fill-outline-color', holo ? '#2d8fb5' : mix('#0a1620', '#3a5a66', day));
    map.setPaintProperty('roads', 'line-color', holo ? ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#9be7ff', '#2f8fb3'] : mix('#2b2f36', '#8b8d8c', day));
    map.setLight(holo ? { anchor: 'map', color: '#ffffff', intensity: 0.35, position: [1.2, 210, 40] } : { anchor: 'map', color: mix(mix('#b9c4d6', '#ffffff', day), '#ffb37a', low * 0.6), intensity: 0.22 + 0.3 * day, position: [1.5, sun.bearing, Math.min(Math.max(90 - sun.height, 10), 82)] });
    map.setSky(holo ? { 'sky-color': '#02060b', 'horizon-color': '#0a2a3a', 'fog-color': '#04121a', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.85, 'atmosphere-blend': 0 }
      : { 'sky-color': mix('#02040a', '#4f8fd0', day), 'horizon-color': mix(mix('#0a1424', '#c9ddec', day), '#ff9a5c', low * 0.65), 'fog-color': mix(mix('#060c16', '#bdd2e2', day), '#d98a5e', low * 0.4), 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.9, 'atmosphere-blend': 0 });
    this.city.light(day, sun.bearing, sun.height, mix('#ffffff', '#ffb37a', low * 0.7));
    this.dressBuildings(day);
  }

  private night = 1;
  private dressBuildings(day = this.night): void {
    const map = this.map;
    if (!map?.getLayer('buildings')) return;
    this.night = day;
    const holo = this.mode === 'hologram', stand = THREE.MathUtils.smoothstep(map.getPitch(), 12, 38); // from straight above, the photo shows roofs better
    map.setPaintProperty('buildings', 'fill-extrusion-opacity', holo ? 0.5 : this.city.replacesBuildings ? 0 : map.getZoom() > NEAR ? 0.94 : 0.94 * stand);
    map.setPaintProperty('buildings', 'fill-extrusion-color', holo ? '#2fb6e6' : ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, mix('#4a4a4c', '#bdb6ac', day), 60, mix('#5a5c60', '#c9ccd0', day), 200, mix('#6d7278', '#d9e0e6', day)]);
  }

  private tick = (): void => {
    if (!this.active) return;
    this.frame = requestAnimationFrame(this.tick);
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    if (this.circling && !this.flying && this.map) this.map.setBearing(this.map.getBearing() + dt * 2);
  };

  /** Where the held object is on screen. */
  spot(): { x: number; y: number } | null {
    if (!this.focused || !this.map || this.flying && this.map.getZoom() < 8) return null;
    const p = this.map.project([this.focused.lng, this.focused.lat]);
    return { x: p.x, y: p.y };
  }

  read(): { lat: number; lng: number; km: number; bearing: number; pitch: number; ground: number | null; zoom: number } | null {
    if (!this.map) return null;
    const c = this.map.getCenter(), zoom = this.map.getZoom(), pitch = this.map.getPitch();
    return { lat: c.lat, lng: c.lng, zoom, pitch, bearing: (this.map.getBearing() + 360) % 360, ground: this.map.queryTerrainElevation(c), km: (metresPerPixel(c.lat, zoom) * this.el.clientHeight * 1.5 * Math.cos((pitch * Math.PI) / 180)) / 1000 };
  }
}
