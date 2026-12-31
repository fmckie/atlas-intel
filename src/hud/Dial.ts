// ============================================================================
// Atlas Intel — The dial: the last 24 hours around the planet, in UTC
// Orange lines are earthquakes, longer for stronger ones. White bars are
// headlines and amber bars are fires, counted every ten minutes. While Atlas
// starts, the same ring shows each feed as it arrives.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { FEEDS, feedCount } from '@/components/FeedsPanel';

type Rec = Record<string, unknown>;
interface Quake { id: string; at: number; size: number; place: string }
const DAY = 86_400_000, BINS = 144, angle = (ms: number) => ((ms % DAY) / DAY) * Math.PI * 2 - Math.PI / 2;
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

export class Dial {
  private canvas = document.createElement('canvas');
  private quakes: Quake[] = [];
  private fires: number[] = [];
  private headlines: number[] = [];
  private started = performance.now();
  private settled = 0; // when the start-up ring gave way to the day
  private shown = 0;
  private pointer: { x: number; y: number } | null = null;
  private over: Quake | null = null;

  constructor(private stage: HTMLElement, private disc: () => { x: number; y: number; r: number } | null, private hover: (text: string | null, x: number, y: number) => void) {
    this.canvas.className = 'dial';
    stage.append(this.canvas);
    dataBridge.on('earthquakes', (d) => { this.quakes = ((d as Rec).earthquakes as Rec[] ?? []).map((q) => ({ id: `eq-${q.id}`, at: new Date(String(q.time)).getTime(), size: Number(q.magnitude) || 0, place: String(q.place ?? '') })).filter((q) => Date.now() - q.at < DAY); });
    dataBridge.on('wildfires', (d) => { this.fires = this.count(((d as Rec).fires as Rec[] ?? []).map((f) => f.detected)); });
    dataBridge.on('press', (d) => { this.headlines = this.count((((d as Rec).times as string[]) ?? [])); });
    stage.addEventListener('pointermove', (e) => { const r = stage.getBoundingClientRect(); this.pointer = (e.target as Element).tagName === 'CANVAS' ? { x: e.clientX - r.left, y: e.clientY - r.top } : null; });
    stage.addEventListener('click', (e) => { if (this.over && this.shown > 0.5) { e.stopPropagation(); window.dispatchEvent(new CustomEvent('atlas:open-marker', { detail: this.over.id })); } }, true);
  }

  private count(times: unknown[]): number[] {
    const bins = new Array<number>(BINS).fill(0), now = Date.now();
    for (const t of times) { const at = new Date(String(t)).getTime(); if (now - at < DAY && at <= now) bins[Math.floor(((at % DAY) / DAY) * BINS)]++; }
    return bins;
  }

  draw(allowed: boolean): void {
    const d = this.disc(), w = this.stage.clientWidth, h = this.stage.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fits = d && d.r * 1.2 < Math.min(h, w) / 2 + 24 && d.r > 90 ? 1 : 0;
    this.shown += ((allowed && fits ? 1 : 0) - this.shown) * 0.12;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    const c = this.canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!d || this.shown < 0.02) { this.clearHover(); return; }
    c.globalAlpha = this.shown;
    c.translate(d.x, d.y);
    const now = performance.now(), loaded = FEEDS.filter((f) => dataBridge.getCached(f.data)).length;
    if (!this.settled && (still.matches || loaded === FEEDS.length && now - this.started > 1500 || now - this.started > 7000)) this.settled = now;
    const day = this.settled ? Math.min((now - this.settled) / 1100, 1) : 0;
    if (day < 1) this.drawStart(c, d.r * 1.09, 1 - day);
    if (day > 0) this.drawDay(c, d, d.r * 1.09, day);
  }

  private arc(c: CanvasRenderingContext2D, r: number, a: number, b: number, color: string, width: number): void {
    c.beginPath(); c.arc(0, 0, r, a, b); c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }

  private spoke(c: CanvasRenderingContext2D, a: number, from: number, to: number, color: string, width: number): void {
    c.beginPath(); c.moveTo(Math.cos(a) * from, Math.sin(a) * from); c.lineTo(Math.cos(a) * to, Math.sin(a) * to); c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }

  /** One segment per feed, lit when its data arrives. */
  private drawStart(c: CanvasRenderingContext2D, r: number, alpha: number): void {
    const each = (Math.PI * 2) / FEEDS.length, base = c.globalAlpha;
    FEEDS.forEach((f, i) => {
      const a = i * each - Math.PI / 2, here = !!dataBridge.getCached(f.data), mid = a + each / 2;
      c.globalAlpha = base * alpha * (here ? 1 : 0.22);
      this.arc(c, r, a + 0.02, a + each - 0.02, here ? f.color : '#8fa6b3', here ? 5 : 2);
      if (!here) return;
      c.font = '11px B612, sans-serif'; c.fillStyle = '#eaf4f9'; c.textBaseline = 'middle'; c.textAlign = Math.cos(mid) >= 0 ? 'left' : 'right';
      c.fillText(`${f.name} ${feedCount(f).toLocaleString('en-GB')}`, Math.cos(mid) * (r + 14), Math.sin(mid) * (r + 14));
    });
    c.globalAlpha = base;
  }

  private drawDay(c: CanvasRenderingContext2D, d: { x: number; y: number }, r: number, grow: number): void {
    const now = Date.now(), base = c.globalAlpha, age = (at: number) => 0.32 + 0.68 * (1 - Math.min((now - at) / DAY, 1));
    c.globalAlpha = base * grow;
    this.arc(c, r, 0, Math.PI * 2, 'rgba(143, 200, 224, 0.42)', 1);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let hour = 0; hour < 24; hour++) {
      const a = (hour / 24) * Math.PI * 2 - Math.PI / 2, main = hour % 3 === 0;
      this.spoke(c, a, r - (main ? 7 : 4), r, 'rgba(190, 226, 242, 0.7)', 1);
      if (main) { c.font = '10.5px "B612 Mono", monospace'; c.fillStyle = 'rgba(214, 236, 246, 0.86)'; c.fillText(String(hour).padStart(2, '0'), Math.cos(a) * (r + 64), Math.sin(a) * (r + 64)); }
    }
    const bars = (bins: number[], color: string, from: number, reach: number) => {
      const most = Math.max(...bins, 1);
      bins.forEach((n, i) => {
        if (!n) return;
        let at = now - (now % DAY) + ((i + 0.5) / BINS) * DAY;
        if (at > now) at -= DAY;
        c.globalAlpha = base * grow * age(at);
        this.spoke(c, ((i + 0.5) / BINS) * Math.PI * 2 - Math.PI / 2, from, from + reach * grow * Math.sqrt(n / most), color, 2.2);
      });
    };
    bars(this.fires, '#ffb347', r + 3, 13);
    bars(this.headlines, '#eaf4f9', r + 19, 14);

    this.over = null;
    let nearest = 9;
    for (const q of this.quakes) {
      const a = angle(q.at), from = r + 36, to = from + (2 + Math.max(q.size, 0) ** 1.7) * grow;
      if (this.pointer) {
        const x = this.pointer.x - d.x, y = this.pointer.y - d.y, far = Math.hypot(x, y), off = Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) - a), Math.cos(Math.atan2(y, x) - a))) * far;
        if (far > from - 6 && far < Math.max(to, from + 12) + 6 && off < nearest) { nearest = off; this.over = q; }
      }
      c.globalAlpha = base * grow * age(q.at);
      this.spoke(c, a, from, to, '#ff8a4d', q.size >= 5 ? 2.2 : 1.2);
      if (q.size >= 5.5) { c.font = '10.5px "B612 Mono", monospace'; c.fillStyle = '#ffb08a'; c.fillText(q.size.toFixed(1), Math.cos(a) * (to + 11), Math.sin(a) * (to + 11)); }
    }
    c.globalAlpha = base * grow;
    if (this.over) this.spoke(c, angle(this.over.at), r + 30, r + 40 + (2 + Math.max(this.over.size, 0) ** 1.7), '#5fd4ff', 2.5);
    this.spoke(c, angle(now), r - 10, r + 54, '#5fd4ff', 1.6);
    c.globalAlpha = base;
    if (this.over && this.pointer) this.hover(`Magnitude ${this.over.size.toFixed(1)}, ${this.over.place}, ${new Date(this.over.at).toISOString().slice(11, 16)} UTC`, this.pointer.x, this.pointer.y);
    else this.clearHover();
  }

  private hovering = false;
  private clearHover(): void {
    if (this.over) { this.hovering = true; return; }
    if (this.hovering) { this.hovering = false; this.hover(null, 0, 0); }
  }
}
