// ============================================================================
// Atlas Intel — Satellite imagery around one point
// Loads rings of map tiles, coarse to sharp, centred on what is being looked at.
// The coarse rings reach past the horizon, so there is never a visible edge.
// ============================================================================

import * as THREE from 'three';
import { toVector } from './geo';

interface Tile { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; texture: THREE.Texture | null; born: number }

const latAt = (y: number, n: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;

export class TilePyramid {
  readonly group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private wanted = '';
  private loader = new THREE.TextureLoader();

  constructor(private url: (x: number, y: number, z: number) => string, private min: number, private max: number,
    private order: number, private anisotropy: number, private material: (map: THREE.Texture) => THREE.ShaderMaterial) {}

  /** Tiles still on their way. */
  get pending(): number {
    return [...this.tiles.values()].filter((t) => !t.texture).length;
  }

  /** Centre the imagery on a place, down to the given zoom level. */
  aim(lat: number, lng: number, level: number, reach = 3): void {
    const top = Math.min(level, this.max), keep = new Set<string>();
    const spot = (z: number) => {
      const n = 2 ** z, r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
      return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)];
    };
    const key = `${top}:${spot(top)}`;
    if (key === this.wanted) return;
    this.wanted = key;
    for (let z = this.min; z <= top; z++) {
      const n = 2 ** z, [cx, cy] = spot(z), r = Math.min(reach, n / 2 - 1);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= n) continue;
        const x = (((cx + dx) % n) + n) % n, id = `${z}/${x}/${y}`;
        keep.add(id);
        if (!this.tiles.has(id)) this.add(id, x, y, z);
      }
    }
    for (const [id, tile] of this.tiles) if (!keep.has(id)) this.drop(id, tile);
  }

  private add(id: string, x: number, y: number, z: number): void {
    const n = 2 ** z, seg = Math.max(4, Math.min(24, Math.round(512 / n))), pos: number[] = [], nor: number[] = [], uv: number[] = [], index: number[] = [];
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
      const p = toVector(latAt(y + j / seg, n), ((x + i / seg) / n) * 360 - 180, 0.3);
      pos.push(p.x, p.y, p.z);
      p.normalize();
      nor.push(p.x, p.y, p.z);
      uv.push(i / seg, 1 - j / seg);
      if (i < seg && j < seg) {
        const a = j * (seg + 1) + i, b = a + seg + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, this.material(new THREE.Texture()));
    mesh.renderOrder = this.order + z / 40; // sharper tiles draw over coarser ones
    mesh.visible = false;
    const tile: Tile = { mesh, texture: null, born: 0 };
    this.tiles.set(id, tile);
    this.group.add(mesh);
    this.loader.load(this.url(x, y, z), (t) => {
      if (this.tiles.get(id) !== tile) return t.dispose();
      t.anisotropy = this.anisotropy;
      tile.texture = t;
      tile.born = performance.now();
      mesh.material.uniforms.map.value = t;
      mesh.visible = true;
    }, undefined, () => { if (this.tiles.get(id) === tile) this.drop(id, tile); });
  }

  private drop(id: string, tile: Tile): void {
    this.tiles.delete(id);
    this.group.remove(tile.mesh);
    tile.mesh.geometry.dispose();
    tile.mesh.material.dispose();
    tile.texture?.dispose();
  }

  /** Fade tiles in as they arrive. */
  update(opacity: number): void {
    this.group.visible = opacity > 0.01;
    if (!this.group.visible) return;
    const now = performance.now();
    for (const t of this.tiles.values()) if (t.texture) t.mesh.material.uniforms.opacity.value = opacity * Math.min(1, (now - t.born) / 350);
  }
}
