// ============================================================================
// Atlas Intel — Who sells and buys a good, marked on the globe
// Each label is a country's share of world trade. No routes are drawn, because
// the figures don't say who sold to whom.
// ============================================================================

import * as THREE from 'three';
import { toVector } from './geo';

export interface TradeMark { lat: number; lng: number; name: string; sells: number; buys: number }

function picture(m: TradeMark): THREE.CanvasTexture {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 512; c.height = 256;
  const ring = (share: number, color: string, fill: boolean) => {
    if (!share) return;
    g.beginPath(); g.arc(256, 88, 14 + Math.sqrt(share) * 12, 0, Math.PI * 2);
    if (fill) { g.globalAlpha = 0.75; g.fillStyle = color; g.fill(); g.globalAlpha = 1; } else { g.lineWidth = 7; g.strokeStyle = color; g.stroke(); }
  };
  ring(m.sells, '#eaf4f9', true);
  ring(m.buys, '#5fd4ff', false);
  g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = 'rgba(4,8,13,0.92)';
  const write = (text: string, y: number, font: string, color: string) => { g.font = font; g.strokeText(text, 256, y); g.fillStyle = color; g.fillText(text, 256, y); };
  write(m.name, 204, '700 32px B612, sans-serif', '#ffffff');
  write([m.sells ? `sells ${Math.round(m.sells)}%` : '', m.buys ? `buys ${Math.round(m.buys)}%` : ''].filter(Boolean).join(', '), 242, '400 28px B612, sans-serif', '#d5e6ee');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class TradeLayer {
  private marks: THREE.Sprite[] = []; // biggest trader first
  constructor(private scene: THREE.Scene) {}

  set(marks: TradeMark[]): void {
    for (const s of this.marks) { this.scene.remove(s); s.material.map?.dispose(); s.material.dispose(); }
    this.marks = [...marks].sort((a, b) => Math.max(b.sells, b.buys) - Math.max(a.sells, a.buys)).map((m) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: picture(m), transparent: true, depthTest: false, depthWrite: false }));
      s.position.copy(toVector(m.lat, m.lng, 30));
      s.center.set(0.5, 1 - 88 / 256); // the ring sits on the country
      s.renderOrder = 12;
      this.scene.add(s);
      return s;
    });
  }

  update(camera: THREE.Camera): void {
    const taken: THREE.Vector3[] = [];
    for (const s of this.marks) {
      const away = camera.position.clone().sub(s.position), distance = away.length();
      const facing = s.position.clone().normalize().dot(away.normalize());
      s.material.opacity = THREE.MathUtils.smoothstep(facing, 0.05, 0.3);
      s.visible = facing > 0.05;
      s.scale.set(distance * 0.2, distance * 0.1, 1);
      // Where two would sit on top of each other, the smaller trader waits until you zoom in
      const at = s.position.clone().project(camera);
      if (s.visible && taken.some((t) => Math.abs(t.x - at.x) < 0.11 && Math.abs(t.y - at.y) < 0.15)) s.visible = false;
      if (s.visible) taken.push(at);
    }
  }
}
