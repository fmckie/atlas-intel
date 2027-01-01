// ============================================================================
// Atlas Intel — Arc: the instrument you set your own percentage on
// Drag it, tap it or use the arrow keys. Once you've locked yours in, the
// betting market's needle swings in on the same scale, and amber fills the gap.
// ============================================================================

import { h } from '@/utils/dom-utils';

const W = 560, H = 276, CX = 280, CY = 268, R = 226;
const point = (v: number, r: number): [number, number] => { const a = Math.PI * (1 - v / 100); return [CX + Math.cos(a) * r, CY - Math.sin(a) * r]; };
const arc = (a: number, b: number, r: number) => { const [x1, y1] = point(Math.min(a, b), r), [x2, y2] = point(Math.max(a, b), r); return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

export class Arc {
  readonly el = h('div', { class: 'arc', tabindex: '0', role: 'slider', 'aria-valuemin': '1', 'aria-valuemax': '99' });
  value: number | null = null;
  onSet: (v: number) => void = () => undefined;
  private market: number | null = null;
  private swing = 0;
  private locked = false;

  constructor(ask: string, private no: string, private yes: string) {
    this.el.setAttribute('aria-label', `${ask} Your percentage`);
    const at = (e: PointerEvent) => {
      const b = this.el.querySelector('svg')!.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W - CX, y = CY - ((e.clientY - b.top) / b.height) * H;
      this.pick(Math.round((1 - Math.atan2(Math.max(y, 0), x) / Math.PI) * 100));
    };
    let down = false;
    this.el.addEventListener('pointerdown', (e) => { if (this.locked) return; down = true; try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ } at(e); });
    this.el.addEventListener('pointermove', (e) => { if (down && !this.locked) at(e); });
    for (const end of ['pointerup', 'pointercancel']) this.el.addEventListener(end, () => { down = false; });
    this.el.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
      if (!step || this.locked) return;
      e.preventDefault(); e.stopPropagation();
      this.pick((this.value ?? 50) + step);
    });
    this.draw();
  }

  private pick(v: number): void { this.value = Math.min(99, Math.max(1, v)); this.draw(); this.onSet(this.value); }

  /** Show where the betting stands, next to yours if you gave one. */
  reveal(mine: number | null, market: number, quick = false): void {
    this.locked = true;
    this.value = mine;
    this.market = market;
    this.el.setAttribute('aria-disabled', 'true');
    const start = performance.now(), from = mine ?? 50;
    const step = () => { const t = still.matches || quick ? 1 : Math.min((performance.now() - start) / 1100, 1), e = 1 - (1 - t) ** 3; this.swing = from + (market - from) * e; this.draw(); if (t < 1 && this.el.isConnected) requestAnimationFrame(step); };
    step();
  }

  private draw(): void {
    const v = this.value, m = this.market === null ? null : this.swing, out: string[] = [];
    for (let i = 0; i <= 100; i += 2) { const big = i % 10 === 0, [x1, y1] = point(i, R + 12), [x2, y2] = point(i, R + (big ? 24 : 17)); out.push(`<path class="tick${big ? ' big' : ''}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`); }
    out.push(`<path class="track" d="${arc(0, 100, R)}"/>`);
    if (v !== null && m === null) out.push(`<path class="fill" d="${arc(0, v, R)}"/>`);
    if (v !== null && m !== null && Math.abs(v - m) >= 1) out.push(`<path class="gap" d="${arc(v, m, R)}"/>`);
    const needle = (at: number, kind: string) => { const [x1, y1] = point(at, R - 26), [x2, y2] = point(at, R + 26); return `<path class="needle ${kind}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`; };
    if (m !== null) out.push(needle(m, 'market'));
    if (v !== null) out.push(needle(v, 'you'));
    else if (m === null) { const [x, y] = point(50, R); out.push(`<circle class="start" cx="${x}" cy="${y}" r="11"/>`); }
    const both = m !== null && v !== null;
    out.push(both ? `<text class="two you" x="${CX - 24}" y="${CY - 54}" text-anchor="end">${v}%</text><text class="two market" x="${CX + 24}" y="${CY - 54}">${m < 1 ? '&lt;1' : Math.round(m)}%</text><text class="who" x="${CX - 24}" y="${CY - 22}" text-anchor="end">You</text><text class="who" x="${CX + 24}" y="${CY - 22}">People betting</text>`
      : m !== null ? `<text class="one market" x="${CX}" y="${CY - 40}">${Math.round(m)}%</text><text class="who mid" x="${CX}" y="${CY - 8}">People betting</text>`
        : v === null ? `<text class="who mid" x="${CX}" y="${CY - 62}">Drag along the arc</text>` : `<text class="one" x="${CX}" y="${CY - 30}">${v}%</text>`);
    this.el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${out.join('')}</svg><div class="ends" aria-hidden="true"><span></span><span></span></div>`;
    const ends = this.el.querySelectorAll('.ends span');
    ends[0].textContent = this.no; ends[1].textContent = this.yes;
    if (v !== null) { this.el.setAttribute('aria-valuenow', String(v)); this.el.setAttribute('aria-valuetext', `${v}%${m === null ? '' : `. People betting said ${Math.round(this.market!)}%`}`); }
  }
}
