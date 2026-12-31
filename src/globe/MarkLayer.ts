// ============================================================================
// Atlas Intel — Countries marked on the globe for the page that is open
// For a price: each country's share of world trade. No lines are drawn, because
// the figures don't say who sold to whom. For a story: lines run from where it
// happened to each country whose press reported it.
// ============================================================================

import * as THREE from 'three';
import { RADIUS, toVector } from './geo';

export interface Mark { lat: number; lng: number; name: string; note: string; fill: number; ring: number; color?: string }

function picture(m: Mark): THREE.CanvasTexture {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 512; c.height = 256;
  const circle = (share: number, color: string, fill: boolean) => {
    if (!share) return;
    g.beginPath(); g.arc(256, 88, 14 + Math.sqrt(share) * 12, 0, Math.PI * 2);
    if (fill) { g.globalAlpha = 0.75; g.fillStyle = color; g.fill(); g.globalAlpha = 1; } else { g.lineWidth = 7; g.strokeStyle = color; g.stroke(); }
  };
  circle(m.fill, m.color ?? '#eaf4f9', true);
  circle(m.ring, m.color ?? '#5fd4ff', false);
  g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = 'rgba(4,8,13,0.92)';
  const write = (text: string, y: number, font: string, color: string) => { g.font = font; g.strokeText(text, 256, y, 500); g.fillStyle = color; g.fillText(text, 256, y, 500); };
  write(m.name, 204, '700 32px B612, sans-serif', '#ffffff');
  write(m.note, 242, '400 28px B612, sans-serif', '#d5e6ee');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class MarkLayer {
  private marks: THREE.Sprite[] = []; // most important first
  private lines: THREE.Line[] = [];
  private born = 0;
  constructor(private scene: THREE.Scene) {}

  set(marks: Mark[], hub: { lat: number; lng: number } | null = null): void {
    for (const s of this.marks) { this.scene.remove(s); s.material.map?.dispose(); s.material.dispose(); }
    for (const l of this.lines) { this.scene.remove(l); l.geometry.dispose(); (l.material as THREE.Material).dispose(); }
    this.born = performance.now();
    this.marks = marks.map((m) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: picture(m), transparent: true, depthTest: false, depthWrite: false }));
      s.position.copy(toVector(m.lat, m.lng, 30));
      s.center.set(0.5, 1 - 88 / 256); // the circle sits on the country
      s.renderOrder = 12;
      this.scene.add(s);
      return s;
    });
    this.lines = !hub ? [] : marks.filter((m) => m.lat !== hub.lat || m.lng !== hub.lng).map((m) => {
      const a = toVector(hub.lat, hub.lng, 0).normalize(), b = toVector(m.lat, m.lng, 0).normalize(), angle = a.angleTo(b), axis = a.clone().cross(b).normalize();
      const points = Array.from({ length: 65 }, (_, i) => a.clone().applyAxisAngle(axis, (angle * i) / 64).multiplyScalar(RADIUS * (1.004 + 0.16 * angle * Math.sin((Math.PI * i) / 64))));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: new THREE.Color('#5fd4ff').convertLinearToSRGB(), transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
      line.renderOrder = 11;
      this.scene.add(line);
      return line;
    });
  }

  update(camera: THREE.Camera): void {
    const drawn = THREE.MathUtils.smoothstep((performance.now() - this.born) / 1000, 0.4, 1.9);
    this.lines.forEach((l) => l.geometry.setDrawRange(0, Math.max(2, Math.ceil(65 * drawn))));
    const taken: THREE.Vector3[] = [];
    for (const s of this.marks) {
      const away = camera.position.clone().sub(s.position), distance = away.length();
      const facing = s.position.clone().normalize().dot(away.normalize());
      s.material.opacity = THREE.MathUtils.smoothstep(facing, 0.05, 0.3);
      s.visible = facing > 0.05;
      s.scale.set(distance * 0.2, distance * 0.1, 1);
      // Where two would sit on top of each other, the less important one waits until you zoom in
      const at = s.position.clone().project(camera);
      if (s.visible && taken.some((t) => Math.abs(t.x - at.x) < 0.11 && Math.abs(t.y - at.y) < 0.15)) s.visible = false;
      if (s.visible) taken.push(at);
    }
  }
}
