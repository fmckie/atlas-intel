// ============================================================================
// Atlas Intel — One view from orbit to street level
// The globe hands over to the ground view on the way down, and takes it back
// on the way up, so zooming never has to stop.
// ============================================================================

import type { Coordinates, MapMarker } from '@/types/index';
import { GlobeMap, HANDOFF } from '@/components/GlobeMap';
import { GroundView, metresPerPixel, type GroundMode, type GroundTarget } from '@/ground/GroundView';
import { LAYERS } from '@/layers';

const DAY = 86_400_000;
const CLOSE: Record<string, { zoom: number; pitch: number }> = {
  port: { zoom: 13.6, pitch: 60 }, site: { zoom: 14.6, pitch: 60 }, power: { zoom: 14.4, pitch: 60 }, volcano: { zoom: 12.4, pitch: 70 }, fire: { zoom: 12.6, pitch: 55 }, earthquake: { zoom: 9.6, pitch: 45 }, conflict: { zoom: 13.6, pitch: 58 },
  chokepoint: { zoom: 8.9, pitch: 48 }, launch: { zoom: 14.4, pitch: 62 }, camera: { zoom: 16.8, pitch: 62 }, displaced: { zoom: 11.6, pitch: 55 }, cyber: { zoom: 10, pitch: 45 }, airspace: { zoom: 7.6, pitch: 30 }, 'gps-jam': { zoom: 7.6, pitch: 30 },
};
const IN_ORBIT = ['flight', 'vessel', 'satellite']; // these keep the globe's own close-up
const km = (a: Coordinates, b: Coordinates) => {
  const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(x));
};

export interface View { mode: 'orbit' | 'target' | 'ground'; lat: number; lng: number; km: number; bearing: number; pitch: number; ground: number | null; zoom: number }

export class MapContainer {
  readonly el = document.createElement('div');
  readonly globe: GlobeMap;
  readonly ground: GroundView;
  private markers: MapMarker[] = [];
  private on = new Set(LAYERS.filter((l) => l.on).map((l) => l.id));
  private trip = 0;
  onMoved: () => void = () => undefined;

  constructor(private stage: HTMLElement, hover: (text: string | null, x: number, y: number) => void) {
    this.el.className = 'globe-container';
    stage.append(this.el);
    this.globe = new GlobeMap(this.el, { hover, low: () => void this.descend(), dive: (lat, lng) => void this.goTo({ lat, lng, zoom: 12.5 }) });
    this.ground = new GroundView(stage, {
      hover, moved: () => this.onMoved(), pick: (m) => window.dispatchEvent(new CustomEvent('atlas:marker-click', { detail: m })),
      leave: (at) => { this.globe.setRunning(true); this.globe.jump(at.lat, at.lng, HANDOFF * 1.18); this.stage.classList.remove('on-ground'); this.onMoved(); },
    });
  }

  init(): void {
    this.globe.init();
    // Open on the edge between day and night, wherever that is now
    const noon = 180 - (Date.now() % DAY) / DAY * 360, dusk = ((noon + 58 + 540) % 360) - 180;
    this.globe.jump(18, dusk - 40, 3.6);
    this.globe.flyTo({ lat: 22, lng: dusk, alt: 2.4 }, 3400);
    this.update();
  }

  // --- Moving between the globe and the ground ---------------------------------

  /** The ground zoom that shows the same stretch of land as a globe height. */
  private match(lat: number, altitude: number): number {
    const metres = (2 * altitude * 6_371_000 * Math.tan((25 * Math.PI) / 180)) / this.el.clientHeight;
    return Math.log2(metresPerPixel(lat, 0) / metres);
  }

  private async descend(): Promise<void> {
    const p = this.globe.getPointOfView();
    await this.ground.enter(p.lat, p.lng, this.match(p.lat, Math.max(p.alt ?? HANDOFF, HANDOFF * 0.9)));
    this.stage.classList.add('on-ground');
    this.onMoved();
    window.setTimeout(() => { if (this.ground.active) this.globe.setRunning(false); }, 650);
  }

  /** Travel to a place on the ground, from wherever the view is now. */
  async goTo(to: GroundTarget, held: MapMarker | null = null): Promise<boolean> {
    const me = ++this.trip, gone = () => me !== this.trip;
    if (this.ground.active) {
      const here = this.ground.read()!;
      if (km(here, to) > 350) { await this.ground.rise(); if (gone()) return false; }
    }
    if (!this.ground.active) {
      if (this.globe.isHolding()) this.globe.closeTarget();
      void this.ground.prepare(to.lat, to.lng, this.match(to.lat, HANDOFF));
      while (this.globe.isHolding()) { await new Promise((r) => setTimeout(r, 60)); if (gone()) return false; }
      if (!(await this.globe.glide({ lat: to.lat, lng: to.lng, altitude: HANDOFF * 1.02 }, 2300)) || gone()) return false;
      await this.descend();
      if (gone()) return false;
    }
    this.ground.focus(null);
    await this.ground.fly(to, !!held);
    if (gone()) return false;
    if (held) this.ground.focus(held);
    this.onMoved();
    return true;
  }

  async open(marker: MapMarker): Promise<void> {
    if (!IN_ORBIT.includes(marker.kind)) {
      if (marker.kind !== 'navy') { await this.goTo({ lat: marker.lat, lng: marker.lng, bearing: 20, ...(CLOSE[marker.kind] ?? { zoom: 12, pitch: 50 }) }, marker); return; }
      await this.toOrbit();
      this.globe.flyTo({ lat: marker.lat, lng: marker.lng, alt: 0.55 });
      return;
    }
    const me = ++this.trip;
    if (this.ground.active) { await this.ground.rise(); if (me !== this.trip) return; }
    this.globe.openTarget(marker);
  }

  closeTarget(): void { this.trip++; this.ground.focus(null); this.globe.closeTarget(); }

  async toOrbit(): Promise<void> {
    this.trip++;
    if (this.ground.active) await this.ground.rise();
    else if (this.globe.isHolding()) this.globe.closeTarget();
  }

  async flyTo(c: Coordinates): Promise<void> {
    await this.toOrbit();
    const me = this.trip;
    while (this.globe.isHolding()) { await new Promise((r) => setTimeout(r, 60)); if (me !== this.trip) return; }
    this.globe.flyTo(c);
  }
  zoomBy(levels: number): void { if (this.ground.active) this.ground.zoomBy(levels); else this.globe.zoomBy(levels); }
  setMode(mode: GroundMode): void { this.ground.setMode(mode); this.onMoved(); }

  read(): View {
    const g = this.ground.active ? this.ground.read() : null;
    if (g) return { mode: 'ground', ...g };
    const p = this.globe.getPointOfView();
    return { mode: this.globe.isHolding() ? 'target' : 'orbit', lat: p.lat, lng: p.lng, km: (p.alt ?? 0) * 6371, bearing: 0, pitch: 0, ground: null, zoom: 0 };
  }

  spot(): { x: number; y: number; arrived: number } | null {
    if (!this.ground.active) return this.globe.spot();
    const p = this.ground.spot();
    return p && { ...p, arrived: 1 };
  }

  // --- Objects and layers --------------------------------------------------------

  setMarkers(markers: MapMarker[]): void { this.markers = markers; this.update(); }
  getMarkers(): MapMarker[] { return this.markers; }
  getGlobe(): GlobeMap { return this.globe; }
  isLayerOn(id: string): boolean { return this.on.has(id); }

  private update(): void {
    const off = new Set(LAYERS.filter((l) => l.kind && !this.on.has(l.id)).map((l) => l.kind)), since = Date.now() - DAY;
    const shown = this.markers.filter((m) => !off.has(m.kind) && !(m.timestamp && m.timestamp < since));
    this.globe.setMarkers(shown);
    this.ground.setMarkers(shown);
  }

  toggleLayer(id: string): void {
    if (!this.on.delete(id)) this.on.add(id);
    const on = this.on.has(id);
    if (id === 'satellites') this.globe.getSatellites().show(on);
    else if (id === 'aurora') this.globe.getSky().showAurora(on);
    else if (id === 'undersea-cables') this.globe.showCables(on);
    else this.update();
  }
}
