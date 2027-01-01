// ============================================================================
// Atlas Intel — Undersea internet cables, drawn as lines on the globe
// ============================================================================

import * as THREE from 'three';
import { toVector } from './geo';

export interface Cable { id: string; name: string; lines: [number, number][][] }

export class CableLayer {
  private mesh: THREE.LineSegments | null = null;
  private shown = false;

  constructor(private scene: THREE.Scene) {}

  set(cables: Cable[]): void {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
    }
    const points: THREE.Vector3[] = [];
    for (const cable of cables) for (const line of cable.lines) for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      if (Math.abs(a[0] - b[0]) > 180) continue; // jumps across the date line
      // Long stretches are split so they follow the curve of the Earth
      const steps = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 2));
      for (let s = 0; s < steps; s++) for (const t of [s / steps, (s + 1) / steps]) points.push(toVector(a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t, 4));
    }
    this.mesh = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: new THREE.Color('#39d0ff').convertLinearToSRGB(), transparent: true, opacity: 0.55, depthWrite: false }));
    this.mesh.renderOrder = 4;
    this.mesh.visible = this.shown && !this.hidden;
    this.scene.add(this.mesh);
  }

  private hidden = false;
  show(on: boolean): void {
    this.shown = on;
    if (this.mesh) this.mesh.visible = on && !this.hidden;
  }
  hide(on: boolean): void { this.hidden = on; this.show(this.shown); }
}
