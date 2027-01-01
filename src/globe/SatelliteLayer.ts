// ============================================================================
// Atlas Intel — Working satellites, each where it is this second
// ============================================================================

import * as THREE from 'three';
import { gstime, json2satrec, propagate, type SatRec } from 'satellite.js';
import type { MapMarker } from '@/types/index';
import { KM_PER_UNIT, RADIUS } from './geo';
import { art, cell } from './ObjectLayer';
import { GRID } from './symbols';

export const SATELLITE_COLORS: Record<string, string> = { 'Space station': '#ffffff', Navigation: '#7dffb0', Military: '#ff4d5e', Weather: '#ffd98a', 'Earth observation': '#c8a2ff', Science: '#ffb347', Internet: '#4f86a8', Communications: '#5fd4ff' };
type Row = (string | number)[];
export interface SatelliteReading { lat: number; lng: number; km: number; kmh: number }

export class SatelliteLayer {
  private worker = new Worker(new URL('./orbits.worker.ts', import.meta.url), { type: 'module' });
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private orbit: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private rows: Row[] = [];
  private fields: string[] = [];
  private a: Float32Array<ArrayBuffer> = new Float32Array(0);
  private b: Float32Array<ArrayBuffer> = new Float32Array(0);
  private from = 0;
  private step = 4000;
  private chosen: { record: SatRec; index: number } | null = null;
  private drawn = 0;

  constructor(scene: THREE.Scene) {
    this.points = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { mixed: { value: 0 }, dpr: { value: 1 }, art: { value: art('icons') } },
      vertexShader: `attribute vec3 next; attribute vec3 tint; attribute float size; attribute vec2 iCell; uniform float mixed; uniform float dpr; varying vec3 vC; varying vec2 vCell; varying float vPx;
        void main() { vC = tint; vec4 p = viewMatrix * vec4(mix(position, next, mixed), 1.0); gl_Position = projectionMatrix * p; vCell = iCell; vPx = size * clamp(190.0 / -p.z, 0.65, 2.6); gl_PointSize = vPx * dpr; }`,
      // Big enough to make out, it's drawn as a satellite. Otherwise it's a point of light
      fragmentShader: `uniform sampler2D art; varying vec3 vC; varying vec2 vCell; varying float vPx;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0, glow = 1.0 - smoothstep(0.2, 1.0, r), ink = texture2D(art, (vCell + gl_PointCoord) / ${GRID}.0).a; gl_FragColor = vec4(vC * mix(glow, ink, smoothstep(5.5, 7.5, vPx)), 1.0); }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
    this.orbit = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color('#5fd4ff').convertLinearToSRGB(), transparent: true, opacity: 0.85, depthWrite: false }));
    this.orbit.frustumCulled = false;
    this.orbit.visible = false;
    this.orbit.renderOrder = 8.5;
    scene.add(this.points, this.orbit);
    this.worker.onmessage = (e: MessageEvent<{ from: number; step: number; a: Float32Array<ArrayBuffer>; b: Float32Array<ArrayBuffer> }>) => {
      ({ from: this.from, step: this.step, a: this.a, b: this.b } = e.data);
      const g = this.points.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(this.a, 3));
      g.setAttribute('next', new THREE.BufferAttribute(this.b, 3));
    };
  }

  get count(): number { return this.rows.length; }
  get visible(): boolean { return this.points.visible; }
  private wanted = true;
  private hidden = false;
  show(on: boolean): void { this.wanted = on; this.points.visible = on && !this.hidden; if (!on) this.select(null); }
  hide(on: boolean): void { this.hidden = on; this.points.visible = this.wanted && !on; }

  set(fields: string[], rows: Row[]): void {
    if (rows.length === this.rows.length && rows[0]?.[2] === this.rows[0]?.[2]) return; // the same orbits as before
    this.fields = fields;
    this.rows = rows;
    const tint: number[] = [], size: number[] = [], cells: number[] = [], c = new THREE.Color(), kind = fields.indexOf('KIND');
    for (const r of rows) {
      const k = String(r[kind]), busy = k === 'Internet';
      c.set(SATELLITE_COLORS[k] ?? '#ffffff').multiplyScalar(busy ? 0.62 : 1).toArray(tint, tint.length);
      size.push(k === 'Space station' ? 19 : busy ? 1.7 : 9.5);
      cells.push(...cell('icons', k === 'Space station' ? 'station' : 'satellite'));
    }
    this.points.geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
    this.points.geometry.setAttribute('iCell', new THREE.Float32BufferAttribute(cells, 2));
    this.points.geometry.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    this.points.geometry.setDrawRange(0, rows.length);
    this.worker.postMessage({ fields, rows });
  }

  private spot(i: number): THREE.Vector3 {
    const m = this.points.material.uniforms.mixed.value as number;
    return new THREE.Vector3().fromArray(this.a, i * 3).lerp(new THREE.Vector3().fromArray(this.b, i * 3), m);
  }

  marker(i: number): MapMarker {
    const data = Object.fromEntries(this.fields.map((f, k) => [f, this.rows[i][k]])), p = this.spot(i), r = p.length() || 1;
    return { id: `sat-${data.NORAD_CAT_ID}`, kind: 'satellite', label: String(data.OBJECT_NAME), lat: (Math.asin(p.y / r) * 180) / Math.PI, lng: (Math.atan2(p.x, p.z) * 180) / Math.PI, data: { ...data, index: i } };
  }

  find(text: string, limit: number): MapMarker[] {
    const q = text.toLowerCase(), out: MapMarker[] = [];
    for (let i = 0; i < this.rows.length && out.length < limit; i++) if (this.a.length && String(this.rows[i][0]).toLowerCase().includes(q)) out.push(this.marker(i));
    return out;
  }

  pick(x: number, y: number, camera: THREE.PerspectiveCamera, width: number, height: number, reach = 8): { marker: MapMarker; distance: number } | null {
    if (!this.points.visible || !this.a.length) return null;
    const p = new THREE.Vector3(), eye = camera.position;
    let best = -1, nearest = reach;
    for (let i = 0; i < this.rows.length; i++) {
      p.set(this.a[i * 3], this.a[i * 3 + 1], this.a[i * 3 + 2]);
      if (p.lengthSq() < RADIUS * RADIUS) continue;
      const to = p.clone().sub(eye), far = to.length(), t = -eye.dot(to) / far; // closest approach of the line of sight to the Earth's centre
      if (t > 0 && t < far && eye.clone().addScaledVector(to, t / far).length() < RADIUS) continue; // behind the Earth
      p.project(camera);
      if (p.z > 1) continue;
      const d = Math.hypot(((p.x + 1) / 2) * width - x, ((1 - p.y) / 2) * height - y);
      if (d < nearest) { nearest = d; best = i; }
    }
    return best < 0 ? null : { marker: this.marker(best), distance: nearest };
  }

  /** Follow one satellite and draw the path it is on. */
  select(index: number | null): void {
    this.chosen = null;
    this.orbit.visible = false;
    if (index === null || !this.rows[index]) return;
    const data = Object.fromEntries(this.fields.map((f, k) => [f, this.rows[index][k]]));
    this.chosen = { index, record: json2satrec({ EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0, ...data } as unknown as Parameters<typeof json2satrec>[0]) };
    this.drawn = 0;
    this.drawOrbit();
  }

  private drawOrbit(): void {
    if (!this.chosen || performance.now() - this.drawn < 2000 && this.drawn) return;
    this.drawn = performance.now();
    const now = Date.now(), turn = gstime(new Date(now)), c = Math.cos(turn), s = Math.sin(turn), minutes = (2 * Math.PI) / this.chosen.record.no, at: number[] = [];
    for (let i = 0; i < 240; i++) {
      const p = propagate(this.chosen.record, new Date(now + (i / 240) * minutes * 60_000))?.position;
      if (p && typeof p !== 'boolean') at.push((-p.x * s + p.y * c) / KM_PER_UNIT, p.z / KM_PER_UNIT, (p.x * c + p.y * s) / KM_PER_UNIT);
    }
    this.orbit.geometry.dispose();
    this.orbit.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.orbit.visible = true;
  }

  /** Where the followed satellite is now, and how fast it is moving. */
  read(): SatelliteReading | null {
    if (!this.chosen) return null;
    const v = propagate(this.chosen.record, new Date())?.velocity, p = this.spot(this.chosen.index), r = p.length() || 1;
    return { lat: (Math.asin(p.y / r) * 180) / Math.PI, lng: (Math.atan2(p.x, p.z) * 180) / Math.PI, km: (r - RADIUS) * KM_PER_UNIT, kmh: v && typeof v !== 'boolean' ? Math.hypot(v.x, v.y, v.z) * 3600 : 0 };
  }

  chosenSpot(): THREE.Vector3 | null { return this.chosen ? this.spot(this.chosen.index) : null; }

  update(dpr: number): void {
    this.points.material.uniforms.mixed.value = Math.min(Math.max((Date.now() - this.from) / this.step, 0), 1);
    this.points.material.uniforms.dpr.value = dpr;
    this.drawOrbit();
  }
}
