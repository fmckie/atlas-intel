// ============================================================================
// Atlas Intel — Target view
// Flies the camera from orbit down to one object, tracks it, and draws its path.
// ============================================================================

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { MapMarker } from '@/types/index';
import { headingVector, RADIUS, toVector } from './geo';
import { aircraftModel, shipModel } from './models';
import { ObjectLayer } from './ObjectLayer';

interface Pose { pos: THREE.Vector3; look: THREE.Vector3; up: THREE.Vector3 }

const VIEW: Record<string, { dist: number; tilt: number }> = {
  flight: { dist: 0.8, tilt: 20 }, vessel: { dist: 0.3, tilt: 24 }, fire: { dist: 1.6, tilt: 42 },
  earthquake: { dist: 4.5, tilt: 50 }, chokepoint: { dist: 5, tilt: 48 },
  port: { dist: 0.9, tilt: 44 }, site: { dist: 0.5, tilt: 40 }, conflict: { dist: 1.6, tilt: 46 }, navy: { dist: 9, tilt: 50 }, power: { dist: 0.6, tilt: 42 }, displaced: { dist: 3, tilt: 48 }, volcano: { dist: 0.9, tilt: 38 }, launch: { dist: 0.8, tilt: 42 }, airspace: { dist: 7, tilt: 52 }, 'gps-jam': { dist: 7, tilt: 52 },
};
const FLIGHT_MS = 2800;
const Y = new THREE.Vector3(0, 1, 0);
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const num = (v: unknown) => (typeof v === 'number' ? v : 0);

/** Standard running lights: red on the left, green on the right, white astern. */
function navLights(aircraft: boolean): THREE.Sprite[] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff'); g.addColorStop(0.18, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  const at: [string, number, number, number, number][] = aircraft
    ? [['#ff3b30', -0.47, -0.14, 0, 0.07], ['#2dff7a', 0.47, -0.14, 0, 0.07], ['#ffffff', 0, -0.49, 0.03, 0.06]]
    : [['#ff3b30', -0.075, -0.36, 0.12, 0.06], ['#2dff7a', 0.075, -0.36, 0.12, 0.06], ['#fff3d0', 0, 0.44, 0.07, 0.07], ['#fff3d0', 0, -0.38, 0.17, 0.09]];
  return at.map(([color, x, y, z, size]) => {
    const light = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    light.position.set(x, y, z);
    light.scale.setScalar(size);
    light.renderOrder = 9;
    return light;
  });
}

/** Foam behind a moving ship, longer at higher speed. */
function wake(knots: number): THREE.Mesh {
  const length = Math.min(3.2, 0.6 + knots / 7);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, length), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float back = 1.0 - vUv.y, x = abs(vUv.x - 0.5) * 2.0, spread = 0.10 + back * 0.62;
        float arms = exp(-pow((x - spread) / (0.035 + back * 0.05), 2.0));
        float middle = exp(-pow(x / (0.10 + back * 0.08), 2.0)) * 0.9;
        float foam = 0.45 + 0.75 * noise(vec2(vUv.x * 60.0, vUv.y * 90.0));
        gl_FragColor = vec4(vec3(0.86, 0.93, 0.98), (arms * 0.6 + middle) * foam * pow(1.0 - back, 1.5) * 0.75);
      }`,
  }));
  mesh.position.set(0, -0.45 - length / 2, 0.001);
  mesh.renderOrder = 7;
  return mesh;
}

export class TargetView {
  marker: MapMarker | null = null;
  readonly spot = new THREE.Vector3();
  private from: Pose | null = null;
  private started = 0;
  private leaving = false;
  private azimuth = 0;
  distance = 1;
  private heading = 0;
  private model: THREE.Group | null = null;
  private lines: Line2[] = [];

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {}

  get active(): boolean {
    return this.marker !== null || this.leaving;
  }

  /** 0 in orbit, 1 when the camera has settled on the target. */
  get settled(): number {
    const t = Math.min(1, (performance.now() - this.started) / FLIGHT_MS);
    return this.marker ? t : this.leaving ? 1 - t : 0;
  }

  open(marker: MapMarker): void {
    this.from = this.pose();
    this.clear();
    this.marker = marker;
    this.leaving = false;
    this.started = performance.now();
    this.spot.copy(toVector(marker.lat, marker.lng, marker.kind === 'flight' ? ObjectLayer.heightKm(marker) : 0.05));
    this.heading = num(marker.data?.heading);
    const moving = marker.kind === 'flight' || marker.kind === 'vessel';
    this.azimuth = moving ? this.heading + 142 : 196;
    this.distance = (VIEW[marker.kind] ?? VIEW.chokepoint).dist;
    if (marker.kind === 'flight') this.model = aircraftModel(marker.data?.category === 'military' || !!marker.data?.military);
    if (marker.kind === 'vessel') this.model = shipModel(String(marker.data?.type ?? ''), num(marker.data?.length), num(marker.data?.width));
    if (this.model) {
      const up = this.spot.clone().normalize(), fwd = headingVector(marker.lat, marker.lng, this.heading);
      this.model.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwd.clone().cross(up), fwd, up));
      this.model.position.copy(this.spot);
      this.model.traverse((o) => {
        const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        if (mesh.isMesh && !(mesh.material as THREE.ShaderMaterial).isShaderMaterial) {
          mesh.material.transparent = true; // drawn after the ground, which ignores depth
          mesh.renderOrder = 8;
          // Everything else is drawn in screen colours, so convert these to match
          mesh.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = pow(max(gl_FragColor.rgb, 0.0), vec3(0.4545));'); };
        }
      });
      this.scene.add(this.model);
    }
    if (marker.kind === 'vessel' && num(marker.data?.speed) > 1 && this.model) this.model.add(wake(num(marker.data?.speed)));
    if (this.model) this.model.add(...navLights(marker.kind === 'flight'));
    if (marker.kind === 'flight') this.line([this.spot, toVector(marker.lat, marker.lng, 0.05)], '#ffffff', 1.2, 0.5);
  }

  /** Draw the route an aircraft has flown, at its real height above the ground. */
  drawPath(path: [number, number, number][]): void {
    if (!this.marker || path.length < 2) return;
    const points = path.map(([lat, lng, alt]) => toVector(lat, lng, Math.max(alt / 1000, 0.1)));
    let nearest = 0;
    points.forEach((p, i) => { if (p.distanceTo(this.spot) < points[nearest].distanceTo(this.spot)) nearest = i; });
    this.line([...points.slice(0, nearest), this.spot.clone()], '#ffd257', 3, 0.95);
  }

  private line(points: THREE.Vector3[], color: string, width: number, opacity: number): void {
    const g = new LineGeometry();
    g.setPositions(points.flatMap((p) => p.toArray()));
    const line = new Line2(g, new LineMaterial({ color: new THREE.Color(color).getHex(), linewidth: width, transparent: true, opacity, depthWrite: false }));
    line.material.color.convertLinearToSRGB();
    line.renderOrder = 7;
    line.frustumCulled = false;
    this.scene.add(line);
    this.lines.push(line);
  }

  close(): void {
    if (!this.marker) return;
    this.from = this.pose();
    this.clear();
    this.marker = null;
    this.leaving = true;
    this.started = performance.now();
  }

  private clear(): void {
    if (this.model) this.scene.remove(this.model);
    this.model = null;
    this.lines.forEach((l) => { this.scene.remove(l); l.geometry.dispose(); l.material.dispose(); });
    this.lines = [];
  }

  turn(degrees: number): void { this.azimuth += degrees; }
  zoom(factor: number): void { this.distance = THREE.MathUtils.clamp(this.distance * factor, 0.12, 40); }

  private pose(): Pose {
    const look = this.marker ? this.spot.clone() : new THREE.Vector3();
    return { pos: this.camera.position.clone(), look, up: this.camera.up.clone() };
  }

  private goal(): Pose {
    if (!this.marker) return { pos: this.spot.clone().normalize().multiplyScalar(RADIUS * 2.5), look: new THREE.Vector3(), up: Y.clone() };
    const up = this.spot.clone().normalize();
    const tilt = THREE.MathUtils.degToRad((VIEW[this.marker.kind] ?? VIEW.chokepoint).tilt);
    const out = headingVector(this.marker.lat, this.marker.lng, this.azimuth);
    const pos = this.spot.clone().addScaledVector(out, this.distance * Math.cos(tilt)).addScaledVector(up, this.distance * Math.sin(tilt));
    return { pos, look: this.spot.clone(), up };
  }

  /** Move the camera. Returns true while it is in control of the view. */
  update(dt: number, width: number, height: number, panel: number): boolean {
    if (!this.active || !this.from) return false;
    const t = Math.min(1, (performance.now() - this.started) / FLIGHT_MS), e = ease(t);
    if (this.marker) this.azimuth += dt * 1.6;
    const to = this.goal(), from = this.from;
    const a = from.pos.clone().normalize(), b = to.pos.clone().normalize();
    const angle = a.angleTo(b), swing = ease(Math.min(1, t * 1.18));
    const dir = angle < 1e-5 ? b : a.applyAxisAngle(a.clone().cross(b).normalize(), angle * swing);
    const h0 = Math.max(from.pos.length() - RADIUS, 0.02), h1 = Math.max(to.pos.length() - RADIUS, 0.02);
    const hop = Math.max(0, Math.min(angle, 1.6) * 95 - Math.max(h0, h1)); // rise between distant targets
    const alt = Math.exp(THREE.MathUtils.lerp(Math.log(h0), Math.log(h1), e)) + hop * Math.sin(Math.PI * e) ** 2;
    if (t >= 1) this.camera.position.copy(to.pos); else this.camera.position.copy(dir.multiplyScalar(RADIUS + alt));
    this.camera.up.copy(from.up).lerp(to.up, THREE.MathUtils.smoothstep(t, 0.45, 1)).normalize();
    this.camera.lookAt(from.look.clone().lerp(to.look, THREE.MathUtils.smoothstep(t, 0, 0.7)));

    const shift = (this.settled ** 2 * (3 - 2 * this.settled)) * panel;
    if (shift > 0.5) this.camera.setViewOffset(width, height, shift / 2, 0, width, height); else this.camera.clearViewOffset();
    this.camera.updateMatrixWorld();

    if (this.model) {
      const perPixel = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / height;
      const px = (this.marker?.kind === 'flight' ? 190 : 210) * THREE.MathUtils.smoothstep(t, 0.62, 0.97) + 10;
      this.model.visible = t > 0.55 || this.camera.position.distanceTo(this.spot) < this.distance * 6;
      this.model.scale.setScalar(px * perPixel * this.camera.position.distanceTo(this.spot));
    }
    this.lines.forEach((l) => l.material.resolution.set(width, height));
    if (t >= 1 && this.leaving) {
      this.leaving = false;
      this.camera.up.copy(Y);
      this.camera.clearViewOffset();
      return false;
    }
    return true;
  }
}
