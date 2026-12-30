// ============================================================================
// Atlas Intel — 3D Globe Component (globe.gl + Three.js)
// ============================================================================

import Globe from 'globe.gl';
import type { GlobeInstance } from 'globe.gl';
import * as THREE from 'three';
import type { MapMarker, Coordinates, RenderQuality } from '@/types/index';
import { debounce } from '@/utils/dom-utils';
import { RealEarth } from '@/globe/RealEarth';
import { CableLayer, type Cable } from '@/globe/CableLayer';
import { DRAWN_KINDS, ObjectLayer } from '@/globe/ObjectLayer';
import { TargetView } from '@/globe/TargetView';

/** The file on the right is wider than the feeds on the left, so the target sits between them. */
const FILE_WIDTH = 350 - 262;

// ---------------------------------------------------------------------------
// GlobeMap — wraps globe.gl with markers, atmosphere, rotation, quality
// ---------------------------------------------------------------------------

export class GlobeMap {
  private container: HTMLElement;
  private globe: GlobeInstance | null = null;
  private markers: MapMarker[] = [];
  private autoRotateTimer: ReturnType<typeof setTimeout> | null = null;
  private isInteracting = false;
  private quality: RenderQuality = 'auto';
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingMarkers: MapMarker[] | null = null;
  private visibilityHandler: (() => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  private earth: RealEarth | null = null;
  private objects: ObjectLayer | null = null;
  private cables: CableLayer | null = null;
  private target: TargetView | null = null;
  private reticle = document.createElement('div');
  private hoverLabel = document.createElement('div');
  private frame = 0;
  private lastFrame = 0;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  // -------------------------------------------------------------------------
  // Initialization
  // -------------------------------------------------------------------------

  /** Initialize the globe and attach it to the container */
  async init(quality?: RenderQuality): Promise<void> {
    if (quality) this.quality = quality;

    const width = this.container.clientWidth;
    const height = this.container.clientHeight;

    // globe.gl uses Kapsule — typed as `new Globe(el, config)` but the
    // fluent API lets us chain configuration before/after mounting.
    const instance = new Globe(this.container, { animateIn: false });

    this.globe = instance
      .backgroundImageUrl('/textures/night-sky.png')
      .width(width)
      .height(height)
      .showAtmosphere(true)
      .atmosphereColor('#6aa5ff')
      .atmosphereAltitude(0.17)
      // HTML marker layer
      .htmlElementsData([])
      .htmlElement((d: object) => this.createMarkerElement(d as MapMarker))
      .htmlLat((d: object) => (d as MapMarker).lat)
      .htmlLng((d: object) => (d as MapMarker).lng)
      .htmlAltitude(0.01);

    // Post-mount setup
    this.setupScene();
    this.setupAutoRotation();
    this.setupInteractionHandlers();
    this.setupResizeHandler();
    this.setupVisibilityHandler();
    this.applyQuality();
  }

  // -------------------------------------------------------------------------
  // Scene: realistic Earth, objects, target view
  // -------------------------------------------------------------------------

  private setupScene(): void {
    if (!this.globe) return;
    const scene = this.globe.scene();
    this.earth = new RealEarth(scene, this.globe.renderer().capabilities.getMaxAnisotropy());
    this.objects = new ObjectLayer(scene);
    this.cables = new CableLayer(scene);
    this.target = new TargetView(scene, this.camera());
    this.globe.globeMaterial(this.earth.material).lights([]);
    this.reticle.className = 'reticle';
    this.hoverLabel.className = 'hover-label';
    this.container.append(this.reticle, this.hoverLabel);
    this.setupPicking();
    this.lastFrame = performance.now();
    this.tick();
  }

  private camera(): THREE.PerspectiveCamera {
    return this.globe!.camera() as THREE.PerspectiveCamera;
  }

  private tick = (): void => {
    this.frame = requestAnimationFrame(this.tick);
    if (!this.globe || !this.earth || !this.objects || !this.target) return;
    const now = performance.now(), camera = this.camera();
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const wasActive = this.target.active;
    const flying = this.target.update((now - this.lastFrame) / 1000, w, h, FILE_WIDTH);
    this.lastFrame = now;
    if (wasActive && !flying) this.globe.controls().enabled = true;
    const m = this.target.marker;
    this.earth.update(camera, m ? this.target.spot : camera.position, m ? { lat: m.lat, lng: m.lng, distance: this.target.distance } : null);
    this.objects.update(camera, h, this.globe.renderer().getPixelRatio());

    const settled = this.target.marker ? this.target.settled : 0;
    this.reticle.style.opacity = String(THREE.MathUtils.smoothstep(settled, 0.55, 0.8));
    if (settled > 0.5) {
      const p = this.target.spot.clone().project(camera);
      this.reticle.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -50%) scale(${1.5 - 0.5 * THREE.MathUtils.smoothstep(settled, 0.55, 1)})`;
    }
  };

  /** Click or tap an object to open its file; drag and scroll still move the view. */
  private setupPicking(): void {
    const canvas = this.globe!.renderer().domElement;
    let down: { x: number; y: number } | null = null, moved = false, checked = 0;
    const at = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return this.objects!.pick(e.clientX - r.left, e.clientY - r.top, this.camera(), r.width, r.height);
    };
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; moved = false; });
    window.addEventListener('pointerup', (e) => {
      if (down && !moved && e.target === canvas) {
        const hit = at(e);
        if (hit) window.dispatchEvent(new CustomEvent('atlas:marker-click', { detail: hit }));
        else if (!this.target!.marker) {
          const r = canvas.getBoundingClientRect(), ground = this.globe!.toGlobeCoords(e.clientX - r.left, e.clientY - r.top);
          if (ground) window.dispatchEvent(new CustomEvent('atlas:ground-click', { detail: ground }));
        }
      }
      down = null;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (down) {
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) moved = true;
        if (this.target!.marker) this.target!.turn((e.movementX || 0) * -0.35);
        return;
      }
      if (performance.now() - checked < 60) return;
      checked = performance.now();
      const hit = at(e);
      canvas.style.cursor = hit ? 'pointer' : '';
      this.hoverLabel.style.opacity = hit ? '1' : '0';
      if (hit) {
        const r = canvas.getBoundingClientRect();
        this.hoverLabel.textContent = hit.label ?? '';
        this.hoverLabel.style.transform = `translate(${e.clientX - r.left + 16}px, ${e.clientY - r.top + 12}px)`;
      }
    });
    canvas.addEventListener('wheel', (e) => {
      if (this.target!.marker) this.target!.zoom(e.deltaY > 0 ? 1.08 : 0.92);
    }, { passive: true });
  }

  /** Fly down to one object and hold it in view. */
  openTarget(marker: MapMarker): void {
    if (!this.globe || !this.target) return;
    this.globe.controls().enabled = false;
    this.hoverLabel.style.opacity = '0';
    this.objects!.select(marker.id);
    this.target.open(marker);
  }

  closeTarget(): void {
    this.objects?.select(null);
    this.target?.close();
  }

  drawPath(path: [number, number, number][]): void {
    this.target?.drawPath(path);
  }

  setCables(cables: Cable[]): void {
    this.cables?.set(cables);
  }

  showCables(on: boolean): void {
    this.cables?.show(on);
  }

  getTargetKind(): string | null {
    return this.target?.marker?.kind ?? null;
  }

  getEarth(): RealEarth | null {
    return this.earth;
  }

  getObjects(): ObjectLayer | null {
    return this.objects;
  }

  /** 0 for night, 1 for day, at a place right now. */
  daylight(marker: MapMarker): number {
    return this.earth && this.globe ? this.earth.daylight(new THREE.Vector3().copy(this.globe.getCoords(marker.lat, marker.lng, 0) as THREE.Vector3)) : 1;
  }

  // -------------------------------------------------------------------------
  // Auto-rotation
  // -------------------------------------------------------------------------

  private setupAutoRotation(): void {
    if (!this.globe) return;

    const controls = this.globe.controls();
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.3;
  }

  // -------------------------------------------------------------------------
  // Interaction — pause rotation while user interacts, resume after 60s
  // -------------------------------------------------------------------------

  private setupInteractionHandlers(): void {
    if (!this.globe) return;

    const controls = this.globe.controls();

    controls.addEventListener('start', () => {
      this.isInteracting = true;
      controls.autoRotate = false;

      if (this.autoRotateTimer) {
        clearTimeout(this.autoRotateTimer);
        this.autoRotateTimer = null;
      }
    });

    controls.addEventListener('end', () => {
      this.isInteracting = false;

      // Resume auto-rotation after 60 s of inactivity
      this.autoRotateTimer = setTimeout(() => {
        if (!this.isInteracting) {
          controls.autoRotate = true;
        }
        this.autoRotateTimer = null;
      }, 60_000);
    });
  }

  // -------------------------------------------------------------------------
  // Resize
  // -------------------------------------------------------------------------

  private setupResizeHandler(): void {
    this.resizeHandler = debounce(() => {
      if (!this.globe) return;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      if (w > 0 && h > 0) {
        this.globe.width(w);
        this.globe.height(h);
      }
    }, 200);

    window.addEventListener('resize', this.resizeHandler);
  }

  // -------------------------------------------------------------------------
  // Visibility — pause rendering when tab is hidden
  // -------------------------------------------------------------------------

  private setupVisibilityHandler(): void {
    this.visibilityHandler = () => {
      if (!this.globe) return;

      if (document.hidden) {
        this.globe.pauseAnimation();
      } else {
        this.globe.resumeAnimation();
      }
    };

    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  // -------------------------------------------------------------------------
  // Quality
  // -------------------------------------------------------------------------

  private applyQuality(): void {
    if (!this.globe) return;

    const renderer = this.globe.renderer();
    const dpr = window.devicePixelRatio || 1;

    switch (this.quality) {
      case 'eco':
        renderer.setPixelRatio(Math.min(dpr, 1));
        break;
      case 'sharp':
        renderer.setPixelRatio(Math.min(dpr, 2));
        break;
      case '4k':
        renderer.setPixelRatio(dpr);
        break;
      default: // 'auto'
        renderer.setPixelRatio(Math.min(dpr, 1.5));
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Markers
  // -------------------------------------------------------------------------

  /** Build the DOM element for a single marker */
  private createMarkerElement(marker: MapMarker): HTMLElement {
    const el = document.createElement('div');
    el.className = `globe-marker ${marker.kind}`;
    el.dataset.id = marker.id;
    el.title = marker.label || marker.kind;

    el.addEventListener('click', () => {
      window.dispatchEvent(
        new CustomEvent('atlas:marker-click', { detail: marker }),
      );
    });

    return el;
  }

  /**
   * Set markers with debounced flush.
   *
   * Callers may invoke this rapidly (e.g. on every WebSocket message);
   * the actual DOM/Three.js update is coalesced into ≤ 1 update per 100 ms.
   */
  setMarkers(markers: MapMarker[]): void {
    this.pendingMarkers = markers;

    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushMarkers();
        this.flushTimer = null;
      }, 100);
    }
  }

  private flushMarkers(): void {
    if (!this.globe || !this.pendingMarkers) return;

    this.markers = this.pendingMarkers;
    this.objects?.setMarkers(this.markers);
    this.globe.htmlElementsData(this.markers.filter((m) => !DRAWN_KINDS.includes(m.kind)) as object[]);
    this.pendingMarkers = null;
  }

  // -------------------------------------------------------------------------
  // Camera / Navigation
  // -------------------------------------------------------------------------

  /** Fly the camera to coordinates over `duration` ms (default 1 500) */
  flyTo(coords: Coordinates, duration?: number): void {
    if (!this.globe || this.target?.active) return;

    this.globe.pointOfView(
      { lat: coords.lat, lng: coords.lng, altitude: coords.alt ?? 2.0 },
      duration ?? 1500,
    );
  }

  /** Get the current camera point-of-view as Coordinates */
  getPointOfView(): Coordinates {
    if (!this.globe) return { lat: 0, lng: 0, alt: 2 };

    const pov = this.globe.pointOfView();
    return { lat: pov.lat, lng: pov.lng, alt: pov.altitude };
  }

  // -------------------------------------------------------------------------
  // Public controls
  // -------------------------------------------------------------------------

  /** Update the rendering quality preset */
  setQuality(quality: RenderQuality): void {
    this.quality = quality;
    this.applyQuality();
  }

  /** Pause auto-rotation */
  pauseRotation(): void {
    if (!this.globe) return;
    this.globe.controls().autoRotate = false;
  }

  /** Resume auto-rotation */
  resumeRotation(): void {
    if (!this.globe) return;
    this.globe.controls().autoRotate = true;
  }

  /** Access the underlying GlobeInstance (escape hatch for advanced usage) */
  getGlobeInstance(): GlobeInstance | null {
    return this.globe;
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  /** Tear down everything: timers, listeners, Three.js resources */
  destroy(): void {
    cancelAnimationFrame(this.frame);
    // Clear pending timers
    if (this.autoRotateTimer) {
      clearTimeout(this.autoRotateTimer);
      this.autoRotateTimer = null;
    }

    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // Remove global listeners
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }

    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }

    // Destroy globe.gl internals (disposes Three.js objects)
    if (this.globe) {
      this.globe._destructor();
      this.globe = null;
    }

    // Clear container DOM
    this.container.innerHTML = '';
  }
}
