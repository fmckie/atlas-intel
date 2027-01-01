// ============================================================================
// Atlas Intel — Aircraft, ships, fires and earthquakes on the globe
// Drawn on the graphics card, so thousands move smoothly. Aircraft and ships
// are drawn to shape and point the way they are travelling.
// ============================================================================

import * as THREE from 'three';
import type { MapMarker } from '@/types/index';
import { headingVector, toVector } from './geo';
import { craftColor, craftOf, CRAFT_NAMES, GRID, ICON_NAMES, iconOf, sheet } from './symbols';

type Shaped = 'flight' | 'vessel';
export type Dots = 'navy' | 'chokepoint' | 'camera' | 'cyber' | 'fire' | 'earthquake' | 'port' | 'site' | 'conflict' | 'gps-jam' | 'power' | 'displaced' | 'volcano' | 'launch' | 'airspace';
export type DrawnKind = Shaped | Dots;
export const DRAWN_KINDS: readonly string[] = ['flight', 'vessel', 'fire', 'earthquake', 'conflict', 'port', 'site', 'gps-jam', 'power', 'displaced', 'volcano', 'launch', 'airspace', 'navy', 'chokepoint', 'camera', 'cyber'];
const perKind = <T>(make: () => T) => Object.fromEntries(DRAWN_KINDS.map((k) => [k, make()])) as Record<DrawnKind, T>;

const SHAPE_VERTEX = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iFwd; attribute vec3 iColor; attribute float iSize; attribute vec2 iCell;
  uniform float px; uniform float perPixel; uniform float grow; uniform float ground;
  varying vec3 vC; varying float vA; varying vec2 vUv_; varying float vPx;
  void main() {
    vec3 up = normalize(iPos); vec3 right = cross(iFwd, up);
    vec3 at = mix(iPos, up * 100.02, ground);
    float dist = distance(cameraPosition, iPos);
    vPx = iSize * px; float k = vPx * perPixel * dist * grow;
    vec3 w = at + (right * position.x + iFwd * position.y) * k;
    vC = iColor; vUv_ = (iCell + vec2(position.x + 0.5, 0.5 - position.y)) / ${GRID}.0;
    vA = smoothstep(0.02, 0.22, dot(up, normalize(cameraPosition - iPos)));
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;
const SHAPE_FRAGMENT = /* glsl */ `
  uniform float shadow; uniform sampler2D art; varying vec3 vC; varying float vA; varying vec2 vUv_; varying float vPx;
  void main() {
    vec4 t = texture2D(art, vUv_);
    float solid = mix(smoothstep(0.1, 0.42, t.a), t.a, smoothstep(9.0, 22.0, vPx)); // thicken thin wings when tiny
    if (solid < 0.02) discard;
    vec3 c = vC * mix(1.0, 0.3 + 0.85 * t.r / max(t.a, 0.02), smoothstep(7.0, 18.0, vPx));
    gl_FragColor = mix(vec4(c, solid * vA), vec4(0.0, 0.0, 0.0, solid * vA * 0.42), shadow);
  }`;

const DOT_VERTEX = /* glsl */ `
  attribute float iSize; attribute float iPhase; attribute vec3 iColor; attribute vec2 iCell; uniform float px; uniform float dpr;
  varying float vA; varying float vP; varying vec3 vC; varying vec2 vCell; varying float vPx;
  void main() {
    vec3 up = normalize(position);
    vA = smoothstep(0.02, 0.25, dot(up, normalize(cameraPosition - position))); vP = iPhase; vC = iColor; vCell = iCell;
    vPx = iSize * px; gl_PointSize = vPx * dpr;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }`;
const FIRE_FRAGMENT = /* glsl */ `
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
    float core = exp(-r * r * 26.0); float glow = exp(-r * r * 5.0);
    gl_FragColor = vec4(vec3(1.0, 0.32, 0.05) * glow + vec3(1.0, 0.75, 0.4) * core, (glow * 0.55 + core) * vA);
  }`;
const QUAKE_FRAGMENT = /* glsl */ `
  uniform float time; varying float vA; varying float vP;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
    float t = fract(time / 2.4 + vP);
    float ring = smoothstep(0.07, 0.0, abs(r - t * 0.92)) * (1.0 - t);
    float dot_ = 1.0 - smoothstep(0.13, 0.18, r);
    gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.85, 0.7), dot_), max(ring, dot_) * vA);
  }`;

// From far away a symbol is a plain coloured dot. Closer in, it opens up into an icon on a dark badge. The soft patch is GPS interference
const SYMBOL_FRAGMENT = /* glsl */ `
  uniform sampler2D art; uniform float soft; varying float vA; varying vec3 vC; varying vec2 vCell; varying float vPx;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
    if (soft > 0.5) { gl_FragColor = vec4(vC, 0.42 * (1.0 - r * r) * vA); return; }
    float open = smoothstep(9.0, 14.0, vPx), edge = 2.0 / max(vPx, 2.0);
    float ink = texture2D(art, (vCell + 0.5 + (gl_PointCoord - 0.5) * 1.42) / ${GRID}.0).a * step(r, 0.84);
    float rim = smoothstep(0.86 - edge, 0.86, r);
    vec4 badge = vec4(mix(vec3(0.016, 0.035, 0.06), vC, max(ink, rim)), mix(0.86, 1.0, max(ink, rim)));
    vec4 dot_ = vec4(mix(vC, vec3(0.02, 0.03, 0.05), smoothstep(0.62, 0.82, r)), 1.0);
    vec4 c = mix(dot_, badge, open);
    gl_FragColor = vec4(c.rgb, c.a * vA * (1.0 - smoothstep(1.0 - edge, 1.0, r)));
  }`;

/** One sheet of drawings, shared by every layer that needs it. */
const sheets: Partial<Record<'icons' | 'craft', THREE.Texture>> = {};
export function art(of: 'icons' | 'craft'): THREE.Texture {
  return (sheets[of] ??= Object.assign(new THREE.CanvasTexture(sheet(of)), { flipY: false, anisotropy: 4, premultiplyAlpha: true, minFilter: THREE.LinearMipmapLinearFilter }));
}
export const cell = (of: 'icons' | 'craft', name: string): [number, number] => { const i = Math.max((of === 'icons' ? ICON_NAMES : CRAFT_NAMES).indexOf(name), 0); return [i % GRID, Math.floor(i / GRID)]; };

const FUEL_COLORS: Record<string, string> = { Nuclear: '#c4ff4d', Coal: '#9a8f86', Gas: '#ffb35c', Oil: '#e0764a', Hydro: '#4db8ff', Solar: '#ffe45c', Wind: '#8ff0d2' };
const SITE_COLORS: Record<string, string> = { Refinery: '#ff9a3d', Mine: '#c79bff', 'Power station': '#ffe45c', Factory: '#7de0b0' };

/** Size and colour of one symbol. */
export function look(kind: Dots, d: Record<string, unknown>): [number, string] {
  switch (kind) {
    case 'fire': return [0.8 + Math.min(num(d.frp), 300) / 220, '#ffffff'];
    case 'earthquake': return [0.35 + Math.pow(Math.max(num(d.magnitude), 0) / 6, 2) * 1.5, '#ffffff'];
    case 'conflict': return [0.7 + Math.min(Math.sqrt(num(d.deaths)), 12) / 7, '#ff3b4e'];
    case 'port': {
      const share = num(d.ships_year_ago) >= 20 ? num(d.ships) / num(d.ships_year_ago) : 1;
      return [0.6 + Math.min(Math.sqrt(num(d.ships)), 40) / 32, share < 0.5 ? '#ff7a3d' : '#58b7ff'];
    }
    case 'power': return [0.6 + Math.min(num(d.mw), 8000) / 6500, FUEL_COLORS[String(d.fuel)] ?? '#c9d1d9'];
    case 'displaced': return [0.6 + Math.min(Math.sqrt(num(d.people)), 450) / 170, d.cause === 'Conflict' ? '#ff9ec2' : '#9fd6ff'];
    case 'navy': return [1.5, '#ffffff'];
    case 'chokepoint': return [1.6, d.status === 'normal' ? '#5fd4ff' : '#ffb347'];
    case 'camera': return [0.75, '#7dffb0'];
    case 'cyber': return [0.8, '#ff8ad8'];
    case 'volcano': return [1.25, '#ff5a1f'];
    case 'launch': return [1.1, '#ffffff'];
    case 'airspace': return [1, d.kind === 'US flight restriction' ? '#ff7ad9' : '#ffd166'];
    case 'site': return [0.85, SITE_COLORS[String(d.kind)] ?? '#ffffff'];
    default: return [0.7 + Math.min(num(d.affected), 60) / 60, '#ff4fd8'];
  }
}

const num = (v: unknown) => (typeof v === 'number' ? v : 0);

export class ObjectLayer {
  private items = perKind<MapMarker[]>(() => []);
  private spots = perKind<THREE.Vector3[]>(() => []);
  private meshes = {} as Record<DrawnKind, THREE.Mesh[] | THREE.Points[]>;
  private opacity = perKind(() => 1);
  private selected: string | null = null;

  constructor(private scene: THREE.Scene) {}

  setMarkers(markers: MapMarker[]): void {
    for (const kind of DRAWN_KINDS as DrawnKind[]) {
      const list = markers.filter((m) => m.kind === kind);
      const before = this.items[kind];
      if (list.length === before.length && list.every((m, i) => m.data === before[i].data)) continue;
      this.items[kind] = list;
      this.spots[kind] = list.map((m) => toVector(m.lat, m.lng, ObjectLayer.heightKm(m)));
      this.build(kind);
    }
  }

  static heightKm(m: MapMarker): number {
    return m.kind === 'flight' ? Math.max(num(m.data?.alt) / 1000, 0.15) : 0.15;
  }

  /** Hide one object while its detailed model is on screen. */
  select(id: string | null): void {
    this.selected = id;
    this.build('flight');
    this.build('vessel');
  }

  private build(kind: DrawnKind): void {
    for (const old of this.meshes[kind] ?? []) {
      this.scene.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
    this.meshes[kind] = kind === 'flight' || kind === 'vessel' ? this.buildShapes(kind) : this.buildDots(kind);
    this.meshes[kind].forEach((m) => this.scene.add(m));
  }

  private buildShapes(kind: Shaped): THREE.Mesh[] {
    const list = this.items[kind];
    const pos = new Float32Array(list.length * 3), fwd = pos.slice(), col = pos.slice(), size = new Float32Array(list.length), cells = new Float32Array(list.length * 2);
    const color = new THREE.Color();
    list.forEach((m, i) => {
      const d = m.data ?? {}, craft = craftOf(kind, d);
      this.spots[kind][i].toArray(pos, i * 3);
      headingVector(m.lat, m.lng, num(d.heading)).toArray(fwd, i * 3);
      color.set(craftColor(kind, d)).toArray(col, i * 3);
      cells.set(cell('craft', craft), i * 2);
      size[i] = m.id === this.selected ? 0 : kind === 'flight' ? (d.on_ground ? 0.65 : craft === 'heavy' ? 1.25 : craft === 'airliner' ? 1.05 : 0.85) : 0.85 + Math.min(num(d.length), 300) / 320;
    });
    return [1, 0].map((shadow) => {
      const g = new THREE.InstancedBufferGeometry();
      const flat = new THREE.PlaneGeometry(1, 1);
      g.index = flat.index;
      g.setAttribute('position', flat.getAttribute('position'));
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
      g.setAttribute('iFwd', new THREE.InstancedBufferAttribute(fwd, 3));
      g.setAttribute('iColor', new THREE.InstancedBufferAttribute(col, 3));
      g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 1));
      g.setAttribute('iCell', new THREE.InstancedBufferAttribute(cells, 2));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
        vertexShader: SHAPE_VERTEX, fragmentShader: SHAPE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { px: { value: 8 }, perPixel: { value: 0.001 }, grow: { value: shadow ? 1.08 : 1 }, ground: { value: shadow }, shadow: { value: shadow }, art: { value: art('craft') } },
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = shadow ? 4 : 6;
      return mesh;
    });
  }

  private buildDots(kind: Dots): THREE.Points[] {
    const list = this.items[kind];
    const g = new THREE.BufferGeometry().setFromPoints(this.spots[kind]);
    const looks = list.map((m) => look(kind, m.data ?? {})), glow = kind === 'fire' || kind === 'earthquake';
    g.setAttribute('iSize', new THREE.Float32BufferAttribute(looks.map(([size]) => size), 1));
    g.setAttribute('iColor', new THREE.Float32BufferAttribute(looks.flatMap(([, color]) => new THREE.Color(color).toArray()), 3));
    g.setAttribute('iCell', new THREE.Float32BufferAttribute(list.flatMap((m) => cell('icons', iconOf(kind, m.data ?? {}))), 2));
    g.setAttribute('iPhase', new THREE.Float32BufferAttribute(list.map((_, i) => (i * 0.618) % 1), 1));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: DOT_VERTEX, fragmentShader: kind === 'fire' ? FIRE_FRAGMENT : kind === 'earthquake' ? QUAKE_FRAGMENT : SYMBOL_FRAGMENT,
      transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { px: { value: 12 }, dpr: { value: 1 }, time: { value: 0 }, art: { value: art('icons') }, soft: { value: kind === 'gps-jam' ? 1 : 0 } },
    }));
    points.frustumCulled = false;
    points.renderOrder = kind === 'gps-jam' ? 4 : kind === 'port' || kind === 'site' || kind === 'power' ? 4.5 : 5;
    return [points];
  }

  update(camera: THREE.PerspectiveCamera, height: number, dpr: number): void {
    const above = Math.max(camera.position.length() / 100 - 1, 0.001);
    const close = 1 - THREE.MathUtils.smoothstep(Math.log10(above), -2, 0.3);
    const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    const px: Record<DrawnKind, number> = { flight: 5 + 31 * close, vessel: 6 + 34 * close, fire: 6.5 + 32 * close, earthquake: 34 + 60 * close,
      conflict: 3.6 + 22 * close, port: 3.2 + 22 * close, site: 3.6 + 24 * close, 'gps-jam': 16 + 60 * close,
      power: 5 + 19 * close, displaced: 3.8 + 22 * close, volcano: 13 + 12 * close, launch: 15 + 12 * close, airspace: 15 + 12 * close, navy: 14 + 14 * close, chokepoint: 13 + 14 * close, camera: 3.5 + 20 * close, cyber: 5 + 20 * close };
    for (const kind of Object.keys(this.meshes) as DrawnKind[]) {
      for (const mesh of this.meshes[kind]) {
        const u = (mesh.material as THREE.ShaderMaterial).uniforms;
        u.px.value = px[kind] * this.opacity[kind];
        if (u.perPixel) u.perPixel.value = perPixel;
        if (u.dpr) u.dpr.value = dpr;
        if (u.time) u.time.value = performance.now() / 1000;
        mesh.visible = this.opacity[kind] > 0.01;
      }
    }
  }

  /** Grow a kind of object in or out: 0 hides it. Used by the walkthrough. */
  reveal(kind: DrawnKind, amount: number): void {
    this.opacity[kind] = amount;
  }

  /** The object nearest to a point on screen, if one is close enough to click. */
  pick(x: number, y: number, camera: THREE.PerspectiveCamera, width: number, height: number, reach = 13): MapMarker | null {
    let best: MapMarker | null = null, nearest = reach;
    const p = new THREE.Vector3(), eye = camera.position;
    for (const kind of DRAWN_KINDS as DrawnKind[]) {
      if (this.opacity[kind] < 0.5) continue;
      this.spots[kind].forEach((spot, i) => {
        if (spot.x * (eye.x - spot.x) + spot.y * (eye.y - spot.y) + spot.z * (eye.z - spot.z) <= 0) return; // far side
        p.copy(spot).project(camera);
        if (p.z > 1) return;
        const d = Math.hypot(((p.x + 1) / 2) * width - x, ((1 - p.y) / 2) * height - y);
        if (d < nearest) { nearest = d; best = this.items[kind][i]; }
      });
    }
    return best;
  }

  all(kind: DrawnKind): MapMarker[] {
    return this.items[kind];
  }
}
