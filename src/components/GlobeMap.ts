// ============================================================================
// Atlas Intel — The globe: orbit down to about 380 km
// ============================================================================

import Globe, { type GlobeInstance } from 'globe.gl';
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Coordinates, MapMarker } from '@/types/index';
import { CableLayer, type Cable } from '@/globe/CableLayer';
import { RADIUS, toVector } from '@/globe/geo';
import { CountryLayer, type Lit } from '@/globe/CountryLayer';
import { DRAWN_KINDS, ObjectLayer } from '@/globe/ObjectLayer';
import { RealEarth } from '@/globe/RealEarth';
import { SatelliteLayer } from '@/globe/SatelliteLayer';
import { Sky } from '@/globe/Sky';
import { TargetView } from '@/globe/TargetView';
import { MarkLayer, type Mark } from '@/globe/MarkLayer';

export const HANDOFF = 0.06; // height, in Earth radii, where the ground view takes over
const HIGHEST = 6.5;
const FILE_WIDTH = 350 - 262; // the open file is wider than the feeds, so the target sits between them
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

export class GlobeMap {
  private globe!: GlobeInstance;
  private earth!: RealEarth;
  private objects!: ObjectLayer;
  private cables!: CableLayer;
  private marks!: MarkLayer;
  private lit!: CountryLayer;
  private hush = 0; // how far everything else has faded, while a story has the globe
  private hushed = false;
  private target!: TargetView;
  private sky!: Sky;
  private satellites!: SatelliteLayer;
  private bloom!: UnrealBloomPass;
  private running = true;
  private lastFrame = 0;
  private wanted = 0; // height being zoomed to; 0 when not zooming
  private toward: { lat: number; lng: number } | null = null;
  private idle = 0;
  private pending: MapMarker[] | null = null;
  private clickTimer = 0;
  private flight = 0;
  private gliding = 0; // the glide in progress, or 0
  private cover = { left: 0, right: 0 };
  private shift = 0;
  private refit = false;

  constructor(private container: HTMLElement, private on: { low: () => void; hover: (text: string | null, x: number, y: number) => void; dive: (lat: number, lng: number) => void }) {}

  init(): void {
    this.globe = new Globe(this.container, { animateIn: false }).backgroundColor('#010206').width(this.container.clientWidth).height(this.container.clientHeight).showAtmosphere(false);
    const scene = this.globe.scene(), renderer = this.globe.renderer(), camera = this.camera();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // every shader here already works in screen colours
    camera.far = 40_000;
    camera.updateProjectionMatrix();
    this.sky = new Sky(scene);
    this.earth = new RealEarth(scene, renderer.capabilities.getMaxAnisotropy());
    this.objects = new ObjectLayer(scene);
    this.cables = new CableLayer(scene);
    this.marks = new MarkLayer(scene);
    this.lit = new CountryLayer(scene);
    this.satellites = new SatelliteLayer(scene);
    this.target = new TargetView(scene, camera);
    this.globe.globeMaterial(this.earth.material).lights([]);

    // Bright things bloom: the Sun, city lights, fires and satellites
    const composer = this.globe.postProcessingComposer();
    composer.renderTarget1.samples = composer.renderTarget2.samples = 4;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.container.clientWidth, this.container.clientHeight), 0.34, 0.45, 0.86);
    composer.addPass(this.bloom);

    const controls = this.globe.controls();
    controls.enableZoom = false; // replaced below, so it can zoom towards the pointer
    controls.enablePan = false;
    controls.autoRotate = !still.matches;
    controls.autoRotateSpeed = 0.22;
    controls.addEventListener('start', () => this.touched());
    this.setupPointer();
    window.addEventListener('resize', () => { this.globe.width(this.container.clientWidth).height(this.container.clientHeight); });
    this.lastFrame = performance.now();
    this.tick();
  }

  private camera(): THREE.PerspectiveCamera { return this.globe.camera() as THREE.PerspectiveCamera; }
  private touched(): void { this.idle = performance.now(); this.globe.controls().autoRotate = false; }

  /** Stop drawing while the ground view covers the globe. */
  setRunning(on: boolean): void {
    if (on === this.running) return;
    this.running = on;
    this.lastFrame = performance.now();
    if (on) { this.globe.resumeAnimation(); this.tick(); } else this.globe.pauseAnimation();
  }

  private tick = (): void => {
    if (!this.running) return;
    requestAnimationFrame(this.tick);
    const now = performance.now(), camera = this.camera(), w = this.container.clientWidth, h = this.container.clientHeight, dpr = this.globe.renderer().getPixelRatio();
    const wasActive = this.target.active, holding = this.target.update((now - this.lastFrame) / 1000, w, h, FILE_WIDTH);
    if (wasActive && !holding) { this.globe.controls().enabled = true; this.wanted = 0; this.shift = 0; }
    if (!holding) this.settle((now - this.lastFrame) / 1000, w, h);
    if (!holding && this.wanted) this.zoomStep(Math.min((now - this.lastFrame) / 1000, 0.05));
    if (this.idle && now - this.idle > 60_000 && !still.matches && !holding) { this.idle = 0; this.globe.controls().autoRotate = true; }
    this.lastFrame = now;
    const m = this.target.marker;
    this.bloom.strength = 0.34 * THREE.MathUtils.smoothstep(camera.position.length() / RADIUS - 1, 0.03, 0.5); // close up, city lights would flood the view
    this.earth.update(camera, m ? this.target.spot : camera.position, m ? { lat: m.lat, lng: m.lng, distance: this.target.distance } : null);
    this.objects.update(camera, h, dpr);
    this.sky.update(camera, dpr);
    this.satellites.update(dpr);
    this.marks.update(camera);
    this.lit.update();
    const goal = this.hushed ? 1 : 0;
    if (this.hush !== goal) { this.hush = Math.abs(goal - this.hush) < 0.02 ? goal : this.hush + (goal - this.hush) * 0.12; for (const k of DRAWN_KINDS) this.objects.reveal(k as Parameters<ObjectLayer['reveal']>[0], 1 - this.hush); }
  };

  // --- Framing ---------------------------------------------------------------

  /** Say how much of each side a page or file covers, so the globe can sit in what is left. */
  setCover(left: number, right: number): void {
    if (left === this.cover.left && right === this.cover.right) return;
    this.cover = { left, right };
    this.refit = true;
  }

  /** The height at which the whole globe, and the ring around it, fit the free space. */
  fitAltitude(): number {
    const w = this.container.clientWidth - this.cover.left - this.cover.right, h = this.container.clientHeight, most = h * 0.36;
    const r = THREE.MathUtils.clamp((w / 2 - 72) / 1.09, Math.min(90, most), most), k = (r * Math.tan((this.camera().fov * Math.PI) / 360)) / (h / 2);
    return THREE.MathUtils.clamp(Math.sqrt(1 + 1 / (k * k)) - 1, 1.2, HIGHEST);
  }

  private settle(dt: number, w: number, h: number): void {
    const camera = this.camera(), goal = (this.cover.right - this.cover.left) / 2;
    this.shift = still.matches || Math.abs(goal - this.shift) < 0.4 ? goal : THREE.MathUtils.lerp(this.shift, goal, 1 - Math.exp(-dt * 6));
    if (Math.abs(this.shift) > 0.5) camera.setViewOffset(w, h, this.shift, 0, w, h); else if (camera.view?.enabled) camera.clearViewOffset();
    if (!this.refit || this.gliding || this.wanted) return;
    this.refit = false;
    const pov = this.globe.pointOfView(), fit = this.fitAltitude();
    if (pov.altitude > 1.1 && Math.abs(fit / pov.altitude - 1) > 0.06) void this.glide({ ...pov, altitude: fit }, 1100);
  }

  // --- Zoom ------------------------------------------------------------------

  private setupPointer(): void {
    const canvas = this.globe.renderer().domElement;
    let down: { x: number; y: number } | null = null, moved = false, checked = 0;
    const local = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
    const at = (e: MouseEvent) => {
      const p = local(e), thing = this.objects.pick(p.x, p.y, this.camera(), p.w, p.h);
      return thing ?? this.satellites.pick(p.x, p.y, this.camera(), p.w, p.h)?.marker ?? null;
    };
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; moved = false; });
    window.addEventListener('pointerup', (e) => {
      if (down && !moved && e.target === canvas) {
        const hit = at(e), p = local(e);
        if (hit) window.dispatchEvent(new CustomEvent('atlas:marker-click', { detail: hit }));
        else if (!this.target.marker) {
          // Wait a moment, in case this is the first half of a double click
          const ground = this.globe.toGlobeCoords(p.x, p.y);
          window.clearTimeout(this.clickTimer);
          if (ground) this.clickTimer = window.setTimeout(() => window.dispatchEvent(new CustomEvent('atlas:ground-click', { detail: ground })), 280);
        }
      }
      down = null;
    });
    canvas.addEventListener('dblclick', (e) => {
      window.clearTimeout(this.clickTimer);
      const p = local(e), ground = this.globe.toGlobeCoords(p.x, p.y);
      if (ground && !this.target.active) this.on.dive(ground.lat, ground.lng);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (down) {
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) moved = true;
        if (this.target.marker) this.target.turn((e.movementX || 0) * -0.35);
        return;
      }
      if (performance.now() - checked < 60) return;
      checked = performance.now();
      const hit = at(e), p = local(e);
      canvas.style.cursor = hit ? 'pointer' : '';
      this.on.hover(hit?.label ?? null, p.x, p.y);
    });
    canvas.addEventListener('pointerleave', () => this.on.hover(null, 0, 0));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const amount = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 5 : 1);
      if (this.target.marker) { this.target.zoom(Math.exp(amount * 0.0012)); return; }
      const p = local(e), ground = this.globe.toGlobeCoords(p.x, p.y);
      this.zoomTo(Math.exp(amount * 0.0017), amount < 0 && ground ? ground : null);
    }, { passive: false });
  }

  private zoomTo(factor: number, toward: { lat: number; lng: number } | null): void {
    this.touched();
    this.flight++;
    this.refit = false;
    this.toward = toward;
    this.wanted = THREE.MathUtils.clamp((this.wanted || this.globe.pointOfView().altitude) * factor, HANDOFF * 0.8, HIGHEST);
  }

  zoomBy(levels: number): void { if (this.target.marker) this.target.zoom(2 ** -levels); else this.zoomTo(2 ** -levels, null); }

  private zoomStep(dt: number): void {
    const pov = this.globe.pointOfView(), next = Math.exp(THREE.MathUtils.lerp(Math.log(pov.altitude), Math.log(this.wanted), 1 - Math.exp(-dt * 7))), share = next < pov.altitude ? 1 - next / pov.altitude : 0;
    let { lat, lng } = pov;
    if (this.toward && share) { // keep the place under the pointer where it is
      lat += (this.toward.lat - lat) * share;
      lng += ((((this.toward.lng - lng) % 360) + 540) % 360 - 180) * share;
    }
    this.globe.pointOfView({ lat, lng, altitude: next }, 0);
    if (next < HANDOFF) { this.wanted = 0; this.on.low(); } else if (Math.abs(next / this.wanted - 1) < 0.002) this.wanted = 0;
  }

  /** Glide to a height above a place. Resolves false if something else took over. */
  async glide(to: { lat: number; lng: number; altitude: number }, ms: number): Promise<boolean> {
    const me = ++this.flight, from = this.globe.pointOfView(), start = performance.now(), turn = (((to.lng - from.lng) % 360) + 540) % 360 - 180;
    this.wanted = 0;
    this.gliding = me;
    this.touched();
    const end = (ok: boolean, done: (v: boolean) => void) => { if (this.gliding === me) this.gliding = 0; done(ok); };
    const far = Math.min(Math.hypot(to.lat - from.lat, turn) / 90, 1), length = still.matches ? 1 : ms;
    return new Promise((done) => {
      const step = () => {
        if (me !== this.flight) return end(false, done);
        const t = Math.min((performance.now() - start) / length, 1), e = t * t * t * (t * (t * 6 - 15) + 10), swing = Math.min(e * 1.12, 1);
        const altitude = Math.exp(THREE.MathUtils.lerp(Math.log(from.altitude), Math.log(to.altitude), e)) + Math.sin(Math.PI * e) * far * 0.7 * Math.max(0, 1 - from.altitude);
        this.globe.pointOfView({ lat: from.lat + (to.lat - from.lat) * swing, lng: from.lng + turn * swing, altitude }, 0);
        if (t < 1) requestAnimationFrame(step); else end(true, done);
      };
      step();
    });
  }

  jump(lat: number, lng: number, altitude: number): void { this.flight++; this.wanted = 0; this.globe.pointOfView({ lat, lng, altitude }, 0); }
  flyTo(c: Coordinates, ms = 1700): void { if (!this.target.active) void this.glide({ lat: c.lat, lng: c.lng, altitude: c.alt ?? 1.6 }, ms); }
  getPointOfView(): Coordinates { const p = this.globe.pointOfView(); return { lat: p.lat, lng: p.lng, alt: p.altitude }; }

  // --- Targets ---------------------------------------------------------------

  openTarget(marker: MapMarker): void {
    this.flight++;
    this.satellites.select(null);
    if (marker.kind === 'satellite') {
      if (this.target.active) this.closeTarget();
      this.satellites.select(Number(marker.data?.index));
      const s = this.satellites.read();
      if (s) void this.glide({ lat: s.lat, lng: s.lng, altitude: Math.min(Math.max((s.km / 6371) * 1.5 + 0.9, 1.3), HIGHEST) }, 1900);
      return;
    }
    this.globe.controls().enabled = false;
    this.objects.select(marker.id);
    this.target.open(marker);
  }

  closeTarget(): void { this.objects.select(null); this.satellites.select(null); this.target.close(); }
  drawPath(path: [number, number, number][]): void { this.target.drawPath(path); }
  getTargetKind(): string | null { return this.target.marker?.kind ?? null; }
  isHolding(): boolean { return this.target.active; }

  private screen(v: THREE.Vector3): { x: number; y: number } | null {
    const p = v.clone().project(this.camera());
    return p.z > 1 ? null : { x: ((p.x + 1) / 2) * this.container.clientWidth, y: ((1 - p.y) / 2) * this.container.clientHeight };
  }

  /** Where the held object is on screen, once the camera has nearly arrived. */
  spot(): { x: number; y: number; arrived: number } | null {
    if (this.target.marker) { const p = this.screen(this.target.spot); return p && { ...p, arrived: THREE.MathUtils.smoothstep(this.target.settled, 0.55, 0.85) }; }
    const s = this.satellites.chosenSpot(), p = s && this.screen(s);
    return p ? { ...p, arrived: 1 } : null;
  }

  /** The planet's circle on screen. */
  disc(): { x: number; y: number; r: number } | null {
    const camera = this.camera(), d = camera.position.length(), centre = this.screen(new THREE.Vector3());
    if (!centre || this.target.active) return null;
    return { ...centre, r: (Math.tan(Math.asin(RADIUS / d)) / Math.tan((camera.fov * Math.PI) / 360)) * (this.container.clientHeight / 2) };
  }

  // --- Layers ----------------------------------------------------------------

  setMarkers(markers: MapMarker[]): void {
    if (!this.pending) window.setTimeout(() => { this.objects.setMarkers(this.pending ?? []); this.pending = null; }, 100);
    this.pending = markers;
  }

  setCables(cables: Cable[]): void { this.cables.set(cables); }
  setMarks(marks: Mark[], hub: { lat: number; lng: number } | null = null): void { this.marks.set(marks, hub); }
  light(list: Lit[]): void { void this.lit.set(list); }
  /** Fade out everything that isn't part of the story on screen. */
  quiet(on: boolean): void { this.hushed = on; this.satellites.hide(on); this.cables.hide(on); }
  /** Where a place is on screen, and whether it's on the side facing you. */
  where(lat: number, lng: number): { x: number; y: number; front: boolean } {
    const v = toVector(lat, lng), camera = this.camera(), p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * this.container.clientWidth, y: ((1 - p.y) / 2) * this.container.clientHeight, front: v.dot(camera.position) > RADIUS * RADIUS * 1.03 };
  }
  showCables(on: boolean): void { this.cables.show(on); }
  getEarth(): RealEarth { return this.earth; }
  getObjects(): ObjectLayer { return this.objects; }
  getSky(): Sky { return this.sky; }
  getSatellites(): SatelliteLayer { return this.satellites; }
  getGlobeInstance(): GlobeInstance { return this.globe; }

  /** 0 for night, 1 for day, at a place right now. */
  daylight(marker: MapMarker): number { return this.earth.daylight(new THREE.Vector3().copy(this.globe.getCoords(marker.lat, marker.lng, 0) as THREE.Vector3)); }
}
