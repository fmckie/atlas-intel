// ============================================================================
// Atlas Intel — Evidence you can trace
// Pick any claim on a page, and lines run from it to its sources, numbered in
// the order they appeared. A round mark is a news outlet, a diamond is an early
// post nobody has confirmed, and a square is a measurement.
// ============================================================================

import { h, replaceChildren } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

export interface Source { at: number | null; by: string; where?: string; note?: string; text: string; url?: string; kind: 'news' | 'early' | 'data' }
export interface Claim { id: string; el: HTMLElement; sources: Source[]; about: string }

const DAY = 86400, NS = 'http://www.w3.org/2000/svg';
const time = (t: number) => new Date(t * 1000).toLocaleString('en-GB', { ...(Date.now() / 1000 - t > 20 * 3600 ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const gap = (s: number) => (s < 90 ? 'same minute' : s < 5400 ? `${Math.round(s / 60)} min later` : s < 2 * DAY ? `${Math.round(s / 3600)} hr later` : `${Math.round(s / DAY)} days later`);

export class Trace {
  readonly rail = h('aside', { class: 'rail', 'aria-label': 'Sources', 'aria-live': 'polite' });
  private lines = document.createElementNS(NS, 'svg');
  private claims: Claim[] = [];
  private chosen: string | null = null;
  private all = false;
  private cards: HTMLElement[] = [];

  /** `frame` holds both the claims and the rail, so the lines can run between them. */
  constructor(private frame: HTMLElement, private picked: (c: Claim) => void = () => undefined) {
    this.lines.setAttribute('class', 'threads');
    this.lines.setAttribute('aria-hidden', 'true');
    new ResizeObserver(() => this.draw(false)).observe(this.frame);
    this.frame.addEventListener('scroll', () => this.draw(false), { capture: true, passive: true });
  }

  set(claims: Claim[]): void {
    this.claims = claims.filter((c) => c.sources.length);
    this.chosen = null;
    this.frame.append(this.lines);
    for (const c of this.claims) { c.el.classList.add('claim'); c.el.setAttribute('aria-pressed', 'false'); c.el.addEventListener('click', () => this.pick(c.id)); }
    if (this.claims[0]) this.pick(this.claims[0].id);
    else replaceChildren(this.rail, h('p', { class: 'small' }, 'Nothing here has a source to trace yet.'));
  }

  pick(id: string): void {
    const c = this.claims.find((x) => x.id === id);
    if (!c) return;
    this.chosen = id;
    this.all = false;
    this.claims.forEach((x) => x.el.setAttribute('aria-pressed', String(x === c)));
    this.fill(c);
    this.picked(c);
  }

  private fill(c: Claim): void {
    const order = [...c.sources].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)), dated = order.filter((s) => s.at), room = Math.max(3, Math.floor((this.rail.clientHeight - 96) / 68) || 6), shown = this.all ? order : order.slice(0, room);
    this.cards = shown.map((s, i) => {
      const before = i && s.at && order[i - 1].at ? gap(s.at - order[i - 1].at!) : '', safe = s.url ? sanitizeURL(s.url) : '';
      return h('li', { class: `src ${s.kind}` }, h('i', { class: 'node' }, String(i + 1)), h('div', null, h('p', { class: 'by' }, h('b', null, s.by), [s.at ? time(s.at) : '', before, s.where ?? ''].filter(Boolean).join(', ')), safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, s.text) : h('span', null, s.text), s.note ? h('p', { class: 'note' }, s.note) : null));
    });
    const now = Date.now() / 1000;
    replaceChildren(this.rail,
      h('h3', null, dated.length > 1 ? 'In the order they appeared' : 'Where this comes from'),
      dated.length > 1 ? this.clock(dated, now) : h('p', { class: 'small' }, c.about),
      h('ol', null, ...this.cards),
      ...(order.length > shown.length ? [h('button', { class: 'more', onClick: () => { this.all = true; this.fill(c); } }, `Show ${order.length - shown.length} more`)] : []));
    requestAnimationFrame(() => this.draw(true));
  }

  /** The same sources on the last 24 hours, so bunching shows. Ones from before that sit at the left edge. */
  private clock(list: Source[], now: number): HTMLElement {
    const x = (t: number) => Math.max(0, Math.min(1, 1 - (now - t) / DAY)) * 100;
    return h('div', { class: 'when-strip', title: 'When each one appeared, over the last 24 hours' }, ...list.map((s) => { const i = h('i', { class: s.kind }); i.style.left = `${x(s.at!)}%`; return i; }), h('small', null, '24 hours ago'), h('small', null, 'Now, in UTC'));
  }

  private draw(fresh: boolean): void {
    const c = this.claims.find((x) => x.id === this.chosen), own = this.frame.getBoundingClientRect(), rail = this.rail.getBoundingClientRect();
    this.lines.replaceChildren();
    if (!c || !own.width || !c.el.isConnected || rail.left < own.left + 200) return; // stacked on a narrow screen
    this.lines.setAttribute('viewBox', `0 0 ${own.width} ${own.height}`);
    const a = c.el.getBoundingClientRect(), pane = c.el.closest('.claims')?.getBoundingClientRect() ?? own, grid = c.el.closest('.gauges, .drivers, .sides, .watch')?.getBoundingClientRect(), inside = (y: number) => Math.min(Math.max(y, pane.top + 3), pane.bottom - 3) - own.top;
    const add = (d: string, kind: string, wait: number) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', `thread ${kind}${fresh ? ' fresh' : ''}`); p.setAttribute('pathLength', '1'); p.style.animationDelay = `${wait}s`; this.lines.append(p); };
    let x1 = a.right - own.left + 2, y1 = inside(a.top + Math.min(a.height / 2, 24)), wait = 0;
    if (grid && a.right < grid.right - 24) {
      // Something sits to the right, so go up the gap beside it and along the top, never across the words
      const gap = x1 + 3, top = inside(grid.top - 4), out = grid.right - own.left + 8;
      add(`M${x1} ${y1}Q${gap} ${y1} ${gap} ${y1 - 5}V${top + 5}Q${gap} ${top} ${gap + 5} ${top}H${out}`, this.cards[0]?.classList[1] ?? 'news', 0);
      [x1, y1, wait] = [out, top, 0.25];
    }
    this.cards.forEach((card, i) => {
      const b = card.querySelector('.node')!.getBoundingClientRect(), y2 = b.top + b.height / 2 - own.top, x2 = b.left - own.left - 4;
      if (b.bottom < rail.top || b.top > rail.bottom - 4) return;
      const bend = Math.max(30, (x2 - x1) * 0.55);
      add(`M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, card.classList[1], wait + Math.min(i * 0.1, 0.9));
    });
  }
}
