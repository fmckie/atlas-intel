// ============================================================================
// Atlas Intel — Aircraft, ships, fires and earthquakes on the globe
// Drawn on the graphics card, so thousands move smoothly. Aircraft and ships
// are drawn to shape and point the way they are travelling.
// ============================================================================

import * as THREE from 'three';
import type { MapMarker } from '@/types/index';
import { headingVector, toVector } from './geo';

type Shaped = 'flight' | 'vessel';
export type Dots = 'navy' | 'chokepoint' | 'camera' | 'cyber' | 'fire' | 'earthquake' | 'port' | 'site' | 'conflict' | 'gps-jam' | 'power' | 'displaced' | 'volcano' | 'launch' | 'airspace';
export type DrawnKind = Shaped | Dots;
export const DRAWN_KINDS: readonly string[] = ['flight', 'vessel', 'fire', 'earthquake', 'conflict', 'port', 'site', 'gps-jam', 'power', 'displaced', 'volcano', 'launch', 'airspace', 'navy', 'chokepoint', 'camera', 'cyber'];
const perKind = <T>(make: () => T) => Object.fromEntries(DRAWN_KINDS.map((k) => [k, make()])) as Record<DrawnKind, T>;

export const HALF: Record<Shaped, [number, number][]> = {
  flight: [[0, .5], [.03, .46], [.045, .38], [.045, .15], [.47, -.11], [.47, -.17], [.045, -.05], [.036, -.31], [.18, -.42], [.18, -.47], [.02, -.44], [0, -.5]],
  vessel: [[0, .5], [.06, .38], [.105, .22], [.11, 0], [.11, -.42], [.085, -.5], [0, -.5]],
};

const SHAPE_VERTEX = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iFwd; attribute vec3 iColor; attribute float iSize;
  uniform float px; uniform float perPixel; uniform float grow; uniform float ground;
  varying vec3 vC; varying float vA; varying vec2 vL;
  void main() {
    vec3 up = normalize(iPos); vec3 right = cross(iFwd, up);
    vec3 at = mix(iPos, up * 100.02, ground);
    float dist = distance(cameraPosition, iPos);
    float k = iSize * px * perPixel * dist * grow;
    vec3 w = at + (right * position.x + iFwd * position.y) * k;
    vC = iColor; vL = position.xy;
    vA = smoothstep(0.02, 0.22, dot(up, normalize(cameraPosition - iPos)));
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;
const SHAPE_FRAGMENT = /* glsl */ `
  uniform float shadow; varying vec3 vC; varying float vA; varying vec2 vL;
  void main() {
    float body = 1.0 - smoothstep(0.0, 0.05, abs(vL.x));
    vec3 c = vC * (0.82 + 0.28 * body);
    gl_FragColor = mix(vec4(c, vA), vec4(0.0, 0.0, 0.0, vA * 0.45), shadow);
  }`;

const DOT_VERTEX = /* glsl */ `
  attribute float iSize; attribute float iPhase; attribute vec3 iColor; uniform float px; uniform float dpr;
  varying float vA; varying float vP; varying vec3 vC;
  void main() {
    vec3 up = normalize(position);
    vA = smoothstep(0.02, 0.25, dot(up, normalize(cameraPosition - position))); vP = iPhase; vC = iColor;
    gl_PointSize = iSize * px * dpr;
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

// Flat symbols: 0 circle, 1 diamond, 2 square, 3 soft patch, 4 ring
const SYMBOL_FRAGMENT = /* glsl */ `
  uniform float shape; varying float vA; varying vec3 vC;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    if (shape > 3.5) { float o = length(p); float band = smoothstep(0.62, 0.7, o) * (1.0 - smoothstep(0.86, 0.96, o)) + (1.0 - smoothstep(0.2, 0.28, o)); gl_FragColor = vec4(vC, band * vA); return; }
    float r = shape < 0.5 || shape > 2.5 ? length(p) : shape < 1.5 ? abs(p.x) + abs(p.y) : max(abs(p.x), abs(p.y)) * 1.15;
    if (r > 1.0) discard;
    if (shape > 2.5) { gl_FragColor = vec4(vC, 0.42 * (1.0 - r * r) * vA); return; }
    gl_FragColor = vec4(mix(vC, vec3(0.02, 0.03, 0.05), smoothstep(0.62, 0.8, r)), vA);
  }`;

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
    const half = HALF[kind];
    const shape = new THREE.Shape([...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new THREE.Vector2(x, y)));
    const list = this.items[kind];
    const pos = new Float32Array(list.length * 3), fwd = pos.slice(), col = pos.slice(), size = new Float32Array(list.length);
    const color = new THREE.Color();
    list.forEach((m, i) => {
      this.spots[kind][i].toArray(pos, i * 3);
      headingVector(m.lat, m.lng, num(m.data?.heading)).toArray(fwd, i * 3);
      if (kind === 'flight') color.set(m.data?.category === 'military' || m.data?.military ? '#ff6b5e' : '#ffe08a');
      else color.set(m.data?.type === 'Tanker' ? '#ff9f6b' : m.data?.type === 'Passenger ship' ? '#ffffff' : '#7fe3ff');
      color.toArray(col, i * 3);
      size[i] = m.id === this.selected ? 0 : kind === 'flight' ? (m.data?.on_ground ? 0.6 : 1) : 0.7 + Math.min(num(m.data?.length), 300) / 400;
    });
    return [1, 0].map((shadow) => {
      const g = new THREE.InstancedBufferGeometry();
      const flat = new THREE.ShapeGeometry(shape);
      g.index = flat.index;
      g.setAttribute('position', flat.getAttribute('position'));
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
      g.setAttribute('iFwd', new THREE.InstancedBufferAttribute(fwd, 3));
      g.setAttribute('iColor', new THREE.InstancedBufferAttribute(col, 3));
      g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 1));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
        vertexShader: SHAPE_VERTEX, fragmentShader: SHAPE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { px: { value: 8 }, perPixel: { value: 0.001 }, grow: { value: shadow ? 1.12 : 1 }, ground: { value: shadow }, shadow: { value: shadow } },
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
    g.setAttribute('iPhase', new THREE.Float32BufferAttribute(list.map((_, i) => (i * 0.618) % 1), 1));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: DOT_VERTEX, fragmentShader: kind === 'fire' ? FIRE_FRAGMENT : kind === 'earthquake' ? QUAKE_FRAGMENT : SYMBOL_FRAGMENT,
      transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { px: { value: 12 }, dpr: { value: 1 }, time: { value: 0 }, shape: { value: { port: 2, site: 1, 'gps-jam': 3, power: 2, volcano: 1, launch: 1, navy: 1, chokepoint: 4, camera: 2 }[kind as string] ?? 0 } },
    }));
    points.frustumCulled = false;
    points.renderOrder = kind === 'gps-jam' ? 4 : kind === 'port' || kind === 'site' || kind === 'power' ? 4.5 : 5;
    return [points];
  }

  update(camera: THREE.PerspectiveCamera, height: number, dpr: number): void {
    const above = Math.max(camera.position.length() / 100 - 1, 0.001);
    const close = 1 - THREE.MathUtils.smoothstep(Math.log10(above), -2, 0.3);
    const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    const px: Record<DrawnKind, number> = { flight: 4.6 + 25 * close, vessel: 5 + 28 * close, fire: 6.5 + 32 * close, earthquake: 34 + 60 * close,
      conflict: 3.6 + 15 * close, port: 3.2 + 14 * close, site: 3.6 + 15 * close, 'gps-jam': 16 + 60 * close,
      power: 5 + 13 * close, displaced: 3.8 + 15 * close, volcano: 8 + 14 * close, launch: 8 + 14 * close, airspace: 8 + 14 * close, navy: 9 + 14 * close, chokepoint: 11 + 16 * close, camera: 3.5 + 11 * close, cyber: 5 + 12 * close };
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
