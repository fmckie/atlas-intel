// ============================================================================
// Atlas Intel — Economy: the wider forces, and how unusual each one is
// Every reading is compared with its own last ten years. Built by feeds/economy.py.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

interface Factor { group: string; name: string; before: string; after: string; digits: number; usual: string; date: string; value: number; year_ago: number; above: number; below: number; since: number; history: number[] }
interface Link { name: string; size: number; points: boolean; effect: number; strength: string }
interface Sector { name: string; per_market_1: number; found: Link[] }
interface Economy { factors: { fetched: string; rows: Factor[] }; sectors?: { rows: Sector[] } }

const number = (f: Factor, v: number) => `${v < 0 && Number(Math.abs(v).toFixed(f.digits)) ? '−' : ''}${f.before}${Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: f.digits, maximumFractionDigits: f.digits })}${f.after}`;
const place = (f: Factor) => (f.above >= 100 ? `The highest since ${f.since}` : f.below >= 100 ? `The lowest since ${f.since}` : f.above >= f.below ? `Higher than ${f.above}% of readings since ${f.since}` : `Lower than ${f.below}% of readings since ${f.since}`);
const day = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

export class EconomyPanel {
  readonly el = h('section', { class: 'brief economy', 'aria-label': 'Economy' });

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    dataBridge.on('economy', () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }
  open(): void { this.render(); this.el.classList.add('open'); this.el.scrollTop = 0; }

  private render(): void {
    const d = dataBridge.getCached<Economy>('economy');
    const head = (text: string) => h('header', null, h('div', null, h('h2', null, 'Economy'), h('p', null, text)), h('button', { class: 'close', 'aria-label': 'Close economy', onClick: () => this.close() }, '×'));
    if (!d?.factors) return replaceChildren(this.el, head('The forces that push economies up and down.'), h('p', { class: 'empty' }, 'The readings are loading. This takes about a minute the first time.'));
    const rows = d.factors.rows, odd = rows.filter((f) => Math.max(f.above, f.below) >= 90).sort((a, b) => Math.max(b.above, b.below) - Math.max(a.above, a.below));
    replaceChildren(this.el, head('The forces that push economies up and down, each compared with its own last ten years.'),
      ...(odd.length ? [h('article', null, h('h3', null, 'Most unusual right now'), h('ul', { class: 'odd' }, ...odd.map((f) => h('li', null, h('b', null, f.name), h('span', null, `${number(f, f.value)}. ${place(f)}.`)))))] : []),
      ...[...new Set(rows.map((f) => f.group))].map((g) => h('article', null, h('h3', null, g), ...rows.filter((f) => f.group === g).map((f) => this.factor(f)))),
      ...(d.sectors?.rows.length ? [this.sectors(d.sectors.rows)] : []),
      h('footer', null, `Checked ${timeAgo(new Date(d.factors.fetched).getTime())}. Sources: FRED (US Federal Reserve, European Central Bank, OECD, IMF, Eurostat, ICE BofA, University of Michigan), UK Office for National Statistics, New York Fed, NOAA, Economic Policy Uncertainty, and the Geopolitical Risk Index by Caldara and Iacoviello. The notes say what usually happens, not what will. Most readings are for the US, because it publishes the most free data.`));
  }

  private factor(f: Factor): HTMLElement {
    const lo = Math.min(...f.history), hi = Math.max(...f.history), at = (v: number, i: number) => `${((i / (f.history.length - 1)) * 100).toFixed(1)} ${(34 - ((v - lo) / (hi - lo || 1)) * 30).toFixed(1)}`;
    const chart = h('div', { class: 'spark' });
    chart.innerHTML = `<svg viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true"><path d="${f.history.map((v, i) => `${i ? 'L' : 'M'}${at(v, i)}`).join('')}"/></svg>`;
    const spot = h('i', { title: place(f) }, h('span', null, ''));
    (spot.firstElementChild as HTMLElement).style.left = `${(f.above + (100 - f.below)) / 2}%`;
    return h('div', { class: `factor${Math.max(f.above, f.below) >= 90 ? ' unusual' : ''}` },
      h('div', { class: 'what' }, h('h4', null, f.name), h('p', null, f.usual)),
      h('div', { class: 'reading' }, h('b', null, number(f, f.value)), h('small', null, `${number(f, f.year_ago)} a year ago`)),
      h('div', { class: 'past' }, chart, spot, h('small', null, `${place(f)}. Latest: ${day(f.date)}`)));
  }

  private sectors(rows: Sector[]): HTMLElement {
    const text = (l: Link) => `${l.name} ${l.points ? `up ${l.size} points` : `up ${l.size}%`}: ${l.effect >= 0 ? 'up' : 'down'} ${Math.abs(l.effect).toFixed(1)}% (${l.strength} link)`;
    return h('article', null, h('h3', null, 'How parts of the US share market have moved with these'),
      h('p', { class: 'note' }, 'Averages over two years of weekly moves, on top of the whole market’s own move. A link in the past isn’t proof of a cause, and may not continue.'),
      h('div', { class: 'links' }, ...rows.map((s) => h('div', null, h('b', null, s.name), h('span', null, h('span', null, `When the whole market rose 1%: ${s.per_market_1 >= 0 ? 'up' : 'down'} ${Math.abs(s.per_market_1).toFixed(1)}%`), ...(s.found.length ? s.found.map((l) => h('span', null, `When ${text(l)}`)) : [h('small', null, 'No clear link with oil, gas, gold, copper, the dollar or US interest rates')]))))));
  }
}
