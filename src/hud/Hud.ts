// ============================================================================
// Atlas Intel — Instruments over the view: position, height, Sun, compass,
// what photo you are looking at, and a lock on whatever is open
// ============================================================================

import type { MapContainer, View } from '@/components/MapContainer';
import { sunAt } from '@/globe/geo';
import { Dial } from '@/hud/Dial';
import { h, replaceChildren } from '@/utils/dom-utils';

const NS = 'http://www.w3.org/2000/svg';
const f = (v: number, digits = 0) => v.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const place = (v: number, plus: string, minus: string) => `${f(Math.abs(v), 3)}° ${v >= 0 ? plus : minus}`;
const height = (km: number) => (km >= 100 ? `${f(km)} km` : km >= 1 ? `${f(km, 1)} km` : `${f(km * 1000)} m`);
const COMPASS: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

export class Hud {
  private dial: Dial;
  private readings = h('dl', { class: 'readings' });
  private compass = h('canvas', { class: 'compass', width: '720', height: '72', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  private lock = document.createElementNS(NS, 'svg');
  private credit = h('p', { class: 'imagery-credit' });
  private label = h('div', { class: 'hover-label' });
  private photo = { source: 'Sentinel-2, 2016', metres: 10 };
  private asked = '';
  private next = 0;
  private modeButton: HTMLElement;
  private lightButton: HTMLElement;
  private seen = 0;

  constructor(private stage: HTMLElement, private map: MapContainer, private page: () => HTMLElement | null, private file: () => HTMLElement | null) {
    this.dial = new Dial(stage, () => map.globe.disc(), (t, x, y) => this.hover(t, x, y));
    this.lock.setAttribute('class', 'lock');
    this.lock.innerHTML = '<g><circle r="46"/><path d="M-62 -40V-62H-40M62 -40V-62H40M-62 40V62H-40M62 40V62H40"/></g><polyline/>';
    this.modeButton = h('button', { class: 'mode', onClick: () => { map.setMode(map.ground.mode === 'photo' ? 'hologram' : 'photo'); this.nameMode(); } }, 'Hologram');
    this.lightButton = h('button', { class: 'light', onClick: () => { map.ground.setAsNow(!map.ground.asNow); } }, '');
    const controls = h('div', { class: 'view-controls', role: 'group', 'aria-label': 'View' },
      h('button', { 'aria-label': 'Zoom in', title: 'Zoom in', onClick: () => map.zoomBy(1) }, '+'), h('button', { 'aria-label': 'Zoom out', title: 'Zoom out', onClick: () => map.zoomBy(-1) }, '−'),
      this.lightButton, this.modeButton, h('button', { class: 'orbit', onClick: () => { const v = map.read(); void map.flyTo({ lat: v.lat * 0.7, lng: v.lng, alt: 2.2 }); } }, 'Orbit'));
    const key = h('p', { class: 'dial-key' }, 'Last 24 hours, UTC', h('span', { class: 'quake' }, 'Earthquakes'), h('span', { class: 'news' }, 'Headlines'), h('span', { class: 'fire' }, 'Fires'));
    stage.append(this.readings, this.compass, this.lock, this.credit, this.label, controls, key);
    map.onMoved = () => void this.whichPhoto();
    void this.whichPhoto();
    this.frame();
  }

  /** Tell the globe how much room the open page and file leave it. */
  reframe(): void {
    const all = this.stage.clientWidth, page = this.page()?.offsetWidth ?? 0, file = this.file() ? 352 : 0;
    if (all < 900) this.map.globe.setCover(0, 0);
    else if (page) this.map.globe.setCover(page, all - page - file > 300 ? file : 0);
    else this.map.globe.setCover(file ? 262 : 0, file);
  }

  nameMode(): void { this.modeButton.textContent = this.map.ground.mode === 'photo' ? 'Hologram' : 'Photo'; }

  hover(text: string | null, x: number, y: number): void {
    this.label.style.opacity = text ? '1' : '0';
    if (!text) return;
    this.label.textContent = text;
    this.label.style.transform = `translate(${Math.min(x + 16, this.stage.clientWidth - this.label.offsetWidth - 8)}px, ${y + 12}px)`;
  }

  /** Name the photo on screen, and credit whoever took it. */
  private async whichPhoto(): Promise<void> {
    const v = this.map.read(), holo = this.map.ground.mode === 'hologram', spot = `${v.mode}${v.lat.toFixed(1)}${v.lng.toFixed(1)}${v.zoom >= 13}${holo}`;
    if (spot === this.asked) return;
    this.asked = spot;
    if (v.mode === 'ground' && v.zoom >= 13) {
      try {
        const r = await fetch(`/api/intel/imagery?lat=${v.lat}&lng=${v.lng}`);
        if (r.ok && spot === this.asked) this.photo = await r.json();
      } catch { /* the last answer stays */ }
      this.map.ground.setCoarse(this.photo.metres >= 10);
    } else this.photo = { source: 'Sentinel-2, 2016', metres: 10 };
    const sentinel = 'Sentinel-2 cloudless 2016 by EOX (modified Copernicus Sentinel data 2016 & 2017)';
    this.credit.textContent = v.mode === 'ground' ? `${holo ? '' : `Photo: ${this.photo.source.startsWith('Sentinel') ? sentinel : `${this.photo.source}. Wider view: ${sentinel}`}. `}Heights: Mapzen, AWS. Buildings and names: © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap` : `Earth and Milky Way: NASA. Clouds: EUMETSAT. Orbits: CelesTrak. Aurora: NOAA. Close up: ${sentinel}`;
  }

  private frame = (): void => {
    requestAnimationFrame(this.frame);
    const now = performance.now(), v = this.map.read(), covered = !!this.page();
    this.stage.dataset.mode = v.mode;
    this.stage.classList.toggle('covered', covered);
    this.dial.draw(v.mode === 'orbit' && !this.map.spot());
    this.drawLock();
    if (now < this.next) return;
    this.next = now + 120;
    this.reframe();
    this.write(v);
    if (v.mode === 'ground') this.drawCompass(v.bearing);
  };

  private write(v: View): void {
    const sun = sunAt(v.lat, v.lng), rows: [string, string][] = [['Over', `${place(v.lat, 'N', 'S')}, ${place(v.lng, 'E', 'W')}`], ['View height', height(v.km)]];
    if (v.mode === 'ground' && v.ground !== null) rows.push(['Ground level', `${f(v.ground)} m`]);
    rows.push(['Sun', sun.height > -0.8 ? `${f(sun.height)}° up` : sun.height > -18 ? `Twilight, ${f(-sun.height)}° below` : 'Night']);
    if (v.mode === 'ground') rows.push(['Photo detail', this.map.ground.mode === 'hologram' ? 'Drawn from map data' : `${this.photo.metres < 1 ? `${f(this.photo.metres * 100)} cm` : `${f(this.photo.metres, this.photo.metres < 10 ? 1 : 0)} m`} a pixel`]);
    this.lightButton.hidden = !(v.mode === 'ground' && v.zoom > 9 && sun.height < 3 && this.map.ground.mode === 'photo');
    this.lightButton.textContent = this.map.ground.asNow ? 'Show in daylight' : 'Show light now';
    if (this.seen !== rows.length) { this.seen = rows.length; replaceChildren(this.readings, ...rows.map(([k]) => h('div', null, h('dt', null, k), h('dd', null, '')))); }
    rows.forEach(([k, value], i) => { const row = this.readings.children[i]; row.firstElementChild!.textContent = k; row.lastElementChild!.textContent = value; });
  }

  private drawCompass(bearing: number): void {
    const c = this.compass.getContext('2d')!, w = 360, px = 3.4;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, w, 36);
    c.textAlign = 'center';
    for (let d = Math.ceil((bearing - 54) / 5) * 5; d <= bearing + 54; d += 5) {
      const x = w / 2 + (d - bearing) * px, at = ((d % 360) + 360) % 360, name = COMPASS[at];
      c.globalAlpha = 1 - (Math.abs(d - bearing) / 56) ** 2;
      c.fillStyle = name ? '#eaf4f9' : '#8fa6b3';
      c.fillRect(x - 0.5, 0, 1, name ? 9 : d % 15 ? 4 : 7);
      if (name) { c.font = 'bold 12px B612, sans-serif'; c.fillText(name, x, 23); } else if (d % 15 === 0) { c.font = '9.5px "B612 Mono", monospace'; c.fillText(String(at).padStart(3, '0'), x, 22); }
    }
    c.globalAlpha = 1;
    c.fillStyle = '#5fd4ff';
    c.beginPath(); c.moveTo(w / 2, 27); c.lineTo(w / 2 - 5, 35); c.lineTo(w / 2 + 5, 35); c.fill();
  }

  /** Mark the open object, and tie it to its file with a line. */
  private drawLock(): void {
    const p = this.map.spot();
    this.lock.style.opacity = p ? String(p.arrived) : '0';
    if (!p) return;
    const [group, line] = this.lock.children as unknown as [SVGGElement, SVGPolylineElement], small = this.stage.dataset.mode === 'orbit';
    group.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${(small ? 0.42 : 1) * (1.7 - 0.7 * p.arrived)})`);
    const file = this.file(), box = file?.getBoundingClientRect(), own = this.stage.getBoundingClientRect(), reach = small ? 27 : 64;
    if (!box || box.left - own.left < p.x + reach + 30) { line.setAttribute('points', ''); return; }
    const x = box.left - own.left, y = box.top - own.top + 44;
    line.setAttribute('points', `${p.x + reach},${p.y - reach} ${Math.min(p.x + reach + 26, x - 12)},${y} ${x},${y}`);
  }
}
