// ============================================================================
// Atlas Intel — Beams: from a claim on the page to where it was reported
// Each line ends on a country on the globe. If that country is round the far
// side, the line stops at the planet's edge, with the name beside it.
// ============================================================================

import type { GlobeMap } from '@/components/GlobeMap';

export interface End { lat: number; lng: number; name: string; note: string; delay: number } // delay in seconds
const NS = 'http://www.w3.org/2000/svg';
const still = window.matchMedia('(prefers-reduced-motion: reduce)');
interface Box { x: number; y: number; w: number; h: number }
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class Beams {
  private svg = document.createElementNS(NS, 'svg');
  private from: HTMLElement | null = null;
  private ends: { end: End; path: SVGPathElement; dot: SVGCircleElement; label: SVGTextElement; wide: number; side: number }[] = [];
  private born = 0;
  private running = false;

  constructor(private stage: HTMLElement, private globe: GlobeMap) {
    this.svg.setAttribute('class', 'beams');
    this.svg.setAttribute('aria-hidden', 'true');
    stage.append(this.svg);
  }

  set(from: HTMLElement | null, ends: End[] = []): void {
    this.from = from;
    this.svg.replaceChildren();
    this.ends = !from ? [] : ends.map((end) => {
      const path = document.createElementNS(NS, 'path'), dot = document.createElementNS(NS, 'circle'), label = document.createElementNS(NS, 'text');
      path.setAttribute('pathLength', '1');
      dot.setAttribute('r', '3.5');
      for (const [text, kind] of [[end.name, 'name'], [end.note, 'note']]) { const t = document.createElementNS(NS, 'tspan'); t.setAttribute('class', kind); t.textContent = text; label.append(t); }
      this.svg.append(path, dot, label);
      return { end, path, dot, label, wide: Math.max(...[...label.children].map((t) => (t as SVGTSpanElement).getComputedTextLength())), side: 0 };
    });
    this.born = performance.now();
    if (this.ends.length && !this.running) { this.running = true; this.frame(); }
  }

  private frame = (): void => {
    if (!this.ends.length || !this.from?.isConnected) { this.running = false; this.svg.replaceChildren(); return; }
    requestAnimationFrame(this.frame);
    const own = this.stage.getBoundingClientRect(), a = this.from.getBoundingClientRect(), disc = this.globe.disc(), room = own.right - a.right > 260;
    this.svg.style.opacity = disc && room ? '1' : '0';
    if (!disc || !room) return;
    const t = (performance.now() - this.born) / 1000, x1 = a.right - own.left, y1 = a.top - own.top + Math.min(a.height / 2, 30), taken: Box[] = [];
    for (const e of this.ends) {
      const p = this.globe.where(e.end.lat, e.end.lng);
      let { x, y } = p;
      if (!p.front) { // round the far side: stop at the edge, in the direction it lies
        const dx = x - disc.x, dy = y - disc.y, far = Math.hypot(dx, dy) || 1;
        x = disc.x + (dx / far) * disc.r; y = disc.y + (dy / far) * disc.r;
      }
      const age = still.matches ? 9 : t - e.end.delay, drawn = Math.min(Math.max(age / 0.5, 0), 1), ease = 1 - (1 - drawn) ** 3, bend = Math.max(60, (x - x1) * 0.5);
      e.path.setAttribute('d', `M${x1} ${y1}C${x1 + bend} ${y1} ${x - bend * 0.6} ${y} ${x} ${y}`);
      e.path.style.strokeDasharray = `${ease} 1`;
      e.path.setAttribute('class', `beam-line${p.front ? '' : ' beyond'}`);
      const lit = Math.min(Math.max((age - 0.35) / 0.3, 0), 1);
      e.dot.setAttribute('cx', String(x)); e.dot.setAttribute('cy', String(y)); e.dot.style.opacity = String(p.front ? lit : 0);
      // Put the name where it doesn't cover another one. It keeps the side it's on, so it doesn't jump about
      const w = e.wide + 4, places: [number, number, string][] = [[x + 11, y - 15, 'start'], [x - 11 - w, y - 15, 'end'], [x - w / 2, y - 46, 'middle'], [x - w / 2, y + 10, 'middle'], [x + 11, y + 6, 'start'], [x - 11 - w, y + 6, 'end']];
      const out = !p.front && x > disc.x, order = [...places.keys()].map((i) => (i + (p.front ? e.side : out ? 0 : 1)) % places.length), fits = order.find((i) => { const b = { x: places[i][0], y: places[i][1], w, h: 36 }; return b.x > x1 + 30 && b.x + w < own.width - 6 && !taken.some((o) => hit(o, { x: b.x - 10, y: b.y - 2, w: w + 20, h: 40 })); }); // with a gap, so two names never run together
      if (fits === undefined) { e.label.style.opacity = '0'; continue; }
      e.side = fits;
      const [bx, by, anchor] = places[fits], tx = anchor === 'start' ? bx : anchor === 'end' ? bx + w : bx + w / 2;
      taken.push({ x: bx, y: by, w, h: 36 });
      e.label.setAttribute('text-anchor', anchor);
      [...e.label.children].forEach((s, i) => { s.setAttribute('x', String(tx)); s.setAttribute('y', String(by + 14 + i * 17)); });
      e.label.style.opacity = String(lit);
    }
  };
}
