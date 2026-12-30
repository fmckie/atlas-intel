// ============================================================================
// Atlas Intel — Stocks: look up any company, and see what is inside the S&P 500
// Each tile is a company. Its size is its weight in the index, its colour the move.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

type Span = 'day' | 'week' | 'month';
interface Part { symbol: string; name: string; sector: string; weight: number; day: number; week: number; month: number; effect: Record<Span, number> }
interface Parts { sp500: { fetched: string; weights_from: string; index: Record<Span, number>; rows: Part[] } }
interface Found { symbol: string; name: string; exchange: string | null; business: string | null }
interface Box { x: number; y: number; w: number; h: number }

const SPANS: [Span, string][] = [['day', 'Today'], ['week', 'This week'], ['month', 'This month']];
const FULL = { day: 3, week: 6, month: 12 }; // a move this big gets the strongest colour
const signed = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;
const openStock = (symbol: string, name: string) => window.dispatchEvent(new CustomEvent('atlas:stock-file', { detail: { symbol, name } }));

/** Fill a box with tiles whose areas match the values, keeping each one as square as possible. */
export function tiles(values: number[], box: Box): Box[] {
  const total = values.reduce((a, b) => a + b, 0), out: Box[] = [];
  let { x, y, w, h: tall } = box, i = 0;
  const scale = (w * tall) / total;
  while (i < values.length) {
    const side = Math.min(w, tall);
    let row: number[] = [], worst = Infinity;
    for (let j = i; j < values.length; j++) {
      const next = [...row, values[j] * scale], sum = next.reduce((a, b) => a + b, 0), depth = sum / side;
      const ratio = Math.max(...next.map((a) => Math.max(a / depth / depth, depth / (a / depth))));
      if (ratio > worst) break;
      row = next;
      worst = ratio;
    }
    const depth = row.reduce((a, b) => a + b, 0) / side;
    let along = 0;
    for (const area of row) {
      const length = area / depth;
      out.push(w >= tall ? { x, y: y + along, w: depth, h: length } : { x: x + along, y, w: length, h: depth });
      along += length;
    }
    if (w >= tall) { x += depth; w -= depth; } else { y += depth; tall -= depth; }
    i += row.length;
  }
  return out;
}

export class StocksPanel {
  readonly el = h('section', { class: 'brief stocks', 'aria-label': 'Stocks' });
  private span: Span = 'week';
  private input = h('input', { type: 'search', placeholder: 'Company name or share code', 'aria-label': 'Look up a company', autocomplete: 'off' }) as HTMLInputElement;
  private results = h('div', { class: 'results', role: 'status' });
  private body = h('div', null);
  private timer = 0;
  private asked = 0;

  constructor(parent: HTMLElement) {
    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, 'Stocks'), h('p', null, 'Open a company to see where its money goes, what moves its price and where its sites are.')),
        h('button', { class: 'close', 'aria-label': 'Close stocks', onClick: () => this.close() }, '×')),
      h('div', { class: 'lookup' }, this.input, this.results), this.body);
    this.input.addEventListener('input', () => { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.search(), 300); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.results.querySelector('button')?.click(); });
    parent.appendChild(this.el);
    dataBridge.on('index_parts', () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
    window.addEventListener('resize', () => { if (this.isOpen) this.render(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }
  open(): void { this.el.classList.add('open'); this.render(); this.el.scrollTop = 0; this.input.focus(); }

  private async search(): Promise<void> {
    const q = this.input.value.trim(), ask = ++this.asked;
    if (!q) return replaceChildren(this.results);
    let found: Found[] | null = null;
    try {
      const r = await fetch(`/api/intel/stock-search?q=${encodeURIComponent(q)}`);
      if (r.ok) found = (await r.json()).results;
    } catch { /* handled below */ }
    if (ask !== this.asked) return; // a newer search has started
    if (!found) return replaceChildren(this.results, h('p', null, 'The search didn’t work. Try again in a moment.'));
    if (!found.length) return replaceChildren(this.results, h('p', null, `No listed company found for “${q}”.`));
    replaceChildren(this.results, ...found.slice(0, 6).map((r) => h('button', { onClick: () => { openStock(r.symbol, r.name); } }, h('b', null, r.name), h('span', null, [r.symbol, r.exchange, r.business].filter(Boolean).join(' · ')))));
  }

  private render(): void {
    const d = dataBridge.getCached<Parts>('index_parts')?.sp500;
    if (!d) return replaceChildren(this.body, h('p', { class: 'empty' }, 'The S&P 500 is loading. This takes about a minute the first time.'));
    const span = this.span, sectors = new Map<string, Part[]>();
    [...d.rows].sort((a, b) => b.weight - a.weight).forEach((p) => sectors.set(p.sector, [...(sectors.get(p.sector) ?? []), p]));
    const groups = [...sectors].map(([name, parts]) => ({ name, parts, weight: parts.reduce((a, p) => a + p.weight, 0), effect: parts.reduce((a, p) => a + p.effect[span], 0) })).sort((a, b) => b.weight - a.weight);
    const map = h('div', { class: 'treemap' });
    replaceChildren(this.body,
      h('article', null,
        h('h3', null, `What’s inside the S&P 500: ${signed(d.index[span], 2)}% ${SPANS.find(([k]) => k === span)![1].toLowerCase()}`),
        h('div', { class: 'spans', role: 'group', 'aria-label': 'Period' }, ...SPANS.map(([k, label]) => h('button', { 'aria-pressed': String(k === span), onClick: () => { this.span = k; this.render(); } }, label))),
        map, h('p', { class: 'key' }, `A bigger tile is a bigger share of the index. Green is up, orange is down.`)),
      this.movers('What moved it most', d.rows, span),
      h('article', null, h('h3', null, 'By sector'), h('div', { class: 'sectors' }, ...groups.map((g) => h('div', null, h('span', null, g.name), h('small', null, `${g.weight.toFixed(1)}% of the index`), h('b', { class: g.effect >= 0 ? 'up' : 'down' }, `${signed(g.effect, 2)} points`))))),
      h('footer', null, `Weights from State Street’s S&P 500 fund, ${d.weights_from}. Sectors from Wikipedia. Prices from Yahoo Finance, ${timeAgo(new Date(d.fetched).getTime())}. The points are how much of the index’s percentage move came from each company, and are close but not exact.`));
    const w = map.clientWidth, tall = map.clientHeight, title = 17;
    tiles(groups.map((g) => g.weight), { x: 0, y: 0, w, h: tall }).forEach((box, i) => {
      const g = groups[i], showTitle = box.w > 60 && box.h > 44;
      if (showTitle) map.append(this.place(h('span', { class: 'sector' }, g.name), { ...box, h: title }));
      const inner = { x: box.x, y: box.y + (showTitle ? title : 0), w: box.w, h: box.h - (showTitle ? title : 0) };
      tiles(g.parts.map((p) => p.weight), inner).forEach((b, j) => map.append(this.tile(g.parts[j], b, span)));
    });
  }

  private place(el: HTMLElement, b: Box): HTMLElement {
    Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${Math.max(b.w - 1, 1)}px`, height: `${Math.max(b.h - 1, 1)}px` });
    return el;
  }

  private tile(p: Part, b: Box, span: Span): HTMLElement {
    const move = p[span], text = `${p.name}: ${signed(move)}%, ${p.weight.toFixed(2)}% of the index`;
    const big = b.w > 34 && b.h > 24;
    const el = h('button', { title: text, 'aria-label': text, onClick: () => { openStock(p.symbol, p.name); } }, big ? h('b', null, p.symbol) : null, big && b.h > 38 && b.w > 42 ? h('span', null, `${signed(move)}%`) : null);
    const strength = Math.min(Math.abs(move) / FULL[span], 1);
    el.style.background = move >= 0 ? `rgb(${40 - 12 * strength} ${62 + 78 * strength} ${56 + 34 * strength})` : `rgb(${70 + 112 * strength} ${56 + 16 * strength} ${50 - 4 * strength})`;
    if (big) el.style.fontSize = `${Math.min(Math.max(Math.sqrt(b.w * b.h) / 5.2, 9.5), 26)}px`;
    return this.place(el, b);
  }

  private movers(title: string, rows: Part[], span: Span): HTMLElement {
    const sorted = [...rows].sort((a, b) => b.effect[span] - a.effect[span]);
    const list = (heading: string, parts: Part[]) => h('div', null, h('h4', null, heading), ...parts.map((p) => h('button', { onClick: () => { openStock(p.symbol, p.name); } }, h('span', null, p.name), h('small', null, `${signed(p[span])}%`), h('b', { class: p.effect[span] >= 0 ? 'up' : 'down' }, `${signed(p.effect[span], 2)} points`))));
    return h('article', null, h('h3', null, title), h('div', { class: 'movers' }, list('Pulled it up', sorted.slice(0, 6)), list('Pulled it down', sorted.slice(-6).reverse())));
  }
}
