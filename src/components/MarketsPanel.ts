// ============================================================================
// Atlas Intel — Markets: cause, price and effect in one picture
// A line only joins a cause to the price if a headline gives it as the reason,
// and only joins the price to a company whose shares have moved with it before.
// ============================================================================

import { dial, weeks } from '@/components/dial';
import { dataBridge } from '@/services/data-bridge';
import { assets, cost, signed, spark, type Asset, type Reason } from '@/services/why';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Wire { el: HTMLElement; up: boolean; width: number; side: 'cause' | 'effect' }
const NS = 'http://www.w3.org/2000/svg';
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const tone = (v: number) => (v >= 0 ? 'up' : 'down');
const day = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const send = (name: string, detail: unknown) => { window.dispatchEvent(new CustomEvent(name, { detail })); };

export class MarketsPanel {
  readonly el = h('section', { class: 'brief markets', 'aria-label': 'Markets' });
  private picked: string | null = null;
  private chain = h('div', { class: 'chain' });
  private core = h('div', { class: 'core' });
  private wires: Wire[] = [];
  private svg = document.createElementNS(NS, 'svg');

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    this.svg.setAttribute('class', 'wires');
    this.svg.setAttribute('aria-hidden', 'true');
    dataBridge.on('why', () => { if (this.isOpen) this.render(false); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
    new ResizeObserver(() => this.draw()).observe(this.chain);
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    send('atlas:trade', null);
  }

  open(id?: string): void {
    if (id) this.picked = id;
    this.el.classList.add('open');
    this.el.scrollTop = 0;
    this.render(true);
  }

  private choose(all: Asset[]): Asset {
    const odd = (a: Asset) => { const w = weeks(a.history, a.week); return Math.abs(a.week) / (w.usual || 1); };
    const ranked = [...all].sort((a, b) => Number(!!b.why.length) - Number(!!a.why.length) || odd(b) - odd(a));
    return all.find((a) => a.id === this.picked) ?? ranked[0];
  }

  private render(fresh: boolean): void {
    const all = assets(), at = dataBridge.getCached<{ moves?: { fetched: string } }>('why')?.moves?.fetched;
    const head = h('header', null, h('h2', null, 'What moved, and why'), h('button', { class: 'close', 'aria-label': 'Close markets', onClick: () => this.close() }, '×'));
    this.el.classList.toggle('fresh', fresh);
    if (!all.length) return replaceChildren(this.el, head, h('p', { class: 'empty' }, 'Prices and headlines are loading. This takes a minute or two the first time.'));
    const a = this.choose(all);
    const ordered = [...all].sort((x, y) => Math.abs(y.week) - Math.abs(x.week));
    replaceChildren(this.el, head,
      h('div', { class: 'strip', role: 'group', 'aria-label': 'Prices' }, ...ordered.map((x) => {
        const w = weeks(x.history, x.week);
        return h('button', { 'aria-pressed': String(x.id === a.id), 'aria-label': `${x.name}, ${signed(x.week)}% this week`, onClick: () => { this.picked = x.id; this.render(true); } }, dial(x.week / w.most, w.usual / w.most, x.quiet ? 'plain' : tone(x.week), `${signed(x.week)}%`), h('span', null, x.name));
      })),
      h('p', { class: 'dial-note' }, 'This week’s move. The pale band is a normal week, and each end is the biggest week in three months.'),
      h('p', { class: 'answer' }, a.answer), this.chain, this.traders(a), a.note ? h('p', { class: 'aside' }, a.note) : '',
      h('footer', null, `Checked ${at ? timeAgo(new Date(at).getTime()) : 'just now'}. A headline only counts as a reason if it says the price moved the way it really did and names a cause. Past links between prices don’t prove a cause, and may not continue. Prices: Yahoo Finance. Trade: UN Comtrade. This isn’t financial advice.`));
    this.fill(a);
    if (fresh) send('atlas:trade', a.sellers.length ? { sellers: a.sellers, buyers: a.buyers } : null);
  }

  private fill(a: Asset): void {
    this.wires = [];
    const way = a.week >= 0, w = weeks(a.history, a.week), times = w.usual ? Math.abs(a.week) / w.usual : 0;
    const cause = (r: Reason, up: boolean) => {
      const [first, ...rest] = r.headlines, line = (x: Reason['headlines'][number]) => h('p', null, h('a', { href: sanitizeURL(x.url), target: '_blank', rel: 'noopener noreferrer' }, x.title), h('small', null, `${x.by}, ${timeAgo(new Date(x.at).getTime())}`));
      const el = h('div', { class: `cause ${up ? 'up' : 'down'}` }, h('b', null, cap(r.cause)), line(first), rest.length ? h('details', null, h('summary', null, `${rest.length} more`), ...rest.map(line)) : null);
      el.querySelector('details')?.addEventListener('toggle', () => this.draw());
      this.wires.push({ el, up, width: 1.4 + r.outlets.length * 1.1, side: 'cause' });
      return el;
    };
    const left = h('div', { class: 'causes' },
      h('h3', null, 'Why'), ...(a.why.length ? a.why.map((r) => cause(r, way)) : [h('p', { class: 'unknown' }, a.quiet ? 'It barely moved, so there’s nothing to explain.' : 'No headline Atlas reads clearly says why, so it won’t guess.')]),
      ...(a.against.length ? [h('h3', null, 'Pulling the other way'), ...a.against.map((r) => cause(r, !way))] : []),
      ...(a.measured?.length ? [h('h3', null, 'Measured'), ...a.measured.map((m) => h('p', { class: 'fact' }, `${m.text}.`, h('small', null, `${m.source}, ${day(m.date)}`)))] : []));

    this.core = h('div', { class: `core ${a.quiet ? '' : tone(a.week)}` }, h('span', null, a.name), h('strong', null, `${signed(a.week)}%`), h('span', null, cost(a)), spark(a.history, 46),
      h('small', null, times >= 1.5 ? `${times.toFixed(1)} times a normal week` : times > 0 && times < 0.6 ? 'Quieter than a normal week' : 'About a normal week'));

    const rows = a.companies.slice(0, 8), usual = (c: { effect: number }) => (a.quiet ? c.effect : (c.effect * a.week) / 10), most = Math.max(...rows.flatMap((c) => [Math.abs(usual(c)), Math.abs(c.week)]), 1);
    const same = rows.filter((c) => usual(c) * c.week > 0 && Math.abs(c.week) >= 0.3).length;
    const bar = (v: number, kind: string) => { const i = h('i', { class: `${kind} ${tone(v)}` }); i.style.width = `${(Math.abs(v) / most) * 50}%`; return i; };
    const right = h('div', { class: 'effects' }, h('h3', null, 'Who feels it'),
      ...(rows.length ? [
        h('p', { class: 'note' }, a.quiet ? 'What these shares have tended to do when it rises 10%.' : `${same} of these ${rows.length} went the usual way this week.`),
        h('p', { class: 'head' }, h('span', null, ''), h('span', null, a.quiet ? 'If up 10%' : 'Usually'), h('span', null, 'This week')),
        ...rows.map((c) => {
          const el = h('button', { class: 'effect', onClick: () => send('atlas:stock-file', { symbol: c.symbol, name: c.name }) }, h('span', null, c.name), h('span', { class: 'usually' }, `${signed(usual(c))}%`), h('b', { class: tone(c.week) }, `${signed(c.week)}%`), h('span', { class: 'track' }, bar(usual(c), 'usual'), bar(c.week, 'real')));
          this.wires.push({ el, up: usual(c) >= 0, width: 1 + Math.abs(c.effect) / 5, side: 'effect' });
          return el;
        })] : [h('p', { class: 'unknown' }, 'No company Atlas follows has moved with it closely enough to show.')]));
    replaceChildren(this.chain, this.svg, left, this.core, right);
    this.draw();
  }

  /** Join the boxes with lines, wherever they have ended up on screen. */
  private draw(): void {
    const own = this.chain.getBoundingClientRect(), mid = this.core.getBoundingClientRect();
    this.svg.replaceChildren();
    if (!own.width || mid.width > own.width * 0.7) return; // stacked on a narrow screen, where order does the job
    this.svg.setAttribute('viewBox', `0 0 ${own.width} ${own.height}`);
    const causes = this.wires.filter((w) => w.side === 'cause'), effects = this.wires.filter((w) => w.side === 'effect');
    for (const [list, side] of [[causes, 'cause'], [effects, 'effect']] as const) list.forEach((w, i) => {
      const b = w.el.getBoundingClientRect(), spread = (i - (list.length - 1) / 2) * Math.min(16, 120 / list.length), y = mid.top - own.top + mid.height / 2 + spread;
      const [x1, y1, x2, y2] = side === 'cause' ? [b.right - own.left + 8, b.top - own.top + 12, mid.left - own.left - 8, y] : [mid.right - own.left + 8, y, b.left - own.left - 8, b.top - own.top + 12];
      const bend = (x2 - x1) * 0.5, d = `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
      for (const kind of ['wire', 'flow']) {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('class', `${kind} to-${side} ${w.up ? 'up' : 'down'}`);
        if (kind === 'wire') { p.setAttribute('pathLength', '1'); p.style.strokeWidth = String(w.width); }
        this.svg.append(p);
      }
    });
  }

  private traders(a: Asset): HTMLElement | string {
    if (!a.sellers.length) return '';
    const side = (title: string, rows: Asset['sellers'], kind: string) => h('div', { class: kind }, h('h3', null, title), ...rows.map((r) => {
      const bar = h('i', null);
      bar.style.width = `${(r.share / rows[0].share) * 100}%`;
      return h('p', null, r.iso ? h('button', { class: 'go', onClick: () => send('atlas:country-file', { iso: r.iso, name: r.name }) }, r.name) : h('span', null, r.name), h('span', null, bar), h('b', null, `${Math.round(r.share)}%`));
    }));
    return h('div', { class: 'traders' }, side(`Who sells it to the world, ${a.trade_year}`, a.sellers, 'sells'), side('Who buys it', a.buyers, 'buys'));
  }
}
