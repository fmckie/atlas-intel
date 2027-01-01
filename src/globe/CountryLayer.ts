// ============================================================================
// Atlas Intel — Countries lit up on the globe, one after another
// Amber is the country a story is about. Cyan is a country whose press reported
// it, lighting in the order their reports came out.
// ============================================================================

import * as THREE from 'three';
import { countryRings } from '@/utils/places';
import { RADIUS, toVector } from './geo';

export interface Lit { iso: string; color: string; delay: number } // delay in seconds
interface Drawn extends Lit { rings: [number, number][][]; line: THREE.LineSegments; shade: number }

const WIDE = 2048, TALL = 1024;
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

export class CountryLayer {
  private drawn: Drawn[] = [];
  private canvas = Object.assign(document.createElement('canvas'), { width: WIDE, height: TALL });
  private texture = new THREE.CanvasTexture(this.canvas);
  private skin: THREE.Mesh;
  private born = 0;
  private done = true;
  private asked = 0;

  constructor(private scene: THREE.Scene) {
    this.texture.colorSpace = THREE.NoColorSpace;
    this.skin = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.0025, 128, 64), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.skin.rotation.y = -Math.PI / 2; // so the left edge of the picture is 180° west
    this.skin.renderOrder = 3;
    this.skin.visible = false;
    scene.add(this.skin);
  }

  async set(list: Lit[]): Promise<void> {
    const ask = ++this.asked, found = await Promise.all(list.map(async (c) => ({ ...c, rings: await countryRings(c.iso) })));
    if (ask !== this.asked) return; // something newer was picked
    for (const d of this.drawn) { this.scene.remove(d.line); d.line.geometry.dispose(); (d.line.material as THREE.Material).dispose(); }
    this.drawn = found.filter((c) => c.rings.length).map((c) => {
      const points: THREE.Vector3[] = [];
      for (const ring of c.rings) for (let i = 1; i < ring.length; i++) points.push(toVector(ring[i - 1][1], ring[i - 1][0], 22), toVector(ring[i][1], ring[i][0], 22));
      const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: new THREE.Color(c.color).convertLinearToSRGB(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      line.renderOrder = 7;
      this.scene.add(line);
      return { ...c, line, shade: 0 };
    });
    this.born = performance.now();
    this.done = false;
    this.skin.visible = this.drawn.length > 0;
  }

  /** Each one flares as it lights, then settles. */
  update(): void {
    if (this.done) return;
    const t = (performance.now() - this.born) / 1000;
    let moving = false;
    for (const d of this.drawn) {
      const age = still.matches ? 9 : t - d.delay, on = THREE.MathUtils.smoothstep(age, 0, 0.25), flare = on * (1 - THREE.MathUtils.smoothstep(age, 0.25, 1.1));
      d.shade = on * 0.17 + flare * 0.3;
      (d.line.material as THREE.LineBasicMaterial).opacity = on * 0.75 + flare * 0.25;
      if (age < 1.2) moving = true;
    }
    this.paint();
    this.done = !moving;
  }

  private paint(): void {
    const g = this.canvas.getContext('2d')!;
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, WIDE, TALL);
    for (const d of this.drawn) {
      if (!d.shade) continue;
      g.globalAlpha = d.shade;
      g.fillStyle = d.color;
      g.beginPath();
      for (const ring of d.rings) ring.forEach(([lng, lat], i) => { const x = ((lng + 180) / 360) * WIDE, y = ((90 - lat) / 180) * TALL; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.fill('evenodd');
    }
    this.texture.needsUpdate = true;
  }
}
