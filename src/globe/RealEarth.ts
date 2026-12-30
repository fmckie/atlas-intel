// ============================================================================
// Atlas Intel — Realistic Earth
// NASA day and night images, lit by where the sun is right now, with recent
// cloud cover. Close up it switches to Sentinel-2 satellite imagery.
// ============================================================================

import * as THREE from 'three';
import type { Coordinates } from '@/types/index';
import { RADIUS, sunDirection } from './geo';
import { TilePyramid } from './TilePyramid';

const SATELLITE = (x: number, y: number, l: number) => `/api/tiles/satellite/${l}/${x}/${y}`;
const CITY_LIGHTS = (x: number, y: number, l: number) => `/api/tiles/lights/${l}/${x}/${y}`;

const VERTEX = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vP;
  void main() {
    vUv = uv;
    vN = normalize(mat3(modelMatrix) * normal);
    vP = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
  }`;

const EARTH = /* glsl */ `
  uniform sampler2D dayMap; uniform sampler2D nightMap; uniform sampler2D cloudMap; uniform vec3 sun; uniform float rim;
  varying vec2 vUv; varying vec3 vN; varying vec3 vP;
  void main() {
    vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vP);
    float s = dot(n, sun);
    float day = smoothstep(-0.12, 0.16, s);
    vec3 land = texture2D(dayMap, vUv).rgb;
    vec3 lights = texture2D(nightMap, vUv).rgb;
    float water = smoothstep(0.02, 0.12, land.b - land.r);
    vec3 lit = pow(land, vec3(0.92)) * (0.18 + 1.05 * pow(max(s, 0.0), 0.65));
    vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), n)); vec3 nn = cross(n, e);
    float cloud = smoothstep(0.36, 0.95, texture2D(cloudMap, vUv + vec2(dot(sun, e), dot(sun, nn)) * 0.0016).r) * (1.0 - smoothstep(0.62, 0.86, abs(vUv.y - 0.5) * 2.0));
    lit *= 1.0 - 0.42 * cloud * rim;
    lit += vec3(0.30, 0.13, 0.04) * exp(-pow((s - 0.03) / 0.09, 2.0)) * 0.35;
    lit += vec3(1.0, 0.93, 0.8) * pow(max(dot(reflect(-sun, n), v), 0.0), 28.0) * 0.30 * water;
    vec3 dark = lights * lights * vec3(2.1, 1.75, 1.25) + land * vec3(0.035, 0.05, 0.09);
    vec3 c = mix(dark, lit, day);
    c += vec3(0.28, 0.52, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 3.2) * (0.08 + 0.85 * day) * rim;
    gl_FragColor = vec4(c, 1.0);
  }`;

const CLOUDS = /* glsl */ `
  uniform sampler2D map; uniform vec3 sun; uniform float strength;
  varying vec2 vUv; varying vec3 vN; varying vec3 vP;
  void main() {
    float s = dot(normalize(vN), sun);
    // The source image is unreliable near the poles, so it fades out there
    float polar = 1.0 - smoothstep(0.62, 0.86, abs(vUv.y - 0.5) * 2.0);
    float a = smoothstep(0.30, 0.98, texture2D(map, vUv).r) * strength * polar;
    float day = smoothstep(-0.12, 0.2, s);
    vec3 c = mix(vec3(0.05, 0.06, 0.09), vec3(1.0) * (0.45 + 0.6 * max(s, 0.0)), day);
    gl_FragColor = vec4(c, a * mix(0.45, 0.92, day));
  }`;

// Close-up imagery. Open water gets moving ripples and a glint from the sun, or faint moonlight at night.
const TILE = /* glsl */ `
  uniform sampler2D map; uniform vec3 sun; uniform float day; uniform float opacity; uniform float time; uniform float lights;
  varying vec2 vUv; varying vec3 vN; varying vec3 vP;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    if (lights > 0.5) { gl_FragColor = vec4(pow(c, vec3(1.7)) * vec3(0.62, 0.50, 0.34) * opacity, 1.0); return; }
    float light = dot(c, vec3(0.3, 0.6, 0.1));
    float deep = smoothstep(1.3, 1.6, c.b / (c.g + 0.01)) * smoothstep(0.03, 0.08, c.b - c.r);
    float water = smoothstep(0.0, 0.03, c.b - c.r) * max(1.0 - smoothstep(0.10, 0.2, light), deep);
    float blue = smoothstep(0.03, 0.07, c.b - c.r) * smoothstep(-0.004, 0.02, c.b - c.g) * (1.0 - smoothstep(0.42, 0.55, light));
    float gap = (1.0 - smoothstep(0.05, 0.11, light)) * smoothstep(-0.015, 0.012, c.b - c.r);
    water = max(water, max(gap, blue));
    float shallow = smoothstep(0.27, 0.5, c.g) * (1.0 - deep);
    c = mix(c, mix(vec3(0.022, 0.066, 0.112), c, shallow), water);
    vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
    float away = distance(cameraPosition, vP);
    vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), n)), nn = cross(n, e);
    vec2 q = vec2(dot(vP, e), dot(vP, nn)) * 70.0;
    float rough = water * (1.0 - smoothstep(1.2, 5.0, away));
    float a = 0.87, b = 0.75;
    if (rough > 0.02) {
      a = noise(q + time * 0.35) + 0.5 * noise(q * 2.3 - time * 0.5) + 0.25 * noise(q * 5.1 + time * 0.8);
      b = noise(q.yx * 1.1 - time * 0.3) + 0.5 * noise(q.yx * 2.7 + time * 0.45);
    }
    vec3 w = normalize(n + (e * (a - 0.87) + nn * (b - 0.75)) * 0.22 * rough);
    vec3 lamp = day > 0.4 ? sun : normalize(n * 0.55 + e * 0.6 + nn * 0.45); // a stand-in moon
    float glint = pow(max(dot(reflect(-lamp, w), v), 0.0), 40.0);
    float sky = pow(1.0 - max(dot(w, v), 0.0), 3.0);
    vec3 sunlit = c * vec3(1.06, 1.03, 0.98);
    vec3 moonlit = pow(c, vec3(0.72)) * vec3(0.46, 0.56, 0.78) + vec3(0.010, 0.018, 0.036);
    vec3 o = mix(moonlit, sunlit, day);
    o += water * (sky * mix(vec3(0.07, 0.11, 0.18), vec3(0.32, 0.45, 0.6), day) + glint * mix(vec3(0.22, 0.28, 0.38), vec3(0.9, 0.82, 0.66), day));
    // Distance haze towards the horizon
    float up = max(length(cameraPosition) - 100.0, 0.05);
    float haze = smoothstep(2.0, 14.0, away / up) * pow(1.0 - max(dot(n, v), 0.0), 1.5);
    o = mix(o, mix(vec3(0.03, 0.05, 0.10), vec3(0.55, 0.68, 0.84), day), haze * 0.88);
    gl_FragColor = vec4(o, opacity);
  }`;

export class RealEarth {
  readonly material: THREE.ShaderMaterial;
  private clouds: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private satellite: TilePyramid;
  private lights: TilePyramid;
  private sun = sunDirection(new Date());
  private sunLight = new THREE.DirectionalLight(0xfff4e2, 2.6);
  private lastSun = 0;
  private tint = { sun: { value: this.sun }, day: { value: 1 }, time: { value: 0 } };
  private ambient = new THREE.AmbientLight(0xbfd4ff, 1.5);

  constructor(scene: THREE.Scene, anisotropy: number) {
    const load = (file: string) => {
      const t = new THREE.TextureLoader().load(`/textures/${file}`);
      t.anisotropy = anisotropy;
      return t;
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: EARTH,
      uniforms: { dayMap: { value: load('earth-day.jpg') }, nightMap: { value: load('earth-night.jpg') }, cloudMap: { value: load('clouds.jpg') }, sun: { value: this.sun }, rim: { value: 1 } },
    });

    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.004, 96, 64), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: CLOUDS, transparent: true, depthWrite: false,
      uniforms: { map: { value: load('clouds.jpg') }, sun: { value: this.sun }, strength: { value: 1 } },
    }));
    this.clouds.rotation.y = -Math.PI / 2; // same longitude origin as the globe
    this.clouds.renderOrder = 3;

    const material = (lights: boolean) => (map: THREE.Texture) => new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: TILE, transparent: true, depthWrite: false, depthTest: false,
      // City lights keep the brightest value, so overlapping zoom levels don't add up
      blending: lights ? THREE.CustomBlending : THREE.NormalBlending,
      blendEquation: lights ? THREE.MaxEquation : THREE.AddEquation,
      uniforms: { ...this.tint, map: { value: map }, opacity: { value: 0 }, lights: { value: lights ? 1 : 0 } },
    });
    this.satellite = new TilePyramid(SATELLITE, 4, 14, 1, anisotropy, material(false));
    this.lights = new TilePyramid(CITY_LIGHTS, 4, 8, 2, anisotropy, material(true));
    scene.add(this.clouds, this.satellite.group, this.lights.group, this.sunLight, this.ambient);
  }

  /** Tiles still loading. */
  get pending(): number {
    return this.satellite.pending + this.lights.pending;
  }

  /** How much daylight there is at a point on the globe: 0 is night, 1 is day. */
  daylight(at: THREE.Vector3): number {
    return THREE.MathUtils.smoothstep(at.clone().normalize().dot(this.sun), -0.1, 0.14);
  }

  /** `target` is the selected object and how close the camera will get, in globe units. */
  update(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, target: (Coordinates & { distance: number }) | null): void {
    if (Math.abs(Date.now() - this.lastSun) > 30_000) {
      this.lastSun = Date.now();
      this.sun.copy(sunDirection(new Date()));
      this.sunLight.position.copy(this.sun).multiplyScalar(RADIUS * 3);
    }
    const height = (camera.position.length() - RADIUS) / RADIUS;
    const near = 1 - THREE.MathUtils.smoothstep(height, 0.12, 0.42);
    this.material.uniforms.rim.value = 1 - near;
    if (near < 0.01) this.ambient.intensity = 1.5;
    this.clouds.material.uniforms.strength.value = THREE.MathUtils.smoothstep(height, 0.16, 0.6);
    this.clouds.visible = height > 0.16;

    // A target's imagery starts loading as soon as it is picked, before the camera arrives
    const place = target ?? (near > 0.01 ? { ...this.below(camera), distance: height * RADIUS } : null);
    const day = this.daylight(focus);
    if (place) {
      const level = Math.round(THREE.MathUtils.clamp(11.9 - Math.log2(place.distance), 5, 14));
      this.satellite.aim(place.lat, place.lng, level);
      if (day < 0.95) this.lights.aim(place.lat, place.lng, Math.min(level, 8));
    }
    this.tint.day.value = day;
    this.tint.time.value = performance.now() / 1000;
    if (near > 0.01) this.ambient.intensity = 1.5 + 1.1 * (1 - day); // keep the target readable at night
    this.satellite.update(near);
    this.lights.update(near * (1 - day));
  }

  private below(camera: THREE.Camera): { lat: number; lng: number } {
    const p = camera.position.clone().normalize();
    return { lat: (Math.asin(p.y) * 180) / Math.PI, lng: (Math.atan2(p.x, p.z) * 180) / Math.PI };
  }
}
