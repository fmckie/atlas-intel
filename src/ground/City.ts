// ============================================================================
// Atlas Intel — City: real buildings and moving traffic, close to the ground
// Where a city publishes a 3D model, that's what you see. Elsewhere, buildings
// are raised from OpenStreetMap, low where no height is recorded. Where open aerial
// photos are sharp enough, every roof shows its own photo. Nothing is invented:
// walls with no photo stay plain, with a line every 3 metres to show scale.
// ============================================================================

import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GLMap } from 'maplibre-gl';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TilesRenderer, WGS84_ELLIPSOID } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin } from '3d-tiles-renderer/three/plugins';
import { countryAt } from '@/utils/places';
import { groundAt, groundReady } from './heights';
import type { Vehicle } from './Traffic';

interface Model { id: string; url: string; by: string; whole?: boolean; photos: boolean } // whole: has its own streets and trees, so it replaces the ground
const HELSINKI: Model = { id: 'helsinki', url: 'https://kartta.hel.fi/3d/mesh/Helsinki_2024/tileset.json', by: 'City of Helsinki, 2024 (CC BY 4.0), built from aerial photos', whole: true, photos: true };
const SWISS: Model = { id: 'swiss', url: 'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json', by: 'swisstopo', photos: false };
const PLATEAU = 'Project PLATEAU, MLIT Japan (CC BY 4.0), photographed walls and roofs';

const REACH = 1100; // metres around the middle of the view that get close-up buildings
const MOVE = 260; // rebuild after moving this far
export const NEAR = 14.6; // the zoom where the city takes over
const TILE = 256, SHEET = 16; // the roof photo is 16 by 16 map tiles
const SIZE: Record<string, [number, number, number]> = { Bus: [11.5, 2.6, 4.2], Coach: [12.5, 2.6, 3.7], Tram: [32, 2.6, 3.6], Train: [48, 3, 4], Underground: [48, 2.9, 3.6], Ferry: [38, 10, 8], Funicular: [12, 2.6, 3.6], 'Cable car': [5, 3, 3] };
const COLOR: Record<string, string> = { Bus: '#ffb347', Coach: '#c8a2ff', Tram: '#7dffb0', Train: '#5fd4ff', Underground: '#9db4ff', Ferry: '#ffffff', Funicular: '#7dffb0', 'Cable car': '#ffffff' };

const COMMON = /* glsl */ `
  uniform sampler2D roof; uniform vec4 roofBox; uniform float hasRoof; uniform vec3 sunTo; uniform float day; uniform vec3 sunTint;
  varying vec3 vAt; varying vec3 vTint;
  void main() {
    vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
    if (dot(n, cameraPosition - vAt) < 0.0) n = -n;
    float up = smoothstep(0.3, 0.55, n.z);
    vec2 uv = (vAt.xy - roofBox.xy) / roofBox.zw;
    float on = hasRoof * step(0.001, uv.x) * step(uv.x, 0.999) * step(0.001, uv.y) * step(uv.y, 0.999);
    vec3 wall = vTint, top = vTint * vec3(0.78, 0.79, 0.82);
    float fade = 1.0 - smoothstep(0.25, 0.9, fwidth(vAt.z) / 3.0 * 2.0);
    float storey = smoothstep(0.1, 0.03, abs(fract(vAt.z / 3.0) - 0.5) - 0.0) * fade;
    wall *= 1.0 - 0.16 * storey;
    vec3 photo = texture2D(roof, uv).rgb;
    float sun = max(dot(n, sunTo), 0.0);
    vec3 lit = vec3(0.52, 0.56, 0.63) + sunTint * sun * 0.62;
    vec3 c = mix(wall * lit, mix(top * lit, photo * (0.86 + 0.2 * sun), on), up);
    gl_FragColor = vec4(c * mix(0.34, 1.0, day), 1.0);
    #include <colorspace_fragment>
  }`;

/** Model photos can be far sharper than a screen can show, and a few dozen would fill the memory. Shrink each as it arrives. */
const SHARP = 512;
const shrink = () => ({ // one for each model, because a plugin can't be shared
  name: 'SHRINK_PHOTOS',
  async processTileModel(scene: THREE.Object3D): Promise<void> {
    const maps = new Set<THREE.Texture>(), jobs: Promise<void>[] = [];
    scene.traverse((o) => { for (const m of [(o as THREE.Mesh).material].flat()) { const map = (m as THREE.MeshStandardMaterial | undefined)?.map; if (map) maps.add(map); } });
    for (const map of maps) {
      const image = map.image as ImageBitmap | HTMLImageElement, k = SHARP / Math.max(image.width, image.height);
      if (k < 1) jobs.push(createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(image.width * k)), resizeHeight: Math.max(1, Math.round(image.height * k)), resizeQuality: 'medium' }).then((small) => { (image as ImageBitmap).close?.(); map.image = small; map.needsUpdate = true; }));
    }
    await Promise.all(jobs);
  },
});

export class City implements CustomLayerInterface {
  readonly id = 'city';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  on = false;
  by: string | null = null; // who made the 3D model on screen
  roofs = false; // whether roofs are showing photos
  onChange: () => void = () => undefined;
  private map!: GLMap;
  private gl!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private frame: THREE.Matrix4 | null = null; // scene metres to the map's own coordinates
  private anchor = { lat: 0, lng: 0, x: 0, y: 0, s: 1 };
  private uniforms = { roof: { value: null as THREE.Texture | null }, roofBox: { value: new THREE.Vector4(0, 0, 1, 1) }, hasRoof: { value: 0 }, sunTo: { value: new THREE.Vector3(0.4, -0.5, 0.75) }, day: { value: 1 }, sunTint: { value: new THREE.Color('#ffffff') } };
  private facade = new THREE.ShaderMaterial({ uniforms: this.uniforms, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, vertexShader: 'attribute vec3 tint; varying vec3 vAt; varying vec3 vTint; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; vTint = tint; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: COMMON });
  private model = new THREE.ShaderMaterial({ uniforms: this.uniforms, side: THREE.DoubleSide, vertexShader: 'varying vec3 vAt; varying vec3 vTint; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; vTint = vec3(0.55, 0.48, 0.38); gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: COMMON });
  private block: THREE.Mesh | null = null;
  private middle = { lat: 999, lng: 999 };
  private asked = 0;
  private later = 0;
  private models = new Map<string, { tiles: TilesRenderer; info: Model; lift: number[]; raised: number }>();
  private draco: DRACOLoader | null = null;
  private japan: { url: string; box: number[] }[] | null = null;
  private vehicles: Vehicle[] = [];
  private bodies: THREE.InstancedMesh[] = [];
  private seen: { v: Vehicle; at: THREE.Vector3 }[] = [];
  private whole = false;
  private failed = new Set<string>(); // models that wouldn't open, so OpenStreetMap buildings are used instead

  onAdd(map: GLMap, gl: WebGL2RenderingContext | WebGLRenderingContext): void {
    this.map = map;
    this.gl = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    this.gl.autoClear = false;
    this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = true;
    // A body in the line's colour, a dark band of windows, and a dark front, so you can see which way it's going
    const part = (w: number, l: number, h: number, z: number, y: number, dark: number) => {
      const g = new THREE.BoxGeometry(w, l, h).translate(0, y, z + h / 2), n = g.getAttribute('normal'), c: number[] = [];
      for (let i = 0; i < n.count; i++) { const v = dark * (n.getZ(i) > 0.5 ? 1 : Math.abs(n.getX(i)) > 0.5 ? 0.74 : 0.6); c.push(v, v, v); }
      return g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    };
    const body = mergeGeometries([part(1, 1, 0.94, 0.03, 0, 1), part(1.03, 0.9, 0.26, 0.5, 0, 0.12), part(0.9, 0.03, 0.4, 0.42, 0.5, 0.1), part(0.72, 0.8, 0.07, 0.96, 0, 0.8)]);
    // The second copy shows, faintly, the vehicles that are behind a building or underground
    for (const hidden of [false, true]) {
      const mesh = new THREE.InstancedMesh(body, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: hidden, opacity: hidden ? 0.45 : 1, depthWrite: !hidden, depthFunc: hidden ? THREE.GreaterDepth : THREE.LessEqualDepth }), 1500);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = hidden ? 2 : 3;
      mesh.setColorAt(0, new THREE.Color());
      this.bodies.push(mesh);
      this.scene.add(mesh);
    }
  }

  light(day: number, bearing: number, height: number, tint: string): void {
    const h = (Math.max(height, 14) * Math.PI) / 180, b = (bearing * Math.PI) / 180;
    this.uniforms.sunTo.value.set(Math.sin(b) * Math.cos(h), Math.cos(b) * Math.cos(h), Math.sin(h));
    this.uniforms.day.value = day;
    this.uniforms.sunTint.value.set(tint);
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m?.userData?.photo) m.color.setScalar(0.34 + 0.66 * day); });
  }

  // --- Where things are ---------------------------------------------------------------

  private setAnchor(lat: number, lng: number): void {
    const m = MercatorCoordinate.fromLngLat({ lng, lat }, 0), s = m.meterInMercatorCoordinateUnits();
    this.anchor = { lat, lng, x: m.x, y: m.y, s };
    this.frame = new THREE.Matrix4().makeTranslation(m.x, m.y, 0).multiply(new THREE.Matrix4().makeScale(s, -s, s));
    for (const k of this.models.values()) this.place(k.tiles, k.raised);
  }

  private local(lat: number, lng: number): [number, number] {
    const n = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
    return [((lng + 180) / 360 - this.anchor.x) / this.anchor.s, (this.anchor.y - n) / this.anchor.s];
  }

  private place(tiles: TilesRenderer, raised: number): void {
    const m = WGS84_ELLIPSOID.getEastNorthUpFrame((this.anchor.lat * Math.PI) / 180, (this.anchor.lng * Math.PI) / 180, 0, new THREE.Matrix4()).invert();
    tiles.group.matrixAutoUpdate = false;
    tiles.group.matrix.makeTranslation(0, 0, raised).multiply(m);
    tiles.group.updateMatrixWorld(true);
  }

  // --- Buildings ------------------------------------------------------------------------

  /** Called whenever the view settles. Works out what this place has, and builds it. */
  async settle(on: boolean): Promise<void> {
    window.clearTimeout(this.later);
    const c = this.map.getCenter(), close = on && this.map.getZoom() > NEAR;
    if (close !== this.on) { this.on = close; if (!close) { this.middle = { lat: 999, lng: 999 }; this.leave(); } }
    if (!close) return;
    const moved = Math.hypot((c.lat - this.middle.lat) * 110_540, (c.lng - this.middle.lng) * 111_320 * Math.cos((c.lat * Math.PI) / 180));
    if (moved < MOVE) return;
    const me = ++this.asked;
    if (!this.frame || Math.hypot((c.lat - this.anchor.lat) * 110_540, (c.lng - this.anchor.lng) * 75_000) > 6000) this.setAnchor(c.lat, c.lng);
    this.middle = { lat: c.lat, lng: c.lng };
    const [all] = await Promise.all([this.modelsAt(c.lat, c.lng), groundReady(c.lat, c.lng, REACH + 300)]), wanted = all.filter((m) => !this.failed.has(m.id));
    if (me !== this.asked || !this.on) return;
    this.showModels(wanted);
    void this.photographRoofs(c.lat, c.lng, me);
    if (wanted.length) { this.clearBlock(); this.onChange(); } else this.build(me, 0);
  }

  private async modelsAt(lat: number, lng: number): Promise<Model[]> {
    if (lat > 60.126 && lat < 60.298 && lng > 24.83 && lng < 25.25) return [HELSINKI];
    if (lng > 122 && lng < 146 && lat > 24 && lat < 46) {
      this.japan ??= (await fetch('/japan3d.json').then((r) => r.json()).catch(() => [])) as { url: string; box: number[] }[];
      const d = 0.006;
      return this.japan.filter(({ box: [w, s, e, n] }) => lng > w - d && lng < e + d && lat > s - d && lat < n + d).sort((a, b) => Math.hypot((a.box[0] + a.box[2]) / 2 - lng, (a.box[1] + a.box[3]) / 2 - lat) - Math.hypot((b.box[0] + b.box[2]) / 2 - lng, (b.box[1] + b.box[3]) / 2 - lat)).slice(0, 5).map((a) => ({ id: a.url, url: a.url, by: PLATEAU, photos: true }));
    }
    if (lng > 5.9 && lng < 10.6 && lat > 45.7 && lat < 47.9 && (await countryAt(lat, lng)) === 'Switzerland') return [SWISS];
    return [];
  }

  private showModels(wanted: Model[]): void {
    for (const [id, k] of this.models) if (!wanted.some((w) => w.id === id)) { this.scene.remove(k.tiles.group); k.tiles.dispose(); this.models.delete(id); }
    for (const info of wanted) {
      if (this.models.has(info.id)) continue;
      if (!this.draco) { this.draco = new DRACOLoader(); this.draco.setDecoderPath('/draco/'); }
      const tiles = new TilesRenderer(info.url), entry = { tiles, info, lift: [] as number[], raised: 0 };
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: this.draco, rtc: true }));
      tiles.registerPlugin(shrink());
      tiles.errorTarget = info.whole ? 14 : info.photos ? 34 : 16; // higher means less detail far away
      // Japan's upper levels hold only the biggest towers, so go straight to the full set, nearest first, and show each piece as it arrives
      if (info.by === PLATEAU) { tiles.loadAncestors = false; tiles.loadSiblings = false; }
      tiles.lruCache.maxBytesSize = 700e6;
      tiles.lruCache.minBytesSize = 450e6;
      tiles.addEventListener('load-model', (e) => { this.dress(e.scene as THREE.Object3D, !!info.whole); this.level(entry, e.scene as THREE.Object3D); this.map.triggerRepaint(); });
      tiles.addEventListener('load-error', (e) => {
        if ((e as unknown as { tile: unknown }).tile) return; // one missing piece is fine. This is the whole model
        this.failed.add(info.id);
        this.middle = { lat: 999, lng: 999 };
        void this.settle(true);
      });
      tiles.addEventListener('needs-update', () => this.map.triggerRepaint());
      tiles.setCamera(this.camera);
      this.place(tiles, 0);
      this.scene.add(tiles.group);
      this.models.set(info.id, entry);
    }
    this.by = wanted[0]?.by ?? null;
    this.whole = !!wanted[0]?.whole;
    if (this.whole !== !this.map.getTerrain()) this.map.setTerrain(this.whole ? null : { source: 'height', exaggeration: 1 });
  }

  /** Photographed parts keep their photo. Plain parts get the same walls and roofs as everywhere else. */
  private dress(scene: THREE.Object3D, whole: boolean): void {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Helsinki's model has a plain sheet under the photographed one, which pokes through it. Without it, water shows the map's own colour
      if (whole && !(mesh.material as THREE.MeshStandardMaterial).map) { mesh.visible = false; return; }
      const swap = (m: THREE.Material) => {
        const map = (m as THREE.MeshStandardMaterial).map;
        if (!map) return this.model;
        map.anisotropy = 4;
        const photo = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
        photo.userData.photo = true;
        photo.color.setScalar(0.34 + 0.66 * this.uniforms.day.value);
        return photo;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  }

  /** Models measure height from a smooth model of the Earth, and maps from the sea. Compare the foot of the buildings with the ground to line them up. */
  private level(k: { tiles: TilesRenderer; info: Model; lift: number[]; raised: number }, scene: THREE.Object3D): void {
    if (k.lift.length > 1200) return;
    const lowest = new Map<string, [number, number, number]>(), p = new THREE.Vector3(), to = new THREE.Matrix4();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      to.multiplyMatrices(k.tiles.group.matrixWorld, mesh.matrixWorld);
      if (mesh.parent && this.under(mesh, k.tiles.group)) to.copy(mesh.matrixWorld);
      const at = mesh.geometry.getAttribute('position'), step = Math.max(1, Math.floor(at.count / 1500));
      for (let i = 0; i < at.count; i += step) { p.fromBufferAttribute(at, i).applyMatrix4(to); const key = `${Math.round(p.x / 40)},${Math.round(p.y / 40)}`, was = lowest.get(key); if (!was || p.z < was[2]) lowest.set(key, [p.x, p.y, p.z]); }
    });
    for (const [x, y, z] of lowest.values()) {
      if (Math.hypot(x, y) > 9000) continue;
      const { lat, lng } = this.globe(x, y), g = groundAt(lat, lng);
      if (g !== null) k.lift.push(g - (z - k.raised));
    }
    if (k.lift.length < 12) return;
    const sorted = [...k.lift].sort((a, b) => a - b), raised = sorted[Math.floor(sorted.length * (k.info.whole ? 0.5 : 0.8))]; // without streets in the model, many of the lowest points are roofs, which would sink it
    if (Math.abs(raised - k.raised) > 0.3) { k.raised = raised; this.place(k.tiles, raised); }
  }

  private under(o: THREE.Object3D, top: THREE.Object3D): boolean { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === top) return true; return false; }
  private globe(x: number, y: number): { lat: number; lng: number } { const a = this.anchor; return { lng: (a.x + x * a.s) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * (a.y - y * a.s)))) * 180) / Math.PI }; }

  private leave(): void {
    this.asked++;
    this.clearBlock();
    this.showModels([]);
    this.uniforms.hasRoof.value = 0;
    this.roofs = false;
    this.onChange();
  }

  private clearBlock(): void {
    if (this.block) { this.scene.remove(this.block); this.block.geometry.dispose(); this.block = null; }
    this.hideFlat(null);
  }

  /** The map draws simple blocks further out. Leave out the ones that are drawn in detail here. */
  private hideFlat(at: { lat: number; lng: number } | null): void {
    const base = ['!=', ['get', 'hide_3d'], true];
    this.map.setFilter('buildings', (at ? ['all', base, ['>', ['distance', { type: 'Point', coordinates: [at.lng, at.lat] }], REACH]] : base) as Parameters<GLMap['setFilter']>[1]);
  }

  get replacesGround(): boolean { return this.on && this.whole; }
  get replacesBuildings(): boolean { return this.on && this.models.size > 0; }

  /** Raise every OpenStreetMap building around here. Where nobody has recorded a height, the map data gives it a low one. */
  private build(me: number, tries: number): void {
    if (me !== this.asked || !this.on) return;
    const found = this.map.querySourceFeatures('osm', { sourceLayer: 'building', filter: ['!=', ['get', 'hide_3d'], true] });
    const [cx, cy] = this.local(this.middle.lat, this.middle.lng), at: number[] = [], tint: number[] = [], index: number[] = [], done = new Set<string>(), c = new THREE.Color();
    let count = 0;
    for (const f of found) {
      const g = f.geometry, parts = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      const tall = Number(f.properties.render_height ?? 6), low = Number(f.properties.render_min_height ?? 0);
      for (const rings of parts) {
        const first = this.local(rings[0][0][1], rings[0][0][0]), near = Math.hypot(first[0] - cx, first[1] - cy);
        if (near > REACH + 60 || tall <= low) continue;
        const key = `${rings[0][0]}|${rings[0].length}|${tall}`;
        if (done.has(key)) continue;
        done.add(key);
        const flat = rings.map((r) => { const v = r.map(([x, y]) => new THREE.Vector2(...this.local(y, x))); if (v.length > 1 && v[0].distanceTo(v[v.length - 1]) < 0.01) v.pop(); return v; }).filter((r) => r.length > 2);
        if (!flat.length) continue;
        if (THREE.ShapeUtils.isClockWise(flat[0])) flat[0].reverse();
        for (const hole of flat.slice(1)) if (!THREE.ShapeUtils.isClockWise(hole)) hole.reverse();
        const ground = groundAt(rings[0][0][1], rings[0][0][0]) ?? 0, top = ground + tall, foot = low ? ground + low : ground - 5;
        const own = String(f.properties.colour ?? ''), v = ((Math.abs(Math.sin(first[0] * 12.9898 + first[1] * 78.233)) * 43758.5453) % 1 - 0.5) * 0.09;
        c.set(/^#[0-9a-f]{6}$/i.test(own) ? own : tall > 70 ? '#a9b6c1' : '#c4b8a5');
        const shade = [c.r + v, c.g + v, c.b + v * 0.9], add = (x: number, y: number, z: number) => { at.push(x, y, z); tint.push(...shade); return at.length / 3 - 1; };
        const roof = flat.flat().map((p) => add(p.x, p.y, top));
        for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) index.push(roof[a], roof[b], roof[d]);
        for (const r of flat) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], n = add(p.x, p.y, foot); add(q.x, q.y, foot); add(q.x, q.y, top); add(p.x, p.y, top); index.push(n, n + 1, n + 2, n, n + 2, n + 3); }
        count++;
      }
    }
    // Map tiles can still be arriving, so look again a few times and keep the fullest answer
    if (count > ((this.block?.userData.count as number | undefined) ?? 0) * (this.block?.userData.me === me ? 1.02 : 0) && count) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
      g.setIndex(index);
      const mesh = new THREE.Mesh(g, this.facade);
      mesh.frustumCulled = false;
      mesh.userData = { count, me };
      if (this.block) { this.scene.remove(this.block); this.block.geometry.dispose(); }
      this.block = mesh;
      this.scene.add(mesh);
      this.hideFlat(this.middle);
      this.onChange();
      this.map.triggerRepaint();
    }
    if (tries < 5) this.later = window.setTimeout(() => this.build(me, tries + 1), 900 + tries * 900);
  }

  /** One large aerial photo of the area, laid over every roof in it. */
  private async photographRoofs(lat: number, lng: number, me: number): Promise<void> {
    const info = await fetch(`/api/intel/imagery?lat=${lat}&lng=${lng}`).then((r) => r.json()).catch(() => null) as { metres: number; closest: number } | null;
    if (me !== this.asked) return;
    if (!info || info.metres > 0.8) { this.uniforms.hasRoof.value = 0; this.roofs = false; this.onChange(); return; }
    const z = Math.min(18, info.closest), n = 2 ** z, x0 = Math.round(((lng + 180) / 360) * n) - SHEET / 2, y0 = Math.round(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n) - SHEET / 2;
    const canvas = new OffscreenCanvas(TILE * SHEET, TILE * SHEET), g = canvas.getContext('2d')!, jobs: [number, number][] = [];
    for (let i = 0; i < SHEET; i++) for (let j = 0; j < SHEET; j++) jobs.push([i, j]);
    jobs.sort((a, b) => Math.hypot(a[0] - 7.5, a[1] - 7.5) - Math.hypot(b[0] - 7.5, b[1] - 7.5));
    g.fillStyle = '#9a958c';
    g.fillRect(0, 0, canvas.width, canvas.height);
    let good = 0;
    await Promise.all(Array.from({ length: 10 }, async () => {
      for (let job = jobs.shift(); job && me === this.asked; job = jobs.shift()) {
        try { const r = await fetch(`/api/tiles/aerial/${z}/${x0 + job[0]}/${y0 + job[1]}`); if (!r.ok) continue; g.drawImage(await createImageBitmap(await r.blob()), job[0] * TILE, job[1] * TILE); good++; } catch { /* that square stays plain */ }
      }
    }));
    if (me !== this.asked || good < 40) return;
    const picture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement), old = this.uniforms.roof.value, a = this.anchor, side = SHEET / n / a.s;
    Object.assign(picture, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.uniforms.roof.value = picture;
    this.uniforms.roofBox.value.set((x0 / n - a.x) / a.s, (a.y - (y0 + SHEET) / n) / a.s, side, side);
    this.uniforms.hasRoof.value = 1;
    this.roofs = true;
    old?.dispose();
    this.onChange();
    this.map.triggerRepaint();
  }

  // --- Traffic ---------------------------------------------------------------------------

  setVehicles(list: Vehicle[]): void { this.vehicles = list; }

  private moveVehicles(): void {
    const now = Date.now() / 1000, zoom = this.map.getZoom(), a = this.anchor, mpp = (78271.517 * Math.cos((a.lat * Math.PI) / 180)) / 2 ** zoom, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1), c = new THREE.Color(), counts = [0, 0];
    this.seen = [];
    for (const v of this.vehicles) {
      if (now < v.start || now >= v.end) continue;
      const p = v.along((now - v.start) / (v.end - v.start)), [x, y] = this.local(p.lat, p.lng), [long, wide, tall] = SIZE[v.kind] ?? SIZE.Bus, below = v.kind === 'Underground';
      if (counts[1] >= 1500) break;
      const k = Math.max(1, ((long > 20 ? 22 : 15) * mpp) / long), z = (groundAt(p.lat, p.lng) ?? 0) + (this.whole ? 1.5 : 0.8) - (below ? 12 : 0);
      q.setFromAxisAngle(up, (-p.bearing * Math.PI) / 180);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(wide * Math.min(k, 2.6), long * k, tall * Math.min(k, 2.6)));
      c.set(v.color ?? COLOR[v.kind] ?? '#ffffff');
      for (const n of below ? [1] : [0, 1]) { this.bodies[n].setMatrixAt(counts[n], m); this.bodies[n].setColorAt(counts[n]++, c); }
      this.seen.push({ v, at: new THREE.Vector3(x, y, z + tall / 2) });
    }
    this.bodies.forEach((b, i) => { b.count = counts[i]; b.instanceMatrix.needsUpdate = true; if (b.instanceColor) b.instanceColor.needsUpdate = true; });
  }

  get moving(): number { return this.seen.length; }

  /** The vehicle nearest a point on screen. */
  pick(x: number, y: number): Vehicle | null {
    const w = this.map.getCanvas().clientWidth, h = this.map.getCanvas().clientHeight, p = new THREE.Vector3();
    let best: Vehicle | null = null, nearest = 16;
    for (const s of this.seen) { p.copy(s.at).applyMatrix4(this.camera.matrixWorldInverse).applyMatrix4(this.camera.projectionMatrix); if (p.z > 1) continue; const d = Math.hypot(((p.x + 1) / 2) * w - x, ((1 - p.y) / 2) * h - y); if (d < nearest) { nearest = d; best = s.v; } }
    return best;
  }

  // --- Drawing ---------------------------------------------------------------------------

  render(_gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    if (!this.on && !this.vehicles.length) return;
    if (!this.frame) { const c = this.map.getCenter(); this.setAnchor(c.lat, c.lng); }
    if (this.map.getZoom() < 13) return;
    // Find the camera in metres from the map's own view: it's the one point that every line of sight passes through
    const whole = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(this.frame!), eye = new THREE.Vector4(0, 0, 1, 0).applyMatrix4(whole.clone().invert());
    const b = (this.map.getBearing() * Math.PI) / 180, p = (this.map.getPitch() * Math.PI) / 180;
    const f = new THREE.Vector3(Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p)), r = new THREE.Vector3(Math.cos(b), -Math.sin(b), 0), u = r.clone().cross(f);
    const world = this.camera.matrixWorld.makeBasis(r, u, f.negate()).setPosition(eye.x / eye.w, eye.y / eye.w, eye.z / eye.w);
    this.camera.matrixWorldInverse.copy(world).invert();
    const full = whole.multiply(world);
    full.multiplyScalar(-1 / full.elements[11]);
    this.camera.projectionMatrix.copy(full);
    this.camera.projectionMatrixInverse.copy(full).invert();
    this.camera.position.setFromMatrixPosition(world);
    const canvas = this.map.getCanvas();
    if (this.on) for (const k of this.models.values()) { k.tiles.setResolution(this.camera, canvas.width, canvas.height); k.tiles.update(); }
    this.moveVehicles();
    this.gl.resetState();
    if (this.replacesGround) this.gl.clearDepth(); // the model has its own ground, so the flat map must not show through it
    this.gl.render(this.scene, this.camera);
    this.gl.resetState();
    if (this.seen.length || this.models.size) this.map.triggerRepaint();
  }
}
